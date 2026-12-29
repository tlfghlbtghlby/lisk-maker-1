// ربط فروع/مخازن بحساب المالك. الروابط تُحفظ في collection='branch_links' (id = uid المالك) ولا يصل إليها إلا هذا الخادم (RLS بلا سياسات).
// الهوية = (uid + passwordHash) للمالك، نفس أسلوب session-api. كلمة سر الفرع تُستعمل مرة واحدة للتحقق (عبر account-login) ولا تُحفظ.
//  list:   {op:'list'}                              ← {ok, branches:[{uid,name,perm,addedAt,isActive,expired,cloud}]}
//  add:    {op:'add', identifier, password, perm?}  ← {ok, branch}
//  remove: {op:'remove', branchUid}                 ← {ok}
//  enter:  {op:'enter', branchUid}                  ← {ok, record, perm}  (سجل حساب الفرع لتسجيل دخول المالك فيه)
//  نقل المخزون ونسخ الأسعار بين الفروع صارا محليين على الجهاز، ولا ديون بين الفروع: لا توجد هنا أي طلبات بين الفروع.
//  auth:   {op:'auth', branchUid}                  ← {ok, session, cloud}  (جلسة سحابة الفرع عبر shop-auth؛ هاش الفرع لا يغادر الخادم)
// perm 'read' تُحفظ وتُعاد للواجهة لتخفي أزرار التعديل فقط؛ لا يفرضها الخادم لأن جلسة السحابة واحدة. shortcut: فرض القراءة فقط يحتاج مستخدماً تقنياً بصلاحية قراءة، عند الحاجة.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SVC = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(SB_URL, SVC, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const LEGACY_ADMIN = 'admin_master_001';
const ADMIN_UID = 'user_tlfghlbtghlby@gmail.com';
const MAX_BRANCHES = 20;
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function getUser(id: string): Promise<any | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle();
  return data ? (data as any).data : null;
}
type Link = { uid: string; name: string; perm: 'full' | 'read'; addedAt: string; fp?: string };
// بصمة تجزئة كلمة سر الفرع وقت الربط: إذا تغيّرت كلمة السر لاحقاً يُفكّ الربط تلقائياً (يُفحص عند كل طلب، والواجهة تستدعي list كل ساعة).
async function fpOf(h: unknown): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('bl:' + String(h || ''))));
  return Array.from(d.slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
}
async function getLinks(owner: string): Promise<Link[]> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'branch_links').eq('id', owner).maybeSingle();
  const l = (data as any)?.data?.branches;
  return Array.isArray(l) ? l : [];
}
async function putLinks(owner: string, branches: Link[]) {
  await sb.from('documents').upsert({ collection: 'branch_links', id: owner, data: { branches }, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
}
/** يزيل الروابط التي تغيّرت كلمة سر فرعها أو حُذف حسابها. يعيد المتبقي وأسماء المفكوك. */
async function prune(owner: string, links: Link[]): Promise<{ kept: Link[]; removed: string[] }> {
  const kept: Link[] = []; const removed: string[] = [];
  for (const l of links) {
    const { data: row, error } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', l.uid).maybeSingle();
    if (error) { kept.push(l); continue; } // خطأ مؤقت في القراءة: لا نفكّ الربط
    const r = row ? (row as any).data : null;
    if (!r || (l.fp && l.fp !== (await fpOf(r.passwordHash)))) { removed.push(l.name); await audit(owner, l.uid, r ? 'auto_unlink_password_changed' : 'auto_unlink_deleted'); }
    else kept.push(l);
  }
  if (removed.length) await putLinks(owner, kept);
  return { kept, removed };
}
async function audit(owner: string, branch: string, action: string) {
  const at = new Date().toISOString();
  await sb.from('documents').upsert({ collection: 'branch_audit', id: `${owner}__${at}__${action}`, data: { owner, branch, action, at }, updated_at: at }, { onConflict: 'collection,id' });
}
const expired = (r: any) => !r?.isPermanent && !!r?.trialExpiresAt && new Date(r.trialExpiresAt).getTime() < Date.now();
const nameOf = (r: any) => String(r?.storeName || r?.displayName || r?.username || '').slice(0, 80);
const cloudOf = (r: any) => {
  const c = r?.cloud;
  return c?.enabled === true && typeof c?.url === 'string' && typeof c?.anonKey === 'string' ? { url: c.url, anonKey: c.anonKey, enabled: true, ...(c.delta === true ? { delta: true } : {}) } : null;
};
const fn = (name: string, body: unknown) => fetch(`${SB_URL}/functions/v1/${name}`, { method: 'POST', headers: { apikey: SVC, Authorization: `Bearer ${SVC}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const op = String(body?.op || '');
  const uid = String(body?.uid || '').slice(0, 120);
  const ph = String(body?.passwordHash || '');
  if (!uid.startsWith('user_') || !isHash(ph)) return json({ error: 'denied' }, 403);
  try {
    let owner = await getUser(uid);
    if (!owner && uid === ADMIN_UID) owner = await getUser(LEGACY_ADMIN);
    if (!owner || owner.isActive === false || !isHash(owner.passwordHash) || !same(owner.passwordHash, ph)) return json({ error: 'denied' }, 403);

    let links = await getLinks(uid);
    const pr = await prune(uid, links);
    links = pr.kept;

    if (op === 'list') {
      const out = [];
      for (const l of links) {
        const r = await getUser(l.uid);
        out.push({ uid: l.uid, perm: l.perm, addedAt: l.addedAt, name: nameOf(r) || l.name, isActive: r ? r.isActive !== false : false, expired: r ? expired(r) : false, cloud: r ? cloudOf(r) : null });
      }
      return json({ ok: true, branches: out, removed: pr.removed });
    }

    if (op === 'add') {
      const ident = String(body?.identifier || '').trim().slice(0, 120);
      const pw = String(body?.password || '');
      const perm: 'full' | 'read' = body?.perm === 'read' ? 'read' : 'full';
      if (!ident || !pw) return json({ error: 'invalid', message: 'اكتب اسم المستخدم وكلمة المرور.' }, 400);
      if (links.length >= MAX_BRANCHES) return json({ error: 'limit', message: `الحد الأقصى ${MAX_BRANCHES} فرعاً.` }, 400);
      const r = await fn('account-login', { identifier: ident, password: pw });
      const out: any = await r.json().catch(() => ({}));
      if (!r.ok || !out?.ok || !out.record) return json({ error: 'invalid', message: out?.message || 'بيانات حساب الفرع غير صحيحة.' }, r.status === 429 ? 429 : 403);
      const b = out.record;
      const buid = String(b.uid || '');
      if (!buid.startsWith('user_') || b.role === 'admin') return json({ error: 'invalid', message: 'لا يمكن ربط هذا الحساب.' }, 400);
      if (buid === uid) return json({ error: 'self', message: 'لا يمكن ربط الحساب بنفسه.' }, 400);
      if (links.some((l) => l.uid === buid)) return json({ error: 'exists', message: 'هذا الفرع مربوط مسبقاً.' }, 409);
      const link: Link = { uid: buid, name: nameOf(b) || buid, perm, addedAt: new Date().toISOString(), fp: await fpOf(b.passwordHash) };
      links = [...links, link];
      await putLinks(uid, links);
      await audit(uid, buid, 'add');
      return json({ ok: true, branch: { uid: link.uid, name: link.name, perm: link.perm, addedAt: link.addedAt, isActive: b.isActive !== false, expired: expired(b), cloud: cloudOf(b) } });
    }

    const buid = String(body?.branchUid || '').slice(0, 120);
    const link = links.find((l) => l.uid === buid);
    if (!link) return json({ error: 'not_linked', message: 'هذا الفرع غير مربوط بحسابك.' }, 404);

    if (op === 'set_perm') {
      await putLinks(uid, links.map((l) => (l.uid === buid ? { ...l, perm: body?.perm === 'read' ? 'read' : 'full' } : l)));
      await audit(uid, buid, 'set_perm');
      return json({ ok: true });
    }

    if (op === 'remove') {
      await putLinks(uid, links.filter((l) => l.uid !== buid));
      await audit(uid, buid, 'remove');
      return json({ ok: true });
    }

    // دخول المالك لفرعه كجلسة عادية: يعيد سجل حساب الفرع (بدون كلمة سر نصية) كما تفعل account-login. المالك هو من كتب كلمة سر الفرع عند الربط.
    if (op === 'enter') {
      const b = await getUser(buid);
      if (!b || b.isActive === false) return json({ error: 'branch_inactive', message: 'حساب الفرع معطّل أو محذوف.' }, 403);
      if (expired(b)) return json({ error: 'branch_expired', message: 'اشتراك الفرع منتهٍ.' }, 403);
      const { password: _drop, ...rec } = b;
      await audit(uid, buid, 'enter');
      return json({ ok: true, record: { ...rec, uid: b.uid || buid }, perm: link.perm });
    }

    if (op === 'auth') {
      const b = await getUser(buid);
      if (!b || b.isActive === false) return json({ error: 'branch_inactive', message: 'حساب الفرع معطّل أو محذوف.' }, 403);
      if (expired(b)) return json({ error: 'branch_expired', message: 'اشتراك الفرع منتهٍ.' }, 403);
      const cloud = cloudOf(b);
      if (!cloud || !isHash(b.passwordHash)) return json({ error: 'no_cloud', message: 'الفرع بلا سحابة خاصة مفعّلة.' }, 404);
      const r = await fn('shop-auth', { uid: buid, passwordHash: b.passwordHash });
      const out: any = await r.json().catch(() => ({}));
      if (!r.ok || !out?.session) return json({ error: out?.error || 'auth_failed' }, r.ok ? 502 : r.status);
      await audit(uid, buid, 'auth');
      return json({ ok: true, session: out.session, cloud, perm: link.perm });
    }
    return json({ error: 'bad_op' }, 400);
  } catch (e) {
    console.error('branch_link_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

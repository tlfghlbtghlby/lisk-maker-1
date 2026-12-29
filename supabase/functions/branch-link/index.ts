// ربط فروع/مخازن بحساب المالك. الروابط تُحفظ في collection='branch_links' (id = uid المالك) ولا يصل إليها إلا هذا الخادم (RLS بلا سياسات).
// الهوية = (uid + passwordHash) للمالك، نفس أسلوب session-api. كلمة سر الفرع تُستعمل مرة واحدة للتحقق (عبر account-login) ولا تُحفظ.
//  list:   {op:'list'}                              ← {ok, branches:[{uid,name,perm,addedAt,isActive,expired,cloud}]}
//  add:    {op:'add', identifier, password, perm?}  ← {ok, branch}
//  remove: {op:'remove', branchUid}                 ← {ok}
//  enter:  {op:'enter', branchUid}                  ← {ok, record, perm}  (سجل حساب الفرع لتسجيل دخول المالك فيه)
//  ledger_list: {op:'ledger_list'}                  ← {ok, entries:[{id,from,to,amount,note,at,voided}]}
//  ledger_add:  {op:'ledger_add', from, to, amount, note?}  (من يدين لمن؛ الأطراف: المالك أو فرع مربوط)
//  ledger_void: {op:'ledger_void', id}              (إلغاء قيد بلا حذفه)
//  req_deduct_claim / req_deduct_done: {op, id}  (المرسل يخصم نقلاً مؤكَّداً مرة واحدة ثم يُحذف الطلب)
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
// مالك السجل من معرّفه (owner__وقت ISO__عشوائي): مطابقة تامة، فلا يرى حساب اسمه بداية اسم آخر سجلات الآخر (البند 82). يعمل على السجلات القديمة بلا ترحيل.
const ID_RE = /^(.+)__(\d{4}-\d{2}-\d{2}T[\d:.]+Z)__[A-Za-z0-9-]{1,40}$/;
const ownerOfId = (id: string): string => ID_RE.exec(id)?.[1] ?? '';

// تنظيف: طلبات الفروع (نقل/تسديد/نسخ) الأقدم من 30 يوماً تُحذف بأي حالة. دفتر الحسابات (branch_ledger) لا يُمسّ لأنه حساب مالي دائم.
const REQ_KEEP_MS = 30 * 86400_000;
const lastPrune = new Map<string, number>();
async function pruneRequests(uid: string): Promise<void> {
  const now = Date.now();
  if (now - (lastPrune.get(uid) || 0) < 3600_000) return;
  lastPrune.set(uid, now);
  if (lastPrune.size > 2000) lastPrune.clear();
  try {
    const { data } = await sb.from('documents').select('id').eq('collection', 'branch_requests').like('id', `${uid.replace(/_/g, '\\_')}\\_\\_%`).order('id', { ascending: true }).limit(200);
    const old = (data || []).map((r: any) => String(r.id)).filter((i) => { const m = ID_RE.exec(i); return !!m && m[1] === uid && Date.parse(m[2]) < now - REQ_KEEP_MS; });
    if (old.length) await sb.from('documents').delete().eq('collection', 'branch_requests').in('id', old);
  } catch (e) { console.error('prune_failed', String(e).slice(0, 120)); }
}
/** مالك الطلب ما يزال صالحاً لتنفيذ طلباته: حسابه فعّال وغير منتهٍ، ورابطه بالمستلم قائم (البند 84). */
async function ownerStillValid(o: string, uid: string): Promise<boolean> {
  if (o === uid) return true;
  const u = await getUser(o);
  if (!u || u.isActive === false || expired(u)) return false;
  return (await getLinks(o)).some((l) => l.uid === uid);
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

    // ===== الحسابات الداخلية: قيود «from يدين لـ to» في السحابة الرئيسية، يقرؤها ويكتبها هذا الخادم فقط. التسوية = قيد بالاتجاه المعاكس. =====
    if (op === 'ledger_list') {
      const { data, error } = await sb.from('documents').select('id,data').eq('collection', 'branch_ledger').like('id', `${uid.replace(/_/g, '\\_')}\\_\\_%`).order('id', { ascending: false }).limit(2000);
      if (error) return json({ error: 'db' }, 500);
      return json({ ok: true, entries: (data || []).filter((r: any) => ownerOfId(String(r.id)) === uid).map((r: any) => ({ id: r.id, ...r.data })) });
    }
    if (op === 'ledger_add') {
      const parties = new Set([uid, ...links.map((l) => l.uid)]);
      const from = String(body?.from || ''), to = String(body?.to || '');
      const amount = Number(body?.amount);
      if (!parties.has(from) || !parties.has(to) || from === to) return json({ error: 'bad_parties', message: 'الطرفان غير صحيحين.' }, 400);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return json({ error: 'bad_amount', message: 'المبلغ غير صحيح.' }, 400);
      const at = new Date().toISOString();
      const id = `${uid}__${at}__${crypto.randomUUID().slice(0, 8)}`;
      await sb.from('documents').upsert({ collection: 'branch_ledger', id, data: { from, to, amount, note: String(body?.note || '').slice(0, 200), at, voided: false }, updated_at: at }, { onConflict: 'collection,id' });
      await audit(uid, from === uid ? to : from, 'ledger_add');
      return json({ ok: true, id });
    }
    if (op === 'ledger_void') {
      const id = String(body?.id || '');
      if (ownerOfId(id) !== uid) return json({ error: 'bad_id' }, 400);
      const { data } = await sb.from('documents').select('data').eq('collection', 'branch_ledger').eq('id', id).maybeSingle();
      if (!data) return json({ error: 'not_found' }, 404);
      await sb.from('documents').upsert({ collection: 'branch_ledger', id, data: { ...(data as any).data, voided: true }, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
      await audit(uid, uid, 'ledger_void');
      return json({ ok: true });
    }

    // ===== طلبات بين الفروع (صندوق وارد): المُرسِل يكتب الطلب، والمستلم ينفّذه في بياناته عند فتح برنامجه (سحب لا دفع).
    // الأنواع: transfer (نقل مخزون) و debt_payment (تسديد دين زبون عند فرع آخر؛ يُسجَّل قيد داخلي «المستلم للمال يدين لصاحب الدين»).
    if (op === 'req_add') {
      const parties = new Set([uid, ...links.map((l) => l.uid)]);
      const type = String(body?.type || '');
      const from = String(body?.from || ''), to = String(body?.to || '');
      if (!['transfer', 'debt_payment', 'catalog_pull'].includes(type) || !parties.has(from) || !parties.has(to) || from === to) return json({ error: 'bad_request', message: 'طلب غير صحيح.' }, 400);
      const payload = body?.payload;
      if (!payload || typeof payload !== 'object' || JSON.stringify(payload).length > 120_000) return json({ error: 'bad_payload', message: 'بيانات الطلب غير صحيحة أو كبيرة جداً.' }, 400);
      if (type === 'transfer' && (!Array.isArray(payload.lines) || !payload.lines.length || payload.lines.length > 500)) return json({ error: 'bad_payload', message: 'قائمة المواد غير صحيحة.' }, 400);
      if (type === 'catalog_pull' && (!parties.has(String(payload.source || '')) || payload.source === to || !Array.isArray(payload.fields))) return json({ error: 'bad_payload', message: 'مصدر النسخ غير صحيح.' }, 400);
      const amount = Number(payload.amount);
      if (type === 'debt_payment' && (!Number.isFinite(amount) || amount <= 0 || amount > 1e12)) return json({ error: 'bad_amount', message: 'المبلغ غير صحيح.' }, 400);
      const at = new Date().toISOString();
      const id = `${uid}__${at}__${crypto.randomUUID().slice(0, 8)}`;
      await sb.from('documents').upsert({ collection: 'branch_requests', id, data: { owner: uid, type, from, to, payload, status: 'pending', at }, updated_at: at }, { onConflict: 'collection,id' });
      if (type === 'debt_payment') {
        const lid = `${uid}__${at}__${crypto.randomUUID().slice(0, 8)}`;
        await sb.from('documents').upsert({ collection: 'branch_ledger', id: lid, data: { from, to, amount, note: 'تسديد دين زبون مستلم نيابةً: ' + String(payload.customerName || '').slice(0, 80), at, voided: false, reqId: id }, updated_at: at }, { onConflict: 'collection,id' });
      }
      await audit(uid, to, 'req_' + type);
      await pruneRequests(uid);
      return json({ ok: true, id });
    }
    if (op === 'req_list') {
      await pruneRequests(uid);
      const { data, error } = await sb.from('documents').select('id,data').eq('collection', 'branch_requests').like('id', `${uid.replace(/_/g, '\\_')}\\_\\_%`).order('id', { ascending: false }).limit(200);
      if (error) return json({ error: 'db' }, 500);
      return json({ ok: true, requests: (data || []).filter((r: any) => ownerOfId(String(r.id)) === uid).map((r: any) => ({ id: r.id, ...r.data })) });
    }
    // وارد المحل الحالي (أي حساب بهويته هو): طلبات pending موجّهة له من مالك ما يزال رابطه قائماً
    if (op === 'inbox') {
      const { data, error } = await sb.from('documents').select('id,data').eq('collection', 'branch_requests').eq('data->>to', uid).eq('data->>status', 'pending').limit(50);
      if (error) return json({ error: 'db' }, 500);
      const out: any[] = [];
      const cache = new Map<string, boolean>();
      for (const r of data || []) {
        const o = String((r as any).data?.owner || '');
        if (!cache.has(o)) cache.set(o, await ownerStillValid(o, uid));
        if (cache.get(o)) out.push({ id: (r as any).id, ...(r as any).data });
      }
      return json({ ok: true, requests: out });
    }
    // خصم المرسل لنقل أكّده المستلم: يحجز الخصم لجهاز واحد فقط (حجز 10 دقائق فإن فشل الجهاز يُعاد لجهاز آخر)، وبعد الخصم يُحذف الطلب (التأكيد المزدوج)
    if (op === 'req_deduct_claim' || op === 'req_deduct_done') {
      const id = String(body?.id || '');
      const { data: row } = await sb.from('documents').select('data').eq('collection', 'branch_requests').eq('id', id).maybeSingle();
      const d: any = (row as any)?.data;
      if (!d || d.from !== uid || d.type !== 'transfer' || d.status !== 'done') return json({ error: 'not_found', message: 'gone' }, 404);
      if (op === 'req_deduct_done') {
        if (!d.deductingAt) return json({ error: 'bad_state' }, 409);
        await sb.from('documents').delete().eq('collection', 'branch_requests').eq('id', id);
        return json({ ok: true });
      }
      const prev = d.deductingAt ? String(d.deductingAt) : null;
      if (prev && Date.now() - Date.parse(prev) < 600_000) return json({ ok: true, first: false });
      const now = new Date().toISOString();
      let q = sb.from('documents').update({ data: { ...d, deductingAt: now }, updated_at: now }).eq('collection', 'branch_requests').eq('id', id);
      q = prev ? q.eq('data->>deductingAt', prev) : q.is('data->>deductingAt', null);
      const { data: upd } = await q.select('id');
      return json({ ok: true, first: !!(upd && upd.length) });
    }
    // استلام الطلب (ذرّي): ينجح لمرة واحدة فقط، فلا يُنفَّذ طلب مرتين حتى لو فتح حسابان في آن واحد
    if (op === 'req_claim' || op === 'req_finish') {
      const id = String(body?.id || '');
      const { data: row } = await sb.from('documents').select('data').eq('collection', 'branch_requests').eq('id', id).maybeSingle();
      const d: any = (row as any)?.data;
      if (!d || d.to !== uid) return json({ error: 'not_found' }, 404);
      if (op === 'req_claim') {
        // المالك أُلغي رابطه أو أُوقف حسابه بعد إرسال الطلب: لا يُستلم (طلب وقف التنفيذ). req_finish لا يتأثر كي لا يبقى طلب مستلَم معلّقاً.
        if (!(await ownerStillValid(String(d.owner || ''), uid))) return json({ error: 'not_found' }, 404);
        const { data: upd } = await sb.from('documents').update({ data: { ...d, status: 'claimed', claimedAt: new Date().toISOString() }, updated_at: new Date().toISOString() }).eq('collection', 'branch_requests').eq('id', id).eq('data->>status', 'pending').select('id');
        return json({ ok: true, claimed: !!(upd && upd.length), request: upd && upd.length ? d : null });
      }
      if (d.status !== 'claimed') return json({ error: 'bad_state' }, 409);
      const st = body?.status === 'rejected' ? 'rejected' : 'done';
      await sb.from('documents').upsert({ collection: 'branch_requests', id, data: { ...d, status: st, result: String(body?.result || '').slice(0, 300), doneAt: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
      return json({ ok: true });
    }

    // جلسة قراءة لسحابة مصدر النسخ: للمستلم فقط، وبعد أن استلم الطلب (claimed)، ومن مالك ما يزال رابطه قائماً، ولمصدر ذلك الطلب حصراً
    if (op === 'req_source') {
      const id = String(body?.id || '');
      const { data: row } = await sb.from('documents').select('data').eq('collection', 'branch_requests').eq('id', id).maybeSingle();
      const d: any = (row as any)?.data;
      if (!d || d.to !== uid || d.type !== 'catalog_pull' || d.status !== 'claimed') return json({ error: 'not_found' }, 404);
      const ol = await getLinks(String(d.owner || ''));
      const ow = d.owner === uid ? null : await getUser(String(d.owner || ''));
      if (d.owner !== uid && (!ow || ow.isActive === false || expired(ow))) return json({ error: 'not_found' }, 404);
      const src = String(d.payload?.source || '');
      if (!(d.owner === uid || ol.some((l) => l.uid === uid)) || !(src === d.owner || ol.some((l) => l.uid === src))) return json({ error: 'not_linked' }, 403);
      const b = await getUser(src);
      if (!b || b.isActive === false || expired(b)) return json({ error: 'branch_inactive', message: 'حساب المصدر معطّل أو منتهٍ.' }, 403);
      const cloud = cloudOf(b);
      if (!cloud || !isHash(b.passwordHash)) return json({ error: 'no_cloud', message: 'المصدر بلا سحابة خاصة مفعّلة.' }, 404);
      const r = await fn('shop-auth', { uid: src, passwordHash: b.passwordHash });
      const out: any = await r.json().catch(() => ({}));
      if (!r.ok || !out?.session) return json({ error: out?.error || 'auth_failed' }, r.ok ? 502 : r.status);
      await audit(String(d.owner), src, 'req_source');
      return json({ ok: true, session: out.session, cloud, sourceUid: src });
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

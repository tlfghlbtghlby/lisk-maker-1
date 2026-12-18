// إنهاء جلسات الحساب التقني لسحابة المحل عندما لا يحق للحساب الاستمرار: تغيير كلمة المرور، إيقاف الحساب، أو انتهاء الاشتراك.
// الجلسة بعد صدورها تبقى صالحة للتجديد بلا نهاية، فلا بد من حذفها من سحابة المحل صراحةً.
//  {action:'user', uid} : ينهي جلسات محل واحد            (من change-password)
//  {action:'sweep'}     : ينهي جلسات كل المحلات الموقوفة أو المنتهية (من pg_cron كل 30 دقيقة)
// الحماية: الترويسة x-cron-key تساوي القيمة revoke_key في جدول tg_config (لا يقرؤه إلا مفتاح الخدمة).
// بعد حذف الجلسة يبقى رمز الوصول (JWT) القصير صالحاً حتى ينتهي (ساعة)، لكن لا يمكن تجديده.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const SK = Deno.env.get('SHOP_SECRETS_KEY') || '';
const ADMIN_UID = 'user_tlfghlbtghlby@gmail.com';
const b64d = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function dec(v: unknown): Promise<string> {
  const s = String(v ?? '');
  if (!s.startsWith('enc:v1:')) return s;
  if (!SK) throw new Error('missing_secrets_key');
  const [i, c] = s.slice(7).split('.');
  const k = await crypto.subtle.importKey('raw', b64d(SK), 'AES-GCM', false, ['decrypt']);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(i) }, k, b64d(c)));
}
const same = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const expiredAcct = (r: any) => !r?.isPermanent && !!r?.trialExpiresAt && new Date(r.trialExpiresAt).getTime() < Date.now();

/** يحذف كل جلسات المستخدم التقني للمحل. يعيد عدد الجلسات المحذوفة أو نصاً يبدأ بـ skip/fail. */
async function revokeShop(uid: string, rec: any): Promise<string | number> {
  const { data: cr } = await sb.from('shop_auth_creds').select('email').eq('uid', uid).maybeSingle();
  if (!cr) return 'skip:no_creds'; // لم يُنشأ له حساب تقني أصلاً فلا جلسات
  const { data: sec } = await sb.from('shop_cloud_secrets').select('access_token').eq('uid', uid).maybeSingle();
  if (!sec?.access_token) return 'fail:no_token';
  const m = /^https:\/\/([a-z0-9]+)\.supabase\.co$/i.exec(String(rec?.cloud?.url || '').trim().replace(/\/+$/, ''));
  if (!m) return 'skip:no_cloud';
  const email = String((cr as any).email).replace(/'/g, "''");
  const token = await dec(sec.access_token);
  const r = await fetch(`https://api.supabase.com/v1/projects/${m[1]}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `with d as (delete from auth.sessions where user_id in (select id from auth.users where email = '${email}') returning 1) select count(*)::int as n from d` }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) return `fail:http_${r.status}`;
  const rows = await r.json().catch(() => null);
  return Number(rows?.[0]?.n ?? 0);
}

async function getUser(id: string): Promise<any | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle();
  return data ? (data as any).data : null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const { data: kk } = await sb.from('tg_config').select('value').eq('key', 'revoke_key').maybeSingle();
  if (!same(String(kk?.value || ''), req.headers.get('x-cron-key') || '')) return json({ error: 'forbidden' }, 403);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  try {
    if (body?.action === 'user') {
      const uid = String(body?.uid || '').slice(0, 120);
      const rec = await getUser(uid);
      if (!rec) return json({ ok: true, result: 'skip:no_user' });
      return json({ ok: true, result: await revokeShop(uid, rec) });
    }
    if (body?.action === 'sweep') {
      const { data: rows } = await sb.from('documents').select('id,data').eq('collection', 'users').limit(2000);
      const out: Record<string, string | number> = {};
      for (const r of rows || []) {
        const rec: any = (r as any).data;
        const id = String((r as any).id);
        if (rec?.cloud?.enabled !== true) continue;
        if (!(rec.isActive === false || (id !== ADMIN_UID && expiredAcct(rec)))) continue;
        try { out[id] = await revokeShop(id, rec); } catch (e) { out[id] = 'fail:' + String(e).slice(0, 60); }
      }
      return json({ ok: true, revoked: out });
    }
    return json({ error: 'bad_action' }, 400);
  } catch (e) {
    console.error('shop_revoke_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

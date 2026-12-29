// رمز دخول مؤقت لسحابة المحل: بعد التحقق من هوية صاحب الحساب (uid + passwordHash) تسجّل هذه الدالة الدخول
// بالحساب التقني للمحل (يُنشأ تلقائياً عند أول طلب) وتعيد access/refresh token فقط. كلمة مرور الحساب التقني لا تغادر الخادم.
//  {uid, passwordHash}        ← {ok, session:{access_token, refresh_token, expires_at, expires_in}}
//  {uid, passwordHash, op:'status'} ← {ok, provisioned}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

// ---- تشفير الأسرار المخزّنة (AES-256-GCM). المفتاح SHOP_SECRETS_KEY سرّ في الدوال وليس في القاعدة.
// القيمة المشفّرة تبدأ بـ enc:v1: ؛ ما سواها يُقرأ كما هو (نص قديم) فيستمر العمل أثناء الانتقال.
const SK = Deno.env.get('SHOP_SECRETS_KEY') || '';
let _ck: CryptoKey | null = null;
const b64e = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const b64d = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function ck(): Promise<CryptoKey> {
  if (!_ck) _ck = await crypto.subtle.importKey('raw', b64d(SK), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return _ck;
}
async function enc(v: string): Promise<string> {
  if (!v || v.startsWith('enc:v1:')) return v;
  if (!SK) throw new Error('missing_secrets_key'); // لا نحفظ سرًّا نصًّا عاديًا
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await ck(), new TextEncoder().encode(v)));
  return 'enc:v1:' + b64e(iv) + '.' + b64e(ct);
}
async function dec(v: unknown): Promise<string> {
  const s = String(v ?? '');
  if (!s.startsWith('enc:v1:')) return s;
  if (!SK) throw new Error('missing_secrets_key');
  const [i, c] = s.slice(7).split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(i) }, await ck(), b64d(c)));
}
const LEGACY_ADMIN = 'admin_master_001';
const ADMIN_UID = 'user_tlfghlbtghlby@gmail.com';
const expiredAcct = (r: any) => !r?.isPermanent && !!r?.trialExpiresAt && new Date(r.trialExpiresAt).getTime() < Date.now(); // اشتراك منتهٍ
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function getUser(id: string): Promise<any | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle();
  return data ? (data as any).data : null;
}
const randPass = () => {
  const b = new Uint8Array(32); crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') + 'Aa1!';
};

async function mgmt(token: string, ref: string, path: string, init?: RequestInit) {
  return fetch(`https://api.supabase.com/v1/projects/${ref}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers || {}) } });
}
async function serviceKey(token: string, ref: string): Promise<string | null> {
  const r = await mgmt(token, ref, '/api-keys?reveal=true');
  if (!r.ok) return null;
  const arr: any[] = await r.json();
  const k = arr.find((x) => x.name === 'service_role') || arr.find((x) => x.type === 'secret');
  return k?.api_key || null;
}
async function authSql(token: string, ref: string, query: string) {
  const r = await mgmt(token, ref, '/database/query', { method: 'POST', body: JSON.stringify({ query }) });
  return r.ok ? await r.json() : null;
}

/** ينشئ (أو يعيد ضبط كلمة مرور) المستخدم التقني في سحابة المحل. يعيد true عند النجاح. */
async function provisionUser(url: string, ref: string, token: string, email: string, password: string): Promise<boolean> {
  const svc = await serviceKey(token, ref);
  if (!svc) return false;
  const h = { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': 'application/json' };
  const cr = await fetch(`${url}/auth/v1/admin/users`, { method: 'POST', headers: h, body: JSON.stringify({ email, password, email_confirm: true }) });
  if (cr.ok) return true;
  // موجود مسبقاً: نعيد ضبط كلمة مرور المستخدم نفسه
  const rows = await authSql(token, ref, `select id from auth.users where email = '${email.replace(/'/g, "''")}' limit 1`);
  const id = rows?.[0]?.id;
  if (!id) return false;
  const ur = await fetch(`${url}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: h, body: JSON.stringify({ password, email_confirm: true }) });
  return ur.ok;
}

async function signIn(url: string, anon: string, email: string, password: string) {
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  if (!r.ok) return null;
  const j = await r.json();
  return j?.access_token ? { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at, expires_in: j.expires_in } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const uid = String(body?.uid || '').slice(0, 120);
  const ph = String(body?.passwordHash || '');
  if (!uid.startsWith('user_') || !isHash(ph)) return json({ error: 'denied' }, 403);
  // البند 109: بعد إنشاء الجلسة نعيد فحص الحساب؛ لو تغيّرت كلمة المرور أو أُوقف الحساب أثناء ذلك لا نُسلّم الجلسة
  const stillValid = async (u: string, h: string): Promise<boolean> => {
    let r = await getUser(u);
    if (!r && u === ADMIN_UID) r = await getUser(LEGACY_ADMIN);
    return !!r && isHash(r.passwordHash) && same(r.passwordHash, h) && r.isActive !== false && (u === ADMIN_UID || !expiredAcct(r));
  };
  try {
    let rec = await getUser(uid);
    if (!rec && uid === ADMIN_UID) rec = await getUser(LEGACY_ADMIN);
    if (!rec || !isHash(rec.passwordHash) || !same(rec.passwordHash, ph)) return json({ error: 'denied' }, 403);
    if (rec.isActive === false) return json({ error: 'inactive' }, 403); // الحساب الموقوف لا يحصل على جلسة سحابة
    if (uid !== ADMIN_UID && expiredAcct(rec)) return json({ error: 'expired' }, 403); // الاشتراك المنتهي لا يحصل على جلسة سحابة

    const cc = rec.cloud;
    const url = String(cc?.url || '').trim().replace(/\/+$/, '');
    const anon = String(cc?.anonKey || '').trim();
    if (!(cc?.enabled === true && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) && anon.length >= 20)) return json({ error: 'no_cloud' }, 404);
    const ref = url.replace('https://', '').split('.')[0];

    let { data: cr } = await sb.from('shop_auth_creds').select('email,password').eq('uid', uid).maybeSingle();
    if (body?.op === 'status') return json({ ok: true, provisioned: !!cr });

    if (cr) {
      const s = await signIn(url, anon, (cr as any).email, await dec((cr as any).password));
      if (s) { if (!(await stillValid(uid, ph))) return json({ error: 'denied' }, 403); return json({ ok: true, session: s }); }
    }
    // أول مرة (أو تعذّر الدخول): نُنشئ/نُصلح الحساب التقني ثم ندخل
    const { data: sec } = await sb.from('shop_cloud_secrets').select('access_token,project_ref').eq('uid', uid).maybeSingle();
    const secTok = sec?.access_token ? await dec(sec.access_token) : '';
    if (!secTok) return json({ error: 'no_token', message: 'لا يوجد رمز إدارة محفوظ لسحابة هذا المحل.' }, 409);
    const email = cr ? (cr as any).email : `shop-${ref}@mufakir-pos.example.com`;
    const password = randPass();
    const ok = await provisionUser(url, ref, secTok, email, password);
    if (!ok) return json({ error: 'provision_failed' }, 502);
    await sb.from('shop_auth_creds').upsert({ uid, email, password: await enc(password), updated_at: new Date().toISOString() });
    const s = await signIn(url, anon, email, password);
    if (!s) return json({ error: 'signin_failed' }, 502);
    if (!(await stillValid(uid, ph))) return json({ error: 'denied' }, 403);
    return json({ ok: true, session: s });
  } catch (e) {
    console.error('shop_auth_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

// تغيير كلمة مرور العميل من تطبيقه دون السماح له بالكتابة المباشرة على جدول الحسابات.
// يتحقق من كلمة المرور القديمة على الخادم، ويحدّ المحاولات الخاطئة (5 ثم قفل 15 دقيقة لكل حساب).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const ITER = 210000;
const MIN_LEN = 6;
const MAX_FAILS = 5;
const LOCK_MIN = 15;
const ADMIN_EMAIL = 'tlfghlbtghlby@gmail.com';
const LEGACY_ADMIN = 'admin_master_001';

const b64 = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(pw: string, salt: Uint8Array, it: number) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, 256));
}
const eq = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
async function hashPw(pw: string) { const salt = crypto.getRandomValues(new Uint8Array(16)); return `pbkdf2$${ITER}$${b64(salt)}$${b64(await derive(pw, salt, ITER))}`; }
async function check(rec: any, pw: string) {
  if (isHash(rec.passwordHash)) {
    const [, it, s, h] = rec.passwordHash.split('$');
    return eq(await derive(pw, unb64(s), parseInt(it, 10)), unb64(h));
  }
  if (rec.password != null && String(rec.password).trim() !== '') return String(rec.password).trim() === pw;
  return false;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const uid = String(body?.uid || '').slice(0, 120);
  const oldPw = String(body?.oldPassword ?? '').trim();
  const newPw = String(body?.newPassword ?? '').trim();
  if (!uid.startsWith('user_') && uid !== LEGACY_ADMIN) return json({ error: 'bad_input', message: 'الحساب غير صالح.' }, 400);
  if (newPw.length < MIN_LEN) return json({ error: 'weak_password', message: `يجب ألا تقل كلمة المرور الجديدة عن ${MIN_LEN} خانات` }, 400);
  if (newPw.length > 200) return json({ error: 'bad_input', message: 'كلمة المرور طويلة جداً.' }, 400);

  try {
    const { data: att } = await sb.from('password_attempts').select('fails,locked_until').eq('uid', uid).maybeSingle();
    if (att?.locked_until && Date.parse(att.locked_until) > Date.now()) {
      const m = Math.ceil((Date.parse(att.locked_until) - Date.now()) / 60000);
      return json({ error: 'locked', message: `محاولات خاطئة كثيرة. حاول بعد ${m} دقيقة.` }, 429);
    }
    const { data: row } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', uid).maybeSingle();
    let rec: any = (row as any)?.data;
    let recId = uid;
    if (!rec && uid === `user_${ADMIN_EMAIL.toLowerCase()}`) {
      const { data: leg } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', LEGACY_ADMIN).maybeSingle();
      rec = (leg as any)?.data; recId = rec?.uid || uid;
    }
    // رد موحّد للحساب غير الموجود وكلمة المرور الخاطئة حتى لا تُكشف أسماء الحسابات
    const wrong = async () => {
      const fails = (att?.fails || 0) + 1;
      await sb.from('password_attempts').upsert({ uid, fails: fails >= MAX_FAILS ? 0 : fails, locked_until: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MIN * 60000).toISOString() : null, updated_at: new Date().toISOString() });
      return json({ error: 'wrong_password', message: 'كلمة المرور القديمة غير صحيحة' }, 403);
    };
    if (!rec) return await wrong();
    if (!isHash(rec.passwordHash) && !(rec.password != null && String(rec.password).trim() !== '')) return json({ error: 'no_credential', message: 'لا توجد كلمة مرور محفوظة لهذا الحساب. راجع الإدارة.' }, 400);
    if (!(await check(rec, oldPw))) return await wrong();

    const next = { ...rec, passwordHash: await hashPw(newPw), updatedAt: new Date().toISOString() };
    delete next.password;
    const { error } = await sb.from('documents').upsert({ collection: 'users', id: recId, data: next, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
    if (error) return json({ error: 'store_failed', message: 'تعذر الحفظ، حاول لاحقاً.' }, 500);
    await sb.from('password_attempts').delete().eq('uid', uid);
    // الأجهزة القديمة (وأي جلسة مسروقة) تفقد دخول سحابة المحل: جلستها تُحذف فلا تتجدد. فشل هذه الخطوة لا يُفشل تغيير كلمة المرور.
    try {
      const { data: kk } = await sb.from('tg_config').select('value').eq('key', 'revoke_key').maybeSingle();
      if (kk?.value) await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/shop-revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-key': String(kk.value) }, body: JSON.stringify({ action: 'user', uid }), signal: AbortSignal.timeout(8000) });
    } catch (e) { console.error('revoke_after_change_failed', String(e).slice(0, 120)); }
    return json({ ok: true, passwordHash: next.passwordHash });
  } catch (e) {
    console.error('change_password_failed', String(e).slice(0, 200));
    return json({ error: 'server_error', message: 'خطأ في الخادم، حاول لاحقاً.' }, 500);
  }
});

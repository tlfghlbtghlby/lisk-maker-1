// تسجيل دخول الحسابات (المدير والزبائن والكاشيرات) من جهة الخادم.
// التحقق من كلمة المرور يتم هنا، ولا تُرسل بيانات الحساب إلا لمن أثبت كلمة مروره.
// حدّ المحاولات: 5 خاطئة ثم قفل 15 دقيقة لكل معرّف، و10 خاطئة كل 15 دقيقة لكل جهاز (عنوان شبكي، يُحفظ مجزَّأً).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const ITER = 210000;
const MAX_FAILS = 5;
const LOCK_MIN = 15;
const IP_MAX_FAILS = 10; // محاولات خاطئة مسموحة لكل جهاز خلال نافذة LOCK_MIN دقيقة
const ADMIN_EMAIL = 'tlfghlbtghlby@gmail.com';
const LEGACY_ADMIN = 'admin_master_001';
const RESERVED = new Set(['admin', 'administrator', 'root', 'system', 'superadmin', 'admin_master_001']);

const b64 = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(pw: string, salt: Uint8Array, it: number) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, 256));
}
const eq = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
async function hashPw(pw: string) { const salt = crypto.getRandomValues(new Uint8Array(16)); return `pbkdf2$${ITER}$${b64(salt)}$${b64(await derive(pw, salt, ITER))}`; }
const hasCred = (r: any) => isHash(r?.passwordHash) || (r?.password != null && String(r.password).trim() !== '');
async function check(rec: any, pw: string) {
  if (isHash(rec.passwordHash)) {
    const [, it, s, h] = rec.passwordHash.split('$');
    return eq(await derive(pw, unb64(s), parseInt(it, 10)), unb64(h));
  }
  if (rec.password != null && String(rec.password).trim() !== '') return String(rec.password).trim() === pw;
  return false;
}

async function ipKey(req: Request): Promise<string | null> {
  const raw = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (!raw) return null;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ip:' + raw)));
  return 'ip:' + Array.from(h.slice(0, 10)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function getUser(id: string): Promise<{ id: string; data: any } | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle();
  return data ? { id, data: (data as any).data } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const ident = String(body?.identifier ?? '').trim().toLowerCase().slice(0, 120);
  const pw = String(body?.password ?? '').trim();
  if (!ident || !pw || pw.length > 200) return json({ error: 'invalid', message: 'بيانات الدخول غير صحيحة.' }, 400);
  const isAdmin = ident === ADMIN_EMAIL;
  if (!isAdmin && RESERVED.has(ident)) return json({ error: 'invalid' }, 403);

  try {
    const key = 'login:' + ident;
    const { data: att } = await sb.from('password_attempts').select('fails,locked_until').eq('uid', key).maybeSingle();
    if (att?.locked_until && Date.parse(att.locked_until) > Date.now()) {
      const m = Math.ceil((Date.parse(att.locked_until) - Date.now()) / 60000);
      return json({ error: 'locked', message: `محاولات خاطئة كثيرة. حاول بعد ${m} دقيقة.` }, 429);
    }
    const ipk = await ipKey(req);
    let ipAtt: { fails: number; locked_until: string | null; updated_at: string } | null = null;
    if (ipk) {
      const { data: ia } = await sb.from('password_attempts').select('fails,locked_until,updated_at').eq('uid', ipk).maybeSingle();
      ipAtt = ia as any;
      if (ipAtt?.locked_until && Date.parse(ipAtt.locked_until) > Date.now()) {
        const m = Math.ceil((Date.parse(ipAtt.locked_until) - Date.now()) / 60000);
        return json({ error: 'locked', message: `محاولات خاطئة كثيرة من هذا الجهاز. حاول بعد ${m} دقيقة.` }, 429);
      }
    }
    // عدّاد الجهاز: لا يُصفَّر بنجاح الدخول (حتى لا يستعمله مهاجم بحساب سليم)، بل ينتهي بانتهاء النافذة.
    const ipFail = async () => {
      if (!ipk) return;
      const fresh = ipAtt && ipAtt.updated_at && Date.now() - Date.parse(ipAtt.updated_at) < LOCK_MIN * 60000;
      const n = (fresh ? (ipAtt!.fails || 0) : 0) + 1;
      const now = new Date().toISOString();
      if (n >= IP_MAX_FAILS) await sb.from('password_attempts').upsert({ uid: ipk, fails: 0, locked_until: new Date(Date.now() + LOCK_MIN * 60000).toISOString(), updated_at: now });
      else await sb.from('password_attempts').upsert({ uid: ipk, fails: n, locked_until: null, updated_at: fresh ? ipAtt!.updated_at : now });
    };
    const fail = async () => {
      await ipFail();
      const fails = (att?.fails || 0) + 1;
      await sb.from('password_attempts').upsert({ uid: key, fails: fails >= MAX_FAILS ? 0 : fails, locked_until: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MIN * 60000).toISOString() : null, updated_at: new Date().toISOString() });
      return json({ error: 'invalid' }, 403);
    };

    let found: { id: string; data: any } | null = null;
    if (isAdmin) {
      found = (await getUser('user_' + ident)) || (await getUser(LEGACY_ADMIN));
    } else {
      found = (await getUser('user_' + ident)) || (await getUser(ident));
      if (!found) {
        const { data: rows } = await sb.from('documents').select('id,data').eq('collection', 'users');
        const hit = (rows || []).find((r: any) => {
          const d = r.data || {};
          return String(d.username || '').toLowerCase() === ident || d.phone === ident || String(d.email || '').toLowerCase() === ident;
        });
        if (hit) found = { id: (hit as any).id, data: (hit as any).data };
      }
      if (found && found.data?.role === 'admin') found = null;
    }
    if (!found) return await fail();
    if (!hasCred(found.data)) return json({ error: 'no_credential', message: 'لا توجد كلمة مرور لهذا الحساب. يرجى مراجعة الإدارة لتعيين كلمة مرور.' }, 400);
    if (!(await check(found.data, pw))) return await fail();

    let rec = { ...found.data, uid: found.data.uid || found.id };
    // ترقية كلمة المرور النصية القديمة إلى تجزئة على الخادم
    if (!isHash(rec.passwordHash) && rec.password != null) {
      const { password: _drop, ...rest } = rec;
      rec = { ...rest, passwordHash: await hashPw(pw) };
      await sb.from('documents').upsert({ collection: 'users', id: found.id, data: rec, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
    }
    await sb.from('password_attempts').delete().eq('uid', key);
    return json({ ok: true, record: rec });
  } catch (e) {
    console.error('account_login_failed', String(e).slice(0, 200));
    return json({ error: 'server_error', message: 'خطأ في الخادم، حاول لاحقاً.' }, 500);
  }
});

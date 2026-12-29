// وسيط صور Cloudflare R2: يصدر رابط رفع مؤقتاً (S3 presigned PUT) لمحل أثبت هويته، ويخبره برابط العرض العام.
// القراءة لا تمرّ بهذه الدالة: الصور تُجلب مباشرة من رابط R2 العام (بلا استهلاك Supabase).
// لكل محل حساب Cloudflare خاص به: بياناته في جدول shop_r2 (يحفظها المدير من تطبيق الإدارة، والمفتاح السري مشفّر AES-GCM بـ SHOP_SECRETS_KEY).
//  config:   {action:'config', uid, passwordHash}        ← {ok, publicBase}
//  sign_put: {action:'sign_put', uid, passwordHash, pid}  ← {ok, url, publicBase}
// الشرط: للمحل بيانات R2 محفوظة وحسابه enableR2Images=true.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const SK = Deno.env.get('SHOP_SECRETS_KEY') || '';
const b64d = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function dec(v: unknown): Promise<string> {
  const s = String(v ?? '');
  if (!s.startsWith('enc:v1:')) return s;
  if (!SK) throw new Error('missing_secrets_key');
  const [i, c] = s.slice(7).split('.');
  const k = await crypto.subtle.importKey('raw', b64d(SK), 'AES-GCM', false, ['decrypt']);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(i) }, k, b64d(c)));
}
const LEGACY_ADMIN = 'admin_master_001', ADMIN_UID = 'user_tlfghlbtghlby@gmail.com';
const expiredAcct = (r: any) => !r?.isPermanent && !!r?.trialExpiresAt && new Date(r.trialExpiresAt).getTime() < Date.now(); // اشتراك منتهٍ
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const hex = (u: Uint8Array) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder();
const sha = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
const hmac = async (k: Uint8Array | string, m: string) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', typeof k === 'string' ? enc.encode(k) : k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(m)));

const hits = new Map<string, { t: number; n: number }>();
function allow(key: string, max: number): boolean {
  const now = Date.now(); let h = hits.get(key);
  if (!h || now - h.t > 60_000) { h = { t: now, n: 0 }; hits.set(key, h); }
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > 60_000) hits.delete(k);
  return ++h.n <= max;
}

/** رابط PUT موقّع (SigV4، منطقة auto) صالح 5 دقائق لمفتاح واحد فقط */
async function presignPut(ACCT: string, AK: string, SKEY: string, BUCKET: string, key: string): Promise<string> {
  const host = `${ACCT}.r2.cloudflarestorage.com`;
  const now = new Date(); const d = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); const day = d.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const path = `/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const q: [string, string][] = [['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'], ['X-Amz-Credential', `${AK}/${scope}`], ['X-Amz-Date', d], ['X-Amz-Expires', '300'], ['X-Amz-SignedHeaders', 'host']];
  const qs = q.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).sort().join('&');
  const canon = `PUT\n${path}\n${qs}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`;
  const sts = `AWS4-HMAC-SHA256\n${d}\n${scope}\n${await sha(canon)}`;
  let k = await hmac('AWS4' + SKEY, day); k = await hmac(k, 'auto'); k = await hmac(k, 's3'); k = await hmac(k, 'aws4_request');
  return `https://${host}${path}?${qs}&X-Amz-Signature=${hex(await hmac(k, sts))}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b: any; try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const uid = String(b?.uid || '').slice(0, 120), ph = b?.passwordHash, action = String(b?.action || '');
  if (!uid.startsWith('user_') || !isHash(ph)) return json({ error: 'denied' }, 403);
  const get = async (id: string) => ((await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle()).data as any)?.data;
  let rec = await get(uid); if (!rec && uid === ADMIN_UID) rec = await get(LEGACY_ADMIN);
  if (!rec || rec.isActive === false || !isHash(rec.passwordHash) || !same(rec.passwordHash, ph)) return json({ error: 'denied' }, 403);
  // الحد يُحسب بعد التحقق من الهوية: لا يستطيع غريب استهلاك حصة محل بمعرّف يدّعيه (البند 91)
  if (!allow(`r2:${uid}`, 600)) return json({ error: 'rate_limited' }, 429);
  if (uid !== ADMIN_UID && expiredAcct(rec)) return json({ error: 'expired' }, 403);
  if (rec.enableR2Images !== true) return json({ error: 'not_enabled' }, 403);
  const { data: r2 } = await sb.from('shop_r2').select('account_id,access_key_id,secret_access_key,bucket,public_base').eq('uid', uid).maybeSingle();
  if (!r2) return json({ error: 'not_configured' }, 503);
  const publicBase = String(r2.public_base).replace(/\/+$/, '') + '/';
  if (action === 'config') return json({ ok: true, publicBase });
  if (action === 'sign_put') {
    const pid = String(b?.pid || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100);
    if (!pid) return json({ error: 'bad_pid' }, 400);
    return json({ ok: true, url: await presignPut(r2.account_id, r2.access_key_id, await dec(r2.secret_access_key), r2.bucket, `${pid}.jpg`), publicBase });
  }
  return json({ error: 'bad_action' }, 400);
});

// وسيط برنامج «تسجيل الموظفين»: يقبل مفتاح التسجيل الذي يصدره صاحب المحل من برنامجه، ويقرأ/يكتب في سحابة المحل نفسه فقط:
//   - قراءة قائمة الموظفين (r_staff/employees: أسماء وتجزئة رموز، لا رموز صريحة)
//   - كتابة سجل الحضور (r_attendance/<تاريخ>_<موظف>: أوقات فقط، بلا صور)
// لا يصل إلى الفواتير ولا الزبائن ولا كلمة مرور الحساب. المفتاح = سرّ عشوائي؛ المخزّن في سحابة المحل تجزئته فقط، وإلغاؤه بحذفها.
//  {key, op:'ping'} | {key, op:'employees'} | {key, op:'punch', empId, date:'YYYY-MM-DD', time:'HH:MM', kind:'in'|'out', late}
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

// فك تشفير أسرار المحل (نفس آلية shop-auth)
const SK = Deno.env.get('SHOP_SECRETS_KEY') || '';
let _ck: CryptoKey | null = null;
const b64d = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function dec(v: unknown): Promise<string> {
  const s = String(v ?? '');
  if (!s.startsWith('enc:v1:')) return s;
  if (!SK) throw new Error('missing_secrets_key');
  if (!_ck) _ck = await crypto.subtle.importKey('raw', b64d(SK), 'AES-GCM', false, ['decrypt']);
  const [i, c] = s.slice(7).split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(i) }, _ck, b64d(c)));
}
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const expiredAcct = (r: any) => !r?.isPermanent && !!r?.trialExpiresAt && new Date(r.trialExpiresAt).getTime() < Date.now();
const ADMIN_UID = 'user_tlfghlbtghlby@gmail.com';
const sha256 = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (x) => x.toString(16).padStart(2, '0')).join('');

// المفتاح: MFK1-<base64url(JSON {u: uid, s: سر})>
function parseKey(k: unknown): { uid: string; secret: string } | null {
  const m = /^MFK1-([A-Za-z0-9_-]{20,400})$/.exec(String(k || '').trim());
  if (!m) return null;
  try {
    const b = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const j = JSON.parse(new TextDecoder().decode(b64d(b + '='.repeat((4 - (b.length % 4)) % 4))));
    const uid = String(j.u || ''), secret = String(j.s || '');
    return uid.startsWith('user_') && uid.length <= 120 && /^[0-9a-f]{64}$/.test(secret) ? { uid, secret } : null;
  } catch { return null; }
}

// جلسة الحساب التقني لسحابة المحل (يخزَّن آخر عميل في الذاكرة حتى قرب انتهائه)
const sessions = new Map<string, { cl: SupabaseClient; exp: number }>();
async function shopClient(uid: string, url: string, anon: string): Promise<SupabaseClient | null> {
  const hit = sessions.get(uid);
  if (hit && hit.exp > Date.now() + 60_000) return hit.cl;
  const { data: cr } = await sb.from('shop_auth_creds').select('email,password').eq('uid', uid).maybeSingle();
  if (!cr) return null;
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: (cr as any).email, password: await dec((cr as any).password) }) });
  if (!r.ok) return null;
  const j = await r.json();
  if (!j?.access_token) return null;
  const cl = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${j.access_token}` } } });
  sessions.set(uid, { cl, exp: Date.now() + Number(j.expires_in || 3600) * 1000 });
  return cl;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const k = parseKey(body?.key);
  if (!k) return json({ error: 'denied' }, 403);
  try {
    const { data: u } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', k.uid).maybeSingle();
    const rec: any = u ? (u as any).data : null;
    if (!rec || rec.isActive === false) return json({ error: 'denied' }, 403);
    if (k.uid !== ADMIN_UID && expiredAcct(rec)) return json({ error: 'denied' }, 403); // اشتراك منتهٍ: لا جلسة جديدة بالكلمة المخزّنة (البند 95)
    const cc = rec.cloud;
    const url = String(cc?.url || '').trim().replace(/\/+$/, '');
    const anon = String(cc?.anonKey || '').trim();
    if (!(cc?.enabled === true && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) && anon.length >= 20)) return json({ error: 'no_cloud' }, 404);
    const cl = await shopClient(k.uid, url, anon);
    if (!cl) return json({ error: 'not_ready' }, 409);

    // التحقق من المفتاح: تجزئته يجب أن تكون ضمن المفاتيح المسموحة التي يديرها صاحب المحل
    const { data: kd } = await cl.from('documents').select('data').eq('collection', 'r_staff').eq('id', 'keys').maybeSingle();
    const h = await sha256(k.secret);
    if (!((kd as any)?.data?.keys || []).some((x: any) => typeof x?.hash === 'string' && same(x.hash, h))) return json({ error: 'denied' }, 403);

    const op = String(body?.op || '');
    if (op === 'ping') return json({ ok: true });
    const { data: ed } = await cl.from('documents').select('data').eq('collection', 'r_staff').eq('id', 'employees').maybeSingle();
    const list: any[] = (ed as any)?.data?.list || [];
    if (op === 'employees') {
      const at = String((ed as any)?.data?.updatedAt || '');
      if (at && String(body.since || '') === at) return json({ ok: true, same: true }); // لم تتغير القائمة: رد صغير
      return json({ ok: true, list, at });
    }

    if (op === 'punch') {
      const empId = String(body.empId || '').slice(0, 80);
      const date = String(body.date || ''), time = String(body.time || ''), kind = body.kind;
      if (!list.some((e) => String(e.id) === empId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || (kind !== 'in' && kind !== 'out')) return json({ error: 'bad_request' }, 400);
      // نفس تحقق مسار RPC: نافذة التاريخ (آخر 14 يوماً حتى غدٍ، مع يوم إضافي لفرق التوقيت) ونطاق الساعة والدقيقة (البند 96)
      const dt = Date.parse(date + 'T00:00:00Z'); const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
      const hh = Number(time.slice(0, 2)), mm = Number(time.slice(3, 5));
      if (!Number.isFinite(dt) || new Date(dt).toISOString().slice(0, 10) !== date || dt < today - 14 * 86400_000 || dt > today + 2 * 86400_000 || hh > 23 || mm > 59) return json({ error: 'bad_request' }, 400);
      const id = `${date}_${empId}`;
      const { data: old } = await cl.from('documents').select('data').eq('collection', 'r_attendance').eq('id', id).maybeSingle();
      const prev: any = (old as any)?.data || {};
      const next: any = { id, empId, date, inAt: prev.inAt || '', outAt: prev.outAt || '', lateMin: Number(prev.lateMin) || 0, method: 'staff', updatedAt: new Date().toISOString() };
      if (kind === 'in') { if (!next.inAt || time < next.inAt) { next.inAt = time; next.lateMin = Math.max(0, Math.min(1440, Math.floor(Number(body.late) || 0))); } } else if (!next.outAt || time > next.outAt) next.outAt = time;
      const { error } = await cl.from('documents').upsert({ collection: 'r_attendance', id, data: next }, { onConflict: 'collection,id' });
      if (error) return json({ error: 'write_failed' }, 502);
      return json({ ok: true });
    }
    return json({ error: 'bad_request' }, 400);
  } catch (e) {
    console.error('staff_api_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

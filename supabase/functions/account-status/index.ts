// قراءة وثيقة الحساب من جهة الخادم بعد إثبات الهوية، بدل القراءة المباشرة لجدول الحسابات.
//  own:  {action:'own', uid, passwordHash}  ← يعيد وثيقة حساب صاحبها (الهوية = التجزئة المحفوظة في جلسة جهازه)
//  shop: {action:'shop', uid}               ← يعيد إعداد سحابة المحل العامة فقط (لصفحة فاحص الأسعار للزبائن)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const LEGACY_ADMIN = 'admin_master_001';
const ADMIN_UID = 'user_tlfghlbtghlby@gmail.com';
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function getUser(id: string): Promise<any | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', id).maybeSingle();
  return data ? (data as any).data : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const action = String(body?.action || 'own');
  const uid = String(body?.uid || '').slice(0, 120);
  if (!uid.startsWith('user_') && uid !== LEGACY_ADMIN) return json({ error: 'bad_input' }, 400);

  try {
    if (action === 'shop') {
      const rec = await getUser(uid);
      const cc = rec?.cloud;
      // SHOP_KEY_PUBLIC=false: لا يُسلَّم مفتاح سحابة المحل لأحد (فاحص الأسعار الجديد يمرّ عبر checker-proxy). يُفعَّل بعد تحديث النسخ المنصّبة.
      const hideKey = Deno.env.get('SHOP_KEY_PUBLIC') === 'false';
      const cloud = cc && cc.enabled === true && cc.url && cc.anonKey ? { enabled: true, url: String(cc.url), anonKey: hideKey ? '' : String(cc.anonKey), delta: cc.delta === true } : null;
      return json({ ok: true, cloud });
    }
    if (action === 'own') {
      const ph = String(body?.passwordHash || '');
      if (!isHash(ph)) return json({ error: 'denied' }, 403);
      let rec = await getUser(uid);
      if (!rec && uid === ADMIN_UID) rec = await getUser(LEGACY_ADMIN);
      if (!rec || !isHash(rec.passwordHash) || !same(rec.passwordHash, ph)) return json({ error: 'denied' }, 403);
      return json({ ok: true, record: { ...rec, uid: rec.uid || uid } });
    }
    return json({ error: 'bad_action' }, 400);
  } catch (e) {
    console.error('account_status_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

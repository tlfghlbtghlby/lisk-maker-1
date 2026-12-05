// دالة Supabase Edge: تسليم الشهادة المشتركة لفاحص الأسعار المحلي إلى المحلات المسجّلة فقط.
// الطلب POST JSON: { storeId: 'user_xxx' }  ->  { domain, cert, key, exp }
// النشر بدون التحقق من JWT (verify_jwt=false) لأن البرنامج يستدعيها بمفتاح anon؛ والتحقق يتم من وجود حساب المحل وتفعيله.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { /* ignore */ }
  const storeId = typeof body?.storeId === 'string' ? body.storeId.slice(0, 120) : '';
  if (!/^user_[A-Za-z0-9_.-]+$/.test(storeId)) return json({ error: 'bad_store' }, 400);

  // يجب أن يكون المحل حساباً موجوداً وفعّالاً
  const { data: u } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', storeId).maybeSingle();
  if (!u || (u.data as any)?.isActive === false) return json({ error: 'forbidden' }, 403);

  const { data: c } = await sb.from('shared_certs').select('domain,cert,key,exp').eq('id', 'price').maybeSingle();
  if (!c) return json({ error: 'not_ready' }, 404);
  if (Number(c.exp) < Date.now()) return json({ error: 'expired' }, 410);
  return json({ domain: c.domain, cert: c.cert, key: c.key, exp: Number(c.exp) });
});

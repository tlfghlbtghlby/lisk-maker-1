// عرض صور المواد المرفوعة على تليجرام لصفحة قارئ الأسعار (GET ?f=<file_id>).
// لا يُعرض إلا ما مساره photos/ (لا ملفات النسخ الاحتياطية). التوكن يبقى هنا فقط.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
let TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
let loadedAt = 0;
async function loadToken() {
  if (TOKEN || Date.now() - loadedAt < 60_000) return;
  loadedAt = Date.now();
  const { data } = await sb.from('tg_config').select('key, value').eq('key', 'bot_token').maybeSingle();
  if (data?.value) TOKEN = data.value;
}
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

// حد بسيط لكل جهاز (ذاكرة النسخة): 600 صورة في الدقيقة، لحماية حصة الاستدعاءات من الإغراق.
const hits = new Map<string, { t: number; n: number }>();
function allow(ip: string): boolean {
  const now = Date.now();
  let h = hits.get(ip);
  if (!h || now - h.t > 60_000) { h = { t: now, n: 0 }; hits.set(ip, h); }
  h.n++;
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > 60_000) hits.delete(k);
  return h.n <= 600;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'GET') return new Response('method_not_allowed', { status: 405, headers: cors });
  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'noip';
  if (!allow(ip)) return new Response('rate_limited', { status: 429, headers: cors });
  const f = new URL(req.url).searchParams.get('f') || '';
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(f)) return new Response('bad_request', { status: 400, headers: cors });
  await loadToken();
  if (!TOKEN) return new Response('not_configured', { status: 500, headers: cors });
  const gf = await fetch(`https://api.telegram.org/bot${TOKEN}/getFile?file_id=${encodeURIComponent(f)}`).then(r => r.json()).catch(() => null);
  const path: string = gf?.result?.file_path || '';
  if (!gf?.ok || !path.startsWith('photos/')) return new Response('not_found', { status: 404, headers: cors });
  const img = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${path}`);
  if (!img.ok) return new Response('not_found', { status: 404, headers: cors });
  return new Response(img.body, { status: 200, headers: { ...cors, 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } });
});

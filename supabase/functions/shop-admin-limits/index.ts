// دالة Supabase Edge: حدود الاستخدام التي يضبطها المدير العام (قراءة الصور بالذكاء الاصطناعي + بحث جوجل عن الباركود).
// نفس حماية shop-cloud-admin: كل طلب يلزمه المفتاح السري SHOP_ADMIN_KEY، والكتابة بصلاحية الخادم فقط.
// الوثائق نفسها التي تقرأها دوال الفرض: documents/config/ai_scan_limits و documents/config/barcode_web_limits.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}
const AI_DEFAULTS = { enabled: true, perStoreDaily: 40, globalLimit: 400, globalWindow: 'day' };
const clamp = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

async function getCfg(id: string) {
  const { data } = await sb.from('documents').select('data').eq('collection', 'config').eq('id', id).maybeSingle();
  return ((data as any)?.data ?? {}) as Record<string, unknown>;
}
async function putCfg(id: string, data: unknown) {
  const { error } = await sb.from('documents').upsert({ collection: 'config', id, data, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
  if (error) throw new Error('store_failed');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const adminKey = Deno.env.get('SHOP_ADMIN_KEY') || '';
  if (!adminKey || adminKey.length < 16) return json({ error: 'not_configured' }, 503);
  if (typeof body?.key !== 'string' || !safeEqual(body.key, adminKey)) {
    await new Promise((r) => setTimeout(r, 800));
    return json({ error: 'unauthorized' }, 401);
  }
  const action = String(body?.action || '');
  try {
    if (action === 'limits_get') {
      const ai = { ...AI_DEFAULTS, ...(await getCfg('ai_scan_limits')) } as any;
      let stats: unknown = null;
      try {
        const r = await sb.rpc('ai_scan_stats', { p_global_hours: ai.globalWindow === '5h' ? 5 : 24 });
        stats = r.data ?? null;
      } catch { /* الإحصاءات اختيارية */ }
      return json({ ok: true, ai, stats });
    }
    if (action === 'limits_set') {
      const kind = String(body?.kind || '');
      const v = body?.values || {};
      if (kind === 'ai') {
        const cur = await getCfg('ai_scan_limits');
        const next = { ...cur, enabled: v.enabled !== false, perStoreDaily: clamp(v.perStoreDaily, 1000), globalLimit: clamp(v.globalLimit, 20000), globalWindow: v.globalWindow === '5h' ? '5h' : 'day' };
        await putCfg('ai_scan_limits', next);
        return json({ ok: true, ai: next });
      }
      return json({ error: 'bad_kind' }, 400);
    }
    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('shop_admin_limits_failed', String(e).slice(0, 300));
    return json({ error: 'server_error' }, 500);
  }
});

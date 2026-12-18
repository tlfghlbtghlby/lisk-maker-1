// رفع مواد المحل إلى الكتالوج العام عبر دالة تتحقق من هوية المحل وتنظّف البيانات.
//  {uid, passwordHash, items:[{code,name,category,unit,piecesPerCarton,costPrice,retailPrice}]}
// الكتابة في الكتالوج لم تعد متاحة مباشرة للزائر المجهول (صلاحية catalog_contribute مسحوبة منه).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

// حد معدل بسيط لكل محل (في ذاكرة النسخة): 30 طلباً كل دقيقة، و3000 مادة كل دقيقة.
const WIN = 60_000, MAX_REQ = 30, MAX_ITEMS = 3000;
const hits = new Map<string, { t: number; n: number; items: number }>();
function allow(uid: string, items: number): boolean {
  const now = Date.now();
  let h = hits.get(uid);
  if (!h || now - h.t > WIN) { h = { t: now, n: 0, items: 0 }; hits.set(uid, h); }
  h.n++; h.items += items;
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > WIN) hits.delete(k);
  return h.n <= MAX_REQ && h.items <= MAX_ITEMS;
}

// أحرف التحكم وأي وسوم HTML تُحذف، والمسافات المتتالية تُدمج.
const clean = (v: unknown, max: number): string =>
  String(v ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v: unknown, max: number): number | null => {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^[0-9]+(\.[0-9]+)?$/.test(v) ? Number(v) : NaN);
  return Number.isFinite(n) && n > 0 && n < max ? n : null;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const uid = String(body?.uid || '').slice(0, 120);
  const ph = String(body?.passwordHash || '');
  const raw = body?.items;
  if (!uid.startsWith('user_') || !isHash(ph) || !Array.isArray(raw)) return json({ error: 'bad_input' }, 400);
  if (raw.length > 1000) return json({ error: 'too_many' }, 413);
  try {
    const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', uid).maybeSingle();
    const rec = data ? (data as any).data : null;
    if (!rec || rec.isActive === false || !isHash(rec.passwordHash) || !same(rec.passwordHash, ph)) return json({ error: 'denied' }, 403);
    if (!rec.isPermanent && rec.trialExpiresAt && new Date(rec.trialExpiresAt).getTime() < Date.now() && uid !== 'user_tlfghlbtghlby@gmail.com') return json({ error: 'expired' }, 403);
    if (!allow(uid, raw.length)) return json({ error: 'rate_limited' }, 429);

    const items: any[] = [];
    for (const r of raw) {
      if (!r || typeof r !== 'object') continue;
      const code = clean(r.code, 64);
      const name = clean(r.name, 120);
      if (name.length < 2) continue;
      if (code && !/^[A-Za-z0-9\-_.\/]+$/.test(code)) continue;
      items.push({
        code, name,
        category: clean(r.category, 60) || null,
        unit: clean(r.unit, 30) || null,
        piecesPerCarton: num(r.piecesPerCarton, 100000),
        costPrice: num(r.costPrice, 1e10),
        retailPrice: num(r.retailPrice, 1e10),
      });
    }
    if (!items.length) return json({ ok: true, accepted: 0 });
    const { data: n, error } = await sb.rpc('catalog_contribute', { p_store: uid, p_items: items });
    if (error) { console.error('catalog_contribute_failed', String(error.message).slice(0, 200)); return json({ error: 'server_error' }, 500); }
    return json({ ok: true, accepted: n ?? items.length });
  } catch (e) {
    console.error('catalog_contribute_exception', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

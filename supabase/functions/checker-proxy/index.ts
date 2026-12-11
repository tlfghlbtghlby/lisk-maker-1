// وسيط فاحص الأسعار العام: يقرأ كتالوج المحل من جهة الخادم ويعيد الحقول اللازمة للعرض فقط،
// ويمرّر دالتي الحجز العامتين (submit_reservation / lookup_customer_code). لا يعيد مفتاح سحابة المحل إطلاقاً.
//  doc: {action:'doc', store}          ← {ok, id, data}  (مواد بأسعارها بلا كلف ولا زبائن ولا شفتات)
//  rpc: {action:'rpc', store, fn, args} ← نتيجة الدالة (قائمة بيضاء)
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
  if (!SK || !v || v.startsWith('enc:v1:')) return v;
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

const RPC_ALLOW = new Set(['submit_reservation', 'lookup_customer_code']);
const SETTINGS_KEYS = [
  'storeName', 'enableCustomerPriceChecker', 'tgImageMap', 'cloudImgMap', 'cloudImgBase', 'checkerPlus', 'enableCheckerPlus', 'checkerShowCategories',
  'checkerStockMode', 'checkerRedMax', 'checkerYellowMax', 'checkerFallbackWholesale', 'checkerFallbackSuper', 'checkerFallbackSpecial',
  'enableWholesale', 'showSuperWholesale', 'showSpecialPrice', 'showOfferChips', 'promotions', 'enableWholesalePrice', 'enableSpecialPrice',
];
const TOP_FLAGS = ['enableCustomerPriceChecker', 'enableCheckerPlus', 'enableWholesalePrice', 'enableSpecialPrice', 'storeName'];
const PRODUCT_KEYS = ['id', 'barcode', 'code', 'name', 'productName', 'price', 'retailPrice', 'unitPrice', 'wholesalePrice', 'superWholesalePrice', 'specialPrice', 'stock', 'category'];
const ITEM_KEYS = ['code', 'barcode', 'productId', 'productName', 'name', 'unitPrice', 'price', 'retailPrice'];

const pick = (o: any, keys: string[]) => { const r: any = {}; if (o && typeof o === 'object') for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };

async function userRec(bare: string): Promise<any | null> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', 'user_' + bare).maybeSingle();
  return data ? (data as any).data : null;
}
const svcKeyCache = new Map<string, string>();
/** مفتاح الخدمة لمشروع المحل عبر رمز الإدارة المحفوظ (لا يتأثر بسياسة authenticated). null إن تعذّر. */
async function shopServiceKey(bare: string, ref: string): Promise<string | null> {
  const hit = svcKeyCache.get(ref);
  if (hit) return hit;
  try {
    const { data } = await sb.from('shop_cloud_secrets').select('access_token').eq('uid', 'user_' + bare).maybeSingle();
    const token = await dec((data as any)?.access_token);
    if (!token) return null;
    const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys?reveal=true`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const arr: any[] = await r.json();
    const k = (arr.find((x) => x.name === 'service_role') || arr.find((x) => x.type === 'secret'))?.api_key;
    if (k) svcKeyCache.set(ref, k);
    return k || null;
  } catch { return null; }
}
async function shopClient(rec: any, bare: string) {
  const c = rec?.cloud;
  const url = String(c?.url || '').trim().replace(/\/+$/, '');
  const anon = String(c?.anonKey || '').trim();
  const m = /^https:\/\/([a-z0-9-]+)\.supabase\.co$/i.exec(url);
  if (c?.enabled === true && m && anon.length >= 20) {
    const key = (await shopServiceKey(bare, m[1])) || anon;
    return createClient(url, key, { auth: { persistSession: false } });
  }
  return null;
}
const cleanStore = (s: unknown) => String(s || '').trim().replace(/^store_/, '').replace(/^user_/, '').slice(0, 120);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const action = String(body?.action || '');
  const bare = cleanStore(body?.store);
  if (!bare) return json({ error: 'bad_input' }, 400);
  try {
    const rec = await userRec(bare);
    const cl = (await shopClient(rec, bare)) || sb; // محل بلا سحابة خاصة: وثيقته في الرئيسية (تُقرأ بمفتاح الخدمة)

    if (action === 'doc') {
      const ids = Array.from(new Set([`store_${bare}`, `store_user_${bare}`, bare, `user_${bare}`]));
      for (const id of ids) {
        const { data, error } = await cl.from('documents').select('id,data').eq('collection', 'stores').eq('id', id).maybeSingle();
        if (error || !data || !(data as any).data) continue;
        const d: any = (data as any).data;
        const out: any = pick(d, TOP_FLAGS);
        out.settings = pick(d.settings, SETTINGS_KEYS);
        out.user = pick(d.user, ['enableCustomerPriceChecker', 'enableWholesalePrice', 'enableSpecialPrice']);
        out.products = Array.isArray(d.products) ? d.products.map((p: any) => pick(p, PRODUCT_KEYS)) : [];
        out.invoices = Array.isArray(d.invoices)
          ? d.invoices.map((inv: any) => ({ items: Array.isArray(inv?.items) ? inv.items.map((i: any) => pick(i, ITEM_KEYS)) : [] })).filter((i: any) => i.items.length)
          : [];
        return json({ ok: true, id: (data as any).id, data: out, hasCloud: cl !== sb });
      }
      return json({ ok: true, id: null, data: null, hasCloud: cl !== sb });
    }

    if (action === 'rpc') {
      const fn = String(body?.fn || '');
      if (!RPC_ALLOW.has(fn)) return json({ error: 'bad_fn' }, 400);
      const args = body?.args && typeof body.args === 'object' ? body.args : {};
      if (cleanStore(args.p_store) !== bare) return json({ error: 'bad_store' }, 400); // لا استهداف لمحل آخر
      const { data, error } = await cl.rpc(fn, args);
      if (error) return json({ error: 'rpc_failed', message: String(error.message || '').slice(0, 200) }, 400);
      return json({ ok: true, result: data });
    }
    return json({ error: 'bad_action' }, 400);
  } catch (e) {
    console.error('checker_proxy_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

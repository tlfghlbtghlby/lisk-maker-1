// وسيط فاحص الأسعار العام: يقرأ كتالوج المحل من جهة الخادم ويعيد الحقول اللازمة للعرض فقط،
// ويمرّر دالتي الحجز العامتين (submit_reservation / lookup_customer_code). لا يعيد مفتاح سحابة المحل إطلاقاً.
//  doc: {action:'doc', store}          ← {ok, id, data}  (مواد بأسعارها بلا كلف ولا زبائن ولا شفتات)
//  rpc: {action:'rpc', store, fn, args} ← نتيجة الدالة (قائمة بيضاء)
//  level_links: {action:'level_links', store, passwordHash} ← {ok, macs:{w,sw,sp}}  (لصاحب المحل فقط: رموز روابط الجملة/الخاص)
// أسعار الجملة وجملة الجملة والخاص لا تُرسل إلا لمن يحمل رمز المستوى الصحيح (HMAC من السر SHOP_SECRETS_KEY)؛ المفرد للجميع.
// CHECKER_LEGACY_LEVELS=1 (سر اختياري) يعيد السلوك القديم مؤقتاً أثناء إعادة طباعة الروابط.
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
  'storeName', 'enableCustomerPriceChecker', 'tgImageMap', 'cloudImgMap', 'cloudImgBase', 'checkerImgSource', 'checkerListUnits', 'checkerContactUrl', 'checkerTheme', 'checkerAbout', 'checkerLocation', 'checkerServices', 'checkerPlus', 'enableCheckerPlus', 'checkerShowCategories',
  'checkerStockMode', 'checkerRedMax', 'checkerYellowMax', 'checkerFallbackWholesale', 'checkerFallbackSuper', 'checkerFallbackSpecial',
  'enableWholesale', 'showSuperWholesale', 'showSpecialPrice', 'showOfferChips', 'promotions', 'enableWholesalePrice', 'enableSpecialPrice',
];
const TOP_FLAGS = ['enableCustomerPriceChecker', 'enableCheckerPlus', 'enableImageAutoLoad', 'enableWholesalePrice', 'enableSpecialPrice', 'storeName'];
const PRODUCT_KEYS = ['id', 'barcode', 'code', 'name', 'productName', 'price', 'retailPrice', 'unitPrice', 'stock', 'category', 'piecesPerCarton', 'piecesPerDozen', 'dozenLabel'];
const ITEM_KEYS = ['code', 'barcode', 'productId', 'productName', 'name', 'unitPrice', 'price', 'retailPrice'];

const pick = (o: any, keys: string[]) => { const r: any = {}; if (o && typeof o === 'object') for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };

/** إخفاء المخزون يُطبَّق هنا لا في الواجهة: 'none' (الافتراضي) لا يُرسل المخزون، و'colors' يُرسل رقماً بديلاً يعطي اللون نفسه فقط، و'count' يُرسل العدد. */
function maskStock(p: any, st: any): any {
  if (typeof p.stock !== 'number') { delete p.stock; return p; }
  const mode = st?.checkerStockMode;
  if (mode === 'count') return p;
  if (mode !== 'colors') { delete p.stock; return p; }
  const red = Number(st?.checkerRedMax) > 0 ? Number(st.checkerRedMax) : 5;
  const yellow = Number(st?.checkerYellowMax) > 0 ? Number(st.checkerYellowMax) : 20;
  const n = p.stock;
  p.stock = !(n > 0) ? 0 : n <= red ? red : n <= yellow ? yellow : Math.max(red, yellow) + 1; // رمادي / أحمر / أصفر / أخضر (نفس stockLevelOf في الواجهة)
  return p;
}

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

/** محل بمزامنة التغييرات فقط (cloud.delta): الإعدادات والمواد الحديثة في صفوف r_meta / r_products، والمستند الكبير نسخة قديمة. */
async function deltaOverlay(cl: any): Promise<{ settings: any | null; products: any[] | null }> {
  let settings: any = null;
  let products: any[] | null = null;
  try {
    const m = await cl.from('documents').select('id,data').eq('collection', 'r_meta').eq('id', 'settings').maybeSingle();
    const v = (m?.data as any)?.data;
    const sv = v && typeof v === 'object' && 'v' in v ? v.v : v;
    if (sv && typeof sv === 'object') settings = sv;
  } catch { /* نبقى على المستند */ }
  try {
    const list: any[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data: rows, error } = await cl.from('documents').select('id,data').eq('collection', 'r_products').order('id', { ascending: true }).range(from, from + 999);
      if (error) { list.length = 0; break; }
      for (const r of rows || []) { const x = (r as any).data; if (x && typeof x === 'object' && !x._deleted) list.push(x); }
      if (!rows || rows.length < 1000) { products = list.length ? list : null; break; }
    }
  } catch { /* نبقى على المستند */ }
  return { settings, products };
}
const cleanStore = (s: unknown) => String(s || '').trim().replace(/^store_/, '').replace(/^user_/, '').slice(0, 120);

const LEGACY_LEVELS = Deno.env.get('CHECKER_LEGACY_LEVELS') === '1';
let _hk: CryptoKey | null = null;
/** رمز مستوى السعر لمحل: HMAC ثابت (لا يُخزَّن). فارغ إن لم يتوفر السر. */
async function epochOf(bare: string): Promise<number> {
  const { data } = await sb.from('documents').select('data').eq('collection', 'checker_epoch').eq('id', bare).maybeSingle();
  const n = Math.floor(Number((data as any)?.data?.n));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
/** epoch=0 يعطي الرمز القديم نفسه (الروابط المطبوعة تبقى صالحة)؛ «تغيير الروابط» يرفع الرقم فتتوقف كل الروابط السابقة (البند 88). */
async function levelMac(bare: string, lv: string, epoch = 0): Promise<string> {
  if (!SK) return '';
  if (!_hk) _hk = await crypto.subtle.importKey('raw', b64d(SK), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const m = new Uint8Array(await crypto.subtle.sign('HMAC', _hk, new TextEncoder().encode(epoch > 0 ? `chk:${bare}:e${epoch}:${lv}` : `chk:${bare}:${lv}`)));
  return Array.from(m.slice(0, 12), (x) => x.toString(16).padStart(2, '0')).join('');
}
const same = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const isHash = (v: unknown): v is string => typeof v === 'string' && v.startsWith('pbkdf2$') && v.split('$').length === 4;

// ---- حدود الطلبات (ذاكرة النسخة): تحمي حصة الاستدعاءات من الإغراق. المحاولات الفاشلة لرمز الزبون تُحفظ في القاعدة.
const hits = new Map<string, { t: number; n: number }>();
function allow(key: string, max: number, winMs = 60_000): boolean {
  const now = Date.now();
  let h = hits.get(key);
  if (!h || now - h.t > winMs) { h = { t: now, n: 0 }; hits.set(key, h); }
  h.n++;
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > winMs) hits.delete(k);
  return h.n <= max;
}
async function ipKey(req: Request): Promise<string> {
  const raw = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'noip';
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ip:' + raw)));
  return Array.from(h.slice(0, 8), (x) => x.toString(16).padStart(2, '0')).join('');
}
const LOOKUP_MAX_MISS = 8, LOOKUP_LOCK_MIN = 15;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const action = String(body?.action || '');
  const bare = cleanStore(body?.store);
  if (!bare) return json({ error: 'bad_input' }, 400);
  const ip = await ipKey(req);
  if (!allow(`${action}:${ip}`, action === 'rpc' ? 30 : 90)) return json({ error: 'rate_limited' }, 429);
  try {
    const rec = await userRec(bare);
    // حساب موقوف أو منتهي الاشتراك: لا كتالوج ولا بحث زبائن ولا روابط (الفاحص المطفأ يبقى يعمل بقرار صاحبه ما دام اشتراكه ساريا) (87/89)
    if (rec && 'user_' + bare !== 'user_tlfghlbtghlby@gmail.com' && (rec.isActive === false || (!rec.isPermanent && !!rec.trialExpiresAt && Date.parse(rec.trialExpiresAt) < Date.now()))) {
      if (action === 'doc') return json({ ok: true, id: null, data: null, hasCloud: false, expired: true });
      return json({ error: 'expired' }, 403);
    }

    // رموز روابط المستويات: لصاحب المحل فقط (يُثبت هويته بتجزئة كلمة السر)
    if (action === 'level_links' || action === 'rotate_links') {
      const ph = String(body?.passwordHash || '');
      if (!rec || !isHash(rec.passwordHash) || !isHash(ph) || !same(rec.passwordHash, ph)) return json({ error: 'denied' }, 403);
      let ep = await epochOf(bare);
      if (action === 'rotate_links') {
        ep += 1;
        const { error } = await sb.from('documents').upsert({ collection: 'checker_epoch', id: bare, data: { n: ep }, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
        if (error) return json({ error: 'store_failed' }, 500);
      }
      return json({ ok: true, macs: { w: await levelMac(bare, 'w', ep), sw: await levelMac(bare, 'sw', ep), sp: await levelMac(bare, 'sp', ep) } });
    }

    const cl = (await shopClient(rec, bare)) || sb; // محل بلا سحابة خاصة: وثيقته في الرئيسية (تُقرأ بمفتاح الخدمة)

    if (action === 'doc') {
      // المستوى المطلوب + رمزه: بدون رمز صحيح لا يُرسل إلا سعر المفرد
      const lv = ['w', 'sw', 'sp'].includes(String(body?.level)) ? String(body.level) : '';
      const lk = String(body?.lk || '').slice(0, 40);
      let granted = '';
      if (lv && SK && same(lk, await levelMac(bare, lv, await epochOf(bare)))) granted = lv;
      const legacy = LEGACY_LEVELS; // بلا سر التشفير لا تُمنح أسعار الجملة (الفشل مغلق)
      const levelDenied = !!lv && !granted && !legacy;
      const keys = [...PRODUCT_KEYS];
      if (legacy || granted) keys.push('wholesalePrice');
      if (legacy || granted === 'sw') keys.push('superWholesalePrice');
      if (legacy || granted === 'sp') keys.push('specialPrice');
      const ids = Array.from(new Set([`store_${bare}`, `store_user_${bare}`, bare, `user_${bare}`]));
      const ovP = rec?.cloud?.delta === true && cl !== sb ? deltaOverlay(cl) : null; // بالتوازي مع قراءة المستند
      for (const id of ids) {
        const { data, error } = await cl.from('documents').select('id,data').eq('collection', 'stores').eq('id', id).maybeSingle();
        if (error || !data || !(data as any).data) continue;
        let d: any = (data as any).data;
        if (ovP) {
          const ov = await ovP;
          d = { ...d, ...(ov.settings ? { settings: ov.settings } : {}), ...(ov.products ? { products: ov.products } : {}) };
        }
        const out: any = pick(d, TOP_FLAGS);
        out.settings = pick(d.settings, SETTINGS_KEYS);
        // الصور على Cloudflare R2 الخاص بالمحل: الرابط من الخادم (لا من إعدادات المحل) ويُفعَّل بقرار المدير فقط
        if (rec?.enableR2Images === true) {
          const { data: r2 } = await sb.from('shop_r2').select('public_base').eq('uid', 'user_' + bare).maybeSingle();
          if (r2?.public_base) out.r2Base = String(r2.public_base).replace(/\/+$/, '') + '/';
        }
        out.user = pick(d.user, ['enableCustomerPriceChecker', 'enableWholesalePrice', 'enableSpecialPrice']);
        // الميزة معطّلة (من المدير أو المحل): لا مواد تُرسل أصلاً، وليس فقط إخفاؤها في الواجهة
        const on = [d.enableCustomerPriceChecker, d.settings?.enableCustomerPriceChecker, d.user?.enableCustomerPriceChecker].every((v) => v !== false);
        out.products = on && Array.isArray(d.products) ? d.products.map((p: any) => maskStock(pick(p, keys), out.settings)) : [];
        // مواد الفواتير: لا تُرسل إلا المواد غير الموجودة في قائمة المواد (محذوفة منها)، وبلا تكرار؛ بنفس مفتاح المطابقة في الواجهة
        const known = new Set<string>(out.products.map((p: any) => String(p.barcode || p.code || p.id || '').trim() || String(p.name || p.productName || 'مادة').trim()));
        const extra = new Map<string, any>();
        if (on && Array.isArray(d.invoices)) {
          for (const inv of d.invoices) for (const i of Array.isArray(inv?.items) ? inv.items : []) {
            const code = String(i?.code || i?.barcode || i?.productId || '').trim();
            const key = code || String(i?.productName || i?.name || '').trim();
            if (key && !known.has(key) && !extra.has(key) && extra.size < 3000) extra.set(key, pick(i, ITEM_KEYS));
          }
        }
        out.invoices = extra.size ? [{ items: Array.from(extra.values()) }] : [];
        return json({ ok: true, id: (data as any).id, data: out, hasCloud: cl !== sb, levelDenied });
      }
      return json({ ok: true, id: null, data: null, hasCloud: cl !== sb });
    }

    if (action === 'rpc') {
      const fn = String(body?.fn || '');
      if (!RPC_ALLOW.has(fn)) return json({ error: 'bad_fn' }, 400);
      const args = body?.args && typeof body.args === 'object' ? body.args : {};
      if (cleanStore(args.p_store) !== bare) return json({ error: 'bad_store' }, 400); // لا استهداف لمحل آخر
      // البند 103: الميزة تُفحص بحالتها الحالية: المدير أطفأها، أو صاحب المحل أطفأها في إعداداته (في المحلات ذات المزامنة الجديدة تُقرأ من r_meta لا من المستند القديم المجمّد)
      if (rec?.enableCheckerPlus === false) return json({ error: 'disabled' }, 403);
      if (rec?.cloud?.delta === true && cl !== sb) {
        try {
          const m = await cl.from('documents').select('data').eq('collection', 'r_meta').eq('id', 'settings').maybeSingle();
          const v = (m?.data as any)?.data;
          const sv = v && typeof v === 'object' && 'v' in v ? v.v : v;
          if (sv && typeof sv === 'object' && sv.checkerPlus !== true) return json({ error: 'disabled' }, 403);
        } catch { /* تعذّرت القراءة: نترك قرار الدالة كما كان */ }
      }
      if (fn === 'submit_reservation' && !allow(`resv:${ip}:${bare}`, 6)) return json({ error: 'rate_limited' }, 429);
      // تخمين رموز الزبائن: بعد عدة محاولات بلا نتيجة يُقفل الجهاز لهذا المحل 15 دقيقة (يُحفظ في القاعدة الرئيسية)
      const lkKey = fn === 'lookup_customer_code' ? `lk:${ip}:${bare}`.slice(0, 120) : '';
      let lkRow: any = null;
      if (lkKey) {
        const { data: a } = await sb.from('password_attempts').select('fails,locked_until,updated_at').eq('uid', lkKey).maybeSingle();
        lkRow = a;
        if (a?.locked_until && Date.parse(a.locked_until) > Date.now()) return json({ error: 'locked' }, 429);
      }
      const { data, error } = await cl.rpc(fn, args);
      if (error) return json({ error: 'rpc_failed', message: String(error.message || '').slice(0, 200) }, 400);
      if (lkKey && (!Array.isArray(data) || !data.length)) {
        const fresh = lkRow?.updated_at && Date.now() - Date.parse(lkRow.updated_at) < LOOKUP_LOCK_MIN * 60000;
        const n = (fresh ? (lkRow.fails || 0) : 0) + 1;
        const now = new Date().toISOString();
        await sb.from('password_attempts').upsert(n >= LOOKUP_MAX_MISS
          ? { uid: lkKey, fails: 0, locked_until: new Date(Date.now() + LOOKUP_LOCK_MIN * 60000).toISOString(), updated_at: now }
          : { uid: lkKey, fails: n, locked_until: null, updated_at: fresh ? lkRow.updated_at : now });
      }
      return json({ ok: true, result: data });
    }
    return json({ error: 'bad_action' }, 400);
  } catch (e) {
    console.error('checker_proxy_failed', String(e).slice(0, 200));
    return json({ error: 'server_error' }, 500);
  }
});

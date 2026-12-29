import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseUrl as MAIN_URL, supabaseAnonKey as MAIN_ANON } from '../supabaseConfig';

/**
 * سحابة مستقلة لكل محل (اختيارية ومغلقة افتراضياً).
 * إذا فُعّلت لمحل، تُقرأ وتُكتب وثيقة المحل (stores/store_<uid>) في مشروع Supabase الخاص به،
 * أما الحسابات وكلمات المرور والكتالوج فتبقى في السحابة الرئيسية. منطق المزامنة والدمج لا يتغير إطلاقاً:
 * فقط وجهة القراءة/الكتابة تتغير.
 */
export interface ShopCloudCfg { url: string; anonKey: string; enabled: boolean; /** مزامنة بالتغييرات فقط (تحتاج تعديل قاعدة المحل 5) */ delta?: boolean; }

const KEY = 'mufakir_shop_cloud_v1';
type CfgMap = Record<string, ShopCloudCfg>;

function load(): CfgMap { try { const r = JSON.parse(localStorage.getItem(KEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; } }
let cfgs: CfgMap = load();
const clients = new globalThis.Map<string, SupabaseClient>();
const listeners = new Set<() => void>();

const clean = (c: any): ShopCloudCfg | null => {
  if (!c || typeof c !== 'object') return null;
  const url = String(c.url || '').trim().replace(/\/+$/, '');
  const anonKey = String(c.anonKey || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || anonKey.length < 20) return null;
  return c.delta === true ? { url, anonKey, enabled: c.enabled === true, delta: true } : { url, anonKey, enabled: c.enabled === true };
};

// حسابات تُلزِم سحابة خاصة (كل حساب جديد): لا يُسمح لها بالتعامل مع وثيقة المحل في السحابة الرئيسية إطلاقاً
const RKEY = 'mufakir_shop_cloud_required_v1';
function loadReq(): Record<string, boolean> { try { const r = JSON.parse(localStorage.getItem(RKEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; } }
let required: Record<string, boolean> = loadReq();
export function setShopCloudRequired(uid: string, v: boolean) {
  if (!uid || !!required[uid] === !!v) return;
  const copy = { ...required };
  if (v) copy[uid] = true; else delete copy[uid];
  required = copy;
  try { localStorage.setItem(RKEY, JSON.stringify(required)); } catch { /* ignore */ }
}
/** هل وثيقة هذا المحل ممنوعة لأنها تلزم سحابة خاصة غير مفعّلة؟ (يمنع الرجوع للرئيسية بالخطأ) */
export function shopCloudBlocked(collection: string, docId: string): boolean {
  if (collection !== 'stores' || !docId.startsWith('store_')) return false;
  const uid = docId.slice(6);
  if (!required[uid]) return false;
  const c = cfgs[uid];
  return !c || !c.enabled;
}

/** هل مزامنة التغييرات فقط مفعّلة لهذه الوثيقة؟ (للمحلات ذات السحابة المستقلة المفعّلة فقط) */
export function shopDeltaFor(collection: string, docId: string): SupabaseClient | null {
  if (collection !== 'stores' || !docId.startsWith('store_')) return null;
  const c = cfgs[docId.slice(6)];
  return c && c.enabled && c.delta === true ? shopClientFor(collection, docId) : null;
}

export function getShopCloudCfg(uid: string): ShopCloudCfg | null { return cfgs[uid] || null; }

/** يحفظ إعداد محل في الذاكرة المحلية. يرجع true إذا تغيّر شيء فعلاً */
export function setShopCloudCfg(uid: string, raw: any): boolean {
  const next = clean(raw);
  const prev = cfgs[uid] || null;
  const same = JSON.stringify(prev) === JSON.stringify(next);
  if (same) return false;
  const copy = { ...cfgs };
  if (next) copy[uid] = next; else delete copy[uid];
  cfgs = copy;
  clients.delete(uid);
  if (!next || !prev || prev.url !== next.url) { toks.delete(uid); clearTimeout(timers.get(uid)); saveToks(); }
  try { localStorage.setItem(KEY, JSON.stringify(cfgs)); } catch { /* ignore */ }
  listeners.forEach((l) => l());
  return true;
}

export function shopClientFor(collection: string, docId: string): SupabaseClient | null {
  if (collection !== 'stores' || !docId.startsWith('store_')) return null;
  const uid = docId.slice(6);
  const c = cfgs[uid];
  if (!c || !c.enabled) return null;
  let cl = clients.get(uid);
  if (!cl) {
    cl = createClient(c.url, c.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: tokenFetch(uid) },
    });
    clients.set(uid, cl);
    void ensureShopAuth(uid); // يهيّئ رمز الدخول (للاستماع اللحظي أيضاً)؛ الفشل يُبقي المفتاح العام كما كان
  }
  return cl;
}

// ===== رمز دخول سحابة المحل (بدل الاعتماد على المفتاح العام وحده) =====
// shop-auth (الخادم) يتحقق من هوية صاحب الحساب ثم يعيد access/refresh token للحساب التقني للمحل.
// التجديد يتم مباشرة مع Auth سحابة المحل بـ refresh_token، وعند فشله نعود لـ shop-auth. أي فشل => نبقى على المفتاح العام.
interface Tok { access: string; refresh: string; exp: number }
const TKEY = 'mufakir_shop_tok_v1';
const toks = new globalThis.Map<string, Tok>();
const inflight = new globalThis.Map<string, Promise<string | null>>();
const timers = new globalThis.Map<string, any>();
const failUntil = new globalThis.Map<string, number>();
const failCount = new globalThis.Map<string, number>();
// رقم جيل الخروج: تجديد بدأ قبل تسجيل الخروج لا يُعيد حفظ الرموز بعده (البند 107)
let logoutGen = 0;
// فشل دائم (حساب موقوف، أو لا ربط للمزامنة): لا فائدة من التكرار السريع، ويُعرض لصاحب المحل نص واضح
const problems = new globalThis.Map<string, string>();
export const shopAuthProblem = (uid: string): string | null => problems.get(uid) || null;
const PERMANENT: Record<string, string> = {
  inactive: 'حسابك موقوف حالياً، لذلك توقفت المزامنة. تواصل مع الدعم.',
  no_token: 'المزامنة غير مكتملة الإعداد لحسابك. تواصل مع الدعم.',
};
(function loadToks() { try { const r = JSON.parse(localStorage.getItem(TKEY) || '{}'); for (const k of Object.keys(r || {})) if (r[k]?.refresh) toks.set(k, r[k]); } catch { /* ignore */ } })();
const saveToks = () => { try { const o: any = {}; toks.forEach((v, k) => { o[k] = v; }); localStorage.setItem(TKEY, JSON.stringify(o)); } catch { /* ignore */ } };

function ownerSession(uid: string): { passwordHash: string } | null {
  try {
    const s = JSON.parse(localStorage.getItem('active_client_session') || 'null');
    return s && s.uid === uid && typeof s.passwordHash === 'string' && s.passwordHash.startsWith('pbkdf2$') ? s : null;
  } catch { return null; }
}

function applyTok(uid: string, t: Tok) {
  toks.set(uid, t); saveToks();
  try { clients.get(uid)?.realtime.setAuth(t.access); } catch { /* ignore */ }
  clearTimeout(timers.get(uid));
  const wait = Math.max(30_000, t.exp * 1000 - Date.now() - 120_000);
  timers.set(uid, setTimeout(() => { void shopToken(uid, true); }, wait));
}

async function refreshWithAuth(uid: string, c: ShopCloudCfg, t: Tok): Promise<Tok | null> {
  try {
    const r = await fetch(`${c.url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: c.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: t.refresh }) });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.access_token ? { access: j.access_token, refresh: j.refresh_token, exp: Number(j.expires_at) || Math.floor(Date.now() / 1000) + Number(j.expires_in || 3600) } : null;
  } catch { return null; }
}

async function loginViaServer(uid: string): Promise<Tok | null> {
  const sess = ownerSession(uid);
  if (!sess) return null;
  try {
    const r = await fetch(`${MAIN_URL}/functions/v1/shop-auth`, { method: 'POST', headers: { apikey: MAIN_ANON, Authorization: `Bearer ${MAIN_ANON}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ uid, passwordHash: sess.passwordHash }) });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const m = PERMANENT[String(j?.error || '')]; if (m) problems.set(uid, m); return null; }
    problems.delete(uid);
    const s = j?.session;
    return s?.access_token ? { access: s.access_token, refresh: s.refresh_token, exp: Number(s.expires_at) || Math.floor(Date.now() / 1000) + Number(s.expires_in || 3600) } : null;
  } catch { return null; }
}

/** رمز الدخول الحالي للمحل (يجدّده أو يطلبه من الخادم)، أو null إن تعذّر فنبقى على المفتاح العام. */
export function shopToken(uid: string, force = false): Promise<string | null> {
  const c = cfgs[uid];
  if (!c || !c.enabled) return Promise.resolve(null);
  const cur = toks.get(uid);
  if (!force && cur && cur.exp * 1000 - Date.now() > 60_000) return Promise.resolve(cur.access);
  const running = inflight.get(uid);
  if (running) return running;
  if (!force && (failUntil.get(uid) || 0) > Date.now()) return Promise.resolve(cur && cur.exp * 1000 > Date.now() ? cur.access : null);
  const gen = logoutGen;
  const p = (async () => {
    let t: Tok | null = null;
    if (cur?.refresh) t = await refreshWithAuth(uid, c, cur);
    if (!t) t = await loginViaServer(uid);
    if (gen !== logoutGen) return null; // خرج المستخدم أثناء التجديد: نتجاهل النتيجة
    if (t) { failUntil.delete(uid); failCount.delete(uid); applyTok(uid, t); return t.access; }
    // تراجع تدريجي: 5 ثوانٍ ثم 15 ثم 60؛ والفشل الدائم 5 دقائق
    const n = (failCount.get(uid) || 0) + 1; failCount.set(uid, n);
    failUntil.set(uid, Date.now() + (problems.has(uid) ? 300_000 : n <= 1 ? 5_000 : n === 2 ? 15_000 : 60_000));
    return cur && cur.exp * 1000 > Date.now() ? cur.access : null;
  })().finally(() => { inflight.delete(uid); });
  inflight.set(uid, p);
  return p;
}
export const ensureShopAuth = (uid: string) => shopToken(uid);

/** عند تسجيل الخروج: نمسح رموز سحابة المحل من هذا الجهاز. */
export function clearShopTokens() {
  logoutGen++; inflight.clear();
  toks.clear(); failUntil.clear(); timers.forEach((t) => clearTimeout(t)); timers.clear();
  try { localStorage.removeItem(TKEY); } catch { /* ignore */ }
}

function tokenFetch(uid: string): typeof fetch {
  return async (input: any, init?: any) => {
    const tok = await shopToken(uid);
    // بلا رمز لا نتصل بالمفتاح العام (لا يملك صلاحية): يبقى المحل على نسخته المحلية وتُعاد المحاولة تلقائياً
    if (!tok) throw new TypeError(shopAuthProblem(uid) || 'تعذّر الاتصال بالمزامنة، ستُعاد المحاولة تلقائياً');
    const headers = new Headers(init?.headers || (typeof input !== 'string' && !(input instanceof URL) ? (input as Request).headers : undefined));
    headers.set('Authorization', `Bearer ${tok}`);
    return fetch(input, { ...(init || {}), headers });
  };
}

/** عميل مؤقت لاختبار إعداد قبل حفظه (لوحة الإدارة) */
export function makeShopClient(url: string, anonKey: string): SupabaseClient | null {
  const c = clean({ url, anonKey, enabled: true });
  return c ? createClient(c.url, c.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }) : null;
}

/** يجلب إعداد المحل من وثيقة حسابه في السحابة الرئيسية (الحقل cloud). يرجع true إذا تغيّر الوضع */
export async function refreshShopCloudCfg(uid: string, fetchUserDoc: () => Promise<any>, timeoutMs = 4000): Promise<boolean> {
  try {
    const doc: any = await Promise.race([fetchUserDoc(), new Promise((r) => setTimeout(() => r(undefined), timeoutMs))]);
    // مهلة أو خطأ شبكة أو حساب غير موجود: نبقى على آخر إعداد معروف ولا نغيّر الوجهة أبداً بالخطأ
    if (!doc || typeof doc !== 'object') return false;
    setShopCloudRequired(uid, doc.requiresCloud === true);
    return setShopCloudCfg(uid, doc.cloud);
  } catch { return false; }
}

/** هل مشروع المحل جاهز فعلاً (جدول documents موجود وقابل للقراءة بالمفتاح العام)؟ يُستعمل قبل التفعيل. */
export async function probeShopCloud(url: string, key: string): Promise<{ ok: boolean; reason?: string }> {
  const cl = makeShopClient(url, key);
  if (!cl) return { ok: false, reason: 'الرابط أو المفتاح غير صحيح' };
  try {
    const r = await cl.from('documents').select('id').limit(1);
    if (r.error) return { ok: false, reason: r.error.message };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, reason: e?.message || 'تعذر الاتصال' };
  }
}

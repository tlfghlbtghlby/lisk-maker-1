// دالة Supabase Edge: إدارة سحابات المحلات المستقلة (للمدير فقط).
// - save_token : يحفظ رمز وصول (Access Token) لمشروع Supabase الخاص بمحل (بعد التحقق منه).
// - status     : يعرض إصدار هيكل قاعدة كل محل مقابل آخر إصدار.
// - apply      : يرفع التعديلات المعلّقة (shop_schema_migrations) على كل المحلات (أو محل واحد). إن لم يوجد شيء يقول ذلك.
// - delete_token: يحذف الرمز المحفوظ.
// الحماية: كل طلب يلزمه المفتاح السري SHOP_ADMIN_KEY (سرّ في Supabase، ليس في الكود).
// الرموز تُخزَّن في جدول shop_cloud_secrets المقفل (RLS بلا سياسات: لا يصله إلا هذه الدالة).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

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
  if (!v || v.startsWith('enc:v1:')) return v;
  if (!SK) throw new Error('missing_secrets_key'); // لا نحفظ سرًّا نصًّا عاديًا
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

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

// حدّ محاولات مفتاح الإدارة: 8 خاطئة من جهاز واحد ثم قفل 30 دقيقة (يُحفظ العنوان مجزَّأً)
const ADMIN_MAX_FAILS = 8;
const ADMIN_LOCK_MIN = 30;
async function adminIpKey(req: Request): Promise<string | null> {
  const raw = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (!raw) return null;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('adm:' + raw)));
  return 'adm:' + Array.from(h.slice(0, 10)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** ينهي جلسات سحابة المحل لحساب (عبر shop-revoke). فشلها لا يُفشل العملية الأصلية. */
async function revokeShopSessions(uid: string): Promise<void> {
  try {
    const { data: kk } = await sb.from('tg_config').select('value').eq('key', 'revoke_key').maybeSingle();
    if (kk?.value) await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/shop-revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cron-key': String(kk.value) }, body: JSON.stringify({ action: 'user', uid }), signal: AbortSignal.timeout(8000) });
  } catch (e) { console.error('revoke_failed', String(e).slice(0, 120)); }
}
/** يفصل تيليجرام المحل ويلغي رموزه: kinds = أنواع المحادثات (store/images للمدير، customer للزبائن، rep للمندوبين). */
async function unlinkTelegram(uid: string, kinds: string[]): Promise<void> {
  if (!kinds.length) return;
  try {
    await sb.from('tg_chats').delete().eq('store_uid', uid).in('kind', kinds);
    await sb.from('tg_codes').delete().eq('store_uid', uid).in('kind', kinds);
  } catch (e) { console.error('tg_unlink_failed', String(e).slice(0, 120)); }
}

const refOf = (url: string): string | null => {
  const m = /^https:\/\/([a-z0-9-]+)\.supabase\.co\/?$/i.exec(String(url || '').trim());
  return m ? m[1].toLowerCase() : null;
};

async function inBatches<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

async function mgmt(ref: string, token: string, query: string): Promise<{ ok: boolean; status: number; data: any }> {
  // إعادة المحاولة عند أعطال بوابة Supabase المؤقتة (502/503/504) أو انقطاع الاتصال
  let last: { ok: boolean; status: number; data: any } = { ok: false, status: 0, data: 'no_response' };
  // نعيد المحاولة لاستعلامات القراءة فقط؛ تعديلات الهيكل لا تُكرَّر حتى لا تُنفَّذ مرتين
  const attempts = /^\s*select\b/i.test(query) ? 3 : 1;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(50000),
      });
      const text = await res.text();
      let data: any = text;
      try { data = JSON.parse(text); } catch { /* نص */ }
      last = { ok: res.ok, status: res.status, data };
      if (![502, 503, 504, 544].includes(res.status) && !/connection timeout|terminated/i.test(String(text).slice(0, 400))) return last;
    } catch (e) {
      last = { ok: false, status: 0, data: 'network: ' + String(e).slice(0, 120) };
    }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return last;
}

const errText = (r: { status: number; data: any }) => {
  const raw = typeof r.data === 'string' ? r.data : r.data?.message || JSON.stringify(r.data);
  if (/^\s*<!?(doctype|html)/i.test(String(raw))) return `(${r.status}) خدمة Supabase غير متاحة مؤقتاً، أعد المحاولة بعد دقائق`;
  return `(${r.status}) ${String(raw).slice(0, 300)}`;
};

async function currentVersion(ref: string, token: string): Promise<{ version: number; error?: string }> {
  const r = await mgmt(ref, token, 'select version from public.schema_info where id = 1');
  if (r.ok && Array.isArray(r.data) && r.data[0]) return { version: Number(r.data[0].version) || 0 };
  if (r.ok) return { version: 0 };                      // الجدول فارغ
  const msg = errText(r);
  if (/does not exist|schema_info/i.test(msg)) return { version: 0 }; // المشروع لم يُجهَّز بعد
  return { version: -1, error: msg };
}

async function loadMigrations(): Promise<{ version: number; name: string | null; sql: string }[]> {
  const { data } = await sb.from('shop_schema_migrations').select('version,name,sql').order('version', { ascending: true });
  return (data as any[]) || [];
}

async function shopInfo(uid: string) {
  const { data } = await sb.from('documents').select('data').eq('collection', 'users').eq('id', uid).maybeSingle();
  const d: any = data?.data;
  return { name: d?.storeName || d?.displayName || uid, cloud: d?.cloud || null };
}

async function applyOne(row: { uid: string; project_ref: string; access_token: string }, migs: { version: number; name: string | null; sql: string }[]) {
  const info = await shopInfo(row.uid);
  const cur = await currentVersion(row.project_ref, row.access_token);
  if (cur.version < 0) return { uid: row.uid, store: info.name, ok: false, error: cur.error, from: null, to: null, applied: [] as number[] };
  const pending = migrations_after(migs, cur.version);
  const applied: number[] = [];
  for (const m of pending) {
    const sql = `${m.sql}\n;\ninsert into public.schema_info (id, version) values (1, ${Number(m.version)}) on conflict (id) do update set version = excluded.version;`;
    const r = await mgmt(row.project_ref, row.access_token, sql);
    if (!r.ok) return { uid: row.uid, store: info.name, ok: false, error: `فشل التعديل رقم ${m.version}: ${errText(r)}`, from: cur.version, to: applied.length ? applied[applied.length - 1] : cur.version, applied };
    applied.push(m.version);
  }
  return { uid: row.uid, store: info.name, ok: true, from: cur.version, to: applied.length ? applied[applied.length - 1] : cur.version, applied };
}
const migrations_after = (migs: { version: number; name: string | null; sql: string }[], v: number) => migs.filter((m) => m.version > v);


// ---- إدارة حسابات الزبائن (للمدير فقط بمفتاح الإدارة): بديل عن الكتابة المباشرة من التطبيقات ----
const ADMIN_EMAIL = 'tlfghlbtghlby@gmail.com';
const PROTECTED_UIDS = new Set([`user_${ADMIN_EMAIL.toLowerCase()}`, 'admin_master_001']);
const RESERVED = new Set(['admin', 'admin_root', 'admin_master_001', ADMIN_EMAIL.toLowerCase(), ADMIN_EMAIL.toLowerCase().split('@')[0]]);
const FEATURE_KEYS = ['enableShifts','enableSalesReps','enableSupervisor','enableEmployee','enableCustomerPriceChecker','enableTelegram','enableModernDesign','enableWholesalePrice','enableSpecialPrice','enableAccounting','enableStaff','enableCheckerPlus','enableSessions'];
const EDITABLE_TEXT = ['displayName', 'storeName', 'phone'];

const b64 = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 210000 }, key, 256);
  return `pbkdf2$210000$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}
const stripUser = (r: any) => { if (!r) return r; const { password, passwordHash, ...rest } = r; return { ...rest, hasPassword: Boolean(passwordHash || password) }; };
async function getDoc(collection: string, id: string) {
  const { data } = await sb.from('documents').select('data').eq('collection', collection).eq('id', id).maybeSingle();
  return (data as any)?.data ?? null;
}
async function putDoc(collection: string, id: string, data: unknown) {
  const { error } = await sb.from('documents').upsert({ collection, id, data, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
  if (error) throw new Error('store_failed');
}
const cleanTimers = (t: any) => {
  const out: Record<string, any> = {};
  if (!t || typeof t !== 'object') return out;
  for (const k of FEATURE_KEYS) {
    const w = t[k]; if (!w || typeof w !== 'object') continue;
    const from = typeof w.from === 'string' && !isNaN(Date.parse(w.from)) ? w.from : undefined;
    const to = typeof w.to === 'string' && !isNaN(Date.parse(w.to)) ? w.to : undefined;
    if (from || to) out[k] = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  }
  return out;
};


// ---------- سحابة المحل: نقل وترحيل إلى نظام التغييرات (يعمل على الخادم لا على الهاتف) ----------
const ITEM_COLS = ['products', 'customers', 'invoices', 'shifts', 'payments'] as const;
const META_KEYS = ['settings', 'trash', 'tombstones', 'features', 'offers'] as const;
const TOMB_SECTION: Record<string, string> = { products: 'products', customers: 'customers', invoices: 'invoices', shifts: 'shifts' };
const DELTA_CHUNK = 100;

export function docCounts(d: any): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of ITEM_COLS) out[c] = Array.isArray(d?.[c]) ? d[c].length : 0;
  return out;
}

/** صفوف نظام التغييرات من وثيقة المحل الكاملة (ترحيل أول مرة: كل شيء يُكتب) */
export function buildDeltaRows(payload: any): { collection: string; id: string; data: any }[] {
  const rows: { collection: string; id: string; data: any }[] = [];
  const tombs: Record<string, Record<string, string>> = payload?.tombstones || {};
  for (const col of ITEM_COLS) {
    const arr: any[] = Array.isArray(payload?.[col]) ? payload[col] : [];
    const seen = new Set<string>();
    for (const it of arr) {
      if (!it || it.id === undefined || it.id === null) continue;
      const id = String(it.id);
      if (seen.has(id)) continue; // معرّف مكرر داخل الوثيقة: الأول يكفي (الجدول مفتاحه collection+id)
      seen.add(id);
      rows.push({ collection: `r_${col}`, id, data: it });
    }
    void TOMB_SECTION; void tombs;
  }
  for (const k of META_KEYS) {
    if (payload?.[k] === undefined) continue;
    rows.push({ collection: 'r_meta', id: k, data: { v: payload[k] } });
  }
  return rows;
}

const svcKeyCache = new Map<string, string>();
/** مفتاح service_role لمشروع المحل عبر رمز الإدارة المحفوظ (يُخزَّن في ذاكرة النسخة). null إن تعذّر. */
async function shopServiceKey(uid: string, ref: string): Promise<string | null> {
  const hit = svcKeyCache.get(ref);
  if (hit) return hit;
  try {
    const { data } = await sb.from('shop_cloud_secrets').select('access_token').eq('uid', uid).maybeSingle();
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

// عميل سحابة المحل للإدارة: بمفتاح الخدمة إن أمكن (لا يتأثر بسياسة authenticated)، وإلا بالمفتاح العام كما كان
async function shopClientOf(user: any, uid: string): Promise<{ cl: any; cfg: any } | null> {
  const c = user?.cloud;
  if (!c || !c.url || !c.anonKey) return null;
  const ref = refOf(String(c.url));
  if (!ref) return null;
  const key = (await shopServiceKey(uid, ref)) || String(c.anonKey);
  return { cl: createClient(String(c.url).replace(/\/+$/, ''), key, { auth: { persistSession: false } }), cfg: c };
}

async function readShopStoreDoc(cl: any, uid: string): Promise<any> {
  let lastErr = '';
  for (let i = 0; i < 3; i++) {
    const r = await cl.from('documents').select('data').eq('collection', 'stores').eq('id', `store_${uid}`).maybeSingle();
    if (!r.error) return r.data?.data ?? null;
    lastErr = r.error.message;
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  throw new Error(`تعذرت قراءة وثيقة المحل من سحابته: ${lastErr}`);
}

/** يقارن ما في وثيقة المحل بصفوف r_* في سحابته؛ يرجع الفروقات والمعرّفات الزائدة (بقايا قديمة) */
async function deltaVerify(cl: any, doc: any) {
  const want = docCounts(doc);
  const got: Record<string, number> = {};
  const extra: Record<string, string[]> = {};
  const missing: Record<string, number> = {};
  for (const c of ITEM_COLS) {
    const ids = new Set<string>((Array.isArray(doc?.[c]) ? doc[c] : []).filter((x: any) => x && x.id != null).map((x: any) => String(x.id)));
    let n = 0; const ex: string[] = []; const have = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const r = await cl.from('documents').select('id,data->>_deleted').eq('collection', `r_${c}`).order('id', { ascending: true }).range(from, from + 999);
      if (r.error) throw new Error(`تعذر فحص r_${c}: ${r.error.message}`);
      const page: any[] = r.data || [];
      for (const row of page) {
        if (String(row._deleted) === 'true') continue; // علامة حذف صريحة: ليست مادة حية
        n++; have.add(String(row.id));
        if (!ids.has(String(row.id))) ex.push(String(row.id));
      }
      if (page.length < 1000) break;
    }
    got[c] = n; extra[c] = ex;
    let miss = 0; for (const id of ids) if (!have.has(id)) miss++;
    missing[c] = miss;
  }
  const ok = ITEM_COLS.every((c) => extra[c].length === 0 && missing[c] === 0);
  return { ok, want, got, extra, missing };
}

const fmtCnt = (c: Record<string, number>) => `${c.invoices} فاتورة · ${c.products} مادة · ${c.customers} زبون · ${c.shifts} وردية · ${c.payments} دفعة`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }

  const adminKey = Deno.env.get('SHOP_ADMIN_KEY') || '';
  if (!adminKey || adminKey.length < 16) return json({ error: 'not_configured' }, 503);
  const ipk = await adminIpKey(req);
  if (ipk) {
    const { data: ia } = await sb.from('password_attempts').select('locked_until').eq('uid', ipk).maybeSingle();
    if ((ia as any)?.locked_until && Date.parse((ia as any).locked_until) > Date.now()) return json({ error: 'locked' }, 429);
  }
  if (typeof body?.key !== 'string' || !safeEqual(body.key, adminKey)) {
    if (ipk) await sb.rpc('pw_fail', { p_uid: ipk, p_max: ADMIN_MAX_FAILS, p_lock_min: ADMIN_LOCK_MIN, p_fresh_min: ADMIN_LOCK_MIN });
    await new Promise((r) => setTimeout(r, 800)); // إبطاء التخمين
    return json({ error: 'unauthorized' }, 401);
  }

  const action = String(body?.action || '');
  try {
    if (action === 'save_token') {
      const uid = String(body?.uid || '').slice(0, 120);
      const token = String(body?.accessToken || '').trim();
      if (!uid || token.length < 20) return json({ error: 'bad_input' }, 400);
      const info = await shopInfo(uid);
      const ref = refOf(info.cloud?.url);
      if (!ref) return json({ error: 'no_cloud_url', message: 'احفظ رابط سحابة المحل أولاً ثم أعد المحاولة.' }, 400);
      const t = await mgmt(ref, token, 'select 1 as ok');
      if (!t.ok) {
        // 401/403 = الرمز مرفوض فعلاً؛ غير ذلك (انتهاء مهلة 544، 5xx، انقطاع) = قاعدة المحل لا تستجيب وليس الرمز هو الخلل
        if (t.status === 401 || t.status === 403) return json({ error: 'token_rejected', message: `الرمز مرفوض من Supabase. ${errText(t)}` }, 400);
        return json({ error: 'cloud_unreachable', message: `قاعدة بيانات هذا المحل لا تستجيب الآن (وليس الرمز هو المشكلة غالباً). أعد تشغيل المشروع (Restart project) من لوحة Supabase ثم أعد المحاولة. ${errText(t)}` }, 400);
      }
      const { error } = await sb.from('shop_cloud_secrets').upsert({ uid, project_ref: ref, access_token: await enc(token), updated_at: new Date().toISOString() });
      if (error) return json({ error: 'store_failed' }, 500);
      return json({ ok: true, ref });
    }

    if (action === 'get_token') {
      // يُرجع الرمز المحفوظ للمدير فقط (بعد التحقق من مفتاح الإدارة أعلاه) ليُعرض في خانة الرمز
      const uid = String(body?.uid || '').slice(0, 120);
      const { data } = await sb.from('shop_cloud_secrets').select('access_token,project_ref').eq('uid', uid).maybeSingle();
      return json({ ok: true, accessToken: await dec(data?.access_token), ref: data?.project_ref || '' });
    }

    // ---- Cloudflare R2 الخاص بالمحل: الحفظ يفعّل للمحل صور R2 (عرض تلقائي)، والحذف يعيده لتخزين سحابة المحل (تنزيل بالضغط) ----
    if (action === 'r2_get' || action === 'r2_save' || action === 'r2_delete') {
      const uid = String(body?.uid || '').slice(0, 120);
      if (!uid) return json({ error: 'bad_input' }, 400);
      const setFlag = async (on: boolean) => { const u = await getDoc('users', uid); if (u) await putDoc('users', uid, { ...u, enableR2Images: on }); };
      if (action === 'r2_get') {
        const { data } = await sb.from('shop_r2').select('account_id,access_key_id,secret_access_key,bucket,public_base').eq('uid', uid).maybeSingle();
        return json({ ok: true, accountId: data?.account_id || '', accessKeyId: data?.access_key_id || '', hasSecret: !!data?.secret_access_key, secretAccessKey: data?.secret_access_key ? await dec(data.secret_access_key) : '', bucket: data?.bucket || '', publicBase: data?.public_base || '' });
      }
      if (action === 'r2_delete') { await sb.from('shop_r2').delete().eq('uid', uid); await setFlag(false); return json({ ok: true }); }
      const t = (v: unknown) => String(v ?? '').trim();
      const accountId = t(body?.accountId), accessKeyId = t(body?.accessKeyId), secret = t(body?.secretAccessKey), bucket = t(body?.bucket), publicBase = t(body?.publicBase).replace(/\/+$/, '');
      if (!/^[a-f0-9]{32}$/i.test(accountId)) return json({ error: 'bad_account_id' }, 400);
      if (!/^[A-Za-z0-9]{16,64}$/.test(accessKeyId)) return json({ error: 'bad_access_key' }, 400);
      if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(bucket)) return json({ error: 'bad_bucket' }, 400);
      if (!/^https:\/\/[A-Za-z0-9.-]+(\/[A-Za-z0-9._~\/-]*)?$/.test(publicBase)) return json({ error: 'bad_public_base' }, 400);
      const { data: old } = await sb.from('shop_r2').select('secret_access_key').eq('uid', uid).maybeSingle();
      if (secret.length > 0 && (secret.length < 30 || secret.length > 100)) return json({ error: 'bad_secret' }, 400);
      if (!secret && !old?.secret_access_key) return json({ error: 'bad_secret' }, 400); // أول حفظ يلزمه المفتاح السري؛ بعده يُترك فارغاً للإبقاء
      const { error } = await sb.from('shop_r2').upsert({
        uid, account_id: accountId.toLowerCase(), access_key_id: accessKeyId, secret_access_key: secret ? await enc(secret) : old!.secret_access_key,
        bucket, public_base: publicBase, updated_at: new Date().toISOString(),
      });
      if (error) return json({ error: 'store_failed' }, 500);
      await setFlag(true);
      return json({ ok: true });
    }

    if (action === 'save_creds' || action === 'get_creds') {
      // بيانات حسابات المحل (إيميل Supabase، إيميل Google Play، كلمة مرور Supabase): مقفلة بمفتاح الإدارة فقط
      const uid = String(body?.uid || '').slice(0, 120);
      if (!uid) return json({ error: 'bad_input' }, 400);
      if (action === 'get_creds') {
        const { data } = await sb.from('shop_admin_creds').select('supabase_email,play_email,supabase_password').eq('uid', uid).maybeSingle();
        return json({ ok: true, supabaseEmail: data?.supabase_email || '', playEmail: data?.play_email || '', supabasePassword: await dec(data?.supabase_password) });
      }
      const cut = (v: unknown) => String(v ?? '').slice(0, 300);
      const { error } = await sb.from('shop_admin_creds').upsert({
        uid, supabase_email: cut(body?.supabaseEmail), play_email: cut(body?.playEmail), supabase_password: await enc(cut(body?.supabasePassword)), updated_at: new Date().toISOString(),
      });
      if (error) return json({ error: 'store_failed' }, 500);
      return json({ ok: true });
    }

    // ---- حسابات الزبائن ----
    if (action === 'clients_list') {
      const { data } = await sb.from('documents').select('id,data').eq('collection', 'users');
      const list = ((data as any[]) || []).map((r) => stripUser(r.data)).filter(Boolean);
      return json({ ok: true, clients: list });
    }

    if (action === 'client_create') {
      const username = String(body?.username || '').trim().toLowerCase();
      const password = String(body?.password || '');
      if (!username || /[\s\/]/.test(username) || username.length > 60) return json({ error: 'bad_username', message: 'اسم المستخدم غير صالح.' }, 400);
      if (RESERVED.has(username)) return json({ error: 'reserved', message: 'هذا الاسم محجوز للنظام.' }, 400);
      if (password.length < 6) return json({ error: 'weak_password', message: 'يجب ألا تقل كلمة المرور عن 6 خانات.' }, 400);
      const uid = 'user_' + username;
      if (await getDoc('users', uid)) return json({ error: 'exists', message: 'اسم المستخدم مستخدم مسبقاً.' }, 409);
      const now = new Date();
      const rec = {
        uid, username,
        displayName: String(body?.displayName || username).slice(0, 120),
        storeName: String(body?.storeName || '').slice(0, 120),
        phone: String(body?.phone || '').slice(0, 40),
        passwordHash: await hashPassword(password),
        role: 'client', isActive: true, isPermanent: false,
        trialExpiresAt: new Date(now.getTime() + 3 * 86400000).toISOString(),
        createdAt: now.toISOString(),
        requiresCloud: true,
        // نظام التغييرات للسحابة الخاصة: مفعّل افتراضياً ويمكن إلغاؤه عند الإنشاء (يُستعمل كقيمة ابتدائية عند إعداد سحابة المحل)
        deltaPlanned: body?.delta !== false,
      };
      await putDoc('users', uid, rec);
      return json({ ok: true, client: stripUser(rec) });
    }

    if (action === 'client_update') {
      const uid = String(body?.uid || '').slice(0, 120);
      if (!uid || PROTECTED_UIDS.has(uid)) return json({ error: 'protected' }, 400);
      const cur = await getDoc('users', uid);
      if (!cur) return json({ error: 'not_found', message: 'الحساب غير موجود.' }, 404);
      const f = (body?.fields && typeof body.fields === 'object') ? body.fields : {};
      const next: any = { ...cur, updatedAt: new Date().toISOString() };
      for (const k of EDITABLE_TEXT) if (typeof f[k] === 'string') next[k] = f[k].slice(0, 120);
      if (typeof f.isActive === 'boolean') next.isActive = f.isActive;
      if (typeof f.isPermanent === 'boolean') next.isPermanent = f.isPermanent;
      if ('trialExpiresAt' in f) next.trialExpiresAt = f.trialExpiresAt && !isNaN(Date.parse(f.trialExpiresAt)) ? f.trialExpiresAt : null;
      if (next.isPermanent) next.trialExpiresAt = null;
      for (const k of FEATURE_KEYS) if (typeof f[k] === 'boolean') next[k] = f[k];
      if ('featureTimers' in f) next.featureTimers = cleanTimers(f.featureTimers);
      if ('deviceLimits' in f) {
        // حدود الأجهزة لكل نوع: أعداد صحيحة 0..999 فقط، وغير الموجود = بلا حد
        const dl: Record<string, number> = {};
        const src = (f.deviceLimits && typeof f.deviceLimits === 'object') ? f.deviceLimits : {};
        for (const k of ['android', 'web', 'windows']) {
          const raw = (src as any)[k];
          if (raw === null || raw === undefined || raw === '') continue;
          const n = Math.floor(Number(raw));
          if (Number.isFinite(n) && n >= 0) dl[k] = Math.min(999, n);
        }
        next.deviceLimits = dl;
      }
      if (f.cloud === null) delete next.cloud;
      else if (f.cloud && typeof f.cloud === 'object') next.cloud = { url: String(f.cloud.url || '').slice(0, 200), anonKey: String(f.cloud.anonKey || '').slice(0, 800), enabled: f.cloud.enabled === true, ...(f.cloud.delta === true ? { delta: true } : {}) };
      const pw = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (pw) {
        if (pw.length < 6) return json({ error: 'weak_password', message: 'يجب ألا تقل كلمة المرور عن 6 خانات.' }, 400);
        next.passwordHash = await hashPassword(pw); delete next.password;
      }
      await putDoc('users', uid, next);
      // خيارات إعادة التعيين (يرسلها تطبيق المدير، وغير المُرسَل = لا): قطع جلسات باقي الأجهزة، وفصل تيليجرام المدير/الزبائن
      if (pw) {
        if (body?.revokeSessions === true) await revokeShopSessions(uid);
        const kinds: string[] = [];
        if (body?.unlinkManagerTelegram === true) kinds.push('store', 'images');
        if (body?.unlinkCustomerTelegram === true) kinds.push('customer');
        await unlinkTelegram(uid, kinds);
      }
      // نسخ علامات الميزات ومددها إلى وثيقة المتجر ليراها التطبيق
      const store = await getDoc('stores', `store_${uid}`);
      if (store) {
        const patch: Record<string, unknown> = {};
        for (const k of FEATURE_KEYS) if (typeof next[k] === 'boolean') patch[k] = next[k];
        patch.featureTimers = next.featureTimers || {};
        await putDoc('stores', `store_${uid}`, { ...store, ...patch, settings: { ...(store.settings || {}), ...patch } });
      }
      return json({ ok: true, client: stripUser(next) });
    }

    if (action === 'client_extend') {
      const uid = String(body?.uid || '').slice(0, 120);
      const days = Math.floor(Number(body?.days));
      if (!uid || PROTECTED_UIDS.has(uid) || !(days > 0 && days <= 3650)) return json({ error: 'bad_input' }, 400);
      const cur = await getDoc('users', uid);
      if (!cur) return json({ error: 'not_found' }, 404);
      const base = cur.trialExpiresAt ? Date.parse(cur.trialExpiresAt) : Date.now();
      const start = Math.max(isNaN(base) ? Date.now() : base, Date.now());
      const next = { ...cur, isPermanent: false, trialExpiresAt: new Date(start + days * 86400000).toISOString(), updatedAt: new Date().toISOString() };
      await putDoc('users', uid, next);
      return json({ ok: true, client: stripUser(next) });
    }

    if (action === 'client_delete') {
      const uid = String(body?.uid || '').slice(0, 120);
      if (!uid || PROTECTED_UIDS.has(uid)) return json({ error: 'protected', message: 'لا يمكن حذف حساب المدير العام.' }, 400);
      // الحساب المحذوف يفقد كل دخول: نقطع جلسات سحابة المحل أولاً (تحتاج رمز الإدارة قبل حذفه)، ثم نفصل كل تيليجرام ونحذف سجلات الأجهزة
      await revokeShopSessions(uid);
      await unlinkTelegram(uid, ['store', 'images', 'customer', 'rep']);
      await sb.from('tg_stores').delete().eq('store_uid', uid);
      {
        // سجلات أجهزته فقط (البادئة وحدها قد تطابق حسابًا اسمه يمتد من اسمه، فنتحقق من userId)
        const { data: ss } = await sb.from('documents').select('id,data').eq('collection', 'sessions').like('id', `sess\\_${uid.replace(/[\\%_]/g, '\\$&')}\\_%`);
        const ids = (ss || []).filter((r: any) => r?.data?.userId === uid).map((r: any) => r.id);
        if (ids.length) await sb.from('documents').delete().eq('collection', 'sessions').in('id', ids);
      }
      await sb.from('shop_auth_creds').delete().eq('uid', uid);
      {
        // روابط الفروع وطلباتها وقيودها: المالك المحذوف لا يترك شيئًا يرثه من يُنشأ بنفس الاسم
        const like = `${uid.replace(/[\\%_]/g, '\\$&')}\\_\\_%`;
        await sb.from('documents').delete().eq('collection', 'branch_links').eq('id', uid);
        await sb.from('documents').delete().eq('collection', 'branch_requests').like('id', like);
        await sb.from('documents').delete().eq('collection', 'branch_requests').eq('data->>to', uid);
        await sb.from('documents').delete().eq('collection', 'branch_ledger').like('id', like);
      }
      await sb.from('documents').delete().eq('collection', 'users').eq('id', uid);
      await sb.from('documents').delete().eq('collection', 'stores').eq('id', `store_${uid}`);
      await sb.from('shop_cloud_secrets').delete().eq('uid', uid);
      await sb.from('shop_admin_creds').delete().eq('uid', uid);
      return json({ ok: true });
    }

    if (action === 'delete_token') {
      const uid = String(body?.uid || '').slice(0, 120);
      await sb.from('shop_cloud_secrets').delete().eq('uid', uid);
      return json({ ok: true });
    }

    if (action === 'status' || action === 'apply') {
      const only = body?.uid ? String(body.uid).slice(0, 120) : null;
      let q = sb.from('shop_cloud_secrets').select('uid,project_ref,access_token').order('uid', { ascending: true });
      if (only) q = q.eq('uid', only);
      const { data: allRows0 } = await q;
      const allRows = await Promise.all(((allRows0 as any[]) || []).map(async (r) => ({ ...r, access_token: await dec(r.access_token) })));
      // دفعات: يرسل التطبيق offset/limit فنعالج جزءاً فقط ونعيد next للدفعة التالية (بلا offset/limit نعالج الكل كما قبل)
      const total = ((allRows as any[]) || []).length;
      const hasPage = body?.limit !== undefined;
      const offset = Math.max(0, Math.floor(Number(body?.offset)) || 0);
      const limit = Math.max(1, Math.min(50, Math.floor(Number(body?.limit)) || 20));
      const rows = hasPage ? ((allRows as any[]) || []).slice(offset, offset + limit) : allRows;
      const next = hasPage && offset + limit < total ? offset + limit : null;
      // تعديل اسمه يبدأ بـ [HOLD] لا يُرفع إلا على محل محدّد بالاسم (يوقف الرفع الجماعي عنده وما بعده كي لا يُتخطّى)
      const migsAll = await loadMigrations();
      const hold = only ? undefined : migsAll.find((m) => String(m.name || '').startsWith('[HOLD]'));
      const migs = hold ? migsAll.filter((m) => m.version < hold.version) : migsAll;
      const latest = migs.length ? migs[migs.length - 1].version : 0;
      const list = (rows as any[]) || [];
      if (!list.length) return json({ ok: true, latest, total, next: null, shops: [], results: [], changed: 0, failed: 0, message: 'لا يوجد محل له رمز وصول محفوظ.' });

      if (action === 'status') {
        // نفحص المحلات بالتوازي (5 معاً) بدل واحداً بعد واحد
        const shops = await inBatches(list, 5, async (row: any) => {
          const info = await shopInfo(row.uid);
          const cur = await currentVersion(row.project_ref, row.access_token);
          return { uid: row.uid, store: info.name, version: cur.version < 0 ? null : cur.version, pending: cur.version < 0 ? null : migrations_after(migs, cur.version).length, error: cur.error };
        });
        return json({ ok: true, latest, total, next, shops });
      }

      const results = await inBatches(list, 5, (row: any) => applyOne(row, migs));
      const changed = results.filter((r) => r.applied.length > 0).length;
      const failed = results.filter((r) => !r.ok).length;
      return json({
        ok: true, latest, total, next, results, changed, failed,
        message: failed ? `فشل ${failed} محل، راجع التفاصيل.` : changed ? `رُفعت التعديلات على ${changed} محل.` : 'ليس هناك تعديلات نحتاج إلى رفعها.',
      });
    }
    // ---- إصدارات التطبيق (يظهر للزبائن زر التحديث إذا كان إصدارهم أقل) ----
    if (action === 'alerts_list') {
      // تحذيرات سحابات المحلات التي لم تردّ على الفحص اليومي (تُغلق تلقائياً عند أول رد ناجح)
      const { data } = await sb.from('shop_cloud_alerts').select('uid,store,first_failed_at,last_failed_at,fail_count,last_error').is('resolved_at', null).order('first_failed_at', { ascending: true });
      return json({ ok: true, alerts: data || [] });
    }
    if (action === 'get_release') {
      const { data } = await sb.from('system_settings').select('latest_version,update_url_android,update_url_windows,update_message,min_required_version,changelog').eq('id', 'global_config').maybeSingle();
      return json({ ok: true, release: data || null });
    }
    if (action === 'set_release') {
      const ver = String(body?.version || '').trim();
      if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ver)) return json({ error: 'bad_version', message: 'الإصدار بصيغة 2.3.0' }, 400);
      const okUrl = (u: unknown) => { const t = String(u || '').trim(); return !t ? null : /^https:\/\/[^\s]{4,500}$/i.test(t) ? t : undefined; };
      const ua = okUrl(body?.urlAndroid), uw = okUrl(body?.urlWindows);
      if (ua === undefined || uw === undefined) return json({ error: 'bad_url', message: 'الرابط يجب أن يبدأ بـ https://' }, 400);
      const notes: string[] = Array.isArray(body?.notes) ? body.notes.map((x: unknown) => String(x).trim().slice(0, 200)).filter(Boolean).slice(0, 12) : [];
      const { data: cur } = await sb.from('system_settings').select('changelog').eq('id', 'global_config').maybeSingle();
      let cl: any[] = Array.isArray((cur as any)?.changelog) ? (cur as any).changelog.filter((e: any) => e && e.version) : [];
      const today = new Date().toISOString().slice(0, 10);
      cl = cl.filter((e) => e.version !== ver).map((e) => (e.title === 'الإصدار الحالي' ? { ...e, title: 'الإصدار السابق' } : e));
      cl.unshift({ date: today, version: ver, title: 'الإصدار الحالي', notes });
      const patch: Record<string, unknown> = { latest_version: ver, update_url_android: ua, update_url_windows: uw, changelog: cl.slice(0, 30), latest_released_at: new Date().toISOString() };
      const { error } = await sb.from('system_settings').update(patch).eq('id', 'global_config');
      if (error) return json({ error: 'save_failed', message: String(error.message).slice(0, 200) }, 500);
      return json({ ok: true, version: ver });
    }

    // ---------- الجلسات والأجهزة (لوحة الإدارة تقرأها عبر الخادم) ----------
    if (action === 'sessions_list') {
      const uid = body?.uid ? String(body.uid).slice(0, 120) : null;
      const out: any[] = [];
      for (let from = 0; ; from += 1000) {
        let q = sb.from('documents').select('id,data').eq('collection', 'sessions').order('id', { ascending: true }).range(from, from + 999);
        if (uid) q = q.like('id', `sess_${uid}\\_%`);
        const { data } = await q;
        const page: any[] = (data as any[]) || [];
        for (const r of page) {
          const d = r.data || {};
          if (uid && d.userId !== uid) continue;
          out.push({ id: r.id, userId: d.userId, deviceName: d.deviceName, platform: d.platform || null, appVersion: d.appVersion || null, supportsDelta: d.supportsDelta === true, lastActive: d.lastActive, terminated: d.terminated === true, os: d.os || null });
        }
        if (page.length < 1000) break;
      }
      return json({ ok: true, sessions: out });
    }

    if (action === 'session_terminate') {
      const id = String(body?.id || '').slice(0, 200);
      if (!id.startsWith('sess_')) return json({ error: 'bad_input' }, 400);
      const cur = await getDoc('sessions', id);
      if (!cur) return json({ error: 'not_found' }, 404);
      await putDoc('sessions', id, { ...cur, terminated: true, terminatedAt: new Date().toISOString() });
      return json({ ok: true });
    }

    // ---------- حدود قراءة الصور بالذكاء الاصطناعي ----------
    if (action === 'ai_limits_get') {
      const cfg = (await getDoc('config', 'ai_scan_limits')) || {};
      let stats: any = null;
      try { const r = await sb.rpc('ai_scan_stats', { p_global_hours: cfg.globalWindow === '5h' ? 5 : 24 }); stats = r.data ?? null; } catch { /* */ }
      return json({ ok: true, limits: cfg, stats });
    }

    if (action === 'ai_limits_set') {
      const cur = (await getDoc('config', 'ai_scan_limits')) || {};
      const next: any = { ...cur };
      const clamp = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
      if (typeof body?.enabled === 'boolean') next.enabled = body.enabled;
      if (body?.perStoreDaily !== undefined) next.perStoreDaily = clamp(body.perStoreDaily, 1000);
      if (body?.globalLimit !== undefined) next.globalLimit = clamp(body.globalLimit, 20000);
      if (body?.globalWindow === 'day' || body?.globalWindow === '5h') next.globalWindow = body.globalWindow;
      if (body?.uid) {
        const per = { ...(cur.perStore || {}) };
        const uid = String(body.uid).slice(0, 120);
        const enabled = body.storeEnabled !== false;
        const hasDaily = body.storeDaily !== undefined && body.storeDaily !== null && body.storeDaily !== '';
        if (enabled && !hasDaily) delete per[uid];
        else per[uid] = { enabled, ...(hasDaily ? { daily: clamp(body.storeDaily, 1000) } : {}) };
        next.perStore = per;
      }
      await putDoc('config', 'ai_scan_limits', next);
      return json({ ok: true, limits: next });
    }

    // ---------- سحابة المحل المستقلة ----------
    if (action === 'shop_test') {
      const uid = String(body?.uid || '').slice(0, 120);
      const user = await getDoc('users', uid);
      const sc = await shopClientOf(user, uid);
      if (!sc) return json({ ok: false, message: 'لم تُحفظ بيانات سحابة (رابط ومفتاح) لهذا المحل.' });
      const t = await sc.cl.from('documents').select('id').limit(1);
      if (t.error) return json({ ok: false, message: `الاتصال فشل: ${t.error.message}` });
      const si = await sc.cl.from('schema_info').select('version').eq('id', 1).maybeSingle();
      const sq = await sc.cl.from('documents').select('seq').limit(1);
      return json({ ok: true, schemaVersion: si.data?.version ?? null, deltaReady: !sq.error, enabled: sc.cfg.enabled === true, delta: sc.cfg.delta === true });
    }

    if (action === 'shop_migrate') {
      // نسخ وثيقة المحل من السحابة الرئيسية إلى سحابته الخاصة مع تحقق من تطابق الأعداد
      const uid = String(body?.uid || '').slice(0, 120);
      const user = await getDoc('users', uid);
      const sc = await shopClientOf(user, uid);
      if (!sc) return json({ ok: false, message: 'لم تُحفظ بيانات سحابة لهذا المحل.' }, 400);
      const src = await getDoc('stores', `store_${uid}`);
      if (!src) return json({ ok: false, message: 'لا توجد بيانات لهذا المحل في السحابة الرئيسية: المحل جديد ولا حاجة للنسخ. انتقل مباشرة لتفعيل نظام التغييرات.' }, 400);
      const before = docCounts(src);
      // حماية: لا نكتب فوق سحابة محل تعمل بنظام التغييرات، ولا فوق سحابة فيها بيانات أحدث إلا بتأكيد صريح (force)
      if (sc.cfg.delta === true) return json({ ok: false, blocked: true, message: 'هذا المحل يعمل بنظام التغييرات؛ النسخ من الرئيسية قد يمحو بياناته. أوقف نظام التغييرات أولاً إن كنت متأكداً.' }, 400);
      if (body?.force !== true) {
        const cur = await readShopStoreDoc(sc.cl, uid).catch(() => null);
        if (cur) {
          const curCnt = docCounts(cur);
          const tNew = Date.parse(String(cur.updatedAt || '')) || 0, tSrc = Date.parse(String(src.updatedAt || '')) || 0;
          const hasData = Object.values(curCnt as Record<string, number>).some((n) => Number(n) > 0);
          if (hasData && (tNew > tSrc || JSON.stringify(curCnt) !== JSON.stringify(before))) {
            return json({ ok: false, needForce: true, current: curCnt, source: before, message: `سحابة المحل فيها بيانات ${tNew > tSrc ? 'أحدث' : 'مختلفة'} (${fmtCnt(curCnt)}) عن نسخة الرئيسية (${fmtCnt(before)}). النسخ سيكتب فوقها.` });
          }
        }
      }
      const up = await sc.cl.from('documents').upsert({ collection: 'stores', id: `store_${uid}`, data: src, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
      if (up.error) return json({ ok: false, message: `فشل الرفع إلى سحابة المحل: ${up.error.message}` }, 400);
      const back = await readShopStoreDoc(sc.cl, uid);
      const after = docCounts(back);
      const same = JSON.stringify(before) === JSON.stringify(after);
      return json({ ok: same, before, after, message: same ? `نُقلت وتطابقت ✅ (${fmtCnt(after)})` : `عدم تطابق! الأصل: ${fmtCnt(before)} / الجديد: ${fmtCnt(after)}. لا تفعّل.` });
    }

    if (action === 'delta_migrate') {
      const uid = String(body?.uid || '').slice(0, 120);
      const user = await getDoc('users', uid);
      const sc = await shopClientOf(user, uid);
      if (!sc) return json({ ok: false, message: 'لم تُحفظ بيانات سحابة لهذا المحل.' }, 400);
      const chk = await sc.cl.from('documents').select('seq').limit(1);
      if (chk.error) return json({ ok: false, message: 'قاعدة المحل لم تُجهَّز لنظام التغييرات (التعديل 5 غير مطبَّق). نفّذ «رفع تعديلات السحابات» أولاً.' }, 400);
      const doc = await readShopStoreDoc(sc.cl, uid);
      if (!doc) {
        // لا وثيقة في سحابة المحل: إن لم تكن له بيانات في الرئيسية أيضاً فهو محل جديد بلا بيانات (لا شيء لترحيله وليس خطأً)
        if (!(await getDoc('stores', `store_${uid}`))) return json({ ok: true, empty: true, message: 'المحل جديد ولا توجد له بيانات بعد، فلا شيء لترحيله. اضغط «تفعيل نظام التغييرات» مباشرة.' });
        return json({ ok: false, message: 'لا توجد وثيقة للمحل في سحابته لكن له بيانات في السحابة الرئيسية. اضغط «نسخ بيانات المحل إلى سحابته» أولاً ثم أعد الترحيل.' }, 400);
      }
      const rows = buildDeltaRows(doc);
      // مهلة الدالة محدودة: نكتب على دفعات زمنية ونعيد next ليكمل التطبيق من حيث توقفنا (الكتابة upsert فتتكرر بأمان)
      const startAt = Math.max(0, Math.floor(Number(body?.offset)) || 0);
      const t0 = Date.now();
      let pushed = startAt;
      for (let i = startAt; i < rows.length; i += DELTA_CHUNK) {
        if (Date.now() - t0 > 80000) return json({ ok: false, partial: true, next: i, pushed: i, total: rows.length, message: `جارٍ الترحيل… ${i} من ${rows.length}` });
        const chunk = rows.slice(i, i + DELTA_CHUNK);
        const r = await sc.cl.from('documents').upsert(chunk, { onConflict: 'collection,id' });
        if (r.error) return json({ ok: false, pushed, message: `فشل الترحيل بعد ${pushed} صف: ${r.error.message}. لم يُفعَّل شيء، ويمكن إعادة المحاولة.` }, 400);
        pushed = Math.min(rows.length, i + chunk.length);
      }
      const v = await deltaVerify(sc.cl, doc);
      const bad = ITEM_COLS.filter((c) => v.extra[c].length || v.missing[c]);
      return json({
        ok: v.ok, pushed, want: v.want, got: v.got, extra: v.extra, missing: v.missing,
        message: v.ok ? `تطابقت الأعداد ✅ (${fmtCnt(v.want)}). يمكنك الآن التفعيل.`
          : `عدم تطابق في: ${bad.map((c) => `${c} (الأصل ${v.want[c]} / الجديد ${v.got[c]}${v.extra[c].length ? `، زائد ${v.extra[c].length}` : ''}${v.missing[c] ? `، ناقص ${v.missing[c]}` : ''})`).join('، ')}. لا تفعّل.`,
      });
    }

    if (action === 'delta_cleanup') {
      // حذف الصفوف الزائدة (بقايا ترحيل قديم) التي ليست في وثيقة المحل. يُرجع ما حُذف.
      const uid = String(body?.uid || '').slice(0, 120);
      const user = await getDoc('users', uid);
      const sc = await shopClientOf(user, uid);
      if (!sc) return json({ ok: false, message: 'لم تُحفظ بيانات سحابة لهذا المحل.' }, 400);
      if (sc.cfg.delta === true) return json({ ok: false, message: 'التغييرات مفعّلة: أوقفها أولاً قبل التنظيف.' }, 400);
      const doc = await readShopStoreDoc(sc.cl, uid);
      if (!doc) return json({ ok: false, message: 'لا توجد وثيقة للمحل.' }, 400);
      const v = await deltaVerify(sc.cl, doc);
      const removed: Record<string, number> = {};
      for (const c of ITEM_COLS) {
        removed[c] = 0;
        for (let i = 0; i < v.extra[c].length; i += 100) {
          const ids = v.extra[c].slice(i, i + 100);
          const r = await sc.cl.from('documents').delete().eq('collection', `r_${c}`).in('id', ids);
          if (r.error) return json({ ok: false, removed, message: `فشل الحذف: ${r.error.message}` }, 400);
          removed[c] += ids.length;
        }
      }
      return json({ ok: true, removed, message: 'حُذفت الصفوف الزائدة. أعد «ترحيل إلى نظام التغييرات» للتحقق.' });
    }

    if (action === 'delta_set') {
      // التفعيل يُرفض ما لم تتطابق الأعداد الآن (التحقق على الخادم لا على الواجهة)
      const uid = String(body?.uid || '').slice(0, 120);
      const on = body?.on === true;
      const user = await getDoc('users', uid);
      const sc = await shopClientOf(user, uid);
      if (!user || !sc) return json({ ok: false, message: 'لم تُحفظ بيانات سحابة لهذا المحل.' }, 400);
      if (on) {
        if (sc.cfg.enabled !== true) return json({ ok: false, message: 'فعّل سحابة المحل أولاً.' }, 400);
        const doc = await readShopStoreDoc(sc.cl, uid);
        if (!doc) {
          // محل جديد بلا أي بيانات (لا في سحابته ولا في الرئيسية): يُفعَّل مباشرة بعد التأكد أن قاعدته مجهّزة للتغييرات
          if (await getDoc('stores', `store_${uid}`)) return json({ ok: false, message: 'لا توجد وثيقة للمحل في سحابته لكن له بيانات في الرئيسية. انسخها أولاً ثم رحّل.' }, 400);
          const chk = await sc.cl.from('documents').select('seq').limit(1);
          if (chk.error) return json({ ok: false, message: 'قاعدة المحل لم تُجهَّز لنظام التغييرات بعد. نفّذ «رفع تعديلات هيكل السحابة» أولاً.' }, 400);
        } else {
          const v = await deltaVerify(sc.cl, doc);
          if (!v.ok) return json({ ok: false, want: v.want, got: v.got, message: 'لا يمكن التفعيل: الأعداد غير متطابقة. أعد الترحيل.' }, 400);
        }
      }
      const cloud = { ...user.cloud };
      if (on) cloud.delta = true; else delete cloud.delta;
      await putDoc('users', uid, { ...user, cloud, updatedAt: new Date().toISOString() });
      return json({ ok: true, delta: on });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('shop_cloud_admin_failed', String(e).slice(0, 300));
    return json({ error: 'server_error' }, 500);
  }
});

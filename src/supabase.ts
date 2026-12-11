import { createClient } from '@supabase/supabase-js';
import { ADMIN_EMAIL } from './types';
import { shopClientFor, shopDeltaFor, shopCloudBlocked, setShopCloudRequired, setShopCloudCfg } from './utils/shopCloud';
import { deltaKnownCount, deltaPull, deltaPush, deltaReset } from './utils/deltaSync';
import { hashPassword, verifyPassword, isPasswordHash } from './utils/passwordHash';

import { supabaseUrl, supabaseAnonKey } from './supabaseConfig';
export { supabaseUrl, supabaseAnonKey };

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

/** آخر خطأ حقيقي من السحابة (لعرض السبب بدل رسالة عامة) */
export let lastCloudError = '';
const isTransientErr = (e: any) => /57014|statement timeout|timeout|timed out|fetch|network|502|503|504/i.test(`${e?.code || ''} ${e?.message || ''}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const selfHealed = new Set<string>();
function localLooksIncomplete(docId: string): boolean {
  try {
    for (const [col, key] of [['products', 'cached_pos_products'], ['customers', 'cached_pos_customers'], ['invoices', 'cached_pos_invoices']] as const) {
      const known = deltaKnownCount(docId, col);
      if (known === 0) continue;
      const v = localStorage.getItem(key);
      let n = 0; try { n = v ? (JSON.parse(v) || []).length : 0; } catch { n = 0; }
      if (n < known * 0.9) return true;
    }
    return false;
  } catch { return false; }
}
// دالة لجلب وثيقة محددة من السحابة (تُرجع null عند الخطأ أو عدم الوجود)
export async function getDocument(collectionName: string, docId: string) {
  if (shopCloudBlocked(collectionName, docId)) return null; // حساب يلزمه سحابة خاصة ولم تُفعَّل: لا نقرأ من الرئيسية
  const isShop = !!shopClientFor(collectionName, docId);
  const dcl = shopDeltaFor(collectionName, docId);
  if (dcl) {
    // مزامنة بالتغييرات فقط: وثيقة جزئية بما تغيّر منذ آخر مؤشر (أو null قبل ترحيل المحل ليعمل المسار القديم)
    for (let i = 0; i < 3; i++) {
      try {
        let r = await deltaPull(dcl, docId);
        // علاج ذاتي: إن كان سجل القراءة المحفوظ يقول إن الجهاز استلم عناصر لكن نسخته المحلية ناقصة/فارغة
        // (مثلاً الفواتير كبيرة ولا تُحفظ محلياً)، نصفّر المؤشر ونقرأ من الصفر مرة واحدة في الجلسة
        if (!selfHealed.has(docId) && localLooksIncomplete(docId)) {
          selfHealed.add(docId);
          deltaReset(docId);
          r = await deltaPull(dcl, docId);
        }
        if (!r.empty) { lastCloudError = ''; return r.doc; }
        break; // لا صفوف بعد: نقرأ الوثيقة القديمة أدناه (قبل الترحيل)
      } catch (err: any) {
        lastCloudError = err?.message || String(err);
        if (i < 2 && isTransientErr(err)) { await sleep(1500 * (i + 1)); continue; }
        return null;
      }
    }
  }
  const tries = isShop ? 3 : 1; // سحابة المحل المستقلة: إعادة المحاولة عند انتهاء المهلة/انقطاع عابر
  for (let i = 0; i < tries; i++) {
    try {
      const { data, error } = await (shopClientFor(collectionName, docId) || supabase)
        .from('documents')
        .select('data')
        .eq('collection', collectionName)
        .eq('id', docId)
        .maybeSingle();

      if (error) {
        console.error(`Error fetching ${collectionName}/${docId}:`, error);
        lastCloudError = error.message || String(error);
        if (i < tries - 1 && isTransientErr(error)) { await sleep(1500 * (i + 1)); continue; }
        return null;
      }
      return data ? data.data : null;
    } catch (err: any) {
      console.error('Network error fetching document:', err);
      lastCloudError = err?.message || String(err);
      if (i < tries - 1 && isTransientErr(err)) { await sleep(1500 * (i + 1)); continue; }
      return null;
    }
  }
  return null;
}

// نسخة صارمة: ترمي خطأ عند فشل الاتصال، لتمييز "غير موجود" عن "تعذر الاتصال" (مهم لتسجيل الدخول)
export async function getDocumentStrict(collectionName: string, docId: string): Promise<any | null> {
  const { data, error } = await supabase
    .from('documents')
    .select('data')
    .eq('collection', collectionName)
    .eq('id', docId)
    .maybeSingle();
  if (error) throw error;
  return data ? data.data : null;
}

/** قراءة وثيقة حساب المستخدم الحالي من الخادم (دالة account-status) بإثبات الهوية بتجزئة جلسته؛ ترجع للقراءة المباشرة القديمة مؤقتاً عند الفشل. */
export async function getOwnAccount(uid: string): Promise<any | null> {
  try {
    const sess = getActiveLocalSession();
    if (sess && sess.uid === uid && isPasswordHash(sess.passwordHash)) {
      const res = await fetch(`${supabaseUrl}/functions/v1/account-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
        body: JSON.stringify({ action: 'own', uid, passwordHash: sess.passwordHash }),
      });
      if (res.ok) { const j = await res.json(); if (j?.ok && j.record) return j.record; }
    }
  } catch { /* نرجع للمسار القديم */ }
  return getDocumentStrict('users', uid);
}

// ===== جلسات الأجهزة عبر دالة الخادم session-api (بدل الوصول المباشر لجدول documents) =====
type SessRes<T> = { data: T; error: { message: string } | null };
async function sessionCall(op: string, extra: Record<string, any>): Promise<{ ok: boolean; status: number; j: any } | null> {
  try {
    const sess: any = getActiveLocalSession();
    if (!sess?.uid || !isPasswordHash(sess.passwordHash)) return null;
    const res = await fetch(`${supabaseUrl}/functions/v1/session-api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
      body: JSON.stringify({ op, uid: sess.uid, passwordHash: sess.passwordHash, ...extra }),
    });
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok && j?.ok === true, status: res.status, j };
  } catch { return null; }
}
export async function sessGet(id: string): Promise<SessRes<any | null>> {
  const r = await sessionCall('get', { id });
  if (r) return r.ok ? { data: r.j.data ?? null, error: null } : { data: null, error: { message: String(r.j?.message || r.j?.error || 'failed') } };
  const { data, error } = await supabase.from('documents').select('data').eq('collection', 'sessions').eq('id', id).maybeSingle();
  return { data: data ? (data as any).data : null, error: error as any };
}
export async function sessList(uid: string): Promise<SessRes<{ id: string; data: any }[]>> {
  const r = await sessionCall('list', {});
  if (r) return r.ok ? { data: r.j.rows || [], error: null } : { data: [], error: { message: String(r.j?.message || r.j?.error || 'failed') } };
  const { data, error } = await supabase.from('documents').select('id,data').eq('collection', 'sessions').like('id', `sess_${uid}\\_%`);
  return { data: (data as any) || [], error: error as any };
}
export async function sessUpsert(id: string, doc: any): Promise<{ error: { message: string } | null }> {
  const r = await sessionCall('upsert', { id, doc });
  if (r) return r.ok ? { error: null } : { error: { message: String(r.j?.message || r.j?.error || 'failed') } };
  const { error } = await supabase.from('documents').upsert({ collection: 'sessions', id, data: doc, updated_at: new Date().toISOString() }, { onConflict: 'collection,id' });
  return { error: error as any };
}
export async function sessDelete(id: string): Promise<void> {
  const r = await sessionCall('delete', { id });
  if (r?.ok) return;
  if (!r) { try { await supabase.from('documents').delete().eq('collection', 'sessions').eq('id', id); } catch { /* ignore */ } }
}

/** إعداد سحابة المحل العامة (لصفحة فاحص الأسعار) من الخادم؛ undefined = تعذر الوصول للدالة. */
export async function getShopCloudPublic(uid: string): Promise<{ url: string; anonKey: string; enabled: boolean; delta?: boolean } | null | undefined> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/account-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
      body: JSON.stringify({ action: 'shop', uid }),
    });
    if (!res.ok) return undefined;
    const j = await res.json();
    return j?.ok ? (j.cloud || null) : undefined;
  } catch { return undefined; }
}

// قراءة وثيقة من السحابة الرئيسية دائماً (حتى لو كان للمحل سحابة مستقلة): للنقل والمقارنة فقط
export async function getMainDocument(collectionName: string, docId: string) {
  const { data, error } = await supabase.from('documents').select('data').eq('collection', collectionName).eq('id', docId).maybeSingle();
  if (error) throw error;
  return data ? data.data : null;
}

// دالة لحفظ أو تحديث وثيقة في السحابة
export async function setDocument(collectionName: string, docId: string, docData: any) {
  if (shopCloudBlocked(collectionName, docId)) throw new Error('shop_cloud_required'); // لا كتابة على الرئيسية لحساب يلزمه سحابة خاصة
  const tries = shopClientFor(collectionName, docId) ? 3 : 1;
  const dclW = shopDeltaFor(collectionName, docId);
  let last: any = null;
  for (let i = 0; i < tries; i++) {
    try {
      if (dclW) { await deltaPush(dclW, docId, docData); lastCloudError = ''; return; }
      const { error } = await (shopClientFor(collectionName, docId) || supabase)
        .from('documents')
        .upsert({
          collection: collectionName,
          id: docId,
          data: docData,
          updated_at: new Date().toISOString()
        }, { onConflict: 'collection,id' });

      if (error) {
        console.error(`Error saving ${collectionName}/${docId}:`, error);
        throw error;
      }
      lastCloudError = '';
      return;
    } catch (err: any) {
      last = err;
      lastCloudError = err?.message || String(err);
      if (i < tries - 1 && isTransientErr(err)) { await sleep(2000 * (i + 1)); continue; }
      break;
    }
  }
  throw last;
}

// دالة الاستماع اللحظي للتعديلات
export function subscribeToDocument(collectionName: string, docId: string, callback: (data: any) => void) {
  if (shopCloudBlocked(collectionName, docId)) return { unsubscribe: () => {} };
  const client = shopClientFor(collectionName, docId) || supabase;
  if (shopDeltaFor(collectionName, docId)) {
    // مزامنة التغييرات: إشعار لحظي بأي صف جديد ثم نجلب الجديد فقط، مع استطلاع احتياطي كل دقيقة
    let timer: any = null;
    let busy = false;
    let stopped = false;
    const pull = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const r = await deltaPull(client, docId);
        if (r.doc && r.changed && !stopped) callback(r.doc);
      } catch (e) { console.warn('delta pull failed:', e); }
      busy = false;
    };
    const kick = () => { clearTimeout(timer); timer = setTimeout(pull, 400); };
    const ch = client
      .channel(`realtime:delta:${docId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, (p: any) => {
        const c = p?.new?.collection;
        if (typeof c === 'string' && c.startsWith('r_')) kick();
      })
      .subscribe();
    const poll = setInterval(pull, 60000);
    return { unsubscribe: () => { stopped = true; clearTimeout(timer); clearInterval(poll); client.removeChannel(ch); } };
  }
  const channel = client
    .channel(`realtime:${collectionName}:${docId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'documents',
        filter: `id=eq.${docId}`
      },
      (payload: any) => {
        if (payload.new && payload.new.data) {
          callback(payload.new.data);
        }
      }
    )
    .subscribe();

  return {
    unsubscribe: () => client.removeChannel(channel)
  };
}

// ---------------------------------------------------------------------------
// الجلسة المحلية
// ---------------------------------------------------------------------------

// تنظيف بقايا النسخ القديمة التي كانت تخزّن كلمة المرور نصاً في المتصفح
(function scrubLegacyLocalSecrets() {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem('last_known_account_password');
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || (key !== 'active_client_session' && !key.startsWith('profile_'))) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object' && 'password' in obj) {
          delete obj.password;
          localStorage.setItem(key, JSON.stringify(obj));
        }
      } catch {}
    }
  } catch {}
})();

// دالة تسجيل الخروج
export async function logoutAccount() {
  try {
    localStorage.removeItem('active_client_session');
    localStorage.removeItem('last_active_user_uid');
    localStorage.removeItem('active_session_role');
    localStorage.removeItem('last_known_account_password'); // مفتاح قديم كان يخزّن كلمة المرور نصاً
  } catch (e) {}
}

// دالة جلب الجلسة النشطة محلياً
export function getActiveLocalSession() {
  try {
    const raw = localStorage.getItem('active_client_session');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// الحسابات وكلمات المرور
// ---------------------------------------------------------------------------

export const ADMIN_UID = `user_${ADMIN_EMAIL.toLowerCase()}`;
const LEGACY_ADMIN_UID = 'admin_master_001';

// أسماء محجوزة لا يجوز إنشاء حساب زبون بها حتى لا تنتحل حساب المدير
const RESERVED_USERNAMES = new Set([
  'admin',
  'admin_root',
  LEGACY_ADMIN_UID,
  ADMIN_EMAIL.toLowerCase(),
  ADMIN_EMAIL.toLowerCase().split('@')[0],
]);

const MIN_PASSWORD_LENGTH = 6;

// إزالة أي أسرار من بيانات الحساب قبل عرضها في الواجهة
function stripSecrets(record: any) {
  if (!record) return record;
  const { password, passwordHash, ...rest } = record;
  return { ...rest, hasPassword: Boolean(passwordHash || password) };
}

// الجلسة المحلية: لا تحوي كلمة المرور أبداً، وتحتفظ بالتجزئة فقط لتمكين التحقق دون اتصال
function toSession(record: any) {
  const { password, ...rest } = record;
  return rest;
}

/** يحفظ سجل حساب كجلسة نشطة على هذا الجهاز (يُستعمل عند دخول المالك لفرعه والعودة منه). */
export function storeSessionFromRecord(record: any) {
  const s = toSession(record);
  saveSession(s);
  return s;
}

function saveSession(session: any) {
  try {
    localStorage.setItem('active_client_session', JSON.stringify(session));
    localStorage.setItem('last_active_user_uid', session.uid);
    localStorage.setItem('active_session_role', session.role || 'client');
    localStorage.removeItem('last_known_account_password');
  } catch {}
}

// يُرجع التجزئة الخاصة بالسجل. إن كان السجل قديماً (كلمة مرور نصية) تُحوَّل إلى تجزئة ويُحذف النص.
async function upgradeLegacyPassword(record: any): Promise<{ record: any; changed: boolean }> {
  if (!record) return { record, changed: false };
  if (record.password !== undefined && record.password !== null && String(record.password).trim() !== '') {
    const next = { ...record };
    if (!isPasswordHash(next.passwordHash)) {
      next.passwordHash = await hashPassword(String(record.password).trim());
    }
    delete next.password;
    return { record: next, changed: true };
  }
  if ('password' in record) {
    const next = { ...record };
    delete next.password;
    return { record: next, changed: true };
  }
  return { record, changed: false };
}

// تحقق من كلمة المرور مقابل سجل (يدعم التجزئة والصيغة القديمة النصية)
async function checkRecordPassword(record: any, password: string): Promise<boolean> {
  if (!record) return false;
  if (isPasswordHash(record.passwordHash)) {
    return verifyPassword(password, record.passwordHash);
  }
  if (record.password !== undefined && record.password !== null && String(record.password).trim() !== '') {
    return String(record.password).trim() === password;
  }
  return false;
}

function hasAnyCredential(record: any): boolean {
  return Boolean(
    record && (isPasswordHash(record.passwordHash) || (record.password && String(record.password).trim() !== ''))
  );
}

// ---------------------------------------------------------------------------
// واجهات ودوال إدارة الحسابات
// ---------------------------------------------------------------------------

export interface CreateClientInput {
  username: string;
  password: string;
  displayName: string;
  storeName: string;
  phone: string;
}

export interface UpdateClientInput {
  uid: string;
  displayName?: string;
  storeName?: string;
  phone?: string;
  password?: string;
  isActive?: boolean;
  enableShifts?: boolean;
  enableSalesReps?: boolean;
  enableSupervisor?: boolean;
  enableEmployee?: boolean;
  enableCustomerPriceChecker?: boolean;
  enableTelegram?: boolean;
  enableModernDesign?: boolean;
  enableWholesalePrice?: boolean;
  enableSpecialPrice?: boolean;
  enableAccounting?: boolean;
  enableStaff?: boolean;
  enableCheckerPlus?: boolean;
  /** يضبطه المدير: تنزيل صور قارئ الأسعار تلقائياً مع التمرير (الافتراضي بالضغط على ⬇) */
  enableImageAutoLoad?: boolean;
  enableSessions?: boolean;
  /** مدد تفعيل الميزات (من/إلى لكل ميزة) */
  featureTimers?: Record<string, { from?: string; to?: string } | undefined>;
  /** أقصى عدد للأجهزة المسجلة لكل نوع (android/web/windows): غير موجود = بلا حد، 0 = ممنوع */
  deviceLimits?: Partial<Record<'android' | 'web' | 'windows', number>>;
  /** سحابة المحل المستقلة (url/anonKey/enabled). يضبطها المدير فقط */
  cloud?: { url: string; anonKey: string; enabled: boolean; delta?: boolean } | null;
}

async function loadAllRawAccounts(): Promise<any[]> {
  const { data, error } = await supabase
    .from('documents')
    .select('id, data')
    .eq('collection', 'users');

  if (error) {
    console.error('Error fetching clients:', error);
    return [];
  }
  return (data || []).map((row: any) => ({ uid: row.id, ...row.data }));
}

// قائمة الزبائن للوحة الإدارة (بدون أي كلمات مرور أو تجزئات)
export async function loadAllClientAccounts() {
  const all = await loadAllRawAccounts();
  return all.map(stripSecrets);
}

export async function createClientAccount(input: CreateClientInput) {
  const cleanUsername = input.username.trim().toLowerCase();
  if (!cleanUsername) throw new Error('يرجى إدخال اسم المستخدم.');
  if (RESERVED_USERNAMES.has(cleanUsername)) {
    throw new Error('هذا الاسم محجوز للنظام، يرجى اختيار اسم آخر.');
  }
  if (!input.password || input.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`يجب ألا تقل كلمة المرور عن ${MIN_PASSWORD_LENGTH} خانات.`);
  }

  const uid = 'user_' + cleanUsername;

  const existing = await getDocument('users', uid);
  if (existing) {
    const err: any = new Error('اسم المستخدم مستخدم مسبقاً، يرجى اختيار اسم آخر.');
    err.code = 'auth/email-already-in-use';
    throw err;
  }

  const now = new Date();
  const newClientData = {
    uid,
    username: cleanUsername,
    displayName: input.displayName,
    storeName: input.storeName,
    phone: input.phone,
    passwordHash: await hashPassword(input.password),
    role: 'client',
    isActive: true,
    isPermanent: false,
    trialExpiresAt: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: now.toISOString(),
    // كل حساب جديد يلزمه سحابة Supabase خاصة بمحله؛ بدونها لا يعمل ولا يُكتب على السحابة الرئيسية
    requiresCloud: true,
  };

  await setDocument('users', uid, newClientData);
  return stripSecrets(newClientData);
}

export async function updateClientAccount(updates: UpdateClientInput) {
  const existing = await getDocument('users', updates.uid);
  if (!existing) throw new Error('الحساب غير موجود');

  const { password: newPassword, ...otherUpdates } = updates;

  let merged: any = {
    ...existing,
    ...otherUpdates,
    updatedAt: new Date().toISOString()
  };

  if (newPassword !== undefined && newPassword !== '') {
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`يجب ألا تقل كلمة المرور عن ${MIN_PASSWORD_LENGTH} خانات.`);
    }
    merged.passwordHash = await hashPassword(newPassword);
    delete merged.password;
  } else {
    // تحويل أي كلمة مرور نصية قديمة إلى تجزئة أثناء الحفظ
    merged = (await upgradeLegacyPassword(merged)).record;
  }

  await setDocument('users', updates.uid, merged);

  // تحديث الجلسة المحلية إذا كان المستخدم الحالي هو من قام بتغيير بياناته
  const currentSession = getActiveLocalSession();
  if (currentSession && currentSession.uid === updates.uid) {
    try {
      localStorage.setItem('active_client_session', JSON.stringify(toSession(merged)));
    } catch {}
  }

  return stripSecrets(merged);
}

export async function toggleClientAccountStatus(uid: string, nextStatus: boolean) {
  const existing = await getDocument('users', uid);
  if (!existing) throw new Error('الحساب غير موجود');

  existing.isActive = nextStatus;
  await setDocument('users', uid, (await upgradeLegacyPassword(existing)).record);
}

export async function updateClientSubscription(
  uid: string,
  options: {
    action: 'set_permanent' | 'set_custom_date' | 'extend_days';
    isPermanent?: boolean;
    customDate?: string;
    days?: number;
  }
) {
  try {
    const existing = await getDocument('users', uid);
    if (!existing) return { success: false, error: 'الحساب غير موجود' };

    if (options.action === 'set_permanent') {
      existing.isPermanent = true;
      existing.trialExpiresAt = null;
    } else if (options.action === 'set_custom_date') {
      existing.isPermanent = false;
      existing.trialExpiresAt = options.customDate;
    } else if (options.action === 'extend_days' && options.days) {
      existing.isPermanent = false;
      const baseMs = existing.trialExpiresAt ? new Date(existing.trialExpiresAt).getTime() : Date.now();
      const currentStart = Math.max(baseMs, Date.now());
      existing.trialExpiresAt = new Date(currentStart + options.days * 24 * 60 * 60 * 1000).toISOString();
    }

    await setDocument('users', uid, (await upgradeLegacyPassword(existing)).record);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function deleteClientAccount(uid: string) {
  if (uid === ADMIN_UID || uid === LEGACY_ADMIN_UID) {
    throw new Error('لا يمكن حذف حساب المدير العام.');
  }
  await supabase.from('documents').delete().eq('collection', 'users').eq('id', uid);
  await supabase.from('documents').delete().eq('collection', 'stores').eq('id', `store_${uid}`);
}

// تحويل كل كلمات المرور النصية القديمة في السحابة إلى تجزئات مشفرة (تُستدعى تلقائياً بعد دخول المدير)
export async function secureAllPasswords(): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    const all = await loadAllRawAccounts();
    let count = 0;
    for (const record of all) {
      const { record: upgraded, changed } = await upgradeLegacyPassword(record);
      if (changed) {
        const { uid, ...data } = upgraded;
        await setDocument('users', record.uid, { uid: record.uid, ...data });
        count++;
      }
    }
    return { success: true, count };
  } catch (err: any) {
    console.error('secureAllPasswords error:', err);
    return { success: false, count: 0, error: err.message };
  }
}

// ---------------------------------------------------------------------------
// تسجيل الدخول
// ---------------------------------------------------------------------------

const GENERIC_LOGIN_ERROR = 'اسم المستخدم أو كلمة المرور غير صحيحة. يرجى التأكد من البيانات.';
export const ADMIN_SETUP_REQUIRED = 'ADMIN_SETUP_REQUIRED';

async function fetchAdminRecord(): Promise<any | null> {
  const current = await getDocumentStrict('users', ADMIN_UID);
  if (current) return current;
  return getDocumentStrict('users', LEGACY_ADMIN_UID);
}

function buildAdminSession(record: any) {
  return {
    ...toSession(record),
    uid: record?.uid || ADMIN_UID,
    username: record?.username || ADMIN_EMAIL.split('@')[0],
    email: ADMIN_EMAIL,
    displayName: record?.displayName || 'المدير العام (أدمن)',
    storeName: record?.storeName || 'المفكر المحاسبي',
    role: 'admin',
    isAdmin: true,
    isActive: true,
    isPermanent: true,
  };
}

// تعيين كلمة مرور المدير لأول مرة فقط (عندما لا توجد أي كلمة مرور محفوظة للمدير في السحابة)
export async function setupAdminPassword(newPassword: string) {
  if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`يجب ألا تقل كلمة المرور عن ${MIN_PASSWORD_LENGTH} خانات.`);
  }
  let existing: any = null;
  try {
    existing = await fetchAdminRecord();
  } catch {
    throw new Error('تعذر الاتصال بالسيرفر. يلزم اتصال بالإنترنت لتعيين كلمة المرور.');
  }
  if (hasAnyCredential(existing)) {
    throw new Error('تم تعيين كلمة مرور للمدير مسبقاً. سجّل الدخول بها، ويمكنك تغييرها من الإعدادات.');
  }

  const record = {
    ...(existing || {}),
    uid: existing?.uid || ADMIN_UID,
    username: existing?.username || ADMIN_EMAIL.split('@')[0],
    email: ADMIN_EMAIL,
    displayName: existing?.displayName || 'المدير العام (أدمن)',
    storeName: existing?.storeName || 'المفكر المحاسبي',
    role: 'admin',
    isActive: true,
    isPermanent: true,
    createdAt: existing?.createdAt || new Date().toISOString(),
    passwordHash: await hashPassword(newPassword),
    updatedAt: new Date().toISOString(),
  };
  await setDocument('users', record.uid, record);
  return loginWithEmailOrUsername(ADMIN_EMAIL, newPassword);
}

// دالة تسجيل الدخول عبر Supabase الموحدة سحابياً
// تسجيل الدخول من جهة الخادم (دالة account-login): التحقق من كلمة المرور يتم هناك ولا تُجلب بيانات الحساب لغير صاحبها.
// unavailable = تعذر الوصول للدالة (انقطاع/غير منشورة) فيُستعمل المسار القديم مؤقتاً.
type ServerLogin =
  | { status: 'ok'; record: any }
  | { status: 'invalid' | 'locked' | 'no_credential'; message?: string }
  | { status: 'unavailable' };
async function serverLogin(identifier: string, password: string): Promise<ServerLogin> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    const res = await fetch(`${supabaseUrl}/functions/v1/account-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
      body: JSON.stringify({ identifier, password }),
      signal: ctl.signal,
    });
    clearTimeout(t);
    let j: any = null;
    try { j = await res.json(); } catch { /* */ }
    if (res.ok && j?.ok && j.record) return { status: 'ok', record: j.record };
    if (res.status === 403 && j?.error === 'invalid') return { status: 'invalid' };
    if (res.status === 429) return { status: 'locked', message: j?.message };
    if (res.status === 400 && j?.error === 'no_credential') return { status: 'no_credential', message: j?.message };
    if (res.status === 400 && j?.error === 'invalid') return { status: 'invalid' };
    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function loginWithEmailOrUsername(identifier: string, password: string) {
  const cleanId = identifier.trim().toLowerCase();
  const cleanPass = password.trim();

  // ----- المدير: عبر البريد الإلكتروني المحدد فقط -----
  if (cleanId === ADMIN_EMAIL.toLowerCase()) {
    const sv = await serverLogin(cleanId, cleanPass);
    if (sv.status === 'ok') {
      const adminSession = buildAdminSession(sv.record);
      saveSession(adminSession);
      return adminSession;
    }
    if (sv.status === 'invalid') throw new Error('كلمة المرور غير صحيحة لحساب المدير العام.');
    if (sv.status === 'locked') throw new Error(sv.message || 'محاولات خاطئة كثيرة. حاول لاحقاً.');
    let adminRecord: any = null;
    let online = true;
    try {
      adminRecord = await fetchAdminRecord();
    } catch {
      online = false;
    }

    if (!online) {
      // دخول دون اتصال: يُسمح فقط إذا كانت هناك جلسة مدير محفوظة على هذا الجهاز وكلمة المرور تطابق تجزئتها
      const cached = getActiveLocalSession();
      if (cached?.role === 'admin' && (await verifyPassword(cleanPass, cached.passwordHash))) {
        saveSession(cached);
        return cached;
      }
      throw new Error('تعذر الاتصال بالسيرفر، ولا توجد جلسة مدير محفوظة على هذا الجهاز.');
    }

    if (!hasAnyCredential(adminRecord)) {
      const err: any = new Error('لم يتم تعيين كلمة مرور للمدير بعد. يرجى تعيينها الآن.');
      err.code = ADMIN_SETUP_REQUIRED;
      throw err;
    }

    if (!(await checkRecordPassword(adminRecord, cleanPass))) {
      throw new Error('كلمة المرور غير صحيحة لحساب المدير العام.');
    }

    // ترقية كلمة المرور القديمة (نص) إلى تجزئة إن وُجدت
    const upgraded = await upgradeLegacyPassword(adminRecord);
    if (upgraded.changed) {
      try {
        await setDocument('users', upgraded.record.uid || ADMIN_UID, upgraded.record);
      } catch (e) {
        console.warn('Admin password upgrade failed:', e);
      }
    }

    const adminSession = buildAdminSession(upgraded.record);
    saveSession(adminSession);

    // تأمين كلمات مرور جميع الزبائن القدامى في الخلفية
    secureAllPasswords().catch(() => {});
    return adminSession;
  }

  // ----- الزبائن والكاشيرات -----
  if (RESERVED_USERNAMES.has(cleanId)) {
    throw new Error(GENERIC_LOGIN_ERROR);
  }

  const svc = await serverLogin(cleanId, cleanPass);
  if (svc.status === 'invalid') throw new Error(GENERIC_LOGIN_ERROR);
  if (svc.status === 'locked') throw new Error(svc.message || 'محاولات خاطئة كثيرة. حاول لاحقاً.');
  if (svc.status === 'no_credential') throw new Error(svc.message || 'لا توجد كلمة مرور لهذا الحساب. يرجى مراجعة الإدارة لتعيين كلمة مرور.');
  const verifiedByServer = svc.status === 'ok';

  let userData = verifiedByServer ? svc.record : await getDocument('users', 'user_' + cleanId);
  if (!userData) {
    userData = await getDocument('users', cleanId);
  }

  if (!userData) {
    const allUsers = await loadAllRawAccounts();
    userData = allUsers.find((u: any) =>
      u.username?.toLowerCase() === cleanId ||
      u.phone === cleanId ||
      u.email?.toLowerCase() === cleanId
    ) || null;
  }

  if (!userData || userData.role === 'admin') {
    throw new Error(GENERIC_LOGIN_ERROR);
  }

  if (!verifiedByServer) {
    if (!hasAnyCredential(userData)) {
      throw new Error('لا توجد كلمة مرور لهذا الحساب. يرجى مراجعة الإدارة لتعيين كلمة مرور.');
    }
    if (!(await checkRecordPassword(userData, cleanPass))) {
      throw new Error(GENERIC_LOGIN_ERROR);
    }
  }

  if (userData.isActive === false) {
    throw new Error('⚠️ هذا الحساب معطل وموقوف من قبل الإدارة.');
  }

  if (!userData.isPermanent && userData.trialExpiresAt) {
    const expiresMs = new Date(userData.trialExpiresAt).getTime();
    if (expiresMs > 0 && expiresMs < Date.now()) {
      throw new Error('⏳ عذراً، انتهت صلاحية هذا الحساب. يرجى مراجعة الإدارة لتجديد الاشتراك.');
    }
  }

  // حساب جديد يلزمه سحابة خاصة: لا دخول بدونها (حتى لا تُحفظ فواتيره في السحابة الرئيسية)
  setShopCloudRequired(userData.uid || ('user_' + cleanId), userData.requiresCloud === true);
  if (userData.requiresCloud === true) {
    const cc: any = userData.cloud;
    if (!(cc && cc.enabled === true && cc.url && cc.anonKey)) {
      throw new Error('☁️ هذا الحساب لم تُربط له سحابة خاصة بعد، فلا يمكنه العمل. يرجى مراجعة الإدارة.');
    }
    setShopCloudCfg(userData.uid || ('user_' + cleanId), cc);
  }

  // ترقية كلمة المرور القديمة (نص) إلى تجزئة عند أول دخول ناجح
  const upgraded = await upgradeLegacyPassword(userData);
  if (upgraded.changed) {
    try {
      const { uid, ...data } = upgraded.record;
      await setDocument('users', userData.uid, { uid: userData.uid, ...data });
    } catch (e) {
      console.warn('Password upgrade failed:', e);
    }
  }

  const session = toSession(upgraded.record);
  saveSession(session);
  return session;
}

// ---------------------------------------------------------------------------
// التحقق من كلمة مرور الحساب الحالي (لتبديل الجلسات، رموز الشفت، تصفير المواد...)
// ---------------------------------------------------------------------------
export async function verifyAccountPassword(
  user: { uid?: string; passwordHash?: string } | null | undefined,
  password: string
): Promise<boolean> {
  const clean = (password || '').trim();
  if (!clean || !user) return false;

  // 1) التجزئة المحفوظة في الجلسة (تعمل دون اتصال)
  if (isPasswordHash(user.passwordHash) && (await verifyPassword(clean, user.passwordHash))) {
    return true;
  }

  // 2) أحدث نسخة من السحابة (مثلاً بعد تغيير كلمة المرور من جهاز آخر)
  if (user.uid) {
    try {
      const record = await getOwnAccount(user.uid);
      if (record) return await checkRecordPassword(record, clean);
    } catch {
      /* لا اتصال: نكتفي بنتيجة التحقق المحلي */
    }
  }
  return false;
}

// تغيير كلمة مرور الحساب الحالي من داخل البرنامج (للزبون وللمدير)
export async function changeAccountPassword(
  uid: string,
  oldPass: string,
  newPass: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cleanOld = oldPass.trim();
  const cleanNew = newPass.trim();

  if (cleanNew.length < MIN_PASSWORD_LENGTH) {
    return { success: false, error: `يجب ألا تقل كلمة المرور الجديدة عن ${MIN_PASSWORD_LENGTH} خانات` };
  }

  try {
    // التحقق والكتابة يجريان على الخادم (دالة change-password)؛ التطبيق لا يكتب جدول الحسابات مباشرة
    const res = await fetch(`${supabaseUrl}/functions/v1/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
      body: JSON.stringify({ uid, oldPassword: cleanOld, newPassword: cleanNew }),
    });
    const out: any = await res.json().catch(() => ({}));
    if (!res.ok || !out.ok) return { success: false, error: out.message || 'تعذر تغيير كلمة المرور' };
    const next: any = { passwordHash: out.passwordHash };

    const session = getActiveLocalSession();
    if (session && session.uid === uid) {
      try {
        localStorage.setItem('active_client_session', JSON.stringify({ ...session, passwordHash: next.passwordHash }));
        localStorage.removeItem('last_known_account_password');
      } catch {}
    }

    return { success: true, message: 'تم حفظ كلمة المرور الجديدة بنجاح' };
  } catch (err: any) {
    return { success: false, error: err.message || 'تعذر الاتصال بقاعدة البيانات لتغيير كلمة المرور' };
  }
}


// ---------------------------------------------------------------------------
// صلاحية الاشتراك (تعمل دون اتصال): الساعة لا تتراجع أبداً حتى لا يُمدَّد الاشتراك بتأخير ساعة الجهاز
// ---------------------------------------------------------------------------
export function monotonicNow(): number {
  const now = Date.now();
  try {
    const last = Number(localStorage.getItem('sub_last_seen') || 0);
    const eff = Math.max(now, last);
    if (eff !== last) localStorage.setItem('sub_last_seen', String(eff));
    return eff;
  } catch {
    return now;
  }
}

export function isSubscriptionExpired(user: any): boolean {
  if (!user || user.role === 'admin' || user.isPermanent) return false;
  if (!user.trialExpiresAt) return false;
  const ms = new Date(user.trialExpiresAt).getTime();
  return ms > 0 && ms < monotonicNow();
}

/** حالة الحساب في السحابة (null عند تعذر الاتصال أو عدم وجود السجل) */
export async function fetchAccountStatus(uid: string): Promise<{ isActive?: boolean; isPermanent?: boolean; trialExpiresAt?: string | null; features?: Record<string, any>; featureTimers?: Record<string, any>; cloud?: any; requiresCloud?: boolean; hasCloudField?: boolean } | null> {
  try {
    const rec = await getOwnAccount(uid);
    if (!rec) return null;
    const features: Record<string, any> = {};
    for (const k of Object.keys(rec)) if (/^enable[A-Z]/.test(k)) features[k] = rec[k];
    return { isActive: rec.isActive, isPermanent: rec.isPermanent, trialExpiresAt: rec.trialExpiresAt ?? null, features, featureTimers: rec.featureTimers || {}, cloud: rec.cloud, requiresCloud: rec.requiresCloud === true, hasCloudField: true };
  } catch {
    return null;
  }
}

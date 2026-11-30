import { supabaseUrl, supabaseAnonKey } from '../supabase';

const KEY_STORE = 'shopAdminKey';
export const getAdminKey = (): string => {
  try {
    const v = localStorage.getItem(KEY_STORE);
    if (v) return v;
    const old = sessionStorage.getItem(KEY_STORE) || ''; // ترحيل من التخزين المؤقت القديم
    if (old) localStorage.setItem(KEY_STORE, old);
    return old;
  } catch { return ''; }
};
export const setAdminKey = (k: string) => {
  try { if (k) localStorage.setItem(KEY_STORE, k); else { localStorage.removeItem(KEY_STORE); sessionStorage.removeItem(KEY_STORE); } } catch { /* */ }
};

/** استدعاء دالة shop-cloud-admin (للمدير فقط، بمفتاح SHOP_ADMIN_KEY السري) */
export async function shopAdminCall(body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${supabaseUrl}/functions/v1/shop-cloud-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
    body: JSON.stringify({ ...body, key: getAdminKey() }),
  });
  let j: any = null;
  try { j = await res.json(); } catch { /* */ }
  if (res.status === 401) throw new Error('مفتاح الإدارة غير صحيح.');
  if (res.status === 503) throw new Error('لم يُضبط SHOP_ADMIN_KEY على الخادم بعد.');
  if (!res.ok) throw new Error(j?.message || j?.error || `خطأ ${res.status}`);
  return j;
}

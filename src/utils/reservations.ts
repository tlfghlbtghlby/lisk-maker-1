import { useSyncExternalStore } from 'react';
import { supabaseUrl, supabaseAnonKey } from '../supabaseConfig';
import { shopToken } from './shopCloud';

export interface ReservationItem { id: string; name: string; barcode?: string; price: number; qty: number }
export interface ReservationMeta {
  saleType?: 'cash' | 'credit';
  repId?: string; repName?: string;
  preparedBy?: string; readyAt?: string; acceptedAt?: string;
  delivery?: { method: 'hand' | 'rep' | 'company' | 'other'; companyId?: string; companyName?: string; empName?: string; empPhone?: string; custom?: string };
  customerId?: string; cust?: { name?: string; phone?: string; address?: string };
  note2?: string; inPos?: boolean; invoiceId?: string; invoiceNumber?: string; sentTg?: boolean;
}
export interface Reservation {
  id: string; store_uid: string; code: string | null; cust_name: string; cust_phone: string; cust_address: string; note: string;
  meta?: ReservationMeta; items: ReservationItem[]; total: number; status: 'new' | 'accepted' | 'ready' | 'invoiced' | 'rejected' | 'cancelled' | 'archived'; created_at: string;
}

/** وجهة الحجوزات: السحابة الرئيسية افتراضياً، أو سحابة المحل الخاصة إن وُجدت */
let target: { url: string; key: string; uid?: string } = { url: supabaseUrl, key: supabaseAnonKey };
let viaProxy = false;
export const setReservationsCloud = (t: { url: string; key: string; uid?: string } | null) => { viaProxy = false; target = t && t.url && t.key ? { url: t.url.replace(/\/+$/, ''), key: t.key, uid: t.uid } : { url: supabaseUrl, key: supabaseAnonKey }; };

/** صفحة فاحص الأسعار العامة: الحجز يمرّ عبر وسيط الخادم (بلا مفتاح سحابة المحل). */
export const setReservationsProxy = (b: boolean) => { viaProxy = b; };

async function rpc<T = any>(fn: string, body: any): Promise<T> {
  if (viaProxy) {
    const r = await fetch(`${supabaseUrl}/functions/v1/checker-proxy`, { method: 'POST', headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'rpc', store: body?.p_store, fn, args: body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(String(j?.message || j?.error || 'failed').slice(0, 200));
    return j.result as T;
  }
  // سحابة المحل الخاصة: رمز الدخول بدل المفتاح العام
  const bearer = target.uid ? await shopToken(target.uid) : target.key;
  if (!bearer) throw new Error('تعذّر الاتصال بالمزامنة، ستُعاد المحاولة تلقائياً');
  const r = await fetch(`${target.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: target.key, Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 200));
  return (t ? JSON.parse(t) : null) as T;
}

export const submitReservation = (store: string, v: { name: string; phone: string; address: string; note: string; items: ReservationItem[]; total: number; code?: string }) =>
  rpc<string>('submit_reservation', { p_store: store, p_name: v.name, p_phone: v.phone, p_address: v.address, p_note: v.note, p_items: v.items, p_total: v.total, p_code: v.code || '' });
export const lookupCustomerCode = async (store: string, code: string) => { const r = await rpc<any[]>('lookup_customer_code', { p_store: store, p_code: code }); return r?.[0] ? { name: r[0].cust_name as string, phone: r[0].cust_phone as string, address: r[0].cust_address as string } : null; };
export const syncCustomerCodes = (store: string, list: { code: string; name: string; phone: string; address: string }[]) => rpc('sync_customer_codes', { p_store: store, p_list: list });
export const fetchReservations = (store: string) => rpc<Reservation[]>('list_reservations', { p_store: store });
export const updateReservationMeta = (store: string, id: string, meta: ReservationMeta) => rpc<boolean>('update_reservation_meta', { p_store: store, p_id: id, p_meta: meta });
export const changeReservationStatus = (store: string, id: string, from: string[], to: string) => rpc<boolean>('set_reservation_status', { p_store: store, p_id: id, p_from: from, p_to: to });

// ===== مخزن حالة مشترك (استعلام دوري واحد لكل البرنامج) =====
type S = { list: Reservation[]; error: string; loaded: boolean };
let state: S = { list: [], error: '', loaded: false };
const subs = new Set<() => void>();
const set = (s: S) => { state = s; subs.forEach(f => f()); };
let timer: any = null; let curStore = '';
/** تنقية الحجز القادم من السحابة (يكتبه زبون مجهول): كمية موجبة محدودة، سعر غير سالب، والمجموع يُحسب من الأسطر لا من حقل مرسل */
export function normalizeReservation(r: Reservation): Reservation {
  const raw: any[] = Array.isArray(r?.items) ? (r.items as any[]) : [];
  const items: ReservationItem[] = [];
  for (const i of raw.slice(0, 100)) {
    const qty = Number(i?.qty); const price = Number(i?.price);
    if (!(qty > 0) || !isFinite(qty)) continue;
    items.push({ ...i, id: String(i?.id ?? ''), name: String(i?.name ?? '').slice(0, 120), qty: Math.min(qty, 100000), price: isFinite(price) && price > 0 ? Math.min(price, 1e9) : 0 });
  }
  return { ...r, items, total: Math.round(items.reduce((n, i) => n + i.price * i.qty, 0) * 100) / 100 };
}

export async function refreshReservations() {
  if (!curStore) return;
  try { set({ list: (await fetchReservations(curStore) || []).map(normalizeReservation), error: '', loaded: true }); } catch (e: any) { set({ ...state, error: e?.message || 'خطأ', loaded: true }); }
}
export function startReservations(store: string | null) {
  if (timer) { clearInterval(timer); timer = null; }
  if (!store) { curStore = ''; set({ list: [], error: '', loaded: false }); return; }
  if (curStore !== store) set({ list: [], error: '', loaded: false });
  curStore = store; void refreshReservations(); timer = setInterval(refreshReservations, 30000);
}
export function useReservations(): S {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => state, () => state);
}
/** الكميات المحجوزة (بعد القبول ولم تُفوتَر) لكل مادة */
export function reservedByProduct(list: Reservation[]) {
  const m = new Map<string, { name: string; accepted: number; pending: number }>();
  for (const r of list) {
    const k = r.status === 'accepted' && !r.meta?.inPos && !r.meta?.invoiceId ? 'accepted' : r.status === 'new' ? 'pending' : null; if (!k) continue;
    for (const it of r.items || []) { const x = m.get(it.id) || { name: it.name, accepted: 0, pending: 0 }; x[k] += Number(it.qty) || 0; m.set(it.id, x); }
  }
  return m;
}

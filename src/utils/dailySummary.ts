import type { Invoice, Product, PaymentRecord, Customer } from '../types';

export type SummaryItemKey = 'sales' | 'cash' | 'credit' | 'epay' | 'loyalty' | 'profit' | 'invoices' | 'returns' | 'debtCollected' | 'totalDebt' | 'lowStock' | 'topProducts';
export const SUMMARY_ITEMS: { key: SummaryItemKey; label: string }[] = [
  { key: 'sales', label: 'إجمالي المبيعات' },
  { key: 'invoices', label: 'عدد القوائم' },
  { key: 'cash', label: 'المبيعات النقدية' },
  { key: 'credit', label: 'المبيعات الآجلة' },
  { key: 'epay', label: 'الدفع الإلكتروني (حسب الشركة)' },
  { key: 'loyalty', label: 'الخصم بنقاط الولاء' },
  { key: 'profit', label: 'صافي الربح' },
  { key: 'returns', label: 'المرتجعات' },
  { key: 'debtCollected', label: 'الديون المستلمة' },
  { key: 'totalDebt', label: 'إجمالي ديون الزبائن' },
  { key: 'lowStock', label: 'مواد قاربت على النفاد' },
  { key: 'topProducts', label: 'أكثر 3 مواد مبيعاً' },
];
export interface SummarySettings { enabled: boolean; hour: number; items: Partial<Record<SummaryItemKey, boolean>>; lastDate?: string }
export const DEFAULT_SUMMARY: SummarySettings = { enabled: false, hour: 22, items: {} };

const esc = (v: string) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const dayStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sameDay = (iso: string, day: string) => { const d = new Date(iso); return !isNaN(d.getTime()) && dayStr(d) === day; };

/** نص ملخص اليوم (HTML بسيط يقبله تليجرام). الخيار غير المحدد = مفعّل. */
export function buildDailySummary(o: { day: string; storeName: string; currency: string; invoices: Invoice[]; payments: PaymentRecord[]; products: Product[]; customers: Customer[]; items: SummarySettings['items'] }): string {
  const on = (k: SummaryItemKey) => o.items[k] !== false;
  const today = o.invoices.filter((i) => sameDay(i.date, o.day));
  const live = today.filter((i) => i.status !== 'returned');
  const money = (n: number) => `${Math.round(n).toLocaleString('en-US')} ${o.currency}`;
  const sum = (a: Invoice[], f: (i: Invoice) => number) => a.reduce((t, i) => t + f(i), 0);
  const L: string[] = [`📊 <b>ملخص يوم ${o.day} — ${esc(o.storeName)}</b>`];
  if (on('sales')) L.push(`💰 المبيعات: <b>${money(sum(live, (i) => i.total))}</b>`);
  if (on('invoices')) L.push(`🧾 عدد القوائم: ${live.length}`);
  if (on('cash')) L.push(`💵 نقداً: ${money(sum(live.filter((i) => i.type === 'direct' && !i.paymentMethod), (i) => i.total - (i.loyaltyAmount || 0)))}`);
  if (on('credit')) L.push(`🧾 آجل: ${money(sum(live.filter((i) => i.type === 'credit'), (i) => i.total))}`);
  if (on('epay')) {
    const by = new Map<string, number>();
    live.filter((i) => i.paymentMethod).forEach((i) => by.set(i.paymentMethod!.name, (by.get(i.paymentMethod!.name) || 0) + (i.paidAmount - (i.loyaltyAmount || 0))));
    if (by.size) L.push(`💳 إلكتروني: ${money([...by.values()].reduce((a, b) => a + b, 0))}`, ...[...by].map(([n, v]) => `   • ${esc(n)}: ${money(v)}`));
  }
  if (on('loyalty')) { const v = sum(live, (i) => i.loyaltyAmount || 0); if (v > 0) L.push(`⭐ مخصوم بنقاط الولاء: ${money(v)} (${sum(live, (i) => i.loyaltyPoints || 0)} نقطة)`); }
  if (on('profit')) L.push(`📈 صافي الربح: <b>${money(sum(live, (i: any) => Number(i.netProfit) || 0))}</b>`);
  if (on('returns')) { const r = today.filter((i) => i.status === 'returned' || (i as any).isPartiallyReturned); if (r.length) L.push(`↩️ مرتجعات: ${r.length} قائمة`); }
  if (on('debtCollected')) L.push(`📥 ديون مستلمة: ${money(o.payments.filter((p) => !p.voided && sameDay(p.date, o.day)).reduce((t, p) => t + p.amount, 0))}`);
  if (on('totalDebt')) L.push(`📒 إجمالي ديون الزبائن: ${money(o.customers.reduce((t, c) => t + (Number(c.totalDebt) || 0), 0))}`);
  if (on('topProducts')) {
    const q = new Map<string, number>();
    live.forEach((i) => i.items.forEach((x) => q.set(x.name || x.productName, (q.get(x.name || x.productName) || 0) + (x.quantity - (x.returnedQuantity || 0)))));
    const top = [...q].sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) L.push('🏆 الأكثر مبيعاً:', ...top.map(([n, v]) => `   • ${esc(n)} (${v})`));
  }
  if (on('lowStock')) {
    const low = o.products.filter((p) => (Number(p.minStock) || 0) > 0 && p.stock <= p.minStock).slice(0, 8);
    if (low.length) L.push('⚠️ قاربت على النفاد:', ...low.map((p) => `   • ${esc(p.name)} (${p.stock})`));
  }
  return L.join('\n');
}

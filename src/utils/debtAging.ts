import type { Customer, Invoice, CustomerDebtEntry } from '../types';

export const AGING_BUCKETS = [
  { key: 'b0', label: '0–30 يوم', from: 0, to: 30 },
  { key: 'b1', label: '31–60 يوم', from: 31, to: 60 },
  { key: 'b2', label: '61–90 يوم', from: 61, to: 90 },
  { key: 'b3', label: 'أكثر من 90 يوم', from: 91, to: Infinity },
] as const;

export interface AgingRow {
  customer: Customer;
  total: number;
  buckets: number[];       // بحسب AGING_BUCKETS
  oldestDays: number;      // عمر أقدم مبلغ غير مسدَّد
  overdueAmount: number;   // المتجاوز لتاريخ الاستحقاق (إن حُدّد)
  overdueDays: number;     // أقصى تأخر عن الاستحقاق
}

const dayMs = 86400000;
const ageDays = (iso: string, now: number) => {
  const t = new Date(iso).getTime();
  return isNaN(t) ? 0 : Math.max(0, Math.floor((now - t) / dayMs));
};
const bucketOf = (days: number) => AGING_BUCKETS.findIndex((b) => days >= b.from && days <= b.to);

/**
 * أعمار الديون: يُوزَّع دين كل زبون الحالي (totalDebt) على مصادره (قوائم آجلة + ديون يدوية)
 * بطريقة «الأقدم يُسدَّد أولاً»: التسديدات تُطفئ الأقدم، فيبقى الدين منسوباً للأحدث.
 * ما زاد من الدين عن المصادر المعروفة (رصيد افتتاحي) يُنسب لتاريخ إنشاء الزبون.
 */
export function buildAging(
  customers: Customer[],
  invoices: Invoice[],
  debtEntries: CustomerDebtEntry[],
  now = Date.now(),
): AgingRow[] {
  const today = new Date(now).toISOString().slice(0, 10);
  const out: AgingRow[] = [];
  for (const c of customers) {
    const debt = Number(c.totalDebt) || 0;
    if (debt <= 0.0001) continue;
    type Src = { date: string; amount: number; due?: string };
    const srcs: Src[] = [];
    for (const i of invoices) {
      if (i.customerId !== c.id || i.status === 'returned') continue;
      const rem = Number(i.remainingAmount) || 0;
      if (rem > 0 && i.debtApplied !== false) srcs.push({ date: i.date || i.createdAt || c.createdAt, amount: rem, due: i.paymentDueDate });
    }
    for (const e of debtEntries) {
      if (e.customerId !== c.id) continue;
      const a = Number(e.amount) || 0;
      if (a > 0) srcs.push({ date: e.date, amount: a });
    }
    srcs.sort((a, b) => (b.date || '').localeCompare(a.date || '')); // الأحدث أولاً
    let left = debt;
    const buckets = [0, 0, 0, 0];
    let oldest = 0;
    let overdue = 0;
    let overdueDays = 0;
    for (const s of srcs) {
      if (left <= 0.0001) break;
      const take = Math.min(left, s.amount);
      left -= take;
      const d = ageDays(s.date, now);
      const bi = bucketOf(d);
      if (bi >= 0) buckets[bi] += take;
      oldest = Math.max(oldest, d);
      if (s.due && s.due.slice(0, 10) < today) {
        overdue += take;
        overdueDays = Math.max(overdueDays, Math.max(1, ageDays(s.due, now)));
      }
    }
    if (left > 0.0001) {
      const d = ageDays(c.createdAt, now);
      const bi = bucketOf(d);
      if (bi >= 0) buckets[bi] += left;
      oldest = Math.max(oldest, d);
    }
    out.push({ customer: c, total: debt, buckets, oldestDays: oldest, overdueAmount: overdue, overdueDays });
  }
  return out.sort((a, b) => b.oldestDays - a.oldestDays || b.total - a.total);
}

/** زبائن لديهم مبالغ تجاوزت تاريخ استحقاقها (للتذكير) */
export const overdueRows = (rows: AgingRow[]) => rows.filter((r) => r.overdueAmount > 0.0001);

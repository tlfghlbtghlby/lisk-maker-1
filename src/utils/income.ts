import type { IncomeEntry } from '../types';

/** الربح المحتسب من وارد: لا شيء / كله / جزء منه (لا يزيد عن المبلغ) */
export const incomeProfitOf = (i: Pick<IncomeEntry, 'amount' | 'profitMode' | 'profitAmount'>): number => {
  const amt = Math.max(0, Number(i.amount) || 0);
  if (i.profitMode === 'full') return amt;
  if (i.profitMode === 'partial') return Math.max(0, Math.min(amt, Number(i.profitAmount) || 0));
  return 0;
};

export const INCOME_CATEGORIES = ['مال قديم', 'دفعة / سلفة مستردة', 'إيراد جانبي', 'بيع غير مسجَّل', 'أخرى'];

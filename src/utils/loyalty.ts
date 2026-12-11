import type { LoyaltySettings } from '../types';

export const DEFAULT_LOYALTY: LoyaltySettings = { enabled: false, promptMin: 1, earnBy: 'sales', earnStep: 100000, earnPoints: 1, pointValue: 1000, pointCurrency: 'store' };
export const getLoyalty = (s: any): LoyaltySettings => ({ ...DEFAULT_LOYALTY, ...(s?.loyalty || {}) });

/** قيمة النقطة الواحدة بعملة المتجر (إن كانت محددة بالدولار تُحوَّل بسعر الصرف المحفوظ). */
export const loyaltyPointValue = (l: Partial<LoyaltySettings> | undefined, usdRate: number): number => {
  const v = Number(l?.pointValue) || 0;
  return l?.pointCurrency === 'USD' ? v * (Number(usdRate) || 0) : v;
};

/** النقاط المكتسبة من قائمة: لكل «خطوة» كاملة من المبلغ (مبيعات أو ربح) عدد النقاط المحدد. */
export const loyaltyEarnedFor = (l: Partial<LoyaltySettings> | undefined, salesBasis: number, profitBasis: number): number => {
  const step = Number(l?.earnStep) || 0, pts = Number(l?.earnPoints) || 0;
  if (!l?.enabled || step <= 0 || pts <= 0) return 0;
  const basis = l.earnBy === 'profit' ? profitBasis : salesBasis;
  return basis > 0 ? Math.floor(basis / step) * pts : 0;
};

export const ageFromBirth = (birth?: string, now = new Date()): number | null => {
  if (!birth) return null;
  const b = new Date(birth);
  if (isNaN(b.getTime()) || b > now) return null;
  let a = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) a--;
  return a;
};

/** نقاط تُعرض بكسر مختصر (حتى 3 منازل). */
export const fmtPoints = (n: number) => String(Math.round((Number(n) || 0) * 1000) / 1000);

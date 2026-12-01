import type { EPayMethod } from '../types';

/** الشركات الافتراضية للدفع الإلكتروني (يضيف صاحب المحل غيرها من الإعدادات) */
export const DEFAULT_EPAY: EPayMethod[] = [
  { id: 'superkey', name: 'سوبر كي', icon: '💳' },
  { id: 'qasa', name: 'القاصة', icon: '🏦' },
];

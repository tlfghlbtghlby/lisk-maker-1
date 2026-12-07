/** مدد تفعيل الميزات التي يحددها المدير العام: نافذة (من/إلى) لكل ميزة. غياب النافذة = مدى الحياة إلى حين الإيقاف. */
export interface FeatureWindow { from?: string; to?: string }
export type FeatureTimers = Record<string, FeatureWindow | undefined>;

export const TIMER_FEATURES: { key: string; label: string }[] = [
  { key: 'enableShifts', label: 'الشفتات' },
  { key: 'enableSessions', label: 'الجلسات' },
  { key: 'enableSalesReps', label: 'نظام المندوبين والأرباح' },
  { key: 'enableSupervisor', label: 'جلسة المشرف' },
  { key: 'enableEmployee', label: 'جلسة الموظف' },
  { key: 'enableCustomerPriceChecker', label: 'قارئ أسعار الزبائن' },
  { key: 'enableTelegram', label: 'التليجرام' },
  { key: 'enableModernDesign', label: 'التصميم الحديث' },
  { key: 'enableWholesalePrice', label: 'سعر الجملة' },
  { key: 'enableSpecialPrice', label: 'السعر الخاص' },
  { key: 'enableAccounting', label: 'خانة المحاسبة' },
  { key: 'enableStaff', label: 'الموظفون وحضورهم' },
  { key: 'enableCheckerPlus', label: 'قارئ الأسعار المتقدم' },
];

/** ساعة لا تتراجع أبداً (تعمل دون اتصال): تأخير ساعة الجهاز لا يمدّد مدة الميزة */
export function monotonicFeatureNow(): number {
  const now = Date.now();
  try {
    const last = Number(localStorage.getItem('ft_last_seen') || 0);
    const eff = Math.max(now, last);
    if (eff !== last) localStorage.setItem('ft_last_seen', String(eff));
    return eff;
  } catch { return now; }
}

/** هل الميزة داخل نافذتها الزمنية الآن؟ (بلا نافذة = نعم) */
export function featureTimerOk(timers: FeatureTimers | undefined | null, key: string, now: number = monotonicFeatureNow()): boolean {
  const w = timers?.[key];
  if (!w) return true;
  if (w.from) { const f = Date.parse(w.from); if (!isNaN(f) && now < f) return false; }
  if (w.to) { const t = Date.parse(w.to); if (!isNaN(t) && now > t) return false; }
  return true;
}

/** تنظيف الخريطة: يحذف النوافذ الفارغة */
export function cleanTimers(t: FeatureTimers): FeatureTimers {
  const out: FeatureTimers = {};
  for (const k of Object.keys(t || {})) {
    const w = t[k];
    if (w && (w.from || w.to)) out[k] = { ...(w.from ? { from: w.from } : {}), ...(w.to ? { to: w.to } : {}) };
  }
  return out;
}

/** حقول الميزات التي تُزامَن من حساب السحابة إلى الجلسة المحلية */
export const FEATURE_SYNC_KEYS = ['enableShifts','enableSalesReps','enableSupervisor','enableEmployee','enableCustomerPriceChecker','enableTelegram','enableModernDesign','enableWholesalePrice','enableSpecialPrice','enableAccounting','enableStaff','enableCheckerPlus','enableSessions'] as const;

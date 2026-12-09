import { DeviceSession } from '../types';

/** نوع التطبيق الذي سُجّلت منه الجلسة: تطبيق أندرويد، تطبيق ويندوز، أو المتصفح (ويب) */
export type DevicePlatform = 'android' | 'windows' | 'web';

export const DEVICE_PLATFORMS: DevicePlatform[] = ['android', 'web', 'windows'];

export const PLATFORM_LABELS: Record<DevicePlatform, string> = {
  android: 'تطبيق أندرويد',
  web: 'ويب (متصفح)',
  windows: 'تطبيق ويندوز',
};

/** حدود الأجهزة لكل نوع: غير موجود = بلا حد، 0 = ممنوع، رقم = العدد الأقصى للأجهزة المسجلة */
export type DeviceLimits = Partial<Record<DevicePlatform, number>>;

/** يحدّد نوع التطبيق الحالي. التطبيق الأصلي لأندرويد (Capacitor أو Kotlin) = android، وتطبيق Electron = windows، وغير ذلك = ويب */
export const detectPlatform = (): DevicePlatform => {
  if (typeof window === 'undefined') return 'web';
  const w = window as any;
  try {
    if (w.Capacitor?.isNativePlatform?.() && String(w.Capacitor?.getPlatform?.() || '').toLowerCase() === 'android') return 'android';
  } catch {}
  if (w.electronAPI || w.electron) return 'windows';
  return 'web';
};

/** ينظّف حدود الأجهزة القادمة من السحابة: أعداد صحيحة بين 0 و 999 فقط، وما سواها يُعتبر بلا حد */
export const sanitizeDeviceLimits = (raw: any): DeviceLimits => {
  const out: DeviceLimits = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const k of DEVICE_PLATFORMS) {
    const v = raw[k];
    if (v === null || v === undefined || v === '') continue;
    const n = Math.floor(Number(v));
    if (Number.isFinite(n) && n >= 0) out[k] = Math.min(999, n);
  }
  return out;
};

/** الجلسة تُعتبر متصلة الآن إذا نبضت خلال آخر دقيقتين (النبض كل 20 ثانية) */
export const SESSION_ONLINE_MS = 2 * 60 * 1000;
export const isSessionOnline = (lastActive: string | undefined | null): boolean => {
  const t = lastActive ? new Date(lastActive).getTime() : 0;
  return t > 0 && Date.now() - t < SESSION_ONLINE_MS;
};

/** نص "آخر ظهور" بالعربية: قبل دقائق/ساعات/أيام، ثم التاريخ الكامل */
export const formatLastSeen = (lastActive: string | undefined | null): string => {
  const t = lastActive ? new Date(lastActive).getTime() : 0;
  if (!t) return 'غير معروف';
  const diff = Math.max(0, Date.now() - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'قبل لحظات';
  if (min < 60) return `قبل ${min} دقيقة`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `قبل ${hr} ساعة`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `قبل ${day} يوم`;
  return new Date(t).toLocaleString('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' });
};

/** هل يفهم هذا الجهاز نظام التغييرات؟ الجلسات القديمة لا تحمل الحقل فتُعدّ غير داعمة */
export const supportsDelta = (s: { supportsDelta?: boolean } | null | undefined): boolean => s?.supportsDelta === true;

export const versionLabel = (s: { appVersion?: string } | null | undefined): string => (s?.appVersion ? `v${s.appVersion}` : 'إصدار قديم');

/** منصة الجلسة؛ الجلسات القديمة المسجلة قبل إضافة الحقل تُعد ويب إلى أن تنبض من جديد */
export const platformOf = (s: { platform?: string } | null | undefined): DevicePlatform =>
  s?.platform === 'android' || s?.platform === 'windows' ? s.platform : 'web';

export const getOrCreateDeviceId = (): string => {
  try {
    const existing = localStorage.getItem('pos_device_id');
    if (existing && existing.trim()) {
      return existing.trim();
    }
    const fresh = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 9);
    localStorage.setItem('pos_device_id', fresh);
    return fresh;
  } catch {
    return 'dev_fallback_' + Date.now().toString(36);
  }
};

export const getOrCreateSessionId = (userId: string): string => {
  const deviceId = getOrCreateDeviceId();
  return `sess_${userId || 'guest'}_${deviceId}`;
};

export interface DetectedSystemInfo {
  deviceType: 'desktop' | 'mobile' | 'tablet';
  deviceName: string;
  os: string;
  browser: string;
  location: string;
}

export const detectSystemInfo = (): DetectedSystemInfo => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      deviceType: 'desktop',
      deviceName: 'جهاز مكتبي (كمبيوتر)',
      os: 'Windows / PC',
      browser: 'Web Browser',
      location: 'العراق (موقع تقريبي)',
    };
  }

  const ua = navigator.userAgent || '';
  
  // 1. Detect Device Type
  const isTablet = /(ipad|tablet|(android(?!.*mobile))|(windows(?!.*phone)(.*touch))|kindle|playbook|silk)/i.test(ua);
  const isMobile = !isTablet && /(android|iphone|ipod|mobile|phone|blackberry|iemobile|opera mini)/i.test(ua);
  const deviceType: 'desktop' | 'mobile' | 'tablet' = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';

  // 2. Detect OS
  let os = 'نظام غير محدد';
  if (/windows nt 10.0/i.test(ua)) os = 'Windows 10 / 11';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/android/i.test(ua)) os = 'Android (أندرويد)';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS (آبل)';
  else if (/macintosh|mac os x/i.test(ua)) os = 'macOS (ماك)';
  else if (/linux/i.test(ua)) os = 'Linux';

  // 3. Detect Browser
  let browser = 'متصفح الإنترنت';
  if (/edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/chrome|crios/i.test(ua)) browser = 'Google Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Mozilla Firefox';
  else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = 'Apple Safari';
  else if (/opr\//i.test(ua)) browser = 'Opera';

  // 4. Generate friendly Arabic device name
  let deviceName = '';
  if (deviceType === 'desktop') {
    deviceName = `كمبيوتر (${os})`;
  } else if (deviceType === 'tablet') {
    deviceName = `جهاز لوحي تاب (${os})`;
  } else {
    deviceName = `هاتف محمول (${os})`;
  }

  // 5. Detect Approximate Location from Timezone & Locale
  let location = 'العراق (موقع تقريبي)';
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      if (tz.includes('Baghdad') || tz === 'Asia/Baghdad') {
        location = 'العراق / بغداد (Asia/Baghdad)';
      } else if (tz.includes('Basra') || tz === 'Asia/Basra') {
        location = 'العراق / البصرة';
      } else if (tz.includes('Riyadh')) {
        location = 'السعودية / الرياض';
      } else if (tz.includes('Cairo')) {
        location = 'مصر / القاهرة';
      } else if (tz.includes('Dubai')) {
        location = 'الإمارات / دبي';
      } else if (tz.includes('Amman')) {
        location = 'الأردن / عمان';
      } else if (tz.includes('Damascus')) {
        location = 'سوريا / دمشق';
      } else if (tz.includes('Beirut')) {
        location = 'لبنان / بيروت';
      } else if (tz.includes('Kuwait')) {
        location = 'الكويت';
      } else {
        const parts = tz.split('/');
        const city = parts[parts.length - 1].replace(/_/g, ' ');
        location = `${city} (${tz})`;
      }
    }
  } catch {}

  return {
    deviceType,
    deviceName,
    os,
    browser,
    location,
  };
};

/** اسم الجهاز كما سمّاه المدير (مع علامة الجهاز الرئيسي)، أو null إن لم يُسمَّ */
export const deviceLabelOf = (
  settings: { deviceLabels?: Record<string, string>; mainDevices?: { web?: string; android?: string } } | null | undefined,
  deviceId: string | undefined | null,
): string | null => {
  if (!deviceId) return null;
  const name = settings?.deviceLabels?.[deviceId]?.trim();
  const main = settings?.mainDevices?.web === deviceId || settings?.mainDevices?.android === deviceId;
  if (!name && !main) return null;
  return (name || 'جهاز المدير') + (main ? ' ★' : '');
};

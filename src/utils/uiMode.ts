// «وضع سطح المكتب»: الوضع الثالث بجانب الاعتيادي والعصري. يغيّر الواجهات جذرياً (قائمة جانبية، شاشة رئيسية بمربعات داكنة،
// جداول بترويسة صفراء، أزرار سفلية...) بطبقة تنسيق desk.css وصنف desk على <html>. لا يمس البيانات ولا المنطق.
// الأوضاع الثلاثة متنافية: تفعيل أحدها يُطفئ الآخرين، والاعتيادي هو الافتراضي.
import { useEffect, useState } from 'react';
import { isModernMode, setModernMode } from './modernMode';

export const DESK_LS_KEY = 'mufakir_desk';
export type UiMode = 'classic' | 'modern' | 'desk' | 'cash';
export const CASH_LS_KEY = 'mufakir_cash';
const EVT = 'mufakir-desk-change';

/** وضع سطح المكتب للويندوز/الويب فقط؛ تطبيق الأندرويد له واجهته ولا يتأثر به إطلاقاً. */
export const deskModeSupported: boolean = (() => {
  try {
    const c = (window as any).Capacitor; // يُحقن في تطبيق الأندرويد فقط
    return !(c?.isNativePlatform?.() && c.getPlatform?.() === 'android');
  } catch {
    return true;
  }
})();

export function isDeskMode(): boolean {
  if (!deskModeSupported) return false;
  try { return localStorage.getItem(DESK_LS_KEY) === '1'; } catch { return false; }
}

/** الوضع الرابع «الكاشير»: يستعمل هيكل سطح المكتب (قائمة جانبية وجداول) بقشرة cash.css المستقلة. */
export function isCashMode(): boolean {
  try { return isDeskMode() && localStorage.getItem(CASH_LS_KEY) === '1'; } catch { return false; }
}

export function getUiMode(): UiMode {
  if (isCashMode()) return 'cash';
  if (isDeskMode()) return 'desk';
  return isModernMode() ? 'modern' : 'classic';
}

/** يضبط الوضع ويطفئ غيره. الوضع العصري يبقى بمفتاحه القديم كي لا يتأثر أي جهاز محدَّث لاحقاً. */
export function setUiMode(mode: UiMode): void {
  if ((mode === 'desk' || mode === 'cash') && !deskModeSupported) return;
  const deskLike = mode === 'desk' || mode === 'cash';
  try { localStorage.setItem(DESK_LS_KEY, deskLike ? '1' : '0'); localStorage.setItem(CASH_LS_KEY, mode === 'cash' ? '1' : '0'); } catch { /* ignore */ }
  if (typeof document !== 'undefined') { document.documentElement.classList.toggle('desk', deskLike); document.documentElement.classList.toggle('cash', mode === 'cash'); }
  setModernMode(mode === 'modern');
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVT));
}

export function installDeskMode(): void {
  if (typeof document === 'undefined') return;
  const on = isDeskMode();
  document.documentElement.classList.toggle('desk', on);
  document.documentElement.classList.toggle('cash', isCashMode());
  if (on && isModernMode()) setModernMode(false); // التنافي
}

export function useDeskMode(): boolean {
  const [on, setOn] = useState<boolean>(() => isDeskMode());
  useEffect(() => {
    const h = () => setOn(isDeskMode());
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);
  return on;
}

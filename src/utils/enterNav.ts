// «Enter = انتقال»: عند التفعيل (إعداد محفوظ على هذا الجهاز فقط) يُحرّك Enter المؤشر إلى الحقل التالي
// داخل النافذة، وآخر Enter (في آخر حقل) يُنفّذ الحفظ كالمعتاد. في جدول «التعديل المباشر» ينزل إلى السطر التالي.
import { topmostOverlay } from './modalKeyGuard';

export const ENTER_NAV_KEY = 'mufakir_enter_nav';
export const isEnterNavOn = (): boolean => {
  try { return localStorage.getItem(ENTER_NAV_KEY) === '1'; } catch { return false; }
};
export const setEnterNav = (v: boolean) => {
  try { localStorage.setItem(ENTER_NAV_KEY, v ? '1' : '0'); } catch { /* ignore */ }
};

const SKIP_TYPES = new Set(['hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image', 'range', 'color']);
const isField = (el: Element | null): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
  !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');

function usable(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): boolean {
  if (el.disabled || el.tabIndex < 0) return false;
  if (el instanceof HTMLInputElement && (SKIP_TYPES.has(el.type) || el.readOnly)) return false;
  if (el instanceof HTMLTextAreaElement && el.readOnly) return false;
  if (el.closest('[data-no-enter-nav]')) return false;
  const r = el.getClientRects();
  if (r.length === 0) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none';
}

function focusField(el: HTMLElement) {
  try {
    el.focus();
    if (el instanceof HTMLInputElement && ['text', 'number', 'tel', 'search', 'email', 'url', 'password'].includes(el.type)) el.select();
  } catch { /* ignore */ }
}

/** الحقل التالي داخل نطاق النافذة/النموذج، أو null إن كان الحقل الأخير */
function nextInScope(target: HTMLElement): HTMLElement | null {
  const overlay = topmostOverlay();
  if (!overlay || !overlay.contains(target)) return null;
  const form = target.closest('form') as HTMLElement | null;
  const scope: HTMLElement = form && overlay.contains(form) ? form : overlay;
  const list = Array.from(scope.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')).filter(usable);
  const i = list.indexOf(target as any);
  return i >= 0 && i < list.length - 1 ? list[i + 1] : null;
}

/** جدول التعديل المباشر: نفس العمود في السطر التالي */
function nextRowCell(target: HTMLInputElement): HTMLElement | null {
  const tid = target.getAttribute('data-testid');
  const table = target.closest('table') || document;
  const col = Array.from(table.querySelectorAll<HTMLInputElement>('input[data-inline-cell]')).filter((x) => x.getAttribute('data-testid') === tid && usable(x));
  const i = col.indexOf(target);
  return i >= 0 && i < col.length - 1 ? col[i + 1] : null;
}

const plainEnter = (e: KeyboardEvent) => e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing && e.isTrusted;

let installed = false;
export function installEnterNav() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  // الحقول العادية: نمنع الإجراء الافتراضي (الحفظ) وننتقل للحقل التالي؛ آخر حقل يُترك لحفظه الطبيعي
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!plainEnter(e) || !isEnterNavOn()) return;
    const t = e.target as HTMLElement | null;
    if (!isField(t) || t instanceof HTMLTextAreaElement) return;
    if (t instanceof HTMLInputElement && SKIP_TYPES.has(t.type)) return;
    if (t.closest('[data-no-enter-nav]') || t.closest('[data-enter-own]')) return;
    const next = t instanceof HTMLInputElement && t.hasAttribute('data-inline-cell') ? nextRowCell(t) : nextInScope(t);
    if (!next) return; // آخر حقل: يُنفَّذ الحفظ/الإجراء الأصلي
    e.preventDefault();
    e.stopPropagation();
    focusField(next);
  }, true);

  // حقول لها Enter خاص بها (اختيار من قائمة منسدلة...): نترك فعلها يتم أولاً ثم ننتقل
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!plainEnter(e) || !isEnterNavOn()) return;
    const t = e.target as HTMLElement | null;
    if (!isField(t) || !t.closest('[data-enter-own]') || t.closest('[data-no-enter-nav]')) return;
    const next = nextInScope(t);
    if (!next) return;
    e.preventDefault(); // لا حفظ قبل آخر حقل
    setTimeout(() => focusField(next), 0);
  }, false);
}

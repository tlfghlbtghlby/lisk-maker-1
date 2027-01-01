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

/** جدول التعديل المباشر: الحقل التالي داخل نفس السطر أولاً، وعند انتهاء السطر أول حقل في السطر التالي */
function inlineRowOf(t: HTMLElement): HTMLTableRowElement | null {
  const tr = t.closest('tr') as HTMLTableRowElement | null;
  return tr && tr.querySelector('[data-inline-cell]') ? tr : null;
}
function nextRowWise(target: HTMLElement): HTMLElement | null {
  const row = inlineRowOf(target);
  if (!row) return null;
  const fieldsOf = (tr: Element) => Array.from(tr.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')).filter(usable);
  const here = fieldsOf(row);
  const i = here.indexOf(target as any);
  if (i >= 0 && i < here.length - 1) return here[i + 1];
  let tr: Element | null = row.nextElementSibling;
  while (tr) {
    const f = tr.querySelector('[data-inline-cell]') ? fieldsOf(tr) : [];
    if (f.length) return f[0];
    tr = tr.nextElementSibling;
  }
  return null;
}

/** آخر حقل في النافذة: نحفظ صراحةً بزر الحفظ الأول في النموذج */
function saveForm(t: HTMLElement): boolean {
  const form = t.closest('form') as HTMLFormElement | null;
  if (!form) return false;
  const btn = Array.from(form.querySelectorAll<HTMLButtonElement>('button[type="submit"]')).find((b) => !b.disabled && b.getClientRects().length > 0);
  try { form.requestSubmit(btn); return true; } catch { return false; }
}

const plainEnter = (e: KeyboardEvent) => e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing && e.isTrusted;

let installed = false;
export function installEnterNav() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  // الحقول العادية: ننتقل للحقل التالي؛ في آخر حقل من النموذج نحفظ صراحةً
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!plainEnter(e) || !isEnterNavOn()) return;
    const t = e.target as HTMLElement | null;
    if (!isField(t) || t instanceof HTMLTextAreaElement) return;
    if (t instanceof HTMLInputElement && SKIP_TYPES.has(t.type)) return;
    if (t.closest('[data-no-enter-nav]') || t.closest('[data-enter-own]')) return;
    const inline = !!inlineRowOf(t);
    const next = inline ? nextRowWise(t) : nextInScope(t);
    if (next) { e.preventDefault(); e.stopPropagation(); focusField(next); return; }
    if (inline) return; // آخر خلية في الجدول: يحفظها InlineCell عند Enter
    const overlay = topmostOverlay();
    if (overlay && overlay.contains(t) && saveForm(t)) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // حقول لها Enter خاص بها (اختيار من قائمة...): نترك فعلها أولاً؛ إن لم يستهلكه ننتقل أو نحفظ
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!plainEnter(e) || !isEnterNavOn()) return;
    const t = e.target as HTMLElement | null;
    if (!isField(t) || !t.closest('[data-enter-own]') || t.closest('[data-no-enter-nav]')) return;
    const next = nextInScope(t);
    const consumed = e.defaultPrevented; // اختار عنصراً من القائمة
    e.preventDefault();
    if (next) { setTimeout(() => focusField(next), 0); return; }
    if (!consumed) {
      const overlay = topmostOverlay();
      if (overlay && overlay.contains(t)) saveForm(t);
    }
  }, false);
}

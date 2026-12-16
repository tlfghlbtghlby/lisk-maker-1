import { posSizes } from './posSizes';

/** سحب يدوي لحدود الأعمدة والصفوف في الجداول التي تحمل data-resizable (يُحفظ لهذا الجهاز فقط).
 *  - حافة عمود في الترويسة: تغيير عرضه. - حافة سفلية لأي صف: تغيير ارتفاع كل الصفوف. */
const EDGE = 6;
type Drag = { kind: 'col'; th: HTMLElement; table: HTMLTableElement; key: string; side: 'l' | 'r'; x: number; w: number } | { kind: 'row'; y: number; pad: number };
let drag: Drag | null = null;

const keyOf = (t: HTMLElement) => 'mufakir_cols_' + (t.getAttribute('data-resizable') || 'x');
const ths = (t: HTMLTableElement) => Array.from(t.querySelectorAll<HTMLElement>('thead tr:first-child > th'));

function applySaved(t: HTMLTableElement) {
  try {
    const w: number[] | null = JSON.parse(localStorage.getItem(keyOf(t)) || 'null');
    const h = ths(t);
    if (!w || w.length !== h.length) return;
    t.style.tableLayout = 'fixed';
    h.forEach((el, i) => { if (w[i] > 0) el.style.width = w[i] + 'px'; });
  } catch { /* ignore */ }
}

function hit(e: MouseEvent): { table: HTMLTableElement; cell: HTMLElement; col?: 'l' | 'r'; row?: boolean } | null {
  const cell = (e.target as HTMLElement | null)?.closest?.('th,td') as HTMLElement | null;
  const table = cell?.closest('table[data-resizable]') as HTMLTableElement | null;
  if (!cell || !table) return null;
  const r = cell.getBoundingClientRect();
  if (cell.tagName === 'TH') {
    if (Math.abs(e.clientX - r.right) <= EDGE) return { table, cell, col: 'r' };
    if (Math.abs(e.clientX - r.left) <= EDGE) return { table, cell, col: 'l' };
    return null;
  }
  if (cell.closest('tbody') && Math.abs(e.clientY - r.bottom) <= EDGE) return { table, cell, row: true };
  return null;
}

export function installTableResize() {
  if (typeof document === 'undefined') return;
  document.addEventListener('mousemove', (e) => {
    if (drag) {
      if (drag.kind === 'col') {
        const dx = e.clientX - drag.x;
        const w = Math.max(24, Math.round(drag.w + (drag.side === 'r' ? dx : -dx)));
        drag.th.style.width = w + 'px';
      } else posSizes.set({ rowPad: Math.max(0, Math.min(60, Math.round(drag.pad + (e.clientY - drag.y) / 2))) });
      return;
    }
    const h = hit(e);
    const tb = (e.target as HTMLElement | null)?.closest?.('table[data-resizable]') as HTMLElement | null;
    if (tb) tb.style.cursor = h?.col ? 'col-resize' : h?.row ? 'row-resize' : '';
  });
  document.addEventListener('mousedown', (e) => {
    const h = hit(e);
    if (!h || e.button !== 0) return;
    e.preventDefault();
    if (h.col) {
      const all = ths(h.table);
      // نثبّت عرض كل الأعمدة الحالية كي لا تقفز الأخرى أثناء السحب
      h.table.style.tableLayout = 'fixed';
      all.forEach((el) => { el.style.width = el.getBoundingClientRect().width + 'px'; });
      drag = { kind: 'col', th: h.cell, table: h.table, key: keyOf(h.table), side: h.col, x: e.clientX, w: h.cell.getBoundingClientRect().width };
    } else drag = { kind: 'row', y: e.clientY, pad: posSizes.get().rowPad };
  });
  document.addEventListener('mouseup', () => {
    if (drag?.kind === 'col') {
      try { localStorage.setItem(drag.key, JSON.stringify(ths(drag.table).map((el) => Math.round(el.getBoundingClientRect().width)))); } catch { /* ignore */ }
    }
    drag = null;
  });
  // جداول تُنشأ لاحقاً: نعيد تطبيق الأعمدة المحفوظة مرة واحدة لكل جدول
  let q = 0;
  new MutationObserver(() => {
    if (q) return;
    q = requestAnimationFrame(() => {
      q = 0;
      document.querySelectorAll<HTMLTableElement>('table[data-resizable]:not([data-rz])').forEach((t) => { t.setAttribute('data-rz', '1'); applySaved(t); });
    });
  }).observe(document.body, { childList: true, subtree: true });
}

import { posSizes } from './posSizes';

/** سحب يدوي لحدود الأعمدة والصفوف في الجداول التي تحمل data-resizable (يُحفظ لهذا الجهاز فقط).
 *  - حافة عمود في الترويسة: تغيير عرضه. - حافة سفلية لأي صف: تغيير ارتفاع كل الصفوف. */
const EDGE = 6;
type Drag = { kind: 'col'; a: HTMLElement; wa: number; table: HTMLTableElement; key: string; x: number } | { kind: 'row'; y: number; pad: number };
let drag: Drag | null = null;

const keyOf = (t: HTMLElement) => 'mufakir_cols_' + (t.getAttribute('data-resizable') || 'x');
const ths = (t: HTMLTableElement) => Array.from(t.querySelectorAll<HTMLElement>('thead tr:first-child > th'));
const MIN = 16;
/** مقياس zoom الصفحة (html{zoom}): getBoundingClientRect وclientX بوحدات الشاشة بينما style.width بوحدات CSS غير المكبّرة */
export const zoomOf = (el: HTMLElement) => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;
const cssW = (el: HTMLElement) => el.offsetWidth;

/** السحب مباشر: العمود يأخذ بالضبط العرض الذي تسحبه إليه، وعرض الجدول = مجموع الأعمدة. لا تصحيح تلقائي. */
function setWidths(t: HTMLTableElement, w: number[]) {
  t.style.tableLayout = 'fixed';
  t.style.width = w.reduce((a, c) => a + c, 0) + 'px';
  t.style.maxWidth = 'none';
  ths(t).forEach((el, i) => { el.style.width = w[i] + 'px'; });
}

function applySaved(t: HTMLTableElement) {
  try {
    const raw = JSON.parse(localStorage.getItem(keyOf(t)) || 'null');
    const h = ths(t);
    if (!raw || raw.v !== 2 || !Array.isArray(raw.w) || raw.w.length !== h.length) { if (raw) localStorage.removeItem(keyOf(t)); return; } // صيغ قديمة تُهمل
    setWidths(t, raw.w.map((x: number) => Math.max(MIN, Number(x) || MIN)));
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
      if (e.buttons === 0) { endDrag(); return; } // الزر لم يعد مضغوطاً (أُفلت خارج النافذة مثلاً): ننهي السحب فلا يبقى العمود يتبع المؤشر
      if (drag.kind === 'col') {
        // الحدّ يتبع المؤشر تماماً: العمود A على يمين الحدّ في الجدول العربي، تحريكه يساراً يكبّره
        const z = zoomOf(drag.table);
        const w = ths(drag.table).map(cssW);
        const all = ths(drag.table);
        w[all.indexOf(drag.a)] = Math.max(MIN, Math.round(drag.wa - (e.clientX - drag.x) / z));
        setWidths(drag.table, w);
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
      const i = all.indexOf(h.cell);
      const a = h.col === 'r' ? all[i - 1] : h.cell; // العمود الذي يقع الحدّ عند طرفه الأيسر
      if (!a) return;
      setWidths(h.table, all.map(cssW));
      drag = { kind: 'col', a, wa: cssW(a), table: h.table, key: keyOf(h.table), x: e.clientX };
    } else drag = { kind: 'row', y: e.clientY, pad: posSizes.get().rowPad };
  });
  const endDrag = () => {
    const d = drag;
    if (d && d.kind === 'col') {
      try { localStorage.setItem(d.key, JSON.stringify({ v: 2, w: ths(d.table).map(cssW) })); } catch { /* ignore */ }
    }
    drag = null;
  };
  document.addEventListener('mouseup', endDrag);
  window.addEventListener('blur', endDrag);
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

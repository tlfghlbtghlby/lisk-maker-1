import { posSizes } from './posSizes';

/** سحب يدوي لحدود الأعمدة والصفوف في الجداول التي تحمل data-resizable (يُحفظ لهذا الجهاز فقط).
 *  - حافة عمود في الترويسة: تغيير عرضه. - حافة سفلية لأي صف: تغيير ارتفاع كل الصفوف. */
const EDGE = 6;
type Drag = { kind: 'col'; a: HTMLElement | null; b: HTMLElement | null; wa: number; wb: number; flex: HTMLElement; table: HTMLTableElement; key: string; x: number } | { kind: 'row'; y: number; pad: number };
let drag: Drag | null = null;

const keyOf = (t: HTMLElement) => 'mufakir_cols_' + (t.getAttribute('data-resizable') || 'x');
const ths = (t: HTMLTableElement) => Array.from(t.querySelectorAll<HTMLElement>('thead tr:first-child > th'));

function applySaved(t: HTMLTableElement) {
  try {
    const w: number[] | null = JSON.parse(localStorage.getItem(keyOf(t)) || 'null');
    const h = ths(t);
    if (!w || w.length !== h.length) return;
    if (!w.includes(0)) { localStorage.removeItem(keyOf(t)); return; } // صيغة قديمة بلا عمود مرن: كانت تسبب انضغاط المادة
    t.style.tableLayout = 'fixed';
    const MINFLEX = 120;
    h.forEach((el, i) => { if (w[i] > 0) el.style.width = w[i] + 'px'; else { el.style.width = 'auto'; t.dataset.flex = String(i); } }); // 0 = العمود المرن يأخذ الباقي (auto صريحة كي لا تعود لعرض كلاس tailwind)
    // عروض محفوظة قديمة/خاطئة تخنق العمود المرن (المادة) أو تتجاوز الجدول: نرجع للوضع الافتراضي
    const flexEl = h[Number(t.dataset.flex)];
    if (flexEl && (flexEl.getBoundingClientRect().width < MINFLEX || t.scrollWidth > t.parentElement!.clientWidth + 2)) {
      localStorage.removeItem(keyOf(t)); t.style.tableLayout = ''; delete t.dataset.flex; h.forEach((el) => { el.style.width = ''; });
    }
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
        // الحدّ بين A (على يمينه) و B (على يساره) في جدول عربي: تحريكه يمنى يصغّر A ويكبّر B. العمود المرن لا يُثبَّت فيمتص الفرق.
        const dx = e.clientX - drag.x;
        const { a, b, flex } = drag;
        const pa = a?.style.width, pb = b?.style.width;
        if (a && a !== flex) a.style.width = Math.max(24, Math.round(drag.wa - dx)) + 'px';
        if (b && b !== flex) b.style.width = Math.max(24, Math.round(drag.wb + dx)) + 'px';
        // لا نسمح للعمود المرن (المادة) أن ينضغط تحت 120px ولا للجدول أن يتجاوز عرضه: نتجاهل الحركة الزائدة
        if (flex.getBoundingClientRect().width < 120 || drag.table.scrollWidth > (drag.table.parentElement?.clientWidth || 1e9) + 2) {
          if (a && pa !== undefined) a.style.width = pa;
          if (b && pb !== undefined) b.style.width = pb;
        }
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
      // الحدّ الأيمن للخلية: بينها وبين السابقة؛ الحدّ الأيسر: بينها وبين اللاحقة
      const a = h.col === 'r' ? (all[i - 1] || null) : h.cell;
      const b = h.col === 'r' ? h.cell : (all[i + 1] || null);
      const wd = all.map((el) => el.getBoundingClientRect().width);
      // العمود المرن ثابت لكل جدول (الأعرض عند أول سحب)؛ تغييره بين سحبتين كان يُرجع الأعمدة لعرض كلاس tailwind فتقفز كلها
      let fi = Number(h.table.dataset.flex);
      if (!(fi >= 0 && fi < all.length)) fi = Math.min(1, all.length - 1); // عمود المادة يمتص الفرق دائماً
      h.table.dataset.flex = String(fi);
      const flex = all[fi];
      h.table.style.tableLayout = 'fixed';
      all.forEach((el, k) => { el.style.width = k === fi ? 'auto' : wd[k] + 'px'; });
      drag = { kind: 'col', a, b, wa: a ? a.getBoundingClientRect().width : 0, wb: b ? b.getBoundingClientRect().width : 0, flex, table: h.table, key: keyOf(h.table), x: e.clientX };
    } else drag = { kind: 'row', y: e.clientY, pad: posSizes.get().rowPad };
  });
  document.addEventListener('mouseup', () => {
    const d = drag;
    if (d && d.kind === 'col') {
      try { localStorage.setItem(d.key, JSON.stringify(ths(d.table).map((el) => (el === d.flex ? 0 : Math.round(el.getBoundingClientRect().width))))); } catch { /* ignore */ }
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

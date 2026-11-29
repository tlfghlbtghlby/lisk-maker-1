// «عكس اللون»: كل كتابة تأخذ لوناً مغايراً للخلفية التي هي عليها (أسود على الفاتح، أبيض على الداكن).
// تعمل بمراقبة الصفحة وتعدّل لون النص عند ضعف التباين فقط، وتُلغى بالكامل عند الإيقاف.

export const AC_LS_KEY = 'mufakir_auto_contrast';
const ATTR = 'data-ac';
const MIN_RATIO = 7; // أي كتابة لا تتباين بوضوح مع خلفيتها تُعكس (أسود على الفاتح / أبيض على الداكن)

let on = false;
let obs: MutationObserver | null = null;
let queue = new Set<Element>();
let scheduled = false;

type RGBA = [number, number, number, number];

// تحويل أي لون CSS (rgb / oklch / oklab / color-mix / hsl ...) إلى sRGB عبر canvas.
// ضروري لأن Tailwind v4 يستخدم oklch وgetComputedStyle قد يعيده بصيغته الأصلية.
let cvs: CanvasRenderingContext2D | null = null;
const colorCache = new Map<string, RGBA | null>();
function toRGBA(c: string): RGBA | null {
  if (!c) return null;
  if (colorCache.has(c)) return colorCache.get(c)!;
  let out: RGBA | null = null;
  const m = c.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? parseFloat(x) * 2.55 : Number(x)));
    if (p.length >= 3 && !p.some((x) => Number.isNaN(x))) out = [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  if (!out) {
    try {
      if (!cvs) { const k = document.createElement('canvas'); k.width = k.height = 1; cvs = k.getContext('2d', { willReadFrequently: true }); }
      if (cvs) {
        const probe = (sentinel: string): number[] | null => {
          cvs!.clearRect(0, 0, 1, 1);
          cvs!.fillStyle = sentinel;
          cvs!.fillStyle = c;
          cvs!.fillRect(0, 0, 1, 1);
          const d = cvs!.getImageData(0, 0, 1, 1).data;
          return [d[0], d[1], d[2], d[3]];
        };
        const d1 = probe('#010203'), d2 = probe('#fdfcfb');
        // لون غير مفهوم: تبقى قيمة الـ sentinel فتختلف القراءتان
        if (d1 && d2 && d1[0] === d2[0] && d1[1] === d2[1] && d1[2] === d2[2] && d1[3] === d2[3]) {
          // canvas يخزّن بدون ألفا مسبقة الضرب: الألفا الجزئية تُقرأ كما هي تقريباً
          out = [d1[0], d1[1], d1[2], d1[3] / 255];
        }
      }
    } catch { out = null; }
  }
  if (colorCache.size > 800) colorCache.clear();
  colorCache.set(c, out);
  return out;
}
function lum([r, g, b]: RGBA): number {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a: RGBA, b: RGBA): number {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function over(top: RGBA, bottom: RGBA): RGBA {
  const a = top[3];
  return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1];
}

/** كل الألوان المذكورة داخل تدرّج (rgb/oklch/color-mix...) مع مراعاة الأقواس المتداخلة */
function gradientColors(bgImage: string): RGBA[] {
  const res: RGBA[] = [];
  const re = /(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bgImage))) {
    let depth = 1, i = m.index + m[0].length;
    while (i < bgImage.length && depth > 0) { const ch = bgImage[i++]; if (ch === '(') depth++; else if (ch === ')') depth--; }
    const token = bgImage.slice(m.index, i);
    const c = toRGBA(token);
    if (c) res.push(c);
    re.lastIndex = i;
  }
  return res;
}

function pageBase(): RGBA {
  const root = toRGBA(getComputedStyle(document.body).backgroundColor);
  if (root && root[3] >= 1) return root;
  const html = toRGBA(getComputedStyle(document.documentElement).backgroundColor);
  if (html && html[3] >= 1) return html;
  return document.documentElement.classList.contains('dark') || document.documentElement.getAttribute('data-theme') === 'dark' ? [7, 13, 24, 1] : [255, 255, 255, 1];
}

/**
 * الألوان المحتملة للخلفية الفعلية خلف العنصر (عدة عيّنات إن كانت تدرّجاً).
 * null إن كانت خلفية صورة لا يمكن قياسها.
 */
function backgroundSamples(el: Element): RGBA[] | null {
  const layers: RGBA[][] = []; // من الأعلى للأسفل
  let cur: Element | null = el;
  let opaque = false;
  while (cur && !opaque) {
    const cs = getComputedStyle(cur);
    const img = cs.backgroundImage;
    if (img && img !== 'none') {
      if (/gradient\(/.test(img)) {
        const cols = gradientColors(img);
        if (cols.length) {
          layers.push(cols);
          if (cols.every((c) => c[3] >= 1)) { opaque = true; break; }
        }
      } else {
        // صورة (url): إن كان تحتها لون صلب نعتمده (مثل سهم القائمة المنسدلة) وإلا غير قابلة للقياس
        const own = toRGBA(cs.backgroundColor);
        if (!own || own[3] < 1) return null;
      }
    }
    const bg = toRGBA(cs.backgroundColor);
    if (bg && bg[3] > 0) {
      layers.push([bg]);
      if (bg[3] >= 1) { opaque = true; break; }
    }
    cur = cur.parentElement;
  }
  let samples: RGBA[] = [opaque ? ([0, 0, 0, 1] as RGBA) : pageBase()];
  if (opaque) { // الطبقة الأخيرة مصمتة: أساس بلا شيء تحتها
    const last = layers.pop()!;
    samples = last.map((c) => [c[0], c[1], c[2], 1] as RGBA);
  }
  for (let i = layers.length - 1; i >= 0; i--) {
    const next: RGBA[] = [];
    for (const top of layers[i]) for (const base of samples) next.push(over(top, base));
    samples = next.length > 24 ? next.filter((_, k) => k % Math.ceil(next.length / 24) === 0) : next;
  }
  return samples;
}

function hasOwnText(el: Element): boolean {
  for (const n of Array.from(el.childNodes)) if (n.nodeType === 3 && (n.textContent || '').trim()) return true;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  // أيقونة SVG مباشرة تأخذ لونها من color (currentColor)
  for (const n of Array.from(el.children)) if (n.tagName.toLowerCase() === 'svg') return true;
  return false;
}

function ensureStyle() {
  if (document.getElementById('ac-style')) return;
  const st = document.createElement('style');
  st.id = 'ac-style';
  st.textContent = '[data-ac-ph="light"]::placeholder{color:rgba(255,255,255,.65)!important}[data-ac-ph="dark"]::placeholder{color:rgba(15,23,42,.6)!important}';
  document.head.appendChild(st);
}

function release(el: HTMLElement) {
  const prev = el.getAttribute(ATTR);
  if (prev === null) return;
  const [v, pr] = prev.split('|');
  if (v) el.style.setProperty('color', v, pr || '');
  else el.style.removeProperty('color');
  el.removeAttribute(ATTR);
  el.style.removeProperty('caret-color');
  el.removeAttribute('data-ac-ph');
}

function fix(el: Element) {
  if (!(el instanceof HTMLElement) || el.closest('.keep-light, [data-ac-skip], script, style, svg')) return;
  if (!hasOwnText(el)) return;
  // أعد القياس من اللون الأصلي
  if (el.hasAttribute(ATTR)) release(el);
  const cs = getComputedStyle(el);
  if (cs.visibility === 'hidden' || cs.display === 'none') return;
  if ((cs as any).webkitTextFillColor === 'rgba(0, 0, 0, 0)' || /transparent/.test((cs as any).webkitTextFillColor || '')) return; // نص متدرّج
  const fg = toRGBA(cs.color);
  const bgs = backgroundSamples(el);
  if (!fg || !bgs || !bgs.length) return;
  const worst = (c: RGBA) => Math.min(...bgs.map((b) => ratio(c[3] < 1 ? over(c, b) : c, b)));
  if (worst(fg) >= MIN_RATIO) return;
  const white: RGBA = [255, 255, 255, 1], black: RGBA = [15, 23, 42, 1];
  const pick = worst(white) >= worst(black) ? '#ffffff' : '#0f172a';
  el.setAttribute(ATTR, `${el.style.getPropertyValue('color')}|${el.style.getPropertyPriority('color')}`);
  el.style.setProperty('color', pick, 'important');
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.style.setProperty('caret-color', pick, 'important');
    el.setAttribute('data-ac-ph', pick === '#ffffff' ? 'light' : 'dark');
  }
}

function flush() {
  scheduled = false;
  if (!on) { queue.clear(); return; }
  const batch = Array.from(queue).slice(0, 400);
  batch.forEach((e) => queue.delete(e));
  for (const e of batch) { try { fix(e); } catch { /* ignore */ } }
  if (queue.size) schedule();
}
function schedule() {
  if (scheduled) return;
  scheduled = true;
  const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void, o?: any) => void);
  if (ric) ric(flush, { timeout: 300 }); else setTimeout(flush, 60);
}
function enqueueTree(root: Element) {
  queue.add(root);
  root.querySelectorAll('*').forEach((e) => queue.add(e));
  schedule();
}

export function setAutoContrast(enabled: boolean) {
  try { localStorage.setItem(AC_LS_KEY, enabled ? '1' : '0'); } catch { /* ignore */ }
  if (enabled === on) return;
  on = enabled;
  if (on) {
    ensureStyle();
    obs = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'childList') m.addedNodes.forEach((n) => { if (n.nodeType === 1) enqueueTree(n as Element); else if (n.parentElement) { queue.add(n.parentElement); schedule(); } });
        else if (m.type === 'characterData' && m.target.parentElement) { queue.add(m.target.parentElement); schedule(); }
        else if (m.type === 'attributes') {
          const t = m.target as Element;
          if (t === document.documentElement) enqueueTree(document.body);
          else if (m.attributeName !== ATTR && !(m.attributeName === 'style' && t.hasAttribute(ATTR))) enqueueTree(t);
        }
      }
    });
    obs.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    enqueueTree(document.body);
  } else {
    obs?.disconnect(); obs = null; queue.clear();
    document.querySelectorAll(`[${ATTR}]`).forEach((e) => release(e as HTMLElement));
  }
}

export function installAutoContrast() {
  let v = false;
  try { v = localStorage.getItem(AC_LS_KEY) === '1'; } catch { /* ignore */ }
  if (v) {
    if (document.body) setAutoContrast(true);
    else window.addEventListener('DOMContentLoaded', () => setAutoContrast(true), { once: true });
  }
}

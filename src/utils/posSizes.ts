import { useSyncExternalStore } from 'react';

/** أحجام شاشة البيع (محفوظة على هذا الجهاز فقط): الصفوف، الشريط السفلي، وتثبيته أسفل الشاشة. */
export interface PosSizes { rowPad: number; footZoom: number; footH: number; dock: boolean; }
const KEY = 'mufakir_pos_sizes_v1';
export const POS_SIZES_DEFAULT: PosSizes = { rowPad: 0, footZoom: 1, footH: 0, dock: false };

function load(): PosSizes {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (r) return { rowPad: Number(r.rowPad) || 0, footZoom: Number(r.footZoom) || 1, footH: Number(r.footH) || 0, dock: r.dock === true };
  } catch { /* ignore */ }
  return { ...POS_SIZES_DEFAULT };
}

let state = load();
const ls = new Set<() => void>();

export function applyPosSizes(s: PosSizes = state) {
  const el = document.documentElement;
  const custom = s.rowPad !== 0 || s.footZoom !== 1 || s.footH !== 0;
  if (custom) el.setAttribute('data-pos-sz', '1'); else el.removeAttribute('data-pos-sz');
  if (s.dock) el.setAttribute('data-pos-dock', '1'); else el.removeAttribute('data-pos-dock');
  el.style.setProperty('--pos-row-pad', s.rowPad + 'px');
  el.style.setProperty('--pos-foot-z', String(s.footZoom));
  el.style.setProperty('--pos-foot-h', s.footH + 'px');
}

export const posSizes = {
  get: () => state,
  set(p: Partial<PosSizes>) {
    state = { ...state, ...p };
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
    applyPosSizes(state);
    ls.forEach((l) => l());
  },
  reset() { this.set({ ...POS_SIZES_DEFAULT }); },
};
export const usePosSizes = () => useSyncExternalStore((l) => { ls.add(l); return () => { ls.delete(l); }; }, () => state, () => state);
export function installPosSizes() { applyPosSizes(state); }

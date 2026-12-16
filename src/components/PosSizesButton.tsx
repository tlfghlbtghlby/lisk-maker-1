import React, { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { posSizes, usePosSizes } from '../utils/posSizes';

/** زر «أحجام الشاشة» في شاشة البيع: تحكم حر بحجم الصفوف والشريط السفلي ومكانه، يُحفظ لهذا الجهاز فقط. */
export const PosSizesButton: React.FC<{ tblScale: number; setTblScale: (v: number) => void }> = ({ tblScale, setTblScale }) => {
  const [open, setOpen] = useState(false);
  const s = usePosSizes();
  const row = (label: string, el: React.ReactNode, val: string) => (
    <label className="flex items-center gap-2 text-[12px] font-bold text-slate-700">
      <span className="w-28 shrink-0">{label}</span>{el}<span className="w-12 font-mono text-slate-500 text-left">{val}</span>
    </label>
  );
  return (
    <span className="relative shrink-0 no-print">
      <button type="button" data-testid="pos-sizes-btn" onClick={() => setOpen((v) => !v)} title="أحجام الشاشة: الصفوف والشريط السفلي"
        className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 flex items-center justify-center cursor-pointer">
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div data-testid="pos-sizes-panel" dir="rtl" className="absolute z-[60] top-9 right-0 w-80 max-w-[90vw] bg-white border border-slate-300 rounded-xl shadow-2xl p-3 space-y-2.5 text-right">
          <div className="flex items-center justify-between"><b className="text-sm text-slate-900">أحجام الشاشة</b><button type="button" onClick={() => setOpen(false)} className="text-slate-500 cursor-pointer">✕</button></div>
          {row('حجم الجدول والخط', <input type="range" min={0.5} max={3} step={0.05} value={tblScale} onChange={(e) => setTblScale(Number(e.target.value))} className="flex-1" />, Math.round(tblScale * 100) + '%')}
          {row('ارتفاع الصفوف', <input type="range" min={0} max={30} step={1} value={s.rowPad} onChange={(e) => posSizes.set({ rowPad: Number(e.target.value) })} className="flex-1" />, s.rowPad + 'px')}
          {row('حجم الشريط السفلي', <input type="range" min={0.5} max={3} step={0.05} value={s.footZoom} onChange={(e) => posSizes.set({ footZoom: Number(e.target.value) })} className="flex-1" />, Math.round(s.footZoom * 100) + '%')}
          {row('ارتفاع الشريط', <input type="range" min={0} max={600} step={5} value={s.footH} onChange={(e) => posSizes.set({ footH: Number(e.target.value) })} className="flex-1" />, s.footH ? s.footH + 'px' : 'تلقائي')}
          <label className="flex items-center gap-2 text-[12px] font-bold text-slate-700 cursor-pointer">
            <input type="checkbox" checked={s.dock} onChange={(e) => posSizes.set({ dock: e.target.checked })} /> تثبيت الشريط السفلي أسفل الشاشة (لا يغطي القائمة)
          </label>
          <button type="button" onClick={() => { posSizes.reset(); setTblScale(1); }} className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer">استعادة الافتراضي</button>
        </div>
      )}
    </span>
  );
};

import React, { useRef } from 'react';
import { posSizes, usePosSizes } from '../utils/posSizes';

/** مقبض أعلى الشريط السفلي: اسحبه للأعلى لتكبير الشريط وللأسفل لتصغيره (يُحفظ لهذا الجهاز فقط).
 *  نقرتان عليه تُعيدان الحجم الافتراضي. */
export const FootGrip: React.FC = () => {
  const s = usePosSizes();
  const st = useRef<{ y: number; z: number } | null>(null);
  const move = (e: PointerEvent) => {
    if (!st.current) return;
    posSizes.set({ footZoom: Math.max(0.5, Math.min(3, Math.round((st.current.z + (st.current.y - e.clientY) / 250) * 20) / 20)) });
  };
  const up = () => { st.current = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  return (
    <div
      data-testid="pos-foot-grip" title="اسحب للأعلى لتكبير الشريط السفلي ولأسفل لتصغيره — نقرتان: الحجم الافتراضي"
      onPointerDown={(e) => { e.preventDefault(); st.current = { y: e.clientY, z: s.footZoom }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); }}
      onDoubleClick={() => posSizes.set({ footZoom: 1, footH: 0 })}
      className="no-print flex items-center justify-center cursor-ns-resize select-none touch-none -mt-1 mb-1" style={{ height: 14 }}
    >
      <span className="block rounded-full" style={{ width: 56, height: 5, background: '#94a3b8' }} />
    </div>
  );
};

/** خيارات صغيرة إضافية: تثبيت الشريط أسفل الشاشة، واستعادة الافتراضي. */
export const PosSizesButton: React.FC<{ tblScale: number; setTblScale: (v: number) => void }> = ({ setTblScale }) => {
  const s = usePosSizes();
  return (
    <span className="flex items-center gap-1 shrink-0 no-print">
      <button type="button" data-testid="pos-dock-btn" onClick={() => posSizes.set({ dock: !s.dock })}
        title="تثبيت الشريط السفلي أسفل الشاشة بحيث لا يغطي القائمة"
        className={`px-2 h-7 rounded-lg border text-[11px] font-bold cursor-pointer ${s.dock ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-100 text-slate-700 border-slate-300'}`}>
        تثبيت الشريط
      </button>
      <button type="button" data-testid="pos-sizes-reset" onClick={() => { posSizes.reset(); setTblScale(1); try { Object.keys(localStorage).filter((k) => k.startsWith('mufakir_cols_')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ } location.reload(); }}
        title="إرجاع أحجام الأعمدة والصفوف والشريط للأصل"
        className="px-2 h-7 rounded-lg border bg-slate-100 text-slate-700 border-slate-300 text-[11px] font-bold cursor-pointer">أحجام افتراضية</button>
    </span>
  );
};

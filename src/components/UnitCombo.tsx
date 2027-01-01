import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

/** خانة الوحدة: تُكتب بحرية (أي اسم وحدة جديد)، وتضغط عليها أو على السهم فتظهر كل الوحدات المعروفة للاختيار. */
export const UnitCombo: React.FC<{ value: string; onChange: (v: string) => void; options: string[]; className?: string; testId?: string }> = ({ value, onChange, options, className, testId }) => {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const all = useMemo(() => Array.from(new Set([...options, value].map((x) => String(x || '').trim()).filter(Boolean))), [options, value]);
  const list = useMemo(() => { const t = value.trim(); return typed && t ? all.filter((u) => u.includes(t)) : all; }, [all, value, typed]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { const t = e.target as Node; if (box.current && !box.current.contains(t) && !(pop.current && pop.current.contains(t))) { setOpen(false); setTyped(false); } };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const place = () => {
      const el = box.current; const r = el?.getBoundingClientRect(); if (!el || !r) return;
      const z = (el.offsetWidth ? r.width / el.offsetWidth : 1) || 1; // تكبير الواجهة (zoom)
      const vh = window.innerHeight / z;
      const below = vh - r.bottom / z - 8; const above = r.top / z - 8; const up = below < 160 && above > below;
      setPos({ left: r.left / z, width: r.width / z, maxH: Math.max(110, Math.min(220, up ? above : below)), ...(up ? { bottom: vh - r.top / z + 4 } : { top: r.bottom / z + 4 }) });
    };
    place();
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);

  const cls = className || 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-emerald-500';
  return (
    <div ref={box} className="relative" data-testid={testId}>
      <input
        data-enter-own="1"
        value={value}
        onChange={(e) => { onChange(e.target.value); setTyped(true); setOpen(true); }}
        onFocus={() => { setOpen(true); setTyped(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setOpen(false); setTyped(false); } else if (e.key === 'Escape') { setOpen(false); } }}
        maxLength={30}
        placeholder="اختر الوحدة أو اكتب وحدة جديدة"
        className={cls + ' pl-8'}
      />
      <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); setOpen((o) => !o); setTyped(false); }} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" aria-label="عرض الوحدات"><ChevronDown className="w-4 h-4" /></button>
      {open && pos && list.length > 0 && createPortal(
        <div ref={pop} dir="rtl" style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }} className="z-[300] bg-white border border-slate-300 rounded-lg shadow-lg overflow-auto">
          {list.map((u) => (
            <button key={u} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(u); setOpen(false); setTyped(false); }} className={`w-full text-right px-3 py-2 text-xs border-b border-slate-100 last:border-0 text-slate-900 hover:bg-emerald-50 ${u === value ? 'font-black' : ''}`}>{u}</button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
};

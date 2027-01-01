import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

export interface SearchOption { value: string; label: string; hint?: string }

/**
 * قائمة اختيار قابلة للكتابة والبحث: تضغط على الحقل أو السهم فتظهر الأسماء، وتكتب فتتصفّى القائمة.
 * بديل عن <select> حيث تكثر الخيارات (زبائن، موردون، مندوبون…).
 */
export const SearchSelect: React.FC<{
  value: string;
  onChange: (v: string) => void;
  options: SearchOption[];
  emptyLabel?: string;       // نص الخيار «بلا» (قيمته '')
  placeholder?: string;
  className?: string;
  testId?: string;
  autoFocus?: boolean;
}> = ({ value, onChange, options, emptyLabel, placeholder, className, testId, autoFocus }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const sel = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { const t = e.target as Node; if (box.current && !box.current.contains(t) && !(pop.current && pop.current.contains(t))) { setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  // القائمة تُرسم فوق كل شيء (خارج النافذة المنبثقة) كي لا تُقصّ عند حافتها، وتنفتح للأعلى إن لم تتسع للأسفل
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const place = () => {
      const el = box.current; const r = el?.getBoundingClientRect(); if (!el || !r) return;
      const z = (el.offsetWidth ? r.width / el.offsetWidth : 1) || 1; // تكبير الواجهة (zoom): إحداثيات القائمة الثابتة تُضرب به
      const vh = window.innerHeight / z;
      const below = vh - r.bottom / z - 8; const above = r.top / z - 8;
      const up = below < 180 && above > below;
      setPos({ left: r.left / z, width: r.width / z, maxH: Math.max(120, Math.min(240, up ? above : below)), ...(up ? { bottom: vh - r.top / z + 4 } : { top: r.bottom / z + 4 }) });
    };
    place();
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const f = t ? options.filter((o) => (o.label + ' ' + (o.hint || '')).toLowerCase().includes(t)) : options;
    return f.slice(0, 200);
  }, [q, options]);

  const pick = (v: string) => { onChange(v); setOpen(false); setQ(''); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && open) { e.preventDefault(); if (list[hi]) pick(list[hi].value); }
    else if (e.key === 'Escape') { setOpen(false); setQ(''); }
  };
  const cls = className || 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500';

  return (
    <div ref={box} className="relative" data-testid={testId}>
      <input
        data-enter-own="1"
        autoFocus={autoFocus}
        value={open ? q : (sel?.label ?? (value ? value : ''))}
        onFocus={() => { setOpen(true); setHi(0); }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
        onKeyDown={key}
        placeholder={sel ? sel.label : (emptyLabel || placeholder || 'اكتب للبحث أو اضغط السهم…')}
        className={cls + ' pl-8'}
      />
      <button type="button" tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); setOpen((o) => !o); setQ(''); }} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" aria-label="عرض القائمة">
        <ChevronDown className="w-4 h-4" />
      </button>
      {open && pos && createPortal(
        <div ref={pop} dir="rtl" style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }} className="z-[300] bg-white border border-slate-300 rounded-lg shadow-lg overflow-auto">
          {emptyLabel !== undefined && !q.trim() && (
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick('')} className="w-full text-right px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 border-b border-slate-100">{emptyLabel}</button>
          )}
          {list.map((o, i) => (
            <button key={o.value} type="button" onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setHi(i)} onClick={() => pick(o.value)}
              className={`w-full text-right px-3 py-2 text-sm border-b border-slate-100 last:border-0 text-slate-900 ${i === hi ? 'bg-emerald-50' : 'hover:bg-slate-100'} ${o.value === value ? 'font-black' : ''}`}>
              {o.label}{o.hint ? <span className="text-slate-400 text-xs mr-2">{o.hint}</span> : null}
            </button>
          ))}
          {list.length === 0 && <div className="px-3 py-2 text-xs text-slate-400">لا نتائج</div>}
        </div>,
        document.body
      )}
    </div>
  );
};

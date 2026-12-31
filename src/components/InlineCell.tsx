import React, { useEffect, useRef, useState } from 'react';

/** خلية تعديل مباشر داخل الجدول: تُحدَّد كل القيمة عند الضغط، وتُحفظ عند Enter أو مغادرة الخلية، وEsc يتراجع. */
export function InlineCell({
  value, onCommit, type = 'number', step = 'any', min, disabled, className = '', testId, title, placeholder, list,
}: {
  value: string | number;
  onCommit: (v: string | number) => void;
  type?: 'number' | 'text';
  step?: string;
  min?: number;
  disabled?: boolean;
  className?: string;
  testId?: string;
  title?: string;
  placeholder?: string;
  /** معرّف datalist لاقتراحات النص (مثل التصنيفات) */
  list?: string;
}) {
  const fmt = (v: string | number) => (v === undefined || v === null ? '' : String(v));
  const [txt, setTxt] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setTxt(fmt(value)); }, [value]);

  const commit = () => {
    if (type === 'number') {
      const raw = txt.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/,/g, '');
      const n = Number(raw);
      if (raw === '' || !Number.isFinite(n) || (min !== undefined && n < min)) { setTxt(fmt(value)); return; }
      if (n !== Number(value)) onCommit(n); else setTxt(fmt(value));
    } else {
      const t = txt.trim();
      if (!t) { setTxt(fmt(value)); return; }
      if (t !== String(value)) onCommit(t);
    }
  };

  return (
    <input
      type="text"
      inputMode={type === 'number' ? 'decimal' : 'text'}
      data-testid={testId}
      data-inline-cell="1"
      title={title}
      placeholder={placeholder}
      list={list}
      disabled={disabled}
      value={txt}
      dir={type === 'number' ? 'ltr' : 'rtl'}
      onFocus={(e) => { focused.current = true; e.currentTarget.select(); }}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={() => { focused.current = false; commit(); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
        else if (e.key === 'Escape') { setTxt(fmt(value)); focused.current = false; e.currentTarget.blur(); }
      }}
      data-step={step}
      className={`px-1.5 py-1 rounded-md border border-sky-300 bg-sky-50/70 text-slate-900 font-bold outline-none focus:border-sky-600 focus:bg-white ${type === 'number' ? 'text-center font-mono' : ''} ${className}`}
    />
  );
}

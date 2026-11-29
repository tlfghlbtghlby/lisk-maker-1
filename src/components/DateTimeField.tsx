import React from 'react';
import { dtDate, dtTime, joinDT } from '../utils/dateTime';

interface Props {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  className?: string;
  timeClassName?: string;
  testId?: string;
  disabled?: boolean;
}

/** حقل تاريخ + ساعة اختيارية. القيمة: "YYYY-MM-DD" أو "YYYY-MM-DDTHH:mm" */
export const DateTimeField: React.FC<Props> = ({ value, onChange, min, max, className = '', timeClassName, testId, disabled }) => {
  const d = dtDate(value), t = dtTime(value);
  const cls = className || 'border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white';
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      <input
        type="date"
        data-testid={testId}
        disabled={disabled}
        value={d}
        min={min ? dtDate(min) : undefined}
        max={max ? dtDate(max) : undefined}
        onChange={(e) => onChange(joinDT(e.target.value, t))}
        className={cls}
      />
      <input
        type="time"
        data-testid={testId ? testId + '-time' : undefined}
        disabled={disabled || !d}
        value={t}
        title="الساعة (اختياري)"
        onChange={(e) => onChange(joinDT(d, e.target.value))}
        className={timeClassName || cls + ' w-[104px]'}
      />
    </span>
  );
};

export default DateTimeField;

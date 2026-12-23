import React from 'react';
import { useApp } from '../context/AppContext';
import type { Employee } from '../types';

export type EmpMode = 'off' | 'template' | 'manual' | 'both';
/** الوضع الفعلي: الافتراضي «كتابة باليد»؛ ولو اختير القالب ولا موظفين فعّالين يرجع للكتابة. */
export const usePaymentEmployeeMode = (): EmpMode => {
  const { settings } = useApp() as any;
  const m: EmpMode = settings?.paymentEmployeeMode || 'manual';
  const has = ((settings?.accounting?.employees || []) as Employee[]).some((e) => e.active !== false);
  return (m === 'template' || m === 'both') && !has ? 'manual' : m;
};

/** حقل اسم الموظف عند التسديد (يُخفى إذا الإعداد «بلا»). التحقق: employeeOk(mode, value). */
export const employeeOk = (mode: EmpMode, v: string) => mode === 'off' || v.trim().length > 0;

export const PaymentEmployeeField: React.FC<{ value: string; onChange: (v: string) => void; label?: string }> = ({ value, onChange, label = 'اسم الموظف المستلم' }) => {
  const { settings } = useApp() as any;
  const [typing, setTyping] = React.useState(false);
  const mode = usePaymentEmployeeMode();
  if (mode === 'off') return null;
  const emps = ((settings?.accounting?.employees || []) as Employee[]).filter((e) => e.active !== false);
  const cls = 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500';
  return (
    <div data-testid="pay-employee">
      <label className="block text-xs font-bold text-slate-700 mb-1">{label} <span className="text-rose-600">*</span></label>
      {mode === 'both' ? (
        <div className="space-y-1.5">
          <select value={typing ? '__other__' : value} onChange={(e) => { if (e.target.value === '__other__') { setTyping(true); onChange(''); } else { setTyping(false); onChange(e.target.value); } }} className={cls}>
            <option value="">— اختر الموظف —</option>
            {emps.map((e) => <option key={e.id} value={e.name}>{e.name}</option>)}
            <option value="__other__">كتابة اسم آخر…</option>
          </select>
          {typing && <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={80} placeholder="اكتب اسم الموظف" className={cls} />}
        </div>
      ) : mode === 'template' ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
          <option value="">— اختر الموظف —</option>
          {emps.map((e) => <option key={e.id} value={e.name}>{e.name}</option>)}
        </select>
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={80} placeholder="اكتب اسم الموظف" className={cls} />
      )}
    </div>
  );
};

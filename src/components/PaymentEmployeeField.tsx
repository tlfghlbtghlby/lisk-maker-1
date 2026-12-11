import React from 'react';
import { useApp } from '../context/AppContext';
import type { Employee } from '../types';

export type EmpMode = 'off' | 'template' | 'manual';
/** الوضع الفعلي: الافتراضي «كتابة باليد»؛ ولو اختير القالب ولا موظفين فعّالين يرجع للكتابة. */
export const usePaymentEmployeeMode = (): EmpMode => {
  const { settings } = useApp() as any;
  const m: EmpMode = settings?.paymentEmployeeMode || 'manual';
  const has = ((settings?.accounting?.employees || []) as Employee[]).some((e) => e.active !== false);
  return m === 'template' && !has ? 'manual' : m;
};

/** حقل اسم الموظف عند التسديد (يُخفى إذا الإعداد «بلا»). التحقق: employeeOk(mode, value). */
export const employeeOk = (mode: EmpMode, v: string) => mode === 'off' || v.trim().length > 0;

export const PaymentEmployeeField: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const { settings } = useApp() as any;
  const mode = usePaymentEmployeeMode();
  if (mode === 'off') return null;
  const emps = ((settings?.accounting?.employees || []) as Employee[]).filter((e) => e.active !== false);
  const cls = 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500';
  return (
    <div data-testid="pay-employee">
      <label className="block text-xs font-bold text-slate-700 mb-1">اسم الموظف المستلم <span className="text-rose-600">*</span></label>
      {mode === 'template' ? (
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

import React from 'react';
import { useApp } from '../context/AppContext';
import { navUserHidden } from './Navigation';

const Row = ({ label, desc, on, onChange, testid, disabled }: any) => (
  <label className={`flex items-start gap-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
    <input data-testid={testid} type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 rounded text-amber-500" />
    <div><div className="text-xs font-bold text-slate-800 dark:text-slate-200">{label}</div><p className="text-[11px] text-slate-500 dark:text-slate-400">{desc}</p></div>
  </label>
);

/** أقسام خانة المصروفات (إظهار الخانة نفسها من «الخانات الظاهرة وترتيبها») */
export default function ExpensesSettingsCard() {
  const { settings, updateSettings } = useApp() as any;
  const tab = !navUserHidden(settings, 'expenses');
  const manual = settings.expensesShowManual !== false;
  const fixed = settings.expensesShowFixed !== false;
  const income = settings.expensesShowIncome !== false;
  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2.5" data-testid="expenses-settings">
      <div className="text-xs font-bold text-slate-800 dark:text-slate-200">💸 أقسام خانة المصروفات</div>
      {!tab && <div className="text-[11px] text-amber-600">خانة المصروفات مخفية حالياً من «الخانات الظاهرة وترتيبها».</div>}
      <Row testid="set-exp-manual" disabled={!tab} label="إظهار الخصومات اليدوية" desc="تسجيل المصروفات يوماً بيوم (الواجهة الحالية)." on={manual} onChange={(v: boolean) => updateSettings({ expensesShowManual: v })} />
      <Row testid="set-exp-fixed" disabled={!tab} label="إظهار الخصومات الثابتة" desc="رواتب، إيجار... مع زر «معاينة الأرباح مقابل الخصومات»." on={fixed} onChange={(v: boolean) => updateSettings({ expensesShowFixed: v })} />
      <Row testid="set-exp-income" disabled={!tab} label="إظهار الواردات" desc="مبالغ تدخل المحل (مال قديم...) مع خيار احتسابها من الأرباح ونقد الشفت." on={income} onChange={(v: boolean) => updateSettings({ expensesShowIncome: v })} />
    </div>
  );
}

/** طرق دخول المشرف (تُعرض في قسم الموظفين والصلاحيات) */
export function SupervisorLoginSettings() {
  const { settings, updateSettings } = useApp() as any;
  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2.5" data-testid="supervisor-login-settings">
      <div className="text-xs font-bold text-slate-800 dark:text-slate-200">🔐 طرق دخول المشرف</div>
      <Row testid="set-sup-face" label="دخول المشرف بالوجه" desc="طريقة إضافية بجانب الرمز والبصمة (جلسة المشرف وإذن المشرف)." on={settings.supFaceOn !== false} onChange={(v: boolean) => updateSettings({ supFaceOn: v })} />
      <Row testid="set-sup-finger" label="دخول المشرف بالبصمة" desc="إيقافه يعطّل بصمة المشرف ويبقى الرمز والوجه." on={settings.supFingerOn !== false} onChange={(v: boolean) => updateSettings({ supFingerOn: v })} />
    </div>
  );
}

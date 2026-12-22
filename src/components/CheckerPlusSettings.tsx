import React from 'react';
import { useApp } from '../context/AppContext';

/** هل ميزة «قارئ الأسعار المتقدم» مسموحة من المدير ومفعّلة من صاحب المتجر؟ */
export function useCheckerPlus() {
  const { settings, currentUser } = useApp() as any;
  const allowed = (currentUser as any)?.enableCheckerPlus === true && settings?.enableCheckerPlus !== false;
  return { allowed, on: allowed && settings?.checkerPlus === true, uid: (currentUser as any)?.uid as string | undefined };
}

export default function CheckerPlusSettings() {
  const { settings, updateSettings, customers, updateCustomer } = useApp() as any;
  const { allowed, on } = useCheckerPlus();
  if (!allowed) return null;
  const codes = (customers || []).filter((c: any) => c.reserveCode).map((c: any) => c.reserveCode);
  const dup = (c: any) => !!c.reserveCode && codes.filter((x: string) => x === c.reserveCode).length > 1;
  return (
    <div className="bg-slate-900/60 border border-indigo-700/50 rounded-xl p-4 space-y-3" data-testid="checker-plus">
      <label className="flex items-start gap-3 cursor-pointer">
        <input data-testid="checker-plus-toggle" type="checkbox" checked={settings.checkerPlus === true} onChange={e => updateSettings({ checkerPlus: e.target.checked })} className="mt-1 w-4 h-4" />
        <span><span className="text-sm font-bold text-white block">صفحة قارئ الأسعار للزبائن المتقدمة</span>
          <span className="text-[11px] text-slate-400">تعرض المواد كمربعات بصور (4 في الصف) وتتيح للزبون إرسال طلب إليك (في الرابط الأونلاين فقط).</span></span>
      </label>
      {on && (
        <label className="flex items-start gap-3 cursor-pointer">
          <input data-testid="checker-cats-toggle" type="checkbox" checked={settings.checkerShowCategories === true} onChange={e => updateSettings({ checkerShowCategories: e.target.checked })} className="mt-1 w-4 h-4" />
          <span><span className="text-sm font-bold text-white block">إظهار التصنيفات للزبون</span>
            <span className="text-[11px] text-slate-400">تظهر التصنيفات (مثل المنظفات والمواد الغذائية) أعلى الصفحة، ولا تُعرض المواد إلا بعد أن يختار الزبون تصنيفاً.</span></span>
        </label>)}
      {on && (
        <div className="space-y-2" data-testid="site-info">
          <div className="text-xs font-bold text-slate-200">قائمة الموقع للزبائن (تظهر من زر الثلاثة خطوط)</div>
          <p className="text-[11px] text-slate-400">اكتب ما تريد عرضه؛ وأي خانة تتركها فارغة لا يظهر بندها للزبون.</p>
          <input key={settings.checkerContactUrl || ''} defaultValue={settings.checkerContactUrl || ''} onBlur={e => { if (e.target.value.trim() !== (settings.checkerContactUrl || '')) updateSettings({ checkerContactUrl: e.target.value.trim() }); }} placeholder="رابط «اتصل بنا» (واتساب أو فيسبوك أو موقعك أو tel:07xxxxxxxxx)" dir="ltr" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
          <textarea key={settings.checkerAbout || ''} defaultValue={settings.checkerAbout || ''} onBlur={e => { if (e.target.value !== (settings.checkerAbout || '')) updateSettings({ checkerAbout: e.target.value }); }} rows={3} placeholder="نبذة عنا" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
          <textarea key={settings.checkerLocation || ''} defaultValue={settings.checkerLocation || ''} onBlur={e => { if (e.target.value !== (settings.checkerLocation || '')) updateSettings({ checkerLocation: e.target.value }); }} rows={2} placeholder="موقعنا (عنوان نصي، أو رابط خرائط)" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
          <textarea key={settings.checkerServices || ''} defaultValue={settings.checkerServices || ''} onBlur={e => { if (e.target.value !== (settings.checkerServices || '')) updateSettings({ checkerServices: e.target.value }); }} rows={3} placeholder="خدماتنا (مثل: توصيل، جملة ومفرد...)" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
        </div>)}
      {on && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-200">رموز الزبائن الخاصة</div>
          <p className="text-[11px] text-slate-400">يكتب الزبون رمزه فتظهر بياناته تلقائياً عند الطلب. الرمز فريد داخل متجرك (يجوز تكراره في متجر آخر). التغييرات تُرفع للسحابة تلقائياً.</p>
          <div className="max-h-64 overflow-auto space-y-1">
            {(customers || []).map((c: any) => (
              <div key={c.id} className="flex items-center gap-2 text-xs"><span className="flex-1 truncate text-slate-200">{c.name}</span>
                <input data-testid={'code-' + c.id} value={c.reserveCode || ''} onChange={e => updateCustomer(c.id, { reserveCode: e.target.value.trim() || undefined })} placeholder="رمز" className="w-28 bg-[#060b13] border border-slate-700 rounded-lg px-2 py-1 text-white text-center" />
                {dup(c) && <span className="text-rose-400">مكرر!</span>}</div>))}
            {!(customers || []).length && <div className="text-slate-500 text-xs">لا يوجد زبائن بعد.</div>}
          </div>
        </div>)}
    </div>
  );
}

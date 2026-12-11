import React from 'react';
import { useApp } from '../context/AppContext';
import { getLoyalty } from '../utils/loyalty';

/** إعدادات نقاط الولاء: طريقة الكسب وقيمة النقطة. */
export const LoyaltySettingsCard: React.FC = () => {
  const { settings, updateSettings } = useApp();
  const l = getLoyalty(settings);
  const set = (p: Partial<typeof l>) => updateSettings({ loyalty: { ...l, ...p } });
  const inp = 'px-2 py-1.5 w-28 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white';
  return (
    <div className="col-span-full p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-3" data-testid="loyalty-settings">
      <label className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white cursor-pointer">
        <input type="checkbox" checked={l.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        ⭐ نظام نقاط الولاء للزبائن
      </label>
      {l.enabled && (
        <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
          <div className="flex items-center gap-2 flex-wrap">
            <span>كل</span>
            <input type="number" min={1} className={inp} value={l.earnStep} onChange={(e) => set({ earnStep: Number(e.target.value) })} />
            <select className={inp} value={l.earnBy} onChange={(e) => set({ earnBy: e.target.value as 'sales' | 'profit' })}>
              <option value="sales">من المشتريات</option>
              <option value="profit">من الربح</option>
            </select>
            <span>يحصل الزبون على</span>
            <input type="number" min={0} step="any" className={inp} value={l.earnPoints} onChange={(e) => set({ earnPoints: Number(e.target.value) })} />
            <span>نقطة</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span>قيمة النقطة الواحدة:</span>
            <input type="number" min={0} step="any" className={inp} value={l.pointValue} onChange={(e) => set({ pointValue: Number(e.target.value) })} />
            <select className={inp} value={l.pointCurrency} onChange={(e) => set({ pointCurrency: e.target.value as 'store' | 'USD' })}>
              <option value="store">بعملة المتجر</option>
              <option value="USD">بالدولار</option>
            </select>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span>الشكل الكلاسيكي: اسأل عن النقاط عند الحفظ إذا كان رصيد الزبون</span>
            <input type="number" min={0} step="any" className={inp} value={l.promptMin ?? 1} onChange={(e) => set({ promptMin: Number(e.target.value) })} />
            <span>نقطة فأكثر</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">تُحسب النقاط على المبلغ المدفوع فعليًا بعد خصم النقاط المستخدمة، وتدعم الكسور (2.5 نقطة). تُلغى عند حذف الفاتورة أو إرجاعها بالكامل.</p>
        </div>
      )}
    </div>
  );
};

import React from 'react';
import { useApp } from '../context/AppContext';

/** إعدادات نسخ ولصق القوائم (عامة لكل البرنامج وللفروع). تُحفظ فوراً. */
export const ListCopySettingsCard: React.FC = () => {
  const { settings, updateSettings } = useApp() as any;
  const sel = 'text-xs border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1.5 bg-white dark:bg-[#0b1728] text-slate-800 dark:text-slate-200';
  return (
    <div className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 flex-wrap" data-testid="set-list-copy">
      <div className="min-w-48">
        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">نسخ ولصق القوائم</span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">زر «نسخ» في سجل القوائم وكليك يمين على رقم القائمة في نقطة البيع للنسخ، وكليك يمين على «+» للصق. يصلح للنقل بين المحلات والفروع على نفس الجهاز.</span>
      </div>
      <div className="flex flex-col gap-2 text-xs">
        <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={settings.listCopyEnabled !== false} onChange={(e) => updateSettings({ listCopyEnabled: e.target.checked })} /> تفعيل النسخ واللصق</label>
        <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={settings.listCopyConfirm !== false} onChange={(e) => updateSettings({ listCopyConfirm: e.target.checked })} /> نافذة تأكيد بالاسم والملاحظة عند النسخ</label>
        <label className="flex items-center gap-2">نافذة اللصق:
          <select value={settings.listPasteMode || 'ask'} onChange={(e) => updateSettings({ listPasteMode: e.target.value })} className={sel}>
            <option value="ask">لصق / لصق وإزالة (الخياران)</option>
            <option value="paste">لصق فقط</option>
            <option value="pasteRemove">لصق وإزالة من المنسوخات</option>
          </select>
        </label>
      </div>
    </div>
  );
};

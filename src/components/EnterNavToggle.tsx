import React, { useState } from 'react';
import { isEnterNavOn, setEnterNav } from '../utils/enterNav';

/** Enter = انتقال: إعداد خاص بهذا الجهاز فقط (لا يُرفع إلى حساب المحل) */
export default function EnterNavToggle() {
  const [on, setOn] = useState<boolean>(() => isEnterNavOn());
  return (
    <label data-testid="enter-nav" className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); setEnterNav(e.target.checked); }} className="mt-0.5 w-4 h-4 rounded text-emerald-600" />
      <div>
        <div className="text-xs font-bold text-slate-800 dark:text-slate-200">↵ Enter = انتقال</div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
          عند التفعيل لا يحفظ Enter النافذة مباشرة، بل ينتقل إلى الحقل الذي بعده سطراً سطراً (في نوافذ إضافة المادة والدين وغيرها)، وآخر Enter في آخر حقل هو الذي يحفظ. في جدول التعديل المباشر ينزل إلى السطر التالي. الإعداد خاص بهذا الجهاز فقط.
        </p>
      </div>
    </label>
  );
}

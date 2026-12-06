import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { useNavItems } from './Navigation';

const LEGACY: Record<string, string> = { suppliers: 'showSuppliersTab', expenses: 'showExpensesTab', accounting: 'showAccountingTab', employees: 'showStaffTab', 'staff-attendance': 'showStaffTab' };

/**
 * التحكم بخانات التنقل (إظهار/إخفاء وترتيب بالسحب) — يُطبَّق على كل الأوضاع:
 * التبويبات، القائمة الجانبية، الوضع الكامل/وضع الحاسبة، وشريط التحكم والرئيسية في الوضع العصري.
 */
export default function NavLayoutSettings() {
  const { settings, updateSettings } = useApp() as any;
  const items = useNavItems({ includeHidden: true });
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const ids = items.map((i) => i.id as string);
  const saveOrder = (next: string[]) => {
    const prev: string[] = Array.isArray(settings.navOrder) ? settings.navOrder : [];
    // نحتفظ بمواقع الخانات غير الظاهرة حالياً (مثلاً «الرئيسية» في وضع آخر)
    updateSettings({ navOrder: [...next, ...prev.filter((x) => !next.includes(x))] });
  };
  const move = (id: string, to: number) => {
    const next = ids.filter((x) => x !== id);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, id);
    saveOrder(next);
  };
  const setVisible = (id: string, visible: boolean) => {
    const hidden: string[] = Array.isArray(settings.navHidden) ? settings.navHidden : [];
    const patch: any = { navHidden: visible ? hidden.filter((x) => x !== id) : Array.from(new Set([...hidden, id])) };
    const legacy = LEGACY[id];
    if (legacy && visible) patch[legacy] = true;
    if (visible && legacy === 'showStaffTab') {
      // الخانتان كانتا تُخفيان معاً بالخيار القديم: نُبقي الأخرى على حالها
      const other = id === 'employees' ? 'staff-attendance' : 'employees';
      if (settings.showStaffTab === false && !patch.navHidden.includes(other)) patch.navHidden = [...patch.navHidden, other];
    }
    updateSettings(patch);
  };

  return (
    <div data-testid="nav-layout" className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-3">
      <div>
        <div className="text-sm font-black text-slate-900 dark:text-white">الخانات الظاهرة وترتيبها</div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
          يُطبَّق على كل الأوضاع: التبويبات، القائمة الجانبية، الوضع الكامل ووضع الحاسبة، وشريط التحكم والرئيسية في الوضع العصري.
          اسحب الخانة لتغيير مكانها (أو استعمل الأسهم)، وأطفئ ما لا تحتاجه. خانة «الإعدادات» تبقى ظاهرة دائماً.
        </p>
      </div>
      <div className="space-y-1.5">
        {items.map((it, i) => {
          const locked = it.id === 'settings';
          return (
            <div
              key={it.id}
              data-testid={`nav-row-${it.id}`}
              draggable
              onDragStart={(e) => { setDrag(it.id); e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e) => { e.preventDefault(); if (over !== it.id) setOver(it.id); }}
              onDragLeave={() => setOver((o) => (o === it.id ? null : o))}
              onDrop={(e) => { e.preventDefault(); if (drag && drag !== it.id) move(drag, ids.indexOf(it.id)); setDrag(null); setOver(null); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg border bg-white dark:bg-[#0b1728] select-none transition ${over === it.id && drag !== it.id ? 'border-emerald-500 ring-2 ring-emerald-300' : 'border-slate-200 dark:border-slate-700'} ${it.hidden ? 'opacity-60' : ''} ${drag === it.id ? 'opacity-40' : ''}`}
            >
              <span className="cursor-grab text-slate-400 text-lg leading-none" title="اسحب لتغيير المكان">⋮⋮</span>
              <span className="text-slate-600 dark:text-slate-300">{it.icon}</span>
              <span className="flex-1 text-xs font-bold text-slate-800 dark:text-slate-100">{it.label}</span>
              <button type="button" data-testid={`nav-up-${it.id}`} disabled={i === 0} onClick={() => move(it.id, i - 1)} className="w-7 h-7 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer" title="أعلى">▲</button>
              <button type="button" data-testid={`nav-down-${it.id}`} disabled={i === items.length - 1} onClick={() => move(it.id, i + 1)} className="w-7 h-7 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer" title="أسفل">▼</button>
              <label className={`flex items-center gap-1.5 text-[11px] font-bold ${locked ? 'text-slate-400' : 'text-slate-700 dark:text-slate-200 cursor-pointer'}`}>
                <input type="checkbox" data-testid={`nav-vis-${it.id}`} disabled={locked} checked={!it.hidden} onChange={(e) => setVisible(it.id, e.target.checked)} className="w-4 h-4" />
                ظاهرة
              </label>
            </div>
          );
        })}
      </div>
      {(Array.isArray(settings.navOrder) && settings.navOrder.length > 0) || (Array.isArray(settings.navHidden) && settings.navHidden.length > 0) ? (
        <button type="button" data-testid="nav-reset" onClick={() => updateSettings({ navOrder: [], navHidden: [], showSuppliersTab: true, showExpensesTab: true, showAccountingTab: true, showStaffTab: true })}
          className="text-xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer">إرجاع الترتيب الافتراضي وإظهار الكل</button>
      ) : null}
    </div>
  );
}

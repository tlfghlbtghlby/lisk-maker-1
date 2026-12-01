import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Pencil, HandCoins } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { IncomeEntry } from '../types';
import { inPeriod, PeriodFilter } from '../utils/expenses';
import { newId, todayIso, fmtDate } from '../utils/suppliers';
import { incomeProfitOf, INCOME_CATEGORIES } from '../utils/income';

const inputCls = 'w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white text-slate-900 focus:outline-none focus:border-emerald-500';
const card = 'bg-white border border-slate-200 rounded-2xl shadow-xs';

/** الواردات: مبالغ تدخل المحل (مال قديم، إيراد جانبي...) مع تحديد أثرها على الأرباح ونقد الشفت */
export function IncomesView() {
  const { settings, updateSettings, formatMoney, activeShift, hasPermission } = useApp() as any;
  const showProfit = !!hasPermission?.('canViewCostPrice');
  const list: IncomeEntry[] = settings.incomes || [];

  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [editId, setEditId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso());
  const [category, setCategory] = useState(INCOME_CATEGORIES[0]);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'none' | 'full' | 'partial'>('none');
  const [profitAmt, setProfitAmt] = useState('');
  const [toCash, setToCash] = useState(true);
  const [error, setError] = useState('');

  const categories = useMemo(() => Array.from(new Set([...INCOME_CATEGORIES, ...list.map((x) => x.category)])), [list]);
  const rows = useMemo(
    () => list.filter((x) => inPeriod(x.date, period)).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)),
    [list, period],
  );
  const total = rows.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const profit = rows.reduce((s, x) => s + incomeProfitOf(x), 0);

  const reset = () => { setEditId(null); setDate(todayIso()); setDesc(''); setAmount(''); setMode('none'); setProfitAmt(''); setToCash(true); setError(''); };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amount);
    if (!category.trim()) return setError('اختر أو اكتب تصنيف الوارد.');
    if (!(amt > 0)) return setError('أدخل مبلغاً أكبر من صفر.');
    if (!date) return setError('اختر التاريخ.');
    let pAmt: number | undefined;
    if (mode === 'partial') {
      pAmt = parseFloat(profitAmt);
      if (!(pAmt >= 0)) return setError('أدخل مقدار الربح من هذا المبلغ.');
      if (pAmt > amt) return setError('الربح لا يمكن أن يزيد عن المبلغ.');
    }
    const base = { date, category: category.trim(), description: desc.trim() || undefined, amount: amt, profitMode: mode, profitAmount: pAmt };
    if (editId) {
      updateSettings({ incomes: list.map((x) => (x.id === editId ? { ...x, ...base, ...(x.shiftId ? { toCash } : {}) } : x)) });
    } else {
      const entry: IncomeEntry = { id: newId('inc'), ...base, createdAt: new Date().toISOString(), ...(activeShift ? { shiftId: activeShift.id, shiftNumber: activeShift.shiftNumber, toCash } : {}) };
      updateSettings({ incomes: [...list, entry] });
    }
    reset();
  };

  const startEdit = (x: IncomeEntry) => {
    setEditId(x.id); setDate(x.date); setCategory(x.category); setDesc(x.description || ''); setAmount(String(x.amount));
    setMode(x.profitMode); setProfitAmt(x.profitAmount != null ? String(x.profitAmount) : ''); setToCash(x.toCash !== false); setError('');
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  const remove = (x: IncomeEntry) => { if (window.confirm(`حذف وارد «${x.category}» بمبلغ ${formatMoney(x.amount)}؟`)) updateSettings({ incomes: list.filter((y) => y.id !== x.id) }); };

  const periods: { id: PeriodFilter; label: string }[] = [
    { id: 'today', label: 'اليوم' }, { id: 'week', label: 'أسبوع' }, { id: 'month', label: 'الشهر' }, { id: 'year', label: 'السنة' }, { id: 'all', label: 'الكل' },
  ];
  const amtNum = parseFloat(amount) || 0;
  const pNum = mode === 'full' ? amtNum : mode === 'partial' ? Math.max(0, parseFloat(profitAmt) || 0) : 0;
  const modeBtn = (id: 'none' | 'full' | 'partial', label: string) => (
    <button type="button" data-testid={`inc-mode-${id}`} onClick={() => setMode(id)} className={`flex-1 py-2 rounded-lg text-xs font-black cursor-pointer ${mode === id ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{label}</button>
  );

  return (
    <div className="space-y-4 text-slate-900" dir="rtl" data-testid="incomes-view">
      <div className="flex items-center gap-2">
        <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center"><HandCoins className="w-5 h-5" /></div>
        <div>
          <h2 className="text-base font-extrabold">الواردات</h2>
          <p className="text-[11px] text-slate-500">مبالغ تدخل المحل: مال قديم، إيراد جانبي... وتحدّد هل تُحتسب أرباحاً</p>
        </div>
      </div>

      <form onSubmit={submit} className={`${card} p-3 space-y-2`}>
        <div className="text-xs font-extrabold text-slate-700">{editId ? 'تعديل الوارد' : 'تسجيل وارد جديد'}</div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <div><label className="block text-[11px] font-bold text-slate-600 mb-0.5">التاريخ</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-0.5">التصنيف</label>
            <input list="inc-cats" data-testid="inc-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls} />
            <datalist id="inc-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div className="col-span-2 md:col-span-1"><label className="block text-[11px] font-bold text-slate-600 mb-0.5">الوصف (اختياري)</label><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="مثال: دين قديم من أحمد" className={inputCls} /></div>
          <div><label className="block text-[11px] font-bold text-slate-600 mb-0.5">المبلغ</label><input data-testid="inc-amount" type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} font-mono text-center`} /></div>
        </div>

        {showProfit && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-2">
            <div className="text-[11px] font-bold text-slate-600">هل يُحتسب من الأرباح؟</div>
            <div className="flex gap-2">{modeBtn('none', 'لا (ليس ربحاً)')}{modeBtn('full', 'كله ربح')}{modeBtn('partial', 'جزء منه ربح')}</div>
            {mode === 'partial' && (
              <div className="grid grid-cols-2 gap-2 items-end">
                <div><label className="block text-[11px] font-bold text-slate-600 mb-0.5">مقدار الربح</label><input data-testid="inc-profit" type="number" min="0" value={profitAmt} onChange={(e) => setProfitAmt(e.target.value)} className={`${inputCls} font-mono text-center`} /></div>
                <div className="text-[11px] text-slate-600 pb-2">سعر الشراء/رأس المال: <b>{formatMoney(Math.max(0, amtNum - pNum))}</b></div>
              </div>
            )}
          </div>
        )}

        {(activeShift || (editId && list.find((x) => x.id === editId)?.shiftId)) && (
          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input data-testid="inc-tocash" type="checkbox" checked={toCash} onChange={(e) => setToCash(e.target.checked)} className="w-4 h-4 accent-emerald-600" />
            دخل صندوق الشفت (يُضاف إلى النقد المتوقع{activeShift ? ` في الشفت #${activeShift.shiftNumber}` : ''})
          </label>
        )}
        {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" data-testid="inc-submit" className="flex items-center justify-center gap-1 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold"><Plus className="w-4 h-4" />{editId ? 'حفظ' : 'إضافة'}</button>
          {editId && <button type="button" onClick={reset} className="px-3 py-2 rounded-lg bg-slate-100 text-slate-700 text-sm font-bold">إلغاء</button>}
        </div>
      </form>

      <div className="flex rounded-xl border border-slate-300 overflow-hidden text-xs font-bold w-fit">
        {periods.map((p) => <button key={p.id} onClick={() => setPeriod(p.id)} className={`px-3 py-2 ${period === p.id ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}>{p.label}</button>)}
      </div>

      <div className={`grid grid-cols-1 ${showProfit ? 'sm:grid-cols-2' : ''} gap-3`}>
        <div className={`${card} p-3`}><div className="text-[11px] font-bold text-slate-500">إجمالي الواردات</div><div className="text-lg font-black text-emerald-700">{formatMoney(total)}</div><div className="text-[10px] text-slate-400">{rows.length} وارد</div></div>
        {showProfit && <div className={`${card} p-3`}><div className="text-[11px] font-bold text-slate-500">منها محتسب أرباحاً</div><div className="text-lg font-black text-emerald-700" data-testid="inc-profit-total">{formatMoney(profit)}</div></div>}
      </div>

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600"><tr>
            <th className="text-right px-3 py-2">التاريخ</th><th className="text-right px-3 py-2">التصنيف</th><th className="text-right px-3 py-2">الوصف</th><th className="px-3 py-2">المبلغ</th>{showProfit && <th className="px-3 py-2">الربح</th>}<th className="px-3 py-2 w-20"></th>
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="px-3 py-8 text-center text-slate-500">لا توجد واردات في هذه الفترة.</td></tr>}
            {rows.map((x) => (
              <tr key={x.id} className="border-t border-slate-100">
                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(x.date)}</td>
                <td className="px-3 py-2 font-bold">{x.category}{x.shiftId && x.toCash !== false && <span className="mr-1.5 text-[10px] font-bold text-indigo-700 bg-indigo-50 rounded px-1.5 py-0.5">شفت #{x.shiftNumber ?? ''}</span>}</td>
                <td className="px-3 py-2 text-slate-600">{x.description || '—'}</td>
                <td className="px-3 py-2 text-center font-black text-emerald-700">{formatMoney(x.amount)}</td>
                {showProfit && <td className="px-3 py-2 text-center font-bold text-slate-700">{x.profitMode === 'none' ? '—' : formatMoney(incomeProfitOf(x))}</td>}
                <td className="px-3 py-2 text-center whitespace-nowrap">
                  <button onClick={() => startEdit(x)} className="p-1 text-slate-600 hover:bg-slate-100 rounded" title="تعديل"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => remove(x)} className="p-1 text-rose-600 hover:bg-rose-50 rounded" title="حذف"><Trash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

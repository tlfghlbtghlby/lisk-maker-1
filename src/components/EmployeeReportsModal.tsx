import React, { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { DateRangeBar, useDateRangeFilter } from './DateRangeFilter';
import type { Invoice, Shift } from '../types';

interface Row {
  key: string; name: string; role: string;
  shifts: number; invoices: number; sales: number; paid: number; credit: number; collected: number;
  returns: number; discounts: number; profit: number;
}

/** تقرير أداء كل موظف/مشرف (بحسب من فتح الشفت): المبيعات والتحصيل والمرتجعات والخصومات. */
export function EmployeeReportsModal({ onClose }: { onClose: () => void }) {
  const { shifts, invoices, formatMoney, hasPermission } = useApp() as any;
  const showProfit = !!hasPermission('canViewCostPrice');
  const range = useDateRangeFilter('month');

  const rows = useMemo(() => {
    const by = new Map<string, Row>();
    const shiftById = new Map<string, Shift>((shifts as Shift[]).map((s) => [s.id, s]));
    const get = (name: string, role: string, uid: string): Row => {
      const key = `${uid || name}|${role}`;
      let r = by.get(key);
      if (!r) { r = { key, name, role, shifts: 0, invoices: 0, sales: 0, paid: 0, credit: 0, collected: 0, returns: 0, discounts: 0, profit: 0 }; by.set(key, r); }
      return r;
    };
    const roleAr = (r: string) => (r === 'admin' ? 'المدير' : r === 'supervisor' ? 'مشرف' : 'موظف');
    for (const s of shifts as Shift[]) {
      if (!range.matches(s.startTime)) continue;
      const r = get(s.openedBy?.name || 'غير معروف', roleAr(s.openedBy?.role || ''), s.openedBy?.uid || '');
      r.shifts += 1;
      r.collected += Number(s.debtCollected) || 0;
    }
    for (const i of invoices as Invoice[]) {
      if (i.status === 'returned' && !(Number(i.total) > 0)) continue;
      if (!range.matches(i.date || i.createdAt)) continue;
      const s = i.shiftId ? shiftById.get(i.shiftId) : undefined;
      const r = s ? get(s.openedBy?.name || 'غير معروف', roleAr(s.openedBy?.role || ''), s.openedBy?.uid || '') : get('بدون شفت', '', 'none');
      r.invoices += 1;
      r.sales += Number(i.total) || 0;
      r.paid += Number(i.paidAmount) || 0;
      r.credit += Number(i.remainingAmount) || 0;
      r.returns += Number(i.totalReturnedAmount) || 0;
      r.discounts += Number(i.discount) || 0;
      r.profit += Number(i.netProfit) || 0;
    }
    return [...by.values()].filter((r) => r.shifts || r.invoices).sort((a, b) => b.sales - a.sales);
  }, [shifts, invoices, range.matches]); // eslint-disable-line react-hooks/exhaustive-deps

  const tot = rows.reduce((a, r) => ({ invoices: a.invoices + r.invoices, sales: a.sales + r.sales, collected: a.collected + r.collected, returns: a.returns + r.returns, discounts: a.discounts + r.discounts, profit: a.profit + r.profit }), { invoices: 0, sales: 0, collected: 0, returns: 0, discounts: 0, profit: 0 });
  const th = 'px-2 py-2 text-center whitespace-nowrap';

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-3" dir="rtl" onClick={onClose} data-testid="emp-report-modal">
      <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-extrabold text-sm">👥 تقارير الموظفين</h3>
          <div className="flex items-center gap-2"><DateRangeBar state={range} /><button type="button" onClick={onClose} className="px-2 text-slate-500 cursor-pointer">✕</button></div>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 sticky top-0"><tr>
              <th className="text-right px-3 py-2">الموظف</th><th className={th}>الشفتات</th><th className={th}>القوائم</th><th className={th}>المبيعات</th><th className={th}>الآجل</th>
              <th className={th}>تحصيل ديون</th><th className={th}>مرتجعات</th><th className={th}>خصومات</th>{showProfit && <th className={th}>الربح</th>}
            </tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={9} className="text-center py-8 text-slate-500">لا توجد بيانات في هذه الفترة.</td></tr>}
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-slate-100" data-testid="emp-row">
                  <td className="px-3 py-2 font-bold">{r.name}{r.role && <span className="text-[10px] text-slate-400 font-normal"> · {r.role}</span>}</td>
                  <td className="px-2 py-2 text-center">{r.shifts}</td><td className="px-2 py-2 text-center">{r.invoices}</td>
                  <td className="px-2 py-2 text-center font-black">{formatMoney(r.sales)}</td>
                  <td className="px-2 py-2 text-center text-amber-700">{formatMoney(r.credit)}</td>
                  <td className="px-2 py-2 text-center text-emerald-700">{formatMoney(r.collected)}</td>
                  <td className="px-2 py-2 text-center text-rose-600">{r.returns ? formatMoney(r.returns) : '—'}</td>
                  <td className="px-2 py-2 text-center">{r.discounts ? formatMoney(r.discounts) : '—'}</td>
                  {showProfit && <td className="px-2 py-2 text-center font-bold">{formatMoney(r.profit)}</td>}
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="bg-slate-50 font-extrabold border-t border-slate-200"><tr>
                <td className="px-3 py-2">المجموع</td><td></td><td className="text-center">{tot.invoices}</td><td className="text-center">{formatMoney(tot.sales)}</td><td></td>
                <td className="text-center">{formatMoney(tot.collected)}</td><td className="text-center">{formatMoney(tot.returns)}</td><td className="text-center">{formatMoney(tot.discounts)}</td>{showProfit && <td className="text-center">{formatMoney(tot.profit)}</td>}
              </tr></tfoot>
            )}
          </table>
        </div>
        <div className="px-4 py-2 text-[10px] text-slate-500 border-t border-slate-100">يُنسب كل بيع لمن فتح الشفت الذي جرى فيه. القوائم الخارجة عن أي شفت تظهر تحت «بدون شفت».</div>
      </div>
    </div>
  );
}
export default EmployeeReportsModal;

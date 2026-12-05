import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import ReturnReceiptModal, { ReturnReceiptData } from './ReturnReceiptModal';
import { fmtDateTime } from '../utils/dateFmt';
import type { LooseReturnEntry } from '../types';

/** سجل المرتجعات التي بدون قائمة (إرجاع مواد صافي) */
export default function LooseReturnsLog({ search }: { search?: string }) {
  const { settings, formatMoney } = useApp() as any;
  const [view, setView] = useState<ReturnReceiptData | null>(null);
  const list: LooseReturnEntry[] = useMemo(() => {
    const q = (search || '').trim().toLowerCase();
    return [...((settings?.looseReturns as LooseReturnEntry[]) || [])]
      .filter(e => !q || `${e.receiptNumber} ${e.customerName || ''} ${e.lines.map(l => l.name).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [settings?.looseReturns, search]);
  const sum = list.reduce((a, e) => a + (e.total || 0), 0);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden" data-testid="loose-returns-log">
      <div className="px-4 py-2.5 bg-slate-50 border-b text-xs font-bold text-slate-600 flex justify-between">
        <span>سجل المرتجعات بدون قائمة ({list.length})</span>
        <span>الإجمالي: {formatMoney(sum)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead className="bg-slate-100/80 text-slate-700 text-xs font-bold border-b border-slate-200">
            <tr>
              <th className="py-3 px-4">رقم الوصل</th><th className="py-3 px-4">التاريخ والوقت</th><th className="py-3 px-4">الزبون</th>
              <th className="py-3 px-4">المواد</th><th className="py-3 px-4">القيمة</th><th className="py-3 px-4">خصم من الدين</th>
              <th className="py-3 px-4">مدفوع نقداً</th><th className="py-3 px-4"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-slate-400">لا توجد مرتجعات بدون قائمة بعد</td></tr>}
            {list.map(e => (
              <tr key={e.id} className="hover:bg-slate-50/60">
                <td className="py-2.5 px-4 font-bold text-purple-800">{e.receiptNumber}</td>
                <td className="py-2.5 px-4 text-xs">{fmtDateTime(e.date)}</td>
                <td className="py-2.5 px-4">{e.customerName || '—'}</td>
                <td className="py-2.5 px-4 text-xs max-w-[320px]">{e.lines.map(l => `${l.name} ×${l.quantity}`).join('، ')}</td>
                <td className="py-2.5 px-4 font-bold">{formatMoney(e.total)}</td>
                <td className="py-2.5 px-4 text-emerald-700">{e.debtReduction ? formatMoney(e.debtReduction) : '—'}</td>
                <td className="py-2.5 px-4 text-amber-700">{e.cashRefund ? formatMoney(e.cashRefund) : '—'}</td>
                <td className="py-2.5 px-4">
                  <button onClick={() => setView({ invoiceNumber: undefined, customerName: e.customerName, date: e.date, lines: e.lines, total: e.total, prevDebt: e.prevDebt, currentDebt: e.currentDebt, cashRefund: e.cashRefund })}
                    className="px-2.5 py-1 text-xs font-bold rounded-lg bg-slate-100 hover:bg-slate-200">عرض / طباعة</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view && <ReturnReceiptModal data={view} onClose={() => setView(null)} />}
    </div>
  );
}

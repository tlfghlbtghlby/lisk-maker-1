import React, { useMemo, useState } from 'react';
import type { SupplierTxn } from '../types';
import { fmtDate } from '../utils/suppliers';

/** مرتجع للمورد (كلي أو جزئي): اختر الكمية المرتجعة من كل مادة في قائمة الاستلام. */
export function SupplierReturnModal({ txn, formatMoney, onClose, onConfirm }: {
  txn: SupplierTxn;
  formatMoney: (n: number) => string;
  onClose: () => void;
  onConfirm: (lines: { idx: number; qty: number }[]) => void;
}) {
  const items = txn.items || [];
  const left = (i: number) => Math.max(0, Math.round(((Number(items[i].qty) || 0) - (Number(items[i].returnedQty) || 0)) * 1000) / 1000);
  const [qty, setQty] = useState<Record<number, string>>({});
  const val = (i: number) => {
    const it = items[i];
    const q = Math.min(left(i), Math.max(0, parseFloat(qty[i] || '') || 0));
    const per = (Number(it.qty) || 0) > 0 ? (Number(it.total) || 0) / Number(it.qty) : 0;
    return { q, amount: Math.round(q * per * 100) / 100 };
  };
  const lines = useMemo(() => items.map((_, i) => ({ idx: i, ...val(i) })).filter((l) => l.q > 0), [qty]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = lines.reduce((a, l) => a + l.amount, 0);
  const allLeft = items.some((_, i) => left(i) > 0);

  return (
    <div className="fixed inset-0 z-[85] bg-black/50 flex items-center justify-center p-3" dir="rtl" onClick={onClose} data-testid="sup-return-modal">
      <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-extrabold text-sm">استرجاع للمورد — قائمة {txn.invoiceNo || fmtDate(txn.date)}</h3>
            <p className="text-[11px] text-slate-500">حدد الكمية المرتجعة من كل مادة (يُنقص المخزون والدين بقيمتها)</p>
          </div>
          <button type="button" onClick={onClose} className="px-2 text-slate-500 cursor-pointer">✕</button>
        </div>
        <div className="p-3 overflow-y-auto space-y-2">
          {items.length === 0 && <div className="text-xs text-slate-500 text-center py-6">لا توجد مواد مسجلة في هذه القائمة.</div>}
          {items.map((it, i) => {
            const l = left(i);
            return (
              <div key={i} className={`border rounded-xl p-2.5 flex items-center gap-2 ${l <= 0 ? 'opacity-50 bg-slate-50' : 'border-slate-200'}`} data-testid="sup-ret-row">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold truncate">{it.name}</div>
                  <div className="text-[10px] text-slate-500">المستلم {it.qty} {it.unitLabel} · المرتجع سابقاً {it.returnedQty || 0} · المتاح {l}{!it.productId && ' · (غير مربوطة بمادة: لا يتغير المخزون)'}</div>
                </div>
                <input type="number" min={0} max={l} step="any" disabled={l <= 0} value={qty[i] ?? ''} onChange={(e) => setQty({ ...qty, [i]: e.target.value })} placeholder="0" className="w-20 border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-center font-bold" />
                <button type="button" disabled={l <= 0} onClick={() => setQty({ ...qty, [i]: String(l) })} className="text-[10px] px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold cursor-pointer disabled:opacity-40">الكل</button>
              </div>
            );
          })}
        </div>
        <div className="p-3 border-t border-slate-200 flex items-center gap-2">
          <div className="flex-1 text-xs font-bold text-rose-700">قيمة المرتجع: {formatMoney(total)}</div>
          {allLeft && <button type="button" onClick={() => { const all: Record<number, string> = {}; items.forEach((_, i) => { if (left(i) > 0) all[i] = String(left(i)); }); setQty(all); }} className="px-3 py-2 text-xs font-bold rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer">تحديد الكل</button>}
          <button type="button" disabled={!lines.length} onClick={() => onConfirm(lines.map((l) => ({ idx: l.idx, qty: l.q })))} data-testid="sup-ret-confirm" className="px-4 py-2 text-xs font-extrabold rounded-lg bg-rose-600 text-white disabled:opacity-40 cursor-pointer">تأكيد المرتجع</button>
        </div>
      </div>
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Check } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Customer } from '../types';
import { PaymentEmployeeField, employeeOk, usePaymentEmployeeMode } from './PaymentEmployeeField';

interface Row { key: number; num: string; amount: string; touched: boolean }

/** تسديد عدة قوائم لزبون: يكتب رقم القائمة بجانب المبلغ المسدد (الافتراضي = كامل المتبقي ويمكن تعديله) */
export const MultiInvoicePayModal: React.FC<{ customer: Customer; onClose: () => void }> = ({ customer, onClose }) => {
  const { invoices, payInvoices, formatMoney } = useApp() as any;
  const open = useMemo(() => (invoices as any[])
    .filter(i => i.customerId === customer.id && i.status !== 'returned' && i.debtApplied !== false && (Number(i.remainingAmount) || 0) > 0.0001)
    .sort((a, b) => String(a.createdAt || a.date || '').localeCompare(String(b.createdAt || b.date || ''))), [invoices, customer.id]);

  const [rows, setRows] = useState<Row[]>([{ key: 1, num: '', amount: '', touched: false }]);
  const [notes, setNotes] = useState('');
  const [emp, setEmp] = useState('');
  const empMode = usePaymentEmployeeMode();
  const [err, setErr] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const nextKey = React.useRef(2);

  const resolve = (txt: string): { inv?: any; msg?: string } => {
    const t = txt.trim();
    if (!t) return {};
    const exact = open.filter(i => String(i.invoiceNumber) === t);
    if (exact.length === 1) return { inv: exact[0] };
    const tail = open.filter(i => String(i.invoiceNumber).replace(/\D/g, '').replace(/^0+/, '') === t.replace(/\D/g, '').replace(/^0+/, '') || String(i.invoiceNumber).endsWith(t));
    if (tail.length === 1) return { inv: tail[0] };
    if (tail.length > 1 || exact.length > 1) return { msg: 'عدة قوائم تطابق هذا الرقم، اكتب الرقم كاملاً' };
    return { msg: 'لا توجد قائمة مفتوحة بهذا الرقم لهذا الزبون' };
  };

  const resolved = rows.map(r => ({ r, ...resolve(r.num) }));
  const setRow = (key: number, patch: Partial<Row>) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...patch } : r));
  const amountOf = (x: typeof resolved[number]) => x.r.touched ? Number(x.r.amount) || 0 : (x.inv ? Number(x.inv.remainingAmount) || 0 : 0);
  const total = resolved.reduce((a, x) => a + (x.inv ? amountOf(x) : 0), 0);
  const addRow = () => setRows(rs => [...rs, { key: nextKey.current++, num: '', amount: '', touched: false }]);
  const addInv = (inv: any) => {
    if (resolved.some(x => x.inv?.id === inv.id)) return;
    setRows(rs => { const empty = rs.find(r => !r.num.trim()); const row = { num: String(inv.invoiceNumber), amount: '', touched: false };
      return empty ? rs.map(r => r === empty ? { ...r, ...row } : r) : [...rs, { key: nextKey.current++, ...row }]; });
  };

  const submit = () => {
    setErr('');
    const items: { invoiceId: string; amount: number }[] = [];
    for (const x of resolved) {
      if (!x.r.num.trim()) continue;
      if (!x.inv) { setErr(`«${x.r.num}»: ${x.msg}`); return; }
      items.push({ invoiceId: x.inv.id, amount: amountOf(x) });
    }
    if (!employeeOk(empMode, emp)) { setErr('اختر أو اكتب اسم الموظف'); return; }
    const res = payInvoices(customer.id, items, notes, emp);
    if (!res.success) { setErr(res.error || 'تعذّر التسديد'); return; }
    setDone(`تم تسديد ${items.length} قائمة بمبلغ ${formatMoney(total)}`);
  };

  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
        <div className="flex items-center justify-between px-5 py-3 border-b">
          <h3 className="font-black text-slate-800">تسديد عدة قوائم — {customer.name}</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-100" aria-label="إغلاق"><X className="w-5 h-5" /></button>
        </div>
        {done ? (
          <div className="p-8 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center"><Check className="w-6 h-6" /></div>
            <p className="font-bold text-slate-800">{done}</p>
            <button onClick={onClose} className="px-5 py-2 rounded-lg bg-emerald-600 text-white font-bold">إغلاق</button>
          </div>
        ) : (
          <>
            <div className="p-5 space-y-3 overflow-y-auto">
              {open.length === 0 ? <p className="text-sm text-slate-500">لا توجد قوائم آجلة مفتوحة لهذا الزبون.</p> : (
                <>
                  <div>
                    <div className="text-xs font-bold text-slate-500 mb-1">القوائم المفتوحة (اضغط لإضافتها)</div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {open.map(i => (
                        <button key={i.id} type="button" onClick={() => addInv(i)}
                          className={`px-2 py-1 rounded-lg border text-xs font-bold ${resolved.some(x => x.inv?.id === i.id) ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'}`}>
                          {i.invoiceNumber} · {formatMoney(Number(i.remainingAmount) || 0)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    {resolved.map(x => (
                      <div key={x.r.key} className="flex items-start gap-2">
                        <div className="flex-1">
                          <input value={x.r.num} onChange={e => setRow(x.r.key, { num: e.target.value, touched: false, amount: '' })} placeholder="رقم القائمة"
                            className={`w-full px-3 py-2 border rounded-lg text-sm font-bold ${x.r.num && !x.inv ? 'border-rose-400' : 'border-slate-300'}`} />
                          {x.r.num.trim() && (x.inv ? <div className="text-[11px] text-slate-500 mt-0.5">المتبقي: {formatMoney(Number(x.inv.remainingAmount) || 0)}</div> : <div className="text-[11px] text-rose-600 mt-0.5">{x.msg}</div>)}
                        </div>
                        <input type="number" min="0" step="any" value={x.r.touched ? x.r.amount : (x.inv ? String(Number(x.inv.remainingAmount) || 0) : '')}
                          onChange={e => setRow(x.r.key, { amount: e.target.value, touched: true })} placeholder="المبلغ" disabled={!x.inv}
                          className="w-32 px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold disabled:bg-slate-50" />
                        <button type="button" onClick={() => setRows(rs => rs.length > 1 ? rs.filter(r => r.key !== x.r.key) : [{ ...r0(), key: x.r.key }])} className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg" aria-label="حذف"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    ))}
                    <button type="button" onClick={addRow} className="text-xs font-bold text-emerald-700 flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> إضافة قائمة أخرى</button>
                  </div>
                  <PaymentEmployeeField value={emp} onChange={setEmp} />
                  <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات (اختياري)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                </>
              )}
              {err && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</div>}
            </div>
            <div className="flex items-center justify-between px-5 py-3 border-t bg-slate-50 rounded-b-2xl">
              <div className="font-black text-slate-800">الإجمالي: {formatMoney(total)}</div>
              <div className="flex gap-2">
                <button onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 font-bold text-slate-600">إلغاء</button>
                <button onClick={submit} disabled={!(total > 0)} className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold">تأكيد التسديد</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
const r0 = (): Row => ({ key: 0, num: '', amount: '', touched: false });

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fmtDateTime } from '../utils/dateFmt';
import { PaymentEmployeeField, employeeOk, usePaymentEmployeeMode } from './PaymentEmployeeField';

/** تسديد قائمة واحدة معينة من كشف الحساب. */
export const InvoicePayModal: React.FC<{ invoice: any; onClose: () => void }> = ({ invoice, onClose }) => {
  const { payInvoices, formatMoney } = useApp() as any;
  const mode = usePaymentEmployeeMode();
  const rem = Number(invoice.remainingAmount) || 0;
  const [amount, setAmount] = useState(String(rem));
  const [notes, setNotes] = useState('');
  const [emp, setEmp] = useState('');
  const [err, setErr] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const a = Number(amount);
    if (!(a > 0)) { setErr('أدخل مبلغاً أكبر من الصفر'); return; }
    if (a > rem + 0.0001) { setErr(`المبلغ أكبر من متبقي القائمة (${formatMoney(rem)})`); return; }
    if (!employeeOk(mode, emp)) { setErr('اختر أو اكتب اسم الموظف'); return; }
    const r = payInvoices(invoice.customerId, [{ invoiceId: invoice.id, amount: a }], notes, emp);
    if (!r.success) { setErr(r.error || 'تعذّر التسديد'); return; }
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3" data-testid="invoice-pay-modal">
        <div className="flex items-center justify-between">
          <h3 className="font-black text-slate-800 text-sm">تسديد القائمة {invoice.invoiceNumber}</h3>
          <button type="button" onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-slate-600">الإجمالي {formatMoney(invoice.total)} · المتبقي <b>{formatMoney(rem)}</b></p>
        <input type="number" min={0} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" aria-label="المبلغ" />
        <PaymentEmployeeField value={emp} onChange={setEmp} />
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات (اختياري)" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
        {err && <div className="text-xs text-rose-700" role="alert">{err}</div>}
        <button type="submit" className="w-full py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold">تأكيد التسديد</button>
      </form>
    </div>
  );
};

/** علامة ⓘ بجانب «المدفوع»: تاريخ كل دفعة سُدِّدت على هذه القائمة لاحقاً (ولا تظهر إن لم تكن هناك دفعات). */
export const InvoicePayInfo: React.FC<{ invoiceId: string }> = ({ invoiceId }) => {
  const { payments, formatMoney } = useApp() as any;
  const [open, setOpen] = useState(false);
  const list = (payments as any[]).filter((p) => !p.voided && p.allocations?.some((a: any) => a.invoiceId === invoiceId))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!list.length) return null;
  return (
    <span className="relative inline-block align-middle mr-1">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label="تواريخ التسديد" title="تواريخ التسديد" data-testid="pay-info-btn"
        className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-slate-500 text-slate-600 text-[10px] font-black leading-none cursor-pointer hover:bg-slate-100">!</button>
      {open && (
        <span className="absolute z-30 top-5 right-0 w-56 p-2 rounded-lg border border-slate-200 bg-white shadow-lg text-[11px] text-slate-700 text-right whitespace-normal" onMouseLeave={() => setOpen(false)}>
          {list.map((p) => {
            const a = p.allocations.find((x: any) => x.invoiceId === invoiceId);
            return <span key={p.id} className="block py-0.5">{fmtDateTime(p.date)} — <b>{formatMoney(a.amount)}</b>{p.employee ? ` — ${p.employee}` : ''}</span>;
          })}
        </span>
      )}
    </span>
  );
};

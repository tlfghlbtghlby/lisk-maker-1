import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { Customer, Invoice } from '../types';
import { buildAging, overdueRows, type AgingRow } from '../utils/debtAging';
import { normalizeWaPhone, sendViaWhatsApp } from '../utils/whatsapp';

/** الزبائن الذين تجاوزت قوائمهم الآجلة تاريخ الاستحقاق، مع تذكير واتساب جاهز لكل منهم. */
export const OverdueRemindersModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { customers, invoices, settings, formatMoney } = useApp() as any;
  const [note, setNote] = useState<Record<string, string>>({});
  const storeName = settings.storeName || '';
  const currency = settings.currency || 'د.ع';

  // نفس حساب «أعمار الديون» (الأقدم يُسدَّد أولاً) كي تتطابق الأرقام في كل مكان
  const rows = useMemo(
    () => overdueRows(buildAging(customers as Customer[], invoices as Invoice[], (settings as any).customerDebtEntries || [])),
    [invoices, customers, settings],
  );

  const send = async (r: AgingRow) => {
    const phone = r.customer.whatsappPhone ?? r.customer.phone ?? '';
    const text = `تذكير بالدفع — ${storeName}\nالسيد/ة ${r.customer.name}\nلديكم مبالغ آجلة تجاوزت تاريخ استحقاقها بمجموع ${r.overdueAmount.toLocaleString('en-US')} ${currency}، وإجمالي المتبقي عليكم ${r.total.toLocaleString('en-US')} ${currency} (متأخر ${r.overdueDays} يوم).\n\nنرجو التفضل بالتسديد. شكراً لتعاملكم.`;
    const res = await sendViaWhatsApp(phone, text, undefined, { target: settings.waTarget });
    setNote((n) => ({ ...n, [r.customer.id]: res.ok ? '✅ فُتحت المحادثة' : '⚠️ ' + res.note }));
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" onClick={onClose} dir="rtl" data-testid="overdue-modal">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-sm text-slate-900">⏰ تذكير المتأخرين عن السداد ({rows.length})</h3>
          <button type="button" onClick={onClose} className="px-2 text-slate-500 cursor-pointer">✕</button>
        </div>
        <div className="p-3 overflow-y-auto space-y-2">
          {rows.length === 0 && <div className="text-center text-xs text-slate-500 py-8">لا توجد قوائم آجلة تجاوزت تاريخ استحقاقها. (يُحدَّد الاستحقاق عند البيع الآجل.)</div>}
          {rows.map((r) => {
            const ok = !!normalizeWaPhone(r.customer.whatsappPhone ?? r.customer.phone ?? '');
            return (
              <div key={r.customer.id} className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2" data-testid="overdue-row">
                <div className="min-w-0">
                  <div className="text-sm font-black text-slate-900 truncate">{r.customer.name}</div>
                  <div className="text-[11px] text-rose-700 font-bold">{formatMoney(r.overdueAmount)} متأخر · متأخر {r.overdueDays} يوم · الإجمالي {formatMoney(r.total)}</div>
                  {note[r.customer.id] && <div className="text-[11px] text-slate-600">{note[r.customer.id]}</div>}
                </div>
                <button type="button" disabled={!ok} onClick={() => send(r)} title={ok ? '' : 'لا يوجد رقم واتساب صالح'} className="px-3 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white disabled:opacity-40 cursor-pointer shrink-0">📲 تذكير</button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default OverdueRemindersModal;

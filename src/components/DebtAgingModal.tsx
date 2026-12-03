import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AGING_BUCKETS, buildAging } from '../utils/debtAging';
import { normalizeWaPhone, sendViaWhatsApp } from '../utils/whatsapp';

/** تقرير أعمار الديون: كل زبون موزعاً على شرائح (0–30، 31–60، 61–90، +90 يوم) مع تذكير واتساب. */
export const DebtAgingModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { customers, invoices, settings, formatMoney } = useApp() as any;
  const [minDays, setMinDays] = useState(0);
  const [note, setNote] = useState<Record<string, string>>({});
  const currency = settings.currency || 'د.ع';
  const rows = useMemo(
    () => buildAging(customers, invoices, settings.customerDebtEntries || []),
    [customers, invoices, settings.customerDebtEntries],
  );
  const shown = rows.filter((r) => r.oldestDays >= minDays);
  const sums = AGING_BUCKETS.map((_, i) => shown.reduce((a, r) => a + r.buckets[i], 0));
  const grand = shown.reduce((a, r) => a + r.total, 0);

  const remind = async (r: (typeof rows)[number]) => {
    const phone = r.customer.whatsappPhone ?? r.customer.phone ?? '';
    const text = `تذكير بالدفع — ${settings.storeName || ''}\nالسيد/ة ${r.customer.name}\nالمتبقي في حسابكم ${Number(r.total).toLocaleString('en-US')} ${currency}${r.oldestDays > 30 ? ` (أقدم مبلغ منذ ${r.oldestDays} يوماً)` : ''}.\nنرجو التفضل بالتسديد. شكراً لتعاملكم.`;
    const res = await sendViaWhatsApp(phone, text, undefined, { target: settings.waTarget });
    setNote((n) => ({ ...n, [r.customer.id]: res.ok ? '✅ فُتحت المحادثة' : '⚠️ ' + res.note }));
  };

  const heat = (i: number) => (i === 0 ? 'text-slate-700' : i === 1 ? 'text-amber-700' : i === 2 ? 'text-orange-700' : 'text-rose-700');

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-3" onClick={onClose} dir="rtl" data-testid="aging-modal">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-bold text-sm text-slate-900">📊 أعمار الديون ({shown.length} زبون · {formatMoney(grand)})</h3>
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-slate-600">المتأخر أكثر من
              <select value={minDays} onChange={(e) => setMinDays(Number(e.target.value))} className="mx-1 border border-slate-300 rounded-lg px-1.5 py-1 text-xs" data-testid="aging-min">
                <option value={0}>الكل</option><option value={30}>30 يوم</option><option value={60}>60 يوم</option><option value={90}>90 يوم</option>
              </select>
            </label>
            <button type="button" onClick={onClose} className="px-2 text-slate-500 cursor-pointer">✕</button>
          </div>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 sticky top-0"><tr>
              <th className="text-right px-3 py-2">الزبون</th>
              {AGING_BUCKETS.map((b) => <th key={b.key} className="px-2 py-2 text-center">{b.label}</th>)}
              <th className="px-2 py-2 text-center">الإجمالي</th><th className="px-2 py-2 text-center">أقدم</th><th className="px-2 py-2"></th>
            </tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-slate-500">لا توجد ديون مطابقة.</td></tr>}
              {shown.map((r) => {
                const ok = !!normalizeWaPhone(r.customer.whatsappPhone ?? r.customer.phone ?? '');
                return (
                  <tr key={r.customer.id} className="border-t border-slate-100" data-testid="aging-row">
                    <td className="px-3 py-2 font-bold">{r.customer.name}{note[r.customer.id] && <div className="text-[10px] font-normal text-slate-500">{note[r.customer.id]}</div>}</td>
                    {r.buckets.map((v, i) => <td key={i} className={`px-2 py-2 text-center ${v > 0 ? `font-bold ${heat(i)}` : 'text-slate-300'}`}>{v > 0 ? formatMoney(v) : '—'}</td>)}
                    <td className="px-2 py-2 text-center font-black">{formatMoney(r.total)}</td>
                    <td className="px-2 py-2 text-center">{r.oldestDays} يوم</td>
                    <td className="px-2 py-2"><button type="button" disabled={!ok} onClick={() => remind(r)} className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40 cursor-pointer">📲</button></td>
                  </tr>
                );
              })}
            </tbody>
            {shown.length > 0 && (
              <tfoot className="bg-slate-50 font-extrabold border-t border-slate-200"><tr>
                <td className="px-3 py-2">المجموع</td>
                {sums.map((v, i) => <td key={i} className={`px-2 py-2 text-center ${heat(i)}`}>{formatMoney(v)}</td>)}
                <td className="px-2 py-2 text-center">{formatMoney(grand)}</td><td colSpan={2}></td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <div className="px-4 py-2 text-[10px] text-slate-500 border-t border-slate-100">العمر محسوب من تاريخ القائمة أو تسجيل الدين، والتسديدات تُطفئ الأقدم أولاً. الدين السابق دون قوائم يُنسب لتاريخ إنشاء الزبون.</div>
      </div>
    </div>
  );
};
export default DebtAgingModal;

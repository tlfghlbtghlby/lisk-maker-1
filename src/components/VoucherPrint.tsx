import React from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { fmtDateTime } from '../utils/dateFmt';
import { getPaper } from '../utils/printPaper';

export interface VoucherData {
  title: string;                       // مثل «وصل استلام (تسديد دين)» أو «سند صرف»
  number?: string;
  date: string;
  partyLabel: string;                  // مثل «استلمنا من السيد» أو «دفعنا إلى السيد»
  party?: string;
  amount: number;
  notes?: string;
  employee?: string;
  rows?: { label: string; value: string }[]; // مثل الدين السابق والحالي
}

/** وصل ورقي A4 بحجم ربع ورقة (أعلى الصفحة فقط) للتأكيد الورقي لأي سند أو تسديد. */
export default function VoucherPrint({ data, onClose }: { data: VoucherData; onClose: () => void }) {
  const { settings } = useApp() as any;
  const paper = getPaper(settings);
  const cur = settings?.currency || 'د.ع';
  const money = (v: number) => `${Math.round(v || 0).toLocaleString('en-US')} ${cur}`;
  // خارج <main> وإلا تُخفيه قواعد الطباعة العامة فتخرج الورقة فارغة
  return createPortal(
    <div className="print-modal-overlay fixed inset-0 z-[90] bg-black/70 flex items-center justify-center p-2 sm:p-4" dir="rtl" data-testid="voucher-print">
      <style>{`@media print{${paper.page}${paper.kind === 'a4' ? '.voucher-quarter{height:70mm !important;max-height:70mm !important;overflow:hidden !important;break-inside:avoid;page-break-inside:avoid}' : ''}${paper.thermal ? `.voucher-quarter{width:100% !important;box-sizing:border-box !important;word-break:break-word;min-height:0 !important;border-width:1px !important;font-size:11px !important;padding:2mm !important}.voucher-quarter .vp-head{flex-direction:column !important;align-items:center !important;text-align:center !important}.voucher-quarter .vp-head>div{text-align:center !important}.voucher-quarter .vp-foot{flex-direction:column !important;gap:4mm}` : ''}}`}</style>
      <div className="print-modal-card bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="p-3 border-b bg-slate-50 flex items-center justify-between gap-2 no-print">
          <b className="text-sm">{data.title}</b>
          <div className="flex gap-2">
            <button data-testid="voucher-print-btn" onClick={() => window.print()} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer">🖨️ طباعة ({paper.kind === 'a4' ? 'ربع ورقة A4' : paper.label})</button>
            <button data-testid="voucher-print-close" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-slate-200 text-xs font-bold cursor-pointer">إغلاق</button>
          </div>
        </div>
        <div className="overflow-y-auto p-4">
          <div className="voucher-quarter keep-light bg-white text-black border-2 border-black rounded-md p-3 flex flex-col" style={{ minHeight: paper.thermal ? undefined : paper.kind === 'a4' ? '70mm' : '60mm' }}>
            <div className="vp-head flex items-start justify-between gap-3 border-b-2 border-black pb-2">
              <div className="font-black text-base">{settings?.storeName || 'المحل'}</div>
              <div className="font-black text-lg text-center">{data.title}</div>
              <div className="text-xs text-left leading-5">
                {data.number && <div>الرقم: <b className="font-mono">{data.number}</b></div>}
                <div>التاريخ: <b>{fmtDateTime(data.date)}</b></div>
              </div>
            </div>
            <div className="flex-1 py-2 text-sm space-y-1.5">
              <div>{data.partyLabel}: <b>{data.party || '................................'}</b></div>
              <div className="flex items-center gap-2">مبلغ وقدره: <b className="text-lg border-2 border-black px-3 py-0.5 rounded" data-testid="voucher-amount">{money(data.amount)}</b></div>
              {data.notes && <div>البيان: <b>{data.notes}</b></div>}
              {data.rows && data.rows.length > 0 && (
                <div className="flex gap-x-6 gap-y-0.5 flex-wrap text-xs">
                  {data.rows.map((r, i) => <div key={i}>{r.label}: <b>{r.value}</b></div>)}
                </div>
              )}
            </div>
            <div className="vp-foot flex justify-between text-xs pt-2 border-t border-black">
              <div>المحاسب{data.employee ? `: ${data.employee}` : ''}: ..................</div>
              <div>التوقيع والاستلام: ..................</div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

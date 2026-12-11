import React, { useMemo, useRef, useState } from 'react';
import { fmtDateTime } from '../utils/dateFmt';
import { useApp } from '../context/AppContext';
import { readBackupFileText } from '../utils/backupFile';
import { ARCH_SECTIONS, archGetAll, type ArchSection } from '../utils/invoiceArchive';
import { ARCH_LABELS } from '../utils/archiveOld';
import { InvoicePrintModal } from './InvoicePrintModal';
import { DateTimeField } from './DateTimeField';
import { inDateTimeRange } from '../utils/dateTime';

const PAGE = 50;
type Data = Record<ArchSection, any[]>;
const empty = (): Data => ({ invoices: [], payments: [], shifts: [], promotions: [], movements: [] });
const dateOf = (s: ArchSection, x: any): string => String((s === 'invoices' ? x.date || x.createdAt : s === 'shifts' ? x.startTime : s === 'promotions' ? x.endDate || x.startDate : x.date) || '');
const textOf = (s: ArchSection, x: any): string =>
  (s === 'invoices' ? `${x.invoiceNumber} ${x.customerName}` : s === 'payments' ? `${x.receiptNumber} ${x.customerName} ${x.notes || ''}` : s === 'shifts' ? `${x.shiftNumber} ${x.openedBy?.name || ''}` : s === 'promotions' ? `${x.name || ''} ${x.productName || ''}` : `${x.productName} ${x.note || ''}`).toLowerCase();
const uniq = (arr: any[]) => { const m = new Map<string, any>(); arr.forEach((x) => x && x.id !== undefined && m.set(String(x.id), x)); return [...m.values()]; };

/** تصفح أو استعادة السجلات القديمة (فواتير، سندات، شفتات، عروض، حركات مواد) من ملف نسخة (تليجرام أو يومية) أو من الأرشيف المحلي. */
export const InvoiceArchiveModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const app = useApp() as any;
  const { formatMoney, restoreArchived } = app;
  const fileRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<Data>(empty());
  const [tab, setTab] = useState<ArchSection>('invoices');
  const [source, setSource] = useState('');
  const [mode, setMode] = useState<'browse' | 'restore'>('browse');
  const [q, setQ] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const have = useMemo(() => {
    const s = app.stateSnapshot();
    const mv = new Set<string>(); s.products.forEach((p: any) => (p.purchaseLog || []).forEach((e: any) => mv.add(`${p.id}__${e.id}`)));
    return { invoices: new Set(s.invoices.map((x: any) => String(x.id))), payments: new Set(s.payments.map((x: any) => String(x.id))), shifts: new Set(s.shifts.map((x: any) => String(x.id))), promotions: new Set(s.promotions.map((x: any) => String(x.id))), movements: mv } as Record<ArchSection, Set<string>>;
  }, [app, data]);

  const load = (d: Data, label: string) => {
    ARCH_SECTIONS.forEach((s) => d[s] = uniq(d[s]).sort((a, b) => dateOf(s, b).localeCompare(dateOf(s, a))));
    setData(d); setSource(label); setPicked(new Set()); setPage(0);
    const first = ARCH_SECTIONS.find((s) => d[s].length); if (first) setTab(first);
    setMsg(first ? null : { ok: false, text: 'لا توجد سجلات قديمة في هذا المصدر.' });
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    setBusy(true);
    try {
      const j = JSON.parse(await readBackupFileText(f));
      const a = j.archived || {};
      const mv: any[] = [];
      (Array.isArray(j.products) ? j.products : []).forEach((p: any) => (p.purchaseLog || []).forEach((en: any) => mv.push({ ...en, id: `${p.id}__${en.id}`, productId: p.id, productName: p.name, entryId: en.id })));
      load({
        invoices: [...(j.invoices || []), ...(j.archivedInvoices || [])].filter((i: any) => Array.isArray(i?.items)),
        payments: [...(j.payments || []), ...(a.payments || [])],
        shifts: [...(j.shifts || []), ...(a.shifts || [])],
        promotions: [...(j.settings?.promotions || []), ...(a.promotions || [])],
        movements: [...mv, ...(a.movements || [])],
      }, f.name);
    } catch (err: any) { setMsg({ ok: false, text: err?.message || 'ملف غير صالح.' }); }
    setBusy(false); if (fileRef.current) fileRef.current.value = '';
  };
  const loadLocal = async () => {
    setBusy(true);
    try {
      const d = empty();
      for (const s of ARCH_SECTIONS) d[s] = await archGetAll(s);
      load(d, 'الأرشيف المحلي لهذا الجهاز');
    } catch { setMsg({ ok: false, text: 'تعذر قراءة الأرشيف المحلي.' }); }
    setBusy(false);
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data[tab].filter((x) => (!(from || to) || inDateTimeRange(dateOf(tab, x), from, to)) && (!t || textOf(tab, x).includes(t)));
  }, [data, tab, q, from, to]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const rows = shown.slice(pg * PAGE, pg * PAGE + PAGE);

  const summary = useMemo(() => {
    if (tab === 'invoices') return `مجموع المبيعات: ${formatMoney(shown.reduce((a, x) => a + (Number(x.total) || 0), 0))}`;
    if (tab === 'payments') return `مجموع التسديدات: ${formatMoney(shown.filter((x) => !x.voided).reduce((a, x) => a + (Number(x.amount) || 0), 0))}`;
    if (tab === 'shifts') return `المبيعات: ${formatMoney(shown.reduce((a, x) => a + (Number(x.totalSales) || 0), 0))} · الأرباح: ${formatMoney(shown.reduce((a, x) => a + (Number(x.totalProfit) || 0), 0))}`;
    return '';
  }, [shown, tab, formatMoney]);

  const doRestore = (items: any[]) => {
    const fresh = items.filter((x) => !have[tab].has(String(x.id)));
    if (!fresh.length) { setMsg({ ok: false, text: 'كلها موجودة في البرنامج مسبقاً.' }); return; }
    if (!window.confirm(`استعادة ${fresh.length} من «${ARCH_LABELS[tab]}» إلى البرنامج؟\nتُضاف السجلات فقط، دون تغيير المخزون أو ديون الزبائن.`)) return;
    const r = restoreArchived(tab, fresh);
    setMsg({ ok: true, text: `تمت استعادة ${r.added}${r.skipped ? ` (تخطّي ${r.skipped})` : ''}.` }); setPicked(new Set());
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const inp = 'px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white';
  const cols: Record<ArchSection, [string, (x: any) => React.ReactNode][]> = {
    invoices: [['رقم القائمة', (x) => <b className="font-mono">{x.invoiceNumber}</b>], ['التاريخ', (x) => fmtDateTime(dateOf('invoices', x))], ['الزبون', (x) => x.customerName || '—'], ['المجموع', (x) => formatMoney(x.total)]],
    payments: [['رقم السند', (x) => <b className="font-mono">{x.receiptNumber}</b>], ['التاريخ', (x) => fmtDateTime(x.date)], ['الزبون', (x) => x.customerName || '—'], ['المبلغ', (x) => <span>{formatMoney(x.amount)}{x.voided ? ' (ملغى)' : ''}</span>]],
    shifts: [['رقم الشفت', (x) => <b>{x.shiftNumber}</b>], ['البداية', (x) => fmtDateTime(x.startTime)], ['الموظف', (x) => x.openedBy?.name || '—'], ['المبيعات', (x) => formatMoney(x.totalSales)], ['الربح', (x) => formatMoney(x.totalProfit)]],
    promotions: [['العرض', (x) => x.name || x.productName || '—'], ['النوع', (x) => x.kind], ['من', (x) => x.startDate || '—'], ['إلى', (x) => x.endDate || '—']],
    movements: [['المادة', (x) => x.productName], ['التاريخ', (x) => fmtDateTime(x.date)], ['النوع', (x) => (x.type === 'purchase' ? 'إضافة' : x.type === 'adjust' ? 'تنقيص' : 'سعر')], ['الكمية', (x) => x.qty], ['ملاحظة', (x) => x.note || '']],
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3" dir="rtl" onClick={onClose} data-testid="invoice-archive-modal">
      <div className="bg-white dark:bg-[#0b1728] w-full max-w-4xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-black text-slate-900 dark:text-white">🗄 تصفح أو استعادة من نسخة قديمة</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{source ? `المصدر: ${source}` : 'اختر ملف نسخة (تليجرام أو النسخة اليومية) أو الأرشيف المحلي.'}</div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-900 dark:hover:text-white text-lg px-2 cursor-pointer">✕</button>
        </div>
        <div className="p-3 flex flex-wrap items-center gap-2 border-b border-slate-100 dark:border-slate-800">
          <input ref={fileRef} type="file" accept=".json,.gz,application/gzip" onChange={onFile} className="hidden" data-testid="archive-file" />
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50">📂 اختيار ملف نسخة</button>
          <button type="button" disabled={busy} onClick={loadLocal} className="px-3 py-1.5 rounded-lg bg-slate-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50">🗄 الأرشيف المحلي</button>
          <div className="flex rounded-lg overflow-hidden border border-slate-300 dark:border-slate-600 mr-auto">
            {([['browse', '👁 تصفح فقط'], ['restore', '♻️ استعادة']] as const).map(([m, l]) => (
              <button key={m} type="button" data-testid={`mode-${m}`} onClick={() => setMode(m)} className={`px-3 py-1.5 text-xs font-bold cursor-pointer ${mode === m ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'}`}>{l}</button>
            ))}
          </div>
        </div>
        {source && (
          <>
            <div className="px-3 pt-2 flex flex-wrap gap-1.5">
              {ARCH_SECTIONS.map((s) => (
                <button key={s} type="button" onClick={() => { setTab(s); setPage(0); setPicked(new Set()); }} className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer border ${tab === s ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900' : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'}`}>{ARCH_LABELS[s]} ({data[s].length})</button>
              ))}
            </div>
            <div className="p-3 flex flex-wrap items-center gap-2 border-b border-slate-100 dark:border-slate-800">
              <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="بحث" className={`flex-1 min-w-[160px] ${inp}`} />
              <label className="text-[11px] text-slate-500">من <DateTimeField value={from} onChange={(v: string) => { setFrom(v); setPage(0); }} className={inp} /></label>
              <label className="text-[11px] text-slate-500">إلى <DateTimeField value={to} onChange={(v: string) => { setTo(v); setPage(0); }} className={inp} /></label>
              {mode === 'restore' && (
                <>
                  <button type="button" data-testid="restore-selected" disabled={!picked.size} onClick={() => doRestore(data[tab].filter((x) => picked.has(String(x.id))))} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-40">استعادة المحدد ({picked.size})</button>
                  <button type="button" data-testid="restore-shown" onClick={() => doRestore(shown)} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer">استعادة كل المعروض ({shown.length})</button>
                </>
              )}
            </div>
          </>
        )}
        {msg && <div className={`mx-3 mt-2 text-xs font-bold rounded-lg px-3 py-2 border ${msg.ok ? 'text-emerald-800 bg-emerald-50 border-emerald-300' : 'text-rose-800 bg-rose-50 border-rose-300'}`}>{msg.text}</div>}
        <div className="flex-1 overflow-y-auto p-3">
          {!source ? <div className="text-center text-xs text-slate-500 py-12">لم يُحمَّل شيء بعد.</div> : !shown.length ? <div className="text-center text-xs text-slate-500 py-12">لا نتائج.</div> : (
            <table className="w-full text-xs">
              <thead className="text-slate-500 dark:text-slate-400 text-[11px]"><tr className="text-right">{mode === 'restore' && <th className="w-8 p-1.5" />}{cols[tab].map(([h]) => <th key={h} className="p-1.5">{h}</th>)}<th className="p-1.5">الحالة</th><th className="p-1.5" /></tr></thead>
              <tbody>
                {rows.map((x) => {
                  const id = String(x.id); const exists = have[tab].has(id);
                  return (
                    <tr key={id} className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200">
                      {mode === 'restore' && <td className="p-1.5"><input type="checkbox" disabled={exists} checked={picked.has(id)} onChange={() => toggle(id)} /></td>}
                      {cols[tab].map(([h, f]) => <td key={h} className="p-1.5">{f(x)}</td>)}
                      <td className="p-1.5">{exists ? <span className="text-slate-400">موجودة</span> : <span className="text-amber-600 font-bold">غير موجودة</span>}</td>
                      <td className="p-1.5">{tab === 'invoices' && <button type="button" onClick={() => setViewing(x)} className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-bold cursor-pointer">عرض</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        {source && shown.length > 0 && (
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-700 flex items-center gap-3 text-xs text-slate-700 dark:text-slate-300">
            <button type="button" disabled={pg === 0} onClick={() => setPage(pg - 1)} className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-600 disabled:opacity-40 cursor-pointer">السابق</button>
            <span>صفحة {pg + 1} من {pages} · {shown.length} سجل (٥٠ في الصفحة)</span>
            <button type="button" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)} className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-600 disabled:opacity-40 cursor-pointer">التالي</button>
            <span className="mr-auto font-bold">{summary}</span>
          </div>
        )}
      </div>
      {viewing && <InvoicePrintModal invoice={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
};

export default InvoiceArchiveModal;

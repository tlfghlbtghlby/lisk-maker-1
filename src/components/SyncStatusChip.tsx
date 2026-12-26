import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';

type Snap = Record<string, string>;
const hash = (v: unknown): string => {
  const t = JSON.stringify(v) || '';
  let h = 2166136261 >>> 0;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36) + ':' + t.length;
};
const snapList = (list: any[] | undefined): Snap => {
  const m: Snap = {};
  (list || []).forEach((x, i) => { m[String(x?.id ?? `#${i}`)] = hash(x); });
  return m;
};
const snapSettings = (st: any): Snap => {
  const m: Snap = {};
  if (st && typeof st === 'object') for (const k of Object.keys(st)) m[k] = hash(st[k]);
  return m;
};
type Base = { products: Snap; customers: Snap; invoices: Snap; payments: Snap; settings: Snap; empty: boolean };
const takeBase = (d: any): Base => {
  const b = { products: snapList(d.products), customers: snapList(d.customers), invoices: snapList(d.invoices), payments: snapList(d.payments), settings: snapSettings(d.settings) } as Base;
  b.empty = !Object.keys(b.products).length && !Object.keys(b.customers).length && !Object.keys(b.invoices).length && !Object.keys(b.payments).length;
  return b;
};
type Row = { kind: string; name: string; action: 'جديد' | 'معدّل' | 'محذوف' };
const diffList = (kind: string, cur: any[] | undefined, base: Snap, label: (x: any) => string, baseNames: Record<string, string>): Row[] => {
  const rows: Row[] = [];
  const seen = new Set<string>();
  (cur || []).forEach((x, i) => {
    const id = String(x?.id ?? `#${i}`); seen.add(id);
    if (!(id in base)) rows.push({ kind, name: label(x), action: 'جديد' });
    else if (base[id] !== hash(x)) rows.push({ kind, name: label(x), action: 'معدّل' });
  });
  Object.keys(base).forEach((id) => { if (!seen.has(id)) rows.push({ kind, name: baseNames[id] || id, action: 'محذوف' }); });
  return rows;
};
const nameMap = (list: any[] | undefined, label: (x: any) => string): Record<string, string> => {
  const m: Record<string, string> = {};
  (list || []).forEach((x, i) => { m[String(x?.id ?? `#${i}`)] = label(x); });
  return m;
};
const L = {
  products: (x: any) => String(x?.name || x?.id || 'مادة'),
  customers: (x: any) => String(x?.name || x?.id || 'زبون'),
  invoices: (x: any) => `فاتورة ${x?.invoiceNumber || x?.id || ''}${x?.customerName ? ' — ' + x.customerName : ''}`,
  payments: (x: any) => `سند ${x?.receiptNumber || x?.id || ''}${x?.customerName ? ' — ' + x.customerName : ''}${x?.amount ? ' (' + x.amount + ')' : ''}`,
};

/** مؤشر حالة المزامنة: متصل/غير متصل وعدد التعديلات المحلية التي لم تُرفع بعد (تقريبي، للطمأنة فقط). */
export const SyncStatusChip: React.FC = () => {
  const { products, customers, invoices, payments, settings, lastSyncTime, isSyncing } = useApp() as any;
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);
  const first = useRef(true);
  const data = { products, customers, invoices, payments, settings };
  const base = useRef<Base | null>(null);
  const names = useRef<Record<string, Record<string, string>>>({ products: {}, customers: {}, invoices: {}, payments: {} });
  const rebase = () => {
    base.current = takeBase(data);
    names.current = { products: nameMap(products, L.products), customers: nameMap(customers, L.customers), invoices: nameMap(invoices, L.invoices), payments: nameMap(payments, L.payments) };
  };
  if (base.current === null) rebase();
  const lastSync = useRef(lastSyncTime);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // كل تغيير في البيانات المحلية = تعديل بانتظار الرفع
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    // أول تحميل للبيانات (كانت القوائم فارغة) ليس تعديلاً: نعتمده نقطة البداية
    if (base.current?.empty && (products?.length || customers?.length || invoices?.length || payments?.length)) { rebase(); return; }
    setPending((n) => n + 1);
  }, [products, customers, invoices, payments, settings]);

  // عند اكتمال مزامنة ناجحة يتصفّر العدّاد
  useEffect(() => {
    if (lastSyncTime !== lastSync.current) {
      lastSync.current = lastSyncTime;
      if (online) { setPending(0); rebase(); }
    }
  }, [lastSyncTime, online]);

  const buildRows = (): Row[] => {
    const b = base.current;
    if (!b) return [];
    const rows: Row[] = [
      ...diffList('فاتورة', invoices, b.invoices, L.invoices, names.current.invoices),
      ...diffList('سند', payments, b.payments, L.payments, names.current.payments),
      ...diffList('مادة', products, b.products, L.products, names.current.products),
      ...diffList('زبون', customers, b.customers, L.customers, names.current.customers),
    ];
    const cur = snapSettings(settings);
    const keys = new Set([...Object.keys(cur), ...Object.keys(b.settings)]);
    const changed = [...keys].filter((k) => cur[k] !== b.settings[k]);
    if (changed.length) rows.push({ kind: 'الإعدادات', name: changed.slice(0, 6).join('، ') + (changed.length > 6 ? ` و${changed.length - 6} أخرى` : ''), action: 'معدّل' });
    return rows;
  };

  if (online && pending === 0 && !isSyncing) return null;
  const text = !online
    ? `بدون إنترنت — ${pending > 0 ? `${pending} تعديل محفوظ محلياً` : 'التعديلات تُحفظ محلياً'} وسيُرفع تلقائياً عند عودة الاتصال`
    : isSyncing
      ? 'جاري الرفع…'
      : `${pending} تعديل بانتظار المزامنة…`;
  const rows = open ? buildRows() : [];
  const color = (a: string) => (a === 'جديد' ? 'text-emerald-600 bg-emerald-500/10' : a === 'محذوف' ? 'text-rose-600 bg-rose-500/10' : 'text-amber-600 bg-amber-500/10');
  return (
    <>
      <button
        type="button"
        data-testid="sync-chip"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => { if (e.isTrusted && e.detail > 0) setOpen(true); }} /* ضغطة فأرة/لمس حقيقية فقط: لا Enter ولا مسافة ولا ضغطة برمجية */
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); }}
        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap cursor-pointer ${
          !online ? 'bg-amber-500/15 text-amber-300 border-amber-500/40' : 'bg-sky-500/15 text-sky-300 border-sky-500/40'
        }`}
        title="اضغط لعرض التعديلات التي لم تُرفع بعد. التعديلات محفوظة على جهازك دائماً."
      >
        {!online ? '📴 ' : '⏳ '}{text}
      </button>
      {open && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-3" onClick={() => setOpen(false)} role="dialog" aria-modal="true" data-testid="pending-modal">
          <div className="w-full max-w-md max-h-[80vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xl border border-slate-200 dark:border-slate-700" onClick={(e) => e.stopPropagation()} dir="rtl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700">
              <div className="font-black text-sm">التعديلات بانتظار المزامنة ({rows.length})</div>
              <button type="button" onClick={() => setOpen(false)} className="text-xs font-bold px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer" aria-label="إغلاق">إغلاق</button>
            </div>
            <div className="overflow-y-auto px-4 py-3 space-y-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{online ? 'ستُرفع تلقائياً خلال لحظات.' : 'لا يوجد اتصال: هذه التعديلات محفوظة على جهازك وستُرفع عند عودة الإنترنت.'}</p>
              {rows.length === 0 && <div className="text-sm text-slate-500 py-4 text-center">لا توجد تفاصيل ظاهرة (قد تكون مزامنة قيد التنفيذ).</div>}
              {rows.slice(0, 100).map((r, i) => (
                <div key={i} className="flex items-center gap-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2">
                  <span className={`shrink-0 px-1.5 py-0.5 rounded font-black ${color(r.action)}`}>{r.action}</span>
                  <span className="shrink-0 text-slate-500 dark:text-slate-400">{r.kind}</span>
                  <span className="font-bold break-words min-w-0">{r.name}</span>
                </div>
              ))}
              {rows.length > 100 && <div className="text-[11px] text-slate-500 text-center">و {rows.length - 100} تعديل آخر…</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default SyncStatusChip;

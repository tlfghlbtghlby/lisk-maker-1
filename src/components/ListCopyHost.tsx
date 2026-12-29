import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fmtDateTime } from '../utils/dateFmt';
import { addCopied, buildCartItems, linesFromItems, loadCopied, removeCopied, type CopiedLine, type CopiedList } from '../utils/copiedLists';
import type { InvoiceItem } from '../types';

/** أي مكان في البرنامج يطلب النسخ/اللصق بحدث؛ هذا المضيف الوحيد يعرض نافذتي التأكيد واللصق. */
export const copyList = (items: InvoiceItem[], from: string) => window.dispatchEvent(new CustomEvent('copy-list', { detail: { items, from } }));
export const openPasteList = () => window.dispatchEvent(new Event('paste-list'));
export const useCopiedLists = (): CopiedList[] => {
  const [l, setL] = useState<CopiedList[]>(loadCopied);
  useEffect(() => { const h = () => setL(loadCopied()); window.addEventListener('copied-lists-changed', h); window.addEventListener('storage', h); return () => { window.removeEventListener('copied-lists-changed', h); window.removeEventListener('storage', h); }; }, []);
  return l;
};

const Row: React.FC<{ c: CopiedList; children?: React.ReactNode; all?: boolean }> = ({ c, children, all }) => (
  <div className="p-2 rounded-xl border border-slate-200 bg-white text-xs space-y-1" data-testid="copied-row">
    <div className="flex items-center justify-between gap-2"><b className="text-slate-800 truncate">{c.name || 'قائمة منسوخة'}</b><span className="text-[10px] text-slate-500 shrink-0">{fmtDateTime(c.at)}</span></div>
    {c.note && <div className="text-amber-800 font-bold">📝 {c.note}</div>}
    <div className={all ? 'space-y-0.5' : 'flex gap-2 overflow-hidden whitespace-nowrap text-slate-600'}>
      {(all ? c.lines : c.lines.slice(0, 3)).map((l, i) => <span key={i} className={all ? 'block' : ''}>{l.name} × {l.qty}{all ? '' : ' ·'}</span>)}
      {!all && c.lines.length > 3 && <span className="text-slate-400">+{c.lines.length - 3}</span>}
    </div>
    <div className="text-[10px] text-slate-400">من: {c.from}</div>
    {children}
  </div>
);

/** صندوق القوائم المنسوخة (يظهر في سجل القوائم): أول 3 مواد أفقياً، التاريخ، الملاحظة، ولصق مباشر. */
export const CopiedListsBox: React.FC = () => {
  const { settings } = useApp() as any;
  const list = useCopiedLists();
  const [open, setOpen] = useState(false);
  if (settings?.listCopyEnabled === false || !list.length) return null;
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 space-y-2" data-testid="copied-box">
      <button type="button" onClick={() => setOpen((o) => !o)} className="text-xs font-black text-slate-700 cursor-pointer">📋 القوائم المنسوخة ({list.length}) {open ? '▲' : '▼'}</button>
      {open && <div className="grid gap-2 sm:grid-cols-2">{list.map((c) => <Row key={c.id} c={c}><button type="button" onClick={openPasteList} className="text-emerald-700 font-bold cursor-pointer">لصق…</button></Row>)}</div>}
    </div>
  );
};

export const ListCopyHost: React.FC = () => {
  const { settings, products, openReservationInDraft, hasPermission } = useApp() as any;
  const on = settings?.listCopyEnabled !== false;
  const [pending, setPending] = useState<{ lines: CopiedLine[]; from: string } | null>(null);
  const [name, setName] = useState(''); const [note, setNote] = useState('');
  const [paste, setPaste] = useState(false);
  const [prev, setPrev] = useState('');
  const [msg, setMsg] = useState('');
  const list = useCopiedLists();

  const doCopy = useCallback((lines: CopiedLine[], from: string, n: string, no: string) => {
    if (!lines.length) { setMsg('القائمة فارغة، لا شيء للنسخ.'); return; }
    addCopied({ lines, from, name: n, note: no }); setMsg('تم نسخ القائمة.'); setTimeout(() => setMsg(''), 2500);
  }, []);
  useEffect(() => {
    if (!on) return;
    const c = (e: Event) => {
      const d = (e as CustomEvent).detail; const lines = linesFromItems(d.items);
      if (settings?.listCopyConfirm === false) doCopy(lines, d.from, '', ''); else { setPending({ lines, from: d.from }); setName(''); setNote(''); }
    };
    const p = () => setPaste(true);
    window.addEventListener('copy-list', c); window.addEventListener('paste-list', p);
    return () => { window.removeEventListener('copy-list', c); window.removeEventListener('paste-list', p); };
  }, [on, settings?.listCopyConfirm, doCopy]);

  const pasteOne = (c: CopiedList, remove: boolean) => {
    if (hasPermission?.('canSell') === false) { setMsg('ليست لديك صلاحية البيع.'); return; }
    const { items, missing } = buildCartItems(c.lines, products, 'retail');
    if (!items.length) { setMsg('لا توجد مادة مطابقة في هذا المحل (بالباركود أو الاسم).'); return; }
    openReservationInDraft(items, '', '', c.note || undefined);
    if (remove) removeCopied(c.id);
    setMsg(`تم اللصق في قائمة جديدة بنقطة البيع${missing.length ? ` — لم تُطابَق ${missing.length}: ${missing.slice(0, 3).join('، ')}` : ''}`);
    setPaste(false);
  };
  const mode = settings?.listPasteMode || 'ask';
  if (!on) return null;
  return (
    <>
      {msg && <div className="fixed bottom-4 start-4 z-[120] bg-slate-900 text-white text-xs px-3 py-2 rounded-lg shadow-lg" role="status" onClick={() => setMsg('')}>{msg}</div>}
      {pending && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl">
          <form className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3" data-testid="copy-confirm" onSubmit={(e) => { e.preventDefault(); doCopy(pending.lines, pending.from, name, note); setPending(null); }}>
            <h3 className="font-black text-sm text-slate-800">نسخ القائمة ({pending.lines.length} مادة)</h3>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="اسم القائمة (مثال: قائمة حج عباس)" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="ملاحظة (اختياري)" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            <div className="flex gap-2"><button type="button" onClick={() => setPending(null)} className="flex-1 py-2 text-xs font-bold bg-slate-100 rounded-lg">إلغاء</button><button type="submit" className="flex-1 py-2 text-xs font-bold bg-emerald-600 text-white rounded-lg">نسخ</button></div>
          </form>
        </div>
      )}
      {paste && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) setPaste(false); }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col" data-testid="paste-modal">
            <div className="flex items-center justify-between px-5 py-3 border-b"><h3 className="font-black text-sm text-slate-800">لصق قائمة منسوخة</h3><button onClick={() => setPaste(false)} aria-label="إغلاق"><X className="w-5 h-5" /></button></div>
            <div className="p-3 space-y-2 overflow-auto">
              {list.length === 0 && <p className="text-xs text-slate-500 text-center p-4">لا توجد قوائم منسوخة.</p>}
              {list.map((c) => (
                <Row key={c.id} c={c} all={prev === c.id}>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" onClick={() => setPrev(prev === c.id ? '' : c.id)} className="text-slate-600 font-bold cursor-pointer">{prev === c.id ? 'إخفاء' : 'معاينة'}</button>
                    {hasPermission?.('canSell') !== false && (mode === 'ask' || mode === 'paste') && <button type="button" onClick={() => pasteOne(c, false)} className="text-emerald-700 font-bold cursor-pointer">لصق فقط</button>}
                    {hasPermission?.('canSell') !== false && (mode === 'ask' || mode === 'pasteRemove') && <button type="button" onClick={() => pasteOne(c, true)} className="text-blue-700 font-bold cursor-pointer">لصق وإزالة من المنسوخات</button>}
                    <button type="button" onClick={() => { if (window.confirm('حذف هذه القائمة من المنسوخات؟')) removeCopied(c.id); }} className="text-rose-700 font-bold cursor-pointer me-auto">حذف</button>
                  </div>
                </Row>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

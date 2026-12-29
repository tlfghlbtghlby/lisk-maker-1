import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { listBranches, ownerUid } from '../utils/branches';
import { addPending, pendingAll, hasLocalCopy, newTransferId, removePending, valueOf, withLog, LOG_KEY, type TransferLine } from '../utils/branchTransfers';
import { normAr } from '../utils/arabicSearch';
import type { Product } from '../types';
import { SearchSelect } from './SearchSelect';

/** نقل مخزون إلى فرع آخر على هذا الجهاز: يُخصم هنا فوراً، ويُضاف للفرع عند دخوله من هذا الجهاز ثم يرفعه إلى سحابته. لا يمر عبر الإنترنت. */
export const BranchTransferModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { products, currentUser, addProductsBulk, settings, updateSettings } = useApp() as any;
  const me = String(currentUser?.uid || '');
  const myName = String(currentUser?.storeName || currentUser?.displayName || currentUser?.username || 'هذا المحل');
  const [dests, setDests] = useState<{ uid: string; name: string }[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [lines, setLines] = useState<{ id: string; qty: string }[]>([]);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState('');

  useEffect(() => {
    listBranches().then((bs) => {
      const all = [{ uid: ownerUid(), name: 'الحساب الرئيسي' }, ...bs.map((b) => ({ uid: b.uid, name: b.name }))].filter((d) => d.uid && d.uid !== me);
      const here = all.filter((d) => hasLocalCopy(d.uid));
      setSkipped(all.length - here.length); setDests(here); if (here[0]) setTo(here[0].uid); setLoaded(true);
    }).catch((e) => { setErr(e?.message || 'تعذّر تحميل الفروع'); setLoaded(true); });
  }, [me]);

  const byId = useMemo(() => new Map((products as Product[]).map((p) => [p.id, p])), [products]);
  const hits = useMemo(() => { const n = normAr(q.trim()); return n.length < 2 ? [] : (products as Product[]).filter((p) => normAr(p.name || '').includes(n) || String(p.code || '').includes(q.trim())).slice(0, 8); }, [q, products]);

  const send = async () => {
    setErr('');
    const dest = dests.find((d) => d.uid === to);
    if (!dest) return setErr('اختر الفرع المستلم.');
    const out: { p: Product; qty: number }[] = [];
    for (const l of lines) {
      const p = byId.get(l.id); const qty = Number(l.qty);
      if (!p || !(qty > 0)) return setErr('أدخل كمية صحيحة لكل مادة.');
      if (qty > (Number(p.stock) || 0) + 1e-9) return setErr(`الكمية المطلوبة من «${p.name}» أكبر من مخزونها (${p.stock}).`);
      out.push({ p, qty });
    }
    if (!out.length) return setErr('أضف مادة واحدة على الأقل.');
    if (!window.confirm(`سيُخصم من مخزون «${myName}» الآن، ويُضاف إلى «${dest.name}» عند دخولك إليه من هذا الجهاز.\n\nمتابعة؟`)) return;
    setBusy(true);
    const tl: TransferLine[] = out.map(({ p, qty }) => ({ code: String(p.code || ''), name: p.name, qty, unit: p.unit, costPrice: p.costPrice, retailPrice: p.retailPrice, wholesalePrice: p.wholesalePrice, piecesPerCarton: p.piecesPerCarton }));
    const id = newTransferId(); const at = new Date().toISOString();
    if (!addPending({ id, at, fromUid: me, fromName: myName, toUid: dest.uid, toName: dest.name, lines: tl })) { setBusy(false); return setErr('تعذّر حفظ النقل على هذا الجهاز (المساحة ممتلئة).'); }
    if (!pendingAll().some((t) => t.id === id)) { setBusy(false); return setErr('تعذّر تأكيد حفظ النقل على هذا الجهاز؛ لم يتم النقل.'); }
    // السجل يُكتب قبل الخصم: إن انقطع التطبيق بينهما يبقى النقل ظاهراً في «المنقول» ويمكن إلغاؤه
    const prevLog = (settings as any)?.[LOG_KEY];
    updateSettings({ [LOG_KEY]: withLog(prevLog, { id, at, dir: 'out', peerUid: dest.uid, peerName: dest.name, lines: tl, value: valueOf(tl) }) } as any);
    const upd = out.map(({ p, qty }) => ({ ...p, stock: Math.max(0, Math.round(((Number(p.stock) || 0) - qty) * 1000) / 1000), updatedAt: at }));
    const res = await addProductsBulk(upd);
    if (!res?.success) { removePending(id); updateSettings({ [LOG_KEY]: prevLog || [] } as any); setBusy(false); return setErr(res?.error || 'تعذّر خصم الكميات؛ لم يتم النقل.'); }
    setBusy(false); setDone(dest.name);
  };
  const inp = 'px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-900';
  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[88vh] flex flex-col" data-testid="transfer-modal">
        <div className="flex items-center justify-between px-5 py-3 border-b"><h3 className="font-black text-sm text-slate-800">🚚 نقل مخزون إلى فرع على هذا الجهاز</h3><button onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5" /></button></div>
        {done ? (
          <div className="p-6 text-center space-y-3"><p className="font-bold text-slate-800 text-sm">تم الخصم من مخزونك. ستُضاف الكميات إلى «{done}» تلقائياً عند دخولك إليه من هذا الجهاز، وتجدها في «المنقول».</p><button onClick={onClose} className="px-4 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer">تم</button></div>
        ) : (
          <div className="p-4 space-y-3 overflow-auto text-xs">
            {loaded && dests.length === 0 && <div className="p-2 rounded bg-amber-100 text-amber-900" role="alert">لا يوجد فرع مفتوح على هذا الجهاز. النقل يتم فقط بين فرعين على جهاز واحد: ادخل إلى الفرع مرة من هنا ثم ارجع وكرّر النقل.</div>}
            {dests.length > 0 && <label className="flex items-center gap-2">إلى: <div className="flex-1"><SearchSelect value={to} onChange={setTo} options={dests.map((d) => ({ value: d.uid, label: d.name }))} className={inp} /></div></label>}
            {skipped > 0 && dests.length > 0 && <div className="text-[11px] text-slate-500">{skipped} فرع غير ظاهر لأنه لم يُفتح على هذا الجهاز بعد.</div>}
            {dests.length > 0 && <>
              <div className="relative"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن مادة بالاسم أو الباركود" className={`${inp} w-full`} />
                {hits.length > 0 && <div className="absolute z-10 inset-x-0 top-9 bg-white border border-slate-200 rounded-lg shadow-lg max-h-48 overflow-auto">{hits.map((p) => <button key={p.id} type="button" onClick={() => { setLines((l) => l.some((x) => x.id === p.id) ? l : [...l, { id: p.id, qty: '1' }]); setQ(''); }} className="w-full text-start px-3 py-1.5 hover:bg-slate-100 cursor-pointer">{p.name} <span className="text-slate-500">(متوفر {p.stock})</span></button>)}</div>}
              </div>
              {lines.map((l) => { const p = byId.get(l.id); return (
                <div key={l.id} className="flex items-center gap-2"><span className="flex-1 truncate">{p?.name} <span className="text-slate-500">(متوفر {p?.stock})</span></span>
                  <input value={l.qty} onChange={(e) => setLines((x) => x.map((y) => y.id === l.id ? { ...y, qty: e.target.value } : y))} inputMode="decimal" className={`${inp} w-20`} aria-label="الكمية" />
                  <button type="button" onClick={() => setLines((x) => x.filter((y) => y.id !== l.id))} className="text-rose-700 cursor-pointer">حذف</button></div>); })}
            </>}
            {err && <div className="p-2 rounded bg-amber-100 text-amber-900" role="alert">{err}</div>}
            {dests.length > 0 && <button type="button" disabled={busy || !lines.length} onClick={send} className="w-full py-2 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50 cursor-pointer">{busy ? 'جاري النقل…' : 'نقل المخزون'}</button>}
            <p className="text-[11px] text-slate-500">النقل لا يمر عبر الإنترنت. للنسخ دون حذف: الإعدادات ← الفروع والمخازن ← نسخ المواد والأسعار.</p>
          </div>
        )}
      </div>
    </div>
  );
};

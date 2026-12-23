import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { listBranches, ownerUid, reqAdd } from '../utils/branches';
import { normAr } from '../utils/arabicSearch';
import type { Product } from '../types';
import { SearchSelect } from './SearchSelect';

/** نقل مخزون من المحل الحالي إلى محل/فرع آخر: يُخصم هنا فوراً، ويُضاف عند المستلم بعد موافقته (ولو رفض يعود المخصوم هنا). */
export const BranchTransferModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { products, currentUser } = useApp() as any;
  const me = String(currentUser?.uid || '');
  const [dests, setDests] = useState<{ uid: string; name: string }[]>([]);
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [lines, setLines] = useState<{ id: string; qty: string }[]>([]);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);

  useEffect(() => {
    listBranches().then((bs) => {
      const all = [{ uid: ownerUid(), name: 'الحساب الرئيسي' }, ...bs.map((b) => ({ uid: b.uid, name: b.name }))].filter((d) => d.uid && d.uid !== me);
      setDests(all); if (all[0]) setTo(all[0].uid);
    }).catch((e) => setErr(e?.message || 'تعذّر تحميل الفروع'));
  }, [me]);

  const byId = useMemo(() => new Map((products as Product[]).map((p) => [p.id, p])), [products]);
  const hits = useMemo(() => { const n = normAr(q.trim()); return n.length < 2 ? [] : (products as Product[]).filter((p) => normAr(p.name || '').includes(n) || String(p.code || '').includes(q.trim())).slice(0, 8); }, [q, products]);

  const send = async () => {
    setErr('');
    if (!to) return setErr('اختر الجهة المستلمة.');
    const out: { p: Product; qty: number }[] = [];
    for (const l of lines) {
      const p = byId.get(l.id); const qty = Number(l.qty);
      if (!p || !(qty > 0)) return setErr('أدخل كمية صحيحة لكل مادة.');
      if (qty > (Number(p.stock) || 0) + 1e-9) return setErr(`الكمية المطلوبة من «${p.name}» أكبر من مخزونها (${p.stock}).`);
      out.push({ p, qty });
    }
    if (!out.length) return setErr('أضف مادة واحدة على الأقل.');
    if (!window.confirm('تنبيه: هذا «نقل» وليس نسخاً.\nبعد أن يؤكد المستلم الاستلام ويضيف المواد، ستُحذف الكميات من مخزون هذا المحل.\nللنسخ دون حذف استخدم «نسخ المواد والأسعار» في الإعدادات.\n\nمتابعة؟')) return;
    setBusy(true);
    try {
      await reqAdd('transfer', me, to, {
        fromName: currentUser?.storeName || currentUser?.displayName || currentUser?.username || '',
        lines: out.map(({ p, qty }) => ({ code: p.code, name: p.name, qty, unit: p.unit, costPrice: p.costPrice, retailPrice: p.retailPrice, wholesalePrice: p.wholesalePrice, piecesPerCarton: p.piecesPerCarton })),
      });
      setDone(true);
    } catch (e: any) { setErr(e?.message || 'تعذّر إرسال الطلب'); }
    setBusy(false);
  };
  const inp = 'px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-900';
  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[88vh] flex flex-col" data-testid="transfer-modal">
        <div className="flex items-center justify-between px-5 py-3 border-b"><h3 className="font-black text-sm text-slate-800">🚚 نقل مخزون (حذف من هنا وإضافة هناك)</h3><button onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5" /></button></div>
        {done ? (
          <div className="p-6 text-center space-y-3"><p className="font-bold text-slate-800 text-sm">أُرسل الطلب. لم يتغير مخزونك بعد: عندما يؤكد المستلم ويضيف المواد، تُحذف الكميات من مخزونك تلقائياً.</p><button onClick={onClose} className="px-5 py-2 rounded-lg bg-emerald-600 text-white font-bold text-xs">إغلاق</button></div>
        ) : (
          <div className="p-4 space-y-3 overflow-auto text-xs">
            <label className="flex items-center gap-2">إلى: <div className="flex-1"><SearchSelect value={to} onChange={setTo} options={dests.map((d) => ({ value: d.uid, label: d.name }))} className={inp} /></div></label>
            <div className="relative"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن مادة بالاسم أو الباركود" className={`${inp} w-full`} />
              {hits.length > 0 && <div className="absolute z-10 inset-x-0 top-9 bg-white border border-slate-200 rounded-lg shadow-lg max-h-48 overflow-auto">{hits.map((p) => <button key={p.id} type="button" onClick={() => { setLines((l) => l.some((x) => x.id === p.id) ? l : [...l, { id: p.id, qty: '1' }]); setQ(''); }} className="w-full text-start px-3 py-1.5 hover:bg-slate-100 cursor-pointer">{p.name} <span className="text-slate-500">(مخزون {p.stock})</span></button>)}</div>}
            </div>
            {lines.map((l) => { const p = byId.get(l.id); return (
              <div key={l.id} className="flex items-center gap-2"><span className="flex-1 truncate">{p?.name} <span className="text-slate-500">(متوفر {p?.stock})</span></span>
                <input value={l.qty} onChange={(e) => setLines((x) => x.map((y) => y.id === l.id ? { ...y, qty: e.target.value } : y))} inputMode="decimal" className={`${inp} w-20`} aria-label="الكمية" />
                <button type="button" onClick={() => setLines((x) => x.filter((y) => y.id !== l.id))} className="text-rose-700 cursor-pointer">حذف</button></div>); })}
            {err && <div className="p-2 rounded bg-amber-100 text-amber-900" role="alert">{err}</div>}
            <button type="button" disabled={busy || !lines.length} onClick={send} className="w-full py-2 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50 cursor-pointer">{busy ? 'جاري الإرسال…' : 'إرسال طلب النقل'}</button>
            <p className="text-[11px] text-slate-500">الحذف من مخزونك يتم فقط بعد تأكيد المستلم. للنسخ دون حذف: الإعدادات ← الفروع والمخازن ← نسخ المواد والأسعار.</p>
          </div>
        )}
      </div>
    </div>
  );
};

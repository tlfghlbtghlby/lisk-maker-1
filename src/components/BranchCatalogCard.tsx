import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { listBranches, type Branch } from '../utils/branches';
import { fetchBranchProducts, planSync, PRICE_FIELD_LABELS, type PriceField, type SyncPlan } from '../utils/branchCatalog';

const FIELDS: PriceField[] = ['retailPrice', 'wholesalePrice', 'superWholesalePrice', 'specialPrice', 'costPrice'];

/** استيراد المواد وتوحيد الأسعار من فرع مربوط إلى المحل الحالي (مرة واحدة، ويبقى لكل محل تعديل أسعاره بعدها). */
export const BranchCatalogCard: React.FC = () => {
  const { products, addProductsBulk, currentUser } = useApp();
  const [rows, setRows] = useState<Branch[]>([]);
  const [src, setSrc] = useState('');
  const [fields, setFields] = useState<PriceField[]>(['retailPrice', 'wholesalePrice']);
  const [addMissing, setAddMissing] = useState(false);
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const undo = useRef<SyncPlan | null>(null);

  useEffect(() => { listBranches().then((r) => setRows(r.filter((b) => b.uid !== currentUser?.uid && b.isActive && !b.expired && b.cloud))).catch(() => setRows([])); }, [currentUser?.uid]);
  if (!rows.length) return null;

  const toggle = (f: PriceField) => { setPlan(null); setFields((x) => (x.includes(f) ? x.filter((y) => y !== f) : [...x, f])); };
  const preview = async () => {
    const b = rows.find((r) => r.uid === src);
    if (!b || busy || (!fields.length && !addMissing)) return;
    setBusy(true); setMsg(''); setPlan(null);
    try { setPlan(planSync(products, await fetchBranchProducts(b), { fields, addMissing }, currentUser?.uid || '')); }
    catch (e: any) { setMsg(e?.message || 'تعذّر قراءة مواد الفرع.'); }
    finally { setBusy(false); }
  };
  const apply = async () => {
    if (!plan || busy) return;
    setBusy(true); setMsg('');
    const r = await addProductsBulk([...plan.updates, ...plan.adds]);
    if (r.success) { undo.current = plan; setMsg(`تم: تحديث ${plan.updates.length} مادة، وإضافة ${plan.adds.length} مادة جديدة.`); setPlan(null); }
    else setMsg(r.error || 'تعذّر التطبيق.');
    setBusy(false);
  };
  const revert = async () => {
    const u = undo.current;
    if (!u || busy) return;
    setBusy(true);
    const r = await addProductsBulk(u.originals);
    setMsg(r.success ? `تم التراجع عن أسعار ${u.originals.length} مادة. (المواد المضافة حديثاً تبقى وتُحذف يدوياً).` : r.error || 'تعذّر التراجع.');
    if (r.success) undo.current = null;
    setBusy(false);
  };

  return (
    <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3" data-testid="branch-catalog-card">
      <div>
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">استيراد المواد وتوحيد الأسعار من فرع</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">تُطبَّق مرة واحدة على هذا المحل، وتستطيع تعديل أي سعر بعدها. الربط بالباركود، والمواد بلا باركود أو بباركود داخلي (16 رقماً) تُربط بالاسم. المواد المضافة تدخل بمخزون صفر.</p>
      </div>
      <select value={src} onChange={(e) => { setSrc(e.target.value); setPlan(null); }} className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white" data-testid="catalog-src">
        <option value="">اختر الفرع المصدر…</option>
        {rows.map((b) => <option key={b.uid} value={b.uid}>{b.name}</option>)}
      </select>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-800 dark:text-slate-200">
        {FIELDS.map((f) => <label key={f} className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={fields.includes(f)} onChange={() => toggle(f)} />{PRICE_FIELD_LABELS[f]}</label>)}
      </div>
      <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"><input type="checkbox" checked={addMissing} onChange={(e) => { setPlan(null); setAddMissing(e.target.checked); }} />استيراد المواد غير الموجودة عندي (لمحل أو فرع جديد دفعة واحدة)</label>
      <div className="flex gap-2">
        <button type="button" onClick={preview} disabled={!src || busy || (!fields.length && !addMissing)} className="px-4 py-1.5 text-xs font-bold rounded-lg bg-slate-800 text-white cursor-pointer disabled:opacity-50" data-testid="catalog-preview">{busy && !plan ? 'جاري القراءة…' : 'معاينة'}</button>
        {undo.current && <button type="button" onClick={revert} disabled={busy} className="px-4 py-1.5 text-xs font-bold rounded-lg border border-amber-500 text-amber-700 cursor-pointer disabled:opacity-50">تراجع عن آخر تطبيق</button>}
      </div>
      {plan && (
        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070e1b] space-y-2 text-xs text-slate-800 dark:text-slate-200" data-testid="catalog-plan">
          <div className="font-bold">سيتغير سعر {plan.updates.length} مادة، وتُضاف {plan.adds.length} مادة جديدة. بلا تغيير: {plan.unchanged}.{plan.matchedByName ? ` (رُبطت بالاسم: ${plan.matchedByName})` : ''}{plan.skippedUsd ? ` · تخطّينا ${plan.skippedUsd} مادة مسعّرة بالدولار.` : ''}</div>
          {plan.changes.slice(0, 8).map((c, i) => <div key={i} className="text-slate-600 dark:text-slate-400">{c.name} · {PRICE_FIELD_LABELS[c.field]}: {c.from} ← {c.to}</div>)}
          {plan.changes.length > 8 && <div className="text-slate-500">…وغيرها</div>}
          <button type="button" onClick={apply} disabled={busy || (!plan.updates.length && !plan.adds.length)} className="px-4 py-1.5 text-xs font-bold rounded-lg bg-emerald-700 text-white cursor-pointer disabled:opacity-50" data-testid="catalog-apply">{busy ? 'جاري التطبيق…' : 'تطبيق'}</button>
        </div>
      )}
      {msg && <div className="text-xs text-emerald-700 dark:text-emerald-400" role="status">{msg}</div>}
    </div>
  );
};

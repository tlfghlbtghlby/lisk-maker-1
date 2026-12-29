import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { listBranches, ownerUid } from '../utils/branches';
import { addCopy, hasLocalCopy, localProductsOf } from '../utils/branchTransfers';
import { PRICE_FIELD_LABELS, type PriceField } from '../utils/branchCatalog';

const FIELDS: PriceField[] = ['retailPrice', 'wholesalePrice', 'superWholesalePrice', 'specialPrice', 'costPrice'];
type Party = { uid: string; name: string };

/** نسخ مواد/أسعار بين محلات مفتوحة على هذا الجهاز. لا يُكتب شيء في المحل المستلم إلا بعد أن يعاينه ويوافق عند دخوله من هذا الجهاز. */
export const BranchCopyOutCard: React.FC<{ mode: 'stock' | 'prices' }> = ({ mode }) => {
  const { currentUser, products } = useApp() as any;
  const me = String(currentUser?.uid || '');
  const [parties, setParties] = useState<Party[]>([]);
  const [src, setSrc] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const [pf, setFields] = useState<PriceField[]>(['retailPrice', 'wholesalePrice']);
  const fields: PriceField[] = mode === 'stock' ? [] : pf;
  const addMissing = mode === 'stock';
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');

  useEffect(() => {
    listBranches().then((bs) => {
      const all: Party[] = [{ uid: ownerUid(), name: me === ownerUid() ? 'هذا المحل (الرئيسي)' : 'الحساب الرئيسي' }, ...bs.filter((b) => b.isActive && !b.expired).map((b) => ({ uid: b.uid, name: b.uid === me ? `${b.name} (هذا المحل)` : b.name }))].filter((p) => p.uid && (p.uid === me || hasLocalCopy(p.uid)));
      setParties(all); setSrc(me && all.some((p) => p.uid === me) ? me : all[0]?.uid || '');
    }).catch(() => setParties([]));
  }, [me]);
  if (parties.length < 2) return null;

  const tgt = parties.filter((p) => p.uid !== src);
  const toggle = (u: string) => setTargets((t) => (t.includes(u) ? t.filter((x) => x !== u) : [...t, u]));
  const send = () => {
    const list = targets.filter((t) => t !== src);
    if (!src || !list.length || (!fields.length && !addMissing)) return;
    if (!window.confirm(`إرسال طلب نسخ إلى ${list.length} محل؟ لن يتغيّر شيء عندهم قبل معاينتهم وموافقتهم عند دخولهم من هذا الجهاز.`)) return;
    setBusy(true); setMsg('');
    const srcList: any[] = src === me ? (products || []) : localProductsOf(src);
    const keep = ['id', 'name', 'code', 'extraCodes', 'priceCurrency', ...fields];
    const snap = addMissing ? srcList : srcList.map((p) => Object.fromEntries(keep.filter((k) => p?.[k] !== undefined).map((k) => [k, p[k]])));
    const sName = parties.find((p) => p.uid === src)?.name || '';
    let ok = 0;
    for (const to of list) if (addCopy({ id: 'pc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(), fromUid: src, fromName: sName, toUid: to, fields, addMissing, products: snap })) ok++;
    setMsg(ok === list.length ? `جاهز: عند دخولك إلى ${ok} محل من هذا الجهاز ستظهر لك معاينة النسخ.` : `تعذّر الحفظ لـ ${list.length - ok} من ${list.length} (مساحة الجهاز ممتلئة).`);
    setBusy(false);
  };
  return (
    <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3" data-testid={`branch-copyout-${mode}`}>
      <div>
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{mode === 'stock' ? 'نسخ المخزون إلى محلات أخرى' : 'نسخ الأسعار إلى محلات أخرى'}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{mode === 'stock' ? 'تُنسخ المواد غير الموجودة عند المحل المستلم (بأسعارها وبكمية صفر). هذا نسخ لا نقل.' : 'تُحدَّث أسعار المواد الموجودة عند المحل المستلم فقط ولا تُضاف مواد.'} تظهر المعاينة عند دخول الفرع المستلم من هذا الجهاز، وهناك توافق أو ترفض. تظهر هنا فقط المحلات التي فتحتها على هذا الجهاز.</p>
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200">من: <select value={src} onChange={(e) => { setSrc(e.target.value); setTargets([]); }} className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13]">{parties.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}</select></label>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-800 dark:text-slate-200"><b>إلى:</b>{tgt.map((p) => <label key={p.uid} className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={targets.includes(p.uid)} onChange={() => toggle(p.uid)} />{p.name}</label>)}
        <button type="button" className="text-emerald-700 font-bold cursor-pointer" onClick={() => setTargets(tgt.map((p) => p.uid))}>تحديد الكل</button></div>
      {mode === 'prices' && <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-800 dark:text-slate-200">{FIELDS.map((f) => <label key={f} className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={pf.includes(f)} onChange={() => setFields((x) => x.includes(f) ? x.filter((y) => y !== f) : [...x, f])} />{PRICE_FIELD_LABELS[f]}</label>)}</div>}
      <button type="button" onClick={send} disabled={busy || !targets.length || (!fields.length && !addMissing)} className="px-4 py-1.5 text-xs font-bold rounded-lg bg-emerald-700 text-white cursor-pointer disabled:opacity-50" data-testid="copyout-send">{busy ? 'جاري الحفظ…' : 'تجهيز النسخ'}</button>
      {msg && <div className="text-xs text-emerald-700 dark:text-emerald-400" role="status">{msg}</div>}
    </div>
  );
};

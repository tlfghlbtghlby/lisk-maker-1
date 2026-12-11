import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { listBranches, type Branch } from '../utils/branches';
import { fetchBranchCustomers, otherBranchDebts, phoneKey } from '../utils/branchDebts';
import type { Customer } from '../types';

/** ديون الفروع (قراءة فقط): اختر فرعاً لترى مدينيه، أو «الكل» لترى ما على كل زبون عندك وعند الفروع مجتمعاً (مطابقة بالهاتف). */
export const BranchDebtsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { customers, formatMoney } = useApp() as any;
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [sel, setSel] = useState('');
  const [data, setData] = useState<Record<string, Customer[]>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => { listBranches().then((r) => { setBranches(r); if (r[0]) setSel(r[0].uid); }).catch((e) => { setErr(e?.message || 'تعذّر تحميل الفروع'); setBranches([]); }); }, []);
  useEffect(() => {
    if (!branches || !sel) return;
    const targets = sel === 'all' ? branches : branches.filter((b) => b.uid === sel);
    const need = targets.filter((b) => !data[b.uid] && b.isActive && !b.expired && b.cloud);
    if (!need.length) return;
    setBusy(true); setErr('');
    Promise.allSettled(need.map(async (b) => [b.uid, await fetchBranchCustomers(b)] as const)).then((rs) => {
      const add: Record<string, Customer[]> = {}; let bad = 0;
      rs.forEach((r) => { if (r.status === 'fulfilled') add[r.value[0]] = r.value[1]; else bad++; });
      setData((d) => ({ ...d, ...add }));
      if (bad) setErr(`تعذّر تحميل ${bad} فرع`);
      setBusy(false);
    });
  }, [sel, branches]); // eslint-disable-line react-hooks/exhaustive-deps

  const match = (c: Customer) => !q.trim() || `${c.name} ${c.phone}`.includes(q.trim());
  const cell = 'py-1.5 px-3';
  let body: React.ReactNode = null;
  if (sel === 'all' && branches) {
    const per = branches.filter((b) => data[b.uid]).map((b) => ({ name: b.name, customers: data[b.uid] }));
    const others = otherBranchDebts(per);
    const mine = (customers as Customer[]).filter((c) => phoneKey(c.phone) && others.has(phoneKey(c.phone))).filter(match);
    body = mine.length === 0 ? <p className="text-xs text-slate-500 p-4 text-center">لا يوجد زبون له دين عند الفروع ويطابق زبائنك برقم الهاتف.</p> : (
      <table className="w-full text-right text-xs"><thead className="bg-slate-100 font-bold"><tr><th className={cell}>الزبون</th><th className={cell}>عندك</th><th className={cell}>عند الفروع</th><th className={cell}>الإجمالي</th></tr></thead>
        <tbody className="divide-y divide-slate-200">{mine.map((c) => { const o = others.get(phoneKey(c.phone))!; return (
          <tr key={c.id}><td className={cell}>{c.name}<div className="text-[10px] text-slate-500">{c.phone}</div></td><td className={cell}>{formatMoney(c.totalDebt)}</td>
            <td className={cell}>{o.parts.map((p) => <div key={p.branch}>{p.branch}: {formatMoney(p.debt)}</div>)}</td><td className={`${cell} font-black`}>{formatMoney((Number(c.totalDebt) || 0) + o.total)}</td></tr>); })}</tbody></table>
    );
  } else if (sel && data[sel]) {
    const rows = data[sel].filter((c) => (Number(c.totalDebt) || 0) > 0 && match(c)).sort((a, b) => b.totalDebt - a.totalDebt);
    const total = rows.reduce((a, c) => a + (Number(c.totalDebt) || 0), 0);
    body = rows.length === 0 ? <p className="text-xs text-slate-500 p-4 text-center">لا ديون عند هذا الفرع.</p> : (
      <>
        <div className="text-xs font-bold p-2">عدد المدينين {rows.length} · المجموع {formatMoney(total)}</div>
        <table className="w-full text-right text-xs"><thead className="bg-slate-100 font-bold"><tr><th className={cell}>الزبون</th><th className={cell}>الهاتف</th><th className={cell}>الدين</th></tr></thead>
          <tbody className="divide-y divide-slate-200">{rows.map((c) => <tr key={c.id}><td className={cell}>{c.name}</td><td className={cell}>{c.phone}</td><td className={`${cell} font-black text-rose-700`}>{formatMoney(c.totalDebt)}</td></tr>)}</tbody></table>
      </>
    );
  }
  return (
    <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col" data-testid="branch-debts-modal">
        <div className="flex items-center justify-between px-5 py-3 border-b"><h3 className="font-black text-slate-800 text-sm">ديون الفروع (للعرض فقط)</h3><button onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5" /></button></div>
        <div className="p-3 flex flex-wrap gap-2 items-center text-xs">
          <select value={sel} onChange={(e) => setSel(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded-lg">
            {(branches || []).map((b) => <option key={b.uid} value={b.uid}>{b.name}</option>)}
            {(branches?.length || 0) > 0 && <option value="all">الكل (مقارنة مع زبائني بالهاتف)</option>}
          </select>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم أو الهاتف" className="px-2 py-1.5 border border-slate-300 rounded-lg" />
          {busy && <span className="text-slate-500">جاري التحميل…</span>}
        </div>
        {err && <div className="mx-3 text-xs p-2 rounded bg-amber-100 text-amber-900" role="alert">{err}</div>}
        {branches?.length === 0 && !err && <p className="text-xs text-slate-500 p-4">لا توجد فروع مربوطة.</p>}
        <div className="overflow-auto p-3">{body}</div>
      </div>
    </div>
  );
};

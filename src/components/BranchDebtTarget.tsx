import React, { useEffect, useState } from 'react';
import { listBranches, type Branch } from '../utils/branches';
import { fetchBranchCustomers, phoneKey } from '../utils/branchDebts';
import type { Customer } from '../types';

export interface DebtTarget { branch: Branch | null; debt: number | null; custName: string }
/** أعلى نافذة التسديد: دين هذا المحل أم دين فرع آخر (الزبون يُطابَق برقم هاتفه). المال يدخل درج هذا المحل ويُرحَّل الفرق للحسابات الداخلية. */
export const BranchDebtTarget: React.FC<{ customer: Customer; enabled: boolean; onChange: (t: DebtTarget) => void }> = ({ customer, enabled, onChange }) => {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [sel, setSel] = useState('');
  const [info, setInfo] = useState('');
  useEffect(() => { if (enabled) listBranches().then(setBranches).catch(() => setBranches([])); }, [enabled]);
  useEffect(() => { onChange({ branch: null, debt: null, custName: customer.name }); setSel(''); setInfo(''); }, [customer.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!enabled || !branches.length) return null;
  const pick = async (uid: string) => {
    setSel(uid); setInfo('');
    const b = branches.find((x) => x.uid === uid) || null;
    if (!b) return onChange({ branch: null, debt: null, custName: customer.name });
    const k = phoneKey(customer.phone);
    if (!k) { setInfo('لا يوجد رقم هاتف لهذا الزبون للمطابقة مع الفرع.'); return onChange({ branch: null, debt: null, custName: customer.name }); }
    setInfo('جاري جلب دينه عند الفرع…');
    try {
      const list = await fetchBranchCustomers(b);
      const m = list.find((c) => phoneKey(c.phone) === k);
      if (!m) { setInfo('لا يوجد زبون بهذا الهاتف عند الفرع.'); return onChange({ branch: null, debt: null, custName: customer.name }); }
      setInfo(`دين ${m.name} عند «${b.name}»: ${Number(m.totalDebt || 0).toLocaleString()}`);
      onChange({ branch: b, debt: Number(m.totalDebt) || 0, custName: m.name });
    } catch (e: any) { setInfo(e?.message || 'تعذّر جلب الدين'); onChange({ branch: null, debt: null, custName: customer.name }); }
  };
  return (
    <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs space-y-1.5" data-testid="debt-target">
      <label className="flex items-center gap-2 font-bold text-indigo-900">تسديد دين:
        <select value={sel} onChange={(e) => pick(e.target.value)} className="border border-indigo-300 rounded-lg px-2 py-1 bg-white text-slate-900">
          <option value="">هذا المحل</option>
          {branches.filter((b) => b.isActive && !b.expired && b.cloud).map((b) => <option key={b.uid} value={b.uid}>دين فرع: {b.name}</option>)}
        </select>
      </label>
      {info && <div className="text-indigo-800">{info}</div>}
    </div>
  );
};

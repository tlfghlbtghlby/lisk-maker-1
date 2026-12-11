import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { addBranch, listBranchesFull, removeBranch, setBranchPerm, unlinkNotice, type Branch } from '../utils/branches';

/** إعدادات الفروع والمخازن: ربط حساب فرع بحساب المالك (اسم مستخدم وكلمة سر مرة واحدة للتحقق، ولا تُحفظ). */
export const BranchesSettingsCard: React.FC = () => {
  const { enterBranch, parentSession, settings, updateSettings } = useApp();
  const [rows, setRows] = useState<Branch[] | null>(null);
  const [err, setErr] = useState('');
  const [ident, setIdent] = useState('');
  const [pw, setPw] = useState('');
  const [perm, setPerm] = useState<'full' | 'read'>('full');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const r = await listBranchesFull(); setRows(r.branches); setErr(r.removed.length ? unlinkNotice(r.removed) : ''); } catch (e: any) { setErr(e?.message || 'تعذّر تحميل الفروع.'); setRows((r) => r ?? []); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    if (!ident.trim() || !pw || busy) return;
    setBusy(true); setErr('');
    try {
      await addBranch(ident.trim(), pw, perm);
      setIdent(''); setPw('');
      await load();
    } catch (e: any) { setErr(e?.message || 'تعذّر الربط.'); } finally { setBusy(false); setPw(''); }
  };
  const open = async (b: Branch) => {
    if (busy) return;
    setBusy(true); setErr('');
    const r = await enterBranch(b.uid);
    if (!r.success) { setErr(r.error || 'تعذّر الدخول للفرع.'); setBusy(false); }
  };
  const del = async (b: Branch) => {
    if (busy || !window.confirm(`إلغاء ربط «${b.name}»؟ لن يُحذف الفرع ولا بياناته، فقط ينفصل عن حسابك.`)) return;
    setBusy(true); setErr('');
    try { await removeBranch(b.uid); await load(); } catch (e: any) { setErr(e?.message || 'تعذّر الإلغاء.'); } finally { setBusy(false); }
  };

  return (
    <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4" data-testid="branches-card">
      <div>
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">الفروع والمخازن</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          اربط حساب فرع أو مخزن بحسابك لتراه وتديره من هنا. تكتب اسم مستخدم الفرع وكلمة سره مرة واحدة للتحقق فقط، ولا نحفظ كلمة السر.
        </p>
      </div>

      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
        <input type="checkbox" checked={(settings as any).showBranchesTab === true} onChange={(e) => updateSettings({ showBranchesTab: e.target.checked } as any)} data-testid="branches-show-tab" />
        إظهار خانة «الفروع والمخازن» بجانب نقطة البيع
      </label>
      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
        <input type="checkbox" checked={(settings as any).showInternalAccounts === true} onChange={(e) => updateSettings({ showInternalAccounts: e.target.checked } as any)} data-testid="branches-internal-accounts" />
        تفعيل «الحسابات الداخلية» بين الفروع (تظهر أسفل خانة الفروع)
      </label>

      <div className="space-y-2">
        {rows === null && <div className="text-xs text-slate-500">جاري التحميل…</div>}
        {rows?.length === 0 && <div className="text-xs text-slate-500">لا توجد فروع مربوطة بعد.</div>}
        {rows?.map((b) => (
          <div key={b.uid} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070e1b] flex items-center gap-3" data-testid="branch-row">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{b.name}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                <select value={b.perm} disabled={busy} onChange={async (e) => { setBusy(true); try { await setBranchPerm(b.uid, e.target.value === 'read' ? 'read' : 'full'); await load(); } catch (x: any) { setErr(x?.message || 'تعذّر التغيير.'); } setBusy(false); }} className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white"><option value="full">صلاحية كاملة</option><option value="read">قراءة فقط</option></select>
                {!b.isActive ? ' · الحساب معطّل' : b.expired ? ' · الاشتراك منتهٍ' : !b.cloud ? ' · بلا سحابة خاصة' : ''}
              </div>
            </div>
            {!parentSession && <button type="button" disabled={busy || !b.isActive || b.expired || !b.cloud} onClick={() => open(b)} className="px-3 py-1.5 text-[11px] font-bold rounded-lg bg-emerald-700 text-white cursor-pointer disabled:opacity-50" data-testid="branch-open">فتح الفرع</button>}
            <button type="button" disabled={busy} onClick={() => del(b)} className="px-3 py-1.5 text-[11px] font-bold rounded-lg border border-rose-300 text-rose-700 dark:text-rose-300 dark:border-rose-800 cursor-pointer disabled:opacity-50">إلغاء الربط</button>
          </div>
        ))}
      </div>

      <div className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
        <div className="text-xs font-bold text-slate-800 dark:text-slate-200">ربط فرع جديد</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input value={ident} onChange={(e) => setIdent(e.target.value)} placeholder="اسم مستخدم الفرع" autoComplete="off" className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white" />
          <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" placeholder="كلمة سر الفرع" autoComplete="new-password" className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={perm} onChange={(e) => setPerm(e.target.value === 'read' ? 'read' : 'full')} className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white">
            <option value="full">صلاحية كاملة</option>
            <option value="read">قراءة فقط (يخفي أزرار التعديل)</option>
          </select>
          <button type="button" disabled={busy || !ident.trim() || !pw} onClick={add} className="px-4 py-1.5 text-xs font-bold rounded-lg bg-emerald-700 text-white cursor-pointer disabled:opacity-50" data-testid="branch-add">{busy ? 'جاري الربط…' : 'ربط الفرع'}</button>
        </div>
        {err && <div className="text-xs text-rose-600 dark:text-rose-400" role="alert">{err}</div>}
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { ledgerAdd, ledgerList, ledgerVoid, netBalances, ownerUid, type Branch, type LedgerEntry } from '../utils/branches';

const money = (n: number) => Math.round(n).toLocaleString('en-US');

/** الحسابات الداخلية بين المالك وفروعه: أرصدة صافية لكل زوج، قيد جديد، تسوية (قيد معاكس)، وسجل مع إلغاء. */
export const BranchLedger: React.FC<{ branches: Branch[]; cur: string }> = ({ branches, cur }) => {
  const me = ownerUid();
  const nameOf = (u: string) => (u === me ? 'الحساب الرئيسي' : branches.find((b) => b.uid === u)?.name || 'فرع محذوف');
  const parties = [me, ...branches.map((b) => b.uid)];
  const [rows, setRows] = useState<LedgerEntry[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState(me);
  const [to, setTo] = useState(branches[0]?.uid || '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => { try { setRows(await ledgerList()); } catch (e: any) { setMsg(e?.message || 'تعذّر تحميل الحسابات الداخلية.'); } }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (f: () => Promise<void>) => { setBusy(true); setMsg(''); try { await f(); await load(); } catch (e: any) { setMsg(e?.message || 'تعذّر التنفيذ.'); } setBusy(false); };
  const add = () => run(async () => { await ledgerAdd(from, to, Number(amount), note.trim()); setAmount(''); setNote(''); });
  const settle = (a: string, b: string, net: number) => run(async () => { const [f, t] = net > 0 ? [b, a] : [a, b]; await ledgerAdd(f, t, Math.abs(net), 'تسوية'); });

  const bal = netBalances(rows);
  const inp = 'px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white text-xs';
  return (
    <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800" data-testid="branch-ledger">
      <h3 className="text-base font-black text-slate-900 dark:text-white">الحسابات الداخلية</h3>
      {msg && <div className="text-xs p-2 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-100" role="alert">{msg}</div>}
      {bal.length === 0 && <div className="text-xs text-slate-500">لا توجد أرصدة. كل الحسابات متسوّاة.</div>}
      <div className="grid gap-2 grid-cols-1 sm:grid-cols-2">
        {bal.map((x) => (
          <div key={x.a + x.b} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1728] text-xs flex items-center justify-between gap-2">
            <div className="text-slate-800 dark:text-slate-200"><b>{nameOf(x.net > 0 ? x.a : x.b)}</b> يدين لـ <b>{nameOf(x.net > 0 ? x.b : x.a)}</b> بمبلغ <b>{money(Math.abs(x.net))} {cur}</b></div>
            <button type="button" disabled={busy} onClick={() => settle(x.a, x.b, x.net)} className="shrink-0 px-2 py-1 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50">تسوية</button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 items-center text-xs">
        <select value={from} onChange={(e) => setFrom(e.target.value)} className={inp}>{parties.map((u) => <option key={u} value={u}>{nameOf(u)}</option>)}</select>
        <span>يدين لـ</span>
        <select value={to} onChange={(e) => setTo(e.target.value)} className={inp}>{parties.map((u) => <option key={u} value={u}>{nameOf(u)}</option>)}</select>
        <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="المبلغ" className={`${inp} w-28`} />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة" maxLength={200} className={`${inp} w-40`} />
        <button type="button" disabled={busy || !to || from === to || !(Number(amount) > 0)} onClick={add} className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50">إضافة قيد</button>
      </div>
      <div className="max-h-64 overflow-auto text-xs divide-y divide-slate-200 dark:divide-slate-800">
        {rows.map((e) => (
          <div key={e.id} className={`py-1.5 flex items-center justify-between gap-2 ${e.voided ? 'opacity-50 line-through' : ''}`}>
            <span className="text-slate-800 dark:text-slate-200">{nameOf(e.from)} ← {nameOf(e.to)}: <b>{money(e.amount)} {cur}</b>{e.note ? ` (${e.note})` : ''} <span className="text-slate-500">{e.at.slice(0, 10)}</span></span>
            {!e.voided && <button type="button" disabled={busy} onClick={() => run(() => ledgerVoid(e.id))} className="text-rose-700 cursor-pointer disabled:opacity-50">إلغاء</button>}
          </div>
        ))}
      </div>
    </div>
  );
};

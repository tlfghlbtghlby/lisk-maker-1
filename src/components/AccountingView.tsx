import VoucherPrint, { VoucherData } from './VoucherPrint';
import { PaymentEmployeeField, employeeOk, usePaymentEmployeeMode } from './PaymentEmployeeField';
import React, { useMemo, useState } from 'react';
import { BookOpen, Plus, Trash2, Printer, Pencil, Eye, EyeOff, ChevronRight, ChevronLeft, Move } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Account, AccountType, JournalEntry, JournalLine } from '../types';
import { OrdersTab, AttendanceTab, VarCostTab, LinkTab } from './AccountingExtras2';
import { ChecksTab, AssetsTab, CentersTab } from './AccountingExtras';
import { SOURCE_GROUPS, ACCOUNT_TYPE_LABEL, buildAccounts, computeBalances, deriveAutoEntries, entryTotals, isDebitNature } from '../utils/accounting';
import { SearchSelect } from './SearchSelect';

type Tab = 'coa' | 'journal' | 'vouchers' | 'ledger' | 'trial' | 'statements' | 'payroll' | 'installments' | 'currency' | 'checks' | 'assets' | 'centers' | 'orders' | 'attendance' | 'varcost' | 'link';
const TABS: { id: Tab; label: string }[] = [
  { id: 'coa', label: 'دليل الحسابات' }, { id: 'journal', label: 'القيود اليومية' }, { id: 'vouchers', label: 'سندات القبض والصرف' },
  { id: 'ledger', label: 'كشف حساب' }, { id: 'trial', label: 'ميزان المراجعة' }, { id: 'statements', label: 'القوائم المالية' },
  { id: 'payroll', label: 'الرواتب' }, { id: 'installments', label: 'الأقساط' }, { id: 'currency', label: 'العملات' },
  { id: 'checks', label: 'الشيكات' }, { id: 'assets', label: 'الأصول الثابتة' }, { id: 'centers', label: 'مراكز الكلفة' },
  { id: 'orders', label: 'الطلبيات' }, { id: 'attendance', label: 'الدوام' }, { id: 'varcost', label: 'الكلف المتغيرة' }, { id: 'link', label: 'ربط الفواتير' },
];
const today = () => new Date().toISOString().slice(0, 10);
const uid = () => 'je_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const AccountingView: React.FC = () => {
  const { settings, updateSettings: updateSettingsRaw, invoices, payments, products, customers, recordPayment: recordPaymentRaw, formatMoney: fm0, hasPermission } = useApp() as any;
  // العرض لمن يملك «التقارير»، أما الكتابة (قيود، مستندات، رواتب، أقساط، حذف) فتحتاج صلاحية تعديل المحاسبة
  const canWrite: boolean = !hasPermission || hasPermission('canManageAccounting');
  const deny = () => { try { alert('ليست لديك صلاحية تعديل المحاسبة. يمكنك العرض فقط.'); } catch {} };
  const updateSettings = ((...a: any[]) => canWrite ? updateSettingsRaw(...a) : deny()) as typeof updateSettingsRaw;
  const recordPayment = ((...a: any[]) => canWrite ? recordPaymentRaw(...a) : deny()) as typeof recordPaymentRaw;
  const [dispCur, setDispCur] = useState(false);
  const acc = settings.accounting || {};
  const [tab, setTab] = useState<Tab>('coa');
  const [editTabs, setEditTabs] = useState(false);
  const [dragId, setDragId] = useState<Tab | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [ledgerAcc, setLedgerAcc] = useState('cash');

  const manual: JournalEntry[] = acc.entries || [];
  const autoAll = useMemo(() => acc.autoPost === false ? [] : deriveAutoEntries({ invoices, payments, customerDebts: settings.customerDebtEntries || [], settings, products, customers }),
    [invoices, payments, settings, products, customers, acc.autoPost]);
  const groupOf = (src?: string) => SOURCE_GROUPS.find(g => g.sources.includes(src || ''))?.id;
  const auto = useMemo(() => autoAll.filter(e => !e.source || e.source === 'openstock' || e.source === 'openar' || acc.sources?.[groupOf(e.source) || ''] !== false), [autoAll, acc.sources]);
  const autoCount = useMemo(() => { const c: Record<string, number> = {}; for (const e of autoAll) { const g = groupOf(e.source); if (g) c[g] = (c[g] || 0) + 1; } return c; }, [autoAll]);
  const all = useMemo(() => [...auto, ...manual].sort((a, b) => a.date.localeCompare(b.date)), [auto, manual]);
  const accounts: Account[] = useMemo(() => buildAccounts(acc.accounts, all), [acc.accounts, all]);
  const byId = useMemo(() => new Map(accounts.map(a => [a.id, a])), [accounts]);
  const bal = useMemo(() => computeBalances(all, accounts, from, to), [all, accounts, from, to]);
  const cur = acc.currency as { code: string; symbol: string; rate: number } | undefined;
  const m = (n: number) => (dispCur && cur && cur.rate > 0) ? `${(n / cur.rate).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${cur.symbol}` : fm0(n);
  const save = (patch: any) => updateSettings({ accounting: { ...acc, ...patch } });
  const expCats = useMemo(() => Array.from(new Set(((settings.expenses || []) as any[]).map(e => e.category || 'عام'))), [settings.expenses]);
  const postable = accounts.filter(a => !a.isGroup);
  const nameOf = (id: string) => { const a = byId.get(id); return a ? `${a.code} ${a.name}` : id; };

  /* ===== دليل الحسابات ===== */
  const [na, setNa] = useState({ code: '', name: '', type: 'expense' as AccountType });
  const CoA = (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-end bg-slate-50 p-3 rounded-xl border">
        <input value={na.code} onChange={e => setNa({ ...na, code: e.target.value })} placeholder="الرمز" className="w-24 px-2 py-1.5 border rounded-lg text-sm" />
        <input value={na.name} onChange={e => setNa({ ...na, name: e.target.value })} placeholder="اسم الحساب" className="flex-1 min-w-40 px-2 py-1.5 border rounded-lg text-sm" />
        <select value={na.type} onChange={e => setNa({ ...na, type: e.target.value as AccountType })} className="px-2 py-1.5 border rounded-lg text-sm">
          {(Object.keys(ACCOUNT_TYPE_LABEL) as AccountType[]).map(t => <option key={t} value={t}>{ACCOUNT_TYPE_LABEL[t]}</option>)}
        </select>
        <button onClick={() => { if (!na.name.trim()) return; save({ accounts: [...(acc.accounts || []), { id: 'ac_' + Date.now().toString(36), code: na.code || String(100 + (acc.accounts || []).length), name: na.name.trim(), type: na.type }] }); setNa({ code: '', name: '', type: na.type }); }}
          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-bold flex items-center gap-1"><Plus className="w-4 h-4" />إضافة حساب</button>
      </div>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden">
        <thead className="bg-slate-100 text-xs"><tr><th className="p-2">الرمز</th><th className="p-2">الحساب</th><th className="p-2">النوع</th><th className="p-2">الرصيد</th><th /></tr></thead>
        <tbody>{[...accounts].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })).map(a => (
          <tr key={a.id} className={`border-t ${a.isGroup ? 'bg-slate-50 font-black' : ''}`}>
            <td className="p-2">{a.code}</td><td className="p-2" style={{ paddingInlineStart: a.parentId ? 24 : 8 }}>{a.name}</td>
            <td className="p-2 text-xs text-slate-500">{ACCOUNT_TYPE_LABEL[a.type]}</td>
            <td className="p-2 font-bold">{a.isGroup ? '' : m(bal.get(a.id)?.balance || 0)}</td>
            <td className="p-2">{!a.system && !a.id.includes(':') && <button onClick={() => { if (confirm('حذف الحساب؟')) save({ accounts: (acc.accounts || []).filter((x: Account) => x.id !== a.id) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button>}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );

  /* ===== القيود ===== */
  const emptyLines = (): JournalLine[] => [{ accountId: 'cash', debit: 0, credit: 0 }, { accountId: 'cap', debit: 0, credit: 0 }];
  const [jd, setJd] = useState(today()); const [jdesc, setJdesc] = useState(''); const [jl, setJl] = useState<JournalLine[]>(emptyLines()); const [jerr, setJerr] = useState('');
  const [showAuto, setShowAuto] = useState(true);
  const jTot = { d: jl.reduce((a, l) => a + (Number(l.debit) || 0), 0), c: jl.reduce((a, l) => a + (Number(l.credit) || 0), 0) };
  const addJournal = () => {
    const lines = jl.filter(l => (Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0).map(l => ({ ...l, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 }));
    if (lines.length < 2) return setJerr('أدخل سطرين على الأقل.');
    if (Math.abs(jTot.d - jTot.c) > 0.0005) return setJerr('القيد غير متوازن: مجموع المدين يجب أن يساوي مجموع الدائن.');
    const seq = (acc.seq || 0) + 1;
    save({ seq, entries: [...manual, { id: uid(), date: jd, description: jdesc || 'قيد يدوي', kind: 'manual', number: 'ق-' + seq, lines, createdAt: new Date().toISOString() }] });
    setJl(emptyLines()); setJdesc(''); setJerr('');
  };
  const AccSel = ({ v, on }: { v: string; on: (x: string) => void }) => (
    <select value={v} onChange={e => on(e.target.value)} className="px-2 py-1.5 border rounded-lg text-sm min-w-0">{postable.map(a => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>);
  const Journal = (
    <div className="space-y-3">
      <div className="bg-slate-50 p-3 rounded-xl border space-y-2">
        <div className="font-bold text-sm">قيد يومية يدوي</div>
        <div className="flex gap-2 flex-wrap"><input type="date" value={jd} onChange={e => setJd(e.target.value)} className="px-2 py-1.5 border rounded-lg text-sm" />
          <input value={jdesc} onChange={e => setJdesc(e.target.value)} placeholder="البيان" className="flex-1 min-w-40 px-2 py-1.5 border rounded-lg text-sm" /></div>
        {jl.map((l, i) => (
          <div key={i} className="flex gap-2 items-center">
            <AccSel v={l.accountId} on={x => setJl(jl.map((y, k) => k === i ? { ...y, accountId: x } : y))} />
            <input type="number" min="0" value={l.debit || ''} placeholder="مدين" onChange={e => setJl(jl.map((y, k) => k === i ? { ...y, debit: Number(e.target.value), credit: 0 } : y))} className="w-28 px-2 py-1.5 border rounded-lg text-sm" />
            <input type="number" min="0" value={l.credit || ''} placeholder="دائن" onChange={e => setJl(jl.map((y, k) => k === i ? { ...y, credit: Number(e.target.value), debit: 0 } : y))} className="w-28 px-2 py-1.5 border rounded-lg text-sm" />
            {jl.length > 2 && <button onClick={() => setJl(jl.filter((_, k) => k !== i))} className="text-rose-600"><Trash2 className="w-4 h-4" /></button>}
          </div>))}
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={() => setJl([...jl, { accountId: 'cash', debit: 0, credit: 0 }])} className="text-xs font-bold text-emerald-700">+ سطر</button>
          <span className={`text-xs font-bold ${Math.abs(jTot.d - jTot.c) < 0.0005 ? 'text-emerald-700' : 'text-rose-600'}`}>مدين {m(jTot.d)} · دائن {m(jTot.c)}</span>
          <button onClick={addJournal} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-bold">حفظ القيد</button>
        </div>
        {jerr && <div className="text-sm text-rose-700">{jerr}</div>}
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showAuto} onChange={e => setShowAuto(e.target.checked)} /> إظهار القيود التلقائية ({auto.length})</label>
      <div className="space-y-2">
        {[...all].reverse().filter(e => (showAuto || e.kind !== 'auto') && (!from || e.date >= from) && (!to || e.date <= to)).slice(0, 300).map(e => (
          <div key={e.id} className="bg-white border rounded-xl p-3 text-sm">
            <div className="flex justify-between gap-2 mb-1"><span className="font-bold">{e.description}</span>
              <span className="text-xs text-slate-500 flex items-center gap-2">{e.number && <b>{e.number}</b>}{e.date}{e.kind === 'auto' ? <span className="px-1.5 rounded bg-sky-100 text-sky-700">تلقائي</span> : <button onClick={() => { if (confirm('حذف القيد؟')) save({ entries: manual.filter(x => x.id !== e.id) }); }} className="text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>}</span></div>
            {e.lines.map((l, i) => <div key={i} className="flex text-xs text-slate-700"><span className="flex-1">{l.credit > 0 ? '    ' : ''}{nameOf(l.accountId)}</span><span className="w-28">{l.debit ? m(l.debit) : ''}</span><span className="w-28">{l.credit ? m(l.credit) : ''}</span></div>)}
          </div>))}
      </div>
    </div>
  );

  /* ===== السندات ===== */
  const [vk, setVk] = useState<'receipt' | 'payment'>('receipt'); const [vd, setVd] = useState(today()); const [vacc, setVacc] = useState('inc:عام'); const [vbox, setVbox] = useState('cash'); const [vamt, setVamt] = useState(''); const [vdesc, setVdesc] = useState(''); const [vcur, setVcur] = useState(false);
  const vouchers = manual.filter(e => e.kind === 'receipt' || e.kind === 'payment');
  const [vPrint, setVPrint] = useState<VoucherData | null>(null);
  const printVoucher = (e: JournalEntry) => {
    const other = e.lines.find(l => l.accountId !== 'cash' && l.accountId !== 'bank')?.accountId || '';
    setVPrint({ title: e.kind === 'receipt' ? 'سند قبض' : 'سند صرف', number: e.number, date: e.date, partyLabel: e.kind === 'receipt' ? 'استلمنا من / عن حساب' : 'دفعنا إلى / عن حساب', party: nameOf(other), amount: entryTotals(e).d, notes: e.description });
  };
  const addVoucher = () => {
    let a = Number(vamt); if (!(a > 0)) return;
    const foreign = vcur && cur && cur.rate > 0; const orig = a; if (foreign) a = Math.round(a * cur!.rate * 1000) / 1000;
    const seq = (acc.seq || 0) + 1;
    const lines: JournalLine[] = vk === 'receipt' ? [{ accountId: vbox, debit: a, credit: 0 }, { accountId: vacc, debit: 0, credit: a }] : [{ accountId: vacc, debit: a, credit: 0 }, { accountId: vbox, debit: 0, credit: a }];
    save({ seq, entries: [...manual, { id: uid(), date: vd, description: (vdesc || (vk === 'receipt' ? 'سند قبض' : 'سند صرف')) + (foreign ? ` (${orig} ${cur!.symbol} × ${cur!.rate})` : ''), kind: vk, number: (vk === 'receipt' ? 'قب-' : 'صر-') + seq, lines, createdAt: new Date().toISOString() }] });
    setVamt(''); setVdesc('');
  };
  const Vouchers = (
    <div className="space-y-3">
      <div className="bg-slate-50 p-3 rounded-xl border grid sm:grid-cols-2 gap-2">
        <div className="flex gap-2 sm:col-span-2">{(['receipt', 'payment'] as const).map(k => <button key={k} onClick={() => { setVk(k); setVacc(k === 'receipt' ? 'inc:عام' : 'exp:عام'); }} className={`px-4 py-1.5 rounded-lg text-sm font-bold ${vk === k ? 'bg-emerald-600 text-white' : 'bg-white border'}`}>{k === 'receipt' ? 'سند قبض' : 'سند صرف'}</button>)}</div>
        <input type="date" value={vd} onChange={e => setVd(e.target.value)} className="px-2 py-1.5 border rounded-lg text-sm" />
        <div className="flex gap-1"><input type="number" min="0" value={vamt} onChange={e => setVamt(e.target.value)} placeholder="المبلغ" className="flex-1 min-w-0 px-2 py-1.5 border rounded-lg text-sm" />{cur && cur.rate > 0 && <select value={vcur ? 'f' : 'd'} onChange={e => setVcur(e.target.value === 'f')} className="px-2 border rounded-lg text-sm"><option value="d">دينار</option><option value="f">{cur.symbol}</option></select>}</div>
        <label className="text-xs">{vk === 'receipt' ? 'يُقبض في' : 'يُصرف من'}<select value={vbox} onChange={e => setVbox(e.target.value)} className="w-full px-2 py-1.5 border rounded-lg text-sm"><option value="cash">الصندوق</option><option value="bank">البنك</option></select></label>
        <label className="text-xs">{vk === 'receipt' ? 'من حساب (مصدر القبض)' : 'إلى حساب (وجهة الصرف)'}<select value={vacc} onChange={e => setVacc(e.target.value)} className="w-full px-2 py-1.5 border rounded-lg text-sm">{postable.filter(a => a.id !== vbox).map(a => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
        <input value={vdesc} onChange={e => setVdesc(e.target.value)} placeholder="البيان" className="sm:col-span-2 px-2 py-1.5 border rounded-lg text-sm" />
        <button onClick={addVoucher} className="sm:col-span-2 px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-sm">حفظ السند</button>
      </div>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">الرقم</th><th className="p-2">التاريخ</th><th className="p-2">البيان</th><th className="p-2">الحساب</th><th className="p-2">المبلغ</th><th /></tr></thead>
        <tbody>{[...vouchers].reverse().map(e => <tr key={e.id} className="border-t"><td className="p-2 font-bold">{e.number}</td><td className="p-2">{e.date}</td><td className="p-2">{e.description}</td>
          <td className="p-2 text-xs">{nameOf(e.lines.find(l => l.accountId !== 'cash' && l.accountId !== 'bank')?.accountId || '')}</td><td className="p-2 font-bold">{m(entryTotals(e).d)}</td>
          <td className="p-2 whitespace-nowrap"><button data-testid="print-voucher" title="طباعة السند (ربع ورقة A4)" onClick={() => printVoucher(e)} className="text-slate-600 ml-2"><Printer className="w-4 h-4" /></button><button onClick={() => { if (confirm('حذف السند؟')) save({ entries: manual.filter(x => x.id !== e.id) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></td></tr>)}
          {!vouchers.length && <tr><td colSpan={6} className="p-6 text-center text-slate-400">لا توجد سندات</td></tr>}</tbody></table>
      {vPrint && <VoucherPrint data={vPrint} onClose={() => setVPrint(null)} />}
    </div>
  );

  /* ===== كشف الحساب ===== */
  const ledgerRows = useMemo(() => {
    const a = byId.get(ledgerAcc); if (!a) return [];
    let run = 0; const sign = isDebitNature(a.type) ? 1 : -1;
    return all.filter(e => (!from || e.date >= from) && (!to || e.date <= to)).flatMap(e => e.lines.filter(l => l.accountId === ledgerAcc).map(l => { run += sign * (l.debit - l.credit); return { e, l, run }; }));
  }, [all, ledgerAcc, from, to, byId]);
  const Ledger = (
    <div className="space-y-3">
      <select value={ledgerAcc} onChange={e => setLedgerAcc(e.target.value)} className="px-2 py-1.5 border rounded-lg text-sm">{postable.map(a => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">التاريخ</th><th className="p-2">البيان</th><th className="p-2">مدين</th><th className="p-2">دائن</th><th className="p-2">الرصيد</th></tr></thead>
        <tbody>{ledgerRows.map((r, i) => <tr key={i} className="border-t"><td className="p-2 whitespace-nowrap">{r.e.date}</td><td className="p-2">{r.e.description}</td><td className="p-2">{r.l.debit ? m(r.l.debit) : ''}</td><td className="p-2">{r.l.credit ? m(r.l.credit) : ''}</td><td className="p-2 font-bold">{m(r.run)}</td></tr>)}
          {!ledgerRows.length && <tr><td colSpan={5} className="p-6 text-center text-slate-400">لا حركات</td></tr>}</tbody></table>
    </div>
  );

  /* ===== ميزان المراجعة ===== */
  const trialRows = postable.map(a => ({ a, b: bal.get(a.id)! })).filter(x => x.b && (x.b.debit || x.b.credit));
  const net = (x: { a: Account; b: any }) => x.b.debit - x.b.credit;
  const tD = trialRows.reduce((s, x) => s + Math.max(0, net(x)), 0), tC = trialRows.reduce((s, x) => s + Math.max(0, -net(x)), 0);
  const Trial = (
    <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">الحساب</th><th className="p-2">حركة مدينة</th><th className="p-2">حركة دائنة</th><th className="p-2">رصيد مدين</th><th className="p-2">رصيد دائن</th></tr></thead>
      <tbody>{trialRows.map(x => <tr key={x.a.id} className="border-t"><td className="p-2">{x.a.code} {x.a.name}</td><td className="p-2">{m(x.b.debit)}</td><td className="p-2">{m(x.b.credit)}</td><td className="p-2 font-bold">{net(x) > 0 ? m(net(x)) : ''}</td><td className="p-2 font-bold">{net(x) < 0 ? m(-net(x)) : ''}</td></tr>)}</tbody>
      <tfoot className="bg-slate-50 font-black"><tr><td className="p-2" colSpan={3}>الإجمالي {Math.abs(tD - tC) < 0.01 ? '✓ متوازن' : '⚠ غير متوازن'}</td><td className="p-2">{m(tD)}</td><td className="p-2">{m(tC)}</td></tr></tfoot></table>
  );

  /* ===== القوائم المالية ===== */
  const sumType = (t: AccountType, p?: (a: Account) => boolean) => postable.filter(a => a.type === t && (!p || p(a))).reduce((s, a) => s + (bal.get(a.id)?.balance || 0), 0);
  const rev = sumType("revenue");
  const expAll = sumType('expense'), cogs = bal.get('cogs')?.balance || 0;
  const profit = rev - expAll;
  const physical = (products || []).reduce((s: number, p: any) => s + (Number(p.costPrice) || 0) * (Number(p.stock ?? p.quantity) || 0), 0);
  const Row = ({ l, v, b }: { l: string; v: number; b?: boolean }) => <div className={`flex justify-between py-1 ${b ? 'font-black border-t mt-1 pt-2' : ''}`}><span>{l}</span><span>{m(v)}</span></div>;
  const Statements = (
    <div className="grid md:grid-cols-2 gap-4" id="acc-statements">
      <div className="bg-white border rounded-xl p-4 text-sm"><h3 className="font-black mb-2">قائمة الدخل</h3>
        {postable.filter(a => a.type === 'revenue').map(a => <Row key={a.id} l={a.name + (a.id === 'salesret' ? ' (خصم)' : '')} v={a.id === 'salesret' ? (bal.get(a.id)?.balance ? -bal.get(a.id)!.balance : 0) : bal.get(a.id)?.balance || 0} />)}
        <Row l="صافي الإيرادات" v={rev} b />
        {postable.filter(a => a.type === 'expense').map(a => <Row key={a.id} l={a.name} v={bal.get(a.id)?.balance || 0} />)}
        <Row l="إجمالي المصروفات" v={expAll} b />
        <Row l="مجمل الربح (بعد تكلفة البضاعة)" v={rev - cogs} />
        <Row l={profit >= 0 ? 'صافي الربح' : 'صافي الخسارة'} v={profit} b /></div>
      <div className="bg-white border rounded-xl p-4 text-sm"><h3 className="font-black mb-2">المركز المالي (الميزانية العمومية)</h3>
        <div className="font-bold text-emerald-700">الأصول</div>{postable.filter(a => a.type === 'asset').map(a => <Row key={a.id} l={a.name} v={bal.get(a.id)?.balance || 0} />)}
        <Row l="إجمالي الأصول" v={sumType('asset')} b />
        <div className="font-bold text-rose-700 mt-2">الخصوم</div>{postable.filter(a => a.type === 'liability').map(a => <Row key={a.id} l={a.name} v={bal.get(a.id)?.balance || 0} />)}
        <Row l="إجمالي الخصوم" v={sumType('liability')} b />
        <div className="font-bold text-indigo-700 mt-2">حقوق الملكية</div>{postable.filter(a => a.type === 'equity').map(a => <Row key={a.id} l={a.name} v={bal.get(a.id)?.balance || 0} />)}
        <Row l="أرباح الفترة" v={profit} />
        <Row l="إجمالي حقوق الملكية" v={sumType('equity') + profit} b />
        <Row l="الخصوم + حقوق الملكية" v={sumType('liability') + sumType('equity') + profit} b />
        {acc.autoOpeningStock === false && Math.abs(physical - (bal.get('inv')?.balance || 0)) > 1 && <p className="mt-3 text-xs bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-800">قيمة المخزون الفعلية بسعر التكلفة {m(physical)} تختلف عن رصيده في الدفاتر {m(bal.get('inv')?.balance || 0)} (بضاعة أول المدة لم تُسجَّل). سجّل قيد افتتاحي: من ح/المخزون إلى ح/أرصدة افتتاحية للفرق.</p>}
      </div>
    </div>
  );


  /* ===== الرواتب ===== */
  const emps = (acc.employees || []) as any[]; const runs = (acc.payrolls || []) as any[];
  const [ne, setNe] = useState({ name: '', salary: '' });
  const [pm, setPm] = useState(today().slice(0, 7)); const [adj, setAdj] = useState<Record<string, { bonus: string; ded: string }>>({}); const [paidNow, setPaidNow] = useState(true);
  const draft = emps.filter(e => e.active !== false).map(e => { const a = adj[e.id] || { bonus: '', ded: '' }; const bonus = Number(a.bonus) || 0, deduction = Number(a.ded) || 0; return { empId: e.id, name: e.name, base: Number(e.salary) || 0, bonus, deduction, net: Math.max(0, (Number(e.salary) || 0) + bonus - deduction) }; });
  const draftNet = draft.reduce((x, l) => x + l.net, 0);
  const Payroll = (
    <div className="space-y-4">
      <div className="bg-slate-50 p-3 rounded-xl border flex flex-wrap gap-2 items-end">
        <input value={ne.name} onChange={e => setNe({ ...ne, name: e.target.value })} placeholder="اسم الموظف" className="flex-1 min-w-40 px-2 py-1.5 border rounded-lg text-sm" />
        <input type="number" value={ne.salary} onChange={e => setNe({ ...ne, salary: e.target.value })} placeholder="الراتب الشهري" className="w-36 px-2 py-1.5 border rounded-lg text-sm" />
        <button onClick={() => { if (!ne.name.trim()) return; save({ employees: [...emps, { id: 'emp_' + Date.now().toString(36), name: ne.name.trim(), salary: Number(ne.salary) || 0, active: true }] }); setNe({ name: '', salary: '' }); }} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-bold">إضافة موظف</button>
      </div>
      {emps.length > 0 && <div className="bg-white border rounded-xl p-3 space-y-2">
        <div className="flex items-center gap-2 flex-wrap"><b className="text-sm">صرف رواتب شهر</b><input type="month" value={pm} onChange={e => setPm(e.target.value)} className="px-2 py-1 border rounded-lg text-sm" />
          <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={paidNow} onChange={e => setPaidNow(e.target.checked)} />تُدفع الآن من الصندوق</label></div>
        <table className="w-full text-sm text-right"><thead className="text-xs bg-slate-100"><tr><th className="p-2">الموظف</th><th className="p-2">الراتب</th><th className="p-2">مكافأة</th><th className="p-2">خصم/سلفة</th><th className="p-2">الصافي</th><th /></tr></thead>
          <tbody>{draft.map(l => <tr key={l.empId} className="border-t"><td className="p-2">{l.name}</td><td className="p-2">{m(l.base)}</td>
            <td className="p-2"><input type="number" value={adj[l.empId]?.bonus || ''} onChange={e => setAdj({ ...adj, [l.empId]: { bonus: e.target.value, ded: adj[l.empId]?.ded || '' } })} className="w-24 px-1 py-1 border rounded" /></td>
            <td className="p-2"><input type="number" value={adj[l.empId]?.ded || ''} onChange={e => setAdj({ ...adj, [l.empId]: { ded: e.target.value, bonus: adj[l.empId]?.bonus || '' } })} className="w-24 px-1 py-1 border rounded" /></td>
            <td className="p-2 font-bold">{m(l.net)}</td>
            <td className="p-2"><button onClick={() => { if (confirm('حذف الموظف؟')) save({ employees: emps.filter(e => e.id !== l.empId) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></td></tr>)}</tbody></table>
        <div className="flex items-center justify-between"><b>إجمالي الصافي: {m(draftNet)}</b>
          <button onClick={() => { if (runs.some(r => r.month === pm) && !confirm('تم صرف رواتب هذا الشهر سابقاً. متابعة؟')) return; save({ payrolls: [...runs, { id: 'pr_' + Date.now().toString(36), month: pm, date: today(), lines: draft, net: draftNet, paid: paidNow ? draftNet : 0 }] }); setAdj({}); }} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-sm">تسجيل رواتب الشهر</button></div>
      </div>}
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">الشهر</th><th className="p-2">الصافي</th><th className="p-2">المدفوع</th><th className="p-2">المتبقي</th><th /></tr></thead>
        <tbody>{[...runs].reverse().map(r => { const paid = (Number(r.paid) || 0) + (r.later || []).reduce((x: number, y: any) => x + y.amount, 0); const rest = r.net - paid; return (
          <tr key={r.id} className="border-t"><td className="p-2 font-bold">{r.month}</td><td className="p-2">{m(r.net)}</td><td className="p-2">{m(paid)}</td><td className="p-2 text-rose-700 font-bold">{rest > 0 ? m(rest) : '—'}</td>
            <td className="p-2 flex gap-2">{rest > 0 && <button onClick={() => { const v = Number(prompt('مبلغ التسديد', String(rest))); if (v > 0 && v <= rest + 0.001) save({ payrolls: runs.map(x => x.id === r.id ? { ...x, later: [...(x.later || []), { date: today(), amount: v }] } : x) }); }} className="text-xs font-bold text-emerald-700">تسديد</button>}
              <button onClick={() => { if (confirm('حذف سجل الرواتب؟')) save({ payrolls: runs.filter(x => x.id !== r.id) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></td></tr>); })}
          {!runs.length && <tr><td colSpan={5} className="p-6 text-center text-slate-400">لا توجد رواتب مسجلة</td></tr>}</tbody></table>
    </div>
  );

  /* ===== الأقساط ===== */
  const plans = (acc.plans || []) as any[];
  const [pc, setPc] = useState(''); const [ptotal, setPtotal] = useState(''); const [pcount, setPcount] = useState('6'); const [pstart, setPstart] = useState(today()); const [pdays, setPdays] = useState('30');
  const custSel = (customers || []).find((c: any) => c.id === pc);
  const addPlan = () => {
    const total = Number(ptotal) || Number(custSel?.totalDebt) || 0, n = Math.max(1, Math.floor(Number(pcount) || 0)); if (!custSel || !(total > 0)) return;
    const each = Math.floor((total / n) * 1000) / 1000; const items = Array.from({ length: n }, (_, i) => { const d = new Date(pstart); d.setDate(d.getDate() + i * (Number(pdays) || 30)); return { n: i + 1, due: d.toISOString().slice(0, 10), amount: i === n - 1 ? Math.round((total - each * (n - 1)) * 1000) / 1000 : each }; });
    save({ plans: [...plans, { id: 'pl_' + Date.now().toString(36), customerId: custSel.id, customerName: custSel.name, total, count: n, startDate: pstart, everyDays: Number(pdays) || 30, items, createdAt: new Date().toISOString() }] }); setPtotal('');
  };
  const [instPick, setInstPick] = useState<{ pl: any; it: any } | null>(null);
  const [instEmp, setInstEmp] = useState('');
  const empMode = usePaymentEmployeeMode();
  const payInst = (pl: any, it: any) => { setInstEmp(''); setInstPick({ pl, it }); };
  const doPayInst = () => {
    if (!instPick) return;
    const { pl, it } = instPick;
    if (!employeeOk(empMode, instEmp)) return;
    recordPayment(pl.customerId, it.amount, `قسط ${it.n}/${pl.count}`, { employee: instEmp });
    setInstPick(null);
    save({ plans: plans.map(x => x.id === pl.id ? { ...x, items: x.items.map((y: any) => y.n === it.n ? { ...y, paidAt: today() } : y) } : x) });
  };
  const Installments = (
    <div className="space-y-4">
      {instPick && (
        <div className="fixed inset-0 z-[95] bg-slate-900/60 flex items-center justify-center p-4" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) setInstPick(null); }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3" data-testid="inst-pay-modal">
            <h3 className="font-black text-sm text-slate-800">استلام القسط {instPick.it.n} من {instPick.pl.customerName}</h3>
            <p className="text-xs text-slate-600">المبلغ {m(instPick.it.amount)} — سيُخصم من دينه.</p>
            <PaymentEmployeeField value={instEmp} onChange={setInstEmp} />
            <div className="flex gap-2"><button onClick={() => setInstPick(null)} className="flex-1 py-2 text-xs font-bold bg-slate-100 rounded-lg">إلغاء</button><button disabled={!employeeOk(empMode, instEmp)} onClick={doPayInst} className="flex-1 py-2 text-xs font-bold bg-emerald-600 text-white rounded-lg disabled:opacity-50">تأكيد الاستلام</button></div>
          </div>
        </div>
      )}
      <div className="bg-slate-50 p-3 rounded-xl border grid sm:grid-cols-3 gap-2 items-end">
        <label className="text-xs sm:col-span-3">الزبون<SearchSelect value={pc} onChange={(v) => { setPc(v); const c = (customers || []).find((x: any) => x.id === v); setPtotal(c?.totalDebt ? String(c.totalDebt) : ''); }} emptyLabel="— اختر زبوناً مديناً —" options={(customers || []).filter((c: any) => (c.totalDebt || 0) > 0).map((c: any) => ({ value: c.id, label: c.name, hint: fm0(c.totalDebt) }))} className="w-full px-2 py-1.5 border rounded-lg text-sm" /></label>
        <label className="text-xs">المبلغ المقسَّط<input type="number" value={ptotal} onChange={e => setPtotal(e.target.value)} className="w-full px-2 py-1.5 border rounded-lg text-sm" /></label>
        <label className="text-xs">عدد الأقساط<input type="number" min="1" value={pcount} onChange={e => setPcount(e.target.value)} className="w-full px-2 py-1.5 border rounded-lg text-sm" /></label>
        <label className="text-xs">كل (يوم)<input type="number" min="1" value={pdays} onChange={e => setPdays(e.target.value)} className="w-full px-2 py-1.5 border rounded-lg text-sm" /></label>
        <label className="text-xs">أول استحقاق<input type="date" value={pstart} onChange={e => setPstart(e.target.value)} className="w-full px-2 py-1.5 border rounded-lg text-sm" /></label>
        <button onClick={addPlan} className="sm:col-span-2 px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-sm">إنشاء خطة أقساط</button>
      </div>
      {plans.map(pl => { const paid = pl.items.filter((i: any) => i.paidAt).reduce((x: number, i: any) => x + i.amount, 0); return (
        <div key={pl.id} className="bg-white border rounded-xl p-3 text-sm">
          <div className="flex justify-between mb-2"><b>{pl.customerName} — {m(pl.total)} على {pl.count} قسط</b><span className="flex gap-3 items-center text-xs">المسدد {m(paid)}<button onClick={() => { if (confirm('حذف الخطة؟ (المبالغ المستلمة تبقى في سجل السداد)')) save({ plans: plans.filter(x => x.id !== pl.id) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></span></div>
          <div className="flex flex-wrap gap-2">{pl.items.map((it: any) => { const late = !it.paidAt && it.due < today(); return (
            <button key={it.n} disabled={!!it.paidAt} onClick={() => payInst(pl, it)} className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold text-right ${it.paidAt ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : late ? 'bg-rose-50 border-rose-300 text-rose-700' : 'bg-slate-50 border-slate-200'}`}>
              <div>قسط {it.n} · {m(it.amount)}</div><div className="font-normal">{it.paidAt ? '✓ مسدد ' + it.paidAt : (late ? 'متأخر · ' : '') + it.due}</div></button>); })}</div>
        </div>); })}
      {!plans.length && <p className="text-center text-slate-400 text-sm p-6">لا توجد خطط أقساط</p>}
    </div>
  );

  /* ===== العملات ===== */
  const [cc, setCc] = useState({ code: cur?.code || 'USD', symbol: cur?.symbol || '$', rate: String(cur?.rate || 1500) });
  const Currency = (
    <div className="space-y-3 max-w-md">
      <p className="text-sm text-slate-600">عملة البرنامج الأساسية هي الدينار. أضف عملة ثانية بسعر صرف (كم ديناراً يساوي 1 منها). تُستعمل في السندات، ويمكن عرض التقارير والقوائم المالية بها.</p>
      <div className="bg-slate-50 p-3 rounded-xl border grid grid-cols-3 gap-2">
        <input value={cc.code} onChange={e => setCc({ ...cc, code: e.target.value })} placeholder="الرمز USD" className="px-2 py-1.5 border rounded-lg text-sm" />
        <input value={cc.symbol} onChange={e => setCc({ ...cc, symbol: e.target.value })} placeholder="العلامة $" className="px-2 py-1.5 border rounded-lg text-sm" />
        <input type="number" value={cc.rate} onChange={e => setCc({ ...cc, rate: e.target.value })} placeholder="سعر الصرف" className="px-2 py-1.5 border rounded-lg text-sm" />
        <button onClick={() => { if (Number(cc.rate) > 0) save({ currency: { code: cc.code.trim() || 'USD', symbol: cc.symbol.trim() || '$', rate: Number(cc.rate) } }); }} className="col-span-2 px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-sm">حفظ</button>
        {cur && <button onClick={() => { save({ currency: undefined }); setDispCur(false); }} className="px-3 py-2 rounded-lg border text-rose-700 text-sm">حذف</button>}
      </div>
      {cur && <p className="text-sm">1 {cur.symbol} = {fm0(cur.rate)} · صافي الربح الحالي بهذه العملة: <b>{(profit / cur.rate).toLocaleString(undefined, { maximumFractionDigits: 2 })} {cur.symbol}</b></p>}
    </div>
  );

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="font-black text-lg flex items-center gap-2"><BookOpen className="w-5 h-5 text-emerald-600" />المحاسبة</h2>
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <label className="flex items-center gap-1">من <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="px-2 py-1 border rounded-lg" /></label>
          <label className="flex items-center gap-1">إلى <input type="date" value={to} onChange={e => setTo(e.target.value)} className="px-2 py-1 border rounded-lg" /></label>
          {cur && <label className="flex items-center gap-1"><input type="checkbox" checked={dispCur} onChange={e => setDispCur(e.target.checked)} />العرض بـ {cur.symbol}</label>}
          <label className="flex items-center gap-1" title="يجعل رصيد المخزون مطابقاً للمخزن"><input type="checkbox" checked={acc.autoOpeningStock !== false} onChange={e => save({ autoOpeningStock: e.target.checked })} />بضاعة أول المدة تلقائياً</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={acc.autoPost !== false} onChange={e => save({ autoPost: e.target.checked })} />الترحيل التلقائي</label>
          <button onClick={() => window.print()} className="px-2 py-1 border rounded-lg flex items-center gap-1"><Printer className="w-3.5 h-3.5" />طباعة</button>
        </div>
      </div>
      {(() => {
        const saved: Tab[] = Array.isArray(acc.tabOrder) ? acc.tabOrder : [];
        const hidden: Tab[] = Array.isArray(acc.tabHidden) ? acc.tabHidden : [];
        const ordered = [...saved.map(id => TABS.find(t => t.id === id)).filter(Boolean) as typeof TABS, ...TABS.filter(t => !saved.includes(t.id))];
        const visible = ordered.filter(t => !hidden.includes(t.id));
        const shown = editTabs ? ordered : visible;
        const ids = ordered.map(t => t.id);
        const move = (id: Tab, dir: -1 | 1) => { const i = ids.indexOf(id), j = i + dir; if (j < 0 || j >= ids.length) return; const n = [...ids]; [n[i], n[j]] = [n[j], n[i]]; save({ tabOrder: n }); };
        const dropOn = (target: Tab) => { if (!dragId || dragId === target) return; const n = ids.filter(x => x !== dragId); n.splice(n.indexOf(target), 0, dragId); save({ tabOrder: n }); setDragId(null); };
        const toggleHide = (id: Tab) => { const h = hidden.includes(id) ? hidden.filter(x => x !== id) : [...hidden, id]; if (h.length >= TABS.length) return; save({ tabHidden: h }); if (!hidden.includes(id) && tab === id) { const nx = ordered.find(t => t.id !== id && !hidden.includes(t.id)); if (nx) setTab(nx.id); } };
        return (
          <div className="no-print space-y-1.5" data-testid="acc-tabs">
            <div className="flex gap-1.5 flex-wrap items-center">
              {shown.map(t => {
                const off = hidden.includes(t.id);
                if (!editTabs) return <button key={t.id} onClick={() => setTab(t.id)} className={`px-3 py-1.5 rounded-lg text-sm font-bold ${tab === t.id ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{t.label}</button>;
                return (
                  <div key={t.id} data-testid={`acc-edit-${t.id}`} draggable onDragStart={() => setDragId(t.id)} onDragOver={e => e.preventDefault()} onDrop={() => dropOn(t.id)}
                    className={`flex items-center gap-0.5 pr-1 pl-0.5 py-1 rounded-lg border text-sm font-bold ${off ? 'bg-slate-50 text-slate-400 border-dashed border-slate-300' : 'bg-white text-slate-800 border-emerald-300'}`}>
                    <Move className="w-3.5 h-3.5 text-slate-400 cursor-grab" />
                    <button type="button" title="تحريك لليمين" onClick={() => move(t.id, -1)} className="p-0.5 hover:bg-slate-100 rounded"><ChevronRight className="w-3.5 h-3.5" /></button>
                    <span className={off ? 'line-through' : ''}>{t.label}</span>
                    <button type="button" title="تحريك لليسار" onClick={() => move(t.id, 1)} className="p-0.5 hover:bg-slate-100 rounded"><ChevronLeft className="w-3.5 h-3.5" /></button>
                    <button type="button" data-testid={`acc-vis-${t.id}`} title={off ? 'إظهار' : 'إخفاء'} onClick={() => toggleHide(t.id)} className="p-0.5 hover:bg-slate-100 rounded">{off ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-emerald-600" />}</button>
                  </div>
                );
              })}
              <button type="button" data-testid="acc-edit-toggle" onClick={() => setEditTabs(v => !v)} title="تعديل التبويبات: إخفاء/إظهار وإعادة ترتيب" className={`px-2.5 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 ${editTabs ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}><Pencil className="w-3.5 h-3.5" />{editTabs ? 'تم' : ''}</button>
            </div>
            {editTabs && <div className="text-[11px] text-slate-500">اضغط 👁 لإخفاء التبويب أو إظهاره، واستخدم الأسهم (أو اسحب ✥) لإعادة الترتيب. يُحفظ لكل متجر.</div>}
          </div>
        );
      })()}
      {tab === 'coa' && CoA}{tab === 'journal' && Journal}{tab === 'vouchers' && Vouchers}{tab === 'ledger' && Ledger}{tab === 'trial' && Trial}{tab === 'statements' && Statements}{tab === 'payroll' && Payroll}{tab === 'installments' && Installments}{tab === 'currency' && Currency}{tab === 'checks' && <ChecksTab acc={acc} save={save} m={m} today={today} />}{tab === 'assets' && <AssetsTab acc={acc} save={save} m={m} today={today} />}{tab === 'orders' && <OrdersTab acc={acc} save={save} m={m} today={today} />}{tab === 'attendance' && <AttendanceTab acc={acc} save={save} m={m} today={today} />}{tab === 'varcost' && <VarCostTab acc={acc} save={save} m={m} today={today} settings={settings} />}{tab === 'link' && <LinkTab acc={acc} save={save} m={m} today={today} autoCount={autoCount} />}{tab === 'centers' && <CentersTab acc={acc} save={save} m={m} today={today} all={all} expenseCats={expCats} />}
    </div>
  );
};

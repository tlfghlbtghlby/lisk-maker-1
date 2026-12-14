import type { Account, AccountType, JournalEntry, JournalLine } from '../types';

/** دليل الحسابات الافتراضي */
export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'a1', code: '1', name: 'الأصول', type: 'asset', isGroup: true, system: true },
  { id: 'cash', code: '1101', name: 'الصندوق', type: 'asset', parentId: 'a1', system: true },
  { id: 'bank', code: '1102', name: 'البنوك والدفع الإلكتروني', type: 'asset', parentId: 'a1', system: true },
  { id: 'ar', code: '1201', name: 'ذمم الزبائن (المدينون)', type: 'asset', parentId: 'a1', system: true },
  { id: 'inv', code: '1301', name: 'المخزون', type: 'asset', parentId: 'a1', system: true },
  { id: 'supdep', code: '1203', name: 'دفعات مقدمة للموردين', type: 'asset', parentId: 'a1', system: true },
  { id: 'chk_in', code: '1202', name: 'أوراق القبض (شيكات واردة)', type: 'asset', parentId: 'a1', system: true },
  { id: 'fa', code: '1401', name: 'الأصول الثابتة', type: 'asset', parentId: 'a1', system: true },
  { id: 'accdep', code: '1402', name: 'مجمع الإهلاك', type: 'asset', parentId: 'a1', system: true },
  { id: 'a2', code: '2', name: 'الخصوم', type: 'liability', isGroup: true, system: true },
  { id: 'ap', code: '2101', name: 'ذمم الموردين (الدائنون)', type: 'liability', parentId: 'a2', system: true },
  { id: 'chk_out', code: '2102', name: 'أوراق الدفع (شيكات صادرة)', type: 'liability', parentId: 'a2', system: true },
  { id: 'custdep', code: '2103', name: 'عربونات الزبائن (دفعات مقدمة)', type: 'liability', parentId: 'a2', system: true },
  { id: 'sal', code: '2201', name: 'رواتب مستحقة', type: 'liability', parentId: 'a2', system: true },
  { id: 'a3', code: '3', name: 'حقوق الملكية', type: 'equity', isGroup: true, system: true },
  { id: 'cap', code: '3101', name: 'رأس المال', type: 'equity', parentId: 'a3', system: true },
  { id: 'open', code: '3201', name: 'أرصدة افتتاحية وتسويات', type: 'equity', parentId: 'a3', system: true },
  { id: 'draw', code: '3301', name: 'مسحوبات المالك', type: 'equity', parentId: 'a3', system: true },
  { id: 'a4', code: '4', name: 'الإيرادات', type: 'revenue', isGroup: true, system: true },
  { id: 'sales', code: '4101', name: 'المبيعات', type: 'revenue', parentId: 'a4', system: true },
  { id: 'salesret', code: '4102', name: 'مردودات المبيعات', type: 'revenue', parentId: 'a4', system: true },
  { id: 'inc', code: '4201', name: 'إيرادات أخرى', type: 'revenue', parentId: 'a4', system: true },
  { id: 'a5', code: '5', name: 'المصروفات', type: 'expense', isGroup: true, system: true },
  { id: 'cogs', code: '5101', name: 'تكلفة البضاعة المباعة', type: 'expense', parentId: 'a5', system: true },
  { id: 'exp', code: '5201', name: 'مصروفات عامة', type: 'expense', parentId: 'a5', system: true },
  { id: 'depr', code: '5401', name: 'مصروف الإهلاك', type: 'expense', parentId: 'a5', system: true },
  { id: 'stkdiff', code: '5301', name: 'فروقات الجرد', type: 'expense', parentId: 'a5', system: true },
];

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = { asset: 'أصول', liability: 'خصوم', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات' };
const r3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;
const day = (v: any) => String(v || '').slice(0, 10);

/** مجموعات الربط التلقائي (للتحكم بما يُرحَّل إلى القيود) */
export const SOURCE_GROUPS: { id: string; label: string; sources: string[] }[] = [
  { id: 'sales', label: 'فواتير البيع ومرتجعاتها وتكلفتها', sources: ['sale', 'cogs', 'ret', 'retcost', 'loose', 'loosecost'] },
  { id: 'debts', label: 'سداد ديون الزبائن والديون المضافة', sources: ['pay', 'cdebt', 'openar'] },
  { id: 'purchases', label: 'مشتريات الموردين وتسديداتهم', sources: ['sopen', 'purch', 'spay', 'sret'] },
  { id: 'expenses', label: 'المصروفات والإيرادات الأخرى', sources: ['exp', 'inc'] },
  { id: 'payroll', label: 'الرواتب', sources: ['payroll', 'payrolllater'] },
  { id: 'other', label: 'الشيكات والأصول والطلبيات', sources: ['check', 'checkclr', 'checkbad', 'asset', 'depr', 'order', 'orderdone', 'ordercancel'] },
];

export interface AccountingInput {
  invoices: any[]; payments: any[]; customerDebts: any[]; settings: any; products: any[]; customers?: any[];
}

/** يحوّل بيانات البرنامج الحالية إلى قيود يومية (لا تُخزَّن؛ تُحسب دائماً من الأصل فتبقى متطابقة) */
export function deriveAutoEntries(inp: AccountingInput): JournalEntry[] {
  const out: JournalEntry[] = [];
  const st = inp.settings || {};
  const catAcc = (c: string) => 'exp:' + (c || 'عام');
  let n = 0;
  const push = (date: string, description: string, source: string, ref: string, lines: JournalLine[]) => {
    const ls = lines.filter(l => (l.debit || 0) > 0 || (l.credit || 0) > 0).map(l => ({ ...l, debit: r3(l.debit), credit: r3(l.credit) }));
    if (ls.length < 2) return;
    out.push({ id: `auto:${source}:${ref}:${n++}`, date: day(date), description, kind: 'auto', source, ref, lines: ls });
  };

  for (const i of inp.invoices || []) {
    const total = Number(i.total) || 0;
    const paid = Math.min(Number(i.paidAmount) || 0, total);
    const credit = i.debtApplied === false ? 0 : Math.max(0, total - paid);
    const payAcc = i.paymentMethod ? 'bank' : 'cash';
    const returned = Number(i.totalReturnedAmount) || 0;
    push(i.date || i.createdAt, `قائمة بيع ${i.invoiceNumber} — ${i.customerName || 'نقدي'}`, 'sale', String(i.id), [
      { accountId: payAcc, debit: paid, credit: 0 }, { accountId: 'ar', debit: credit, credit: 0 },
      { accountId: 'sales', debit: 0, credit: paid + credit },
    ]);
    push(i.date || i.createdAt, `تكلفة قائمة ${i.invoiceNumber}`, 'cogs', String(i.id), [
      { accountId: 'cogs', debit: Number(i.totalCost) || 0, credit: 0 }, { accountId: 'inv', debit: 0, credit: Number(i.totalCost) || 0 },
    ]);
    const rets = (i.returnedItems || []) as any[];
    if (rets.length) {
      for (const r of rets) {
        const amt = Number(r.refundAmount) || 0, cost = (Number(r.costPrice) || 0) * (Number(r.quantity) || 0);
        push(r.returnedAt || i.date, `إرجاع من قائمة ${i.invoiceNumber}: ${r.productName}`, 'ret', `${i.id}:${r.id}`, [
          { accountId: 'salesret', debit: amt, credit: 0 },
          { accountId: i.customerId && i.debtApplied !== false ? 'ar' : payAcc, debit: 0, credit: amt },
        ]);
        push(r.returnedAt || i.date, `استرجاع تكلفة ${r.productName}`, 'retcost', `${i.id}:${r.id}`, [
          { accountId: 'inv', debit: cost, credit: 0 }, { accountId: 'cogs', debit: 0, credit: cost },
        ]);
      }
    } else if (returned > 0) {
      push(i.updatedAt || i.date, `إرجاع من قائمة ${i.invoiceNumber}`, 'ret', String(i.id), [
        { accountId: 'salesret', debit: returned, credit: 0 }, { accountId: i.customerId ? 'ar' : payAcc, debit: 0, credit: returned },
      ]);
    }
  }

  for (const p of inp.payments || []) {
    if (p.voided) continue;
    push(p.date, `سداد دين: ${p.customerName} (${p.receiptNumber || ''})`, 'pay', String(p.id), [
      { accountId: 'cash', debit: Number(p.amount) || 0, credit: 0 }, { accountId: 'ar', debit: 0, credit: Number(p.amount) || 0 },
    ]);
  }
  for (const d of inp.customerDebts || []) {
    push(d.date, `دين مضاف على ${d.customerName}`, 'cdebt', String(d.id), [
      { accountId: 'ar', debit: Number(d.amount) || 0, credit: 0 }, { accountId: 'open', debit: 0, credit: Number(d.amount) || 0 },
    ]);
  }
  for (const l of (st.looseReturns || []) as any[]) {
    const cost = (l.lines || []).reduce((a: number, x: any) => a + (Number((inp.products || []).find((p: any) => p.id === x.productId)?.costPrice) || 0) * (Number(x.quantity) || 0), 0);
    push(l.date, `مرتجع بدون قائمة ${l.receiptNumber}${l.customerName ? ' — ' + l.customerName : ''}`, 'loose', String(l.id), [
      { accountId: 'salesret', debit: Number(l.total) || 0, credit: 0 },
      { accountId: 'ar', debit: 0, credit: Number(l.debtReduction) || 0 }, { accountId: 'cash', debit: 0, credit: Number(l.cashRefund) || 0 },
    ]);
    push(l.date, `استرجاع تكلفة مرتجع ${l.receiptNumber}`, 'loosecost', String(l.id), [
      { accountId: 'inv', debit: cost, credit: 0 }, { accountId: 'cogs', debit: 0, credit: cost },
    ]);
  }
  for (const s of (st.suppliers || []) as any[]) {
    if ((Number(s.openingDebt) || 0) > 0) push(s.createdAt, `دين سابق للمورد ${s.company}`, 'sopen', String(s.id), [
      { accountId: 'open', debit: Number(s.openingDebt), credit: 0 }, { accountId: 'ap', debit: 0, credit: Number(s.openingDebt) },
    ]);
  }
  const supName = (id: string) => ((st.suppliers || []) as any[]).find(s => s.id === id)?.company || '';
  for (const t of (st.supplierTxns || []) as any[]) {
    const total = Number(t.total) || 0;
    if (t.type === 'purchase') {
      const paid = Math.min(Number(t.paid) || 0, total);
      push(t.date, `مشتريات من ${supName(t.supplierId)} ${t.invoiceNo || ''}`, 'purch', String(t.id), [
        { accountId: 'inv', debit: total, credit: 0 }, { accountId: 'cash', debit: 0, credit: paid }, { accountId: 'ap', debit: 0, credit: total - paid },
      ]);
    } else if (t.type === 'payment') {
      push(t.date, `تسديد للمورد ${supName(t.supplierId)}`, 'spay', String(t.id), [
        { accountId: 'ap', debit: total, credit: 0 }, { accountId: 'cash', debit: 0, credit: total },
      ]);
    } else if (t.type === 'return') {
      push(t.date, `مرتجع مشتريات إلى ${supName(t.supplierId)}`, 'sret', String(t.id), [
        { accountId: 'ap', debit: total, credit: 0 }, { accountId: 'inv', debit: 0, credit: total },
      ]);
    }
  }
  for (const e of (st.expenses || []) as any[]) {
    push(e.date, `مصروف: ${e.category}${e.description ? ' — ' + e.description : ''}`, 'exp', String(e.id), [
      { accountId: catAcc(e.category), debit: Number(e.amount) || 0, credit: 0, costCenter: st.accounting?.expenseCenters?.[e.category || 'عام'] },
      { accountId: e.fromCash === false ? 'bank' : 'cash', debit: 0, credit: Number(e.amount) || 0 },
    ]);
  }
  for (const e of (st.incomes || []) as any[]) {
    push(e.date, `إيراد: ${e.category}${e.description ? ' — ' + e.description : ''}`, 'inc', String(e.id), [
      { accountId: e.toCash === false ? 'bank' : 'cash', debit: Number(e.amount) || 0, credit: 0 }, { accountId: 'inc:' + (e.category || 'عام'), debit: 0, credit: Number(e.amount) || 0 },
    ]);
  }
  for (const r of ((st.accounting?.payrolls || []) as any[])) {
    const net = Number(r.net) || 0, paid = Math.min(Number(r.paid) || 0, net);
    push(r.date, `رواتب شهر ${r.month}`, 'payroll', String(r.id), [
      { accountId: 'exp:رواتب', debit: net, credit: 0 }, { accountId: 'cash', debit: 0, credit: paid }, { accountId: 'sal', debit: 0, credit: net - paid }]);
    (r.later || []).forEach((x: any, k: number) => push(x.date, `تسديد متبقي رواتب ${r.month}`, 'payrolllater', `${r.id}:${k}`, [
      { accountId: 'sal', debit: Number(x.amount) || 0, credit: 0 }, { accountId: 'cash', debit: 0, credit: Number(x.amount) || 0 }]));
  }
  for (const c of ((st.accounting?.checks || []) as any[])) {
    const a = Number(c.amount) || 0, d = c.kind === 'in', tag = `${d ? 'شيك وارد' : 'شيك صادر'} ${c.number} — ${c.party}`;
    push(c.issueDate, tag, 'check', String(c.id), d ? [{ accountId: 'chk_in', debit: a, credit: 0 }, { accountId: c.counter || 'ar', debit: 0, credit: a }]
      : [{ accountId: c.counter || 'ap', debit: a, credit: 0 }, { accountId: 'chk_out', debit: 0, credit: a }]);
    if (c.status === 'cleared') push(c.clearedAt || c.dueDate, `صرف ${tag}`, 'checkclr', String(c.id), d ? [{ accountId: 'bank', debit: a, credit: 0 }, { accountId: 'chk_in', debit: 0, credit: a }]
      : [{ accountId: 'chk_out', debit: a, credit: 0 }, { accountId: 'bank', debit: 0, credit: a }]);
    if (c.status === 'bounced' || c.status === 'cancelled') push(c.clearedAt || c.dueDate, `${c.status === 'bounced' ? 'ارتجاع' : 'إلغاء'} ${tag}`, 'checkbad', String(c.id), d ? [{ accountId: c.counter || 'ar', debit: a, credit: 0 }, { accountId: 'chk_in', debit: 0, credit: a }]
      : [{ accountId: 'chk_out', debit: a, credit: 0 }, { accountId: c.counter || 'ap', debit: 0, credit: a }]);
  }
  for (const f of ((st.accounting?.assets || []) as any[])) {
    const cost = Number(f.cost) || 0;
    push(f.date, `شراء أصل ثابت: ${f.name}`, 'asset', String(f.id), [{ accountId: 'fa', debit: cost, credit: 0 }, { accountId: f.payAcc || 'cash', debit: 0, credit: cost }]);
    const months = Math.max(1, Math.round((Number(f.lifeYears) || 1) * 12)), per = r3((cost - (Number(f.salvage) || 0)) / months);
    const start = new Date(f.date + 'T00:00:00'), now = new Date();
    for (let k = 1; k <= months; k++) {
      const due = new Date(start.getFullYear(), start.getMonth() + k, start.getDate());
      if (due > now) break;
      push(due.toISOString().slice(0, 10), `إهلاك ${f.name} — شهر ${k}/${months}`, 'depr', `${f.id}:${k}`, [{ accountId: 'depr', debit: per, credit: 0 }, { accountId: 'accdep', debit: 0, credit: per }]);
    }
  }
  for (const o of ((st.accounting?.orders || []) as any[])) {
    const dep = Number(o.deposit) || 0; if (!(dep > 0)) continue; const sale = o.kind === 'sale', tag = `${sale ? 'طلبية زبون' : 'طلبية مورد'} — ${o.party}`;
    push(o.date, `عربون ${tag}`, 'order', String(o.id), sale ? [{ accountId: 'cash', debit: dep, credit: 0 }, { accountId: 'custdep', debit: 0, credit: dep }] : [{ accountId: 'supdep', debit: dep, credit: 0 }, { accountId: 'cash', debit: 0, credit: dep }]);
    if (o.status === 'delivered') push(o.doneAt || o.date, `تسليم ${tag}: تسوية العربون`, 'orderdone', String(o.id), sale ? [{ accountId: 'custdep', debit: dep, credit: 0 }, { accountId: 'ar', debit: 0, credit: dep }] : [{ accountId: 'ap', debit: dep, credit: 0 }, { accountId: 'supdep', debit: 0, credit: dep }]);
    if (o.status === 'cancelled') push(o.doneAt || o.date, `إلغاء ${tag}: رد العربون`, 'ordercancel', String(o.id), sale ? [{ accountId: 'custdep', debit: dep, credit: 0 }, { accountId: 'cash', debit: 0, credit: dep }] : [{ accountId: 'cash', debit: dep, credit: 0 }, { accountId: 'supdep', debit: 0, credit: dep }]);
  }
  // بضاعة أول المدة: يجعل رصيد المخزون في الدفاتر مطابقاً لقيمة المخزن الفعلية بسعر التكلفة (فرق مطابقة تلقائي)
  if (st.accounting?.autoOpeningStock !== false && (inp.products || []).length) {
    const physical = r3((inp.products || []).reduce((sum: number, pr: any) => sum + (Number(pr.costPrice) || 0) * (Number(pr.stock ?? pr.quantity) || 0), 0));
    const book = r3(out.reduce((sum, e) => sum + e.lines.filter(l => l.accountId === 'inv').reduce((x, l) => x + l.debit - l.credit, 0), 0)
      + ((st.accounting?.entries || []) as JournalEntry[]).reduce((sum, e) => sum + e.lines.filter(l => l.accountId === 'inv').reduce((x, l) => x + l.debit - l.credit, 0), 0));
    const diff = r3(physical - book);
    if (Math.abs(diff) > 0.5) {
      const first = out.reduce((m, e) => (e.date && e.date < m ? e.date : m), '9999-12-31');
      push(first === '9999-12-31' ? new Date().toISOString() : first, 'بضاعة أول المدة / مطابقة المخزن (تلقائي)', 'openstock', 'inv',
        diff > 0 ? [{ accountId: 'inv', debit: diff, credit: 0 }, { accountId: 'open', debit: 0, credit: diff }]
          : [{ accountId: 'open', debit: -diff, credit: 0 }, { accountId: 'inv', debit: 0, credit: -diff }]);
    }
  }
  // ذمم أول المدة: ديون الزبائن القديمة التي ليس لها قوائم/قيود تجعل رصيد الذمم سالباً؛ نطابق الدفاتر مع مجموع أرصدة الزبائن الفعلية
  if (st.accounting?.autoOpeningAr !== false && (inp.customers || []).length) {
    const real = r3((inp.customers || []).reduce((sum: number, c: any) => sum + (Number(c.totalDebt) || 0), 0));
    const book = r3(out.reduce((sum, e) => sum + e.lines.filter(l => l.accountId === 'ar').reduce((x, l) => x + l.debit - l.credit, 0), 0)
      + ((st.accounting?.entries || []) as JournalEntry[]).reduce((sum, e) => sum + e.lines.filter(l => l.accountId === 'ar').reduce((x, l) => x + l.debit - l.credit, 0), 0));
    const diff = r3(real - book);
    if (Math.abs(diff) > 0.5) {
      const first = out.reduce((m, e) => (e.date && e.date < m ? e.date : m), '9999-12-31');
      push(first === '9999-12-31' ? new Date().toISOString() : first, 'ديون الزبائن أول المدة / مطابقة الذمم (تلقائي)', 'openar', 'ar',
        diff > 0 ? [{ accountId: 'ar', debit: diff, credit: 0 }, { accountId: 'open', debit: 0, credit: diff }]
          : [{ accountId: 'open', debit: -diff, credit: 0 }, { accountId: 'ar', debit: 0, credit: -diff }]);
    }
  }
  return out;
}

/** كل الحسابات: الافتراضية + المخصصة + حسابات المصروفات/الإيرادات المشتقة من التصنيفات */
export function buildAccounts(custom: Account[] | undefined, entries: JournalEntry[]): Account[] {
  const list = [...DEFAULT_ACCOUNTS, ...(custom || [])];
  const ids = new Set(list.map(a => a.id));
  for (const e of entries) for (const l of e.lines) {
    if (ids.has(l.accountId)) continue;
    ids.add(l.accountId);
    if (l.accountId.startsWith('exp:')) list.push({ id: l.accountId, code: '52' + String(list.length).padStart(3, '0'), name: l.accountId.slice(4), type: 'expense', parentId: 'a5' });
    else if (l.accountId.startsWith('inc:')) list.push({ id: l.accountId, code: '42' + String(list.length).padStart(3, '0'), name: l.accountId.slice(4), type: 'revenue', parentId: 'a4' });
  }
  return list;
}

export interface Balance { accountId: string; debit: number; credit: number; balance: number }
/** الرصيد الطبيعي: أصول/مصروفات مدين، والباقي دائن (الموجب = رصيد في طبيعته) */
export const isDebitNature = (t: AccountType) => t === 'asset' || t === 'expense';

export function computeBalances(entries: JournalEntry[], accounts: Account[], from?: string, to?: string): Map<string, Balance> {
  const m = new Map<string, Balance>();
  for (const a of accounts) m.set(a.id, { accountId: a.id, debit: 0, credit: 0, balance: 0 });
  for (const e of entries) {
    if (from && e.date < from) continue; if (to && e.date > to) continue;
    for (const l of e.lines) { const b = m.get(l.accountId); if (b) { b.debit += l.debit; b.credit += l.credit; } }
  }
  const t = new Map(accounts.map(a => [a.id, a.type]));
  for (const b of m.values()) { b.debit = r3(b.debit); b.credit = r3(b.credit); b.balance = r3(isDebitNature(t.get(b.accountId) || 'asset') ? b.debit - b.credit : b.credit - b.debit); }
  return m;
}

export const entryTotals = (e: JournalEntry) => ({ d: r3(e.lines.reduce((a, l) => a + l.debit, 0)), c: r3(e.lines.reduce((a, l) => a + l.credit, 0)) });

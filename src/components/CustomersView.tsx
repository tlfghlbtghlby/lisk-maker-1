import React, { useState, useMemo, useEffect } from 'react';
import { ageFromBirth, fmtPoints } from '../utils/loyalty';
import { fmtDateTime } from '../utils/dateFmt';
import { matchAr } from '../utils/arabicSearch';
import { useApp } from '../context/AppContext';
import ReturnItemsModal from './ReturnItemsModal';
import CustomerImportModal from './CustomerImportModal';
import CustomerTelegramModal from './CustomerTelegramModal';
import CustomerWhatsAppModal from './CustomerWhatsAppModal';
import CustomerStatementPrint from './CustomerStatementPrint';
import VoucherPrint, { VoucherData } from './VoucherPrint';
import OverdueRemindersModal from './OverdueRemindersModal';
import DebtAgingModal from './DebtAgingModal';
import { BranchDebtsModal } from './BranchDebtsModal';
import { BranchDebtTarget, type DebtTarget } from './BranchDebtTarget';
import { reqAdd } from '../utils/branches';
import { InvoicePayModal, InvoicePayInfo } from './InvoicePayModal';
import { PaymentEmployeeField, employeeOk, usePaymentEmployeeMode } from './PaymentEmployeeField';
import { Customer, Invoice, PaymentRecord } from '../types';
import { DateTimeField } from './DateTimeField';
import { MultiInvoicePayModal } from './MultiInvoicePayModal';
import { inDateTimeRange } from '../utils/dateTime';
import { 
  Users, 
  Search, 
  Plus, 
  DollarSign, 
  CreditCard, 
  Receipt, 
  Phone, 
  MapPin, 
  FileText, 
  Clock, 
  CheckCircle, 
  AlertCircle,
  X,
  Printer,
  Lock,
  Trash2,
  FileSpreadsheet,
} from 'lucide-react';

interface CustomersViewProps {
  onViewInvoice: (invoice: Invoice) => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({ onViewInvoice }) => {
  const { 
    customers, 
    invoices, 
    payments, 
    addCustomer, 
    updateCustomer, 
    recordPayment, 
    addManualDebt,
    deleteManualDebt,
    voidPayment,
    deleteCustomer,
    getUnappliedDebts,
    reconcileCustomerDebts,
    formatMoney,
    settings,
    hasPermission,
    openInvoiceEditor,
    requestApproval,
    openSessionModal,
    sendDebtReminder,
    featureOn,
  } = useApp();
  const { updateSettings, activeShift, currentUser, shifts: allShifts } = useApp() as any;
  const empOfInvoice = (inv: any): string => { const sh = ((allShifts as any[]) || []).find((s) => s.id === inv.shiftId); return String(sh?.openedBy?.name || sh?.cashierName || ''); };
  const telegramOn = featureOn('enableTelegram');

  const [reminderState, setReminderState] = useState<Record<string, string>>({});
  const handleSendReminder = async (id: string) => {
    setReminderState(p => ({ ...p, [id]: 'جاري الإرسال...' }));
    const r = await sendDebtReminder(id);
    const msg = !r.ok ? (r.error || 'فشل الإرسال') : r.sent > 0 ? 'تم الإرسال ✅' : 'غير مرتبط بالتليجرام';
    setReminderState(p => ({ ...p, [id]: msg }));
    setTimeout(() => setReminderState(p => { const n = { ...p }; delete n[id]; return n; }), 4000);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [filterDebtOnly, setFilterDebtOnly] = useState(false);
  const [custSort, setCustSortState] = useState<'added' | 'name' | 'debt' | 'recent'>(() => {
    try { const v = localStorage.getItem('mufakir_cust_sort'); return v === 'name' || v === 'debt' || v === 'recent' ? v : 'added'; } catch { return 'added'; }
  });
  // اختيار الترتيب يُحفظ على هذا الجهاز فقط
  const setCustSort = (v: 'added' | 'name' | 'debt' | 'recent') => { setCustSortState(v); try { localStorage.setItem('mufakir_cust_sort', v); } catch { /* ignore */ } };

  // Modals state
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [telegramCustomer, setTelegramCustomer] = useState<Customer | null>(null);
  const [infoFor, setInfoFor] = useState<Customer | null>(null);
  const [infoForm, setInfoForm] = useState({ name: '', phone: '', whatsappPhone: '', address: '', notes: '', reserveCode: '', birthDate: '' });
  const openInfo = (c: Customer) => { setInfoFor(c); setInfoForm({ name: c.name || '', phone: c.phone || '', whatsappPhone: c.whatsappPhone || '', address: c.address || '', notes: c.notes || '', reserveCode: c.reserveCode || '', birthDate: c.birthDate || '' }); };
  const [waCustomer, setWaCustomer] = useState<Customer | null>(null);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  useEffect(() => { if (!isStatementOpen) return; const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsStatementOpen(false); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [isStatementOpen]);
  // عرض الكشف: sections (كل نوع في جدول) | timeline (كل الحركات بالترتيب الزمني معاً)
  const [stmtMode, setStmtMode] = useState<'sections' | 'timeline'>(() => {
    try { return localStorage.getItem('mufakir_stmt_mode') === 'timeline' ? 'timeline' : 'sections'; } catch { return 'sections'; }
  });
  const chooseStmtMode = (m: 'sections' | 'timeline') => { setStmtMode(m); try { localStorage.setItem('mufakir_stmt_mode', m); } catch { /* ignore */ } };
  // ترتيب الكشف الزمني: الأحدث أولاً (الافتراضي) أو الأقدم أولاً، ويُحفظ اختيار المستخدم
  const [stmtOldestFirst, setStmtOldestFirst] = useState<boolean>(() => {
    try { return localStorage.getItem('mufakir_stmt_order') === 'oldest'; } catch { return false; }
  });
  const chooseStmtOrder = (oldest: boolean) => { setStmtOldestFirst(oldest); try { localStorage.setItem('mufakir_stmt_order', oldest ? 'oldest' : 'newest'); } catch { /* ignore */ } };
  const [stmtPrintOpen, setStmtPrintOpen] = useState(false);
  const [returnInvoiceId, setReturnInvoiceId] = useState<string | null>(null);
  // فترة التصفية (تحدد قوائم ودفعات ومواد الزبون في كشف الحساب). فارغة = كل الفترة
  const [showOverdue, setShowOverdue] = useState(false);
  const [showAging, setShowAging] = useState(false);
  const [showBranchDebts, setShowBranchDebts] = useState(false);
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [showPurchasedItems, setShowPurchasedItems] = useState(false);
  const inPeriod = (iso: string): boolean => {
    if (!periodFrom && !periodTo) return true;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return true;
    return inDateTimeRange(d, periodFrom, periodTo);
  };
  const periodActive = !!(periodFrom || periodTo);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  // إضافة دين بمبلغ محدد (ليس من مشتريات)
  const [debtFor, setDebtFor] = useState<Customer | null>(null);
  const [multiPayFor, setMultiPayFor] = useState<Customer | null>(null);
  const [debtAmount, setDebtAmount] = useState('');
  const [debtNotes, setDebtNotes] = useState('');
  const [debtError, setDebtError] = useState('');
  const debtEntries: any[] = (settings as any).customerDebtEntries || [];
  const customerDebtEntriesInPeriod = (cust: Customer) =>
    debtEntries.filter((d) => d.customerId === cust.id && inPeriod(d.date));
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  
  // Payment modal state
  const [paymentAmount, setPaymentAmount] = useState<number | ''>('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [recentReceipt, setRecentReceipt] = useState<PaymentRecord | null>(null);
  const [voucher, setVoucher] = useState<VoucherData | null>(null);
  // وصل استلام ورقي (ربع A4) لسند تسديد؛ الدين بعد = الدين الحالي للزبون عند الطباعة
  const openPayVoucher = (pay: PaymentRecord, debtAfter?: number) => setVoucher({
    title: 'وصل استلام — تسديد دين', number: pay.receiptNumber, date: pay.date, partyLabel: 'استلمنا من السيد', party: pay.customerName,
    amount: pay.amount, notes: pay.notes, employee: pay.employee,
    rows: debtAfter === undefined ? undefined : [{ label: 'الدين قبل التسديد', value: formatMoney(debtAfter + pay.amount) }, { label: 'المتبقي بعد التسديد', value: formatMoney(debtAfter) }],
  });

  if (!hasPermission('canViewCustomers')) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto my-12 space-y-4 shadow-sm" dir="rtl">
        <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8" />
        </div>
        <h3 className="text-base font-extrabold text-slate-900">سجل الديون والعملاء مقفل</h3>
        <p className="text-xs text-slate-500 leading-relaxed">
          يتطلب الدخول لسجل حسابات الديون والزبائن تفعيل جلسة الأدمن أو المشرف لحماية خصوصية الحسابات المالية.
        </p>
        <button
          type="button"
          onClick={() => openSessionModal('admin')}
          className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
        >
          التحويل لجلسة الأدمن
        </button>
      </div>
    );
  }

  // Add Customer modal state
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustInitialDebt, setNewCustInitialDebt] = useState<number | ''>('');
  const [newCustNotes, setNewCustNotes] = useState('');
  const [newCustError, setNewCustError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Filtered customers
  const [custLimit, setCustLimit] = useState(60);
  const filteredCustomers = useMemo(() => {
    const lastAct = new Map<string, number>();
    if (custSort === 'recent') {
      invoices.forEach((i) => { const t = new Date(i.date).getTime() || 0; if (i.customerId && t > (lastAct.get(i.customerId) || 0)) lastAct.set(i.customerId, t); });
      customers.forEach((c) => { const t = new Date(c.updatedAt || c.createdAt || 0).getTime() || 0; if (t > (lastAct.get(c.id) || 0)) lastAct.set(c.id, t); });
    }
    const list = customers.filter((cust) => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        matchAr(cust.name, q) ||
        cust.phone.includes(q) ||
        (cust.address && matchAr(cust.address, q));

      const matchDebt = !filterDebtOnly || cust.totalDebt !== 0;
      return matchSearch && matchDebt;
    });
    if (custSort === 'name') return [...list].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
    if (custSort === 'debt') return [...list].sort((a, b) => (Number(b.totalDebt) || 0) - (Number(a.totalDebt) || 0));
    if (custSort === 'recent') return [...list].sort((a, b) => (lastAct.get(b.id) || 0) - (lastAct.get(a.id) || 0));
    return list;
  }, [customers, invoices, searchQuery, filterDebtOnly, custSort]);
  React.useEffect(() => { setCustLimit(60); }, [searchQuery, filterDebtOnly]);
  const shownCustomers = filteredCustomers.length > custLimit ? filteredCustomers.slice(0, custLimit) : filteredCustomers;

  // Overall Debt KPI stats
  const totalMarketDebt = customers.reduce((sum, c) => sum + Math.max(0, c.totalDebt), 0);
  const indebtedCount = customers.filter((c) => c.totalDebt > 0).length;
  const zeroDebtCount = customers.filter((c) => c.totalDebt === 0).length;

  const customerInvoicesInPeriod = (cust: Customer) =>
    invoices.filter((i) => (i.customerId === cust.id || i.customerName === cust.name) && inPeriod(i.date));
  const customerPaymentsInPeriod = (cust: Customer) =>
    payments.filter((p) => p.customerId === cust.id && inPeriod(p.date));
  const periodDebtOf = (cust: Customer) =>
    customerInvoicesInPeriod(cust).filter((i) => i.status !== 'returned').reduce((sum, i) => sum + (Number(i.remainingAmount) || 0), 0);

  /**
   * الرصيد بعد كل عملية: نرتّب كل حركات الزبون (قوائم آجلة + ديون يدوية + سندات تسديد غير ملغاة) زمنياً،
   * ثم نحسب للخلف انطلاقاً من الدين الحالي الفعلي، فيتطابق الرصيد بعد آخر عملية مع الدين الحالي دائماً.
   */
  const [debtTarget, setDebtTarget] = useState<DebtTarget>({ branch: null, debt: null, custName: '' });
  const [payInv, setPayInv] = useState<any>(null);
  const [payEmp, setPayEmp] = useState('');
  const empMode = usePaymentEmployeeMode();
  const canPayInv = (inv: any) => inv.status !== 'returned' && inv.debtApplied !== false && (Number(inv.remainingAmount) || 0) > 0.0001 && hasPermission('canReceiveDebtPayment');
  const balCache: { id: string; m: Map<string, number> | null } = { id: '', m: null };
  const balanceAfterMap = (cust: Customer): Map<string, number> => {
    if (balCache.m && balCache.id === cust.id) return balCache.m;
    type Ev = { id: string; t: number; delta: number };
    const evs: Ev[] = [];
    invoices
      .filter((i) => (i.customerId === cust.id || i.customerName === cust.name))
      .forEach((i) => evs.push({ id: 'inv_' + i.id, t: new Date(i.date).getTime() || 0, delta: i.status === 'returned' ? 0 : (Number(i.remainingAmount) || 0) }));
    debtEntries
      .filter((d) => d.customerId === cust.id)
      .forEach((d) => evs.push({ id: 'debt_' + d.id, t: new Date(d.date).getTime() || 0, delta: Number(d.amount) || 0 }));
    payments
      .filter((p) => p.customerId === cust.id)
      .forEach((p) => evs.push({ id: 'pay_' + p.id, t: new Date(p.date).getTime() || 0, delta: p.voided ? 0 : -(Number(p.amount) || 0) }));
    evs.sort((a, b) => a.t - b.t);
    const out = new Map<string, number>();
    let running = Number(cust.totalDebt) || 0;
    for (let i = evs.length - 1; i >= 0; i--) {
      out.set(evs[i].id, running);
      running -= evs[i].delta;
    }
    balCache.id = cust.id; balCache.m = out;
    return out;
  };
  const balCell = (v: number | undefined) =>
    v === undefined ? <span className="text-slate-400">-</span> : (
      <span className={`font-black ${v > 0 ? 'text-rose-700' : v < 0 ? 'text-emerald-700' : 'text-slate-500'}`}>{formatMoney(v)}</span>
    );

  const [debtEmp, setDebtEmp] = useState('');
  const submitManualDebt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!debtFor) return;
    const amt = parseFloat(debtAmount);
    if (!(amt > 0)) { setDebtError('أدخل مبلغاً أكبر من الصفر'); return; }
    if (!employeeOk(empMode, debtEmp)) { setDebtError('اختر أو اكتب اسم الموظف'); return; }
    const r = addManualDebt(debtFor.id, amt, debtNotes.trim() || 'دين مضاف يدوياً', empMode === 'off' ? undefined : debtEmp);
    if (!r) { setDebtError('تعذرت إضافة الدين'); return; }
    setDebtFor(null); setDebtAmount(''); setDebtNotes(''); setDebtEmp(''); setDebtError('');
  };

  const handleDeleteCustomer = (cust: Customer) => {
    const d = Number(cust.totalDebt) || 0;
    const msg = `حذف الزبون «${cust.name}» من قائمة الديون والزبائن؟` +
      (d !== 0 ? `\n\nتنبيه: رصيده الحالي ${formatMoney(d)} سيُحذف معه.` : '') +
      '\n\nيُنقل إلى سلة المحذوفات (يمكن استعادته خلال 3 أيام). الفواتير القديمة تبقى محفوظة.';
    if (window.confirm(msg)) deleteCustomer(cust.id);
  };

  // Handle open statement
  const handleOpenStatement = (cust: Customer) => {
    setSelectedCustomer(cust);
    setIsStatementOpen(true);
  };

  // Handle open payment modal
  const handleOpenPayment = (cust: Customer) => {
    if (!hasPermission('canReceiveDebtPayment')) { window.alert('ليست لديك صلاحية تسجيل تسديد ديون الزبائن.'); return; }
    setSelectedCustomer(cust);
    setPaymentAmount(cust.totalDebt > 0 ? cust.totalDebt : '');
    setPaymentNotes('');
    setPayEmp('');
    setRecentReceipt(null);
    setPaymentError(null);
    setIsPaymentModalOpen(true);
  };

  // Submit payment
  const handleRecordPaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !paymentAmount || Number(paymentAmount) <= 0) {
      setPaymentError('الرجاء إدخال مبلغ سداد صحيح أكبر من الصفر');
      return;
    }
    if (!employeeOk(empMode, payEmp)) { setPaymentError('اختر أو اكتب اسم الموظف المستلم'); return; }
    if (debtTarget.branch) {
      // تسديد دين فرع آخر: النقد يدخل درج هذا المحل (وارد بلا ربح)، والفرع يسجّل التسديد عند فتحه، والفرق يظهر في الحسابات الداخلية
      const amt = Number(paymentAmount);
      const owed = Math.max(0, debtTarget.debt || 0);
      if (amt > owed + 0.0001) { setPaymentError(`المبلغ أكبر من دينه عند الفرع (${formatMoney(owed)}).`); return; }
      if (!activeShift) { setPaymentError('افتح شفتاً أولاً ليدخل المبلغ إلى درج هذا المحل.'); return; }
      const b = debtTarget.branch;
      (async () => {
        try {
          await reqAdd('debt_payment', String(currentUser?.uid || ''), b.uid, {
            amount: amt, phone: selectedCustomer.phone, customerName: debtTarget.custName, employee: payEmp, notes: paymentNotes.trim(),
            byName: currentUser?.storeName || currentUser?.displayName || currentUser?.username || '',
          });
          const list = ((settings as any).incomes || []) as any[];
          updateSettings({ incomes: [...list, { id: 'inc_' + Date.now().toString(36), date: new Date().toISOString().slice(0, 10), category: 'تسديد دين لفرع آخر', description: `${debtTarget.custName} ← ${b.name}`, amount: amt, profitMode: 'none', shiftId: activeShift.id, shiftNumber: activeShift.shiftNumber, toCash: true, createdAt: new Date().toISOString() }] });
          setIsPaymentModalOpen(false);
          window.alert(`تم استلام ${formatMoney(amt)} في درجك وأُرسل التسديد إلى «${b.name}». يُسجَّل في حسابه عند فتح برنامجه، وتظهر عليك مبلغ للفرع في الحسابات الداخلية.`);
        } catch (e: any) { setPaymentError(e?.message || 'تعذّر إرسال التسديد للفرع.'); }
      })();
      return;
    }
    setPaymentError(null);

    // سقف التسديد: مبلغ أكبر من الدين المستحق
    const owed = Math.max(0, Number(selectedCustomer.totalDebt) || 0);
    const over = Number(paymentAmount) - owed;
    const mode = settings.debtOverpayMode || 'warn';
    // حماية من خطأ كتابة/لصق: مبلغ هائل لا يُقبل أبداً حتى في وضع التحذير
    if (over > 0 && Number(paymentAmount) > Math.max(owed * 20, 100000000)) {
      setPaymentError(`المبلغ (${formatMoney(Number(paymentAmount))}) كبير جداً قياساً بالدين المستحق (${formatMoney(owed)}). راجع الأرقام.`);
      return;
    }
    if (over > 0.0001 && mode !== 'off') {
      if (mode === 'block') {
        setPaymentError(`المبلغ أكبر من الدين المستحق (${formatMoney(owed)}) بمقدار ${formatMoney(over)}. خفّض المبلغ إلى الدين أو أقل.`);
        return;
      }
      if (!window.confirm(`⚠️ المبلغ (${formatMoney(Number(paymentAmount))}) أكبر من الدين المستحق (${formatMoney(owed)}) بمقدار ${formatMoney(over)}.\nسيصير للزبون رصيد دائن عندك. هل تريد المتابعة؟`)) return;
    }

    const receipt = recordPayment(
      selectedCustomer.id,
      Number(paymentAmount),
      paymentNotes.trim() || 'تسديد دفعة نقدية على الحساب',
      { employee: payEmp }
    );

    setRecentReceipt(receipt);
    // Refresh selected customer state
    // المتبقي يُقرأ حياً من قائمة الزبائن عند العرض (النسخة المحلية هنا قديمة قبل التحديث)
  };

  // إبقاء الزبون المحدد مطابقاً لأحدث بياناته (الدين بعد التسديد)
  useEffect(() => {
    if (!selectedCustomer) return;
    const updated = customers.find((c) => c.id === selectedCustomer.id);
    if (updated && updated !== selectedCustomer) setSelectedCustomer(updated);
  }, [customers]);

  // Submit new customer
  const handleCreateCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) {
      setNewCustError('اسم الزبون مطلوب');
      return;
    }
    setNewCustError(null);

    addCustomer({
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      address: newCustAddress.trim(),
      initialDebt: Number(newCustInitialDebt) || 0,
      notes: newCustNotes.trim(),
    });

    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setNewCustInitialDebt('');
    setNewCustNotes('');
    setNewCustError(null);
    setIsAddCustomerOpen(false);
  };

  return (
    <div className="space-y-6">
      
      {/* Top Debt Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs text-slate-500 mb-1">إجمالي ديون البيع الآجل (في السوق)</div>
          <div className="text-2xl font-black text-amber-700">
            {formatMoney(totalMarketDebt)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">مبالغ مستحقة لدى الزبائن</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs text-slate-500 mb-1">الزبائن الذين عليهم ذمم ومبالغ آجلة</div>
          <div className="text-2xl font-black text-slate-900 flex items-center justify-between">
            <span>{indebtedCount} زبون</span>
            <span className="text-xs font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded">
              ذمم نشطة
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">من أصل {customers.length} زبون مسجل</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs text-slate-500 mb-1">زبائن رصيدهم خالص (0 دين)</div>
          <div className="text-2xl font-black text-emerald-700">
            {zeroDebtCount} زبون
          </div>
          <div className="text-[11px] text-slate-400 mt-1">سددوا كامل حساباتهم</div>
        </div>

      </div>

      {/* فترة عرض الديون والقوائم */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-end gap-3">
        <button type="button" data-testid="open-aging" onClick={() => setShowAging(true)} className="px-3 py-2 text-xs font-bold rounded-lg bg-slate-700 hover:bg-slate-800 text-white cursor-pointer">📊 أعمار الديون</button>
        {(settings as any).showBranchesTab === true && !localStorage.getItem('parent_client_session') && <button type="button" data-testid="open-branch-debts" onClick={() => setShowBranchDebts(true)} className="px-3 py-2 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer">🏬 ديون الفروع</button>}
        <button type="button" data-testid="open-overdue" onClick={() => setShowOverdue(true)} className="px-3 py-2 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-600 text-white cursor-pointer">⏰ تذكير المتأخرين</button>
        <div className="text-xs font-bold text-slate-700 self-center">📅 الديون والقوائم حسب الفترة:</div>
        <label className="text-[11px] font-bold text-slate-600">من تاريخ
          <DateTimeField value={periodFrom} onChange={setPeriodFrom} className="block mt-1 border border-slate-300 rounded-lg px-2 py-1.5 text-xs" />
        </label>
        <label className="text-[11px] font-bold text-slate-600">إلى تاريخ
          <DateTimeField value={periodTo} onChange={setPeriodTo} className="block mt-1 border border-slate-300 rounded-lg px-2 py-1.5 text-xs" />
        </label>
        {periodActive && (
          <button type="button" onClick={() => { setPeriodFrom(''); setPeriodTo(''); }} className="px-3 py-2 text-xs font-bold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200">
            كل الفترة
          </button>
        )}
        <div className="text-[11px] text-slate-500 self-center">
          {periodActive ? 'تظهر ديون الفترة تحت كل زبون، وعند فتح كشف الحساب تظهر قوائمه ودفعاته في هذه الفترة فقط.' : 'اختر فترة لعرض ديون وقوائم الزبائن فيها فقط.'}
        </div>
      </div>

      {/* Control Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم الزبون، رقم الهاتف، أو العنوان..."
            className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-slate-50/50"
          />
        </div>

        {/* Buttons */}
        <div className="flex items-center gap-2">
          <select value={custSort} onChange={(e) => setCustSort(e.target.value as any)} aria-label="ترتيب الزبائن" className="px-2 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-100 text-slate-700">
            <option value="added">الترتيب: حسب الإضافة</option>
            <option value="name">حسب الاسم</option>
            <option value="debt">الأكثر ديناً</option>
            <option value="recent">الأحدث تعاملاً</option>
          </select>
          <button
            onClick={() => setFilterDebtOnly(!filterDebtOnly)}
            className={`px-3 py-2 text-xs font-semibold rounded-lg border transition ${
              filterDebtOnly
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
            }`}
          >
            {filterDebtOnly ? 'عرض المدينين فقط ✓' : 'تصفية: أصحاب الديون فقط'}
          </button>

          {getUnappliedDebts().length > 0 && (
            <button
              onClick={() => {
                const list = getUnappliedDebts();
                const total = list.reduce((a, b) => a + b.amount, 0);
                const msg =
                  'سيتم إضافة ديون القوائم الآجلة القديمة إلى رصيد الزبائن (مرة واحدة فقط):\n\n' +
                  list.map(u => `• ${u.customerName || 'زبون'}: ${formatMoney(u.amount)} (${u.invoices} قائمة)`).join('\n') +
                  `\n\nالمجموع: ${formatMoney(total)}\n\nهل تريد المتابعة؟`;
                if (window.confirm(msg)) reconcileCustomerDebts();
              }}
              className="px-4 py-2 text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg flex items-center gap-1.5 transition"
              title="احتساب الديون من القوائم الآجلة القديمة التي لم تُضف لرصيد الزبون"
            >
              <AlertCircle className="w-4 h-4" />
              <span>احتساب الديون القديمة</span>
            </button>
          )}


          <button
            data-testid="customers-import-excel"
            onClick={() => setIsImportOpen(true)}
            className="px-4 py-2 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>استيراد من Excel</span>
          </button>

          <button
            onClick={() => setIsAddCustomerOpen(true)}
            className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة زبون جديد</span>
          </button>
        </div>

      </div>

      {/* Customers List Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-slate-100/80 text-slate-700 text-xs font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">اسم الزبون / العميل</th>
                <th className="py-3 px-4">رقم الهاتف</th>
                <th className="py-3 px-4">العنوان</th>
                <th className="py-3 px-4 text-amber-900">إجمالي الدين الحالي</th>
                <th className="py-3 px-4">حالة الحساب</th>
                <th className="py-3 px-4 text-center">الإجراءات والعمليات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Users className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                    <p className="font-semibold text-slate-600">لا يوجد زبائن مطابقين</p>
                  </td>
                </tr>
              ) : (
                shownCustomers.map((cust) => {
                  const hasDebt = cust.totalDebt > 0;
                  const hasCredit = cust.totalDebt < 0;
                  return (
                    <tr key={cust.id} className="hover:bg-slate-50/70 transition">
                      {/* Name */}
                      <td className="py-3 px-4 font-bold text-slate-900">
                        <div className="flex items-center gap-2 flex-wrap" onContextMenu={(e) => { e.preventDefault(); openInfo(cust); }}>
                          <span title="كليك يمين: معلومات الزبون وتعديلها">{cust.name}</span>
                          <button type="button" data-testid={'cust-edit-' + cust.id} onClick={() => openInfo(cust)} className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600" title="معلومات الزبون وتعديلها">✏️</button>
                          {telegramOn && hasDebt && (
                            <button
                              type="button"
                              onClick={() => handleSendReminder(cust.id)}
                              disabled={reminderState[cust.id] === 'جاري الإرسال...'}
                              className="px-2 py-0.5 text-[11px] font-bold text-sky-800 bg-sky-50 hover:bg-sky-100 rounded-md border border-sky-200 flex items-center gap-1 transition disabled:opacity-60"
                              title="إرسال إشعار للزبون عبر التليجرام بآخر دين وآخر تسديد والمتبقي عليه"
                            >
                              <span>🔔</span>
                              <span>إشعار</span>
                            </button>
                          )}
                          {telegramOn && reminderState[cust.id] && (
                            <span className="text-[11px] font-bold text-slate-500">{reminderState[cust.id]}</span>
                          )}
                        </div>
                        {cust.notes && (
                          <div className="text-[11px] text-slate-400 font-normal">{cust.notes}</div>
                        )}
                      </td>

                      {/* Phone */}
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">
                        {cust.phone || '-'}
                      </td>

                      {/* Address */}
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {cust.address || '-'}
                      </td>

                      {/* Debt Amount */}
                      <td className="py-3 px-4 font-extrabold text-base">
                        <span className={hasDebt ? 'text-amber-800' : hasCredit ? 'text-emerald-600' : 'text-slate-400'}>
                          {formatMoney(cust.totalDebt)}
                        </span>
                        {periodActive && (
                          <div className="text-[11px] font-bold text-sky-700 mt-0.5">
                            دين الفترة: {formatMoney(periodDebtOf(cust))}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4">
                        {hasDebt ? (
                          <span className="text-xs font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded">
                            عليه دين مستحق
                          </span>
                        ) : hasCredit ? (
                          <span className="text-xs font-bold text-emerald-600">—</span>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                            حساب خالص
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {/* Record Payment Button */}
                          <button
                            onClick={() => handleOpenPayment(cust)}
                            className="px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 flex items-center gap-1 transition"
                            title="تسجيل دفعة سداد دين من الزبون"
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            <span>سداد دين</span>
                          </button>

                          {/* Pay several invoices */}
                          <button
                            onClick={() => { if (!hasPermission('canReceiveDebtPayment')) { window.alert('ليست لديك صلاحية تسجيل تسديد ديون الزبائن.'); return; } setMultiPayFor(cust); }}
                            className="px-2.5 py-1 text-xs font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg border border-teal-200 flex items-center gap-1 transition"
                            title="تسديد عدة قوائم بكتابة أرقامها"
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            <span>تسديد عدة قوائم</span>
                          </button>

                          {/* Add manual debt */}
                          <button
                            onClick={() => { if (!hasPermission('canReceiveDebtPayment')) { window.alert('ليست لديك صلاحية إضافة دين للزبائن.'); return; } setDebtFor(cust); setDebtAmount(''); setDebtNotes(''); setDebtEmp(''); setDebtError(''); }}
                            className="px-2.5 py-1 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 flex items-center gap-1 transition"
                            title="إضافة دين على الزبون بمبلغ محدد (ليس من مشتريات)"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة دين</span>
                          </button>

                          {/* Statement Button */}
                          <button
                            onClick={() => handleOpenStatement(cust)}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-200 flex items-center gap-1 transition"
                            title="كشف حساب تفصيلي للزبون"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>كشف حساب</span>
                          </button>

                          {hasPermission('canDeleteInvoice') && (
                            <button
                              onClick={() => handleDeleteCustomer(cust)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              title="حذف الزبون من القائمة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}

                          <button
                            onClick={() => setWaCustomer(cust)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1 transition ${
                              cust.whatsappAuto
                                ? 'text-emerald-800 bg-emerald-50 border-emerald-300'
                                : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-200'
                            }`}
                            title="إعدادات واتساب الزبون وإرسال كشف الحساب"
                          >
                            <span>💬</span>
                            <span>واتساب</span>
                          </button>

                          {telegramOn && (
                          <button
                            onClick={() => setTelegramCustomer(cust)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1 transition ${
                              cust.telegramLinked
                                ? 'text-sky-800 bg-sky-50 border-sky-300'
                                : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-200'
                            }`}
                            title="رمز ربط الزبون ببوت التليجرام"
                          >
                            <span>✈️</span>
                            <span>{cust.telegramLinked ? 'مرتبط' : 'تليجرام'}</span>
                          </button>
                          )}
                        </div>
                      </td>

                    </tr>
                  );
                })
              )}
              {filteredCustomers.length > custLimit && (
                <tr>
                  <td colSpan={6} className="py-3 text-center">
                    <button onClick={() => setCustLimit((n) => n + 100)} className="px-5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm">
                      عرض المزيد ({filteredCustomers.length - custLimit} متبقي)
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal 1: Customer Account Statement (كشف الحساب التفصيلي) */}
      {isStatementOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            
            <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-slate-900 flex items-center gap-3 flex-wrap">
                  <span>كشف حساب الزبون: {selectedCustomer.name}</span>
                  <span className="inline-flex bg-slate-200 p-0.5 rounded-lg text-[11px] font-bold" data-testid="stmt-mode-toggle">
                    <button type="button" data-testid="stmt-mode-sections" onClick={() => chooseStmtMode('sections')} className={`px-2.5 py-1 rounded-md cursor-pointer ${stmtMode === 'sections' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>منفصل</button>
                    <button type="button" data-testid="stmt-mode-timeline" onClick={() => chooseStmtMode('timeline')} className={`px-2.5 py-1 rounded-md cursor-pointer ${stmtMode === 'timeline' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-600'}`}>بالتسلسل الزمني</button>
                  </span>
                </h3>
                <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-3">
                  {selectedCustomer.phone && <span>الهاتف: {selectedCustomer.phone}</span>}
                  {selectedCustomer.address && <span>العنوان: {selectedCustomer.address}</span>}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-testid="open-statement-print"
                  onClick={() => setStmtPrintOpen(true)}
                  className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  طباعة الكشف
                </button>
                <div className="bg-amber-100 px-3 py-1.5 rounded-lg border border-amber-300 text-right">
                  <div className="text-[10px] text-amber-900 font-bold">الدين الحالي المستحق</div>
                  <div className={`font-black text-sm ${selectedCustomer.totalDebt < 0 ? 'text-emerald-700' : 'text-amber-950'}`}>
                    {formatMoney(selectedCustomer.totalDebt)}
                  </div>
                </div>

                <button
                  onClick={() => setIsStatementOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">

              {/* فترة الكشف + زر المواد المشتراة */}
              <div className="flex flex-wrap items-end gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
                <label className="text-[11px] font-bold text-slate-600">من تاريخ
                  <DateTimeField value={periodFrom} onChange={setPeriodFrom} className="block mt-1 border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white" />
                </label>
                <label className="text-[11px] font-bold text-slate-600">إلى تاريخ
                  <DateTimeField value={periodTo} onChange={setPeriodTo} className="block mt-1 border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white" />
                </label>
                {periodActive && (
                  <button type="button" onClick={() => { setPeriodFrom(''); setPeriodTo(''); }} className="px-3 py-2 text-xs font-bold rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700">
                    كل الفترة
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPurchasedItems(v => !v)}
                  className={`px-3 py-2 text-xs font-bold rounded-lg border transition mr-auto ${showPurchasedItems ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'}`}
                >
                  {showPurchasedItems ? 'إخفاء المواد المشتراة' : '🛒 المواد المشتراة'}
                </button>
                {periodActive && (
                  <div className="w-full text-[11px] text-sky-800 font-bold">
                    ديون هذه الفترة: {formatMoney(periodDebtOf(selectedCustomer))} — المسدّد فيها: {formatMoney(customerPaymentsInPeriod(selectedCustomer).reduce((a, p) => a + (Number(p.amount) || 0), 0))}
                  </div>
                )}
              </div>

              {showPurchasedItems && (
                <div>
                  <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-emerald-600" />
                    المواد التي اشتراها الزبون{periodActive ? ' في الفترة المحددة' : ''}:
                  </h4>
                  {(() => {
                    const rows = customerInvoicesInPeriod(selectedCustomer)
                      .filter((i) => i.status !== 'returned')
                      .flatMap((inv) => (inv.items || []).map((it, idx) => ({ inv, it, key: `${inv.id}_${idx}` })))
                      .sort((a, b) => new Date(b.inv.date).getTime() - new Date(a.inv.date).getTime());
                    if (rows.length === 0) {
                      return <p className="text-xs text-slate-400 bg-slate-50 p-4 rounded-lg text-center">لا توجد مواد مشتراة في هذه الفترة</p>;
                    }
                    return (
                      <div className="border border-slate-200 rounded-lg overflow-hidden text-xs max-h-72 overflow-y-auto">
                        <table className="w-full text-right">
                          <thead className="bg-slate-100 font-bold text-slate-700 sticky top-0">
                            <tr>
                              <th className="py-2 px-3">المادة</th>
                              <th className="py-2 px-3">السعر</th>
                              <th className="py-2 px-3 text-center">الكمية</th>
                              <th className="py-2 px-3">تاريخ الشراء</th>
                              <th className="py-2 px-3">القائمة</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {rows.map(({ inv, it, key }) => (
                              <tr key={key} className="hover:bg-slate-50">
                                <td className="py-2 px-3 font-bold text-slate-900">{it.productName}{it.isGift ? ' 🎁' : ''}</td>
                                <td className="py-2 px-3">{it.isGift ? 'هدية' : formatMoney(it.unitPrice)}</td>
                                <td className="py-2 px-3 text-center font-bold">
                                  {it.quantity}{it.returnedQuantity ? <span className="text-rose-600 font-normal"> (مُرجَع {it.returnedQuantity})</span> : null}
                                </td>
                                <td className="py-2 px-3 text-slate-500">{fmtDateTime(inv.date)}</td>
                                <td className="py-2 px-3 font-mono">{inv.invoiceNumber}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>
              )}
              
              {stmtMode === 'timeline' && (() => {
                const bmap = balanceAfterMap(selectedCustomer);
                type TL = { key: string; t: number; date: string; kind: 'invoice' | 'debt' | 'payment'; node: React.ReactNode };
                const rowsTl: TL[] = [];
                customerInvoicesInPeriod(selectedCustomer).forEach((inv) => {
                  const ret = inv.status === 'returned';
                  rowsTl.push({ key: 'inv_' + inv.id, t: new Date(inv.date).getTime() || 0, date: inv.date, kind: 'invoice', node: (
                    <tr key={'inv_' + inv.id} className={`hover:bg-slate-50 ${ret ? 'opacity-60' : ''}`} data-testid="tl-row-invoice">
                      <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{fmtDateTime(inv.date)}</td>
                      <td className="py-2 px-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">{ret ? 'قائمة (مرتجعة)' : inv.type === 'direct' ? 'قائمة نقدية' : 'قائمة آجلة'}</span></td>
                      <td className="py-2 px-3 font-mono font-bold">{inv.invoiceNumber}</td>
                      <td className="py-2 px-3 text-slate-600">إجمالي {formatMoney(inv.total)} · مدفوع {formatMoney(inv.paidAmount)}<InvoicePayInfo invoiceId={inv.id} />{inv.specialNote && <div className="text-[10px] font-bold text-amber-800">📝 {inv.specialNote}</div>}</td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap" data-testid="tl-emp">{empOfInvoice(inv) || '—'}</td>
                      <td className={`py-2 px-3 font-black ${ret || !(Number(inv.remainingAmount) > 0) ? 'text-slate-400' : 'text-amber-700'}`}>{ret ? '—' : Number(inv.remainingAmount) > 0 ? '+ ' + formatMoney(inv.remainingAmount) : formatMoney(0)}</td>
                      <td className="py-2 px-3">{balCell(bmap.get('inv_' + inv.id))}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {canPayInv(inv) && <button data-testid="stmt-pay-inv" onClick={() => setPayInv(inv)} className="text-blue-700 hover:underline font-bold ml-3">تسديد</button>}
                        <button onClick={() => { setIsStatementOpen(false); onViewInvoice(inv); }} className="text-emerald-600 hover:underline font-bold">معاينة</button>
                        {!ret && <button onClick={() => { requestApproval('edit', inv.id, () => { setIsStatementOpen(false); openInvoiceEditor(inv.id); }); }} className="text-amber-700 hover:underline font-bold mr-3">تعديل</button>}
                        {!ret && <button onClick={() => { setIsStatementOpen(false); setReturnInvoiceId(inv.id); }} className="text-rose-700 hover:underline font-bold mr-3">استرجاع</button>}
                      </td>
                    </tr>
                  ) });
                });
                customerDebtEntriesInPeriod(selectedCustomer).forEach((d) => {
                  rowsTl.push({ key: 'debt_' + d.id, t: new Date(d.date).getTime() || 0, date: d.date, kind: 'debt', node: (
                    <tr key={'debt_' + d.id} className="hover:bg-slate-50" data-testid="tl-row-debt">
                      <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{fmtDateTime(d.date)}</td>
                      <td className="py-2 px-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">دين مضاف</span></td>
                      <td className="py-2 px-3 font-mono font-bold text-rose-800">{d.receiptNumber}</td>
                      <td className="py-2 px-3 text-slate-600">{d.notes || '-'}</td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap" data-testid="tl-emp">{d.employee || '—'}</td>
                      <td className="py-2 px-3 font-black text-rose-700">+ {formatMoney(d.amount)}</td>
                      <td className="py-2 px-3">{balCell(bmap.get('debt_' + d.id))}</td>
                      <td className="py-2 px-3">
                        <button type="button" onClick={() => {
                          if (!hasPermission('canDeleteInvoice')) { alert('لا تملك صلاحية الحذف.'); return; }
                          if (window.confirm(`حذف هذا الدين اليدوي (${formatMoney(d.amount)})؟\nسيُنقص من رصيد الزبون بمقداره.`)) deleteManualDebt(d.id);
                        }} className="px-2 py-1 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer">🗑 حذف</button>
                      </td>
                    </tr>
                  ) });
                });
                customerPaymentsInPeriod(selectedCustomer).forEach((pay) => {
                  rowsTl.push({ key: 'pay_' + pay.id, t: new Date(pay.date).getTime() || 0, date: pay.date, kind: 'payment', node: (
                    <tr key={'pay_' + pay.id} className={`hover:bg-slate-50 ${pay.voided ? 'opacity-50 line-through' : ''}`} data-testid="tl-row-payment">
                      <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{fmtDateTime(pay.date)}</td>
                      <td className="py-2 px-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">{pay.voided ? 'تسديد (ملغى)' : 'تسديد'}</span></td>
                      <td className="py-2 px-3 font-mono font-bold text-blue-800">{pay.receiptNumber}</td>
                      <td className="py-2 px-3 text-slate-600">{pay.notes || '-'}</td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap" data-testid="tl-emp">{pay.employee || '—'}</td>
                      <td className="py-2 px-3 font-black text-emerald-700">− {formatMoney(pay.amount)}</td>
                      <td className="py-2 px-3">{pay.voided ? <span className="text-slate-400">-</span> : balCell(bmap.get('pay_' + pay.id))}</td>
                      <td className="py-2 px-3 no-underline">
                        {pay.voided ? <span className="text-[11px] font-bold text-slate-500">ملغى</span> : (<>
                          <button type="button" data-testid="print-payment-tl" onClick={() => { const b = bmap.get('pay_' + pay.id) as any; openPayVoucher(pay, typeof b === 'number' ? b : undefined); }} className="px-2 py-1 mr-1 rounded-md text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200 cursor-pointer">🖨️ طباعة</button>
                          <button type="button" onClick={() => {
                            if (!hasPermission('canDeleteInvoice')) { alert('لا تملك صلاحية الإلغاء.'); return; }
                            if (window.confirm(`إلغاء سند التسديد (${formatMoney(pay.amount)})؟\nسيعود المبلغ إلى دين الزبون.`)) voidPayment(pay.id);
                          }} className="px-2 py-1 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer">↩ إلغاء</button>
                        </>)}
                      </td>
                    </tr>
                  ) });
                });
                // بالترتيب الزمني الفعلي (الأحدث أولاً افتراضياً أو الأقدم أولاً باختيار المستخدم)، وعند التساوي: دين/قائمة قبل التسديد في الاتجاه الزمني
                const order = { invoice: 0, debt: 1, payment: 2 } as const;
                rowsTl.sort((x, y) => x.t - y.t || order[x.kind] - order[y.kind]);
                if (!stmtOldestFirst) rowsTl.reverse();
                return (
                  <div data-testid="stmt-timeline">
                    <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-slate-600" />
                      جميع الحركات بالتسلسل الزمني (قوائم، ديون مضافة، تسديدات) — {stmtOldestFirst ? 'الأقدم أولاً' : 'الأحدث أولاً'}:
                      <span className="inline-flex bg-slate-200 p-0.5 rounded-md text-[11px] font-bold mr-2" data-testid="stmt-order-toggle">
                        <button type="button" data-testid="stmt-order-newest" onClick={() => chooseStmtOrder(false)} className={`px-2 py-0.5 rounded cursor-pointer ${!stmtOldestFirst ? 'bg-slate-800 text-white' : 'text-slate-600'}`}>الأحدث أولاً</button>
                        <button type="button" data-testid="stmt-order-oldest" onClick={() => chooseStmtOrder(true)} className={`px-2 py-0.5 rounded cursor-pointer ${stmtOldestFirst ? 'bg-slate-800 text-white' : 'text-slate-600'}`}>الأقدم أولاً</button>
                      </span>
                    </h4>
                    {rowsTl.length === 0 ? (
                      <p className="text-xs text-slate-400 bg-slate-50 p-4 rounded-lg text-center">لا توجد حركات{periodActive ? ' في الفترة المحددة' : ''}</p>
                    ) : (
                      <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                        <table className="w-full text-right">
                          <thead className="bg-slate-100 font-bold text-slate-700">
                            <tr>
                              <th className="py-2 px-3">التاريخ والوقت</th><th className="py-2 px-3">العملية</th><th className="py-2 px-3">الرقم</th>
                              <th className="py-2 px-3">البيان</th><th className="py-2 px-3">الموظف</th><th className="py-2 px-3">المبلغ (+دين / −تسديد)</th><th className="py-2 px-3">الرصيد بعد العملية</th><th className="py-2 px-3 w-40"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">{rowsTl.map((r) => r.node)}</tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })()}

              {stmtMode === 'sections' && (
              <>
              {/* Invoices by this customer */}
              <div>
                <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-emerald-600" />
                  قوائم الشراء والفواتير السابقة:
                </h4>
                {customerInvoicesInPeriod(selectedCustomer).length === 0 ? (
                  <p className="text-xs text-slate-400 bg-slate-50 p-4 rounded-lg text-center">
                    {periodActive ? 'لا توجد فواتير لهذا الزبون في الفترة المحددة' : 'لا توجد فواتير مسجلة باسم هذا الزبون'}
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                    <table className="w-full text-right">
                      <thead className="bg-slate-100 font-bold text-slate-700">
                        <tr>
                          <th className="py-2 px-3">رقم القائمة</th>
                          <th className="py-2 px-3">التاريخ والوقت</th>
                          <th className="py-2 px-3">نوع البيع</th>
                          <th className="py-2 px-3">الإجمالي</th>
                          <th className="py-2 px-3">المدفوع</th>
                          <th className="py-2 px-3">المتبقي (دين)</th>
                          <th className="py-2 px-3">الرصيد بعد العملية</th>
                          <th className="py-2 px-3 text-center">عرض</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {customerInvoicesInPeriod(selectedCustomer)
                          .map((inv) => (
                            <tr key={inv.id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-mono font-bold">{inv.invoiceNumber}{inv.specialNote && <div data-testid="inv-special-note" className="mt-0.5 text-[10px] font-bold text-amber-800 font-sans">📝 {inv.specialNote}</div>}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {fmtDateTime(inv.date)}
                              </td>
                              <td className="py-2 px-3">
                                {inv.type === 'direct' ? 'مباشر (نقدي)' : 'آجل (دين)'}
                              </td>
                              <td className="py-2 px-3 font-bold">{formatMoney(inv.total)}</td>
                              <td className="py-2 px-3 text-emerald-700 font-bold">
                                {formatMoney(inv.paidAmount)}<InvoicePayInfo invoiceId={inv.id} />
                              </td>
                              <td className="py-2 px-3 font-bold text-amber-800">
                                {formatMoney(inv.remainingAmount)}
                              </td>
                              <td className="py-2 px-3">{balCell(balanceAfterMap(selectedCustomer).get('inv_' + inv.id))}</td>
                              <td className="py-2 px-3 text-center">
                                {canPayInv(inv) && <button data-testid="stmt-pay-inv" onClick={() => setPayInv(inv)} className="text-blue-700 hover:underline font-bold ml-3">تسديد</button>}
                                <button
                                  onClick={() => {
                                    setIsStatementOpen(false);
                                    onViewInvoice(inv);
                                  }}
                                  className="text-emerald-600 hover:underline font-bold"
                                >
                                  معاينة
                                </button>
                                {inv.status !== 'returned' && (
                                  <button
                                    onClick={() => {
                                      requestApproval('edit', inv.id, () => {
                                        setIsStatementOpen(false);
                                        openInvoiceEditor(inv.id);
                                      });
                                    }}
                                    className="text-amber-700 hover:underline font-bold mr-3"
                                  >
                                    تعديل
                                  </button>
                                )}
                                {inv.status !== 'returned' && (
                                  <button
                                    data-testid="cust-return-btn"
                                    onClick={() => { setIsStatementOpen(false); setReturnInvoiceId(inv.id); }}
                                    className="text-rose-700 hover:underline font-bold mr-3"
                                  >
                                    استرجاع
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Manual debts */}
              {customerDebtEntriesInPeriod(selectedCustomer).length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                    <Plus className="w-4 h-4 text-rose-600" />
                    ديون مضافة بمبلغ محدد (بدون قائمة مشتريات):
                  </h4>
                  <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                    <table className="w-full text-right">
                      <thead className="bg-slate-100 font-bold text-slate-700">
                        <tr>
                          <th className="py-2 px-3">الرقم</th>
                          <th className="py-2 px-3">التاريخ والوقت</th>
                          <th className="py-2 px-3">المبلغ المضاف</th>
                          <th className="py-2 px-3">الرصيد بعد العملية</th>
                          <th className="py-2 px-3">ملاحظات</th>
                          <th className="py-2 px-3 w-20"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {customerDebtEntriesInPeriod(selectedCustomer).map((d) => (
                          <tr key={d.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono font-bold text-rose-800">{d.receiptNumber}</td>
                            <td className="py-2 px-3 text-slate-500">{fmtDateTime(d.date)}</td>
                            <td className="py-2 px-3 font-black text-rose-700 text-sm">{formatMoney(d.amount)}</td>
                            <td className="py-2 px-3">{balCell(balanceAfterMap(selectedCustomer).get('debt_' + d.id))}</td>
                            <td className="py-2 px-3 text-slate-600">{d.notes || '-'}</td>
                            <td className="py-2 px-3">
                              <button
                                type="button"
                                data-testid="delete-manual-debt"
                                onClick={() => {
                                  if (!hasPermission('canDeleteInvoice')) { alert('لا تملك صلاحية الحذف.'); return; }
                                  if (window.confirm(`حذف هذا الدين اليدوي (${formatMoney(d.amount)})؟\nسيُنقص من رصيد الزبون بمقداره.`)) deleteManualDebt(d.id);
                                }}
                                className="px-2 py-1 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                              >🗑 حذف</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Payments by this customer */}
              <div>
                <h4 className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-blue-600" />
                  سجل سندات تسديد الديون (الدفعات):
                </h4>
                {customerPaymentsInPeriod(selectedCustomer).length === 0 ? (
                  <p className="text-xs text-slate-400 bg-slate-50 p-4 rounded-lg text-center">
                    لم يتم تسجيل أي سندات تسديد لهذا الزبون بعد
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-hidden text-xs">
                    <table className="w-full text-right">
                      <thead className="bg-slate-100 font-bold text-slate-700">
                        <tr>
                          <th className="py-2 px-3">رقم السند</th>
                          <th className="py-2 px-3">التاريخ والوقت</th>
                          <th className="py-2 px-3">المبلغ المسدد</th>
                          <th className="py-2 px-3">الرصيد بعد العملية</th>
                          <th className="py-2 px-3">ملاحظات</th>
                          <th className="py-2 px-3 w-24"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {customerPaymentsInPeriod(selectedCustomer)
                          .map((pay) => (
                            <tr key={pay.id} className={`hover:bg-slate-50 ${pay.voided ? 'opacity-50 line-through' : ''}`}>
                              <td className="py-2 px-3 font-mono font-bold text-blue-800">
                                {pay.receiptNumber}
                              </td>
                              <td className="py-2 px-3 text-slate-500">
                                {fmtDateTime(pay.date)}
                              </td>
                              <td className="py-2 px-3 font-black text-emerald-700 text-sm">
                                {formatMoney(pay.amount)}
                              </td>
                              <td className="py-2 px-3">{pay.voided ? <span className="text-slate-400">-</span> : balCell(balanceAfterMap(selectedCustomer).get('pay_' + pay.id))}</td>
                              <td className="py-2 px-3 text-slate-600">{pay.notes || '-'}</td>
                              <td className="py-2 px-3 no-underline">
                                {pay.voided ? (
                                  <span className="text-[11px] font-bold text-slate-500">ملغى</span>
                                ) : (
                                  <>
                                  <button type="button" data-testid="print-payment" onClick={() => openPayVoucher(pay)} className="px-2 py-1 mr-1 rounded-md text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200 cursor-pointer">🖨️ طباعة</button>
                                  <button
                                    type="button"
                                    data-testid="void-payment"
                                    onClick={() => {
                                      if (!hasPermission('canDeleteInvoice')) { alert('لا تملك صلاحية الإلغاء.'); return; }
                                      if (window.confirm(`إلغاء سند التسديد (${formatMoney(pay.amount)})؟\nسيعود المبلغ إلى دين الزبون.`)) voidPayment(pay.id);
                                    }}
                                    className="px-2 py-1 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                                  >↩ إلغاء</button>
                                  </>
                                )}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              </>
              )}

            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                onClick={() => setIsStatementOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-lg transition"
              >
                إغلاق الكشف
              </button>
            </div>

          </div>
        </div>
      )}

      {stmtPrintOpen && selectedCustomer && (
        <CustomerStatementPrint customer={selectedCustomer} initialFrom={periodFrom} initialTo={periodTo} onClose={() => setStmtPrintOpen(false)} />
      )}

      {/* Modal 2: Record Payment / Debt Settlement (تسجيل سند قبض وسداد دين) */}
      {voucher && <VoucherPrint data={voucher} onClose={() => setVoucher(null)} />}
      {isPaymentModalOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-slate-900">تسجيل سند تسديد دين</h3>
                <p className="text-xs text-slate-500">الزبون: {selectedCustomer.name}</p>
              </div>
              <button
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {recentReceipt ? (
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
                  <CheckCircle className="w-7 h-7" />
                </div>
                <div>
                  <h4 className="font-black text-lg text-slate-900">تم تسجيل السداد بنجاح!</h4>
                  <p className="text-xs text-slate-500 mt-1">
                    سند قبض رقم: <strong className="font-mono text-slate-800">{recentReceipt.receiptNumber}</strong>
                  </p>
                </div>

                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-2 text-right">
                  <div className="flex justify-between">
                    <span>المبلغ المسدد:</span>
                    <strong className="text-emerald-700 font-bold">{formatMoney(recentReceipt.amount)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>المتبقي في ذمة الزبون الآن:</span>
                    {(() => {
                      const liveDebt = customers.find((c) => c.id === selectedCustomer.id)?.totalDebt ?? selectedCustomer.totalDebt;
                      return <strong className={`font-bold ${liveDebt < 0 ? 'text-emerald-600' : 'text-amber-800'}`}>{formatMoney(liveDebt)}</strong>;
                    })()}
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      const live = customers.find((c) => c.id === selectedCustomer.id)?.totalDebt ?? selectedCustomer.totalDebt;
                      openPayVoucher(recentReceipt, live);
                    }}
                    className="flex-1 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center justify-center gap-1.5 transition"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة وصل القبض</span>
                  </button>
                  <button
                    onClick={() => setIsPaymentModalOpen(false)}
                    className="flex-1 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition"
                  >
                    تم
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRecordPaymentSubmit} className="p-6 space-y-4">
                {paymentError && (
                  <div className="bg-rose-50 border border-rose-300 text-rose-800 p-2.5 rounded-xl text-xs font-bold">
                    {paymentError}
                  </div>
                )}
                
                <BranchDebtTarget customer={selectedCustomer} enabled={(settings as any).showBranchesTab === true && !localStorage.getItem('parent_client_session')} onChange={setDebtTarget} />
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs flex justify-between items-center text-amber-900">
                  <span>الدين الحالي المستحق:</span>
                  <span className={`font-black text-sm ${selectedCustomer.totalDebt < 0 ? 'text-emerald-600' : ''}`}>{formatMoney(selectedCustomer.totalDebt)}</span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    المبلغ المسدد نقداً <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min="1"
                      value={paymentAmount}
                      onChange={(e) =>
                        setPaymentAmount(e.target.value === '' ? '' : parseFloat(e.target.value))
                      }
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-base font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
                      autoFocus
                    />
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      {settings.currency}
                    </span>
                  </div>
                  {Number(paymentAmount) > Math.max(0, Number(selectedCustomer.totalDebt) || 0) && (settings.debtOverpayMode || 'warn') !== 'off' && (
                    <div className="mt-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1" data-testid="pay-over-warn">
                      ⚠️ أكبر من الدين المستحق بمقدار {formatMoney(Number(paymentAmount) - Math.max(0, Number(selectedCustomer.totalDebt) || 0))}
                    </div>
                  )}
                </div>

                <PaymentEmployeeField value={payEmp} onChange={setPayEmp} />

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ملاحظات سند القبض
                  </label>
                  <input
                    type="text"
                    value={paymentNotes}
                    onChange={(e) => setPaymentNotes(e.target.value)}
                    placeholder="مثال: تسديد دفعة نقدية، حوالة، شيك..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsPaymentModalOpen(false)}
                    className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition"
                  >
                    تأكيد السداد وتخفيض الدين
                  </button>
                </div>

              </form>
            )}

          </div>
        </div>
      )}

      {/* إضافة دين بمبلغ محدد */}
      {payInv && <InvoicePayModal invoice={payInv} onClose={() => setPayInv(null)} />}
      {multiPayFor && <MultiInvoicePayModal customer={multiPayFor} onClose={() => setMultiPayFor(null)} />}

      {debtFor && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setDebtFor(null); }}>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-slate-900">إضافة دين بمبلغ محدد</h3>
                <p className="text-xs text-slate-500">الزبون: {debtFor.name} · الدين الحالي: {formatMoney(debtFor.totalDebt)}</p>
              </div>
              <button onClick={() => setDebtFor(null)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 transition"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={submitManualDebt} className="p-5 space-y-4">
              {debtError && <p className="text-xs font-bold text-rose-600 bg-rose-50 rounded-lg px-3 py-2">{debtError}</p>}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">مبلغ الدين المضاف ({settings.currency})</label>
                <input type="number" min="1" value={debtAmount} onChange={(e) => setDebtAmount(e.target.value)} placeholder="0" autoFocus className="w-full px-3 py-2 text-base font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500 bg-white" />
                {parseFloat(debtAmount) > 0 && <p className="text-[11px] text-slate-500 mt-1">الدين بعد الإضافة: <b className="text-rose-700">{formatMoney((Number(debtFor.totalDebt) || 0) + parseFloat(debtAmount))}</b></p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات (سبب الدين)</label>
                <input type="text" value={debtNotes} onChange={(e) => setDebtNotes(e.target.value)} placeholder="مثال: سلفة، دين قديم، بضاعة خارج البرنامج..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500" />
              </div>
              <PaymentEmployeeField value={debtEmp} onChange={setDebtEmp} label="اسم الموظف الذي أضاف الدين" />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setDebtFor(null)} className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition">إلغاء</button>
                <button type="submit" className="flex-1 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-sm transition">تأكيد وإضافة الدين</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Add New Customer */}
      {isAddCustomerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">إضافة زبون جديد</h3>
              <button
                onClick={() => setIsAddCustomerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomerSubmit} className="p-6 space-y-4">
              {newCustError && (
                <div className="bg-rose-50 border border-rose-300 text-rose-800 p-2.5 rounded-xl text-xs font-bold">
                  {newCustError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم الزبون / الشركة <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="مثال: علي محمد، مكتب السلام للمقاولات..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رقم الهاتف
                </label>
                <input
                  type="text"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="07XXXXXXXXX"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  العنوان / المنطقة
                </label>
                <input
                  type="text"
                  value={newCustAddress}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  placeholder="مثال: بغداد - المنصور"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رصيد دين سابق (إن وجد)
                </label>
                <input
                  type="number"
                  min="0"
                  value={newCustInitialDebt}
                  onChange={(e) =>
                    setNewCustInitialDebt(e.target.value === '' ? '' : parseFloat(e.target.value))
                  }
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات
                </label>
                <textarea
                  rows={2}
                  value={newCustNotes}
                  onChange={(e) => setNewCustNotes(e.target.value)}
                  placeholder="ملاحظات حول سداد العميل وتعامله..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddCustomerOpen(false)}
                  className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition"
                >
                  حفظ الزبون
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

      {infoFor && (
        <div className="fixed inset-0 z-[120] bg-black/50 flex items-center justify-center p-4" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) setInfoFor(null); }}>
          <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 shadow-2xl" data-testid="cust-info-modal">
            <div className="flex items-center justify-between"><b className="text-base text-slate-900">معلومات الزبون</b><button onClick={() => setInfoFor(null)} className="text-slate-400">✕</button></div>
            {([['name', 'الاسم'], ['phone', 'رقم الهاتف'], ['whatsappPhone', 'رقم واتساب (إن اختلف)'], ['address', 'العنوان'], ['reserveCode', 'رمز الزبون لقارئ الأسعار']] as const).map(([k, label]) => (
              <label key={k} className="block text-xs font-bold text-slate-700">{label}
                <input data-testid={'ci-' + k} value={(infoForm as any)[k]} onChange={(e) => setInfoForm({ ...infoForm, [k]: e.target.value })} dir={k === 'name' || k === 'address' ? 'rtl' : 'ltr'} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white text-slate-900 font-normal" />
              </label>))}
            <label className="block text-xs font-bold text-slate-700">تاريخ الميلاد {ageFromBirth(infoForm.birthDate) !== null && <span className="text-emerald-700">(العمر: {ageFromBirth(infoForm.birthDate)} سنة)</span>}
              <input type="date" data-testid="ci-birthDate" max={new Date().toISOString().slice(0, 10)} value={infoForm.birthDate} onChange={(e) => setInfoForm({ ...infoForm, birthDate: e.target.value })} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white text-slate-900 font-normal" />
            </label>
            {(infoFor.loyaltyPoints || 0) > 0 && <div className="text-[11px] text-slate-500">⭐ نقاط الولاء: <b>{fmtPoints(infoFor.loyaltyPoints || 0)}</b></div>}
            <label className="block text-xs font-bold text-slate-700">ملاحظات
              <textarea data-testid="ci-notes" rows={3} value={infoForm.notes} onChange={(e) => setInfoForm({ ...infoForm, notes: e.target.value })} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white text-slate-900 font-normal" />
            </label>
            <div className="text-[11px] text-slate-500">الدين الحالي: <b>{formatMoney(infoFor.totalDebt)}</b> (يُعدَّل بالسداد أو إضافة الدين)</div>
            <div className="flex gap-2">
              <button data-testid="ci-save" disabled={!infoForm.name.trim()} onClick={() => {
                const code = infoForm.reserveCode.trim();
                if (code && customers.some((x) => x.id !== infoFor.id && x.reserveCode === code)) { alert('هذا الرمز مستخدم لزبون آخر'); return; }
                updateCustomer(infoFor.id, { name: infoForm.name.trim(), phone: infoForm.phone.trim(), whatsappPhone: infoForm.whatsappPhone.trim() || undefined, address: infoForm.address.trim() || undefined, notes: infoForm.notes.trim() || undefined, reserveCode: code || undefined, birthDate: infoForm.birthDate || undefined });
                setInfoFor(null);
              }} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-black text-sm disabled:opacity-40">حفظ التعديل</button>
              <button onClick={() => setInfoFor(null)} className="px-5 rounded-xl bg-slate-100 font-bold text-sm">إلغاء</button>
            </div>
          </div>
        </div>
      )}
      {waCustomer && (
        <CustomerWhatsAppModal customer={waCustomer} onClose={() => setWaCustomer(null)} />
      )}
      {telegramCustomer && (
        <CustomerTelegramModal customer={telegramCustomer} onClose={() => setTelegramCustomer(null)} />
      )}
      {showBranchDebts && <BranchDebtsModal onClose={() => setShowBranchDebts(false)} />}
      {showAging && <DebtAgingModal onClose={() => setShowAging(false)} />}
      {showOverdue && <OverdueRemindersModal onClose={() => setShowOverdue(false)} />}
      <CustomerImportModal isOpen={isImportOpen} onClose={() => setIsImportOpen(false)} />
      {returnInvoiceId && <ReturnItemsModal initialInvoiceId={returnInvoiceId} onClose={() => setReturnInvoiceId(null)} />}
    </div>
  );
};

import React, { useState, useMemo } from 'react';
import { soldPieces } from '../utils/soldPieces';
import { inPeriod } from '../utils/expenses';
import { incomeProfitOf } from '../utils/income';
import { ReportsInsights } from './ReportsInsights';
import { useApp } from '../context/AppContext';
import { EmployeeReportsModal } from './EmployeeReportsModal';
import { DateTimeField } from './DateTimeField';
import { inDateTimeRange } from '../utils/dateTime';
import { 
  TrendingUp, 
  DollarSign, 
  CreditCard, 
  Boxes, 
  ShoppingBag, 
  Users, 
  ArrowUpRight, 
  Calendar,
  Award,
  Lock
} from 'lucide-react';

export const ReportsView: React.FC = () => {
  const { 
    products, 
    invoices, 
    customers, 
    payments, 
    formatMoney, 
    settings,
    hasPermission,
    openSessionModal
  } = useApp();

  const [empReportOpen, setEmpReportOpen] = useState(false);
  const [timeFilter, setTimeFilter] = useState<'today' | 'week' | 'month' | 'year' | 'all' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showAllSold, setShowAllSold] = useState(false);
  const [soldSearch, setSoldSearch] = useState('');
  const [deductPayroll, setDeductPayroll] = useState<boolean>(() => { try { return localStorage.getItem('rep_deduct_payroll') === '1'; } catch { return false; } });

  if (!hasPermission('canViewReports')) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto my-12 space-y-4 shadow-sm" dir="rtl">
        <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
          <Lock className="w-8 h-8" />
        </div>
        <h3 className="text-base font-extrabold text-slate-900">سجل الأرباح والتقارير المالية مقفل</h3>
        <p className="text-xs text-slate-500 leading-relaxed">
          يتطلب الاطلاع على هوامش الأرباح والتقارير المالية الدخول بجلسة الأدمن (المدير العام) باستخدام كلمة المرور.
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

  // Filter invoices by time
  const filteredInvoices = useMemo(() => {
    const now = new Date();
    return invoices.filter((inv) => {
      const invDate = new Date(inv.date);
      if (timeFilter === 'custom') {
        // من بداية يوم "من" إلى نهاية يوم "إلى" (بالتوقيت المحلي)، وأي طرف فارغ = مفتوح
        return inDateTimeRange(invDate, fromDate, toDate);
      }
      if (timeFilter === 'today') {
        return invDate.toDateString() === now.toDateString();
      }
      if (timeFilter === 'week') {
        const weekAgo = new Date();
        weekAgo.setDate(now.getDate() - 7);
        return invDate >= weekAgo;
      }
      if (timeFilter === 'year') {
        return invDate.getFullYear() === now.getFullYear();
      }
      if (timeFilter === 'month') {
        return (
          invDate.getMonth() === now.getMonth() &&
          invDate.getFullYear() === now.getFullYear()
        );
      }
      return true;
    });
  }, [invoices, timeFilter, fromDate, toDate]);

  // Financial aggregates
  const totalSales = filteredInvoices.reduce((sum, i) => sum + i.total, 0);
  const totalCost = filteredInvoices.reduce((sum, i) => sum + i.totalCost, 0);
  const totalNetProfit = filteredInvoices.reduce((sum, i) => sum + i.netProfit, 0);
  const profitMarginPercent = totalCost > 0 ? ((totalNetProfit / totalCost) * 100).toFixed(1) : '0';

  // المصروفات ضمن نفس الفترة
  const expensesAffect = (settings as any).expensesAffectProfit !== false;
  const periodExpenses = (((settings as any).expenses || []) as { date: string; amount: number }[])
    .filter((x) => inPeriod(x.date, timeFilter, fromDate, toDate))
    .reduce((s, x) => s + (Number(x.amount) || 0), 0);

  // رواتب الموظفين المسددة فعلاً ضمن الفترة (دفعة الصرف + الدفعات اللاحقة، كلٌّ بتاريخها)
  const payrollRuns = (((settings as any).accounting?.payrolls || []) as import('../types').PayrollRun[]);
  const periodPayroll = payrollRuns.reduce((s, r) => s
    + (inPeriod(r.date, timeFilter, fromDate, toDate) ? Number(r.paid) || 0 : 0)
    + (r.later || []).filter((l) => inPeriod(l.date, timeFilter, fromDate, toDate)).reduce((x, l) => x + (Number(l.amount) || 0), 0), 0);

  // الواردات ضمن نفس الفترة (الربح المحتسب منها يُضاف إلى صافي الربح)
  const periodIncomeList = (((settings as any).incomes || []) as import('../types').IncomeEntry[]).filter((x) => inPeriod(x.date, timeFilter, fromDate, toDate));
  const periodIncomes = periodIncomeList.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const periodIncomeProfit = periodIncomeList.reduce((s, x) => s + incomeProfitOf(x), 0);

  // Direct vs Credit breakdown
  const directInvoices = filteredInvoices.filter((i) => i.type === 'direct');
  const creditInvoices = filteredInvoices.filter((i) => i.type === 'credit');

  const directSalesTotal = directInvoices.reduce((sum, i) => sum + i.total, 0);
  const creditSalesTotal = creditInvoices.reduce((sum, i) => sum + i.total, 0);

  const directPercent = totalSales > 0 ? ((directSalesTotal / totalSales) * 100).toFixed(0) : '0';
  const creditPercent = totalSales > 0 ? ((creditSalesTotal / totalSales) * 100).toFixed(0) : '0';

  // Inventory valuation
  const inventoryCostValuation = products.reduce((sum, p) => sum + p.costPrice * p.stock, 0);
  const inventoryRetailValuation = products.reduce((sum, p) => sum + p.retailPrice * p.stock, 0);
  const inventoryUnrealizedProfit = inventoryRetailValuation - inventoryCostValuation;

  // Total Market Debt
  const totalMarketDebt = customers.reduce((sum, c) => sum + Math.max(0, c.totalDebt), 0);

  // Top selling products calculation
  const productSalesMap = useMemo(() => {
    const map: { [prodId: string]: { name: string; quantity: number; revenue: number; profit: number } } = {};

    filteredInvoices.forEach((inv) => {
      inv.items.forEach((item) => {
        if (!map[item.productId]) {
          map[item.productId] = {
            name: item.productName,
            quantity: 0,
            revenue: 0,
            profit: 0,
          };
        }
        map[item.productId].quantity += soldPieces(item);
        map[item.productId].revenue += item.total;
        map[item.productId].profit += item.total - item.costPrice * item.quantity;
      });
    });

    return Object.values(map).sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue);
  }, [filteredInvoices]);

  // البحث عن مادة ضمن الفترة المحددة (تحتفظ بترتيبها العام حسب الكمية المباعة)
  const soldSearchTerm = soldSearch.trim().toLowerCase();
  const rankedSales = useMemo(() => productSalesMap.map((item, i) => ({ ...item, rank: i + 1 })), [productSalesMap]);
  const searchedSales = useMemo(
    () => (soldSearchTerm ? rankedSales.filter(r => (r.name || '').toLowerCase().includes(soldSearchTerm)) : rankedSales),
    [rankedSales, soldSearchTerm]
  );
  const searchedQty = searchedSales.reduce((sum, r) => sum + r.quantity, 0);

  return (
    <div className="space-y-6">
      
      {/* Time filter segmented control */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">تقرير المبيعات وصافي الأرباح</h2>
          <p className="text-xs text-slate-400">تحليل دقيق بناءً على فرق أسعار الجملة وسعر البيع</p>
          {hasPermission('canViewEmployeeReports') && <button type="button" data-testid="open-emp-report-r" onClick={() => setEmpReportOpen(true)} className="mt-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-bold cursor-pointer">👥 تقارير الموظفين</button>}
          {empReportOpen && <EmployeeReportsModal onClose={() => setEmpReportOpen(false)} />}
        </div>

        <div className="flex items-center bg-slate-100 p-1 rounded-lg text-xs font-semibold">
          <button
            onClick={() => setTimeFilter('today')}
            className={`px-3 py-1.5 rounded-md transition ${
              timeFilter === 'today' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            اليوم
          </button>
          <button
            onClick={() => setTimeFilter('week')}
            className={`px-3 py-1.5 rounded-md transition ${
              timeFilter === 'week' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            آخر 7 أيام
          </button>
          <button
            onClick={() => setTimeFilter('month')}
            className={`px-3 py-1.5 rounded-md transition ${
              timeFilter === 'month' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            هذا الشهر
          </button>
          <button
            onClick={() => setTimeFilter('year')}
            className={`px-3 py-1.5 rounded-md transition ${
              timeFilter === 'year' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            هذه السنة
          </button>
          <button
            onClick={() => setTimeFilter('all')}
            className={`px-3 py-1.5 rounded-md transition ${
              timeFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            كامل الفترة
          </button>
          <button
            onClick={() => setTimeFilter('custom')}
            className={`px-3 py-1.5 rounded-md transition ${
              timeFilter === 'custom' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            فترة محددة
          </button>
        </div>
      </div>

      {timeFilter === 'custom' && (
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
          <label className="flex items-center gap-2">
            من تاريخ
            <DateTimeField
              value={fromDate}
              max={toDate || undefined}
              onChange={setFromDate}
              className="border border-slate-300 rounded-lg px-2 py-1.5 bg-white text-slate-900"
            />
          </label>
          <label className="flex items-center gap-2">
            إلى تاريخ
            <DateTimeField
              value={toDate}
              min={fromDate || undefined}
              onChange={setToDate}
              className="border border-slate-300 rounded-lg px-2 py-1.5 bg-white text-slate-900"
            />
          </label>
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => { setFromDate(''); setToDate(''); }}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600"
            >
              مسح التواريخ
            </button>
          )}
          <span className="text-slate-400 font-normal">
            النتائج تشمل اليومين المحددين كاملين. اترك أحدهما فارغاً لفترة مفتوحة.
          </span>
        </div>
      )}

      {/* Main KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Total Sales */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>إجمالي المبيعات</span>
            <ShoppingBag className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {formatMoney(totalSales)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            من {filteredInvoices.length} قائمة تم إنشاؤها
          </div>
        </div>

        {/* Cost of Goods Sold */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>تكلفة البضاعة المباعة (جملة)</span>
            <Boxes className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-700">
            {formatMoney(totalCost)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            سعر شراء المواد التي بيعت
          </div>
        </div>

        {/* Net Profit */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs text-emerald-800 mb-1 font-bold">
            <span>صافي الأرباح المحققة</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700">
            {formatMoney(totalNetProfit)}
          </div>
          <div className="text-[11px] text-emerald-800 font-semibold mt-1">
            نسبة هامش الربح: {profitMarginPercent}%
          </div>
        </div>

        {/* Market Debt */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs text-amber-800 mb-1 font-bold">
            <span>ديون البيع الآجل بالسوق</span>
            <CreditCard className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-700">
            {formatMoney(totalMarketDebt)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            مستحقة لدى الزبائن لم تُسدد
          </div>
        </div>

      </div>

      {periodIncomes > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" data-testid="reports-incomes">
          <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-xs">
            <div className="text-xs text-emerald-800 font-bold mb-1">الواردات في هذه الفترة</div>
            <div className="text-2xl font-black text-emerald-700">{formatMoney(periodIncomes)}</div>
            <div className="text-[11px] text-slate-500 mt-1">منها محتسب أرباحاً: {formatMoney(periodIncomeProfit)}</div>
          </div>
          {periodIncomeProfit > 0 && (
            <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-xs">
              <div className="text-xs text-emerald-800 font-bold mb-1">الربح مع أرباح الواردات</div>
              <div className="text-2xl font-black text-emerald-700">{formatMoney(totalNetProfit + periodIncomeProfit)}</div>
              <div className="text-[11px] text-slate-500 mt-1">{formatMoney(totalNetProfit)} + {formatMoney(periodIncomeProfit)}{expensesAffect && periodExpenses > 0 ? ` − مصروفات ${formatMoney(periodExpenses)} = ${formatMoney(totalNetProfit + periodIncomeProfit - periodExpenses)}` : ''}</div>
            </div>
          )}
        </div>
      )}

      {periodExpenses > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white p-4 rounded-xl border border-rose-200 shadow-xs">
            <div className="text-xs text-rose-800 font-bold mb-1">المصروفات في هذه الفترة</div>
            <div className="text-2xl font-black text-rose-700">{formatMoney(periodExpenses)}</div>
            <div className="text-[11px] text-slate-500 mt-1">{expensesAffect ? 'تُخصم من الأرباح' : 'لا تُخصم من الأرباح (حسب إعداد قسم المصروفات)'}</div>
          </div>
          {expensesAffect && (
            <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-xs">
              <div className="text-xs text-emerald-800 font-bold mb-1">صافي الربح بعد المصروفات</div>
              <div className={`text-2xl font-black ${totalNetProfit + periodIncomeProfit - periodExpenses >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatMoney(totalNetProfit + periodIncomeProfit - periodExpenses)}</div>
              <div className="text-[11px] text-slate-500 mt-1">{formatMoney(totalNetProfit)}{periodIncomeProfit > 0 ? ` + ${formatMoney(periodIncomeProfit)}` : ''} − {formatMoney(periodExpenses)}</div>
            </div>
          )}
        </div>
      )}

      {payrollRuns.length > 0 && (
        <div className="bg-white p-4 rounded-xl border border-violet-200 shadow-xs space-y-2" data-testid="payroll-deduct">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-800 cursor-pointer">
            <input data-testid="payroll-deduct-chk" type="checkbox" checked={deductPayroll} onChange={(e) => { setDeductPayroll(e.target.checked); try { localStorage.setItem('rep_deduct_payroll', e.target.checked ? '1' : '0'); } catch {} }} className="w-4 h-4 accent-violet-600" />
            خصم رواتب الموظفين المسددة في هذه الفترة من الأرباح
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-violet-50 border border-violet-100 p-3"><div className="text-violet-800 font-bold mb-1">رواتب مسددة في الفترة</div><div className="text-lg font-black text-violet-700" data-testid="payroll-period">{formatMoney(periodPayroll)}</div></div>
            {deductPayroll && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-3"><div className="text-emerald-800 font-bold mb-1">صافي الربح بعد الرواتب{expensesAffect && periodExpenses > 0 ? ' والمصروفات' : ''}</div>
                <div className={`text-lg font-black ${totalNetProfit + periodIncomeProfit - (expensesAffect ? periodExpenses : 0) - periodPayroll >= 0 ? 'text-emerald-700' : 'text-rose-700'}`} data-testid="payroll-net">{formatMoney(totalNetProfit + periodIncomeProfit - (expensesAffect ? periodExpenses : 0) - periodPayroll)}</div>
                <div className="text-[11px] text-slate-500 mt-1">{formatMoney(totalNetProfit)}{periodIncomeProfit > 0 ? ` + ${formatMoney(periodIncomeProfit)}` : ''}{expensesAffect && periodExpenses > 0 ? ` − ${formatMoney(periodExpenses)}` : ''} − {formatMoney(periodPayroll)}</div></div>)}
          </div>
          {deductPayroll && <p className="text-[11px] text-slate-500">إن كنت تسجّل الرواتب أيضاً كمصروف ثابت فقد تُخصم مرتين؛ اختر إحدى الطريقتين.</p>}
        </div>
      )}

      {/* Breakdown: Direct vs Credit Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Direct vs Credit Sales Breakdown */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <h3 className="font-bold text-sm text-slate-900">
            مقارنة نوع المبيعات: بيع مباشر (نقدي) مقابل بيع آجل (دين)
          </h3>

          <div className="space-y-3">
            {/* Direct */}
            <div>
              <div className="flex justify-between text-xs font-bold mb-1">
                <span className="text-emerald-800 flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                  البيع المباشر (نقدي): {formatMoney(directSalesTotal)}
                </span>
                <span className="text-slate-500">{directPercent}% ({directInvoices.length} قائمة)</span>
              </div>
              <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-500"
                  style={{ width: `${directPercent}%` }}
                />
              </div>
            </div>

            {/* Credit */}
            <div>
              <div className="flex justify-between text-xs font-bold mb-1">
                <span className="text-amber-800 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-amber-600" />
                  البيع الآجل (دين): {formatMoney(creditSalesTotal)}
                </span>
                <span className="text-slate-500">{creditPercent}% ({creditInvoices.length} قائمة)</span>
              </div>
              <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 rounded-full transition-all duration-500"
                  style={{ width: `${creditPercent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200 text-xs text-slate-600 space-y-1">
            <p>
              💡 <strong>نصيحة مالية:</strong> نسبة البيع المباشر النقدية تضمن سيولة يومية لتسديد أثمان البضائع بسعر الجملة، بينما البيع الآجل يتطلب متابعة تواريخ الاستحقاق لتفادي ركود الديون.
            </p>
          </div>
        </div>

        {/* Current Inventory Valuation */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <h3 className="font-bold text-sm text-slate-900">
            تقييم ورأس مال المخزون الحالي
          </h3>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
              <span className="text-slate-500 block mb-1">رأس المال بالمخزن (تكلفة الجملة)</span>
              <strong className="text-base font-bold text-slate-900">
                {formatMoney(inventoryCostValuation)}
              </strong>
            </div>

            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
              <span className="text-slate-500 block mb-1">القيمة الإجمالية (سعر البيع)</span>
              <strong className="text-base font-bold text-slate-900">
                {formatMoney(inventoryRetailValuation)}
              </strong>
            </div>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-lg flex items-center justify-between text-xs">
            <div>
              <span className="font-bold text-emerald-900 block">إجمالي الربح المجمد بالمخزن:</span>
              <span className="text-emerald-700 text-[11px]">يتحقق بالكامل عند تصريف جميع المواد</span>
            </div>
            <strong className="text-lg font-black text-emerald-800">
              +{formatMoney(inventoryUnrealizedProfit)}
            </strong>
          </div>
        </div>

      </div>

      {/* Top Selling Materials Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-500" />
            <h3 className="font-bold text-sm text-slate-900">{showAllSold ? 'كل المواد المباعة في الفترة المحددة' : 'المواد الأكثر مبيعاً وتحقيقاً للأرباح'}</h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 hidden sm:inline">
              مرتبة حسب الكمية المباعة
            </span>
            {productSalesMap.length > 10 && !soldSearchTerm && (
              <button
                type="button"
                onClick={() => setShowAllSold(v => !v)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition cursor-pointer"
              >
                {showAllSold ? 'عرض أول 10 فقط' : `عرض كل المواد المباعة (${productSalesMap.length})`}
              </button>
            )}
          </div>
        </div>

        <div className="p-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={soldSearch}
            onChange={(e) => setSoldSearch(e.target.value)}
            placeholder="ابحث عن مادة لمعرفة كميتها المباعة في الفترة المحددة..."
            className="flex-1 min-w-[180px] bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
          />
          {soldSearchTerm && (
            <>
              <span className="text-xs font-bold text-slate-700">
                {searchedSales.length} مادة · إجمالي الكمية المباعة: {searchedQty}
              </span>
              <button
                type="button"
                onClick={() => setSoldSearch('')}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 text-slate-600"
              >
                مسح
              </button>
            </>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-100 font-bold text-slate-700 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 w-12 text-center">الترتيب</th>
                <th className="py-2.5 px-4">اسم المادة</th>
                <th className="py-2.5 px-4 text-center">الكمية المباعة</th>
                <th className="py-2.5 px-4">إجمالي الإيرادات</th>
                <th className="py-2.5 px-4 text-emerald-800">صافي الربح المحقق</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {searchedSales.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    {soldSearchTerm ? 'لم تُبَع هذه المادة في الفترة المحددة' : 'لا توجد بيانات مبيعات في الفترة المحددة'}
                  </td>
                </tr>
              ) : (
                (showAllSold || soldSearchTerm ? searchedSales : searchedSales.slice(0, 10)).map((item) => (
                  <tr key={item.rank} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-center font-bold text-slate-400">
                      {item.rank}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900">
                      {item.name}
                    </td>
                    <td className="py-2.5 px-4 text-center font-bold text-slate-700">
                      {item.quantity}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900">
                      {formatMoney(item.revenue)}
                    </td>
                    <td className="py-2.5 px-4 font-extrabold text-emerald-700">
                      +{formatMoney(item.profit)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ReportsInsights />

    </div>
  );
};

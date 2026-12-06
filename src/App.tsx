import React, { useState, useEffect, useRef } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/Header';
import WhatsAppAutoPrompt from './components/WhatsAppAutoPrompt';
import { Navigation, TabType } from './components/Navigation';
import ModernHome from './components/ModernHome';
import ModernDock from './components/ModernDock';
import { TelegramBackupRunner } from './components/TelegramBackup';
import { LocalBackupRunner } from './components/LocalBackup';
import { isModernMode, useModernMode } from './utils/modernMode';
import { isDeskMode, useDeskMode } from './utils/uiMode';
import CatalogContributor from './components/CatalogContributor';
import { POSView } from './components/POSView';
import { InventoryView } from './components/InventoryView';
import { InvoicesView } from './components/InvoicesView';
import { CustomersView } from './components/CustomersView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { ShiftsView } from './components/ShiftsView';
import { SalesRepsView } from './components/SalesRepsView';
import { SuppliersView } from './components/SuppliersView';
import { ExpensesView } from './components/ExpensesView';
import { AccountingView } from './components/AccountingView';
import EmployeesView from './components/EmployeesView';
import ReservationsPanel from './components/ReservationsPanel';
import { useCheckerPlus } from './components/CheckerPlusSettings';
import { startReservations, syncCustomerCodes, setReservationsCloud } from './utils/reservations';
import { getShopCloudCfg } from './utils/shopCloud';
import StaffAttendanceView from './components/StaffAttendanceView';
import { offerInfoFor } from './utils/promotions';
import { OffersView } from './components/OffersView';
import { ProductModal } from './components/ProductModal';
import { InvoicePrintModal } from './components/InvoicePrintModal';
import { InvoiceEditModal } from './components/InvoiceEditModal';
import { SupervisorApprovalModal } from './components/SupervisorApprovalModal';
import { GlobalBarcodeListener } from './components/GlobalBarcodeListener';
import { DebtAutoReminder } from './components/DebtAutoReminder';
import { ZeroSelectOnFocus } from './components/ZeroSelectOnFocus';
import { SessionSwitchModal } from './components/SessionSwitchModal';
import { StartShiftModal } from './components/StartShiftModal';
import { EndShiftModal } from './components/EndShiftModal';
import { ShiftDetailsModal } from './components/ShiftDetailsModal';
import { SessionBadgeButton } from './components/SessionBadgeButton';
import { ShiftHeaderButton } from './components/ShiftHeaderButton';
import { AuthView } from './components/AuthView';
import { SplashScreen } from './components/SplashScreen';
import { CustomerPriceChecker } from './components/CustomerPriceChecker';
import { Product, Invoice } from './types';
import { AndroidTopBar, AndroidBottomNav } from './components/AndroidShell';
import { isAndroidNative } from './utils/platform';
import { Boxes, FileText, Users, BarChart3, Settings, ArrowRight, Clock, Briefcase, Tag } from 'lucide-react';

const MainContent: React.FC = () => {
  const { 
    products, 
    settings, 
    currentUser, 
    authLoading, 
    sessionRole, 
    hasPermission, 
    activeShift, 
    selectedShiftForDetails, 
    setSelectedShiftForDetails, 
    storeFeatures,
    featureOn
  } = useApp();
  const plus = useCheckerPlus();
  const customersAll: any[] = (useApp() as any).customers || [];
  // استعلام الحجوزات + رفع رموز الزبائن للسحابة (فقط عند تفعيل الميزة)
  useEffect(() => { const sc = plus.uid ? getShopCloudCfg(plus.uid) : null; setReservationsCloud(sc && sc.enabled ? { url: sc.url, key: sc.anonKey } : null); startReservations(plus.on && plus.uid ? plus.uid : null); return () => startReservations(null); }, [plus.on, plus.uid]);
  const codesSig = JSON.stringify(customersAll.filter(c => c.reserveCode).map(c => [c.reserveCode, c.name, c.phone, c.address || '']));
  useEffect(() => {
    if (!plus.on || !plus.uid) return;
    const t = setTimeout(() => { const sc = getShopCloudCfg(plus.uid!); setReservationsCloud(sc && sc.enabled ? { url: sc.url, key: sc.anonKey } : null); void syncCustomerCodes(plus.uid!, (JSON.parse(codesSig) as string[][]).map(a => ({ code: a[0], name: a[1], phone: a[2], address: a[3] }))).catch(() => {}); }, 1500);
    return () => clearTimeout(t);
  }, [codesSig, plus.on, plus.uid]);

  useEffect(() => { const h = (e: any) => { if (e?.detail) setActiveTab(e.detail as TabType); }; window.addEventListener('mufakir:goto', h); return () => window.removeEventListener('mufakir:goto', h); }, []);

  const [isGuest, setIsGuest] = useState(false);
  // 1. فحص هل النافذة المفتوحة حالياً هي نافذة منفصلة مستقلة عبر فحص standalone=true بدقة
  const [isStandaloneWindow, setIsStandaloneWindow] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    return hash.includes('standalone=true') || search.includes('standalone=true');
  });

  // 2. قراءة القسم المطلوب عرضه ودعم كافة الخانات
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    if (typeof window !== 'undefined') {
      const hash = (window.location.hash || '').toLowerCase();
      const p = new URLSearchParams(window.location.search);
      const openRoute = (p.get('open-route') || p.get('route') || '').toLowerCase();

      if (hash.includes('standalone=true') || p.has('standalone')) {
        if (hash.includes('inventory') || openRoute === 'inventory') return 'inventory';
        if (hash.includes('suppliers') || openRoute === 'suppliers') return 'suppliers';
        if (hash.includes('invoices') || openRoute === 'invoices') return 'invoices';
        if (hash.includes('shifts') || openRoute === 'shifts') return 'shifts';
        if (hash.includes('customers') || hash.includes('debts') || openRoute === 'customers' || openRoute === 'debts') return 'customers';
        if (hash.includes('sales-reps') || openRoute === 'sales-reps') return 'sales-reps';
        if (hash.includes('offers') || openRoute === 'offers') return 'offers';
        if (hash.includes('accounting') || openRoute === 'accounting') return 'accounting';
        if (hash.includes('staff-attendance') || openRoute === 'staff-attendance') return 'staff-attendance';
        if (hash.includes('employees') || openRoute === 'employees') return 'employees';
        if (hash.includes('expenses') || openRoute === 'expenses') return 'expenses';
        if (hash.includes('reports') || openRoute === 'reports') return 'reports';
        if (hash.includes('settings') || openRoute === 'settings') return 'settings';
        if (hash.includes('pos') || openRoute === 'pos') return 'pos';
      }
    }
    return (isModernMode() || isDeskMode()) ? 'home' : 'pos'; // الافتراضي للنافذة الكاملة (الرئيسية في الوضع العصري)
  });
  const modern = useModernMode();
  const desk = useDeskMode();
  useEffect(() => { if (!modern && !desk && activeTab === 'home') setActiveTab('pos'); }, [modern, desk, activeTab]);
  // اتجاه انتقال الشاشات في الوضع العصري: الدخول من الأسفل للأعلى، والخروج بنزول الشاشة للأسفل
  const prevTabRef = useRef(activeTab);
  const navDirRef = useRef<'up' | 'down'>('up');
  if (prevTabRef.current !== activeTab) {
    navDirRef.current = activeTab === 'home' ? 'down' : 'up';
    prevTabRef.current = activeTab;
  }
  const [leaving, setLeaving] = useState(false);
  const goHomeAnimated = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => { setActiveTab('home'); setLeaving(false); }, 280);
  };

  // 3. الاستماع لتغييرات المسار من Electron إذا تم تشغيل اختصار من سطح المكتب أو Hash
  useEffect(() => {
    const parseRouteString = (raw: string): TabType | null => {
      const clean = raw.toLowerCase().replace(/^[#?]/, '').split('?')[0].trim();
      if (clean === 'inventory') return 'inventory';
      if (clean === 'suppliers') return 'suppliers';
      if (clean === 'invoices') return 'invoices';
      if (clean === 'shifts') return 'shifts';
      if (clean === 'customers' || clean === 'debts') return 'customers';
      if (clean === 'sales-reps') return 'sales-reps';
      if (clean === 'offers') return 'offers';
      if (clean === 'accounting') return 'accounting';
      if (clean === 'employees') return 'employees';
      if (clean === 'staff-attendance') return 'staff-attendance';
      if (clean === 'expenses') return 'expenses';
      if (clean === 'reports') return 'reports';
      if (clean === 'settings') return 'settings';
      if (clean === 'pos') return 'pos';
      return null;
    };

    const checkRoute = async () => {
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      if (hash.includes('standalone=true') || search.includes('standalone=true')) {
        setIsStandaloneWindow(true);
        const matched = parseRouteString(hash);
        if (matched) {
          setActiveTab(matched);
        }
      }

      const electron = (window as any).electronAPI || (window as any).electron;
      if (electron && typeof electron.getInitialRoute === 'function') {
        const route = await electron.getInitialRoute();
        // فقط إذا كان هناك مسار محدد وليس التشغيل العادي 'main'
        if (route && route !== 'main' && route !== '') {
          const m = parseRouteString(route);
          if (m) {
            setActiveTab(m);
            setIsStandaloneWindow(true);
          }
        }
      }
    };
    checkRoute();

    const onHashChange = () => {
      const hash = window.location.hash || '';
      if (hash.includes('standalone=true')) {
        setIsStandaloneWindow(true);
        const matched = parseRouteString(hash);
        if (matched) {
          setActiveTab(matched);
        }
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // أي المواد لها صورة محلية على الكمبيوتر (تُخدَّم عبر الراوتر للقارئ المتقدم)
  const [imgIds, setImgIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    const el = (window as any).electronAPI || (window as any).electron;
    if (!plus.on || !el || typeof el.listProductImages !== 'function') { setImgIds(new Set()); return; }
    let dead = false; const load = () => el.listProductImages().then((l: string[]) => { if (!dead) setImgIds(new Set(l || [])); }).catch(() => {});
    load(); const t = setInterval(load, 60000); return () => { dead = true; clearInterval(t); };
  }, [plus.on]);

  // مزامنة فورية تلقائية مع سيرفر Electron المحلي عند كل تغيير في المواد أو الإعدادات
  useEffect(() => {
    if (products && products.length > 0) {
      const electron = (window as any).electronAPI || (window as any).electron;
      if (electron && typeof electron.updateLocalCatalog === 'function') {
        electron.updateLocalCatalog({
          storeName: settings?.storeName || 'المتجر',
          plus: plus.on,
          products: products.map((p: any) => ({
            pid: p.id,
            ...(plus.on && imgIds.has(p.id) ? { img: 1 } : {}),
            code: p.barcode || p.code || '',
            name: p.name || '',
            retailPrice: p.retailPrice || p.price || 0,
            currency: settings?.currency || 'د.ع',
            ...(settings?.showOfferChips === false ? {} : (() => { const o = offerInfoFor(p.id, Number(p.retailPrice) || 0, settings?.promotions); return o ? { offers: o.lines, offerTag: o.short[0], offerPrice: o.discountedPrice } : {}; })())
          }))
        });
      }
    }
  }, [products, settings?.storeName, settings?.currency, settings?.promotions, settings?.showOfferChips, plus.on, imgIds]);

  // حظر المسارات: إذا كانت الميزة معطلة من السوبر أدمن، يُمنع فتحها ويتم التحويل للبيع فوراً
  useEffect(() => {
    const isTabPermitted = () => {
      switch (activeTab) {
        case 'pos': return hasPermission('canSell');
        case 'inventory': return hasPermission('canAccessInventory');
        case 'suppliers': return hasPermission('canAccessInventory') && hasPermission('canManageSuppliers') && settings.showSuppliersTab !== false;
        case 'invoices': return hasPermission('canViewInvoices');
        case 'customers': return hasPermission('canViewCustomers');
        case 'reports': return hasPermission('canViewReports');
        case 'expenses': return hasPermission('canViewReports') && settings.showExpensesTab !== false;
        case 'accounting': return hasPermission('canViewReports') && settings.showAccountingTab !== false && featureOn('enableAccounting');
        case 'employees': return hasPermission('canAccessSettings') && settings.showStaffTab !== false && featureOn('enableStaff');
        case 'staff-attendance': return settings.showStaffTab !== false && featureOn('enableStaff');
        case 'offers': return hasPermission('canAccessInventory');
        case 'sales-reps': return storeFeatures?.enableSalesReps !== false && !!settings.enableSalesReps && hasPermission('canManageSalesReps');
        case 'shifts': return storeFeatures?.enableShifts !== false && settings.enableShifts !== false && hasPermission('canAccessShifts');
        case 'settings': return hasPermission('canAccessSettings');
        default: return true;
      }
    };

    if (!isTabPermitted()) {
      setActiveTab('pos');
    }
  }, [sessionRole, activeTab, hasPermission, storeFeatures, settings.enableShifts, settings.enableSalesReps]);

  const isMobile = settings.deviceMode === 'mobile';
  const isFullComputerMode = !isMobile && (settings.desktopLayout === 'full');
  const [deskCollapsed, setDeskCollapsed] = useState<boolean>(() => { try { return localStorage.getItem('mufakir_desk_sb') === '1'; } catch { return false; } });
  const toggleDeskSidebar = () => setDeskCollapsed((v) => { const n = !v; try { localStorage.setItem('mufakir_desk_sb', n ? '1' : '0'); } catch { /* ignore */ } return n; });
  const deskShell = desk && !isStandaloneWindow && !isFullComputerMode && !isAndroidNative;

  // ===== تطبيق الأندرويد: زر الرجوع الأصلي =====
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [backToast, setBackToast] = useState(false);
  useEffect(() => {
    if (!isAndroidNative) return;
    let remove: (() => void) | null = null;
    let lastBack = 0;
    let cancelled = false;
    (async () => {
      try {
        const { App: CapApp } = await import('@capacitor/app');
        const handle = await CapApp.addListener('backButton', () => {
          // 1) أعلى نافذة/لوحة مفتوحة تُغلق
          const overlays = Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0, [data-sheet-scrim]')).filter(
            (el) => el.getClientRects().length > 0
          );
          if (overlays.length > 0) {
            const zOf = (el: HTMLElement) => parseInt(getComputedStyle(el.closest('.fixed') || el).zIndex || '0', 10) || 0;
            const top = overlays.reduce((a, b) => (zOf(b) >= zOf(a) ? b : a));
            if (top.hasAttribute('data-sheet-scrim')) {
              top.click();
              return;
            }
            const scrim = top.querySelector<HTMLElement>('[data-sheet-scrim]');
            if (scrim) {
              scrim.click();
              return;
            }
            const buttons = Array.from(top.querySelectorAll<HTMLButtonElement>('button'));
            const closeBtn =
              buttons.find((b) => /^(إغلاق|اغلاق|إلغاء|الغاء|رجوع|تراجع)/.test((b.textContent || '').trim())) ||
              buttons.find((b) => b.querySelector('svg.lucide-x'));
            if (closeBtn) {
              closeBtn.click();
              return;
            }
            top.click();
            return;
          }
          // 2) شاشة داخلية تتعامل مع الرجوع بنفسها (مثل سلة نقطة البيع)
          const ev = new Event('android-back', { cancelable: true });
          window.dispatchEvent(ev);
          if (ev.defaultPrevented) return;
          // 3) من أي قسم إلى نقطة البيع
          if (activeTabRef.current !== 'pos') {
            setActiveTab('pos');
            return;
          }
          // 4) في نقطة البيع: ضغطتان للخروج
          const now = Date.now();
          if (now - lastBack < 2000) {
            CapApp.exitApp();
            return;
          }
          lastBack = now;
          setBackToast(true);
          setTimeout(() => setBackToast(false), 2000);
        });
        if (cancelled) handle.remove();
        else remove = () => handle.remove();
      } catch (e) {
        console.warn('back button setup skipped', e);
      }
    })();
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);

  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [initialBarcodeForNewProduct, setInitialBarcodeForNewProduct] = useState<string | undefined>(undefined);

  const [invoiceToPrint, setInvoiceToPrint] = useState<Invoice | null>(null);
  const [directInvoice, setDirectInvoice] = useState<Invoice | null>(null);
  const isPrintingRef = useRef(false);

  const [settingsInitialTab, setSettingsInitialTab] = useState<'store' | 'quick-add' | 'pricing' | 'security' | 'sessions' | 'telegram' | 'all'>('store');

  const handleOpenNewProduct = (initialBarcode?: string) => {
    setProductToEdit(null);
    setInitialBarcodeForNewProduct(typeof initialBarcode === 'string' ? initialBarcode : undefined);
    setIsProductModalOpen(true);
  };

  const handleOpenEditProduct = (prod: Product) => {
    setProductToEdit(prod);
    setIsProductModalOpen(true);
  };

  const handleInvoiceCreated = (invoice: Invoice, andPrint: boolean) => {
    if (!andPrint) return;
    const canDirectPrint = storeFeatures?.enableDirectPrint !== false && settings.directPrintEnabled;
    if (canDirectPrint) {
      if (isPrintingRef.current) return;
      setInvoiceToPrint(null);
      setDirectInvoice(invoice);
    } else {
      setDirectInvoice(null);
      setInvoiceToPrint(invoice);
    }
  };

  useEffect(() => {
    if (!directInvoice || isPrintingRef.current) return;
    isPrintingRef.current = true;
    let isMounted = true;

    const executeSilentPrint = async () => {
      const paperSize = settings.printerPaperSize || (settings.printFormat === 'thermal' ? 'thermal80' : 'a4');
      const pageSize = paperSize === 'a4' ? 'A4' : paperSize === 'thermal58' ? '58mm' : '80mm';

      const electronBridge = (window as any).electronAPI || (window as any).electron;
      if (typeof window !== 'undefined' && electronBridge) {
        try {
          if (typeof electronBridge.printDirect === 'function') {
            await electronBridge.printDirect({
              silent: true,
              deviceName: (settings as any).selectedPrinterName || '',
              paperSize,
              pageSize,
            });
          } else if (typeof electronBridge.printSilent === 'function') {
            await electronBridge.printSilent({
              silent: true,
              deviceName: (settings as any).selectedPrinterName || '',
              paperSize,
              pageSize,
            });
          }
        } catch (err) {
          console.error('فشل في تنفيذ الطباعة المباشرة:', err);
        } finally {
          if (isMounted) {
            setDirectInvoice(null);
            setTimeout(() => {
              isPrintingRef.current = false;
            }, 80);
          }
        }
      } else {
        window.print();
        if (isMounted) {
          setDirectInvoice(null);
          isPrintingRef.current = false;
        }
      }
    };

    executeSilentPrint();

    return () => {
      isMounted = false;
    };
  }, [directInvoice, settings.printerPaperSize, settings.printFormat, (settings as any).selectedPrinterName]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4 text-white" dir="rtl">
        <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-4"></div>
        <div className="text-base font-bold">جاري تحميل نظام المبيعات والمخزن...</div>
        <div className="text-xs text-slate-400 mt-1">الربط والمزامنة السحابية</div>
      </div>
    );
  }

  if (!currentUser && !isGuest) {
    return (
      <AuthView 
        onSuccess={() => setIsGuest(false)} 
        onContinueAsGuest={() => setIsGuest(true)} 
      />
    );
  }

  const getActiveTabTitle = () => {
    switch (activeTab) {
      case 'home': return 'الرئيسية';
      case 'inventory': return 'جدول المخزون الكامل';
      case 'suppliers': return 'الموردون ومندوبو الشركات';
      case 'expenses': return 'المصروفات';
      case 'accounting': return 'المحاسبة';
      case 'employees': return 'الموظفون';
      case 'staff-attendance': return 'حضور الموظفين';
      case 'invoices': return 'سجل الفواتير والقوائم';
      case 'shifts': return 'إدارة وسجل الشفتات';
      case 'customers': return 'حسابات الديون والعملاء';
      case 'reports': return 'الأرباح والتقارير المالية';
      case 'sales-reps': return 'مبيعات وأرباح المندوبين';
      case 'offers': return 'العروض والخصومات';
      case 'settings': return 'الإعدادات العامة والنسخ الاحتياطي';
      default: return '';
    }
  };

  return (
    <div className={`app-root min-h-screen flex flex-col bg-slate-100 dark:bg-[#070d18] text-slate-800 dark:text-slate-100 transition-colors duration-200 print:min-h-0 print:h-auto print:block print:bg-white ${isMobile ? 'selection:bg-amber-500' : 'selection:bg-amber-500 selection:text-slate-950'}`}>
      
      {/* 1. الشريط الأسود العلوي (يختفي تماماً في أي نافذة منفصلة لأي خانة) */}
      {!isStandaloneWindow && !isAndroidNative && (
        <Header onOpenAuth={() => setIsGuest(false)} compact={modern && activeTab !== 'home'} />
      )}
      {!isStandaloneWindow && isAndroidNative && (
        <AndroidTopBar
          title={activeTab === 'pos' ? 'نقطة البيع' : (getActiveTabTitle() || 'المفكر المحاسبي')}
          onOpenAuth={() => setIsGuest(false)}
        />
      )}

      {/* 2. شريط التبويبات العلوي (يختفي تماماً في أي نافذة منفصلة لأي خانة) */}
      {!isStandaloneWindow && !isFullComputerMode && !isAndroidNative && !modern && !desk && (
        <Navigation activeTab={activeTab} onSelectTab={(tab) => setActiveTab(tab)} />
      )}
      {/* وضع سطح المكتب: قائمة جانبية بدل التبويبات العلوية؛ خارجه يكون الغلاف شفافاً (display: contents) فلا يتغير أي تخطيط */}
      <div className={deskShell ? 'desk-body' : 'contents'}>
      {deskShell && (
        <Navigation variant="sidebar" collapsed={deskCollapsed} onToggleCollapse={toggleDeskSidebar} activeTab={activeTab} onSelectTab={(tab) => setActiveTab(tab)} />
      )}
      <div className={deskShell ? 'desk-col' : 'contents'}>

      {/* شريط الشفت والجلسة: يظهر في كل الخانات (وليس البيع فقط) للنافذة المنفصلة وللموظف العادي */}
      {storeFeatures?.enableShifts !== false && (isStandaloneWindow || !hasPermission('canManageShifts')) && (
        <div className="no-print bg-slate-900 border-b border-slate-800 text-white px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap" dir="rtl" data-testid="shift-bar">
          <span className="text-[11px] font-bold text-slate-300">{activeTab === 'pos' ? 'نقطة البيع' : getActiveTabTitle()}</span>
          <div className="flex items-center gap-2 flex-wrap">
            {activeTab !== 'pos' && <SessionBadgeButton />}
            <ShiftHeaderButton posWindow />
          </div>
        </div>
      )}

      {/* 3. منطقة المحتوى فقط (تأخذ الشاشة كاملة 100% بدون أي أشرطة مشتتة) */}
      <main key={isAndroidNative ? activeTab : 'main'} data-dir={modern ? navDirRef.current : undefined} data-leaving={modern && leaving ? '1' : undefined} className={`no-print flex-1 w-full mx-auto ${deskShell && activeTab !== 'pos' ? 'desk-page ' : ''}${isAndroidNative && !isStandaloneWindow ? 'android-page ' : ''}${
        isStandaloneWindow
          ? 'w-full h-full p-2 max-w-full overflow-auto'
          : isMobile 
            ? 'max-w-2xl px-2.5 sm:px-4 py-3 sm:py-4' 
            : 'max-w-none px-3 sm:px-5 py-3 sm:py-4'
      }`} style={isAndroidNative && !isStandaloneWindow ? { paddingBottom: 'calc(84px + env(safe-area-inset-bottom))' } : undefined}>
        {modern && !isStandaloneWindow && activeTab !== 'home' && (
          <div data-testid="modern-back-bar" className="no-print flex items-center gap-3 mb-3">
            <button
              type="button"
              data-testid="modern-back"
              onClick={goHomeAnimated}
              aria-label="الرجوع إلى الرئيسية"
              title="الرجوع إلى الرئيسية"
              className="w-10 h-10 rounded-2xl bg-white dark:bg-[#0b1728] border border-orange-300 dark:border-orange-400/40 text-orange-600 dark:text-orange-300 flex items-center justify-center shadow-sm cursor-pointer hover:bg-orange-50 dark:hover:bg-orange-500/10 transition"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
            <span className="text-sm font-black text-slate-800 dark:text-white">{activeTab === 'pos' ? 'نقطة البيع' : getActiveTabTitle()}</span>
          </div>
        )}

        {!isStandaloneWindow && isFullComputerMode && !modern && activeTab !== 'pos' && (
          <div className="bg-slate-900 text-white px-4 py-2.5 rounded-xl flex items-center justify-between mb-4 shadow-sm border border-slate-800">
            <div className="flex items-center gap-2 text-xs font-bold">
              <span className="text-slate-400">أنت تتصفح حالياً:</span>
              <span className="text-emerald-400">{getActiveTabTitle()}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة لشاشة البيع الرئيسية</span>
            </button>
          </div>
        )}

        {!isStandaloneWindow && isFullComputerMode && !modern && activeTab === 'pos' && (
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 bg-white dark:bg-[#0b1728] p-2 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs text-xs transition-colors">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-blue-900 dark:text-amber-300 bg-blue-50 dark:bg-amber-950/60 border border-blue-200 dark:border-amber-500/40 px-2 py-0.5 rounded-md flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-amber-400"></span>
                <span>وضع الكمبيوتر الكامل</span>
              </span>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('inventory')}
                className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
              >
                <Boxes className="w-3.5 h-3.5 text-slate-500 dark:text-amber-400" />
                <span>المخزون الكامل</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('invoices')}
                className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-slate-500 dark:text-amber-400" />
                <span>سجل الفواتير</span>
              </button>

              {hasPermission('canAccessInventory') && (
                <button
                  type="button"
                  onClick={() => setActiveTab('offers')}
                  className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
                >
                  <Tag className="w-3.5 h-3.5 text-fuchsia-600 dark:text-fuchsia-400" />
                  <span>العروض والخصومات</span>
                  {(settings.promotions || []).filter((p: any) => p.active).length > 0 && (
                    <span className="text-[10px] px-1.5 py-0.2 bg-fuchsia-100 dark:bg-fuchsia-950/60 text-fuchsia-700 dark:text-fuchsia-300 rounded font-bold">
                      {(settings.promotions || []).filter((p: any) => p.active).length}
                    </span>
                  )}
                </button>
              )}

              {storeFeatures?.enableShifts !== false && settings.enableShifts !== false && hasPermission('canAccessShifts') && (
                <button
                  type="button"
                  onClick={() => setActiveTab('shifts')}
                  className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                  <span>الشفتات</span>
                  {activeShift && (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  )}
                </button>
              )}

              {storeFeatures?.enableSalesReps !== false && !!settings.enableSalesReps && hasPermission('canManageSalesReps') && (
                <button
                  type="button"
                  onClick={() => setActiveTab('sales-reps')}
                  className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
                >
                  <Briefcase className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                  <span>المندوبين</span>
                  {settings.salesReps && settings.salesReps.length > 0 && (
                    <span className="text-[10px] px-1.5 py-0.2 bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 rounded font-bold">
                      {settings.salesReps.length}
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('customers')}
                className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>الديون والعملاء</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('reports')}
                className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>التقارير</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold transition flex items-center gap-1 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>الإعدادات</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'home' && (modern || desk) && (
          <ModernHome variant={desk ? 'desk' : undefined} onSelectTab={(tab) => setActiveTab(tab)} />
        )}

        {activeTab === 'pos' && (
          <POSView 
            onInvoiceCreated={handleInvoiceCreated}
            onOpenNewProduct={handleOpenNewProduct}
            onEditProduct={handleOpenEditProduct}
            onOpenSettings={() => setActiveTab('settings')}
          />
        )}

        {activeTab === 'inventory' && (
          <InventoryView 
            onOpenNewProduct={handleOpenNewProduct}
            onEditProduct={handleOpenEditProduct}
            onOpenQuickAdd={() => {
              setSettingsInitialTab('quick-add');
              setActiveTab('settings');
            }}
          />
        )}

        {activeTab === 'expenses' && hasPermission('canViewReports') && settings.showExpensesTab !== false && (
          <ExpensesView />
        )}

        {activeTab === 'accounting' && hasPermission('canViewReports') && settings.showAccountingTab !== false && featureOn('enableAccounting') && (
          <AccountingView />
        )}

        {plus.on && plus.uid && ['pos', 'customers', 'inventory', 'home'].includes(activeTab) && <ReservationsPanel owner={plus.uid} />}

        {activeTab === 'employees' && hasPermission('canAccessSettings') && settings.showStaffTab !== false && featureOn('enableStaff') && (
          <EmployeesView />
        )}

        {activeTab === 'staff-attendance' && settings.showStaffTab !== false && featureOn('enableStaff') && (
          <StaffAttendanceView />
        )}

        {activeTab === 'suppliers' && hasPermission('canAccessInventory') && hasPermission('canManageSuppliers') && settings.showSuppliersTab !== false && (
          <SuppliersView />
        )}

        {activeTab === 'invoices' && (
          <InvoicesView onViewInvoice={(inv) => setInvoiceToPrint(inv)} />
        )}

        {activeTab === 'shifts' && storeFeatures?.enableShifts !== false && (
          <ShiftsView onViewInvoice={(inv) => setInvoiceToPrint(inv)} />
        )}

        {activeTab === 'customers' && (
          <CustomersView onViewInvoice={(inv) => setInvoiceToPrint(inv)} />
        )}

        {activeTab === 'reports' && (
          <ReportsView />
        )}

        {activeTab === 'offers' && hasPermission('canAccessInventory') && (
          <OffersView />
        )}

        {activeTab === 'sales-reps' && storeFeatures?.enableSalesReps !== false && (
          <SalesRepsView onViewInvoice={(inv) => setInvoiceToPrint(inv)} />
        )}

        {activeTab === 'settings' && (
          <SettingsView initialTab={settingsInitialTab} onSaved={() => setActiveTab('pos')} />
        )}
      </main>
      </div>
      </div>

      {!isStandaloneWindow && isAndroidNative && (
        <AndroidBottomNav activeTab={activeTab} onSelectTab={(tab) => setActiveTab(tab)} />
      )}
      {backToast && (
        <div className="fixed bottom-24 inset-x-0 z-[70] flex justify-center pointer-events-none">
          <div className="bg-slate-800 text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-lg">اضغط رجوع مرة أخرى للخروج</div>
        </div>
      )}
      {!isStandaloneWindow && <TelegramBackupRunner />}
      {!isStandaloneWindow && <LocalBackupRunner />}
      <CatalogContributor />
      {modern && !isStandaloneWindow && !isAndroidNative && <ModernDock activeTab={activeTab} onSelectTab={(tab) => setActiveTab(tab)} />}

      <ProductModal
        isOpen={isProductModalOpen}
        productToEdit={productToEdit}
        initialCode={initialBarcodeForNewProduct}
        onClose={() => {
          setIsProductModalOpen(false);
          setProductToEdit(null);
          setInitialBarcodeForNewProduct(undefined);
        }}
      />

      <InvoicePrintModal
        invoice={invoiceToPrint}
        onClose={() => setInvoiceToPrint(null)}
      />

      <GlobalBarcodeListener />
      <DebtAutoReminder />
      <ZeroSelectOnFocus />
      <InvoiceEditModal />
      <SupervisorApprovalModal />
      <SessionSwitchModal />
      <StartShiftModal />
      <EndShiftModal onNavigateToShifts={() => setActiveTab('shifts')} />
      <ShiftDetailsModal 
        shift={selectedShiftForDetails} 
        onClose={() => setSelectedShiftForDetails(null)} 
        onViewInvoice={(inv) => setInvoiceToPrint(inv)}
      />

      {directInvoice && (
        <div 
          id="direct-print-offscreen-container" 
          aria-hidden="true" 
          className="fixed -left-[9999px] -top-[9999px] opacity-0 pointer-events-none direct-print-offscreen print:opacity-100 print:pointer-events-auto print:static print:left-auto print:top-auto print:block"
        >
          <InvoicePrintModal 
            invoice={directInvoice} 
            onClose={() => setDirectInvoice(null)} 
          />
        </div>
      )}
    </div>
  );
};

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [enteredPass, setEnteredPass] = useState('');
  const [errorMsg, setErrorMsg] = useState(false);

  // التحقق التلقائي: إذا كان التطبيق يعمل داخل Electron (ويندوز) أو تطبيق أندرويد (Capacitor)
  // أو تم فتح نافذة قسم مستقلة، يفتح البرنامج مباشرة دون شاشة كاشف الأسعار للزبائن
  const [isAdminMode, setIsAdminMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isElectron = !!((window as any).electronAPI || (window as any).electron);
    const isNativeApp = !!(window as any).Capacitor?.isNativePlatform?.();
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash.replace(/^#\/?/, '').trim();
    const isSectionHash = ['pos', 'inventory', 'suppliers', 'invoices', 'customers', 'reports', 'expenses', 'accounting', 'employees', 'staff-attendance', 'sales-reps', 'offers', 'shifts', 'settings'].includes(hash);
    return isElectron || isNativeApp || isSectionHash || params.get('admin') === 'true' || params.has('open-route') || params.has('route') || localStorage.getItem('is_admin_mode') === 'true';
  });

  if (typeof window === 'undefined') return null;

  const searchParams = new URLSearchParams(window.location.search);
  const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
  const knownSectionRoutes = ['pos', 'inventory', 'suppliers', 'invoices', 'customers', 'reports', 'expenses', 'accounting', 'employees', 'staff-attendance', 'sales-reps', 'offers', 'shifts', 'settings'];
  // إذا كان الـ hash يمثل قسماً مستقلاً، لا يُعامل كرمز متجر لفحص الأسعار
  const storeHash = knownSectionRoutes.includes(rawHash) ? '' : rawHash;
  let storeId: string | null = null;
  const rawToken = (storeHash || searchParams.get('k') || searchParams.get('store') || '').replace(/~(w|sw|sp)$/i, '') || null;
  if (rawToken) {
    try {
      if (rawToken.startsWith('store_') || rawToken.startsWith('user_')) {
        storeId = rawToken;
      } else {
        storeId = atob(decodeURIComponent(rawToken));
      }
    } catch (e) {
      storeId = rawToken;
    }
  }
  if ((window as any).__LAN_PRICE__) storeId = 'store_lan';
  if (!storeId) {
    storeId = 'store_user_azarstore';
  }

  const handleVerifyPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (enteredPass.trim() === '8188671219qmzpal10@') {
      localStorage.setItem('is_admin_mode', 'true');
      setIsAdminMode(true);
      setShowPasswordModal(false);
      setErrorMsg(false);
    } else {
      setErrorMsg(true);
      setEnteredPass('');
    }
  };

  if (!isAdminMode) {
    return (
      <div className="relative min-h-screen">
        <CustomerPriceChecker storeId={storeId} />

        {!(window as any).__LAN_PRICE__ && <button
          type="button"
          onClick={() => {
            setShowPasswordModal(true);
            setErrorMsg(false);
            setEnteredPass('');
          }}
          className="fixed bottom-1.5 left-1.5 w-4 h-4 rounded-full bg-slate-900/40 text-slate-500 hover:text-white flex items-center justify-center text-[8px] leading-none opacity-40 hover:opacity-100 z-50 cursor-pointer transition"
          title="دخول الإدارة"
        >
          🔒
        </button>}

        {showPasswordModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 z-50" dir="rtl">
            <div className="bg-[#0b1728] border border-slate-700 rounded-2xl p-5 w-full max-w-xs shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="text-sm font-bold text-white flex items-center gap-1.5">
                  <span>🔒</span>
                  دخول الإدارة والمحاسبة
                </span>
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(false)}
                  className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded-md bg-slate-800"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleVerifyPassword} className="space-y-3">
                <input
                  type="password"
                  autoFocus
                  placeholder="أدخل الرمز السري..."
                  value={enteredPass}
                  onChange={(e) => setEnteredPass(e.target.value)}
                  className="w-full bg-[#060b13] border border-slate-700 rounded-xl px-3.5 py-2.5 text-center text-sm text-white tracking-widest focus:outline-none focus:border-emerald-500 font-mono"
                />

                {errorMsg && (
                  <div className="text-[11px] text-rose-400 text-center font-bold">
                    الرمز السري غير صحيح!
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded-xl text-xs transition cursor-pointer"
                  >
                    تأكيد الدخول
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasswordModal(false)}
                    className="px-3 bg-slate-800 hover:bg-slate-700 text-slate-300 py-2 rounded-xl text-xs transition cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <AppProvider>
      {showSplash ? (
        <SplashScreen onComplete={() => setShowSplash(false)} />
      ) : (
        <>
          <MainContent />
          <WhatsAppAutoPrompt />
        </>
      )}
    </AppProvider>
  );
}

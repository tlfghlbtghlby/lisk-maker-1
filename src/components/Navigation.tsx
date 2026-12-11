import React, { useMemo } from 'react';
import { Home, ShoppingCart, Boxes, FileText, Users, BarChart3, Settings, Briefcase, Clock, Tag, Truck, Wallet, BookOpen, Building2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ContextMenuWrapper } from './ContextMenuWrapper';
import { useModernMode } from '../utils/modernMode';
import { useDeskMode } from '../utils/uiMode';

export type TabType = 'home' | 'pos' | 'inventory' | 'suppliers' | 'invoices' | 'customers' | 'reports' | 'expenses' | 'accounting' | 'employees' | 'staff-attendance' | 'sales-reps' | 'offers' | 'shifts' | 'branches' | 'settings';

interface NavigationProps {
  activeTab: TabType;
  onSelectTab: (tab: TabType) => void;
  /** sidebar = القائمة الجانبية لوضع سطح المكتب */
  variant?: 'tabs' | 'sidebar';
  /** القائمة الجانبية مطويّة (أيقونات فقط) */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

/** الخانات التي يمكن إخفاؤها بخيار قديم (يبقى معمولاً به) */
const LEGACY_HIDE: Record<string, string> = { suppliers: 'showSuppliersTab', expenses: 'showExpensesTab', accounting: 'showAccountingTab', employees: 'showStaffTab', 'staff-attendance': 'showStaffTab' };
/** هل أخفى صاحب المتجر هذه الخانة من الإعدادات؟ (الإعدادات لا تُخفى أبداً) */
export function navUserHidden(settings: any, id: string): boolean {
  if (id === 'settings') return false;
  const legacy = LEGACY_HIDE[id];
  if (legacy && settings?.[legacy] === false) return true;
  return Array.isArray(settings?.navHidden) && settings.navHidden.includes(id);
}
/** ترتيب الخانات حسب ما حدده صاحب المتجر في الإعدادات (الجديد يبقى في مكانه الافتراضي) */
export function navSort<T extends { id: string }>(settings: any, list: T[]): T[] {
  const order: string[] = Array.isArray(settings?.navOrder) ? settings.navOrder : [];
  if (!order.length) return list;
  const idx = (id: string) => { const i = order.indexOf(id); return i < 0 ? 1000 + list.findIndex((x) => x.id === id) : i; };
  return [...list].sort((a, b) => idx(a.id) - idx(b.id));
}

/** عناصر التبويبات الظاهرة (بعد الصلاحيات وإعدادات الإخفاء) — تُستخدم في الشريط العلوي والجانبي وشريط التحكم العصري */
export function useNavItems(opts?: { includeHidden?: boolean }) {
  const { 
    products, 
    invoices, 
    customers, 
    shifts, 
    activeShift, 
    hasPermission, 
    settings, 
    storeFeatures,
    currentUser,
    sessionRole,
    activeSupervisorId,
    currentDeviceId,
    featureOn,
    parentSession
  } = useApp();

  // فحص صارم: الميزة يجب أن تكون مفعلة في ترخيص المتجر أولاً، ثم مطابقة لصلاحية الجلسة
  const isShiftsPermitted = storeFeatures?.enableShifts !== false && settings.enableShifts !== false && hasPermission('canAccessShifts');
  const accountingOn = featureOn('enableAccounting');
  const isSalesRepsPermitted = storeFeatures?.enableSalesReps !== false && !!settings.enableSalesReps && hasPermission('canManageSalesReps');

  const modern = useModernMode();
  const desk = useDeskMode();
  const lowStockCount = products.filter((p) => p.stock <= p.minStock).length;
  const activeDebtCustomers = customers.filter((c) => c.totalDebt > 0).length;

  // إحصاء شفتات هذا المتجر وهذا الحساب تحديداً لعزلها عن أي حساب أو متجر آخر
  const accountShiftsCount = useMemo(() => {
    let list = shifts;
    if (currentUser?.uid) {
      list = list.filter(s => {
        if (s.storeUid && s.storeUid !== currentUser.uid) return false;
        if (s.openedBy?.uid && s.openedBy.uid.startsWith('user_') && s.openedBy.uid !== currentUser.uid) return false;
        return true;
      });
    }
    if (sessionRole !== 'admin') {
      list = list.filter(s => {
        const opId = (s as any).operatorId;
        const supId = (s as any).supervisorId;
        if (sessionRole === 'supervisor' && activeSupervisorId) {
          return supId === activeSupervisorId || opId?.includes(activeSupervisorId);
        }
        return (
          opId === `${currentUser?.uid}_${sessionRole}` ||
          (s.openedBy?.role === sessionRole && s.deviceId === currentDeviceId)
        );
      });
    }
    return list.length;
  }, [shifts, currentUser?.uid, sessionRole, activeSupervisorId, currentDeviceId]);

  const allNavItems: { id: TabType; label: string; icon: React.ReactNode; badge?: number | string; badgeColor?: string; permitted: boolean }[] = [
    { id: 'home', label: 'الرئيسية', icon: <Home className="w-4 h-4" />, permitted: modern || desk },
    {
      id: 'pos',
      label: 'نقطة البيع وقائمة جديدة',
      icon: <ShoppingCart className="w-4 h-4" />,
      permitted: hasPermission('canSell'),
    },
    {
      id: 'branches',
      label: 'الفروع والمخازن',
      icon: <Building2 className="w-4 h-4" />,
      permitted: (settings as any).showBranchesTab === true && sessionRole === 'admin' && !parentSession,
    },
    {
      id: 'inventory',
      label: 'المواد والمخزون',
      icon: <Boxes className="w-4 h-4" />,
      badge: lowStockCount > 0 ? `${lowStockCount} ناقص` : undefined,
      badgeColor: 'text-rose-600 bg-rose-50',
      permitted: hasPermission('canAccessInventory'),
    },
    {
      id: 'suppliers',
      label: 'الموردون والمندوبون',
      icon: <Truck className="w-4 h-4" />,
      badge: (settings.suppliers || []).length || undefined,
      badgeColor: 'text-indigo-700 bg-indigo-50 font-bold',
      permitted: hasPermission('canAccessInventory') && hasPermission('canManageSuppliers'),
    },
    {
      id: 'invoices',
      label: 'سجل القوائم والفواتير',
      icon: <FileText className="w-4 h-4" />,
      badge: invoices.length,
      badgeColor: 'text-slate-600 bg-slate-100',
      permitted: hasPermission('canViewInvoices'),
    },
    {
      id: 'expenses',
      label: 'المصروفات',
      icon: <Wallet className="w-4 h-4" />,
      badge: (settings.expenses || []).length || undefined,
      badgeColor: 'text-rose-700 bg-rose-50 font-bold',
      permitted: hasPermission('canViewReports'),
    },
    {
      id: 'accounting',
      label: 'المحاسبة',
      icon: <BookOpen className="w-4 h-4" />,
      permitted: hasPermission('canViewReports') && accountingOn,
    },
    {
      id: 'employees',
      label: 'الموظفون',
      icon: <Users className="w-4 h-4" />,
      permitted: hasPermission('canAccessSettings') && featureOn('enableStaff'),
    },
    {
      id: 'staff-attendance',
      label: 'حضور الموظفين',
      icon: <Clock className="w-4 h-4" />,
      permitted: featureOn('enableStaff'),
    },
    {
      id: 'offers',
      label: 'العروض والخصومات',
      icon: <Tag className="w-4 h-4" />,
      badge: (settings.promotions || []).filter((p: any) => p.active).length || undefined,
      badgeColor: 'text-fuchsia-700 bg-fuchsia-50 font-bold',
      permitted: hasPermission('canAccessInventory'),
    },
    {
      id: 'sales-reps',
      label: 'المندوبين والأرباح',
      icon: <Briefcase className="w-4 h-4" />,
      badge: (settings.salesReps && settings.salesReps.length > 0) ? settings.salesReps.length : undefined,
      badgeColor: 'text-indigo-700 bg-indigo-50 font-bold',
      permitted: isSalesRepsPermitted,
    },
    {
      id: 'shifts',
      label: 'الشفتات',
      icon: <Clock className="w-4 h-4" />,
      badge: activeShift ? '🟢 شفت جارٍ' : (accountShiftsCount > 0 ? accountShiftsCount : undefined),
      badgeColor: activeShift ? 'text-emerald-700 bg-emerald-100 animate-pulse font-bold' : 'text-slate-600 bg-slate-100',
      permitted: isShiftsPermitted,
    },
    {
      id: 'customers',
      label: 'البيع الآجل وحسابات الديون',
      icon: <Users className="w-4 h-4" />,
      badge: activeDebtCustomers > 0 ? `${activeDebtCustomers} مدين` : undefined,
      badgeColor: 'text-amber-700 bg-amber-50',
      permitted: hasPermission('canViewCustomers'),
    },
    {
      id: 'reports',
      label: 'الأرباح والتقارير المالية',
      icon: <BarChart3 className="w-4 h-4" />,
      permitted: hasPermission('canViewReports'),
    },
    {
      id: 'settings',
      label: 'الإعدادات والنسخ الاحتياطي',
      icon: <Settings className="w-4 h-4" />,
      permitted: hasPermission('canAccessSettings'),
    },
  ];

  const list = navSort(settings, allNavItems.filter((item) => item.permitted)).map((item) => ({ ...item, hidden: navUserHidden(settings, item.id) }));
  return opts?.includeHidden ? list : list.filter((item) => !item.hidden);
}

export const Navigation: React.FC<NavigationProps> = ({ activeTab, onSelectTab, variant = 'tabs', collapsed = false, onToggleCollapse }) => {
  const { settings } = useApp();
  const navItems = useNavItems();
  const isMobile = settings.deviceMode === 'mobile';

  if (variant === 'sidebar') {
    return (
      <nav data-testid="desk-sidebar" className={`no-print desk-sidebar ${collapsed ? 'is-collapsed' : ''}`} dir="rtl">
        <button type="button" data-testid="desk-sidebar-toggle" onClick={onToggleCollapse} aria-label={collapsed ? 'فتح القائمة' : 'طيّ القائمة'} title={collapsed ? 'فتح القائمة' : 'طيّ القائمة'} className="desk-burger">
          <span /><span /><span />
        </button>
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <ContextMenuWrapper key={item.id} route={item.id} title={item.label} icon={item.icon} onSelectTab={onSelectTab}>
              <button
                type="button"
                data-testid={`desk-nav-${item.id}`}
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                className={`desk-nav-item ${isActive ? 'is-active' : ''}`}
              >
                <span className="desk-nav-ic">{item.icon}</span>
                <span className="desk-nav-lb">{item.label}</span>
                {item.badge !== undefined && <span className="desk-nav-bd">{item.badge}</span>}
              </button>
            </ContextMenuWrapper>
          );
        })}
      </nav>
    );
  }

  return (
    <nav className="no-print bg-white dark:bg-[#0b1728] border-b border-slate-200 dark:border-slate-800/80 sticky top-0 z-20 shadow-xs transition-colors">
      <div className={`${isMobile ? 'max-w-2xl px-2.5 sm:px-4' : 'max-w-none px-3 sm:px-5'} mx-auto`}>
        <div className="flex items-center space-x-1 space-x-reverse overflow-x-auto py-2 scrollbar-none">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <ContextMenuWrapper
                key={item.id}
                route={item.id}
                title={item.label}
                icon={item.icon}
                onSelectTab={onSelectTab}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer select-none ${
                    isActive
                      ? 'bg-emerald-600 dark:bg-gradient-to-r dark:from-amber-500 dark:via-amber-400 dark:to-yellow-500 text-white dark:text-slate-950 shadow-sm dark:shadow-md dark:shadow-amber-500/20 dark:border dark:border-amber-400/60'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-md font-bold transition ${
                        isActive
                          ? 'bg-white/20 dark:bg-slate-950/20 text-white dark:text-slate-950'
                          : item.badgeColor
                          ? `${item.badgeColor} dark:bg-slate-800 dark:text-amber-300 dark:border dark:border-slate-700`
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              </ContextMenuWrapper>
            );
          })}
        </div>
      </div>
    </nav>
  );
};


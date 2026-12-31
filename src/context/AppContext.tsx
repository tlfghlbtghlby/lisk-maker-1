import { loyaltyPointValue, loyaltyEarnedFor } from '../utils/loyalty';
import { featureTimerOk } from '../utils/featureTimers';
import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { logAudit } from '../utils/auditLog';
import { computeRepEarnings, formatRepNewSale } from '../utils/repEarnings';
import { refreshShopCloudCfg, setShopCloudCfg, setShopCloudRequired, clearShopTokens } from '../utils/shopCloud';
import { isSubscriptionExpired, fetchAccountStatus, supabase, getDocument, getDocumentStrict, getOwnAccount, sessGet, sessList, sessUpsert, sessDelete, setDocument, subscribeToDocument, verifyAccountPassword, storeSessionFromRecord } from '../supabase';
import { enterBranchRecord, listBranchesFull, unlinkNotice } from '../utils/branches';
import { 
  Product, 
  Customer, 
  Invoice, 
  InvoiceItem, 
  InvoiceStatus, 
  PaymentRecord, CustomerDebtEntry, 
  StoreSettings, 
  CreateInvoiceInput, 
  SessionRole, 
  RolePermissions, 
  DEFAULT_EMPLOYEE_PERMISSIONS, 
  DEFAULT_SUPERVISOR_PERMISSIONS, 
  DEFAULT_ADMIN_PERMISSIONS, 
  ADMIN_EMAIL, 
  Shift, 
  ShiftItemSold, 
  ReturnedItemRecord, 
  POSDraftOrder, 
  PresetShift, 
  StoreSupervisor, 
  DeviceSession, 
  DuplicateProductGroup, 
  SalesRep, 
  PriceType,
  UpdateInvoiceInput,
  StoreFeatures, 
  DEFAULT_STORE_FEATURES 
} from '../types';
import { getOrCreateDeviceId, getOrCreateSessionId, detectSystemInfo, detectPlatform, platformOf, sanitizeDeviceLimits, PLATFORM_LABELS, DeviceLimits, DevicePlatform } from '../utils/deviceSession';
import { findDuplicateGroups } from '../utils/duplicateCleaner';
import { getPiecePrice } from '../utils/pricing';
import {
  mergeProducts, mergeInvoices, mergeShifts,
  mergeCollection, mergeTombstones, mergeTrash, makeTrashEntry, buildConflictExplain, purgeTrash,
  TrashEntry, Tombstones, SyncSection,
} from '../utils/syncEngine';
import { broadcastSync, subscribeSync, SyncMessage } from '../utils/syncChannel';
import pkg from '../../package.json';
import type { TelegramEventKey, StockLogEntry, IncomeEntry, PaymentAllocation, LooseReturnEntry } from '../types';
import { incomeProfitOf } from '../utils/income';
import {
  tgNotify, formatDebtReminder, formatInvoice, formatPayment, formatManualDebt, formatReturnFull, formatReturnPartial, formatDeletedInvoice, formatInvoiceEditedForCustomer, formatInvoiceRemovedFromCustomer,
  formatProductEvent, diffProduct, formatSimple, esc as tgEsc, FmtCtx,
} from '../utils/telegram';
import { generateStoreSecret, getStoreCode, computeInvoiceSeal } from '../utils/invoiceSeal';
import { netUnitPrice } from '../utils/promotions';
import { reconcileBatches, addBatch } from '../utils/expiry';
import { applyThemeCustom } from '../utils/themeCustom';
import { setAutoContrast } from '../utils/autoContrast';
import { setModernMode } from '../utils/modernMode';
import { setUiMode } from '../utils/uiMode';
import { autoPublishStaffEmployees } from '../utils/staffCloud';
import { hashPassword, verifyPassword } from '../utils/passwordHash';

// رمز المشرف: 1122 كان رمزاً افتراضياً معروفاً فلا يُقبل أبداً، والفارغ لا يُقبل. من لم يضع رمزاً يدخل بكلمة مرور الحساب أو يضع رمزاً من الإعدادات.
export const WEAK_SUPERVISOR_PIN = '1122';
export const pinUsable = (p?: string | null): boolean => { const t = String(p ?? '').trim(); return t.length > 0 && t !== WEAK_SUPERVISOR_PIN; };
// حدّ المحاولات الخاطئة لرمز المشرف على هذا الجهاز: 5 ثم انتظار 5 دقائق
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 5 * 60 * 1000;
const pinLockLeftMs = (): number => { try { const j = JSON.parse(localStorage.getItem('sup_pin_fails') || 'null'); return j && j.until > Date.now() ? j.until - Date.now() : 0; } catch { return 0; } };
const pinFailed = () => { try { const j = JSON.parse(localStorage.getItem('sup_pin_fails') || 'null') || { n: 0, until: 0 }; const n = (j.until && j.until <= Date.now() ? 0 : j.n || 0) + 1; localStorage.setItem('sup_pin_fails', JSON.stringify(n >= PIN_MAX_FAILS ? { n: 0, until: Date.now() + PIN_LOCK_MS } : { n, until: 0 })); } catch {} };
const pinOk = () => { try { localStorage.removeItem('sup_pin_fails'); } catch {} };

export interface StockChangeInput {
  id: string;
  /** موجب = إضافة، سالب = إنقاص (بالقطع) */
  delta: number;
  note?: string;
  productionDate?: string;
  expiryDate?: string;
  /** سعر تكلفة القطعة الجديد (يُحدَّث للإضافة فقط) */
  costPrice?: number;
  /** تعبئة الكرتون الجديدة للمادة (القائمة الكلاسيكية) */
  piecesPerCarton?: number;
  /** سعر بيع المفرق الجديد للقطعة (استلام البضاعة) */
  retailPrice?: number;
}

export const CURRENT_APP_VERSION = (pkg as any)?.version || '2.0.0';

export const isVersionOutdated = (current: string, minRequired: string): boolean => {
  try {
    const curParts = current.split('.').map(p => parseInt(p, 10) || 0);
    const minParts = minRequired.split('.').map(p => parseInt(p, 10) || 0);
    const maxLen = Math.max(curParts.length, minParts.length);
    for (let i = 0; i < maxLen; i++) {
      const c = curParts[i] || 0;
      const m = minParts[i] || 0;
      if (c < m) return true;
      if (c > m) return false;
    }
    return false;
  } catch {
    return false;
  }
};

export const sanitizeForFirestore = (obj: any): any => {
  if (obj === undefined) return null;
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeForFirestore);
  const clean: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      clean[key] = sanitizeForFirestore(val);
    }
  }
  return clean;
};

export interface CustomBackupOptions {
  scope: 'all' | 'products_only' | 'settings_only' | 'custom';
  includeProducts?: boolean;
  includeCustomers?: boolean;
  includeInvoices?: boolean;
  includePayments?: boolean;
  includeShifts?: boolean;
  includeSettings?: boolean;
  anonymizeProducts?: boolean;
}

interface AppContextType {
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  settings: StoreSettings;
  storeFeatures: StoreFeatures;
  draftOrders: POSDraftOrder[];
  activeDraftId: string;
  activeDraft: POSDraftOrder;
  updateActiveDraft: (updates: Partial<POSDraftOrder>) => void;
  /** يفتح حجزاً كقائمة جديدة في الكاشير (دون المساس بالقائمة الحالية) */
  openReservationInDraft: (cartItems: InvoiceItem[], customerName: string, phone: string, notes?: string, extra?: Partial<POSDraftOrder>) => string;
  addNewDraft: () => string;
  switchToDraft: (id: string) => void;
  clearCurrentDraft: () => void;
  deleteCurrentDraft: () => void;
  completeActiveDraft: () => void;
  shifts: Shift[];
  activeShift: Shift | null;
  startShift: (startingCash?: number, notes?: string, presetShiftId?: string, shiftCode?: string) => Promise<{ success: boolean; error?: string; shift?: Shift }>;
  endShift: (notes?: string) => Promise<Shift | null>;
  getShiftStats: (shift: Shift) => {
    invoicesCount: number;
    totalSales: number;
    totalPaid: number;
    debtCollected: number;
    totalRemaining: number;
    totalCost: number;
    totalProfit: number;
    ePayTotal: number;
    loyaltyTotal: number;
    loyaltyPointsUsed: number;
    ePayBreakdown: { id: string; name: string; icon?: string; amount: number }[];
    incomeCash: number;
    incomeTotal: number;
    incomeProfit: number;
    itemsSold: ShiftItemSold[];
    invoices: Invoice[];
  };
  deleteShift: (shiftId: string) => Promise<void>;
  isStartShiftModalOpen: boolean;
  setIsStartShiftModalOpen: (open: boolean) => void;
  isEndShiftModalOpen: boolean;
  setIsEndShiftModalOpen: (open: boolean) => void;
  selectedShiftForDetails: Shift | null;
  setSelectedShiftForDetails: (shift: Shift | null) => void;
  addPresetShift: (preset: Omit<PresetShift, 'id' | 'createdAt'>) => Promise<PresetShift>;
  updatePresetShift: (id: string, updates: Partial<PresetShift>) => Promise<void>;
  deletePresetShift: (id: string) => Promise<void>;
  addSupervisor: (sup: Omit<StoreSupervisor, 'id' | 'createdAt'>) => Promise<StoreSupervisor>;
  updateSupervisor: (id: string, updates: Partial<StoreSupervisor>) => Promise<void>;
  deleteSupervisor: (id: string) => Promise<void>;
  activeSupervisorId: string | null;
  activeSupervisorName: string | null;
  addProduct: (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => Product;
  applyUsdRate: (rate: number) => number;
  addBulkProducts: (items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[], onProgress?: (curr: number, total: number) => void) => Promise<{ success: boolean; count: number; products: Product[] }>;
  updateProduct: (id: string, updates: Partial<Product>) => void;
  deleteProduct: (id: string) => void;
  batchDeleteProducts: (productIdsToDelete: string[], stockIncrements?: Record<string, number>) => Promise<{ success: boolean; deletedCount: number; error?: string }>;
  adjustStock: (id: string, delta: number, opts?: { log?: boolean }) => void;
  /** إضافة/إنقاص مخصص (واحد أو عدة مواد دفعة واحدة) مع ملاحظة وتواريخ صلاحية وسعر تكلفة اختياري */
  applyStockChanges: (changes: StockChangeInput[], newProducts?: Product[]) => void;
  priceTypeOn: (t: PriceType) => boolean;
  featureOn: (key: 'enableTelegram' | 'enableModernDesign' | 'enableCustomerPriceChecker' | 'enableSupervisor' | 'enableEmployee' | 'enableWholesalePrice' | 'enableSpecialPrice' | 'enableAccounting' | 'enableStaff' | 'enableSessions') => boolean;
  sendDebtReminder: (customerId: string) => Promise<{ ok: boolean; sent: number; error?: string }>;
  sendDebtRemindersToAll: (onProgress?: (done: number, total: number) => void) => Promise<{ total: number; sent: number; notLinked: number; failed: number; error?: string }>;
  addCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'totalDebt'> & { initialDebt?: number }) => Customer;
  importCustomers: (adds: { name: string; phone: string; address?: string; notes?: string; initialDebt?: number }[], updates: { id: string; patch: Partial<Customer> }[]) => { added: number; updated: number };
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  deleteCustomer: (id: string) => void;
  createInvoice: (data: CreateInvoiceInput) => Invoice;
  deleteInvoice: (id: string) => void;
  returnInvoice: (id: string, reason?: string) => Promise<boolean>;
  updateInvoice: (id: string, data: UpdateInvoiceInput) => { success: boolean; error?: string };
  editingInvoiceId: string | null;
  openInvoiceEditor: (id: string) => void;
  addBarcodeToActiveDraft: (code: string) => { found: boolean; name?: string };
  approvalRequest: { action: 'edit' | 'return'; invoiceId: string } | null;
  requestApproval: (action: 'edit' | 'return', invoiceId: string, run: () => void) => void;
  grantApproval: () => void;
  clearApprovalGrant: () => void;
  cancelApproval: () => void;
  checkSupervisorCode: (code: string, supervisorId?: string) => Promise<boolean>;
  completeSupervisorLogin: (supervisorId: string) => void;
  addSupervisorBiometric: (supervisorId: string, cred: { id: string; publicKey?: string; alg?: number; label?: string; createdAt: string }) => void;
  closeInvoiceEditor: () => void;
  returnPartialInvoice: (
    invoiceId: string,
    itemsToReturn: { productId: string; quantity: number }[],
    reason: string,
    notes?: string
  ) => Promise<{ success: boolean; error?: string }>;
  /** استرجاع مواد بدون قائمة: يعيدها للمخزن، ويخصم من دين الزبون إن وُجد دين وإلا يُرجَع المبلغ نقداً */
  returnLooseItems: (
    lines: { productId: string; name?: string; quantity: number; unitPrice: number }[],
    customerId?: string,
    note?: string,
    opts?: { grantId?: string; consume?: boolean }
  ) => { success: boolean; error?: string; refund: number; debtReduction: number; cashRefund: number };
  applyBulkPriceAdjustment: (percentage: number, priceTargets: { retail: boolean; wholesale: boolean; cost: boolean }, roundToHundreds?: boolean) => Promise<{ updatedCount: number }>;
  recordPayment: (customerId: string, amount: number, notes?: string, opts?: { allocations?: PaymentAllocation[]; employee?: string; viaBranch?: string }) => PaymentRecord;
  /** تسديد عدة قوائم لزبون برقم القائمة والمبلغ لكل واحدة (يُنقص دين الزبون ويُحدّث متبقي كل قائمة) */
  payInvoices: (customerId: string, items: { invoiceId: string; amount: number }[], notes?: string, employee?: string) => { success: boolean; error?: string; payment?: PaymentRecord };
  /** إضافة دين بمبلغ محدد على زبون (يزيد رصيده ويُسجَّل في كشف حسابه) */
  addManualDebt: (customerId: string, amount: number, notes?: string, employee?: string) => CustomerDebtEntry | null;
  /** حذف دين مضاف بمبلغ محدد (يُنقص رصيد الزبون بمقداره) */
  deleteManualDebt: (entryId: string) => boolean;
  /** إلغاء سند تسديد (يُعيد المبلغ إلى دين الزبون ويبقى السند ظاهراً كملغى) */
  voidPayment: (paymentId: string) => boolean;
  trash: TrashEntry[];
  restoreTrashEntry: (id: string) => boolean;
  purgeTrashEntry: (id: string) => void;
  emptyTrash: (sections?: SyncSection[]) => void;
  getUnappliedDebts: () => { customerId: string; customerName: string; amount: number; invoices: number }[];
  reconcileCustomerDebts: () => number;
  updateSettings: (newSettings: Partial<StoreSettings>) => void;
  resetToDemo: () => void;
  resetToZero: () => void;
  exportDataJSON: () => string;
  exportCustomBackup: (options: CustomBackupOptions) => string;
  importDataJSON: (jsonStr: string) => { success: boolean; error?: string };
  /** استعادة أقسام محددة من إعدادات نسخة احتياطية (العروض، الموظفون، الموردون…) بإضافة غير الموجود فقط دون مسح شيء */
  restoreSettingsSections: (backupSettings: any, keys: string[]) => Record<string, { added: number; skipped: number }>;
  /** يُخرج فواتير من المزامنة السحابية (بدون سلة محذوفات ولا تعديل مخزون/دين). الأرشفة المحلية مسؤولية المستدعي. */
  archiveInvoicesByIds: (ids: string[]) => number;
  stateSnapshot: () => any;
  archiveRecords: (section: string, ids: string[]) => number;
  restoreArchived: (section: string, list: any[]) => { added: number; skipped: number };
  /** يستعيد فواتير من نسخة قديمة (يضيف غير الموجود فقط، بلا تعديل مخزون/دين) */
  restoreInvoicesFromBackup: (list: Invoice[]) => { added: number; skipped: number };
  importProductsOnly: (
    jsonStr: string,
    mode?: 'merge' | 'replace',
    onProgress?: (curr: number, total: number) => void
  ) => Promise<{ success: boolean; count: number; error?: string }>;
  addProductsBulk: (newProducts: Product[]) => Promise<{ success: boolean; count: number; error?: string }>;
  wipeAllProductsFromServer: (verificationCode: string) => Promise<{ success: boolean; error?: string }>;
  formatMoney: (amount: number) => string;
  currentUser: any;
  authLoading: boolean;
  isCloudConnected: boolean;
  isSyncing: boolean;
  lastSyncTime: string | null;
  syncNotice: string | null;
  setSyncNotice: (msg: string | null) => void;
  syncNow: () => Promise<void>;
  loginUser: (user: any) => Promise<{ success: boolean; error?: string } | void>;
  logout: () => Promise<void>;
  /** حساب المالك الأصلي عندما يكون المستخدم داخل فرع (وإلا null) */
  parentSession: any;
  branchPerm: 'full' | 'read';
  enterBranch: (branchUid: string) => Promise<{ success: boolean; error?: string }>;
  /** هل حُمِّلت بيانات هذا الحساب من السحابة (يُستعمل قبل إضافة مخزون منقول محلياً) */
  cloudReady: () => boolean;
  returnToParent: () => Promise<{ success: boolean; error?: string }>;
  sessionRole: SessionRole;
  permissions: RolePermissions;
  switchSession: (targetRole: SessionRole, passwordOrPin?: string, targetSupervisorId?: string) => Promise<{ success: boolean; error?: string }>;
  hasPermission: (action: keyof RolePermissions) => boolean;
  isSessionModalOpen: boolean;
  setIsSessionModalOpen: (open: boolean) => void;
  targetSessionForModal: SessionRole | null;
  setTargetSessionForModal: (role: SessionRole | null) => void;
  targetSupervisorIdForModal: string | null;
  setTargetSupervisorIdForModal: (id: string | null) => void;
  openSessionModal: (targetRole?: SessionRole, targetSupervisorId?: string) => void;
  currentDeviceId: string;
  currentSessionId: string;
  deviceSessions: DeviceSession[];
  /** جلسات أنهاها المالك ولم يتصل جهازها بعد ليخرج (لا تُحسب ضمن الأجهزة المسجلة) */
  terminatedSessions: DeviceSession[];
  /** حدود الأجهزة التي حددتها الإدارة لهذا الحساب */
  deviceLimits: DeviceLimits;
  refreshSessions: () => Promise<void>;
  terminateSession: (sessionId: string) => Promise<{ success: boolean }>;
  isDuplicatesModalOpen: boolean;
  setIsDuplicatesModalOpen: (open: boolean) => void;
  isActiveSessionsModalOpen: boolean;
  setIsActiveSessionsModalOpen: (open: boolean) => void;
  duplicateGroups: DuplicateProductGroup[];
  refreshDuplicates: () => DuplicateProductGroup[];
  addSalesRep: (rep: Omit<SalesRep, 'id' | 'createdAt'>) => Promise<SalesRep>;
  updateSalesRep: (id: string, updates: Partial<SalesRep>) => Promise<void>;
  deleteSalesRep: (id: string) => Promise<void>;
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  toggleTheme: () => void;
}

/** قوائم داخل الإعدادات تُدمج بالمعرّف (اتحاد) بدل أن تستبدل نسخة جهاز نسخة الآخر؛ القيمة اسم قسم شواهد الحذف. */
/** بيانات المحل (الاسم والمالك والهاتف والعنوان والعملة): تُحفظ على الحساب وعلى الجهاز للأبد، والأحدث تعديلاً يفوز (لا تمحوها نسخة سحابية أقدم) */
const PROFILE_KEYS = ['storeName', 'ownerName', 'phone', 'address', 'currency'] as const;
const profileTs = (x: any) => Date.parse(x?.profileAt || '') || 0;
const keepNewerProfile = (local: any, cloud: any): Record<string, any> => {
  if (!local || !cloud || profileTs(local) <= profileTs(cloud)) return {};
  const o: Record<string, any> = { profileAt: local.profileAt };
  for (const k of PROFILE_KEYS) if (local[k] !== undefined) o[k] = local[k];
  return o;
};
const profileKey = (uid?: string) => `pos_store_profile_${uid || 'x'}`;
const SETTINGS_MERGE: Record<string, string> = { customerDebtEntries: 'debts', expenses: 'expenses', incomes: 'incomes', supplierTxns: 'supplierTxns', promotions: 'promotions', suppliers: 'suppliers', deliveryCompanies: 'deliveryCompanies', ePayMethods: 'ePayMethods', fixedExpenses: 'fixedExpenses', stocktakes: 'stocktakes', supervisors: 'supervisors', presetShifts: 'presetShifts', looseReturns: 'looseReturns' };
/** قوائم تُدمج بالمعرّف مع حفظ ترتيب هذا الجهاز (لا ترتيب بالتاريخ) */
const KEEP_ORDER_LISTS = ['promotions', 'suppliers', 'deliveryCompanies', 'ePayMethods', 'fixedExpenses', 'stocktakes', 'supervisors', 'presetShifts', 'looseReturns'] as const;

const AppContext = createContext<AppContextType | undefined>(undefined);

const defaultEmptySettings: StoreSettings = {
  storeName: 'برنامج المفكر المحاسبي',
  ownerName: '',
  phone: '',
  address: '',
  currency: 'دينار',
  invoiceFooterNote: 'شكراً لتعاملكم معنا',
  printFormat: 'a4',
  invoiceTemplate: 'classic',
  modernHeader: {
    badgeText: 'قرطاسية',
    fontFamily: 'Amiri',
    rightBannerColor: '#1e40af',
    leftBannerColor: '#ea580c',
    activitiesText: '',
    badgeLeftText: 'جملة',
    badgeRightText: 'مفرد',
    centerIconType: 'preset',
    centerIconPreset: 'stationery',
    showBarcode: true,
    showTelegram: false,
    telegramHandle: '',
    showFacebook: false,
    facebookName: '',
    showWhatsapp: false,
    whatsappNumber: '',
    showInstagram: false,
    instagramHandle: '',
    deliveryNote: 'توصيل جميع المحافظات',
  },
  enableWholesale: true,
  showSuperWholesale: true,
  showSpecialPrice: true,
  invoiceShowCartonColumns: true,
  invoiceShowPiecePrice: false,
  quickQuantityEntry: false,
  invertEnterShortcuts: false,
  itemNotesField: false,
  allowMultiDeviceShifts: true,
  giftCostCounted: true,
  deviceMode: typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop',
  desktopLayout: 'full',
  supervisorPin: '', // لا رمز افتراضي: يختاره المالك من الإعدادات
  defaultSessionOnLaunch: 'employee',
  supervisors: [
    {
      id: 'sup_default_1',
      name: 'المشرف العام',
      pin: '',
      canConfigureShifts: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
  ],
  presetShifts: [
    {
      id: 'preset_morning',
      name: 'شفت الصباح',
      code: '1111',
      notes: 'شفت العمل الصباحي',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'preset_evening',
      name: 'شفت المساء',
      code: '2222',
      notes: 'شفت العمل المسائي',
      createdAt: '2026-01-01T00:00:00.000Z',
    }
  ],
  enableSalesReps: false,
  salesReps: [],
  defaultShowRepOnInvoice: true,
  repCommissionDefaultType: 'percentage_profit',
  theme: 'dark',
};

const readLastSyncMs = (): number => {
  try {
    const v = parseInt(localStorage.getItem('last_sync_ms') || '', 10);
    return isNaN(v) ? Date.now() : v;
  } catch {
    return Date.now();
  }
};

export const sanitizePayload = <T = any>(obj: T): T => {
  if (obj === null || obj === undefined) return null as any;
  if (obj instanceof Date) return obj.toISOString() as any;
  if (Array.isArray(obj)) return obj.filter(i => i !== undefined).map(i => sanitizePayload(i)) as any;
  if (typeof obj === 'object') {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) clean[k] = sanitizePayload(v);
    }
    return clean as any;
  }
  return obj;
};

export const createDefaultDraftOrder = (orderNumber: number = 1): POSDraftOrder => {
  const d = new Date();
  d.setDate(d.getDate() + 15);
  return {
    id: 'draft_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    orderNumber,
    cartItems: [],
    saleType: 'direct',
    globalPriceType: 'retail',
    selectedCustomerId: '',
    customCustomerName: '',
    customerPhone: '',
    discount: 0,
    paidAmount: 0,
    dueDate: d.toISOString().split('T')[0],
    notes: '',
    updatedAt: new Date().toISOString(),
  };
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<any>(() => {
    try {
      const active = localStorage.getItem('active_client_session');
      return active ? JSON.parse(active) : null;
    } catch {
      return null;
    }
  });

  const [authLoading, setAuthLoading] = useState<boolean>(() => {
    try {
      const active = localStorage.getItem('active_client_session');
      return !active;
    } catch {
      return true;
    }
  });

  const deduplicateProducts = (prods: Product[]): Product[] => {
    if (!Array.isArray(prods)) return [];
    const map = new Map<string, Product>();
    for (const p of prods) {
      if (p && p.id) {
        map.set(String(p.id), p);
      }
    }
    return Array.from(map.values());
  };

  const [products, setProductsState] = useState<Product[]>(() => {
    try {
      const cached = localStorage.getItem('cached_pos_products');
      if (cached) {
        const parsed = JSON.parse(cached);
        const clean = deduplicateProducts(parsed);
        if (Array.isArray(parsed) && clean.length !== parsed.length) {
          try {
            localStorage.setItem('cached_pos_products', JSON.stringify(clean));
          } catch {}
        }
        return clean;
      }
      return [];
    } catch {
      return [];
    }
  });

  const setProducts = (action: Product[] | ((prev: Product[]) => Product[])) => {
    setProductsState(prev => {
      const next = typeof action === 'function' ? action(prev) : action;
      return deduplicateProducts(next);
    });
  };

  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const cached = localStorage.getItem('cached_pos_customers');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const [invoices, setInvoices] = useState<Invoice[]>(() => {
    try {
      const cached = localStorage.getItem('cached_pos_invoices');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const [payments, setPayments] = useState<PaymentRecord[]>(() => {
    try {
      const raw = localStorage.getItem('cached_pos_payments');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // سلة المحذوفات وشواهد الحذف (لمنع عودة المحذوف عند المزامنة)
  const [trash, setTrash] = useState<TrashEntry[]>(() => {
    try {
      const raw = localStorage.getItem('cached_pos_trash');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? purgeTrash(parsed) : [];
    } catch {
      return [];
    }
  });
  const [tombstones, setTombstones] = useState<Tombstones>(() => {
    try {
      const raw = localStorage.getItem('cached_pos_tombstones');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  const [shifts, setShifts] = useState<Shift[]>(() => {
    try {
      const activeUser = localStorage.getItem('active_client_session');
      const uid = activeUser ? JSON.parse(activeUser)?.uid : null;
      if (uid) {
        const scopedCached = localStorage.getItem(`cached_pos_shifts_${uid}`);
        if (scopedCached) {
          const parsed = JSON.parse(scopedCached);
          if (Array.isArray(parsed)) {
            return parsed.filter(s => !s.storeUid || s.storeUid === uid);
          }
        }
      }
      const genericCached = localStorage.getItem('cached_pos_shifts');
      if (genericCached) {
        const parsed = JSON.parse(genericCached);
        if (Array.isArray(parsed)) {
          return uid ? parsed.filter(s => !s.storeUid || s.storeUid === uid) : parsed;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.removeItem('cached_pos_offers');
    } catch {}
  }, []);

  const [currentDeviceId] = useState<string>(() => getOrCreateDeviceId());
  const currentSessionId = useMemo(() => {
    return getOrCreateSessionId(currentUser?.uid || 'local');
  }, [currentUser]);

  const [deviceSessions, setDeviceSessions] = useState<DeviceSession[]>([]);
  const [terminatedSessions, setTerminatedSessions] = useState<DeviceSession[]>([]);
  const [deviceLimits, setDeviceLimits] = useState<DeviceLimits>({});
  const [isDuplicatesModalOpen, setIsDuplicatesModalOpen] = useState(false);
  const [isActiveSessionsModalOpen, setIsActiveSessionsModalOpen] = useState(false);

  const [sessionRole, setSessionRole] = useState<SessionRole>(() => {
    try {
      const saved = localStorage.getItem('active_session_role') as SessionRole;
      if (saved === 'admin' || saved === 'supervisor' || saved === 'employee') return saved;
    } catch {}
    return 'employee';
  });

  const [activeSupervisorId, setActiveSupervisorId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('active_supervisor_id') || null;
    } catch {
      return null;
    }
  });

  // معرف فريد ومستقل لكل مستخدم لعزل شفته النشطة
  const currentAccountIdentifier = useMemo(() => {
    if (!currentUser) return 'guest';
    if (sessionRole === 'supervisor' && activeSupervisorId) {
      return `${currentUser.uid}_sup_${activeSupervisorId}`;
    }
    return `${currentUser.uid}_${sessionRole}`;
  }, [currentUser, sessionRole, activeSupervisorId]);

  // استخراج الشفت النشط الحالي الخاص بهذا الحساب والمتجر فقط دون التداخل مع غيره
  const [activeShift, setActiveShift] = useState<Shift | null>(() => {
    try {
      const activeUser = localStorage.getItem('active_client_session');
      const uid = activeUser ? JSON.parse(activeUser)?.uid : null;
      const devId = getOrCreateDeviceId();
      const scopedCached = uid ? localStorage.getItem(`cached_pos_active_shift_${uid}_${devId}`) : null;
      const cachedDev = scopedCached || localStorage.getItem(`cached_pos_active_shift_${devId}`);
      if (cachedDev) {
        const parsed = JSON.parse(cachedDev);
        if (parsed?.status === 'active') {
          if (!uid || !parsed.storeUid || parsed.storeUid === uid) {
            return parsed;
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  });

  // دالة بث موحدة تستخدم قناة الذاكرة syncChannel
  const broadcastSyncEvent = (type: any, data: any, _sessionId?: string, storeUid?: string) => {
    broadcastSync(type, data, storeUid || currentUser?.uid);
  };

  // المزامنة اللحظية في أقل من ملي ثانية عبر الرام (BroadcastChannel / IPC Relay) بين النوافذ المنفصلة
  useEffect(() => {
    const unsubscribe = subscribeSync((payload: SyncMessage) => {
      // التحقق من المتجر المشغل لضمان عدم التداخل
      if (currentUser?.uid && payload.storeUid && payload.storeUid !== currentUser.uid) {
        return;
      }

      switch (payload.type) {
        case 'INVOICE_CREATED': {
          const { invoice, updatedProducts, updatedShift } = payload.data || {};
          if (invoice) {
            setInvoices(prev => {
              if (prev.some(i => i.id === invoice.id)) return prev;
              const next = [invoice, ...prev];
              try {
                localStorage.setItem('cached_pos_invoices', JSON.stringify(next));
              } catch {}
              return next;
            });
          }

          // خصم كميات المخزن فورياً في النافذة الرئيسية وباقي النوافذ
          if (Array.isArray(updatedProducts)) {
            setProducts(updatedProducts);
            try {
              localStorage.setItem('cached_pos_products', JSON.stringify(updatedProducts));
            } catch {}
          } else if (invoice?.items && Array.isArray(invoice.items)) {
            setProducts(prev => {
              const deductions = new Map<string, number>();
              invoice.items.forEach((it: any) => {
                const qty = Number(it.deductedPieces ?? it.quantity) || 0;
                deductions.set(it.productId, (deductions.get(it.productId) || 0) + qty);
              });
              const next = prev.map(p => {
                const d = deductions.get(p.id);
                if (d && d > 0) {
                  return {
                    ...p,
                    stock: Math.max(0, Math.round((p.stock - d) * 1000) / 1000),
                    updatedAt: new Date().toISOString()
                  };
                }
                return p;
              });
              try {
                localStorage.setItem('cached_pos_products', JSON.stringify(next));
              } catch {}
              return next;
            });
          }

          if (updatedShift) {
            setShifts(prev => {
              const next = prev.map(s => s.id === updatedShift.id ? updatedShift : s);
              if (!prev.some(s => s.id === updatedShift.id)) next.unshift(updatedShift);
              try {
                localStorage.setItem('cached_pos_shifts', JSON.stringify(next));
              } catch {}
              return next;
            });
            setActiveShift(prev => (prev?.id === updatedShift.id ? updatedShift : prev));
          }
          break;
        }

        case 'PRODUCT_SAVED':
        case 'PRODUCT_DELETED':
        case 'PRODUCTS_BATCH_UPDATED': {
          if (Array.isArray(payload.data.allProducts)) {
            setProducts(payload.data.allProducts);
            try {
              localStorage.setItem('cached_pos_products', JSON.stringify(payload.data.allProducts));
            } catch {}
          }
          break;
        }

        case 'STOCK_ADJUSTED': {
          if (Array.isArray(payload.data.updatedProducts)) {
            setProducts(payload.data.updatedProducts);
            try {
              localStorage.setItem('cached_pos_products', JSON.stringify(payload.data.updatedProducts));
            } catch {}
          }
          break;
        }

        case 'INVOICE_DELETED': {
          const { updatedInvoices, restoredProducts } = payload.data;
          if (Array.isArray(updatedInvoices)) {
            setInvoices(updatedInvoices);
            try {
              localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedInvoices));
            } catch {}
          }
          if (Array.isArray(restoredProducts)) {
            setProducts(restoredProducts);
            try {
              localStorage.setItem('cached_pos_products', JSON.stringify(restoredProducts));
            } catch {}
          }
          break;
        }

        case 'SHIFT_UPDATED': {
          const { shift, allShifts } = payload.data;
          if (Array.isArray(allShifts)) {
            setShifts(allShifts);
            try {
              localStorage.setItem('cached_pos_shifts', JSON.stringify(allShifts));
            } catch {}
          }
          if (shift) {
            if (shift.status === 'closed') {
              setActiveShift(prev => (prev?.id === shift.id ? null : prev));
            } else if (shift.status === 'active') {
              setActiveShift(prev => (prev?.id === shift.id ? shift : prev));
            }
          }
          break;
        }

        case 'CUSTOMERS_UPDATED': {
          const { customers: updatedCusts } = payload.data;
          if (Array.isArray(updatedCusts)) {
            setCustomers(updatedCusts);
            try {
              localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCusts));
            } catch {}
          }
          break;
        }

        case 'SETTINGS_UPDATED': {
          const { settings: newSettings } = payload.data;
          if (newSettings) {
            setSettings(prev => ({ ...prev, ...newSettings }));
            try {
              localStorage.setItem('cached_pos_settings', JSON.stringify(newSettings));
            } catch {}
          }
          break;
        }
      }
    });

    return () => unsubscribe();
  }, [currentSessionId, currentUser?.uid]);

  const [isStartShiftModalOpen, setIsStartShiftModalOpen] = useState(false);
  const [isEndShiftModalOpen, setIsEndShiftModalOpen] = useState(false);
  const [selectedShiftForDetails, setSelectedShiftForDetails] = useState<Shift | null>(null);

  const [settings, setSettings] = useState<StoreSettings>(() => {
    try {
      const cached = localStorage.getItem('cached_pos_settings');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.storeName === 'نظام المبيعات والمخزن' || !parsed.storeName) {
          parsed.storeName = 'برنامج المفكر المحاسبي';
        }
        return parsed;
      }
      return defaultEmptySettings;
    } catch {
      return defaultEmptySettings;
    }
  });

  // مزامنة activeShift عند تبديل المستخدم أو الجلسة لضمان عزله التام لكل متجر ولكل حساب
  // نشر قائمة الموظفين لبرنامج «تسجيل الموظفين» تلقائياً عند تغييرها (فقط إن أُنشئ مفتاح للبرنامج)
  const staffEmps = (settings as any)?.accounting?.employees;
  const staffHadRef = useRef(false); // رأينا موظفين بعد تحميل الحساب: الفراغ بعدها حذف متعمَّد لا تحميل ناقص
  useEffect(() => {
    // لا ننشر قائمة فارغة أو غير مؤكدة من السحابة تلقائياً (كانت تمحو موظفي برنامج الحضور)
    if (!Array.isArray(staffEmps) || !currentUser?.uid || cloudLoadedRef.current !== currentUser.uid) return;
    if (staffEmps.length === 0) {
      if (!staffHadRef.current) return;
      staffHadRef.current = false; // حُذف آخر موظف عمداً: ننشر قائمة فارغة كي لا يبقى المحذوف مقبولاً في التسجيل
    } else staffHadRef.current = true;
    const t = setTimeout(() => { void autoPublishStaffEmployees(staffEmps).catch(() => {}); }, 5000);
    return () => clearTimeout(t);
  }, [staffEmps, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser) {
      setActiveShift(null);
      return;
    }

    const currentUid = currentUser.uid;
    const multiDevice = settings.allowMultiDeviceShifts !== false;
    const candidates = shifts.filter(s => {
      if (s.status !== 'active') return false;
      // عند تفعيل الشفتات المتعددة: لا نتبنّى شفتاً فتحه جهاز آخر، لكل جهاز شفته المستقل
      if (multiDevice && s.deviceId && s.deviceId !== currentDeviceId) return false;
      // لا يُعرض شفت لمتجر آخر إطلاقاً
      if (s.storeUid && s.storeUid !== currentUid) return false;
      if (s.openedBy?.uid && s.openedBy.uid.startsWith('user_') && s.openedBy.uid !== currentUid) return false;

      // الشفت يخص الجهاز/المتجر وليس دور الجلسة: تبديل الجلسة (موظف/مشرف/أدمن) لا يخفي الشفت الجاري
      return true;
    });

    const myActive = candidates.find(s => s.deviceId === currentDeviceId) || candidates[0];
    setActiveShift(myActive || null);
  }, [shifts, currentUser, currentDeviceId, settings.allowMultiDeviceShifts]);


  // إعادة تقييم مدد تفعيل الميزات كل دقيقة (انتهاء المدة أو بدؤها دون إعادة تحميل)
  const [, setTimerTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTimerTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  const [storeFeatures, setStoreFeatures] = useState<StoreFeatures>(() => {
    try {
      const cached = localStorage.getItem('cached_pos_features');
      if (cached) return JSON.parse(cached);
      if (settings?.features) return settings.features;
    } catch {}
    return DEFAULT_STORE_FEATURES;
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('mufakir_theme');
      if (saved === 'light' || saved === 'dark') return saved;
      const cachedSettings = localStorage.getItem('cached_pos_settings');
      if (cachedSettings) {
        const parsed = JSON.parse(cachedSettings);
        if (parsed.theme === 'light' || parsed.theme === 'dark') return parsed.theme;
      }
    } catch {}
    return 'dark';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.setAttribute('data-theme', 'light');
    }
    try {
      localStorage.setItem('mufakir_theme', theme);
    } catch {}
  }, [theme]);

  // مزامنة تخصيص الألوان القادم من الإعدادات (السحابة) مع هذا الجهاز
  useEffect(() => {
    const tc = settings?.themeCustom;
    if (tc) {
      try {
        if (localStorage.getItem('mufakir_theme_custom') !== JSON.stringify(tc)) {
          localStorage.setItem('mufakir_theme_custom', JSON.stringify(tc));
          applyThemeCustom(tc);
        }
      } catch {}
    }
  }, [settings?.themeCustom]);

  useEffect(() => {
    try {
      if (typeof settings?.autoContrast === 'boolean' && localStorage.getItem('mufakir_auto_contrast') === null) setAutoContrast(settings.autoContrast);
    } catch {}
  }, [settings?.autoContrast]);

  useEffect(() => {
    try {
      if (typeof settings?.modernMode === 'boolean' && localStorage.getItem('mufakir_modern') === null) setModernMode(settings.modernMode);
    } catch {}
  }, [settings?.modernMode]);

  useEffect(() => {
    try {
      if (settings?.deskMode === true && localStorage.getItem('mufakir_desk') === null) setUiMode('desk');
    } catch {}
  }, [settings?.deskMode]);

  const toggleTheme = () => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      updateSettings({ theme: next });
      return next;
    });
  };

  const [draftOrders, setDraftOrders] = useState<POSDraftOrder[]>(() => {
    try {
      const cached = localStorage.getItem('cached_pos_draft_orders');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [createDefaultDraftOrder(1)];
  });

  const [activeDraftId, setActiveDraftId] = useState<string>(() => {
    try {
      return localStorage.getItem('cached_pos_active_draft_id') || '';
    } catch {
      return '';
    }
  });

  const activeDraft = useMemo(() => {
    if (activeDraftId) {
      const found = draftOrders.find(d => d.id === activeDraftId);
      if (found) return found;
    }
    return draftOrders[0] || createDefaultDraftOrder(1);
  }, [draftOrders, activeDraftId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem('cached_pos_draft_orders', JSON.stringify(draftOrders));
      } catch (e) {}
    }, 250);
    return () => clearTimeout(timer);
  }, [draftOrders]);

  useEffect(() => {
    try {
      if (activeDraft.id) {
        localStorage.setItem('cached_pos_active_draft_id', activeDraft.id);
      }
    } catch (e) {}
  }, [activeDraft.id]);

  const updateActiveDraft = (updates: Partial<POSDraftOrder>) => {
    setDraftOrders(prev => {
      const targetId = activeDraft.id;
      return prev.map(order => {
        if (order.id === targetId) {
          return { ...order, ...updates, updatedAt: new Date().toISOString() };
        }
        return order;
      });
    });
  };

  const openReservationInDraft = (cartItems: InvoiceItem[], customerName: string, phone: string, notes?: string, extra?: Partial<POSDraftOrder>): string => {
    const usedNumbers = new Set(draftOrders.map(d => d.orderNumber));
    let nextNum = 1;
    while (usedNumbers.has(nextNum)) nextNum++;
    const o = { ...createDefaultDraftOrder(nextNum), cartItems, customCustomerName: customerName, customerPhone: phone, ...(notes ? { notes } : {}), ...(extra || {}) } as POSDraftOrder;
    setDraftOrders(prev => [...prev, o]);
    setActiveDraftId(o.id);
    return o.id;
  };

  const addNewDraft = (): string => {
    const usedNumbers = new Set(draftOrders.map(d => d.orderNumber));
    let nextNum = 1;
    while (usedNumbers.has(nextNum)) nextNum++;
    const newOrder = createDefaultDraftOrder(nextNum);
    setDraftOrders(prev => [...prev, newOrder]);
    setActiveDraftId(newOrder.id);
    return newOrder.id;
  };

  // إضافة مادة بالباركود إلى القائمة النشطة من أي قسم (دون الحاجة لفتح نقطة البيع)
  const addBarcodeToActiveDraft = (code: string): { found: boolean; name?: string } => {
    const clean = (code || '').trim();
    if (!clean) return { found: false };
    const product = products.find(p => [p.code, ...(p.extraCodes || [])].some(c => (c || '').toLowerCase() === clean.toLowerCase()));
    if (!product) return { found: false };
    const isWeighted = Boolean(product.isWeighted || product.unit === 'كغم' || product.unit === 'كيلو');
    setDraftOrders(prev => prev.map(order => {
      if (order.id !== activeDraft.id) return order;
      const wanted: PriceType = (order.globalPriceType || 'retail');
      const priceType: PriceType = priceTypeOn(wanted) ? wanted : 'retail';
      const items = order.cartItems || [];
      const idx = items.findIndex(it => it.productId === product.id && !it.isGift);
      let next: InvoiceItem[];
      if (idx > -1) {
        const t = items[idx];
        const q = Math.round((t.quantity + 1) * 1000) / 1000;
        const cap = isWeighted ? 1 : (t.piecesPerCarton || product.piecesPerCarton || 1);
        const upd: InvoiceItem = {
          ...t,
          quantity: q,
          deductedPieces: (!isWeighted && t.unitType === 'carton') ? q * cap : q,
          weightGrams: isWeighted ? Math.round(q * 1000) : undefined,
          total: Math.round(q * t.unitPrice),
        };
        next = [upd, ...items.filter((_, i) => i !== idx)];
      } else {
        const price = getPiecePrice(product, priceType);
        const item: InvoiceItem = {
          productId: product.id,
          productName: product.name,
          code: product.code,
          unit: isWeighted ? 'كغم' : product.unit,
          priceType,
          unitType: 'piece',
          piecesPerCarton: isWeighted ? 1 : (product.piecesPerCarton || 1),
          deductedPieces: 1,
          costPrice: product.costPrice,
          unitPrice: price,
          quantity: 1,
          isWeighted,
          weightGrams: isWeighted ? 1000 : undefined,
          total: Math.round(price),
        };
        next = [item, ...items];
      }
      return { ...order, cartItems: next, updatedAt: new Date().toISOString() };
    }));
    return { found: true, name: product.name };
  };

  const switchToDraft = (id: string) => setActiveDraftId(id);

  const clearCurrentDraft = () => {
    setDraftOrders(prev => {
      const targetId = activeDraft.id;
      return prev.map(order => {
        if (order.id === targetId) {
          const d = new Date();
          d.setDate(d.getDate() + 15);
          return {
            ...order,
            cartItems: [],
            selectedCustomerId: '',
            customCustomerName: '',
            customerPhone: '',
            discount: 0,
            paidAmount: 0,
            dueDate: d.toISOString().split('T')[0],
            notes: '',
            updatedAt: new Date().toISOString(),
          };
        }
        return order;
      });
    });
  };

  const deleteCurrentDraft = () => {
    setDraftOrders(prev => {
      const targetId = activeDraft.id;
      if (prev.length <= 1) {
        const fresh = createDefaultDraftOrder(1);
        setActiveDraftId(fresh.id);
        return [fresh];
      }
      const remaining = prev.filter(order => order.id !== targetId);
      setActiveDraftId(remaining[0].id);
      return remaining;
    });
  };

  const completeActiveDraft = () => deleteCurrentDraft();

  const [isSessionModalOpen, setIsSessionModalOpen] = useState(false);
  const [targetSessionForModal, setTargetSessionForModal] = useState<SessionRole | null>(null);
  const [targetSupervisorIdForModal, setTargetSupervisorIdForModal] = useState<string | null>(null);

  const openSessionModal = (targetRole?: SessionRole, targetSupervisorId?: string) => {
    setTargetSessionForModal(targetRole || null);
    setTargetSupervisorIdForModal(targetSupervisorId || null);
    setIsSessionModalOpen(true);
  };

  const activeSupervisorName = useMemo(() => {
    if (sessionRole !== 'supervisor') return null;
    if (activeSupervisorId && settings.supervisors) {
      const found = settings.supervisors.find(s => s.id === activeSupervisorId);
      if (found) return found.name;
    }
    return (settings.supervisors && settings.supervisors.length > 0) ? settings.supervisors[0].name : 'المشرف';
  }, [sessionRole, activeSupervisorId, settings.supervisors]);

  useEffect(() => {
    if (storeFeatures?.allowedRoles) {
      if (storeFeatures.allowedRoles[sessionRole] === false) {
        if (storeFeatures.allowedRoles.employee !== false) {
          setSessionRole('employee');
          setActiveSupervisorId(null);
          try {
            localStorage.setItem('active_session_role', 'employee');
            localStorage.removeItem('active_supervisor_id');
          } catch {}
        } else if (storeFeatures.allowedRoles.admin !== false) {
          setSessionRole('admin');
          try {
            localStorage.setItem('active_session_role', 'admin');
          } catch {}
        }
      }
    }
  }, [storeFeatures, sessionRole]);

  // إذا ألغى مالك البرنامج جلسة المشرف أو الموظف والجلسة الحالية منها، نعود لجلسة متاحة
  useEffect(() => {
    const supOff = sessionRole === 'supervisor' && !featureOn('enableSupervisor');
    const empOff = sessionRole === 'employee' && !featureOn('enableEmployee');
    if (!supOff && !empOff) return;
    const next: 'admin' | 'employee' = empOff || !featureOn('enableEmployee') ? 'admin' : 'employee';
    setSessionRole(next);
    setActiveSupervisorId(null);
    try {
      localStorage.setItem('active_session_role', next);
      localStorage.removeItem('active_supervisor_id');
    } catch {}
  }, [sessionRole, settings.enableSupervisor, settings.enableEmployee, (currentUser as any)?.enableSupervisor, (currentUser as any)?.enableEmployee]);

  // مشرف حُذف من القائمة (من جهاز آخر) وما زال مسجّلًا هنا: تُنهى جلسته ويُعاد الجهاز للموظف
  useEffect(() => {
    if (sessionRole !== 'supervisor' || !activeSupervisorId) return;
    const list = settings.supervisors || [];
    if (list.length === 0 || list.some(x => x.id === activeSupervisorId)) return;
    if (!featureOn('enableEmployee')) return;
    setSessionRole('employee');
    setActiveSupervisorId(null);
    try { localStorage.setItem('active_session_role', 'employee'); localStorage.removeItem('active_supervisor_id'); } catch {}
  }, [sessionRole, activeSupervisorId, settings.supervisors]);

  // القيود الفرعية (شفت/مشرف) لا تفتح أبداً ما هو مغلق في صلاحيات الدور: false فقط تُغلق
  const applyRestrictions = (base: RolePermissions, restrict?: Partial<RolePermissions>): RolePermissions => {
    if (!restrict) return base;
    const out: any = { ...base };
    (Object.keys(restrict) as (keyof RolePermissions)[]).forEach(k => { if (restrict[k] === false) out[k] = false; });
    return out as RolePermissions;
  };

  const permissions: RolePermissions = useMemo(() => {
    if (sessionRole === 'admin') return DEFAULT_ADMIN_PERMISSIONS;
    if (sessionRole === 'supervisor') {
      const currentSup = (settings.supervisors || []).find(s => s.id === activeSupervisorId);
      // مشرف مسجَّل الدخول بمعرّفه لكنه لم يعد في القائمة: لا صلاحيات مشرف له (تقع عليه صلاحيات الموظف)
      if (activeSupervisorId && !currentSup) {
        const roleEmp0: RolePermissions = { ...DEFAULT_EMPLOYEE_PERMISSIONS, ...(settings.employeePermissions || {}) };
        return roleEmp0;
      }
      const role: RolePermissions = { ...DEFAULT_SUPERVISOR_PERMISSIONS, ...(settings.supervisorPermissions || {}) };
      const base = applyRestrictions(role, currentSup?.permissions);
      if (currentSup && currentSup.canConfigureShifts === false) base.canConfigureShifts = false;
      return base;
    }
    const roleEmp: RolePermissions = { ...DEFAULT_EMPLOYEE_PERMISSIONS, ...(settings.employeePermissions || {}) };
    const preset = activeShift?.presetShiftId ? (settings.presetShifts || []).find(p => p.id === activeShift.presetShiftId) : undefined;
    return applyRestrictions(roleEmp, preset?.permissions);
  }, [sessionRole, activeSupervisorId, settings.supervisors, settings.supervisorPermissions, settings.employeePermissions, settings.presetShifts, activeShift?.presetShiftId]);

  const hasPermission = (action: keyof RolePermissions): boolean => {
    if (sessionRole === 'admin' || currentUser?.role === 'admin') {
      return true;
    }
    if ((action === 'canAccessShifts' || action === 'canManageShifts' || action === 'canConfigureShifts') && (storeFeatures?.enableShifts === false || !featureTimerOk((currentUser as any)?.featureTimers, 'enableShifts'))) {
      return false;
    }
    if (action === 'canManageSalesReps' && (storeFeatures?.enableSalesReps === false || !featureTimerOk((currentUser as any)?.featureTimers, 'enableSalesReps'))) {
      return false;
    }

    // إذا كانت صلاحية سعر التكلفة غير مفعلة، تحجب الأرباح والتقارير المالية تلقائياً
    const canSeeCost = !!permissions.canViewCostPrice;
    if (!canSeeCost && (action === 'canViewCostPrice' || action === 'canViewReports')) {
      return false;
    }

    // تعديل المحاسبة: يتبع «التقارير» إلا إذا أُغلق صراحةً (false). بذلك لا يفقد أحد شيئًا يوم التحديث.
    if (action === 'canManageAccounting') return permissions.canManageAccounting !== false && !!permissions.canViewReports;
    if (action === 'canManageExpenses') return permissions.canManageExpenses !== false && !!permissions.canViewReports;
    return !!permissions[action];
  };

  const switchSession = async (
    targetRole: SessionRole,
    passwordOrPin?: string,
    targetSupervisorId?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const isAllowedByPlan = storeFeatures?.allowedRoles?.[targetRole] !== false;
    if (!isAllowedByPlan) {
      return { success: false, error: `تم إلغاء تفعيل هذه الجلسة (${targetRole}) لهذا المتجر من قبل الإدارة العامة.` };
    }

    if (targetRole === 'employee') {
      setSessionRole('employee');
      setActiveSupervisorId(null);
      try {
        localStorage.setItem('active_session_role', 'employee');
        localStorage.removeItem('active_supervisor_id');
      } catch {}
      return { success: true };
    }

    if (targetRole === 'supervisor') {
      const cleanPin = (passwordOrPin || '').trim();
      const lockLeft = pinLockLeftMs();
      if (lockLeft > 0) return { success: false, error: `محاولات خاطئة كثيرة. حاول بعد ${Math.ceil(lockLeft / 60000)} دقيقة.` };
      const isAccountPass = async () => (cleanPin ? verifyAccountPassword(currentUser, cleanPin) : false);
      const supervisorsList = settings.supervisors || [];

      const targetSupId = targetSupervisorId || targetSupervisorIdForModal;
      if (targetSupId) {
        const sup = supervisorsList.find(s => s.id === targetSupId);
        if (sup) {
          if (cleanPin && ((pinUsable(sup.pin) && cleanPin === sup.pin.trim()) || (await isAccountPass()))) {
            pinOk();
            setSessionRole('supervisor');
            setActiveSupervisorId(sup.id);
            try {
              localStorage.setItem('active_session_role', 'supervisor');
              localStorage.setItem('active_supervisor_id', sup.id);
            } catch {}
            return { success: true };
          }
          pinFailed();
          return { success: false, error: `الرمز السري غير صحيح للمشرف (${sup.name})` };
        }
      }

      const matchedSup = supervisorsList.find(s => pinUsable(s.pin) && s.pin.trim() === cleanPin);
      if (matchedSup) {
        pinOk();
        setSessionRole('supervisor');
        setActiveSupervisorId(matchedSup.id);
        try {
          localStorage.setItem('active_session_role', 'supervisor');
          localStorage.setItem('active_supervisor_id', matchedSup.id);
        } catch {}
        return { success: true };
      }

      const validPin = (settings.supervisorPin || '').trim();
      if (cleanPin && ((pinUsable(validPin) && cleanPin === validPin) || (await isAccountPass()))) {
        pinOk();
        setSessionRole('supervisor');
        const fallbackId = supervisorsList[0]?.id || null;
        setActiveSupervisorId(fallbackId);
        try {
          localStorage.setItem('active_session_role', 'supervisor');
          if (fallbackId) localStorage.setItem('active_supervisor_id', fallbackId);
        } catch {}
        return { success: true };
      }

      pinFailed();
      return { success: false, error: 'الرمز السري لجلسة المشرف غير صحيح' };
    }

    if (targetRole === 'admin') {
      const cleanPass = (passwordOrPin || '').trim();
      if (!cleanPass) return { success: false, error: 'يرجى إدخال رمز الحساب (كلمة المرور)' };

      if (await verifyAccountPassword(currentUser, cleanPass)) {
        setSessionRole('admin');
        setActiveSupervisorId(null);
        try {
          localStorage.setItem('active_session_role', 'admin');
          localStorage.removeItem('active_supervisor_id');
        } catch {}
        return { success: true };
      }

      return { success: false, error: 'رمز الحساب غير صحيح.' };
    }

    return { success: false, error: 'نوع جلسة غير صالح' };
  };

  const [isCloudConnected, setIsCloudConnected] = useState<boolean>(navigator.onLine);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // إخراج فوري عند انتهاء الاشتراك أو تعطيل الحساب (دون مسح بيانات الجهاز غير المرفوعة)
  const expireSession = async (reason: 'trial_expired' | 'disabled' | 'device_limit', detail?: string) => {
    try { sessionStorage.setItem('auth_logout_reason', reason); if (detail) sessionStorage.setItem('auth_logout_detail', detail); } catch {}
    setCurrentUser(null);
    setProducts([]);
    setCustomers([]);
    setInvoices([]);
    setPayments([]);
    setShifts([]);
    setActiveShift(null);
    try {
      localStorage.removeItem('active_client_session');
      localStorage.removeItem('last_active_user_uid');
      localStorage.removeItem('active_session_role');
    } catch {}
    try { await supabase.auth.signOut(); } catch {}
  };
  const expireSessionRef = useRef(expireSession);
  expireSessionRef.current = expireSession;
  const subUserRef = useRef<any>(currentUser);
  subUserRef.current = currentUser;

  useEffect(() => {
    if (!currentUser?.uid) return;
    let lastRemote = 0;
    let running = false;
    const check = async () => {
      if (running) return;
      running = true;
      try {
        const u = subUserRef.current;
        if (!u || u.role === 'admin') return;
        if (isSubscriptionExpired(u)) { await expireSessionRef.current('trial_expired'); return; }
        if (typeof navigator !== 'undefined' && navigator.onLine && Date.now() - lastRemote > 5 * 60 * 1000) {
          lastRemote = Date.now();
          const st = await fetchAccountStatus(u.uid);
          if (!st) return;
          if (st.isActive === false) { await expireSessionRef.current('disabled'); return; }
          // إعداد سحابة المحل (مثل تفعيل نظام التغييرات) يُطبَّق فوراً دون خروج ودخول
          if (st.hasCloudField) { setShopCloudRequired(u.uid, st.requiresCloud === true); setShopCloudCfg(u.uid, st.cloud); }
          // الميزات ومددها تُحفظ في الجلسة المحلية، فتبقى سارية وتنتهي في وقتها حتى دون إنترنت
          const feats = st.features || {};
          const tm = st.featureTimers || {};
          const featChanged = Object.keys(feats).some((k) => feats[k] !== u[k]) || JSON.stringify(tm) !== JSON.stringify(u.featureTimers || {});
          const changed = featChanged || st.isPermanent !== u.isPermanent || (st.trialExpiresAt ?? null) !== (u.trialExpiresAt ?? null);
          if (changed) {
            const merged = { ...u, ...feats, featureTimers: tm, isPermanent: st.isPermanent, trialExpiresAt: st.trialExpiresAt };
            try { localStorage.setItem('active_client_session', JSON.stringify(merged)); } catch {}
            setCurrentUser(merged);
            if (isSubscriptionExpired(merged)) await expireSessionRef.current('trial_expired');
          }
        }
      } finally {
        running = false;
      }
    };
    check();
    const timer = setInterval(check, 30 * 1000);
    const onWake = () => { lastRemote = 0; check(); };
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.uid]);

  // يصفّر كل ما يخص حساباً معيناً (في الذاكرة وفي الكاش المحلي) حتى لا يتسرّب إلى حساب آخر
  // (موردون/مندوبون/عروض/مسودات/شفتات...) أو يُدمج معه عند المزامنة
  const resetAccountScopedState = () => {
    setProducts([]);
    setCustomers([]);
    setInvoices([]);
    setPayments([]);
    setShifts([]);
    setActiveShift(null);
    setSettings(defaultEmptySettings);
    setStoreFeatures(DEFAULT_STORE_FEATURES);
    setTrash([]);
    setTombstones({} as any);
    setDraftOrders([createDefaultDraftOrder(1)]);
    setActiveDraftId('');
    lastSyncMsRef.current = Date.now();
    try {
      ['cached_pos_products', 'cached_pos_customers', 'cached_pos_invoices', 'cached_pos_settings', 'cached_pos_shifts',
        'cached_pos_features', 'cached_pos_payments', 'cached_pos_trash', 'cached_pos_tombstones', 'cached_pos_active_shift',
        'cached_pos_draft_orders', 'cached_pos_active_draft_id', 'last_sync_ms'].forEach((k) => localStorage.removeItem(k));
      localStorage.setItem('last_sync_ms', String(lastSyncMsRef.current));
    } catch (e) {}
  };

  const keepStashRef = useRef(false);
  const logout = async () => {
    const prevUid = currentUser?.uid;
    // خروج حقيقي: تُمسح النسخ المحلية المحفوظة للفروع أيضاً (التبديل بين الفروع يحتفظ بها)
    if (!keepStashRef.current) { try { Object.keys(localStorage).filter(k => k.startsWith('stash_')).forEach(k => localStorage.removeItem(k)); } catch {} }
    // إزالة سجل جلسة هذا الجهاز من السحابة حتى لا يظهر كجلسة مفتوحة
    try { if (prevUid) await sessDelete(currentSessionId); } catch (e) {}
    try { clearShopTokens(); } catch (e) {}
    setCurrentUser(null);
    setProducts([]);
    setCustomers([]);
    setInvoices([]);
    setPayments([]);
    setShifts([]);
    setActiveShift(null);
    // لا تُبقِ إعدادات/مندوبي/عروض الحساب السابق في الذاكرة (كانت تنتقل إلى الحساب التالي في نفس الصفحة)
    setSettings(defaultEmptySettings);
    setStoreFeatures(DEFAULT_STORE_FEATURES);
    setTrash([]);
    setTombstones({} as any);
    setDraftOrders([createDefaultDraftOrder(1)]);
    setActiveDraftId('');
    try {
      localStorage.removeItem('cached_pos_draft_orders');
      localStorage.removeItem('cached_pos_active_draft_id');
      localStorage.removeItem('last_sync_ms');
      localStorage.removeItem('active_client_session');
      localStorage.removeItem('last_active_user_uid');
      localStorage.removeItem('cached_pos_payments');
      localStorage.removeItem('cached_pos_trash');
      localStorage.removeItem('cached_pos_tombstones');
      localStorage.removeItem('cached_pos_products');
      localStorage.removeItem('cached_pos_customers');
      localStorage.removeItem('cached_pos_invoices');
      localStorage.removeItem('cached_pos_settings');
      localStorage.removeItem('cached_pos_shifts');
      localStorage.removeItem('cached_pos_features');
      localStorage.removeItem(`cached_pos_active_shift_${currentDeviceId}`);
      localStorage.removeItem('cached_pos_active_shift');
      if (prevUid) {
        localStorage.removeItem(`cached_pos_shifts_${prevUid}`);
        localStorage.removeItem(`cached_pos_active_shift_${prevUid}_${currentDeviceId}`);
      }
    } catch (e) {}
    try {
      await supabase.auth.signOut();
    } catch (e) {}
  };

  useEffect(() => {
    if (!currentUser) {
      setAuthLoading(false);
      setShifts([]);
      setActiveShift(null);
      return;
    }
    setAuthLoading(false);

    const currentUid = currentUser.uid;
    const storeDocId = `store_${currentUid}`;

    // الكاش المحلي ملك لحساب واحد: إن تغيّر الحساب (دخول حساب آخر دون إعادة تحميل) نصفّر كل شيء قبل التحميل
    try {
      const prevOwner = localStorage.getItem('cached_pos_owner_uid');
      // مالك غير معروف (كاش قديم قبل وسم المالك) يُعامَل كغريب: السحابة تعيد بيانات الحساب الصحيحة
      const hasCache = !!(localStorage.getItem('cached_pos_settings') || localStorage.getItem('cached_pos_products'));
      if ((prevOwner && prevOwner !== currentUid) || (!prevOwner && hasCache)) resetAccountScopedState();
      localStorage.setItem('cached_pos_owner_uid', currentUid);
    } catch {}

    // تهيئة شفتات هذا المتجر تحديداً من التخزين المحلي المعزول فور تبديل الحساب
    try {
      const scopedShiftsKey = `cached_pos_shifts_${currentUid}`;
      const localScoped = localStorage.getItem(scopedShiftsKey);
      if (localScoped) {
        const parsed = JSON.parse(localScoped);
        if (Array.isArray(parsed)) {
          const cleanLocal = parsed.filter(s => !s.storeUid || s.storeUid === currentUid);
          setShifts(cleanLocal);
        } else {
          setShifts([]);
        }
      } else {
        setShifts([]);
      }
    } catch {
      setShifts([]);
    }

    const loadInitialData = async () => {
      try {
        const storeData = await getDocument('stores', storeDocId);
        if (storeData) {
          applyCloudData(storeData);
          if (storeData.features || storeData.settings?.features) {
            const rawFeats = storeData.features || storeData.settings?.features;
            const mergedFeats: StoreFeatures = {
              ...DEFAULT_STORE_FEATURES,
              ...rawFeats,
              allowedRoles: { ...DEFAULT_STORE_FEATURES.allowedRoles, ...(rawFeats.allowedRoles || {}) }
            };
            setStoreFeatures(mergedFeats);
            try {
              localStorage.setItem('cached_pos_features', JSON.stringify(mergedFeats));
            } catch {}
          }
        }
        setIsCloudConnected(true);
        setLastSyncTime(new Date().toLocaleTimeString('ar-IQ'));
      } catch (err) {
        console.warn('Initial Supabase fetch error:', err);
      }
    };

    // سحابة المحل المستقلة (إن فُعّلت من لوحة الإدارة): نعرف الوجهة أولاً ثم نقرأ ونشترك
    let cancelled = false;
    let storeSub: { unsubscribe: () => void } | null = null;
    const startCloud = async () => {
      await refreshShopCloudCfg(currentUid, () => getOwnAccount(currentUid), 2500);
      if (cancelled) return;
      loadInitialData();

    storeSub = subscribeToDocument('stores', storeDocId, (newData) => {
      if (!newData) return;

      if (newData.lastSavedByClient && newData.lastSavedByClient === currentSessionId) {
        setIsCloudConnected(true);
        setLastSyncTime(new Date().toLocaleTimeString('ar-IQ'));
        return;
      }

      applyCloudData(newData);
      if (newData.features || newData.settings?.features) {
        const rawFeats = newData.features || newData.settings?.features;
        const mergedFeats: StoreFeatures = {
          ...DEFAULT_STORE_FEATURES,
          ...rawFeats,
          allowedRoles: { ...DEFAULT_STORE_FEATURES.allowedRoles, ...(rawFeats.allowedRoles || {}) }
        };
        setStoreFeatures(mergedFeats);
        try {
          localStorage.setItem('cached_pos_features', JSON.stringify(mergedFeats));
        } catch {}
      }

      setIsCloudConnected(true);
      setLastSyncTime(new Date().toLocaleTimeString('ar-IQ'));
    });
    };
    startCloud();

    return () => {
      cancelled = true;
      (storeSub as any)?.unsubscribe();
    };
  }, [currentUser, currentSessionId]);

  // آخر حالة محدّثة (لتجنب القيم القديمة داخل المؤقتات)
  const stateRef = useRef<any>({});
  stateRef.current = { ...stateRef.current, products, customers, invoices, shifts, payments, settings, trash, tombstones };

  const lastSyncMsRef = useRef<number>(readLastSyncMs());
  const markSynced = () => {
    lastSyncMsRef.current = Date.now();
    try { localStorage.setItem('last_sync_ms', String(lastSyncMsRef.current)); } catch {}
  };

  const getActorLabel = (): string => {
    const who = activeShift?.openedBy;
    if (who?.name) return `${who.name}${who.role ? ` (${who.role})` : ''}`;
    return currentUser?.email || 'المستخدم';
  };

  // ============ إشعارات التليجرام (تُرسل عبر دالة Supabase، والتوكن محفوظ هناك) ============
  const emitTelegram = (
    event: TelegramEventKey,
    build: (ctx: FmtCtx) => { store?: string; customerId?: string; customer?: string; repId?: string; rep?: string }
  ) => {
    try {
      const tgs = stateRef.current.settings?.telegram;
      if (!featureOn('enableTelegram')) return;
      if (!tgs || !tgs.enabled || !tgs.secret || !currentUser?.uid) return;
      const ctx: FmtCtx = {
        currency: stateRef.current.settings?.currency || 'د.ع',
        storeName: currentUser?.storeName || currentUser?.displayName || '',
        actor: getActorLabel(),
        employee: activeShift?.openedBy?.name || undefined,
        includeItems: tgs.includeItems !== false,
        includeProfit: tgs.includeProfit !== false,
      };
      const m = build(ctx);
      const text = tgs.events?.[event] !== false ? m.store : undefined;
      const customerText = tgs.customerNotifications !== false ? m.customer : undefined;
      const repText = m.rep && m.repId ? m.rep : undefined;
      if (!text && !customerText && !repText) return;
      tgNotify({
        storeUid: currentUser.uid,
        secret: tgs.secret,
        text,
        customerId: m.customerId,
        customerText,
        repId: m.repId,
        repText,
      }).catch(() => {});
    } catch {}
  };

  // إشعار الزبون (واتساب للمفعَّل له + تليجرام) بحركة على حسابه: حذف تسديد/دين/قائمة أو استعادتها
  const notifyCustomerEvent = (customerId: string | undefined, o: { waText: string; tgTitle: string; rows: string[]; debtNow: number; storeKey?: TelegramEventKey; storeRows?: string[] }) => {
    if (!customerId) return;
    const emp = activeShift?.openedBy?.name || undefined;
    try { window.dispatchEvent(new CustomEvent('wa-debt', { detail: { customerId, kind: 'custom', amount: 0, newDebt: o.debtNow, text: o.waText, employee: emp } })); } catch {}
    emitTelegram(o.storeKey || 'invoiceEdited', ctx => ({
      ...(o.storeKey ? { store: formatSimple(o.tgTitle, [...(o.storeRows || o.rows), `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`], ctx) } : {}),
      customerId,
      customer: formatSimple(o.tgTitle, [...o.rows, `إجمالي حسابك الآن: <b>${Number(o.debtNow).toLocaleString()} ${tgEsc(ctx.currency)}</b>`, ctx.employee ? `🧑‍💼 الموظف: ${tgEsc(ctx.employee)}` : ''], ctx),
    }));
  };

  // ميزة مفعّلة لهذا المتجر؟ (يُلغيها مالك البرنامج من لوحة التحكم: في إعدادات المتجر أو في حساب العميل)
  const featureOn = (key: 'enableTelegram' | 'enableModernDesign' | 'enableCustomerPriceChecker' | 'enableSupervisor' | 'enableEmployee' | 'enableWholesalePrice' | 'enableSpecialPrice' | 'enableAccounting' | 'enableStaff' | 'enableSessions'): boolean =>
    (stateRef.current.settings as any)?.[key] !== false && (currentUser as any)?.[key] !== false && featureTimerOk((currentUser as any)?.featureTimers, key);

  // مستويات الأسعار التي يسمح بها مالك البرنامج لهذا المتجر (المفرد دائماً متاح؛ جملة الجملة تتبع الجملة)
  const priceTypeOn = (t: PriceType): boolean =>
    t === 'retail' ? true
    : t === 'special' ? featureOn('enableSpecialPrice')
    : featureOn('enableWholesalePrice');

  // ============ إشعار الدين للزبون عبر التليجرام (يدوي) ============
  const buildDebtReminderText = (customerId: string): string | null => {
    const st = stateRef.current;
    const cust = (st.customers || []).find((c: any) => c.id === customerId);
    if (!cust) return null;
    const tgs = st.settings?.telegram;
    const ctx: FmtCtx = {
      currency: st.settings?.currency || 'د.ع',
      storeName: currentUser?.storeName || currentUser?.displayName || '',
      includeItems: false,
      includeProfit: false,
    };
    const custInvoices = (st.invoices || [])
      .filter((i: any) => i.customerId === customerId && i.status !== 'returned' && (Number(i.remainingAmount) || 0) > 0)
      .sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const lastInv = custInvoices[0];
    const lastPay = (st.payments || [])
      .filter((p: any) => p.customerId === customerId && !p.voided)
      .sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
    return formatDebtReminder(
      cust.name,
      Number(cust.totalDebt) || 0,
      lastInv ? { amount: Number(lastInv.remainingAmount) || 0, date: lastInv.date } : null,
      lastPay ? { amount: Number(lastPay.amount) || 0, date: lastPay.date } : null,
      ctx
    );
  };

  const sendDebtReminder = async (customerId: string): Promise<{ ok: boolean; sent: number; error?: string }> => {
    const tgs = stateRef.current.settings?.telegram;
    if (!featureOn('enableTelegram') || !tgs || !tgs.secret || !currentUser?.uid) return { ok: false, sent: 0, error: 'التليجرام غير مفعّل أو غير مربوط للمتجر.' };
    const text = buildDebtReminderText(customerId);
    if (!text) return { ok: false, sent: 0, error: 'الزبون غير موجود.' };
    try {
      const r: any = await tgNotify({ storeUid: currentUser.uid, secret: tgs.secret, customerId, customerText: text });
      return { ok: true, sent: Number(r?.sent) || 0 };
    } catch (e: any) {
      return { ok: false, sent: 0, error: String(e?.message || 'فشل الإرسال') };
    }
  };

  const sendDebtRemindersToAll = async (onProgress?: (done: number, total: number) => void) => {
    const list = [...(stateRef.current.customers || [])];
    const tgs = stateRef.current.settings?.telegram;
    if (!featureOn('enableTelegram') || !tgs || !tgs.secret || !currentUser?.uid) {
      return { total: list.length, sent: 0, notLinked: 0, failed: 0, error: 'التليجرام غير مفعّل أو غير مربوط للمتجر.' };
    }
    let sent = 0, notLinked = 0, failed = 0;
    for (let i = 0; i < list.length; i++) {
      const r = await sendDebtReminder(list[i].id);
      if (!r.ok) failed++;
      else if (r.sent > 0) sent++;
      else notLinked++;
      onProgress?.(i + 1, list.length);
      await new Promise(res => setTimeout(res, 60));
    }
    return { total: list.length, sent, notLinked, failed };
  };

  // دمج النسخة المحلية مع السحابية: الأحدث يفوز عند التعارض، وغير المتعارض يُدمج،
  // والنسخة الخاسرة تُحفظ في سلة المحذوفات للاستعادة.
  const computeMerge = (snap: any, cloud: any) => {
    const since = lastSyncMsRef.current || 0;
    const tombs = mergeTombstones(snap.tombstones, cloud?.tombstones);
    const conflicts: TrashEntry[] = [];
    const track = (section: SyncSection, label: (x: any) => string, losers: any[], merged: any[] = [], localList: any[] = []) =>
      losers.forEach(l => {
        const w = merged.find((x: any) => String(x?.id) === String(l?.id));
        const side: 'local' | 'cloud' = localList.includes(l) ? 'local' : 'cloud';
        conflicts.push({ ...makeTrashEntry(section, l, label(l), 'conflict', 'مزامنة', 'نسخة قديمة استُبدلت عند المزامنة'), explain: buildConflictExplain(l, w, side, side === 'local' ? getActorLabel() : undefined) });
      });

    const prod = mergeCollection<any>(snap.products, cloud?.products || [], tombs.products || {}, since);
    track('products', x => x.name || 'مادة', prod.losers, prod.merged, snap.products);
    const cust = mergeCollection<any>(snap.customers, cloud?.customers || [], tombs.customers || {}, since);
    track('customers', x => x.name || 'زبون', cust.losers, cust.merged, snap.customers);
    const inv = mergeCollection<any>(snap.invoices, cloud?.invoices || [], tombs.invoices || {}, since);
    track('invoices', x => `${x.invoiceNumber || ''} - ${x.customerName || ''}`, inv.losers, inv.merged, snap.invoices);
    inv.merged.sort((x: any, y: any) => new Date(y.date || 0).getTime() - new Date(x.date || 0).getTime());
    const reps = mergeCollection<any>(snap.settings?.salesReps || [], cloud?.settings?.salesReps || [], tombs.reps || {}, since);
    track('reps', x => x.name || 'مندوب', reps.losers, reps.merged, snap.settings?.salesReps || []);

    // الديون اليدوية: اتحاد النسختين (بلا هذا يضيع دين أُضيف من الهاتف حين يرفع الويندوز نسخته القديمة)
    const mergeById = (key: string): any[] => {
      const tomb = (tombs as any)[SETTINGS_MERGE[key]] || {};
      const m = new Map<string, any>();
      [...(cloud?.settings?.[key] || []), ...(snap.settings?.[key] || [])].forEach((x: any) => { if (x?.id && !tomb[String(x.id)]) m.set(String(x.id), x); });
      return Array.from(m.values()).sort((x: any, y: any) => String(y.date || y.createdAt || '').localeCompare(String(x.date || x.createdAt || '')));
    };
    const debts = mergeById('customerDebtEntries');
    // قوائم الإعدادات الأخرى (العروض، الموردون، المشرفون…): اتحاد بالمعرّف مع حفظ ترتيب هذا الجهاز؛ العنصر الغائب عن نسخة جهاز لا يحذفه الرفع (الحذف بشاهد حذف فقط)
    const mergeKeep = (key: string, lc?: any[], cc?: any[], tomb0?: Record<string, string>): any[] => {
      const tomb = tomb0 || (tombs as any)[SETTINGS_MERGE[key]] || {};
      let local: any[] = (lc ?? snap.settings?.[key] ?? []).filter((x: any) => x && !(x.id && tomb[String(x.id)]));
      const seen = new Set(local.map((x: any) => String(x?.id)));
      const extra = (cc ?? cloud?.settings?.[key] ?? []).filter((x: any) => x && x.id && !tomb[String(x.id)] && !seen.has(String(x.id)));
      if (key === 'supervisors') {
        // المشرفون: النسخة الأحدث تفوز (رمز غيّره المالك أو بصمة حذفها لا يعودان من جهاز قديم لم يتزامن)
        const ts = (x: any) => { const t = Date.parse(String(x?.updatedAt || '')); return Number.isFinite(t) ? t : 0; };
        const cl = new Map<string, any>(((cc ?? cloud?.settings?.[key] ?? []) as any[]).filter((x: any) => x?.id).map((x: any) => [String(x.id), x]));
        local = local.map((x: any) => { const c = cl.get(String(x.id)); return c && ts(c) > ts(x) ? c : x; });
      }
      return [...local, ...extra];
    };
    const setExtra: Record<string, any[]> = { expenses: mergeById('expenses'), incomes: mergeById('incomes'), supplierTxns: mergeById('supplierTxns') };
    KEEP_ORDER_LISTS.forEach(k => { if (Array.isArray(snap.settings?.[k]) || Array.isArray(cloud?.settings?.[k])) setExtra[k] = mergeKeep(k); });
    // موظفو المحاسبة (داخل settings.accounting): اتحاد بالمعرّف أيضاً
    const lEmp = snap.settings?.accounting?.employees, cEmp = cloud?.settings?.accounting?.employees;
    const empMerged: any[] | undefined = (Array.isArray(lEmp) || Array.isArray(cEmp)) ? mergeKeep('employees', Array.isArray(lEmp) ? lEmp : [], Array.isArray(cEmp) ? cEmp : [], (tombs as any).employees || {}) : undefined;

    // الدفعات: إضافة فقط (دمج بالاتحاد)
    const payMap = new Map<string, any>();
    (cloud?.payments || []).forEach((x: any) => x?.id && payMap.set(String(x.id), x));
    (snap.payments || []).forEach((x: any) => x?.id && payMap.set(String(x.id), x));
    const payments = Array.from(payMap.values()).sort(
      (x: any, y: any) => new Date(y.date || 0).getTime() - new Date(x.date || 0).getTime()
    );

    // الشفتات
    const uid = currentUser?.uid;
    const cleanCloudShifts = (cloud?.shifts || [])
      .filter((sh: any) => {
        if (sh.storeUid && sh.storeUid !== uid) return false;
        if (sh.openedBy?.uid && sh.openedBy.uid.startsWith('user_') && sh.openedBy.uid !== uid) return false;
        return true;
      })
      .map((sh: any) => ({ ...sh, storeUid: uid, storeId: uid }));
    const localShifts = (snap.shifts || []).filter((sh: any) => !sh.storeUid || sh.storeUid === uid);
    const shiftTomb = tombs.shifts || {};
    const shifts = mergeShifts(localShifts, cleanCloudShifts).filter((sh: any) => !shiftTomb[String(sh.id)]);

    const trashMerged = mergeTrash(snap.trash, cloud?.trash, conflicts);
    return { products: prod.merged, customers: cust.merged, invoices: inv.merged, reps: reps.merged, debts, setExtra, empMerged, payments, shifts, trash: trashMerged, tombstones: tombs };
  };

  // تطبيق نتيجة الدمج على الحالة والتخزين المحلي
  // خريطة صور المواد المرفوعة: تُدمج من الجهاز والسحابة معاً (كل جهاز يضيف صوره) بدل أن يمسح أحدهما الآخر
  const imgMapOf = (local: any, cloud: any) => {
    const m: Record<string, number> = { ...(local?.cloudImgMap || {}) };
    for (const [k, v] of Object.entries<any>(cloud?.cloudImgMap || {})) m[k] = Math.max(Number(m[k]) || 0, Number(v) || 0);
    return Object.keys(m).length ? { cloudImgMap: m, cloudImgBase: cloud?.cloudImgBase || local?.cloudImgBase } : {};
  };
  const applyMergeResult = (r: ReturnType<typeof computeMerge>, takeSettings?: any) => {
    setProducts(r.products);
    setCustomers(r.customers);
    setInvoices(r.invoices as any);
    setPayments(r.payments);
    setShifts(r.shifts);
    setTrash(r.trash);
    setTombstones(r.tombstones);
    const ownerNow = currentUser?.uid;
    setSettings(prevRaw => {
      // إعدادات تخصّ حساباً آخر (العروض/الموردون/...) لا تُدمج في هذا الحساب أبداً
      const prev: any = (prevRaw as any)?._ownerUid && ownerNow && (prevRaw as any)._ownerUid !== ownerNow ? defaultEmptySettings : prevRaw;
      return {
      ...prev,
      ...(takeSettings || {}),
      ...keepNewerProfile(prev, takeSettings),
      ...imgMapOf(prev, takeSettings),
      ...(ownerNow ? { _ownerUid: ownerNow } : {}),
      salesReps: r.reps,
      customerDebtEntries: (r as any).debts,
      ...(r as any).setExtra,
      ...((r as any).empMerged ? { accounting: { ...((takeSettings as any)?.accounting ?? (prev as any).accounting ?? {}), employees: (r as any).empMerged } } : {}),
      invoiceSecret: (takeSettings?.invoiceSecret as string) || prev.invoiceSecret,
      };
    });
    stateRef.current = {
      ...stateRef.current,
      products: r.products, customers: r.customers, invoices: r.invoices, payments: r.payments,
      shifts: r.shifts, trash: r.trash, tombstones: r.tombstones,
      settings: { ...stateRef.current.settings, ...(takeSettings || {}), ...keepNewerProfile(stateRef.current.settings, takeSettings), ...imgMapOf(stateRef.current.settings, takeSettings), salesReps: r.reps, customerDebtEntries: (r as any).debts, ...(r as any).setExtra, ...((r as any).empMerged ? { accounting: { ...((takeSettings as any)?.accounting ?? (stateRef.current.settings as any)?.accounting ?? {}), employees: (r as any).empMerged } } : {}) },
    };
    try {
      localStorage.setItem('cached_pos_products', JSON.stringify(r.products));
      localStorage.setItem('cached_pos_customers', JSON.stringify(r.customers));
      localStorage.setItem('cached_pos_invoices', JSON.stringify(r.invoices));
      localStorage.setItem('cached_pos_payments', JSON.stringify(r.payments));
      localStorage.setItem('cached_pos_trash', JSON.stringify(r.trash));
      localStorage.setItem('cached_pos_tombstones', JSON.stringify(r.tombstones));
      if (currentUser?.uid) localStorage.setItem(`cached_pos_shifts_${currentUser.uid}`, JSON.stringify(r.shifts));
      localStorage.setItem('cached_pos_shifts', JSON.stringify(r.shifts));
    } catch {}
  };

  const cloudLoadedRef = useRef<string>('');
  const applyCloudData = (cloud: any) => {
    if (!cloud) return;
    cloudLoadedRef.current = currentUser?.uid || '';
    const r = computeMerge(stateRef.current, cloud);
    applyMergeResult(r, cloud.settings);
    markSynced();
    return r;
  };

  const pendingCloudSyncRef = useRef<{
    timer: any;
    override: Partial<{
      products: Product[];
      customers: Customer[];
      invoices: Invoice[];
      shifts: Shift[];
      settings: StoreSettings;
      payments: PaymentRecord[];
      __replace: boolean;
    }>;
  }>({ timer: null, override: {} });

  const uploadFailedRef = useRef('');
  /** المالك داخل فرع بصلاحية «قراءة فقط»: لا يُرفع أي تعديل لسحابة الفرع (الفرض هنا في مسار الرفع الوحيد). */
  const isReadOnlyBranch = () => { try { return localStorage.getItem('branch_perm') === 'read' && !!localStorage.getItem('parent_client_session'); } catch { return false; } };

  const saveStoreToCloud = async (
    overridePartial?: Partial<{
      products: Product[];
      customers: Customer[];
      invoices: Invoice[];
      shifts: Shift[];
      settings: StoreSettings;
      payments: PaymentRecord[];
      __replace?: boolean;
    }>,
    immediate: boolean = false
  ) => {
    if (!currentUser?.uid) return;
    if (isReadOnlyBranch() && !((window as any).__brApproveUntil > Date.now())) { pendingCloudSyncRef.current.override = {}; setSyncNotice('هذا الفرع بصلاحية «قراءة فقط»: التعديلات لا تُحفظ.'); return; }
    const storeDocId = `store_${currentUser.uid}`;

    if (overridePartial) {
      Object.assign(pendingCloudSyncRef.current.override, overridePartial);
    }

    const executeUpload = async () => {
      if (!currentUser?.uid) return;
      uploadFailedRef.current = '';
      const merged = { ...pendingCloudSyncRef.current.override };
      pendingCloudSyncRef.current.override = {};

      try {
        const forceReplace = Boolean((merged as any).__replace);
        const snap: any = { ...stateRef.current };
        (['products', 'customers', 'invoices', 'shifts', 'payments', 'settings'] as const).forEach(k => {
          if ((merged as any)[k] !== undefined) snap[k] = (merged as any)[k];
        });

        // اقرأ النسخة السحابية الحالية وادمجها قبل الكتابة حتى لا نمحو تعديلات الأجهزة الأخرى
        let result: ReturnType<typeof computeMerge>;
        let cloudNow: any = null;
        if (forceReplace) {
          result = {
            products: snap.products, customers: snap.customers, invoices: snap.invoices,
            reps: snap.settings?.salesReps || [], payments: snap.payments, shifts: snap.shifts,
            trash: snap.trash, tombstones: snap.tombstones,
          } as any;
        } else {
          try {
            cloudNow = await getDocument('stores', storeDocId);
          } catch {}
          result = computeMerge(snap, cloudNow);
          applyMergeResult(result);
        }

        const rawShifts = result.shifts;
        const storeShifts = rawShifts
          .filter((s: any) => !s.storeUid || s.storeUid === currentUser.uid)
          .map((s: any) => ({ ...s, storeUid: currentUser.uid, storeId: currentUser.uid }));

        const payload = sanitizePayload({
          products: result.products,
          customers: result.customers,
          invoices: result.invoices,
          shifts: storeShifts,
          payments: result.payments,
          settings: { ...(((snap.settings as any)?._ownerUid !== currentUser.uid && cloudNow?.settings) ? { ...snap.settings, ...cloudNow.settings } : snap.settings), salesReps: result.reps, ...((result as any).debts ? { customerDebtEntries: (result as any).debts, ...(result as any).setExtra } : {}), ...((result as any).empMerged ? { accounting: { ...((snap.settings as any)?.accounting || {}), employees: (result as any).empMerged } } : {}) },
          trash: result.trash,
          tombstones: result.tombstones,
          offers: [],
          features: storeFeatures,
          enableCheckerPlus: (currentUser as any)?.enableCheckerPlus === true,
          enableImageAutoLoad: (currentUser as any)?.enableImageAutoLoad === true,
          lastSavedByClient: currentSessionId,
          updatedAt: new Date().toISOString()
        });

        await setDocument('stores', storeDocId, payload);
        markSynced();
        setIsCloudConnected(true);
        setLastSyncTime(new Date().toLocaleTimeString('ar-IQ'));
      } catch (err) {
        console.warn('Background save notice:', err);
        setIsCloudConnected(false); // فشل الحفظ في السحابة: أظهر ذلك بدل أن تبدو المبيعات محفوظة
        uploadFailedRef.current = String((err as any)?.message || err || 'خطأ غير معروف');
      }
    };

    if (immediate) {
      if (pendingCloudSyncRef.current.timer) {
        clearTimeout(pendingCloudSyncRef.current.timer);
        pendingCloudSyncRef.current.timer = null;
      }
      return executeUpload();
    }

    if (pendingCloudSyncRef.current.timer) {
      clearTimeout(pendingCloudSyncRef.current.timer);
    }
    pendingCloudSyncRef.current.timer = setTimeout(() => {
      pendingCloudSyncRef.current.timer = null;
      executeUpload();
    }, 450);
  };

  const syncNow = async () => {
    if (!currentUser?.uid) return;
    setIsSyncing(true);
    setSyncNotice('جاري المزامنة مع السحابة...');
    try {
      const storeDocId = `store_${currentUser.uid}`;
      const cloudData = await getDocument('stores', storeDocId);
      if (cloudData) {
        applyCloudData(cloudData);

        if (cloudData.features || cloudData.settings?.features) {
          const rawFeats = cloudData.features || cloudData.settings?.features;
          const mergedFeats: StoreFeatures = {
            ...DEFAULT_STORE_FEATURES,
            ...rawFeats,
            allowedRoles: { ...DEFAULT_STORE_FEATURES.allowedRoles, ...(rawFeats.allowedRoles || {}) }
          };
          setStoreFeatures(mergedFeats);
          try {
            localStorage.setItem('cached_pos_features', JSON.stringify(mergedFeats));
          } catch {}
        }

        await saveStoreToCloud(undefined, true);
      } else {
        await saveStoreToCloud(undefined, true);
      }
      if (uploadFailedRef.current) {
        const why = uploadFailedRef.current;
        setIsCloudConnected(false);
        setSyncNotice(`⚠️ فشل رفع التغييرات إلى السحابة: ${/57014|statement timeout/i.test(why) ? 'انتهت مهلة قاعدة بيانات المحل (البيانات كبيرة) — اطلب من الإدارة «رفع تعديلات السحابات»' : why}`);
        setTimeout(() => setSyncNotice(null), 9000);
        return;
      }
      setIsCloudConnected(true);
      setLastSyncTime(new Date().toLocaleTimeString('ar-IQ'));
      setSyncNotice('✅ اكتملت المزامنة بنجاح.');
      setTimeout(() => setSyncNotice(null), 3500);
    } catch {
      setIsCloudConnected(false);
      setSyncNotice('تعذر الاتصال بالسحابة، يرجى فحص الإنترنت.');
      setTimeout(() => setSyncNotice(null), 3500);
    } finally {
      setIsSyncing(false);
    }
  };

  const makeStockLog = (qty: number, type: 'purchase' | 'adjust' | 'price', note?: string, costPrice?: number, prevCostPrice?: number, dates?: { productionDate?: string; expiryDate?: string }): StockLogEntry => ({
    id: 'sl_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    date: new Date().toISOString(),
    qty,
    type,
    ...(note ? { note } : {}),
    ...(typeof costPrice === 'number' ? { costPrice } : {}),
    ...(typeof prevCostPrice === 'number' && prevCostPrice !== costPrice ? { prevCostPrice } : {}),
    ...(type === 'purchase' && dates?.productionDate ? { productionDate: dates.productionDate } : {}),
    ...(type === 'purchase' && dates?.expiryDate ? { expiryDate: dates.expiryDate } : {}),
  });
  const appendStockLog = (log: StockLogEntry[] | undefined, entry: StockLogEntry): StockLogEntry[] =>
    [...(log || []), entry].slice(-500);

  const addProduct = (rawProdData: Omit<Product, 'id' | 'createdAt' | 'updatedAt'> & { stockNote?: string }): Product => {
    const { stockNote: addNote, ...prodData } = rawProdData as any;
    const now = new Date().toISOString();
    const newId = 'prod_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const currentUid = currentUser?.uid || 'offline_store';

    const newProduct: Product = {
      ...prodData,
      id: newId,
      ownerUid: currentUid,
      code: prodData.code?.trim() || `${1000 + products.length + 1}`,
      createdAt: (prodData as any).createdAt || now,
      updatedAt: now,
    };
    if ((newProduct.stock || 0) > 0 && !(newProduct.purchaseLog && newProduct.purchaseLog.length)) {
      newProduct.purchaseLog = [makeStockLog(newProduct.stock, 'purchase', addNote || 'رصيد أولي', newProduct.costPrice, undefined, { productionDate: newProduct.productionDate, expiryDate: newProduct.expiryDate })];
    }

    const updated = [newProduct, ...products];
    setProducts(updated);
    try {
      localStorage.setItem('cached_pos_products', JSON.stringify(updated));
    } catch {}
    saveStoreToCloud({ products: updated });
    broadcastSyncEvent('PRODUCT_SAVED', { product: newProduct, allProducts: updated }, currentSessionId, currentUser?.uid);
    emitTelegram('productAdded', ctx => ({ store: formatProductEvent('added', newProduct, ctx) }));
    return newProduct;
  };

  const addBulkProducts = async (itemsData: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[], onProgress?: (curr: number, total: number) => void) => {
    const now = new Date().toISOString();
    const created: Product[] = [];
    const currentUid = currentUser?.uid || '';

    for (let i = 0; i < itemsData.length; i++) {
      const item = itemsData[i];
      const newId = 'prod_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + i;
      created.push({
        ...item,
        id: newId,
        ownerUid: (item as any).ownerUid || currentUid,
        createdAt: (item as any).createdAt || now,
        updatedAt: now,
      });
      if (onProgress && i % 100 === 0) onProgress(i, itemsData.length);
    }

    const updated = [...created, ...products];
    setProducts(updated);
    try {
      localStorage.setItem('cached_pos_products', JSON.stringify(updated));
    } catch {}
    await saveStoreToCloud({ products: updated });
    broadcastSyncEvent('PRODUCTS_BATCH_UPDATED', { allProducts: updated }, currentSessionId, currentUser?.uid);
    return { success: true, count: created.length, products: created };
  };

  // إعادة احتساب أسعار الدينار لكل المواد المسعّرة بالدولار عند تغيير سعر التصريف (تُرجع عدد المواد المتأثرة)
  const applyUsdRate = (rate: number): number => {
    const r = Number(rate);
    if (!(r > 0)) return 0;
    const now = new Date().toISOString();
    let count = 0;
    const updated = products.map(p => {
      if (p.priceCurrency !== 'USD' || !p.usdPrices) return p;
      const u = p.usdPrices;
      count++;
      return {
        ...p,
        costPrice: Math.round(u.cost * r),
        retailPrice: Math.round(u.retail * r),
        wholesalePrice: Math.round(u.wholesale * r),
        superWholesalePrice: u.superWholesale ? Math.round(u.superWholesale * r) : p.superWholesalePrice,
        specialPrice: u.special ? Math.round(u.special * r) : p.specialPrice,
        updatedAt: now,
      };
    });
    if (!count) return 0;
    setProducts(updated);
    try { localStorage.setItem('cached_pos_products', JSON.stringify(updated)); } catch {}
    saveStoreToCloud({ products: updated });
    broadcastSyncEvent('PRODUCTS_BATCH_UPDATED', { allProducts: updated }, currentSessionId, currentUser?.uid);
    return count;
  };

  const updateProduct = (id: string, rawUpdates: Partial<Product> & { stockNote?: string }) => {
    const { stockNote, ...updates } = rawUpdates as any;
    const beforeProduct = products.find(p => p.id === id);
    if (beforeProduct) {
      const priceKeys: Array<[string, string]> = [['retailPrice', 'مفرد'], ['wholesalePrice', 'جملة'], ['costPrice', 'تكلفة'], ['cartonPrice', 'كرتون']];
      const ch = priceKeys.filter(([k]) => typeof (updates as any)[k] === 'number' && (updates as any)[k] !== (beforeProduct as any)[k]).map(([k, l]) => `${l}: ${(beforeProduct as any)[k] ?? 0} ← ${(updates as any)[k]}`);
      if (ch.length) logAudit('تغيير أسعار مادة', `${beforeProduct.name} · ${ch.join(' | ')}`, getActorLabel());
    }
    const finalUpdates: Partial<Product> = { ...updates, updatedAt: new Date().toISOString() };
    if (beforeProduct && !updates.purchaseLog) {
      const diff = typeof updates.stock === 'number'
        ? Math.round((updates.stock - (beforeProduct.stock || 0)) * 1000) / 1000
        : 0;
      const newCost = typeof updates.costPrice === 'number' ? updates.costPrice : beforeProduct.costPrice;
      const costChanged = typeof updates.costPrice === 'number' && updates.costPrice !== beforeProduct.costPrice;
      const retailChanged = typeof updates.retailPrice === 'number' && updates.retailPrice !== beforeProduct.retailPrice;
      let log = beforeProduct.purchaseLog;
      let changed = false;
      if (diff !== 0) {
        log = appendStockLog(log, makeStockLog(Math.abs(diff), diff > 0 ? 'purchase' : 'adjust', stockNote || 'تعديل المادة', newCost, costChanged ? beforeProduct.costPrice : undefined, { productionDate: (updates as any).productionDate, expiryDate: (updates as any).expiryDate }));
        changed = true;
      } else if (costChanged || retailChanged) {
        const e = makeStockLog(0, 'price', stockNote || (costChanged && retailChanged ? 'تغيير سعر التكلفة والبيع' : costChanged ? 'تغيير سعر التكلفة' : 'تغيير سعر البيع'), newCost, costChanged ? beforeProduct.costPrice : undefined);
        if (retailChanged) { e.salePrice = Number(updates.retailPrice); e.prevSalePrice = Number(beforeProduct.retailPrice) || 0; }
        log = appendStockLog(log, e);
        changed = true;
      }
      if (changed) finalUpdates.purchaseLog = log;
    }
    const updated = products.map(p => p.id === id ? { ...p, ...finalUpdates } : p);
    setProducts(updated);
    try {
      localStorage.setItem('cached_pos_products', JSON.stringify(updated));
    } catch {}
    saveStoreToCloud({ products: updated });
    broadcastSyncEvent('PRODUCT_SAVED', { product: finalUpdates, allProducts: updated }, currentSessionId, currentUser?.uid);
    if (beforeProduct) {
      const afterProduct = { ...beforeProduct, ...finalUpdates };
      const includeCost = stateRef.current.settings?.telegram?.includeProfit !== false;
      const changes = diffProduct(beforeProduct, afterProduct, includeCost);
      if (changes.length > 0) {
        emitTelegram('productEdited', ctx => ({ store: formatProductEvent('edited', afterProduct, ctx, changes) }));
      }
    }
  };

  // ============ سلة المحذوفات ============
  const persistTrash = (nextTrash: TrashEntry[], nextTombs: Tombstones) => {
    setTrash(nextTrash);
    setTombstones(nextTombs);
    stateRef.current = { ...stateRef.current, trash: nextTrash, tombstones: nextTombs };
    try {
      localStorage.setItem('cached_pos_trash', JSON.stringify(nextTrash));
      localStorage.setItem('cached_pos_tombstones', JSON.stringify(nextTombs));
    } catch {}
  };

  const moveToTrash = (section: SyncSection, items: any[], labelOf: (x: any) => string, details?: string) => {
    if (!items || items.length === 0) return;
    const nowIso = new Date().toISOString();
    const actor = getActorLabel();
    const entries = items.map(it => ({ ...makeTrashEntry(section, it, labelOf(it), 'deleted', actor, details), explain: { kind: 'deleted' as const, actor, shiftNo: (activeShift as any)?.shiftNumber } }));
    const tombs: Tombstones = { ...stateRef.current.tombstones };
    const secMap = { ...(tombs[section] || {}) };
    items.forEach(it => { secMap[String(it.id)] = nowIso; });
    tombs[section] = secMap;
    persistTrash(mergeTrash(entries, stateRef.current.trash), tombs);
  };

  const cleanTombstone = (section: SyncSection, id: string, tombs: Tombstones): Tombstones => {
    const sec = { ...(tombs[section] || {}) };
    delete sec[id];
    return { ...tombs, [section]: sec };
  };

  const restoreTrashEntry = (entryId: string): boolean => {
    if (!hasPermission('canDeleteInvoice')) return false; // الاستعادة تلغي حذفاً لا يملكه هذا المستخدم
    const entry: TrashEntry | undefined = stateRef.current.trash.find((e: TrashEntry) => e.id === entryId);
    if (!entry) return false;
    const now = new Date().toISOString();
    const data = { ...entry.data, updatedAt: now };
    let tombs = cleanTombstone(entry.section, entry.entityId, stateRef.current.tombstones);
    let nextTrash = stateRef.current.trash.filter((e: TrashEntry) => e.id !== entryId);
    const swapOut = (existing: any, label: string) => {
      if (existing) {
        nextTrash = mergeTrash(
          [{ ...makeTrashEntry(entry.section, existing, label, 'conflict', getActorLabel(), 'نسخة حالية استُبدلت عند الاستعادة'), explain: { kind: 'restore' as const, actor: getActorLabel(), loserAt: existing?.updatedAt || existing?.createdAt, winnerAt: entry.deletedAt } }],
          nextTrash
        );
      }
    };

    if (entry.section === 'products') {
      const existing = products.find(p => p.id === entry.entityId);
      swapOut(existing, entry.label);
      const updated = [data as Product, ...products.filter(p => p.id !== entry.entityId)];
      setProducts(updated);
      try { localStorage.setItem('cached_pos_products', JSON.stringify(updated)); } catch {}
      persistTrash(nextTrash, tombs);
      saveStoreToCloud({ products: updated });
    } else if (entry.section === 'customers') {
      const existing = customers.find(c => c.id === entry.entityId);
      swapOut(existing, entry.label);
      const updated = [data as Customer, ...customers.filter(c => c.id !== entry.entityId)];
      setCustomers(updated);
      try { localStorage.setItem('cached_pos_customers', JSON.stringify(updated)); } catch {}
      persistTrash(nextTrash, tombs);
      saveStoreToCloud({ customers: updated });
    } else if (entry.section === 'invoices') {
      const existing = invoices.find(i => i.id === entry.entityId);
      swapOut(existing, entry.label);
      const inv: any = data;
      // استعادة قائمة محذوفة: إعادة خصم المخزون وإعادة الدين الذي أضافته
      if (entry.reason === 'deleted' && !existing) {
        (inv.items || []).forEach((it: any) => {
          if (inv.status !== 'returned') adjustStock(it.productId, -(it.deductedPieces ?? it.quantity));
        });
        if (inv.debtApplied && inv.customerId && inv.status !== 'returned' && inv.remainingAmount > 0) {
          const custs = customers.map(c =>
            c.id === inv.customerId ? { ...c, updatedAt: now, totalDebt: (Number(c.totalDebt) || 0) + inv.remainingAmount } : c
          );
          setCustomers(custs);
          try { localStorage.setItem('cached_pos_customers', JSON.stringify(custs)); } catch {}
          saveStoreToCloud({ customers: custs });
        }
      }
      const updated = [inv as Invoice, ...invoices.filter(i => i.id !== entry.entityId)];
      setInvoices(updated);
      try { localStorage.setItem('cached_pos_invoices', JSON.stringify(updated)); } catch {}
      persistTrash(nextTrash, tombs);
      saveStoreToCloud({ invoices: updated });
      if (entry.reason === 'deleted' && !existing && inv.customerId) {
        const readded = inv.debtApplied && inv.status !== 'returned' && inv.remainingAmount > 0 ? Number(inv.remainingAmount) : 0;
        const debtNow = (Number(customers.find(c => c.id === inv.customerId)?.totalDebt) || 0) + readded;
        const cur0 = settings.currency || 'د.ع';
        notifyCustomerEvent(inv.customerId, {
          waText: `تمت استعادة القائمة رقم ${inv.invoiceNumber} بمبلغ ${(Number(inv.total) || 0).toLocaleString('en-US')} ${cur0} إلى حسابكم.`,
          tgTitle: '♻️ <b>استعادة قائمة إلى حسابك</b>',
          rows: [`🧾 رقم القائمة: <code>${tgEsc(inv.invoiceNumber)}</code>`, `قيمة القائمة: <b>${(Number(inv.total) || 0).toLocaleString()} ${tgEsc(cur0)}</b>`, `المتبقي منها: <b>${(Number(inv.remainingAmount) || 0).toLocaleString()} ${tgEsc(cur0)}</b>`],
          debtNow,
        });
      }
    } else if (entry.section === 'shifts') {
      const updated = [data as any as Shift, ...shifts.filter(sh => sh.id !== entry.entityId)];
      setShifts(updated);
      try {
        if (currentUser?.uid) localStorage.setItem(`cached_pos_shifts_${currentUser.uid}`, JSON.stringify(updated));
        localStorage.setItem('cached_pos_shifts', JSON.stringify(updated));
      } catch {}
      persistTrash(nextTrash, tombs);
      saveStoreToCloud({ shifts: updated });
    } else if (entry.section === 'reps') {
      const reps = settings.salesReps || [];
      swapOut(reps.find(r => r.id === entry.entityId), entry.label);
      persistTrash(nextTrash, tombs);
      updateSettings({ salesReps: [data as any, ...reps.filter(r => r.id !== entry.entityId)] });
    } else {
      persistTrash(nextTrash, tombs);
    }
    saveStoreToCloud(undefined);
    emitTelegram('trashRestored', ctx => ({
      store: formatSimple('♻️ <b>استعادة من سلة المحذوفات</b>', [
        `العنصر: ${tgEsc(entry.label)}`,
        `القسم: ${tgEsc(entry.section)}`,
        `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
      ], ctx),
    }));
    return true;
  };

  const purgeTrashEntry = (entryId: string) => {
    if (!hasPermission('canDeleteInvoice')) return; // الحذف النهائي لمن يملك صلاحية الحذف فقط
    persistTrash(stateRef.current.trash.filter((e: TrashEntry) => e.id !== entryId), stateRef.current.tombstones);
    saveStoreToCloud(undefined);
  };

  const emptyTrash = (sections?: SyncSection[]) => {
    if (!hasPermission('canDeleteInvoice')) return;
    const keep = stateRef.current.trash.filter((e: TrashEntry) => sections && !sections.includes(e.section));
    persistTrash(keep, stateRef.current.tombstones);
    saveStoreToCloud(undefined);
  };

  // تنظيف تلقائي: حذف ما مضى عليه أكثر من 3 أيام
  useEffect(() => {
    const run = () => {
      const cur: TrashEntry[] = stateRef.current.trash || [];
      const cleaned = purgeTrash(cur);
      if (cleaned.length !== cur.length) {
        persistTrash(cleaned, stateRef.current.tombstones);
        saveStoreToCloud(undefined);
      }
    };
    run();
    const t = setInterval(run, 60 * 60 * 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.uid]);

  const deleteProduct = (id: string) => {
    const gone = products.filter(p => p.id === id);
    const updated = products.filter(p => p.id !== id);
    // تختفي المادة من الشاشة فوراً؛ الأعمال الثقيلة (سلة المحذوفات، الحفظ المحلي، السحابة، البث) تُؤجَّل لما بعد الرسم
    setProducts(updated);
    setTimeout(() => {
      moveToTrash('products', gone, x => x.name || 'مادة');
      gone.forEach(dp => logAudit('حذف مادة', `${dp.name} · مخزون ${dp.stock}`, getActorLabel()));
      gone.forEach(dp => emitTelegram('productDeleted', ctx => ({ store: formatProductEvent('deleted', dp, ctx) })));
      try {
        localStorage.setItem('cached_pos_products', JSON.stringify(updated));
      } catch {}
      saveStoreToCloud({ products: updated });
      broadcastSyncEvent('PRODUCT_DELETED', { productId: id, allProducts: updated }, currentSessionId, currentUser?.uid);
    }, 30);
  };

  const batchDeleteProducts = async (
    productIdsToDelete: string[],
    stockIncrements?: Record<string, number>
  ): Promise<{ success: boolean; deletedCount: number; error?: string }> => {
    if (!productIdsToDelete || productIdsToDelete.length === 0) {
      return { success: true, deletedCount: 0 };
    }

    try {
      const deleteSet = new Set(productIdsToDelete);
      const increments = stockIncrements || {};
      moveToTrash('products', products.filter(p => deleteSet.has(p.id)), x => x.name || 'مادة');
      const deletedList = products.filter(p => deleteSet.has(p.id));
      if (deletedList.length === 1) {
        emitTelegram('productDeleted', ctx => ({ store: formatProductEvent('deleted', deletedList[0], ctx) }));
      } else if (deletedList.length > 1) {
        emitTelegram('productDeleted', ctx => ({
          store: formatSimple('🗑️ <b>حذف مواد</b>', [
            `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
            `العدد: ${deletedList.length}`,
            ...deletedList.slice(0, 40).map(d => `• ${tgEsc(d.name)} (${tgEsc(d.code)})`),
            deletedList.length > 40 ? `… و${deletedList.length - 40} أخرى` : '',
            'ℹ️ نُقلت إلى سلة المحذوفات (3 أيام).',
          ], ctx),
        }));
      }

      const updatedProducts = products
        .filter(p => !deleteSet.has(p.id))
        .map(p => {
          const inc = increments[p.id];
          if (inc && inc > 0) {
            return {
              ...p,
              stock: Math.max(0, Math.round(((p.stock || 0) + inc) * 1000) / 1000),
              updatedAt: new Date().toISOString()
            };
          }
          return p;
        });

      const deletedCount = products.length - updatedProducts.length;

      setProducts(updatedProducts);
      try {
        localStorage.setItem('cached_pos_products', JSON.stringify(updatedProducts));
      } catch {}

      await saveStoreToCloud({ products: updatedProducts });
      broadcastSyncEvent('PRODUCTS_BATCH_UPDATED', { allProducts: updatedProducts }, currentSessionId, currentUser?.uid);
      return { success: true, deletedCount };
    } catch (err: any) {
      return { success: false, deletedCount: 0, error: err?.message || 'حدث خطأ أثناء الحذف' };
    }
  };

  const adjustStock = (id: string, delta: number, opts?: { log?: boolean }) => {
    setProducts(prev => {
      const t = prev.find(p => p.id === id);
      if (!t) return prev;
      const newStock = Math.max(0, Math.round((t.stock + delta) * 1000) / 1000);
      const realDiff = Math.round((newStock - t.stock) * 1000) / 1000;
      const logged = opts?.log && realDiff !== 0
        ? appendStockLog(t.purchaseLog, makeStockLog(Math.abs(realDiff), realDiff > 0 ? 'purchase' : 'adjust', 'تعديل من المخزن', t.costPrice))
        : t.purchaseLog;
      const updated = prev.map(p => p.id === id ? { ...p, stock: newStock, ...(logged ? { purchaseLog: logged } : {}), updatedAt: new Date().toISOString() } : p);
      try {
        localStorage.setItem('cached_pos_products', JSON.stringify(updated));
      } catch {}
      saveStoreToCloud({ products: updated });
      broadcastSyncEvent('STOCK_ADJUSTED', { productId: id, delta, updatedProducts: updated }, currentSessionId, currentUser?.uid);
      return updated;
    });
  };

  const applyStockChanges = (changes: StockChangeInput[], newProducts?: Product[]) => {
    const valid = (changes || []).filter(c => c && c.id && Number.isFinite(c.delta) && c.delta !== 0);
    const created = (newProducts || []).filter(p => p && p.id);
    if (valid.length === 0 && created.length === 0) return;
    const trackBatches = settings.enableProductExpiry === true && settings.trackExpiryBatches !== false;
    const round3 = (n: number) => Math.round(n * 1000) / 1000;
    setProducts(prev => {
      let updated = prev;
      if (created.length) {
        const nowIso = new Date().toISOString();
        const fresh = created
          .filter(np => !prev.some(p => p.id === np.id))
          .map(np => ({
            ...np,
            ownerUid: np.ownerUid || currentUser?.uid || 'offline_store',
            createdAt: np.createdAt || nowIso,
            updatedAt: nowIso,
            ...((np.stock || 0) > 0 && !(np.purchaseLog && np.purchaseLog.length)
              ? { purchaseLog: [makeStockLog(np.stock, 'purchase', 'إضافة بالذكاء الاصطناعي (صورة)', np.costPrice, undefined, { productionDate: np.productionDate, expiryDate: np.expiryDate })] }
              : {}),
          } as Product));
        if (fresh.length) updated = [...fresh, ...prev];
      }
      for (const ch of valid) {
        const t = updated.find(p => p.id === ch.id);
        if (!t) continue;
        const newStock = Math.max(0, round3(t.stock + ch.delta));
        const realDiff = round3(newStock - t.stock);
        if (realDiff === 0) continue;
        const newCost = realDiff > 0 && typeof ch.costPrice === 'number' && ch.costPrice > 0 ? ch.costPrice : t.costPrice;
        const costChanged = newCost !== t.costPrice;
        const log = appendStockLog(
          t.purchaseLog,
          makeStockLog(Math.abs(realDiff), realDiff > 0 ? 'purchase' : 'adjust', ch.note || (realDiff > 0 ? 'إضافة مخصصة' : 'إنقاص مخصص'), newCost, costChanged ? t.costPrice : undefined, { productionDate: ch.productionDate, expiryDate: ch.expiryDate })
        );
        let batches = t.expiryBatches;
        if (trackBatches) {
          let b = reconcileBatches(t.expiryBatches, t.stock);
          if (realDiff > 0 && (ch.productionDate || ch.expiryDate)) b = addBatch(b, realDiff, ch.productionDate || '', ch.expiryDate || '');
          batches = reconcileBatches(b, newStock);
        }
        const next: Product = { ...t, stock: newStock, costPrice: newCost, ...(realDiff > 0 && typeof ch.retailPrice === 'number' && ch.retailPrice >= 0 ? { retailPrice: ch.retailPrice } : {}), ...(typeof ch.piecesPerCarton === 'number' && ch.piecesPerCarton >= 1 ? { piecesPerCarton: Math.floor(ch.piecesPerCarton) } : {}), purchaseLog: log, ...(batches !== undefined ? { expiryBatches: batches } : {}), updatedAt: new Date().toISOString() };
        updated = updated.map(p => (p.id === ch.id ? next : p));
      }
      if (updated === prev) return prev;
      try {
        localStorage.setItem('cached_pos_products', JSON.stringify(updated));
      } catch {}
      saveStoreToCloud({ products: updated });
      broadcastSyncEvent('PRODUCTS_BATCH_UPDATED', { allProducts: updated }, currentSessionId, currentUser?.uid);
      return updated;
    });
  };

  const addCustomer = (data: Omit<Customer, 'id' | 'createdAt' | 'totalDebt'> & { initialDebt?: number }) => {
    const newId = 'cust_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const newCust: any = {
      id: newId,
      ownerUid: currentUser?.uid || '',
      name: data.name.trim(),
      phone: data.phone.trim(),
      address: data.address?.trim() || '',
      totalDebt: data.initialDebt || 0,
      notes: data.notes?.trim() || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const updated = [newCust, ...customers];
    setCustomers(updated);
    try {
      localStorage.setItem('cached_pos_customers', JSON.stringify(updated));
    } catch {}
    saveStoreToCloud({ customers: updated });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updated }, currentSessionId, currentUser?.uid);
    emitTelegram('customerAdded', ctx => ({
      store: formatSimple('👤 <b>إضافة زبون</b>', [
        `الاسم: ${tgEsc(newCust.name)}${newCust.phone ? ` — ${tgEsc(newCust.phone)}` : ''}`,
        newCust.address ? `العنوان: ${tgEsc(newCust.address)}` : '',
        newCust.totalDebt ? `دين افتتاحي: ${newCust.totalDebt.toLocaleString()} ${tgEsc(ctx.currency)}` : '',
        `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
      ], ctx),
    }));
    return newCust;
  };

  // استيراد زبائن دفعة واحدة (حفظ وبث مرة واحدة بدل مرة لكل زبون)
  const importCustomers = (adds: { name: string; phone: string; address?: string; notes?: string; initialDebt?: number }[], updates: { id: string; patch: Partial<Customer> }[]) => {
    const now = new Date().toISOString();
    const patchMap = new Map(updates.map(u => [u.id, u.patch]));
    const created: any[] = adds.map((d, i) => ({
      id: 'cust_' + Date.now() + '_' + i + '_' + Math.random().toString(36).substring(2, 6),
      ownerUid: currentUser?.uid || '',
      name: d.name.trim(), phone: (d.phone || '').trim(), address: (d.address || '').trim(),
      totalDebt: d.initialDebt || 0, notes: (d.notes || '').trim(),
      createdAt: now, updatedAt: now,
    }));
    const merged = customers.map(c => patchMap.has(c.id) ? { ...c, ...patchMap.get(c.id), updatedAt: now } : c);
    const updated = [...created, ...merged];
    setCustomers(updated);
    try { localStorage.setItem('cached_pos_customers', JSON.stringify(updated)); } catch {}
    saveStoreToCloud({ customers: updated });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updated }, currentSessionId, currentUser?.uid);
    try { logAudit('استيراد زبائن من Excel', `أُضيف ${created.length} وحُدّث ${patchMap.size}`, getActorLabel()); } catch {}
    return { added: created.length, updated: patchMap.size };
  };

  const updateCustomer = (id: string, updates: Partial<Customer>) => {
    const updated = customers.map(c => c.id === id ? { ...c, ...updates, updatedAt: new Date().toISOString() } : c);
    setCustomers(updated);
    try {
      localStorage.setItem('cached_pos_customers', JSON.stringify(updated));
    } catch {}
    saveStoreToCloud({ customers: updated });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updated }, currentSessionId, currentUser?.uid);
  };

  const deleteCustomer = (id: string) => {
    moveToTrash('customers', customers.filter(c => c.id === id), x => x.name || 'زبون', 'يشمل رصيد الدين وقت الحذف');
    customers.filter(c => c.id === id).forEach(dc => logAudit('حذف زبون', `${dc.name} · دينه ${dc.totalDebt || 0}`, getActorLabel()));
    customers.filter(c => c.id === id).forEach(dc => emitTelegram('customerDeleted', ctx => ({
      store: formatSimple('🗑️ <b>حذف زبون</b>', [
        `👤 ${tgEsc(dc.name)}${dc.phone ? ` — ${tgEsc(dc.phone)}` : ''}`,
        `دينه وقت الحذف: ${Number(dc.totalDebt || 0).toLocaleString()} ${tgEsc(ctx.currency)}`,
        `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
        'ℹ️ نُقل إلى سلة المحذوفات (3 أيام).',
      ], ctx),
    })));
    const updated = customers.filter(c => c.id !== id);
    setCustomers(updated);
    try {
      localStorage.setItem('cached_pos_customers', JSON.stringify(updated));
    } catch {}
    saveStoreToCloud({ customers: updated });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updated }, currentSessionId, currentUser?.uid);
  };

  // إرجاع أرقام تسلسلية إلى مخزون المادة (عند حذف/إرجاع فاتورة)
  const restoreSerials = (productId: string, serials: string[]) => {
    if (!serials || serials.length === 0) return;
    setProducts(prev => {
      const t = prev.find(p => p.id === productId);
      if (!t) return prev;
      const cur = t.serials || [];
      const updated = prev.map(p => p.id === productId
        ? { ...p, serials: [...cur, ...serials.filter(sn => !cur.includes(sn))], updatedAt: new Date().toISOString() }
        : p);
      try { localStorage.setItem('cached_pos_products', JSON.stringify(updated)); } catch {}
      saveStoreToCloud({ products: updated });
      return updated;
    });
  };

  const createInvoice = (data: CreateInvoiceInput) => {
    const now = new Date().toISOString();
    const newId = 'inv_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);

    let subtotal = 0;
    let totalCost = 0;

    // خيار: هل تُحسب تكلفة الهدايا ضمن الأرباح (الافتراضي: نعم)
    const giftCostCounted = settings.giftCostCounted !== false;
    const items = data.items.map((i: InvoiceItem) => {
      const cost = i.isGift && !giftCostCounted ? 0 : i.costPrice;
      const lineNet = Math.max(0, i.unitPrice * i.quantity - (i.discount || 0));
      subtotal += lineNet;
      totalCost += cost * i.quantity;
      return { ...i, costPrice: cost, subtotal: lineNet };
    });

    const total = Math.max(0, subtotal - (data.discount || 0));
    // نقاط الولاء: تُصرف من رصيد الزبون المسجل فقط، وقيمتها لا تتجاوز قيمة القائمة
    const loy: any = (settings as any).loyalty;
    const loyCust = data.customerId ? customers.find(c => c.id === data.customerId) : undefined;
    let loyaltyPoints = 0, loyaltyAmount = 0;
    if (loy?.enabled && loyCust && Number(data.loyaltyPoints) > 0) {
      const pv = loyaltyPointValue(loy, Number(settings.usdRate) || 0);
      if (pv > 0) {
        loyaltyPoints = Math.min(Number(data.loyaltyPoints), Number(loyCust.loyaltyPoints) || 0, total / pv);
        loyaltyPoints = Math.floor(loyaltyPoints * 1e6) / 1e6;
        loyaltyAmount = Math.min(total, Math.round(loyaltyPoints * pv * 1000) / 1000);
      }
    }
    // المدفوع يشمل ما سُدِّد بالنقاط؛ النقد/الإلكتروني = المدفوع − النقاط
    const paidAmount = data.type === 'direct' ? total : Math.min(total, (data.paidAmount || 0) + loyaltyAmount);
    const remainingAmount = Math.max(0, total - paidAmount);
    const status: InvoiceStatus = remainingAmount === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

    const rawNetProfit = total - totalCost - loyaltyAmount;
    const loyaltyEarned = loyCust ? loyaltyEarnedFor(loy, total - loyaltyAmount, rawNetProfit) : 0;

    let salesRepId: string | undefined = data.salesRepId;
    let salesRepName: string | undefined = data.salesRepName;
    let salesRepCommission = 0;
    let storeNetProfit = rawNetProfit;
    let showRepOnInvoice = data.showRepOnInvoice ?? true;

    if (salesRepId && settings.salesReps) {
      const rep = settings.salesReps.find(r => r.id === salesRepId);
      if (rep) {
        salesRepName = rep.name;
        if (data.showRepOnInvoice !== undefined) {
          showRepOnInvoice = data.showRepOnInvoice;
        } else if (rep.showOnInvoice !== undefined) {
          showRepOnInvoice = rep.showOnInvoice;
        } else {
          showRepOnInvoice = settings.defaultShowRepOnInvoice ?? true;
        }

        const type = rep.commissionType || settings.repCommissionDefaultType || 'percentage_profit';
        if (type === 'percentage_sales') {
          salesRepCommission = Math.round((total * (rep.commissionRate || 0)) / 100);
        } else if (type === 'fixed_per_invoice') {
          salesRepCommission = Math.round(Math.max(0, rep.commissionRate || 0));
        } else if (type === 'fixed_per_piece') {
          const pieces = items.reduce((sum: number, it: any) => sum + (it.isGift ? 0 : (it.deductedPieces ?? it.quantity ?? 0)), 0);
          salesRepCommission = Math.round(Math.max(0, pieces * (rep.commissionRate || 0)));
        } else {
          salesRepCommission = Math.round(Math.max(0, (rawNetProfit * (rep.commissionRate || 0)) / 100));
        }
        storeNetProfit = Math.max(0, rawNetProfit - salesRepCommission);
      }
    }

    // الدين السابق للزبون المسجل قبل هذه القائمة، ويُضاف إليه الباقي من هذه القائمة
    const debtCustomer = data.customerId ? customers.find(c => c.id === data.customerId) : undefined;
    const previousDebt = debtCustomer ? (Number(debtCustomer.totalDebt) || 0) : 0;
    // الزيادة المدفوعة عن قيمة القائمة تُخصم من الدين القديم (للزبون المسجل فقط)
    // خصم الزيادة من دين الزبون = قبض دفعة دين: يحتاج صلاحية استلام الديون
    const extraPaid = debtCustomer && hasPermission('canReceiveDebtPayment') ? Math.max(0, Math.round((Number(data.extraPaid) || 0) * 1000) / 1000) : 0;
    const currentTotalDebt = previousDebt + remainingAmount - extraPaid;

    // بصمة التحقق الخاصة بالمتجر
    let storeSecret = settings.invoiceSecret;
    if (!storeSecret) {
      storeSecret = generateStoreSecret();
      updateSettings({ invoiceSecret: storeSecret });
    }
    // رقم القائمة يحمل رمز المتجر الخاص: INV-<رمز المتجر>-<السنة>-<تسلسل>
    // فلا يستطيع متجر آخر إنشاء قائمة بنفس الرقم. التسلسل = أعلى رقم موجود + 1 (لا يتكرر بعد الحذف).
    const storeCodeNew = getStoreCode(storeSecret);
    const numberPrefix = `INV-${storeCodeNew}-${new Date().getFullYear()}-`;
    const lastSeq = invoices.reduce((mx, i) => {
      const n = String(i.invoiceNumber || '');
      if (!n.startsWith(numberPrefix)) return mx;
      const v = parseInt(n.slice(numberPrefix.length), 10);
      return isNaN(v) ? mx : Math.max(mx, v);
    }, 0);
    const invoiceNumberNew = `${numberPrefix}${String(lastSeq + 1).padStart(4, '0')}`;
    const customerNameNew = data.customerName || (data.type === 'direct' ? 'زبون نقدي مباشر' : 'عميل غير مسجل');
    const sealNew = computeInvoiceSeal(storeSecret, {
      invoiceNumber: invoiceNumberNew,
      total,
      date: now,
      customerName: customerNameNew,
      itemsCount: items.length,
    });

    const newInv: any = {
      id: newId,
      storeCode: storeCodeNew,
      seal: sealNew,
      ownerUid: currentUser?.uid || '',
      invoiceNumber: invoiceNumberNew,
      date: now,
      createdAt: now,
      updatedAt: now,
      type: data.type,
      customerId: data.customerId || '',
      customerName: data.customerName || (data.type === 'direct' ? 'زبون نقدي مباشر' : 'عميل غير مسجل'),
      customerPhone: data.customerPhone || '',
      items,
      showDiscountColumn: data.showDiscountColumn === true,
      showGiftColumn: data.showGiftColumn === true,
      subtotal,
      discount: data.discount || 0,
      total,
      paidAmount,
      remainingAmount,
      previousDebt,
      currentTotalDebt,
      extraPaid: extraPaid > 0 ? extraPaid : undefined,
      // يدل على أن الباقي أُضيف فعلاً إلى رصيد الزبون (لتصحيح الرصيد عند حذف القائمة)
      debtApplied: Boolean(debtCustomer && remainingAmount > 0),
      paymentDueDate: data.paymentDueDate || '',
      status,
      notes: data.notes || '',
      specialNote: data.specialNote?.trim() ? data.specialNote.trim() : undefined,
      paymentMethod: data.type === 'direct' && data.paymentMethod ? data.paymentMethod : undefined,
      loyaltyPoints: loyaltyPoints > 0 ? loyaltyPoints : undefined,
      loyaltyAmount: loyaltyAmount > 0 ? loyaltyAmount : undefined,
      loyaltyEarned: loyaltyEarned > 0 ? loyaltyEarned : undefined,
      totalCost,
      netProfit: rawNetProfit,
      shiftId: activeShift ? activeShift.id : undefined,
      salesRepId: salesRepId || undefined,
      salesRepName: salesRepName || undefined,
      salesRepCommission,
      storeNetProfit,
      showRepOnInvoice,
      ...(data.reservationId ? { reservationId: data.reservationId } : {}),
    };

    const deductionsMap = new Map<string, number>();
    if (!data.skipStock) items.forEach(i => {
      const delta = (i.deductedPieces ?? i.quantity);
      deductionsMap.set(i.productId, (deductionsMap.get(i.productId) || 0) + delta);
    });

    const soldSerialsMap = new Map<string, string[]>();
    items.forEach((i: any) => {
      if (Array.isArray(i.serials) && i.serials.length) soldSerialsMap.set(i.productId, [...(soldSerialsMap.get(i.productId) || []), ...i.serials]);
    });
    const updatedProducts = products.map(p => {
      const deduct = deductionsMap.get(p.id);
      const sold = soldSerialsMap.get(p.id);
      if ((deduct && deduct > 0) || sold) {
        return {
          ...p,
          stock: deduct && deduct > 0 ? Math.max(0, Math.round((p.stock - deduct) * 1000) / 1000) : p.stock,
          ...(sold ? { serials: (p.serials || []).filter(sn => !sold.includes(sn)) } : {}),
          updatedAt: now,
        };
      }
      return p;
    });
    setProducts(updatedProducts);
    try {
      localStorage.setItem('cached_pos_products', JSON.stringify(updatedProducts));
    } catch {}

    const updatedInvoices = [newInv, ...invoices];
    setInvoices(updatedInvoices);
    try {
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedInvoices));
    } catch {}

    let updatedShiftsList = shifts;
    let liveUpdatedShift: Shift | null = null;
    if (activeShift) {
      const currentUid = currentUser?.uid;
      const updatedShift: Shift = {
        ...activeShift,
        storeUid: currentUid || activeShift.storeUid,
        storeId: currentUid || activeShift.storeId,
        invoicesCount: (activeShift.invoicesCount || 0) + 1,
        invoicesIds: [...(activeShift.invoicesIds || []), newId],
        totalSales: (activeShift.totalSales || 0) + total,
        totalPaid: (activeShift.totalPaid || 0) + paidAmount,
        totalRemaining: (activeShift.totalRemaining || 0) + remainingAmount,
        totalCost: (activeShift.totalCost || 0) + totalCost,
        totalProfit: (activeShift.totalProfit || 0) + (total - totalCost - loyaltyAmount),
      };
      liveUpdatedShift = updatedShift;
      setActiveShift(updatedShift);
      updatedShiftsList = shifts.map(s => s.id === updatedShift.id ? updatedShift : s);
      setShifts(updatedShiftsList);
      try {
        if (currentUid) {
          localStorage.setItem(`cached_pos_active_shift_${currentUid}_${currentDeviceId}`, JSON.stringify(updatedShift));
          localStorage.setItem(`cached_pos_shifts_${currentUid}`, JSON.stringify(updatedShiftsList));
        }
        localStorage.setItem(`cached_pos_active_shift_${currentDeviceId}`, JSON.stringify(updatedShift));
        localStorage.setItem('cached_pos_shifts', JSON.stringify(updatedShiftsList));
      } catch {}
    }

    // إضافة الباقي (الدين الجديد) إلى مجموع دين الزبون السابق
    let updatedCustomersList = customers;
    const debtChanged = !!debtCustomer && (remainingAmount > 0 || extraPaid > 0);
    const pointsDelta = loyaltyEarned - loyaltyPoints;
    if (debtCustomer && (debtChanged || pointsDelta !== 0)) {
      updatedCustomersList = customers.map(c =>
        c.id === debtCustomer.id ? {
          ...c, updatedAt: new Date().toISOString(),
          ...(debtChanged ? { totalDebt: previousDebt + remainingAmount - extraPaid } : {}),
          ...(pointsDelta !== 0 ? { loyaltyPoints: Math.max(0, Math.round(((Number(c.loyaltyPoints) || 0) + pointsDelta) * 1e6) / 1e6) } : {}),
        } : c
      );
      setCustomers(updatedCustomersList);
      try {
        localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomersList));
      } catch {}
    }

    // واتساب للزبون المسجّل: في النقد والآجل معاً (للزبائن الذين فُعّل لهم الإرسال التلقائي)
    if (debtCustomer) {
      try {
        window.dispatchEvent(new CustomEvent('wa-debt', { detail: { customerId: debtCustomer.id, kind: 'invoice', amount: total, newDebt: previousDebt + remainingAmount - extraPaid, invoiceNumber: String(invoiceNumberNew), paid: paidAmount, extraPaid, invoice: newInv, prevDebt: previousDebt, employee: activeShift?.openedBy?.name || undefined } }));
      } catch {}
    }

    // سجل دفعة للزيادة المسددة كي تظهر في كشف حساب الزبون
    let updatedPaymentsList = payments;
    if (debtCustomer && extraPaid > 0) {
      const extraPay: PaymentRecord = {
        id: 'pay_' + Date.now() + '_x',
        customerId: debtCustomer.id,
        customerName: debtCustomer.name || '',
        amount: extraPaid,
        date: now,
        notes: `زيادة مسددة مع القائمة ${invoiceNumberNew} (خُصمت من الدين القديم)`,
        receiptNumber: `REC-${Date.now()}`,
      };
      updatedPaymentsList = [extraPay, ...payments];
      setPayments(updatedPaymentsList);
      try { localStorage.setItem('cached_pos_payments', JSON.stringify(updatedPaymentsList)); } catch {}
    }

    saveStoreToCloud({
      products: updatedProducts,
      invoices: updatedInvoices,
      shifts: updatedShiftsList,
      ...(updatedCustomersList !== customers ? { customers: updatedCustomersList } : {}),
      ...(updatedPaymentsList !== payments ? { payments: updatedPaymentsList } : {}),
    });
    if (updatedCustomersList !== customers) {
      broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updatedCustomersList }, currentSessionId, currentUser?.uid);
    }

    emitTelegram('invoiceSold', ctx => ({
      store: formatInvoice(newInv, ctx, '🛒 <b>بيع قائمة</b>'),
      customerId: newInv.customerId,
      customer: newInv.customerId ? formatInvoice(newInv, ctx, '🧾 <b>قائمة جديدة على حسابك</b>', true) : undefined,
      repId: newInv.salesRepId,
      rep: (() => {
        const rep = (stateRef.current.settings?.salesReps || []).find((r: any) => r.id === newInv.salesRepId);
        if (!rep) return undefined;
        const all = (stateRef.current.invoices || []);
        const e = computeRepEarnings(rep, all.some((i: any) => i.id === newInv.id) ? all : [newInv, ...all], stateRef.current.settings?.repCommissionDefaultType);
        return formatRepNewSale(rep, newInv, e, ctx);
      })(),
    }));
    if (newInv.customerId && newInv.remainingAmount > 0) {
      emitTelegram('creditSale', ctx => ({
        store: formatSimple('💳 <b>بيع بالدين</b>', [
          `👤 الزبون: ${tgEsc(newInv.customerName)}`,
          `🧾 القائمة: <code>${tgEsc(newInv.invoiceNumber)}</code>`,
          `الدين القديم: ${newInv.previousDebt.toLocaleString()} ${tgEsc(ctx.currency)}`,
          `أُضيف عليه: <b>${newInv.remainingAmount.toLocaleString()} ${tgEsc(ctx.currency)}</b>`,
          `إجمالي دينه الآن: <b>${newInv.currentTotalDebt.toLocaleString()} ${tgEsc(ctx.currency)}</b>`,
          newInv.paymentDueDate ? `📅 الاستحقاق: ${tgEsc(newInv.paymentDueDate)}` : '',
          `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
        ], ctx),
      }));
    }

    // بث فوري في الذاكرة (<1ms) لتحديث كميات المخزن والقوائم والشفت في جميع النوافذ المفتوحة
    broadcastSyncEvent('INVOICE_CREATED', {
      invoice: newInv,
      updatedProducts,
      updatedShift: liveUpdatedShift
    }, currentSessionId, currentUser?.uid);

    return newInv;
  };

  // إلغاء أثر نقاط الولاء لقائمة حُذفت/أُرجعت كاملة: تُردّ النقاط المصروفة وتُسحب المكتسبة
  const reverseLoyalty = (list: Customer[], inv: any): Customer[] => {
    const d = (Number(inv.loyaltyPoints) || 0) - (Number(inv.loyaltyEarned) || 0);
    if (!inv.customerId || !d) return list;
    return list.map(c => c.id === inv.customerId ? { ...c, updatedAt: new Date().toISOString(), loyaltyPoints: Math.max(0, Math.round(((Number(c.loyaltyPoints) || 0) + d) * 1e6) / 1e6) } : c);
  };

  const deleteInvoice = (id: string) => {
    if (!hasPermission('canDeleteInvoice')) {
      setSyncNotice('⚠️ لا تملك صلاحية حذف الفواتير.');
      setTimeout(() => setSyncNotice(null), 4000);
      return;
    }
    const inv = invoices.find(i => i.id === id);
    if (!inv) return;
    moveToTrash('invoices', [inv], x => `${x.invoiceNumber || ''} - ${x.customerName || ''}`);
    logAudit('حذف فاتورة', `${inv.invoiceNumber} · ${inv.customerName || 'بلا زبون'} · ${inv.total}`, getActorLabel());
    emitTelegram('invoiceDeleted', ctx => ({ store: formatDeletedInvoice(inv, ctx) }));
    inv.items.forEach(i => adjustStock(i.productId, i.deductedPieces ?? i.quantity));
    inv.items.forEach(i => restoreSerials(i.productId, (i.serials || []).filter(sn => !(i.returnedSerials || []).includes(sn))));
    const updated = invoices.filter(i => i.id !== id);
    setInvoices(updated);
    try {
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updated));
    } catch {}

    // إرجاع الدين الذي أضافته هذه القائمة (للقوائم المسجلة بعد إصلاح الدين فقط)
    let customersAfterDelete = customers;
    if ((inv as any).debtApplied && inv.customerId && inv.status !== 'returned' && inv.remainingAmount > 0) {
      customersAfterDelete = customers.map(c =>
        c.id === inv.customerId ? { ...c, updatedAt: new Date().toISOString(), totalDebt: (Number(c.totalDebt) || 0) - inv.remainingAmount } : c
      );
      setCustomers(customersAfterDelete);
      try {
        localStorage.setItem('cached_pos_customers', JSON.stringify(customersAfterDelete));
      } catch {}
    }
    if (inv.status !== 'returned') {
      const rl = reverseLoyalty(customersAfterDelete, inv);
      if (rl !== customersAfterDelete) { customersAfterDelete = rl; setCustomers(rl); try { localStorage.setItem('cached_pos_customers', JSON.stringify(rl)); } catch {} }
    }
    saveStoreToCloud(customersAfterDelete !== customers ? { invoices: updated, customers: customersAfterDelete } : { invoices: updated });
    broadcastSyncEvent('INVOICE_DELETED', { invoiceId: id, updatedInvoices: updated }, currentSessionId, currentUser?.uid);
    if (inv.customerId) {
      const debtNow = Number(customersAfterDelete.find(c => c.id === inv.customerId)?.totalDebt) || 0;
      const cur0 = settings.currency || 'د.ع';
      notifyCustomerEvent(inv.customerId, {
        waText: `تم حذف القائمة رقم ${inv.invoiceNumber} بمبلغ ${(Number(inv.total) || 0).toLocaleString('en-US')} ${cur0} من حسابكم بعد تصحيح خطأ في التسجيل.`,
        tgTitle: '🗑️ <b>حذف قائمة من حسابك</b>',
        rows: [`🧾 رقم القائمة: <code>${tgEsc(inv.invoiceNumber)}</code>`, `قيمة القائمة: <b>${(Number(inv.total) || 0).toLocaleString()} ${tgEsc(cur0)}</b>`, 'حُذفت بعد تصحيح خطأ في التسجيل.'],
        debtNow,
      });
    }
  };

  const archiveInvoicesByIds = (ids: string[]): number => {
    const idSet = new Set(ids.map(String));
    const cur: Invoice[] = stateRef.current.invoices as Invoice[];
    const moved = cur.filter(i => idSet.has(String(i.id)));
    if (moved.length === 0) return 0;
    logAudit('أرشفة فواتير قديمة', `${moved.length} فاتورة أُخرجت من المزامنة`, getActorLabel());
    const nowIso = new Date().toISOString();
    const tombs: Tombstones = { ...stateRef.current.tombstones };
    const secMap = { ...(tombs.invoices || {}) };
    moved.forEach(i => { secMap[String(i.id)] = nowIso; });
    tombs.invoices = secMap;
    persistTrash(stateRef.current.trash, tombs);
    const updated = cur.filter(i => !idSet.has(String(i.id)));
    setInvoices(updated);
    stateRef.current = { ...stateRef.current, invoices: updated };
    try {
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updated));
    } catch {}
    saveStoreToCloud({ invoices: updated });
    return moved.length;
  };


  // ===== أرشفة شاملة: يُخرج سجلات قديمة من السحابة (الأرشيف المحلي والنسخ الاحتياطية مسؤولية المستدعي) أو يعيدها =====
  const stateSnapshot = () => ({ invoices: stateRef.current.invoices as any[], payments: stateRef.current.payments as any[], shifts: stateRef.current.shifts as any[], customers: stateRef.current.customers as any[], products: stateRef.current.products as any[], promotions: ((stateRef.current.settings as any)?.promotions || []) as any[] });
  const archiveRecords = (section: string, ids: string[]): number => {
    if (section === 'invoices') return archiveInvoicesByIds(ids);
    const idSet = new Set(ids.map(String));
    if (!idSet.size) return 0;
    const nowIso = new Date().toISOString();
    if (section === 'payments' || section === 'shifts') {
      const key = section as 'payments' | 'shifts';
      const cur: any[] = stateRef.current[key] || [];
      const moved = cur.filter(x => idSet.has(String(x.id)));
      if (!moved.length) return 0;
      logAudit('أرشفة سجلات قديمة', `${moved.length} ${section === 'payments' ? 'سند' : 'شفت'} أُخرجت من المزامنة`, getActorLabel());
      const tombs: Tombstones = { ...stateRef.current.tombstones };
      const m = { ...((tombs as any)[key] || {}) };
      moved.forEach(x => { m[String(x.id)] = nowIso; });
      (tombs as any)[key] = m;
      persistTrash(stateRef.current.trash, tombs);
      const next = cur.filter(x => !idSet.has(String(x.id)));
      if (key === 'payments') setPayments(next as any); else setShifts(next as any);
      stateRef.current = { ...stateRef.current, [key]: next };
      try { localStorage.setItem(`cached_pos_${key}`, JSON.stringify(next)); } catch {}
      saveStoreToCloud({ [key]: next } as any);
      return moved.length;
    }
    if (section === 'promotions') {
      const cur: any[] = (stateRef.current.settings as any)?.promotions || [];
      const next = cur.filter(x => !idSet.has(String(x.id)));
      if (next.length === cur.length) return 0;
      updateSettings({ promotions: next } as any);
      return cur.length - next.length;
    }
    if (section === 'movements') {
      let n = 0;
      const next = (stateRef.current.products as Product[]).map(p => {
        const log = p.purchaseLog || [];
        const keep = log.filter(e => !idSet.has(`${p.id}__${e.id}`));
        if (keep.length === log.length) return p;
        n += log.length - keep.length;
        return { ...p, purchaseLog: keep, updatedAt: nowIso };
      });
      if (!n) return 0;
      setProducts(next);
      stateRef.current = { ...stateRef.current, products: next };
      try { localStorage.setItem('cached_pos_products', JSON.stringify(next)); } catch {}
      saveStoreToCloud({ products: next });
      return n;
    }
    return 0;
  };
  const restoreArchived = (section: string, list: any[]): { added: number; skipped: number } => {
    if (section === 'invoices') return restoreInvoicesFromBackup(list);
    const nowIso = new Date().toISOString();
    if (section === 'payments' || section === 'shifts') {
      const key = section as 'payments' | 'shifts';
      const cur: any[] = stateRef.current[key] || [];
      const have = new Set(cur.map(x => String(x.id)));
      const fresh = (list || []).filter(x => x && x.id !== undefined && !have.has(String(x.id))).map(x => ({ ...x, updatedAt: nowIso }));
      if (!fresh.length) return { added: 0, skipped: (list || []).length };
      let tombs: Tombstones = stateRef.current.tombstones;
      fresh.forEach(x => { tombs = cleanTombstone(key, String(x.id), tombs); });
      persistTrash(stateRef.current.trash, tombs);
      const next = [...fresh, ...cur];
      if (key === 'payments') setPayments(next as any); else setShifts(next as any);
      stateRef.current = { ...stateRef.current, [key]: next };
      try { localStorage.setItem(`cached_pos_${key}`, JSON.stringify(next)); } catch {}
      saveStoreToCloud({ [key]: next } as any);
      logAudit('استعادة سجلات من نسخة', `${fresh.length} ${section === 'payments' ? 'سند' : 'شفت'}`, getActorLabel());
      return { added: fresh.length, skipped: (list || []).length - fresh.length };
    }
    if (section === 'promotions') {
      const cur: any[] = (stateRef.current.settings as any)?.promotions || [];
      const have = new Set(cur.map(x => String(x.id)));
      const fresh = (list || []).filter(x => x && x.id && !have.has(String(x.id)));
      if (fresh.length) updateSettings({ promotions: [...cur, ...fresh] } as any);
      return { added: fresh.length, skipped: (list || []).length - fresh.length };
    }
    if (section === 'movements') {
      let added = 0;
      const by = new Map<string, any[]>();
      (list || []).forEach(e => { if (e?.productId) by.set(String(e.productId), [...(by.get(String(e.productId)) || []), e]); });
      const next = (stateRef.current.products as Product[]).map(p => {
        const es = by.get(String(p.id));
        if (!es) return p;
        const log = p.purchaseLog || [];
        const have = new Set(log.map(e => String(e.id)));
        const add = es.filter(e => !have.has(String(e.entryId))).map(({ productId: _a, productName: _b, entryId, ...rest }) => ({ ...rest, id: entryId }));
        if (!add.length) return p;
        added += add.length;
        return { ...p, purchaseLog: [...log, ...add].sort((a: any, b: any) => String(b.date).localeCompare(String(a.date))), updatedAt: nowIso };
      });
      if (added) { setProducts(next); stateRef.current = { ...stateRef.current, products: next }; try { localStorage.setItem('cached_pos_products', JSON.stringify(next)); } catch {} saveStoreToCloud({ products: next }); }
      return { added, skipped: (list || []).length - added };
    }
    return { added: 0, skipped: (list || []).length };
  };

  const restoreInvoicesFromBackup = (list: Invoice[]): { added: number; skipped: number } => {
    const cur: Invoice[] = stateRef.current.invoices as Invoice[];
    const have = new Set(cur.map(i => String(i.id)));
    const nowIso = new Date().toISOString();
    const fresh: Invoice[] = [];
    let skipped = 0;
    for (const inv of list || []) {
      if (!inv || inv.id === undefined || inv.id === null || !Array.isArray((inv as any).items)) { skipped++; continue; }
      if (have.has(String(inv.id))) { skipped++; continue; }
      have.add(String(inv.id));
      fresh.push({ ...inv, updatedAt: nowIso });
    }
    if (fresh.length === 0) return { added: 0, skipped };
    logAudit('استعادة فواتير من نسخة', `${fresh.length} فاتورة`, getActorLabel());
    let tombs: Tombstones = stateRef.current.tombstones;
    fresh.forEach(i => { tombs = cleanTombstone('invoices', String(i.id), tombs); });
    persistTrash(stateRef.current.trash, tombs);
    const updated = [...fresh, ...cur];
    setInvoices(updated);
    stateRef.current = { ...stateRef.current, invoices: updated };
    try {
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updated));
    } catch {}
    saveStoreToCloud({ invoices: updated });
    return { added: fresh.length, skipped };
  };

  const returnInvoice = async (id: string, reason?: string): Promise<boolean> => {
    if (!hasPermission('canReturnInvoice') && !grantAllows('return', id)) {
      setSyncNotice('⚠️ لا تملك صلاحية استرجاع الفواتير.');
      setTimeout(() => setSyncNotice(null), 4000);
      return false;
    }
    const inv = invoices.find(i => i.id === id);
    if (!inv || inv.status === 'returned') return false;
    logAudit('إرجاع فاتورة', `${inv.invoiceNumber} · ${inv.customerName || 'بلا زبون'} · ${inv.total}${reason ? ' · ' + reason : ''}`, getActorLabel());

    inv.items.forEach(i => {
      const alreadyReturned = i.returnedQuantity || 0;
      const unreturned = Math.max(0, i.quantity - alreadyReturned);
      if (unreturned > 0) {
        const factor = (i.unitType === 'carton' && i.piecesPerCarton) ? i.piecesPerCarton : 1;
        adjustStock(i.productId, unreturned * factor);
      }
      restoreSerials(i.productId, (i.serials || []).filter(sn => !(i.returnedSerials || []).includes(sn)));
    });

    let updatedCustomers = customers;
    if (inv.customerId && inv.remainingAmount > 0) {
      updatedCustomers = customers.map(c => c.id === inv.customerId ? { ...c, updatedAt: new Date().toISOString(), totalDebt: (Number(c.totalDebt) || 0) - inv.remainingAmount } : c);
      setCustomers(updatedCustomers);
      try {
        localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers));
      } catch {}
    }

    { const rl = reverseLoyalty(updatedCustomers, inv); if (rl !== updatedCustomers) { updatedCustomers = rl; setCustomers(rl); try { localStorage.setItem('cached_pos_customers', JSON.stringify(rl)); } catch {} } }

    const updatedInv: Invoice = {
      ...inv,
      status: 'returned' as const,
      isPartiallyReturned: false,
      items: inv.items.map(it => ({ ...it, returnedQuantity: it.quantity, ...(it.serials?.length ? { returnedSerials: [...it.serials] } : {}) })),
      total: 0,
      paidAmount: 0,
      remainingAmount: 0,
      netProfit: 0,
      totalCost: 0,
      totalReturnedAmount: (inv.totalReturnedAmount || 0) + inv.total,
      updatedAt: new Date().toISOString(),
    };

    const updatedInvoices = invoices.map(i => i.id === id ? updatedInv : i);
    setInvoices(updatedInvoices);
    try {
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedInvoices));
    } catch {}
    saveStoreToCloud({ invoices: updatedInvoices, customers: updatedCustomers });
    const debtAfter = updatedCustomers.find(c => c.id === inv.customerId)?.totalDebt;
    emitTelegram('invoiceReturnedFull', ctx => ({
      store: formatReturnFull(inv, ctx, reason || ''),
      customerId: inv.customerId,
      customer: inv.customerId
        ? formatSimple('↩️ <b>إرجاع كامل لقائمتك</b>', [
            `🧾 القائمة: <code>${tgEsc(inv.invoiceNumber)}</code>`,
            `📝 السبب: ${tgEsc(reason || 'غير مذكور')}`,
            `إجمالي دينك الآن: <b>${Number(debtAfter || 0).toLocaleString()} ${tgEsc(ctx.currency)}</b>`,
          ], ctx)
        : undefined,
    }));
    consumeGrant('return', id);
    return true;
  };

  const returnPartialInvoice = async (
    invoiceId: string,
    itemsToReturn: { productId: string; quantity: number }[],
    reason: string,
    notes?: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (!hasPermission('canReturnInvoice') && !grantAllows('return', invoiceId)) {
      return { success: false, error: '⚠️ لا تملك صلاحية استرجاع المواد.' };
    }
    const inv = invoices.find(i => i.id === invoiceId);
    if (!inv || inv.status === 'returned') return { success: false, error: 'القائمة غير صالحة للإرجاع.' };

    const validItemsToReturn = itemsToReturn.filter(it => it.quantity > 0);
    if (validItemsToReturn.length === 0) {
      return { success: false, error: 'يرجى تحديد كمية مادة واحدة على الأقل للإرجاع.' };
    }

    let totalRefundAmount = 0;
    let totalCostReduction = 0;
    const now = new Date().toISOString();
    const operatorName = currentUser?.displayName || currentUser?.storeName || 'المستخدم';

    const newReturnedRecords: ReturnedItemRecord[] = [];

    const updatedInvoiceItems = inv.items.map(item => {
      const returnTarget = validItemsToReturn.find(r => r.productId === item.productId);
      // هدايا العروض لا تُسترجع (وإلا تتكرر الكمية مع سطر المادة نفسها)
      if (!returnTarget || (item.isGift && item.promoLabel)) return item;

      const currentReturned = item.returnedQuantity || 0;
      const maxReturnable = Math.max(0, item.quantity - currentReturned);
      const qtyToReturn = Math.min(returnTarget.quantity, maxReturnable);

      if (qtyToReturn <= 0) return item;

      const lineRefund = Math.round(qtyToReturn * netUnitPrice(item));
      const lineCost = qtyToReturn * (item.costPrice || 0);

      totalRefundAmount += lineRefund;
      totalCostReduction += lineCost;

      const pieceMultiplier = (item.unitType === 'carton' && item.piecesPerCarton) ? item.piecesPerCarton : 1;
      adjustStock(item.productId, Math.round(qtyToReturn * pieceMultiplier * 1000) / 1000);

      newReturnedRecords.push({
        id: 'ret_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6) + '_' + item.productId,
        productId: item.productId,
        productName: item.productName || (item as any).name || 'مادة',
        code: item.code || '',
        unit: item.unit || 'قطعة',
        quantity: qtyToReturn,
        unitPrice: item.unitPrice,
        costPrice: item.costPrice || 0,
        refundAmount: lineRefund,
        reason: reason.trim() || 'رغبة الزبون / تبديل',
        notes: notes?.trim() || '',
        returnedAt: now,
        returnedBy: operatorName,
      });

      // الأرقام التسلسلية: يُعاد آخر ما لم يُرجع منها
      let serialPatch: any = {};
      if (item.serials?.length) {
        const pool = item.serials.filter(sn => !(item.returnedSerials || []).includes(sn));
        const back = pool.slice(Math.max(0, pool.length - Math.round(qtyToReturn * pieceMultiplier)));
        restoreSerials(item.productId, back);
        serialPatch = { returnedSerials: [...(item.returnedSerials || []), ...back] };
      }
      return {
        ...item,
        ...serialPatch,
        returnedQuantity: currentReturned + qtyToReturn
      };
    });

    const allItemsFullyReturned = updatedInvoiceItems.every(i => (i.returnedQuantity || 0) >= i.quantity);

    let debtReduction = 0;
    let cashRefund = 0;

    if (inv.remainingAmount > 0) {
      debtReduction = Math.min(inv.remainingAmount, totalRefundAmount);
      cashRefund = Math.max(0, totalRefundAmount - debtReduction);
    } else {
      cashRefund = totalRefundAmount;
    }

    let updatedCustomers = customers;
    if (debtReduction > 0 && inv.customerId) {
      updatedCustomers = customers.map(c => c.id === inv.customerId ? { ...c, updatedAt: new Date().toISOString(), totalDebt: (Number(c.totalDebt) || 0) - debtReduction } : c);
      setCustomers(updatedCustomers);
      try {
        localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers));
      } catch {}
    }

    const updatedInvoice: Invoice = {
      ...inv,
      items: updatedInvoiceItems,
      subtotal: Math.max(0, (inv.subtotal || inv.total) - totalRefundAmount),
      total: Math.max(0, inv.total - totalRefundAmount),
      paidAmount: Math.max(0, inv.paidAmount - cashRefund),
      remainingAmount: Math.max(0, inv.remainingAmount - debtReduction),
      totalCost: Math.max(0, (inv.totalCost || 0) - totalCostReduction),
      netProfit: Math.max(0, (inv.netProfit || 0) - (totalRefundAmount - totalCostReduction)),
      totalReturnedAmount: (inv.totalReturnedAmount || 0) + totalRefundAmount,
      returnedItems: [...(inv.returnedItems || []), ...newReturnedRecords],
      status: allItemsFullyReturned ? 'returned' : 'partially_returned',
      isPartiallyReturned: !allItemsFullyReturned,
      updatedAt: now,
    };

    const updatedInvoices = invoices.map(i => i.id === invoiceId ? updatedInvoice : i);
    setInvoices(updatedInvoices);
    try {
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedInvoices));
    } catch {}
    saveStoreToCloud({ invoices: updatedInvoices, customers: updatedCustomers });

    const debtAfterPartial = updatedCustomers.find(c => c.id === inv.customerId)?.totalDebt;
    emitTelegram('invoiceReturnedPartial', ctx => ({
      store: formatReturnPartial(
        updatedInvoice,
        newReturnedRecords,
        ctx,
        reason,
        notes,
        { total: totalRefundAmount, debtReduction, cashRefund }
      ),
      customerId: inv.customerId,
      customer: inv.customerId
        ? formatSimple('↩️ <b>إرجاع جزئي من قائمتك</b>', [
            `🧾 القائمة: <code>${tgEsc(inv.invoiceNumber)}</code>`,
            ...newReturnedRecords.map(r => `• ${tgEsc(r.productName)} × ${r.quantity} = ${r.refundAmount.toLocaleString()} ${tgEsc(ctx.currency)}`),
            `📝 السبب: ${tgEsc(reason || 'غير مذكور')}`,
            `إجمالي دينك الآن: <b>${Number(debtAfterPartial || 0).toLocaleString()} ${tgEsc(ctx.currency)}</b>`,
          ], ctx)
        : undefined,
    }));

    consumeGrant('return', invoiceId);
    return { success: true };
  };


  const returnLooseItems = (
    lines: { productId: string; name?: string; quantity: number; unitPrice: number }[],
    customerId?: string,
    note?: string,
    opts?: { grantId?: string; consume?: boolean }
  ): { success: boolean; error?: string; refund: number; debtReduction: number; cashRefund: number } => {
    const fail = (error: string) => ({ success: false, error, refund: 0, debtReduction: 0, cashRefund: 0 });
    const gid = opts?.grantId || 'loose';
    if (!hasPermission('canReturnInvoice') && !grantAllows('return', gid)) return fail('⚠️ لا تملك صلاحية استرجاع المواد.');
    const valid = (lines || []).filter(l => l && l.productId && Number(l.quantity) > 0);
    if (valid.length === 0) return fail('أضف مادة واحدة على الأقل للإرجاع.');
    // سعر الإرجاع: لا سالب ولا غير رقمي، ولغير المدير لا يزيد عن أعلى سعر بيع للمادة
    for (const l of valid) {
      const up = Number(l.unitPrice), q = Number(l.quantity);
      if (!Number.isFinite(up) || up < 0 || !Number.isFinite(q) || q > 1e7) return fail('سعر أو كمية غير صالحة في الإرجاع.');
      if (sessionRole !== 'admin') {
        const pr: any = products.find(x => x.id === l.productId);
        const top = pr ? Math.max(Number(pr.retailPrice) || 0, Number(pr.wholesalePrice) || 0, Number(pr.superWholesalePrice) || 0, Number(pr.specialPrice) || 0) : 0;
        if (pr && top > 0 && up > top) return fail(`سعر إرجاع «${l.name || pr.name}» أعلى من سعر بيعها (${top}). اطلب المدير أو صحّح السعر.`);
      }
    }
    const refund = valid.reduce((a, l) => a + Math.round(Number(l.quantity) * (Number(l.unitPrice) || 0)), 0);
    valid.forEach(l => adjustStock(l.productId, Number(l.quantity)));

    const cust = customerId ? customers.find(c => c.id === customerId) : undefined;
    let debtReduction = 0;
    if (cust && (Number(cust.totalDebt) || 0) > 0) debtReduction = Math.min(Number(cust.totalDebt) || 0, refund);
    const cashRefund = Math.max(0, refund - debtReduction);

    if (cust && debtReduction > 0) {
      const now = new Date().toISOString();
      const updatedCustomers = customers.map(c => c.id === cust.id ? { ...c, updatedAt: now, totalDebt: (Number(c.totalDebt) || 0) - debtReduction } : c);
      setCustomers(updatedCustomers);
      try { localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers)); } catch {}
      const names = valid.map(l => `${l.name || 'مادة'} × ${l.quantity}`).join('، ');
      const rec: PaymentRecord = {
        id: 'pay_' + Date.now() + '_ret',
        customerId: cust.id,
        customerName: cust.name || '',
        amount: debtReduction,
        date: now,
        notes: `${note || 'إرجاع مواد بدون قائمة'} (خُصم من الدين): ${names}`,
        receiptNumber: `RET-${Date.now()}`,
      };
      const updatedPayments = [rec, ...payments];
      setPayments(updatedPayments);
      try { localStorage.setItem('cached_pos_payments', JSON.stringify(updatedPayments)); } catch {}
      saveStoreToCloud({ customers: updatedCustomers, payments: updatedPayments });
      broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updatedCustomers }, currentSessionId, currentUser?.uid);
    }
    // سجل المرتجعات التي بدون قائمة (يُحفظ مع الإعدادات ويُزامَن)
    try {
      const nowL = new Date().toISOString();
      const entry: LooseReturnEntry = {
        id: 'lr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        receiptNumber: `RTN-${Date.now()}`,
        date: nowL,
        customerId: cust?.id,
        customerName: cust?.name,
        lines: valid.map(l => ({ productId: l.productId, name: l.name || '', quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) || 0, amount: Math.round(Number(l.quantity) * (Number(l.unitPrice) || 0)) })),
        total: refund, debtReduction, cashRefund,
        prevDebt: cust ? (Number(cust.totalDebt) || 0) : undefined,
        currentDebt: cust ? Math.max(0, (Number(cust.totalDebt) || 0) - debtReduction) : undefined,
        note: note || undefined,
        by: getActorLabel(),
      };
      const prevLog = ((stateRef.current.settings?.looseReturns as LooseReturnEntry[]) || []);
      updateSettings({ looseReturns: [entry, ...prevLog].slice(0, 3000) });
    } catch { /* السجل اختياري ولا يمنع الإرجاع */ }
    if (opts?.consume !== false) consumeGrant('return', gid);
    return { success: true, refund, debtReduction, cashRefund };
  };

  // ============ تعديل قائمة محفوظة (كامل): يعيد حساب المخزن والدين والشفت وعمولة المندوب ============
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  // ============ إذن المشرف لمرة واحدة (لقائمة واحدة وإجراء واحد) ============
  const [approvalRequest, setApprovalRequest] = useState<{ action: 'edit' | 'return'; invoiceId: string } | null>(null);
  const approvalRunRef = useRef<(() => void) | null>(null);
  const grantRef = useRef<{ action: 'edit' | 'return'; invoiceId: string; at: number } | null>(null);
  const grantAllows = (action: 'edit' | 'return', invoiceId: string) =>
    !!grantRef.current && grantRef.current.action === action && grantRef.current.invoiceId === invoiceId && Date.now() - grantRef.current.at < 10 * 60 * 1000;
  const clearApprovalGrant = () => { grantRef.current = null; };
  const consumeGrant = (action: 'edit' | 'return', invoiceId: string) => {
    if (grantAllows(action, invoiceId)) grantRef.current = null;
  };
  const requestApproval = (action: 'edit' | 'return', invoiceId: string, run: () => void) => {
    const perm = action === 'edit' ? 'canEditInvoice' : 'canReturnInvoice';
    if (hasPermission(perm)) { run(); return; }
    approvalRunRef.current = run;
    setApprovalRequest({ action, invoiceId });
  };
  const grantApproval = () => {
    const req = approvalRequest;
    const run = approvalRunRef.current;
    approvalRunRef.current = null;
    setApprovalRequest(null);
    if (!req) return;
    grantRef.current = { ...req, at: Date.now() };
    run?.();
  };
  const cancelApproval = () => { approvalRunRef.current = null; setApprovalRequest(null); };

  const checkSupervisorCode = async (code: string, supervisorId?: string): Promise<boolean> => {
    const clean = (code || '').trim();
    if (!clean) return false;
    const list = settings.supervisors || [];
    if (supervisorId) {
      const sup = list.find(x => x.id === supervisorId);
      if (sup && pinUsable(sup.pin) && sup.pin.trim() === clean) return true;
    } else if (list.some(x => pinUsable(x.pin) && x.pin.trim() === clean)) {
      return true;
    }
    if (pinUsable(settings.supervisorPin) && clean === (settings.supervisorPin || '').trim()) return true;
    return verifyAccountPassword(currentUser, clean);
  };

  const completeSupervisorLogin = (supervisorId: string) => {
    setSessionRole('supervisor');
    setActiveSupervisorId(supervisorId);
    try {
      localStorage.setItem('active_session_role', 'supervisor');
      localStorage.setItem('active_supervisor_id', supervisorId);
    } catch {}
  };

  const addSupervisorBiometric = (supervisorId: string, cred: { id: string; publicKey?: string; alg?: number; label?: string; createdAt: string }) => {
    const list = (settings.supervisors || []).map(x =>
      x.id === supervisorId ? { ...x, biometrics: [...(x.biometrics || []).filter(b => b.id !== cred.id), cred], updatedAt: new Date().toISOString() } : x
    );
    updateSettings({ supervisors: list });
  };

  const openInvoiceEditor = (id: string) => {
    if (!hasPermission('canEditInvoice') && !grantAllows('edit', id)) {
      setSyncNotice('⚠️ لا تملك صلاحية تعديل القوائم.');
      setTimeout(() => setSyncNotice(null), 4000);
      return;
    }
    setEditingInvoiceId(id);
  };
  const closeInvoiceEditor = () => { setEditingInvoiceId(null); grantRef.current = null; };

  const updateInvoice = (id: string, data: UpdateInvoiceInput): { success: boolean; error?: string } => {
    if (!hasPermission('canEditInvoice') && !grantAllows('edit', id)) return { success: false, error: '⚠️ لا تملك صلاحية تعديل القوائم.' };
    const old = invoices.find(i => i.id === id);
    if (!old) return { success: false, error: 'القائمة غير موجودة.' };
    if (old.status === 'returned') return { success: false, error: 'هذه القائمة مرجعة بالكامل ولا يمكن تعديلها.' };
    if (!data.items || data.items.length === 0) return { success: false, error: 'لا يمكن حفظ قائمة بلا مواد. استعمل الحذف أو الإرجاع.' };
    logAudit('تعديل فاتورة', `${old.invoiceNumber} · ${old.customerName || 'بلا زبون'} · كان ${old.total}`, getActorLabel());

    const now = new Date().toISOString();
    const giftCostCounted = settings.giftCostCounted !== false;

    // ---- المواد والمجاميع ----
    let subtotal = 0;
    let totalCost = 0;
    // تحقق من قيم النموذج: كمية موجبة محدودة، وسعر وخصم سطر غير سالبين
    for (const i of data.items as InvoiceItem[]) {
      const q = Number(i.quantity), up = Number(i.unitPrice), d = Number(i.discount) || 0;
      if (!Number.isFinite(q) || q <= 0 || q > 1e7) return { success: false, error: 'كمية غير صالحة في إحدى المواد.' };
      if (!Number.isFinite(up) || up < 0 || up > 1e12 || !Number.isFinite(d) || d < 0) return { success: false, error: 'سعر أو خصم غير صالح في إحدى المواد.' };
    }
    const items: InvoiceItem[] = data.items.map((i: InvoiceItem) => {
      const ppc = i.piecesPerCarton || 1;
      const qty = Number(i.quantity) || 0;
      const deductedPieces = i.isWeighted ? qty : i.unitType === 'carton' ? qty * ppc : qty;
      const cost = i.isGift && !giftCostCounted ? 0 : (Number(i.costPrice) || 0);
      const lineNet = Math.max(0, (Number(i.unitPrice) || 0) * qty - Math.min(Math.max(0, Number(i.discount) || 0), (Number(i.unitPrice) || 0) * qty));
      subtotal += lineNet;
      totalCost += cost * qty;
      return {
        ...i,
        quantity: qty,
        returnedQuantity: 0,
        deductedPieces,
        costPrice: cost,
        total: Math.round(lineNet),
        weightGrams: i.isWeighted ? Math.round(qty * 1000) : i.weightGrams,
        subtotal: lineNet,
      } as InvoiceItem;
    });

    const discount = Math.max(0, Number(data.discount) || 0);
    const total = Math.max(0, subtotal - discount);
    const paidAmount = data.type === 'direct' ? total : Math.min(total, Math.max(0, Number(data.paidAmount) || 0));
    const remainingAmount = Math.max(0, total - paidAmount);
    const status: InvoiceStatus = remainingAmount === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';
    const rawNetProfit = total - totalCost;

    // ---- المندوب والعمولة ----
    let salesRepId = data.salesRepId || undefined;
    let salesRepName: string | undefined;
    let salesRepCommission = 0;
    let storeNetProfit = rawNetProfit;
    let showRepOnInvoice = old.showRepOnInvoice ?? true;
    const rep = salesRepId ? (settings.salesReps || []).find(r => r.id === salesRepId) : undefined;
    if (salesRepId && !rep) salesRepId = undefined;
    if (rep) {
      salesRepName = rep.name;
      if (rep.id !== old.salesRepId) showRepOnInvoice = rep.showOnInvoice ?? settings.defaultShowRepOnInvoice ?? true;
      const rtype = rep.commissionType || settings.repCommissionDefaultType || 'percentage_profit';
      if (rtype === 'percentage_sales') salesRepCommission = Math.round((total * (rep.commissionRate || 0)) / 100);
      else if (rtype === 'fixed_per_invoice') salesRepCommission = Math.round(Math.max(0, rep.commissionRate || 0));
      else if (rtype === 'fixed_per_piece') {
        const pieces = items.reduce((sum, it: any) => sum + (it.isGift ? 0 : (it.deductedPieces ?? it.quantity ?? 0)), 0);
        salesRepCommission = Math.round(Math.max(0, pieces * (rep.commissionRate || 0)));
      } else salesRepCommission = Math.round(Math.max(0, (rawNetProfit * (rep.commissionRate || 0)) / 100));
      storeNetProfit = Math.max(0, rawNetProfit - salesRepCommission);
    }

    // ---- المخزن: الفرق بين ما كان مخصوماً (بعد الإرجاعات) وما سيُخصم الآن ----
    const pieceMap = new Map<string, number>();
    old.items.forEach(it => {
      const q = Number(it.quantity) || 0;
      const net = Math.max(0, q - (it.returnedQuantity || 0));
      const factor = q > 0 ? (it.deductedPieces ?? it.quantity) / q : 1;
      pieceMap.set(it.productId, (pieceMap.get(it.productId) || 0) + net * factor);
    });
    items.forEach(it => {
      pieceMap.set(it.productId, (pieceMap.get(it.productId) || 0) - (it.deductedPieces ?? it.quantity));
    });
    // قيمة موجبة = تُعاد للمخزن، سالبة = تُخصم منه
    const updatedProducts = products.map(p => {
      const diff = pieceMap.get(p.id);
      if (!diff || Math.abs(diff) < 1e-9) return p;
      return { ...p, stock: Math.max(0, Math.round((p.stock + diff) * 1000) / 1000), updatedAt: now };
    });

    // ---- دين الزبون ----
    const oldCustId = old.customerId || '';
    const newCustId = data.customerId || '';
    const legacy = (old as any).debtApplied === undefined && !!oldCustId && oldCustId === newCustId;
    const oldApplied = (old as any).debtApplied && oldCustId && old.remainingAmount > 0 ? old.remainingAmount : 0;
    let custs = customers;
    if (oldApplied > 0) {
      custs = custs.map(c => c.id === oldCustId ? { ...c, totalDebt: (Number(c.totalDebt) || 0) - oldApplied, updatedAt: now } : c);
    }
    const newCustomer = newCustId ? custs.find(c => c.id === newCustId) : undefined;
    const previousDebt = legacy ? (old.previousDebt || 0) : newCustomer ? (Number(newCustomer.totalDebt) || 0) : 0;
    const newApplied = !legacy && newCustomer && remainingAmount > 0 ? remainingAmount : 0;
    if (newApplied > 0) {
      custs = custs.map(c => c.id === newCustId ? { ...c, totalDebt: (c.totalDebt || 0) + newApplied, updatedAt: now } : c);
    }
    const customersChanged = custs !== customers;

    // ---- الختم ----
    const dateNew = data.date || old.date;
    const customerNameNew = data.customerName || (data.type === 'direct' ? 'زبون نقدي مباشر' : 'عميل غير مسجل');
    const sealNew = settings.invoiceSecret
      ? computeInvoiceSeal(settings.invoiceSecret, { invoiceNumber: old.invoiceNumber, total, date: dateNew, customerName: customerNameNew, itemsCount: items.length })
      : old.seal;

    const summary = `الإجمالي ${old.total.toLocaleString()} ← ${total.toLocaleString()}`;
    const updatedInv: any = {
      ...old,
      seal: sealNew,
      date: dateNew,
      type: data.type,
      customerId: newCustId,
      customerName: customerNameNew,
      customerPhone: data.customerPhone || '',
      items,
      subtotal,
      discount,
      total,
      paidAmount,
      remainingAmount,
      previousDebt,
      currentTotalDebt: previousDebt + (newCustomer && remainingAmount > 0 ? remainingAmount : 0),
      debtApplied: legacy ? undefined : newApplied > 0,
      paymentDueDate: data.paymentDueDate || '',
      status,
      isPartiallyReturned: false,
      notes: data.notes || '',
      specialNote: data.specialNote?.trim() ? data.specialNote.trim() : undefined,
      totalCost,
      netProfit: rawNetProfit,
      salesRepId,
      salesRepName,
      salesRepCommission,
      storeNetProfit,
      showRepOnInvoice,
      updatedAt: now,
      editedAt: now,
      editLog: [...(old.editLog || []), { date: now, by: getActorLabel(), summary }].slice(-20),
    };
    if (legacy) delete updatedInv.debtApplied;

    const updatedInvoices = invoices.map(i => (i.id === id ? updatedInv : i));

    // ---- الشفت: تعديل مجاميعه بالفرق ----
    let updatedShiftsList = shifts;
    let touchedShift: Shift | null = null;
    if (old.shiftId) {
      const dTotal = total - (old.total || 0);
      const dPaid = paidAmount - (old.paidAmount || 0);
      const dRem = remainingAmount - (old.remainingAmount || 0);
      const dCost = totalCost - (old.totalCost || 0);
      updatedShiftsList = shifts.map(sh => {
        if (sh.id !== old.shiftId) return sh;
        touchedShift = {
          ...sh,
          totalSales: (sh.totalSales || 0) + dTotal,
          totalPaid: (sh.totalPaid || 0) + dPaid,
          totalRemaining: (sh.totalRemaining || 0) + dRem,
          totalCost: (sh.totalCost || 0) + dCost,
          totalProfit: (sh.totalProfit || 0) + (dTotal - dCost),
        };
        return touchedShift;
      });
    }

    setProducts(updatedProducts);
    setInvoices(updatedInvoices);
    if (customersChanged) setCustomers(custs);
    if (touchedShift) {
      setShifts(updatedShiftsList);
      if (activeShift && activeShift.id === (touchedShift as Shift).id) setActiveShift(touchedShift);
    }
    try {
      localStorage.setItem('cached_pos_products', JSON.stringify(updatedProducts));
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedInvoices));
      if (customersChanged) localStorage.setItem('cached_pos_customers', JSON.stringify(custs));
      const uid = currentUser?.uid;
      if (touchedShift && uid) {
        localStorage.setItem(`cached_pos_shifts_${uid}`, JSON.stringify(updatedShiftsList));
        localStorage.setItem('cached_pos_shifts', JSON.stringify(updatedShiftsList));
      }
    } catch {}

    saveStoreToCloud({
      products: updatedProducts,
      invoices: updatedInvoices,
      ...(customersChanged ? { customers: custs } : {}),
      ...(touchedShift ? { shifts: updatedShiftsList } : {}),
    });
    broadcastSyncEvent('INVOICE_DELETED', { invoiceId: id, updatedInvoices, restoredProducts: updatedProducts }, currentSessionId, currentUser?.uid);
    if (customersChanged) broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: custs }, currentSessionId, currentUser?.uid);
    if (touchedShift) broadcastSyncEvent('SHIFT_UPDATED', { shift: touchedShift, allShifts: updatedShiftsList }, currentSessionId, currentUser?.uid);

    const debtAfter = newCustomer ? custs.find(c => c.id === newCustId)?.totalDebt : undefined;
    const movedAway = !!oldCustId && oldCustId !== newCustId;
    const employeeName = activeShift?.openedBy?.name || undefined;
    // الزبون القديم (إن نُقلت القائمة إلى زبون آخر): إشعار بأنها أُلغيت من حسابه
    const oldDebtAfter = movedAway ? custs.find(c => c.id === oldCustId)?.totalDebt : undefined;
    const oldCredit = oldApplied > 0 ? oldApplied : (Number(old.remainingAmount) || 0);
    const cur0 = settings.currency || 'د.ع';
    const plainChanges: string[] = [];
    const nz = (n: number) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
    if ((old.total || 0) !== total) plainChanges.push(`الإجمالي: ${nz(old.total)} ← ${nz(total)} ${cur0}`);
    if ((old.paidAmount || 0) !== paidAmount) plainChanges.push(`المدفوع: ${nz(old.paidAmount)} ← ${nz(paidAmount)} ${cur0}`);
    if ((old.remainingAmount || 0) !== remainingAmount) plainChanges.push(`المتبقي: ${nz(old.remainingAmount)} ← ${nz(remainingAmount)} ${cur0}`);
    if (old.type !== data.type) plainChanges.push(`النوع: ${old.type === 'credit' ? 'آجل' : 'نقدي'} ← ${data.type === 'credit' ? 'آجل' : 'نقدي'}`);
    const itemSig = (arr: any[]) => (arr || []).map(x => `${x.productId}|${x.quantity}|${x.unitPrice}|${x.discount || 0}`).sort().join(';');
    if (itemSig(old.items) !== itemSig(items)) plainChanges.push('تم تعديل مواد القائمة (الكمية أو السعر)');
    if (String(old.notes || '') !== String(data.notes || '')) plainChanges.push('تم تعديل الملاحظات');

    // واتساب: الزبون الجديد/نفسه + الزبون القديم عند النقل (للمفعَّل لهم الإرسال التلقائي)
    try {
      if (newCustId && newCustomer) {
        if (movedAway) {
          window.dispatchEvent(new CustomEvent('wa-debt', { detail: { customerId: newCustId, kind: 'invoice', amount: total, newDebt: Number(debtAfter) || 0, invoiceNumber: String(old.invoiceNumber), paid: paidAmount, invoice: updatedInv, prevDebt: previousDebt, employee: employeeName } }));
        } else {
          window.dispatchEvent(new CustomEvent('wa-debt', { detail: { customerId: newCustId, kind: 'edit', amount: total, newDebt: Number(debtAfter) || 0, invoiceNumber: String(old.invoiceNumber), paid: paidAmount, invoice: updatedInv, prevDebt: previousDebt, employee: employeeName, changes: plainChanges } }));
        }
      }
      if (movedAway) {
        window.dispatchEvent(new CustomEvent('wa-debt', { detail: { customerId: oldCustId, kind: 'removed', amount: old.total || 0, newDebt: Number(oldDebtAfter) || 0, invoiceNumber: String(old.invoiceNumber), employee: employeeName } }));
      }
    } catch {}

    emitTelegram('invoiceEdited', ctx => ({
      store: formatSimple('✏️ <b>تعديل قائمة</b>', [
        `🧾 القائمة: <code>${tgEsc(old.invoiceNumber)}</code>`,
        movedAway ? `👤 الزبون: ${tgEsc(old.customerName || '')} ← <b>${tgEsc(customerNameNew)}</b>` : `👤 الزبون: ${tgEsc(customerNameNew)}`,
        `الإجمالي: ${old.total.toLocaleString()} ← <b>${total.toLocaleString()} ${tgEsc(ctx.currency)}</b>`,
        `المدفوع: ${old.paidAmount.toLocaleString()} ← <b>${paidAmount.toLocaleString()}</b>`,
        `المتبقي: ${old.remainingAmount.toLocaleString()} ← <b>${remainingAmount.toLocaleString()}</b>`,
        ctx.includeProfit ? `الربح: ${Number(old.netProfit || 0).toLocaleString()} ← <b>${rawNetProfit.toLocaleString()}</b>` : '',
        `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
      ], ctx),
      customerId: newCustId || undefined,
      customer: newCustId
        ? (movedAway
            ? formatInvoice(updatedInv, ctx, '🧾 <b>تم تسجيل قائمة على حسابك</b>', true)
            : formatInvoiceEditedForCustomer(old, updatedInv, debtAfter !== undefined ? Number(debtAfter) : undefined, ctx))
        : undefined,
    }));
    // الزبون القديم عند نقل القائمة: إشعار مستقل بأنها أُزيلت من حسابه (يصل حتى لو أُوقف إشعار المحل لهذا الحدث)
    if (movedAway) {
      emitTelegram('invoiceEdited', ctx => ({
        customerId: oldCustId,
        customer: formatInvoiceRemovedFromCustomer(old, oldCredit, oldDebtAfter !== undefined ? Number(oldDebtAfter) : undefined, ctx),
      }));
    }

    consumeGrant('edit', id);
    return { success: true };
  };

  const applyBulkPriceAdjustment = async () => ({ updatedCount: 0 });

  const recordPayment = (customerId: string, amount: number, notes?: string, opts?: { allocations?: PaymentAllocation[]; employee?: string; viaBranch?: string }): PaymentRecord => {
    const newId = 'pay_' + Date.now();
    const cust = customers.find(c => c.id === customerId);
    const paid = Math.max(0, Number(amount) || 0);
    const p: PaymentRecord = {
      id: newId,
      customerId,
      customerName: cust?.name || '',
      amount: paid,
      date: new Date().toISOString(),
      notes: notes || '',
      receiptNumber: `REC-${Date.now()}`,
      ...(opts?.allocations?.length ? { allocations: opts.allocations } : {}),
      ...(opts?.employee?.trim() ? { employee: opts.employee.trim().slice(0, 80) } : {}),
      ...(opts?.viaBranch ? { viaBranch: String(opts.viaBranch).slice(0, 80) } : {}),
    };
    const updatedPayments = [p, ...payments];
    setPayments(updatedPayments);
    try {
      localStorage.setItem('cached_pos_payments', JSON.stringify(updatedPayments));
    } catch {}

    // تخفيض دين الزبون بمقدار الدفعة (يُسمح بأن يصير الرصيد سالباً)
    const updatedCustomers = customers.map(c =>
      c.id === customerId
        ? { ...c, updatedAt: new Date().toISOString(), totalDebt: (Number(c.totalDebt) || 0) - paid }
        : c
    );
    setCustomers(updatedCustomers);
    try {
      localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers));
    } catch {}
    saveStoreToCloud({ customers: updatedCustomers, payments: updatedPayments });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updatedCustomers }, currentSessionId, currentUser?.uid);
    const remainingAfter = updatedCustomers.find(c => c.id === customerId)?.totalDebt || 0;
    try {
      window.dispatchEvent(new CustomEvent('wa-debt', { detail: { customerId, kind: 'payment', amount: paid, newDebt: remainingAfter, notes: p.notes || undefined, payment: p, employee: (p as any).employee || activeShift?.openedBy?.name || undefined } }));
    } catch {}
    emitTelegram('debtPayment', ctx => ({
      store: formatPayment(p, remainingAfter, ctx),
      customerId,
      customer: formatPayment(p, remainingAfter, ctx, true),
    }));
    return p;
  };

  const payInvoices = (customerId: string, items: { invoiceId: string; amount: number }[], notes?: string, employee?: string): { success: boolean; error?: string; payment?: PaymentRecord } => {
    if (!hasPermission('canReceiveDebtPayment')) return { success: false, error: 'ليست لديك صلاحية تسجيل تسديد ديون الزبائن.' };
    const cust = customers.find(c => c.id === customerId);
    if (!cust) return { success: false, error: 'الزبون غير موجود.' };
    const seen = new Set<string>();
    const allocs: PaymentAllocation[] = [];
    for (const it of items || []) {
      const inv: any = invoices.find(i => i.id === it.invoiceId);
      if (!inv || inv.customerId !== customerId) return { success: false, error: 'إحدى القوائم لا تخصّ هذا الزبون.' };
      if (inv.status === 'returned' || inv.debtApplied === false) return { success: false, error: `القائمة ${inv.invoiceNumber} غير قابلة للتسديد.` };
      if (seen.has(inv.id)) return { success: false, error: `القائمة ${inv.invoiceNumber} مكررة.` };
      seen.add(inv.id);
      const rem = Number(inv.remainingAmount) || 0;
      const amt = Math.round((Number(it.amount) || 0) * 1000) / 1000;
      if (!(amt > 0)) return { success: false, error: `أدخل مبلغاً صحيحاً للقائمة ${inv.invoiceNumber}.` };
      if (amt > rem + 0.0001) return { success: false, error: `مبلغ القائمة ${inv.invoiceNumber} أكبر من متبقيها (${rem}).` };
      allocs.push({ invoiceId: inv.id, invoiceNumber: String(inv.invoiceNumber || ''), amount: amt });
    }
    if (!allocs.length) return { success: false, error: 'أضف قائمة واحدة على الأقل.' };
    const total = allocs.reduce((a, x) => a + x.amount, 0);
    const label = `تسديد قوائم: ${allocs.map(a => `${a.invoiceNumber} (${a.amount.toLocaleString()})`).join('، ')}`;
    const payment = recordPayment(customerId, total, [label, (notes || '').trim()].filter(Boolean).join(' — '), { allocations: allocs, employee });
    const nowIso = new Date().toISOString();
    const byId = new Map(allocs.map(a => [a.invoiceId, a.amount]));
    const updatedInvoices = invoices.map((i: any) => {
      const a = byId.get(i.id);
      if (!a) return i;
      const remaining = Math.max(0, Math.round(((Number(i.remainingAmount) || 0) - a) * 1000) / 1000);
      return { ...i, remainingAmount: remaining, paidAmount: (Number(i.paidAmount) || 0) + a, status: remaining === 0 ? (i.status === 'partially_returned' ? i.status : 'paid') : (i.status === 'partially_returned' ? i.status : 'partial'), updatedAt: nowIso };
    });
    setInvoices(updatedInvoices);
    try { localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedInvoices)); } catch {}
    saveStoreToCloud({ invoices: updatedInvoices });
    logAudit('تسديد عدة قوائم', `${cust.name || ''} · ${total} · ${allocs.map(a => a.invoiceNumber).join(',')}`, getActorLabel());
    return { success: true, payment };
  };

  const addManualDebt = (customerId: string, amount: number, notes?: string, employee?: string): CustomerDebtEntry | null => {
    if (!hasPermission('canReceiveDebtPayment')) return null; // إضافة دين يدوياً تحتاج نفس صلاحية التسديد
    const amt = Math.round((Number(amount) || 0) * 1000) / 1000;
    const cust = customers.find(c => c.id === customerId);
    if (!cust || !(amt > 0)) return null;
    const nowIso = new Date().toISOString();
    const entry: CustomerDebtEntry = {
      id: 'dbt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      customerId,
      customerName: cust.name || '',
      amount: amt,
      date: nowIso,
      notes: (notes || '').trim(),
      receiptNumber: `DBT-${Date.now()}`,
      ...((employee || '').trim() ? { employee: employee!.trim().slice(0, 80) } : activeShift?.openedBy?.name ? { employee: String(activeShift.openedBy.name).slice(0, 80) } : {}),
    };
    const updatedCustomers = customers.map(c =>
      c.id === customerId ? { ...c, updatedAt: nowIso, totalDebt: (Number(c.totalDebt) || 0) + amt } : c
    );
    setCustomers(updatedCustomers);
    try { localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers)); } catch {}
    saveStoreToCloud({ customers: updatedCustomers });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updatedCustomers }, currentSessionId, currentUser?.uid);
    updateSettings({ customerDebtEntries: [entry, ...((stateRef.current.settings?.customerDebtEntries as CustomerDebtEntry[]) || [])] });
    // إشعارات الدين اليدوي: واتساب (للزبون الذي فعّل له الخيار) + تليجرام (للمحل وللزبون إن كان مربوطاً)
    const newDebtAfter = (Number(cust.totalDebt) || 0) + amt;
    try {
      window.dispatchEvent(new CustomEvent('wa-debt', { detail: { customerId, kind: 'manual', amount: amt, newDebt: newDebtAfter, notes: entry.notes, employee: (entry as any).employee || undefined } }));
    } catch {}
    emitTelegram('manualDebt', ctx => ({
      store: formatManualDebt(entry, newDebtAfter, ctx),
      customerId,
      customer: formatManualDebt(entry, newDebtAfter, ctx, true),
    }));
    return entry;
  };

  const deleteManualDebt = (entryId: string): boolean => {
    const entries = ((stateRef.current.settings?.customerDebtEntries as CustomerDebtEntry[]) || []);
    const e = entries.find(x => x.id === entryId);
    if (!e) return false;
    const nowIso = new Date().toISOString();
    const updatedCustomers = customers.map(c =>
      c.id === e.customerId ? { ...c, updatedAt: nowIso, totalDebt: (Number(c.totalDebt) || 0) - (Number(e.amount) || 0) } : c
    );
    setCustomers(updatedCustomers);
    try { localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers)); } catch {}
    saveStoreToCloud({ customers: updatedCustomers });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updatedCustomers }, currentSessionId, currentUser?.uid);
    updateSettings({ customerDebtEntries: entries.filter(x => x.id !== entryId) });
    logAudit('حذف دين يدوي', `${e.customerName || ''} · ${e.amount} · ${e.receiptNumber}`, getActorLabel());
    {
      const debtNow = Number(updatedCustomers.find(c => c.id === e.customerId)?.totalDebt) || 0;
      const amt = Number(e.amount) || 0;
      notifyCustomerEvent(e.customerId, {
        waText: `تم حذف دين مضاف على حسابكم بمبلغ ${amt.toLocaleString('en-US')} ${settings.currency || 'د.ع'} (رقم ${e.receiptNumber}) بعد تصحيح خطأ في التسجيل.`,
        tgTitle: '🗑️ <b>حذف دين من حسابك</b>',
        rows: [`🧾 رقم: <code>${tgEsc(e.receiptNumber)}</code>`, `المبلغ المحذوف: <b>${amt.toLocaleString()} ${tgEsc(settings.currency || 'د.ع')}</b>`, ...(e.notes ? [`📝 ${tgEsc(e.notes)}`] : []), 'حُذف من ذمتك بعد تصحيح خطأ في التسجيل.'],
        storeRows: [`👤 الزبون: ${tgEsc(e.customerName || '')}`, `🧾 رقم: <code>${tgEsc(e.receiptNumber)}</code>`, `المبلغ المحذوف: <b>${amt.toLocaleString()}</b>`, `الدين الآن: <b>${debtNow.toLocaleString()}</b>`],
        debtNow, storeKey: 'manualDebtDeleted',
      });
    }
    return true;
  };

  const voidPayment = (paymentId: string): boolean => {
    const pay = payments.find(x => x.id === paymentId);
    if (!pay || pay.voided) return false;
    const nowIso = new Date().toISOString();
    const updatedPayments = payments.map(x => x.id === paymentId ? { ...x, voided: true, voidedAt: nowIso } : x);
    setPayments(updatedPayments);
    try { localStorage.setItem('cached_pos_payments', JSON.stringify(updatedPayments)); } catch {}
    const updatedCustomers = customers.map(c =>
      c.id === pay.customerId ? { ...c, updatedAt: nowIso, totalDebt: (Number(c.totalDebt) || 0) + (Number(pay.amount) || 0) } : c
    );
    setCustomers(updatedCustomers);
    try { localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers)); } catch {}
    if (pay.allocations?.length) {
      const back = new Map(pay.allocations.map(a => [a.invoiceId, a.amount]));
      const restored = invoices.map((i: any) => {
        const a = back.get(i.id);
        if (!a) return i;
        const remaining = (Number(i.remainingAmount) || 0) + a;
        return { ...i, remainingAmount: remaining, paidAmount: Math.max(0, (Number(i.paidAmount) || 0) - a), status: i.status === 'partially_returned' ? i.status : (Number(i.paidAmount) || 0) - a > 0 ? 'partial' : 'unpaid', updatedAt: nowIso };
      });
      setInvoices(restored);
      try { localStorage.setItem('cached_pos_invoices', JSON.stringify(restored)); } catch {}
      saveStoreToCloud({ customers: updatedCustomers, payments: updatedPayments, invoices: restored });
    } else {
      saveStoreToCloud({ customers: updatedCustomers, payments: updatedPayments });
    }
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updatedCustomers }, currentSessionId, currentUser?.uid);
    logAudit('إلغاء سند تسديد', `${pay.customerName || ''} · ${pay.amount} · ${pay.receiptNumber}`, getActorLabel());
    {
      const debtNow = Number(updatedCustomers.find(c => c.id === pay.customerId)?.totalDebt) || 0;
      const amt = Number(pay.amount) || 0;
      notifyCustomerEvent(pay.customerId, {
        waText: `تم إلغاء سند التسديد ${pay.receiptNumber} بمبلغ ${amt.toLocaleString('en-US')} ${settings.currency || 'د.ع'} وإعادته إلى حسابكم بعد تصحيح خطأ في التسجيل.`,
        tgTitle: '↩️ <b>إلغاء سند تسديد</b>',
        rows: [`🧾 السند: <code>${tgEsc(pay.receiptNumber)}</code>`, `المبلغ الملغى: <b>${amt.toLocaleString()} ${tgEsc(settings.currency || 'د.ع')}</b>`, 'أُعيد المبلغ إلى حسابك بعد تصحيح خطأ في التسجيل.'],
        storeRows: [`👤 الزبون: ${tgEsc(pay.customerName || '')}`, `🧾 السند: <code>${tgEsc(pay.receiptNumber)}</code>`, `المبلغ الملغى: <b>${amt.toLocaleString()}</b>`, `الدين الآن: <b>${debtNow.toLocaleString()}</b>`],
        debtNow, storeKey: 'paymentVoided',
      });
    }
    return true;
  };

  // يحسب الديون القديمة غير المضافة لرصيد الزبائن (قوائم آجلة قبل هذا التحديث)
  const getUnappliedDebts = (): { customerId: string; customerName: string; amount: number; invoices: number }[] => {
    const map = new Map<string, { customerId: string; customerName: string; amount: number; invoices: number }>();
    invoices.forEach((inv: any) => {
      if (!inv.customerId || inv.status === 'returned' || inv.debtApplied) return;
      const rem = Number(inv.remainingAmount) || 0;
      if (rem <= 0) return;
      const cur = map.get(inv.customerId) || {
        customerId: inv.customerId,
        customerName: inv.customerName || '',
        amount: 0,
        invoices: 0,
      };
      cur.amount += rem;
      cur.invoices += 1;
      map.set(inv.customerId, cur);
    });
    return Array.from(map.values());
  };

  // يضيف الديون القديمة مرة واحدة ويعلّم القوائم كمحتسبة لمنع التكرار
  const reconcileCustomerDebts = (): number => {
    const unapplied = getUnappliedDebts();
    if (unapplied.length === 0) return 0;
    const byCust = new Map(unapplied.map(u => [u.customerId, u.amount]));
    const updatedCustomers = customers.map(c =>
      byCust.has(c.id) ? { ...c, updatedAt: new Date().toISOString(), totalDebt: (Number(c.totalDebt) || 0) + (byCust.get(c.id) || 0) } : c
    );
    const updatedInvoices = invoices.map((inv: any) =>
      inv.customerId && byCust.has(inv.customerId) && !inv.debtApplied && inv.status !== 'returned' && (Number(inv.remainingAmount) || 0) > 0
        ? { ...inv, debtApplied: true }
        : inv
    );
    setCustomers(updatedCustomers);
    setInvoices(updatedInvoices as any);
    try {
      localStorage.setItem('cached_pos_customers', JSON.stringify(updatedCustomers));
      localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedInvoices));
    } catch {}
    saveStoreToCloud({ customers: updatedCustomers, invoices: updatedInvoices as any });
    broadcastSyncEvent('CUSTOMERS_UPDATED', { customers: updatedCustomers }, currentSessionId, currentUser?.uid);
    return unapplied.length;
  };

  const updateSettings = (newSettingsIn: Partial<StoreSettings>) => {
    const { enableWholesale: wsLocal, desktopLayout: dlLocal, deviceMode: dmLocal, ...newSettings } = newSettingsIn as any;
    if (dmLocal === 'mobile' || dmLocal === 'desktop') {
      setLocalDm(dmLocal);
      try { localStorage.setItem('mufakir_devmode_local', dmLocal); } catch {}
    }
    if (dlLocal === 'full' || dlLocal === 'partial') {
      setLocalDl(dlLocal);
      try { localStorage.setItem('mufakir_layout_local', dlLocal); } catch {}
    }
    if (wsLocal !== undefined) {
      setLocalWs(!!wsLocal);
      try { localStorage.setItem('mufakir_ws_local', wsLocal ? '1' : '0'); } catch {}
    }
    if ((wsLocal !== undefined || dlLocal !== undefined || dmLocal !== undefined) && Object.keys(newSettings).length === 0) return;
    // أي عنصر اختفى من هذه القوائم يُسجَّل «محذوفاً» حتى لا يعيده الدمج مع الجهاز الآخر
    const gone: Record<string, Record<string, string>> = {};
    Object.keys(SETTINGS_MERGE).forEach(k => {
      const nu = (newSettings as any)[k]; const old = (stateRef.current.settings as any)?.[k];
      if (!Array.isArray(nu) || !Array.isArray(old)) return;
      const keep = new Set(nu.map((x: any) => String(x?.id)));
      old.forEach((x: any) => { if (x?.id && !keep.has(String(x.id))) (gone[SETTINGS_MERGE[k]] ||= {})[String(x.id)] = new Date().toISOString(); });
    });
    {
      const nuE = (newSettings as any)?.accounting?.employees, oldE = (stateRef.current.settings as any)?.accounting?.employees;
      if (Array.isArray(nuE) && Array.isArray(oldE)) {
        const keep = new Set(nuE.map((x: any) => String(x?.id)));
        oldE.forEach((x: any) => { if (x?.id && !keep.has(String(x.id))) (gone['employees'] ||= {})[String(x.id)] = new Date().toISOString(); });
      }
    }
    if (Object.keys(gone).length) setTombstones(t => { const n: any = { ...(t as any) }; Object.entries(gone).forEach(([sec, ids]) => { n[sec] = { ...(n[sec] || {}), ...ids }; }); return n; });
    const profTouched = PROFILE_KEYS.some(k => (newSettings as any)[k] !== undefined && (newSettings as any)[k] !== (stateRef.current.settings as any)?.[k]);
    setSettings(prev => {
      const u: any = { ...prev, ...newSettings };
      if (profTouched) {
        u.profileAt = new Date().toISOString();
        try { const pr: any = { profileAt: u.profileAt }; for (const k of PROFILE_KEYS) pr[k] = u[k]; localStorage.setItem(profileKey(currentUser?.uid), JSON.stringify(pr)); } catch {}
      }
      try {
        localStorage.setItem('cached_pos_settings', JSON.stringify(u));
      } catch {}
      saveStoreToCloud({ settings: u }, profTouched);
      broadcastSyncEvent('SETTINGS_UPDATED', { settings: u }, currentSessionId, currentUser?.uid);
      return u;
    });
  };

  // نسخة بيانات المحل المحفوظة على هذا الجهاز للأبد: إن كانت أحدث مما في الإعدادات (مثلاً بعد مسح الكاش أو نسخة سحابية قديمة) تُعاد وتُرفع للحساب
  useEffect(() => {
    const uid = currentUser?.uid; if (!uid) return;
    let tries = 0; let t: any;
    const run = () => {
      // لا نرفع إعدادات قبل أن تصل نسخة السحابة (وإلا رُفعت إعدادات ناقصة فمحت العروض): ننتظر مزامنة حديثة
      if (cloudLoadedRef.current !== uid) { if (tries++ < 18) t = setTimeout(run, 10_000); return; }
      try {
        const r = localStorage.getItem(profileKey(uid)); if (!r) return;
        const pr = JSON.parse(r); const cur: any = stateRef.current.settings;
        if (profileTs(pr) > profileTs(cur)) { setSettings(prev => ({ ...prev, ...pr })); saveStoreToCloud({ settings: { ...cur, ...pr } }, true); }
      } catch {}
    };
    t = setTimeout(run, 4000);
    return () => clearTimeout(t);
  }, [currentUser?.uid]);

  const resetToDemo = () => {};

  const resetToZero = () => {
    setProducts([]);
    setCustomers([]);
    setInvoices([]);
    setPayments([]);
    try {
      localStorage.removeItem('cached_pos_products');
      localStorage.removeItem('cached_pos_customers');
      localStorage.removeItem('cached_pos_invoices');
    } catch {}
    saveStoreToCloud({ products: [], customers: [], invoices: [], payments: [], __replace: true } as any);
  };

  const exportDataJSON = () => JSON.stringify({ products, customers, invoices, payments, settings }, null, 2);

  const exportCustomBackup = (options: CustomBackupOptions): string => {
    const isProductsOnly = options.scope === 'products_only' || options.anonymizeProducts;
    const isSettingsOnly = options.scope === 'settings_only';
    const isAll = options.scope === 'all';

    const incProducts = isAll || isProductsOnly || !!options.includeProducts;
    const incCustomers = !isProductsOnly && !isSettingsOnly && (isAll || !!options.includeCustomers);
    const incInvoices = !isProductsOnly && !isSettingsOnly && (isAll || !!options.includeInvoices);
    const incPayments = !isProductsOnly && !isSettingsOnly && (isAll || !!options.includePayments);
    const incShifts = !isProductsOnly && !isSettingsOnly && (isAll || !!options.includeShifts);
    const incSettings = isAll || isSettingsOnly || !!options.includeSettings;

    const payload: Record<string, any> = {
      app: 'pos-store-system',
      version: CURRENT_APP_VERSION,
      exportType: options.scope,
      exportedAt: new Date().toISOString(),
    };

    if (incProducts) payload.products = products;
    if (incCustomers) payload.customers = customers;
    if (incInvoices) payload.invoices = invoices;
    if (incPayments) payload.payments = payments;
    if (incShifts) payload.shifts = shifts;
    if (incSettings) payload.settings = settings;

    return JSON.stringify(payload, null, 2);
  };

  const restoreSettingsSections = (backupSettings: any, keys: string[]): Record<string, { added: number; skipped: number }> => {
    const out: Record<string, { added: number; skipped: number }> = {};
    const cur: any = stateRef.current.settings || {};
    const patch: any = {};
    const cleaned: Record<string, string[]> = {};
    for (const k of keys) {
      const nested = k === 'employees';
      const from: any[] = (nested ? backupSettings?.accounting?.employees : backupSettings?.[k]) || [];
      const have: any[] = (nested ? cur.accounting?.employees : cur[k]) || [];
      const ids = new Set(have.map((x: any) => String(x?.id)));
      const fresh = from.filter((x: any) => x && x.id && !ids.has(String(x.id)));
      out[k] = { added: fresh.length, skipped: from.length - fresh.length };
      if (!fresh.length) continue;
      (cleaned[nested ? 'employees' : SETTINGS_MERGE[k] || k] ||= []).push(...fresh.map((x: any) => String(x.id)));
      if (nested) patch.accounting = { ...(patch.accounting || cur.accounting || {}), employees: [...have, ...fresh] };
      else patch[k] = [...have, ...fresh];
    }
    if (Object.keys(cleaned).length) setTombstones((t: any) => { const n: any = { ...t }; Object.entries(cleaned).forEach(([sec, ids]) => { const m = { ...(n[sec] || {}) }; ids.forEach(i => delete m[i]); n[sec] = m; }); return n; });
    if (Object.keys(patch).length) {
      updateSettings(patch);
      try { logAudit('استعادة أقسام من نسخة', Object.entries(out).filter(([, v]) => v.added).map(([k, v]) => `${k}: ${v.added}`).join('، '), getActorLabel()); } catch {}
    }
    return out;
  };

  const importDataJSON = (jsonStr: string) => {
    try {
      logAudit('استعادة نسخة شاملة', 'تم تنفيذ استعادة من ملف', getActorLabel());
      const data = JSON.parse(jsonStr);
      let updatedP = products;
      let updatedC = customers;
      let updatedI = invoices;
      let updatedS = shifts;
      let updatedSet = settings;

      if (Array.isArray(data.products)) {
        updatedP = data.products;
        setProducts(updatedP);
        localStorage.setItem('cached_pos_products', JSON.stringify(updatedP));
      }
      if (Array.isArray(data.customers)) {
        updatedC = data.customers;
        setCustomers(updatedC);
        localStorage.setItem('cached_pos_customers', JSON.stringify(updatedC));
      }
      if (Array.isArray(data.invoices)) {
        updatedI = data.invoices;
        setInvoices(updatedI);
        localStorage.setItem('cached_pos_invoices', JSON.stringify(updatedI));
      }
      if (Array.isArray(data.shifts)) {
        updatedS = data.shifts;
        setShifts(updatedS);
        localStorage.setItem('cached_pos_shifts', JSON.stringify(updatedS));
      }
      if (data.settings) {
        updatedSet = { ...settings, ...data.settings };
        setSettings(updatedSet);
        localStorage.setItem('cached_pos_settings', JSON.stringify(updatedSet));
      }
      saveStoreToCloud({ products: updatedP, customers: updatedC, invoices: updatedI, shifts: updatedS, settings: updatedSet });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const importProductsOnly = async (
    jsonStr: string,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<{ success: boolean; count: number; error?: string }> => {
    try {
      const data = JSON.parse(jsonStr);
      const rawList: any[] = Array.isArray(data) ? data : Array.isArray(data.products) ? data.products : [];
      if (!rawList || rawList.length === 0) return { success: false, count: 0, error: 'الملف فارغ أو غير صالح.' };

      const now = new Date().toISOString();
      const currentUid = currentUser?.uid || '';

      const cleanList: Product[] = rawList.map((item, idx) => ({
        id: 'prod_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + idx,
        code: String(item.code || `${1000 + idx + 1}`).trim(),
        name: String(item.name || item.productName || `مادة ${idx + 1}`).trim(),
        category: String(item.category || 'عام').trim(),
        unit: String(item.unit || 'قطعة').trim(),
        costPrice: Number(item.costPrice) || 0,
        retailPrice: Number(item.retailPrice) || 0,
        wholesalePrice: Number(item.wholesalePrice) || Number(item.retailPrice) || 0,
        superWholesalePrice: Number(item.superWholesalePrice) > 0 ? Number(item.superWholesalePrice) : undefined,
        specialPrice: Number(item.specialPrice) > 0 ? Number(item.specialPrice) : undefined,
        stock: Number(item.stock) || 0,
        piecesPerCarton: item.piecesPerCarton ? Number(item.piecesPerCarton) : undefined,
        minStock: Number(item.minStock) || 5,
        notes: item.notes ? String(item.notes).trim() : '',
        ownerUid: currentUid,
        createdAt: now,
        updatedAt: now,
      })).map(p => (p.stock > 0 ? { ...p, purchaseLog: [makeStockLog(p.stock, 'purchase', 'استيراد', p.costPrice)] } : p));

      let updatedList = cleanList;
      if (mode === 'merge') {
        const map = new Map<string, Product>();
        products.forEach(p => map.set(p.code, p));
        cleanList.forEach(p => map.set(p.code, p));
        updatedList = Array.from(map.values());
      }
      setProducts(updatedList);
      try {
        localStorage.setItem('cached_pos_products', JSON.stringify(updatedList));
      } catch {}
      await saveStoreToCloud({ products: updatedList });
      return { success: true, count: cleanList.length };
    } catch (err: any) {
      return { success: false, count: 0, error: err.message };
    }
  };

  // إضافة (أو تحديث بالمعرّف) مجموعة مواد دفعة واحدة وحفظها في السحابة (Supabase)
  const addProductsBulk = async (
    newProducts: Product[]
  ): Promise<{ success: boolean; count: number; error?: string }> => {
    try {
      if (!Array.isArray(newProducts) || newProducts.length === 0) {
        return { success: false, count: 0, error: 'لا توجد مواد للإضافة.' };
      }
      const map = new Map<string, Product>();
      products.forEach(p => map.set(String(p.id), p));
      newProducts.forEach(p => {
        const old = map.get(String(p.id));
        let np = p;
        if (!old && (p.stock || 0) > 0 && !(p.purchaseLog && p.purchaseLog.length)) {
          np = { ...p, purchaseLog: [makeStockLog(p.stock, 'purchase', 'إضافة سريعة', p.costPrice)] };
        } else if (old && typeof p.stock === 'number' && p.stock !== old.stock && !p.purchaseLog) {
          const diff = Math.round((p.stock - old.stock) * 1000) / 1000;
          np = { ...p, purchaseLog: appendStockLog(old.purchaseLog, makeStockLog(Math.abs(diff), diff > 0 ? 'purchase' : 'adjust', 'إضافة سريعة', p.costPrice)) };
        } else if (old && !p.purchaseLog && old.purchaseLog) {
          np = { ...p, purchaseLog: old.purchaseLog };
        }
        map.set(String(p.id), np);
      });
      const updatedList = Array.from(map.values());
      setProducts(updatedList);
      try {
        localStorage.setItem('cached_pos_products', JSON.stringify(updatedList));
      } catch {}
      await saveStoreToCloud({ products: updatedList });
      return { success: true, count: newProducts.length };
    } catch (err: any) {
      return { success: false, count: 0, error: err.message };
    }
  };

  const wipeAllProductsFromServer = async (
    verificationCode: string
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanCode = verificationCode.trim();
    if (!cleanCode) return { success: false, error: 'يرجى كتابة رمز الحساب للتأكيد.' };

    const supervisorPin = (settings.supervisorPin || '').trim();
    const isMatch = (pinUsable(supervisorPin) && cleanCode === supervisorPin) || (await verifyAccountPassword(currentUser, cleanCode));
    if (!isMatch) return { success: false, error: 'رمز الحساب غير مطابق!' };

    setProducts([]);
    try {
      localStorage.removeItem('cached_pos_products');
    } catch {}
    await saveStoreToCloud({ products: [] });
    return { success: true };
  };

  const formatMoney = (amount: number) => `${amount.toLocaleString('en-US')} ${settings.currency}`;

  const getShiftStats = (shift: Shift) => {
    const shiftInvoices = invoices.filter(inv => {
      if (inv.shiftId && inv.shiftId === shift.id) return true;
      if (!inv.shiftId && shift.startTime) {
        const invTime = new Date(inv.date).getTime();
        const startTime = new Date(shift.startTime).getTime();
        const endTime = shift.endTime ? new Date(shift.endTime).getTime() : Date.now();
        return invTime >= startTime && invTime <= endTime;
      }
      return false;
    });

    let totalSales = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let totalCost = 0;
    let totalProfit = 0;

    const itemsMap = new Map<string, ShiftItemSold>();

    shiftInvoices.forEach(inv => {
      if (inv.status === 'returned') return;
      totalSales += inv.total || 0;
      totalPaid += inv.paidAmount || 0;
      totalRemaining += inv.remainingAmount || 0;
      totalCost += inv.totalCost || 0;
      totalProfit += (inv.netProfit !== undefined ? inv.netProfit : ((inv.total || 0) - (inv.totalCost || 0)));

      (inv.items || []).forEach(item => {
        const netQty = Math.max(0, item.quantity - (item.returnedQuantity || 0));
        if (netQty <= 0) return;

        const key = item.productId || item.code || item.productName || 'unknown';
        const itemSales = item.unitPrice * netQty;
        const itemCost = (item.costPrice || 0) * netQty;
        const itemProfit = itemSales - itemCost;

        // الكمية بالقطع (الدرزن/الكرتون تُحوَّل إلى قطع، والوزني كما هو)
        const pcsMult = (!item.isWeighted && item.unitType === 'carton') ? Math.max(1, item.piecesPerCarton || 1) : 1;
        const existing = itemsMap.get(key);
        if (existing) {
          existing.quantity += netQty * pcsMult;
          existing.totalSales += itemSales;
          existing.totalCost += itemCost;
          existing.totalProfit += itemProfit;
        } else {
          itemsMap.set(key, {
            productId: item.productId || key,
            productName: item.productName || (item as any).name || 'مادة',
            code: item.code || '',
            unit: pcsMult > 1 ? (item.isWeighted ? (item.unit || 'قطعة') : 'قطعة') : (item.unit || 'قطعة'),
            quantity: netQty * pcsMult,
            unitPrice: item.unitPrice,
            costPrice: item.costPrice || 0,
            totalSales: itemSales,
            totalCost: itemCost,
            totalProfit: itemProfit,
          });
        }
      });
    });

    // الدين المستلم (تسديدات الزبائن + الزيادة المدفوعة عند البيع): نقد داخل الشفت لكنه ليس من المبيعات
    const sStart = new Date(shift.startTime).getTime();
    const sEnd = shift.endTime ? new Date(shift.endTime).getTime() : Date.now();
    let debtCollected = 0;
    (payments || []).forEach(pm => {
      if (pm.voided || (pm as any).viaBranch) return; // المستلَم في فرع آخر لا يدخل درج هذا الشفت
      const t = new Date(pm.date).getTime();
      if (t >= sStart && t <= sEnd) debtCollected += Number(pm.amount) || 0;
    });
    shiftInvoices.forEach(inv => { if (inv.status !== 'returned') debtCollected += Number((inv as any).extraPaid) || 0; });

    // الدفع الإلكتروني: داخل المبيعات المدفوعة لكنه ليس نقداً في الدرج
    const ePayMap = new Map<string, { id: string; name: string; icon?: string; amount: number }>();
    let ePayTotal = 0;
    shiftInvoices.forEach(inv => {
      if (inv.status === 'returned' || !inv.paymentMethod) return;
      const amt = Math.max(0, (Number(inv.paidAmount) || 0) - (Number((inv as any).loyaltyAmount) || 0));
      ePayTotal += amt;
      const k = inv.paymentMethod.id || inv.paymentMethod.name;
      const cur = ePayMap.get(k);
      if (cur) cur.amount += amt; else ePayMap.set(k, { id: k, name: inv.paymentMethod.name, icon: inv.paymentMethod.icon, amount: amt });
    });
    // نقاط الولاء: جزء من المدفوع لكنه ليس نقداً في الدرج
    let loyaltyTotal = 0, loyaltyPointsUsed = 0;
    shiftInvoices.forEach(inv => { if (inv.status === 'returned') return; loyaltyTotal += Number((inv as any).loyaltyAmount) || 0; loyaltyPointsUsed += Number((inv as any).loyaltyPoints) || 0; });
    // الواردات المسجّلة داخل هذا الشفت
    let incomeCash = 0, incomeTotal = 0, incomeProfit = 0;
    ((settings.incomes || []) as IncomeEntry[]).forEach(inc => {
      if (inc.shiftId !== shift.id) return;
      const a = Number(inc.amount) || 0;
      incomeTotal += a;
      if (inc.toCash !== false) incomeCash += a;
      incomeProfit += incomeProfitOf(inc);
    });

    return {
      ePayTotal,
      loyaltyTotal,
      loyaltyPointsUsed,
      ePayBreakdown: Array.from(ePayMap.values()),
      incomeCash,
      incomeTotal,
      incomeProfit,
      invoicesCount: shiftInvoices.filter(i => i.status !== 'returned').length,
      totalSales,
      totalPaid,
      debtCollected,
      totalRemaining,
      totalCost,
      totalProfit,
      itemsSold: Array.from(itemsMap.values()).sort((a, b) => b.totalSales - a.totalSales),
      invoices: shiftInvoices,
    };
  };

  const addPresetShift = async (preset: Omit<PresetShift, 'id' | 'createdAt'>): Promise<PresetShift> => {
    const codeHash = await hashShiftCode(preset.code);
    const newPreset: PresetShift = {
      ...preset,
      ...(codeHash ? { codeHash } : {}),
      id: 'preset_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      createdAt: new Date().toISOString(),
      createdBy: sessionRole === 'admin' ? 'الأدمن' : (activeSupervisorName || 'المشرف'),
    };
    const currentList = settings.presetShifts || [];
    const updated = [...currentList, newPreset];
    updateSettings({ presetShifts: updated });
    return newPreset;
  };

  const updatePresetShift = async (id: string, updates: Partial<PresetShift>): Promise<void> => {
    // عند تغيير الكود يُعاد حساب الهاش (وإن تعذّر يُمسح القديم كي لا يبقى هاش لكود سابق)
    const upd: Partial<PresetShift> = { ...updates };
    if (typeof updates.code === 'string') { const h = await hashShiftCode(updates.code); upd.codeHash = h || undefined; }
    const updated = (settings.presetShifts || []).map(p => p.id === id ? { ...p, ...upd } : p);
    updateSettings({ presetShifts: updated });
  };

  const deletePresetShift = async (id: string): Promise<void> => {
    const updated = (settings.presetShifts || []).filter(p => p.id !== id);
    updateSettings({ presetShifts: updated });
  };

  const addSupervisor = async (sup: Omit<StoreSupervisor, 'id' | 'createdAt'>): Promise<StoreSupervisor> => {
    if (sessionRole !== 'admin') throw new Error('إدارة المشرفين متاحة من جلسة الأدمن فقط');
    const newSup: StoreSupervisor = {
      ...sup,
      id: 'sup_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const currentList = settings.supervisors || [];
    const updated = [...currentList, newSup];
    updateSettings({ supervisors: updated });
    return newSup;
  };

  const updateSupervisor = async (id: string, updates: Partial<StoreSupervisor>): Promise<void> => {
    if (sessionRole !== 'admin') return;
    const updated = (settings.supervisors || []).map(s => s.id === id ? { ...s, ...updates, updatedAt: new Date().toISOString() } : s);
    updateSettings({ supervisors: updated });
  };

  const deleteSupervisor = async (id: string): Promise<void> => {
    if (sessionRole !== 'admin') return;
    const updated = (settings.supervisors || []).filter(s => s.id !== id);
    updateSettings({ supervisors: updated });
    if (activeSupervisorId === id) {
      setActiveSupervisorId(null);
      try {
        localStorage.removeItem('active_supervisor_id');
      } catch {}
    }
  };

  // بدء الشفت مع ربطه بهوية الحساب والمتجر والمشرف المنفذ
  const hashShiftCode = async (code: string): Promise<string | undefined> => {
    const c = String(code || '').trim(); if (!c) return undefined;
    try { return await hashPassword(c); } catch { return undefined; }
  };

  const startShift = async (
    startingCash: number = 0,
    notes: string = '',
    presetShiftId?: string,
    shiftCode?: string
  ): Promise<{ success: boolean; error?: string; shift?: Shift }> => {
    if (storeFeatures?.enableShifts === false || !featureTimerOk((currentUser as any)?.featureTimers, 'enableShifts')) {
      return { success: false, error: 'ميزة الشفتات معطلة لهذا المتجر من قبل الإدارة.' };
    }

    const presets = settings.presetShifts || [];
    if (presets.length === 0 || !presetShiftId) {
      return { success: false, error: 'يرجى اختيار شفت معد مسبقاً.' };
    }

    const selectedPreset = presets.find(p => p.id === presetShiftId);
    if (!selectedPreset) return { success: false, error: 'الشفت المختار غير موجود.' };

    const enteredCode = (shiftCode || '').trim();
    const correctCode = (selectedPreset.code || '').trim();
    const matchesAccountPass = sessionRole === 'admin' && enteredCode ? await verifyAccountPassword(currentUser, enteredCode) : false;

    // الخطوة 1: النص هو المرجع ما دام موجودًا (كما كان). إن كان فارغًا (الخطوة 2 لاحقًا) نتحقق من الهاش.
    const codeOk = !!enteredCode && (correctCode ? enteredCode === correctCode : (!!selectedPreset.codeHash && await verifyPassword(enteredCode, selectedPreset.codeHash)));
    if (!codeOk && !matchesAccountPass) {
      return { success: false, error: `الرمز السري الخاص بالشفت (${selectedPreset.name}) غير صحيح.` };
    }

    const now = new Date().toISOString();
    const nextNum = shifts.length > 0 ? Math.max(...shifts.map(s => s.shiftNumber || 0)) + 1 : 1;
    const newId = 'shift_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);

    const cashierName = selectedPreset.cashierName?.trim()
      ? selectedPreset.cashierName.trim()
      : sessionRole === 'supervisor' && activeSupervisorName
      ? `المشرف: ${activeSupervisorName}`
      : currentUser?.displayName || currentUser?.storeName || (
          sessionRole === 'admin' ? 'المدير العام' : sessionRole === 'supervisor' ? 'المشرف' : 'الكاشير'
        );

    const detected = detectSystemInfo();
    const currentUid = currentUser?.uid;

    const newShift: Shift = {
      id: newId,
      shiftNumber: nextNum,
      startTime: now,
      status: 'active',
      storeUid: currentUid,
      storeId: currentUid,
      openedBy: { 
        uid: currentUid || 'local', 
        name: cashierName, 
        role: sessionRole 
      },
      operatorId: currentAccountIdentifier,
      supervisorId: activeSupervisorId || undefined,
      startingCash,
      invoicesCount: 0,
      invoicesIds: [],
      totalSales: 0,
      totalPaid: 0,
      totalRemaining: 0,
      totalCost: 0,
      totalProfit: 0,
      itemsSold: [],
      presetShiftId: selectedPreset.id,
      presetShiftName: selectedPreset.name,
      sessionId: currentSessionId,
      deviceId: currentDeviceId,
      deviceName: detected.deviceName,
      deviceType: detected.deviceType,
      notes: notes.trim(),
      createdAt: now,
    };

    setActiveShift(newShift);
    const updatedShifts = [newShift, ...shifts.filter(s => s.id !== newId)];
    setShifts(updatedShifts);

    try {
      if (currentUid) {
        localStorage.setItem(`cached_pos_active_shift_${currentUid}_${currentDeviceId}`, JSON.stringify(newShift));
        localStorage.setItem(`cached_pos_shifts_${currentUid}`, JSON.stringify(updatedShifts));
      }
      localStorage.setItem(`cached_pos_active_shift_${currentDeviceId}`, JSON.stringify(newShift));
      localStorage.setItem('cached_pos_shifts', JSON.stringify(updatedShifts));
    } catch {}

    saveStoreToCloud({ shifts: updatedShifts });
    broadcastSyncEvent('SHIFT_UPDATED', { shift: newShift, allShifts: updatedShifts }, currentSessionId, currentUser?.uid);
    emitTelegram('shiftStarted', ctx => ({
      store: formatSimple('▶️ <b>بدء شفت</b>', [
        `الشفت: ${tgEsc(newShift.presetShiftName || '')} (رقم ${tgEsc(String((newShift as any).shiftNumber ?? ''))})`,
        `🧑‍💼 فتحه: ${tgEsc(newShift.openedBy?.name || '')} (${tgEsc(String(newShift.openedBy?.role || ''))})`,
        `📱 الجهاز: ${tgEsc(newShift.deviceName || '')}`,
        newShift.notes ? `📝 ${tgEsc(newShift.notes)}` : '',
      ], ctx),
    }));
    return { success: true, shift: newShift };
  };

  const endShift = async (notes?: string): Promise<Shift | null> => {
    if (!activeShift) return null;

    const now = new Date().toISOString();
    const stats = getShiftStats(activeShift);
    logAudit('إغلاق شفت', `فتحه ${activeShift.openedBy?.name || '—'}${notes ? ' · ' + notes : ''}`, getActorLabel());
    const currentUid = currentUser?.uid;

    const cashierName = currentUser?.displayName || currentUser?.storeName || (
      sessionRole === 'admin' ? 'المدير' : sessionRole === 'supervisor' ? 'المشرف' : 'الكاشير'
    );

    const closedShift: Shift = {
      ...activeShift,
      storeUid: currentUid || activeShift.storeUid,
      storeId: currentUid || activeShift.storeId,
      endTime: now,
      status: 'closed',
      closedBy: { uid: currentUid || 'local', name: cashierName, role: sessionRole },
      invoicesCount: stats.invoicesCount,
      invoicesIds: stats.invoices.map(i => i.id),
      totalSales: stats.totalSales,
      totalPaid: stats.totalPaid,
      debtCollected: stats.debtCollected,
      ePayTotal: stats.ePayTotal,
      loyaltyTotal: stats.loyaltyTotal,
      loyaltyPointsUsed: stats.loyaltyPointsUsed,
      ePayBreakdown: stats.ePayBreakdown,
      incomeCash: stats.incomeCash,
      incomeTotal: stats.incomeTotal,
      incomeProfit: stats.incomeProfit,
      totalRemaining: stats.totalRemaining,
      totalCost: stats.totalCost,
      totalProfit: stats.totalProfit,
      itemsSold: stats.itemsSold,
      notes: notes !== undefined && notes !== '' ? notes.trim() : activeShift.notes,
    };

    setActiveShift(null);
    const updatedShifts = [closedShift, ...shifts.filter(s => s.id !== closedShift.id)];
    setShifts(updatedShifts);

    try {
      if (currentUid) {
        localStorage.removeItem(`cached_pos_active_shift_${currentUid}_${currentDeviceId}`);
        localStorage.setItem(`cached_pos_shifts_${currentUid}`, JSON.stringify(updatedShifts));
      }
      localStorage.removeItem(`cached_pos_active_shift_${currentDeviceId}`);
      localStorage.removeItem('cached_pos_active_shift');
      localStorage.setItem('cached_pos_shifts', JSON.stringify(updatedShifts));
    } catch {}

    await saveStoreToCloud({ shifts: updatedShifts });
    broadcastSyncEvent('SHIFT_UPDATED', { shift: closedShift, allShifts: updatedShifts }, currentSessionId, currentUser?.uid);
    emitTelegram('shiftEnded', ctx => ({
      store: formatSimple('⏹️ <b>إنهاء شفت</b>', [
        `الشفت: ${tgEsc(closedShift.presetShiftName || '')} (رقم ${tgEsc(String((closedShift as any).shiftNumber ?? ''))})`,
        `🧑‍💼 فتحه: ${tgEsc(closedShift.openedBy?.name || '')} | أغلقه: ${tgEsc(closedShift.closedBy?.name || '')}`,
        `🕒 من ${new Date(closedShift.startTime).toLocaleString('ar-IQ')} إلى ${new Date(closedShift.endTime || Date.now()).toLocaleString('ar-IQ')}`,
        `عدد القوائم: ${closedShift.invoicesCount}`,
        `إجمالي المبيعات: <b>${closedShift.totalSales.toLocaleString()} ${tgEsc(ctx.currency)}</b>`,
        `الواصل: ${closedShift.totalPaid.toLocaleString()} | المتبقي (دين): ${closedShift.totalRemaining.toLocaleString()}`,
        ctx.includeProfit ? `📈 الربح: ${closedShift.totalProfit.toLocaleString()} ${tgEsc(ctx.currency)}` : '',
        closedShift.notes ? `📝 ${tgEsc(closedShift.notes)}` : '',
      ], ctx),
    }));
    return closedShift;
  };

  const deleteShift = async (shiftId: string) => {
    if (!hasPermission('canDeleteInvoice') || !hasPermission('canManageShifts')) return;
    const currentUid = currentUser?.uid;
    moveToTrash('shifts', shifts.filter(s => s.id === shiftId), x => `شفت رقم ${x.shiftNumber ?? ''}`);
    const updated = shifts.filter(s => s.id !== shiftId);
    setShifts(updated);
    try {
      if (currentUid) {
        localStorage.setItem(`cached_pos_shifts_${currentUid}`, JSON.stringify(updated));
      }
      localStorage.setItem('cached_pos_shifts', JSON.stringify(updated));
    } catch {}

    if (activeShift?.id === shiftId) {
      setActiveShift(null);
      try {
        if (currentUid) {
          localStorage.removeItem(`cached_pos_active_shift_${currentUid}_${currentDeviceId}`);
        }
        localStorage.removeItem(`cached_pos_active_shift_${currentDeviceId}`);
        localStorage.removeItem('cached_pos_active_shift');
      } catch {}
    }

    saveStoreToCloud({ shifts: updated });
    broadcastSyncEvent('SHIFT_UPDATED', { shiftId, allShifts: updated }, currentSessionId, currentUser?.uid);
  };

  // ===== جلسات الأجهزة: كل جهاز يملك وثيقة مستقلة collection=sessions id=sess_<uid>_<deviceId> =====
  const sessionDocId = currentSessionId;

  // الجلسة لا تختفي أبداً بانقطاع اتصالها: تبقى في القائمة مع "آخر ظهور" إلى أن ينهيها المالك،
  // حتى يستطيع إخراج جهاز أطفئ أو فُصل عن الإنترنت بعد تسجيل الدخول (يخرج الجهاز فور اتصاله التالي).

  /** حدود الأجهزة من حساب الزبون في السحابة (يرمي خطأ عند تعذر القراءة كي لا يُتجاوز الحد بالخطأ) */
  const loadDeviceLimits = async (uid: string): Promise<DeviceLimits> => {
    const rec = await getOwnAccount(uid);
    return sanitizeDeviceLimits(rec?.deviceLimits);
  };

  const checkAndBeat = useCallback(async (): Promise<void> => {
    const uid = currentUser?.uid;
    if (!uid) return;
    try {
      const { data: prevDoc, error: readErr } = await sessGet(sessionDocId);
      if (readErr) return; // تعذرت القراءة: لا نكتب فوق سجل قد يكون منتهياً من المالك
      const prev: any = prevDoc || null;
      if (prev?.terminated) {
        // جهاز آخر أنهى هذه الجلسة: نخرج فوراً
        try { await sessDelete(sessionDocId); } catch {}
        await logoutRef.current?.();
        return;
      }
      const info = detectSystemInfo();
      const platform = detectPlatform();

      // جهاز جديد غير مسجل بعد: نتحقق من حد الأجهزة لنوعه قبل تسجيله (المدير العام بلا حدود)
      if (!prev && (currentUser as any)?.role !== 'admin') {
        const limits = await loadDeviceLimits(uid);
        setDeviceLimits(limits);
        const limit = limits[platform];
        if (limit !== undefined) {
          const { data: rows, error } = await sessList(uid);
          if (error) throw error;
          const used = (rows || [])
            .map((r: any) => r.data)
            .filter((d: any) => d && d.userId === uid && !d.terminated && d.id !== sessionDocId && platformOf(d) === platform).length;
          if (used >= limit) {
            const label = PLATFORM_LABELS[platform];
            const msg = limit === 0
              ? `تسجيل الدخول من (${label}) غير مسموح لهذا الحساب. يرجى مراجعة الإدارة.`
              : `بلغ هذا الحساب الحد الأقصى للأجهزة المسموحة من نوع (${label}): ${limit}. أنهِ جلسة أحد الأجهزة من جهاز آخر مسجل أو راجع الإدارة لزيادة العدد.`;
            await expireSessionRef.current('device_limit', msg);
            return;
          }
        }
      }

      const now = new Date().toISOString();
      const doc = {
        id: sessionDocId,
        deviceId: currentDeviceId,
        userId: uid,
        deviceName: info.deviceName,
        deviceType: info.deviceType,
        platform,
        appVersion: CURRENT_APP_VERSION,
        supportsDelta: true,
        os: info.os,
        browser: info.browser,
        location: info.location,
        lastActive: now,
        activeShiftId: activeShift?.id || null,
        sessionRole,
        sessionWho: sessionRole === 'admin' ? 'أدمن' : sessionRole === 'supervisor' ? 'مشرف' : 'موظف',
        createdAt: prev?.createdAt || now,
        terminated: false,
      };
      const { error: upErr } = await sessUpsert(sessionDocId, doc);
      // رفض الخادم (قاعدة documents_device_limit_guard): DEVICE_LIMIT:<platform>:<limit>
      const m = /DEVICE_LIMIT:(android|web|windows):(\d+)/.exec(String((upErr as any)?.message || ''));
      if (m) {
        const label = PLATFORM_LABELS[m[1] as DevicePlatform];
        const lim = Number(m[2]);
        await expireSessionRef.current('device_limit', lim === 0
          ? `تسجيل الدخول من (${label}) غير مسموح لهذا الحساب. يرجى مراجعة الإدارة.`
          : `بلغ هذا الحساب الحد الأقصى للأجهزة المسموحة من نوع (${label}): ${lim}. أنهِ جلسة أحد الأجهزة من جهاز آخر مسجل أو راجع الإدارة لزيادة العدد.`);
        return;
      }
    } catch (e) { /* وضع غير متصل: نتجاهل */ }
  }, [currentUser?.uid, sessionDocId, currentDeviceId, activeShift?.id, sessionRole]);

  const refreshSessions = async () => {
    const uid = currentUser?.uid;
    if (!uid) { setDeviceSessions([]); setTerminatedSessions([]); return; }
    await checkAndBeat();
    try {
      const { data, error } = await sessList(uid);
      if (error) throw error;
      const all: DeviceSession[] = (data || [])
        .map((r: any) => r.data)
        .filter((d: any) => d && d.userId === uid)
        .map((d: any) => ({ ...d, platform: platformOf(d), isCurrentDevice: d.id === sessionDocId }));
      const byRecent = (a: any, b: any) => (b.isCurrentDevice ? 1 : 0) - (a.isCurrentDevice ? 1 : 0) || new Date(b.lastActive).getTime() - new Date(a.lastActive).getTime();
      setDeviceSessions(all.filter((d) => !d.terminated).sort(byRecent));
      setTerminatedSessions(all.filter((d) => d.terminated).sort(byRecent));
      try { setDeviceLimits(await loadDeviceLimits(uid)); } catch { /* نُبقي آخر حدود معروفة */ }
    } catch (e) {
      console.warn('refreshSessions failed:', e);
    }
  };

  const terminateSession = async (sessionIdToTerminate: string): Promise<{ success: boolean }> => {
    if (sessionIdToTerminate === currentSessionId) {
      await logout();
      return { success: true };
    }
    try {
      const { data: targetDoc } = await sessGet(sessionIdToTerminate);
      const target: any = targetDoc;
      if (!target || target.userId !== currentUser?.uid) return { success: false };
      const terminatedAt = new Date().toISOString();
      const { error } = await sessUpsert(sessionIdToTerminate, { ...target, terminated: true, terminatedAt });
      if (error) throw error;
      // تُنقل إلى قائمة "بانتظار خروج الجهاز": يخرج الجهاز بنفسه عند اتصاله التالي ثم يحذف سجله
      setDeviceSessions(prev => prev.filter(s => s.id !== sessionIdToTerminate));
      setTerminatedSessions(prev => [{ ...target, platform: platformOf(target), terminated: true, terminatedAt }, ...prev.filter(s => s.id !== sessionIdToTerminate)]);
      return { success: true };
    } catch (e) {
      console.warn('terminateSession failed:', e);
      return { success: false };
    }
  };

  const logoutRef = useRef<(() => Promise<void>) | null>(null);
  logoutRef.current = logout;

  // نبض الجلسة: تسجيل الجهاز + فحص إنهاء الجلسة عن بُعد كل 20 ثانية وعند العودة للتبويب
  useEffect(() => {
    if (!currentUser?.uid) return;
    checkAndBeat();
    // كل دقيقة بدل 20 ثانية (كل نبضة = طلبان للسيرفر)، وتتوقف والتبويب مخفي؛ تعود فوراً عند ظهوره
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') void checkAndBeat(); }, 60000);
    const onVis = () => { if (document.visibilityState === 'visible') checkAndBeat(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [currentUser?.uid, checkAndBeat]);

  const [duplicateGroupsCache, setDuplicateGroupsCache] = useState<DuplicateProductGroup[]>([]);
  const refreshDuplicates = useCallback((): DuplicateProductGroup[] => {
    const groups = findDuplicateGroups(products);
    setDuplicateGroupsCache(groups);
    return groups;
  }, [products]);

  useEffect(() => {
    if (isDuplicatesModalOpen) refreshDuplicates();
  }, [isDuplicatesModalOpen, refreshDuplicates]);

  const addSalesRep = async (repData: Omit<SalesRep, 'id' | 'createdAt'>): Promise<SalesRep> => {
    const newRep: SalesRep = {
      ...repData,
      id: 'rep_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as SalesRep;
    const updated = [...(settings.salesReps || []), newRep];
    updateSettings({ salesReps: updated });
    emitTelegram('repChanges', ctx => ({
      store: formatSimple('🚚 <b>إضافة مندوب</b>', [
        `الاسم: ${tgEsc(newRep.name)}${newRep.phone ? ` — ${tgEsc(newRep.phone)}` : ''}`,
        `العمولة: ${newRep.commissionRate}${newRep.commissionType?.startsWith('fixed') ? ` ${tgEsc(ctx.currency)}` : '%'}`,
        `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
      ], ctx),
    }));
    return newRep;
  };

  const updateSalesRep = async (id: string, updates: Partial<SalesRep>) => {
    const updated = (settings.salesReps || []).map(r => r.id === id ? { ...r, ...updates, updatedAt: new Date().toISOString() } : r);
    updateSettings({ salesReps: updated });
    const repAfter = updated.find(r => r.id === id);
    if (repAfter) {
      emitTelegram('repChanges', ctx => ({
        store: formatSimple('🚚 <b>تعديل مندوب</b>', [
          `الاسم: ${tgEsc(repAfter.name)}`,
          `العمولة: ${repAfter.commissionRate}${repAfter.commissionType?.startsWith('fixed') ? ` ${tgEsc(ctx.currency)}` : '%'}`,
          `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`,
        ], ctx),
      }));
    }
  };

  const deleteSalesRep = async (id: string) => {
    moveToTrash('reps', (settings.salesReps || []).filter(r => r.id === id), x => x.name || 'مندوب');
    const updated = (settings.salesReps || []).filter(r => r.id !== id);
    updateSettings({ salesReps: updated });
    const goneRep = (settings.salesReps || []).find(r => r.id === id);
    if (goneRep) {
      emitTelegram('repChanges', ctx => ({
        store: formatSimple('🗑️ <b>حذف مندوب</b>', [`الاسم: ${tgEsc(goneRep.name)}`, `🧑‍💼 المنفذ: ${tgEsc(ctx.actor || '')}`, 'ℹ️ نُقل إلى سلة المحذوفات (3 أيام).'], ctx),
      }));
    }
  };

  // ===== الدخول لفرع والعودة منه: تسجيل دخول حقيقي بحساب الفرع بعد رفع تغييرات المحل الحالي =====
  const PARENT_KEY = 'parent_client_session';
  const [parentSession, setParentSession] = useState<any>(() => { try { const r = localStorage.getItem(PARENT_KEY); return r ? JSON.parse(r) : null; } catch { return null; } });
  const [branchPerm, setBranchPerm] = useState<'full' | 'read'>(() => { try { return localStorage.getItem('branch_perm') === 'read' ? 'read' : 'full'; } catch { return 'full'; } });
  const switchAccount = async (record: any, parent: any | null, perm: 'full' | 'read'): Promise<{ success: boolean; error?: string }> => {
    await syncNow(); // لا نترك تغييرات غير مرفوعة للمحل الحالي
    if (uploadFailedRef.current) return { success: false, error: 'تعذّر رفع تغييرات هذا المحل للسحابة. تحقق من الاتصال ثم حاول مرة ثانية.' };
    // نحفظ نسخة محلية لهذا الحساب قبل الخروج منه، ونعيد نسخة الحساب الهدف إن وُجدت لتظهر بياناته فوراً قبل المزامنة
    const STASH_KEYS = ['cached_pos_products', 'cached_pos_customers', 'cached_pos_invoices', 'cached_pos_settings', 'cached_pos_payments', 'cached_pos_trash', 'cached_pos_tombstones', 'cached_pos_features', 'last_sync_ms'];
    const outUid = currentUser?.uid;
    if (outUid) {
      try { STASH_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v !== null) localStorage.setItem(`stash_${outUid}_${k}`, v); }); }
      catch { try { STASH_KEYS.forEach(k => localStorage.removeItem(`stash_${outUid}_${k}`)); } catch {} } // المساحة ممتلئة: نترك الجلب من السحابة
    }
    try {
      if (parent) localStorage.setItem(PARENT_KEY, JSON.stringify(parent)); else localStorage.removeItem(PARENT_KEY);
      localStorage.setItem('branch_perm', perm);
    } catch {}
    setParentSession(parent);
    setBranchPerm(perm);
    keepStashRef.current = true;
    try { await logout(); } finally { keepStashRef.current = false; }
    setShopCloudRequired(record.uid, record.requiresCloud === true);
    if (record.cloud) setShopCloudCfg(record.uid, record.cloud);
    try {
      const get = (k: string) => localStorage.getItem(`stash_${record.uid}_${k}`);
      const sp = get('cached_pos_products'), ss = get('cached_pos_settings');
      if (sp || ss) {
        STASH_KEYS.forEach(k => { const v = get(k); if (v !== null) localStorage.setItem(k, v); });
        localStorage.setItem('cached_pos_owner_uid', record.uid);
        const j = (k: string) => { const v = get(k); return v ? JSON.parse(v) : null; };
        const pr = j('cached_pos_products'), cu = j('cached_pos_customers'), iv = j('cached_pos_invoices'), pa = j('cached_pos_payments'), tr = j('cached_pos_trash'), tb = j('cached_pos_tombstones'), st = j('cached_pos_settings'), ft = j('cached_pos_features');
        if (Array.isArray(pr)) setProducts(pr);
        if (Array.isArray(cu)) setCustomers(cu);
        if (Array.isArray(iv)) setInvoices(iv);
        if (Array.isArray(pa)) setPayments(pa);
        if (Array.isArray(tr)) setTrash(tr);
        if (tb && typeof tb === 'object') setTombstones(tb);
        if (st) setSettings(st);
        if (ft) setStoreFeatures(ft);
        const ls = Number(get('last_sync_ms')); if (ls) lastSyncMsRef.current = ls;
      }
    } catch {}
    await loginUser(storeSessionFromRecord(record));
    return { success: true };
  };
  // فحص كل ساعة: الفروع التي تغيّرت كلمة سرها تُفكّ تلقائياً من حساب المالك ويُبلَّغ بذلك
  useEffect(() => {
    if (!currentUser?.uid || parentSession || currentUser.role === 'admin') return;
    const run = async () => {
      try { const r = await listBranchesFull(); if (r.removed.length) setSyncNotice(unlinkNotice(r.removed)); } catch { /* لا اتصال أو لا فروع: نتجاهل */ }
    };
    const first = setTimeout(run, 20_000);
    const t = setInterval(run, 60 * 60 * 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [currentUser?.uid, parentSession]);
  const enterBranch = async (branchUid: string) => {
    try { const { record, perm } = await enterBranchRecord(branchUid); return await switchAccount(record, currentUser, perm); }
    catch (e: any) { return { success: false, error: e?.message || 'تعذّر الدخول للفرع.' }; }
  };
  const returnToParent = async () => {
    if (!parentSession) return { success: false, error: 'لا يوجد حساب رئيسي للعودة إليه.' };
    return switchAccount(parentSession, null, 'full');
  };

  const loginUser = async (user: any): Promise<{ success: boolean; error?: string } | void> => {
    setCurrentUser(user);
    setShifts([]);
    setActiveShift(null);
    setAuthLoading(false);
    return { success: true };
  };

  // مفتاح بيع الجملة خاص بهذا الجهاز فقط: يُحفظ هنا ولا يُرفع لحساب المحل ولا يغيّر الأجهزة الأخرى
  const [localWs, setLocalWs] = useState<boolean | null>(() => { try { const v = localStorage.getItem('mufakir_ws_local'); return v === '1' ? true : v === '0' ? false : null; } catch { return null; } });
  // شكل الواجهة (الوضع الكامل / التبويبات) خاص بهذا الجهاز أيضاً
  const [localDl, setLocalDl] = useState<'full' | 'partial' | null>(() => { try { const v = localStorage.getItem('mufakir_layout_local'); return v === 'full' || v === 'partial' ? v : null; } catch { return null; } });
  // وضع الهاتف / الحاسبة خاص بهذا الجهاز أيضاً
  const [localDm, setLocalDm] = useState<'mobile' | 'desktop' | null>(() => { try { const v = localStorage.getItem('mufakir_devmode_local'); return v === 'mobile' || v === 'desktop' ? v : null; } catch { return null; } });
  const exposedSettings = useMemo<StoreSettings>(
    () => (localWs === null && localDl === null && localDm === null ? settings : { ...settings, ...(localDm !== null ? { deviceMode: localDm } : {}), ...(localWs !== null ? { enableWholesale: localWs } : {}), ...(localDl !== null ? { desktopLayout: localDl } : {}) }),
    [settings, localWs, localDl, localDm]
  );

  return (
    <AppContext.Provider
      value={{
        products,
        customers,
        invoices,
        payments,
        settings: exposedSettings,
        storeFeatures,
        draftOrders,
        activeDraftId,
        activeDraft,
        updateActiveDraft,
        openReservationInDraft,
        addNewDraft,
        switchToDraft,
        clearCurrentDraft,
        deleteCurrentDraft,
        completeActiveDraft,
        shifts,
        activeShift,
        startShift,
        endShift,
        getShiftStats,
        deleteShift,
        isStartShiftModalOpen,
        setIsStartShiftModalOpen,
        isEndShiftModalOpen,
        setIsEndShiftModalOpen,
        selectedShiftForDetails,
        setSelectedShiftForDetails,
        addPresetShift,
        updatePresetShift,
        deletePresetShift,
        addSupervisor,
        updateSupervisor,
        deleteSupervisor,
        activeSupervisorId,
        activeSupervisorName,
        addProduct,
        addBulkProducts,
        applyUsdRate,
        updateProduct,
        deleteProduct,
        batchDeleteProducts,
        adjustStock,
        applyStockChanges,
        featureOn,
        priceTypeOn,
        sendDebtReminder,
        sendDebtRemindersToAll,
        addCustomer,
        importCustomers,
        updateCustomer,
        deleteCustomer,
        createInvoice,
        deleteInvoice,
        returnInvoice,
        updateInvoice,
        editingInvoiceId,
        openInvoiceEditor,
        addBarcodeToActiveDraft,
        approvalRequest,
        requestApproval,
        grantApproval,
        clearApprovalGrant,
        cancelApproval,
        checkSupervisorCode,
        completeSupervisorLogin,
        addSupervisorBiometric,
        closeInvoiceEditor,
        returnPartialInvoice,
        returnLooseItems,
        applyBulkPriceAdjustment,
        recordPayment,
        payInvoices,
        addManualDebt,
        deleteManualDebt,
        voidPayment,
        trash,
        restoreTrashEntry,
        purgeTrashEntry,
        emptyTrash,
        getUnappliedDebts,
        reconcileCustomerDebts,
        updateSettings,
        resetToDemo,
        resetToZero,
        exportDataJSON,
        exportCustomBackup,
        importDataJSON,
        restoreSettingsSections,
        archiveInvoicesByIds,
        stateSnapshot,
        archiveRecords,
        restoreArchived,
        restoreInvoicesFromBackup,
        importProductsOnly,
        addProductsBulk,
        wipeAllProductsFromServer,
        formatMoney,
        currentUser,
        authLoading,
        isCloudConnected,
        isSyncing,
        lastSyncTime,
        syncNotice,
        setSyncNotice,
        syncNow,
        loginUser,
        logout,
        parentSession,
        branchPerm,
        enterBranch,
        cloudReady: () => !!currentUser?.uid && cloudLoadedRef.current === currentUser.uid,
        returnToParent,
        sessionRole,
        permissions,
        switchSession,
        hasPermission,
        isSessionModalOpen,
        setIsSessionModalOpen,
        targetSessionForModal,
        setTargetSessionForModal,
        targetSupervisorIdForModal,
        setTargetSupervisorIdForModal,
        openSessionModal,
        currentDeviceId,
        currentSessionId,
        deviceSessions,
        terminatedSessions,
        deviceLimits,
        refreshSessions,
        terminateSession,
        isDuplicatesModalOpen,
        setIsDuplicatesModalOpen,
        isActiveSessionsModalOpen,
        setIsActiveSessionsModalOpen,
        duplicateGroups: duplicateGroupsCache,
        refreshDuplicates,
        addSalesRep,
        updateSalesRep,
        deleteSalesRep,
        theme,
        setTheme,
        toggleTheme
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
};

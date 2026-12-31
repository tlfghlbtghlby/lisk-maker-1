import { ListCopySettingsCard } from './ListCopySettingsCard';
import { LanScannerCard } from './LanScannerCard';
import React, { useState, useEffect, useRef, Suspense } from 'react';
import { QRCode } from '../utils/lazyQr';
import { useApp } from '../context/AppContext';
import { 
  ADMIN_EMAIL,
  SessionRole,
  RolePermissions,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  DEFAULT_SUPERVISOR_PERMISSIONS,
  InvoiceTemplateType,
  ModernInvoiceHeaderConfig,
  PresetShift, 
  StoreSupervisor,
  StoreSettings,
} from '../types';
import TelegramSettingsCard from './TelegramSettingsCard';
import { TelegramImagesSection } from './TelegramImagesSection';
import CloudUsageCard from './CloudUsageCard';
import ImageCloudCard from './ImageCloudCard';
import WhatsAppLinkCard from './WhatsAppLinkCard';
import { changeAccountPassword, getActiveLocalSession } from '../supabase';
import { 
  Settings, 
  Store, 
  FileText, 
  Download, 
  Upload, 
  Check, 
  AlertTriangle,
  Cloud,
  LogOut,
  Trash2,
  RefreshCw,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Percent,
  Sliders,
  Sparkles,
  Receipt,
  Zap,
  Printer,
  Users,
  UserCheck,
  Package,
  PackageCheck,
  PackagePlus,
  Clock,
  Plus,
  Edit2,
  X,
  UserPlus,
  Palette,
  QrCode,
  QrCode as QrCodeIcon,
  Image as ImageIcon,
  Share2,
  Send,
  Phone,
  Instagram,
  Monitor,
  Smartphone,
  Tablet,
  Globe,
  Cpu,
  Copy,
  Briefcase,
  Sun,
  Moon
} from 'lucide-react';
import { registerBiometric, biometricSupported } from '../utils/biometric';
import { QuickAddItemsSection } from './QuickAddItemsSection';
import { ExportBackupModal } from './ExportBackupModal';
import { readBackupFileText } from '../utils/backupFile';
import SettingsRestoreCard from './SettingsRestoreCard';
import { InvoiceArchiveModal } from './InvoiceArchiveModal';
import { AuditLogCard } from './AuditLogCard';
import { DeviceNamesCard } from './DeviceNamesCard';
import { BranchesSettingsCard } from './BranchesSettingsCard';
import { BranchCatalogCard } from './BranchCatalogCard';
import { BranchCopyOutCard } from './BranchCopyOutCard';
import { ArchiveRetentionCard } from './ArchiveRetentionCard';
import { LoyaltySettingsCard } from './LoyaltySettingsCard';
import { WipeProductsModal } from './WipeProductsModal';
import { ModernInvoiceHeader } from './ModernInvoiceHeader';
import { resizeImageFile } from '../utils/imageResize';
import { loadLocalHeaderImage, saveLocalHeaderImage } from '../utils/localImageStore';
import { collectImageBackup, restoreImageBackup, describeRestore } from '../utils/imageBackup';
import { DuplicateProductsModal } from './DuplicateProductsModal';
import { ActiveSessionsModal } from './ActiveSessionsModal';
import { buildCheckerUrl, fetchLevelMacs, CHECKER_LEVEL_LABELS, STOCK_COLOR_DEFAULTS } from '../utils/checkerLinks';
import ThemeCustomizer from './ThemeCustomizer';
import ExpensesSettingsCard, { SupervisorLoginSettings } from './ExpensesSettingsCard';
import NavLayoutSettings from './NavLayoutSettings';
import CheckerPlusSettings from './CheckerPlusSettings';
import DefaultCartonSetting from './DefaultCartonSetting';
import AutoContrastToggle from './AutoContrastToggle';
import EnterNavToggle from './EnterNavToggle';
import PremiumButtonsToggle from './PremiumButtonsToggle';
import UiModeSelector from './UiModeSelector';
import QuickCreditSetting from './QuickCreditSetting';
import ViewOptionsSetting from './ViewOptionsSetting';
import BarcodeSetting from './BarcodeSetting';
import CatalogPriceSetting from './CatalogPriceSetting';
import ReturnModeSetting from './ReturnModeSetting';
import PrintTotalsOrderSetting from './PrintTotalsOrderSetting';
import { InvoiceDesignEditor } from './InvoiceDesignEditor';
import NoteFieldsSetting from './NoteFieldsSetting';
import UiScaleSetting from './UiScaleSetting';
import UpdatesPanel from './UpdatesPanel';
import { useUpdateInfo } from '../utils/appUpdates';
import { LocalBackupSection } from './LocalBackup';
import PermissionSubsetEditor from './PermissionSubsetEditor';


const COMMON_CURRENCIES = [
  { code: 'د.ع', name: 'دينار عراقي (IQD)' },
  { code: '$', name: 'دولار أمريكي (USD)' },
  { code: 'ر.س', name: 'ريال سعودي (SAR)' },
  { code: 'ج.م', name: 'جنيه مصري (EGP)' },
  { code: 'د.إ', name: 'درهم إماراتي (AED)' },
  { code: 'د.ك', name: 'دينار كويتي (KWD)' },
  { code: 'د.أ', name: 'دينار أردني (JOD)' },
];

interface SettingsViewProps {
  initialTab?: 'store' | 'quick-add' | 'pricing' | 'security' | 'sessions' | 'customer-qr' | 'telegram' | 'all';
  onSaved?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ initialTab = 'store', onSaved }) => {
  const { 
    settings, 
    updateSettings, 
    exportDataJSON, 
    exportCustomBackup,
    importDataJSON, 
    importProductsOnly, 
    currentUser,
    logout,
    products,
    applyBulkPriceAdjustment,
    sessionRole,
    openSessionModal,
    hasPermission,
    addPresetShift,
    updatePresetShift,
    deletePresetShift,
    addSupervisor,
    updateSupervisor,
    deleteSupervisor,
    currentDeviceId,
    deviceSessions,
    isDuplicatesModalOpen,
    setIsDuplicatesModalOpen,
    isActiveSessionsModalOpen,
    setIsActiveSessionsModalOpen,
    duplicateGroups,
    shifts,
    activeShift,
    theme,
    setTheme,
    featureOn,
    priceTypeOn,
    addSupervisorBiometric,
    applyUsdRate
  } = useApp();

  const [storeName, setStoreName] = useState(settings.storeName);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [phone, setPhone] = useState(settings.phone);
  const [address, setAddress] = useState(settings.address);
  const [currency, setCurrency] = useState(settings.currency);
  const [invoiceFooterNote, setInvoiceFooterNote] = useState(settings.invoiceFooterNote);
  
  const [copied, setCopied] = useState(false);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');

  const realStoreId = (currentUser as any)?.id 
    || currentUser?.uid 
    || (currentUser as any)?.storeId 
    || (currentUser as any)?.username 
    || (settings.storeName ? settings.storeName.trim() : 'azarstore');

  const [copiedLevel, setCopiedLevel] = useState<string>('');
  const encodedStoreToken = (function() {
    try {
      return btoa(unescape(encodeURIComponent(String(realStoreId))));
    } catch {
      return btoa(String(realStoreId));
    }
  })();
  const customerPriceCheckerUrl = buildCheckerUrl('https://ckeckprice.vercel.app/', encodedStoreToken, 'retail');
  // رموز روابط الجملة/الخاص تصدر من الخادم (تمنع تخمين الرابط)؛ إلى أن تصل لا يُعرض الرابط
  const [levelMacs, setLevelMacs] = useState<Partial<Record<'wholesale' | 'superWholesale' | 'special', string>> | null>(null);
  useEffect(() => { let off = false; void fetchLevelMacs(String(realStoreId)).then(m => { if (!off) setLevelMacs(m as any); }); return () => { off = true; }; }, [realStoreId]);
  const extraLinks = ([
    { level: 'wholesale' as const, enabled: !!settings.enableWholesale && priceTypeOn('wholesale') },
    { level: 'superWholesale' as const, enabled: !!settings.enableWholesale && priceTypeOn('superWholesale') && settings.showSuperWholesale !== false },
    { level: 'special' as const, enabled: !!settings.enableWholesale && priceTypeOn('special') && settings.showSpecialPrice !== false },
  ]).map(x => ({ ...x, url: buildCheckerUrl('https://ckeckprice.vercel.app/', encodedStoreToken, x.level, levelMacs?.[x.level] || '') }));
  const copyLevelLink = (level: string, url: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url);
      else {
        const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      }
    } catch {}
    setCopiedLevel(level);
    setTimeout(() => setCopiedLevel(''), 2000);
  };
  const downloadLevelQr = (level: string, url: string) => {
    QRCode.toDataURL(url, { width: 400, margin: 2 }, (err, dataUrl) => {
      if (err || !dataUrl) return;
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `QR-PriceChecker-${level}.png`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    });
  };
  const fallbackWholesale = settings.checkerFallbackWholesale || 'retail';
  const fallbackSuper = settings.checkerFallbackSuper || 'wholesale';
  const fallbackSpecial = settings.checkerFallbackSpecial || 'retail';
  const stockMode = settings.checkerStockMode || 'none';
  const redMax = Number(settings.checkerRedMax) > 0 ? Number(settings.checkerRedMax) : STOCK_COLOR_DEFAULTS.redMax;
  const yellowMax = Number(settings.checkerYellowMax) > redMax ? Number(settings.checkerYellowMax) : Math.max(STOCK_COLOR_DEFAULTS.yellowMax, redMax + 1);

  useEffect(() => {
    if (customerPriceCheckerUrl) {
      QRCode.toDataURL(customerPriceCheckerUrl, { width: 350, margin: 2 }, (err, url) => {
        if (!err && url) setQrCodeDataUrl(url);
      });
    }
  }, [customerPriceCheckerUrl]);

  const copyToClipboard = () => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(customerPriceCheckerUrl);
    } else {
      const ta = document.createElement('textarea');
      ta.value = customerPriceCheckerUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleDownloadQrPng = () => {
    const download = (dataUrl: string) => {
      const a = document.createElement('a');
      a.href = dataUrl;
      const cleanStoreName = (settings.storeName || 'Store').trim().replace(/[\s/\\?%*:|"<>]/g, '_');
      a.download = `QR-PriceChecker-${cleanStoreName}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };
    if (qrCodeDataUrl) {
      download(qrCodeDataUrl);
    } else {
      QRCode.toDataURL(customerPriceCheckerUrl, { width: 400, margin: 2 }, (err, url) => {
        if (!err && url) download(url);
      });
    }
  };

  const [printFormat, setPrintFormat] = useState<'a4' | 'a5' | 'thermal' | 'thermal80' | 'thermal58'>(
    settings.printFormat || 'a4'
  );
  const [directPrintEnabled, setDirectPrintEnabled] = useState<boolean>(settings.directPrintEnabled ?? false);
  const [selectedPrinterName, setSelectedPrinterName] = useState<string>((settings as any).selectedPrinterName || '');
  const [availablePrinters, setAvailablePrinters] = useState<any[]>([]);
  const [isLoadingPrinters, setIsLoadingPrinters] = useState(false);

  useEffect(() => {
    const fetchPrinters = async () => {
      const electronBridge = (window as any).electronAPI || (window as any).electron;
      if (electronBridge && typeof electronBridge.getPrinters === 'function') {
        setIsLoadingPrinters(true);
        try {
          const list = await electronBridge.getPrinters();
          if (Array.isArray(list)) setAvailablePrinters(list);
        } catch (e) {
          console.warn('تعذر جلب الطابعات:', e);
        } finally {
          setIsLoadingPrinters(false);
        }
      }
    };
    fetchPrinters();
  }, []);

  const [enableWholesale, setEnableWholesale] = useState<boolean>(settings.enableWholesale ?? true);
  const [showSuperWholesale, setShowSuperWholesale] = useState<boolean>(settings.showSuperWholesale !== false);
  const [showSpecialPrice, setShowSpecialPrice] = useState<boolean>(settings.showSpecialPrice !== false);
  const [invoiceShowCartonColumns, setInvoiceShowCartonColumns] = useState<boolean>(settings.invoiceShowCartonColumns !== false);
  const [invoiceShowPiecePrice, setInvoiceShowPiecePrice] = useState<boolean>(settings.invoiceShowPiecePrice === true);
  const [giftCostCounted, setGiftCostCounted] = useState<boolean>(settings.giftCostCounted !== false);
  const [quickQuantityEntry, setQuickQuantityEntry] = useState<boolean>(settings.quickQuantityEntry === true);
  const [invertEnterShortcuts, setInvertEnterShortcuts] = useState<boolean>(settings.invertEnterShortcuts === true);
  const [itemNotesField, setItemNotesField] = useState<boolean>(settings.itemNotesField === true);
  const [posKeyboardMode, setPosKeyboardMode] = useState<boolean>(settings.posKeyboardMode === true);
  const [unfoundBarcodeInline, setUnfoundBarcodeInline] = useState<boolean>(settings.unfoundBarcodeInline === true);
  const [showLastCustomerPrice, setShowLastCustomerPrice] = useState<boolean>(settings.showLastCustomerPrice === true);
  const [waTarget, setWaTarget] = useState<'app' | 'web'>(settings.waTarget === 'web' ? 'web' : 'app');
  const [waAutoOpen, setWaAutoOpen] = useState<boolean>(settings.waAutoOpen !== false);
  const [waAutoPaste, setWaAutoPaste] = useState<boolean>(settings.waAutoPaste !== false);
  const [waInvoiceFormat, setWaInvoiceFormat] = useState<'simple' | 'a4'>(settings.waInvoiceFormat === 'a4' ? 'a4' : 'simple');
  const [permSupId, setPermSupId] = useState<string | null>(null);
  const [rsvMsgTelegram, setRsvMsgTelegram] = useState<boolean>(settings.rsvMsgTelegram !== false);
  const [rsvMsgWhatsApp, setRsvMsgWhatsApp] = useState<boolean>(settings.rsvMsgWhatsApp !== false);
  const [waAttachPdf, setWaAttachPdf] = useState<boolean>(settings.waAttachPdf !== false);
  const [posClassicCart, setPosClassicCart] = useState<boolean>(settings.posClassicCart === true && settings.posListMode !== true);
  const [posListMode, setPosListMode] = useState<boolean>(settings.posListMode === true);
  const [separateCartonPieces, setSeparateCartonPieces] = useState<boolean>(settings.separateCartonPieces === true);
  const [cartonHotkey, setCartonHotkey] = useState<string>(settings.cartonHotkey || 'c');
  const [enableProductExpiry, setEnableProductExpiry] = useState<boolean>(settings.enableProductExpiry === true);
  const [enableSerialNumbers, setEnableSerialNumbers] = useState<boolean>(settings.enableSerialNumbers === true);
  const [enableUsdPricing, setEnableUsdPricing] = useState<boolean>(settings.enableUsdPricing === true);
  const [usdRateInput, setUsdRateInput] = useState<string>(String(settings.usdRate || 1500));
  const [trackExpiryBatches, setTrackExpiryBatches] = useState<boolean>(settings.trackExpiryBatches !== false);
  const [posProductSort, setPosProductSort] = useState<string>(() => { try { return localStorage.getItem('pos_product_sort') || settings.posProductSort || 'newest'; } catch { return settings.posProductSort || 'newest'; } });
  const [expiryWarnDaysInput, setExpiryWarnDaysInput] = useState<string>(String(settings.expiryWarnDays || 30));
  const [globalBarcodeCapture, setGlobalBarcodeCapture] = useState<boolean>(settings.globalBarcodeCapture !== false);
  const [autoDebtReminder, setAutoDebtReminder] = useState<boolean>(settings.autoDebtReminder === true);
  const [autoDebtReminderEvery, setAutoDebtReminderEvery] = useState<number>(settings.autoDebtReminderEvery || 7);
  const [autoDebtReminderTelegram, setAutoDebtReminderTelegram] = useState<boolean>(settings.autoDebtReminderTelegram === true);
  const [debtOverpayMode, setDebtOverpayMode] = useState<'warn' | 'block' | 'off'>(settings.debtOverpayMode || 'warn');
  const [paymentEmployeeMode, setPaymentEmployeeMode] = useState<'off' | 'template' | 'manual' | 'both'>(settings.paymentEmployeeMode || 'manual');
  const [backgroundBarcodeCapture, setBackgroundBarcodeCapture] = useState<boolean>(settings.backgroundBarcodeCapture === true);
  const [promoDiscountDisplay, setPromoDiscountDisplay] = useState<'column' | 'hidden'>(settings.promoDiscountDisplay === 'hidden' ? 'hidden' : 'column');
  const [promoOfferDisplay, setPromoOfferDisplay] = useState<'gift_column' | 'listed' | 'hidden'>(settings.promoOfferDisplay || 'gift_column');
  const [invDesign, setInvDesign] = useState<any>(settings.invoiceDesign || {});
  const [designEditorOpen, setDesignEditorOpen] = useState(false);
  const setDz = (patch: any) => setInvDesign((d: any) => ({ ...d, ...patch }));
  const setDzIn = (k: 'labels' | 'cols', f: string, v: string) => setInvDesign((d: any) => ({ ...d, [k]: { ...(d[k] || {}), [f]: v } }));
  const [showPromoNotes, setShowPromoNotes] = useState<boolean>(settings.showPromoNotes !== false);
  const [showOfferChips, setShowOfferChips] = useState<boolean>(settings.showOfferChips !== false);
  const [promoEffectivePrice, setPromoEffectivePrice] = useState<boolean>(settings.promoEffectivePrice !== false);
  const [allowMultiDeviceShifts, setAllowMultiDeviceShifts] = useState<boolean>(settings.allowMultiDeviceShifts !== false);
  const [enableSalesReps, setEnableSalesReps] = useState<boolean>(settings.enableSalesReps ?? false);
  const [defaultShowRepOnInvoice, setDefaultShowRepOnInvoice] = useState<boolean>(settings.defaultShowRepOnInvoice ?? true);
  const [repCommissionDefaultType, setRepCommissionDefaultType] = useState<NonNullable<StoreSettings['repCommissionDefaultType']>>(
    settings.repCommissionDefaultType || 'percentage_profit'
  );
  const [desktopLayout, setDesktopLayout] = useState<'full' | 'partial'>(settings.desktopLayout || 'full');

  const [headerRightSealText, setHeaderRightSealText] = useState(settings.headerRightSealText ?? (settings.enableWholesale ? 'جملة' : 'تجزئة'));
  const [headerLeftSealText, setHeaderLeftSealText] = useState(settings.headerLeftSealText ?? 'مفرد');
  const [businessSubtitle, setBusinessSubtitle] = useState(settings.businessSubtitle ?? 'تجارة عامة وبيع الجملة والمفرد');
  const [managerLabel, setManagerLabel] = useState(settings.managerLabel ?? 'بإدارة');

  const [supervisorPin, setSupervisorPin] = useState(settings.supervisorPin === '1122' ? '' : (settings.supervisorPin || ''));
  const [defaultSessionOnLaunch, setDefaultSessionOnLaunch] = useState<SessionRole>(
    settings.defaultSessionOnLaunch || 'employee'
  );
  // تعديل المحاسبة: إن لم يُحدَّد صراحةً يبدأ بقيمة «التقارير» نفسها (فلا يتغير سلوك أحد عند التحديث)
  const withAcc = (base: RolePermissions, over: any): RolePermissions => { const m: any = { ...base, ...(over || {}) }; if (m.canManageAccounting === undefined) m.canManageAccounting = !!m.canViewReports; if (m.canManageExpenses === undefined) m.canManageExpenses = !!m.canViewReports; return m; };
  const [employeePermissions, setEmployeePermissions] = useState<RolePermissions>(withAcc(DEFAULT_EMPLOYEE_PERMISSIONS, settings.employeePermissions));
  const [supervisorPermissions, setSupervisorPermissions] = useState<RolePermissions>(withAcc(DEFAULT_SUPERVISOR_PERMISSIONS, settings.supervisorPermissions));
  const [showSupervisorPin, setShowSupervisorPin] = useState(false);
  const [sessionsNotice, setSessionsNotice] = useState<string | null>(null);

  const [bulkPercent, setBulkPercent] = useState<number>(15);
  const [customPercentInput, setCustomPercentInput] = useState<string>('15');
  const [priceDirection, setPriceDirection] = useState<'increase' | 'decrease'>('increase');
  const [targetRetail, setTargetRetail] = useState(true);
  const [targetWholesale, setTargetWholesale] = useState(true);
  const [targetCost, setTargetCost] = useState(false);
  const [roundToHundreds, setRoundToHundreds] = useState(true);
  const [isApplyingBulkPrices, setIsApplyingBulkPrices] = useState(false);
  const [bulkPriceSuccess, setBulkPriceSuccess] = useState<string | null>(null);

  const { unseen: updUnseen } = useUpdateInfo();
  const [activeSettingsTab, setActiveSettingsTabRaw] = useState<string>(() => (initialTab === 'quick-add' || initialTab === 'pricing' ? 'products' : (initialTab as string)));
  const setActiveSettingsTab = (t: string) => setActiveSettingsTabRaw(t === 'quick-add' || t === 'pricing' ? 'products' : t);
  /** هل يُعرض هذا القسم في التبويب الحالي؟ */
  const sec = (...ids: string[]) => activeSettingsTab === 'all' || ids.includes(activeSettingsTab);

  const [savedSuccess, setSavedSuccess] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isWipeModalOpen, setIsWipeModalOpen] = useState(false);
  const [isImportingProductsOnly, setIsImportingProductsOnly] = useState(false);

  // المشرفين المتعددين
  const [isAddingSupervisor, setIsAddingSupervisor] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPin, setNewSupPin] = useState('');
  const [newSupCanConfigure, setNewSupCanConfigure] = useState(true);
  const [editingSupId, setEditingSupId] = useState<string | null>(null);
  const [editSupName, setEditSupName] = useState('');
  const [editSupPin, setEditSupPin] = useState('');
  const [editSupCanConfigure, setEditSupCanConfigure] = useState(true);

  // الشفتات المسبقة
  const [isAddingPresetShift, setIsAddingPresetShift] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetCode, setNewPresetCode] = useState('');
  const [newPresetNotes, setNewPresetNotes] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editPresetName, setEditPresetName] = useState('');
  const [editPresetCode, setEditPresetCode] = useState('');
  const [editPresetNotes, setEditPresetNotes] = useState('');

  // تفاصيل الترويسة الملونة
  const [invoiceTemplate, setInvoiceTemplate] = useState<InvoiceTemplateType>(settings.invoiceTemplate === 'classic' ? 'classic' : 'modern');
  const [cashierHeaderStyle, setCashierHeaderStyle] = useState<'cashier' | 'classic' | 'modern'>(settings.cashierHeaderStyle === 'classic' || settings.cashierHeaderStyle === 'modern' ? settings.cashierHeaderStyle : 'cashier');
  const [thermalCashier, setThermalCashier] = useState<boolean>(settings.thermalCashierSheet === true || (settings.invoiceTemplate as any) === 'cashier');
  const [modernLayout, setModernLayout] = useState<Record<string, { x: number; y: number; s: number }>>(settings.modernHeader?.layout ?? {});
  const [modernEditLayout, setModernEditLayout] = useState(false);
  const [modernBadgeText, setModernBadgeText] = useState(settings.modernHeader?.badgeText ?? 'قرطاسية');
  const [modernFontFamily, setModernFontFamily] = useState(settings.modernHeader?.fontFamily ?? 'Aref Ruqaa');
  const [modernRightColor, setModernRightColor] = useState(settings.modernHeader?.rightBannerColor ?? '#1e40af');
  const [modernLeftColor, setModernLeftColor] = useState(settings.modernHeader?.leftBannerColor ?? '#ea580c');
  const [modernActivitiesText, setModernActivitiesText] = useState(
    settings.modernHeader?.activitiesText ?? ''
  );
  const [modernBadgeLeftText, setModernBadgeLeftText] = useState(settings.modernHeader?.badgeLeftText ?? 'جملة');
  const [modernBadgeRightText, setModernBadgeRightText] = useState(settings.modernHeader?.badgeRightText ?? 'مفرد');
  const [modernCenterIconType, setModernCenterIconType] = useState<'preset' | 'custom'>(settings.modernHeader?.centerIconType ?? 'preset');
  const [modernCenterIconPreset, setModernCenterIconPreset] = useState(settings.modernHeader?.centerIconPreset ?? 'stationery');
  const [modernCenterIconCustomUrl, setModernCenterIconCustomUrl] = useState(settings.modernHeader?.centerIconCustomUrl ?? '');
  const [modernBarcodeImageUrl, setModernBarcodeImageUrl] = useState(settings.modernHeader?.barcodeImageUrl ?? '');
  const [modernShowBarcode, setModernShowBarcode] = useState<boolean>(settings.modernHeader?.showBarcode ?? true);
  const [modernShowTelegram, setModernShowTelegram] = useState<boolean>(settings.modernHeader?.showTelegram ?? true);
  const [modernTelegramHandle, setModernTelegramHandle] = useState(settings.modernHeader?.telegramHandle ?? '');
  const [modernShowFacebook, setModernShowFacebook] = useState<boolean>(settings.modernHeader?.showFacebook ?? true);
  const [modernFacebookName, setModernFacebookName] = useState(settings.modernHeader?.facebookName ?? '');
  const [modernShowWhatsapp, setModernShowWhatsapp] = useState<boolean>(settings.modernHeader?.showWhatsapp ?? true);
  const [modernWhatsappNumber, setModernWhatsappNumber] = useState(settings.modernHeader?.whatsappNumber ?? settings.phone ?? '');
  const [modernShowInstagram, setModernShowInstagram] = useState<boolean>(settings.modernHeader?.showInstagram ?? true);
  const [modernInstagramHandle, setModernInstagramHandle] = useState(settings.modernHeader?.instagramHandle ?? '');
  const [modernHeaderMode, setModernHeaderMode] = useState<'custom' | 'image'>(settings.modernHeader?.headerMode ?? 'custom');
  const [modernHeaderImageUrl, setModernHeaderImageUrl] = useState('');
  const [savedHeaderImage, setSavedHeaderImage] = useState('');
  useEffect(() => {
    loadLocalHeaderImage().then(v => { setModernHeaderImageUrl(v || ''); setSavedHeaderImage(v || ''); });
  }, []);
  const [headerImageError, setHeaderImageError] = useState<string | null>(null);
  const headerImageInputRef = useRef<HTMLInputElement>(null);
  const [modernDeliveryNote, setModernDeliveryNote] = useState(
    settings.modernHeader?.deliveryNote ?? 'تتوفر خدمة التوصيل إلى كافة المحافظات'
  );

  const barcodeFileInputRef = useRef<HTMLInputElement>(null);
  const centerIconFileInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const productsOnlyFileInputRef = useRef<HTMLInputElement>(null);

  const handleBarcodeFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      if (typeof event.target?.result === 'string') {
        setModernBarcodeImageUrl(event.target.result);
        setModernShowBarcode(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleHeaderImageUpload = async (file?: File | null) => {
    if (!file) return;
    setHeaderImageError(null);
    try {
      const data = await resizeImageFile(file, 1600, 0.85);
      setModernHeaderImageUrl(data);
      setModernHeaderMode('image');
    } catch (err: any) {
      setHeaderImageError(err?.message || 'تعذر رفع الصورة');
    } finally {
      if (headerImageInputRef.current) headerImageInputRef.current.value = '';
    }
  };

  const handleCenterIconFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      if (typeof event.target?.result === 'string') {
        setModernCenterIconCustomUrl(event.target.result);
        setModernCenterIconType('custom');
      }
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (settings) {
      setStoreName(settings.storeName || '');
      setOwnerName(settings.ownerName || '');
      setPhone(settings.phone || '');
      setAddress(settings.address || '');
      setCurrency(settings.currency || 'د.ع');
      setInvoiceFooterNote(settings.invoiceFooterNote || '');
      if (settings.printFormat) setPrintFormat(settings.printFormat);
      if (settings.directPrintEnabled !== undefined) setDirectPrintEnabled(settings.directPrintEnabled);
      if ((settings as any).selectedPrinterName !== undefined) setSelectedPrinterName((settings as any).selectedPrinterName);
      if (settings.enableWholesale !== undefined) setEnableWholesale(settings.enableWholesale);
      if (settings.enableSalesReps !== undefined) setEnableSalesReps(settings.enableSalesReps);
      setShowSuperWholesale(settings.showSuperWholesale !== false);
      setShowSpecialPrice(settings.showSpecialPrice !== false);
      setInvoiceShowCartonColumns(settings.invoiceShowCartonColumns !== false);
      setInvoiceShowPiecePrice(settings.invoiceShowPiecePrice === true);
      setQuickQuantityEntry(settings.quickQuantityEntry === true);
      setInvertEnterShortcuts(settings.invertEnterShortcuts === true);
      setItemNotesField(settings.itemNotesField === true);
      setPosKeyboardMode(settings.posKeyboardMode === true);
      setUnfoundBarcodeInline(settings.unfoundBarcodeInline === true);
      setShowLastCustomerPrice(settings.showLastCustomerPrice === true);
      setWaTarget(settings.waTarget === 'web' ? 'web' : 'app');
      setWaAutoOpen(settings.waAutoOpen !== false);
      setWaAutoPaste(settings.waAutoPaste !== false);
      setWaInvoiceFormat(settings.waInvoiceFormat === 'a4' ? 'a4' : 'simple');
      setWaAttachPdf(settings.waAttachPdf !== false);
      setRsvMsgTelegram(settings.rsvMsgTelegram !== false);
      setRsvMsgWhatsApp(settings.rsvMsgWhatsApp !== false);
      setPosClassicCart(settings.posClassicCart === true && settings.posListMode !== true);
      setPosListMode(settings.posListMode === true);
      setSeparateCartonPieces(settings.separateCartonPieces === true);
      setCartonHotkey(settings.cartonHotkey || 'c');
      setEnableProductExpiry(settings.enableProductExpiry === true);
      setEnableSerialNumbers(settings.enableSerialNumbers === true);
      setEnableUsdPricing(settings.enableUsdPricing === true);
      setUsdRateInput(String(settings.usdRate || 1500));
      setTrackExpiryBatches(settings.trackExpiryBatches !== false);
      setExpiryWarnDaysInput(String(settings.expiryWarnDays || 30));
      setGlobalBarcodeCapture(settings.globalBarcodeCapture !== false);
      setBackgroundBarcodeCapture(settings.backgroundBarcodeCapture === true);
      setDebtOverpayMode(settings.debtOverpayMode || 'warn');
      setPaymentEmployeeMode(settings.paymentEmployeeMode || 'manual');
      setAutoDebtReminder(settings.autoDebtReminder === true);
      setAutoDebtReminderEvery(settings.autoDebtReminderEvery || 7);
      setAutoDebtReminderTelegram(settings.autoDebtReminderTelegram === true);
      setAllowMultiDeviceShifts(settings.allowMultiDeviceShifts !== false);
      setPromoDiscountDisplay(settings.promoDiscountDisplay === 'hidden' ? 'hidden' : 'column');
      setPromoOfferDisplay(settings.promoOfferDisplay || 'gift_column');
      setInvDesign(settings.invoiceDesign || {});
      setShowPromoNotes(settings.showPromoNotes !== false);
      setShowOfferChips(settings.showOfferChips !== false);
      setPromoEffectivePrice(settings.promoEffectivePrice !== false);
      setGiftCostCounted(settings.giftCostCounted !== false);
      if (settings.defaultShowRepOnInvoice !== undefined) setDefaultShowRepOnInvoice(settings.defaultShowRepOnInvoice);
      if (settings.repCommissionDefaultType !== undefined) setRepCommissionDefaultType(settings.repCommissionDefaultType);
      if (settings.desktopLayout) setDesktopLayout(settings.desktopLayout);
      if (settings.headerRightSealText) setHeaderRightSealText(settings.headerRightSealText);
      if (settings.headerLeftSealText) setHeaderLeftSealText(settings.headerLeftSealText);
      if (settings.businessSubtitle) setBusinessSubtitle(settings.businessSubtitle);
      if (settings.managerLabel) setManagerLabel(settings.managerLabel);
      if (settings.supervisorPin) setSupervisorPin(settings.supervisorPin);
      if (settings.defaultSessionOnLaunch) setDefaultSessionOnLaunch(settings.defaultSessionOnLaunch);
      if (settings.invoiceTemplate) setInvoiceTemplate(settings.invoiceTemplate === 'classic' ? 'classic' : 'modern');
      setCashierHeaderStyle(settings.cashierHeaderStyle === 'classic' || settings.cashierHeaderStyle === 'modern' ? settings.cashierHeaderStyle : 'cashier');
      setThermalCashier(settings.thermalCashierSheet === true || (settings.invoiceTemplate as any) === 'cashier');
      if (settings.modernHeader) {
        const m = settings.modernHeader;
        if (m.badgeText !== undefined) setModernBadgeText(m.badgeText);
        if (m.fontFamily !== undefined) setModernFontFamily(m.fontFamily);
        if (m.rightBannerColor !== undefined) setModernRightColor(m.rightBannerColor);
        if (m.leftBannerColor !== undefined) setModernLeftColor(m.leftBannerColor);
        if (m.activitiesText !== undefined) setModernActivitiesText(m.activitiesText);
        if (m.badgeLeftText !== undefined) setModernBadgeLeftText(m.badgeLeftText);
        if (m.badgeRightText !== undefined) setModernBadgeRightText(m.badgeRightText);
        if (m.centerIconType !== undefined) setModernCenterIconType(m.centerIconType);
        if (m.centerIconPreset !== undefined) setModernCenterIconPreset(m.centerIconPreset);
        if (m.centerIconCustomUrl !== undefined) setModernCenterIconCustomUrl(m.centerIconCustomUrl);
        if (m.barcodeImageUrl !== undefined) setModernBarcodeImageUrl(m.barcodeImageUrl);
        if (m.headerMode !== undefined) setModernHeaderMode(m.headerMode);
        if (m.showBarcode !== undefined) setModernShowBarcode(m.showBarcode);
        if (m.showTelegram !== undefined) setModernShowTelegram(m.showTelegram);
        if (m.telegramHandle !== undefined) setModernTelegramHandle(m.telegramHandle);
        if (m.showFacebook !== undefined) setModernShowFacebook(m.showFacebook);
        if (m.facebookName !== undefined) setModernFacebookName(m.facebookName);
        if (m.showWhatsapp !== undefined) setModernShowWhatsapp(m.showWhatsapp);
        if (m.whatsappNumber !== undefined) setModernWhatsappNumber(m.whatsappNumber);
        if (m.showInstagram !== undefined) setModernShowInstagram(m.showInstagram);
        if (m.instagramHandle !== undefined) setModernInstagramHandle(m.instagramHandle);
        if (m.deliveryNote !== undefined) setModernDeliveryNote(m.deliveryNote);
      }
    }
  }, [settings]);

  const isAdmin = currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (sessionRole === 'admin' && supervisorPin.trim() === '1122') { window.alert('الرمز 1122 معروف للجميع ولا يُقبل. اختر رمزاً آخر للمشرف.'); return; }
    const modernHeaderConfig: ModernInvoiceHeaderConfig = {
      badgeText: modernBadgeText.trim(),
      fontFamily: modernFontFamily,
      rightBannerColor: modernRightColor,
      leftBannerColor: modernLeftColor,
      activitiesText: modernActivitiesText.trim(),
      badgeLeftText: modernBadgeLeftText.trim(),
      badgeRightText: modernBadgeRightText.trim(),
      centerIconType: modernCenterIconType,
      centerIconPreset: modernCenterIconPreset,
      centerIconCustomUrl: modernCenterIconCustomUrl,
      barcodeImageUrl: modernBarcodeImageUrl,
      showBarcode: modernShowBarcode,
      showTelegram: modernShowTelegram,
      telegramHandle: modernTelegramHandle.trim(),
      showFacebook: modernShowFacebook,
      facebookName: modernFacebookName.trim(),
      showWhatsapp: modernShowWhatsapp,
      whatsappNumber: modernWhatsappNumber.trim(),
      showInstagram: modernShowInstagram,
      instagramHandle: modernInstagramHandle.trim(),
      deliveryNote: modernDeliveryNote.trim(),
      headerMode: modernHeaderMode,
      layout: modernLayout,
    };
    // صورة الرأس تُحفظ على هذا الجهاز فقط ولا تدخل في إعدادات السحابة
    if (modernHeaderImageUrl !== savedHeaderImage) {
      saveLocalHeaderImage(modernHeaderImageUrl || null).then(() => setSavedHeaderImage(modernHeaderImageUrl)).catch(() => {});
    }

    {
      const newRate = parseFloat(usdRateInput) > 0 ? parseFloat(usdRateInput) : (settings.usdRate || 1500);
      if (enableUsdPricing && newRate !== (settings.usdRate || 1500)) applyUsdRate(newRate);
    }

    try { localStorage.setItem('pos_product_sort', posProductSort); window.dispatchEvent(new Event('pos-sort-change')); } catch { /* ignore */ }
    const payload: any = {
      storeName: storeName.trim(),
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      currency: currency.trim() || 'د.ع',
      invoiceFooterNote: invoiceFooterNote.trim(),
      printFormat,
      directPrintEnabled,
      selectedPrinterName: selectedPrinterName.trim(),
      enableWholesale,
      showSuperWholesale,
      showSpecialPrice,
      invoiceShowCartonColumns,
      invoiceShowPiecePrice,
      quickQuantityEntry,
      invertEnterShortcuts,
      itemNotesField,
      posKeyboardMode,
      unfoundBarcodeInline,
      showLastCustomerPrice,
      waTarget,
      waAutoOpen,
      waAutoPaste,
      waInvoiceFormat,
      waAttachPdf,
      rsvMsgTelegram,
      rsvMsgWhatsApp,
      posClassicCart,
      posListMode,
      separateCartonPieces,
      cartonHotkey: (cartonHotkey || 'c').trim().slice(0, 1).toLowerCase() || 'c',
      enableProductExpiry,
      enableSerialNumbers,
      enableUsdPricing,
      usdRate: parseFloat(usdRateInput) > 0 ? parseFloat(usdRateInput) : (settings.usdRate || 1500),
      trackExpiryBatches,
      expiryWarnDays: Math.min(365, Math.max(1, Math.floor(parseFloat(expiryWarnDaysInput) || 30))),
      globalBarcodeCapture,
      backgroundBarcodeCapture,
      debtOverpayMode,
      paymentEmployeeMode,
      autoDebtReminder,
      autoDebtReminderEvery: Math.max(1, Math.round(Number(autoDebtReminderEvery) || 7)),
      autoDebtReminderTelegram,
      allowMultiDeviceShifts,
      promoDiscountDisplay,
      promoOfferDisplay,
      showPromoNotes,
      invoiceDesign: invDesign,
      showOfferChips,
      promoEffectivePrice,
      giftCostCounted,
      enableSalesReps,
      defaultShowRepOnInvoice,
      repCommissionDefaultType,
      desktopLayout,
      headerRightSealText: headerRightSealText.trim() || (enableWholesale ? 'جملة' : 'تجزئة'),
      headerLeftSealText: headerLeftSealText.trim() || 'مفرد',
      businessSubtitle: businessSubtitle.trim() || 'تجارة عامة وبيع الجملة والمفرد',
      managerLabel: managerLabel.trim() || 'بإدارة',
      // الرموز والصلاحيات لا تُعدَّل إلا من جلسة الأدمن
      ...(sessionRole === 'admin' ? {
        supervisorPin: supervisorPin.trim() === '1122' ? '' : supervisorPin.trim(),
        defaultSessionOnLaunch,
        employeePermissions,
        supervisorPermissions,
      } : {}),
      invoiceTemplate: featureOn('enableModernDesign') ? invoiceTemplate : 'classic',
      thermalCashierSheet: thermalCashier,
      cashierHeaderStyle,
      modernHeader: modernHeaderConfig,
    };
    const before: any = {};
    Object.keys(payload).forEach((k) => { before[k] = (settings as any)[k]; });
    undoRef.current = before;
    updateSettings(payload);
    setSavedSuccess(true);
  };

  const undoRef = useRef<any>(null);
  const closeSavedModal = () => setSavedSuccess(false);
  const goHomeAfterSave = () => { setSavedSuccess(false); if (onSaved) onSaved(); };
  const undoSave = () => { if (undoRef.current) updateSettings(undoRef.current); undoRef.current = null; setSavedSuccess(false); };

  const handleSaveSessionsOnly = () => {
    if (sessionRole !== 'admin') return;
    if (sessionRole === 'admin' && supervisorPin.trim() === '1122') { window.alert('الرمز 1122 معروف للجميع ولا يُقبل. اختر رمزاً آخر للمشرف.'); return; }
    const sp: any = { supervisorPin: supervisorPin.trim() === '1122' ? '' : supervisorPin.trim(), defaultSessionOnLaunch, employeePermissions, supervisorPermissions };
    const bf: any = {}; Object.keys(sp).forEach((k) => { bf[k] = (settings as any)[k]; });
    undoRef.current = bf;
    updateSettings(sp);
    setSavedSuccess(true);
  };

  const handleAddSupervisorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupName.trim() || !newSupPin.trim()) {
      setSessionsNotice('⚠️ يرجى إدخال اسم المشرف والرمز السري الخاص به');
      setTimeout(() => setSessionsNotice(null), 4000);
      return;
    }
    await addSupervisor({
      name: newSupName.trim(),
      pin: newSupPin.trim(),
      canConfigureShifts: newSupCanConfigure,
    });
    setNewSupName('');
    setNewSupPin('');
    setNewSupCanConfigure(true);
    setIsAddingSupervisor(false);
    setSessionsNotice('✅ تمت إضافة المشرف بنجاح وتخصيص رمزه السري.');
    setTimeout(() => setSessionsNotice(null), 4000);
  };

  const handleEditSupervisorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupId || !editSupName.trim() || !editSupPin.trim()) return;
    await updateSupervisor(editingSupId, {
      name: editSupName.trim(),
      pin: editSupPin.trim(),
      canConfigureShifts: editSupCanConfigure,
    });
    setEditingSupId(null);
    setSessionsNotice('✅ تم تعديل بيانات المشرف ورمزه وصلاحياته بنجاح.');
    setTimeout(() => setSessionsNotice(null), 4000);
  };

  const handleAddPresetShiftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPresetName.trim() || !newPresetCode.trim()) {
      setSessionsNotice('⚠️ يرجى إدخال اسم الشفت والرمز السري لبدئه');
      setTimeout(() => setSessionsNotice(null), 4000);
      return;
    }
    await addPresetShift({
      name: newPresetName.trim(),
      code: newPresetCode.trim(),
      notes: newPresetNotes.trim(),
    });
    setNewPresetName('');
    setNewPresetCode('');
    setNewPresetNotes('');
    setIsAddingPresetShift(false);
    setSessionsNotice('✅ تمت إضافة قالب الشفت المسبق بنجاح.');
    setTimeout(() => setSessionsNotice(null), 4000);
  };

  const handleEditPresetShiftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPresetId || !editPresetName.trim() || !editPresetCode.trim()) return;
    await updatePresetShift(editingPresetId, {
      name: editPresetName.trim(),
      code: editPresetCode.trim(),
      notes: editPresetNotes.trim(),
    });
    setEditingPresetId(null);
    setSessionsNotice('✅ تم تعديل بيانات الشفت المسبق بنجاح.');
    setTimeout(() => setSessionsNotice(null), 4000);
  };

  const handleApplyBulkPrices = async () => {
    const rawNum = parseFloat(customPercentInput);
    if (isNaN(rawNum) || rawNum <= 0) {
      alert('يرجى تحديد نسبة مئوية صحيحة أكبر من صفر');
      return;
    }
    if (!targetRetail && !targetWholesale && !targetCost) {
      alert('يرجى اختيار نوع سعر واحد على الأقل للتطبيق');
      return;
    }
    const actualPercent = priceDirection === 'increase' ? rawNum : -rawNum;
    const directionWord = priceDirection === 'increase' ? 'تصعيد ورفع' : 'تخفيض';
    const confirmed = confirm(`هل أنت متأكد من ${directionWord} أسعار المواد بنسبة ${rawNum}% لكافة مواد المخزن (${products.length} مادة)؟`);
    if (!confirmed) return;

    setIsApplyingBulkPrices(true);
    try {
      const res = await applyBulkPriceAdjustment(
        actualPercent,
        { retail: targetRetail, wholesale: targetWholesale, cost: targetCost },
        roundToHundreds
      );
      setBulkPriceSuccess(`تم بنجاح ${directionWord} أسعار ${res.updatedCount} مادة بنسبة ${rawNum}%!`);
      setTimeout(() => setBulkPriceSuccess(null), 5000);
    } catch (err: any) {
      alert('حدث خطأ أثناء تحديث الأسعار: ' + (err.message || err));
    } finally {
      setIsApplyingBulkPrices(false);
    }
  };

  // نافذة التأكيد قبل الحفظ: ثلاثة خيارات كلها غير معلَّمة افتراضياً، والضغط على الخيار يعلّمه
  const [pwConfirm, setPwConfirm] = useState<null | { signOutOthers: boolean; unlinkManagerTelegram: boolean; unlinkCustomerTelegram: boolean }>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);
    if (!oldPassword.trim()) {
      setPasswordFeedback({ type: 'error', message: 'يرجى إدخال كلمة المرور القديمة' });
      return;
    }
    if (!newPassword.trim() || newPassword.trim().length < 6) {
      setPasswordFeedback({ type: 'error', message: 'يجب ألا تقل كلمة المرور الجديدة عن 6 خانات' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'error', message: 'كلمة المرور الجديدة غير متطابقة مع التأكيد' });
      return;
    }
    if (!currentUser) return;
    setPwConfirm({ signOutOthers: false, unlinkManagerTelegram: false, unlinkCustomerTelegram: false });
  };

  const runChangePassword = async (opts: { signOutOthers: boolean; unlinkManagerTelegram: boolean; unlinkCustomerTelegram: boolean }) => {
    setPwConfirm(null);
    if (!currentUser) return;
    setIsChangingPassword(true);
    try {
      const res = await changeAccountPassword(currentUser.uid, oldPassword.trim(), newPassword.trim(), opts);
      if (res.success) {
        // تحديث التجزئة في الجلسة الحالية (كلمة المرور نفسها لا تُحفظ في أي مكان)
        try {
          const refreshed = getActiveLocalSession();
          if (currentUser && refreshed?.passwordHash) currentUser.passwordHash = refreshed.passwordHash;
        } catch {}
        setPasswordFeedback({ type: 'success', message: res.message || 'تم حفظ وتحديث كلمة المرور الجديدة بنجاح!' });
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setTimeout(() => setPasswordFeedback(null), 5000);
      } else {
        setPasswordFeedback({ type: 'error', message: res.error || 'فشل تحديث كلمة المرور' });
      }
    } catch (err: any) {
      setPasswordFeedback({ type: 'error', message: err.message || 'حدث خطأ أثناء تغيير كلمة المرور' });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const [isImagesBusy, setIsImagesBusy] = useState(false);
  const imagesBackupInputRef = useRef<HTMLInputElement>(null);
  const [isInvoiceArchiveOpen, setIsInvoiceArchiveOpen] = useState(false);

  const handleExportImagesOnly = async () => {
    setIsImagesBusy(true);
    setImportError(null);
    try {
      const images = await collectImageBackup(products);
      if (!images.header && images.products.length === 0) {
        setImportStatus(null);
        setImportError('لا توجد صور محلية على هذا الجهاز لحفظها.');
        setTimeout(() => setImportError(null), 5000);
        return;
      }
      const payload = { app: 'pos-store-system', exportType: 'images_only', exportedAt: new Date().toISOString(), localImages: images };
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `images-backup-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setImportStatus(`تم حفظ نسخة الصور (${images.products.length} صورة مادة${images.header ? ' + صورة رأس القائمة' : ''}).`);
      setTimeout(() => setImportStatus(null), 5000);
    } catch (err: any) {
      setImportError(err?.message || 'تعذر حفظ نسخة الصور');
    } finally {
      setIsImagesBusy(false);
    }
  };

  const handleImportImagesFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImagesBusy(true);
    setImportError(null);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (!parsed?.localImages) throw new Error('هذا الملف لا يحتوي على صور محفوظة.');
        const r = await restoreImageBackup(parsed.localImages, products);
        const h = await loadLocalHeaderImage();
        setModernHeaderImageUrl(h || ''); setSavedHeaderImage(h || '');
        setImportStatus(describeRestore(r));
        setTimeout(() => setImportStatus(null), 7000);
      } catch (err: any) {
        setImportStatus(null);
        setImportError(err?.message || 'تعذر قراءة ملف الصور');
        setTimeout(() => setImportError(null), 6000);
      } finally {
        setIsImagesBusy(false);
        if (imagesBackupInputRef.current) imagesBackupInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      const res = importDataJSON(content);
      if (res.success) {
        setImportError(null);
        let msg = 'تمت استعادة البيانات بنجاح!';
        // الصور المحفوظة داخل النسخة تُستعاد محليًا فقط ولا تُرفع للسحابة
        try {
          const parsed = JSON.parse(content);
          if (parsed?.localImages) {
            const r = await restoreImageBackup(parsed.localImages, Array.isArray(parsed.products) ? parsed.products : products);
            msg += ' ' + describeRestore(r);
            const h = await loadLocalHeaderImage();
            setModernHeaderImageUrl(h || ''); setSavedHeaderImage(h || '');
          }
        } catch {}
        setImportStatus(msg);
        setTimeout(() => setImportStatus(null), 6000);
      } else {
        setImportStatus(null);
        setImportError(res.error || 'فشلت استعادة البيانات من الملف');
        setTimeout(() => setImportError(null), 5000);
      }
    };
    readBackupFileText(file)
      .then((c) => (reader.onload as any)({ target: { result: c } }))
      .catch((err) => { setImportError(err?.message || 'تعذر قراءة الملف'); setTimeout(() => setImportError(null), 5000); });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleProductsOnlyFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImportingProductsOnly(true);
    setImportError(null);
    setImportStatus('جاري استيراد ورفع المواد للمخزن والسيرفر...');
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const res = await importProductsOnly(content, 'merge');
        if (res.success) {
          setImportError(null);
          setImportStatus(`✅ تمت استعادة وإدخال ${res.count} مادة بنجاح!`);
          setTimeout(() => setImportStatus(null), 5000);
        } else {
          setImportStatus(null);
          setImportError(res.error || 'فشلت استعادة نسخة المواد');
          setTimeout(() => setImportError(null), 5000);
        }
      } catch (err: any) {
        setImportStatus(null);
        setImportError(err.message || 'حدث خطأ أثناء قراءة ملف المواد');
      } finally {
        setIsImportingProductsOnly(false);
        if (productsOnlyFileInputRef.current) productsOnlyFileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6 w-full">
      {/* بطاقة الحساب السحابي */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 text-white rounded-xl border border-slate-800 p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-white">الربط السحابي والمزامنة</h3>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                  متصل وقيد المزامنة
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {currentUser ? (
                  <>الحساب: <strong className="text-white">{currentUser.displayName || currentUser.email}</strong> · مزامنة كاملة لجميع الأجهزة</>
                ) : (
                  'أنت تعمل حالياً في وضع الضيف المحلي دون تسجيل حساب'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentUser && (
              <button
                type="button"
                onClick={logout}
                className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
                <span>تسجيل الخروج</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* شريط التبويبات: أقسام مترابطة وواضحة */}
      <div className="flex items-center gap-1.5 p-1.5 bg-slate-200/80 dark:bg-[#070e1b] rounded-2xl overflow-x-auto border border-slate-300/60 dark:border-slate-800 shadow-2xs" data-testid="settings-tabs">
        {([
          ['all', '📋', 'عرض الكل', true],
          ['store', '🏪', 'المتجر والعملة', true],
          ['interface', '🧭', 'الواجهة والخانات', true],
          ['sales', '🛒', 'البيع ونقطة البيع', true],
          ['invoice', '🧾', 'القوائم والطباعة', true],
          ['products', '📦', 'المواد والأسعار', true],
          ['customer-qr', '📱', 'قارئ الأسعار والباركود', true],
          ['sessions', '👥', 'الموظفون والصلاحيات', true],
          ['branches', '🏬', 'الفروع والمخازن', sessionRole === 'admin'],
          ['security', '🔒', 'الأمان والنسخ الاحتياطي', true],
          ['telegram', '✈️', 'بوت التليجرام', featureOn('enableTelegram')],
          ['updates', '🔄', 'التحديثات', true],
        ] as [string, string, string, boolean][]).filter((t) => t[3]).map(([id, ic, label]) => (
          <button
            key={id}
            type="button"
            data-testid={id === 'updates' ? 'tab-updates' : `settings-tab-${id}`}
            onClick={() => setActiveSettingsTab(id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeSettingsTab === id
                ? 'bg-slate-900 text-white shadow-xs dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>{ic}</span>
            <span>{label}</span>
            {id === 'updates' && updUnseen && <span className="w-2 h-2 rounded-full bg-rose-500" data-testid="updates-dot" />}
          </button>
        ))}
      </div>

      {(activeSettingsTab === 'updates' || activeSettingsTab === 'all') && <UpdatesPanel />}

      {featureOn('enableTelegram') && (activeSettingsTab === 'telegram' || activeSettingsTab === 'all') && <TelegramSettingsCard />}

      {/* قسم قارئ أسعار الزبائن QR أونلاين وأوفلاين */}
      {featureOn('enableCustomerPriceChecker') && (activeSettingsTab === 'customer-qr' || activeSettingsTab === 'all') && (
        <div className="bg-[#0b1728] border border-slate-800 rounded-2xl p-5 shadow-xl space-y-5 mb-6" dir="rtl">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <span className="p-1.5 bg-amber-500/10 text-amber-400 rounded-lg text-sm">📱</span>
              <span>رابط ورمز QR قارئ الأسعار المشفر للزبائن (أونلاين وأوفلاين)</span>
            </h3>
          </div>

          <CheckerPlusSettings />

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="text-xs font-bold text-slate-200">وحدة السعر التي تظهر في قائمة القارئ لكل مستوى</div>
            <div className="text-[11px] text-slate-400">عند الضغط على المادة يظهر للزبون سعر القطعة والدرزن والكرتون معاً. إن لم تكن للمادة الوحدة المختارة يظهر سعر القطعة.</div>
            {([['retail', 'المفرد'], ['wholesale', 'الجملة'], ['superWholesale', 'جملة الجملة'], ['special', 'الخاص']] as const).map(([lv, label]) => (
              <div key={lv} className="flex flex-wrap items-center gap-2">
                <span className="w-24 text-xs text-slate-300">{label}</span>
                {([['piece', 'قطعة'], ['dozen', 'درزن'], ['carton', 'كرتون']] as const).map(([u, ul]) => (
                  <button key={u} type="button" onClick={() => updateSettings({ checkerListUnits: { ...(settings.checkerListUnits || {}), [lv]: u } })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${((settings.checkerListUnits || {})[lv] || 'piece') === u ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{ul}</button>
                ))}
              </div>
            ))}
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="text-xs font-bold text-slate-200">إظهار الكمية المتوفرة للزبون</div>
            <div className="flex flex-wrap gap-2">
              {([['none', 'إخفاء الكمية'], ['count', 'إظهار العدد'], ['colors', 'إظهار بالألوان']] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => updateSettings({ checkerStockMode: val })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    stockMode === val ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {stockMode === 'colors' && (
              <div className="space-y-2 text-xs text-slate-300">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-slate-400" />
                  <span>رمادي (غير متوفر): عند الصفر دائماً</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-rose-500" />
                  <span>أحمر: من 1 إلى</span>
                  <input
                    type="number" min={1} value={redMax}
                    onChange={(e) => {
                      const v = Math.max(1, Math.floor(Number(e.target.value) || 1));
                      updateSettings({ checkerRedMax: v, ...(yellowMax <= v ? { checkerYellowMax: v + 1 } : {}) });
                    }}
                    className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-center text-white font-bold"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-amber-400" />
                  <span>أصفر: من {redMax + 1} إلى</span>
                  <input
                    type="number" min={redMax + 1} value={yellowMax}
                    onChange={(e) => {
                      const v = Math.max(redMax + 1, Math.floor(Number(e.target.value) || redMax + 1));
                      updateSettings({ checkerYellowMax: v });
                    }}
                    className="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-center text-white font-bold"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-emerald-500" />
                  <span>أخضر: من {yellowMax + 1} فأكثر</span>
                </div>
              </div>
            )}
            <div className="text-[11px] text-slate-500">الكمية تُحسب بالقطعة، وتنطبق على كل روابط الزبائن.</div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
            <div className="flex flex-col items-center justify-center p-4 bg-slate-900/80 rounded-2xl border border-slate-800 space-y-3">
              <div className="p-3 bg-white rounded-2xl shadow-xl flex items-center justify-center">
                <img
                  src={qrCodeDataUrl || 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}
                  alt="Customer Price Checker QR"
                  className="w-48 h-48 object-contain"
                />
              </div>
              <button
                type="button"
                onClick={handleDownloadQrPng}
                className="w-full py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl border border-slate-700 flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Download size={14} className="text-amber-400" />
                <span>تنزيل الرمز كصورة (PNG)</span>
              </button>
            </div>

            <div className="md:col-span-2 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  رابط الزبائن المباشر المشفر
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={customerPriceCheckerUrl}
                    className="flex-1 bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-xl px-3.5 py-2.5 focus:outline-none select-all font-mono text-left"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={copyToClipboard}
                    className="px-4 py-2.5 rounded-xl font-bold text-xs bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md flex items-center gap-2 cursor-pointer"
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    <span>{copied ? 'تم النسخ!' : 'نسخ الرابط'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-200">روابط الأسعار الأخرى (الرابط الأعلى هو رابط المفرد)</div>
              <button type="button" onClick={async () => {
                if (!window.confirm('سيتم إنشاء روابط جديدة للجملة وجملة الجملة والخاص، وتتوقف الروابط القديمة عن العمل عند كل من حصل عليها. بعدها أعد إرسال الروابط الجديدة لمن تريد. هل تريد المتابعة؟')) return;
                const m = await fetchLevelMacs(String(realStoreId), true);
                if (m) { setLevelMacs(m as any); window.alert('تم تغيير الروابط. الروابط القديمة لم تعد تعمل.'); }
                else window.alert('تعذر تغيير الروابط الآن. تأكد من الاتصال وحاول مرة أخرى.');
              }} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer whitespace-nowrap">
                تغيير الروابط
              </button>
            </div>
            {extraLinks.map(({ level, enabled, url }) => (
              <div key={level} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-300 w-24 shrink-0">رابط {CHECKER_LEVEL_LABELS[level]}</span>
                  {enabled ? (
                    <>
                      <input type="text" readOnly value={url} dir="ltr" className="flex-1 min-w-0 bg-slate-900 border border-slate-800 text-slate-200 text-[11px] rounded-lg px-2.5 py-2 font-mono text-left select-all" />
                      <button type="button" onClick={() => copyLevelLink(level, url)} className="px-3 py-2 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer whitespace-nowrap">
                        {copiedLevel === level ? 'تم النسخ!' : 'نسخ'}
                      </button>
                      <button type="button" onClick={() => downloadLevelQr(level, url)} className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer whitespace-nowrap">
                        QR
                      </button>
                    </>
                  ) : (
                    <span className="flex-1 text-xs font-bold text-slate-400 bg-slate-900 border border-dashed border-slate-700 rounded-lg px-3 py-2">
                      غير مفعّل {!settings.enableWholesale ? '(فعّل «تفعيل بيع الجملة» من قسم «خيارات الأسعار» أدناه)' : !priceTypeOn(level) ? '(هذا المستوى غير متاح لحسابك، تواصل مع الدعم)' : '(فعّله من قسم «خيارات الأسعار» أدناه)'}
                    </span>
                  )}
                </div>
                {enabled && (
                  <div className="flex items-center gap-2 pr-[104px] text-[11px] text-slate-400">
                    <span>إذا لم يكن للمادة سعر {CHECKER_LEVEL_LABELS[level]} اعرض (في الرابط وفي نقطة البيع):</span>
                    <select
                      value={level === 'wholesale' ? fallbackWholesale : level === 'superWholesale' ? fallbackSuper : fallbackSpecial}
                      onChange={(e) => updateSettings(level === 'wholesale' ? { checkerFallbackWholesale: e.target.value as any } : level === 'superWholesale' ? { checkerFallbackSuper: e.target.value as any } : { checkerFallbackSpecial: e.target.value as any })}
                      className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-white font-bold"
                    >
                      {level === 'superWholesale' && <option value="wholesale">سعر الجملة</option>}
                      {level === 'special' && <option value="wholesale">سعر الجملة</option>}
                      <option value="retail">سعر المفرد</option>
                      <option value="none">لا شيء (السعر غير متاح)</option>
                    </select>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* قارئ الباركود الأوفلاين (الشبكة المحلية) — في نفس قسم قارئ الأسعار */}
      {sec('customer-qr') && (
        <div className="bg-white dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4" data-testid="lan-in-qr">
          <LanScannerCard />
        </div>
      )}

      {/* بيانات المحل والقوائم والطباعة والترويسة */}
      {sec('store', 'interface', 'sales', 'invoice') && (
      <div className="bg-white dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden transition-colors">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center font-bold">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{({ store: 'المتجر والعملة', interface: 'الواجهة والخانات والمظهر', sales: 'البيع ونقطة البيع', invoice: 'القوائم والطباعة' } as Record<string, string>)[activeSettingsTab] || 'بيانات المحل والقوائم والطباعة'}</h2>
            </div>
          </div>
        </div>


        <form onSubmit={handleSaveSettings} className="p-6 space-y-5">
          {sec('interface') && (<>
          <NavLayoutSettings />
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-3">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">ثيم ومظهر برنامج المفكر المحاسبي</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => { setTheme('dark'); updateSettings({ theme: 'dark' }); }}
                className={`p-3 rounded-xl border-2 text-right transition cursor-pointer flex items-center justify-between ${
                  theme === 'dark' ? 'border-amber-500 bg-[#0b1728] text-white' : 'border-slate-300 dark:border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30"><Moon className="w-4 h-4" /></div>
                  <span className="text-xs font-bold">الثيم الداكن (ليلي فاخر)</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => { setTheme('light'); updateSettings({ theme: 'light' }); }}
                className={`p-3 rounded-xl border-2 text-right transition cursor-pointer flex items-center justify-between ${
                  theme === 'light' ? 'border-amber-500 bg-white text-slate-900' : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-600 flex items-center justify-center border border-sky-500/30"><Sun className="w-4 h-4 text-amber-500" /></div>
                  <span className="text-xs font-bold">الثيم الفاتح (نهاري مشرق)</span>
                </div>
              </button>
            </div>
          </div>

          <UiModeSelector />
          <AutoContrastToggle />
          <EnterNavToggle />
          <PremiumButtonsToggle />
          <ThemeCustomizer />
          <ViewOptionsSetting />
          <UiScaleSetting />
          <ExpensesSettingsCard />
          </>)}
          {sec('sales') && (<>
          <DefaultCartonSetting />
          <QuickCreditSetting />
          <BarcodeSetting />
          <CatalogPriceSetting />
          <ReturnModeSetting />
          </>)}
          {sec('store') && (<>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">اسم المحل أو المعرض / الشركة *</label>
              <input type="text" required value={storeName} onChange={(e) => setStoreName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white font-bold" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">اسم صاحب المحل / الإدارة</label>
              <input type="text" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white font-medium" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">رقم الهاتف</label>
              <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">العنوان والموقع التجاري</label>
              <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">العملة المعتمدة</label>
              <div className="flex gap-2">
                <input type="text" value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-24 px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white font-bold text-center" />
                <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="flex-1 text-xs bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2 text-slate-700 dark:text-slate-300 font-bold">
                  {COMMON_CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </div>
            </div>
            </div>
          </>)}
          {sec('invoice') && (<>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">نمط ومقاس الورق الافتراضي</label>
              <select value={printFormat} onChange={(e) => setPrintFormat(e.target.value as any)} className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white font-bold">
                <option value="thermal58">وصل كاشير حراري صغير (58mm)</option>
                <option value="thermal80">وصل كاشير حراري قياسي (80mm)</option>
                <option value="a5">نصف ورقة عادية (A5)</option>
                <option value="a4">فاتورة قياس A4 رسمية كاملة</option>
              </select>
            </div>
          </div>

          {/* خيار الطباعة الصامتة الفورية وزر تحديد الطابعة */}
          <div className="bg-slate-50 dark:bg-[#070e1b] border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 flex items-center justify-center">
                  <Printer className="w-4 h-4" />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    الطباعة الفورية الصامتة للكاشير (Direct POS Printing)
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    إرسال أمر الطباعة مباشرة لطابعة الكاشير وتجاوز نافذة الحوار عند حفظ الفاتورة
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={directPrintEnabled}
                  onChange={(e) => setDirectPrintEnabled(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1 flex items-center justify-between">
                <span>تحديد طابعة الفواتير المباشرة:</span>
                {isLoadingPrinters && (
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1 font-normal">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    جاري فحص الطابعات...
                  </span>
                )}
              </label>
              <select
                value={selectedPrinterName}
                onChange={(e) => setSelectedPrinterName(e.target.value)}
                className="w-full text-xs bg-white dark:bg-[#0b1728] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg px-3 py-2 font-bold focus:outline-none"
              >
                <option value="">-- استخدام الطابعة الافتراضية للنظام (Default Printer) --</option>
                {availablePrinters.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name} {p.isDefault ? '(الافتراضية الحالية)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* ترويسة القائمة الملونة والكلاسيكية وشبكات التواصل والمعاينة */}
          <div className="bg-gradient-to-br from-indigo-50/60 dark:from-slate-900/60 via-white dark:via-[#070e1b] to-slate-50 dark:to-slate-900 border-2 border-indigo-200/80 dark:border-indigo-500/30 rounded-2xl p-5 space-y-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-xs">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">تصميم وشكل ترويسة القائمة المطبوعة</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">اختر بين التصميم العصري الملون أو التصميم الكلاسيكي المعتاد</p>
                </div>
              </div>

              <div className="inline-flex p-1 bg-slate-200/80 dark:bg-slate-800 rounded-xl border border-slate-300/80 dark:border-slate-700 text-xs font-bold">
                {featureOn('enableModernDesign') && (
                <button
                  type="button"
                  onClick={() => setInvoiceTemplate('modern')}
                  className={`px-4 py-2 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                    invoiceTemplate === 'modern'
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>التصميم العصري الملون</span>
                </button>
                )}
                <button
                  type="button"
                  onClick={() => setInvoiceTemplate('classic')}
                  className={`px-4 py-2 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                    invoiceTemplate === 'classic'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>التصميم الكلاسيكي</span>
                </button>
              </div>
              <label data-testid="settings-tpl-cashier" className="mt-3 flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={thermalCashier} onChange={(e) => setThermalCashier(e.target.checked)} className="mt-0.5 w-4 h-4 rounded" />
                <span className="text-xs text-slate-700 dark:text-slate-300">
                  <b className="font-black">ورقة الكاشير للطابعة الحرارية</b> — شريط أسود باسم المحل، صفوف معلومات بإطار، وباركود برقم القائمة لتسهيل الاسترجاع. تخص الورق الحراري فقط؛ طباعة A4 وA5 تبقى كما هي.
                </span>
              </label>
              {thermalCashier && (
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300" data-testid="settings-cashier-header">
                  <span className="font-bold">رأس القائمة في ورقة الكاشير (58 و80):</span>
                  <select value={cashierHeaderStyle} onChange={(e) => setCashierHeaderStyle(e.target.value as any)} className="border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1 bg-white dark:bg-[#0b1728] text-slate-800 dark:text-slate-200">
                    <option value="cashier">رأس الكاشير (الشريط الأسود)</option>
                    <option value="classic">الكلاسيكي</option>
                    <option value="modern">العصري الملون</option>
                  </select>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-teal-200 dark:border-slate-700 space-y-3" data-testid="invoice-designer">
              <div>
                <div className="text-sm font-black text-teal-800 dark:text-teal-300">🎨 مصمم القائمة المطبوعة</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">غيّر كل النصوص والعناوين وأظهر/أخفِ الأقسام ورتّبها. تُطبَّق على القوائم المطبوعة (A4 / A5 / الحرارية) بعد «حفظ الإعدادات».</p>
              </div>
              {(() => {
                const fld = 'w-full px-2 py-1.5 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1728] text-slate-900 dark:text-white rounded-lg';
                const T = (label: string, value: string, on: (v: string) => void, ph?: string) => (
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">{label}<input value={value} onChange={(e) => on(e.target.value)} placeholder={ph} className={fld + ' mt-0.5'} /></label>);
                const K = (label: string, key: string) => (
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"><input type="checkbox" checked={invDesign[key] !== false} onChange={(e) => setDz({ [key]: e.target.checked })} className="w-4 h-4 rounded text-emerald-600" />{label}</label>);
                const ord: ('info' | 'table')[] = invDesign.order && invDesign.order.length === 2 ? invDesign.order : ['info', 'table'];
                const nm = { info: 'شريط معلومات القائمة (الرقم والتاريخ والزبون)', table: 'جدول المواد' } as const;
                return (
                  <>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {T('الختم الأيمن (مثل: جملة)', headerRightSealText, setHeaderRightSealText)}
                      {T('الختم الأيسر (مثل: مفرد)', headerLeftSealText, setHeaderLeftSealText)}
                      {T('عبارة التوصيل (فارغة = تُخفى)', modernDeliveryNote, setModernDeliveryNote, 'تتوفر خدمة التوصيل إلى كافة المحافظات')}
                      {T('شارة أعلى الاسم (مثل: قرطاسية)', modernBadgeText, setModernBadgeText)}
                      {T('شارة جملة في الترويسة العصرية', modernBadgeLeftText, setModernBadgeLeftText)}
                      {T('شارة مفرد في الترويسة العصرية', modernBadgeRightText, setModernBadgeRightText)}
                      <div className="sm:col-span-2">{T('نص الأنشطة في الترويسة العصرية', modernActivitiesText, setModernActivitiesText)}</div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-1.5">
                      {K('إظهار أختام/شارات جملة ومفرد', 'showSeals')}{K('إظهار شريط معلومات القائمة', 'showInfoBar')}
                      {K('إظهار بصمة التحقق', 'showSealCode')}{K('إظهار خانة التواقيع أسفل القائمة', 'showSignatures')}
                    </div>
                    <div className="grid sm:grid-cols-4 gap-2">
                      {T('عنوان «رقم القائمة»', invDesign.labels?.number || '', (v) => setDzIn('labels', 'number', v), 'رقم القائمة')}
                      {T('عنوان «التاريخ»', invDesign.labels?.date || '', (v) => setDzIn('labels', 'date', v), 'التاريخ')}
                      {T('عنوان «السيد»', invDesign.labels?.customer || '', (v) => setDzIn('labels', 'customer', v), 'السيد')}
                      {T('عنوان «المندوب»', invDesign.labels?.rep || '', (v) => setDzIn('labels', 'rep', v), 'المندوب')}
                      {T('عنوان «الملاحظات»', invDesign.labels?.notes || '', (v) => setDzIn('labels', 'notes', v), 'الملاحظات')}
                      {T('عنوان «بصمة التحقق»', invDesign.labels?.sealCode || '', (v) => setDzIn('labels', 'sealCode', v), 'بصمة التحقق')}
                      {T('توقيع المستلم', invDesign.signReceiver || '', (v) => setDz({ signReceiver: v }), 'توقيع المستلم')}
                      {T('توقيع البائع', invDesign.signSeller || '', (v) => setDz({ signSeller: v }), 'توقيع البائع')}
                    </div>
                    <div className="text-[11px] font-black text-slate-600 dark:text-slate-300">عناوين أعمدة الجدول (اتركها فارغة للافتراضي)</div>
                    <div className="grid sm:grid-cols-4 gap-2">
                      {([['name', 'اسم المادة'], ['notes', 'الملاحظات'], ['qty', 'العدد'], ['price', 'السعر'], ['discount', 'الخصم'], ['gift', 'هدية'], ['amount', 'المبلغ']] as [string, string][]).map(([f, ph]) => (
                        <React.Fragment key={f}>{T(ph, invDesign.cols?.[f] || '', (v) => setDzIn('cols', f, v), ph)}</React.Fragment>))}
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] font-black text-slate-600 dark:text-slate-300">ترتيب الأقسام (استعمل الأسهم للتحريك)</div>
                      {ord.map((id, i) => (
                        <div key={id} className="flex items-center gap-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold">
                          <span className="flex-1">{i + 1}. {nm[id]}</span>
                          <button type="button" disabled={i === 0} onClick={() => setDz({ order: [ord[1], ord[0]] })} className="px-2 py-0.5 rounded border disabled:opacity-30">▲</button>
                          <button type="button" disabled={i === 1} onClick={() => setDz({ order: [ord[1], ord[0]] })} className="px-2 py-0.5 rounded border disabled:opacity-30">▼</button>
                        </div>))}
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"><input type="checkbox" checked={!!invDesign.swapBottom} onChange={(e) => setDz({ swapBottom: e.target.checked })} className="w-4 h-4 rounded text-emerald-600" />عكس مكان «الملاحظات» و«المجاميع» أسفل القائمة</label>
                    </div>
                    <button type="button" onClick={() => setInvDesign({})} className="text-[11px] font-bold text-rose-600 underline">إعادة التصميم إلى الافتراضي (النصوص والإظهار والترتيب)</button>
                  </>
                );
              })()}
            </div>

            <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-indigo-200 dark:border-slate-700 space-y-3">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">رأس القائمة (الجزء العلوي)</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setModernHeaderMode('custom')}
                  className={`p-3 rounded-xl border text-xs font-bold text-right transition ${modernHeaderMode === 'custom' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'}`}
                >
                  رأس مخصص (ألوان ونصوص ومعلومات التواصل)
                </button>
                <button
                  type="button"
                  onClick={() => setModernHeaderMode('image')}
                  className={`p-3 rounded-xl border text-xs font-bold text-right transition ${modernHeaderMode === 'image' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'}`}
                >
                  صورة جاهزة مصممة (تحل محل الرأس بالكامل)
                </button>
              </div>
              {modernHeaderMode === 'image' && (
                <div className="space-y-2">
                  <input
                    ref={headerImageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleHeaderImageUpload(e.target.files?.[0])}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => headerImageInputRef.current?.click()}
                      className="px-3 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
                    >
                      {modernHeaderImageUrl ? 'تغيير الصورة' : 'رفع صورة الرأس'}
                    </button>
                    {modernHeaderImageUrl && (
                      <button
                        type="button"
                        onClick={() => { setModernHeaderImageUrl(''); setModernHeaderMode('custom'); }}
                        className="px-3 py-2 rounded-lg text-xs font-bold border border-rose-200 text-rose-600 hover:bg-rose-50"
                      >
                        حذف الصورة والعودة للرأس المخصص
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    أثناء تفعيل الصورة لا تؤثر إعدادات الألوان والنصوص والتواصل أدناه على القائمة (تبقى محفوظة للعودة إليها). ارفع صورة جاهزة بعرض الفاتورة (يفضّل عرض 1200 بكسل فأكثر وطول قصير نسبيًا). تظهر بدل الألوان والعنوان والتوصيل والواتساب والإنستغرام. تُحفظ على هذا الجهاز فقط ولا تُرفع للسحابة (لا تظهر على الأجهزة الأخرى، فارفعها على كل جهاز تطبع منه). الأفضل خلفية بيضاء وألوان واضحة للطباعة الحرارية.
                  </p>
                  {headerImageError && <div className="text-[11px] font-semibold text-red-600">{headerImageError}</div>}
                  {modernHeaderMode === 'image' && !modernHeaderImageUrl && (
                    <div className="text-[11px] font-semibold text-amber-600">لا توجد صورة محفوظة على هذا الجهاز، لذلك سيُستخدم الرأس المخصص إلى حين رفعها.</div>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-indigo-100 dark:border-slate-800 pt-5 space-y-5">
              {/* شارة المحل */}
              <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  الكلمة في الدائرة البيضوية البيضاء فوق اسم المحل
                </label>
                <input
                  type="text"
                  value={modernBadgeText}
                  onChange={(e) => setModernBadgeText(e.target.value)}
                  placeholder="مثال: قرطاسية، سوبرماركت، أسواق..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1728] text-slate-900 dark:text-white rounded-lg font-bold"
                />
              </div>

              {/* اختيار الخط العربي لاسم المحل */}
              <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  الخط العربي المعتمد لكتابة اسم المحل في الفاتورة
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'Aref Ruqaa', name: 'خط الرقعة الأصيل' },
                    { id: 'Amiri', name: 'الخط الأميري الملكي' },
                    { id: 'Reem Kufi', name: 'خط ريم الكوفي' },
                    { id: 'Cairo', name: 'خط القاهرة العصري' },
                    { id: 'Tajawal', name: 'خط تجوال الحديث' },
                    { id: 'Changa', name: 'خط الشانغا العريض' }
                  ].map((font) => (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => setModernFontFamily(font.id)}
                      className={`p-2.5 rounded-xl border text-right transition cursor-pointer flex flex-col justify-between ${
                        modernFontFamily === font.id
                          ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">{font.name}</span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white mt-1 truncate" style={{ fontFamily: font.id }}>
                        {storeName || 'المحل التجاري'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* ألوان الشريط المزدوج */}
              <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  ألوان الشريط العلوي المزدوج (الجهة اليمنى والجهة اليسرى)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex items-center gap-3 p-2.5 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-700">
                    <input
                      type="color"
                      value={modernRightColor}
                      onChange={(e) => setModernRightColor(e.target.value)}
                      className="w-10 h-10 rounded-lg cursor-pointer border border-slate-300"
                    />
                    <div className="flex-1">
                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">لون جهة الاسم والرمز (الشريط الأيمن)</div>
                      <input
                        type="text"
                        value={modernRightColor}
                        onChange={(e) => setModernRightColor(e.target.value)}
                        className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0b1728] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 mt-0.5 w-24"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-2.5 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-700">
                    <input
                      type="color"
                      value={modernLeftColor}
                      onChange={(e) => setModernLeftColor(e.target.value)}
                      className="w-10 h-10 rounded-lg cursor-pointer border border-slate-300"
                    />
                    <div className="flex-1">
                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">لون جهة الأنشطة والمواد (الشريط الأيسر)</div>
                      <input
                        type="text"
                        value={modernLeftColor}
                        onChange={(e) => setModernLeftColor(e.target.value)}
                        className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0b1728] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 mt-0.5 w-24"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* صورة وأيقونة الوسط */}
              <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">الصورة أو الأيقونة في وسط الترويسة</label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setModernCenterIconType('preset')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        modernCenterIconType === 'preset' ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      أيقونات جاهزة
                    </button>
                    <button
                      type="button"
                      onClick={() => setModernCenterIconType('custom')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        modernCenterIconType === 'custom' ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      رفع صورة خاصة
                    </button>
                  </div>
                </div>

                {modernCenterIconType === 'preset' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                    {[
                      { id: 'stationery', name: 'أدوات وقرطاسية' },
                      { id: 'market', name: 'سوبرماركت ومواد' },
                      { id: 'hardware', name: 'معدات وإنشائية' },
                      { id: 'gifts', name: 'هدايا وتزيين' },
                      { id: 'clothes', name: 'ملابس وأزياء' },
                      { id: 'general', name: 'تجارة عامة' },
                    ].map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setModernCenterIconPreset(preset.id)}
                        className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                          modernCenterIconPreset === preset.id ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 font-bold' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span className="text-xs text-slate-800 dark:text-slate-200">{preset.name}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-4 p-3 bg-slate-50 dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-700">
                    <input ref={centerIconFileInputRef} type="file" accept="image/*" onChange={handleCenterIconFileUpload} className="hidden" />
                    <button
                      type="button"
                      onClick={() => centerIconFileInputRef.current?.click()}
                      className="px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>رفع صورة الوسط من الجهاز</span>
                    </button>
                  </div>
                )}
              </div>

              {/* صورة الباركود من الجهاز */}
              <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <QrCodeIcon className="w-4 h-4 text-indigo-600" />
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-200">الباركود وصورته في وسط الفاتورة</label>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={modernShowBarcode}
                      onChange={(e) => setModernShowBarcode(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    <span>إظهار الباركود</span>
                  </label>
                </div>

                {modernShowBarcode && (
                  <div className="flex items-center gap-4 p-3 bg-slate-50 dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-700">
                    <input ref={barcodeFileInputRef} type="file" accept="image/*" onChange={handleBarcodeFileUpload} className="hidden" />
                    <button
                      type="button"
                      onClick={() => barcodeFileInputRef.current?.click()}
                      className="px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>رفع صورة الباركود من الجهاز</span>
                    </button>
                    {modernBarcodeImageUrl && (
                      <button
                        type="button"
                        onClick={() => setModernBarcodeImageUrl('')}
                        className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer"
                      >
                        إلغاء الصورة (استخدام QR تلقائي)
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* شبكات التواصل الاجتماعي الأربعة كاملة */}
              <div className="bg-white dark:bg-[#070e1b] p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  معرفات وأرقام شبكات التواصل الاجتماعي في الفاتورة
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* تليغرام */}
                  <div className={`p-3 rounded-xl border transition ${modernShowTelegram ? 'bg-sky-50/50 dark:bg-sky-950/20 border-sky-300 dark:border-sky-700' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-60'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-sky-500 text-white flex items-center justify-center"><Send className="w-3 h-3" /></div>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">تليغرام (Telegram)</span>
                      </div>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-sky-800 dark:text-sky-300">
                        <input type="checkbox" checked={modernShowTelegram} onChange={(e) => setModernShowTelegram(e.target.checked)} className="rounded text-sky-600" />
                        <span>إظهار</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      disabled={!modernShowTelegram}
                      value={modernTelegramHandle}
                      onChange={(e) => setModernTelegramHandle(e.target.value)}
                      placeholder="@username"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1728] text-slate-900 dark:text-white rounded-lg font-mono"
                    />
                  </div>

                  {/* فيسبوك */}
                  <div className={`p-3 rounded-xl border transition ${modernShowFacebook ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-300 dark:border-blue-700' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-60'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs">f</div>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">فيسبوك (Facebook)</span>
                      </div>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-blue-800 dark:text-blue-300">
                        <input type="checkbox" checked={modernShowFacebook} onChange={(e) => setModernShowFacebook(e.target.checked)} className="rounded text-blue-600" />
                        <span>إظهار</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      disabled={!modernShowFacebook}
                      value={modernFacebookName}
                      onChange={(e) => setModernFacebookName(e.target.value)}
                      placeholder="اسم الصفحة"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1728] text-slate-900 dark:text-white rounded-lg font-bold"
                    />
                  </div>

                  {/* واتساب */}
                  <div className={`p-3 rounded-xl border transition ${modernShowWhatsapp ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-700' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-60'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center"><Phone className="w-3 h-3" /></div>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">واتساب (WhatsApp)</span>
                      </div>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        <input type="checkbox" checked={modernShowWhatsapp} onChange={(e) => setModernShowWhatsapp(e.target.checked)} className="rounded text-emerald-600" />
                        <span>إظهار</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      disabled={!modernShowWhatsapp}
                      value={modernWhatsappNumber}
                      onChange={(e) => setModernWhatsappNumber(e.target.value)}
                      placeholder="رقم الهاتف"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1728] text-slate-900 dark:text-white rounded-lg font-mono"
                    />
                  </div>

                  {/* انستغرام */}
                  <div className={`p-3 rounded-xl border transition ${modernShowInstagram ? 'bg-pink-50/50 dark:bg-pink-950/20 border-pink-300 dark:border-pink-700' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-60'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 text-white flex items-center justify-center"><Instagram className="w-3 h-3" /></div>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">انستغرام (Instagram)</span>
                      </div>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-pink-800 dark:text-pink-300">
                        <input type="checkbox" checked={modernShowInstagram} onChange={(e) => setModernShowInstagram(e.target.checked)} className="rounded text-pink-600" />
                        <span>إظهار</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      disabled={!modernShowInstagram}
                      value={modernInstagramHandle}
                      onChange={(e) => setModernInstagramHandle(e.target.value)}
                      placeholder="@handle"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1728] text-slate-900 dark:text-white rounded-lg font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* نافذة المعاينة الحية المباشرة لرأس القائمة */}
              <div className="bg-slate-900 text-white p-4 rounded-2xl space-y-3 shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-black text-emerald-300">معاينة حية ومباشرة لشكل ترويسة الفاتورة</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setModernEditLayout(v => !v)} className={`text-[11px] font-black px-3 py-1 rounded-lg ${modernEditLayout ? 'bg-violet-600 text-white' : 'bg-slate-700 text-slate-100'}`}>
                      {modernEditLayout ? '✓ إنهاء التحريك' : '✋ تحريك العناصر بالسحب'}
                    </button>
                    {Object.keys(modernLayout).length > 0 && (
                      <button type="button" onClick={() => setModernLayout({})} className="text-[11px] font-black px-3 py-1 rounded-lg bg-slate-700 text-slate-100">↺ إعادة الوضع الأصلي</button>
                    )}
                  </div>
                </div>

                <div className="bg-white text-slate-900 rounded-xl p-3 overflow-hidden shadow-inner border border-slate-700">
                  <ModernInvoiceHeader
                    settings={{
                      ...settings,
                      storeName: storeName || 'المتجر',
                      phone: phone || '',
                      address: address || '',
                      modernHeader: {
                        badgeText: modernBadgeText,
                        fontFamily: modernFontFamily,
                        rightBannerColor: modernRightColor,
                        leftBannerColor: modernLeftColor,
                        activitiesText: modernActivitiesText,
                        badgeLeftText: modernBadgeLeftText,
                        badgeRightText: modernBadgeRightText,
                        centerIconType: modernCenterIconType,
                        centerIconPreset: modernCenterIconPreset,
                        centerIconCustomUrl: modernCenterIconCustomUrl,
                        barcodeImageUrl: modernBarcodeImageUrl,
                        showBarcode: modernShowBarcode,
                        showTelegram: modernShowTelegram,
                        telegramHandle: modernTelegramHandle,
                        showFacebook: modernShowFacebook,
                        facebookName: modernFacebookName,
                        showWhatsapp: modernShowWhatsapp,
                        whatsappNumber: modernWhatsappNumber,
                        showInstagram: modernShowInstagram,
                        instagramHandle: modernInstagramHandle,
                        deliveryNote: modernDeliveryNote,
                        headerMode: modernHeaderMode,
                        layout: modernLayout,
                      }
                    }}
                    editable={modernEditLayout}
                    onLayoutChange={(id, p) => setModernLayout(prev => ({ ...prev, [id]: p }))}
                    invoiceNumber="1042"
                    isThermal={false}
                    previewImage={modernHeaderImageUrl}
                  />
                </div>
              </div>
            </div>
          </div>

          </>)}
          {sec('sales') && (
          <div className="bg-slate-50 dark:bg-[#070e1b] border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-2">
            <h4 className="text-xs font-black text-slate-900 dark:text-white mb-1">خيارات الأسعار والقوائم والبيع السريع</h4>
            {(priceTypeOn('wholesale') || priceTypeOn('special')) && (
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">تفعيل بيع الجملة</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">نفس زر «سعر بيع الجملة» في الشريط العلوي؛ تغييره هنا أو هناك سيّان</span>
              </div>
              <input
                type="checkbox"
                checked={enableWholesale}
                onChange={(e) => setEnableWholesale(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            )}
            {priceTypeOn('superWholesale') && (
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">إظهار سعر «جملة الجملة»</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">عند الإلغاء يختفي هذا السعر من المخزن ونقطة البيع</span>
              </div>
              <input
                type="checkbox"
                checked={showSuperWholesale}
                onChange={(e) => setShowSuperWholesale(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            )}
            {priceTypeOn('special') && (
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">إظهار «السعر الخاص»</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">عند الإلغاء يختفي هذا السعر من المخزن ونقطة البيع</span>
              </div>
              <input
                type="checkbox"
                checked={showSpecialPrice}
                onChange={(e) => setShowSpecialPrice(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            )}
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">القائمة المطبوعة: خانات الكراتين والقطع والتعبئة</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">عند الإلغاء تُستبدل بخانة «العدد» فقط (مناسب لمن يبيع مفرداً)</span>
              </div>
              <input
                type="checkbox"
                checked={invoiceShowCartonColumns}
                onChange={(e) => setInvoiceShowCartonColumns(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">القائمة المطبوعة: خانة سعر القطعة الواحدة</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">تظهر بجانب السعر في القائمة (A4/A5)</span>
              </div>
              <input
                type="checkbox"
                checked={invoiceShowPiecePrice}
                onChange={(e) => setInvoiceShowPiecePrice(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">احتساب تكلفة الهدايا من الأرباح</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">مفعّل: تكلفة المادة المُهداة تُخصم من الربح. معطّل: لا تؤثر الهدية على الربح</span>
              </div>
              <input
                type="checkbox"
                checked={giftCostCounted}
                onChange={(e) => setGiftCostCounted(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">إضافة المادة للقائمة عند مسح الباركود من أي قسم</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">يعمل حتى لو كنت في قسم آخر أو نافذة أخرى من البرنامج (لا يلتقط ما يُمسح خارج البرنامج). عند الإلغاء يعمل الباركود داخل نقطة البيع فقط.</span>
              </div>
              <input
                type="checkbox"
                checked={globalBarcodeCapture}
                onChange={(e) => setGlobalBarcodeCapture(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 space-y-2" data-testid="set-auto-remind">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">تذكير تلقائي بالمتأخرين عن السداد</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">يفحص البرنامج دورياً الزبائن الذين تجاوزت قوائمهم الآجلة تاريخ الاستحقاق ويظهر لك شريط تنبيه لفتح التذكير بالواتساب (يحتاج ضغطة منك لكل زبون لأن الواتساب لا يُرسل آلياً).</span>
                </div>
                <input type="checkbox" checked={autoDebtReminder} onChange={(e) => setAutoDebtReminder(e.target.checked)} className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500" />
              </label>
              {autoDebtReminder && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700 dark:text-slate-300">
                  <label className="flex items-center gap-1">كل <input type="number" min={1} max={90} value={autoDebtReminderEvery} onChange={(e) => setAutoDebtReminderEvery(Number(e.target.value))} className="w-14 border border-slate-300 dark:border-slate-600 rounded-lg px-1.5 py-1 text-center bg-white dark:bg-[#0b1728]" /> يوم</label>
                  <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={autoDebtReminderTelegram} onChange={(e) => setAutoDebtReminderTelegram(e.target.checked)} className="w-3.5 h-3.5 rounded text-emerald-600" /> إرسال تلقائي عبر تيليجرام للزبائن المرتبطين</label>
                </div>
              )}
            </div>
            <div className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700" data-testid="set-debt-overpay">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">تسديد مبلغ أكبر من دين الزبون</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">ما يحدث عند إدخال مبلغ سداد يزيد عن الدين المستحق: تنبيه مع تأكيد، أو منع كامل، أو السماح دون تنبيه.</span>
              </div>
              <select value={debtOverpayMode} onChange={(e) => setDebtOverpayMode(e.target.value as any)} className="text-xs border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1.5 bg-white dark:bg-[#0b1728] text-slate-800 dark:text-slate-200">
                <option value="warn">تنبيه وتأكيد</option>
                <option value="block">منع</option>
                <option value="off">سماح دون تنبيه</option>
              </select>
            </div>
            <ListCopySettingsCard />
            <div className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700" data-testid="set-pay-employee">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">اسم الموظف عند إضافة الدين وعند تسديده</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">يُطلب اسم الموظف عند إضافة دين على زبون وعند أي تسديد (عادي، عدة قوائم، أو قائمة من كشف الحساب). اختر: من قوالب الموظفين فقط، أو كتابة باليد فقط، أو يخيَّر الموظف بين الاختيار والكتابة. يظهر الاسم في كشف الحساب.</span>
              </div>
              <select value={paymentEmployeeMode} onChange={(e) => setPaymentEmployeeMode(e.target.value as any)} className="text-xs border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1.5 bg-white dark:bg-[#0b1728] text-slate-800 dark:text-slate-200">
                <option value="manual">كتابة باليد</option>
                <option value="template">من قوالب الموظفين فقط</option>
                <option value="both">اختيار أو كتابة (يُخيَّر)</option>
                <option value="off">بلا (لا يُطلب)</option>
              </select>
            </div>
            {(window as any).electronAPI?.platform === 'win32' && (
              <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer" data-testid="set-bg-barcode">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">التقاط الباركود حتى والبرنامج في الخلفية (ويندوز)</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">عند مسح مادة وأنت في تطبيق آخر تُضاف لقائمة البيع ويظهر إشعار صغير على يمين الشاشة يتلاشى تدريجياً، ولا تُكتب الأرقام في التطبيق الآخر. يعمل ما دام البرنامج مفتوحاً (ولو مصغّراً). تنبيه: يستعمل خطّاف لوحة مفاتيح؛ قد ينبّه بعض برامج الحماية، وقد يتأخر ظهور الحرف المكتوب يدوياً جزءاً من الثانية أثناء عمل البرنامج في الخلفية.</span>
                </div>
                <input
                  type="checkbox"
                  checked={backgroundBarcodeCapture}
                  onChange={(e) => setBackgroundBarcodeCapture(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>
            )}
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">عكس أزرار الاختصار للحفظ والطباعة</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">الوضع العادي: Enter = حفظ وطباعة، Ctrl+Enter = حفظ فقط. عند التفعيل: Enter = حفظ فقط، Ctrl+Enter = حفظ وطباعة.</span>
              </div>
              <input
                type="checkbox"
                checked={invertEnterShortcuts}
                onChange={(e) => setInvertEnterShortcuts(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">حقل «ملاحظة» لكل مادة في قائمة البيع</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">عند التفعيل يظهر حقل ملاحظة تحت اسم كل مادة في القائمة (كلاسيكي / عصري / سطح المكتب)، وتظهر الملاحظة في القائمة المطبوعة بجانب المادة. عند الإيقاف: كليك يمين على سطر المادة ← «إضافة ملاحظة».</span>
              </div>
              <input
                type="checkbox"
                data-testid="setting-item-notes"
                checked={itemNotesField}
                onChange={(e) => setItemNotesField(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">وضع Enter (التنقل بلوحة المفاتيح في نقطة البيع)</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">بحث ← Enter ← اختيار المادة بالأسهم ← Enter ← قطعة/كرتون ← Enter ← العدد ← Enter يعود للبحث دون مسح ما كُتب. الحفظ يتم بالماوس (أو Ctrl+Enter). عند الإلغاء يبقى وضع الماوس العادي.</span>
              </div>
              <input
                type="checkbox"
                checked={posKeyboardMode}
                onChange={(e) => setPosKeyboardMode(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">تنبيه أحمر للباركود غير المسجل (بدل النافذة الكبيرة)</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">عند مسح باركود غير موجود لا تظهر نافذة كبيرة، بل يظهر شريط أحمر ملفت تحت شريط البحث (مكان رسالة المسح الناجح) مع زر «إضافة للمخزن»، ويصدر صوت تنبيه مختلف يدل على أن المادة لم تدخل القائمة (غير مضافة أو قُرئ الباركود خطأ). عند الإيقاف تبقى النافذة الحالية.</span>
              </div>
              <input
                type="checkbox"
                checked={unfoundBarcodeInline}
                onChange={(e) => setUnfoundBarcodeInline(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 space-y-2.5">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">💬 واتساب الزبائن</span>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-slate-600 dark:text-slate-300">الفتح عبر:</span>
                <select value={waTarget} onChange={(e) => setWaTarget(e.target.value as 'app' | 'web')}
                  className="bg-white dark:bg-[#060b13] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <option value="app">تطبيق واتساب (ويندوز / الهاتف)</option>
                  <option value="web">واتساب ويب (المتصفح)</option>
                </select>
              </div>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={waAutoOpen} onChange={(e) => setWaAutoOpen(e.target.checked)} className="mt-0.5 w-4 h-4 rounded text-emerald-600" />
                <span className="text-[11px] text-slate-600 dark:text-slate-300">عند تسجيل أي حركة دين لزبون فُعّل له «رسالة تلقائية»، افتح محادثته في واتساب مباشرة والرسالة جاهزة (وإلا يظهر إشعار صغير للاختيار).</span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={rsvMsgWhatsApp} onChange={(e) => setRsvMsgWhatsApp(e.target.checked)} className="mt-0.5 w-4 h-4 rounded text-emerald-600" />
                <span className="text-[11px] text-slate-600 dark:text-slate-300">عند قبول طلب زبون ولديه رقم واتساب: افتح نافذة قائمة الطلب (PDF بتنسيق قائمة البيع A4) لأرسلها له</span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={rsvMsgTelegram} onChange={(e) => setRsvMsgTelegram(e.target.checked)} className="mt-0.5 w-4 h-4 rounded text-emerald-600" />
                <span className="text-[11px] text-slate-600 dark:text-slate-300">عند قبول طلب زبون مربوط بتليجرام: أرسل له رسالة تأكيد الطلب تلقائياً</span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={waAttachPdf} onChange={(e) => setWaAttachPdf(e.target.checked)} className="mt-0.5 w-4 h-4 rounded text-emerald-600" />
                <span className="text-[11px] text-slate-600 dark:text-slate-300">أرفق ملف PDF (قائمة البيع، أو كشف الحساب عند التسديد) مع الرسالة عند الفتح التلقائي بعد حركة الدين.</span>
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-slate-600 dark:text-slate-300">شكل القائمة المرسلة للزبون:</span>
                <select value={waInvoiceFormat} onChange={(e) => setWaInvoiceFormat(e.target.value as 'simple' | 'a4')}
                  className="bg-white dark:bg-[#060b13] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <option value="simple">قائمة بسيطة (مواد ومجموع ودين)</option>
                  <option value="a4">قائمة A4 المطبوعة بتصميمي</option>
                </select>
              </div>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={waAutoPaste} onChange={(e) => setWaAutoPaste(e.target.checked)} className="mt-0.5 w-4 h-4 rounded text-emerald-600" />
                <span className="text-[11px] text-slate-600 dark:text-slate-300">ألصق ملف PDF تلقائياً داخل المحادثة بعد فتحها (ويندوز). لا يُضغط «إرسال» نيابةً عنك.</span>
              </label>
              <WhatsAppLinkCard />
            </div>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">إظهار آخر سعر بيع للزبون</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">عند اختيار زبون مسجل (نقدي أو آجل) وإضافة مادة بيعت له سابقاً (بنفس السعر أو بسعر مختلف)، تظهر ملاحظة فوق شريط البحث بآخر سعر بيعت به هذه المادة لنفس الزبون.</span>
              </div>
              <input
                type="checkbox"
                checked={showLastCustomerPrice}
                onChange={(e) => setShowLastCustomerPrice(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">الشكل الكلاسيكي لقائمة البيع (جدول) — الوضع الثاني</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">يعرض المواد المضافة في نقطة البيع كجدول بخطوط مثل القائمة المطبوعة، وتتبع أعمدته إعدادات الطباعة (أعمدة الكراتين وسعر القطعة). مع وضع Enter ينتقل المؤشر عبر أعمدة السطر بالترتيب (كراتين ← قطع ← السعر) ثم يعود للبحث. عند الإيقاف يبقى الشكل الحالي.</span>
              </div>
              <input
                type="checkbox"
                checked={posClassicCart}
                onChange={(e) => { setPosClassicCart(e.target.checked); if (e.target.checked) setPosListMode(false); }}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer" data-testid="list-mode-toggle">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">📋 وضع القائمة — الوضع الثالث</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">تتحول واجهة البيع إلى جدول مثل القائمة المطبوعة: تكتب اسم المادة أو باركودها في السطر فتظهر اقتراحات من مخزن الجهاز (لا من السحابة) وبجانب كل اسم سعره حسب النوع المحدد (مفرد/جملة/...)، وتختارها بالفأرة أو بالسهم ↓ ثم Enter فينتقل المؤشر للعمود التالي (العدد ← السعر) ثم يعود لسطر جديد. تشغيله يُطفئ الشكل الكلاسيكي والعكس؛ وإن أطفأتهما معاً تعود الواجهة العادية.</span>
              </div>
              <input
                type="checkbox"
                checked={posListMode}
                onChange={(e) => { setPosListMode(e.target.checked); if (e.target.checked) setPosClassicCart(false); }}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 space-y-2">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">الفصل بين عدد الكراتين وعدد القطع</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">عند الإضافة تُدخل عدد الكراتين وعدد القطع في مربعين منفصلين (يمكن ترك أيٍّ منهما صفرًا). في الوضع العادي يذهب المؤشر لمربع القطع ويمكن التبديل للكرتون بالحرف المخصص. في وضع Enter يبدأ من الكرتون.</span>
                </div>
                <input
                  type="checkbox"
                  checked={separateCartonPieces}
                  onChange={(e) => setSeparateCartonPieces(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>
              {separateCartonPieces && (
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <span>حرف التبديل إلى مربع الكرتون:</span>
                  <input
                    type="text"
                    maxLength={1}
                    value={cartonHotkey}
                    onChange={(e) => setCartonHotkey(e.target.value.slice(-1))}
                    className="w-14 text-center rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1728] px-2 py-1 font-bold uppercase"
                  />
                </div>
              )}
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 space-y-2">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">التسعير بالدولار</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">يتيح إدخال أسعار المادة بالدولار. يبقى السعر محفوظًا بالدولار، ويُباع ويُطبع بالدينار حسب سعر التصريف أدناه.</span>
                </div>
                <input
                  type="checkbox"
                  checked={enableUsdPricing}
                  onChange={(e) => setEnableUsdPricing(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>
              {enableUsdPricing && (
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <span>سعر التصريف: 1 دولار =</span>
                  <input
                    type="number"
                    min="1"
                    inputMode="decimal"
                    value={usdRateInput}
                    onChange={(e) => setUsdRateInput(e.target.value)}
                    className="w-28 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white"
                  />
                  <span>{settings.currency || 'دينار'}</span>
                  <span className="text-[11px] text-slate-500 font-normal">عند حفظ سعر جديد تُحدَّث تلقائيًا أسعار كل المواد المسعّرة بالدولار.</span>
                </div>
              )}
            </div>
            <div className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">ترتيب المواد في نقطة البيع</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">الأحدث إضافةً يظهر في الأعلى افتراضياً. وإذا سحبت المواد بزر «ترتيب المواد» في نقطة البيع يصير الترتيب «حسب ترتيبي».</span>
              </div>
              <select data-testid="pos-product-sort" value={posProductSort} onChange={(e) => setPosProductSort(e.target.value)} className="shrink-0 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white">
                <option value="newest">الأحدث إضافةً أولاً</option>
                <option value="oldest">الأقدم إضافةً أولاً</option>
                <option value="alpha">أبجدي (أ ← ي)</option>
                <option value="alpha_desc">أبجدي عكسي (ي ← أ)</option>
                <option value="stock_low">الأقل مخزوناً أولاً</option>
                <option value="stock_high">الأكثر مخزوناً أولاً</option>
                <option value="custom">حسب ترتيبي (بالسحب)</option>
              </select>
            </div>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">تاريخ الإنتاج وانتهاء الصلاحية للمواد</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">يضيف حقلين في نافذة المادة، مع إمكانية ترك أحدهما فارغًا وحسابه تلقائيًا من مدة الصلاحية (يوم / شهر / سنة).</span>
              </div>
              <input
                type="checkbox"
                checked={enableProductExpiry}
                onChange={(e) => setEnableProductExpiry(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">الأرقام التسلسلية (IMEI / Serial)</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">لكل وحدة رقم خاص: يُدخل في نافذة المادة، ويُمسح أو يُختار عند البيع، ويُطبع في الفاتورة ويعود عند الإرجاع. مناسب للموبايلات والأجهزة.</span>
              </div>
              <input
                type="checkbox"
                checked={enableSerialNumbers}
                onChange={(e) => setEnableSerialNumbers(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            {enableProductExpiry && (
              <div className="flex items-start justify-between gap-3 p-3 mr-4 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">تنبيه الصلاحية قبل كم يوماً؟</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">تظهر المادة في تنبيه الشريط العلوي والتقارير عندما يتبقى لانتهاء صلاحيتها هذا العدد من الأيام أو أقل</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input type="number" min={1} max={365} data-testid="expiry-warn-days" value={expiryWarnDaysInput} onChange={(e) => setExpiryWarnDaysInput(e.target.value)} className="w-20 px-2 py-1.5 text-xs text-center rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white" />
                  <span className="text-[11px] text-slate-500">يوم</span>
                </div>
              </div>
            )}
            {enableProductExpiry && (
              <label className="flex items-start justify-between gap-3 p-3 mr-4 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">حفظ تاريخ انتهاء كل كمية سابقة</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">عند إدخال كمية جديدة بتاريخ انتهاء مختلف يبقى تاريخ الكمية القديمة محفوظًا حتى تنفد، ويمكنك عرض كل كمية وتاريخ انتهائها (يُخصم من الأقدم أولًا).</span>
                </div>
                <input
                  type="checkbox"
                  checked={trackExpiryBatches}
                  onChange={(e) => setTrackExpiryBatches(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>
            )}
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">إدخال الكمية السريع في نقطة البيع</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">بعد إضافة المادة اضغط رقماً (مثلاً 6) لتصبح كميتها 6 مباشرة</span>
              </div>
              <input
                type="checkbox"
                checked={quickQuantityEntry}
                onChange={(e) => setQuickQuantityEntry(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">شفت مستقل لكل جهاز (شفتات متزامنة)</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">عند التفعيل يفتح كل جهاز شفته الخاص ويظهر الشفتان جاريين معاً. عند الإيقاف يعمل المتجر بشفت واحد مشترك.</span>
              </div>
              <input
                type="checkbox"
                checked={allowMultiDeviceShifts}
                onChange={(e) => setAllowMultiDeviceShifts(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
              />
            </label>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="text-xs font-black text-fuchsia-700 dark:text-fuchsia-300">🏷️ طريقة ذكر العروض والخصومات في القائمة</div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">الخصم</label>
                <select
                  value={promoDiscountDisplay}
                  onChange={(e) => setPromoDiscountDisplay(e.target.value as 'column' | 'hidden')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white rounded-lg"
                >
                  <option value="column">يُذكر في عمود خاص اسمه «الخصم»</option>
                  <option value="hidden">يُطبق مباشرة على السعر دون ذكره</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">العرض (الهدية المجانية)</label>
                <select
                  value={promoOfferDisplay}
                  onChange={(e) => setPromoOfferDisplay(e.target.value as 'gift_column' | 'listed' | 'hidden')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white rounded-lg"
                >
                  <option value="gift_column">يُذكر في عمود جديد اسمه «هدية» بعدد الهدايا لكل مادة</option>
                  <option value="listed">يظهر سطر هدية مجانية ظاهراً في القائمة</option>
                  <option value="hidden">لا يُذكر إطلاقاً (تُضاف الهدية مجاناً ويُخصم مخزونها فقط)</option>
                </select>
              </div>
              {([
                ['promoEffectivePrice', promoEffectivePrice, setPromoEffectivePrice, 'إظهار السعر الفعلي بعد العرض في القائمة والطباعة', 'مثال: 3 إندومي بـ 1000 تظهر «3 × 333» بدل «3 × 500» مع خصم.'],
                ['showPromoNotes', showPromoNotes, setShowPromoNotes, 'إظهار الخانة الوردية «عروض وخصومات مطبقة» أسفل قائمة البيع', 'العرض يُطبَّق في كل الأحوال، وهذا الخيار يخفي ملخصه فقط.'],
                ['showOfferChips', showOfferChips, setShowOfferChips, 'إظهار إشارة العرض الصغيرة على المواد (نقطة البيع وفاحص الأسعار)', 'عند الضغط عليها تظهر تفاصيل العرض.'],
              ] as [string, boolean, (v: boolean) => void, string, string][]).map(([k, v, set, label, hint]) => (
                <label key={k} className="flex items-start gap-2 cursor-pointer" data-testid={`opt-${k}`}>
                  <input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} className="mt-0.5 w-4 h-4 rounded text-emerald-600" />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{label}<span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">{hint}</span></span>
                </label>
              ))}
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                في العرض من نوع «2 والتالي مجاني» عند اختيار عدم الذكر يظهر السعر والكمية كما هما والمبلغ النهائي مخفّضاً فقط (مثلاً 3 × 500 = 1000).
                يسري الاختيار على القوائم الجديدة، ولا يغيّر القوائم المحفوظة سابقاً.
              </p>
            </div>
          </div>

          )}
          {sec('invoice') && (<>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">ملاحظة أسفل القوائم</label>
            <textarea
              rows={2}
              value={invoiceFooterNote}
              onChange={(e) => setInvoiceFooterNote(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white rounded-lg focus:outline-none"
            />
          </div>

          <NoteFieldsSetting />

          <button type="button" data-testid="open-design-editor" onClick={() => setDesignEditorOpen(true)} className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-black text-sm cursor-pointer">🎨 تحرير شكل القائمة بشكل مباشر</button>
          {designEditorOpen && <InvoiceDesignEditor onClose={() => setDesignEditorOpen(false)} />}
          <PrintTotalsOrderSetting />
          </>)}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-6 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition cursor-pointer"
            >
              حفظ الإعدادات
            </button>
          </div>
        </form>
      </div>
      )}
      {/* Quick Add Items Section */}
      {sec('products') && (
        <QuickAddItemsSection />
      )}

      {/* تصعيد وتخفيض أسعار المواد في المخزن (كاملة مع أزرار النسب السريعة 5% إلى 30%) */}
      {(sec('products')) && (
      <div className="bg-white dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden transition-colors">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">تصعيد أو تخفيض أسعار المواد في المخزن</h2>
              <p className="text-xs text-slate-400 dark:text-slate-500">رفع أو خفض الأسعار بنسبة مئوية عند تغير سعر السوق</p>
            </div>
          </div>
          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {products.length} مادة بالمخزن
          </span>
        </div>

        <div className="p-6 space-y-5">
          {bulkPriceSuccess && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-500/30 rounded-xl text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{bulkPriceSuccess}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">نوع العملية المطلوبة:</label>
            <div className="grid grid-cols-2 gap-3 max-w-md">
              <button
                type="button"
                onClick={() => setPriceDirection('increase')}
                className={`p-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
                  priceDirection === 'increase'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-700 dark:text-rose-300 ring-2 ring-rose-500/20'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <TrendingUp className="w-4 h-4 text-rose-600" />
                <span>تصعيد ورفع الأسعار (زيادة)</span>
              </button>

              <button
                type="button"
                onClick={() => setPriceDirection('decrease')}
                className={`p-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
                  priceDirection === 'decrease'
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300 ring-2 ring-blue-500/20'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <TrendingDown className="w-4 h-4 text-blue-600" />
                <span>تخفيض الأسعار (نزول السوق)</span>
              </button>
            </div>
          </div>

          {/* أزرار النسب السريعة كاملة */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">النسبة المئوية المراد تطبيقها:</label>
            <div className="flex flex-wrap items-center gap-2">
              {[5, 10, 15, 20, 25, 30].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    setBulkPercent(pct);
                    setCustomPercentInput(String(pct));
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                    customPercentInput === String(pct)
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {pct}%
                </button>
              ))}

              <div className="flex items-center gap-1.5 mr-2">
                <span className="text-xs text-slate-500 dark:text-slate-400 font-bold">أو نسبة مخصصة:</span>
                <div className="relative">
                  <input
                    type="number"
                    min="0.1"
                    max="500"
                    step="0.5"
                    value={customPercentInput}
                    onChange={(e) => {
                      setCustomPercentInput(e.target.value);
                      const parsed = parseFloat(e.target.value);
                      if (!isNaN(parsed)) setBulkPercent(parsed);
                    }}
                    placeholder="20"
                    className="w-20 pl-7 pr-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-center font-black bg-white dark:bg-[#070e1b] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <Percent className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-[#070e1b] border border-slate-200 dark:border-slate-700 rounded-xl p-4">
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">الأسعار التي سيتم تعديلها:</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={targetRetail}
                  onChange={(e) => setTargetRetail(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">سعر البيع المفرد (التجزئة)</span>
              </label>

              {settings.enableWholesale && priceTypeOn('wholesale') && (
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={targetWholesale}
                    onChange={(e) => setTargetWholesale(e.target.checked)}
                    className="rounded text-amber-600 focus:ring-amber-500"
                  />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">سعر بيع الجملة</span>
                </label>
              )}

              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={targetCost}
                  onChange={(e) => setTargetCost(e.target.checked)}
                  className="rounded text-slate-600 focus:ring-slate-500"
                />
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">سعر التكلفة والشراء</span>
                  <span className="text-[10px] text-slate-400">في حال ارتفعت تكلفة الاستيراد</span>
                </div>
              </label>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-700 flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roundToHundreds}
                  onChange={(e) => setRoundToHundreds(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                  تقريب الأسعار تجارياً لأقرب 250 دينار (تجنب الكسور المعقدة في الصرف)
                </span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {priceDirection === 'increase' ? 'الزيادة المقررة:' : 'الخصم المقرر:'}
              <strong className="text-slate-900 dark:text-white mx-1">
                {priceDirection === 'increase' ? '+' : '-'}{customPercentInput || '0'}%
              </strong>
              على {targetRetail && 'المفرد '}{targetWholesale && 'الجملة '}{targetCost && 'التكلفة'}
            </div>

            <button
              type="button"
              disabled={isApplyingBulkPrices || products.length === 0}
              onClick={handleApplyBulkPrices}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold text-white transition flex items-center gap-2 shadow-xs cursor-pointer ${
                isApplyingBulkPrices ? 'bg-slate-500 cursor-wait' : priceDirection === 'increase' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>تطبيق {priceDirection === 'increase' ? 'تصعيد الأسعار' : 'تخفيض الأسعار'} الآن ({customPercentInput}%)</span>
            </button>
          </div>
        </div>
      </div>
      )}

      {/* الأمان وتغيير كلمة المرور والنسخ الاحتياطي الستة كاملة */}
      {(activeSettingsTab === 'security' || activeSettingsTab === 'all') && (
        <>
          <div className="bg-white dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-6 space-y-5 transition-colors">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-500/30 text-amber-700 dark:text-amber-400 flex items-center justify-center">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">تغيير كلمة المرور / رمز الحساب</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">أدخل كلمة المرور القديمة الحالية، ثم أدخل كلمة المرور الجديدة لحفظها فوراً</p>
                </div>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                {currentUser?.displayName || currentUser?.email || 'حساب نشط'}
              </span>
            </div>

            {passwordFeedback && (
              <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 border ${
                passwordFeedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                  : 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/30'
              }`}>
                {passwordFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
                <span>{passwordFeedback.message}</span>
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-4 max-w-lg">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  كلمة المرور القديمة (الحالية) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showOldPassword ? 'text' : 'password'}
                    required
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور القديمة..."
                    className="w-full pl-10 pr-3 py-2.5 text-xs font-mono font-bold border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-[#070e1b] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    dir="ltr"
                  />
                  <button type="button" onClick={() => setShowOldPassword(!showOldPassword)} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer">
                    {showOldPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    كلمة المرور الجديدة <span className="text-emerald-600">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="6 خانات أو أكثر..."
                      className="w-full pl-10 pr-3 py-2.5 text-xs font-mono font-bold border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-[#070e1b] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      dir="ltr"
                    />
                    <button type="button" onClick={() => setShowNewPassword(!showNewPassword)} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer">
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    تأكيد كلمة المرور الجديدة <span className="text-emerald-600">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="أعد كتابة الجديدة..."
                      className="w-full pl-10 pr-3 py-2.5 text-xs font-mono font-bold border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-[#070e1b] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      dir="ltr"
                    />
                    <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer">
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={isChangingPassword}
                  className="px-5 py-2.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition cursor-pointer"
                >
                  حفظ كلمة المرور الجديدة
                </button>
              </div>
            </form>
            {pwConfirm && (
              <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setPwConfirm(null); }}>
                <div className="w-full max-w-sm bg-white dark:bg-[#0b1728] rounded-2xl shadow-xl p-5 space-y-4 text-right" dir="rtl">
                  <h3 className="font-black text-base text-slate-900 dark:text-white">تأكيد تغيير كلمة المرور</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">سيُغيَّر الرمز الخاص بحسابك. اختر ما تريد فعله أيضاً (يمكنك ترك كل شيء بلا تعليم):</p>
                  <div className="space-y-2">
                    {([
                      ['signOutOthers', 'تسجيل الخروج من باقي الأجهزة'],
                      ['unlinkManagerTelegram', 'فصل ربط تيليجرام المدير'],
                      ['unlinkCustomerTelegram', 'فصل ربط تيليجرام الزبائن'],
                    ] as const).map(([k, label]) => (
                      <label key={k} className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                        <input type="checkbox" checked={pwConfirm[k]} onChange={(e) => setPwConfirm({ ...pwConfirm, [k]: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
                        {label}
                      </label>
                    ))}
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => runChangePassword(pwConfirm)} className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm cursor-pointer">موافق</button>
                    <button type="button" onClick={() => setPwConfirm(null)} className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm cursor-pointer">إلغاء</button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* بطاقات النسخ الاحتياطي الستة كاملة */}
          <div className="bg-white dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-6 space-y-5 transition-colors">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white">النسخ الاحتياطي وإدارة البيانات</h3>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                  احفظ نسخة مخصصة من المواد، أو إعدادات الحساب، أو نسخة شاملة، مع استعادة المواد وتصفية المخزن بأمان
                </p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                {products.length} مادة بالمخزن
              </span>
            </div>

            {importStatus && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-500/30 rounded-lg text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 shadow-2xs">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{importStatus}</span>
              </div>
            )}

            {importError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/30 rounded-lg text-xs font-bold text-rose-800 dark:text-rose-300 flex items-center gap-1.5 shadow-2xs">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* 1. تحميل نسخة مخصصة */}
              <button
                type="button"
                onClick={() => setIsExportModalOpen(true)}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs"
              >
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition">
                    <Download className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200">
                    تخصيص حر ⚙️
                  </span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">تحميل نسخة احتياطية (تخصيص حسب الرغبة)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">حفظ المواد فقط بدون بيانات الزبائن، أو إعدادات الحساب، أو نسخة شاملة.</div>
                </div>
              </button>

              {/* 2. استعادة نسخة شاملة */}
              <div
                onClick={() => fileInputRef.current?.click()}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs"
              >
                <input type="file" ref={fileInputRef} onChange={handleFileSelect} accept=".json,.gz,application/gzip" className="hidden" />
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition">
                    <Upload className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200">ملف شامل</span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">استعادة نسخة شاملة من ملف</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">رفع ملف نسخة سابقة واسترجاع كافة البيانات (المواد، العملاء، الفواتير، الإعدادات).</div>
                </div>
              </div>

              {/* 2.5 تصفح/استعادة الفواتير من نسخة قديمة */}
              <button
                type="button"
                data-testid="open-invoice-archive"
                onClick={() => setIsInvoiceArchiveOpen(true)}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-violet-500 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs"
              >
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-violet-50 dark:bg-violet-950 text-violet-700 dark:text-violet-300 flex items-center justify-center group-hover:bg-violet-600 group-hover:text-white transition">
                    <Upload className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900 text-violet-800 dark:text-violet-200">كل السجلات القديمة 🗄</span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">تصفح أو استعادة من نسخة قديمة</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">افتح ملف نسخة (تليجرام أو اليومية) أو الأرشيف المحلي، وتصفح الفواتير والسندات والشفتات وعروض الخصم وحركات المواد بصفحات من 50، أو استعدها للبرنامج.</div>
                </div>
              </button>

              <ArchiveRetentionCard />
              <LoyaltySettingsCard />
              <SettingsRestoreCard />

              <div className="col-span-full"><LocalBackupSection /></div>

              {/* 3. استعادة نسخة المواد فقط */}
              <div
                onClick={() => !isImportingProductsOnly && productsOnlyFileInputRef.current?.click()}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-500 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs"
              >
                <input type="file" ref={productsOnlyFileInputRef} onChange={handleProductsOnlyFileSelect} accept=".json" className="hidden" />
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center group-hover:bg-indigo-600 group-hover:text-white transition">
                    <PackageCheck className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200">للمواد فقط</span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">استعادة نسخة المواد فقط (إدخال تلقائي للمخزن)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">رفع ملف المواد وإدخالها فوراً للمخزن كأنك أدخلتها يدوياً دون المساس ببيانات زبائنك.</div>
                </div>
              </div>

              {/* 3.5 نسخة الصور المحلية */}
              <button
                type="button"
                disabled={isImagesBusy}
                onClick={handleExportImagesOnly}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs disabled:opacity-50"
              >
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition">
                    <Download className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200">الصور المحلية 🖼️</span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">حفظ نسخة للصور فقط</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">صور المواد وصورة رأس القائمة المحفوظة على هذا الجهاز، لنقلها إلى جهاز آخر دون إعادة رفعها.</div>
                </div>
              </button>

              <div
                onClick={() => !isImagesBusy && imagesBackupInputRef.current?.click()}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs"
              >
                <input type="file" ref={imagesBackupInputRef} onChange={handleImportImagesFile} accept=".json" className="hidden" />
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition">
                    <Upload className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200">محلي فقط</span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">استيراد نسخة الصور</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">يقبل ملف نسخة الصور أو أي نسخة شاملة تحتوي صورًا. تُستعاد على هذا الجهاز فقط ولا تُرفع للسحابة.</div>
                </div>
              </div>

              {/* 4. مسح وتصفية المواد برمز الحساب */}
              <button
                type="button"
                onClick={() => setIsWipeModalOpen(true)}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-rose-400 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs"
              >
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 flex items-center justify-center group-hover:bg-rose-600 group-hover:text-white transition">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900 text-rose-800 dark:text-rose-200">محمي برمز الحساب 🔒</span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-rose-950 dark:text-rose-300">مسح وتصفية كافة المواد من السيرفر</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">تصفير وحذف جميع المواد نهائياً بعد إدخال رمز الحساب لتأكيد الأمان.</div>
                </div>
              </button>

              {/* 5. كشف ومراجعة المواد المكررة */}
              <button
                type="button"
                onClick={() => setIsDuplicatesModalOpen(true)}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-400 bg-white dark:bg-[#070e1b] text-right flex flex-col justify-between transition group cursor-pointer shadow-2xs"
              >
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition">
                    <Copy className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200">
                    {duplicateGroups.length > 0 ? `${duplicateGroups.reduce((a,c)=>a+c.duplicateItems.length,0)} مكرر` : 'المخزن نظيف'}
                  </span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-amber-950 dark:text-amber-300">كشف ومراجعة المواد المكررة وإلغاؤها</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">فحص المواد المتطابقة في الباركود أو المتشابهة 100% بالاسم والأسعار.</div>
                </div>
              </button>

              {/* 6. نظام أوفلاين مستقل */}
              <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/20 text-right flex flex-col justify-between shadow-2xs">
                <div className="flex items-center justify-between w-full mb-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-200 dark:bg-emerald-900 text-emerald-950 dark:text-emerald-200">أوفلاين 100%</span>
                </div>
                <div>
                  <div className="font-extrabold text-sm text-emerald-950 dark:text-emerald-300">نظام أوفلاين محلي مستقل 100%</div>
                  <div className="text-[11px] text-emerald-900 dark:text-emerald-400 mt-1">يعمل البرنامج بدون إنترنت مدى الحياة، وجميع قواعد البيانات محفوظة مشفرة على قرص جهازك.</div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {sec('security') && sessionRole === 'admin' && <AuditLogCard />}
      {sec('security') && sessionRole === 'admin' && <CloudUsageCard />}
      {sec('security') && sessionRole === 'admin' && <TelegramImagesSection />}
      {sec('security') && sessionRole === 'admin' && <ImageCloudCard />}
      {sec('branches') && sessionRole === 'admin' && <BranchesSettingsCard />}
      {sec('branches') && sessionRole === 'admin' && <BranchCatalogCard />}
      {sec('branches') && sessionRole === 'admin' && <><BranchCopyOutCard mode="stock" /><BranchCopyOutCard mode="prices" /></>}
      {sec('sessions') && <SupervisorLoginSettings />}

      {/* إدارة الجلسات والصلاحيات (المشرفين، الشفتات، الأجهزة، والصلاحيات مع canViewCostPrice) */}
      {(activeSettingsTab === 'sessions' || activeSettingsTab === 'all') && (
        <>
          {sessionsNotice && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-500/30 rounded-xl text-xs font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{sessionsNotice}</span>
            </div>
          )}

          {/* الجلسة الحالية */}
          <div className="bg-slate-900 text-white p-5 rounded-2xl border border-slate-800 shadow-sm flex items-center justify-between">
            <div>
              <h3 className="text-base font-extrabold text-white">الجلسة النشطة حالياً</h3>
              <p className="text-xs text-slate-300 mt-1">
                {sessionRole === 'admin' ? 'جلسة الأدمن (كامل الصلاحيات)' : sessionRole === 'supervisor' ? 'جلسة المشرف' : 'جلسة الموظف'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openSessionModal()}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black rounded-xl cursor-pointer"
            >
              تبديل الجلسة
            </button>
          </div>

          {sessionRole !== 'admin' ? (
            <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 text-xs font-bold text-amber-900 dark:text-amber-200">
              🔒 تعديل صلاحيات الجلسات والرموز السرية والمشرفين متاح فقط من جلسة الأدمن. بدّل إلى جلسة الأدمن لتعديلها.
            </div>
          ) : (<>
          {/* رمز المشرف والجلسة الافتراضية */}
          <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-5 transition-colors">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-50 dark:bg-[#070e1b] rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">الرمز السري لجلسة المشرف (Supervisor PIN):</label>
                <div className="relative">
                  <input
                    type={showSupervisorPin ? 'text' : 'password'}
                    value={supervisorPin}
                    onChange={(e) => setSupervisorPin(e.target.value)}
                    placeholder="اختر رمزاً من 4 خانات أو أكثر"
                    className="w-full pl-10 pr-3.5 py-2 text-sm font-mono font-bold bg-white dark:bg-[#0b1728] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg"
                  />
                  <button type="button" onClick={() => setShowSupervisorPin(!showSupervisorPin)} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 p-1">
                    {showSupervisorPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-[#070e1b] rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">الجلسة الافتراضية عند فتح التطبيق:</label>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={() => setDefaultSessionOnLaunch('employee')} className={`p-2.5 rounded-lg border text-center text-xs font-bold cursor-pointer ${defaultSessionOnLaunch === 'employee' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-[#0b1728] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'}`}>الموظف</button>
                  <button type="button" onClick={() => setDefaultSessionOnLaunch('supervisor')} className={`p-2.5 rounded-lg border text-center text-xs font-bold cursor-pointer ${defaultSessionOnLaunch === 'supervisor' ? 'bg-blue-800 text-white' : 'bg-white dark:bg-[#0b1728] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'}`}>المشرف</button>
                  <button type="button" onClick={() => setDefaultSessionOnLaunch('admin')} className={`p-2.5 rounded-lg border text-center text-xs font-bold cursor-pointer ${defaultSessionOnLaunch === 'admin' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-[#0b1728] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'}`}>الأدمن</button>
                </div>
              </div>
            </div>
          </div>

          <DeviceNamesCard />

          {/* 1. إدارة المشرفين المتعددين (Supervisors) */}
          <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4 transition-colors">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">إدارة المشرفين المتعددين (Supervisors)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    إمكانية إضافة أكثر من مشرف ولكل مشرف اسمه ورمزه الخاص، مع خيار منحه صلاحية إعداد الشفتات وتظهر جلساتهم في زر اختيار الجلسة.
                  </p>
                </div>
              </div>

              {!isAddingSupervisor && !editingSupId && (
                <button
                  type="button"
                  onClick={() => setIsAddingSupervisor(true)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs self-start sm:self-auto"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>إضافة مشرف جديد</span>
                </button>
              )}
            </div>

            {/* نموذج إضافة مشرف */}
            {isAddingSupervisor && (
              <form onSubmit={handleAddSupervisorSubmit} className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">اسم المشرف:</label>
                    <input
                      type="text"
                      value={newSupName}
                      onChange={(e) => setNewSupName(e.target.value)}
                      placeholder="مثال: المشرف أحمد"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">الرمز السري (PIN):</label>
                    <input
                      type="text"
                      value={newSupPin}
                      onChange={(e) => setNewSupPin(e.target.value)}
                      placeholder="مثال: 5566"
                      className="w-full px-3 py-2 text-xs font-mono font-bold bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 p-2 bg-white dark:bg-[#070e1b] rounded-lg border border-blue-200 dark:border-blue-900 cursor-pointer text-xs font-bold text-blue-950 dark:text-blue-300">
                  <input
                    type="checkbox"
                    checked={newSupCanConfigure}
                    onChange={(e) => setNewSupCanConfigure(e.target.checked)}
                    className="rounded text-blue-600 w-4 h-4"
                  />
                  <span>السماح لهذا المشرف بإعداد وتعديل قوالب الشفتات المسبقة</span>
                </label>

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setIsAddingSupervisor(false)} className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400">إلغاء</button>
                  <button type="submit" className="px-4 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold">حفظ المشرف</button>
                </div>
              </form>
            )}

            {/* نموذج تعديل مشرف */}
            {editingSupId && (
              <form onSubmit={handleEditSupervisorSubmit} className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">اسم المشرف:</label>
                    <input
                      type="text"
                      value={editSupName}
                      onChange={(e) => setEditSupName(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">الرمز السري (PIN):</label>
                    <input
                      type="text"
                      value={editSupPin}
                      onChange={(e) => setEditSupPin(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono font-bold bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 p-2 bg-white dark:bg-[#070e1b] rounded-lg border border-amber-200 dark:border-amber-800 cursor-pointer text-xs font-bold text-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={editSupCanConfigure}
                    onChange={(e) => setEditSupCanConfigure(e.target.checked)}
                    className="rounded text-blue-600 w-4 h-4"
                  />
                  <span>السماح لهذا المشرف بإعداد وتعديل قوالب الشفتات المسبقة</span>
                </label>

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setEditingSupId(null)} className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400">إلغاء</button>
                  <button type="submit" className="px-4 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-bold">حفظ التعديلات</button>
                </div>
              </form>
            )}

            {/* قائمة المشرفين */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {(settings.supervisors || []).map((sup) => (
                <div key={sup.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070e1b] flex flex-col justify-between gap-3 shadow-2xs">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                        {sup.name}
                      </span>
                      <span className="text-[10px] font-mono font-bold bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200 px-2 py-0.5 rounded-full">
                        رمز: {sup.pin}
                      </span>
                    </div>
                    {permSupId === sup.id && (
                      <div className="mt-2 p-2 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-[#0b1728]">
                        <div className="text-[10px] text-slate-500 mb-1.5">صلاحيات المشرف «{sup.name}» (تتبع صلاحيات المشرف في الإعدادات — ما أُغلق هناك لا يُفتح هنا):</div>
                        <PermissionSubsetEditor
                          rolePerms={{ ...DEFAULT_SUPERVISOR_PERMISSIONS, ...(settings.supervisorPermissions || {}) } as any}
                          value={sup.permissions}
                          roleName="المشرف"
                          onChange={(v) => updateSettings({ supervisors: (settings.supervisors || []).map(x => x.id === sup.id ? { ...x, permissions: v } : x) })}
                        />
                      </div>
                    )}
                    <div className="mt-2">
                      {sup.canConfigureShifts ? (
                        <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100/90 dark:bg-emerald-950 px-2 py-0.5 rounded-md">
                          ✓ مخوّل بإعداد الشفتات
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400 bg-slate-200 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                          بدون صلاحية إعداد شفتات
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                      البصمات المسجلة: {(sup.biometrics || []).length}
                    </span>
                    <div className="flex items-center gap-2">
                      {(sup.biometrics || []).length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!window.confirm(`حذف كل بصمات «${sup.name}» المسجلة؟`)) return;
                            updateSettings({ supervisors: (settings.supervisors || []).map(x => x.id === sup.id ? { ...x, biometrics: [] } : x) });
                          }}
                          className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          حذف البصمات
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          if (!biometricSupported()) {
                            alert('هذا المتصفح أو طريقة الفتح لا تدعم البصمة. افتح البرنامج من متصفح حديث عبر رابط https (مثل Chrome).');
                            return;
                          }
                          try {
                            const cred = await registerBiometric({ userId: sup.id, userName: sup.name, label: `${sup.name} - ${navigator.platform || 'جهاز'}` });
                            addSupervisorBiometric(sup.id, cred);
                            alert(`تم تسجيل بصمة «${sup.name}». من الآن يكفي وضع الإصبع عند اختيار جلسة المشرف.`);
                          } catch (e: any) {
                            alert(e?.name === 'NotAllowedError' ? 'أُلغي تسجيل البصمة.' : (e?.message || 'تعذر تسجيل البصمة.'));
                          }
                        }}
                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
                      >
                        تسجيل بصمة
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSupId(sup.id);
                        setEditSupName(sup.name);
                        setEditSupPin(sup.pin);
                        setEditSupCanConfigure(!!sup.canConfigureShifts);
                      }}
                      className="px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`sup-perms-${sup.id}`}
                      onClick={() => setPermSupId(permSupId === sup.id ? null : sup.id)}
                      className="px-2 py-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 cursor-pointer"
                    >
                      <span>🔑 الصلاحيات</span>
                    </button>
                    {(settings.supervisors || []).length > 1 && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (window.confirm(`هل أنت متأكد من حذف المشرف (${sup.name})؟`)) {
                            await deleteSupervisor(sup.id);
                          }
                        }}
                        className="px-2 py-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 2. قوالب الشفتات المعدة مسبقاً (Preset Shifts) */}
          <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4 transition-colors">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-bold">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">قوالب الشفتات المعدة مسبقاً (Preset Shifts)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    كل شفت له اسمه ورمزه السري الخاص لبدئه، ولا يمكن البيع في جلسة الموظف إلا بعد بدء أحد هذه الشفتات.
                  </p>
                </div>
              </div>

              {!isAddingPresetShift && !editingPresetId && (
                <button
                  type="button"
                  onClick={() => setIsAddingPresetShift(true)}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs self-start sm:self-auto"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة شفت مسبق جديد</span>
                </button>
              )}
            </div>

            {/* نموذج إضافة شفت */}
            {isAddingPresetShift && (
              <form onSubmit={handleAddPresetShiftSubmit} className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">اسم الشفت:</label>
                    <input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="مثال: شفت الصباح"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">الرمز السري (PIN):</label>
                    <input
                      type="text"
                      value={newPresetCode}
                      onChange={(e) => setNewPresetCode(e.target.value)}
                      placeholder="مثال: 1234"
                      className="w-full px-3 py-2 text-xs font-mono font-bold bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">ملاحظات:</label>
                    <input
                      type="text"
                      value={newPresetNotes}
                      onChange={(e) => setNewPresetNotes(e.target.value)}
                      placeholder="اختياري..."
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setIsAddingPresetShift(false)} className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400">إلغاء</button>
                  <button type="submit" className="px-4 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold">حفظ قالب الشفت</button>
                </div>
              </form>
            )}

            {/* نموذج تعديل شفت */}
            {editingPresetId && (
              <form onSubmit={handleEditPresetShiftSubmit} className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">اسم الشفت:</label>
                    <input
                      type="text"
                      value={editPresetName}
                      onChange={(e) => setEditPresetName(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">الرمز السري (PIN):</label>
                    <input
                      type="text"
                      value={editPresetCode}
                      onChange={(e) => setEditPresetCode(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono font-bold bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">ملاحظات:</label>
                    <input
                      type="text"
                      value={editPresetNotes}
                      onChange={(e) => setEditPresetNotes(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#070e1b] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setEditingPresetId(null)} className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400">إلغاء</button>
                  <button type="submit" className="px-4 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-bold">حفظ التعديلات</button>
                </div>
              </form>
            )}

            {/* قائمة قوالب الشفتات */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {(settings.presetShifts || []).map((preset) => (
                <div key={preset.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070e1b] flex flex-col justify-between gap-3 shadow-2xs">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-900 dark:text-white">{preset.name}</span>
                      <span className="text-[10px] font-mono font-bold bg-indigo-100 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200 px-2 py-0.5 rounded-full">
                        رمز: {preset.code}
                      </span>
                    </div>
                    {preset.notes && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{preset.notes}</p>}
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPresetId(preset.id);
                        setEditPresetName(preset.name);
                        setEditPresetCode(preset.code);
                        setEditPresetNotes(preset.notes || '');
                      }}
                      className="px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-indigo-600 flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm(`هل أنت متأكد من حذف قالب الشفت (${preset.name})؟`)) {
                          await deletePresetShift(preset.id);
                        }
                      }}
                      className="px-2 py-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3. بطاقة الأجهزة المتزامنة */}
          <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4 transition-colors">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-bold">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">الأجهزة المتصلة والمتزامنة مع النظام</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    تتبع الهواتف والكمبيوترات المتصلة، موقع كل جهاز ونوعه، وإمكانية فتح شفت مختلف في آن واحد.
                  </p>
                </div>
              </div>

              {featureOn('enableSessions') && <button
                type="button"
                onClick={() => setIsActiveSessionsModalOpen(true)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>إدارة ومراقبة الجلسات</span>
              </button>}
            </div>
          </div>

          {/* مصفوفة الصلاحيات مع canViewCostPrice */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* صلاحيات الموظف */}
            <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4 transition-colors">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-800 dark:text-emerald-400" />
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">صلاحيات جلسة الموظف العادي</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setEmployeePermissions({ ...DEFAULT_EMPLOYEE_PERMISSIONS })}
                  className="text-[11px] text-emerald-700 dark:text-emerald-400 font-bold underline cursor-pointer"
                >
                  استعادة الضبط
                </button>
              </div>

              <div className="space-y-2.5">
                {[
                  { key: 'canSell' as const, label: 'البيع وإعداد الفواتير الجديدة (POS)', desc: 'إنشاء وحفظ وطباعة القوائم' },
                  { key: 'canAddNewProduct' as const, label: 'إضافة مواد جديدة للمخزن', desc: 'إدخال المواد وتحديد أسعارها' },
                  { key: 'canViewCostPrice' as const, label: 'عرض أسعار التكلفة والشراء', desc: 'السماح برؤية سعر رأس المال في الجداول ونوافذ التعديل' },
                  { key: 'canReceiveDebtPayment' as const, label: 'تسجيل تسديد ديون الزبائن', desc: 'استلام دفعات من الزبائن وتخفيض ديونهم' },
                  { key: 'canManageSuppliers' as const, label: 'الدخول لقسم الموردين', desc: 'استلام البضاعة وتسديد الموردين والمرتجع للمورد' },
                  { key: 'canAdjustStock' as const, label: 'جرد وتعديل كميات المخزن', desc: 'إضافة/إنقاص الكميات يدوياً وإجراء الجرد الدوري' },
                  { key: 'canViewEmployeeReports' as const, label: 'تقارير الموظفين', desc: 'مبيعات وتحصيل ومرتجعات كل موظف (محظور افتراضياً)' },
                  { key: 'canEndRemoteSessions' as const, label: 'إنهاء جلسات الأجهزة الأخرى', desc: 'تسجيل خروج جهاز آخر عن بُعد من شاشة الجلسات (محظور افتراضياً)' },
                  { key: 'canEditProductPrice' as const, label: 'تعديل السعر في القائمة للزبون', desc: 'تعديل سعر المادة في القائمة النشطة فقط' },
                  { key: 'canViewInvoices' as const, label: 'الدخول لسجل الفواتير ومعاينة القوائم', desc: 'معاينة وطباعة القوائم السابقة دون تعديل' },
                  { key: 'canAccessInventory' as const, label: 'الدخول لقسم المواد والمخزون', desc: 'معاينة الأصناف وجرد الكميات' },
                  { key: 'canReturnInvoice' as const, label: 'استعادة الفواتير وإرجاع المواد للمخزن', desc: 'إرجاع القوائم (محظور افتراضياً للموظف)' },
                  { key: 'canEditInvoice' as const, label: 'تعديل القوائم', desc: 'تعديل مواد وكميات وأسعار القوائم المحفوظة (محظور افتراضياً للموظف)' },
                  { key: 'canDeleteInvoice' as const, label: 'حذف القوائم نهائياً', desc: 'حذف سجلات الفواتير (محظور افتراضياً للموظف)' },
                  { key: 'canDeleteProduct' as const, label: 'حذف مادة من المخزن', desc: 'حذف صنف نهائياً من قائمة المواد (محظور افتراضياً للموظف)' },
                  { key: 'canViewCustomers' as const, label: 'الدخول لسجل الزبائن وحسابات الديون', desc: 'رؤية كشوفات الديون (محظور افتراضياً)' },
                  { key: 'canViewReports' as const, label: 'الدخول لسجل الأرباح والتقارير المالية', desc: 'أرباح المتجر ورأس المال (محظور افتراضياً)' },
                  { key: 'canManageAccounting' as const, label: 'تعديل المحاسبة (قيود ومستندات ورواتب وأقساط)', desc: 'من يملك التقارير يرى المحاسبة دائمًا؛ هذا الخيار يسمح له بالتعديل أيضًا' },
                  { key: 'canManageExpenses' as const, label: 'تعديل المصروفات (إضافة وتعديل وحذف)', desc: 'من يملك التقارير يرى المصروفات دائمًا؛ هذا الخيار يسمح له بالتعديل أيضًا' },
                  { key: 'canAccessShifts' as const, label: 'الدخول لسجل وتبويب الشفتات', desc: 'معاينة شفتات العمل ومبيعاتها وقوائمها' },
                  { key: 'canManageShifts' as const, label: 'بدء وإنهاء الشفتات', desc: 'تشغيل مؤقت الشفت وإنهائه' },
                  { key: 'canConfigureShifts' as const, label: 'إعداد قوالب الشفتات', desc: 'إضافة وتعديل الشفتات المعدّة مسبقاً ورموزها' },
                  { key: 'canAccessSettings' as const, label: 'الدخول لشاشة الإعدادات العامة', desc: 'إعدادات النظام والنسخ الاحتياطي (محظور افتراضياً)' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className={`flex items-start gap-3 p-2.5 rounded-xl border transition cursor-pointer ${
                      employeePermissions[item.key] ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-700 text-slate-900 dark:text-white' : 'bg-slate-50 dark:bg-[#070e1b] border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!!employeePermissions[item.key]}
                      onChange={(e) =>
                        setEmployeePermissions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
                    />
                    <div className="flex-1">
                      <div className="text-xs font-bold leading-tight flex items-center justify-between">
                        <span>{item.label}</span>
                        <span className={`text-[10px] px-1.5 py-0.2 rounded font-bold ${
                          employeePermissions[item.key] ? 'text-emerald-700 bg-emerald-100 dark:bg-emerald-900 dark:text-emerald-200' : 'text-slate-500 bg-slate-200 dark:bg-slate-800'
                        }`}>
                          {employeePermissions[item.key] ? 'مسموح' : 'محظور'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{item.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* صلاحيات المشرف */}
            <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4 transition-colors">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">صلاحيات جلسة المشرف المعتمد</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSupervisorPermissions({ ...DEFAULT_SUPERVISOR_PERMISSIONS })}
                  className="text-[11px] text-blue-700 dark:text-blue-400 font-bold underline cursor-pointer"
                >
                  استعادة الضبط
                </button>
              </div>

              <div className="space-y-2.5">
                {[
                  { key: 'canSell' as const, label: 'البيع وإعداد الفواتير الجديدة (POS)', desc: 'إنشاء وحفظ وطباعة القوائم' },
                  { key: 'canAddNewProduct' as const, label: 'إضافة مواد جديدة للمخزن', desc: 'إدخال المواد وتعديل أسعارها' },
                  { key: 'canViewCostPrice' as const, label: 'عرض أسعار التكلفة والشراء', desc: 'السماح برؤية سعر رأس المال في الجداول ونوافذ التعديل' },
                  { key: 'canReceiveDebtPayment' as const, label: 'تسجيل تسديد ديون الزبائن', desc: 'استلام دفعات من الزبائن وتخفيض ديونهم' },
                  { key: 'canManageSuppliers' as const, label: 'الدخول لقسم الموردين', desc: 'استلام البضاعة وتسديد الموردين والمرتجع للمورد' },
                  { key: 'canAdjustStock' as const, label: 'جرد وتعديل كميات المخزن', desc: 'إضافة/إنقاص الكميات يدوياً وإجراء الجرد الدوري' },
                  { key: 'canViewEmployeeReports' as const, label: 'تقارير الموظفين', desc: 'مبيعات وتحصيل ومرتجعات كل موظف (محظور افتراضياً)' },
                  { key: 'canEndRemoteSessions' as const, label: 'إنهاء جلسات الأجهزة الأخرى', desc: 'تسجيل خروج جهاز آخر عن بُعد من شاشة الجلسات (محظور افتراضياً)' },
                  { key: 'canEditProductPrice' as const, label: 'تعديل السعر في القائمة للزبون', desc: 'تعديل سعر المادة في القائمة النشطة' },
                  { key: 'canViewInvoices' as const, label: 'الدخول لسجل الفواتير ومعاينة القوائم', desc: 'معاينة وطباعة القوائم' },
                  { key: 'canReturnInvoice' as const, label: 'استعادة الفواتير وإرجاع المواد للمخزن', desc: 'إلغاء البيع واسترجاع البضاعة' },
                  { key: 'canEditInvoice' as const, label: 'تعديل القوائم', desc: 'تعديل مواد وكميات وأسعار القوائم المحفوظة' },
                  { key: 'canViewCustomers' as const, label: 'الدخول لسجل الزبائن وحسابات الديون', desc: 'متابعة حسابات الزبائن' },
                  { key: 'canAccessInventory' as const, label: 'الدخول لقسم المواد والمخزون', desc: 'معاينة المخزن وجرد الأصناف' },
                  { key: 'canAccessShifts' as const, label: 'الدخول لسجل وتبويب الشفتات', desc: 'معاينة شفتات العمل ومبيعاتها وقوائمها' },
                  { key: 'canManageShifts' as const, label: 'بدء وإنهاء الشفتات', desc: 'تشغيل مؤقت الشفت وإنهائه' },
                  { key: 'canConfigureShifts' as const, label: 'إعداد قوالب الشفتات', desc: 'إضافة وتعديل الشفتات المعدّة مسبقاً ورموزها' },
                  { key: 'canDeleteInvoice' as const, label: 'حذف القوائم نهائياً', desc: 'حذف سجلات الفواتير نهائياً' },
                  { key: 'canDeleteProduct' as const, label: 'حذف مادة من المخزن', desc: 'حذف صنف نهائياً من قائمة المواد (محظور افتراضياً للمشرف)' },
                  { key: 'canViewReports' as const, label: 'الدخول لسجل الأرباح والتقارير المالية', desc: 'أرباح المتجر ورأس المال' },
                  { key: 'canManageAccounting' as const, label: 'تعديل المحاسبة (قيود ومستندات ورواتب وأقساط)', desc: 'من يملك التقارير يرى المحاسبة دائمًا؛ هذا الخيار يسمح له بالتعديل أيضًا' },
                  { key: 'canManageExpenses' as const, label: 'تعديل المصروفات (إضافة وتعديل وحذف)', desc: 'من يملك التقارير يرى المصروفات دائمًا؛ هذا الخيار يسمح له بالتعديل أيضًا' },
                  { key: 'canAccessSettings' as const, label: 'الدخول لشاشة الإعدادات العامة', desc: 'إعدادات النظام والنسخ الاحتياطي' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className={`flex items-start gap-3 p-2.5 rounded-xl border transition cursor-pointer ${
                      supervisorPermissions[item.key] ? 'bg-blue-50/60 dark:bg-blue-950/20 border-blue-200 dark:border-blue-700 text-slate-900 dark:text-white' : 'bg-slate-50 dark:bg-[#070e1b] border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!!supervisorPermissions[item.key]}
                      onChange={(e) =>
                        setSupervisorPermissions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="mt-0.5 rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                    />
                    <div className="flex-1">
                      <div className="text-xs font-bold leading-tight flex items-center justify-between">
                        <span>{item.label}</span>
                        <span className={`text-[10px] px-1.5 py-0.2 rounded font-bold ${
                          supervisorPermissions[item.key] ? 'text-blue-700 bg-blue-100 dark:bg-blue-900 dark:text-blue-200' : 'text-slate-500 bg-slate-200 dark:bg-slate-800'
                        }`}>
                          {supervisorPermissions[item.key] ? 'مسموح' : 'محظور'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{item.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-[#070e1b] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
            <button
              type="button"
              onClick={handleSaveSessionsOnly}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
            >
              حفظ وتثبيت إعدادات وصلاحيات الجلسات
            </button>
          </div>
          </>)}
        </>
      )}

      {/* النوافذ المنبثقة */}
      <ExportBackupModal isOpen={isExportModalOpen} onClose={() => setIsExportModalOpen(false)} />
      {isInvoiceArchiveOpen && <InvoiceArchiveModal onClose={() => setIsInvoiceArchiveOpen(false)} />}
      <WipeProductsModal isOpen={isWipeModalOpen} onClose={() => setIsWipeModalOpen(false)} />
      <DuplicateProductsModal isOpen={isDuplicatesModalOpen} onClose={() => setIsDuplicatesModalOpen(false)} />
      <ActiveSessionsModal isOpen={isActiveSessionsModalOpen} onClose={() => setIsActiveSessionsModalOpen(false)} />
      {savedSuccess && (
        <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-md flex items-center justify-center p-4" dir="rtl" onClick={closeSavedModal}>
          <div className="bg-white dark:bg-[#0b1728] border border-emerald-300 dark:border-emerald-500/40 rounded-2xl shadow-2xl px-8 py-7 text-center max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center mb-3">
              <Check className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <h3 className="text-base font-black text-slate-900 dark:text-white mb-4">تم حفظ الإعدادات بنجاح</h3>
            <div className="flex flex-col gap-2">
              <button type="button" data-testid="saved-ok" onClick={closeSavedModal} className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition">حسناً</button>
              <button type="button" data-testid="saved-undo" onClick={undoSave} className="px-6 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold cursor-pointer transition">↶ تراجع عن هذا الحفظ</button>
              <button type="button" data-testid="saved-home" onClick={goHomeAfterSave} className="px-6 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer transition">الرجوع إلى القائمة الرئيسية (نقطة البيع)</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SettingsView;

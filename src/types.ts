export type SaleType = 'direct' | 'credit';
export type PriceType = 'retail' | 'wholesale' | 'superWholesale' | 'special';
export type InvoiceStatus = 'paid' | 'partial' | 'unpaid' | 'returned' | 'partially_returned';

export interface StoreFeatures {
  enableDirectPrint: boolean;
  enableCustomerPriceChecker: boolean;
  enableShifts: boolean;
  enableSalesReps: boolean;
  enableModernDesign: boolean;
  allowedRoles: {
    admin: boolean;
    supervisor: boolean;
    employee: boolean;
  };
}

export const DEFAULT_STORE_FEATURES: StoreFeatures = {
  enableDirectPrint: true,
  enableCustomerPriceChecker: true,
  enableShifts: true,
  enableSalesReps: true,
  enableModernDesign: true,
  allowedRoles: {
    admin: true,
    supervisor: true,
    employee: true,
  },
};

export interface Product {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  retailPrice: number;
  wholesalePrice: number;
  /** جملة الجملة (اختياري) */
  superWholesalePrice?: number;
  /** السعر الخاص (اختياري) */
  specialPrice?: number;
  stock: number;
  piecesPerCarton?: number;
  /** تتبع كل وحدة برقم تسلسلي (IMEI / Serial): الأرقام المتاحة للبيع في serials */
  trackSerials?: boolean;
  serials?: string[];
  /** باركودات إضافية للمادة نفسها (الباركود الأساسي في code) */
  extraCodes?: string[];
  /** اسم الفئة الوسطية (الافتراضي «درزن»): مثل علبة، باكيت، شد... */
  dozenLabel?: string;
  /** فئة وسطية اختيارية (درزن): عدد القطع في الدرزن؛ 0/غير موجود = معطّلة */
  piecesPerDozen?: number;
  /** فئة وسطية ثانية اختيارية (مثل علبة): للجرد وإدخال الرصيد فقط حالياً */
  dozenLabel2?: string;
  piecesPerDozen2?: number;
  /** وحدة البيع الافتراضية عند مسح الباركود (الافتراضي: قطعة) */
  scanUnit?: 'piece' | 'dozen' | 'carton';
  /** وحدة البيع عند الضغط على المادة بالفأرة/اللمس؛ إن لم تُحدد تتبع وحدة المسح (توافق مع المواد القديمة) */
  clickUnit?: 'piece' | 'dozen' | 'carton';
  /** عند المسح/الضغط بوحدة كرتون أو فئة وسطية: تُضاف كعدد قطع (مثلاً 12 قطعة) بدل وحدة واحدة */
  /** المواد الوزنية: كمية الإضافة بالغرام عند الضغط/المسح (الافتراضي 1000 = كيلو) */
  clickWeightGrams?: number;
  scanWeightGrams?: number;
  scanAsPieces?: boolean;
  clickAsPieces?: boolean;
  minStock: number;
  isWeighted?: boolean;
  itemCount?: number;
  notes?: string;
  /** تاريخ الإنتاج وتاريخ انتهاء الصلاحية (YYYY-MM-DD) — اختياري، يُفعَّل من الإعدادات */
  productionDate?: string;
  expiryDate?: string;
  /** دفعات المخزون بتواريخ صلاحية مختلفة (الأقدم أولاً) */
  expiryBatches?: ExpiryBatch[];
  /** عملة إدخال الأسعار: الدولار يُحفظ في usdPrices وتُحسب أسعار الدينار منه بسعر التصريف */
  priceCurrency?: 'IQD' | 'USD';
  usdPrices?: { cost: number; retail: number; wholesale: number; superWholesale?: number; special?: number };
  ownerUid?: string;
  /** سجل الإضافات على المخزون (شراء/تعديل) لعرض تاريخ حركة المادة */
  purchaseLog?: StockLogEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ExpiryBatch {
  id: string;
  /** عدد القطع المسجّلة عند الإدخال (يُخصم منها الأقدم أولاً حسب المخزون الحالي) */
  qty: number;
  productionDate?: string;
  expiryDate?: string;
  addedAt: string;
}

export interface StockLogEntry {
  id: string;
  date: string;
  /** عدد القطع (موجب دائماً) */
  qty: number;
  /** purchase: شراء/إضافة مخزون، adjust: تنقيص يدوي */
  type: 'purchase' | 'adjust' | 'price';
  note?: string;
  /** سعر تكلفة الشراء وقت هذه الحركة */
  costPrice?: number;
  /** سعر التكلفة السابق إذا تغيّر في هذه الحركة */
  prevCostPrice?: number;
  /** سعر البيع (مفرد) الجديد وسابقه، عند تغيير السعر بدون تغيير كمية */
  salePrice?: number;
  prevSalePrice?: number;
  /** تاريخ الإنتاج وانتهاء الصلاحية للكمية المضافة في هذه الحركة */
  productionDate?: string;
  expiryDate?: string;
}

export type Item = Product;

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  totalDebt: number;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  telegramCode?: string;
  /** رمز الزبون الخاص لقارئ الأسعار المتقدم (فريد داخل المتجر) */
  reserveCode?: string;
  telegramLinked?: boolean;
  /** رقم واتساب الزبون (إن اختلف عن رقم الهاتف) */
  whatsappPhone?: string;
  /** تجهيز رسالة واتساب تلقائياً عند كل حركة دين لهذا الزبون */
  whatsappAuto?: boolean;
  /** تاريخ الميلاد (YYYY-MM-DD) والعمر يُحسب منه */
  birthDate?: string;
  /** رصيد نقاط الولاء (يدعم الكسور) */
  loyaltyPoints?: number;
}

export interface InvoiceItem {
  productId: string;
  productName: string;
  name?: string;
  code: string;
  unit: string;
  priceType: PriceType;
  unitType?: 'piece' | 'carton';
  piecesPerCarton?: number;
  /** سطر مباع بالفئة الوسطية: يُخزَّن unitType='carton' وpiecesPerCarton=عدد قطع الدرزن، وهذا الحقل للتسمية فقط */
  packLabel?: string;
  deductedPieces?: number;
  costPrice: number;
  unitPrice: number;
  quantity: number;
  isWeighted?: boolean;
  weightGrams?: number;
  returnedQuantity?: number;
  /** الأرقام التسلسلية المباعة في هذا السطر، وما أُرجع منها */
  serials?: string[];
  returnedSerials?: string[];
  total: number;
  isCustomPrice?: boolean;
  notes?: string;
  isGift?: boolean;
  // ---- العروض والخصومات ----
  discount?: number;          // مبلغ الخصم الإجمالي على هذا السطر (دينار)
  discountIsOffer?: boolean;  // الخصم ناتج عن عرض (مثل 2+1 داخل الكمية) وليس خصماً عادياً
  giftQty?: number;           // عدد القطع المجانية المذكورة في عمود «هدية»
  manualDisc?: { mode: 'percent' | 'amount'; value: number }; // خصم يدوي على السطر (مساعد الخصم) — يُحسب عند العرض/الحفظ
  manualGift?: number;        // هدية يدوية على السطر بوحدة السطر (تنقص من مبلغه وتبقى في عمود «هدية»)
  hiddenFromPrint?: boolean;  // سطر هدية لا يُطبع (يُخصم من المخزن فقط)
  promoLabel?: string;        // وصف العرض/الخصم المطبق
}

export interface ReturnedItemRecord {
  id: string;
  productId: string;
  productName: string;
  code: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  refundAmount: number;
  reason: string;
  notes?: string;
  returnedAt: string;
  returnedBy?: string;
}

export type TelegramEventKey =
  | 'invoiceSold'
  | 'creditSale'
  | 'debtPayment'
  | 'manualDebt'
  | 'paymentVoided'
  | 'manualDebtDeleted'
  | 'invoiceDeleted'
  | 'invoiceReturnedFull'
  | 'invoiceReturnedPartial'
  | 'invoiceEdited'
  | 'productAdded'
  | 'productEdited'
  | 'productDeleted'
  | 'customerAdded'
  | 'customerDeleted'
  | 'shiftStarted'
  | 'shiftEnded'
  | 'repChanges'
  | 'trashRestored';

export interface TelegramSettings {
  enabled: boolean;
  /** رمز ربط المتجر الذي يرسله صاحب المتجر إلى البوت (ST-XXXXXXXX) */
  code: string;
  /** سرّ المتجر لمصادقة الطلبات على دالة التليجرام */
  secret: string;
  linked: boolean;
  linkedChats?: number;
  linkedAt?: string;
  botUsername?: string;
  events: Partial<Record<TelegramEventKey, boolean>>;
  includeItems: boolean;
  includeProfit: boolean;
  customerNotifications: boolean;
  /** النسخ الاحتياطي اليومي إلى تليجرام */
  backup?: TelegramBackupSettings;
  /** ملخص نهاية اليوم برسالة واحدة */
  summary?: { enabled: boolean; hour: number; items: Record<string, boolean>; lastDate?: string };
  /** مجموعة صور المواد على تليجرام */
  imgCode?: string;
  imgLinked?: boolean;
}

export interface TelegramBackupSettings {
  enabled: boolean;
  /** ساعة الإرسال اليومية (0-23) */
  hour: number;
  /** الهاشتاق الذي يوضع على كل نسخة للبحث عنها */
  hashtag: string;
  /** إخراج الفواتير الأقدم من 6 أشهر من المزامنة السحابية بعد نجاح النسخة (تبقى في الأرشيف المحلي وفي نسخ تليجرام) */
  archiveOld: boolean;
  /** تاريخ آخر نسخة ناجحة YYYY-MM-DD */
  lastDate?: string;
}

export interface SalesRep {
  id: string;
  name: string;
  phone: string;
  commissionRate: number;
  commissionType: 'percentage_profit' | 'percentage_sales' | 'fixed_per_invoice' | 'fixed_per_piece';
  showOnInvoice: boolean;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
  telegramCode?: string;
  telegramLinked?: boolean;
  /** تاريخ آخر تصفية: الأرباح تُحسب من القوائم بعد هذا التاريخ */
  settledAt?: string;
  settlements?: RepSettlement[];
}

export interface RepSettlement {
  id: string;
  date: string;
  amount: number;
  invoiceCount: number;
  qty: number;
  sales: number;
}

/** شركة/طريقة دفع إلكتروني (سوبر كي، القاصة...) باسم وأيقونة */
export interface EPayMethod { id: string; name: string; icon?: string }

/** وارد (دخل إضافي غير المبيعات): مال قديم، دفعة، إيراد جانبي... */
export interface IncomeEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  category: string;
  description?: string;
  amount: number;
  /** none = لا يدخل الأرباح · full = كله ربح · partial = جزء منه ربح (والباقي رأس مال/سعر شراء) */
  profitMode: 'none' | 'full' | 'partial';
  /** قيمة الربح عند profitMode = partial */
  profitAmount?: number;
  /** دخل إلى صندوق الشفت: يُضاف إلى النقد المتوقع في الدرج */
  shiftId?: string;
  shiftNumber?: number;
  /** false = لم يدخل الدرج (مثلاً حوالة) فلا يُضاف لنقد الشفت */
  toCash?: boolean;
  createdAt: string;
}

export interface Invoice {
  id: string;
  showDiscountColumn?: boolean;
  showGiftColumn?: boolean;
  storeCode?: string;
  seal?: string;
  ownerUid?: string;
  invoiceNumber: string;
  type: SaleType;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  total: number;
  paidAmount: number;
  remainingAmount: number;
  previousDebt: number;
  currentTotalDebt: number;
  /** true إذا أُضيف باقي هذه القائمة إلى رصيد دين الزبون عند إنشائها */
  debtApplied?: boolean;
  paymentDueDate?: string;
  status: InvoiceStatus;
  notes?: string;
  /** ملاحظة خاصة بالوصل (تحل محل ملاحظة التذييل الافتراضية عند الطباعة، وتظهر داخلياً في السجلات) */
  specialNote?: string;
  date: string;
  createdAt?: string;
  updatedAt?: string;
  totalCost: number;
  netProfit: number;
  shiftId?: string;
  returnedItems?: ReturnedItemRecord[];
  totalReturnedAmount?: number;
  isPartiallyReturned?: boolean;
  salesRepId?: string;
  salesRepName?: string;
  salesRepCommission?: number;
  storeNetProfit?: number;
  showRepOnInvoice?: boolean;
  editedAt?: string;
  editLog?: { date: string; by: string; summary: string }[];
  /** بيع بدفع إلكتروني (لا يدخل نقد الدرج) */
  paymentMethod?: EPayMethod;
  /** نقاط الولاء المستخدمة في هذه القائمة وقيمتها بعملة المتجر (تدخل ضمن المدفوع لكنها ليست نقداً) */
  loyaltyPoints?: number;
  loyaltyAmount?: number;
  /** نقاط كسبها الزبون من هذه القائمة */
  loyaltyEarned?: number;
}

export interface UpdateInvoiceInput {
  items: InvoiceItem[];
  type: SaleType;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  date?: string;
  discount: number;
  paidAmount: number;
  paymentDueDate?: string;
  notes?: string;
  salesRepId?: string;
  specialNote?: string;
}

export interface POSDraftOrder {
  id: string;
  orderNumber: number;
  cartItems: InvoiceItem[];
  saleType: SaleType;
  globalPriceType: PriceType;
  selectedCustomerId: string;
  customCustomerName: string;
  customerPhone: string;
  discount: number;
  /** طريقة إدخال خصم القائمة: مبلغ ثابت أو نسبة مئوية (القيمة في discount) */
  discountMode?: 'amount' | 'percent';
  paidAmount: number;
  dueDate: string;
  notes: string;
  /** ملاحظة خاصة بهذا الوصل: تُطبع بدل ملاحظة التذييل الافتراضية إن كُتبت، وتظهر كملاحظة داخلية في السجلات */
  specialNoteOn?: boolean;
  specialNote?: string;
  updatedAt: string;
  selectedSalesRepId?: string;
  showRepOnInvoice?: boolean;
  /** دفع إلكتروني مُختار لهذا الوصل (يُسجَّل على الفاتورة النقدية) */
  paymentMethod?: EPayMethod;
  /** نقاط ولاء مستخدمة في هذا الوصل وللزبون المحدد */
  loyaltyPoints?: number;
  loyaltyCustomerId?: string;
}

export interface ShiftItemSold {
  productId: string;
  productName: string;
  code: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  totalSales: number;
  totalCost: number;
  totalProfit: number;
}

export interface Shift {
  id: string;
  shiftNumber: number;
  startTime: string;
  endTime?: string;
  status: 'active' | 'closed';
  storeUid?: string;
  storeId?: string;
  operatorId?: string;
  supervisorId?: string;
  openedBy: {
    uid: string;
    name: string;
    role: SessionRole;
  };
  closedBy?: {
    uid: string;
    name: string;
    role: SessionRole;
  };
  startingCash?: number;
  invoicesCount: number;
  invoicesIds: string[];
  totalSales: number;
  totalPaid: number;
  totalRemaining: number;
  /** الدين المستلم خلال الشفت (تسديدات + زيادة مدفوعة) — ليس من المبيعات */
  debtCollected?: number;
  /** مجموع المبيعات المدفوعة إلكترونياً (لا تدخل نقد الدرج) وتفصيلها حسب الشركة */
  ePayTotal?: number;
  /** مجموع ما سُدِّد بنقاط الولاء (لا يدخل الدرج) وعدد النقاط */
  loyaltyTotal?: number;
  loyaltyPointsUsed?: number;
  ePayBreakdown?: { id: string; name: string; icon?: string; amount: number }[];
  /** الواردات: ما دخل الدرج نقداً، ومجموعها، وجزء الربح منها */
  incomeCash?: number;
  incomeTotal?: number;
  incomeProfit?: number;
  totalCost: number;
  totalProfit: number;
  itemsSold: ShiftItemSold[];
  presetShiftId?: string;
  presetShiftName?: string;
  sessionId?: string;
  deviceId?: string;
  deviceName?: string;
  deviceType?: 'desktop' | 'mobile' | 'tablet';
  notes?: string;
  createdAt: string;
}

export interface DeviceSession {
  id: string;
  deviceId: string;
  userId: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  os: string;
  browser: string;
  location: string;
  ip?: string;
  isCurrentDevice?: boolean;
  lastActive: string;
  activeShiftId?: string | null;
  activeShiftName?: string | null;
  createdAt: string;
  /** android | windows | web: نوع التطبيق الذي سُجّلت منه الجلسة */
  platform?: 'android' | 'windows' | 'web';
  /** إصدار التطبيق الذي كتب الجلسة، وsupportsDelta=true يعني أنه يفهم نظام التغييرات (الإصدار 2.5.0 فما فوق). الغائب = إصدار أقدم */
  appVersion?: string;
  supportsDelta?: boolean;
  /** أنهى المالك هذه الجلسة عن بُعد ولم يتصل الجهاز بعد ليخرج بنفسه */
  terminated?: boolean;
  terminatedAt?: string;
}

export interface DuplicateProductGroup {
  id: string;
  matchType: 'barcode' | 'exact_details' | 'name_price' | 'both';
  matchLabel: string;
  matchKey: string;
  primaryItem: Product;
  duplicateItems: Product[];
  allProducts: Product[];
  isBarcodeMatch?: boolean;
  isExactMatch?: boolean;
  isNamePriceMatch?: boolean;
}

export interface PresetShift {
  id: string;
  name: string;
  code: string;
  /** هاش PBKDF2 للكود (الخطوة 1: يُكتب بجانب code النصي ولا يُستعمل في التحقق ما دام النص موجودًا؛ الخطوة 2 لاحقًا: يُمسح النص ويبقى الهاش) */
  codeHash?: string;
  /** اسم الكاشير الذي يعمل على هذا الشفت (يظهر في القوائم وشريط الشفت) */
  cashierName?: string;
  notes?: string;
  /** قيود صلاحيات هذا الشفت: false = مغلقة. لا يمكن فتح ما هو مغلق في صلاحيات الموظف (تتبع الدور). */
  permissions?: Partial<RolePermissions>;
  createdAt: string;
  createdBy?: string;
}

export interface StoreSupervisor {
  id: string;
  name: string;
  pin: string;
  canConfigureShifts?: boolean;
  permissions?: Partial<RolePermissions>;
  /** بصمات مسجلة للمشرف (WebAuthn) */
  /** بصمة وجه المشرف (128 رقماً) */
  faceDesc?: number[];
  biometrics?: { id: string; publicKey?: string; alg?: number; label?: string; createdAt: string }[];
  createdAt: string;
  /** آخر تعديل: عند الدمج تفوز النسخة الأحدث */
  updatedAt?: string;
}

export type PromotionKind = 'discount' | 'qty_discount' | 'bonus_same' | 'bonus_other' | 'nth_free';

export interface LoyaltySettings {
  enabled: boolean;
  /** الشكل الكلاسيكي: تظهر نافذة النقاط عند الحفظ إن بلغ رصيد الزبون هذا العدد */
  promptMin?: number;
  /** الكسب حسب المبيعات أو حسب الربح */
  earnBy: 'sales' | 'profit';
  /** كل هذا المبلغ (بعملة المتجر) ... */
  earnStep: number;
  /** ... يمنح هذا العدد من النقاط */
  earnPoints: number;
  /** قيمة النقطة الواحدة عند الصرف */
  pointValue: number;
  pointCurrency: 'store' | 'USD';
}

export interface Promotion {
  id: string;
  kind: PromotionKind;
  productId: string;
  productName?: string;
  /** عرض على عدة مواد مختلفة: تُحسب كمياتها مجتمعة (الأول هو productId) */
  productIds?: string[];
  productNames?: string[];
  active: boolean;             // تشغيل/إيقاف يدوي
  startDate?: string;          // YYYY-MM-DD (فارغ = من الآن)
  endDate?: string;            // YYYY-MM-DD (فارغ = حتى الإيقاف أو الحذف)
  discountType?: 'percent' | 'amount';
  /** للخصم حسب الكمية بمبلغ ثابت: لكل قطعة أو مرة واحدة على المادة */
  discountScope?: 'per_piece' | 'total';
  /** للخصم حسب الكمية: true/غير موجود = يُطبَّق لكل مجموعة كاملة (عرض الباقات)، false = على كل القطع متى بلغ العدد */
  discountRepeat?: boolean;
  discountValue?: number;      // نسبة مئوية، أو مبلغ لكل قطعة (لكل كغم للمواد الموزونة)
  buyQty?: number;             // اشترِ N
  getQty?: number;             // احصل على M مجاناً
  rewardProductId?: string;    // للعرض من مادة أخرى
  rewardProductName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInvoiceInput {
  /** نقاط ولاء يريد الزبون صرفها من هذه القائمة */
  loyaltyPoints?: number;
  showDiscountColumn?: boolean;
  showGiftColumn?: boolean;
  type: SaleType;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  items: InvoiceItem[];
  discount: number;
  paidAmount: number;
  /** مبلغ مدفوع زيادة عن قيمة القائمة: يُخصم من دين الزبون القديم (قد يصير رصيده سالباً) */
  extraPaid?: number;
  paymentDueDate?: string;
  notes?: string;
  specialNote?: string;
  salesRepId?: string;
  salesRepName?: string;
  salesRepCommission?: number;
  storeNetProfit?: number;
  showRepOnInvoice?: boolean;
  paymentMethod?: EPayMethod;
  /** المخزون خُصم مسبقاً (حجز مقبول): لا يُخصم مرة ثانية */
  skipStock?: boolean;
  reservationId?: string;
}

/** دين مضاف يدوياً على زبون بمبلغ محدد (ليس من مشتريات) */
export interface CustomerDebtEntry {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  date: string;
  notes?: string;
  receiptNumber: string;
  /** اسم الموظف الذي أضاف الدين */
  employee?: string;
}

export interface PaymentRecord {
  id: string;
  /** سند ملغى (يُعاد دينه للزبون ويُستثنى من الكشوف والتقارير) */
  voided?: boolean;
  voidedAt?: string;
  customerId: string;
  customerName: string;
  amount: number;
  date: string;
  notes?: string;
  receiptNumber: string;
  /** تسديد قوائم محددة: المبلغ الموزَّع على كل قائمة (يُعاد عند إلغاء السند) */
  allocations?: PaymentAllocation[];
  /** اسم الموظف الذي استلم التسديد */
  employee?: string;
  /** استُلم المبلغ نقداً في فرع آخر (لا يدخل درج هذا المحل) */
  viaBranch?: string;
}

export interface PaymentAllocation { invoiceId: string; invoiceNumber: string; amount: number }


/** ===== مصمم القائمة المطبوعة ===== */
export interface InvoiceDesign {
  showSeals?: boolean; showInfoBar?: boolean; showSealCode?: boolean; showSignatures?: boolean; showTableNumbers?: boolean;
  signReceiver?: string; signSeller?: string;
  labels?: { number?: string; date?: string; customer?: string; rep?: string; sealCode?: string; notes?: string };
  cols?: Record<string, string | undefined>;
  /** أعمدة محذوفة من الجدول، وعرض كل عمود بالنسبة المئوية */
  colHidden?: string[];
  colWidth?: Record<string, number>;
  /** ترتيب شريط المعلومات والجدول */
  order?: ('info' | 'table')[];
  /** عكس جهتي «الملاحظات» و«المجاميع» أسفل القائمة */
  swapBottom?: boolean;
  /** تنسيق حر لكل قسم: إزاحة بالسحب ولون وخلفية وحجم خط وخط وإخفاء */
  blocks?: Record<string, { dx?: number; dy?: number; color?: string; bg?: string; size?: string; font?: string; hidden?: boolean }>;
  /** خط القائمة كلها */
  font?: string;
  /** ترتيب أعمدة الجدول (يُسحب في المحرر) */
  colOrder?: string[];
  /** شعار صغير داخل الترويسة، وصورة ترويسة كاملة تستبدلها إن فُعّل headerImageOnly */
  logo?: string; headerImage?: string; headerImageOnly?: boolean;
}

/** ===== المحاسبة ===== */
export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export interface Account { id: string; code: string; name: string; type: AccountType; parentId?: string; system?: boolean; isGroup?: boolean }
export interface JournalLine { accountId: string; debit: number; credit: number; note?: string; costCenter?: string }
export interface JournalEntry {
  id: string; date: string; description: string;
  /** manual: قيد يدوي · receipt: سند قبض · payment: سند صرف · auto*: مولَّد تلقائياً (لا يُخزَّن) */
  kind: 'manual' | 'receipt' | 'payment' | 'auto';
  number?: string; source?: string; ref?: string;
  lines: JournalLine[]; createdAt?: string; by?: string;
}
export interface Employee { id: string; name: string; salary: number; role?: string; active?: boolean;
  phone?: string; phone2?: string; address?: string; area?: string; age?: number; nationalId?: string; hireDate?: string; notes?: string;
  /** صور المستمسكات (هوية، بطاقة سكن...) مضغوطة */ docs?: { id: string; label: string; img: string }[];
  /** صورة شخصية */ photo?: string;
  /** رمز الحضور السري (فريد داخل المتجر) */ code?: string;
  /** معرّف بصمة الجهاز (WebAuthn) */ credId?: string;
  /** بصمة الوجه (128 رقماً) */ faceDesc?: number[];
  /** وقت بدء الدوام HH:mm وسماح التأخير بالدقائق */ shiftStart?: string; graceMin?: number }
export interface BonusType { id: string; name: string; amount: number; kind: 'fixed' | 'percent'; rule: 'manual' | 'attendance_perfect' | 'no_late' | 'rating'; active?: boolean; notes?: string }
export interface EmpBonus { id: string; empId: string; typeId?: string; name: string; amount: number; date: string; note?: string }
export interface PayrollLine { empId: string; name: string; base: number; bonus: number; deduction: number; net: number }
export interface PayrollRun { id: string; month: string; date: string; lines: PayrollLine[]; net: number; paid: number; later?: { date: string; amount: number }[]; notes?: string }
export interface InstallmentItem { n: number; due: string; amount: number; paidAt?: string }
export interface InstallmentPlan { id: string; customerId: string; customerName: string; total: number; count: number; startDate: string; everyDays: number; items: InstallmentItem[]; notes?: string; createdAt: string }
export interface CurrencyCfg { code: string; symbol: string; rate: number }
export interface CheckEntry { id: string; kind: 'in' | 'out'; number: string; bank?: string; party: string; amount: number; issueDate: string; dueDate: string; status: 'pending' | 'cleared' | 'bounced' | 'cancelled'; counter: string; clearedAt?: string; notes?: string }
export interface FixedAsset { id: string; name: string; cost: number; date: string; lifeYears: number; salvage: number; payAcc: string; sold?: boolean }
export interface CostCenter { id: string; name: string }
export interface OrderItem { name: string; qty: number; price: number }
export interface OrderEntry { id: string; kind: 'sale' | 'purchase'; party: string; date: string; dueDate?: string; items: OrderItem[]; total: number; deposit: number; status: 'open' | 'delivered' | 'cancelled'; doneAt?: string; notes?: string }
export interface AttendanceRec { id: string; empId: string; date: string; inAt?: string; outAt?: string; absent?: boolean; notes?: string; lateMin?: number; method?: 'code' | 'finger' | 'face' | 'manual' | 'photo'; photo?: string }
export interface AccountingData { bonusTypes?: BonusType[]; empBonuses?: EmpBonus[]; orders?: OrderEntry[]; attendance?: AttendanceRec[]; sources?: Record<string, boolean>; checks?: CheckEntry[]; assets?: FixedAsset[]; centers?: CostCenter[]; expenseCenters?: Record<string, string>; employees?: Employee[]; payrolls?: PayrollRun[]; plans?: InstallmentPlan[]; currency?: CurrencyCfg; accounts?: Account[]; entries?: JournalEntry[]; autoPost?: boolean; autoOpeningStock?: boolean; seq?: number }

/** سجل إرجاع مواد بدون قائمة (إرجاع مواد صافي) */
export interface LooseReturnEntry {
  id: string;
  receiptNumber: string;
  date: string;
  customerId?: string;
  customerName?: string;
  lines: { productId: string; name: string; quantity: number; unitPrice: number; amount: number }[];
  total: number;
  debtReduction: number;
  cashRefund: number;
  prevDebt?: number;
  currentDebt?: number;
  note?: string;
  by?: string;
}

export type DeviceMode = 'desktop' | 'mobile';
export type DesktopLayoutMode = 'full' | 'partial';

export type UserRole = 'admin' | 'client';
export const ADMIN_EMAIL = 'tlfghlbtghlby@gmail.com';

export type SubscriptionType = 'trial' | 'extended' | 'monthly' | 'yearly' | 'permanent';

export interface UserProfile {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  storeName: string;
  phone?: string;
  /** تجزئة PBKDF2 لكلمة المرور (لا تُخزَّن كلمة المرور نفسها أبداً) */
  passwordHash?: string;
  /** هل للحساب كلمة مرور؟ (للعرض في لوحة الإدارة فقط) */
  hasPassword?: boolean;
  role: UserRole;
  isActive?: boolean;
  createdAt: string;
  subscriptionType?: SubscriptionType;
  trialStartDate?: string;
  trialExpiresAt?: string;
  isPermanent?: boolean;
  subscriptionNotes?: string;
  features?: StoreFeatures;
  enableShifts?: boolean;
  enableSalesReps?: boolean;
  enableSupervisor?: boolean;
  enableEmployee?: boolean;
  enableCustomerPriceChecker?: boolean;
  enableTelegram?: boolean;
  enableModernDesign?: boolean;
  enableWholesalePrice?: boolean;
  enableSpecialPrice?: boolean;
}

export type PrintFormatType = 'a4' | 'a5' | 'thermal' | 'thermal80' | 'thermal58';
export type InvoiceTemplateType = 'classic' | 'modern' | 'cashier';

export interface ModernInvoiceHeaderConfig {
  badgeText?: string;
  fontFamily?: string;
  rightBannerColor?: string;
  leftBannerColor?: string;
  activitiesText?: string;
  badgeLeftText?: string;
  badgeRightText?: string;
  centerIconType?: 'preset' | 'custom';
  centerIconPreset?: string;
  centerIconCustomUrl?: string;
  barcodeImageUrl?: string;
  showBarcode?: boolean;
  showTelegram?: boolean;
  telegramHandle?: string;
  showFacebook?: boolean;
  facebookName?: string;
  showWhatsapp?: boolean;
  whatsappNumber?: string;
  showInstagram?: boolean;
  instagramHandle?: string;
  deliveryNote?: string;
  /** رأس القائمة: مخصص (ألوان ونصوص) أو صورة جاهزة مصممة من الزبون تحل محله بالكامل */
  headerMode?: 'custom' | 'image';
  /** موضع وحجم كل عنصر في الرأس (x,y بالبكسل، s مقياس): يُضبط بالسحب في الإعدادات */
  layout?: Record<string, { x: number; y: number; s: number }>;
  // ملاحظة: الصورة نفسها تُحفظ محليًا على الجهاز فقط (IndexedDB) ولا تدخل في الإعدادات
}

export interface StoreSettings {
  storeName: string;
  ownerName: string;
  phone: string;
  address: string;
  currency: string;
  invoiceFooterNote: string;
  /** ترتيب وإظهار صفوف مجاميع الوصل المطبوع */
  invoiceTotalsLayout?: { order: string[]; hidden: string[] };
  printFormat: PrintFormatType;
  invoiceTemplate?: InvoiceTemplateType;
  /** تصميم «ورقة الكاشير» للطباعة الحرارية فقط (A4/A5 لا تتأثر) */
  thermalCashierSheet?: boolean;
  /** رأس القائمة في ورقة الكاشير (58/80): cashier (الافتراضي) | classic | modern */
  cashierHeaderStyle?: 'cashier' | 'classic' | 'modern';
  modernHeader?: ModernInvoiceHeaderConfig;
  directPrintEnabled?: boolean;
  selectedPrinterName?: string;
  printerPaperSize?: PrintFormatType | string;
  enableWholesale: boolean;
  showSuperWholesale?: boolean;
  showSpecialPrice?: boolean;
  invoiceShowCartonColumns?: boolean;
  invoiceShowPiecePrice?: boolean;
  quickQuantityEntry?: boolean;
  invertEnterShortcuts?: boolean;
  /** حقل «ملاحظة» ظاهر على كل مادة في قائمة البيع (يظهر في القائمة المطبوعة بجانب المادة). عند الإيقاف: كليك يمين على السطر ← إضافة ملاحظة */
  itemNotesField?: boolean;
  /** وضع Enter: التنقل في نقطة البيع بلوحة المفاتيح بدون ماوس */
  posKeyboardMode?: boolean;
  /** باركود غير مسجل: شريط أحمر ملفت تحت البحث مع زر إضافة وصوت تنبيه مختلف بدل النافذة الكبيرة */
  unfoundBarcodeInline?: boolean;
  /** إظهار آخر سعر بيع لهذه المادة لنفس الزبون عند إضافتها للقائمة إن اختلف عن السعر الحالي */
  showLastCustomerPrice?: boolean;
  /** واتساب: فتح تطبيق ويندوز ('app') أو واتساب ويب ('web') */
  waTarget?: 'app' | 'web';
  /** واتساب: فتح محادثة الزبون مباشرة عند كل حركة دين (للزبائن المفعّل لهم الخيار) بدل إشعار صغير */
  waAutoOpen?: boolean;
  /** واتساب: لصق ملف PDF تلقائياً في المحادثة بعد فتحها (ويندوز) */
  waAutoPaste?: boolean;
  /** شكل قائمة البيع المرسلة بالواتساب: بسيطة (افتراضي) أو قائمة A4 المطبوعة */
  waInvoiceFormat?: 'simple' | 'a4';
  /** واتساب: إرفاق كشف الحساب PDF تلقائياً عند الفتح التلقائي بعد حركة دين */
  waAttachPdf?: boolean;
  /** حاسبة الباقي (F5): اختيار فئات النقود المستلمة لمعرفة الباقي للزبون. مفعّلة افتراضياً */
  enableChangeCalculator?: boolean;
  /** مساعد الخصم/الهدية: اقتراحات (٪ أو مبلغ، قطعة أو كرتون) تحت خلية الخصم وعمود الهدية في الوضع الكلاسيكي والقائمة */
  posDiscountGiftHelper?: boolean;
  /** خصم السطر يُحسب على القطع المدفوعة فقط (بعد استبعاد الهدايا) بدل كامل الكمية */
  discountAfterGift?: boolean;
  /** إظهار خانات الملاحظة (وصل + خاصة) في شاشة البيع؛ الافتراضي مفعّل */
  showInvoiceNoteFields?: boolean;
  /** أقسام/تصنيفات المواد التي أضافها المستخدم يدوياً */
  productCategories?: string[];
  /** الموردون (الشركات) وسجل الاستلام والتسديد */
  suppliers?: Supplier[];
  supplierTxns?: SupplierTxn[];
  /** ديون أُضيفت يدوياً على الزبائن بمبلغ محدد */
  customerDebtEntries?: CustomerDebtEntry[];
  /** سجل المرتجعات التي بدون قائمة */
  looseReturns?: LooseReturnEntry[];
  /** المحاسبة: حسابات مخصصة وقيود يدوية وسندات */
  accounting?: AccountingData;
  /** المصروفات المسجلة */
  expenses?: ExpenseEntry[];
  /** هل تُخصم المصروفات من الأرباح في التقارير (الافتراضي: نعم) */
  expensesAffectProfit?: boolean;
  /** إظهار خانة المصروفات (الخصومات) في القائمة؛ الافتراضي مفعّل */
  showExpensesTab?: boolean;
  /** إظهار خانتي المحاسبة والموردين في القائمة؛ الافتراضي مفعّل */
  showAccountingTab?: boolean;
  showSuppliersTab?: boolean;
  showStaffTab?: boolean;
  /** طرق الحضور الإضافية (الافتراضي مفعّلة) */
  staffFaceOn?: boolean;
  staffFingerOn?: boolean;
  /** صفحة قارئ الأسعار للزبائن المتقدمة (حجوزات وصور وتصفح)، تتطلب تفعيل المدير */
  checkerPlus?: boolean;
  /** القارئ المتقدم: إظهار التصنيفات للزبون (المواد تظهر بعد اختيار تصنيف) */
  checkerShowCategories?: boolean;
  /** ترتيب خانات التنقل (معرّفات) — يُطبَّق على كل الأوضاع */
  navOrder?: string[];
  /** خانات التنقل المخفية */
  navHidden?: string[];
  /** خريطة معرّف المادة ← file_id صورتها على تليجرام */
  tgImageMap?: Record<string, string>;
  /** صور المواد في Storage سحابة المحل: معرّف المادة ← وقت الرفع (للتحديث)، وأساس الرابط العام */
  cloudImgMap?: Record<string, number>;
  cloudImgBase?: string;
  /** مزامنة صور المواد مع الحساب (الافتراضي مفعّل؛ عند الإطفاء تبقى الصور على الجهاز فقط) */
  imgCloudSync?: boolean;
  /** مصدر صور قارئ الأسعار: الحساب أو تليجرام (تليجرام: لا تُنزَّل إلا بالضغط) */
  /** وحدة السعر المعروضة في قائمة قارئ الأسعار لكل مستوى */
  checkerListUnits?: Record<string, 'piece' | 'dozen' | 'carton'>;
  checkerImgSource?: 'cloud' | 'telegram';
  /** شركات التوصيل (للحجوزات) */
  deliveryCompanies?: { id: string; name: string }[];
  /** رسالة تأكيد الحجز: تليجرام تلقائي / واتساب بنافذة (الافتراضي مفعّلان) */
  rsvMsgTelegram?: boolean; rsvMsgWhatsApp?: boolean;
  /** تشغيل/إيقاف طرق الحضور والدخول (الافتراضي مفعّل) */
  supFaceOn?: boolean; supFingerOn?: boolean;
  enableCheckerPlus?: boolean;
  /** داخل الخانة: المصروفات اليدوية / الثابتة */
  expensesShowManual?: boolean;
  expensesShowFixed?: boolean;
  /** قسم «الواردات» (دخل إضافي) داخل خانة المصروفات — الافتراضي: ظاهر */
  expensesShowIncome?: boolean;
  incomes?: IncomeEntry[];
  /** زر ثالث «دفع إلكتروني» في وضع زرّي النقد/الآجل + شركات الدفع */
  ePayEnabled?: boolean;
  ePayMethods?: EPayMethod[];
  /** إظهار زر «تفريغ القائمة» تحت أزرار البيع (الافتراضي: مخفي في وضع الزرّين، ظاهر في الكلاسيكي) */
  showClearCart?: boolean;
  fixedExpenses?: FixedExpense[];
  /** أسماء المواد كما تظهر عند الموردين مربوطة بمواد المخزون (قراءة الصور): مفتاح 'معرّف المورد|الاسم المنظَّف' */
  aiScanAliases?: Record<string, string>;
  /** الشكل الكلاسيكي لقائمة البيع في نقطة البيع (جدول بخطوط كالقائمة المطبوعة) */
  posClassicCart?: boolean;
  /** وضع القائمة: جدول مثل القائمة المطبوعة مع اقتراحات المواد (يُطفئ الكلاسيكي) */
  posListMode?: boolean;
  /** فصل عدد الكراتين عن عدد القطع عند الإضافة */
  separateCartonPieces?: boolean;
  /** حرف التبديل إلى مربع الكرتون */
  cartonHotkey?: string;
  enableProductExpiry?: boolean;
  /** تفعيل ميزة الأرقام التسلسلية (IMEI/Serial) للمواد */
  enableSerialNumbers?: boolean;
  enableUsdPricing?: boolean;
  /** سعر تصريف الدولار: كم دينارًا يساوي دولار واحد */
  usdRate?: number;
  trackExpiryBatches?: boolean;
  /** عدد الأيام قبل الانتهاء لإظهار تنبيه «قاربت على انتهاء الصلاحية» (الافتراضي 30) */
  expiryWarnDays?: number;
  /** ترتيب المواد في نقطة البيع: newest | oldest | alpha | alpha_desc | stock_low | stock_high | custom */
  posProductSort?: string;
  globalBarcodeCapture?: boolean;
  /** ويندوز: التقاط الباركود حتى والبرنامج في الخلفية (افتراضيها مطفأة) */
  backgroundBarcodeCapture?: boolean;
  /** عند تسديد مبلغ أكبر من دين الزبون: warn (تنبيه وتأكيد، الافتراضي) | block (منع) | off */
  /** تذكير تلقائي بالمتأخرين كل N يوماً (ويُرسل تيليجرام تلقائياً للمرتبطين إن فُعّل) */
  /** سجل عمليات الجرد المنفذة */
  stocktakes?: StocktakeRecord[];
  autoDebtReminder?: boolean;
  autoDebtReminderEvery?: number;
  autoDebtReminderTelegram?: boolean;
  debtOverpayMode?: 'warn' | 'block' | 'off';
  /** طلب اسم الموظف عند أي تسديد: off بلا، template من قوالب الموظفين، manual كتابة باليد (الافتراضي) */
  /** نسخ/لصق القوائم: تفعيل عام، نافذة تأكيد باسم/ملاحظة، وسلوك نافذة اللصق */
  listCopyEnabled?: boolean;
  listCopyConfirm?: boolean;
  listPasteMode?: 'ask' | 'paste' | 'pasteRemove';
  paymentEmployeeMode?: 'off' | 'template' | 'manual' | 'both';
  promotions?: Promotion[];
  /** نظام نقاط الولاء */
  loyalty?: LoyaltySettings;
  // طريقة ذكر الخصم في القائمة: عمود «الخصم» أو تطبيق مباشر على السعر دون ذكره
  promoDiscountDisplay?: 'column' | 'hidden';
  /** مصمم القائمة المطبوعة: نصوص وعناوين وإظهار/إخفاء وترتيب الأقسام */
  invoiceDesign?: InvoiceDesign;
  // طريقة ذكر العرض: عمود «هدية» | سطر هدية ظاهر | غير مذكور إطلاقاً
  promoOfferDisplay?: 'gift_column' | 'listed' | 'hidden';
  /** إظهار الخانة الوردية «عروض وخصومات مطبقة» أسفل قائمة نقطة البيع (الافتراضي: ظاهرة) */
  showPromoNotes?: boolean;
  /** إشارة العرض الصغيرة على مربعات المواد في نقطة البيع وفاحص الأسعار (الافتراضي: ظاهرة) */
  showOfferChips?: boolean;
  /** عرض سعر المفرد الفعلي بعد العرض (مثلاً 3 بـ 1000 ← 3 × 333) في القائمة والطباعة (الافتراضي: مفعّل) */
  promoEffectivePrice?: boolean;
  // السماح بشفت مستقل ومتزامن على كل جهاز (الافتراضي: مفعّل)
  allowMultiDeviceShifts?: boolean;
  /** إظهار الكمية المتوفرة للزبون في فاحص الأسعار: none=مخفية، count=الرقم، colors=ألوان */
  /** ما يُعرض للزبون في رابط جملة الجملة إذا لم يكن للمادة سعر جملة جملة */
  /** ما يُعرض/يُباع إذا لم يكن للمادة سعر جملة (في الروابط ونقطة البيع) */
  checkerFallbackWholesale?: 'retail' | 'none';
  checkerFallbackSuper?: 'wholesale' | 'retail' | 'none';
  /** ما يُعرض للزبون في رابط السعر الخاص إذا لم يكن للمادة سعر خاص */
  checkerFallbackSpecial?: 'wholesale' | 'retail' | 'none';
  checkerStockMode?: 'none' | 'count' | 'colors';
  /** آخر عدد يظهر باللون الأحمر (من 1 إلى هذا الرقم) */
  checkerRedMax?: number;
  /** آخر عدد يظهر باللون الأصفر (بعد الأحمر حتى هذا الرقم)، وما فوقه أخضر */
  checkerYellowMax?: number;
  giftCostCounted?: boolean;
  telegram?: TelegramSettings;
  invoiceSecret?: string;
  deviceMode: DeviceMode;
  desktopLayout: DesktopLayoutMode;
  headerRightSealText?: string;
  headerLeftSealText?: string;
  businessSubtitle?: string;
  managerLabel?: string;
  supervisorPin?: string;
  supervisors?: StoreSupervisor[];
  presetShifts?: PresetShift[];
  employeePermissions?: Partial<RolePermissions>;
  supervisorPermissions?: Partial<RolePermissions>;
  defaultSessionOnLaunch?: SessionRole;
  /** تسميات الأجهزة التي يضعها المدير (معرّف الجهاز ← اسم، مثل «كاشير 1») */
  deviceLabels?: Record<string, string>;
  /** الجهاز الرئيسي للمدير: واحد للويب/ويندوز وواحد للأندرويد */
  mainDevices?: { web?: string; android?: string };
  enableSalesReps?: boolean;
  salesReps?: SalesRep[];
  defaultShowRepOnInvoice?: boolean;
  repCommissionDefaultType?: 'percentage_profit' | 'percentage_sales' | 'fixed_per_invoice' | 'fixed_per_piece';
  theme?: 'light' | 'dark';
  autoContrast?: boolean;
  /** الوضع العصري: تنسيق شامل للواجهات (طبقة CSS) */
  modernMode?: boolean;
  /** وضع سطح المكتب (الوضع الثالث): قائمة جانبية ومربعات داكنة وجداول بترويسة صفراء */
  deskMode?: boolean;
  /** زر «بيع آجل» السريع في واجهة البيع: يختار زبوناً ويحفظ القائمة آجلاً مباشرة */
  quickCreditButton?: boolean;
  /** اختصارات وضع زرّي النقد/الآجل: الإجراء عند Enter وعند Ctrl+Enter */
  quickEnterAction?: 'cash' | 'credit' | 'print' | 'save' | 'none';
  quickCtrlEnterAction?: 'cash' | 'credit' | 'print' | 'save' | 'none';
  /** إعادة واجهة العرض القديمة في قائمة المواد: كل الأسعار ظاهرة وتحت كل سعر زر إضافة (الافتراضي مغلق) */
  showAllPricesList?: boolean;
  /** وضع «كاشير سريع» الاختياري: اختصارات لوحة المفاتيح وتركيز البحث تلقائياً (الافتراضي مغلق) */
  fastCashierMode?: boolean;
  /** طباعة باركود المادة (كليك يمين في المخزن): سؤال عن العدد / ملصق واحد تلقائياً / عدد ثابت */
  /** رفع مواد المحل للكتالوج المشترك تلقائياً (الافتراضي: مفعّل) */
  catalogContribute?: boolean;
  /** أي سعر من الكتالوج المشترك يُعرض/يُطبَّق: الأعلى (الافتراضي) أو الأقل بين المحلات */
  catalogPriceMode?: 'max' | 'min';
  /** الوضع الذي تفتح به نافذة الإرجاع */
  returnDefaultMode?: 'invoice' | 'loose';
  /** وسم مالك الإعدادات: يمنع دمج إعدادات حساب في حساب آخر */
  _ownerUid?: string;
  barcodePrintMode?: 'ask' | 'one' | 'fixed';
  barcodePrintCount?: number;
  /** مقاس الملصق بالملّيمتر (الافتراضي 50×30) */
  barcodeLabelW?: number;
  barcodeLabelH?: number;
  /** label: ورق ليبل جاهز (ملصق لكل صفحة) | roll: ورق متصل/طابعة فواتير (فراغ وخط قص بين الملصقات) */
  barcodePaperMode?: 'label' | 'roll';
  barcodeRollW?: number;
  barcodeGap?: number;
  barcodeRotate?: boolean;
  barcodeOffsetX?: number;
  barcodeOffsetY?: number;
  barcodeShowName?: boolean;
  barcodeShowNumber?: boolean;
  /** اسم طابعة الملصقات للطباعة المباشرة (إلكترون) — فارغ = نافذة الطباعة */
  barcodePrinter?: string;
  /** في وضع زرّي «نقد/آجل»: إجراء كل زر — حفظ وطباعة أو حفظ فقط */
  cashSaleAction?: 'print' | 'save';
  creditSaleAction?: 'print' | 'save';
  /** تعبئة الكرتون الافتراضية للمواد الجديدة (الافتراضي 24) */
  defaultCartonSize?: number;
  themeCustom?: import('./utils/themeCustom').ThemeCustom;
  enableShifts?: boolean;
  enableCustomerPriceChecker?: boolean;
  enableSupervisor?: boolean;
  enableEmployee?: boolean;
  enableTelegram?: boolean;
  enableModernDesign?: boolean;
  enableWholesalePrice?: boolean;
  enableSpecialPrice?: boolean;
  features?: StoreFeatures;
}

export type Settings = StoreSettings;
export type SessionRole = 'admin' | 'supervisor' | 'employee';

export interface RolePermissions {
  canSell: boolean;
  canAddNewProduct: boolean;
  canEditProductPrice: boolean;
  canViewInvoices: boolean;
  canReturnInvoice: boolean;
  canDeleteInvoice: boolean;
  canEditInvoice?: boolean;
  canViewCustomers: boolean;
  canViewReports: boolean;
  /** تعديل المحاسبة (قيود، مستندات، رواتب، أقساط). غير المحدَّد = يتبع canViewReports (خطوة 1 متوافقة)، و false تمنع الكتابة وتبقي العرض */
  canManageAccounting?: boolean;
  /** تعديل المصروفات. غير المحدَّد = يتبع canViewReports */
  canManageExpenses?: boolean;
  canAccessSettings: boolean;
  canAccessInventory: boolean;
  canAccessShifts: boolean;
  canManageShifts: boolean;
  canConfigureShifts: boolean;
  canManageSalesReps?: boolean;
  canViewCostPrice?: boolean; // الصلاحية الجديدة لمشاهدة أسعار التكلفة والشراء
  /** تسجيل تسديد دين من زبون (افتراضي: مسموح لمن يدخل الزبائن) */
  canReceiveDebtPayment?: boolean;
  /** الدخول لقسم الموردين والاستلام والمرتجع للمورد (افتراضي: مسموح لمن يدخل المخزن) */
  canManageSuppliers?: boolean;
  /** جرد المخزن وتعديل الكميات يدوياً (افتراضي: مسموح) */
  canAdjustStock?: boolean;
  /** تقارير أداء الموظفين (افتراضي: للمدير فقط) */
  canViewEmployeeReports?: boolean;
  /** إنهاء جلسات الأجهزة الأخرى عن بُعد (افتراضي: للأدمن فقط) */
  canEndRemoteSessions?: boolean;
  /** حذف مادة نهائياً من المخزن (افتراضي: للأدمن فقط) */
  canDeleteProduct?: boolean;
}

export const DEFAULT_EMPLOYEE_PERMISSIONS: RolePermissions = {
  canSell: true,
  canAddNewProduct: true,
  canEditProductPrice: true,
  canViewInvoices: true,
  canReturnInvoice: false,
  canDeleteInvoice: false,
  canEditInvoice: false,
  canViewCustomers: false,
  canViewReports: false,
  canAccessSettings: false,
  canAccessInventory: true,
  canAccessShifts: true,
  canManageShifts: true,
  canConfigureShifts: false,
  canManageSalesReps: false,
  canViewCostPrice: false, // محظور افتراضياً للموظف
  canReceiveDebtPayment: true,
  canManageSuppliers: true,
  canAdjustStock: true,
  canEndRemoteSessions: false,
  canViewEmployeeReports: false,
  canDeleteProduct: false,
};

export const DEFAULT_SUPERVISOR_PERMISSIONS: RolePermissions = {
  canSell: true,
  canAddNewProduct: true,
  canEditProductPrice: true,
  canViewInvoices: true,
  canReturnInvoice: true,
  canDeleteInvoice: false,
  canEditInvoice: true,
  canViewCustomers: true,
  canViewReports: false,
  canAccessSettings: false,
  canAccessInventory: true,
  canAccessShifts: true,
  canManageShifts: true,
  canConfigureShifts: true,
  canManageSalesReps: true,
  canViewCostPrice: true, // مسموح افتراضياً للمشرف
  canReceiveDebtPayment: true,
  canManageSuppliers: true,
  canAdjustStock: true,
  canEndRemoteSessions: false,
  canViewEmployeeReports: false,
  canDeleteProduct: false,
};

export const DEFAULT_ADMIN_PERMISSIONS: RolePermissions = {
  canSell: true,
  canAddNewProduct: true,
  canEditProductPrice: true,
  canViewInvoices: true,
  canReturnInvoice: true,
  canDeleteInvoice: true,
  canEditInvoice: true,
  canViewCustomers: true,
  canViewReports: true,
  canAccessSettings: true,
  canAccessInventory: true,
  canAccessShifts: true,
  canManageShifts: true,
  canConfigureShifts: true,
  canManageSalesReps: true,
  canViewCostPrice: true,
  canReceiveDebtPayment: true,
  canManageSuppliers: true,
  canAdjustStock: true,
  canEndRemoteSessions: true,
  canViewEmployeeReports: true,
  canDeleteProduct: true,
};

// ---------- الموردون ومندوبو الشركات ----------
export interface SupplierRep {
  id: string;
  name: string;
  phone?: string;
  notes?: string;
}

export interface Supplier {
  id: string;
  /** اسم الشركة/المورد */
  company: string;
  /** اسم صاحب الحساب أو المسؤول (اختياري) */
  name?: string;
  phone?: string;
  address?: string;
  notes?: string;
  /** مندوبو الشركة */
  reps: SupplierRep[];
  /** دين سابق علينا للمورد قبل استخدام البرنامج */
  openingDebt?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface FixedExpense {
  id: string;
  name: string;            // مثل: راتب موظف، إيجار المحل
  amount: number;          // المبلغ لكل دورة
  cycle: 'monthly' | 'weekly' | 'yearly';
  note?: string;
}

export interface ExpenseEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  category: string;
  description?: string;
  amount: number;
  /** مصروف خرج من صندوق شفت: يُخصم من النقد المتوقع في الدرج */
  shiftId?: string;
  shiftNumber?: number;
  /** false = لم يخرج من الصندوق (لا يُخصم من نقد الشفت) */
  fromCash?: boolean;
  createdAt: string;
}

export interface SupplierTxnItem {
  productId?: string;
  name: string;
  /** عدد القطع الفعلي المضاف للمخزون */
  pieces: number;
  /** الكمية والوحدة كما أُدخلت */
  qty: number;
  unitLabel: string;
  /** سعر الوحدة المُدخلة */
  unitCost: number;
  total: number;
  /** القائمة الكلاسيكية: عدد الكراتين وتعبئتها والقطع المنفردة والسعر القديم والخصم */
  cartons?: number;
  perCarton?: number;
  loose?: number;
  oldUnitCost?: number;
  /** سعر البيع (للقطعة) المعتمد وقت الاستلام، والقديم قبله */
  sellPrice?: number;
  oldSellPrice?: number;
  discount?: number;
  expiryDate?: string;
  productionDate?: string;
  /** الكمية المسترجعة للمورد حتى الآن (بنفس وحدة qty) */
  returnedQty?: number;
  /** في حركة المرتجع: رقم السطر في قائمة الاستلام الأصلية */
  lineIdx?: number;
}

export interface SupplierTxn {
  id: string;
  supplierId: string;
  /** purchase: استلام بضاعة (يزيد الدين علينا)، payment: تسديد للمورد (ينقص الدين) */
  type: 'purchase' | 'payment' | 'return';
  /** قائمة استلام جرى استرجاعها بالكامل للمورد */
  returned?: boolean;
  /** return: القائمة الأصلية المسترجعة */
  refTxnId?: string;
  /** تاريخ الحركة YYYY-MM-DD */
  date: string;
  /** purchase: إجمالي القائمة، payment: المبلغ المسدَّد */
  total: number;
  /** purchase: المدفوع وقت الاستلام */
  paid?: number;
  repName?: string;
  invoiceNo?: string;
  receiptNo?: string;
  notes?: string;
  items?: SupplierTxnItem[];
  createdAt: string;
}

export interface StocktakeLine {
  productId: string;
  name: string;
  code?: string;
  system: number;
  counted: number;
  diff: number;
  /** قيمة الفرق بسعر التكلفة (موجب = زيادة، سالب = نقص) */
  diffCost: number;
}
export interface StocktakeRecord {
  id: string;
  date: string;
  by: string;
  note?: string;
  /** عدد المواد التي عُدّت */
  counted: number;
  shortageCost: number;
  surplusCost: number;
  lines: StocktakeLine[];
}

import { useToolbarLayout } from '../utils/useToolbarLayout';
import { ReservedStockCard } from './ReservationsPanel';
import { useCheckerPlus } from './CheckerPlusSettings';
import { StockAdjustModal } from './StockAdjustModal';
import { StocktakeModal } from './StocktakeModal';
import { ProductBarcodeMenu, BarcodeSheetModal, BarcodeSheetButton } from './BarcodePrint';
import { matchAr } from '../utils/arabicSearch';
import { isAndroidApp } from '../utils/androidOnly';
import { AiScanModal } from './AiScanModal';
import { Sparkles as SparklesIcon } from 'lucide-react';
import { tiersOf, splitStock, joinStock } from '../utils/stockTiers';
import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { Product } from '../types';
import ProductMovementModal from './ProductMovementModal';
import { 
  Plus, 
  Search, 
  Edit3, 
  History,
  Trash2, 
  AlertTriangle, 
  CheckCircle, 
  ArrowUpDown, 
  Boxes,
  TrendingUp,
  Tag,
  Download,
  Upload,
  Filter,
  Box,
  Scan,
  Zap,
  Copy
} from 'lucide-react';
import { getCartonBreakdown } from '../utils/cartonUtils';
import { InlineCell } from './InlineCell';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { DuplicateProductsModal } from './DuplicateProductsModal';
import { ExcelImportModal } from './ExcelImportModal';
import { ProductImageModal, ProductThumb, ProductImageButton } from './ProductImageModal';
import { imagesSupported, useProductImageIds } from '../utils/productImages';

interface InventoryViewProps {
  onOpenNewProduct: () => void;
  onEditProduct: (product: Product) => void;
  onOpenQuickAdd?: () => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  onOpenNewProduct,
  onEditProduct,
  onOpenQuickAdd,
}) => {
  const { 
    products, 
    deleteProduct, 
    updateProduct,
    adjustStock, 
    formatMoney,
    settings,
    hasPermission,
    duplicateGroups,
    isDuplicatesModalOpen,
    setIsDuplicatesModalOpen,
    priceTypeOn,
  } = useApp();
  const plus = useCheckerPlus();

  const [movementProduct, setMovementProduct] = useState<Product | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isExcelImportOpen, setIsExcelImportOpen] = useState(false);
  const [imageProduct, setImageProduct] = useState<Product | null>(null);
  const imageIds = useProductImageIds();
  const canUseImages = imagesSupported();
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [aiScanOpen, setAiScanOpen] = useState(false);
  const [bcMenu, setBcMenu] = useState<{ x: number; y: number; product: Product } | null>(null);
  const [bcSheetOpen, setBcSheetOpen] = useState(false);
  const [stocktakeOpen, setStocktakeOpen] = useState(false);
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'stock' | 'profit' | 'price' | 'date'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // التحقق من صلاحية رؤية سعر التكلفة/الشراء
  const canViewCost = hasPermission('canViewCostPrice');
  const canAdjust = hasPermission('canAdjustStock');
  const canEditFields = hasPermission('canEditProductPrice');
  // وضع التعديل المباشر: كل الحقول قابلة للتعديل داخل الجدول بلا فتح نافذة (يُحفظ اختيار المستخدم)
  const [inlineEdit, setInlineEdit] = useState<boolean>(() => { try { return localStorage.getItem('mufakir_inv_inline') === '1'; } catch { return false; } });
  const toggleInline = (v: boolean) => { setInlineEdit(v); try { localStorage.setItem('mufakir_inv_inline', v ? '1' : '0'); } catch { /* ignore */ } };
  const editOn = inlineEdit && (canEditFields || canAdjust);
  // قياسات الأعمدة وإخفاؤها في التعديل المباشر (تُحفظ على هذا الجهاز)
  const [sizeMode, setSizeMode] = useState(false);
  const [colW, setColW] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem('mufakir_inv_colw') || '{}') || {}; } catch { return {}; } });
  const [colHide, setColHide] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('mufakir_inv_colhide') || '[]') || []; } catch { return []; } });
  const INV_TB: [string, string][] = [['bcsheet', 'ورقة الباركودات'], ['inline', 'تعديل مباشر'], ['stocktake', 'جرد المخزن'], ['dups', 'فحص المواد المكررة'], ['excelin', 'استيراد من Excel'], ['export', 'تصدير Excel'], ['ai', 'إضافة من صورة (AI)'], ['new', 'إدخال مادة جديدة'], ['quick', 'إضافة مواد سريعة']];
  const tbl = useToolbarLayout('inventory_toolbar_layout', INV_TB.map((x) => x[0]));
  const INV_COLS: [string, string][] = [['code', 'الرمز'], ['category', 'التصنيف'], ['unit', 'الوحدة'], ['cost', 'التكلفة'], ['retail', 'سعر المفرد'], ['wholesale', 'الجملة'], ['super', 'جملة الجملة'], ['special', 'السعر الخاص'], ['ppc', 'تعبئة الكارتون'], ['margin', 'هامش الربح'], ['expiry', 'تاريخ الانتهاء'], ['stock', 'الكمية']];
  const toggleCol = (id: string) => setColHide((h) => { const n = h.includes(id) ? h.filter((x) => x !== id) : [...h, id]; try { localStorage.setItem('mufakir_inv_colhide', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const onHeadDown = (e: React.PointerEvent) => {
    if (!inlineEdit || !sizeMode) return;
    const th = (e.target as HTMLElement).closest('th') as HTMLElement | null;
    if (!th || !th.dataset.col) return;
    const r = th.getBoundingClientRect();
    if (e.clientX - r.left > 8) return; // المقبض عند الحافة اليسرى للعمود
    e.preventDefault();
    const base: Record<string, number> = { ...colW };
    Array.from(th.parentElement!.children).forEach((h) => { const el = h as HTMLElement; if (el.dataset.col && el.offsetWidth) base[el.dataset.col] = el.offsetWidth; });
    const id = th.dataset.col, sx = e.clientX, w0 = base[id];
    const zm = (th.offsetWidth ? th.getBoundingClientRect().width / th.offsetWidth : 1) || 1; // zoom الصفحة
    let last = base;
    // سحب مباشر: العمود يأخذ العرض الذي تسحب إليه بالضبط
    const mv = (m: PointerEvent) => { if (m.pointerType === 'mouse' && m.buttons === 0) { up(); return; } last = { ...base, [id]: Math.max(16, Math.round(w0 + (sx - m.clientX) / zm)) }; setColW(last); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); try { localStorage.setItem('mufakir_inv_colw', JSON.stringify(last)); } catch { /* ignore */ } };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const resetCols = () => { setColW({}); setColHide([]); try { localStorage.removeItem('mufakir_inv_colw'); localStorage.removeItem('mufakir_inv_colhide'); } catch { /* ignore */ } };
  const invCss = !inlineEdit ? '' : (() => {
    const hidden = [...colHide, 'actions'];
    const vis = Object.keys(colW).filter((k) => !hidden.includes(k));
    let c = hidden.map((id) => `.inv-t [data-col="${id}"]{display:none}`).join('');
    if (vis.length) {
      c += `.inv-t{table-layout:fixed;width:${vis.reduce((a, k) => a + colW[k], 0)}px}` + vis.map((k) => `.inv-t th[data-col="${k}"]{width:${colW[k]}px}`).join('');
      c += `.inv-t td input:not([type=checkbox]),.inv-t td select{width:100%!important;min-width:0!important}.inv-t td{overflow:hidden}.inv-t td [data-testid="inl-stock-box"]{min-width:0!important}`;
    }
    if (sizeMode) c += `.inv-t th[data-col]{position:relative}.inv-t th[data-col]::after{content:'';position:absolute;left:0;top:0;bottom:0;width:6px;cursor:col-resize;background:rgba(14,165,233,.4)}`;
    return c;
  })();
  const setField = (id: string, patch: Record<string, any>) => { if (canEditFields) updateProduct(id, patch as any); };
  const setStockTo = (id: string, v: number) => { if (canAdjust) updateProduct(id, { stock: Math.max(0, Math.round(v * 1000) / 1000), stockNote: 'تعديل مباشر من المخزن' } as any); };

  // التعديل المباشر: عرض الأسعار بسعر الكرتون لمادة معيّنة (يُحفظ على هذا الجهاز)
  const [basisMap, setBasisMap] = useState<Record<string, 'carton'>>(() => { try { return JSON.parse(localStorage.getItem('mufakir_inv_basis') || '{}') || {}; } catch { return {}; } });
  const setBasis = (id: string, carton: boolean) => setBasisMap((m) => {
    const n = { ...m }; if (carton) n[id] = 'carton'; else delete n[id];
    try { localStorage.setItem('mufakir_inv_basis', JSON.stringify(n)); } catch { /* ignore */ }
    return n;
  });
  const unitOptions = useMemo(() => Array.from(new Set(['قطعة', 'كغم', 'غرام', 'لتر', 'علبة', 'باكيت', 'شدة', 'درزن', ...products.map((p) => p.unit).filter(Boolean)])), [products]);
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  // إضافة وحدة أساسية جديدة داخل الخانة نفسها (بدل نافذة): المادة التي تُكتب لها الوحدة الآن
  const [unitAdd, setUnitAdd] = useState<string | null>(null);
  // التعديل المباشر: إضافة باركود (الأول إن لم يوجد، وإلا باركود إضافي)
  const [bcAdd, setBcAdd] = useState<string | null>(null);
  const addBarcode = (p: any, raw: string) => {
    const v = String(raw || '').trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    setBcAdd(null);
    if (!v) return;
    const mine = [p.code, ...(p.extraCodes || [])].filter(Boolean);
    if (mine.includes(v)) return;
    const other = products.find((x: any) => x.id !== p.id && (x.code === v || (x.extraCodes || []).includes(v)));
    if (other && !window.confirm(`هذا الباركود مستخدم للمادة «${other.name}». هل تضيفه رغم ذلك؟`)) return;
    if (!p.code) setField(p.id, { code: v });
    else setField(p.id, { extraCodes: [...(p.extraCodes || []), v] });
  };
  const basisOf = (p: any): 'carton' | 'piece' => (basisMap[p.id] === 'carton' && (p.piecesPerCarton || 0) > 1 ? 'carton' : 'piece');
  /** خلية سعر في التعديل المباشر: بسعر القطعة أو الكرتون، وتحتها السعر الآخر */
  const priceEdit = (p: any, field: string, testId: string) => {
    const ppc = (p.piecesPerCarton || 0) > 1 ? p.piecesPerCarton : 0;
    const carton = basisOf(p) === 'carton';
    const piece = Number(p[field]) || 0;
    return (
      <div className="flex flex-col items-start gap-0.5">
        <InlineCell testId={testId} value={carton ? r3(piece * ppc) : piece} min={0}
          title={carton ? `سعر الكرتون (${ppc} قطعة)` : 'سعر القطعة'}
          onCommit={(v) => setField(p.id, { [field]: carton ? r3(Number(v) / ppc) : Number(v) })} className="w-24" />
        {ppc > 0 && piece > 0 && (
          <span data-testid={testId + '-alt'} className="text-[10px] font-bold text-slate-500 whitespace-nowrap">
            {carton ? `القطعة: ${formatMoney(r3(piece))}` : `الكرتون: ${formatMoney(r3(piece * ppc))}`}
          </span>
        )}
      </div>
    );
  };

  const actionBtns = (prod: any, compact: boolean) => (
    <div className={compact ? "flex items-center gap-0.5 shrink-0" : "flex items-center justify-center gap-2"}>
      <button
        onClick={() => setMovementProduct(prod)}
        className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold text-indigo-600 hover:bg-indigo-50 transition whitespace-nowrap"
        title="تاريخ حركة المادة (المشتريات والمبيعات)"
      >
        <History className="w-4 h-4" />{!compact && ' تاريخ حركة المادة'}
      </button>
      <button
        onClick={() => onEditProduct(prod)}
        className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition"
        title="تعديل المادة والأسعار"
      >
        <Edit3 className="w-4 h-4" />
      </button>
      {canUseImages && (
        <ProductImageButton has={imageIds.has(prod.id)} onOpen={() => setImageProduct(prod)} />
      )}
      {hasPermission('canDeleteProduct') && (
        <button
          onClick={() => handleDelete(prod)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
          title="حذف المادة من المخزن"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  // Categories list
  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['all', ...Array.from(set)];
  }, [products]);

  // Filtered & sorted products
  const filteredProducts = useMemo(() => {
    const seen = new Set<string>();
    return products
      .filter((prod) => {
        if (!prod || !prod.id) return false;
        if (seen.has(prod.id)) return false;
        seen.add(prod.id);

        const matchCat = selectedCategory === 'all' || prod.category === selectedCategory;
        const q = searchQuery.toLowerCase().trim();
        const matchSearch =
          !q ||
          matchAr(prod.name, q) ||
          (prod.code || '').toLowerCase().includes(q) ||
          (prod.extraCodes || []).some((c) => c.toLowerCase().includes(q)) ||
          matchAr(prod.category, q);

        let matchStock = true;
        if (stockFilter === 'low') {
          matchStock = prod.stock <= prod.minStock && prod.stock > 0;
        } else if (stockFilter === 'out') {
          matchStock = prod.stock <= 0;
        }

        return matchCat && matchSearch && matchStock;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortBy === 'name') diff = a.name.localeCompare(b.name, 'ar');
        else if (sortBy === 'stock') diff = a.stock - b.stock;
        else if (sortBy === 'price') diff = a.retailPrice - b.retailPrice;
        else if (sortBy === 'date') diff = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
        else if (sortBy === 'profit' && canViewCost) {
          const profitA = a.retailPrice - a.costPrice;
          const profitB = b.retailPrice - b.costPrice;
          diff = profitA - profitB;
        }
        return sortOrder === 'asc' ? diff : -diff;
      });
  }, [products, selectedCategory, searchQuery, stockFilter, sortBy, sortOrder, canViewCost]);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory, stockFilter, sortBy, sortOrder]);

  const effectivePageSize = pageSize === -1 ? (filteredProducts.length || 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / effectivePageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedProducts = useMemo(() => {
    if (pageSize === -1) return filteredProducts;
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, safeCurrentPage, pageSize]);

  // Overall Inventory Stats
  const totalItemsCount = products.reduce((sum, p) => sum + p.stock, 0);
  const totalCostValuation = products.reduce((sum, p) => sum + p.costPrice * p.stock, 0);
  const totalRetailValuation = products.reduce((sum, p) => sum + p.retailPrice * p.stock, 0);
  const expectedProfitValuation = totalRetailValuation - totalCostValuation;
  const lowStockCount = products.filter((p) => p.stock <= p.minStock && p.stock > 0).length;
  const outOfStockCount = products.filter((p) => p.stock <= 0).length;

  const handleDelete = (prod: Product) => {
    if (confirm(`هل أنت متأكد من حذف المادة (${prod.name}) من المخزن؟`)) {
      deleteProduct(prod.id);
    }
  };

  // خلية نصية آمنة للـ CSV: تضاعف الاقتباس وتبطل الصيغ (تبدأ بـ = + - @ أو Tab/CR)
  const csvText = (v: any) => { let t = String(v ?? ''); if (/^[\s]*[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const handleExportCSV = () => {
    const headers = canViewCost 
      ? ['الكود', 'اسم المادة', 'الفئة', 'الوحدة', 'سعر الجملة (التكلفة)', 'سعر التجزئة', 'سعر بيع الجملة', 'جملة الجملة', 'السعر الخاص', 'تعبئة الكارتون', 'الكمية بالمخزن', 'الحد الأدنى']
      : ['الكود', 'اسم المادة', 'الفئة', 'الوحدة', 'سعر التجزئة', 'سعر بيع الجملة', 'جملة الجملة', 'السعر الخاص', 'تعبئة الكارتون', 'الكمية بالمخزن', 'الحد الأدنى'];

    const rows = products.map((p) => {
      if (canViewCost) {
        return [
          csvText(p.code),
          csvText(p.name),
          csvText(p.category),
          csvText(p.unit),
          p.costPrice,
          p.retailPrice,
          p.wholesalePrice,
          p.superWholesalePrice || '',
          p.specialPrice || '',
          p.piecesPerCarton || '',
          p.stock,
          p.minStock,
        ];
      } else {
        return [
          csvText(p.code),
          csvText(p.name),
          csvText(p.category),
          csvText(p.unit),
          p.retailPrice,
          p.wholesalePrice,
          p.superWholesalePrice || '',
          p.specialPrice || '',
          p.piecesPerCarton || '',
          p.stock,
          p.minStock,
        ];
      }
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `قائمة_المواد_والمخزون_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
      </div>
      
      {plus.on && <ReservedStockCard />}

      {/* Top Valuation Summary Cards */}
      {canViewCost ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500 mb-1">إجمالي أنواع المواد بالمخزن</div>
            <div className="text-2xl font-black text-slate-900 flex items-center justify-between">
              <span>{products.length} صنف</span>
              <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                {totalItemsCount} قطعة/وحدة
              </span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500 mb-1">قيمة المخزون بسعر الجملة (التكلفة)</div>
            <div className="text-2xl font-black text-slate-900">
              {formatMoney(totalCostValuation)}
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500 mb-1">قيمة المخزون بسعر البيع (المتوقع)</div>
            <div className="text-2xl font-black text-emerald-700">
              {formatMoney(totalRetailValuation)}
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500 mb-1">الربح الصافي المتوقع عند تصريف المخزون</div>
            <div className="text-2xl font-black text-blue-700 flex items-center gap-1.5">
              <TrendingUp className="w-5 h-5 text-blue-500" />
              <span>{formatMoney(expectedProfitValuation)}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500 mb-1">إجمالي المواد المتوفرة بالمخزن</div>
            <div className="text-2xl font-black text-slate-900 flex items-center justify-between">
              <span>{products.length} صنف</span>
              <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                {totalItemsCount} قطعة
              </span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500 mb-1">المواد التي قاربت على النفاد</div>
            <div className="text-2xl font-black text-amber-600 flex items-center justify-between">
              <span>{lowStockCount} مادة</span>
              <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                تحت حد الطلب
              </span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500 mb-1">المواد المنتهية الرصيد</div>
            <div className="text-2xl font-black text-rose-600 flex items-center justify-between">
              <span>{outOfStockCount} صنف</span>
              <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                رصيدها صفر
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Control Bar: Search, Filters, Add Button */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search */}
          <div className="relative flex-1 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم المادة، الرمز، أو الباركود..."
                className="w-full pl-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-slate-50/50"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs text-slate-400 hover:text-slate-600 absolute left-3 top-1/2 -translate-y-1/2 cursor-pointer font-bold"
                >
                  مسح
                </button>
              )}
            </div>

            {isAndroidApp() && (
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg text-slate-700 text-xs font-bold transition flex items-center gap-1.5 shrink-0 cursor-pointer"
              title="مسح باركود بالكاميرا للبحث عن المادة فوراً"
            >
              <Scan className="w-4 h-4 text-emerald-600" />
              <span className="hidden sm:inline">مسح باركود</span>
            </button>
            )}
          </div>

          {tbl.edit && (
            <div data-testid="inv-tb-edit-bar" className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 text-xs font-bold text-amber-900 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span>↔ اسحب الأزرار وأفلتها بالترتيب الذي تريده، وأزل العلامة عمّا لا تريد إظهاره</span>
                <button type="button" onClick={tbl.reset} className="px-2 py-0.5 rounded bg-white border border-amber-300 cursor-pointer">الترتيب الافتراضي</button>
                <button type="button" data-testid="inv-tb-done" onClick={() => tbl.setEdit(false)} className="px-3 py-0.5 rounded bg-emerald-600 text-white cursor-pointer">تم</button>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {INV_TB.map(([id, l]) => (
                  <label key={id} className="flex items-center gap-1.5 cursor-pointer font-semibold"><input type="checkbox" checked={!tbl.isHidden(id)} onChange={() => tbl.toggleHide(id)} />{l}</label>
                ))}
              </div>
            </div>
          )}
          {/* Action buttons */}
          <div data-testid="inv-actions" className="flex flex-wrap items-center gap-2" onContextMenu={(e) => { if ((e.target as HTMLElement).closest('input, summary, details')) return; e.preventDefault(); tbl.setEdit(true); }}>
            {tbl.show('bcsheet') && <div {...tbl.props('bcsheet')} className="flex flex-wrap items-center gap-2">
            <BarcodeSheetButton onClick={() => setBcSheetOpen(true)} />
            </div>}
            {tbl.show('inline') && <div {...tbl.props('inline')} className="flex flex-wrap items-center gap-2">
            {(canEditFields || canAdjust) && (
              <label className={`px-3 py-2 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition cursor-pointer select-none ${inlineEdit ? 'bg-sky-600 text-white border-sky-700' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`} title="تفعيل التعديل المباشر: كل الحقول (الاسم، التكلفة، الأسعار، التعبئة، الكمية) قابلة للتعديل داخل الجدول">
                <input type="checkbox" data-testid="inline-edit-toggle" checked={inlineEdit} onChange={(e) => toggleInline(e.target.checked)} className="w-3.5 h-3.5" />
                ✎ تعديل مباشر
              </label>
            )}
            {inlineEdit && (canEditFields || canAdjust) && (<>
              <label className={`px-3 py-2 text-xs font-bold rounded-lg border flex items-center gap-1.5 cursor-pointer select-none ${sizeMode ? 'bg-violet-600 text-white border-violet-700' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`} title="اسحب الحافة اليسرى لعنوان أي عمود لتكبيره أو تصغيره؛ يتغير هذا العمود فقط">
                <input type="checkbox" data-testid="size-mode-toggle" checked={sizeMode} onChange={(e) => setSizeMode(e.target.checked)} className="w-3.5 h-3.5" />
                📐 تعديل القياسات
              </label>
              <details className="relative">
                <summary className="px-3 py-2 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-700 cursor-pointer select-none list-none">☰ الأعمدة</summary>
                <div className="absolute z-30 mt-1 w-52 bg-white border border-slate-300 rounded-lg shadow-xl p-2 space-y-1 text-xs text-slate-800">
                  {INV_COLS.map(([id, l]) => (
                    <label key={id} className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={!colHide.includes(id)} onChange={() => toggleCol(id)} /> {l}</label>
                  ))}
                  <button type="button" className="underline text-slate-500 cursor-pointer" onClick={resetCols}>إرجاع الأعمدة والقياسات للأصل</button>
                </div>
              </details>
            </>)}
            </div>}
            {tbl.show('stocktake') && <div {...tbl.props('stocktake')} className="flex flex-wrap items-center gap-2">
            {canAdjust && <button type="button" data-testid="open-stocktake" onClick={() => setStocktakeOpen(true)} className="px-3 py-2 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 transition cursor-pointer">📋 جرد المخزن</button>}
            </div>}
            {tbl.show('dups') && <div {...tbl.props('dups')} className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsDuplicatesModalOpen(true)}
              className={`px-3 py-2 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition cursor-pointer ${
                duplicateGroups.length > 0
                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 ring-2 ring-amber-400/30 shadow-2xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
              }`}
            >
              <Copy className="w-3.5 h-3.5 text-amber-600" />
              <span>فحص المواد المكررة</span>
              {duplicateGroups.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-600 text-white text-[10px] font-black">
                  {duplicateGroups.reduce((sum, g) => sum + g.duplicateItems.length, 0)} مكرر
                </span>
              )}
            </button>

            </div>}
            {tbl.show('excelin') && <div {...tbl.props('excelin')} className="flex flex-wrap items-center gap-2">
            {hasPermission('canAddNewProduct') && (
              <button
                onClick={() => setIsExcelImportOpen(true)}
                className="px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 flex items-center gap-1.5 transition"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>استيراد من Excel</span>
              </button>
            )}

            </div>}
            {tbl.show('export') && <div {...tbl.props('export')} className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportCSV}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-200 flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير Excel</span>
            </button>

            </div>}
            {tbl.show('ai') && <div {...tbl.props('ai')} className="flex flex-wrap items-center gap-2">
            {hasPermission('canAddNewProduct') && <button
              onClick={() => setAiScanOpen(true)}
              className="px-3 py-2 text-xs font-bold text-white bg-gradient-to-l from-violet-600 to-fuchsia-600 hover:opacity-90 rounded-lg shadow-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <SparklesIcon className="w-4 h-4" />
              <span>إضافة من صورة (AI)</span>
            </button>}

            </div>}
            {tbl.show('new') && <div {...tbl.props('new')} className="flex flex-wrap items-center gap-2">
            {hasPermission('canAddNewProduct') && <button
              onClick={onOpenNewProduct}
              className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إدخال مادة جديدة</span>
            </button>}

            </div>}
            {tbl.show('quick') && <div {...tbl.props('quick')} className="flex flex-wrap items-center gap-2">
            {onOpenQuickAdd && (
              <button
                onClick={onOpenQuickAdd}
                className="px-3.5 py-2 text-xs font-bold text-amber-800 bg-amber-100/90 hover:bg-amber-200 border border-amber-300/80 rounded-lg shadow-2xs flex items-center gap-1.5 transition cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-amber-600" />
                <span>إضافة مواد سريعة</span>
              </button>
            )}
            </div>}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none">
            <span className="text-slate-500 font-medium ml-1">التصنيف:</span>
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 rounded-md transition font-medium ${
                  selectedCategory === cat
                    ? 'bg-slate-800 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat === 'all' ? 'الكل' : cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <span className="text-slate-500 font-medium ml-1">ترتيب حسب:</span>
            <select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [k, o] = e.target.value.split(':');
                setSortBy(k as any);
                setSortOrder(o as 'asc' | 'desc');
              }}
              className="border border-slate-300 rounded-lg px-2 py-1 bg-white text-slate-800 font-semibold"
            >
              <option value="name:asc">الاسم (أ ← ي)</option>
              <option value="name:desc">الاسم (ي ← أ)</option>
              <option value="price:asc">السعر: الأقل أولًا</option>
              <option value="price:desc">السعر: الأعلى أولًا</option>
              <option value="date:desc">التاريخ: الأحدث إضافة</option>
              <option value="date:asc">التاريخ: الأقدم إضافة</option>
              <option value="stock:asc">الكمية: الأقل أولًا</option>
              <option value="stock:desc">الكمية: الأكثر أولًا</option>
              {canViewCost && <option value="profit:desc">الربح: الأعلى أولًا</option>}
              {canViewCost && <option value="profit:asc">الربح: الأقل أولًا</option>}
            </select>
          </div>

          <div className="flex items-center gap-1">
            <span className="text-slate-500 font-medium ml-1">حالة المخزن:</span>
            <button
              onClick={() => setStockFilter('all')}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                stockFilter === 'all' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              الكل ({products.length})
            </button>
            <button
              onClick={() => setStockFilter('low')}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                stockFilter === 'low' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
              }`}
            >
              قارب النفاد ({lowStockCount})
            </button>
            <button
              onClick={() => setStockFilter('out')}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                stockFilter === 'out' ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
              }`}
            >
              نافد ({products.filter((p) => p.stock <= 0).length})
            </button>
          </div>
        </div>
      </div>

      {/* Materials Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <style>{invCss}</style>
          <table className="w-full text-right text-sm inv-t">
            <thead className="bg-slate-100/80 text-slate-700 text-xs font-bold border-b border-slate-200">
              <tr onPointerDown={onHeadDown}>
                <th data-col="code" className="py-3 px-4">الرمز</th>
                <th data-col="name" className="py-3 px-4">اسم المادة / الصنف</th>
                <th data-col="category" className="py-3 px-4">التصنيف</th>
                <th data-col="unit" className="py-3 px-4">الوحدة</th>
                {canViewCost && (
                  <th data-col="cost" className="py-3 px-4 text-emerald-800">سعر تكلفة الجملة (الشراء)</th>
                )}
                <th data-col="retail" className="py-3 px-4 text-slate-900">سعر بيع المفرد</th>
                {(settings.enableWholesale || editOn) && priceTypeOn('wholesale') && (
                  <th data-col="wholesale" className="py-3 px-4 text-blue-900">سعر بيع الجملة</th>
                )}
                {(settings.enableWholesale || editOn) && priceTypeOn('superWholesale') && settings.showSuperWholesale !== false && (
                  <th data-col="super" className="py-3 px-4 text-orange-800">جملة الجملة</th>
                )}
                {(settings.enableWholesale || editOn) && priceTypeOn('special') && settings.showSpecialPrice !== false && (
                  <th data-col="special" className="py-3 px-4 text-violet-800">السعر الخاص</th>
                )}
                <th data-col="ppc" className="py-3 px-4 text-center">تعبئة الكارتون</th>
                {canViewCost && (
                  <th data-col="margin" className="py-3 px-4 text-slate-700">هامش الربح (مفرق)</th>
                )}
                {editOn && canEditFields && settings.enableProductExpiry && <th data-col="expiry" className="py-3 px-4 text-center">تاريخ الانتهاء</th>}
                <th data-col="stock" className="py-3 px-4 text-center">الكمية المتوفرة</th>
                <th data-col="actions" className="py-3 px-4 text-center">الإجراءات</th>
              </tr>
            </thead>
            <datalist id="inv-cat-list">{categories.filter((c) => c !== 'all' && c).map((c) => <option key={c} value={c} />)}</datalist>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center text-slate-400">
                    <Boxes className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                    <p className="font-semibold text-slate-600">لا توجد مواد مطابقة لخيارات البحث</p>
                  </td>
                </tr>
              ) : (
                paginatedProducts.map((prod, pIdx) => {
                  const retailProfit = prod.retailPrice - prod.costPrice;
                  const retailMarginPercent = prod.costPrice > 0 ? ((retailProfit / prod.costPrice) * 100).toFixed(0) : '100';
                  const isLow = prod.stock <= prod.minStock && prod.stock > 0;
                  const isOut = prod.stock <= 0;

                  return (
                    <tr
                      key={`${prod.id}_${pIdx}`}
                      className="hover:bg-slate-50/70 transition group"
                      onContextMenu={(e) => { e.preventDefault(); setBcMenu({ x: e.clientX, y: e.clientY, product: prod }); }}
                    >
                      <td data-col="code" className="py-3 px-4 font-mono text-xs text-slate-500">
                        {prod.code ? <>#{prod.code}</> : editOn && canEditFields ? <span className="text-slate-300 font-sans">بدون باركود</span> : <>#{prod.code}</>}
                        {editOn && canEditFields && (
                          <div className="mt-1 flex flex-col items-start gap-1" data-testid="inl-barcodes">
                            {(prod.extraCodes || []).map((c) => <div key={c} data-testid="inl-extra-code">#{c}</div>)}
                            {bcAdd === prod.id ? (
                              <input
                                autoFocus data-no-enter-nav="1" data-testid="inl-new-barcode" dir="ltr" placeholder="امسح أو اكتب الباركود"
                                className="w-36 px-1.5 py-1 rounded-md border border-sky-400 bg-white text-slate-900 font-mono text-xs outline-none"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') { e.preventDefault(); addBarcode(prod, (e.target as HTMLInputElement).value); }
                                  else if (e.key === 'Escape') setBcAdd(null);
                                }}
                                onBlur={(e) => addBarcode(prod, e.target.value)}
                              />
                            ) : (
                              <button type="button" data-testid="inl-add-barcode" onClick={() => setBcAdd(prod.id)}
                                className="text-[10px] font-sans font-bold text-sky-700 hover:text-sky-900 bg-sky-50 border border-sky-200 rounded px-1.5 py-0.5">
                                {prod.code ? '+ باركود آخر' : '+ إضافة باركود'}
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      <td data-col="name" className="py-3 px-4 font-bold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          {inlineEdit && actionBtns(prod, true)}
                          {canUseImages && imageIds.has(prod.id) && (
                            <ProductThumb product={prod} onOpen={() => setImageProduct(prod)} />
                          )}
                          <div>
                            {editOn && canEditFields
                              ? <InlineCell type="text" testId="inl-name" value={prod.name} onCommit={(v) => setField(prod.id, { name: String(v) })} className="w-full min-w-[170px] text-right" />
                              : <div>{prod.name}</div>}
                            {prod.notes && (
                              <div className="text-[11px] text-slate-400 font-normal">{prod.notes}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td data-col="category" className="py-3 px-4 text-xs text-slate-600">
                        {editOn && canEditFields
                          ? <InlineCell type="text" testId="inl-category" list="inv-cat-list" value={prod.category || ''} placeholder="تصنيف" title="اختر تصنيفاً أو اكتب تصنيفاً جديداً" onCommit={(v) => setField(prod.id, { category: String(v) })} className="w-28 text-right" />
                          : prod.category}
                      </td>

                      <td data-col="unit" className="py-3 px-4 text-xs text-slate-500">
                        {editOn && canEditFields && unitAdd === prod.id ? (
                          <input
                            data-testid="inl-unit-new"
                            data-no-enter-nav="1"
                            autoFocus
                            maxLength={30}
                            placeholder="اكتب الوحدة ثم Enter"
                            className="w-28 px-1.5 py-1 rounded-md border border-emerald-400 bg-white text-slate-900 font-bold text-xs"
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') { setUnitAdd(null); return; }
                              if (e.key !== 'Enter') return;
                              e.preventDefault();
                              const t = (e.target as HTMLInputElement).value.trim();
                              setUnitAdd(null);
                              if (t) { setBasis(prod.id, false); setField(prod.id, { unit: t }); }
                            }}
                            onBlur={(e) => { const t = e.target.value.trim(); setUnitAdd(null); if (t) { setBasis(prod.id, false); setField(prod.id, { unit: t }); } }}
                          />
                        ) : editOn && canEditFields ? (
                          <select
                            data-testid="inl-unit"
                            value={basisOf(prod) === 'carton' ? '__carton' : (prod.unit || 'قطعة')}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (v === '__carton') { setBasis(prod.id, true); return; }
                              if (v === '__custom') { setUnitAdd(prod.id); return; }
                              setBasis(prod.id, false);
                              if (v !== prod.unit) setField(prod.id, { unit: v });
                            }}
                            className="px-1.5 py-1 rounded-md border border-sky-300 bg-sky-50/70 text-slate-900 font-bold text-xs"
                            title="الوحدة. اختيار «كرتون» يعرض الأسعار والتكلفة بسعر الكرتون حسب تعبئة الكرتون"
                          >
                            {unitOptions.map((u) => <option key={u} value={u}>{u}</option>)}
                            {(prod.piecesPerCarton || 0) > 1 && <option value="__carton">كرتون ({prod.piecesPerCarton})</option>}
                            <option value="__custom">+ إضافة وحدة أساسية جديدة</option>
                          </select>
                        ) : prod.unit}
                      </td>

                      {/* Cost Price */}
                      {canViewCost && (
                        <td data-col="cost" className="py-3 px-4 font-bold text-emerald-700">
                          {editOn && canEditFields
                            ? priceEdit(prod, 'costPrice', 'inl-cost')
                            : formatMoney(prod.costPrice)}
                        </td>
                      )}

                      {/* Retail Price */}
                      <td data-col="retail" className="py-3 px-4 font-bold text-slate-900">
                        {editOn && canEditFields
                          ? priceEdit(prod, 'retailPrice', 'inl-retail')
                          : formatMoney(prod.retailPrice)}
                        {prod.priceCurrency === 'USD' && prod.usdPrices && (
                          <div className="text-[11px] font-semibold text-amber-600">${prod.usdPrices.retail}</div>
                        )}
                      </td>

                      {/* Wholesale Selling Price */}
                      {(settings.enableWholesale || editOn) && priceTypeOn('wholesale') && (
                        <td data-col="wholesale" className="py-3 px-4 font-bold text-blue-700">
                          {editOn && canEditFields
                            ? priceEdit(prod, 'wholesalePrice', 'inl-wholesale')
                            : formatMoney(prod.wholesalePrice)}
                        </td>
                      )}

                      {/* Super Wholesale + Special */}
                      {(settings.enableWholesale || editOn) && priceTypeOn('superWholesale') && settings.showSuperWholesale !== false && (
                        <td data-col="super" className="py-3 px-4 font-bold text-orange-700">
                          {editOn && canEditFields
                            ? priceEdit(prod, 'superWholesalePrice', 'inl-super')
                            : prod.superWholesalePrice ? formatMoney(prod.superWholesalePrice) : <span className="text-slate-300">-</span>}
                        </td>
                      )}
                      {(settings.enableWholesale || editOn) && priceTypeOn('special') && settings.showSpecialPrice !== false && (
                        <td data-col="special" className="py-3 px-4 font-bold text-violet-700">
                          {editOn && canEditFields
                            ? priceEdit(prod, 'specialPrice', 'inl-special')
                            : prod.specialPrice ? formatMoney(prod.specialPrice) : <span className="text-slate-300">-</span>}
                        </td>
                      )}

                      {/* Carton packing */}
                      <td data-col="ppc" className="py-3 px-4 text-center font-mono font-bold text-slate-700">
                        {editOn && canEditFields
                          ? <InlineCell testId="inl-ppc" value={prod.piecesPerCarton || 0} min={0} step="1" onCommit={(v) => setField(prod.id, { piecesPerCarton: Math.max(0, Math.floor(Number(v))) })} className="w-16" />
                          : (prod.piecesPerCarton || 0) > 1 ? prod.piecesPerCarton : <span className="text-slate-300">-</span>}
                      </td>

                      {/* Margin */}
                      {canViewCost && (
                        <td data-col="margin" className="py-3 px-4 text-xs">
                          <div className="font-bold text-emerald-600">
                            +{formatMoney(retailProfit)}
                          </div>
                          <div className="text-[10px] text-slate-400 font-medium">
                            ربح {retailMarginPercent}%
                          </div>
                        </td>
                      )}

                      {editOn && canEditFields && settings.enableProductExpiry && (
                        <td data-col="expiry" className="py-3 px-4 text-center">
                          <input type="date" data-testid="inl-expiry" title="تاريخ انتهاء الصلاحية" value={prod.expiryDate || ''} onChange={(e) => setField(prod.id, { expiryDate: e.target.value || undefined })} className="w-full min-w-[9rem] px-1 py-1 rounded border border-slate-300 bg-white text-slate-900 text-xs" />
                        </td>
                      )}

                      {/* Stock with quick +/- */}
                      <td data-col="stock" className="py-3 px-4">
                        {(() => {
                          const isWeight = Boolean(prod.isWeighted || prod.unit === 'كغم' || prod.unit === 'كيلو' || prod.unit === 'غرام' || prod.unit === 'غم');
                          const ppc = prod.piecesPerCarton || 1;
                          const breakdown = getCartonBreakdown(prod.stock, ppc);

                          // وضع التعديل المباشر: الكمية المتوفرة فقط (بلا أزرار +1/-1/مخصص) وقابلة للتعديل؛ ولمواد الكرتون خانتان: كرتون وقطع
                          if (editOn && canAdjust) {
                            const tone = isOut ? 'text-rose-700' : isLow ? 'text-amber-700' : 'text-emerald-700';
                            if (isWeight) {
                              return (
                                <div className="flex items-center justify-center gap-1.5 min-w-[120px] w-full" data-testid="inl-stock-box">
                                  <InlineCell testId="inl-stock" value={prod.stock} min={0} step="0.001" onCommit={(v) => setStockTo(prod.id, Number(v))} className={`w-full min-w-[3rem] ${tone}`} />
                                  <span className="text-[11px] text-slate-500 font-bold">كغم</span>
                                </div>
                              );
                            }
                            const tiers = tiersOf(prod as any);
                            if (tiers.length > 0) {
                              const sp = splitStock(prod.stock, tiers);
                              const cell = (label: string, id: string, val: number, set: (v: number) => number) => (
                                <label key={id} className="flex flex-col items-center flex-1 min-w-0 text-[10px] text-slate-500 font-bold gap-0.5">{label}
                                  <InlineCell testId={id} value={val} min={0} step="1" onCommit={(v) => setStockTo(prod.id, set(Math.floor(Number(v))))} className={`w-full min-w-[3rem] ${tone}`} />
                                </label>
                              );
                              return (
                                <div className="flex items-center justify-center gap-2 min-w-[170px] w-full flex-nowrap" data-testid="inl-stock-box">
                                  {tiers.map((t, i) => cell(t.label, i === 0 && t.label === 'كرتون' ? 'inl-cartons' : 'inl-tier-' + i, sp.counts[i], (v) => joinStock(sp.counts.map((x, j) => (j === i ? v : x)), sp.pieces, tiers)))}
                                  {cell('قطع', 'inl-pieces', sp.pieces, (v) => joinStock(sp.counts, v, tiers))}
                                </div>
                              );
                            }
                            return (
                              <div className="flex items-center justify-center gap-1.5 min-w-[110px] w-full" data-testid="inl-stock-box">
                                <InlineCell testId="inl-stock" value={prod.stock} min={0} step="1" onCommit={(v) => setStockTo(prod.id, Number(v))} className={`w-full min-w-[3rem] ${tone}`} />
                                <span className="text-[11px] text-slate-500 font-bold">قطعة</span>
                              </div>
                            );
                          }

                          if (isWeight) {
                            return (
                              <div className="flex flex-col items-center gap-1.5 min-w-[140px]">
                                <span
                                  className={`text-center font-bold text-xs px-2.5 py-1 rounded-md whitespace-nowrap shadow-2xs ${
                                    isOut
                                      ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                      : isLow
                                      ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  }`}
                                >
                                  {prod.stock} كغم {typeof prod.itemCount === 'number' && prod.itemCount > 0 ? `(${prod.itemCount} عدد/كيس)` : ''}
                                </span>

                                <div className="flex flex-wrap items-center justify-center gap-1 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => canAdjust && adjustStock(prod.id, -1, { log: true })}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition"
                                  >
                                    -1 كغم
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => canAdjust && adjustStock(prod.id, 1, { log: true })}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition"
                                  >
                                    +1 كغم
                                  </button>
                                  <span className="text-slate-300">|</span>
                                  <button
                                    type="button"
                                    onClick={() => canAdjust && adjustStock(prod.id, 5, { log: true })}
                                    className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold border border-emerald-200 transition"
                                  >
                                    +5 كغم
                                  </button>
                                  <span className="text-slate-300">|</span>
                                  <button
                                    type="button"
                                    onClick={() => canAdjust && setAdjustProduct(prod)}
                                    className="px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-200 transition"
                                    title="إضافة أو إنقاص كمية مخصصة مع ملاحظة وتاريخ انتهاء"
                                  >
                                    ± مخصص
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div className="flex flex-col items-center gap-1.5 min-w-[140px]">
                              <span
                                className={`text-center font-bold text-xs px-2.5 py-1 rounded-md whitespace-nowrap shadow-2xs ${
                                  isOut
                                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                    : isLow
                                    ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                }`}
                              >
                                {breakdown.formatted}
                              </span>

                              <div className="flex flex-wrap items-center justify-center gap-1 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => canAdjust && adjustStock(prod.id, -1, { log: true })}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition"
                                >
                                  -1 ق
                                </button>
                                <button
                                  type="button"
                                  onClick={() => canAdjust && adjustStock(prod.id, 1, { log: true })}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition"
                                >
                                  +1 ق
                                </button>
                                {ppc > 1 && (
                                  <>
                                    <span className="text-slate-300">|</span>
                                    <button
                                      type="button"
                                      onClick={() => canAdjust && adjustStock(prod.id, -ppc, { log: true })}
                                      className="px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold border border-amber-200 transition"
                                    >
                                      -1 كارتون
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => canAdjust && adjustStock(prod.id, ppc, { log: true })}
                                      className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold border border-emerald-200 transition"
                                    >
                                      +1 كارتون
                                    </button>
                                  </>
                                )}
                                <span className="text-slate-300">|</span>
                                <button
                                  type="button"
                                  onClick={() => canAdjust && setAdjustProduct(prod)}
                                  className="px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-200 transition"
                                  title="إضافة أو إنقاص كمية مخصصة مع ملاحظة وتاريخ انتهاء"
                                >
                                  ± مخصص
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                      </td>

                      {/* Actions */}
                      <td data-col="actions" className="py-3 px-4 text-center">
                        {actionBtns(prod, false)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filteredProducts.length > 0 && (
          <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="font-medium">عرض:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-white border border-slate-300 rounded px-2 py-1 font-bold text-slate-800 focus:outline-none"
              >
                <option value={25}>25 مادة</option>
                <option value={50}>50 مادة</option>
                <option value={100}>100 مادة</option>
                <option value={-1}>عرض الكل ({filteredProducts.length})</option>
              </select>
              <span className="text-slate-500">
                | عرض {((safeCurrentPage - 1) * effectivePageSize) + 1} إلى {Math.min(safeCurrentPage * effectivePageSize, filteredProducts.length)} من أصل {filteredProducts.length} مادة
              </span>
            </div>

            {pageSize !== -1 && totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition font-bold cursor-pointer"
                >
                  السابق
                </button>
                <div className="flex items-center gap-1 font-bold">
                  {Array.from({ length: Math.min(5, totalPages) }, (_, idx) => {
                    let pageNum = idx + 1;
                    if (totalPages > 5 && safeCurrentPage > 3) {
                      pageNum = safeCurrentPage - 2 + idx;
                      if (pageNum > totalPages) pageNum = totalPages - 4 + idx;
                    }
                    if (pageNum < 1 || pageNum > totalPages) return null;
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setCurrentPage(pageNum)}
                        className={`w-7 h-7 rounded-lg transition text-xs font-bold cursor-pointer ${
                          safeCurrentPage === pageNum
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition font-bold cursor-pointer"
                >
                  التالي
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScan={(scanned) => {
          setSearchQuery(scanned);
          setIsScannerOpen(false);
        }}
        title="مسح باركود المادة في المخزن"
      />

      {imageProduct && <ProductImageModal product={imageProduct} onClose={() => setImageProduct(null)} />}
      <ExcelImportModal isOpen={isExcelImportOpen} onClose={() => setIsExcelImportOpen(false)} />
      <DuplicateProductsModal
        isOpen={isDuplicatesModalOpen}
        onClose={() => setIsDuplicatesModalOpen(false)}
      />
      {movementProduct && (
        <ProductMovementModal
          product={products.find(p => p.id === movementProduct.id) || movementProduct}
          onClose={() => setMovementProduct(null)}
        />
      )}
      {aiScanOpen && <AiScanModal onClose={() => setAiScanOpen(false)} />}
      {bcMenu && <ProductBarcodeMenu x={bcMenu.x} y={bcMenu.y} product={bcMenu.product} onClose={() => setBcMenu(null)} />}
      {stocktakeOpen && <StocktakeModal onClose={() => setStocktakeOpen(false)} />}
      {bcSheetOpen && <BarcodeSheetModal onClose={() => setBcSheetOpen(false)} />}
      {adjustProduct && <StockAdjustModal product={adjustProduct} onClose={() => setAdjustProduct(null)} />}
    </div>
  );
};

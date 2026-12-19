import { resolveTotalsLayout } from '../utils/invoiceTotalsLayout';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { Invoice } from '../types';
import { sendViaWhatsApp } from '../utils/whatsapp';
import { 
  X, 
  Printer, 
  Check, 
  FileText, 
  Receipt, 
  FileDown, 
  RefreshCw, 
  Info, 
  ArrowDownAZ,
  PackageMinus,
  Sparkles
} from 'lucide-react';
import PromoFooter from './PromoFooter';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { PartialReturnModal } from './PartialReturnModal';
import { ModernInvoiceHeader } from './ModernInvoiceHeader';
import { CashierInvoiceHeader } from './CashierInvoiceHeader';

interface InvoicePrintModalProps {
  invoice: Invoice | null;
  onClose: () => void;
  /** معاينة حجز: تُخفي الاسترجاع/التعديل */
  reservationMode?: boolean;
  /** يشغّل إرسال واتساب (PDF) تلقائياً عند الفتح بنص مخصص */
  autoWhatsApp?: boolean;
  whatsappText?: string;
  /** إرسال تلقائي في الخلفية (رقم المحل مربوط): لا تظهر النافذة إلا إذا فشل الإرسال المباشر */
  hiddenSend?: boolean;
  /** وضع «تحرير شكل القائمة»: كل قسم يُسحب ويُنسَّق، والنصوص تُعدَّل مباشرة */
  editor?: { design: any; setDesign: (d: any) => void; selected: string | null; setSelected: (id: string | null) => void };
}

const StarburstSeal: React.FC<{ text: string }> = ({ text }) => (
  <div className="relative flex items-center justify-center w-12 h-12 select-none shrink-0">
    <svg viewBox="0 0 100 100" className="w-full h-full fill-none stroke-black stroke-[2]">
      <polygon points="50,2 62,18 82,10 83,31 99,38 89,55 99,71 83,78 82,98 62,91 50,106 38,91 18,98 17,78 1,71 11,55 1,38 17,31 18,10 38,18" />
    </svg>
    <span className="absolute font-black text-[11px] text-black" style={{ letterSpacing: 'normal' }}>{text}</span>
  </div>
);

export const InvoicePrintModal: React.FC<InvoicePrintModalProps> = ({ invoice, onClose, reservationMode, autoWhatsApp, whatsappText, hiddenSend, editor }) => {
  const [reveal, setReveal] = useState(false);
  const { settings, hasPermission, featureOn, updateSettings, openInvoiceEditor, invoices: allInvoices, requestApproval, clearApprovalGrant, shifts } = useApp();
  const modernAllowed = featureOn('enableModernDesign');
  // قديماً كانت القيمة 'cashier' تُحفظ كقالب؛ الآن «ورقة الكاشير» خيار مستقل للورق الحراري فقط، وA4/A5 تبقيان كما كانتا
  const normTpl = (t: any): 'classic' | 'modern' => (t === 'classic' ? 'classic' : 'modern');
  const [activeTemplateRaw, setActiveTemplate] = useState<'classic' | 'modern'>(normTpl(settings.invoiceTemplate));
  const normCHS = (v: any): 'cashier' | 'classic' | 'modern' => (v === 'classic' || v === 'modern' ? v : 'cashier');
  const [cashierHeader, setCashierHeader] = useState<'cashier' | 'classic' | 'modern'>(normCHS(settings.cashierHeaderStyle));
  const [cashierOn, setCashierOn] = useState<boolean>(settings.thermalCashierSheet === true || (settings.invoiceTemplate as any) === 'cashier');
  // عند إلغاء الطباعة العصرية من مالك البرنامج تُفرض الكلاسيكية
  const activeTemplate: 'classic' | 'modern' = modernAllowed ? activeTemplateRaw : 'classic';

  useEffect(() => {
    if (settings.invoiceTemplate) {
      setActiveTemplate(normTpl(settings.invoiceTemplate));
    }
    setCashierOn(settings.thermalCashierSheet === true || (settings.invoiceTemplate as any) === 'cashier');
    setCashierHeader(normCHS(settings.cashierHeaderStyle));
  }, [settings.invoiceTemplate, settings.thermalCashierSheet, settings.cashierHeaderStyle]);

  const [printLayout, setPrintLayout] = useState<'a4' | 'a5' | 'thermal80' | 'thermal58'>(
    settings.printFormat === 'thermal58'
      ? 'thermal58'
      : settings.printFormat === 'thermal' || settings.printFormat === 'thermal80'
      ? 'thermal80'
      : settings.printFormat === 'a5'
      ? 'a5'
      : 'a4'
  );
  const [sortByAlphabet, setSortByAlphabet] = useState(false);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [isPartialReturnOpen, setIsPartialReturnOpen] = useState(false);
  const pagesContainerRef = useRef<HTMLDivElement>(null);

  const isThermal = printLayout === 'thermal80' || printLayout === 'thermal58';
  const is58mm = printLayout === 'thermal58';
  const isCashier = cashierOn && isThermal; // ورقة الكاشير: للورق الحراري فقط
  // رأس القائمة في ورقة الكاشير: الرأس الأسود الافتراضي، أو الكلاسيكي/العصري (اختياري)
  const cashierStyled = isCashier && cashierHeader !== 'cashier';
  const headerKind: 'classic' | 'modern' = isCashier ? (cashierHeader === 'modern' && modernAllowed ? 'modern' : 'classic') : activeTemplate;

  const displayedItems = useMemo(() => {
    if (!invoice?.items) return [];
    const printable = invoice.items.filter((it) => !it.hiddenFromPrint);
    return sortByAlphabet
      ? [...printable].sort((a, b) => {
          const nameA = a.name || a.productName || '';
          const nameB = b.name || b.productName || '';
          return nameA.localeCompare(nameB, 'ar');
        })
      : printable;
  }, [invoice?.items, sortByAlphabet]);

  const ITEMS_PER_FIRST_PAGE = printLayout === 'a5' ? 20 : 36;
  const ITEMS_PER_SUB_PAGE = printLayout === 'a5' ? 26 : 46;

  const paginatedPages = useMemo(() => {
    if (!invoice) return [];
    if (isThermal) {
      return [{ items: displayedItems, startIndex: 0, isFirst: true, isLast: true }];
    }

    const pages = [];
    let currentIndex = 0;

    const firstPageItems = displayedItems.slice(0, ITEMS_PER_FIRST_PAGE);
    currentIndex += firstPageItems.length;
    pages.push({
      items: firstPageItems,
      startIndex: 0,
      isFirst: true,
      isLast: currentIndex >= displayedItems.length
    });

    while (currentIndex < displayedItems.length) {
      const nextBatch = displayedItems.slice(currentIndex, currentIndex + ITEMS_PER_SUB_PAGE);
      const isLast = (currentIndex + nextBatch.length) >= displayedItems.length;
      pages.push({
        items: nextBatch,
        startIndex: currentIndex,
        isFirst: false,
        isLast: isLast
      });
      currentIndex += nextBatch.length;
    }

    return pages;
  }, [invoice, displayedItems, isThermal, printLayout, ITEMS_PER_FIRST_PAGE, ITEMS_PER_SUB_PAGE]);

  const waRef = React.useRef<(() => void) | null>(null);
  useEffect(() => { if (!autoWhatsApp || !invoice) return; const t = setTimeout(() => waRef.current?.(), 1200); return () => clearTimeout(t); }, [autoWhatsApp, invoice?.id]);

  if (!invoice) return null;

  const dateObj = new Date(invoice.date);
  const arabicDays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const dayName = arabicDays[dateObj.getDay()];

  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  const dateFormatted = `${year}/${month}/${day}`;
  const editedFormatted = (() => {
    const e = (invoice as any).editedAt ? new Date((invoice as any).editedAt) : null;
    if (!e || isNaN(e.getTime())) return '';
    return `${e.getFullYear()}/${String(e.getMonth() + 1).padStart(2, '0')}/${String(e.getDate()).padStart(2, '0')}`;
  })();

  const hours = String(dateObj.getHours()).padStart(2, '0');
  const minutes = String(dateObj.getMinutes()).padStart(2, '0');
  const seconds = String(dateObj.getSeconds()).padStart(2, '0');
  const timeFormatted = `${hours}:${minutes}:${seconds}`;
  const accountantName = (() => {
    const sh = invoice.shiftId ? (shifts || []).find((x: any) => x.id === invoice.shiftId) : null;
    return (sh as any)?.openedBy?.name || (invoice as any).cashierName || '';
  })();

  // اسم المندوب يظهر في القائمة إن وُجد، إلا إذا أُلغي إظهاره صراحةً عند البيع
  const repNameToShow =
    invoice.salesRepName && invoice.showRepOnInvoice !== false ? invoice.salesRepName : '';

  // تقسيم الكمية إلى كراتين وقطع، وتعبئة الكارتون (قطع/كرتون) لكل سطر
  const getQtyBreakdown = (item: any) => {
    if (item.isWeighted) return { cartons: null as number | null, pieces: null as number | null };
    const net = Math.max(0, item.quantity - (item.returnedQuantity || 0));
    if (item.unitType === 'carton') return { cartons: net, pieces: 0 };
    // سطر بالقطع لمادة لها تعبئة كرتون: يُعرض كراتين كاملة + باقي القطع (كما في شاشة البيع)
    const cap = Math.floor(Number(item.piecesPerCarton) || 0);
    if (cap > 1 && Number.isInteger(net)) return { cartons: Math.floor(net / cap), pieces: net % cap };
    return { cartons: 0, pieces: net };
  };
  const getPacking = (item: any): number | null => {
    const n = Number(item.piecesPerCarton) || 0;
    return !item.isWeighted && n > 1 ? n : null;
  };
  const showCartonCols = !isThermal && settings.invoiceShowCartonColumns !== false;
  const showPiecePrice = !isThermal && settings.invoiceShowPiecePrice === true;
  const getPiecePriceOfItem = (item: any): number => {
    if (item.isGift) return 0;
    const n = Number(item.piecesPerCarton) || 0;
    return item.unitType === 'carton' && n > 1 ? Math.round((item.unitPrice / n) * 100) / 100 : item.unitPrice;
  };
  // أعمدة العروض والخصومات (تُحدَّد وقت إنشاء القائمة فلا تتغير بتبديل الإعدادات لاحقاً)
  const dz: any = editor ? editor.design : (settings as any).invoiceDesign || {};
  // خصائص قسم قابل للسحب والتنسيق (تُطبَّق في الطباعة الفعلية أيضاً، والسحب في المحرر فقط)
  const bp = (id: string, base: React.CSSProperties = {}): any => {
    const b = dz.blocks?.[id] || {};
    const style: React.CSSProperties = { ...base };
    if (b.dx || b.dy) style.transform = `translate(${b.dx || 0}px, ${b.dy || 0}px)`;
    if (b.color) style.color = b.color;
    if (b.bg) style.backgroundColor = b.bg;
    if (b.size) style.fontSize = b.size;
    if (b.font) style.fontFamily = b.font;
    if (b.hidden) { if (editor) style.opacity = 0.25; else style.display = 'none'; }
    if (!editor) return { 'data-blk': id, style };
    style.cursor = 'move'; style.touchAction = 'none';
    style.outline = editor.selected === id ? '2px solid #7c3aed' : '1px dashed #c4b5fd';
    return {
      'data-blk': id, style,
      onPointerDown: (e: React.PointerEvent) => {
        if ((e.target as HTMLElement).isContentEditable) return;
        e.stopPropagation(); editor.setSelected(id);
        const sx = e.clientX, sy = e.clientY, ox = b.dx || 0, oy = b.dy || 0;
        const mv = (m: PointerEvent) => editor.setDesign({ ...dz, blocks: { ...(dz.blocks || {}), [id]: { ...(dz.blocks?.[id] || {}), dx: Math.round(ox + m.clientX - sx), dy: Math.round(oy + m.clientY - sy) } } });
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      },
    };
  };
  // نص قابل للتعديل المباشر في المحرر (عناوين شريط المعلومات والأعمدة والتواقيع)
  const edr = (key: string): any => !editor ? {} : {
    contentEditable: true, suppressContentEditableWarning: true,
    onBlur: (e: React.FocusEvent<HTMLElement>) => editor.setDesign({ ...dz, [key]: e.currentTarget.textContent || '' }),
  };
  const ed = (grp: 'labels' | 'cols', key: string): any => !editor ? {} : {
    contentEditable: true, suppressContentEditableWarning: true,
    onBlur: (e: React.FocusEvent<HTMLElement>) => editor.setDesign({ ...dz, [grp]: { ...(dz[grp] || {}), [key]: e.currentTarget.textContent || '' } }),
  };
  const L = dz.labels || {}; const C = dz.cols || {};
  const orderOf = (id: 'info' | 'table') => { const o: string[] = dz.order && dz.order.length === 2 ? dz.order : ['info', 'table']; return o.indexOf(id) + 1; };
  const effectivePromo = (settings as any).promoEffectivePrice !== false;
  const foldsPromo = (i: any) => effectivePromo && !!i.promoLabel && (Number(i.discount) || 0) > 0 && !(Number(i.giftQty) > 0) && !i.isGift;
  const showDiscountCol = !isThermal && invoice.showDiscountColumn === true
    && (!effectivePromo || (invoice.items || []).some((i: any) => (Number(i.discount) || 0) > 0 && !foldsPromo(i)));
  const showGiftCol = !isThermal && invoice.showGiftColumn === true;
  const rowNetQty = (item: any) => Math.max(0, item.quantity - (item.returnedQuantity || 0));
  const rowDiscount = (item: any) =>
    item.discount && item.quantity ? Math.round(item.discount * (rowNetQty(item) / item.quantity)) : 0;
  const rowAmount = (item: any) =>
    item.isGift ? 0 : Math.max(0, Math.round(rowNetQty(item) * item.unitPrice - rowDiscount(item)));
  // عند عدم ذكر الخصم بعمود مستقل يظهر السعر مخفّضاً مباشرة (للخصم العادي فقط)
  const rowShownPrice = (item: any) => {
    if (item.isGift) return 0;
    if (item.discount && (foldsPromo(item) || (!item.discountIsOffer && !showDiscountCol)) && item.quantity) {
      return Math.round((item.unitPrice * item.quantity - item.discount) / item.quantity);
    }
    return item.unitPrice;
  };
  const fmtQty = (n: number | null) => (n === null || n === 0 ? '-' : n.toLocaleString());

  const invoiceTotal = invoice.total;
  const previousDebt = invoice.previousDebt || 0;
  const grandTotal = invoiceTotal + previousDebt;
  const loyAmt = Number(invoice.loyaltyAmount) || 0;
  const paid = Math.max(0, invoice.paidAmount - loyAmt);
  const totalRemainingDebt = Math.max(0, grandTotal - paid - loyAmt);
  const currencyLabel = settings.currency || 'د.ع';
  // صفوف المجاميع حسب ترتيب وإظهار الإعدادات
  const giftsCount = (invoice.items || []).reduce((a: number, i: any) => a + (i.isGift ? Number(i.quantity) || 0 : Number(i.giftQty) || 0), 0);
  const giftsValue = (invoice.items || []).reduce((a: number, i: any) => a + (i.isGift ? (Number(i.unitPrice) || 0) * (Number(i.quantity) || 0) : (Number(i.giftQty) || 0) * (Number(i.unitPrice) || 0)), 0);
  const totalsLayout = resolveTotalsLayout((settings as any).invoiceTotalsLayout);
  const totalsRows: { id: string; label: string; value: string; tone?: 'rose' | 'green'; strong?: boolean }[] = totalsLayout.order
    .filter((id) => !totalsLayout.hidden.includes(id))
    .map((id) => {
      switch (id) {
        case 'discount': return (invoice.discount || 0) > 0 ? { id, label: 'خصم القائمة', value: `- ${Number(invoice.discount).toLocaleString()} ${currencyLabel}`, tone: 'rose' as const } : null;
        case 'loyalty': return loyAmt > 0 ? { id, label: `خصم نقاط الولاء (${Number(invoice.loyaltyPoints) || 0})`, value: `- ${loyAmt.toLocaleString()} ${currencyLabel}`, tone: 'rose' as const } : null;
        case 'giftsValue': return giftsValue > 0 ? { id, label: 'قيمة الهدايا', value: `${giftsValue.toLocaleString()} ${currencyLabel}` } : null;
        case 'giftsCount': return giftsCount > 0 ? { id, label: 'عدد الهدايا', value: giftsCount.toLocaleString() } : null;
        case 'listTotal': return { id, label: 'مجموع القائمة', value: `${invoiceTotal.toLocaleString()} ${currencyLabel}` };
        case 'prevDebt': return { id, label: 'الدين القديم', value: `${previousDebt.toLocaleString()} ${currencyLabel}` };
        case 'grandTotal': return { id, label: 'المجموع الكلي', value: `${grandTotal.toLocaleString()} ${currencyLabel}`, strong: true };
        case 'paid': return { id, label: 'الواصل', value: `${paid.toLocaleString()} ${currencyLabel}`, tone: 'green' as const };
        case 'remaining': return { id, label: 'الباقي', value: `${totalRemainingDebt.toLocaleString()} ${currencyLabel}`, tone: 'rose' as const, strong: true };
        default: return null;
      }
    })
    .filter(Boolean) as any[];

  // أعمدة جدول المواد: تُرتَّب بالسحب في المحرر ويُحفظ الترتيب في invoiceDesign.colOrder
  const netOf = (item: any) => Math.max(0, item.quantity - (item.returnedQuantity || 0));
  const colDefsAll: { id: string; show: boolean; thCls: string; tdCls: string; th: React.ReactNode; td: (item: any, n: number) => React.ReactNode }[] = [
    { id: 'no', show: true, thCls: 'py-1 px-0.5 text-center w-6', tdCls: 'py-0.5 px-0.5 text-center font-mono text-[9px]', th: <span {...ed('cols', 'no')}>{C.no || 'ت'}</span>, td: (_i, n) => n },
    { id: 'name', show: true, thCls: 'py-1 px-1.5 w-[39%]', tdCls: 'py-0.5 px-1.5 break-words', th: <span {...ed('cols', 'name')}>{C.name || 'اسم المادة'}</span>, td: (item) => (<>
                              <div className="flex items-center gap-1 flex-wrap">
                                <span>{item.name || item.productName}</span>
                                {item.isGift && (
                                  <span className="text-[8.5px] font-bold text-black border border-black/60 px-1 rounded">
                                    (هدية 🎁)
                                  </span>
                                )}
                                {isThermal && (item as any).notes && !item.isGift && (
                                  <span className="text-[8.5px] font-bold text-black">— {(item as any).notes}</span>
                                )}
                              </div>
                              {item.serials && item.serials.length > 0 && (
                                <div className="text-[8px] font-normal leading-tight" dir="ltr">S/N: {item.serials.join(' , ')}</div>
                              )}
                              {isThermal && (item.giftQty || 0) > 0 && (
                                <div className="text-[8px] font-normal text-slate-700">هدية: {item.giftQty}</div>
                              )}
                              {isThermal && settings.separateCartonPieces === true && getPacking(item) !== null && (
                                <div className="text-[8px] font-normal text-slate-700">
                                  كراتين: {fmtQty(getQtyBreakdown(item).cartons)} · قطع: {fmtQty(getQtyBreakdown(item).pieces)} · تعبئة: {getPacking(item)}
                                </div>
                              )}
                            </>) },
    { id: 'notes', show: !isThermal, thCls: 'py-1 px-0.5 text-center w-14', tdCls: 'py-0.5 px-0.5 text-center text-[9px] text-slate-700 break-words whitespace-pre-wrap', th: <span {...ed('cols', 'notes')}>{C.notes || 'الملاحظات'}</span>, td: (item) => (item as any).notes || (item.isGift ? 'هدية مجانية' : '-') },
    { id: 'qty', show: !showCartonCols, thCls: 'py-1 px-0.5 text-center w-8', tdCls: 'py-0.5 px-0.5 text-center font-mono', th: <span {...ed('cols', 'qty')}>{C.qty || 'العدد'}</span>, td: (item) => (item.isWeighted ? `${item.quantity} كغم` : netOf(item)) },
    { id: 'cartons', show: showCartonCols, thCls: 'py-0 px-0 text-center w-16', tdCls: 'py-0 px-0 text-center font-mono',
      th: (<><div className="border-b border-black py-0.5">عدد القطع</div><div className="flex"><span className="flex-1 py-0.5 border-l border-black">كراتين</span><span className="flex-1 py-0.5">قطع</span></div></>),
      td: (item) => (<div className="flex h-full"><span className="flex-1 py-0.5 border-l border-black">{fmtQty(getQtyBreakdown(item).cartons)}</span><span className="flex-1 py-0.5">{fmtQty(getQtyBreakdown(item).pieces)}</span></div>) },
    { id: 'packing', show: showCartonCols, thCls: 'py-1 px-0.5 text-center w-9', tdCls: 'py-0.5 px-0.5 text-center font-mono', th: <span {...ed('cols', 'packing')}>{C.packing || 'تعبئة الكارتون'}</span>, td: (item) => fmtQty(getPacking(item)) },
    { id: 'price', show: true, thCls: 'py-1 px-0.5 text-center w-11', tdCls: 'py-0.5 px-0.5 text-center font-mono', th: <span {...ed('cols', 'price')}>{C.price || 'السعر'}</span>, td: (item) => (item.isGift ? '0' : rowShownPrice(item).toLocaleString()) },
    { id: 'discount', show: !!showDiscountCol, thCls: 'py-1 px-0.5 text-center w-10', tdCls: 'py-0.5 px-0.5 text-center font-mono', th: <span {...ed('cols', 'discount')}>{C.discount || 'الخصم'}</span>, td: (item) => (!item.isGift && !item.discountIsOffer && !foldsPromo(item) && rowDiscount(item) > 0 ? rowDiscount(item).toLocaleString() : '-') },
    { id: 'gift', show: !!showGiftCol, thCls: 'py-1 px-0.5 text-center w-9', tdCls: 'py-0.5 px-0.5 text-center font-mono', th: <span {...ed('cols', 'gift')}>{C.gift || 'هدية'}</span>, td: (item) => (item.giftQty ? item.giftQty.toLocaleString() : '-') },
    { id: 'piece', show: showPiecePrice, thCls: 'py-1 px-0.5 text-center w-11', tdCls: 'py-0.5 px-0.5 text-center font-mono', th: <span {...ed('cols', 'piece')}>{C.piece || 'سعر القطعة'}</span>, td: (item) => (item.isWeighted ? '-' : getPiecePriceOfItem(item).toLocaleString()) },
    { id: 'amount', show: true, thCls: 'py-1 px-0.5 text-center w-12', tdCls: 'py-0.5 px-0.5 text-center font-mono font-bold', th: <span {...ed('cols', 'amount')}>{C.amount || 'المبلغ'}</span>, td: (item) => rowAmount(item).toLocaleString() },
  ];
  const colSaved: string[] = Array.isArray(dz.colOrder) ? dz.colOrder : [];
  const tblCols = [...colSaved.map((id) => colDefsAll.find((c) => c.id === id)), ...colDefsAll.filter((c) => !colSaved.includes(c.id))].filter((c): c is typeof colDefsAll[number] => !!c && c.show && !(Array.isArray(dz.colHidden) && dz.colHidden.includes(c.id) && c.id !== 'name'));
  const moveCol = (id: string, dir: number) => {
    const ids = tblCols.map((c) => c.id); const i = ids.indexOf(id); const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    editor!.setDesign({ ...dz, colOrder: [...ids, ...colDefsAll.map((c) => c.id).filter((x) => !ids.includes(x))] });
  };
  const colDrag = (id: string): any => !editor ? {} : {
    draggable: true,
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', id); e.stopPropagation(); },
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault(); const from = e.dataTransfer.getData('text/plain');
      if (!from || from === id) return;
      const ids = tblCols.map((c) => c.id).filter((x) => x !== from);
      ids.splice(ids.indexOf(id) + (tblCols.findIndex((c) => c.id === from) < tblCols.findIndex((c) => c.id === id) ? 1 : 0), 0, from);
      editor.setDesign({ ...dz, colOrder: [...ids, ...colDefsAll.map((c) => c.id).filter((x) => !ids.includes(x))] });
    },
  };

  const totDrag = (id: string): any => !editor ? {} : {
    draggable: true,
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', 'tot:' + id); e.stopPropagation(); },
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault(); const raw = e.dataTransfer.getData('text/plain');
      if (!raw.startsWith('tot:')) return; const from = raw.slice(4); if (from === id) return;
      const o = totalsLayout.order.filter((x) => x !== from);
      const before = totalsLayout.order.indexOf(from) > totalsLayout.order.indexOf(id);
      o.splice(o.indexOf(id) + (before ? 0 : 1), 0, from);
      updateSettings({ invoiceTotalsLayout: { order: o, hidden: totalsLayout.hidden } });
    },
  };

  const generateInvoicePDF = async (): Promise<{ base64: string; blob: Blob; fileName: string } | null> => {
    const pageElements = document.querySelectorAll('.printable-invoice-page');
    if (!pageElements || pageElements.length === 0) return null;

    const isA5 = printLayout === 'a5';
    const pdfFormat = isA5 ? 'a5' : 'a4';

    // ويندوز (Electron): نفس محرّك الطباعة → PDF حقيقي بنفس شكل الطباعة وتقسيم الصفحات
    const eApiPdf = (window as any).electronAPI;
    if (!isThermal && !hiddenSend && eApiPdf?.printToPdf) { // الإرسال الخفي يستعمل الالتقاط الصوري لأن الطباعة تحتاج النافذة ظاهرة
      try {
        const r = await eApiPdf.printToPdf({ pageSize: isA5 ? 'A5' : 'A4' });
        if (r?.success && r.base64) {
          const bin = atob(r.base64);
          const bytes = new Uint8Array(bin.length);
          for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
          return { base64: r.base64, blob: new Blob([bytes], { type: 'application/pdf' }), fileName: `قائمة_${invoice.invoiceNumber}.pdf` };
        }
      } catch (e) { console.warn('printToPdf fallback', e); }
    }
    
    // ضبط العرض الفعلي لمنع أي انقطاع جانبي في الورق الحراري
    const pdfPageWidth = is58mm ? 54 : printLayout === 'thermal80' ? 76 : isA5 ? 148 : 210;
    const margin = isThermal ? 2 : 5;
    const printWidth = pdfPageWidth - margin * 2;

    const [{ toPng }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
    const pdf = new jsPDF({ 
      orientation: 'portrait', 
      unit: 'mm', 
      format: isThermal ? [pdfPageWidth, 250] : pdfFormat 
    });

    for (let i = 0; i < pageElements.length; i++) {
      const pageEl = pageElements[i] as HTMLElement;

      const dataUrl = await toPng(pageEl, {
        quality: 1,
        pixelRatio: 2.5,
        backgroundColor: '#ffffff',
        cacheBust: true,
        style: {
          transform: 'none',
          letterSpacing: 'normal',
          wordSpacing: 'normal',
        }
      });

      const img = new Image();
      img.src = dataUrl;
      await new Promise((r) => { img.onload = r; });

      const imgHeightMm = (img.naturalHeight * printWidth) / img.naturalWidth;

      if (isThermal) {
        const thermalPdf = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: [pdfPageWidth, imgHeightMm + margin * 2]
        });
        thermalPdf.addImage(dataUrl, 'PNG', margin, margin, printWidth, imgHeightMm, undefined, 'FAST');
        const base64 = thermalPdf.output('datauristring').split(',')[1];
        const blob = thermalPdf.output('blob');
        return { base64, blob, fileName: `قائمة_${invoice.invoiceNumber}.pdf` };
      }

      // A4/A5: القائمة الطويلة تُقسّم على صفحات كاملة (القطع عند حدود الصفوف) بدل ضغطها أو قصّها
      const pageHmm = (isA5 ? 210 : 297) - margin * 2;
      const mmPerPx = imgHeightMm / img.naturalHeight;
      const pagePx = pageHmm / mmPerPx;
      const cssToImg = img.naturalHeight / Math.max(1, pageEl.getBoundingClientRect().height);
      const top0 = pageEl.getBoundingClientRect().top;
      const rowEnds = Array.from(pageEl.querySelectorAll('tbody tr')).map((tr) => (tr.getBoundingClientRect().bottom - top0) * cssToImg).filter((v) => v > 0).sort((x, y) => x - y);
      const cuts: number[] = [0];
      while (cuts[cuts.length - 1] + pagePx < img.naturalHeight - 2) {
        const start = cuts[cuts.length - 1];
        const limit = start + pagePx;
        let cut = limit;
        for (let k = rowEnds.length - 1; k >= 0; k--) { if (rowEnds[k] <= limit && rowEnds[k] > start + pagePx * 0.4) { cut = rowEnds[k]; break; } }
        cuts.push(cut);
      }
      cuts.push(img.naturalHeight);
      for (let c = 0; c < cuts.length - 1; c++) {
        const y0 = Math.round(cuts[c]); const y1 = Math.round(cuts[c + 1]); const hpx = y1 - y0;
        if (hpx < 2) continue;
        const cv = document.createElement('canvas');
        cv.width = img.naturalWidth; cv.height = hpx;
        const cx = cv.getContext('2d')!;
        cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, y0, img.naturalWidth, hpx, 0, 0, img.naturalWidth, hpx);
        if (i > 0 || c > 0) pdf.addPage(pdfFormat, 'portrait');
        pdf.addImage(cv.toDataURL('image/png'), 'PNG', margin, margin, printWidth, hpx * mmPerPx, undefined, 'FAST');
      }
    }

    const fileName = `قائمة_${invoice.invoiceNumber}.pdf`;
    const base64 = pdf.output('datauristring').split(',')[1];
    const blob = pdf.output('blob');
    return { base64, blob, fileName };
  };

  const handleDownloadPDF = async () => {
    setIsGeneratingPDF(true);
    setPdfNotice('جاري إنشاء ملف PDF بصفحات متناسقة...');
    try {
      const pdfData = await generateInvoicePDF();
      if (!pdfData) {
        setPdfNotice('حدث خطأ أثناء المعالجة، يرجى المحاولة ثانية');
        setTimeout(() => setPdfNotice(null), 3000);
        return;
      }

      const isNativeApp = Boolean((window as any).Capacitor?.isNativePlatform?.());

      if (isNativeApp) {
        try {
          const savedFile = await Filesystem.writeFile({
            path: pdfData.fileName,
            data: pdfData.base64,
            directory: Directory.Documents,
            recursive: true
          });

          await Share.share({
            title: `حفظ قائمة ${invoice.invoiceNumber}`,
            text: `تم حفظ القائمة رقم ${invoice.invoiceNumber}`,
            url: savedFile.uri,
            dialogTitle: 'اختر مجلد الحفظ أو التطبيق لفتح القائمة'
          });

          setPdfNotice('تم حفظ الملف بنجاح!');
          setTimeout(() => setPdfNotice(null), 4000);
          return;
        } catch (nativeErr) {
          console.warn('Filesystem error, falling back:', nativeErr);
        }
      }

      const url = URL.createObjectURL(pdfData.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfData.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setPdfNotice('تم تنزيل ملف PDF بنجاح');
      setTimeout(() => setPdfNotice(null), 3000);
    } catch (err: any) {
      console.error(err);
      setPdfNotice('حدث خطأ أثناء تنزيل الملف');
      setTimeout(() => setPdfNotice(null), 3000);
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const handlePrint = async () => {
    if ((window as any).electronAPI?.printInvoice) {
      try {
        (window as any).electronAPI.printInvoice();
        return;
      } catch (e) {
        console.warn('Electron print fallback', e);
      }
    }

    const isNativeApp = Boolean((window as any).Capacitor?.isNativePlatform?.());

    if (isNativeApp) {
      setIsGeneratingPDF(true);
      setPdfNotice('جاري إرسال القائمة للطباعة...');
      try {
        const pdfData = await generateInvoicePDF();
        if (pdfData) {
          const savedFile = await Filesystem.writeFile({
            path: `طباعة_${pdfData.fileName}`,
            data: pdfData.base64,
            directory: Directory.Cache
          });

          await Share.share({
            title: `طباعة قائمة ${invoice.invoiceNumber}`,
            url: savedFile.uri,
            dialogTitle: 'اختر خدمة الطباعة أو طابعتك'
          });
          return;
        }
      } catch (e) {
        console.error('Print share error:', e);
      } finally {
        setIsGeneratingPDF(false);
        setPdfNotice(null);
      }
    }

    window.print();
  };

  const handleShareWhatsApp = async () => {
    // رقم الزبون بصيغة دولية
    let targetPhone = invoice.customerPhone ? invoice.customerPhone.replace(/[^0-9]/g, '') : '';
    if (targetPhone) {
      if (targetPhone.startsWith('00964')) {
        targetPhone = targetPhone.substring(2);
      } else if (targetPhone.startsWith('07') && targetPhone.length === 11) {
        targetPhone = '964' + targetPhone.substring(1);
      } else if (targetPhone.startsWith('7') && targetPhone.length === 10) {
        targetPhone = '964' + targetPhone;
      }
    }
    const shortText = whatsappText || `📋 قائمة مبيعات رقم ${invoice.invoiceNumber} - ${settings.storeName}\nالمبلغ المطلوب: ${invoice.total.toLocaleString()} ${currencyLabel}`;

    setIsGeneratingPDF(true);
    setPdfNotice('جاري تجهيز ملف PDF للإرسال...');
    try {
      const pdfData = await generateInvoicePDF();
      if (!pdfData) throw new Error('pdf');

      // 1) تطبيق الهاتف: مشاركة الملف ويختار المستخدم واتساب
      if (Boolean((window as any).Capacitor?.isNativePlatform?.())) {
        const saved = await Filesystem.writeFile({
          path: pdfData.fileName,
          data: pdfData.base64,
          directory: Directory.Cache,
          recursive: true,
        });
        await Share.share({
          title: `قائمة ${invoice.invoiceNumber}`,
          text: shortText,
          url: saved.uri,
          dialogTitle: 'اختر واتساب لإرسال القائمة',
        });
        setPdfNotice(null);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 3000);
        return;
      }

      // 2) المتصفحات التي تدعم مشاركة الملفات (هواتف، بعض الأجهزة)
      const file = new File([pdfData.blob], pdfData.fileName, { type: 'application/pdf' });
      const nav: any = navigator;
      if (nav.canShare && nav.canShare({ files: [file] })) {
        try {
          await nav.share({ files: [file], title: `قائمة ${invoice.invoiceNumber}`, text: shortText });
          setPdfNotice(null);
          setIsCopied(true);
          setTimeout(() => setIsCopied(false), 3000);
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') { setPdfNotice(null); return; }
        }
      }

      // رقم المحل مربوط داخل البرنامج: إرسال مباشر بنفس ملف A4، وإلا نكمل بالطريقة العادية
      const eWa = (window as any).electronAPI;
      if (targetPhone && eWa?.waSend && eWa?.waStatus) {
        const st = await eWa.waStatus().catch(() => null);
        if (st?.status === 'connected') {
          const r = await sendViaWhatsApp(targetPhone, shortText, { base64: pdfData.base64, fileName: pdfData.fileName });
          if (r.ok) { setPdfNotice(r.note); setTimeout(() => setPdfNotice(null), 6000); if (hiddenSend) onClose(); return; }
        }
      }
      if (hiddenSend) setReveal(true); // تعذّر الإرسال المباشر: نُظهر النافذة ونكمل بالطريقة العادية

      // 2.5) برنامج ويندوز: نسخ ملف PDF للحافظة وفتح واتساب، فيكفي الضغط على Ctrl+V ثم إرسال
      const eApi = (window as any).electronAPI;
      if (eApi?.whatsappSendPdf) {
        const res = await eApi.whatsappSendPdf({ base64: pdfData.base64, fileName: pdfData.fileName, phone: targetPhone, text: shortText, target: (settings as any).waTarget, autoPaste: (settings as any).waAutoPaste !== false });
        if (res?.success) {
          setPdfNotice(res.pasted
            ? 'فُتحت المحادثة والنص جاهز، وأُلصق ملف PDF: راجع واضغط «إرسال»'
            : res.copied
            ? 'فُتحت المحادثة والنص جاهز، وملف PDF منسوخ: الصق الملف (Ctrl+V) ثم اضغط إرسال'
            : 'تم حفظ ملف PDF وفتح واتساب: أرفق الملف من مجلد الملفات المفتوح');
          setTimeout(() => setPdfNotice(null), 10000);
          setIsCopied(true);
          setTimeout(() => setIsCopied(false), 3000);
          return;
        }
      }

      // 3) الكمبيوتر: واتساب لا يقبل إرفاق ملف تلقائياً من رابط، فننزّل الـ PDF ونفتح المحادثة ليُرفق الملف
      const url = URL.createObjectURL(pdfData.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfData.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);

      const waUrl = targetPhone
        ? `https://api.whatsapp.com/send?phone=${targetPhone}&text=${encodeURIComponent(shortText)}`
        : `https://api.whatsapp.com/send?text=${encodeURIComponent(shortText)}`;
      window.open(waUrl, '_blank');
      setPdfNotice('تم تنزيل ملف PDF، أرفقه في محادثة واتساب (اسحبه إلى المحادثة أو اضغط 📎)');
      setTimeout(() => setPdfNotice(null), 8000);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 3000);
    } catch (err) {
      console.error(err);
      setPdfNotice('تعذر تجهيز ملف PDF، حاول مرة أخرى');
      setTimeout(() => setPdfNotice(null), 4000);
      if (hiddenSend) setReveal(true);
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  waRef.current = handleShareWhatsApp;

  // النافذة تُعرض دائماً على مستوى التطبيق (خارج الصفحة المخفية عند الطباعة)،
  // حتى لا تطبع/تصدّر PDF فارغاً عند فتحها من داخل صفحة (مثل الحجوزات أو أرشيف القوائم)، وتظهر فوق النوافذ الأخرى
  const portalTarget = typeof document !== 'undefined' ? ((document.getElementById('root')?.firstElementChild as HTMLElement) || document.body) : null;
  const ui = (
    <div className={`print-modal-overlay fixed inset-0 ${reservationMode ? 'z-[140]' : 'z-[70]'} bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4`}>
      <div className="print-modal-card bg-white rounded-2xl border border-slate-300 shadow-2xl max-w-4xl w-full max-h-[96vh] flex flex-col overflow-hidden">
        
        {/* شريط التحكم العلوي */}
        {!editor && <div className="p-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5 no-print">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">تنسيق الطباعة:</span>
              <div className="flex items-center bg-slate-200 p-0.5 rounded-lg text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setPrintLayout('a4')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition cursor-pointer ${
                    printLayout === 'a4' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>A4</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrintLayout('a5')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition cursor-pointer ${
                    printLayout === 'a5' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>A5</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrintLayout('thermal80')}
                  className={`flex items-center gap-1 px-2 py-1 rounded-md transition cursor-pointer ${
                    printLayout === 'thermal80' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>80mm</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrintLayout('thermal58')}
                  className={`flex items-center gap-1 px-2 py-1 rounded-md transition cursor-pointer ${
                    printLayout === 'thermal58' ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-emerald-500/40' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>58mm</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 border-r border-slate-300 pr-2.5 sm:mr-1">
              <span className="text-xs font-bold text-slate-700">شكل القائمة:</span>
              <div className="flex items-center bg-slate-200 p-0.5 rounded-lg text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTemplate('classic')}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    activeTemplate === 'classic' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  كلاسيكي
                </button>
                {modernAllowed && (
                <button
                  type="button"
                  onClick={() => setActiveTemplate('modern')}
                  className={`px-2 py-1 rounded-md transition cursor-pointer flex items-center gap-1 ${
                    activeTemplate === 'modern' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  <span>عصري ملون</span>
                </button>
                )}
              </div>
            </div>

            {isThermal && (
            <div className="flex items-center gap-1.5 border-r border-slate-300 pr-2.5 sm:mr-1">
              <button
                type="button"
                data-testid="tpl-cashier"
                onClick={() => setCashierOn((v) => !v)}
                className={`px-2 py-1 rounded-md transition cursor-pointer flex items-center gap-1 text-xs font-bold ${
                  cashierOn ? 'bg-black text-white shadow-xs' : 'bg-slate-200 text-slate-600 hover:text-slate-900'
                }`}
                title="تصميم ورقة الكاشير للطابعة الحرارية فقط"
              >
                <Receipt className="w-3 h-3" />
                <span>ورقة الكاشير</span>
              </button>
              {cashierOn && (
                <select
                  data-testid="cashier-header-style"
                  value={cashierHeader}
                  onChange={(e) => setCashierHeader(e.target.value as any)}
                  className="text-xs font-bold border border-slate-300 rounded-md px-1.5 py-1 bg-white text-slate-800 cursor-pointer"
                  title="شكل رأس القائمة في ورقة الكاشير"
                >
                  <option value="cashier">رأس الكاشير</option>
                  <option value="classic">رأس كلاسيكي</option>
                  {modernAllowed && <option value="modern">رأس عصري</option>}
                </select>
              )}
            </div>
            )}

            <div className="flex items-center gap-1.5 border-r border-slate-300 pr-2.5 sm:mr-1">
              <label 
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition select-none shadow-2xs ${
                  sortByAlphabet
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-1 ring-emerald-500/30'
                    : 'bg-white border-slate-300 hover:border-slate-400 text-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={sortByAlphabet}
                  onChange={(e) => setSortByAlphabet(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer accent-emerald-600"
                />
                <ArrowDownAZ className={`w-4 h-4 ${sortByAlphabet ? 'text-emerald-600' : 'text-slate-500'}`} />
                <span>ترتيب أبجدي (أ - ي)</span>
              </label>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handlePrint}
              disabled={isGeneratingPDF}
              className="px-3.5 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-black rounded-lg shadow-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              {isGeneratingPDF ? <RefreshCw className="w-4 h-4 animate-spin text-white" /> : <Printer className="w-4 h-4" />}
              <span>طباعة القائمة</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={isGeneratingPDF}
              className="px-3.5 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-lg flex items-center gap-1.5 transition cursor-pointer"
            >
              {isGeneratingPDF ? <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-700" /> : <FileDown className="w-3.5 h-3.5 text-emerald-700" />}
              <span>حفظ PDF</span>
            </button>

            <button
              type="button"
              onClick={handleShareWhatsApp}
              disabled={isGeneratingPDF}
              className="px-3.5 py-1.5 text-xs font-bold text-emerald-700 bg-white hover:bg-emerald-50 border border-emerald-400 rounded-lg flex items-center gap-1.5 transition cursor-pointer shadow-xs"
            >
              {isGeneratingPDF ? <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-700" /> : isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : null}
              <span>واتساب (PDF)</span>
            </button>

            {!reservationMode && invoice.status !== 'returned' && (
              <button
                type="button"
                onClick={() => requestApproval('return', invoice.id, () => setIsPartialReturnOpen(true))}
                className="px-3.5 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg flex items-center gap-1.5 transition cursor-pointer shadow-xs"
              >
                <PackageMinus className="w-3.5 h-3.5 text-indigo-600" />
                <span>استرجاع جزئي</span>
              </button>
            )}

            {invoice.status !== 'returned' && allInvoices.some(x => x.id === invoice.id) && (
              <button
                type="button"
                onClick={() => { const id = invoice.id; requestApproval('edit', id, () => { onClose(); openInvoiceEditor(id); }); }}
                className="px-3.5 py-1.5 text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition cursor-pointer shadow-xs"
                title="تعديل القائمة بالكامل"
              >
                تعديل القائمة
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>}

        {pdfNotice && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs font-bold text-emerald-800 flex items-center justify-between no-print animate-fadeIn">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{pdfNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setPdfNotice(null)}
              className="text-emerald-700 hover:text-emerald-900 text-[11px] underline cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* عرض القوائم مقسمة لصفحات واقعية متناسقة */}
        <div 
          ref={pagesContainerRef}
          className="print-invoice-scroll-area flex-1 overflow-y-auto p-3 sm:p-6 bg-slate-300 flex flex-col items-center gap-6 print:p-0 print:m-0 print:bg-transparent print:block"
        >
          {paginatedPages.map((page, pageIdx) => (
            <div
              key={pageIdx}
              style={dz.font ? { fontFamily: dz.font } : undefined}
              className={`keep-light printable-invoice-page ${isCashier ? 'tpl-cashier' : ''} bg-white shadow-xl text-black transition-all box-border print:p-0 print:m-0 print:border-none print:shadow-none print:rounded-none print:w-full print:page-break-after-always ${
                is58mm
                  ? 'w-[200px] max-w-[200px] p-2 font-mono text-[9px]'
                  : printLayout === 'thermal80'
                  ? 'w-[280px] max-w-[280px] p-2.5 font-mono text-[9.5px]'
                  : printLayout === 'a5'
                  ? 'w-[560px] p-3.5 font-sans text-[10px] flex flex-col justify-between'
                  : 'w-[794px] p-5 pb-6 font-sans text-[10.5px] flex flex-col justify-between'
              }`}
            >
              <div className="flex flex-col gap-2">
                {/* ترويسة الصفحة الأولى فقط */}
                {page.isFirst && (
                  <>
                    {dz.logo && (() => { const lp = bp('logo'); return <div className="flex justify-center"><img src={dz.logo} alt="" {...lp} style={{ ...lp.style, height: dz.blocks?.logo?.size ? parseInt(String(dz.blocks.logo.size), 10) : 40, position: 'relative' }} /></div>; })()}
                    <div {...bp('header')}>
                    {dz.headerImage && dz.headerImageOnly ? (
                      <img src={dz.headerImage} alt="" className="w-full block" />
                    ) : (<>
                    {isCashier && !cashierStyled ? (
                      <CashierInvoiceHeader
                        storeName={settings.storeName || 'المحل'}
                        subtitle={settings.businessSubtitle}
                        phone={settings.phone}
                        date={editedFormatted ? `${dateFormatted} (تعديل ${editedFormatted})` : dateFormatted}
                        time={`${Number(hours) >= 12 ? 'PM' : 'AM'} ${String(Number(hours) % 12 || 12).padStart(2, '0')}:${minutes}`}
                        invoiceNumber={String(invoice.invoiceNumber)}
                        accountant={accountantName}
                        customerName={invoice.customerName}
                        repName={repNameToShow}
                        seal={invoice.seal}
                        pageLabel={!isThermal && paginatedPages.length > 1 ? `${pageIdx + 1} / ${paginatedPages.length}` : undefined}
                        compact={is58mm}
                      />
                    ) : !isThermal || cashierStyled ? (
                      headerKind === 'modern' ? (
                        <ModernInvoiceHeader
                          settings={settings}
                          invoiceNumber={invoice.invoiceNumber}
                          isThermal={isThermal}
                        />
                      ) : (
                        <div className="border border-black rounded p-2 relative flex flex-col items-center justify-center text-center">
                          {!isThermal && dz.showSeals !== false && (
                            <>
                              <div className="absolute right-2 top-1.5">
                                <StarburstSeal text={settings.headerRightSealText || (settings.enableWholesale ? "جملة" : "تجزئة")} />
                              </div>
                              <div className="absolute left-2 top-1.5">
                                <StarburstSeal text={settings.headerLeftSealText || "مفرد"} />
                              </div>
                            </>
                          )}
                          <h1 {...bp('title')} className={`${isThermal ? (is58mm ? 'text-sm' : 'text-base') : 'text-lg'} font-black text-black`}>
                            {settings.storeName || 'المحل'}
                          </h1>
                          <div {...bp('subtitle')} className="text-[11px] font-bold text-black mt-0.5">
                            {settings.managerLabel || 'بإدارة'}: {settings.ownerName || settings.storeName} · {settings.businessSubtitle || 'تجارة عامة'}
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="text-center border-b border-black pb-1.5 mb-1.5">
                        <h1 className={`font-black ${is58mm ? 'text-xs' : 'text-sm'}`}>
                          {settings.storeName || 'المحل'}
                        </h1>
                        <p className="text-[9px] mt-0.5">{settings.businessSubtitle || 'وصل مبيعات'}</p>
                      </div>
                    )}

                    </>)}
                    </div>

                    {/* شريط معلومات الفاتورة */}
                    {(!isCashier || cashierStyled) && dz.showInfoBar !== false && (
                    <div {...bp('info', { order: orderOf('info') })} className="border border-black rounded px-2 py-1 flex items-center justify-between text-[10px] sm:text-[10.5px] font-bold text-black flex-wrap gap-1">
                      <div {...bp('i-number')}><span {...ed('labels','number')}>{L.number || 'رقم القائمة'}</span><span>: </span><span className="font-mono underline">{invoice.invoiceNumber}</span></div>
                      {invoice.seal && dz.showSealCode !== false && (
                        <div className="text-[10px]">
                          <span {...ed('labels','sealCode')}>{L.sealCode || 'بصمة التحقق'}</span><span>: </span>
                          <bdi className="font-mono underline">{invoice.seal.replace(/-/g, '').slice(0, 6)}</bdi>
                        </div>
                      )}
                      <div {...bp('i-date')}><span {...ed('labels','date')}>{L.date || 'التاريخ'}</span><span>: </span><span>{dayName} </span><span className="font-mono">{dateFormatted}</span>{editedFormatted && <span> — تاريخ التعديل: <span className="font-mono">{editedFormatted}</span></span>}</div>
                      <div {...bp('i-customer')}><span {...ed('labels','customer')}>{L.customer || 'السيد'}</span><span>: </span><span className="underline">{invoice.customerName}</span></div>
                      {repNameToShow && (
                        <div {...bp('i-rep')}><span {...ed('labels','rep')}>{L.rep || 'المندوب'}</span><span>: </span><span className="underline">{repNameToShow}</span></div>
                      )}
                      {!isThermal && paginatedPages.length > 1 && (
                        <div className="text-[10px] bg-slate-100 px-2 py-0.5 rounded font-mono border border-slate-300">
                          صفحة {pageIdx + 1} من {paginatedPages.length}
                        </div>
                      )}
                    </div>
                    )}
                  </>
                )}

                {/* ترويسة مصغرة للصفحات التالية */}
                {!page.isFirst && !isThermal && (
                  <div className="border-b-2 border-black pb-1.5 flex items-center justify-between text-[11px] font-bold text-black">
                    <div>تابع قائمة: <span className="font-mono">{invoice.invoiceNumber}</span> - السيد: {invoice.customerName}</div>
                    <div className="text-[10px] bg-slate-100 px-2 py-0.5 rounded font-mono border border-slate-300">
                      صفحة {pageIdx + 1} من {paginatedPages.length}
                    </div>
                  </div>
                )}

                {/* جدول المواد */}
                <div {...bp('table', { order: orderOf('table') })} className={`border border-black rounded overflow-hidden ${isCashier ? 'cashier-table' : ''}`}>
                  <table className="w-full text-right border-collapse text-[10px] sm:text-[10.5px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-black text-black font-black">
                        {tblCols.map((c, ci) => (
                          <th key={c.id} {...colDrag(c.id)} className={`${c.thCls} ${ci === tblCols.length - 1 ? '' : 'border-l border-black'}`} onClick={editor ? () => editor.setSelected('col:' + c.id) : undefined} style={{ ...(dz.colWidth?.[c.id] ? { width: dz.colWidth[c.id] + '%' } : {}), ...(editor ? { cursor: 'grab', outline: editor.selected === 'col:' + c.id ? '2px solid #7c3aed' : '1px dashed #c4b5fd' } : {}) }}>{editor && <span className="no-print" style={{ display: 'flex', justifyContent: 'center', gap: 2 }}><button type="button" title="تحريك لليمين" onPointerDown={(e) => e.stopPropagation()} onClick={() => moveCol(c.id, -1)} style={{ fontSize: 10, cursor: 'pointer' }}>▶</button><button type="button" title="تحريك لليسار" onPointerDown={(e) => e.stopPropagation()} onClick={() => moveCol(c.id, 1)} style={{ fontSize: 10, cursor: 'pointer' }}>◀</button></span>}{c.th}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {page.items.map((item, itemIdx) => {
                        const rowNumber = page.startIndex + itemIdx + 1;
                        const isLastRow = itemIdx === page.items.length - 1;
                        return (
                          <tr key={itemIdx} className={`font-semibold leading-normal ${isLastRow ? '' : 'border-b border-black/30'}`}>
                            {tblCols.map((c, ci) => (
                              <td key={c.id} className={`${c.tdCls} ${ci === tblCols.length - 1 ? '' : 'border-l border-black'}`} style={dz.colWidth?.[c.id] ? { width: dz.colWidth[c.id] + '%' } : undefined}>{c.td(item, rowNumber)}</td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* أسفل الفاتورة لـ A4 / A5 */}
              {page.isLast && !isThermal && (
                <div className="space-y-3 pt-4 mt-auto">
                  <div className={`flex justify-between items-start gap-3 ${dz.swapBottom ? 'flex-row-reverse' : ''}`}>
                    <div {...bp('notes')} className="text-[10px] text-slate-700 flex-1 space-y-1">
                      {invoice.notes && (
                        <div className="border border-black rounded p-1.5 bg-slate-50 font-bold leading-relaxed break-words whitespace-pre-wrap min-w-0">
                          <span className="text-black font-black"><span {...ed('labels','notes')}>{L.notes || 'الملاحظات'}</span>: </span>
                          <span>{invoice.notes}</span>
                        </div>
                      )}
                      {(invoice.specialNote?.trim() || settings.invoiceFooterNote) && (
                        <p className="border border-slate-300 rounded p-1.5 bg-slate-50 font-bold leading-relaxed">
                          {invoice.specialNote?.trim() || settings.invoiceFooterNote}
                        </p>
                      )}
                    </div>

                    <div {...bp('totals')} className={`w-56 border border-black rounded overflow-hidden shrink-0 ${isCashier ? 'cashier-totals' : ''}`}>
                      <table className="w-full text-right border-collapse text-[10.5px] font-bold">
                        <tbody>
                          {totalsRows.map((r, idx) => (
                            <tr key={r.id} data-testid={`print-total-${r.id}`} {...totDrag(r.id)} className={`${idx < totalsRows.length - 1 ? 'border-b border-black' : ''} ${r.strong ? 'bg-slate-50 font-black' : ''}`}>
                              <td className={`py-0.5 px-2 border-l border-black ${r.strong ? '' : 'bg-slate-100'}`}>{r.label}</td>
                              <td className={`py-0.5 px-2 font-mono text-left ${r.strong ? 'text-xs' : ''} ${r.tone === 'rose' ? 'text-rose-700' : r.tone === 'green' ? 'text-emerald-700' : ''}`}>{r.value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {dz.showSignatures !== false && (
                  <div {...bp('sign')} className="flex justify-between pt-2 px-6 text-[10.5px] font-bold border-t border-black/40">
                    <div><span {...edr('signReceiver')}>{dz.signReceiver || 'توقيع المستلم'}</span>: .....................</div>
                    <div><span {...edr('signSeller')}>{dz.signSeller || 'توقيع البائع'}</span>: .....................</div>
                  </div>
                  )}
                  <PromoFooter />
                </div>
              )}

              {/* أسفل الفاتورة للورق الحراري (مضبوط بالكامل ضد الانقطاع الجانبي) */}
              {isThermal && (
                <div {...bp('totals')} className={`border-t border-black pt-1.5 mt-2 space-y-0.5 text-[9.5px] font-bold w-full ${isCashier ? 'cashier-totals' : ''}`}>
                  {totalsRows.map((r) => (
                    <div key={r.id} data-testid={`print-total-${r.id}`} className={`flex justify-between items-center px-0.5 ${r.strong ? 'font-black border-t border-dotted border-black pt-0.5' : ''}`}>
                      <span>{r.label}:</span>
                      <span className="font-mono">{r.value}</span>
                    </div>
                  ))}
                  {invoice.notes && (
                    <div className="border-t border-dotted border-black pt-1 mt-1 text-[8.5px] text-slate-800 break-words whitespace-pre-wrap">
                      <span className="font-black">ملاحظات: </span>
                      <span>{invoice.notes}</span>
                    </div>
                  )}
                  {(invoice.specialNote?.trim() || settings.invoiceFooterNote) && (
                    <div className="text-center text-[8.5px] text-slate-700 pt-1 border-t border-dotted border-black mt-1">
                      {invoice.specialNote?.trim() || settings.invoiceFooterNote}
                    </div>
                  )}
                  <PromoFooter />
                </div>
              )}
            </div>
          ))}
        </div>

      </div>

      <PartialReturnModal
        invoice={invoice}
        isOpen={isPartialReturnOpen}
        onClose={() => { clearApprovalGrant(); setIsPartialReturnOpen(false); }}
        onSuccess={() => {
          setIsPartialReturnOpen(false);
          onClose();
        }}
      />

    </div>
  );
  // الإرسال الخفي: تُرسم القائمة خارج الشاشة (بدون أن يراها أحد) ثم يُلتقط منها ملف PDF
  const shown = hiddenSend && !reveal ? <div aria-hidden style={{ position: 'fixed', left: 0, top: 0, width: 1000, height: 1400, transform: 'translateX(-300vw)', pointerEvents: 'none' }}>{ui}</div> : ui;
  return portalTarget ? createPortal(shown, portalTarget) : shown;
};

export default InvoicePrintModal;

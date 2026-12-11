import { normAr } from './arabicSearch';
import { INTERNAL_BARCODE_LENGTH } from './barcodeGen';
import { getPiecePrice } from './pricing';
import type { InvoiceItem, Product, PriceType } from '../types';

/** سطر منسوخ: يحمل هوية المادة (باركود/اسم) والكمية فقط؛ السعر يُؤخذ من المحل الذي يُلصق فيه. */
export interface CopiedLine { code: string; name: string; qty: number; weighted?: boolean }
export interface CopiedList { id: string; at: string; name: string; note: string; from: string; lines: CopiedLine[] }

const KEY = 'copied_lists_v1'; // خارج cached_pos_* فلا يُمسح عند تبديل الحساب/الفرع على نفس الجهاز
const MAX = 50;

export const loadCopied = (): CopiedList[] => { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const save = (l: CopiedList[]) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, MAX))); window.dispatchEvent(new Event('copied-lists-changed')); } catch { /* ignore */ } };

export const linesFromItems = (items: InvoiceItem[]): CopiedLine[] =>
  (items || []).filter((i) => !i.isGift && (Number(i.quantity) || 0) > 0).map((i) => ({
    code: String(i.code || ''), name: String(i.productName || i.name || ''),
    qty: i.isWeighted ? Number(i.quantity) : Number(i.deductedPieces ?? i.quantity), weighted: !!i.isWeighted || undefined,
  }));

export const addCopied = (c: Omit<CopiedList, 'id' | 'at'>): CopiedList => {
  const item: CopiedList = { ...c, id: 'cl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(), name: c.name.trim().slice(0, 80), note: c.note.trim().slice(0, 200) };
  save([item, ...loadCopied()]);
  return item;
};
export const removeCopied = (id: string) => save(loadCopied().filter((x) => x.id !== id));

/** مطابق المواد: بالباركود (غير الداخلي ذي 16 رقماً) ثم بالاسم. */
export function productMatcher(products: Product[]): (code: string, name: string) => Product | undefined {
  const byCode = new Map<string, Product>(); const byName = new Map<string, Product>();
  for (const p of products) {
    for (const c of [p.code, ...(p.extraCodes || [])]) { const k = String(c ?? '').trim(); if (k && k.length !== INTERNAL_BARCODE_LENGTH && !byCode.has(k)) byCode.set(k, p); }
    const n = normAr(p.name || ''); if (n && !byName.has(n)) byName.set(n, p);
  }
  return (code, name) => { const k = (code || '').trim(); return (k && k.length !== INTERNAL_BARCODE_LENGTH ? byCode.get(k) : undefined) || byName.get(normAr(name || '')); };
}

/** يطابق أسطر القائمة المنسوخة بمواد هذا المحل. */
export function buildCartItems(lines: CopiedLine[], products: Product[], priceType: PriceType): { items: InvoiceItem[]; missing: string[] } {
  const find = productMatcher(products);
  const items: InvoiceItem[] = []; const missing: string[] = [];
  for (const l of lines) {
    const p = find(l.code, l.name);
    if (!p || !(l.qty > 0)) { missing.push(l.name || l.code); continue; }
    const weighted = !!(p.isWeighted || p.unit === 'كغم' || p.unit === 'كيلو');
    const price = getPiecePrice(p, priceType);
    const q = weighted ? l.qty : Math.round(l.qty);
    items.push({
      productId: p.id, productName: p.name, code: p.code, unit: weighted ? 'كغم' : p.unit, priceType, unitType: 'piece',
      piecesPerCarton: weighted ? 1 : (p.piecesPerCarton || 1), deductedPieces: q, costPrice: p.costPrice, unitPrice: price, quantity: q,
      isWeighted: weighted, weightGrams: weighted ? Math.round(q * 1000) : undefined, total: Math.round(q * price),
    } as InvoiceItem);
  }
  return { items, missing };
}

import { InvoiceItem, Product, Promotion, StoreSettings } from '../types';
import { applyPromotions } from './promotions';

export interface OfferRow { key: string; item: InvoiceItem; qty: string; price: string }

const num = (s: string) => { const v = parseFloat(s); return Number.isFinite(v) ? v : 0; };

/**
 * خصم العروض لكل سطر (بحسب الكمية والسعر الحاليين في نافذة تعديل القائمة).
 * تُحسب العروض كما كانت تعمل يوم القائمة. سطور الهدايا تُستثنى. الناتج: مفتاح السطر ← مبلغ الخصم.
 */
export function rowOffers(
  rows: OfferRow[],
  promotions: Promotion[] | undefined,
  products: Product[],
  settings: Pick<StoreSettings, 'promoDiscountDisplay' | 'promoOfferDisplay'>,
  date: Date
): Map<string, number> {
  const live = rows.filter((r) => !r.item.isGift);
  const items = live.map((r) => {
    const q = num(r.qty), p = num(r.price);
    const f = r.item.quantity > 0 && typeof r.item.deductedPieces === 'number' ? r.item.deductedPieces / r.item.quantity : undefined;
    return {
      ...r.item,
      quantity: q,
      unitPrice: p,
      deductedPieces: f !== undefined ? q * f : r.item.deductedPieces,
      total: Math.round(q * p),
      discount: undefined,
      isCustomPrice: r.item.isCustomPrice || p !== r.item.unitPrice,
    } as InvoiceItem;
  });
  const res = applyPromotions(items, promotions, products, settings, date);
  const out = new Map<string, number>();
  live.forEach((r, i) => out.set(r.key, Math.max(0, Number(res.items[i]?.discount) || 0)));
  return out;
}

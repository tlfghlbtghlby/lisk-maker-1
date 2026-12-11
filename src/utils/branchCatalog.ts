import { createClient } from '@supabase/supabase-js';
import { branchCloudSession, type Branch } from './branches';
import { normAr } from './arabicSearch';
import { INTERNAL_BARCODE_LENGTH } from './barcodeGen';
import type { Product } from '../types';

export type PriceField = 'retailPrice' | 'wholesalePrice' | 'superWholesalePrice' | 'specialPrice' | 'costPrice';
export const PRICE_FIELD_LABELS: Record<PriceField, string> = {
  retailPrice: 'سعر البيع المفرد', wholesalePrice: 'سعر الجملة', superWholesalePrice: 'جملة الجملة', specialPrice: 'السعر الخاص', costPrice: 'سعر الشراء',
};
export interface SyncOptions { fields: PriceField[]; addMissing: boolean }
export interface SyncPlan { updates: Product[]; originals: Product[]; adds: Product[]; matchedByName: number; unchanged: number; skippedUsd: number; changes: { name: string; field: PriceField; from: number; to: number }[] }

const PAGE = 1000;
/** مواد الفرع من سحابته الخاصة (قراءة فقط بمفتاح مؤقت من الخادم). */
export async function fetchBranchProducts(b: Branch): Promise<Product[]> {
  return fetchProductsWith(await branchCloudSession(b.uid), b.uid);
}
/** نفس القراءة بجلسة جاهزة (طلبات النسخ: الخادم يعطي جلسة المصدر للمستلم). */
export async function fetchProductsWith({ access_token, cloud }: { access_token: string; cloud: NonNullable<Branch['cloud']> }, uid: string): Promise<Product[]> {
  const cl = createClient(cloud.url, cloud.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${access_token}` } } });
  if (cloud.delta) {
    const out: Product[] = [];
    for (let off = 0; ; off += PAGE) {
      const { data, error } = await cl.from('documents').select('data').eq('collection', 'r_products').range(off, off + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const r of data || []) { const d: any = (r as any).data; if (d && !d._deleted && d.id) out.push(d); }
      if (!data || data.length < PAGE) break;
    }
    return out;
  }
  const { data, error } = await cl.from('documents').select('data').eq('collection', 'stores').eq('id', 'store_' + uid).maybeSingle();
  if (error) throw new Error(error.message);
  const arr = (data as any)?.data?.products;
  return Array.isArray(arr) ? arr : [];
}

const bc = (p: Partial<Product>): string[] => [p.code, ...(p.extraCodes || [])].map((c) => String(c ?? '').trim()).filter((c) => c && c.length !== INTERNAL_BARCODE_LENGTH);
const nm = (p: Partial<Product>) => normAr(p.name || '');
const isUsd = (p: Partial<Product>) => p.priceCurrency === 'USD';

/** الربط بالباركود؛ والمواد بلا باركود أو بباركود داخلي (16 رقماً) تُربط بالاسم. يحسب خطة التغيير دون تنفيذ أي شيء. */
export function planSync(local: Product[], source: Product[], opts: SyncOptions, ownerUid: string, now = new Date().toISOString()): SyncPlan {
  const byCode = new Map<string, Product>();
  const byName = new Map<string, Product>();
  for (const p of local) { for (const c of bc(p)) if (!byCode.has(c)) byCode.set(c, p); const n = nm(p); if (n && !byName.has(n)) byName.set(n, p); }
  const plan: SyncPlan = { updates: [], originals: [], adds: [], matchedByName: 0, unchanged: 0, skippedUsd: 0, changes: [] };
  const seen = new Set<string>();
  for (const sp of source) {
    if (!sp || !sp.name) continue;
    const codes = bc(sp);
    let lp: Product | undefined;
    let viaName = false;
    for (const c of codes) { lp = byCode.get(c); if (lp) break; }
    if (!lp && !codes.length) { lp = byName.get(nm(sp)); viaName = !!lp; }
    if (lp) {
      if (seen.has(lp.id)) continue;
      seen.add(lp.id);
      if (isUsd(lp) || isUsd(sp)) { plan.skippedUsd++; continue; }
      const next: Product = { ...lp };
      let changed = false;
      for (const f of opts.fields) {
        const to = Number((sp as any)[f]);
        if (!Number.isFinite(to) || to < 0 || (sp as any)[f] === undefined || (sp as any)[f] === null) continue;
        const from = Number((lp as any)[f]) || 0;
        if (from === to) continue;
        (next as any)[f] = to; changed = true;
        if (plan.changes.length < 200) plan.changes.push({ name: lp.name, field: f, from, to });
      }
      if (changed) { next.updatedAt = now; plan.updates.push(next); plan.originals.push(lp); if (viaName) plan.matchedByName++; } else plan.unchanged++;
    } else if (opts.addMissing) {
      const { serials: _s, expiryBatches: _e, purchaseLog: _l, ...rest } = sp as any;
      plan.adds.push({ ...rest, id: 'prod_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) + '_' + plan.adds.length, stock: 0, ownerUid, createdAt: now, updatedAt: now } as Product);
    }
  }
  return plan;
}

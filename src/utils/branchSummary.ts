import { createClient } from '@supabase/supabase-js';
import { branchCloudSession, type Branch } from './branches';

export type PeriodKey = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';
export interface Period { k: PeriodKey; from?: string; to?: string }
export interface Summary { count: number; sales: number; cost: number; profit: number; at: number }

export const PERIOD_LABELS: Record<PeriodKey, string> = { today: 'اليوم', week: 'آخر 7 أيام', month: 'هذا الشهر', year: 'هذه السنة', all: 'كل الفترات', custom: 'فترة محددة' };

const pKey = (uid: string) => `branch_period_${uid}`;
/** الفترة المحفوظة لهذا الفرع (الافتراضي: اليوم) */
export function loadPeriod(uid: string): Period {
  try { const p = JSON.parse(localStorage.getItem(pKey(uid)) || 'null'); if (p && p.k in PERIOD_LABELS) return p; } catch { /* ignore */ }
  return { k: 'today' };
}
export function savePeriod(uid: string, p: Period) { try { localStorage.setItem(pKey(uid), JSON.stringify(p)); } catch { /* ignore */ } }

/** حدود الفترة بالتوقيت المحلي: [من، إلى) ككائني Date أو null لمفتوح */
export function rangeOf(p: Period, now = new Date()): { from: Date | null; to: Date | null } {
  const sod = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (p.k === 'today') return { from: sod(now), to: null };
  if (p.k === 'week') { const d = sod(now); d.setDate(d.getDate() - 6); return { from: d, to: null }; }
  if (p.k === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: null };
  if (p.k === 'year') return { from: new Date(now.getFullYear(), 0, 1), to: null };
  if (p.k === 'custom') {
    const f = p.from ? new Date(p.from + 'T00:00:00') : null;
    const t = p.to ? new Date(p.to + 'T00:00:00') : null;
    if (t) t.setDate(t.getDate() + 1);
    return { from: f, to: t };
  }
  return { from: null, to: null };
}

/** يجمع قوائم الفرع للفترة بنفس معادلة شاشة التقارير: المبيعات = total، الكلفة = totalCost، الربح = netProfit. */
export function sumInvoices(list: any[], p: Period): Summary {
  const { from, to } = rangeOf(p);
  let count = 0, sales = 0, cost = 0, profit = 0;
  for (const i of list) {
    if (!i || i._deleted) continue;
    const d = new Date(i.date);
    if (isNaN(d.getTime())) continue;
    if (from && d < from) continue;
    if (to && d >= to) continue;
    count++; sales += Number(i.total) || 0; cost += Number(i.totalCost) || 0; profit += Number(i.netProfit) || 0;
  }
  return { count, sales, cost, profit, at: Date.now() };
}

const PAGE = 1000;
/** يقرأ قوائم الفرع من سحابته الخاصة بمفتاح دخول مؤقت يصدره الخادم (قراءة فقط، لا يمسّ مزامنة الفرع). */
export async function fetchBranchSummary(b: Branch, p: Period): Promise<Summary> {
  const { access_token, cloud } = await branchCloudSession(b.uid);
  const cl = createClient(cloud.url, cloud.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${access_token}` } } });
  const all: any[] = [];
  if (cloud.delta) {
    // مزامنة التغييرات: كل قائمة صف مستقل في r_invoices (نحمّل الأقدم للأحدث ونصفّي بالتاريخ محلياً لتوحيد المنطق)
    const { from } = rangeOf(p);
    for (let off = 0; ; off += PAGE) {
      let q = cl.from('documents').select('data').eq('collection', 'r_invoices');
      if (from) q = q.gte('data->>date', from.toISOString().slice(0, 10)); // تقريب آمن بيوم: التصفية الدقيقة بعده
      const { data, error } = await q.range(off, off + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const r of data || []) all.push((r as any).data);
      if (!data || data.length < PAGE) break;
    }
  } else {
    const { data, error } = await cl.from('documents').select('data').eq('collection', 'stores').eq('id', 'store_' + b.uid).maybeSingle();
    if (error) throw new Error(error.message);
    const inv = (data as any)?.data?.invoices;
    if (Array.isArray(inv)) all.push(...inv);
  }
  return sumInvoices(all, p);
}

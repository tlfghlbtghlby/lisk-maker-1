import { createClient } from '@supabase/supabase-js';
import { branchCloudSession, type Branch } from './branches';
import type { Customer } from '../types';

const PAGE = 1000;
/** زبائن الفرع من سحابته الخاصة (قراءة فقط). */
export async function fetchBranchCustomers(b: Branch): Promise<Customer[]> {
  const { access_token, cloud } = await branchCloudSession(b.uid);
  const cl = createClient(cloud.url, cloud.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${access_token}` } } });
  if (cloud.delta) {
    const out: Customer[] = [];
    for (let off = 0; ; off += PAGE) {
      const { data, error } = await cl.from('documents').select('data').eq('collection', 'r_customers').range(off, off + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const r of data || []) { const d: any = (r as any).data; if (d && !d._deleted && d.id) out.push(d); }
      if (!data || data.length < PAGE) break;
    }
    return out;
  }
  const { data, error } = await cl.from('documents').select('data').eq('collection', 'stores').eq('id', 'store_' + b.uid).maybeSingle();
  if (error) throw new Error(error.message);
  const arr = (data as any)?.data?.customers;
  return Array.isArray(arr) ? arr : [];
}

/** مفتاح الهاتف للمطابقة: آخر 10 أرقام (يتجاهل 964/0 والمسافات). أقل من 7 أرقام = لا مطابقة. */
export const phoneKey = (p?: string): string => {
  const d = String(p || '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
  return d.length < 7 ? '' : d.slice(-10);
};

/** ما على الزبون عند الفروع الأخرى: خريطة مفتاح الهاتف ← مجموع الدين وتفصيله. */
export function otherBranchDebts(perBranch: { name: string; customers: Customer[] }[]): Map<string, { total: number; parts: { branch: string; debt: number }[] }> {
  const m = new Map<string, { total: number; parts: { branch: string; debt: number }[] }>();
  for (const b of perBranch) for (const c of b.customers) {
    const k = phoneKey(c.phone); const d = Number(c.totalDebt) || 0;
    if (!k || !d) continue;
    const e = m.get(k) || { total: 0, parts: [] };
    e.total += d; e.parts.push({ branch: b.name, debt: d }); m.set(k, e);
  }
  return m;
}

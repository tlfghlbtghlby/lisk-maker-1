import { supabaseUrl, supabaseAnonKey, getActiveLocalSession } from '../supabase';

export interface ArchivePolicy { months: number; pending: { months: number; at: string } | null }
const KEY = 'archive_months_approved';

async function call(op: string, extra: Record<string, unknown> = {}): Promise<ArchivePolicy> {
  const s: any = getActiveLocalSession();
  if (!s?.uid || typeof s.passwordHash !== 'string') throw new Error('سجّل الدخول أولاً.');
  const r = await fetch(`${supabaseUrl}/functions/v1/archive-policy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
    body: JSON.stringify({ op, uid: s.uid, passwordHash: s.passwordHash, ...extra }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error('تعذّر إكمال الطلب، تحقق من الاتصال.');
  try { localStorage.setItem(KEY, String(j.months)); } catch { /* ignore */ }
  return { months: j.months, pending: j.pending || null };
}
export const getArchivePolicy = () => call('get');
export const requestArchiveMonths = (months: number) => call('request', { months });
export const cancelArchiveRequest = () => call('cancel');

/** المدة المعتمدة من الإدارة (الافتراضي 3). عند انقطاع الاتصال تُستعمل آخر قيمة معروفة، وإلا 3. */
export async function approvedMonths(): Promise<number> {
  try { return (await call('get')).months; } catch { /* offline */ }
  try { const v = Number(localStorage.getItem(KEY)); if ([3, 6, 9, 12].includes(v)) return v; } catch { /* ignore */ }
  return 3;
}

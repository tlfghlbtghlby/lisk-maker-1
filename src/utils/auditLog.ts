// سجل تدقيق للعمليات الحساسة (حذف/إرجاع/تعديل أسعار/إغلاق شفت/استعادة…).
// يُحفظ محلياً أولاً، ثم يُرفع إلى سحابة المحل الخاصة (collection=audit، صف لكل قيد) ويُحذف منها ما مضى عليه أكثر من 7 أيام،
// فيرى المدير في تطبيق الويب عمليات كل الأجهزة. كل قيد يحمل معرّف الجهاز لتُعرض تسميته من إعدادات المدير.
import { shopClientFor } from './shopCloud';
import { getOrCreateDeviceId, detectPlatform } from './deviceSession';

const KEY = 'mufakir_audit_log';
const PENDING = 'mufakir_audit_pending';
const PRUNED = 'mufakir_audit_pruned';
const MAX = 600;
const MAX_PENDING = 300;
export const AUDIT_KEEP_DAYS = 7;

export interface AuditEntry {
  t: string; // ISO
  who: string;
  action: string;
  detail: string;
  d?: string; // معرّف الجهاز
  p?: string; // المنصة: android | web | windows
}

const read = (k: string): AuditEntry[] => {
  try {
    const v = JSON.parse(localStorage.getItem(k) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

export function readAudit(): AuditEntry[] {
  return read(KEY);
}

const currentUid = (): string => {
  try { return JSON.parse(localStorage.getItem('active_client_session') || 'null')?.uid || ''; } catch { return ''; }
};
const cloudClient = () => { const uid = currentUid(); return uid ? shopClientFor('stores', 'store_' + uid) : null; };

let flushing = false;
let timer: any = null;

/** يرفع القيود المعلّقة إلى سحابة المحل (يبقى المعلّق محلياً عند الفشل أو إن لم تكن للحساب سحابة خاصة). */
export async function flushAudit(): Promise<void> {
  if (flushing) return;
  const cl = cloudClient();
  if (!cl) return;
  const pending = read(PENDING);
  if (!pending.length) { void pruneAudit(cl); return; }
  flushing = true;
  try {
    const rows = pending.map((e, i) => ({
      collection: 'audit',
      id: `a_${e.t}_${(e.d || 'x').slice(-6)}${i}${Math.random().toString(36).slice(2, 5)}`,
      data: e,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await cl.from('documents').upsert(rows, { onConflict: 'collection,id' });
    if (!error) {
      const left = read(PENDING).filter((e) => !pending.some((p) => p.t === e.t && p.action === e.action && p.detail === e.detail));
      localStorage.setItem(PENDING, JSON.stringify(left));
      void pruneAudit(cl);
    }
  } catch { /* يبقى معلّقاً */ }
  flushing = false;
}

/** حذف القيود الأقدم من 7 أيام (مرة كل يوم لكل جهاز). */
async function pruneAudit(cl: any): Promise<void> {
  try {
    const day = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem(PRUNED) === day) return;
    const cutoff = new Date(Date.now() - AUDIT_KEEP_DAYS * 86400000).toISOString();
    const { error } = await cl.from('documents').delete().eq('collection', 'audit').lt('id', 'a_' + cutoff);
    if (!error) localStorage.setItem(PRUNED, day);
  } catch {}
}

/** سجل كل أجهزة المحل من السحابة (الأحدث أولاً)، مع القيود التي لم تُرفع بعد. */
export async function fetchCloudAudit(): Promise<{ list: AuditEntry[]; cloud: boolean }> {
  const cl = cloudClient();
  const local = read(PENDING);
  if (!cl) return { list: readAudit(), cloud: false };
  try {
    const { data, error } = await cl.from('documents').select('data').eq('collection', 'audit').order('id', { ascending: false }).limit(1000);
    if (error) throw error;
    const list = (data || []).map((r: any) => r.data as AuditEntry).filter(Boolean);
    return { list: [...local, ...list].sort((a, b) => (a.t < b.t ? 1 : -1)), cloud: true };
  } catch {
    return { list: readAudit(), cloud: false };
  }
}

export function logAudit(action: string, detail: string, who: string): void {
  try {
    let d = '';
    try { d = getOrCreateDeviceId(); } catch {}
    const entry: AuditEntry = { t: new Date().toISOString(), who: who || '—', action, detail: String(detail || '').slice(0, 300), d, p: detectPlatform() };
    const list = readAudit();
    list.unshift(entry);
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    const pend = read(PENDING);
    pend.push(entry);
    localStorage.setItem(PENDING, JSON.stringify(pend.slice(-MAX_PENDING)));
    window.dispatchEvent(new Event('mufakir-audit-change'));
    clearTimeout(timer);
    timer = setTimeout(() => { void flushAudit(); }, 2000);
  } catch {}
}

export function clearAudit(): void {
  try { localStorage.removeItem(KEY); window.dispatchEvent(new Event('mufakir-audit-change')); } catch {}
}

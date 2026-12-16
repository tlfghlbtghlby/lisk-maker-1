// ربط برنامج التسجيل بحساب المحل عبر مفتاح واحد يلصقه صاحب المحل مرة واحدة. المفتاح يُحفظ مشفّراً بحماية ويندوز (keyStore)
// ولا يوجد أي سرّ داخل البرنامج نفسه (العنوان والمفتاح العام ثابتان وعامّان بطبيعتهما). الصور لا تُرفع: أوقات الحضور فقط.
import fs from 'node:fs';

const MAIN = 'https://obodoxxzolgcwvzkkoua.supabase.co';
const ANON = 'sb_publishable_0aNPlD59KqYsmVr8r_tMEw_wpgmlj2o';
export const KEY_RE = /^MFK1-[A-Za-z0-9_-]{20,400}$/;

export function createCloud({ keyStore, pendingFile, base = MAIN }) {
  const loadPending = () => { try { const l = JSON.parse(fs.readFileSync(pendingFile(), 'utf-8')); return Array.isArray(l) ? l : []; } catch { return []; } };
  const savePending = (l) => { try { fs.mkdirSync(pendingFile().replace(/[\\/][^\\/]*$/, ''), { recursive: true }); fs.writeFileSync(pendingFile(), JSON.stringify(l)); } catch { /* تجاهل */ } };

  async function call(key, body) {
    try {
      const r = await fetch(`${base}/functions/v1/staff-api`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` }, body: JSON.stringify({ key, ...body }), signal: AbortSignal.timeout(20000) });
      const j = await r.json().catch(() => ({}));
      return r.ok ? j : { ok: false, error: j.error || 'http' + r.status, status: r.status };
    } catch { return { ok: false, error: 'offline' }; }
  }

  const linked = () => !!keyStore.get();
  /** يتحقق من المفتاح عند الخادم ثم يحفظه مشفّراً. */
  async function setKey(raw) {
    const k = String(raw || '').trim();
    if (!KEY_RE.test(k)) return { ok: false, text: 'المفتاح غير صحيح، انسخه كاملاً' };
    if (linked()) return { ok: false, text: 'هذا الجهاز مربوط بالفعل' };
    const r = await call(k, { op: 'ping' });
    if (!r.ok) return { ok: false, text: r.error === 'offline' ? 'تأكد من اتصال الإنترنت ثم أعد المحاولة' : r.error === 'denied' ? 'المفتاح غير صالح أو أُوقف' : 'تعذّر الربط، حاول لاحقاً' };
    if (!keyStore.set(k)) return { ok: false, text: 'تعذّر حفظ المفتاح بأمان على هذا الجهاز' };
    return { ok: true };
  }
  let lastAt = '';
  const clear = () => { keyStore.clear(); savePending([]); lastAt = ''; };

  /** قائمة الموظفين من الحساب، أو null إن تعذّر أو كانت فارغة (لا تُمسح القائمة المحلية بسبب فشل). */
  async function employees() {
    const k = keyStore.get(); if (!k) return null;
    const r = await call(k, { op: 'employees', since: lastAt });
    if (r.error === 'denied') { clear(); return null; } // المفتاح أُوقف من صاحب المحل
    if (!r.ok || r.same || !Array.isArray(r.list) || !r.list.length) return null; // لم تتغير القائمة (رد صغير) أو تعذّر
    lastAt = String(r.at || '');
    return r.list;
  }

  const enqueue = (p) => { if (linked()) { const l = loadPending(); l.push(p); savePending(l); } };
  let flushing = false;
  async function flush() {
    const k = keyStore.get(); if (!k || flushing) return;
    flushing = true;
    try {
      const keep = [];
      let stop = false;
      for (const p of loadPending()) {
        if (stop) { keep.push(p); continue; }
        const r = await call(k, { op: 'punch', ...p });
        if (r.ok || r.status === 400) continue; // نُجحت أو مرفوضة نهائياً (موظف محذوف مثلاً)
        if (r.error === 'denied') { clear(); return; }
        keep.push(p); stop = r.error === 'offline'; // لا إنترنت: أبقِ الباقي لوقت لاحق
      }
      savePending(keep);
    } finally { flushing = false; }
  }
  return { linked, setKey, clear, employees, enqueue, flush, pending: () => loadPending().length };
}

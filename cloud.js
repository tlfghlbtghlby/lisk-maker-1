// ربط برنامج التسجيل بحساب المحل عبر مفتاح واحد يلصقه صاحب المحل مرة واحدة. المفتاح يُحفظ مشفّراً بحماية ويندوز (keyStore).
// المفتاح MFK2-<base64url(JSON {r: عنوان سحابة المحل, k: مفتاحها العام, s: سرّ التسجيل})>: البرنامج يكلّم سحابة المحل مباشرة
// عبر الدالة staff_api (لا وسيط)، ولا يوجد أي سرّ داخل البرنامج نفسه. الصور لا تُرفع: أوقات الحضور فقط.
import fs from 'node:fs';

export const KEY_RE = /^MFK2-[A-Za-z0-9_-]{40,1500}$/;
const defaultUrlOk = (u) => /^https:\/\/[a-z0-9-]{3,63}\.supabase\.co$/i.test(u);

/** يفك المفتاح ويتحقق من شكله؛ null إن كان غير صالح. urlOk يُستبدل في الاختبارات فقط. */
export function parseKey(raw, urlOk = defaultUrlOk) {
  const m = /^MFK2-([A-Za-z0-9_-]{40,1500})$/.exec(String(raw || '').trim());
  if (!m) return null;
  try {
    const j = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf-8'));
    const url = String(j.r || '').trim().replace(/\/+$/, ''), anon = String(j.k || ''), secret = String(j.s || '');
    return urlOk(url) && /^[A-Za-z0-9._-]{20,800}$/.test(anon) && /^[0-9a-f]{64}$/.test(secret) ? { url, anon, secret } : null;
  } catch { return null; }
}

export function createCloud({ keyStore, pendingFile, urlOk }) {
  const loadPending = () => { try { const l = JSON.parse(fs.readFileSync(pendingFile(), 'utf-8')); return Array.isArray(l) ? l : []; } catch { return []; } };
  const savePending = (l) => { try { fs.mkdirSync(pendingFile().replace(/[\\/][^\\/]*$/, ''), { recursive: true }); fs.writeFileSync(pendingFile(), JSON.stringify(l)); } catch { /* تجاهل */ } };

  /** ينادي الدالة staff_api في سحابة المحل؛ الأخطاء المنطقية ترجع {ok:false,error} (denied/bad_request)، والشبكة offline، وغياب الدالة no_gateway. */
  async function call(key, op, arg = {}) {
    const k = parseKey(key, urlOk); if (!k) return { ok: false, error: 'denied' };
    try {
      const r = await fetch(`${k.url}/rest/v1/rpc/staff_api`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k.anon, Authorization: `Bearer ${k.anon}` }, body: JSON.stringify({ p_secret: k.secret, p_op: op, p_arg: arg }), signal: AbortSignal.timeout(20000) });
      const j = await r.json().catch(() => null);
      if (r.ok && j && typeof j === 'object') return j;
      return { ok: false, error: r.status === 404 ? 'no_gateway' : 'http' + r.status, status: r.status };
    } catch { return { ok: false, error: 'offline' }; }
  }

  const linked = () => !!keyStore.get();
  /** يتحقق من المفتاح عند الخادم ثم يحفظه مشفّراً. */
  async function setKey(raw) {
    const k = String(raw || '').trim();
    if (!parseKey(k, urlOk)) return { ok: false, text: 'المفتاح غير صحيح، انسخه كاملاً' };
    if (linked()) return { ok: false, text: 'هذا الجهاز مربوط بالفعل' };
    const r = await call(k, 'ping');
    if (!r.ok) return { ok: false, text: r.error === 'offline' ? 'تأكد من اتصال الإنترنت ثم أعد المحاولة' : r.error === 'denied' ? 'المفتاح غير صالح أو أُوقف' : r.error === 'no_gateway' ? 'حسابك غير جاهز لهذه الميزة بعد، تواصل مع الدعم' : 'تعذّر الربط، حاول لاحقاً' };
    if (!keyStore.set(k)) return { ok: false, text: 'تعذّر حفظ المفتاح بأمان على هذا الجهاز' };
    return { ok: true };
  }
  let lastAt = '';
  const clear = () => { keyStore.clear(); savePending([]); lastAt = ''; };

  /** قائمة الموظفين من الحساب، أو null إن تعذّر أو كانت فارغة (لا تُمسح القائمة المحلية بسبب فشل). */
  async function employees() {
    const k = keyStore.get(); if (!k) return null;
    const r = await call(k, 'employees', { since: lastAt });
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
        const r = await call(k, 'punch', p);
        if (r.ok || r.error === 'bad_request') continue; // نُجحت أو مرفوضة نهائياً (موظف محذوف أو تاريخ قديم جداً)
        if (r.error === 'denied') { clear(); return; }
        keep.push(p); stop = r.error === 'offline'; // لا إنترنت: أبقِ الباقي لوقت لاحق
      }
      savePending(keep);
    } finally { flushing = false; }
  }
  return { linked, setKey, clear, employees, enqueue, flush, pending: () => loadPending().length };
}

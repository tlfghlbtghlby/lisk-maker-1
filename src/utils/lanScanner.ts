/** إرسال باركود من الهاتف إلى كمبيوتر المحل عبر الشبكة المحلية (بلا إنترنت). */
const KEY = 'mufakir_pc_link';
export interface PcLink { host: string; pin: string }

export function loadPcLink(): PcLink {
  try { const j = JSON.parse(localStorage.getItem(KEY) || '{}'); return { host: String(j.host || ''), pin: String(j.pin || '') }; } catch { return { host: '', pin: '' }; }
}
export function savePcLink(l: PcLink) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* ignore */ } }

/** يقبل 192.168.1.5 أو 192.168.1.5:3456 أو http://... ويرجع أساس العنوان. */
export function baseUrl(host: string): string {
  let h = host.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!h) return '';
  if (!/:\d+$/.test(h)) h += ':3456';
  return 'http://' + h;
}

async function call(url: string, init: RequestInit, ms = 4000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

export type SendResult = { ok: true; found: boolean; name: string } | { ok: false; error: 'bad_pin' | 'blocked' | 'disabled' | 'offline' | 'other' };

export async function pingPc(l: PcLink): Promise<SendResult> {
  try {
    const r = await call(`${baseUrl(l.host)}/api/ping?pin=${encodeURIComponent(l.pin)}`, {});
    if (r.status === 401) return { ok: false, error: 'bad_pin' };
    if (r.status === 403) return { ok: false, error: 'disabled' };
    if (r.status === 429) return { ok: false, error: 'blocked' };
    return r.ok ? { ok: true, found: false, name: '' } : { ok: false, error: 'other' };
  } catch { return { ok: false, error: 'offline' }; }
}

export async function sendCodeToPc(l: PcLink, code: string): Promise<SendResult> {
  try {
    // text/plain لتجنّب طلب preflight
    const r = await call(`${baseUrl(l.host)}/api/scan`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ code, pin: l.pin }) });
    if (r.status === 401) return { ok: false, error: 'bad_pin' };
    if (r.status === 403) return { ok: false, error: 'disabled' };
    if (r.status === 429) return { ok: false, error: 'blocked' };
    const j = await r.json();
    return j.ok ? { ok: true, found: !!j.found, name: String(j.name || '') } : { ok: false, error: 'other' };
  } catch { return { ok: false, error: 'offline' }; }
}

export const errText = (e: string) => ({
  bad_pin: 'رمز PIN غير صحيح',
  blocked: 'محاولات كثيرة، انتظر دقيقة',
  disabled: 'الميزة غير مفعّلة على الكمبيوتر (الإعدادات ← الباركود)',
  offline: 'تعذّر الوصول للكمبيوتر: تأكد أن الهاتف والكمبيوتر على نفس الشبكة وأن العنوان صحيح',
  other: 'تعذّر الإرسال',
} as Record<string, string>)[e] || 'تعذّر الإرسال';

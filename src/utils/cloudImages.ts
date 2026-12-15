// صور المواد المصغّرة في Storage سحابة المحل (bucket عام pimg): تُعرض برابط مباشر بلا المرور بسحابة POS (لا استدعاء دوال ولا إجرس عليها).
import { addImageUsage } from './cloudUsage';
import { createClient } from '@supabase/supabase-js';
import { getShopCloudCfg, shopToken } from './shopCloud';
import { supabaseUrl, supabaseAnonKey } from '../supabase';
import { ownerPasswordHash } from './sharedCert';
import { saveProductImageFromDataUrl } from './productImages';

const BUCKET = 'pimg';
export const cloudImgName = (pid: string) => String(pid).replace(/[^A-Za-z0-9_-]/g, '_') + '.jpg';

/** أساس الروابط العامة لهذا المحل، أو null إن لم تكن له سحابة مفعّلة */
// تخزين R2: يفعّله المدير للمحل؛ الرابط العام يأتي من الخادم ويُحفظ مؤقتاً على الجهاز
let r2On = false;
const r2Key = (uid: string) => `r2base:${uid}`;
const r2Post = async (body: any): Promise<any> => {
  const r = await fetch(`${supabaseUrl}/functions/v1/r2-media`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` }, body: JSON.stringify({ ...body, passwordHash: ownerPasswordHash() }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({})); return r.ok ? j : { error: j?.error || String(r.status) };
};
/** يُستدعى قبل الرفع/العرض: يضبط وضع R2 ويجلب الرابط العام مرة واحدة */
export async function prepareCloudImages(uid: string, enabled: boolean) {
  r2On = enabled;
  if (!enabled) return;
  try { if (localStorage.getItem(r2Key(uid))) return; } catch {}
  const j = await r2Post({ action: 'config', uid }).catch(() => null);
  if (j?.publicBase) { try { localStorage.setItem(r2Key(uid), j.publicBase); } catch {} }
}
export const imageCloudKind = (): 'regular' | 'advanced' => (r2On ? 'advanced' : 'regular');
export function cloudImgBase(uid: string): string | null {
  if (r2On) { try { return localStorage.getItem(r2Key(uid)); } catch { return null; } }
  const c = getShopCloudCfg(uid);
  return c && c.enabled && c.url ? `${c.url.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/` : null;
}

/** يرفع صورة (data URL بصيغة JPEG) بحساب المحل التقني. يرجع null عند النجاح أو نص السبب. */
async function uploadRaw(uid: string, pid: string, dataUrl: string): Promise<string | null> {
  if (r2On) {
    const j = await r2Post({ action: 'sign_put', uid, pid });
    if (!j?.url) return j?.error || 'no_auth';
    const blob = await (await fetch(dataUrl)).blob();
    const r = await fetch(j.url, { method: 'PUT', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
    return r.ok ? null : `r2_${r.status}`;
  }
  const c = getShopCloudCfg(uid);
  if (!c || !c.enabled) return 'no_cloud';
  const token = await shopToken(uid);
  if (!token) return 'no_auth';
  const cl = createClient(c.url, c.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const blob = await (await fetch(dataUrl)).blob();
  const { error } = await cl.storage.from(BUCKET).upload(cloudImgName(pid), blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '31536000' });
  return error ? error.message : null;
}

// تصغير قبل الرفع: صورة قارئ الأسعار تمرّ عبر سوبربيز وتُحسب على الإجرس، فنرفع نحو 480px (≈20-40KB) بدل 1280px (≈150-350KB)
export const shrink = (dataUrl: string, max = 480, q = 0.72): Promise<string> => new Promise(res => {
  const i = new Image();
  i.onload = () => {
    const k = Math.min(1, max / Math.max(i.width, i.height));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k));
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height);
    res(c.toDataURL('image/jpeg', q));
  };
  i.onerror = () => res(dataUrl);
  i.src = dataUrl;
});

const prepared = new Map<string, Promise<void>>();
/** نسخة مُخزَّنة من التحضير حتى لا تتكرر الطلبات لكل صورة مصغرة */
export const prepareOnce = (uid: string, enabled: boolean) => {
  const k = `${uid}:${enabled}`;
  if (!prepared.has(k)) prepared.set(k, prepareCloudImages(uid, enabled).catch(() => {}));
  return prepared.get(k)!;
};

/** عدّادات هذه الجلسة: نجح الرفع/التنزيل أو فشل، تُعرض في الإعدادات */
export const imgStats = { up: 0, down: 0, fail: 0 };
const statListeners = new Set<() => void>();
export const bump = (k: 'up' | 'down' | 'fail') => { imgStats[k]++; statListeners.forEach(f => f()); };
export const onImgStats = (f: () => void) => { statListeners.add(f); return () => { statListeners.delete(f); }; };

const pulling = new Set<string>();
/** ينزّل صورة مادة من حساب المحل ويحفظها على هذا الجهاز؛ يرجع true عند النجاح */
export async function pullCloudImage(uid: string, pid: string, ver: number | string): Promise<boolean> {
  const base = cloudImgBase(uid);
  if (!base || pulling.has(pid)) return false;
  pulling.add(pid);
  try {
    const r = await fetch(`${base}${cloudImgName(pid)}?v=${ver}`);
    if (!r.ok) { bump('fail'); return false; }
    const blob = await r.blob();
    addImageUsage('down', blob.size);
    const d = await new Promise<string>((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.onerror = rej; f.readAsDataURL(blob); });
    await saveProductImageFromDataUrl(pid, d);
    bump('down');
    return true;
  } catch { bump('fail'); return false; } finally { pulling.delete(pid); }
}

/** يرفع صورة ويحسب النتيجة في العدّادات */
export async function uploadCloudImage(uid: string, pid: string, dataUrl: string): Promise<string | null> {
  const err = await uploadRaw(uid, pid, dataUrl).catch((e: any) => String(e?.message || e));
  bump(err ? 'fail' : 'up');
  if (!err) addImageUsage('up', Math.round(dataUrl.length * 0.75));
  return err;
}

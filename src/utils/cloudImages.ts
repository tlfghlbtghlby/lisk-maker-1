// صور المواد المصغّرة في Storage سحابة المحل (bucket عام pimg): تُعرض برابط مباشر بلا المرور بسحابة POS (لا استدعاء دوال ولا إجرس عليها).
import { createClient } from '@supabase/supabase-js';
import { getShopCloudCfg, shopToken } from './shopCloud';
import { supabaseUrl, supabaseAnonKey } from '../supabase';
import { ownerPasswordHash } from './sharedCert';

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
export function cloudImgBase(uid: string): string | null {
  if (r2On) { try { return localStorage.getItem(r2Key(uid)); } catch { return null; } }
  const c = getShopCloudCfg(uid);
  return c && c.enabled && c.url ? `${c.url.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/` : null;
}

/** يرفع صورة (data URL بصيغة JPEG) بحساب المحل التقني. يرجع null عند النجاح أو نص السبب. */
export async function uploadCloudImage(uid: string, pid: string, dataUrl: string): Promise<string | null> {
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

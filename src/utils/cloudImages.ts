// صور المواد المصغّرة في Storage سحابة المحل (bucket عام pimg): تُعرض برابط مباشر بلا المرور بسحابة POS (لا استدعاء دوال ولا إجرس عليها).
import { createClient } from '@supabase/supabase-js';
import { getShopCloudCfg, shopToken } from './shopCloud';

const BUCKET = 'pimg';
export const cloudImgName = (pid: string) => String(pid).replace(/[^A-Za-z0-9_-]/g, '_') + '.jpg';

/** أساس الروابط العامة لهذا المحل، أو null إن لم تكن له سحابة مفعّلة */
export function cloudImgBase(uid: string): string | null {
  const c = getShopCloudCfg(uid);
  return c && c.enabled && c.url ? `${c.url.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/` : null;
}

/** يرفع صورة (data URL بصيغة JPEG) بحساب المحل التقني. يرجع null عند النجاح أو نص السبب. */
export async function uploadCloudImage(uid: string, pid: string, dataUrl: string): Promise<string | null> {
  const c = getShopCloudCfg(uid);
  if (!c || !c.enabled) return 'no_cloud';
  const token = await shopToken(uid);
  if (!token) return 'no_auth';
  const cl = createClient(c.url, c.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const blob = await (await fetch(dataUrl)).blob();
  const { error } = await cl.storage.from(BUCKET).upload(cloudImgName(pid), blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '31536000' });
  return error ? error.message : null;
}

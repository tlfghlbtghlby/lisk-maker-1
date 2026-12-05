import { supabaseUrl, supabaseAnonKey } from '../supabase';

/** ينزّل الشهادة المشتركة من الخادم (للمحلات المسجّلة) ويسلّمها لبرنامج ويندوز ليشغّلها محلياً. */
export async function syncSharedCert(storeId: string): Promise<{ ok: boolean; error?: string }> {
  const api = (window as any).electronAPI;
  if (!api?.lanDomainInstallShared) return { ok: false, error: 'متاح في نسخة ويندوز فقط' };
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(`${supabaseUrl}/functions/v1/shared-cert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
      body: JSON.stringify({ storeId }),
      signal: ctl.signal,
    });
    clearTimeout(t);
    const j = await r.json().catch(() => ({}));
    if (r.status === 404) return { ok: false, error: 'الشهادة المشتركة غير جاهزة بعد (لم يصدرها المطوّر)' };
    if (r.status === 410) return { ok: false, error: 'الشهادة المشتركة منتهية، بانتظار تجديدها من المطوّر' };
    if (!r.ok || !j.cert) return { ok: false, error: j.error === 'forbidden' ? 'حسابك غير مفعّل' : 'تعذّر تنزيل الشهادة' };
    return await api.lanDomainInstallShared({ domain: j.domain, cert: j.cert, key: j.key });
  } catch {
    return { ok: false, error: 'لا يوجد اتصال بالإنترنت لتنزيل الشهادة' };
  }
}

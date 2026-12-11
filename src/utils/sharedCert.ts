import { supabaseUrl, supabaseAnonKey } from '../supabase';

// تجزئة كلمة سر صاحب الحساب من جلسة الجهاز (نفس ما تستعمله بقية الدوال).
export function ownerPasswordHash(): string | undefined {
  try {
    const s = JSON.parse(localStorage.getItem('active_client_session') || 'null');
    return typeof s?.passwordHash === 'string' && s.passwordHash.startsWith('pbkdf2$') ? s.passwordHash : undefined;
  } catch { return undefined; }
}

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
      body: JSON.stringify({ storeId, passwordHash: ownerPasswordHash() }),
      signal: ctl.signal,
    });
    clearTimeout(t);
    const j = await r.json().catch(() => ({}));
    if (r.status === 404) return { ok: false, error: 'الشهادة المشتركة غير جاهزة بعد. حاول لاحقاً أو تواصل مع الدعم.' };
    if (r.status === 410) return { ok: false, error: 'الشهادة المشتركة منتهية، بانتظار تجديدها. تواصل مع الدعم.' };
    if (!r.ok || !j.cert) return { ok: false, error: j.error === 'forbidden' ? 'حسابك غير مفعّل' : 'تعذّر تنزيل الشهادة' };
    return await api.lanDomainInstallShared({ domain: j.domain, cert: j.cert, key: j.key });
  } catch {
    return { ok: false, error: 'لا يوجد اتصال بالإنترنت لتنزيل الشهادة' };
  }
}

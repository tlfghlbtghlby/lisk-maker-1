// عميل ربط التليجرام. التوكن ليس هنا: الإرسال عبر دالة Supabase (supabase/functions/telegram-bot).
import { supabaseUrl, supabaseAnonKey } from '../supabase';
export * from './telegramCore';

export const TG_FUNCTION_URL = `${supabaseUrl}/functions/v1/telegram-bot`;

// بصمة كلمة سر صاحب الحساب الحالية (لإثبات أول ربط تليجرام للمتجر). نفس مفتاح الجلسة المستعمل في بقية الدوال.
function ownerPasswordHash(): string | undefined {
  try {
    const s = JSON.parse(localStorage.getItem('active_client_session') || 'null');
    return typeof s?.passwordHash === 'string' && s.passwordHash.startsWith('pbkdf2$') ? s.passwordHash : undefined;
  } catch { return undefined; }
}

async function call(body: Record<string, unknown>): Promise<any> {
  if (body.action === 'register' && !body.passwordHash) body.passwordHash = ownerPasswordHash();
  const res = await fetch(TG_FUNCTION_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey },
    body: JSON.stringify(body),
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const err: any = new Error(data?.error === 'expired' && data?.message ? String(data.message) : data?.error || `http_${res.status}`);
    if (data?.error === 'expired') err.expired = true;
    err.status = res.status;
    throw err;
  }
  return data;
}

export const tgInfo = () => call({ action: 'info' });
export const tgRegister = (p: {
  storeUid: string; secret: string; kind: 'store' | 'customer' | 'rep' | 'images'; code: string;
  customerId?: string; customerName?: string; storeName?: string; repId?: string; repName?: string; passwordHash?: string;
}) => call({ action: 'register', ...p });
export const tgStatus = (p: { storeUid: string; secret: string; kind: 'store' | 'customer' | 'rep' | 'images'; customerId?: string; repId?: string }) =>
  call({ action: 'status', ...p });
export const tgUnlink = (p: { storeUid: string; secret: string; kind: 'store' | 'customer' | 'rep' | 'images'; customerId?: string; repId?: string }) =>
  call({ action: 'unlink', ...p });
export const tgNotify = (p: {
  storeUid: string; secret: string; text?: string; customerId?: string; customerText?: string; repId?: string; repText?: string;
}) => call({ action: 'notify', ...p });

export const tgDocument = (p: { storeUid: string; secret: string; filename: string; caption: string; dataB64: string }) =>
  call({ action: 'document', ...p });

export const describeTelegramError = (e: any): string => {
  const m = String(e?.message || '');
  if (m === 'too_large') return 'حجم النسخة أكبر من المسموح للإرسال.';
  if (m === 'forbidden') return 'رُفض الطلب: سرّ المتجر لا يطابق المسجّل. أعد إنشاء الرمز.';
  if (m === 'code_taken') return 'الرمز مستخدم، أعد المحاولة.';
  if (m === 'bot_token_not_configured') return 'خدمة التليجرام غير مفعّلة حالياً. تواصل مع الدعم.';
  if (e?.status === 404 || m.includes('Failed to fetch') || m.includes('NetworkError'))
    return 'تعذر الوصول إلى خدمة التليجرام. تأكد من اتصال الإنترنت وحاول لاحقاً.';
  return 'حدث خطأ غير متوقع: ' + m;
};


export const tgImgUpload = (p: { storeUid: string; secret: string; items: { pid: string; name: string; b64: string }[] }) =>
  call({ action: 'img_upload', ...p });

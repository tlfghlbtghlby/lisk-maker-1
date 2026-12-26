import { generateTelegramCode, tgRegister, tgUnlink } from './telegram';

export type RotateKind = 'customer' | 'rep' | 'store';

export interface RotateParams {
  storeUid: string;
  secret: string;
  kind: RotateKind;
  /** بادئة الرمز: CU للزبون، RP للمندوب، ST للمتجر */
  prefix: 'CU' | 'RP' | 'ST';
  storeName?: string;
  customerId?: string;
  customerName?: string;
  repId?: string;
  repName?: string;
}

/**
 * تغيير رمز التليجرام (زبون/مندوب/متجر): يُلغى الرمز القديم نهائياً ويُفكّ الربط الحالي ثم يُصدر رمز جديد.
 * الترتيب مقصود:
 *  1) تسجيل الرمز الجديد أولاً: يتحقق أن الخادم يقبل الطلب (ويصحّح السرّ إن لزم) ويحجز الرمز قبل أي حذف.
 *  2) فك الربط: يحذف المحادثة المرتبطة وكل رموز هذا الكيان (القديم والجديد معاً).
 *  3) إعادة تسجيل الرمز الجديد وحده.
 * إن فشل (1) أو (2) لا يتغيّر شيء ويُرمى الخطأ. إن فشل (3) يرجع الرمز مع registerError ليُحفظ محلياً ويُعاد تسجيله عند فتح النافذة.
 */
export async function rotateTelegramCode(p: RotateParams): Promise<{ code: string; registerError?: any }> {
  const reg = (code: string) =>
    tgRegister({
      storeUid: p.storeUid, secret: p.secret, kind: p.kind, code, storeName: p.storeName,
      customerId: p.customerId, customerName: p.customerName, repId: p.repId, repName: p.repName,
    });

  let code = '';
  for (let i = 0; i < 5; i++) {
    const cand = generateTelegramCode(p.prefix);
    try { await reg(cand); code = cand; break; } catch (e: any) { if (e?.message !== 'code_taken') throw e; }
  }
  if (!code) throw new Error('code_taken');

  await tgUnlink({ storeUid: p.storeUid, secret: p.secret, kind: p.kind, customerId: p.customerId, repId: p.repId });
  try {
    await reg(code);
    return { code };
  } catch (e) {
    return { code, registerError: e };
  }
}

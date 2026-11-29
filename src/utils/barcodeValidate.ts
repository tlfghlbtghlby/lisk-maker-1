/**
 * التحقق من قراءة الباركود بالكاميرا:
 *  - رقم التحقق (checksum) لـ EAN-13 / EAN-8 / UPC-A (يرفض أي قراءة خاطئة).
 *  - تأكيد القراءة عدة مرات متتالية قبل قبولها (يمنع القراءات العشوائية من إطار واحد).
 */

const digitsOnly = (s: string) => /^\d+$/.test(s);

/** رقم التحقق القياسي GS1 لسلسلة أرقام (آخر خانة هي خانة التحقق) */
export function gs1CheckOk(code: string): boolean {
  if (!digitsOnly(code) || code.length < 8) return false;
  const body = code.slice(0, -1);
  const check = Number(code[code.length - 1]);
  let sum = 0;
  // نبدأ من اليمين: أول خانة (بجانب رقم التحقق) وزنها 3 ثم 1 وهكذا
  for (let i = body.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) {
    sum += Number(body[i]) * w;
  }
  return (10 - (sum % 10)) % 10 === check;
}

/** هل القراءة صحيحة؟ formatName اسم الصيغة كما يعيدها html5-qrcode (مثل EAN_13) */
export function isPlausibleBarcode(code: string, formatName?: string): boolean {
  const c = (code || '').trim();
  if (!c) return false;
  switch (formatName) {
    case 'EAN_13': return c.length === 13 && gs1CheckOk(c);
    case 'EAN_8': return c.length === 8 && gs1CheckOk(c);
    case 'UPC_A': return c.length === 12 && gs1CheckOk(c);
    case 'UPC_E': return c.length === 8 && digitsOnly(c);
    case 'CODE_39': return c.length >= 3 && /^[0-9A-Z\-. $/+%]+$/.test(c);
    case 'CODE_128': return c.length >= 3 && !/[\u0000-\u001f]/.test(c);
    case 'QR_CODE': return c.length >= 1;
    default:
      // صيغة غير معروفة: نقبل الأرقام فقط إذا طابق طولها وحقق الـ checksum
      if (digitsOnly(c) && [8, 12, 13].includes(c.length)) return gs1CheckOk(c);
      return c.length >= 3;
  }
}

/** عدد القراءات المتطابقة المطلوبة قبل القبول، حسب نوع الباركود */
export function requiredConfirmations(formatName?: string): number {
  switch (formatName) {
    case 'EAN_13':
    case 'EAN_8':
    case 'UPC_A':
      return 2;        // الـ checksum يحمي أصلاً، قراءتان متطابقتان تكفيان
    case 'QR_CODE':
      return 2;
    default:
      return 4;        // CODE_128 / CODE_39 / UPC_E: بلا checksum موثوق فنطلب تأكيداً أكثر
  }
}

/** مؤكّد قراءات: يقبل الكود عندما يتكرر نفس الكود العدد المطلوب خلال نافذة زمنية قصيرة */
export function createScanConfirmer(windowMs = 1600) {
  let lastCode = '';
  let count = 0;
  let lastAt = 0;
  return {
    /** يعيد true عندما يجب قبول الكود نهائياً */
    feed(code: string, formatName: string | undefined, now: number = Date.now()): boolean {
      const strict = isPlausibleBarcode(code, formatName);
      // باركودات المحلات الداخلية قد تكون أرقامها بلا checksum صحيح: لا نرفضها نهائياً،
      // لكن نطلب تكرارها 6 مرات متطابقة (القراءة الخاطئة لا تتكرر بنفس الشكل 6 مرات)
      const weak = !strict && /^\d{8,14}$/.test(code) && ['EAN_13', 'EAN_8', 'UPC_A'].includes(formatName || '');
      if (!strict && !weak) return false; // قراءة غير معقولة: تجاهل
      if (code !== lastCode || now - lastAt > windowMs) {
        lastCode = code;
        count = 0;
      }
      count += 1;
      lastAt = now;
      return count >= (strict ? requiredConfirmations(formatName) : 6);
    },
    reset() { lastCode = ''; count = 0; lastAt = 0; },
  };
}

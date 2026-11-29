/** توحيد النص العربي للبحث: ة/ه، أإآٱ/ا، ي/ى/ئ، ؤ/و، حذف التشكيل والتطويل، وتحويل الأرقام الهندية. */
const normCache = new Map<string, string>();
const normRaw = (s: unknown): string =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[يىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[ةه]/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();

export const normAr = (s: unknown): string => {
  const k = typeof s === 'string' ? s : String(s ?? '');
  if (k.length > 200) return normRaw(k);
  let v = normCache.get(k);
  if (v === undefined) {
    v = normRaw(k);
    if (normCache.size > 20000) normCache.clear();
    normCache.set(k, v);
  }
  return v;
};

/** كل كلمات الاستعلام يجب أن تظهر (بأي ترتيب) في النص بعد التوحيد. */
export const matchAr = (text: unknown, query: string): boolean => {
  const q = normAr(query);
  if (!q) return true;
  const t = normAr(text);
  return q.split(' ').every((w) => t.includes(w));
};

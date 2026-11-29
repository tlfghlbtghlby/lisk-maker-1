/**
 * حدود الفترات بتاريخ + وقت (اختياري).
 * القيمة النصية: "YYYY-MM-DD" (يوم كامل) أو "YYYY-MM-DDTHH:mm" (مع ساعة محددة).
 * الطرف الفارغ = مفتوح. التاريخ بلا ساعة: بداية اليوم للـ"من" ونهايته للـ"إلى".
 */
export const dtDate = (v?: string): string => (v || '').slice(0, 10);
export const dtTime = (v?: string): string => {
  const s = v || '';
  const i = s.indexOf('T');
  return i >= 0 ? s.slice(i + 1, i + 6) : '';
};
export const joinDT = (date: string, time: string): string => (date ? (time ? `${date}T${time}` : date) : '');

const parse = (v: string, end: boolean): Date | null => {
  const d = dtDate(v);
  const [y, m, dd] = d.split('-').map(Number);
  if (!y || !m || !dd) return null;
  const t = dtTime(v);
  if (t) {
    const [hh, mm] = t.split(':').map(Number);
    return new Date(y, m - 1, dd, hh || 0, mm || 0, end ? 59 : 0, end ? 999 : 0);
  }
  return end ? new Date(y, m - 1, dd, 23, 59, 59, 999) : new Date(y, m - 1, dd, 0, 0, 0, 0);
};
export const rangeStart = (v?: string): Date | null => (v ? parse(v, false) : null);
export const rangeEnd = (v?: string): Date | null => (v ? parse(v, true) : null);

/** هل التاريخ/الوقت (ISO أو Date) ضمن [from, to]؟ */
export const inDateTimeRange = (when: string | Date | number, from?: string, to?: string): boolean => {
  const d = when instanceof Date ? when : new Date(when);
  if (isNaN(d.getTime())) return true;
  const a = rangeStart(from), b = rangeEnd(to);
  if (a && d < a) return false;
  if (b && d > b) return false;
  return true;
};

/** نص عرض لحدّ الفترة: "13/11/2026 06:00 م" */
export const fmtDT = (v?: string): string => {
  const a = parse(v || '', false);
  if (!a) return '';
  const date = `${String(a.getDate()).padStart(2, '0')}/${String(a.getMonth() + 1).padStart(2, '0')}/${a.getFullYear()}`;
  const t = dtTime(v);
  if (!t) return date;
  return `${date} ${a.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit', hour12: true })}`;
};

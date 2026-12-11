import { ARCH_SECTIONS, archGetAll, archHasAll, archPutMany, type ArchSection } from './invoiceArchive';

export const ARCH_LABELS: Record<ArchSection, string> = { invoices: 'الفواتير', payments: 'السندات والتسديدات', shifts: 'الشفتات', promotions: 'عروض الخصم المنتهية', movements: 'حركات المواد' };
export const ARCH_MONTH_OPTIONS = [3, 6, 9, 12] as const;

const ms = (v: any) => { const t = new Date(v || '').getTime(); return isNaN(t) ? 0 : t; };
export const cutoffOf = (months: number, now = new Date()) => { const c = new Date(now); c.setMonth(c.getMonth() - months); return c; };

/** ما يمكن إخراجه من السحابة الآن لكل قسم (أقدم من المدة المختارة). الفواتير/السندات التي ما زال عليها دين لا تُخرَج. */
export function pickOld(state: { invoices: any[]; payments: any[]; shifts: any[]; customers: any[]; products: any[]; promotions: any[] }, months: number, now = new Date()): Record<ArchSection, any[]> {
  const cut = cutoffOf(months, now).getTime();
  const cutDay = cutoffOf(months, now).toISOString().slice(0, 10);
  const indebted = new Set(state.customers.filter((c) => (Number(c.totalDebt) || 0) > 0).map((c) => String(c.id)));
  const movements: any[] = [];
  for (const p of state.products) for (const e of p.purchaseLog || []) if (ms(e.date) && ms(e.date) < cut) movements.push({ ...e, id: `${p.id}__${e.id}`, productId: p.id, productName: p.name, entryId: e.id });
  return {
    invoices: state.invoices.filter((i) => ms(i.date || i.createdAt) && ms(i.date || i.createdAt) < cut && !((Number(i.remainingAmount) || 0) > 0 && i.status !== 'returned')),
    payments: state.payments.filter((x) => ms(x.date) && ms(x.date) < cut && !indebted.has(String(x.customerId))),
    shifts: state.shifts.filter((s) => s.status === 'closed' && ms(s.endTime) && ms(s.endTime) < cut),
    promotions: state.promotions.filter((x) => x.endDate && String(x.endDate) < cutDay),
    movements,
  };
}

/** يكتب في الأرشيف المحلي ويتحقق، ثم فقط يُخرج من السحابة. يُستدعى بعد نجاح نسخة (تليجرام أو مجلد) فقط. */
export async function runArchiveOld(app: any, months: number): Promise<string> {
  if (!months) return '';
  const st = app.stateSnapshot();
  const old = pickOld(st, months);
  const done: string[] = [];
  for (const sec of ARCH_SECTIONS) {
    const list = old[sec];
    if (!list.length) continue;
    try {
      await archPutMany(sec, list);
      if (!(await archHasAll(sec, list.map((x) => String(x.id))))) continue;
      app.archiveRecords(sec, list.map((x: any) => String(x.id)));
      done.push(`${list.length} ${ARCH_LABELS[sec]}`);
    } catch { /* لا يُخرج شيء إن فشلت الكتابة المحلية */ }
  }
  return done.length ? ` · أُخرج من السحابة (ومحفوظ محلياً): ${done.join('، ')}` : '';
}
export { archGetAll };

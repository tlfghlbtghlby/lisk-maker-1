/** نوع الورقة المختار في الإعدادات (نفس ما تتبعه فاتورة البيع) لتتأقلم معه الوصولات والتقارير. */
export type PaperKind = 'a4' | 'a5' | 'thermal80' | 'thermal58';
export interface Paper { kind: PaperKind; thermal: boolean; mm: number; label: string; page: string }

export function getPaper(settings: any): Paper {
  const raw = String(settings?.printerPaperSize || (settings?.printFormat === 'thermal' ? 'thermal80' : settings?.printFormat) || 'a4');
  if (raw === 'thermal58') return { kind: 'thermal58', thermal: true, mm: 54, label: 'حراري 58 مم', page: '@page{size:58mm auto;margin:2mm}' };
  if (raw === 'thermal' || raw === 'thermal80') return { kind: 'thermal80', thermal: true, mm: 76, label: 'حراري 80 مم', page: '@page{size:80mm auto;margin:2mm}' };
  if (raw === 'a5') return { kind: 'a5', thermal: false, mm: 0, label: 'A5', page: '@page{size:A5 portrait;margin:6mm}' };
  return { kind: 'a4', thermal: false, mm: 0, label: 'A4', page: '@page{size:A4 portrait;margin:8mm}' };
}

/** فئات التعبئة للمادة (كرتون + فئتان وسطيتان اختياريتان) لإدخال الرصيد بكل فئة على حدة؛ يُحفظ المجموع بالقطع. */
export interface Tier { label: string; size: number }
export interface TierSource { piecesPerCarton?: number; piecesPerDozen?: number; dozenLabel?: string; piecesPerDozen2?: number; dozenLabel2?: string }

/** الفئات الأكبر أولاً (حجمها أكبر من 1 فقط) */
export const tiersOf = (p: TierSource): Tier[] => {
  const t: Tier[] = [];
  if ((p.piecesPerCarton || 0) > 1) t.push({ label: 'كرتون', size: p.piecesPerCarton as number });
  if ((p.piecesPerDozen || 0) > 1) t.push({ label: (p.dozenLabel || '').trim() || 'درزن', size: p.piecesPerDozen as number });
  if ((p.piecesPerDozen2 || 0) > 1) t.push({ label: (p.dozenLabel2 || '').trim() || 'علبة', size: p.piecesPerDozen2 as number });
  return t.sort((a, b) => b.size - a.size);
};

export const splitStock = (total: number, tiers: Tier[]): { counts: number[]; pieces: number } => {
  let rem = Math.max(0, Math.round(total));
  const counts = tiers.map((t) => { const n = Math.floor(rem / t.size); rem -= n * t.size; return n; });
  return { counts, pieces: rem };
};

export const joinStock = (counts: number[], pieces: number, tiers: Tier[]): number =>
  Math.max(0, counts.reduce((a, n, i) => a + n * tiers[i].size, 0) + pieces);

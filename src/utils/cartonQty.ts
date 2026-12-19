// تحويل كمية سطر القائمة بين «كراتين + قطع» ووحدة السطر نفسها.
// سطر الكرتون: الكمية بالكراتين (قد تكون كسرًا). سطر القطع: الكمية بالقطع.
export const capOfItem = (it: any): number => {
  if (!it || it.isWeighted) return 0;
  const n = Math.floor(Number(it.piecesPerCarton) || 0);
  return n > 1 ? n : 0;
};

export const splitQty = (it: any, q: number): { c: number; p: number; cap: number } => {
  const cap = capOfItem(it);
  if (!cap) return { c: 0, p: q, cap: 0 };
  const pieces = it.unitType === 'carton' ? Math.round(q * cap) : Math.round(q);
  return { c: Math.floor(pieces / cap), p: pieces % cap, cap };
};

export const joinQty = (it: any, c: number, p: number): number => {
  const cap = capOfItem(it);
  const pieces = Math.max(0, Math.floor(c) || 0) * cap + Math.max(0, Math.floor(p) || 0);
  return it.unitType === 'carton' ? pieces / cap : pieces;
};

// نص مختصر: «2 كرتون و 3 قطعة»
export const fmtQtyBreakdown = (it: any, q: number): string => {
  const { c, p, cap } = splitQty(it, q);
  if (!cap) return String(q);
  if (c && p) return `${c} كرتون و ${p} قطعة`;
  if (c) return `${c} كرتون`;
  return `${p} قطعة`;
};

const norm = (s: string) => String(s || '').toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^ء-يa-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
export const phoneKey = (p?: string) => String(p || '').replace(/[^0-9]/g, '').slice(-10);

/** زبائن أسماؤهم مشابهة (مثلاً «حج عباس» ↔ «عباس»)، الأعلى تشابهاً أولاً */
export function similarCustomers<T extends { name: string }>(name: string, list: T[], max = 4): T[] {
  const q = norm(name); if (q.length < 2) return [];
  const qt = q.split(' ').filter(t => t.length > 1);
  return list.map(c => {
    const n = norm(c.name); if (!n) return { c, s: 0 };
    const nt = n.split(' ').filter(t => t.length > 1);
    const common = qt.filter(t => nt.some(u => u === t || (t.length > 2 && (u.startsWith(t) || t.startsWith(u))))).length;
    let s = common / Math.max(1, Math.min(qt.length, nt.length));
    if (n === q) s = 2; else if (n.includes(q) || q.includes(n)) s = Math.max(s, 0.9);
    return { c, s };
  }).filter(x => x.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, max).map(x => x.c);
}

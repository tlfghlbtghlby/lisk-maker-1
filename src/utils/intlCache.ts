/**
 * تسريع التنسيق: toLocaleString تبني كائن Intl جديداً (مكلفاً) في كل استدعاء.
 * هنا نخزّن المُنسِّقات ونعيد استخدامها، بنفس النتيجة تماماً.
 */
const nfCache = new Map<string, Intl.NumberFormat>();
const dfCache = new Map<string, Intl.DateTimeFormat>();

const keyOf = (loc: unknown, opts: unknown): string | null => {
  try {
    return (loc === undefined ? '' : Array.isArray(loc) ? loc.join(',') : String(loc)) + '|' + (opts ? JSON.stringify(opts) : '');
  } catch { return null; }
};

export function installIntlCache(): void {
  const g = globalThis as any;
  if (g.__intlCacheInstalled) return;
  g.__intlCacheInstalled = true;

  const numOrig = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function (this: number, loc?: any, opts?: any): string {
    const k = keyOf(loc, opts);
    if (k === null) return numOrig.call(this, loc, opts);
    let f = nfCache.get(k);
    if (!f) {
      try { f = new Intl.NumberFormat(loc, opts); } catch { return numOrig.call(this, loc, opts); }
      if (nfCache.size > 80) nfCache.clear();
      nfCache.set(k, f);
    }
    return f.format(Number(this));
  };

  const wrapDate = (name: 'toLocaleString' | 'toLocaleDateString' | 'toLocaleTimeString') => {
    const orig = Date.prototype[name];
    const defaults = (o: any) => {
      if (name === 'toLocaleString') return o;
      const has = o && (o.dateStyle || o.timeStyle || o.year || o.month || o.day || o.weekday || o.hour || o.minute || o.second);
      if (name === 'toLocaleDateString') return has && !(o.hour || o.minute || o.second || o.timeStyle) ? o : has ? o : { ...(o || {}), year: 'numeric', month: 'numeric', day: 'numeric' };
      return has ? o : { ...(o || {}), hour: 'numeric', minute: 'numeric', second: 'numeric' };
    };
    Date.prototype[name] = function (this: Date, loc?: any, opts?: any): string {
      // الحالات غير الاعتيادية تذهب للأصل لضمان تطابق النتيجة
      if (opts && (opts.timeZone || opts.hourCycle || opts.fractionalSecondDigits)) return orig.call(this, loc, opts);
      if (name !== 'toLocaleString' && opts && (opts.dateStyle || opts.timeStyle)) return orig.call(this, loc, opts);
      if (opts) {
        const hasT = opts.hour || opts.minute || opts.second || opts.timeStyle;
        const hasD = opts.year || opts.month || opts.day || opts.weekday || opts.dateStyle;
        if ((name === 'toLocaleDateString' && hasT) || (name === 'toLocaleTimeString' && hasD)) return orig.call(this, loc, opts);
      }
      const t = this.getTime();
      if (isNaN(t)) return 'Invalid Date';
      const eff = name === 'toLocaleString' && !(opts && Object.keys(opts).length)
        ? { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }
        : defaults(opts);
      const k = name + '|' + keyOf(loc, eff);
      let f = dfCache.get(k);
      if (!f) {
        try { f = new Intl.DateTimeFormat(loc, eff); } catch { return orig.call(this, loc, opts); }
        if (dfCache.size > 80) dfCache.clear();
        dfCache.set(k, f);
      }
      return f.format(t);
    } as any;
  };
  wrapDate('toLocaleString');
  wrapDate('toLocaleDateString');
  wrapDate('toLocaleTimeString');
}

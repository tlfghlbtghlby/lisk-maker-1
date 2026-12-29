import type { PriceType, Product } from '../types';
import { supabaseUrl, supabaseAnonKey } from '../supabase';

/** رموز مستويات السعر في رابط الزبائن: بعد الرمز المشفر للمتجر ~ ثم الرمز. المفرد بلا لاحقة (متوافق مع الروابط القديمة). */
const LEVEL_SUFFIX: Record<PriceType, string> = {
  retail: '',
  wholesale: 'w',
  superWholesale: 'sw',
  special: 'sp',
};

export const CHECKER_LEVEL_LABELS: Record<PriceType, string> = {
  retail: 'مفرد',
  wholesale: 'جملة',
  superWholesale: 'جملة الجملة',
  special: 'خاص',
};

/** رمز المستوى كما يفهمه الخادم ('' للمفرد) */
export const checkerLevelCode = (level: PriceType): string => LEVEL_SUFFIX[level];

/** اللاحقة بعد ~ : المستوى ثم نقطة ثم رمز التحقق الذي يصدره الخادم (مثال: w.3fa9…). الروابط القديمة بلا رمز تعمل للمفرد فقط. */
export function parseCheckerToken(raw: string | null | undefined): { token: string; level: PriceType; lk: string } {
  const clean = String(raw || '').trim().replace(/^#\/?/, '');
  const idx = clean.lastIndexOf('~');
  if (idx < 0) return { token: clean, level: 'retail', lk: '' };
  const [suffix, lk = ''] = clean.slice(idx + 1).toLowerCase().split('.');
  const level = (Object.keys(LEVEL_SUFFIX) as PriceType[]).find(k => LEVEL_SUFFIX[k] && LEVEL_SUFFIX[k] === suffix) || 'retail';
  return { token: clean.slice(0, idx), level, lk: /^[0-9a-f]{8,40}$/.test(lk) ? lk : '' };
}

export function buildCheckerUrl(baseUrl: string, encodedStoreToken: string, level: PriceType, lk = ''): string {
  const suffix = LEVEL_SUFFIX[level];
  return `${baseUrl}#${encodedStoreToken}${suffix ? '~' + suffix + (lk ? '.' + lk : '') : ''}`;
}

type PricedProduct = Pick<Product, 'retailPrice' | 'wholesalePrice' | 'superWholesalePrice' | 'specialPrice'>;
const pos = (n: unknown): number | undefined => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : undefined;
};
export type FallbackChoice = 'wholesale' | 'retail' | 'none';

/** سعر المستوى المطلوب؛ إن لم يكن للمادة سعر لهذا المستوى يُستعمل البديل الذي حدّده صاحب المتجر (أو null = غير متاح) */
export function priceForLevel(
  p: Partial<PricedProduct>,
  level: PriceType,
  fallbacks: { wholesale?: 'retail' | 'none'; super?: FallbackChoice; special?: FallbackChoice } = {}
): number | null {
  const retail = Number(p.retailPrice) || 0;
  const wholesaleOrNull: number | null = pos(p.wholesalePrice) ?? (fallbacks.wholesale === 'none' ? null : retail);
  const wholesale = wholesaleOrNull ?? retail;
  const pick = (c: FallbackChoice | undefined, def: FallbackChoice): number | null => {
    const choice = c || def;
    return choice === 'none' ? null : choice === 'wholesale' ? wholesale : retail;
  };
  switch (level) {
    case 'wholesale': return wholesaleOrNull;
    case 'superWholesale': return pos(p.superWholesalePrice) ?? pick(fallbacks.super, 'wholesale');
    case 'special': return pos(p.specialPrice) ?? pick(fallbacks.special, 'retail');
    default: return retail;
  }
}

export type StockLevel = 'none' | 'red' | 'yellow' | 'green';

export const STOCK_COLOR_DEFAULTS = { redMax: 5, yellowMax: 20 };

/** الرمادي (صفر) ثابت؛ الأحمر من 1 إلى redMax، الأصفر حتى yellowMax، والأخضر بعدهما */
export function stockLevelOf(stock: number, redMax: number, yellowMax: number): 'gray' | 'red' | 'yellow' | 'green' {
  if (!(stock > 0)) return 'gray';
  if (stock <= redMax) return 'red';
  if (stock <= yellowMax) return 'yellow';
  return 'green';
}

/** رموز روابط الجملة/جملة الجملة/الخاص من الخادم (لصاحب المحل فقط). null عند التعذر. */
export async function fetchLevelMacs(store: string, rotate = false): Promise<Partial<Record<PriceType, string>> | null> {
  try {
    const s = JSON.parse(localStorage.getItem('active_client_session') || 'null');
    const ph = typeof s?.passwordHash === 'string' && s.passwordHash.startsWith('pbkdf2$') ? s.passwordHash : '';
    if (!ph || !store) return null;
    const r = await fetch(`${supabaseUrl}/functions/v1/checker-proxy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
      body: JSON.stringify({ action: rotate ? 'rotate_links' : 'level_links', store, passwordHash: ph }),
    });
    const j = await r.json().catch(() => null);
    if (!j?.ok || !j.macs) return null;
    return { wholesale: j.macs.w || '', superWholesale: j.macs.sw || '', special: j.macs.sp || '' };
  } catch { return null; }
}

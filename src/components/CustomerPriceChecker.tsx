import React, { useState, useEffect, useRef } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';
import { createScanConfirmer } from '../utils/barcodeValidate';
import { sfResolve, SfConfig, SF_FONTS } from '../utils/storefrontTheme';
import { sfCss, SfBar, SfHero, SfContact, SfFoot, SfSkeleton, SfEmptyCart, SfClose, SfMore } from './storefront';
import { Search, Camera, RefreshCw, CheckCircle, X, QrCode, AlertTriangle, ShoppingCart, Plus, Minus, Share2, Trash2, Copy, Menu, Phone, Info, MapPin, Store, ShoppingBag, Sparkles, LayoutGrid, ChevronDown, Download } from 'lucide-react';

import { supabaseUrl as SUPABASE_URL, supabaseAnonKey as SUPABASE_ANON_KEY } from '../supabaseConfig';
import { submitReservation, lookupCustomerCode, setReservationsProxy } from '../utils/reservations';
import { offerInfoFor } from '../utils/promotions';
import { parseCheckerToken, checkerLevelCode, priceForLevel, stockLevelOf, STOCK_COLOR_DEFAULTS, CHECKER_LEVEL_LABELS } from '../utils/checkerLinks';

interface ProductItem {
  id: string;
  name: string;
  barcode: string;
  price: number;
  wholesalePrice?: number;
  superWholesalePrice?: number;
  specialPrice?: number;
  stock?: number;
  offers?: string[];
  offerTag?: string;
  offerPrice?: number;
  /** الأوفلاين: للمادة صورة على الكمبيوتر */
  img?: boolean;
  category?: string;
  perCarton?: number;
  perDozen?: number;
  dozenLabel?: string;
}

interface StockConfig {
  mode: 'none' | 'count' | 'colors';
  redMax: number;
  yellowMax: number;
  fallbackWholesale?: 'retail' | 'none';
  fallbackSuper?: 'wholesale' | 'retail' | 'none';
  fallbackSpecial?: 'wholesale' | 'retail' | 'none';
  /** مستويات الأسعار المفعّلة لدى المتجر (المفرد دائماً مفعّل) */
  levels?: { wholesale: boolean; superWholesale: boolean; special: boolean };
}
const DEFAULT_STOCK_CONFIG: StockConfig = { mode: 'none', ...STOCK_COLOR_DEFAULTS };

const STOCK_BADGE: Record<'gray' | 'red' | 'yellow' | 'green', { label: string; cls: string; dot: string }> = {
  gray: { label: 'غير متوفر', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/40', dot: 'bg-slate-400' },
  red: { label: 'كمية قليلة', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40', dot: 'bg-rose-500' },
  yellow: { label: 'كمية متوسطة', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40', dot: 'bg-amber-400' },
  green: { label: 'متوفر', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40', dot: 'bg-emerald-500' },
};

// دالة فك التشفير الآمنة لـ base64 مع دعم النصوص العربية واليونيكود
const decodeStoreToken = (raw: string | null | undefined): string => {
  if (!raw) return '';
  const token = raw.trim().replace(/^#/, '');
  if (!token) return '';
  try {
    if (token.startsWith('store_') || token.startsWith('user_')) {
      return token;
    }
    return decodeURIComponent(escape(atob(token))) || token;
  } catch {
    try {
      return atob(token) || token;
    } catch {
      return token;
    }
  }
};

/** رابط «اتصل بنا» الذي يضعه صاحب المحل: نقبل https و tel و mailto فقط */
const safeContactUrl = (u: string): string => {
  const v = (u || '').trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(v) || /^tel:[+\d\s-]{5,20}$/i.test(v) || /^mailto:[^\s"'<>]+$/i.test(v)) return v;
  if (/^[+\d][\d\s-]{6,18}$/.test(v)) return 'tel:' + v.replace(/\s|-/g, '');
  return '';
};
/** صورة المادة الافتراضية التي يحددها صاحب المحل (بدل أيقونة السلة) */
let siteDefaultImg = '';
const IS_LAN = typeof window !== 'undefined' && !!(window as any).__LAN_PRICE__;

// صورة تقريبية للمادة: بحث في ويكيبيديا من جهاز الزبون مباشرة (لا يمر بسحابة المتجر ولا يُخزَّن منه شيء)؛ تُحفظ نتيجة كل اسم في جهاز الزبون فقط.
const approxCache = new Map<string, string | null>();
const cleanQuery = (name: string) => name.replace(/[()\[\]\d.,/×x*+-]+/g, ' ').replace(/(^|\s)(مل|لتر|ل|غم|غرام|جم|كغم|كيلو|كيلوغرام|سم|حبة|علبة|قطعة|كيس|باكيت|كارتون|درزن|عبوة|زجاجة|حجم|كبير|صغير|وسط)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ');
const nrm = (t: string) => t.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const stripAl = (w: string) => w.replace(/^ال/, '');
/** مطابقة صارمة: يجب أن يحتوي عنوان صفحة ويكيبيديا على أول كلمتين مميزتين من اسم المادة (أو يساويها إن كانت كلمة واحدة)، وإلا لا صورة بدل صورة خاطئة */
const titleMatches = (title: string, q: string) => {
  const toks = nrm(q).split(' ').map(stripAl).filter(w => w.length >= 3);
  if (!toks.length) return false;
  const tw = nrm(title).replace(/\(.*?\)/g, ' ').split(' ').map(stripAl).filter(Boolean);
  if (toks.length === 1) return tw.length === 1 && tw[0] === toks[0];
  const need = toks.slice(0, 2);
  return need.every(w => tw.includes(w));
};
/** صورة المنتج بالباركود من قواعد مفتوحة مجانية (طعام ثم تجميل ثم منتجات عامة) — مطابقة تامة بالباركود */
async function barcodeImage(code: string): Promise<string | null> {
  const c = (code || '').replace(/\D/g, ''); if (c.length < 8 || c.length > 14) return null;
  for (const host of ['world.openfoodfacts.org', 'world.openbeautyfacts.org', 'world.openproductsfacts.org']) {
    try {
      const r = await fetch(`https://${host}/api/v2/product/${c}.json?fields=image_front_small_url,image_front_url`);
      if (!r.ok) continue;
      const j = await r.json();
      const u = j?.status === 1 ? (j.product?.image_front_small_url || j.product?.image_front_url) : null;
      if (u) return String(u);
    } catch { return undefined as any; } // خطأ شبكة: لا نخزّن الفشل
  }
  return null;
}
const tgLoaded = new Set<string>();
let tgImgMap: Record<string, string> = {};
let cloudImgMap: Record<string, number> = {};
let cloudImgBase = '';
let listUnits: Record<string, string> = {}; // وحدة السعر المعروض في القائمة لكل مستوى: piece | dozen | carton
let sfC: SfConfig | null = null; // إعدادات تصميم الموقع (تُضبط عند كل عرض)
const imgLoaded = new Set<string>(); // مواد ضغط الزبون على تنزيل صورتها (تبقى محمّلة)
let imgAuto = false; // يضبطه المدير: الصور تنزل تلقائياً مع التمرير بدل زر ⬇
const cloudImgUrl = (id: string): string | null => { const v = cloudImgMap[id]; return cloudImgBase && v ? `${cloudImgBase}${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}.jpg?v=${v}` : null; };
const tgImgUrl = (id: string): string | null => { const f = tgImgMap[id]; return f ? `${SUPABASE_URL}/functions/v1/tg-image?f=${encodeURIComponent(f)}` : null; };
async function approxImage(name: string, barcode?: string): Promise<string | null> {
  const bc = (barcode || '').replace(/\D/g, '');
  const q = cleanQuery(name); if (q.length < 3 && bc.length < 8) return null;
  const key = bc.length >= 8 ? 'bc:' + bc : q;
  if (approxCache.has(key)) return approxCache.get(key)!;
  try { const c = localStorage.getItem('apx3:' + key); if (c !== null) { const v = c || null; approxCache.set(key, v); return v; } } catch {}
  let url: string | null = null;
  if (bc.length >= 8) { const bi = await barcodeImage(bc); if (bi === undefined) return null; url = bi; }
  if (!url && q.length >= 3) {
    try {
      const r = await fetch(`https://ar.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(name.trim())}&gsrlimit=5&prop=pageimages&piprop=thumbnail&pithumbsize=300`);
      const j = await r.json(); const pages: any[] = Object.values(j?.query?.pages || {}).sort((a: any, b: any) => (a.index || 0) - (b.index || 0));
      url = pages.find((p: any) => p?.thumbnail?.source && titleMatches(String(p.title || ''), q))?.thumbnail?.source || null;
    } catch { return null; }
  }
  approxCache.set(key, url); try { localStorage.setItem('apx3:' + key, url || ''); } catch {}
  return url;
}

/** صورة المادة الكبيرة في صفحة المادة: صورة المحل، وإلا صورة تقريبية، وإلا الصورة الافتراضية (أو سلة) داخل مربع ثابت */
const BigImage: React.FC<{ item: ProductItem; onZoom: (src: string, approx: boolean) => void }> = ({ item, onZoom }) => {
  const direct = cloudImgUrl(item.id) || tgImgUrl(item.id);
  const [err, setErr] = useState(false);
  const [apx, setApx] = useState<string | null>(null);
  useEffect(() => { setErr(false); setApx(null); }, [item.id]);
  useEffect(() => { if ((direct && !err) || (sfC && !sfC.on('approxImg'))) return; let dead = false; approxImage(item.name, item.barcode).then(u => { if (!dead) setApx(u); }); return () => { dead = true; }; }, [item.id, direct, err]);
  const src = err ? apx : (direct || apx);
  return (
    <div className="relative mx-auto mb-4 w-full max-w-sm aspect-square rounded-2xl overflow-hidden flex items-center justify-center" style={{ background: 'rgba(128,128,128,.12)' }} data-testid="big-image">
      {src ? <img src={src} alt="" className="absolute inset-0 w-full h-full object-contain bg-white cursor-zoom-in" onClick={() => onZoom(src, !direct || err)} onError={() => { if (direct && !err) setErr(true); }} />
        : siteDefaultImg ? <img src={siteDefaultImg} alt="" className="absolute inset-0 w-full h-full object-contain p-3" /> : <span className="text-7xl opacity-30">🛒</span>}
      {src && (!direct || err) && <span className="absolute bottom-2 inset-x-0 text-center text-[11px]"><span className="bg-black/45 text-white rounded-full px-3 py-1">صورة تقريبية</span></span>}
    </div>
  );
};

const Tile: React.FC<{ item: ProductItem; lan: boolean; price: string; priceLbl?: string; badge?: React.ReactNode; idx?: number; onOpen: () => void; onAdd?: () => void; onZoom: (src: string, approx: boolean) => void }> = ({ item, lan, price, priceLbl, badge, idx = 0, onOpen, onAdd, onZoom }) => {
  const cSrc = lan ? null : cloudImgUrl(item.id); // سحابة المحل: رابط مباشر بلا مرور بسحابة POS
  const tgSrc = lan ? null : (cSrc || tgImgUrl(item.id)); // الصورة لا تُنزَّل إلا بزر ⬇ (توفيراً لحد النقل)، وبعد أول تنزيل يحفظها المتصفح
  // الصورة لا تُطلب إلا عندما تقترب البطاقة من الشاشة (قبلها بنحو شاشة واحدة) فتكون جاهزة حين يصل لها الزبون
  const boxRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState<boolean>(false);
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: '700px 0px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  const [srcErr, setSrcErr] = useState(false);
  const [tries, setTries] = useState(0);
  const [apxSrc, setApxSrc] = useState<string | null>(null);
  const direct0 = lan ? (item.img ? `/img/${encodeURIComponent(item.id)}_t.jpg` : null) : tgSrc;
  const direct = direct0 && tries > 0 ? `${direct0}${direct0.includes('?') ? '&' : '?'}r=${tries}` : direct0;
  // الصورة المرفوعة تُعاد محاولتها مرتين عند التعثر (ضغط الطلبات) ثم تظهر الصورة التقريبية بدل الاختفاء
  const onImgErr = () => { if (!lan && tries < 2) setTimeout(() => setTries((t) => t + 1), 1200 * (tries + 1)); else setSrcErr(true); };
  const [pressed, setPressed] = useState(() => imgLoaded.has(item.id));
  // التنزيل التلقائي مُوقَف من الإدارة: صورة المحل لا تُنزَّل إلا بضغط زر التنزيل (توفيراً للنقل)
  const gated = !lan && !imgAuto && !!direct0 && !pressed;
  const src = near ? (srcErr ? apxSrc : gated ? null : (direct || apxSrc)) : null;
  const approx = !lan && !!src && (!tgSrc || srcErr);
  useEffect(() => { if (!near || lan || (sfC && !sfC.on('approxImg')) || ((tgSrc || cSrc) && !srcErr)) return; let dead = false; approxImage(item.name, item.barcode).then(u => { if (!dead) setApxSrc(u); }); return () => { dead = true; }; }, [near, item.name, item.barcode, lan, tgSrc, cSrc, srcErr]);
  if (!lan && sfC) {
    const cc = (item.category || '').trim();
    return (
      <div className="sf-card" data-testid="grid-tile" style={{ animationDelay: `${Math.min(idx, 8) * 45}ms` }}>
        <div ref={boxRef} className="sf-img" onClick={() => onOpen()}>
          {src ? <img src={src} alt="" onError={onImgErr} /> : siteDefaultImg ? <img src={siteDefaultImg} alt="" /> : <span style={{ fontSize: 34, opacity: .25 }}>🛒</span>}
          {approx && <span style={{ position: 'absolute', top: 6, right: 6, fontSize: 10, background: 'rgba(0,0,0,.45)', color: '#fff', borderRadius: 99, padding: '2px 8px' }}>صورة تقريبية</span>}
          {src && <button type="button" title="تكبير الصورة" onClick={(e) => { e.stopPropagation(); onZoom(src, approx); }} style={{ position: 'absolute', top: 6, left: 6, width: 26, height: 26, borderRadius: 99, background: 'rgba(0,0,0,.45)', color: '#fff', fontSize: 12 }}>⤢</button>}
          {gated && near && <button type="button" data-testid="tile-dl" aria-label="تنزيل الصورة" title="تنزيل الصورة" className="sf-dl" onClick={(e) => { e.stopPropagation(); imgLoaded.add(item.id); setPressed(true); }}><Download size={17} /></button>}
          {badge}
        </div>
        <button type="button" data-testid="tile-main" onClick={onOpen} className="sf-bd">
          {cc && cc !== 'عام' && <span className="sf-cat">{cc}</span>}
          <span className="sf-nm">{item.name}</span>
        </button>
        <div className="sf-pb"><small>{priceLbl || ''}</small><b>{price}</b></div>
        {onAdd && sfC.on('showAddBtn') && <button type="button" data-testid="tile-add" onClick={onAdd} className="sf-add"><ShoppingBag size={18} /> {sfC.t.addLbl}</button>}
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0b1424] overflow-hidden flex flex-col shadow-md" data-testid="grid-tile">
      <div ref={boxRef} className="relative aspect-square w-full overflow-hidden bg-slate-900 flex items-center justify-center" onClick={() => onOpen()}>
        {src ? <img src={src} alt="" className="absolute inset-0 w-full h-full object-cover" onError={onImgErr} /> : siteDefaultImg ? <img src={siteDefaultImg} alt="" className="absolute inset-0 w-full h-full object-contain p-2" /> : <span className="text-2xl opacity-30">🛒</span>}
        {src && <button type="button" title="تكبير الصورة" onClick={(e) => { e.stopPropagation(); onZoom(lan ? `/img/${encodeURIComponent(item.id)}.jpg` : src, approx); }} className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/55 text-white text-[10px] leading-5">⤢</button>}
        {approx && <span className="absolute bottom-0 inset-x-0 text-[8px] text-center text-white/80 bg-black/30 py-0.5">صورة تقريبية</span>}
        <button type="button" data-testid="tile-info" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="absolute top-1 left-1 w-5 h-5 rounded-full bg-black/55 text-white text-[10px] leading-5" title="تفاصيل المادة">i</button>
      </div>
      <button type="button" data-testid="tile-main" onClick={onOpen} className="p-2 text-right space-y-1 flex-1">
        <div className="text-xs font-bold text-slate-100 leading-snug line-clamp-2 min-h-[2.4em]">{item.name}</div>
        <div className="text-sm font-black text-emerald-400">{price}</div>
      </button>
      {onAdd ? <button type="button" data-testid="tile-add" onClick={onAdd} className="text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white py-2 flex items-center justify-center gap-1"><ShoppingCart className="w-3.5 h-3.5" /> أضف للسلة</button>
        : <button type="button" onClick={onOpen} className="text-xs font-bold bg-slate-700 text-slate-100 py-2">عرض</button>}
    </div>
  );
};

export const CustomerPriceChecker: React.FC<{ storeId?: string | null }> = ({ storeId: initialStoreId }) => {
  // تتبع الهاش المتغير في شريط العنوان
  const [currentHashToken, setCurrentHashToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.location.hash.replace(/^#/, '').trim();
  });

  useEffect(() => {
    const handleHashChange = () => {
      const h = window.location.hash.replace(/^#/, '').trim();
      setCurrentHashToken(h);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // استخلاص معرف المتجر النهائي مع فك التشفير إن وجد
  const levelSource = (() => {
    if (currentHashToken) return currentHashToken;
    try {
      const sp = new URLSearchParams(window.location.search);
      return sp.get('k') || sp.get('store') || '';
    } catch { return ''; }
  })();
  const priceLevel = parseCheckerToken(levelSource).level;
  const levelKey = parseCheckerToken(levelSource).lk;
  const [levelDenied, setLevelDenied] = useState(false);
  const rawTargetToken = IS_LAN ? 'store_lan' : (initialStoreId || parseCheckerToken(currentHashToken).token);
  const resolvedStoreId = decodeStoreToken(rawTargetToken);
  const [stockCfg, setStockCfg] = useState<StockConfig>(() => {
    try {
      const raw = localStorage.getItem(`cache_checker_cfg_${decodeStoreToken(initialStoreId || parseCheckerToken(window.location.hash).token)}`);
      if (raw) return { ...DEFAULT_STOCK_CONFIG, ...JSON.parse(raw) };
    } catch {}
    return DEFAULT_STOCK_CONFIG;
  });

  const [camHelp, setCamHelp] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const secureUrl = IS_LAN ? `https://${window.location.hostname}:${Number(window.location.port || 3456) + 1}/price` : '';
  const [storeName, setStoreName] = useState<string>('جاري التحميل...');
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState<boolean>(!!resolvedStoreId);
  const [isDisabledByAdmin, setIsDisabledByAdmin] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [scannedProduct, setScannedProduct] = useState<ProductItem | null>(null);
  const [backY, setBackY] = useState<number | null>(null); // موضع التمرير قبل الدخول على مادة من التصفح (للرجوع إليه)
  const [notFound, setNotFound] = useState(false);
  const [scannerActive, setScannerActive] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  // وضع الموظف (الشبكة المحلية): الكاميرا بديل قارئ الباركود — قراءة عند الاستقرار، وبلا تكرار حتى يبتعد الباركود ويعود، وتركيز ثابت، وخيار القراءة بالزر
  const confirmerRef = useRef(createScanConfirmer());
  const lastReadRef = useRef<{ code: string; seen: number }>({ code: '', seen: 0 });
  const armedRef = useRef(false);
  const armTimerRef = useRef<any>(null);
  const [btnMode, setBtnMode] = useState<boolean>(() => { try { return localStorage.getItem('lan_scan_btn') === '1'; } catch { return false; } });
  const btnModeRef = useRef(btnMode);
  const [armed, setArmed] = useState(false);

  // سلة الزبون: يجمع فيها المواد التي يريدها ثم يشاركها مع صاحب المتجر
  interface CartLine { key: string; name: string; barcode: string; price: number; qty: number; pp?: number; perDozen?: number; perCarton?: number; dozenLabel?: string; unit?: 'piece' | 'dozen' | 'carton' }
  const unitName = (l: CartLine) => l.unit === 'carton' ? 'كرتون' : l.unit === 'dozen' ? (l.dozenLabel || 'درزن') : '';
  const cartKey = `checker_cart_${resolvedStoreId || 'x'}`;
  const [cart, setCart] = useState<CartLine[]>(() => {
    try { const raw = localStorage.getItem(`checker_cart_${decodeStoreToken(initialStoreId || parseCheckerToken(window.location.hash).token) || 'x'}`); return raw ? JSON.parse(raw) : []; } catch { return []; }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [cartNote, setCartNote] = useState('');
  const [cartMsg, setCartMsg] = useState<string | null>(null);
  // طلب للمتجر (قارئ الأسعار المتقدم، أونلاين فقط)
  const [plusStore, setPlusStore] = useState<string | null>(null);
  const [gridOn, setGridOn] = useState(false);
  // قائمة الموقع (للزبائن): يكتبها صاحب المحل من الإعدادات
  const [site, setSite] = useState<{ contact: string; about: string; location: string; services: string }>(() => { try { const r = localStorage.getItem(`cache_site_${decodeStoreToken(initialStoreId || parseCheckerToken(window.location.hash).token)}`); if (r) return JSON.parse(r); } catch {} return { contact: '', about: '', location: '', services: '' }; });
  // تصميم الموقع (ألوان وخلفية وعدد المربعات): يحدده صاحب المحل
  const [theme, setTheme] = useState<any>(() => { try { const r = localStorage.getItem(`cache_theme_${decodeStoreToken(initialStoreId || parseCheckerToken(window.location.hash).token)}`); if (r) return JSON.parse(r); } catch {} return {}; });
  const [wide, setWide] = useState<boolean>(() => typeof window !== 'undefined' && window.innerWidth >= 640);
  useEffect(() => { const f = () => setWide(window.innerWidth >= 640); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const backYRef = useRef(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [infoKey, setInfoKey] = useState<'' | 'about' | 'location' | 'services'>('');
  /** عرض التصنيفات للزبون (في القارئ المتقدم): لا تظهر المواد إلا بعد اختيار تصنيف */
  const [catsOn, setCatsOn] = useState(false);
  // حالة العرض تُحفظ للجلسة: إن أُعيد تحميل الصفحة (مثلاً بعد التنقل بين التطبيقات) يرجع الزبون لنفس التصنيف والمادة
  const viewKey = decodeStoreToken(initialStoreId || parseCheckerToken(window.location.hash).token) || 'x';
  const [cat, setCat] = useState<string>(() => { try { return IS_LAN ? '' : sessionStorage.getItem(`ck_cat_${viewKey}`) || ''; } catch { return ''; } });
  useEffect(() => { try { sessionStorage.setItem(`ck_cat_${viewKey}`, cat); } catch {} }, [cat]);
  const restoredRef = useRef(false);
  const [gridLimit, setGridLimit] = useState(40);
  const [view, setView] = useState<'home' | 'contact'>('home');
  const [sortBy, setSortBy] = useState<'new' | 'name' | 'low' | 'high'>('new');
  const heroInput = useRef<HTMLInputElement>(null);
  const prodRef = useRef<HTMLDivElement>(null);
  const [zoomImg, setZoomImg] = useState<{ src: string; approx: boolean } | null>(null);
  const [rsvName, setRsvName] = useState(() => { try { return localStorage.getItem('rsv_name') || ''; } catch { return ''; } });
  const [rsvPhone, setRsvPhone] = useState(() => { try { return localStorage.getItem('rsv_phone') || ''; } catch { return ''; } });
  const [rsvAddr, setRsvAddr] = useState(() => { try { return localStorage.getItem('rsv_addr') || ''; } catch { return ''; } });
  const [rsvCode, setRsvCode] = useState(() => { try { return localStorage.getItem('rsv_code') || ''; } catch { return ''; } });
  const [rsvBusy, setRsvBusy] = useState(false);
  const [rsvInfo, setRsvInfo] = useState<{ ok: boolean; text: string } | null>(null);
  const applyCode = async () => {
    const c = rsvCode.trim(); if (!c || !plusStore) return;
    try { const r = await lookupCustomerCode(plusStore, c); if (r) { setRsvName(r.name); setRsvPhone(r.phone); setRsvAddr(r.address); setRsvInfo({ ok: true, text: `أهلاً ${r.name}` }); try { localStorage.setItem('rsv_code', c); } catch {} } else setRsvInfo({ ok: false, text: 'الرمز غير صحيح' }); } catch { setRsvInfo({ ok: false, text: 'تعذّر الاتصال' }); }
  };
  const sendReservation = async () => {
    if (!plusStore || !cart.length) return;
    const hasCode = rsvCode.trim() && rsvInfo?.ok;
    if (!hasCode && (!rsvName.trim() || !rsvPhone.trim())) { setRsvInfo({ ok: false, text: 'اكتب اسمك ورقم هاتفك أو رمزك الخاص' }); return; }
    if (!rsvAddr.trim()) { setRsvInfo({ ok: false, text: 'اكتب عنوانك، فهو مطلوب لإرسال الطلب' }); return; }
    setRsvBusy(true);
    try {
      await submitReservation(plusStore, { name: rsvName.trim(), phone: rsvPhone.trim(), address: rsvAddr.trim(), note: cartNote.trim(), code: hasCode ? rsvCode.trim() : '', total: cart.reduce((n, l) => n + l.qty * l.price, 0), items: cart.map(l => ({ id: l.key, name: l.name + (unitName(l) ? ` (${unitName(l)})` : ''), barcode: l.barcode, price: l.price, qty: l.qty })) });
      try { localStorage.setItem('rsv_name', rsvName.trim()); localStorage.setItem('rsv_phone', rsvPhone.trim()); localStorage.setItem('rsv_addr', rsvAddr.trim()); } catch {}
      setCart([]); setCartOpen(false); setCartMsg('✓ أُرسل طلبك إلى المتجر'); setTimeout(() => setCartMsg(null), 3500);
    } catch (e: any) { setRsvInfo({ ok: false, text: /disabled/.test(String(e?.message)) ? 'الطلب غير مفعّل لهذا المتجر' : 'تعذّر إرسال الطلب، حاول مجدداً' }); }
    setRsvBusy(false);
  };
  useEffect(() => { try { localStorage.setItem(cartKey, JSON.stringify(cart)); } catch {} }, [cart, cartKey]);
  const cartCount = cart.reduce((n, l) => n + l.qty, 0);
  const cartTotal = cart.reduce((n, l) => n + l.qty * l.price, 0);
  const addToCart = (p: ProductItem) => {
    const price = priceOf(p);
    if (price === null) return;
    const key = p.id || p.barcode || p.name;
    setCart(prev => {
      const i = prev.findIndex(l => l.key === key);
      if (i > -1) return prev.map((l, idx) => idx === i ? { ...l, qty: l.qty + 1 } : l);
      return [...prev, { key, name: p.name, barcode: p.barcode, price, qty: 1, pp: price, perDozen: p.perDozen, perCarton: p.perCarton, dozenLabel: p.dozenLabel, unit: 'piece' }];
    });
    setCartMsg(`أُضيفت «${p.name}» إلى السلة`);
    setTimeout(() => setCartMsg(null), 1500);
  };
  const setLineQty = (key: string, qty: number) =>
    setCart(prev => qty <= 0 ? prev.filter(l => l.key !== key) : prev.map(l => l.key === key ? { ...l, qty } : l));
  // وحدة بيع السطر في السلة: قطعة أو درزن أو كرتون؛ السعر = سعر القطعة × عدد قطع الوحدة
  const setLineUnit = (key: string, unit: 'piece' | 'dozen' | 'carton') =>
    setCart(prev => prev.map(l => {
      if (l.key !== key) return l;
      const f = unit === 'carton' ? (l.perCarton || 1) : unit === 'dozen' ? (l.perDozen || 1) : 1;
      return { ...l, unit, price: Math.round((l.pp ?? l.price) * f) };
    }));
  const cartText = () => {
    const money = (n: number) => n.toLocaleString();
    const lines = cart.map((l, i) => `${i + 1}) ${l.name}${l.barcode ? ` (#${l.barcode})` : ''} × ${l.qty}${unitName(l) ? ' ' + unitName(l) : ''} = ${money(l.qty * l.price)}`);
    return [`طلب من ${storeName}`, cartNote.trim() ? `الاسم/ملاحظة: ${cartNote.trim()}` : '', '', ...lines, '', `المجموع: ${money(cartTotal)} دينار`].filter((x, i, arr) => x !== '' || (i > 0 && arr[i - 1] !== '')).join('\n');
  };
  const shareCart = async () => {
    const text = cartText();
    try {
      if ((navigator as any).share) { await (navigator as any).share({ title: 'طلب مواد', text }); return; }
    } catch { return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };
  const copyCart = async () => {
    try { await navigator.clipboard.writeText(cartText()); setCartMsg('تم نسخ الطلب'); } catch { setCartMsg('تعذر النسخ'); }
    setTimeout(() => setCartMsg(null), 1500);
  };

  // جلب بيانات المتجر من Supabase عند وجود معرف صالح
  useEffect(() => {
    let isCancelled = false;

    async function loadCatalog() {
      if (IS_LAN) return; // وضع الشبكة المحلية: يُحمَّل الكتالوج من سيرفر الكمبيوتر (انظر التأثير التالي)
      if (!resolvedStoreId) {
        setLoading(false);
        return;
      }

      setLoading(true);
      const cleanStore = resolvedStoreId.trim().replace(/^store_/, '');

      // فحص القيود المحلية والكاش أولاً لسرعة الظهور
      try {
        const cachedDisabled = localStorage.getItem(`cache_checker_disabled_${resolvedStoreId}`);
        if (cachedDisabled === 'true') {
          setIsDisabledByAdmin(true);
        }
        const localSettingsRaw = localStorage.getItem('cached_pos_settings');
        if (localSettingsRaw) {
          const ls = JSON.parse(localSettingsRaw);
          if (ls.enableCustomerPriceChecker === false) {
            setIsDisabledByAdmin(true);
          }
        }
        const localSessionRaw = localStorage.getItem('active_client_session');
        if (localSessionRaw) {
          const lu = JSON.parse(localSessionRaw);
          if (lu.enableCustomerPriceChecker === false) {
            setIsDisabledByAdmin(true);
          }
        }
      } catch {}
      
      // فحص الذاكرة المؤقتة للمواد
      try {
        const cachedCatalog = localStorage.getItem(`cache_catalog_${resolvedStoreId}`);
        const cachedName = localStorage.getItem(`cache_name_${resolvedStoreId}`);
        if (cachedCatalog) {
          const parsed = JSON.parse(cachedCatalog);
          if (Array.isArray(parsed) && parsed.length > 0) {
            try { const u = localStorage.getItem(`cache_units_${resolvedStoreId}`); if (u) listUnits = JSON.parse(u) || {}; } catch {}
            setProducts(parsed);
            setGridOn(localStorage.getItem(`cache_grid_${resolvedStoreId}`) === '1');
            if (cachedName) setStoreName(cachedName);
          }
        }
      } catch {}

      let foundData: any = null;
      let foundDocId = '';

      // القراءة عبر وسيط الخادم: لا يُسلَّم مفتاح سحابة المحل للمتصفح، والمواد تصل بحقول العرض فقط
      let viaProxy = false;
      try {
        const pr = await fetch(`${SUPABASE_URL}/functions/v1/checker-proxy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
          body: JSON.stringify({ action: 'doc', store: cleanStore, ...(priceLevel !== 'retail' ? { level: checkerLevelCode(priceLevel), lk: levelKey } : {}) }),
        });
        if (pr.ok) {
          const pj = await pr.json();
          viaProxy = true;
          if (pj?.ok && pj.data) { foundData = pj.data; foundDocId = String(pj.id || ''); setLevelDenied(pj.levelDenied === true); }
        }
      } catch (err) {
        console.warn('Error fetching store document via proxy:', err);
      }
      if (viaProxy) setReservationsProxy(true);

      if (isCancelled) return;

      if (foundData) {
        const name = foundData.settings?.storeName || foundData.storeName || cleanStore;
        setStoreName(name);

        // التحقق الدقيق من قيد تعطيل ميزة قارئ الأسعار من قبل الإدارة
        const isCheckerEnabled = 
          foundData.enableCustomerPriceChecker !== false &&
          foundData.settings?.enableCustomerPriceChecker !== false &&
          foundData.user?.enableCustomerPriceChecker !== false;

        if (!isCheckerEnabled) {
          setIsDisabledByAdmin(true);
          try {
            localStorage.setItem(`cache_checker_disabled_${resolvedStoreId}`, 'true');
          } catch {}
          setLoading(false);
          return;
        } else {
          setIsDisabledByAdmin(false);
          try {
            localStorage.removeItem(`cache_checker_disabled_${resolvedStoreId}`);
          } catch {}
        }

        const st = foundData.settings || {};
        const r2b = typeof foundData.r2Base === 'string' && /^https:\/\/[^\s"'<>]+\/$/.test(foundData.r2Base) ? foundData.r2Base : '';
        imgAuto = foundData.enableImageAutoLoad === true || !!r2b; // R2 بلا رسوم نقل: تلقائي دائماً
        // لا نمسح خرائط الصور إن غابت من رد لاحق (وإلا اختفت كل الصور بعد التحديث التلقائي)
        if (st.tgImageMap && typeof st.tgImageMap === 'object') tgImgMap = st.tgImageMap;
        if (st.cloudImgMap && typeof st.cloudImgMap === 'object') cloudImgMap = st.cloudImgMap;
        cloudImgBase = r2b || (typeof st.cloudImgBase === 'string' && /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/pimg\/$/i.test(st.cloudImgBase) ? st.cloudImgBase : '');
        listUnits = st.checkerListUnits && typeof st.checkerListUnits === 'object' ? st.checkerListUnits : {};
        if (st.checkerImgSource === 'telegram') { cloudImgMap = {}; cloudImgBase = ''; imgAuto = false; } // تليجرام: الصور لا تنزل إلا عند الضغط
        // الطلب: يلزم موافقة المدير + تفعيل المالك + سحابة المتجر الرئيسية
        setGridOn(st.checkerPlus === true && (foundData.enableCheckerPlus === true || st.enableCheckerPlus === true) && st.enableCheckerPlus !== false);
        { const th = st.checkerTheme && typeof st.checkerTheme === 'object' ? st.checkerTheme : {}; setTheme(th); try { localStorage.setItem(`cache_theme_${resolvedStoreId}`, JSON.stringify(th)); } catch {} }
        { const si = { contact: String(st.checkerContactUrl || ''), about: String(st.checkerAbout || ''), location: String(st.checkerLocation || ''), services: String(st.checkerServices || '') }; setSite(si); try { localStorage.setItem(`cache_site_${resolvedStoreId}`, JSON.stringify(si)); } catch {} }
        try { localStorage.setItem(`cache_grid_${resolvedStoreId}`, st.checkerPlus === true && (foundData.enableCheckerPlus === true || st.enableCheckerPlus === true) && st.enableCheckerPlus !== false ? '1' : '0'); localStorage.setItem(`cache_units_${resolvedStoreId}`, JSON.stringify(listUnits)); } catch {}
        setCatsOn(st.checkerPlus === true && (foundData.enableCheckerPlus === true || st.enableCheckerPlus === true) && st.enableCheckerPlus !== false && st.checkerShowCategories === true);
        setPlusStore(st.checkerPlus === true && (foundData.enableCheckerPlus === true || st.enableCheckerPlus === true) && st.enableCheckerPlus !== false && foundDocId.startsWith('store_') ? foundDocId.replace(/^store_/, '') : null);
        const cfg: StockConfig = {
          mode: st.checkerStockMode === 'count' || st.checkerStockMode === 'colors' ? st.checkerStockMode : 'none',
          redMax: Number(st.checkerRedMax) > 0 ? Number(st.checkerRedMax) : STOCK_COLOR_DEFAULTS.redMax,
          yellowMax: Number(st.checkerYellowMax) > 0 ? Number(st.checkerYellowMax) : STOCK_COLOR_DEFAULTS.yellowMax,
        };
        if (cfg.yellowMax <= cfg.redMax) cfg.yellowMax = cfg.redMax + 1;
        cfg.fallbackWholesale = st.checkerFallbackWholesale;
        cfg.fallbackSuper = st.checkerFallbackSuper;
        cfg.fallbackSpecial = st.checkerFallbackSpecial;
        const adminOn = (k: string) =>
          st[k] !== false && (foundData as any)[k] !== false && (foundData as any).user?.[k] !== false;
        const wsOn = adminOn('enableWholesalePrice');
        const spOn = adminOn('enableSpecialPrice');
        cfg.levels = {
          wholesale: !!st.enableWholesale && wsOn,
          superWholesale: !!st.enableWholesale && wsOn && st.showSuperWholesale !== false,
          special: !!st.enableWholesale && spOn && st.showSpecialPrice !== false,
        };
        setStockCfg(cfg);
        try { localStorage.setItem(`cache_checker_cfg_${resolvedStoreId}`, JSON.stringify(cfg)); } catch {}

        const itemMap = new Map<string, ProductItem>();

        // 1. استخراج المواد المباشرة
        if (Array.isArray(foundData.products)) {
          foundData.products.forEach((p: any) => {
            const code = String(p.barcode || p.code || p.id || '').trim();
            const pName = String(p.name || p.productName || 'مادة').trim();
            const price = Number(p.price ?? p.retailPrice ?? p.unitPrice ?? 0);
            if (code || pName) {
              const key = code || pName;
              itemMap.set(key, {
                id: String(p.id || key),
                name: pName,
                barcode: code,
                price,
                wholesalePrice: Number(p.wholesalePrice) || undefined,
                superWholesalePrice: Number(p.superWholesalePrice) || undefined,
                specialPrice: Number(p.specialPrice) || undefined,
                stock: typeof p.stock === 'number' ? p.stock : undefined,
                category: String(p.category || '').trim() || undefined,
                perCarton: Number(p.piecesPerCarton) > 1 ? Number(p.piecesPerCarton) : undefined,
                perDozen: Number(p.piecesPerDozen) > 1 ? Number(p.piecesPerDozen) : undefined,
                dozenLabel: String(p.dozenLabel || '').trim() || undefined,
                ...(st.showOfferChips === false ? {} : (() => { const o = offerInfoFor(String(p.id || ''), price, st.promotions); return o ? { offers: o.lines, offerTag: o.short[0], offerPrice: o.discountedPrice } : {}; })()),
              });
            }
          });
        }

        // 2. المواد من الفواتير: احتياط فقط إن لم تصل قائمة مواد المحل أصلًا.
        //    (سابقًا كانت تُضاف دائمًا فتظهر في الموقع مواد باعها المحل ثم حذفها من مخزنه)
        if (!Array.isArray(foundData.products) && Array.isArray(foundData.invoices)) {
          foundData.invoices.forEach((inv: any) => {
            if (Array.isArray(inv.items)) {
              inv.items.forEach((item: any) => {
                const code = String(item.code || item.barcode || item.productId || '').trim();
                const pName = String(item.productName || item.name || '').trim();
                const price = Number(item.unitPrice ?? item.price ?? item.retailPrice ?? 0);
                const key = code || pName;
                if (key && !itemMap.has(key)) {
                  itemMap.set(key, { id: String(item.productId || key), name: pName || 'مادة', barcode: code, price });
                }
              });
            }
          });
        }

        const uniqueList = Array.from(itemMap.values());
        setProducts(uniqueList);

        try {
          localStorage.setItem(`cache_catalog_${resolvedStoreId}`, JSON.stringify(uniqueList));
          localStorage.setItem(`cache_name_${resolvedStoreId}`, name);
        } catch {}
      } else {
        // إذا لم يتم العثور على وثيقة سحابية وكان هناك كاش
        const cachedName = localStorage.getItem(`cache_name_${resolvedStoreId}`);
        if (!cachedName) {
          setStoreName(cleanStore || 'المتجر التجاري');
        }
      }

      setLoading(false);
    }

    loadCatalog();

    return () => {
      isCancelled = true;
    };
  }, [resolvedStoreId]);

  // وضع الشبكة المحلية (بلا إنترنت): جلب المواد من سيرفر برنامج الكمبيوتر نفسه وتحديثها دورياً
  useEffect(() => {
    if (!IS_LAN) return;
    let stop = false;
    const apply = (j: any) => {
        const list: ProductItem[] = (Array.isArray(j.products) ? j.products : []).map((p: any, i: number) => ({
          id: String(p.pid || p.code || i),
          img: !!p.img,
          name: String(p.name || 'مادة'),
          barcode: String(p.code || ''),
          price: Number(p.retailPrice) || 0,
          offers: Array.isArray(p.offers) ? p.offers : undefined, offerTag: p.offerTag, offerPrice: p.offerPrice,
          category: p.category ? String(p.category) : undefined,
        }));
        setProducts(list);
        setGridOn(j.plus === true);
        setCatsOn(j.plus === true && j.cats === true);
        setStoreName(String(j.storeName || 'المتجر'));
    };
    const load = async () => {
      try {
        const r = await fetch('/api/products', { cache: 'no-cache' }); // ETag: 304 فورية إن لم يتغير الكتالوج
        const j = await r.json();
        if (stop) return;
        apply(j);
      } catch { /* يبقى آخر كتالوج */ }
      if (!stop) setLoading(false);
    };
    // الكتالوج مُضمَّن في الصفحة نفسها من السيرفر: يظهر السعر فوراً بلا طلب إضافي
    const pre = (window as any).__LAN_DATA__;
    if (pre && Array.isArray(pre.products)) { apply(pre); setLoading(false); }
    else load();
    const t = setInterval(load, 30000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  /** تصوير الباركود (يعمل على http بدون تحذيرات) ثم فك ترميزه محلياً مع محاولات متعددة (تصغير/تدوير) لرفع نسبة النجاح */
  const scanPhoto = async (file: File | null | undefined) => {
    if (!file) return;
    setCamHelp(false); setPhotoBusy(true);
    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import('html5-qrcode');
      const h = new Html5Qrcode('barcode-file-tmp', { verbose: false, formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.ITF, F.QR_CODE] });
      const variants = async function* () {
        yield file;
        const bmp = await createImageBitmap(file);
        for (const [maxW, rot] of [[1400, 0], [900, 0], [1400, 90], [900, 90]] as const) {
          const sc = Math.min(1, maxW / Math.max(bmp.width, bmp.height));
          const w = Math.round(bmp.width * sc), hh = Math.round(bmp.height * sc);
          const cv = document.createElement('canvas');
          cv.width = rot ? hh : w; cv.height = rot ? w : hh;
          const cx = cv.getContext('2d')!;
          if (rot) { cx.translate(cv.width, 0); cx.rotate(Math.PI / 2); }
          cx.drawImage(bmp, 0, 0, w, hh);
          const blob: Blob = await new Promise((r) => cv.toBlob((x) => r(x as Blob), 'image/jpeg', 0.92));
          yield new File([blob], 'b.jpg', { type: 'image/jpeg' });
        }
      };
      let text = '';
      for await (const f of variants()) {
        try { text = (await h.scanFile(f, false)).trim(); } catch { text = ''; }
        if (text) break;
      }
      try { h.clear(); } catch {}
      if (text) { setCamHelp(false); setSearchTerm(text); handleInputChange(text); }
      else setCamHelp(true);
    } catch {
      setCamHelp(true);
    } finally { setPhotoBusy(false); }
  };

  const playBeep = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        osc.frequency.value = 950;
        osc.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      }
    } catch (e) {}
  };

  const handleInputChange = (val: string) => {
    setSearchTerm(val);
    const query = val.trim().toLowerCase();

    if (!query) {
      setScannedProduct(null);
      setNotFound(false);
      return;
    }

    const exactBarcodeMatch = products.find((p) => p.barcode?.toLowerCase() === query);
    if (exactBarcodeMatch) {
      setBackY(null);
      setScannedProduct(exactBarcodeMatch);
      setNotFound(false);
      playBeep();
      return;
    }

    const isBarcodeLike = /^\d{5,}$/.test(query);
    if (isBarcodeLike) {
      setScannedProduct(null);
      setNotFound(true);
    } else {
      setScannedProduct(null);
      setNotFound(false);
    }
  };

  // تثبيت التركيز: لقطة تركيز واحدة تبقى ثابتة (لا يقرّب ويبعّد)؛ والضغط على الصورة يعيد التركيز على ما أمام الكاميرا
  const lockFocus = async () => {
    try {
      const track: any = (document.querySelector('#barcode-reader video') as any)?.srcObject?.getVideoTracks?.()[0];
      const caps = track?.getCapabilities?.() || {};
      if (caps.focusMode?.includes('single-shot')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
      } else if (caps.focusMode?.includes('manual') && caps.focusDistance) {
        const fd = caps.focusDistance;
        const d = Math.min(fd.max, Math.max(fd.min, 0.2));
        await track.applyConstraints({ advanced: [{ focusMode: 'manual', focusDistance: d }] });
      }
    } catch { /* الجهاز لا يدعم التحكم بالتركيز */ }
  };
  const armRead = () => {
    armedRef.current = true; setArmed(true);
    if (armTimerRef.current) clearTimeout(armTimerRef.current);
    armTimerRef.current = setTimeout(() => { armedRef.current = false; setArmed(false); }, 5000);
  };
  const toggleBtnMode = () => {
    const v = !btnModeRef.current; btnModeRef.current = v; setBtnMode(v);
    armedRef.current = false; setArmed(false);
    try { localStorage.setItem('lan_scan_btn', v ? '1' : '0'); } catch {}
  };

  const startCamera = async () => {
    if (IS_LAN && !window.isSecureContext) { window.location.href = secureUrl; return; }
    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import('html5-qrcode');
      const html5QrCode = IS_LAN
        ? new Html5Qrcode('barcode-reader', { verbose: false, useBarCodeDetectorIfSupported: true, formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.ITF, F.QR_CODE] })
        : new Html5Qrcode('barcode-reader');
      scannerRef.current = html5QrCode;
      confirmerRef.current.reset(); lastReadRef.current = { code: '', seen: 0 }; armedRef.current = false; setArmed(false);
      setScannerActive(true);

      await html5QrCode.start(
        { facingMode: 'environment' },
        IS_LAN
          ? { fps: 15, qrbox: (vw: number, vh: number) => ({ width: Math.floor(Math.min(vw * 0.92, 520)), height: Math.floor(Math.min(vh * 0.5, 240)) }), videoConstraints: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } } as any
          : { fps: 10, qrbox: { width: 250, height: 180 } },
        (decodedText, result: any) => {
          if (!decodedText) return;
          const text = decodedText.trim();

          // إذا تم مسح رمز QR خاص بمتجر أثناء التواجد في شاشة الطلب أو الفحص
          if (text.includes('#')) {
            const token = text.split('#')[1].trim();
            window.location.hash = token;
            setCurrentHashToken(token);
            stopCamera();
            return;
          } else if (text.includes('ckeckprice') || text.includes('store=')) {
            try {
              const url = new URL(text);
              const storeParam = url.searchParams.get('store') || url.hash.replace(/^#/, '');
              if (storeParam) {
                window.location.hash = storeParam;
                setCurrentHashToken(storeParam);
                stopCamera();
                return;
              }
            } catch {}
          }

          if (IS_LAN) {
            // قارئ باركود: نفس الباركود لا يُقرأ ثانية حتى يغيب عن الكاميرا ثم يعود
            const now = Date.now();
            const lr = lastReadRef.current;
            if (lr.code === text && now - lr.seen < 1200) { lr.seen = now; return; }
            if (lr.code === text) lastReadRef.current = { code: '', seen: 0 };
            if (btnModeRef.current && !armedRef.current) return; // وضع الزر: لا قراءة إلا بعد الضغط
            if (!confirmerRef.current.feed(text, result?.result?.format?.formatName)) return; // لا قبول إلا عند الاستقرار
            lastReadRef.current = { code: text, seen: now };
            armedRef.current = false; setArmed(false);
            setSearchTerm(text);
            handleInputChange(text);
            return; // الكاميرا تبقى مفتوحة للمادة التالية
          }

          // البحث العادي بالباركود لمادة في المتجر الحالي
          setSearchTerm(text);
          handleInputChange(text);
          stopCamera();
        },
        () => {}
      );
      if (IS_LAN) setTimeout(lockFocus, 600);
    } catch (err) {
      setScannerActive(false);
      if (IS_LAN) setCamHelp(true);
    }
  };

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch (e) {}
      scannerRef.current = null;
    }
    setScannerActive(false);
  };

  const levelDisabled = priceLevel !== 'retail' && (levelDenied || (!!stockCfg.levels && !stockCfg.levels[priceLevel]));

  const priceOf = (p: ProductItem): number | null =>
    priceLevel === 'retail'
      ? p.price
      : priceForLevel(
          { retailPrice: p.price, wholesalePrice: p.wholesalePrice, superWholesalePrice: p.superWholesalePrice, specialPrice: p.specialPrice },
          priceLevel,
          { wholesale: stockCfg.fallbackWholesale, super: stockCfg.fallbackSuper, special: stockCfg.fallbackSpecial }
        );
  // وحدة السعر في القائمة (يحددها صاحب المحل لكل مستوى)؛ إن لم تكن للمادة هذه الوحدة يظهر سعر القطعة
  const unitInfo = (p: ProductItem): { factor: number; label: string } => {
    const u = listUnits[priceLevel];
    if (u === 'carton' && p.perCarton) return { factor: p.perCarton, label: 'كرتون' };
    if (u === 'dozen' && p.perDozen) return { factor: p.perDozen, label: p.dozenLabel || 'درزن' };
    return { factor: 1, label: '' };
  };
  const priceText = (p: ProductItem): string => {
    const v = priceOf(p);
    if (v === null) return 'السعر غير متاح';
    const { factor, label } = unitInfo(p);
    return factor > 1 ? `${Math.round(v * factor).toLocaleString()} دينار / ${label}` : `${v.toLocaleString()} دينار`;
  };
  const unitPrices = (p: ProductItem): { label: string; value: number }[] => {
    const v = priceOf(p);
    if (v === null || (!p.perCarton && !p.perDozen)) return [];
    return [{ label: 'القطعة', value: v }, ...(p.perDozen ? [{ label: p.dozenLabel || 'درزن', value: v * p.perDozen }] : []), ...(p.perCarton ? [{ label: 'كرتون', value: v * p.perCarton }] : [])];
  };

  const renderStock = (p: ProductItem, big = false) => {
    if (stockCfg.mode === 'none' || typeof p.stock !== 'number') return null;
    const stock = p.stock;
    if (stockCfg.mode === 'count') {
      return (
        <span className={`inline-flex items-center gap-1 rounded-full border border-slate-600/60 bg-slate-700/30 text-slate-200 font-bold ${big ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-[11px]'}`}>
          المتوفر: {Math.round(stock * 1000) / 1000}
        </span>
      );
    }
    const lv = stockLevelOf(stock, stockCfg.redMax, stockCfg.yellowMax);
    const b = STOCK_BADGE[lv];
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full border font-bold ${b.cls} ${big ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-[11px]'}`}>
        <span className={`w-2.5 h-2.5 rounded-full ${b.dot}`} />
        {b.label}
      </span>
    );
  };

  const filteredProducts = searchTerm.trim() && !scannedProduct
    ? products.filter(
        (p) =>
          p.name.toLowerCase().includes(searchTerm.trim().toLowerCase()) ||
          p.barcode.toLowerCase().includes(searchTerm.trim().toLowerCase())
      )
    : [];

  // =========================================================================
  // حالة تعطيل ميزة قارئ الأسعار من قبل إدارة النظام لهذا المتجر
  // =========================================================================
  if (isDisabledByAdmin) {
    return (
      <div className="min-h-screen bg-[#060b13] text-white flex flex-col items-center justify-center p-6 text-center select-none" dir="rtl">
        <div className="w-full max-w-sm bg-[#0b1424] border border-rose-900/50 rounded-3xl p-8 shadow-2xl space-y-6">
          
          <div className="relative mx-auto w-24 h-24 rounded-3xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center shadow-lg shadow-rose-500/10">
            <AlertTriangle className="w-12 h-12 text-rose-400" />
            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center text-xs font-bold border-2 border-[#0b1424]">
              ✕
            </span>
          </div>

          <div className="space-y-2.5">
            <h2 className="text-xl font-black text-white">
              {storeName && storeName !== 'جاري التحميل...' ? storeName : 'فاحص أسعار المواد'}
            </h2>
            <div className="inline-block px-3 py-1 rounded-full bg-rose-950/80 border border-rose-500/30 text-rose-300 text-xs font-bold">
              تنبيه من إدارة النظام
            </div>
            <p className="text-sm text-slate-200 font-bold leading-relaxed pt-2">
              تم تعطيل ميزة قارئ الأسعار لهذا المتجر من قبل إدارة النظام.
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              يرجى التوجه إلى كاشير المحل أو مراجعة إدارة المتجر للاستفسار عن أسعار المواد.
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800">
            <span className="text-[11px] text-slate-500 font-medium">
              برنامج المفكر المحاسبي • نظام إدارة التراخيص
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (levelDisabled) {
    return (
      <div className="min-h-screen bg-[#060b13] text-white flex flex-col items-center justify-center p-6 text-center select-none" dir="rtl">
        <div className="w-full max-w-sm bg-[#0b1424] border border-slate-700 rounded-3xl p-8 shadow-2xl space-y-3">
          <h2 className="text-xl font-black">{storeName && storeName !== 'جاري التحميل...' ? storeName : 'فاحص أسعار المواد'}</h2>
          <div className="inline-block px-3 py-1 rounded-full bg-slate-800 border border-slate-600 text-slate-200 text-xs font-bold">غير مفعّل</div>
          <p className="text-sm text-slate-300 leading-relaxed">{levelDenied ? `رابط سعر ${CHECKER_LEVEL_LABELS[priceLevel]} هذا قديم أو غير صالح. اطلب من المتجر رابطاً جديداً.` : `رابط سعر ${CHECKER_LEVEL_LABELS[priceLevel]} غير مفعّل لدى هذا المتجر.`}</p>
        </div>
      </div>
    );
  }

  // =========================================================================
  // حالة الرابط المجرد (عدم وجود أي معرّف متجر في الهاش أو الرابط)
  // لا تعرض حالة تحميل ولا (0 مادة) بل تعرض الرسالة الأنيقة المحددة
  // =========================================================================
  if (!resolvedStoreId) {
    return (
      <div className="min-h-screen bg-[#060b13] text-white flex flex-col items-center justify-center p-6 text-center select-none" dir="rtl">
        <div className="w-full max-w-sm bg-[#0b1424] border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6">
          
          <div className="relative mx-auto w-24 h-24 rounded-3xl bg-gradient-to-tr from-emerald-500/20 via-cyan-500/20 to-amber-500/20 border border-emerald-500/30 flex items-center justify-center shadow-lg shadow-emerald-500/10">
            <Camera className="w-12 h-12 text-emerald-400" />
            <div className="absolute -top-1.5 -right-1.5 w-7 h-7 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shadow-md">
              <QrCode size={14} className="stroke-[2.5]" />
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-lg sm:text-xl font-black text-white leading-snug">
              يرجى مسح رمز QR الخاص بالمتجر لعرض قائمة الأسعار
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-xs mx-auto">
              وجّه كاميرا هاتفك نحو رمز الاستجابة السريعة (QR) الخاص بمتجرك للاطلاع على أسعار المواد وفحص الباركود مباشرة
            </p>
          </div>

          {/* زر تشغيل ماسح الكاميرا لمسح كود المتجر مباشرة */}
          <div className="pt-2 space-y-3">
            <button
              type="button"
              onClick={scannerActive ? stopCamera : startCamera}
              className={`w-full py-3.5 px-4 rounded-2xl text-xs sm:text-sm font-black transition flex items-center justify-center gap-2 shadow-lg cursor-pointer ${
                scannerActive 
                  ? 'bg-rose-600 hover:bg-rose-500 text-white' 
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20 active:scale-98'
              }`}
            >
              <Camera className="w-4 h-4" />
              <span>{scannerActive ? 'إيقاف تشغيل الكاميرا' : 'فتح الكاميرا لمسح الرمز الآن'}</span>
            </button>

            <div id="barcode-reader" className={`${scannerActive ? 'block' : 'hidden'} w-full rounded-2xl overflow-hidden border border-emerald-500/40 bg-black`} />
          </div>

        </div>
      </div>
    );
  }

  // =========================================================================
  // حالة وجود متجر محدد (تم فك التشفير بنجاح وجلب المواد)
  // =========================================================================
  // الدخول إلى المادة كصفحة كاملة (كالمتاجر): زر العودة (أو رجوع المتصفح) يرجع لمكانك
  const openProduct = (item: ProductItem) => {
    backYRef.current = window.scrollY; setBackY(window.scrollY); setScannedProduct(item); playBeep(); window.scrollTo({ top: 0 });
    if (!IS_LAN) { try { window.history.pushState({ ckProd: 1 }, ''); } catch {} }
  };
  const closeProduct = () => { try { sessionStorage.removeItem(`ck_open_${viewKey}`); } catch {}
    const y = backYRef.current; setBackY(null); setScannedProduct(null); setTimeout(() => window.scrollTo({ top: y }), 30); };
  const goBack = () => { if (!IS_LAN && (window.history.state as any)?.ckProd) window.history.back(); else closeProduct(); };
  useEffect(() => {
    if (IS_LAN) return;
    const on = () => { try { sessionStorage.removeItem(`ck_open_${viewKey}`); } catch {} setScannedProduct((prev) => { if (prev) { const y = backYRef.current; setTimeout(() => window.scrollTo({ top: y }), 30); } return null; }); setBackY(null); };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const pageMode = !IS_LAN && !!scannedProduct;
  useEffect(() => { if (IS_LAN || !scannedProduct) return; try { sessionStorage.setItem(`ck_open_${viewKey}`, scannedProduct.id); } catch {} }, [scannedProduct]);
  useEffect(() => {
    if (IS_LAN || restoredRef.current || !products.length) return;
    restoredRef.current = true;
    try { const id = sessionStorage.getItem(`ck_open_${viewKey}`); if (id) { const it = products.find((x) => x.id === id); if (it) { setScannedProduct(it); try { window.history.pushState({ ckProd: 1 }, ''); } catch {} } } } catch {}
  }, [products]);
  useEffect(() => { if (pageMode && scannerActive) void stopCamera(); }, [pageMode]);
  useEffect(() => {
    if (IS_LAN) return; const f = SF_FONTS[(theme || {}).font]; if (!f || !f.gf) return;
    const id = 'sf-font-' + (theme || {}).font; if (document.getElementById(id)) return;
    const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${f.gf}&display=swap`; document.head.appendChild(l);
  }, [theme && theme.font]);
  // ألوان الموقع: تُطبَّق على الصفحة بالمتغيرات (لا تمسّ صفحة الموظف المحلية)
  const T = theme || {};
  const hexA = (h: string, a: number) => { const m = /^#([0-9a-f]{6})$/i.exec(h || ''); if (!m) return h; const n = parseInt(m[1], 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  const okHex = (h: any, d: string) => (typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h) ? h : d);
  const tBg = okHex(T.bg, '#060b13'), tBar = okHex(T.bar, '#060b13'), tCard = okHex(T.card, '#0b1424'), tText = okHex(T.text, '#f1f5f9'), tPrice = okHex(T.price, '#34d399'), tBtn = okHex(T.btn, '#059669');
  const defImg = typeof T.defaultImg === 'string' && /^https:\/\/[^\s"'<>()]+$/i.test(T.defaultImg.trim()) ? T.defaultImg.trim() : '';
  siteDefaultImg = IS_LAN ? '' : defImg;
  const cardA = Math.min(1, Math.max(0.3, (Number(T.cardOpacity) || 100) / 100));
  const bgImg = typeof T.bgImage === 'string' && /^https:\/\/[^\s"'<>()]+$/i.test(T.bgImage.trim()) ? T.bgImage.trim() : '';
  const bgBlur = Math.min(24, Math.max(0, Number(T.bgBlur) || 0));
  const bgDim = Math.min(0.85, Math.max(0, (Number(T.bgDim) || 0) / 100));
  const colsM = [1, 2, 3].includes(Number(T.colsMobile)) ? Number(T.colsMobile) : 2;
  const colsD = [3, 4, 5, 6].includes(Number(T.colsDesktop)) ? Number(T.colsDesktop) : 4;
  const cfg = sfResolve(theme);
  sfC = IS_LAN ? null : cfg;
  const themeCss = IS_LAN ? '' : sfCss(cfg, cardA);
  const catList = (() => { const m = new Map<string, number>(); for (const x of products) { const c = (x.category || '').trim(); if (c && c !== 'عام') m.set(c, (m.get(c) || 0) + 1); } return Array.from(m, ([c, n]) => ({ c, n })).sort((a, b) => a.c.localeCompare(b.c, 'ar')); })();
  const branchCount = cfg.branches.split('\n').filter((l) => l.trim()).length;
  const toProducts = () => setTimeout(() => prodRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
  const availBadge = (it: ProductItem) => {
    if (!cfg.on('showAvail') || stockCfg.mode === 'none' || typeof it.stock !== 'number') return null;
    if (stockCfg.mode === 'count') return <span className="sf-av">المتوفر: {Math.round(it.stock * 1000) / 1000}</span>;
    const lv = stockLevelOf(it.stock, stockCfg.redMax, stockCfg.yellowMax);
    return <span className="sf-av"><i style={{ background: { gray: '#94a3b8', red: '#ef4444', yellow: '#f59e0b', green: '#22c55e' }[lv] }} />{STOCK_BADGE[lv].label}</span>;
  };
  const priceLbl = priceLevel === 'retail' ? 'سعر المفرد' : CHECKER_LEVEL_LABELS[priceLevel];
  const sortItems = (a: ProductItem[]) => {
    if (sortBy === 'name') return [...a].sort((x, y) => x.name.localeCompare(y.name, 'ar'));
    if (sortBy === 'low') return [...a].sort((x, y) => (priceOf(x) ?? 1e15) - (priceOf(y) ?? 1e15));
    if (sortBy === 'high') return [...a].sort((x, y) => (priceOf(y) ?? -1) - (priceOf(x) ?? -1));
    return [...a].reverse(); // الأحدث: آخر ما أُضيف في القائمة
  };
  const tileOf = (item: ProductItem, idx: number) => (
    <Tile key={`${item.id}_${idx}`} item={item} lan={false} idx={idx} price={priceText(item)} priceLbl={priceLbl} badge={availBadge(item)} onOpen={() => openProduct(item)} onAdd={priceOf(item) !== null ? () => { addToCart(item); playBeep(); } : undefined} onZoom={(s2, a) => setZoomImg({ src: s2, approx: a })} />
  );
  const colsNow = wide ? colsD : colsM;
  const searchBox = (
    <div className="relative flex-1 min-w-0">
      <input
        type="text"
        placeholder={IS_LAN ? 'اكتب هنا...' : 'ابحث عن مادة...'}
        value={searchTerm}
        onChange={(e) => handleInputChange(e.target.value)}
        className="w-full bg-[#060b13] border border-emerald-500/40 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-400 font-medium"
        style={{ fontFamily: "'Segoe UI', Tahoma, Arial, sans-serif" }}
      />
      {searchTerm ? (
        <button onClick={() => { setSearchTerm(''); setScannedProduct(null); setNotFound(false); }} className="absolute left-3 top-2.5 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
      ) : (
        <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
      )}
    </div>
  );
  const contactHref = safeContactUrl(site.contact);
  const menuItems: { key: string; label: string; icon: React.ReactNode; show: boolean; run: () => void }[] = [
    { key: 'contact', label: 'اتصل بنا', icon: <Phone className="w-4 h-4" />, show: !!contactHref, run: () => { window.open(contactHref, '_blank', 'noopener,noreferrer'); setMenuOpen(false); } },
    { key: 'about', label: 'نبذة عنا', icon: <Info className="w-4 h-4" />, show: !!site.about.trim(), run: () => { setInfoKey('about'); setMenuOpen(false); } },
    { key: 'location', label: 'موقعنا', icon: <MapPin className="w-4 h-4" />, show: !!site.location.trim(), run: () => { setInfoKey('location'); setMenuOpen(false); } },
    { key: 'services', label: 'خدماتنا', icon: <Store className="w-4 h-4" />, show: !!site.services.trim(), run: () => { setInfoKey('services'); setMenuOpen(false); } },
  ];

  return (
    <div className={IS_LAN ? 'min-h-screen bg-[#060b13] text-white p-4 font-sans flex flex-col items-center selection:bg-emerald-500 relative' : `sf ${cfg.on('anim') ? 'sf-anim' : ''} relative`} dir="rtl">
      {!IS_LAN && <style>{themeCss}</style>}
      {!IS_LAN && bgImg && <div aria-hidden="true" className="fixed inset-0 z-0 pointer-events-none" style={{ backgroundImage: `url("${bgImg}")`, backgroundSize: 'cover', backgroundPosition: 'center', filter: bgBlur ? `blur(${bgBlur}px)` : undefined, transform: bgBlur ? 'scale(1.08)' : undefined }}><div className="absolute inset-0" style={{ background: `rgba(0,0,0,${bgDim})` }} /></div>}
      {!IS_LAN && <SfBar cfg={cfg} storeName={storeName} cartCount={cartCount} camActive={scannerActive} view={view} pageMode={pageMode}
        onCart={() => setCartOpen(true)} onCam={() => { if (scannerActive) void stopCamera(); else { setView('home'); void startCamera(); } }}
        onSearch={() => { setView('home'); setTimeout(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); heroInput.current?.focus(); }, 50); }}
        onView={(v) => { if (v === 'contact' && scannerActive) void stopCamera(); setView(v); window.scrollTo({ top: 0 }); }} onBack={goBack} />}
      <div className={IS_LAN ? 'w-full max-w-md space-y-4' : 'sf-wrap sf-page relative z-10'} key={IS_LAN ? 'l' : view}>
        
        {/* الترويسة العصرية */}
        {IS_LAN && <div className="flex items-center justify-between pt-2 pb-1">
          <div>
            <h1 className="text-xl font-black text-slate-100 tracking-tight">{storeName}</h1>
            <p className="text-xs text-emerald-400 font-medium">فحص أسعار المواد بالباركود</p>
          </div>
          <div className="px-3 py-1 rounded-full bg-emerald-950/70 border border-emerald-500/30 text-emerald-400 text-xs font-bold">
            محلي ({products.length} مادة)
          </div>
        </div>}

        {!IS_LAN && view === 'contact' && !pageMode && <><SfContact cfg={cfg} storeName={storeName} about={site.about} services={site.services} location={site.location} contactHref={contactHref} />{cfg.on('showFooter') && <SfFoot cfg={cfg} storeName={storeName} />}</>}
        {!IS_LAN && view === 'home' && !pageMode && !scannerActive && cfg.on('showHero') && (
          <SfHero cfg={cfg} storeName={storeName} term={searchTerm} onTerm={handleInputChange} onGo={toProducts} inputRef={heroInput}
            popular={catList.slice().sort((a, b) => b.n - a.n)} activeCat={cat} onPick={(c) => { setCat(c); setGridLimit(40); toProducts(); }}
            stats={[{ v: products.length, l: 'منتج' }, ...(catList.length ? [{ v: catList.length, l: 'فئة' }] : []), ...(branchCount ? [{ v: branchCount, l: 'فرع' }] : [])].filter((x) => x.v > 0)} />)}
        {!IS_LAN && view === 'home' && !pageMode && !(!scannerActive && cfg.on('showHero') && cfg.on('showSearch')) && (
          <div className="sf-search alt">{searchBox}</div>)}
        {/* الكاميرا */}
        <div className={`bg-[#0b1424] border border-slate-800 rounded-2xl p-4 shadow-lg ${!IS_LAN && (!scannerActive || pageMode || view !== 'home') ? 'hidden' : ''} ${!IS_LAN ? 'max-w-md w-full mx-auto' : ''}`}>
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-bold text-slate-200">كاميرا فحص الباركود</span>
            <button
              onClick={scannerActive ? stopCamera : startCamera}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm ${
                scannerActive ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{scannerActive ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}</span>
            </button>
          </div>

          <div id="barcode-reader" onClick={IS_LAN ? lockFocus : undefined} className={`${scannerActive ? 'block' : 'hidden'} w-full rounded-xl overflow-hidden border border-slate-700 bg-black mb-1`}></div>
          {IS_LAN && scannerActive && (
            <div className="flex items-center gap-2 mb-1" data-testid="lan-scan-controls">
              <button type="button" onClick={toggleBtnMode} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${btnMode ? 'bg-amber-600/90 border-amber-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-300'}`}>القراءة بالزر: {btnMode ? 'مفعّلة' : 'متوقفة'}</button>
              {btnMode && <button type="button" onClick={armRead} className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-bold ${armed ? 'bg-emerald-500 text-white animate-pulse' : 'bg-emerald-700 hover:bg-emerald-600 text-white'}`}>{armed ? 'جاري القراءة...' : 'اضغط للقراءة'}</button>}
              <button type="button" onClick={lockFocus} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 border border-slate-700 text-slate-300">إعادة التركيز</button>
            </div>
          )}

          {!scannerActive && (
            <div 
              onClick={startCamera}
              className="w-full h-44 rounded-xl border border-slate-800/80 bg-[#070d18] flex items-center justify-center text-slate-500 text-xs cursor-pointer hover:border-slate-700 transition"
            >
              اضغط تشغيل الكاميرا لمسح الباركود بهاتفك
            </div>
          )}
          {IS_LAN && (
            <div className="mt-3 space-y-2" data-testid="lan-photo">
              <div id="barcode-file-tmp" className="hidden" />
              {!window.isSecureContext && (
                <p className="text-[11px] text-slate-400 leading-relaxed">عند الضغط على تشغيل الكاميرا قد يعرض المتصفح تنبيهاً لأن الشهادة محلية (شبكة المحل): اختر «خيارات متقدمة» ثم «متابعة»، ويحدث ذلك مرة واحدة فقط.</p>
              )}
              {camHelp && <p className="text-[11px] text-amber-400">تعذّر تشغيل الكاميرا. تأكد من السماح بالكاميرا للمتصفح، أو اكتب رقم الباركود في خانة البحث.</p>}
            </div>
          )}
        </div>

        {/* مربع البحث والنتائج */}
        <div className={IS_LAN ? 'bg-[#0b1424] border border-slate-800 rounded-2xl p-4 shadow-lg space-y-3' : `space-y-3 ${view !== 'home' ? 'hidden' : ''}`}>
          {IS_LAN && (<>
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-slate-300">البحث بالاسم أو كتابة الباركود</div>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold hover:bg-emerald-600/30"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>السلة</span>
              {cartCount > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center">{cartCount}</span>}
            </button>
          </div>
          
          <div className="flex">{searchBox}</div>
          </>)}

          {/* بطاقة النتيجة الكبيرة عند مطابقة الباركود */}
          {scannedProduct && (
            <div className="bg-[#06241b] border border-emerald-500/60 rounded-2xl p-6 text-center shadow-xl animate-in fade-in zoom-in-95 duration-150" data-testid="scanned-card">
              {IS_LAN && backY !== null && <button type="button" data-testid="scan-back" onClick={() => { const y = backY; setBackY(null); setScannedProduct(null); setTimeout(() => window.scrollTo({ top: y }), 30); }} className="mb-3 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-100 text-xs font-bold">← رجوع إلى مكاني</button>}
              {IS_LAN ? (() => {
                const d = scannedProduct.img ? `/img/${encodeURIComponent(scannedProduct.id)}.jpg` : null;
                return d ? <img src={d} alt="" className="w-full max-h-72 object-contain rounded-xl mb-3 bg-black/20" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} /> : <CheckCircle className="w-12 h-12 text-emerald-400 mx-auto mb-2" />;
              })() : <BigImage key={scannedProduct.id} item={scannedProduct} onZoom={(s2, a) => setZoomImg({ src: s2, approx: a })} />}
              <div className="text-xs text-slate-400 mb-1">اسم المادة</div>
              <h2 className="text-xl font-bold text-white mb-4">{scannedProduct.name}</h2>
              <div className="text-xs text-slate-400 mb-1">
                {priceLevel === 'retail' ? 'السعر المعتمد' : `السعر المعتمد (${CHECKER_LEVEL_LABELS[priceLevel]})`}
              </div>
              <div className="text-3xl font-black text-amber-400">
                {priceOf(scannedProduct) === null ? <span className="text-xl">السعر غير متاح</span> : <>{priceOf(scannedProduct)!.toLocaleString()} <span className="text-sm font-normal text-slate-300">دينار</span></>}
              </div>
              {unitPrices(scannedProduct).length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-1.5 text-center" data-testid="unit-prices">
                  {unitPrices(scannedProduct).map((u) => (
                    <div key={u.label} className="rounded-lg bg-black/30 border border-emerald-500/30 px-1 py-1.5">
                      <div className="text-[10px] text-slate-400">{u.label}</div>
                      <div className="text-sm font-black text-amber-300">{Math.round(u.value).toLocaleString()}</div>
                    </div>
                  ))}
                </div>
              )}
              {scannedProduct.offers && scannedProduct.offers.length > 0 && (
                <div className="mt-3 space-y-1.5" data-testid="checker-offers">
                  {scannedProduct.offerPrice !== undefined && priceLevel === 'retail' && (
                    <div className="text-sm font-black text-fuchsia-300">بعد الخصم: {scannedProduct.offerPrice.toLocaleString()} <span className="text-xs font-normal">دينار</span></div>
                  )}
                  {scannedProduct.offers.map((o, i) => <div key={i} className="text-xs font-bold text-fuchsia-200 bg-fuchsia-900/40 border border-fuchsia-500/40 rounded-lg px-2.5 py-1.5">🏷️ {o}</div>)}
                </div>
              )}
              {renderStock(scannedProduct, true) && <div className="mt-4">{renderStock(scannedProduct, true)}</div>}
              {priceOf(scannedProduct) !== null && (
                <button
                  type="button"
                  onClick={() => addToCart(scannedProduct)}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold"
                >
                  <Plus className="w-4 h-4" /> أضف للسلة
                </button>
              )}
            </div>
          )}

          {/* القائمة المنسدلة عند البحث بالاسم */}
          {!IS_LAN && loading && products.length === 0 && !pageMode && <SfSkeleton cols={colsNow} n={colsNow * 2} />}
          {!IS_LAN && gridOn && !pageMode && (() => {
            const searching = !!searchTerm.trim() && !scannedProduct;
            const camMode = scannerActive;
            const showChips = (catsOn && cfg.on('showCats') || camMode) && catList.length > 0;
            const base = searching ? filteredProducts : cat && catList.some((x) => x.c === cat) ? products.filter((x) => (x.category || '').trim() === cat) : (camMode ? [] : products);
            const src = sortItems(base);
            const fresh = !searching && !cat && !camMode && cfg.on('showNew') && products.length >= 2 ? products.slice(-8).reverse() : [];
            return (
              <div data-testid="product-grid">
                {fresh.length > 0 && (<>
                  <div className="sf-sh"><div><div className="sf-sq"><Sparkles size={22} /></div><div><h2>{cfg.t.newTitle}</h2><small>{cfg.t.newSub}</small></div></div><button type="button" onClick={toProducts}>{cfg.t.viewAll} ←</button></div>
                  <div className="sf-car">{fresh.map((it, i) => tileOf(it, i))}</div>
                </>)}
                {showChips && (
                  <div data-testid="checker-cats" className="sf-chips">
                    <button type="button" data-testid="checker-cat" className={`sf-chip ${!cat ? 'a' : ''}`} onClick={() => { setCat(''); setGridLimit(40); }}><LayoutGrid size={17} />{cfg.t.allLbl}<i>{products.length}</i></button>
                    {catList.map((x) => <button key={x.c} type="button" data-testid="checker-cat" className={`sf-chip ${cat === x.c ? 'a' : ''}`} onClick={() => { setCat(cat === x.c ? '' : x.c); setGridLimit(40); }}>{x.c}<i>{x.n}</i></button>)}
                  </div>)}
                <div className="sf-sh" ref={prodRef} style={{ scrollMarginTop: 80 }}>
                  <div><div className="sf-sq"><LayoutGrid size={22} /></div><div><h2>{cfg.t.productsTitle}</h2><small>{src.length.toLocaleString('en-US')} منتج</small></div></div>
                  {cfg.on('showSort') && <label className="sf-sort"><select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}><option value="new">{cfg.t.sortNew}</option><option value="name">{cfg.t.sortName}</option><option value="low">{cfg.t.sortLow}</option><option value="high">{cfg.t.sortHigh}</option></select><ChevronDown size={15} /></label>}
                </div>
                {camMode && catList.length > 0 && !cat && !searching && <div className="sf-note">اختر تصنيفاً حتى تظهر المواد، أو ابحث باسم المادة</div>}
                {camMode && !catList.length && !searching && <div className="sf-note">أغلق الكاميرا لعرض المواد، أو ابحث باسم المادة</div>}
                <div className="sf-grid" style={{ gridTemplateColumns: `repeat(${colsNow}, minmax(0, 1fr))` }}>{src.slice(0, gridLimit).map((item, idx) => tileOf(item, idx))}</div>
                <SfMore remaining={src.length - gridLimit} total={src.length} onMore={() => setGridLimit((g) => g + 40)} />
                {!src.length && !camMode && <div className="sf-note">لا توجد مواد</div>}
              </div>
            );
          })()}
          {IS_LAN && gridOn && !pageMode && (() => {
            const searching = !!searchTerm.trim() && !scannedProduct;
            const camMode = !IS_LAN && scannerActive; // الكاميرا مفتوحة: لا تظهر المواد إلا بعد اختيار تصنيف
            const useCats = catsOn || camMode;
            const cats = useCats ? Array.from(new Set(products.map((x) => (x.category || '').trim()).filter((c) => c && c !== 'عام'))).sort((a, b) => a.localeCompare(b, 'ar')) : [];
            const src = searching ? filteredProducts : cat && useCats && cats.includes(cat) ? products.filter((x) => (x.category || '').trim() === cat) : (camMode ? [] : products); // التصنيف اختياري: بلا اختيار تظهر كل المواد
            return (
              <div data-testid="product-grid" className="space-y-2">
                {useCats && cats.length > 0 && (
                  <div data-testid="checker-cats" className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
                    {cats.map((c) => (
                      <button key={c} type="button" data-testid="checker-cat" onClick={() => { setCat(cat === c ? '' : c); setGridLimit(40); }}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border transition ${cat === c ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-slate-800/80 text-slate-200 border-slate-700'}`}>{c}</button>
                    ))}
                  </div>
                )}
                {camMode && cats.length > 0 && !cat && !searching && <div className="text-center text-xs text-slate-400 p-6">اختر تصنيفاً حتى تظهر المواد، أو ابحث باسم المادة</div>}
                {camMode && !cats.length && !searching && <div className="text-center text-xs text-slate-400 p-6">أغلق الكاميرا لعرض المواد، أو ابحث باسم المادة</div>}
                <div className={IS_LAN ? "grid grid-cols-4 gap-1.5" : "grid gap-3"} style={IS_LAN ? undefined : { gridTemplateColumns: `repeat(${wide ? colsD : colsM}, minmax(0, 1fr))` }}>
                  {src.slice(0, gridLimit).map((item, idx) => (
                    <Tile key={`${item.id}_${idx}`} item={item} lan={IS_LAN} price={priceText(item)} onOpen={() => openProduct(item)} onAdd={priceOf(item) !== null ? () => { addToCart(item); playBeep(); } : undefined} onZoom={(s2, a) => setZoomImg({ src: s2, approx: a })} />
                  ))}
                </div>
                {src.length > gridLimit && <button type="button" onClick={() => setGridLimit(gridLimit + 40)} className="w-full py-2 text-xs font-bold rounded-xl bg-slate-800 text-slate-200">عرض المزيد ({src.length - gridLimit})</button>}
                {!src.length && !camMode && <div className="text-center text-xs text-slate-500 p-6">لا توجد مواد</div>}
              </div>
            );
          })()}

          {!scannedProduct && !(gridOn && !IS_LAN) && !(IS_LAN && gridOn) && filteredProducts.length > 0 && (
            <div className="divide-y divide-slate-800/80 max-h-72 overflow-y-auto rounded-xl border border-slate-800/60 bg-[#070d18]">
              {filteredProducts.map((item, idx) => (
                <div 
                  key={`${item.id}_${item.barcode}_${idx}`} 
                  onClick={() => {
                    setScannedProduct(item);
                    playBeep();
                  }}
                  className="p-3 flex items-center justify-between hover:bg-slate-800/50 cursor-pointer transition"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-100">{item.name}</div>
                    {item.barcode && (
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">#{item.barcode}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex flex-col items-end gap-1">
                      <div className="text-sm font-black text-emerald-400 whitespace-nowrap">
                        {priceText(item)}
                      </div>
                      {item.offerTag && <span className="text-[10px] font-black text-fuchsia-200 bg-fuchsia-900/50 border border-fuchsia-500/40 rounded-full px-2 py-0.5 whitespace-nowrap">🏷️ {item.offerTag}</span>}
                      {renderStock(item)}
                    </div>
                    {priceOf(item) !== null && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); addToCart(item); playBeep(); }}
                        className="shrink-0 flex items-center gap-1 px-2.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                        title="إضافة للسلة"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>أضف للقائمة</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {notFound && (
            <div className="bg-rose-950/40 border border-rose-500/30 rounded-xl p-3.5 text-center text-xs text-rose-300">
              عذراً، هذه المادة غير مسجلة في هذا المتجر.
            </div>
          )}

          {IS_LAN && loading && products.length === 0 && (
            <div className="flex items-center justify-center gap-2 text-xs text-slate-500 py-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              <span>جاري تحميل بيانات المواد...</span>
            </div>
          )}
        </div>

      </div>

      {zoomImg && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-4" onClick={() => setZoomImg(null)}>
          <div className="relative max-w-full max-h-full"><img src={zoomImg.src} alt="" className="max-w-full max-h-[85vh] rounded-xl" />{zoomImg.approx && <span className="absolute bottom-2 inset-x-0 text-center text-[11px] text-white/80"><span className="bg-black/35 rounded-full px-3 py-1">صورة تقريبية</span></span>}</div>
        </div>
      )}

      {cartMsg && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-emerald-700 text-white text-xs font-bold shadow-xl">{cartMsg}</div>
      )}

      {menuOpen && !IS_LAN && (
        <div className="fixed inset-0 z-50 bg-black/60" dir="rtl" onClick={() => setMenuOpen(false)}>
          <div className="absolute right-0 top-0 bottom-0 w-72 max-w-[80%] bg-[#0b1424] border-l border-slate-700 p-4 space-y-2 shadow-2xl" onClick={e => e.stopPropagation()} data-testid="site-menu">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <span className="text-sm font-black text-white">{storeName}</span>
              <button type="button" onClick={() => setMenuOpen(false)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            {menuItems.filter(m => m.show).map(m => (
              <button key={m.key} type="button" onClick={m.run} className="w-full flex items-center gap-3 px-3 py-3 rounded-xl bg-slate-800/70 hover:bg-slate-700 text-slate-100 text-sm font-bold">{m.icon}<span>{m.label}</span></button>
            ))}
            {menuItems.every(m => !m.show) && <div className="text-xs text-slate-500 p-3">لا توجد معلومات بعد.</div>}
          </div>
        </div>
      )}
      {infoKey && !IS_LAN && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" dir="rtl" onClick={() => setInfoKey('')}>
          <div className="bg-[#0b1424] border border-slate-700 rounded-2xl w-full max-w-md max-h-[85vh] overflow-y-auto p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-base font-black text-white">{infoKey === 'about' ? 'نبذة عنا' : infoKey === 'location' ? 'موقعنا' : 'خدماتنا'}</span>
              <button type="button" onClick={() => setInfoKey('')} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">{site[infoKey]}</p>
            {infoKey === 'location' && /^https?:\/\/[^\s"'<>]+$/i.test(site.location.trim()) && (
              <a href={site.location.trim()} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold"><MapPin className="w-4 h-4" /> فتح الموقع على الخريطة</a>
            )}
          </div>
        </div>
      )}
      {cartOpen && (
        <div className={IS_LAN ? 'fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4' : 'sf-bk'} dir="rtl" onClick={() => setCartOpen(false)}>
          <div className={IS_LAN ? 'bg-[#0b1424] border border-slate-700 rounded-t-2xl sm:rounded-2xl w-full max-w-md max-h-[90vh] flex flex-col' : 'sf-sheet'} onClick={e => e.stopPropagation()}>
            {!IS_LAN ? <div className="sf-hd"><h3>{cfg.t.cartTitle}{cartCount > 0 ? ` (${cartCount})` : ''}</h3><SfClose onClick={() => setCartOpen(false)} /></div> : <div className="flex items-center justify-between p-4 border-b border-slate-800">
              <span className="text-sm font-bold text-white flex items-center gap-2"><ShoppingCart className="w-4 h-4 text-emerald-400" /> سلتي ({cartCount})</span>
              <button type="button" onClick={() => setCartOpen(false)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-800">
              {cart.length === 0 && (IS_LAN ? <div className="p-8 text-center text-xs text-slate-500">السلة فارغة. اضغط «أضف للقائمة» بجانب أي مادة.</div> : <SfEmptyCart cfg={cfg} onBrowse={() => { setCartOpen(false); setView('home'); toProducts(); }} />)}
              {cart.map(l => (
                <div key={l.key} className="p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-100 truncate">{l.name}</div>
                    <div className="text-[11px] text-slate-500">{l.price.toLocaleString()} × {l.qty}{unitName(l) ? ` ${unitName(l)}` : ''} = <span className="text-emerald-400 font-bold">{(l.price * l.qty).toLocaleString()}</span></div>
                    {(l.perDozen || l.perCarton) && (
                      <div className="flex gap-1 mt-1">
                        {([['piece', 'قطعة'], ...(l.perDozen ? [['dozen', l.dozenLabel || 'درزن']] : []), ...(l.perCarton ? [['carton', 'كرتون']] : [])] as [string, string][]).map(([u, ul]) => (
                          <button key={u} type="button" onClick={() => setLineUnit(l.key, u as 'piece' | 'dozen' | 'carton')}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${(l.unit || 'piece') === u ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-slate-800 text-slate-300 border-slate-700'}`}>{ul}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button type="button" onClick={() => setLineQty(l.key, l.qty - 1)} className="w-7 h-7 rounded-lg bg-slate-800 text-white flex items-center justify-center"><Minus className="w-3.5 h-3.5" /></button>
                    <span className="w-7 text-center text-sm font-mono font-bold text-white">{l.qty}</span>
                    <button type="button" onClick={() => setLineQty(l.key, l.qty + 1)} className="w-7 h-7 rounded-lg bg-slate-800 text-white flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => setLineQty(l.key, 0)} className="w-7 h-7 rounded-lg bg-rose-950 text-rose-300 flex items-center justify-center"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
            {cart.length > 0 && (
              <div className="p-4 border-t border-slate-800 space-y-2.5">
                <input
                  value={cartNote}
                  onChange={e => setCartNote(e.target.value)}
                  placeholder="اسمك أو ملاحظة (اختياري)"
                  className="w-full bg-[#060b13] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
                <div className="flex items-center justify-between text-sm font-bold text-white"><span>المجموع</span><span className="text-amber-400 font-black">{cartTotal.toLocaleString()} دينار</span></div>
                {plusStore && (
                  <div className="space-y-2 rounded-xl border border-indigo-700/60 p-3 bg-indigo-950/30" data-testid="rsv-form">
                    <div className="text-xs font-bold text-indigo-200">إرسال طلب للمتجر</div>
                    <div className="flex gap-2"><input data-testid="rsv-code" value={rsvCode} onChange={e => setRsvCode(e.target.value)} placeholder="رمزك الخاص (إن وُجد)" className="flex-1 bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" /><button type="button" data-testid="rsv-code-ok" onClick={applyCode} className="px-3 rounded-lg bg-indigo-600 text-white text-xs font-bold">تأكيد</button></div>
                    <input data-testid="rsv-name" value={rsvName} onChange={e => setRsvName(e.target.value)} placeholder="الاسم" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
                    <input data-testid="rsv-phone" value={rsvPhone} onChange={e => setRsvPhone(e.target.value)} placeholder="رقم الهاتف" inputMode="tel" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
                    <input value={rsvAddr} onChange={e => setRsvAddr(e.target.value)} placeholder="العنوان (مطلوب)" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
                    {rsvInfo && <div className={`text-[11px] font-bold ${rsvInfo.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{rsvInfo.text}</div>}
                    <button type="button" data-testid="rsv-send" disabled={rsvBusy} onClick={sendReservation} className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold disabled:opacity-50">{rsvBusy ? 'جارٍ الإرسال...' : '📥 إرسال الطلب'}</button>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={shareCart} className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"><Share2 className="w-4 h-4" /> مشاركة الطلب</button>
                  <button type="button" onClick={copyCart} className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5"><Copy className="w-4 h-4" /> نسخ</button>
                </div>
                <button type="button" onClick={() => { if (window.confirm('تفريغ السلة؟')) setCart([]); }} className="w-full text-[11px] text-slate-500 hover:text-rose-400">تفريغ السلة</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

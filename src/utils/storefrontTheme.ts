/** تصميم موقع الزبائن: كل شيء هنا قابل للتخصيص من إعدادات صاحب المحل (يُخزَّن كله داخل checkerTheme) */

export const SF_COLORS: [string, string, string][] = [
  ['bg', 'لون الخلفية', '#f4f7ff'],
  ['bar', 'لون الشريط العلوي', '#ffffff'],
  ['card', 'لون البطاقات', '#ffffff'],
  ['text', 'لون النصوص', '#0f172a'],
  ['price', 'لون الأسعار والعناوين', '#1b2aa8'],
  ['btn', 'لون الأزرار', '#1b2aa8'],
  ['btnText', 'لون كتابة الأزرار', '#ffffff'],
  ['accent', 'اللون المميز (الذهبي)', '#f5a524'],
  ['hero1', 'بطاقة الترحيب: اللون الأول', '#1b2aa8'],
  ['hero2', 'بطاقة الترحيب: اللون الثاني', '#3556d6'],
];

export const SF_FONTS: Record<string, { label: string; css: string; gf?: string }> = {
  system: { label: 'خط الجهاز (الأسرع)', css: "'Segoe UI', Tahoma, Arial, sans-serif" },
  cairo: { label: 'القاهرة', css: "'Cairo', 'Segoe UI', Tahoma, sans-serif", gf: 'Cairo:wght@400;600;800' },
  tajawal: { label: 'تجوال', css: "'Tajawal', 'Segoe UI', Tahoma, sans-serif", gf: 'Tajawal:wght@400;500;700;800' },
  almarai: { label: 'المراعي', css: "'Almarai', 'Segoe UI', Tahoma, sans-serif", gf: 'Almarai:wght@400;700;800' },
  plex: { label: 'آي بي إم بلكس', css: "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif", gf: 'IBM+Plex+Sans+Arabic:wght@400;500;700' },
  kufi: { label: 'نوتو كوفي', css: "'Noto Kufi Arabic', 'Segoe UI', Tahoma, sans-serif", gf: 'Noto+Kufi+Arabic:wght@400;600;800' },
  readex: { label: 'ريدكس', css: "'Readex Pro', 'Segoe UI', Tahoma, sans-serif", gf: 'Readex+Pro:wght@400;500;700' },
};

export const SF_RADII: Record<string, [string, number]> = { sm: ['صغيرة', 8], md: ['متوسطة', 14], lg: ['كبيرة', 20], xl: ['كبيرة جداً', 28] };

/** [المفتاح، الاسم في الإعدادات، الافتراضي، الحقل متعدد الأسطر؟] */
export const SF_TEXTS: [string, string, string, boolean?][] = [
  ['tagline', 'سطر تحت اسم المحل (الشريط العلوي)', ''],
  ['heroBadge', 'شارة بطاقة الترحيب (اتركها فارغة لإخفائها)', ''],
  ['heroTitle', 'عنوان بطاقة الترحيب (فارغ = اسم المحل)', ''],
  ['heroTitle2', 'السطر الملوّن تحت العنوان (اختياري)', ''],
  ['heroSub', 'وصف بطاقة الترحيب', 'تصفّح المواد وأسعارها بسهولة، وأضف ما تريد للسلة.', true],
  ['searchPh', 'نص خانة البحث', 'ابحث عن مادة أو تصنيف...'],
  ['searchBtn', 'نص زر البحث', 'بحث'],
  ['popularLbl', 'عنوان أزرار التصنيفات السريعة', 'التصنيفات:'],
  ['newTitle', 'عنوان شريط المواد الجديدة', 'وصلت حديثاً'],
  ['newSub', 'وصف شريط المواد الجديدة', 'أحدث المواد في المتجر'],
  ['viewAll', 'نص «عرض الكل»', 'عرض الكل'],
  ['allLbl', 'نص زر «الكل» في التصنيفات', 'الكل'],
  ['productsTitle', 'عنوان قسم المواد', 'المنتجات'],
  ['sortNew', 'ترتيب: الأحدث', 'الأحدث أولاً'],
  ['sortName', 'ترتيب: بالاسم', 'حسب الاسم'],
  ['sortLow', 'ترتيب: الأقل سعراً', 'الأقل سعراً'],
  ['sortHigh', 'ترتيب: الأعلى سعراً', 'الأعلى سعراً'],
  ['addLbl', 'نص زر الإضافة للسلة', 'أضف للسلة'],
  ['cartTitle', 'عنوان السلة', 'سلة التسوق'],
  ['cartEmpty', 'رسالة السلة الفارغة', 'سلتك فارغة'],
  ['cartEmptySub', 'وصف السلة الفارغة', 'تصفّح المنتجات وأضف اللي يعجبك'],
  ['browseLbl', 'زر «تصفح المنتجات» في السلة الفارغة', 'تصفح المنتجات'],
  ['contactTitle', 'عنوان صفحة التواصل', 'تواصل معنا'],
  ['contactSub', 'وصف صفحة التواصل', 'نحن هنا لمساعدتك. لا تتردد في التواصل معنا لأي استفسار أو طلب.', true],
  ['callLbl', 'نص زر الاتصال', 'اتصل بنا'],
  ['waLbl', 'نص زر الواتساب', 'راسلنا واتساب'],
  ['branchesTitle', 'عنوان الفروع', 'فروعنا'],
  ['branchesSub', 'وصف الفروع', 'اتصل، راسل على واتساب، أو انسخ الرقم'],
  ['followTitle', 'عنوان حسابات التواصل', 'تابعنا'],
  ['aboutTitle', 'عنوان «نبذة عنا»', 'نبذة عنا'],
  ['servicesTitle', 'عنوان «خدماتنا»', 'خدماتنا'],
  ['locationTitle', 'عنوان «موقعنا»', 'موقعنا'],
  ['footerText', 'نص أسفل الصفحة (فارغ = حقوق اسم المحل)', ''],
];

export const SF_TOGGLES: [string, string, boolean][] = [
  ['showHero', 'بطاقة الترحيب الكبيرة', true],
  ['showSearch', 'خانة البحث في بطاقة الترحيب', true],
  ['showPopular', 'أزرار التصنيفات السريعة في بطاقة الترحيب', true],
  ['showStats', 'أرقام (عدد المواد والتصنيفات والفروع)', true],
  ['showNew', 'شريط «وصلت حديثاً»', true],
  ['showCats', 'أزرار التصنيفات مع العدد (تحتاج «إظهار التصنيفات» أعلاه)', true],
  ['showSort', 'قائمة الترتيب', true],
  ['showAvail', 'شارة التوفر على الصورة (تحتاج إظهار الكميات في الإعدادات)', true],
  ['approxImg', 'الصور التقريبية للمواد التي ليس لها صورة (تأتي من الإنترنت)', true],
  ['showAddBtn', 'زر «أضف للسلة» على كل مادة', true],
  ['showCam', 'زر الكاميرا في الشريط العلوي', true],
  ['showCartBtn', 'زر السلة في الشريط العلوي', true],
  ['showSearchBtn', 'زر البحث في الشريط العلوي', true],
  ['showSwitch', 'زر التبديل بين الرئيسية وتواصل معنا', true],
  ['showLogo', 'شعار المحل في الشريط العلوي', true],
  ['showFooter', 'تذييل الصفحة', true],
  ['anim', 'الحركات والانتقالات', true],
];

export const SF_COLOR_KEYS = SF_COLORS.map(c => c[0]).concat(['font', 'radius', 'bgImage', 'bgBlur', 'bgDim', 'cardOpacity']);

const okHex = (h: any, d: string) => (typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h) ? h : d);
const okUrl = (u: any) => (typeof u === 'string' && /^https:\/\/[^\s"'<>()]+$/i.test(u.trim()) ? u.trim() : '');

export interface SfConfig {
  c: Record<string, string>;
  t: Record<string, string>;
  on: (k: string) => boolean;
  font: string;
  gf: string;
  radius: number;
  logo: string;
  branches: string;
  social: string;
}

export function sfResolve(T: any): SfConfig {
  const th = T && typeof T === 'object' ? T : {};
  const c: Record<string, string> = {};
  for (const [k, , d] of SF_COLORS) c[k] = okHex(th[k], d);
  const t: Record<string, string> = {};
  for (const [k, , d] of SF_TEXTS) t[k] = typeof th['t_' + k] === 'string' ? String(th['t_' + k]).slice(0, 400) : d;
  const def: Record<string, boolean> = {};
  for (const [k, , d] of SF_TOGGLES) def[k] = d;
  const f = SF_FONTS[th.font] ? th.font : 'system';
  return {
    c, t,
    on: (k) => (typeof th['o_' + k] === 'boolean' ? th['o_' + k] : def[k] !== false),
    font: SF_FONTS[f].css,
    gf: SF_FONTS[f].gf || '',
    radius: SF_RADII[th.radius] ? SF_RADII[th.radius][1] : 20,
    logo: okUrl(th.logo),
    branches: typeof th.branches === 'string' ? th.branches.slice(0, 4000) : '',
    social: typeof th.social === 'string' ? th.social.slice(0, 2000) : '',
  };
}

export interface SfBranch { name: string; main: boolean; address: string; phones: string[]; map: string }
export interface SfSocial { kind: string; label: string; url: string }

const safeHttps = (u: string) => (/^https?:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim() : '');
export const phoneDigits = (p: string) => p.replace(/[^\d+]/g, '');
export const waLink = (p: string) => { const d = p.replace(/\D/g, ''); if (d.length < 7) return ''; const n = d.startsWith('964') ? d : d.startsWith('0') ? '964' + d.slice(1) : d; return `https://wa.me/${n}`; };

/** كل سطر: [*]اسم الفرع | العنوان | رقم1، رقم2 | رابط الخريطة  (النجمة = المقر الرئيسي) */
export function parseBranches(s: string): SfBranch[] {
  return s.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 12).map(l => {
    const p = l.split('|').map(x => x.trim());
    const main = p[0].startsWith('*');
    return { name: p[0].replace(/^\*\s*/, ''), main, address: p[1] || '', phones: (p[2] || '').split(/[،,]/).map(x => x.trim()).filter(x => /\d{5,}/.test(x)).slice(0, 6), map: safeHttps(p[3] || '') };
  }).filter(b => b.name);
}

/** كل سطر: النوع | الاسم الظاهر | الرابط  (facebook, instagram, telegram, youtube, tiktok, whatsapp, website) */
export function parseSocial(s: string): SfSocial[] {
  return s.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 10).map(l => {
    const p = l.split('|').map(x => x.trim());
    return { kind: (p[0] || 'website').toLowerCase(), label: p[1] || '', url: safeHttps(p[2] || '') };
  }).filter(x => x.url);
}

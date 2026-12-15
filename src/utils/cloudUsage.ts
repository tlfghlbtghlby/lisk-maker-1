/** عدّادات استهلاك السحابة لهذا الجهاز اليوم (تقريبية): البيانات المنزّلة وعدد الطلبات. تُصفَّر كل يوم. */
const KEY = 'mufakir_cloud_usage_v1';
interface Day { d: string; bytes: number; req: number }
const today = () => new Date().toISOString().slice(0, 10);
const load = (): Day => { try { const r = JSON.parse(localStorage.getItem(KEY) || 'null'); if (r && r.d === today()) return { d: r.d, bytes: Number(r.bytes) || 0, req: Number(r.req) || 0 }; } catch { /* ignore */ } return { d: today(), bytes: 0, req: 0 }; };
let cur: Day = load();
const ls = new Set<() => void>();
let t: any = null;
const save = () => { if (t) return; t = setTimeout(() => { t = null; try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* ignore */ } }, 2000); };
const add = (bytes: number) => { if (cur.d !== today()) cur = { d: today(), bytes: 0, req: 0 }; cur.req += 1; cur.bytes += bytes; save(); ls.forEach((f) => f()); };
export const cloudUsageToday = (): Day => (cur.d === today() ? cur : (cur = { d: today(), bytes: 0, req: 0 }));
export const onCloudUsage = (f: () => void) => { ls.add(f); return () => { ls.delete(f); }; };

const isCloudUrl = (u: string) => /\.supabase\.co\//i.test(u) || /\.workers\.dev\//i.test(u) || /\.r2\.dev\//i.test(u) || /\.pages\.dev\//i.test(u);

/** يلفّ fetch مرة واحدة لعدّ طلبات السحابة وحجم ما نُزِّل منها */
export function installCloudUsage(): void {
  if (typeof window === 'undefined' || (window as any).__cloudUsageInstalled) return;
  (window as any).__cloudUsageInstalled = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await orig(input, init);
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
      if (isCloudUrl(url + '/')) {
        const n = Number(res.headers.get('content-length')) || 0;
        if (n) add(n);
        else if (/json|text|image|octet/.test(res.headers.get('content-type') || '')) res.clone().arrayBuffer().then((b) => add(b.byteLength)).catch(() => add(0));
        else add(0);
      }
    } catch { /* العدّ لا يعطّل الطلب */ }
    return res;
  };
}

/** حدود تقريبية حسب نوع السحابة (اعتيادية / متطورة) */
export type CloudKind = 'regular' | 'advanced';
export const CLOUD_LIMITS: Record<CloudKind, { name: string; egressDay: number | null; storage: number; reqDay: number }> = {
  regular: { name: 'السحابة الاعتيادية', egressDay: (5 * 1024 ** 3) / 30, storage: 500 * 1024 ** 2, reqDay: 66000 },
  advanced: { name: 'السحابة المتطورة', egressDay: null, storage: 10 * 1024 ** 3, reqDay: 100000 },
};

/** استهلاك سحابة الصور لهذا الجهاز اليوم: بايتات منزّلة/مرفوعة وعدد العمليات */
const IKEY = 'mufakir_img_usage_v1';
interface IDay { d: string; down: number; up: number; reads: number; writes: number }
const iLoad = (): IDay => { try { const r = JSON.parse(localStorage.getItem(IKEY) || 'null'); if (r && r.d === today()) return r; } catch { /* ignore */ } return { d: today(), down: 0, up: 0, reads: 0, writes: 0 }; };
let img: IDay = iLoad();
export const imageUsageToday = (): IDay => (img.d === today() ? img : (img = { d: today(), down: 0, up: 0, reads: 0, writes: 0 }));
export const addImageUsage = (kind: 'down' | 'up', bytes: number) => {
  const u = imageUsageToday();
  if (kind === 'down') { u.down += bytes; u.reads += 1; } else { u.up += bytes; u.writes += 1; }
  try { localStorage.setItem(IKEY, JSON.stringify(u)); } catch { /* ignore */ }
  ls.forEach((f) => f());
};
/** حدود سحابة الصور: الاعتيادية تخزين 1 جيجا وخروج 5 جيجا/شهر، المتطورة تخزين 10 جيجا وبلا حد خروج، 1 مليون كتابة و10 ملايين قراءة/شهر */
export const IMG_LIMITS = {
  regular: { name: 'السحابة الاعتيادية', egressDay: (5 * 1024 ** 3) / 30, storage: 1024 ** 3, readsDay: 66000, writesDay: 66000 },
  advanced: { name: 'السحابة المتطورة', egressDay: null as number | null, storage: 10 * 1024 ** 3, readsDay: 10_000_000 / 30, writesDay: 1_000_000 / 30 },
};

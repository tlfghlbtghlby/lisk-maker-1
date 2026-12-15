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

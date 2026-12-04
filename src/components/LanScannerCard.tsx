import React, { useEffect, useState } from 'react';
import { Wifi, RefreshCw, Copy } from 'lucide-react';
import { QRCode } from '../utils/lazyQr';

type St = { enabled: boolean; pin: string; port: number; httpsPort?: number; ips: string[]; priceEnabled?: boolean };

/** إعداد استقبال الباركود من الهاتف عبر الشبكة المحلية (ويندوز/Electron) — بلا إنترنت. */
export const LanScannerCard: React.FC = () => {
  const api = (window as any).electronAPI;
  const [st, setSt] = useState<St | null>(null);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => { api?.lanScannerGet?.().then(setSt).catch(() => {}); }, []);

  const first = st?.ips?.[0] || '';
  const priceLink = st && first ? `https://${first}:${st.httpsPort || st.port + 1}/price` : '';
  const [priceQr, setPriceQr] = useState('');
  useEffect(() => {
    if (!priceLink || !st?.priceEnabled) { setPriceQr(''); return; }
    QRCode.toDataURL(priceLink, { margin: 1, width: 200 }).then(setPriceQr).catch(() => setPriceQr(''));
  }, [priceLink, st?.priceEnabled]);
  const link = st && first ? `http://${first}:${st.port}/scan?pin=${st.pin}` : '';
  useEffect(() => {
    if (!link || !st?.enabled) { setQr(''); return; }
    QRCode.toDataURL(link, { margin: 1, width: 180 }).then(setQr).catch(() => setQr(''));
  }, [link, st?.enabled]);

  if (!api?.lanScannerGet || !st) return null;

  const set = async (o: { enabled?: boolean; regenPin?: boolean; priceEnabled?: boolean }) => { const r = await api.lanScannerSet(o); if (r) setSt({ ...st, ...r }); };
  const copy = (t: string, k: string) => { try { navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(''), 1500); } catch { /* ignore */ } };

  return (
    <div className="p-3 rounded-xl bg-white dark:bg-[#0b1728] border border-slate-200 dark:border-slate-700 space-y-2" data-testid="set-lan-scanner">
      <label className="flex items-start justify-between gap-3 cursor-pointer">
        <div>
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1"><Wifi className="w-4 h-4 text-sky-600" /> استقبال الباركود من الهاتف عبر الشبكة المحلية (بدون إنترنت)</span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">اربط الهاتف والكمبيوتر بنفس الراوتر (حتى لو بلا إنترنت) أو شغّل نقطة اتصال من أحدهما، ثم امسح الباركود بالهاتف فتُضاف المادة لقائمة البيع هنا فورًا. الخدمة محمية برمز PIN. لا تفعّلها على شبكة عامة غير موثوقة.</span>
        </div>
        <input data-testid="lan-toggle" type="checkbox" checked={st.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="mt-1 w-4 h-4 rounded text-emerald-600" />
      </label>
      {st.enabled && (
        <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-start">
          <div className="space-y-2 text-xs">
            <div>
              <div className="font-bold mb-1">عنوان الكمبيوتر على الشبكة</div>
              {st.ips.length ? st.ips.map((ip) => (
                <button key={ip} type="button" onClick={() => copy(`${ip}:${st.port}`, ip)} className="block w-full text-left font-mono bg-slate-100 dark:bg-slate-800 rounded-lg px-2 py-1 mb-1 cursor-pointer" dir="ltr">
                  {ip}:{st.port} <Copy className="inline w-3 h-3 ms-1" /> {copied === ip && '✓'}
                </button>
              )) : <div className="text-amber-600">لا توجد شبكة متصلة حاليًا</div>}
            </div>
            <div className="flex items-center gap-2">
              <span className="font-bold">رمز PIN:</span>
              <span className="font-mono text-base tracking-widest bg-slate-100 dark:bg-slate-800 rounded-lg px-2 py-0.5" data-testid="lan-pin">{st.pin}</span>
              <button type="button" onClick={() => set({ regenPin: true })} className="p-1 rounded-lg bg-slate-200 dark:bg-slate-700 cursor-pointer" title="رمز جديد"><RefreshCw className="w-3.5 h-3.5" /></button>
            </div>
            <div className="text-[11px] text-slate-500">من متصفح الهاتف: افتح الرابط في الـQR (لإدخال الباركود بقارئ يدوي/لوحة المفاتيح). ولاستعمال الكاميرا: من تطبيق الأندرويد زر «للكمبيوتر» في نقطة البيع، وأدخل العنوان والرمز.</div>
          </div>
          {qr && <img src={qr} alt="QR" className="w-32 h-32 rounded-lg border border-slate-200 bg-white" />}
        </div>
      )}
      <div className="border-t border-slate-200 dark:border-slate-700 pt-2 space-y-2" data-testid="set-lan-price">
        <label className="flex items-start justify-between gap-3 cursor-pointer">
          <div>
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">فاحص أسعار الزبائن عبر شبكة المحل (بدون إنترنت)</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">يوصل الزبون هاتفه بواي فاي المحل (ولو بلا إنترنت)، يمسح الـQR أدناه فتظهر له صفحة الأسعار من هذا الكمبيوتر مباشرة. يعمل ما دام البرنامج مفتوحاً. تظهر الأسعار (مفرد) فقط، ولا يستطيع الزبون الوصول لأي بيانات أخرى.</span>
          </div>
          <input data-testid="lan-price-toggle" type="checkbox" checked={!!st.priceEnabled} onChange={(e) => set({ priceEnabled: e.target.checked })} className="mt-1 w-4 h-4 rounded text-emerald-600" />
        </label>
        {st.priceEnabled && (
          <div className="flex gap-3 items-start">
            {priceQr && <img src={priceQr} alt="QR" className="w-36 h-36 rounded-lg border border-slate-200 bg-white" />}
            <div className="text-xs space-y-1">
              <div className="font-bold">رابط الزبائن</div>
              <button type="button" dir="ltr" onClick={() => copy(priceLink, 'price')} className="font-mono bg-slate-100 dark:bg-slate-800 rounded-lg px-2 py-1 cursor-pointer">{priceLink || 'لا توجد شبكة'} {copied === 'price' && '✓'}</button>
              <div className="text-[11px] text-slate-500">الرابط مشفّر (HTTPS) ليعمل مع كاميرا الهاتف المباشرة. أول مرة يعرض متصفح الزبون تنبيهاً لأن الشهادة محلية: «خيارات متقدمة ← متابعة»، ثم تعمل الكاميرا. (لا تستطيع المتصفحات تجاوز هذا التنبيه لعناوين الشبكة المحلية.) اطبع الـQR وعلّقه عند المدخل. لا يلزم أن يكون الراوتر متصلاً بالإنترنت، لكن يجب أن يكون الزبون على نفس الشبكة. تنبيه: بعض الهواتف تغلق الواي فاي الذي لا إنترنت فيه تلقائيًا؛ على الزبون اختيار «البقاء متصلاً».</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

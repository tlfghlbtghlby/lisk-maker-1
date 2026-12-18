import React, { useEffect, useState } from 'react';
import { Wifi, RefreshCw, Copy } from 'lucide-react';
import { QRCode } from '../utils/lazyQr';
import { useApp } from '../context/AppContext';
import { syncSharedCert } from '../utils/sharedCert';

type Dom = { shared?: boolean; domain: string; enabled: boolean; dnsEnabled: boolean; hasToken: boolean; certOk: boolean; exp: number; lastError: string; busy: boolean; progress: string; host: string; dns: { listening: boolean; error: string; bound?: string[] } };
type St = { enabled: boolean; pin: string; port: number; httpsPort?: number; ips: string[]; priceEnabled?: boolean };

/** إعداد استقبال الباركود من الهاتف عبر الشبكة المحلية (ويندوز/Electron) — بلا إنترنت. */
export const LanScannerCard: React.FC = () => {
  const api = (window as any).electronAPI;
  const { currentUser } = useApp();
  const [st, setSt] = useState<St | null>(null);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');
  const [dom, setDom] = useState<Dom | null>(null);
  const [domInput, setDomInput] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [issueMsg, setIssueMsg] = useState('');
  const [rtBrand, setRtBrand] = useState<string>(() => { try { return localStorage.getItem('mufakir_router_brand') || ''; } catch { return ''; } });
  const chooseBrand = (b: string) => { setRtBrand(b); try { localStorage.setItem('mufakir_router_brand', b); } catch { /* ignore */ } };
  const [rt, setRt] = useState<{ ip: string; mac: string; gateway: string } | null>(null);
  useEffect(() => { api?.lanRouterInfo?.().then((r: any) => r && setRt(r)).catch(() => {}); }, []);
  useEffect(() => {
    let stop = false;
    const load = () => api?.lanDomainGet?.().then((d: Dom | null) => { if (!stop && d) { setDom(d); setDomInput((v) => v || d.domain.split('.')[0] || ''); } }).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  const saveDom = async (o: any) => { const d = await api.lanDomainSet(o); if (d) setDom(d); };
  const useShared = async () => {
    if (!currentUser?.uid) return;
    setIssuing(true); setIssueMsg('');
    const r = await syncSharedCert(currentUser.uid);
    setIssuing(false);
    setIssueMsg(r.ok ? '✅ تم تفعيل الشهادة المشتركة' : '⚠️ ' + (r.error || 'فشل'));
    const d = await api.lanDomainGet(); if (d) setDom(d);
  };
  const issueNow = async () => {
    setIssuing(true); setIssueMsg('');
    await saveDom({ domain: domInput, token: tokenInput, enabled: true });
    const r = await api.lanDomainIssue();
    setIssuing(false); setTokenInput('');
    setIssueMsg(r?.ok ? '✅ صدرت الشهادة' : '⚠️ ' + (r?.error || 'فشل'));
    const d = await api.lanDomainGet(); if (d) setDom(d);
  };

  useEffect(() => { api?.lanScannerGet?.().then(setSt).catch(() => {}); }, []);

  const first = st?.ips?.[0] || '';
  const priceLink = st && (dom?.host || first) ? `https://${dom?.host || first}:${st.httpsPort || st.port + 1}/price` : '';
  const [priceQr, setPriceQr] = useState('');
  useEffect(() => {
    if (!priceLink || !st?.priceEnabled) { setPriceQr(''); return; }
    QRCode.toDataURL(priceLink, { margin: 1, width: 200 }).then(setPriceQr).catch(() => setPriceQr(''));
  }, [priceLink, st?.priceEnabled]);
  // https (بالاسم الموثوق إن وُجدت الشهادة، وإلا بالـIP بشهادة ذاتية) حتى تعمل الكاميرا في متصفح الهاتف
  const link = st && (dom?.host || first) ? `https://${dom?.host || first}:${st.httpsPort || st.port + 1}/scan?pin=${st.pin}` : '';
  useEffect(() => {
    if (!link || !st?.enabled) { setQr(''); return; }
    QRCode.toDataURL(link, { margin: 1, width: 180 }).then(setQr).catch(() => setQr(''));
  }, [link, st?.enabled]);

  if (!api?.lanScannerGet) return (
    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs leading-6 text-amber-800 dark:text-amber-200" data-testid="set-lan-scanner-unavailable">
      <b>📡 قارئ الباركود الأوفلاين (الشبكة المحلية)</b><br />
      هذا القارئ يعمل من نسخة <b>ويندوز</b> فقط، لأنه يشغّل خادمًا داخل شبكة المحل (رابط + رمز QR + رمز PIN). افتح هذه الصفحة من برنامج ويندوز لتظهر إعداداته ورابطه.
    </div>
  );
  if (!st) return null;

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
            <div className="text-[11px] text-slate-500">من متصفح الهاتف: افتح الرابط في الـQR (رابط https تعمل فيه الكاميرا). إن ظهر تنبيه «غير آمن» فاختر «متابعة» مرة واحدة، ويختفي التنبيه إذا فعّلت الشهادة المشتركة أدناه وكان الهاتف يعرف الاسم. ويمكن أيضاً استعمال زر «للكمبيوتر» في تطبيق الأندرويد.</div>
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
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 p-3 space-y-2 text-xs" data-testid="set-lan-domain">
            <div className="font-bold text-slate-800 dark:text-slate-200">🔒 قفل أخضر بدون تنبيه عند الزبائن (اسم مجاني + شهادة موثوقة)</div>
            <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 p-2 space-y-1">
              <div className="font-bold">الأسهل: استعمال الشهادة المشتركة الجاهزة (بدون حساب DuckDNS)</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">ينزّلها البرنامج من الخادم ويجددها تلقائيًا كلما توفر إنترنت. اضغط الزر مرة واحدة والكمبيوتر على الإنترنت، ثم فعّل «خادم DNS» واضبط الراوتر كما في الخطوة 3.</div>
              <button type="button" data-testid="dom-shared" disabled={issuing || !currentUser?.uid} onClick={useShared} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50 cursor-pointer">{dom?.shared && dom.certOk ? 'تحديث الشهادة المشتركة الآن' : 'استخدام الشهادة المشتركة'}</button>
              {dom?.shared && <span className="text-[11px] text-emerald-700 mr-2">● مفعّلة</span>}
            </div>
            <div className="text-[11px] text-slate-500">— أو استعمل اسمك الخاص من DuckDNS —</div>
            <ol className="list-decimal pr-5 text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
              <li>سجّل مجانًا في <b>duckdns.org</b> (بحساب Google/GitHub)، وأنشئ اسمًا مثل <b>myshop</b>، وانسخ الـ Token الظاهر أعلى الصفحة.</li>
              <li>أدخلهما أدناه واضغط «إصدار الشهادة» (يحتاج إنترنت لحظات). بعدها يجدد البرنامج الشهادة تلقائيًا كلما توفر إنترنت.</li>
              <li>للعمل بدون إنترنت: فعّل «خادم DNS»، ثم في الراوتر ← DHCP اجعل <b>Primary DNS = {first || 'عنوان هذا الكمبيوتر'}</b> (واحجز عنوان الكمبيوتر ثابتًا).</li>
            </ol>
            <details className="rounded-lg border border-slate-200 dark:border-slate-700 p-2" data-testid="router-setup">
              <summary className="font-bold cursor-pointer">تجهيز الراوتر (خطوات جاهزة للنسخ)</summary>
              <div className="mt-2 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1" dir="ltr">
                  {([['عنوان الراوتر (افتحه في المتصفح)', rt?.gateway], ['عنوان الكمبيوتر (IP)', rt?.ip], ['عنوان الماك (MAC)', rt?.mac], ['DNS الأول', rt?.ip], ['DNS الثاني', '8.8.8.8']] as [string, string | undefined][]).map(([k, v]) => (
                    <button key={k} type="button" onClick={() => { if (v) { navigator.clipboard?.writeText(v); setCopied(k); setTimeout(() => setCopied(''), 1500); } }} className="flex justify-between gap-2 p-1.5 rounded border border-slate-200 dark:border-slate-700 cursor-pointer text-left">
                      <span className="text-slate-500" dir="rtl">{k}</span><b>{copied === k ? 'تم النسخ' : (v || '—')}</b>
                    </button>
                  ))}
                </div>
                <div>ادخل إلى صفحة الراوتر بالعنوان أعلاه (اسم المستخدم وكلمة السر مكتوبان غالبًا على ملصق خلف الراوتر)، ثم:</div>
                <ol className="list-decimal pr-5 space-y-1">
                  <li><b>تثبيت عنوان الكمبيوتر:</b> افتح DHCP ← «حجز عنوان / Address Reservation / Static DHCP» وأضف الماك والـIP أعلاه.</li>
                  <li><b>تغيير DNS:</b> في إعدادات DHCP اجعل DNS الأول = IP الكمبيوتر، والثاني = <b>8.8.8.8</b> (إن كان الثاني 0.0.0.0).</li>
                  <li>احفظ، ثم أعد تشغيل واي فاي الهواتف أو افصلها وأعد اتصالها.</li>
                </ol>
                <div className="flex items-center gap-2">
                  <span className="font-bold">نوع الراوتر:</span>
                  <select data-testid="router-brand" value={rtBrand} onChange={(e) => chooseBrand(e.target.value)} className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent">
                    <option value="">اختر النوع…</option>
                    <option value="huawei">Huawei (هواوي)</option>
                    <option value="tplink">TP-Link (تي بي لينك)</option>
                    <option value="tenda">Tenda (تندا)</option>
                    <option value="zte">ZTE</option>
                    <option value="other">غيرها (يدوي)</option>
                  </select>
                </div>
                {rtBrand === 'huawei' && <div><b>Huawei:</b> Advanced / LAN Settings ← DHCP Server (أو LAN Address) ← Static IP Configuration لحجز الماك، وDNS من نفس صفحة DHCP.</div>}
                {rtBrand === 'tplink' && <div><b>TP-Link:</b> DHCP ← Address Reservation ← Add New. وDNS من DHCP ← DHCP Settings (Primary / Secondary DNS).</div>}
                {rtBrand === 'tenda' && <div><b>Tenda:</b> Advanced / LAN Settings ← DHCP Server (DNS 1 وDNS 2)، والحجز من DHCP Reservation أو Static IP Assignment.</div>}
                {rtBrand === 'zte' && <div><b>ZTE:</b> Network / LAN ← DHCP Server، فيها DNS والحجز (DHCP Binding / Static DHCP).</div>}
                {rtBrand === 'other' && <div><b>يدوي:</b> ابحث في الراوتر عن القسم المسمّى LAN أو DHCP، ففيه خانتا DNS وقائمة حجز العناوين. خذ القيم من الأعلى كما هي.</div>}
                <div className="text-rose-600">للرجوع كما كان: ارجع إلى DNS الأول والثاني القديمين (غالبًا فارغان أو 0.0.0.0) واحذف سطر الحجز. إن أُطفئ الكمبيوتر تنتقل الأجهزة إلى 8.8.8.8 ويبقى الإنترنت يعمل، لكن اسم المتجر المحلي لا يعمل حتى يعود الكمبيوتر.</div>
              </div>
            </details>
            <div className="flex flex-wrap gap-2 items-center">
              <input data-testid="dom-name" dir="ltr" value={domInput} onChange={(e) => setDomInput(e.target.value)} placeholder="myshop" className="w-28 p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-center" />
              <span dir="ltr" className="text-slate-500">.duckdns.org</span>
              <input data-testid="dom-token" dir="ltr" type="password" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder={dom?.hasToken ? 'Token محفوظ (اتركه فارغًا)' : 'DuckDNS Token'} className="flex-1 min-w-[10rem] p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
              <button type="button" data-testid="dom-issue" disabled={issuing || dom?.busy || !domInput || (!tokenInput && !dom?.hasToken)} onClick={issueNow} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50 cursor-pointer">{issuing || dom?.busy ? (dom?.progress || 'جاري الإصدار…') : 'إصدار / تجديد الشهادة الآن'}</button>
            </div>
            {issueMsg && <div className="text-[11px]">{issueMsg}</div>}
            {dom && (
              <div className="text-[11px] space-y-0.5">
                <div>الشهادة: {dom.certOk ? <span className="text-emerald-600">✓ صالحة حتى {new Date(dom.exp).toLocaleDateString('ar-IQ')} ({dom.domain})</span> : <span className="text-amber-600">غير صادرة بعد (يُستعمل رابط الـIP مع تنبيه المتصفح)</span>}</div>
                {dom.lastError && !dom.certOk && <div className="text-rose-600">آخر خطأ: {dom.lastError}</div>}
              </div>
            )}
            <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" data-testid="dom-auto" checked={!!dom?.enabled} onChange={(e) => saveDom({ enabled: e.target.checked })} /> تجديد تلقائي للشهادة عند توفر الإنترنت</label>
            <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" data-testid="dom-dns" checked={!!dom?.dnsEnabled} onChange={(e) => saveDom({ dnsEnabled: e.target.checked })} /> تشغيل خادم DNS المحلي (للعمل بدون إنترنت)
              {dom?.dnsEnabled && (dom.dns.listening ? <span className="text-emerald-600">● يعمل {dom.dns.bound?.length ? `(${dom.dns.bound.join(' , ')})` : ''}</span> : <span className="text-rose-600">● متوقف {dom.dns.error && `(${dom.dns.error})`}</span>)}
            </label>
            <div className="text-[11px] text-slate-500">قد يسأل جدار حماية ويندوز: اسمح بالشبكات الخاصة. إن ظهر EADDRINUSE فالمنفذ 53 مستعمل على عنوان الشبكة نفسه من برنامج آخر؛ لمعرفته افتح CMD واكتب: netstat -ano | findstr :53 ثم tasklist /FI "PID eq رقم_العملية" (قد يكون خدمة مشاركة الإنترنت ICS أو نقطة الاتصال المتنقلة أو برنامج DNS آخر). يعيد البرنامج المحاولة تلقائيًا كل 30 ثانية.</div>
          </div>
        )}
        {st.priceEnabled && (
          <div className="flex gap-3 items-start">
            {priceQr && <img src={priceQr} alt="QR" className="w-36 h-36 rounded-lg border border-slate-200 bg-white" />}
            <div className="text-xs space-y-1">
              <div className="font-bold">رابط الزبائن</div>
              <button type="button" dir="ltr" onClick={() => copy(priceLink, 'price')} className="font-mono bg-slate-100 dark:bg-slate-800 rounded-lg px-2 py-1 cursor-pointer">{priceLink || 'لا توجد شبكة'} {copied === 'price' && '✓'}</button>
              <div className="text-[11px] text-slate-500">{dom?.certOk ? 'الشهادة موثوقة: يفتح الرابط بقفل أخضر وكاميرا مباشرة بدون تنبيه (بشرط أن يتعرف الهاتف على الاسم: إنترنت، أو خادم DNS المحلي مع ضبط الراوتر). ' : 'الرابط مشفّر بشهادة محلية: يعرض المتصفح تنبيهاً مرة واحدة («خيارات متقدمة ← متابعة»). أصدر شهادة موثوقة من القسم أعلاه لإزالته. '}اطبع الـQR وعلّقه عند المدخل. لا يلزم أن يكون الراوتر متصلاً بالإنترنت، لكن يجب أن يكون الزبون على نفس الشبكة. تنبيه: بعض الهواتف تغلق الواي فاي الذي لا إنترنت فيه تلقائيًا؛ على الزبون اختيار «البقاء متصلاً».</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { SF_COLORS, SF_FONTS, SF_RADII, SF_TEXTS, SF_TOGGLES, SF_COLOR_KEYS } from '../utils/storefrontTheme';

/** هل ميزة «قارئ الأسعار المتقدم» مسموحة من المدير ومفعّلة من صاحب المتجر؟ */
export function useCheckerPlus() {
  const { settings, currentUser } = useApp() as any;
  const allowed = (currentUser as any)?.enableCheckerPlus === true && settings?.enableCheckerPlus !== false;
  return { allowed, on: allowed && settings?.checkerPlus === true, uid: (currentUser as any)?.uid as string | undefined };
}

export default function CheckerPlusSettings() {
  const { settings, updateSettings, customers, updateCustomer } = useApp() as any;
  const { allowed, on } = useCheckerPlus();
  if (!allowed) return null;
  const codes = (customers || []).filter((c: any) => c.reserveCode).map((c: any) => c.reserveCode);
  const dup = (c: any) => !!c.reserveCode && codes.filter((x: string) => x === c.reserveCode).length > 1;
  return (
    <div className="bg-slate-900/60 border border-indigo-700/50 rounded-xl p-4 space-y-3" data-testid="checker-plus">
      <label className="flex items-start gap-3 cursor-pointer">
        <input data-testid="checker-plus-toggle" type="checkbox" checked={settings.checkerPlus === true} onChange={e => updateSettings({ checkerPlus: e.target.checked })} className="mt-1 w-4 h-4" />
        <span><span className="text-sm font-bold text-white block">صفحة قارئ الأسعار للزبائن المتقدمة</span>
          <span className="text-[11px] text-slate-400">تعرض المواد كمربعات بصور (4 في الصف) وتتيح للزبون إرسال طلب إليك (في الرابط الأونلاين فقط).</span></span>
      </label>
      {on && (
        <label className="flex items-start gap-3 cursor-pointer">
          <input data-testid="checker-cats-toggle" type="checkbox" checked={settings.checkerShowCategories === true} onChange={e => updateSettings({ checkerShowCategories: e.target.checked })} className="mt-1 w-4 h-4" />
          <span><span className="text-sm font-bold text-white block">إظهار التصنيفات للزبون</span>
            <span className="text-[11px] text-slate-400">تظهر التصنيفات (مثل المنظفات والمواد الغذائية) أعلى الصفحة، ولا تُعرض المواد إلا بعد أن يختار الزبون تصنيفاً.</span></span>
        </label>)}
      {on && <SiteTheme />}
      {on && (
        <div className="space-y-2" data-testid="site-info">
          <div className="text-xs font-bold text-slate-200">معلومات الموقع للزبائن (تظهر في صفحة «تواصل معنا»)</div>
          <p className="text-[11px] text-slate-400">اكتب ما تريد عرضه؛ وأي خانة تتركها فارغة لا يظهر بندها للزبون.</p>
          <input key={settings.checkerContactUrl || ''} defaultValue={settings.checkerContactUrl || ''} onBlur={e => { if (e.target.value.trim() !== (settings.checkerContactUrl || '')) updateSettings({ checkerContactUrl: e.target.value.trim() }); }} placeholder="رابط «اتصل بنا» (واتساب أو فيسبوك أو موقعك أو tel:07xxxxxxxxx)" dir="ltr" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
          <textarea key={settings.checkerAbout || ''} defaultValue={settings.checkerAbout || ''} onBlur={e => { if (e.target.value !== (settings.checkerAbout || '')) updateSettings({ checkerAbout: e.target.value }); }} rows={3} placeholder="نبذة عنا" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
          <textarea key={settings.checkerLocation || ''} defaultValue={settings.checkerLocation || ''} onBlur={e => { if (e.target.value !== (settings.checkerLocation || '')) updateSettings({ checkerLocation: e.target.value }); }} rows={2} placeholder="موقعنا (عنوان نصي، أو رابط خرائط)" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
          <textarea key={settings.checkerServices || ''} defaultValue={settings.checkerServices || ''} onBlur={e => { if (e.target.value !== (settings.checkerServices || '')) updateSettings({ checkerServices: e.target.value }); }} rows={3} placeholder="خدماتنا (مثل: توصيل، جملة ومفرد...)" className="w-full bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white" />
        </div>)}
      {on && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-200">رموز الزبائن الخاصة</div>
          <p className="text-[11px] text-slate-400">يكتب الزبون رمزه فتظهر بياناته تلقائياً عند الطلب. الرمز فريد داخل متجرك (يجوز تكراره في متجر آخر). التغييرات تُرفع للسحابة تلقائياً.</p>
          <div className="max-h-64 overflow-auto space-y-1">
            {(customers || []).map((c: any) => (
              <div key={c.id} className="flex items-center gap-2 text-xs"><span className="flex-1 truncate text-slate-200">{c.name}</span>
                <input data-testid={'code-' + c.id} value={c.reserveCode || ''} onChange={e => updateCustomer(c.id, { reserveCode: e.target.value.trim() || undefined })} placeholder="رمز" className="w-28 bg-[#060b13] border border-slate-700 rounded-lg px-2 py-1 text-white text-center" />
                {dup(c) && <span className="text-rose-400">مكرر!</span>}</div>))}
            {!(customers || []).length && <div className="text-slate-500 text-xs">لا يوجد زبائن بعد.</div>}
          </div>
        </div>)}
    </div>
  );
}

/** تصميم موقع الزبائن: كل لون ونص وزر قابل للتحكم، ويُحفظ كله في حساب المحل */
function SiteTheme() {
  const { settings, updateSettings } = useApp() as any;
  const [th, setTh] = useState<any>(settings.checkerTheme || {});
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => updateSettings({ checkerTheme: th }), 700);
    return () => clearTimeout(t);
  }, [th]);
  const set = (k: string, v: any) => setTh((p: any) => ({ ...p, [k]: v }));
  const inp = 'bg-[#060b13] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white';
  const det = 'rounded-lg border border-slate-700/70 bg-slate-800/30 p-2.5';
  const sum = 'text-xs font-bold text-slate-200 cursor-pointer';
  const resetLook = () => setTh((p: any) => { const n = { ...p }; for (const k of SF_COLOR_KEYS) delete n[k]; return n; });
  const resetTexts = () => setTh((p: any) => { const n = { ...p }; for (const k of Object.keys(n)) if (k.startsWith('t_') || k.startsWith('o_')) delete n[k]; return n; });
  return (
    <div className="space-y-2" data-testid="site-theme">
      <div className="text-xs font-bold text-slate-200">تصميم موقع الزبائن</div>
      <details className={det} open>
        <summary className={sum}>الألوان والخط والحواف</summary>
        <div className="grid grid-cols-2 gap-2 mt-2">
          {SF_COLORS.map(([k, label, d]) => (
            <label key={k} className="flex items-center justify-between gap-2 text-[11px] text-slate-300 bg-slate-800/50 rounded-lg px-2.5 py-1.5">
              <span>{label}</span>
              <input type="color" value={th[k] || d} onChange={e => set(k, e.target.value)} className="w-9 h-7 bg-transparent border-0 cursor-pointer" />
            </label>))}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <label className="text-[11px] text-slate-300">الخط
            <select value={th.font || 'system'} onChange={e => set('font', e.target.value)} className={inp + ' w-full mt-1'}>{Object.entries(SF_FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}</select></label>
          <label className="text-[11px] text-slate-300">استدارة الحواف
            <select value={th.radius || 'lg'} onChange={e => set('radius', e.target.value)} className={inp + ' w-full mt-1'}>{Object.entries(SF_RADII).map(([k, r]) => <option key={k} value={k}>{r[0]}</option>)}</select></label>
          <label className="text-[11px] text-slate-300">مربعات في الصف (الهاتف)
            <select value={Number(th.colsMobile) || 2} onChange={e => set('colsMobile', Number(e.target.value))} className={inp + ' w-full mt-1'}>{[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="text-[11px] text-slate-300">مربعات في الصف (الشاشة الكبيرة)
            <select value={Number(th.colsDesktop) || 4} onChange={e => set('colsDesktop', Number(e.target.value))} className={inp + ' w-full mt-1'}>{[3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        </div>
        <label className="block text-[11px] text-slate-300 mt-2">شفافية البطاقات: {Number(th.cardOpacity) || 100}%
          <input type="range" min={30} max={100} value={Number(th.cardOpacity) || 100} onChange={e => set('cardOpacity', Number(e.target.value))} className="w-full" /></label>
        <button type="button" data-testid="theme-reset" onClick={resetLook} className="mt-2 px-3 py-1.5 rounded-lg bg-slate-700 text-white text-[11px] font-bold">استعادة الافتراضيات (الألوان والخط والخلفية)</button>
      </details>
      <details className={det}>
        <summary className={sum}>الصور والخلفية</summary>
        <div className="space-y-2 mt-2">
          <input value={th.logo || ''} onChange={e => set('logo', e.target.value.trim())} placeholder="شعار المحل (رابط https لصورة)" dir="ltr" className={inp + ' w-full'} />
          <input value={th.bgImage || ''} onChange={e => set('bgImage', e.target.value.trim())} placeholder="رابط صورة الخلفية (https://...) - اتركه فارغاً بلا صورة" dir="ltr" className={inp + ' w-full'} />
          <input value={th.defaultImg || ''} onChange={e => set('defaultImg', e.target.value.trim())} placeholder="صورة المادة الافتراضية (رابط https) للمواد بلا صورة" dir="ltr" className={inp + ' w-full'} />
          <label className="block text-[11px] text-slate-300">تغويش الخلفية: {Number(th.bgBlur) || 0}
            <input type="range" min={0} max={24} value={Number(th.bgBlur) || 0} onChange={e => set('bgBlur', Number(e.target.value))} className="w-full" /></label>
          <label className="block text-[11px] text-slate-300">تعتيم الخلفية: {Number(th.bgDim) || 0}%
            <input type="range" min={0} max={85} value={Number(th.bgDim) || 0} onChange={e => set('bgDim', Number(e.target.value))} className="w-full" /></label>
        </div>
      </details>
      <details className={det}>
        <summary className={sum}>إظهار وإخفاء الأزرار والأقسام</summary>
        <div className="grid grid-cols-1 gap-1 mt-2">
          {SF_TOGGLES.map(([k, label, d]) => (
            <label key={k} className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input type="checkbox" checked={typeof th['o_' + k] === 'boolean' ? th['o_' + k] : d} onChange={e => set('o_' + k, e.target.checked)} className="w-4 h-4" /><span>{label}</span></label>))}
        </div>
      </details>
      <details className={det}>
        <summary className={sum}>النصوص وأسماء الأزرار</summary>
        <div className="space-y-1.5 mt-2">
          {SF_TEXTS.map(([k, label, d, multi]) => (
            <label key={k} className="block text-[11px] text-slate-400">{label}
              {multi
                ? <textarea rows={2} value={th['t_' + k] ?? ''} onChange={e => set('t_' + k, e.target.value)} placeholder={d} className={inp + ' w-full mt-0.5'} />
                : <input value={th['t_' + k] ?? ''} onChange={e => set('t_' + k, e.target.value)} placeholder={d} className={inp + ' w-full mt-0.5'} />}
            </label>))}
          <p className="text-[10px] text-slate-500">الخانة الفارغة تُظهر النص الافتراضي الظاهر بخط باهت.</p>
          <button type="button" onClick={resetTexts} className="px-3 py-1.5 rounded-lg bg-slate-700 text-white text-[11px] font-bold">استعادة النصوص والأزرار الافتراضية</button>
        </div>
      </details>
      <details className={det}>
        <summary className={sum}>الفروع وحسابات التواصل (صفحة تواصل معنا)</summary>
        <div className="space-y-2 mt-2">
          <label className="block text-[11px] text-slate-400">الفروع: كل فرع بسطر هكذا: اسم الفرع | العنوان | رقم1، رقم2 | رابط الخريطة (ضع * قبل اسم المقر الرئيسي)
            <textarea rows={4} dir="rtl" value={th.branches || ''} onChange={e => set('branches', e.target.value)} placeholder={'*فرع كربلاء | حي الحسين، شارع المصلحة | 07700000000، 07800000000 | https://maps.google.com/...'} className={inp + ' w-full mt-0.5'} /></label>
          <label className="block text-[11px] text-slate-400">حسابات التواصل: كل حساب بسطر هكذا: النوع | الاسم الظاهر | الرابط (النوع: facebook أو instagram أو telegram أو youtube أو tiktok أو whatsapp أو website)
            <textarea rows={3} dir="ltr" value={th.social || ''} onChange={e => set('social', e.target.value)} placeholder={'facebook | اسم الصفحة | https://facebook.com/...'} className={inp + ' w-full mt-0.5'} /></label>
        </div>
      </details>
    </div>
  );
}

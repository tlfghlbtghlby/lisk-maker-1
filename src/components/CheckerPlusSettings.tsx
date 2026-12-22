import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';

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
          <div className="text-xs font-bold text-slate-200">قائمة الموقع للزبائن (تظهر من زر الثلاثة خطوط)</div>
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

const THEME_DEFAULTS: Record<string, string> = { bg: '#060b13', bar: '#060b13', card: '#0b1424', text: '#f1f5f9', price: '#34d399', btn: '#059669' };
const THEME_LABELS: [string, string][] = [['bg', 'لون الخلفية'], ['bar', 'لون الشريط العلوي'], ['card', 'لون البطاقات'], ['text', 'لون النصوص'], ['price', 'لون الأسعار'], ['btn', 'لون الأزرار']];

/** تصميم موقع الزبائن: ألوان، خلفية (مع تغويش وتعتيم)، وعدد المربعات في الصف */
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
  return (
    <div className="space-y-3" data-testid="site-theme">
      <div className="text-xs font-bold text-slate-200">تصميم موقع الزبائن</div>
      <div className="grid grid-cols-2 gap-2">
        {THEME_LABELS.map(([k, label]) => (
          <label key={k} className="flex items-center justify-between gap-2 text-[11px] text-slate-300 bg-slate-800/50 rounded-lg px-2.5 py-1.5">
            <span>{label}</span>
            <input type="color" value={th[k] || THEME_DEFAULTS[k]} onChange={e => set(k, e.target.value)} className="w-9 h-7 bg-transparent border-0 cursor-pointer" />
          </label>))}
      </div>
      <input value={th.bgImage || ''} onChange={e => set('bgImage', e.target.value.trim())} placeholder="رابط صورة الخلفية (https://...) - اتركه فارغاً بلا صورة" dir="ltr" className={inp + ' w-full'} />
      <input value={th.defaultImg || ''} onChange={e => set('defaultImg', e.target.value.trim())} placeholder="صورة المادة الافتراضية (رابط https) تظهر للمواد بلا صورة بدل أيقونة السلة" dir="ltr" className={inp + ' w-full'} />
      <label className="block text-[11px] text-slate-300">تغويش الخلفية: {Number(th.bgBlur) || 0}
        <input type="range" min={0} max={24} value={Number(th.bgBlur) || 0} onChange={e => set('bgBlur', Number(e.target.value))} className="w-full" /></label>
      <label className="block text-[11px] text-slate-300">تعتيم الخلفية: {Number(th.bgDim) || 0}%
        <input type="range" min={0} max={85} value={Number(th.bgDim) || 0} onChange={e => set('bgDim', Number(e.target.value))} className="w-full" /></label>
      <label className="block text-[11px] text-slate-300">شفافية البطاقات: {Number(th.cardOpacity) || 100}%
        <input type="range" min={30} max={100} value={Number(th.cardOpacity) || 100} onChange={e => set('cardOpacity', Number(e.target.value))} className="w-full" /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-slate-300">مربعات في الصف (الهاتف)
          <select value={Number(th.colsMobile) || 2} onChange={e => set('colsMobile', Number(e.target.value))} className={inp + ' w-full mt-1'}>{[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="text-[11px] text-slate-300">مربعات في الصف (الشاشة الكبيرة)
          <select value={Number(th.colsDesktop) || 4} onChange={e => set('colsDesktop', Number(e.target.value))} className={inp + ' w-full mt-1'}>{[3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      </div>
      <button type="button" onClick={() => setTh({})} className="text-[11px] text-slate-400 hover:text-rose-400">إعادة التصميم الافتراضي</button>
    </div>
  );
}

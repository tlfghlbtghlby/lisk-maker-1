import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { InvoicePrintModal } from './InvoicePrintModal';
import PrintTotalsOrderSetting from './PrintTotalsOrderSetting';
import { defaultTotalsLayout } from '../utils/invoiceTotalsLayout';

const BLOCKS: [string, string][] = [['header', 'الترويسة'], ['logo', 'الشعار'], ['title', 'اسم المحل'], ['subtitle', 'سطر الإدارة'], ['info', 'شريط المعلومات'], ['i-number', 'رقم القائمة'], ['i-date', 'التاريخ'], ['i-customer', 'اسم الزبون'], ['i-rep', 'المندوب'], ['table', 'جدول المواد'], ['notes', 'الملاحظات'], ['totals', 'المجاميع (الدين والرصيد والخصم والنقاط)'], ['sign', 'التواقيع']];
const COLS: [string, string][] = [['no', 'ت'], ['name', 'اسم المادة'], ['notes', 'الملاحظات'], ['qty', 'العدد'], ['packing', 'تعبئة الكارتون'], ['price', 'السعر'], ['discount', 'الخصم'], ['gift', 'هدية'], ['piece', 'سعر القطعة'], ['amount', 'المبلغ']];
const FONTS: [string, string][] = [['', 'الافتراضي'], ['Tahoma, sans-serif', 'Tahoma'], ['Arial, sans-serif', 'Arial'], ["'Times New Roman', serif", 'Times New Roman'], ["'Courier New', monospace", 'Courier New'], ["'Cairo', Tahoma, sans-serif", 'Cairo'], ["'Tajawal', Tahoma, sans-serif", 'Tajawal']];

/** يصغّر الصورة المختارة ويحوّلها إلى نص مضغوط يُحفظ مع الإعدادات */
const readImage = (f: File, maxW: number): Promise<string> => new Promise((res) => {
  const r = new FileReader();
  r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, maxW / im.width); const c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/png')); }; im.src = String(r.result); };
  r.readAsDataURL(f);
});

export const InvoiceDesignEditor: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { settings, updateSettings } = useApp() as any;
  const [dz, setDz] = useState<any>(settings.invoiceDesign || {});
  const [sel, setSel] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const sample = useMemo(() => {
    const names = ['أرز بسمتي 5 كغم', 'سكر ناعم', 'زيت طبخ 1.5 لتر', 'شاي أحمر', 'معجون طماطم', 'مناديل ورقية'];
    const items = names.map((n, i) => ({ productId: 's' + i, productName: n, name: n, code: '', unit: 'قطعة', priceType: 'retail', costPrice: 0, unitPrice: 1000 * (i + 2), quantity: i + 1, total: 1000 * (i + 2) * (i + 1) }));
    const sum = items.reduce((a, x) => a + x.total, 0);
    return { id: 'sample', invoiceNumber: '1001', date: new Date().toISOString(), type: 'credit', customerName: 'زبون تجريبي', customerPhone: '', items, subtotal: sum, discount: 2000, total: sum - 2000 - 5000, loyaltyPoints: 5, loyaltyAmount: 5000, paidAmount: 20000 + 5000, previousDebt: 15000, remainingAmount: 0, status: 'active', notes: 'ملاحظة تجريبية' } as any;
  }, []);
  const b = (sel && dz.blocks?.[sel]) || {};
  const setB = (p: any) => sel && setDz({ ...dz, blocks: { ...(dz.blocks || {}), [sel]: { ...b, ...p } } });
  const inp = 'w-full px-2 py-1 rounded border border-slate-300 bg-white text-slate-900 text-xs';
  const pick = (key: 'logo' | 'headerImage', maxW: number) => (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) readImage(f, maxW).then((d) => setDz({ ...dz, [key]: d })); e.target.value = ''; };
  return (
    <>
      <InvoicePrintModal invoice={sample} onClose={onClose} reservationMode editor={{ design: dz, setDesign: setDz, selected: sel, setSelected: setSel }} />
      <div dir="rtl" data-testid="design-editor-panel" className="fixed top-0 bottom-0 left-0 w-72 z-[210] bg-white text-slate-900 border-r border-slate-300 shadow-2xl overflow-y-auto p-3 space-y-3 text-xs">
        <div className="font-black text-sm">🎨 تحرير شكل القائمة</div>
        <p className="text-slate-500 leading-relaxed">اسحب أي قسم أو عنصر بالماوس لتحريكه (الترويسة، الشعار، اسم المحل، رقم القائمة، التاريخ، الزبون، الجدول، الملاحظات، المجاميع، التواقيع) واضغطه لتنسيقه. اسحب عنوان أي عمود في الجدول لتبديل مكانه، واسحب صفوف المجاميع (الدين، الرصيد، الخصم، نقاط الولاء) لترتيبها. اضغط على أي عنوان نصي لتعديله.</p>
        <div className="flex gap-2">
          <button type="button" className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white font-black cursor-pointer" onClick={() => { updateSettings({ invoiceDesign: dz }); onClose(); }}>حفظ</button>
          <button type="button" className="flex-1 py-1.5 rounded-lg bg-slate-200 font-bold cursor-pointer" onClick={onClose}>إلغاء</button>
        </div>
        <div className="space-y-1.5 border-t pt-2">
          <div className="font-black">{sel?.startsWith('col:') ? 'العمود المحدد: ' + (COLS.find((x) => 'col:' + x[0] === sel)?.[1] || '') : 'القسم المحدد: ' + (sel ? BLOCKS.find((x) => x[0] === sel)?.[1] : 'لم يُحدَّد')}</div>
          {sel?.startsWith('col:') && (() => { const id = sel.slice(4); return (<>
            <label className="block">اسم العمود<input className={inp} value={dz.cols?.[id] ?? ''} placeholder={COLS.find((x) => x[0] === id)?.[1]} onChange={(e) => setDz({ ...dz, cols: { ...(dz.cols || {}), [id]: e.target.value } })} /></label>
            <label className="block">عرض العمود (% من الجدول)<input type="number" min={3} max={80} className={inp} value={dz.colWidth?.[id] || ''} onChange={(e) => setDz({ ...dz, colWidth: { ...(dz.colWidth || {}), [id]: e.target.value ? Number(e.target.value) : undefined } })} /></label>
            <div className="flex gap-2">
              {id !== 'name' && <button type="button" className="px-2 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold cursor-pointer" onClick={() => { setDz({ ...dz, colHidden: [...(dz.colHidden || []), id] }); setSel(null); }}>🗑 حذف العمود</button>}
              <button type="button" className="px-2 py-1 rounded bg-slate-100 cursor-pointer" onClick={() => setDz({ ...dz, colWidth: { ...(dz.colWidth || {}), [id]: undefined } })}>عرض تلقائي</button>
              <button type="button" className="px-2 py-1 rounded bg-slate-100 cursor-pointer" onClick={() => setSel(null)}>إلغاء التحديد</button>
            </div></>); })()}
          {(dz.colHidden || []).length > 0 && <div className="flex flex-wrap gap-1 items-center"><span className="text-slate-500">أعمدة محذوفة (اضغط للإرجاع):</span>{(dz.colHidden as string[]).map((id) => <button key={id} type="button" className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 cursor-pointer" onClick={() => setDz({ ...dz, colHidden: (dz.colHidden as string[]).filter((x) => x !== id) })}>＋ {dz.cols?.[id] || COLS.find((x) => x[0] === id)?.[1] || id}</button>)}</div>}
          {!sel && <div className="flex flex-wrap gap-1">{BLOCKS.map(([id, l]) => <button key={id} type="button" onClick={() => setSel(id)} className="px-2 py-0.5 rounded bg-violet-50 border border-violet-200 cursor-pointer">{l.split(' ')[0]}</button>)}</div>}
          {sel && !sel.startsWith('col:') && (<>
            <label className="flex items-center gap-2">لون الخط <input type="color" value={b.color || '#000000'} onChange={(e) => setB({ color: e.target.value })} /><button type="button" className="underline cursor-pointer" onClick={() => setB({ color: undefined })}>افتراضي</button></label>
            <label className="flex items-center gap-2">لون الخلفية <input type="color" value={b.bg || '#ffffff'} onChange={(e) => setB({ bg: e.target.value })} /><button type="button" className="underline cursor-pointer" onClick={() => setB({ bg: undefined })}>بدون</button></label>
            <label className="block">{sel === 'logo' ? 'ارتفاع الشعار (px)' : 'حجم الخط (px)'}<input type="number" min={6} max={80} className={inp} value={parseInt(b.size) || ''} onChange={(e) => setB({ size: e.target.value ? e.target.value + 'px' : undefined })} /></label>
            <label className="block">الخط<select className={inp} value={b.font || ''} onChange={(e) => setB({ font: e.target.value || undefined })}>{FONTS.map(([v, n]) => <option key={n} value={v}>{n}</option>)}</select></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={!!b.hidden} onChange={(e) => setB({ hidden: e.target.checked })} /> إخفاء هذا القسم</label>
            <div className="flex gap-2"><button type="button" className="px-2 py-1 rounded bg-slate-100 cursor-pointer" onClick={() => setB({ dx: 0, dy: 0 })}>إعادة المكان</button><button type="button" className="px-2 py-1 rounded bg-slate-100 cursor-pointer" onClick={() => setSel(null)}>إلغاء التحديد</button></div>
          </>)}
        </div>
        <div className="space-y-1.5 border-t pt-2">
          <div className="font-black">خط القائمة كلها</div>
          <select className={inp} value={dz.font || ''} onChange={(e) => setDz({ ...dz, font: e.target.value || undefined })}>{FONTS.map(([v, n]) => <option key={n} value={v}>{n}</option>)}</select>
        </div>
        <div className="space-y-1.5 border-t pt-2">
          <div className="font-black">الصور</div>
          <label className="block">شعار صغير في الترويسة<input type="file" accept="image/*" onChange={pick('logo', 300)} className="block mt-1" /></label>
          {dz.logo && <button type="button" className="underline cursor-pointer" onClick={() => setDz({ ...dz, logo: undefined })}>حذف الشعار</button>}
          <label className="block">صورة ترويسة كاملة<input type="file" accept="image/*" onChange={pick('headerImage', 1200)} className="block mt-1" /></label>
          {dz.headerImage && (<>
            <label className="flex items-center gap-2"><input type="checkbox" checked={!!dz.headerImageOnly} onChange={(e) => setDz({ ...dz, headerImageOnly: e.target.checked })} /> استبدال الترويسة كاملة بهذه الصورة</label>
            <button type="button" className="underline cursor-pointer" onClick={() => setDz({ ...dz, headerImage: undefined, headerImageOnly: false })}>حذف الصورة</button>
          </>)}
        </div>
        <div className="border-t pt-2"><PrintTotalsOrderSetting /><p className="text-[10px] text-slate-500 mt-1">ترتيب صفوف المجاميع يُحفظ فوراً.</p></div>
        <button type="button" data-testid="design-reset" className={`w-full py-2 rounded-lg border font-black cursor-pointer ${armed ? 'bg-rose-600 text-white border-rose-700' : 'bg-rose-50 text-rose-700 border-rose-200'}`} onClick={() => {
          if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 4000); return; }
          const d = defaultTotalsLayout(); updateSettings({ invoiceDesign: {}, invoiceTotalsLayout: { order: d.order, hidden: d.hidden } });
          setDz({}); setSel(null); setArmed(false);
        }}>{armed ? 'اضغط مرة ثانية للتأكيد: يرجع كل شيء للافتراضي' : '↺ إعادة تعيين كل التصميم للافتراضي'}</button>
        <p className="text-[10px] text-slate-500">يمسح المواضع والألوان والخطوط والصور والنصوص وترتيب الأعمدة والمجاميع، ويحفظ ذلك فوراً.</p>
      </div>
    </>
  );
};

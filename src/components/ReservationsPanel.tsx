import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { changeReservationStatus, refreshReservations, reservedByProduct, updateReservationMeta, useReservations, type Reservation, type ReservationMeta } from '../utils/reservations';
import { similarCustomers, phoneKey } from '../utils/similar';
import { normalizeWaPhone } from '../utils/whatsapp';
import { tgNotify } from '../utils/telegram';
import InvoicePrintModal from './InvoicePrintModal';
import { SearchSelect } from './SearchSelect';

type Tab = 'approval' | 'prep' | 'done' | 'all' | 'companies';
const ST: Record<string, [string, string]> = {
  new: ['بانتظار الموافقة', 'bg-amber-100 text-amber-800'], accepted: ['بانتظار التجهيز', 'bg-sky-100 text-sky-800'], ready: ['تم التجهيز', 'bg-emerald-600 text-white'],
  invoiced: ['فُوتر', 'bg-slate-100 text-slate-600'], rejected: ['مرفوض', 'bg-rose-100 text-rose-700'], cancelled: ['ملغى', 'bg-slate-100 text-slate-500'],
};
const CARD: Record<string, string> = { new: 'border-amber-300 bg-amber-50/40', accepted: 'border-sky-300 bg-sky-50/40', ready: 'border-emerald-400 bg-emerald-50', rejected: 'border-slate-200 opacity-70', cancelled: 'border-slate-200 opacity-70', invoiced: 'border-slate-200' };
const esc = (s: string) => String(s || '');
const inp = 'w-full px-2.5 py-2 border border-slate-300 rounded-lg text-sm bg-white text-slate-900';

export default function ReservationsPanel({ owner, inline, bar }: { owner: string; inline?: boolean; bar?: boolean }) {
  const { products, customers, settings, updateSettings, currentUser, featureOn, applyStockChanges, openReservationInDraft, formatMoney, createInvoice } = useApp() as any;
  const { list, error } = useReservations();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('approval');
  const [busy, setBusy] = useState('');
  const [confirmR, setConfirmR] = useState<Reservation | null>(null);
  const [prepR, setPrepR] = useState<Reservation | null>(null);
  const [preview, setPreview] = useState<{ r: Reservation; auto?: boolean; text?: string } | null>(null);
  const [toast, setToast] = useState('');
  const m = (n: number) => (formatMoney ? formatMoney(n) : String(n));
  const reps: any[] = (settings.salesReps || []).filter((x: any) => x.isActive !== false);
  const companies: { id: string; name: string }[] = settings.deliveryCompanies || [];
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 5000); };
  // الزبون المربوط بالحجز: لا نثق بما في بيانات الحجز البعيدة (يعدّلها من يملك مفتاح السحابة). نعتمد ما أكّده صاحب المحل على هذا الجهاز،
  // وإلا الزبون الذي يطابق هاتفه هاتف الحجز الأصلي. غير ذلك لا يُربط بأحد.
  const LK = 'rsv_cust_v1';
  const readBind = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LK) || '{}') || {}; } catch { return {}; } };
  const saveBind = (rid: string, cid: string) => { try { const b = readBind(); if (cid) b[rid] = cid; else delete b[rid]; const ks = Object.keys(b); if (ks.length > 500) ks.slice(0, ks.length - 500).forEach(k => delete b[k]); localStorage.setItem(LK, JSON.stringify(b)); } catch {} };
  const trustedCid = (r: Reservation): string | undefined => {
    const loc = readBind()[r.id];
    if (loc && customers.find((x: any) => x.id === loc)) return loc;
    const mc = r.meta?.customerId; const c = mc ? customers.find((x: any) => x.id === mc) : null;
    if (c && phoneKey(c.phone || '') && phoneKey(c.phone || '') === phoneKey(r.cust_phone || '')) return c.id;
    return undefined;
  };

  const groups = useMemo(() => ({
    approval: list.filter(r => r.status === 'new'), prep: list.filter(r => r.status === 'accepted'), done: list.filter(r => r.status === 'ready'),
    all: [...list].sort((a, b) => b.created_at.localeCompare(a.created_at)),
  }), [list]);
  const fresh = groups.approval.length + groups.prep.length; // حجوزات تنتظر عملاً: قبول أو تجهيز
  const cName = (r: Reservation) => r.meta?.cust?.name || r.cust_name || 'زبون';
  const cPhone = (r: Reservation) => r.meta?.cust?.phone || r.cust_phone || '';

  const deduct = (r: Reservation, sign: 1 | -1, note: string) => applyStockChanges((r.items || []).filter(i => products.some((p: any) => p.id === i.id)).map(i => ({ id: i.id, delta: sign * (Number(i.qty) || 0), note })));
  const setMeta = async (r: Reservation, meta: ReservationMeta) => { try { await updateReservationMeta(owner, r.id, meta); } catch { say('تعذّر حفظ التعديل في السحابة'); } await refreshReservations(); };
  const setStatus = async (r: Reservation, from: string[], to: string): Promise<boolean> => {
    setBusy(r.id);
    try { const ok = await changeReservationStatus(owner, r.id, from, to); if (!ok) say('تغيّرت حالة هذا الطلب من جهاز آخر. تم التحديث.'); await refreshReservations(); setBusy(''); return ok; }
    catch { say('تعذّر الاتصال بالسحابة'); setBusy(''); return false; }
  };

  // ===== فاتورة افتراضية بنفس تنسيق قائمة البيع للمعاينة/الطباعة/واتساب =====
  const toInvoice = (r: Reservation): any => {
    const tc = trustedCid(r); const c = tc ? customers.find((x: any) => x.id === tc) : null;
    const credit = r.meta?.saleType === 'credit';
    const items = (r.items || []).map((i: any) => { const p = products.find((x: any) => x.id === i.id); return { productId: i.id, productName: i.name, code: i.barcode || p?.code || '', unit: p?.unit || 'قطعة', priceType: 'retail', unitType: 'piece', costPrice: p?.costPrice || 0, unitPrice: i.price, quantity: i.qty, total: i.price * i.qty }; });
    return { id: 'rsv_' + r.id, invoiceNumber: 'طلب-' + r.id.slice(0, 4).toUpperCase(), type: credit ? 'credit' : 'direct', customerId: c?.id, customerName: cName(r), customerPhone: cPhone(r), items, subtotal: r.total, discount: 0, total: r.total, paidAmount: 0, remainingAmount: r.total, previousDebt: c?.totalDebt || 0, currentTotalDebt: (c?.totalDebt || 0) + (credit ? r.total : 0), status: 'unpaid', notes: r.meta?.note2 || r.note || '', date: r.created_at, totalCost: 0, netProfit: 0, salesRepName: r.meta?.repName, showRepOnInvoice: !!r.meta?.repName };
  };
  // تيليجرام يقرأ HTML: نهرّب النص (أسماء المواد والملاحظة تأتي من الزبون) قبل الإرسال. واتساب يبقى نصًا عاديًا
  const tgSafe = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const confirmText = (r: Reservation, note2: string) => {
    const lines = (r.items || []).map((i, n) => `${n + 1}) ${i.name} × ${i.qty} = ${m(i.price * i.qty)}`);
    return [`✅ تم تأكيد طلبك — ${settings.storeName || ''}`, '', ...lines, '', `المجموع: ${m(r.total)}`, note2 ? `\n📝 ${note2}` : ''].join('\n').trim();
  };

  // ===== قبول بعد تأكيد المعلومات =====
  const accept = async (r: Reservation, f: { name: string; phone: string; address: string; customerId: string; note2: string; sendTg: boolean; sendWa: boolean }) => {
    const short = (r.items || []).filter(i => { const p = products.find((x: any) => x.id === i.id); return p && p.stock < i.qty; }).map(i => i.name);
    // سعر أقل بكثير من سعر المادة عندك (الوحدات الأكبر كالدزينة والكرتون أغلى دائمًا للوحدة): قد يكون الحجز معدّلًا
    const cheap = (r.items || []).filter(i => { const p = products.find((x: any) => x.id === i.id); if (!p) return false; const lo = Math.min(Number(p.retailPrice) || 0, Number(p.wholesalePrice) || Number(p.retailPrice) || 0); return lo > 0 && i.price < lo * 0.6; }).map(i => i.name);
    if (cheap.length && !confirm(`سعر أقل بكثير من سعر المادة عندك في: ${cheap.join('، ')}\nراجع الأسعار قبل القبول. هل تقبل الطلب؟`)) return;
    if (short.length && !confirm(`الكمية المتوفرة أقل من المطلوب في: ${short.join('، ')}\nهل تقبل الطلب رغم ذلك؟`)) return;
    const ok = await setStatus(r, ['new'], 'accepted'); if (!ok) { setConfirmR(null); return; }
    saveBind(r.id, f.customerId || '');
    deduct(r, -1, `طلب زبون (${f.name || r.id.slice(0, 4)})`);
    const meta: ReservationMeta = { customerId: f.customerId || undefined, cust: { name: f.name, phone: f.phone, address: f.address }, note2: f.note2 || undefined, acceptedAt: new Date().toISOString() };
    const r2: Reservation = { ...r, meta: { ...(r.meta || {}), ...meta } };
    await setMeta(r, meta); setConfirmR(null);
    const text = confirmText(r2, f.note2); const sent: string[] = [];
    const tgs = settings.telegram;
    if (f.sendTg && f.customerId && featureOn('enableTelegram') && tgs?.secret && currentUser?.uid) {
      try { const x: any = await tgNotify({ storeUid: currentUser.uid, secret: tgs.secret, customerId: f.customerId, customerText: tgSafe(text) }); if (Number(x?.sent) > 0) { sent.push('تليجرام'); void updateReservationMeta(owner, r.id, { sentTg: true }); } } catch {}
    }
    if (sent.length) say(`✓ أُرسل التأكيد عبر ${sent.join(' و')}`);
    if (f.sendWa && normalizeWaPhone(f.phone)) setPreview({ r: r2, auto: true, text });
  };

  // عند التجهيز تُسجَّل قائمة بيع حقيقية (تظهر في السجل وتضيف الدين للآجل). المخزون خُصم عند القبول فلا يُخصم ثانية.
  const makeSale = (r: Reservation, f: any): ReservationMeta => {
    if (r.meta?.invoiceId || r.meta?.inPos) return {};
    try {
      const credit = f.saleType === 'credit';
      const cid = trustedCid(r);
      const items = (r.items || []).map((i: any) => { const p = products.find((x: any) => x.id === i.id); return { productId: i.id, productName: i.name, code: i.barcode || p?.code || '', unit: p?.unit || 'قطعة', priceType: 'retail', unitType: 'piece', costPrice: p?.costPrice || 0, unitPrice: i.price, quantity: i.qty, total: i.price * i.qty, subtotal: i.price * i.qty, discount: 0 }; });
      const inv = createInvoice({ type: credit ? 'credit' : 'direct', customerId: cid || undefined, customerName: cName(r), customerPhone: cPhone(r), items, discount: 0, paidAmount: credit ? 0 : r.total, notes: r.meta?.note2 || r.note || 'من طلب زبون', salesRepId: [f.repId, r.meta?.repId].find((x: any) => x && reps.some((y: any) => y.id === x)) || undefined, skipStock: true, reservationId: r.id } as any);
      if (credit && !cid) say('تنبيه: الطلب آجل لكن غير مربوط بزبون مسجل، لذلك لم يُضف دين على أي حساب');
      else say(`✓ سُجّلت القائمة ${inv.invoiceNumber} في سجل القوائم${credit ? ' وأُضيف الدين على الزبون' : ''}`);
      return { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber };
    } catch { say('تعذّر تسجيل قائمة البيع للطلب'); return {}; }
  };

  // الطلب نُسخ لنقطة البيع وبِيع من هناك: هنا تتغير الحالة فقط إلى «تم التجهيز» (بلا قائمة جديدة ولا خصم مخزون)
  const quickReady = async (r: Reservation) => {
    const ok = await setStatus(r, ['accepted'], 'ready');
    if (ok) await setMeta(r, { readyAt: new Date().toISOString() });
  };

  const toPOS = async (r: Reservation) => {
    const inv = toInvoice(r);
    openReservationInDraft(inv.items, cName(r), cPhone(r), inv.notes || undefined, { saleType: r.meta?.saleType === 'credit' ? 'credit' : 'direct', selectedCustomerId: trustedCid(r) || '', selectedSalesRepId: (reps.some((y: any) => y.id === r.meta?.repId) ? r.meta?.repId : '') || '' });
    if (!r.meta?.inPos) { deduct(r, 1, 'نسخ الطلب إلى نقطة البيع (يُخصم عند البيع)'); await setMeta(r, { inPos: true }); }
    setOpen(false); window.dispatchEvent(new CustomEvent('mufakir:goto', { detail: 'pos' }));
  };

  const body = (r: Reservation) => {
    const mt = r.meta || {}; const stc = ST[r.status] || [r.status, ''];
    return (
      <div key={r.id} className={`border-2 rounded-2xl p-3 space-y-2 text-sm ${CARD[r.status] || ''}`} data-testid={'rsv-card-' + r.status}>
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div><b className="text-base">{cName(r)}</b> {cPhone(r) && <span className="text-slate-500 text-xs">· {cPhone(r)}</span>}
            <div className="text-[11px] text-slate-500">{new Date(r.created_at).toLocaleString('ar-IQ')}{r.code && ` · رمز ${r.code}`}{(mt.cust?.address || r.cust_address) && ` · ${mt.cust?.address || r.cust_address}`}</div></div>
          <div className="flex gap-1 flex-wrap justify-end">
            <span className={`text-[11px] font-black px-2.5 py-1 rounded-full ${stc[1]}`}>{r.status === 'ready' ? '✓ ' : ''}{stc[0]}</span>
            {mt.saleType && <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${mt.saleType === 'credit' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-800'}`}>{mt.saleType === 'credit' ? 'آجل (دين)' : 'نقدي'}</span>}
            {mt.repName && <span className="text-[11px] font-bold px-2 py-1 rounded-full bg-indigo-100 text-indigo-700">بيد مندوب: {mt.repName}</span>}
            {mt.inPos && <span className="text-[11px] font-bold px-2 py-1 rounded-full bg-violet-100 text-violet-700">في نقطة البيع</span>}
          </div>
        </div>
        <ul className="text-xs space-y-0.5 bg-white/70 rounded-lg p-2">{(r.items || []).map((i, n) => <li key={n} className="flex justify-between"><span>{i.name} × <b>{i.qty}</b></span><span>{m(i.price * i.qty)}</span></li>)}</ul>
        {r.note && <div className="text-xs bg-amber-50 text-amber-800 rounded p-1.5">📝 ملاحظة الزبون: {r.note}</div>}
        {mt.note2 && <div className="text-xs bg-sky-50 text-sky-800 rounded p-1.5">📌 ملاحظة المتجر: {mt.note2}</div>}
        {r.status === 'ready' && (
          <div className="text-xs bg-white rounded-lg p-2 border border-emerald-200 space-y-0.5">
            {mt.invoiceNumber && <div>القائمة: <b>{mt.invoiceNumber}</b></div>}
            <div>المجهِّز: <b>{mt.preparedBy || '—'}</b>{mt.readyAt && <span className="text-slate-500"> · {new Date(mt.readyAt).toLocaleString('ar-IQ')}</span>}</div>
            <div>الوصول: <b>{mt.delivery?.method === 'rep' ? `بواسطة مندوب ${mt.repName || ''}` : mt.delivery?.method === 'company' ? `شركة توصيل: ${mt.delivery.companyName}${mt.delivery.empName ? ` — ${mt.delivery.empName}` : ''}${mt.delivery.empPhone ? ` (${mt.delivery.empPhone})` : ''}` : mt.delivery?.method === 'other' ? mt.delivery.custom : 'أخذها الزبون بيده'}</b></div>
          </div>)}
        {r.status === 'accepted' && (
          <div className="flex gap-2 flex-wrap items-center text-xs">
            <span className="font-bold text-slate-600">نوع البيع:</span>
            {(['cash', 'credit'] as const).map(t => <button key={t} onClick={() => setMeta(r, { saleType: t })} className={`px-2.5 py-1 rounded-lg font-bold border ${mt.saleType === t ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-300'}`}>{t === 'cash' ? 'نقدي' : 'آجل (دين)'}</button>)}
            {reps.length > 0 && <select data-testid="rsv-rep" value={mt.repId || ''} onChange={e => { const rp = reps.find(x => x.id === e.target.value); setMeta(r, { repId: rp?.id || '', repName: rp?.name || '' }); }} className="px-2 py-1 rounded-lg border border-slate-300 bg-white"><option value="">بدون مندوب</option>{reps.map(x => <option key={x.id} value={x.id}>مندوب: {x.name}</option>)}</select>}
          </div>)}
        <div className="flex items-center gap-1.5 flex-wrap"><b className="ml-auto text-base">{m(r.total)}</b>
          {r.status === 'new' && <><button disabled={busy === r.id} data-testid="res-accept" onClick={() => setConfirmR(r)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">مراجعة وقبول</button><button disabled={busy === r.id} onClick={() => setStatus(r, ['new'], 'rejected')} className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">رفض</button></>}
          {r.status === 'accepted' && <>
            <button onClick={() => setPreview({ r })} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold">👁️ معاينة</button>
            <button data-testid="res-cashier" disabled={busy === r.id} onClick={() => toPOS(r)} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold">📋 نسخ إلى نقطة البيع</button>
            {mt.inPos && <button data-testid="res-ready-pos" disabled={busy === r.id} title="الطلب بِيع من نقطة البيع: تغيير الحالة فقط" onClick={() => void quickReady(r)} className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-bold">تم التجهيز لنقطة البيع</button>}
            <button data-testid="res-ready" disabled={busy === r.id} onClick={() => setPrepR(r)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">تم التجهيز</button>
            <button disabled={busy === r.id} onClick={() => { if (confirm('إلغاء الطلب؟' + (mt.inPos ? '' : ' وإرجاع المواد للمخزن'))) void setStatus(r, ['accepted'], 'cancelled').then(ok => { if (ok && !mt.inPos) deduct(r, 1, 'إلغاء طلب'); }); }} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-bold">إلغاء</button></>}
          {r.status === 'ready' && <button onClick={() => setPreview({ r })} className="px-3 py-1.5 rounded-lg bg-white border text-xs font-bold">👁️ معاينة / طباعة</button>}
        </div>
      </div>
    );
  };

  const TABS: [Tab, string, number][] = [['approval', 'بانتظار الموافقة', groups.approval.length], ['prep', 'بانتظار التجهيز', groups.prep.length], ['done', 'تم التجهيز', groups.done.length], ['all', 'الكل (زمنياً)', groups.all.length], ['companies', '🚚 شركات التوصيل', companies.length]];
  const shown = tab === 'companies' ? [] : groups[tab as 'approval'];

  return (
    <>
      <button data-testid="reservations-btn" onClick={() => { setOpen(true); void refreshReservations(); }} className={bar ? "px-2 py-1 text-xs font-bold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 cursor-pointer" : inline ? "px-3 py-2 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-2 cursor-pointer" : "fixed bottom-4 left-4 z-[80] px-4 py-2.5 rounded-full bg-indigo-600 text-white font-black text-sm shadow-xl flex items-center gap-2 cursor-pointer"}>
        📥 الحجوزات{fresh > 0 && <span data-testid="reservations-badge" className="bg-rose-500 rounded-full px-2 text-xs">{fresh}</span>}
      </button>
      {open && (
        <div className="fixed inset-0 z-[120] bg-black/50 flex items-center justify-center p-3" onClick={() => setOpen(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col shadow-2xl" dir="rtl" onClick={e => e.stopPropagation()} data-testid="reservations-panel">
            <div className="bg-gradient-to-l from-indigo-700 to-violet-600 text-white p-4 flex items-center justify-between">
              <div><div className="font-black text-lg">📥 حجوزات الزبائن</div><div className="text-[11px] opacity-80">من قارئ الأسعار الأونلاين — تُحاسَب في الكاشير أو حاسبة المبيعات</div></div>
              <span className="flex items-center gap-3"><button onClick={() => void refreshReservations()} className="text-lg">🔄</button><button onClick={() => setOpen(false)} className="text-lg">✕</button></span>
            </div>
            <div className="flex gap-1.5 p-2 overflow-x-auto bg-slate-50 border-b">
              {TABS.map(([id, label, n]) => <button key={id} data-testid={'rsv-tab-' + id} onClick={() => setTab(id)} className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 ${tab === id ? 'bg-indigo-600 text-white shadow' : 'bg-white border text-slate-600'}`}>{label}{n > 0 && <span className={`rounded-full px-1.5 text-[10px] ${tab === id ? 'bg-white/25' : 'bg-slate-200'}`}>{n}</span>}</button>)}
            </div>
            <div className="p-3 space-y-3 overflow-auto">
              {error && <div className="text-xs text-rose-600">تعذّر الجلب: {error}</div>}
              {tab !== 'companies' && shown.map(body)}
              {tab !== 'companies' && !shown.length && <p className="text-center text-slate-400 text-sm p-8">لا توجد حجوزات هنا.</p>}
              {tab === 'companies' && <Companies list={list} companies={companies} save={(c: any) => updateSettings({ deliveryCompanies: c })} m={m} />}
            </div>
          </div>
        </div>)}
      {toast && <div className="fixed bottom-20 left-4 z-[200] bg-emerald-700 text-white text-xs font-bold px-4 py-2 rounded-xl shadow-xl">{toast}</div>}
      {confirmR && <ConfirmModal r={confirmR} customers={customers} settings={settings} tgOn={featureOn('enableTelegram') && !!settings.telegram?.secret} onClose={() => setConfirmR(null)} onOk={(f: any) => accept(confirmR, f)} m={m} />}
      {prepR && <PrepareModal r={prepR} list={list} reps={reps} companies={companies} addCompany={(name: string) => { const c = { id: 'dc_' + Date.now().toString(36), name }; updateSettings({ deliveryCompanies: [...companies, c] }); return c; }} onClose={() => setPrepR(null)}
        onOk={async (f: any) => { const r = prepR; setPrepR(null); const ok = await setStatus(r, ['accepted'], 'ready'); if (ok) await setMeta(r, { ...f, readyAt: new Date().toISOString(), ...makeSale(r, f) }); }} />}
      {preview && <InvoicePrintModal invoice={toInvoice(preview.r)} reservationMode autoWhatsApp={preview.auto} whatsappText={preview.text} onClose={() => setPreview(null)} />}
    </>
  );
}

function ConfirmModal({ r, customers, settings, tgOn, onClose, onOk, m }: any) {
  const byCode = r.code ? customers.find((c: any) => c.reserveCode === r.code) : null;
  const [name, setName] = useState(byCode?.name || r.cust_name || '');
  const [phone, setPhone] = useState(byCode?.phone || r.cust_phone || '');
  const [address, setAddress] = useState(byCode?.address || r.cust_address || '');
  const [cid, setCid] = useState<string>(byCode?.id || '');
  const [note2, setNote2] = useState('');
  const [sendTg, setSendTg] = useState(settings.rsvMsgTelegram !== false);
  const [sendWa, setSendWa] = useState(settings.rsvMsgWhatsApp !== false);
  const byPhone = phoneKey(phone).length >= 7 ? customers.filter((c: any) => phoneKey(c.phone) === phoneKey(phone) || phoneKey(c.whatsappPhone) === phoneKey(phone)) : [];
  const sim = !cid ? similarCustomers(name, customers).filter((c: any) => !byPhone.some((b: any) => b.id === c.id)) : [];
  const linked = cid ? customers.find((c: any) => c.id === cid) : null;
  const pick = (c: any) => { setCid(c.id); setName(c.name); setPhone(c.phone || phone); setAddress(c.address || address); };
  return (
    <div className="fixed inset-0 z-[150] bg-black/60 flex items-center justify-center p-3" dir="rtl" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md max-h-[92vh] overflow-auto p-4 space-y-3" onClick={e => e.stopPropagation()} data-testid="rsv-confirm">
        <div className="font-black text-base">تأكيد معلومات الطلب قبل القبول</div>
        {linked ? <div className="text-xs bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-lg p-2 flex justify-between"><span>✓ مرتبط بالزبون المعرّف: <b>{linked.name}</b>{linked.totalDebt > 0 && <> · دينه {m(linked.totalDebt)}</>}</span><button className="underline" onClick={() => setCid('')}>فك الربط</button></div>
          : <div className="text-xs bg-amber-50 border border-amber-300 text-amber-800 rounded-lg p-2">زبون غير معرّف — اختر من الاقتراحات أو أكمل كزبون جديد.</div>}
        <label className="text-xs font-bold block">الاسم<input data-testid="rc-name" className={inp} value={name} onChange={e => { setName(e.target.value); if (cid) setCid(''); }} /></label>
        {sim.length > 0 && <div className="flex gap-1.5 flex-wrap items-center text-xs" data-testid="rc-similar"><span className="text-slate-500">أسماء مشابهة:</span>{sim.map((c: any) => <button key={c.id} onClick={() => pick(c)} className="px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">{c.name}</button>)}</div>}
        <label className="text-xs font-bold block">الهاتف<input data-testid="rc-phone" className={inp} value={phone} onChange={e => { setPhone(e.target.value); if (cid) setCid(''); }} dir="ltr" /></label>
        {!cid && byPhone.length > 0 && <div className="flex gap-1.5 flex-wrap items-center text-xs" data-testid="rc-byphone">{byPhone.map((c: any) => <button key={c.id} onClick={() => pick(c)} className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 font-bold">معرّف: {c.name} — اضغط لملء بياناته</button>)}</div>}
        <label className="text-xs font-bold block">العنوان<input className={inp} value={address} onChange={e => setAddress(e.target.value)} /></label>
        {linked?.notes && <div className="text-[11px] bg-slate-50 rounded p-1.5 text-slate-600">ملاحظات الزبون المحفوظة: {linked.notes}</div>}
        <label className="text-xs font-bold block">ملاحظة خاصة بهذا الطلب (تُرسل للزبون)<textarea data-testid="rc-note" className={inp} rows={2} placeholder="مثال: ستصلك غداً أو بعد غد" value={note2} onChange={e => setNote2(e.target.value)} /></label>
        <div className="space-y-1.5 rounded-xl bg-slate-50 p-2.5 text-xs">
          <div className="font-bold text-slate-700">إرسال رسالة التأكيد</div>
          <label className={`flex items-center gap-2 ${tgOn && cid ? '' : 'opacity-50'}`}><input type="checkbox" disabled={!(tgOn && cid)} checked={sendTg && tgOn && !!cid} onChange={e => setSendTg(e.target.checked)} />تليجرام تلقائياً {!cid ? '(يلزم زبون معرّف ومربوط)' : ''}</label>
          <label className={`flex items-center gap-2 ${normalizeWaPhone(phone) ? '' : 'opacity-50'}`}><input type="checkbox" disabled={!normalizeWaPhone(phone)} checked={sendWa && !!normalizeWaPhone(phone)} onChange={e => setSendWa(e.target.checked)} />واتساب (تظهر نافذة القائمة PDF لتضغط إرسال)</label>
        </div>
        <div className="flex gap-2"><button data-testid="rc-ok" onClick={() => onOk({ name: name.trim(), phone: phone.trim(), address: address.trim(), customerId: cid, note2: note2.trim(), sendTg: sendTg && tgOn && !!cid, sendWa: sendWa && !!normalizeWaPhone(phone) })} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-black text-sm">قبول الطلب</button><button onClick={onClose} className="px-4 rounded-xl bg-slate-100 font-bold text-sm">رجوع</button></div>
      </div>
    </div>
  );
}

function PrepareModal({ r, list, reps, companies, addCompany, onClose, onOk }: any) {
  const mt = r.meta || {};
  const [by, setBy] = useState(() => { try { return localStorage.getItem('rsv_preparer') || ''; } catch { return ''; } });
  const [method, setMethod] = useState<'hand' | 'rep' | 'company' | 'other'>(mt.repId ? 'rep' : 'hand');
  const [repId, setRepId] = useState<string>(mt.repId || '');
  const [companyId, setCompanyId] = useState('');
  const [newCo, setNewCo] = useState('');
  const [empName, setEmpName] = useState(''); const [empPhone, setEmpPhone] = useState('');
  const [custom, setCustom] = useState('');
  const [saleType, setSaleType] = useState<'cash' | 'credit'>(mt.saleType || 'cash');
  const co = companies.find((c: any) => c.id === companyId);
  const simCo = !companyId ? similarCustomers(newCo, companies, 4) : [];
  // موظفو التوصيل السابقون (من الحجوزات الجاهزة) — للشركة المختارة أو كلها
  const pastEmps: { name: string; phone: string }[] = (() => {
    const seen = new Map<string, { name: string; phone: string }>();
    (list || []).forEach((x: any) => { const d = x.meta?.delivery; if (d?.method === 'company' && d.empName && (!companyId || d.companyId === companyId) && !seen.has(d.empName)) seen.set(d.empName, { name: d.empName, phone: d.empPhone || '' }); });
    return Array.from(seen.values());
  })();
  const simEmp = empName.trim().length >= 2 ? similarCustomers(empName, pastEmps, 4).filter(e => e.name !== empName.trim()) : [];
  const valid = by.trim() && (method !== 'rep' || repId) && (method !== 'company' || (co || newCo.trim())) && (method !== 'other' || custom.trim());
  const go = () => {
    let company = co; if (method === 'company' && !company && newCo.trim()) company = addCompany(newCo.trim());
    const rp = reps.find((x: any) => x.id === repId);
    try { localStorage.setItem('rsv_preparer', by.trim()); } catch {}
    onOk({ saleType, preparedBy: by.trim(), ...(method === 'rep' && rp ? { repId: rp.id, repName: rp.name } : {}), delivery: { method, ...(method === 'company' ? { companyId: company.id, companyName: company.name, empName: empName.trim(), empPhone: empPhone.trim() } : {}), ...(method === 'other' ? { custom: custom.trim() } : {}) } });
  };
  const Opt = ({ id, label }: any) => <button type="button" onClick={() => setMethod(id)} className={`px-3 py-2 rounded-xl text-xs font-bold border ${method === id ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'}`}>{label}</button>;
  return (
    <div className="fixed inset-0 z-[150] bg-black/60 flex items-center justify-center p-3" dir="rtl" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md max-h-[92vh] overflow-auto p-4 space-y-3" onClick={e => e.stopPropagation()} data-testid="rsv-prepare">
        <div className="font-black text-base">✅ تم التجهيز — {r.meta?.cust?.name || r.cust_name}</div>
        <label className="text-xs font-bold block">اسم المجهِّز<input data-testid="pp-by" className={inp} value={by} onChange={e => setBy(e.target.value)} /></label>
        <div className="text-xs font-bold">نوع البيع</div>
        <div className="flex gap-2">{(['cash', 'credit'] as const).map(t => <button key={t} type="button" onClick={() => setSaleType(t)} className={`px-3 py-2 rounded-xl text-xs font-bold border ${saleType === t ? 'bg-slate-800 text-white' : 'bg-white border-slate-300'}`}>{t === 'cash' ? 'نقدي' : 'آجل (دين)'}</button>)}</div>
        <div className="text-xs font-bold">كيف وصلت للزبون؟</div>
        <div className="flex gap-1.5 flex-wrap"><Opt id="hand" label="أخذها الزبون بيده" />{reps.length > 0 && <Opt id="rep" label="بواسطة مندوب" />}<Opt id="company" label="شركة توصيل" /><Opt id="other" label="أخرى…" /></div>
        {method === 'rep' && <SearchSelect testId="pp-rep" className={inp} value={repId} onChange={setRepId} emptyLabel="اختر المندوب" options={reps.map((x: any) => ({ value: x.id, label: x.name }))} />}
        {method === 'company' && <div className="space-y-2 rounded-xl bg-slate-50 p-2.5">
          <SearchSelect testId="pp-co" className={inp} value={companyId} onChange={setCompanyId} emptyLabel="— اختر شركة —" options={companies.map((c: any) => ({ value: c.id, label: c.name }))} />
          {!companyId && <input data-testid="pp-newco" className={inp} placeholder="أو أضف شركة توصيل جديدة (تُحفظ في القائمة)" value={newCo} onChange={e => setNewCo(e.target.value)} />}
          {simCo.length > 0 && <div data-testid="pp-sim-co" className="text-[11px] bg-amber-50 border border-amber-300 rounded-lg p-1.5">💡 هل تقصد شركة موجودة؟ {simCo.map((c: any) => <button key={c.id} type="button" onClick={() => { setCompanyId(c.id); setNewCo(''); }} className="mx-0.5 px-2 py-0.5 rounded-full bg-white border border-amber-400 font-bold">{c.name}</button>)}</div>}
          <div className="grid grid-cols-2 gap-2"><input data-testid="pp-emp" className={inp} placeholder="اسم الموظف الذي أخذها" value={empName} onChange={e => setEmpName(e.target.value)} /><input className={inp} placeholder="رقمه" dir="ltr" value={empPhone} onChange={e => setEmpPhone(e.target.value)} /></div>
          {simEmp.length > 0 && <div data-testid="pp-sim-emp" className="text-[11px] bg-amber-50 border border-amber-300 rounded-lg p-1.5">💡 موظفون سابقون: {simEmp.map(e => <button key={e.name} type="button" onClick={() => { setEmpName(e.name); setEmpPhone(e.phone); }} className="mx-0.5 px-2 py-0.5 rounded-full bg-white border border-amber-400 font-bold">{e.name}{e.phone ? ` · ${e.phone}` : ''}</button>)}</div>}</div>}
        {method === 'other' && <input className={inp} placeholder="اكتب طريقة الوصول" value={custom} onChange={e => setCustom(e.target.value)} />}
        <div className="flex gap-2"><button data-testid="pp-ok" disabled={!valid} onClick={go} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-black text-sm disabled:opacity-40">تأكيد التجهيز</button><button onClick={onClose} className="px-4 rounded-xl bg-slate-100 font-bold text-sm">رجوع</button></div>
      </div>
    </div>
  );
}

function Companies({ list, companies, save, m }: any) {
  const [name, setName] = useState('');
  const sent = list.filter((r: Reservation) => r.meta?.delivery?.method === 'company');
  return (
    <div className="space-y-3" data-testid="rsv-companies">
      <div className="flex gap-2"><input className={inp} placeholder="اسم شركة توصيل جديدة" value={name} onChange={e => setName(e.target.value)} /><button onClick={() => { if (name.trim()) { save([...companies, { id: 'dc_' + Date.now().toString(36), name: name.trim() }]); setName(''); } }} className="px-4 rounded-lg bg-indigo-600 text-white text-sm font-bold whitespace-nowrap">➕ إضافة</button></div>
      {companies.map((c: any) => { const rs = sent.filter((r: Reservation) => r.meta?.delivery?.companyId === c.id).sort((a: Reservation, b: Reservation) => String(b.meta?.readyAt || b.created_at).localeCompare(String(a.meta?.readyAt || a.created_at)));
        return (
          <div key={c.id} className="border rounded-2xl p-3 bg-white">
            <div className="flex justify-between items-center mb-2"><b>🚚 {c.name} <span className="text-xs font-normal text-slate-500">({rs.length} قائمة)</span></b><button onClick={() => { if (confirm('حذف الشركة من القائمة؟ (سجل قوائمها يبقى)')) save(companies.filter((x: any) => x.id !== c.id)); }} className="text-rose-600 text-xs">حذف</button></div>
            {rs.map((r: Reservation) => <div key={r.id} className="text-xs border-t py-1.5 flex justify-between gap-2 flex-wrap"><span>{new Date(r.meta?.readyAt || r.created_at).toLocaleDateString('ar-IQ')} · طلب-{r.id.slice(0, 4).toUpperCase()} · {r.meta?.cust?.name || r.cust_name}</span><span className="text-slate-600">{r.meta?.delivery?.empName || '—'} {r.meta?.delivery?.empPhone && `(${r.meta.delivery.empPhone})`} · <b>{m(r.total)}</b></span></div>)}
            {!rs.length && <div className="text-xs text-slate-400">لا قوائم بعد.</div>}
          </div>); })}
      {!companies.length && <p className="text-center text-slate-400 text-sm p-6">لم تُضف شركات توصيل بعد. تُضاف هنا أو عند اختيار «شركة توصيل» في نافذة التجهيز.</p>}
    </div>
  );
}

/** قسم «مواد محجوزة» في المخزن: الكمية المحجوزة فقط لكل مادة (لا المخزون كله) */
export function ReservedStockCard() {
  const { list } = useReservations();
  const map = reservedByProduct(list);
  const rows = [...map.entries()].filter(([, v]) => v.accepted > 0 || v.pending > 0);
  const [open, setOpen] = useState(true);
  if (!rows.length) return null;
  return (
    <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3" data-testid="reserved-stock">
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center justify-between text-sm font-black text-indigo-900"><span>📥 مواد محجوزة ({rows.length})</span><span>{open ? '▲' : '▼'}</span></button>
      {open && <table className="w-full text-xs mt-2 text-right"><thead><tr className="text-indigo-700"><th className="py-1">المادة</th><th>محجوز (مقبول)</th><th>بانتظار القبول</th></tr></thead>
        <tbody>{rows.map(([id, v]) => <tr key={id} className="border-t border-indigo-100"><td className="py-1">{v.name}</td><td className="font-bold">{v.accepted || '—'}</td><td>{v.pending || '—'}</td></tr>)}</tbody></table>}
    </div>
  );
}

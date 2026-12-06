import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { changeReservationStatus, refreshReservations, reservedByProduct, useReservations, type Reservation } from '../utils/reservations';

const ST: Record<string, [string, string]> = {
  new: ['جديد', 'bg-amber-100 text-amber-800'], accepted: ['مقبول', 'bg-sky-100 text-sky-800'], ready: ['جاهز', 'bg-emerald-100 text-emerald-800'],
  invoiced: ['فُوتر', 'bg-slate-100 text-slate-600'], rejected: ['مرفوض', 'bg-rose-100 text-rose-700'], cancelled: ['ملغى', 'bg-slate-100 text-slate-500'],
};
const ACTIVE = ['new', 'accepted', 'ready'];

export default function ReservationsPanel({ owner }: { owner: string }) {
  const { products, applyStockChanges, openReservationInDraft, formatMoney } = useApp() as any;
  const { list, error } = useReservations();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState('');
  const m = (n: number) => (formatMoney ? formatMoney(n) : String(n));
  const active = list.filter(r => ACTIVE.includes(r.status));
  const fresh = list.filter(r => r.status === 'new').length;
  const shown = showAll ? list : active;

  const deduct = (r: Reservation, sign: 1 | -1, note: string) => applyStockChanges((r.items || []).filter(i => products.some((p: any) => p.id === i.id)).map(i => ({ id: i.id, delta: sign * (Number(i.qty) || 0), note })));
  const run = async (r: Reservation, from: string[], to: string, after?: () => void) => {
    setBusy(r.id);
    try { const ok = await changeReservationStatus(owner, r.id, from, to); if (ok) after?.(); else alert('تغيّرت حالة هذا الحجز من جهاز آخر. تم التحديث.'); } catch { alert('تعذّر الاتصال بالسحابة'); }
    await refreshReservations(); setBusy('');
  };
  const accept = (r: Reservation) => {
    const short = (r.items || []).filter(i => { const p = products.find((x: any) => x.id === i.id); return p && p.stock < i.qty; }).map(i => i.name);
    if (short.length && !confirm(`الكمية المتوفرة أقل من المطلوب في: ${short.join('، ')}\nهل تقبل الحجز رغم ذلك؟`)) return;
    void run(r, ['new'], 'accepted', () => deduct(r, -1, `حجز زبون (${r.cust_name || r.cust_phone || r.id.slice(0, 4)})`));
  };
  const toCashier = (r: Reservation) => {
    void run(r, ['accepted', 'ready'], 'invoiced', () => {
      deduct(r, 1, 'تحويل الحجز إلى قائمة في الكاشير'); // يُعاد المخزون لأن البيع في الكاشير سيخصمه
      const items = (r.items || []).map((i: any) => { const p = products.find((x: any) => x.id === i.id); return { productId: i.id, productName: i.name, code: i.barcode || p?.code || '', unit: p?.unit || 'قطعة', priceType: 'retail', unitType: 'piece', costPrice: p?.costPrice || 0, unitPrice: i.price, quantity: i.qty, total: i.price * i.qty }; });
      openReservationInDraft(items, r.cust_name, r.cust_phone, r.note || undefined);
      setOpen(false); window.dispatchEvent(new CustomEvent('mufakir:goto', { detail: 'pos' }));
    });
  };
  const print = (r: Reservation) => {
    const w = window.open('', '_blank', 'width=420,height=640'); if (!w) { alert('اسمح بالنوافذ المنبثقة للطباعة'); return; }
    const rows = (r.items || []).map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.name)}</td><td>${i.qty}</td><td>${m(i.price)}</td><td>${m(i.price * i.qty)}</td></tr>`).join('');
    w.document.write(`<html dir="rtl"><head><meta charset="utf-8"><title>حجز</title><style>body{font-family:Tahoma,sans-serif;font-size:13px;padding:12px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:4px;text-align:right}h3{margin:0 0 6px}</style></head><body><h3>حجز زبون</h3><div>الاسم: ${esc(r.cust_name)} — الهاتف: ${esc(r.cust_phone)}</div>${r.cust_address ? `<div>العنوان: ${esc(r.cust_address)}</div>` : ''}${r.note ? `<div>ملاحظة: ${esc(r.note)}</div>` : ''}<div>${new Date(r.created_at).toLocaleString('ar-IQ')}</div><br><table><tr><th>#</th><th>المادة</th><th>الكمية</th><th>السعر</th><th>المجموع</th></tr>${rows}</table><h3>المجموع: ${m(r.total)}</h3><button onclick="print()">طباعة</button></body></html>`); w.document.close();
  };

  return (
    <>
      <button data-testid="reservations-btn" onClick={() => { setOpen(true); void refreshReservations(); }} className="fixed bottom-4 left-4 z-[80] px-4 py-2.5 rounded-full bg-indigo-600 text-white font-black text-sm shadow-xl flex items-center gap-2 cursor-pointer">
        📥 الحجوزات{fresh > 0 && <span data-testid="reservations-badge" className="bg-rose-500 rounded-full px-2 text-xs">{fresh}</span>}
      </button>
      {open && (
        <div className="fixed inset-0 z-[120] bg-black/50 flex items-center justify-center p-3" onClick={() => setOpen(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-auto p-4 space-y-3" dir="rtl" onClick={e => e.stopPropagation()} data-testid="reservations-panel">
            <div className="flex items-center justify-between"><b>📥 حجوزات الزبائن</b>
              <span className="flex items-center gap-3 text-xs"><label className="flex items-center gap-1"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />السجل كاملاً</label><button onClick={() => void refreshReservations()}>🔄</button><button onClick={() => setOpen(false)}>✕</button></span></div>
            {error && <div className="text-xs text-rose-600">تعذّر الجلب: {error}</div>}
            {shown.map(r => { const [lab, cls] = ST[r.status] || [r.status, '']; return (
              <div key={r.id} className="border rounded-xl p-3 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2"><b>{r.cust_name || 'زبون'} {r.cust_phone && <span className="font-normal text-slate-500">· {r.cust_phone}</span>}</b><span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${cls}`}>{lab}</span></div>
                <div className="text-xs text-slate-500">{new Date(r.created_at).toLocaleString('ar-IQ')}{r.code && ` · رمز ${r.code}`}{r.cust_address && ` · ${r.cust_address}`}</div>
                <ul className="text-xs space-y-0.5">{(r.items || []).map((i, n) => <li key={n}>{i.name} × <b>{i.qty}</b> = {m(i.price * i.qty)}</li>)}</ul>
                {r.note && <div className="text-xs bg-amber-50 text-amber-800 rounded p-1.5">📝 {r.note}</div>}
                <div className="flex items-center gap-1.5 flex-wrap"><b className="ml-auto">{m(r.total)}</b>
                  {r.status === 'new' && <><button disabled={busy === r.id} data-testid="res-accept" onClick={() => accept(r)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">قبول (يخصم من المخزن)</button><button disabled={busy === r.id} onClick={() => run(r, ['new'], 'rejected')} className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">رفض</button></>}
                  {r.status === 'accepted' && <button disabled={busy === r.id} data-testid="res-ready" onClick={() => run(r, ['accepted'], 'ready')} className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-bold">تم التجهيز</button>}
                  {(r.status === 'accepted' || r.status === 'ready') && <><button disabled={busy === r.id} data-testid="res-cashier" onClick={() => toCashier(r)} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold">فتح في الكاشير</button><button disabled={busy === r.id} onClick={() => { if (confirm('إلغاء الحجز وإرجاع المواد للمخزن؟')) void run(r, ['accepted', 'ready'], 'cancelled', () => deduct(r, 1, 'إلغاء حجز')); }} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-bold">إلغاء</button></>}
                  <button onClick={() => print(r)} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold">🖨️ معاينة/طباعة</button>
                </div>
              </div>); })}
            {!shown.length && <p className="text-center text-slate-400 text-sm p-6">لا توجد حجوزات.</p>}
          </div>
        </div>)}
    </>
  );
}
const esc = (s: string) => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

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

import React, { useMemo, useState } from 'react';
import { Truck, Users, Plus, Search, Phone, Package, Wallet, Pencil, Trash2, FileText } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Supplier, SupplierTxn } from '../types';
import { owedTo, txnsOf, txnEffect, fmtDate, newId, todayIso } from '../utils/suppliers';
import { AiScanModal } from './AiScanModal';
import { useDeskMode } from '../utils/uiMode';
import { DeskActionBar } from './DeskActionBar';
import { SupplierReceiptsTab, SupplierProductSearch, EditReceiptModal } from './SupplierHistoryPanels';
import { SupplierReturnModal } from './SupplierReturnModal';
import VoucherPrint, { VoucherData } from './VoucherPrint';
import { SupplierFormModal, SupplierPaymentModal, ReceiveGoodsModal } from './SupplierModals';

/** الموردون: استلام البضاعة وتسجيل الدين علينا والتسديد، مع تبويب خاص بمندوبي الشركات */
export function SuppliersView() {
  const { settings, updateSettings, formatMoney, applyStockChanges, products } = useApp() as any;
  const deskUi = useDeskMode();
  const suppliers: Supplier[] = settings.suppliers || [];
  const txns: SupplierTxn[] = settings.supplierTxns || [];

  const [tab, setTab] = useState<'suppliers' | 'reps' | 'receipts'>('suppliers');
  const [supFilter, setSupFilter] = useState('');
  const [payFilter, setPayFilter] = useState<'all' | 'paid' | 'partial' | 'unpaid'>('all');
  const [openTxn, setOpenTxn] = useState<SupplierTxn | null>(null);
  const [q, setQ] = useState('');
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [formFor, setFormFor] = useState<Supplier | 'new' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [vPrint, setVPrint] = useState<VoucherData | null>(null);
  const [aiScanOpen, setAiScanOpen] = useState(false);
  const [receiveFor, setReceiveFor] = useState<Supplier | 'any' | null>(null);
  const [payFor, setPayFor] = useState<Supplier | null>(null);
  // نافذة حساب المورد/المندوب: تبويبات ومرشحات (مندوب + فترة)
  const [dTab, setDTab] = useState<'ledger' | 'receipts' | 'search'>('ledger');
  const [dRep, setDRep] = useState('');
  const [dFrom, setDFrom] = useState('');
  const [dTo, setDTo] = useState('');
  const [editTxn, setEditTxn] = useState<SupplierTxn | null>(null);
  const [returnTxn, setReturnTxn] = useState<SupplierTxn | null>(null);
  const openDetail = (id: string, rep = '') => { setDetailId(id); setDRep(rep); setDFrom(''); setDTo(''); setDTab('ledger'); };

  const saveAll = (nextSuppliers: Supplier[], nextTxns: SupplierTxn[]) => updateSettings({ suppliers: nextSuppliers, supplierTxns: nextTxns });

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return suppliers
      .map((s) => ({ s, owed: owedTo(s, txns) }))
      .filter(({ s, owed }) => {
        if (onlyDebt && owed <= 0) return false;
        if (!t) return true;
        return [s.company, s.name, s.phone, ...(s.reps || []).map((r) => r.name)].some((x) => (x || '').toLowerCase().includes(t));
      })
      .sort((a, b) => b.owed - a.owed || a.s.company.localeCompare(b.s.company));
  }, [suppliers, txns, q, onlyDebt]);

  const totalOwed = suppliers.reduce((sum, s) => sum + Math.max(0, owedTo(s, txns)), 0);
  const detail = suppliers.find((s) => s.id === detailId) || null;

  const repRows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const out: { key: string; name: string; phone?: string; company: string; supplier: Supplier; receipts: number; purchased: number; last?: string }[] = [];
    suppliers.forEach((s) => {
      (s.reps || []).forEach((r) => {
        const mine = txns.filter((x) => x.supplierId === s.id && x.type === 'purchase' && (x.repName || '').trim() === r.name.trim());
        out.push({
          key: s.id + r.id, name: r.name, phone: r.phone, company: s.company, supplier: s,
          receipts: mine.length, purchased: mine.reduce((a, x) => a + (Number(x.total) || 0), 0),
          last: mine.map((x) => x.date).sort().pop(),
        });
      });
    });
    return out.filter((r) => !t || [r.name, r.phone, r.company].some((x) => (x || '').toLowerCase().includes(t))).sort((a, b) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name));
  }, [suppliers, txns, q]);

  const receiptRows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return txns
      .filter((x) => x.type === 'purchase')
      .map((x) => {
        const sup = suppliers.find((s) => s.id === x.supplierId);
        const total = Number(x.total) || 0, paid = Math.min(total, Number(x.paid) || 0);
        const status: 'paid' | 'partial' | 'unpaid' = paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        return { t: x, sup, total, paid, rest: Math.max(0, total - paid), status };
      })
      .filter((r) => (!supFilter || r.t.supplierId === supFilter) && (payFilter === 'all' || r.status === payFilter))
      .filter((r) => !t || [r.sup?.company, r.t.repName, r.t.invoiceNo, ...(r.t.items || []).map((i) => i.name)].some((v) => (v || '').toLowerCase().includes(t)))
      .sort((a, b) => (b.t.date + b.t.createdAt).localeCompare(a.t.date + a.t.createdAt));
  }, [txns, suppliers, q, supFilter, payFilter]);

  const deleteSupplier = (s: Supplier) => {
    const n = txnsOf(s.id, txns).length;
    if (!window.confirm(`حذف المورد «${s.company}»${n ? ` مع ${n} حركة مسجلة` : ''}؟ لا يمكن التراجع. (الكميات التي أُضيفت للمخزون سابقاً تبقى كما هي)`)) return;
    saveAll(suppliers.filter((x) => x.id !== s.id), txns.filter((t) => t.supplierId !== s.id));
    setDetailId(null);
  };
  const deleteTxn = (t: SupplierTxn) => {
    const msg = t.type === 'purchase'
      ? 'حذف سجل الاستلام هذا؟ سيُحذف من الدين فقط، أما الكميات التي أُضيفت للمخزون فتبقى (عدّلها من المخزون إن لزم).'
      : 'حذف سند التسديد هذا؟ سيعود المبلغ إلى الدين.';
    if (!window.confirm(msg)) return;
    saveAll(suppliers, txns.filter((x) => x.id !== t.id).map((x) => {
      if (!(t.type === 'return' && x.id === t.refTxnId)) return x;
      const items = (x.items || []).map((it, i) => {
        const r = (t.items || []).find((ri) => ri.lineIdx === i);
        return r ? { ...it, returnedQty: Math.max(0, Math.round(((Number(it.returnedQty) || 0) - (Number(r.qty) || 0)) * 1000) / 1000) } : it;
      });
      return { ...x, items, returned: false };
    }));
  };
  // مرتجع للمورد (كلي أو جزئي): يُنقص المخزون ويُنقص الدين بقيمة المرتجع
  const returnReceipt = (t: SupplierTxn) => { if (!t.returned) setReturnTxn(t); };
  const confirmReturn = (t: SupplierTxn, lines: { idx: number; qty: number }[]) => {
    const src = t.items || [];
    const retItems = lines.map((l) => {
      const it = src[l.idx];
      const ratio = (Number(it.qty) || 0) > 0 ? l.qty / Number(it.qty) : 0;
      return { ...it, qty: l.qty, pieces: Math.round((Number(it.pieces) || 0) * ratio * 1000) / 1000, total: Math.round((Number(it.total) || 0) * ratio * 100) / 100, lineIdx: l.idx, returnedQty: undefined };
    });
    const amount = retItems.reduce((a, i) => a + i.total, 0);
    const newItems = src.map((it, i) => {
      const l = lines.find((x) => x.idx === i);
      return l ? { ...it, returnedQty: Math.round(((Number(it.returnedQty) || 0) + l.qty) * 1000) / 1000 } : it;
    });
    const fully = newItems.length > 0 && newItems.every((it) => (Number(it.returnedQty) || 0) >= (Number(it.qty) || 0) - 0.0001);
    const ret: SupplierTxn = {
      id: newId('stx'), supplierId: t.supplierId, type: 'return', date: todayIso(), total: amount,
      repName: t.repName, invoiceNo: t.invoiceNo, refTxnId: t.id, items: retItems,
      notes: `${fully ? 'مرتجع كامل' : 'مرتجع جزئي'} لقائمة ${t.invoiceNo || fmtDate(t.date)}`, createdAt: new Date().toISOString(),
    };
    saveAll(suppliers, [...txns.map((x) => (x.id === t.id ? { ...x, items: newItems, returned: fully } : x)), ret]);
    const stock = retItems.filter((i) => i.productId && i.pieces > 0);
    if (stock.length) applyStockChanges(stock.map((i) => ({ id: i.productId as string, delta: -i.pieces, note: `مرتجع للمورد · قائمة ${t.invoiceNo || fmtDate(t.date)}` })));
    setReturnTxn(null);
  };

  const card = 'bg-white border border-slate-200 rounded-2xl shadow-xs';

  return (
    <div className={`space-y-4 text-slate-900 ${deskUi ? 'desk-page' : ''}`} dir="rtl">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex items-center gap-2">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center"><Truck className="w-5 h-5" /></div>
          <div>
            <h2 className="text-base font-extrabold">الموردون ومندوبو الشركات</h2>
            <p className="text-[11px] text-slate-500">استلام البضاعة وتسجيل الدين علينا وتسديده</p>
          </div>
        </div>
        <div className={deskUi ? 'hidden' : 'flex gap-2'}>
          <button onClick={() => setAiScanOpen(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-l from-violet-600 to-fuchsia-600 text-white text-xs font-extrabold">✨ استلام من صورة (AI)</button>
          <button onClick={() => setReceiveFor('any')} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"><Package className="w-4 h-4" />استلام بضاعة</button>
          <button onClick={() => setFormFor('new')} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold"><Plus className="w-4 h-4" />مورد جديد</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className={`${card} p-3`}><div className="text-[11px] font-bold text-slate-500">إجمالي الدين علينا للموردين</div><div className="text-lg font-black text-rose-600">{formatMoney(totalOwed)}</div></div>
        <div className={`${card} p-3`}><div className="text-[11px] font-bold text-slate-500">عدد الموردين / المندوبين</div><div className="text-lg font-black">{suppliers.length} / {suppliers.reduce((a, s) => a + (s.reps?.length || 0), 0)}</div></div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-slate-300 overflow-hidden text-xs font-bold">
          <button onClick={() => setTab('suppliers')} className={`flex items-center gap-1.5 px-3 py-2 ${tab === 'suppliers' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}><Truck className="w-3.5 h-3.5" />الشركات والديون</button>
          <button onClick={() => setTab('reps')} className={`flex items-center gap-1.5 px-3 py-2 ${tab === 'reps' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}><Users className="w-3.5 h-3.5" />المندوبون</button>
          <button onClick={() => setTab('receipts')} className={`flex items-center gap-1.5 px-3 py-2 ${tab === 'receipts' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}><FileText className="w-3.5 h-3.5" />قوائم الاستلام</button>
        </div>
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === 'receipts' ? 'بحث باسم الشركة أو المندوب أو رقم القائمة أو مادة...' : tab === 'suppliers' ? 'بحث باسم الشركة أو المندوب أو الهاتف...' : 'بحث باسم المندوب أو الشركة...'} className="w-full border border-slate-300 rounded-xl pr-9 pl-3 py-2 text-sm bg-white" />
        </div>
        {tab === 'receipts' && (
          <>
            <select value={supFilter} onChange={(e) => setSupFilter(e.target.value)} className="border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold bg-white">
              <option value="">كل الموردين والشركات</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.company}</option>)}
            </select>
            <select value={payFilter} onChange={(e) => setPayFilter(e.target.value as any)} className="border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold bg-white">
              <option value="all">الكل (مدفوعة وغير مدفوعة)</option>
              <option value="paid">مدفوعة بالكامل</option>
              <option value="partial">مدفوعة جزئياً</option>
              <option value="unpaid">غير مدفوعة</option>
            </select>
          </>
        )}
        {tab === 'suppliers' && (
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer"><input type="checkbox" checked={onlyDebt} onChange={(e) => setOnlyDebt(e.target.checked)} className="accent-rose-600" />المدينون فقط</label>
        )}
      </div>

      {tab === 'receipts' ? (
        receiptRows.length === 0 ? (
          <div className={`${card} p-8 text-center text-sm text-slate-500`}>لا توجد قوائم استلام مطابقة.</div>
        ) : (
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600"><tr>
                <th className="text-right px-3 py-2">التاريخ</th><th className="text-right px-3 py-2">رقم القائمة</th><th className="text-right px-3 py-2">المورد / الشركة</th><th className="text-right px-3 py-2">المندوب</th>
                <th className="px-3 py-2">المواد</th><th className="px-3 py-2">الإجمالي</th><th className="px-3 py-2">المدفوع</th><th className="px-3 py-2">المتبقي</th><th className="px-3 py-2">الحالة</th>
              </tr></thead>
              <tbody>
                {receiptRows.map((r) => (
                  <tr key={r.t.id} onClick={() => setOpenTxn(r.t)} className="border-t border-slate-100 hover:bg-indigo-50/50 cursor-pointer">
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(r.t.date)}</td>
                    <td className="px-3 py-2 font-mono">{r.t.invoiceNo || '—'}</td>
                    <td className="px-3 py-2 font-extrabold">{r.sup?.company || '(مورد محذوف)'}</td>
                    <td className="px-3 py-2">{r.t.repName || '—'}</td>
                    <td className="px-3 py-2 text-center">{r.t.items?.length || 0}</td>
                    <td className="px-3 py-2 text-center font-bold">{formatMoney(r.total)}</td>
                    <td className="px-3 py-2 text-center">{formatMoney(r.paid)}</td>
                    <td className={`px-3 py-2 text-center font-bold ${r.rest > 0 ? 'text-rose-600' : 'text-slate-400'}`}>{formatMoney(r.rest)}</td>
                    <td className="px-3 py-2 text-center"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : r.status === 'partial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}>{r.status === 'paid' ? 'مدفوعة' : r.status === 'partial' ? 'جزئي' : 'غير مدفوعة'}</span></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-extrabold border-t border-slate-200"><tr>
                <td className="px-3 py-2" colSpan={5}>المجموع ({receiptRows.length} قائمة)</td>
                <td className="px-3 py-2 text-center">{formatMoney(receiptRows.reduce((a, r) => a + r.total, 0))}</td>
                <td className="px-3 py-2 text-center">{formatMoney(receiptRows.reduce((a, r) => a + r.paid, 0))}</td>
                <td className="px-3 py-2 text-center text-rose-600">{formatMoney(receiptRows.reduce((a, r) => a + r.rest, 0))}</td><td></td>
              </tr></tfoot>
            </table>
          </div>
        )
      ) : tab === 'suppliers' ? (
        rows.length === 0 ? (
          <div className={`${card} p-8 text-center text-sm text-slate-500`}>{suppliers.length === 0 ? 'لا يوجد موردون بعد. اضغط «مورد جديد» لإضافة أول شركة.' : 'لا توجد نتائج.'}</div>
        ) : (
          deskUi ? (
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full text-xs" data-testid="desk-suppliers-table">
                <thead><tr>
                  <th className="px-3 py-2 w-10">م</th><th className="text-right px-3 py-2">الشركة</th><th className="text-right px-3 py-2">المسؤول</th>
                  <th className="text-right px-3 py-2">الهاتف</th><th className="text-right px-3 py-2">المندوبون</th><th className="px-3 py-2">الدين علينا</th>
                </tr></thead>
                <tbody>
                  {rows.map(({ s, owed }, i) => (
                    <tr key={s.id} onClick={() => openDetail(s.id)} className="cursor-pointer border-t border-slate-100">
                      <td className="px-3 py-2 text-center">{i + 1}</td>
                      <td className="px-3 py-2 font-extrabold">{s.company}</td>
                      <td className="px-3 py-2">{s.name || '—'}</td>
                      <td className="px-3 py-2 font-mono" dir="ltr">{s.phone || '—'}</td>
                      <td className="px-3 py-2">{(s.reps || []).map((r) => r.name).join('، ') || '—'}</td>
                      <td className={`px-3 py-2 text-center font-black ${owed > 0 ? 'text-rose-600' : owed < 0 ? 'text-emerald-600' : 'text-slate-500'}`}>{owed < 0 ? `له ${formatMoney(-owed)}` : formatMoney(owed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {rows.map(({ s, owed }) => (
              <button key={s.id} onClick={() => openDetail(s.id)} className={`${card} p-3 text-right hover:border-indigo-400 transition`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-sm truncate">{s.company}</div>
                    <div className="text-[11px] text-slate-500 truncate">{[s.name, s.phone].filter(Boolean).join(' · ') || '—'}</div>
                  </div>
                  <div className={`text-sm font-black whitespace-nowrap ${owed > 0 ? 'text-rose-600' : owed < 0 ? 'text-emerald-600' : 'text-slate-500'}`}>{owed < 0 ? `له ${formatMoney(-owed)}` : formatMoney(owed)}</div>
                </div>
                {s.reps?.length > 0 && <div className="mt-2 text-[11px] text-slate-600 truncate">المندوبون: {s.reps.map((r) => r.name).join('، ')}</div>}
              </button>
            ))}
          </div>
          )
        )
      ) : repRows.length === 0 ? (
        <div className={`${card} p-8 text-center text-sm text-slate-500`}>لا يوجد مندوبون مسجلون. أضف المندوبين من نافذة المورد.</div>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600"><tr>
              <th className="text-right px-3 py-2">المندوب</th><th className="text-right px-3 py-2">الشركة</th><th className="text-right px-3 py-2">الهاتف</th>
              <th className="px-3 py-2">عدد الاستلامات</th><th className="px-3 py-2">مجموع المشتريات</th><th className="px-3 py-2">آخر استلام</th><th className="px-3 py-2"></th>
            </tr></thead>
            <tbody>
              {repRows.map((r) => (
                <tr key={r.key} onClick={() => openDetail(r.supplier.id, r.name)} data-testid="rep-row" className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                  <td className="px-3 py-2 font-bold">{r.name}</td>
                  <td className="px-3 py-2">{r.company}</td>
                  <td className="px-3 py-2 font-mono" dir="ltr">{r.phone ? <a href={`tel:${r.phone}`} className="text-indigo-700 hover:underline inline-flex items-center gap-1"><Phone className="w-3 h-3" />{r.phone}</a> : '—'}</td>
                  <td className="px-3 py-2 text-center">{r.receipts}</td>
                  <td className="px-3 py-2 text-center font-bold">{formatMoney(r.purchased)}</td>
                  <td className="px-3 py-2 text-center">{fmtDate(r.last) || '—'}</td>
                  <td className="px-3 py-2 text-center"><button onClick={() => setDetailId(r.supplier.id)} className="text-indigo-700 font-bold hover:underline">فتح الشركة</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deskUi && (
        <DeskActionBar actions={[
          { label: 'مورد جديد', hotkey: ' F2', icon: <Plus className="w-5 h-5" />, onClick: () => setFormFor('new'), tone: 'blue', testid: 'desk-act-new' },
          { label: 'استلام بضاعة', hotkey: ' F3', icon: <Package className="w-5 h-5" />, onClick: () => setReceiveFor('any'), tone: 'green', testid: 'desk-act-receive' },
          { label: 'استلام من صورة', icon: <span className="text-base">✨</span>, onClick: () => setAiScanOpen(true) },
        ]} />
      )}

      {detail && (() => {
        const list = txnsOf(detail.id, txns);
        let run = Number(detail.openingDebt) || 0;
        const inScope = (t: SupplierTxn) => (!dRep || (t.repName || '').trim() === dRep.trim()) && (!dFrom || t.date >= dFrom) && (!dTo || t.date <= dTo);
        const withBal = list.map((t) => { run += txnEffect(t); return { t, bal: run }; }).filter(({ t }) => inScope(t)).reverse();
        const scoped = list.filter(inScope);
        const repNames = Array.from(new Set([...(detail.reps || []).map((r) => r.name), ...list.map((t) => t.repName || '')].map((x) => x.trim()).filter(Boolean)));
        const filtered = !!(dRep || dFrom || dTo);
        const owed = owedTo(detail, txns);
        return (
          <div data-testid="supplier-detail" className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-3" onMouseDown={(e) => { if (e.target === e.currentTarget) setDetailId(null); }}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94vh] overflow-y-auto" dir="rtl">
              <div className="sticky top-0 bg-white z-10 px-4 py-3 border-b border-slate-200 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base truncate">{detail.company}</h3>
                  <p className="text-[11px] text-slate-500">{[detail.name, detail.phone, detail.address].filter(Boolean).join(' · ')}</p>
                </div>
                <button onClick={() => setDetailId(null)} className="text-slate-500 hover:bg-slate-100 rounded-lg px-2 py-1 text-sm font-bold">إغلاق</button>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2 justify-between rounded-xl bg-amber-50 border border-amber-200 px-3 py-2">
                  <div className="text-sm font-black text-amber-900">{owed < 0 ? `لنا عنده: ${formatMoney(-owed)}` : `الدين علينا: ${formatMoney(owed)}`}</div>
                  <div className="flex gap-2 flex-wrap">
                    <button onClick={() => setReceiveFor(detail)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"><Package className="w-3.5 h-3.5" />استلام بضاعة</button>
                    <button onClick={() => setPayFor(detail)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold"><Wallet className="w-3.5 h-3.5" />تسديد</button>
                    <button onClick={() => setFormFor(detail)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold"><Pencil className="w-3.5 h-3.5" />تعديل</button>
                    <button onClick={() => deleteSupplier(detail)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold"><Trash2 className="w-3.5 h-3.5" />حذف</button>
                  </div>
                </div>

                {detail.reps?.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="text-xs font-extrabold mb-1.5">المندوبون</div>
                    <div className="flex flex-wrap gap-2">
                      {detail.reps.map((r) => (
                        <span key={r.id} className="text-xs bg-slate-100 rounded-full px-3 py-1 font-bold">{r.name}{r.phone ? <a href={`tel:${r.phone}`} className="font-mono text-indigo-700 mr-2" dir="ltr">{r.phone}</a> : null}</span>
                      ))}
                    </div>
                  </div>
                )}
                {detail.notes && <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2">{detail.notes}</p>}

                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 p-2.5 bg-slate-50" data-testid="detail-filters">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">المندوب</label>
                    <select value={dRep} onChange={(e) => setDRep(e.target.value)} data-testid="detail-rep" className="border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white font-bold">
                      <option value="">كل المندوبين</option>
                      {repNames.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                  <div><label className="block text-[10px] font-bold text-slate-500 mb-0.5">من تاريخ</label><input type="date" value={dFrom} onChange={(e) => setDFrom(e.target.value)} data-testid="detail-from" className="border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white" /></div>
                  <div><label className="block text-[10px] font-bold text-slate-500 mb-0.5">إلى تاريخ</label><input type="date" value={dTo} onChange={(e) => setDTo(e.target.value)} data-testid="detail-to" className="border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white" /></div>
                  {filtered && <button type="button" onClick={() => { setDRep(''); setDFrom(''); setDTo(''); }} className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold">إزالة التصفية</button>}
                  <div className="flex rounded-lg overflow-hidden border border-slate-300 mr-auto text-[11px] font-bold">
                    {([['ledger', 'سجل الحساب'], ['receipts', 'القوائم'], ['search', 'بحث مادة']] as const).map(([k, l]) => (
                      <button key={k} type="button" data-testid={`dtab-${k}`} onClick={() => setDTab(k)} className={`px-3 py-1.5 ${dTab === k ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}>{l}</button>
                    ))}
                  </div>
                </div>
                {dTab === 'receipts' && <SupplierReceiptsTab list={scoped} formatMoney={formatMoney} onPreview={(t) => setOpenTxn(t)} onEdit={(t) => setEditTxn(t)} onReturn={returnReceipt} />}
                {dTab === 'search' && <SupplierProductSearch list={scoped} products={products || []} formatMoney={formatMoney} />}
                {dTab === 'ledger' && <div className="rounded-xl border border-slate-200 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600"><tr>
                      <th className="text-right px-3 py-2">التاريخ</th><th className="text-right px-3 py-2">الحركة</th><th className="text-right px-3 py-2">المندوب</th>
                      <th className="px-3 py-2">المبلغ</th><th className="px-3 py-2">المدفوع</th><th className="px-3 py-2">الرصيد بعدها</th><th className="px-3 py-2"></th>
                    </tr></thead>
                    <tbody>
                      {detail.openingDebt && !filtered ? (
                        <tr className="border-t border-slate-100 text-slate-500"><td className="px-3 py-2">—</td><td className="px-3 py-2" colSpan={4}>دين سابق (رصيد افتتاحي)</td><td className="px-3 py-2 text-center font-bold">{formatMoney(detail.openingDebt)}</td><td></td></tr>
                      ) : null}
                      {withBal.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">لا توجد حركات بعد.</td></tr>}
                      {withBal.map(({ t, bal }) => (
                        <tr key={t.id} className="border-t border-slate-100 align-top">
                          <td className="px-3 py-2 whitespace-nowrap">{fmtDate(t.date)}</td>
                          <td className="px-3 py-2">
                            {t.type === 'purchase' ? (
                              <details>
                                <summary className="cursor-pointer font-bold text-emerald-800">استلام بضاعة{t.invoiceNo ? ` · قائمة ${t.invoiceNo}` : ''} ({t.items?.length || 0} مادة)</summary>
                                <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600">
                                  {(t.items || []).map((it, i) => <li key={i}>{it.name}: {it.qty} {it.unitLabel} × {formatMoney(it.unitCost)} = {formatMoney(it.total)}{it.expiryDate ? ` · ينتهي ${fmtDate(it.expiryDate)}` : ''}</li>)}
                                </ul>
                                {t.notes && <div className="text-[11px] text-slate-500 mt-1">{t.notes}</div>}
                              </details>
                            ) : t.type === 'return' ? (
                              <span className="font-bold text-rose-700">مرتجع للمورد{t.invoiceNo ? ` · قائمة ${t.invoiceNo}` : ''}</span>
                            ) : (
                              <span className="font-bold text-indigo-800">تسديد{t.receiptNo ? ` · ${t.receiptNo}` : ''}{t.notes ? <span className="font-normal text-slate-500"> · {t.notes}</span> : null}</span>
                            )}
                          </td>
                          <td className="px-3 py-2">{t.repName || '—'}</td>
                          <td className="px-3 py-2 text-center font-bold">{formatMoney(t.total)}</td>
                          <td className="px-3 py-2 text-center">{t.type === 'purchase' ? formatMoney(t.paid || 0) : '—'}</td>
                          <td className="px-3 py-2 text-center font-bold">{formatMoney(bal)}</td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">{(t.type === 'payment' || t.type === 'purchase') && <button data-testid="print-supplier-txn" onClick={() => setVPrint(t.type === 'payment'
                            ? { title: 'سند تسديد للمورد', number: t.receiptNo, date: t.date, partyLabel: 'دفعنا إلى شركة', party: detail.company, amount: t.total, notes: t.notes, rows: [{ label: 'الدين بعد التسديد', value: formatMoney(bal) }] }
                            : { title: 'وصل استلام بضاعة', number: t.invoiceNo, date: t.date, partyLabel: 'استلمنا من شركة', party: detail.company, amount: t.total, notes: t.notes, rows: [{ label: 'المدفوع', value: formatMoney(t.paid || 0) }, { label: 'الباقي في ذمتنا', value: formatMoney(Math.max(0, t.total - (t.paid || 0))) }] })} className="text-slate-600 hover:bg-slate-100 rounded p-1 ml-1" title="طباعة (ربع ورقة A4)">🖨️</button>}<button onClick={() => deleteTxn(t)} className="text-rose-600 hover:bg-rose-50 rounded p-1" title="حذف الحركة"><Trash2 className="w-3.5 h-3.5" /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>}
              </div>
            </div>
          </div>
        );
      })()}

      {openTxn && (() => {
        const sup = suppliers.find((x) => x.id === openTxn.supplierId);
        const total = Number(openTxn.total) || 0, paid = Math.min(total, Number(openTxn.paid) || 0);
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpenTxn(null); }}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[94vh] overflow-y-auto" dir="rtl">
              <div className="sticky top-0 bg-white z-10 px-4 py-3 border-b border-slate-200 flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-base">قائمة استلام{openTxn.invoiceNo ? ` رقم ${openTxn.invoiceNo}` : ''}</h3>
                  <p className="text-[11px] text-slate-500">{[sup?.company, openTxn.repName ? `المندوب: ${openTxn.repName}` : '', fmtDate(openTxn.date)].filter(Boolean).join(' · ')}</p>
                </div>
                <button onClick={() => setOpenTxn(null)} className="text-slate-500 hover:bg-slate-100 rounded-lg px-2 py-1 text-sm font-bold">إغلاق</button>
              </div>
              <div className="p-4 space-y-3">
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600"><tr>
                      <th className="px-2 py-2">#</th><th className="text-right px-2 py-2">المادة</th><th className="px-2 py-2">تعبئة الكرتون</th><th className="px-2 py-2">الكراتين</th><th className="px-2 py-2">القطع</th>
                      <th className="px-2 py-2">إجمالي القطع</th><th className="px-2 py-2">سعر القطعة</th><th className="px-2 py-2">الخصم</th><th className="px-2 py-2">المجموع</th>
                    </tr></thead>
                    <tbody>
                      {(openTxn.items || []).map((it, i) => {
                        const hasCartons = typeof it.cartons === 'number';
                        return (
                          <tr key={i} className="border-t border-slate-100">
                            <td className="px-2 py-2 text-center text-slate-400">{i + 1}</td>
                            <td className="px-2 py-2 font-bold">{it.name}</td>
                            <td className="px-2 py-2 text-center font-mono">{hasCartons ? it.perCarton : '—'}</td>
                            <td className="px-2 py-2 text-center font-mono">{hasCartons ? it.cartons : it.unitLabel === 'كرتون' ? it.qty : '—'}</td>
                            <td className="px-2 py-2 text-center font-mono">{hasCartons ? (it.loose || 0) : it.unitLabel === 'كرتون' ? '—' : it.qty}</td>
                            <td className="px-2 py-2 text-center font-mono font-bold">{it.pieces}</td>
                            <td className="px-2 py-2 text-center font-mono">{hasCartons ? Math.round(it.unitCost * 100) / 100 : it.pieces ? Math.round((it.total / it.pieces) * 100) / 100 : it.unitCost}{it.oldUnitCost && it.oldUnitCost !== it.unitCost ? <div className="text-[9px] text-slate-400">كان {Math.round(it.oldUnitCost * 100) / 100}</div> : null}</td>
                            <td className="px-2 py-2 text-center font-mono text-rose-600">{it.discount ? formatMoney(it.discount) : '—'}</td>
                            <td className="px-2 py-2 text-center font-black">{formatMoney(it.total)}</td>
                          </tr>
                        );
                      })}
                      {!(openTxn.items || []).length && <tr><td colSpan={9} className="px-3 py-6 text-center text-slate-500">لا تفاصيل مواد لهذه القائمة.</td></tr>}
                    </tbody>
                  </table>
                </div>
                {openTxn.notes && <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2">{openTxn.notes}</p>}
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <div><div className="text-[11px] font-bold text-slate-500">الإجمالي</div><div className="font-black">{formatMoney(total)}</div></div>
                  <div><div className="text-[11px] font-bold text-slate-500">المدفوع</div><div className="font-black text-emerald-700">{formatMoney(paid)}</div></div>
                  <div><div className="text-[11px] font-bold text-slate-500">المتبقي</div><div className="font-black text-rose-600">{formatMoney(total - paid)}</div></div>
                </div>
                {sup && <button onClick={() => { setOpenTxn(null); setDetailId(sup.id); }} className="text-xs font-bold text-indigo-700 hover:underline">فتح حساب «{sup.company}»</button>}
              </div>
            </div>
          </div>
        );
      })()}

      {editTxn && (
        <EditReceiptModal t={editTxn} supplier={suppliers.find((x) => x.id === editTxn.supplierId)} onClose={() => setEditTxn(null)}
          onSave={(n) => { saveAll(suppliers, txns.map((x) => (x.id === n.id ? n : x))); setEditTxn(null); setOpenTxn((o) => (o && o.id === n.id ? n : o)); }} />
      )}

      {formFor && (
        <SupplierFormModal
          supplier={formFor === 'new' ? null : formFor}
          onClose={() => setFormFor(null)}
          onSave={(s) => {
            const exists = suppliers.some((x) => x.id === s.id);
            saveAll(exists ? suppliers.map((x) => (x.id === s.id ? s : x)) : [s, ...suppliers], txns);
            setFormFor(null);
            if (!exists) setDetailId(s.id);
          }}
        />
      )}

      {aiScanOpen && <AiScanModal onClose={() => setAiScanOpen(false)} />}
      {returnTxn && <SupplierReturnModal txn={returnTxn} formatMoney={formatMoney} onClose={() => setReturnTxn(null)} onConfirm={(lines) => confirmReturn(returnTxn, lines)} />}
      {receiveFor && (
        <ReceiveGoodsModal
          supplier={receiveFor === 'any' ? null : receiveFor}
          suppliers={suppliers}
          onClose={() => setReceiveFor(null)}
          onSave={(supId, txn, stock) => {
            saveAll(suppliers, [...txns, txn]);
            if (stock.length) applyStockChanges(stock);
            setReceiveFor(null);
            setDetailId(supId);
          }}
        />
      )}

      {payFor && (
        <SupplierPaymentModal
          supplier={payFor}
          onClose={() => setPayFor(null)}
          onSave={(txn) => { saveAll(suppliers, [...txns, txn]); setPayFor(null); }}
        />
      )}
      {vPrint && <VoucherPrint data={vPrint} onClose={() => setVPrint(null)} />}
    </div>
  );
}

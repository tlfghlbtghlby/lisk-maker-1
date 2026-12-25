import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Search, Save, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Invoice, InvoiceItem, Product, SaleType } from '../types';
import { getPiecePrice } from '../utils/pricing';
import { capOfItem, splitQty, joinQty } from '../utils/cartonQty';
import { SearchSelect } from './SearchSelect';
import { rowOffers } from '../utils/invoiceOffers';

interface Row {
  key: string;
  item: InvoiceItem;
  qty: string;
  price: string;
  disc: string;
  /** جزء الخصم الذي يأتي من العروض (لإعادة حسابه عند تغيير الكمية دون المساس بالخصم اليدوي) */
  offer?: number;
}

const num = (s: string) => {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : 0;
};
const toLocalInput = (iso?: string) => {
  const d = iso ? new Date(iso) : new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const Editor: React.FC<{ invoice: Invoice; onClose: () => void }> = ({ invoice, onClose }) => {
  const { products, customers, settings, updateInvoice, formatMoney } = useApp();
  const reps = settings.salesReps || [];

  // المواد المرجعة سابقاً تُدمج: نعرض الصافي فقط (الكمية − المرجَع)
  const offerDate = useMemo(() => { const d = new Date(invoice.date); return isNaN(d.getTime()) ? new Date() : d; }, [invoice.date]);
  // يعيد حساب خصم العروض بعد أي تغيير في الكمية/السعر/الحذف/الإضافة، ويُبقي الخصم اليدوي كما هو
  const reoffer = (list: Row[]): Row[] => {
    const o = rowOffers(list, settings.promotions, products, settings, offerDate);
    return list.map(r => {
      if (r.item.isGift) return r;
      const now = o.get(r.key) || 0;
      return { ...r, disc: String(Math.max(0, num(r.disc) - (r.offer || 0) + now)), offer: now };
    });
  };
  const [rows, setRows] = useState<Row[]>(() => {
    const base: Row[] = invoice.items
      .map(it => ({ it, net: Math.max(0, (Number(it.quantity) || 0) - (it.returnedQuantity || 0)) }))
      .filter(x => x.net > 0)
      .map((x, i) => ({
        key: `r${i}`,
        item: { ...x.it, returnedQuantity: 0 },
        qty: String(x.net),
        price: String(x.it.unitPrice),
        // الخصم يُقسَّم بنسبة الكمية الصافية
        disc: String(Math.round(((x.it.discount || 0) * x.net) / Math.max(1, x.it.quantity))),
      }));
    // الخصم الأصلي من العروض = الأقل بين ما تحسبه العروض الآن وما كان مخصوماً فعلاً
    const o = rowOffers(base, settings.promotions, products, settings, new Date(invoice.date));
    return base.map(r => ({ ...r, offer: r.item.isGift ? 0 : Math.min(o.get(r.key) || 0, num(r.disc)) }));
  });
  const [type, setType] = useState<SaleType>(invoice.type);
  const [customerId, setCustomerId] = useState(invoice.customerId || '');
  const [customerName, setCustomerName] = useState(invoice.customerName || '');
  const [customerPhone, setCustomerPhone] = useState(invoice.customerPhone || '');
  const [date, setDate] = useState(toLocalInput(invoice.date));
  const [discount, setDiscount] = useState(String(invoice.discount || 0));
  const [paid, setPaid] = useState(String(invoice.paidAmount || 0));
  const [due, setDue] = useState(invoice.paymentDueDate || '');
  const [notes, setNotes] = useState(invoice.notes || '');
  const [specialNote, setSpecialNote] = useState(invoice.specialNote || '');
  const [repId, setRepId] = useState(invoice.salesRepId || '');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const subtotal = rows.reduce((s, r) => s + Math.max(0, num(r.price) * num(r.qty) - num(r.disc)), 0);
  const total = Math.max(0, subtotal - num(discount));
  const paidEff = type === 'direct' ? total : num(paid);
  const remaining = Math.max(0, total - paidEff);

  const hits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [] as Product[];
    return products.filter(p => p.name.toLowerCase().includes(q) || (p.code || '').toLowerCase().includes(q)).slice(0, 8);
  }, [search, products]);

  const addProduct = (p: Product) => {
    const weighted = Boolean(p.isWeighted || p.unit === 'كغم' || p.unit === 'كيلو');
    const price = getPiecePrice(p, 'retail');
    setRows(prev => reoffer([
      ...prev,
      {
        key: `n${Date.now()}`,
        item: {
          productId: p.id,
          productName: p.name,
          code: p.code,
          unit: weighted ? 'كغم' : p.unit,
          priceType: 'retail',
          unitType: 'piece',
          piecesPerCarton: weighted ? 1 : (p.piecesPerCarton || 1),
          deductedPieces: 1,
          costPrice: p.costPrice,
          unitPrice: price,
          quantity: 1,
          isWeighted: weighted,
          total: price,
        },
        qty: '1',
        price: String(price),
        disc: '0',
        offer: 0,
      },
    ]));
    setSearch('');
  };

  const patch = (key: string, field: 'qty' | 'price' | 'disc', v: string) =>
    setRows(prev => {
      const next = prev.map(r => (r.key === key ? { ...r, [field]: v } : r));
      return field === 'disc' ? next : reoffer(next);
    });

  const pickCustomer = (id: string) => {
    setCustomerId(id);
    const c = customers.find(x => x.id === id);
    if (c) {
      setCustomerName(c.name);
      setCustomerPhone(c.phone || '');
    }
  };

  const rep = reps.find(r => r.id === (invoice.salesRepId || ''));
  const settledWarn = !!(rep?.settledAt && new Date(invoice.date).getTime() <= new Date(rep.settledAt).getTime());

  const save = () => {
    setError(null);
    if (rows.length === 0) return setError('أضف مادة واحدة على الأقل.');
    if (rows.some(r => num(r.qty) <= 0)) return setError('كل المواد يجب أن تكون كميتها أكبر من صفر (احذف السطر إن لم يعد مطلوباً).');
    if (type === 'credit' && !customerId && remaining > 0 && !window.confirm('القائمة بالدين وبدون زبون مسجّل، فلن يُسجَّل الدين على أحد. متابعة؟')) return;
    const res = updateInvoice(invoice.id, {
      type,
      customerId: customerId || undefined,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      date: date ? new Date(date).toISOString() : undefined,
      discount: num(discount),
      paidAmount: paidEff,
      paymentDueDate: due,
      notes: notes.trim(),
      specialNote: specialNote.trim(),
      salesRepId: repId || undefined,
      items: rows.map(r => ({
        ...r.item,
        quantity: num(r.qty),
        unitPrice: num(r.price),
        discount: num(r.disc),
        isCustomPrice: r.item.isCustomPrice || num(r.price) !== r.item.unitPrice,
      })),
    });
    if (!res.success) return setError(res.error || 'تعذر حفظ التعديل.');
    onClose();
  };

  const inp = 'w-full px-2 py-1.5 text-xs font-mono font-bold border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-400';
  const lbl = 'block text-[10px] font-bold text-slate-600 mb-0.5';

  return (
    <div className="fixed inset-0 z-[90] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2" dir="rtl" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[95vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="p-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900">تعديل القائمة <span className="font-mono">{invoice.invoiceNumber}</span></h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        <div className="overflow-y-auto p-3 space-y-3 flex-1">
          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 leading-5">
            عند الحفظ يُعاد حساب كل شيء تلقائياً: كميات المخزن، دين الزبون، مجاميع الشفت، وعمولة المندوب.
            {(invoice.returnedItems || []).length > 0 && ' المواد المرجعة سابقاً تظهر هنا بكمياتها الصافية فقط.'}
          </div>
          {settledWarn && (
            <div className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2 flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              هذه القائمة ضمن فترة صُفّيت أرباح مندوبها ودُفعت. التعديل يغيّر عمولتها المسجّلة لكن لا يغيّر المبلغ المدفوع سابقاً.
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>
              <label className={lbl}>نوع البيع</label>
              <select value={type} onChange={e => setType(e.target.value as SaleType)} className={inp}>
                <option value="direct">نقدي</option>
                <option value="credit">بالدين / آجل</option>
              </select>
            </div>
            <div>
              <label className={lbl}>التاريخ والوقت</label>
              <input type="datetime-local" value={date} onChange={e => setDate(e.target.value)} className={inp} />
            </div>
            <div>
              <label className={lbl}>الزبون المسجّل</label>
              <SearchSelect value={customerId} onChange={(v) => (v ? pickCustomer(v) : setCustomerId(''))} emptyLabel="— بدون (نقدي / غير مسجّل) —" options={customers.map(c => ({ value: c.id, label: c.name, hint: c.phone || '' }))} className={inp} />
            </div>
            <div>
              <label className={lbl}>اسم الزبون على القائمة</label>
              <input value={customerName} onChange={e => setCustomerName(e.target.value)} className={inp} />
            </div>
            <div>
              <label className={lbl}>هاتف الزبون</label>
              <input value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} className={inp} />
            </div>
            {reps.length > 0 && (
              <div>
                <label className={lbl}>المندوب</label>
                <SearchSelect value={repId} onChange={setRepId} emptyLabel="— بدون مندوب —" options={reps.map(r => ({ value: r.id, label: r.name }))} className={inp} />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-black text-slate-800">المواد</div>
            <div className="border border-slate-300 rounded-xl overflow-x-auto" data-testid="edit-lines-table">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="p-1.5 w-7">#</th>
                    <th className="p-1.5 text-right">المادة</th>
                    <th className="p-1.5 w-16">كرتون</th>
                    <th className="p-1.5 w-16">قطعة</th>
                    <th className="p-1.5 w-12">تعبئة</th>
                    <th className="p-1.5 w-24">السعر</th>
                    <th className="p-1.5 w-20">خصم</th>
                    <th className="p-1.5 w-24">المبلغ</th>
                    <th className="p-1.5 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const line = Math.max(0, num(r.price) * num(r.qty) - num(r.disc));
                    const cap = capOfItem(r.item);
                    const sp = splitQty(r.item, num(r.qty));
                    const cell = 'w-full px-1 py-1 text-center text-xs font-mono font-bold border border-slate-300 rounded bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-400';
                    const setCP = (c: number, pp: number) => patch(r.key, 'qty', String(joinQty(r.item, c, pp)));
                    return (
                      <tr key={r.key} className="border-t border-slate-200">
                        <td className="p-1 text-center text-slate-500 font-mono">{i + 1}</td>
                        <td className="p-1 font-bold text-slate-900">
                          {r.item.productName || r.item.name}
                          {r.item.isGift && <span className="mr-1 text-[10px] text-pink-700 bg-pink-50 border border-pink-200 rounded px-1">هدية</span>}
                          {r.item.unitType === 'carton' && <span className="mr-1 text-[10px] text-slate-500">(سعر {r.item.packLabel || 'الكرتون'})</span>}
                        </td>
                        {cap ? (
                          <>
                            <td className="p-1"><input type="number" min="0" value={sp.c || ''} placeholder="0" onChange={e => setCP(Number(e.target.value), sp.p)} className={cell} /></td>
                            <td className="p-1"><input type="number" min="0" value={sp.p || ''} placeholder="0" onChange={e => setCP(sp.c, Number(e.target.value))} className={cell} /></td>
                          </>
                        ) : (
                          <>
                            <td className="p-1 text-center text-slate-300">—</td>
                            <td className="p-1"><input type="number" min="0" step="any" value={r.qty} onChange={e => patch(r.key, 'qty', e.target.value)} title={r.item.unit} className={cell} /></td>
                          </>
                        )}
                        <td className="p-1 text-center font-mono text-slate-500">{cap || '—'}</td>
                        <td className="p-1"><input type="number" min="0" step="any" value={r.price} onChange={e => patch(r.key, 'price', e.target.value)} className={cell} /></td>
                        <td className="p-1"><input type="number" min="0" step="any" value={r.disc} onChange={e => patch(r.key, 'disc', e.target.value)} className={cell} /></td>
                        <td className="p-1 text-center font-mono font-black text-slate-900">{formatMoney(line)}</td>
                        <td className="p-1 text-center">
                          <button type="button" onClick={() => setRows(prev => reoffer(prev.filter(x => x.key !== r.key)))} className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer" title="حذف السطر"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length === 0 && <div className="text-center text-xs text-slate-400 py-3">لا توجد مواد.</div>}

            <div className="relative">
              <div className="flex items-center gap-1.5 border border-slate-300 rounded-lg px-2 bg-white">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  const q = search.trim().toLowerCase();
                  if (!q) return;
                  const exact = products.find(p => (p.code || '').toLowerCase() === q || (p.extraCodes || []).some((b: string) => String(b).toLowerCase() === q));
                  const pick = exact || (hits.length === 1 ? hits[0] : null);
                  if (pick) addProduct(pick);
                }} placeholder="أضف مادة: ابحث بالاسم أو الباركود" className="flex-1 py-1.5 text-xs bg-transparent focus:outline-none" />
              </div>
              {hits.length > 0 && (
                <div className="absolute z-10 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-48 overflow-auto">
                  {hits.map(p => (
                    <button type="button" key={p.id} onClick={() => addProduct(p)} className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs hover:bg-indigo-50 cursor-pointer text-right">
                      <span className="font-bold text-slate-900 truncate">{p.name}</span>
                      <span className="flex items-center gap-1 text-[11px] text-slate-500 font-mono shrink-0">{formatMoney(p.retailPrice)} <Plus className="w-3.5 h-3.5 text-indigo-600" /></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div><label className={lbl}>خصم على القائمة</label><input type="number" min="0" step="any" value={discount} onChange={e => setDiscount(e.target.value)} className={inp} /></div>
            {type === 'credit' && (
              <>
                <div><label className={lbl}>المدفوع</label><input type="number" min="0" step="any" value={paid} onChange={e => setPaid(e.target.value)} className={inp} /></div>
                <div><label className={lbl}>تاريخ الاستحقاق</label><input type="date" value={due} onChange={e => setDue(e.target.value)} className={inp} /></div>
              </>
            )}
            <div className="col-span-2 sm:col-span-4"><label className={lbl}>ملاحظات</label><input value={notes} onChange={e => setNotes(e.target.value)} className={inp} /></div>
            <div className="col-span-2 sm:col-span-4">
              <label className={lbl}>ملاحظة داخلية على القائمة (تظهر في السجل وعلى الفاتورة)</label>
              <input data-testid="edit-special-note" value={specialNote} onChange={e => setSpecialNote(e.target.value)} placeholder="مثال: تم إرجاع مادة" className={inp} />
              <div className="flex flex-wrap gap-1.5 mt-1">
                <button type="button" onClick={() => setSpecialNote(v => (v ? v + ' — ' : '') + 'تم التعديل بتاريخ ' + new Date().toLocaleDateString('en-GB'))} className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">+ تم التعديل اليوم</button>
                <button type="button" onClick={() => setSpecialNote(v => (v ? v + ' — ' : '') + 'تم إرجاع مادة بتاريخ ' + new Date().toLocaleDateString('en-GB'))} className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">+ تم إرجاع مادة</button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-slate-50 rounded-xl p-2 border border-slate-200"><div className="text-[10px] text-slate-500">الإجمالي الجديد</div><div className="text-sm font-black font-mono">{formatMoney(total)}</div><div className="text-[10px] text-slate-400">كان {formatMoney(invoice.total)}</div></div>
            <div className="bg-slate-50 rounded-xl p-2 border border-slate-200"><div className="text-[10px] text-slate-500">المدفوع</div><div className="text-sm font-black font-mono">{formatMoney(paidEff)}</div></div>
            <div className="bg-slate-50 rounded-xl p-2 border border-slate-200"><div className="text-[10px] text-slate-500">المتبقي (دين)</div><div className="text-sm font-black font-mono text-rose-700">{formatMoney(remaining)}</div></div>
          </div>

          {error && <div className="text-xs font-bold rounded-lg px-3 py-2 border text-rose-800 bg-rose-50 border-rose-300">{error}</div>}
        </div>

        <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-300 text-slate-700 cursor-pointer">إلغاء</button>
          <button type="button" onClick={save} className="px-5 py-2 text-xs font-black rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 cursor-pointer">
            <Save className="w-4 h-4" /> حفظ التعديل
          </button>
        </div>
      </div>
    </div>
  );
};

export const InvoiceEditModal: React.FC = () => {
  const { editingInvoiceId, closeInvoiceEditor, invoices } = useApp();
  const invoice = editingInvoiceId ? invoices.find(i => i.id === editingInvoiceId) : undefined;
  if (!invoice) return null;
  return <Editor key={invoice.id} invoice={invoice} onClose={closeInvoiceEditor} />;
};

export default InvoiceEditModal;

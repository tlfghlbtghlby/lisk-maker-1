import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { AttendanceRec, OrderEntry, OrderItem } from '../types';
import { SOURCE_GROUPS } from '../utils/accounting';

type P = { acc: any; save: (patch: any) => void; m: (n: number) => string; today: () => string; settings?: any; autoCount?: Record<string, number> };
const inp = 'px-2 py-1.5 border rounded-lg text-sm';

export const OrdersTab: React.FC<P> = ({ acc, save, m, today }) => {
  const list: OrderEntry[] = acc.orders || [];
  const [kind, setKind] = useState<'sale' | 'purchase'>('sale');
  const [party, setParty] = useState(''); const [date, setDate] = useState(today()); const [due, setDue] = useState(''); const [dep, setDep] = useState(''); const [notes, setNotes] = useState('');
  const [items, setItems] = useState<{ name: string; qty: string; price: string }[]>([{ name: '', qty: '1', price: '' }]);
  const total = items.reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.price) || 0), 0);
  const add = () => {
    const its: OrderItem[] = items.filter(i => i.name.trim()).map(i => ({ name: i.name.trim(), qty: Number(i.qty) || 1, price: Number(i.price) || 0 }));
    if (!party.trim() || !its.length) return;
    save({ orders: [...list, { id: 'or_' + Date.now().toString(36), kind, party: party.trim(), date, dueDate: due || undefined, items: its, total, deposit: Math.min(Number(dep) || 0, total || Infinity), status: 'open', notes }] });
    setParty(''); setDep(''); setNotes(''); setItems([{ name: '', qty: '1', price: '' }]);
  };
  const done = (id: string, status: 'delivered' | 'cancelled') => save({ orders: list.map(o => o.id === id ? { ...o, status, doneAt: today() } : o) });
  const [flt, setFlt] = useState<'open' | 'all'>('open');
  return (
    <div className="space-y-3">
      <div className="bg-slate-50 p-3 rounded-xl border space-y-2">
        <div className="flex gap-2">{(['sale', 'purchase'] as const).map(k => <button key={k} onClick={() => setKind(k)} className={`px-4 py-1.5 rounded-lg text-sm font-bold ${kind === k ? 'bg-emerald-600 text-white' : 'bg-white border'}`}>{k === 'sale' ? 'طلبية زبون' : 'طلبية إلى مورد'}</button>)}</div>
        <div className="grid sm:grid-cols-4 gap-2">
          <input value={party} onChange={e => setParty(e.target.value)} placeholder={kind === 'sale' ? 'اسم الزبون' : 'اسم المورد'} className={inp + ' sm:col-span-2'} />
          <label className="text-xs">التاريخ<input type="date" value={date} onChange={e => setDate(e.target.value)} className={inp + ' w-full'} /></label>
          <label className="text-xs">موعد التسليم<input type="date" value={due} onChange={e => setDue(e.target.value)} className={inp + ' w-full'} /></label>
        </div>
        {items.map((it, i) => <div key={i} className="flex gap-2"><input value={it.name} onChange={e => setItems(items.map((x, k) => k === i ? { ...x, name: e.target.value } : x))} placeholder="المادة" className={inp + ' flex-1 min-w-0'} />
          <input type="number" value={it.qty} onChange={e => setItems(items.map((x, k) => k === i ? { ...x, qty: e.target.value } : x))} className={inp + ' w-20'} />
          <input type="number" value={it.price} onChange={e => setItems(items.map((x, k) => k === i ? { ...x, price: e.target.value } : x))} placeholder="السعر" className={inp + ' w-28'} />
          {items.length > 1 && <button onClick={() => setItems(items.filter((_, k) => k !== i))} className="text-rose-600"><Trash2 className="w-4 h-4" /></button>}</div>)}
        <button onClick={() => setItems([...items, { name: '', qty: '1', price: '' }])} className="text-xs font-bold text-emerald-700">+ مادة</button>
        <div className="flex flex-wrap gap-2 items-center"><input type="number" value={dep} onChange={e => setDep(e.target.value)} placeholder={kind === 'sale' ? 'العربون المستلم' : 'الدفعة المقدمة'} className={inp + ' w-40'} />
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات" className={inp + ' flex-1 min-w-32'} /><b className="text-sm">الإجمالي: {m(total)}</b>
          <button onClick={add} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-sm">حفظ الطلبية</button></div>
      </div>
      <div className="flex gap-2 text-xs">{(['open', 'all'] as const).map(k => <button key={k} onClick={() => setFlt(k)} className={`px-3 py-1 rounded-lg font-bold ${flt === k ? 'bg-emerald-600 text-white' : 'bg-slate-100'}`}>{k === 'open' ? 'المفتوحة' : 'الكل'}</button>)}</div>
      <div className="space-y-2">{[...list].reverse().filter(o => flt === 'all' || o.status === 'open').map(o => (
        <div key={o.id} className="bg-white border rounded-xl p-3 text-sm">
          <div className="flex justify-between gap-2"><b>{o.kind === 'sale' ? '🛒' : '📦'} {o.party}</b><span className="text-xs text-slate-500">{o.date}{o.dueDate ? ' ← ' + o.dueDate : ''} · {{ open: 'مفتوحة', delivered: 'مُسلَّمة ✓', cancelled: 'ملغاة' }[o.status]}</span></div>
          <div className="text-xs text-slate-600 my-1">{o.items.map(i => `${i.name} ×${i.qty}`).join('، ')}</div>
          <div className="flex justify-between items-center"><span>الإجمالي {m(o.total)} · العربون {m(o.deposit)} · المتبقي <b>{m(o.total - o.deposit)}</b></span>
            <span className="flex gap-3 text-xs font-bold">{o.status === 'open' && <><button onClick={() => done(o.id, 'delivered')} className="text-emerald-700">تم التسليم</button><button onClick={() => { if (confirm('إلغاء الطلبية ورد العربون؟')) done(o.id, 'cancelled'); }} className="text-amber-700">إلغاء</button></>}
              <button onClick={() => { if (confirm('حذف الطلبية؟')) save({ orders: list.filter(x => x.id !== o.id) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></span></div>
        </div>))}
        {!list.length && <p className="text-center text-slate-400 text-sm p-6">لا توجد طلبيات</p>}</div>
    </div>
  );
};

const hm = () => new Date().toTimeString().slice(0, 5);
export const AttendanceTab: React.FC<P> = ({ acc, save, m, today }) => {
  const emps = ((acc.employees || []) as any[]).filter(e => e.active !== false); const recs: AttendanceRec[] = acc.attendance || [];
  const [month, setMonth] = useState(today().slice(0, 7));
  const upd = (empId: string, patch: Partial<AttendanceRec>, date = today()) => {
    const ex = recs.find(r => r.empId === empId && r.date === date);
    save({ attendance: ex ? recs.map(r => r === ex ? { ...r, ...patch } : r) : [...recs, { id: 'at_' + Date.now().toString(36) + empId.slice(-3), empId, date, ...patch }] });
  };
  const todayRec = (id: string) => recs.find(r => r.empId === id && r.date === today());
  const summary = useMemo(() => emps.map(e => {
    const rs = recs.filter(r => r.empId === e.id && r.date.startsWith(month)); let mins = 0;
    for (const r of rs) if (r.inAt && r.outAt) { const [a, b] = r.inAt.split(':').map(Number), [c, d] = r.outAt.split(':').map(Number); mins += Math.max(0, (c * 60 + d) - (a * 60 + b)); }
    const present = rs.filter(r => r.inAt && !r.absent).length, absent = rs.filter(r => r.absent).length;
    return { e, present, absent, hours: mins / 60, ded: Math.round(((Number(e.salary) || 0) / 30) * absent) };
  }), [emps, recs, month]);
  if (!emps.length) return <p className="text-center text-slate-400 text-sm p-6">أضف موظفين أولاً من تبويب «الرواتب».</p>;
  return (
    <div className="space-y-4">
      <div className="bg-white border rounded-xl p-3"><div className="font-bold text-sm mb-2">اليوم {today()}</div>
        {emps.map(e => { const r = todayRec(e.id); return (
          <div key={e.id} className="flex items-center gap-2 flex-wrap py-1.5 border-t first:border-0 text-sm"><span className="w-32 font-bold">{e.name}</span>
            <button onClick={() => upd(e.id, { inAt: hm(), absent: false })} disabled={!!r?.inAt} className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold disabled:opacity-50">حضور</button>
            <button onClick={() => upd(e.id, { outAt: hm() })} disabled={!r?.inAt || !!r?.outAt} className="px-3 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold disabled:opacity-50">انصراف</button>
            <button onClick={() => upd(e.id, { absent: true, inAt: undefined, outAt: undefined })} className="px-3 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">غياب</button>
            <span className="text-xs text-slate-500">{r?.absent ? 'غائب' : r?.inAt ? `دخل ${r.inAt}${r.outAt ? ' · خرج ' + r.outAt : ''}` : '—'}</span></div>); })}</div>
      <div className="flex items-center gap-2 text-sm">ملخص شهر <input type="month" value={month} onChange={e => setMonth(e.target.value)} className={inp} /></div>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">الموظف</th><th className="p-2">أيام الحضور</th><th className="p-2">ساعات العمل</th><th className="p-2">أيام الغياب</th><th className="p-2">خصم الغياب المقترح</th></tr></thead>
        <tbody>{summary.map(s => <tr key={s.e.id} className="border-t"><td className="p-2">{s.e.name}</td><td className="p-2">{s.present}</td><td className="p-2">{s.hours.toFixed(1)}</td><td className="p-2 text-rose-600">{s.absent}</td><td className="p-2 font-bold">{s.ded ? m(s.ded) : '—'}</td></tr>)}</tbody></table>
      <p className="text-xs text-slate-500">الخصم المقترح = (الراتب ÷ 30) × أيام الغياب، يمكنك إدخاله في خانة «خصم» عند صرف الرواتب.</p>
    </div>
  );
};

export const VarCostTab: React.FC<P> = ({ settings, m }) => {
  const rows = useMemo(() => {
    const h = new Map<string, { date: string; cost: number }[]>();
    for (const t of (settings?.supplierTxns || []) as any[]) if (t.type === 'purchase') for (const it of t.items || []) {
      const per = Number(it.pieces) > 0 ? (Number(it.total) || 0) / Number(it.pieces) : Number(it.unitCost) || 0; if (!(per > 0)) continue;
      const k = it.name || ''; if (!h.has(k)) h.set(k, []); h.get(k)!.push({ date: t.date, cost: per });
    }
    return [...h.entries()].map(([name, l]) => { l.sort((a, b) => a.date.localeCompare(b.date)); const first = l[0].cost, last = l[l.length - 1].cost, costs = l.map(x => x.cost);
      return { name, n: l.length, first, last, min: Math.min(...costs), max: Math.max(...costs), avg: costs.reduce((a, b) => a + b, 0) / costs.length, pct: first ? ((last - first) / first) * 100 : 0, lastDate: l[l.length - 1].date }; })
      .filter(r => r.n > 1).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  }, [settings?.supplierTxns]);
  return (
    <div className="space-y-2"><p className="text-xs text-slate-500">تغيّر كلفة القطعة الواحدة بين مشترياتك من الموردين (للمواد التي اشتريتها أكثر من مرة).</p>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">المادة</th><th className="p-2">مرات الشراء</th><th className="p-2">أول كلفة</th><th className="p-2">آخر كلفة</th><th className="p-2">الأدنى</th><th className="p-2">الأعلى</th><th className="p-2">المتوسط</th><th className="p-2">التغيّر</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.name} className="border-t"><td className="p-2">{r.name}</td><td className="p-2">{r.n}</td><td className="p-2">{m(r.first)}</td><td className="p-2">{m(r.last)}</td><td className="p-2">{m(r.min)}</td><td className="p-2">{m(r.max)}</td><td className="p-2">{m(r.avg)}</td>
          <td className={`p-2 font-bold ${r.pct > 0 ? 'text-rose-600' : r.pct < 0 ? 'text-emerald-600' : ''}`}>{r.pct > 0 ? '▲' : r.pct < 0 ? '▼' : ''} {Math.abs(r.pct).toFixed(1)}%</td></tr>)}
          {!rows.length && <tr><td colSpan={8} className="p-6 text-center text-slate-400">لا توجد مواد اشتريتها أكثر من مرة بعد</td></tr>}</tbody></table></div>
  );
};

export const LinkTab: React.FC<P> = ({ acc, save, autoCount }) => {
  const src = acc.sources || {};
  return (
    <div className="space-y-3 max-w-xl"><p className="text-sm text-slate-600">اختر ما يُرحَّل تلقائياً إلى القيود المحاسبية. إيقاف مجموعة يخفيها من الميزان والقوائم دون حذف بياناتها الأصلية.</p>
      {SOURCE_GROUPS.map(g => <label key={g.id} className="flex items-center justify-between bg-white border rounded-xl px-3 py-2.5 text-sm"><span className="flex items-center gap-2"><input type="checkbox" checked={src[g.id] !== false} onChange={e => save({ sources: { ...src, [g.id]: e.target.checked } })} />{g.label}</span>
        <span className="text-xs text-slate-500">{autoCount?.[g.id] || 0} قيد</span></label>)}
    </div>
  );
};

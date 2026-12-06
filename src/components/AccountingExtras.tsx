import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { CheckEntry, FixedAsset, JournalEntry } from '../types';

type P = { acc: any; save: (patch: any) => void; m: (n: number) => string; today: () => string; all?: JournalEntry[]; expenseCats?: string[] };
const inp = 'px-2 py-1.5 border rounded-lg text-sm';

export const ChecksTab: React.FC<P> = ({ acc, save, m, today }) => {
  const list: CheckEntry[] = acc.checks || [];
  const [f, setF] = useState({ kind: 'in' as 'in' | 'out', number: '', bank: '', party: '', amount: '', issueDate: today(), dueDate: today() });
  const [flt, setFlt] = useState<'all' | 'pending'>('pending');
  const add = () => { if (!f.party.trim() || !(Number(f.amount) > 0)) return; save({ checks: [...list, { id: 'ck_' + Date.now().toString(36), ...f, amount: Number(f.amount), status: 'pending', counter: f.kind === 'in' ? 'ar' : 'ap' }] }); setF({ ...f, number: '', party: '', amount: '' }); };
  const set = (id: string, status: CheckEntry['status']) => save({ checks: list.map(c => c.id === id ? { ...c, status, clearedAt: today() } : c) });
  const soon = list.filter(c => c.status === 'pending' && c.dueDate <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  return (
    <div className="space-y-3">
      <div className="bg-slate-50 p-3 rounded-xl border grid sm:grid-cols-4 gap-2">
        <select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as any })} className={inp}><option value="in">شيك وارد (من زبون)</option><option value="out">شيك صادر (لمورد)</option></select>
        <input value={f.number} onChange={e => setF({ ...f, number: e.target.value })} placeholder="رقم الشيك" className={inp} />
        <input value={f.bank} onChange={e => setF({ ...f, bank: e.target.value })} placeholder="البنك" className={inp} />
        <input value={f.party} onChange={e => setF({ ...f, party: e.target.value })} placeholder={f.kind === 'in' ? 'اسم الزبون' : 'اسم المورد'} className={inp} />
        <input type="number" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} placeholder="المبلغ" className={inp} />
        <label className="text-xs">تاريخ الإصدار<input type="date" value={f.issueDate} onChange={e => setF({ ...f, issueDate: e.target.value })} className={inp + ' w-full'} /></label>
        <label className="text-xs">تاريخ الاستحقاق<input type="date" value={f.dueDate} onChange={e => setF({ ...f, dueDate: e.target.value })} className={inp + ' w-full'} /></label>
        <button onClick={add} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-sm self-end">إضافة شيك</button>
      </div>
      {soon.length > 0 && <div className="bg-amber-50 border border-amber-200 rounded-xl p-2 text-sm text-amber-800">⏰ {soon.length} شيك مستحق خلال 7 أيام أو متأخر</div>}
      <div className="flex gap-2 text-xs">{(['pending', 'all'] as const).map(k => <button key={k} onClick={() => setFlt(k)} className={`px-3 py-1 rounded-lg font-bold ${flt === k ? 'bg-emerald-600 text-white' : 'bg-slate-100'}`}>{k === 'pending' ? 'غير المصروفة' : 'الكل'}</button>)}</div>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">النوع</th><th className="p-2">الرقم</th><th className="p-2">الطرف</th><th className="p-2">المبلغ</th><th className="p-2">الاستحقاق</th><th className="p-2">الحالة</th><th /></tr></thead>
        <tbody>{[...list].filter(c => flt === 'all' || c.status === 'pending').sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map(c => (
          <tr key={c.id} className="border-t"><td className="p-2">{c.kind === 'in' ? 'وارد' : 'صادر'}</td><td className="p-2">{c.number}{c.bank ? ' · ' + c.bank : ''}</td><td className="p-2">{c.party}</td><td className="p-2 font-bold">{m(c.amount)}</td>
            <td className={`p-2 ${c.status === 'pending' && c.dueDate < today() ? 'text-rose-600 font-bold' : ''}`}>{c.dueDate}</td>
            <td className="p-2 text-xs">{{ pending: 'معلّق', cleared: 'مصروف ✓', bounced: 'مرتجع', cancelled: 'ملغى' }[c.status]}</td>
            <td className="p-2 flex gap-2 text-xs font-bold">{c.status === 'pending' && <><button onClick={() => set(c.id, 'cleared')} className="text-emerald-700">صرف</button><button onClick={() => set(c.id, 'bounced')} className="text-amber-700">ارتجاع</button><button onClick={() => set(c.id, 'cancelled')} className="text-slate-500">إلغاء</button></>}
              <button onClick={() => { if (confirm('حذف الشيك؟')) save({ checks: list.filter(x => x.id !== c.id) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></td></tr>))}
          {!list.length && <tr><td colSpan={7} className="p-6 text-center text-slate-400">لا توجد شيكات</td></tr>}</tbody></table>
    </div>
  );
};

export const AssetsTab: React.FC<P> = ({ acc, save, m, today }) => {
  const list: FixedAsset[] = acc.assets || [];
  const [f, setF] = useState({ name: '', cost: '', date: today(), lifeYears: '5', salvage: '0', payAcc: 'cash' });
  const add = () => { if (!f.name.trim() || !(Number(f.cost) > 0)) return; save({ assets: [...list, { id: 'fa_' + Date.now().toString(36), name: f.name.trim(), cost: Number(f.cost), date: f.date, lifeYears: Number(f.lifeYears) || 1, salvage: Number(f.salvage) || 0, payAcc: f.payAcc }] }); setF({ ...f, name: '', cost: '' }); };
  const dep = (a: FixedAsset) => { const months = Math.max(1, Math.round(a.lifeYears * 12)); const s = new Date(a.date + 'T00:00:00'), n = new Date(); const el = Math.max(0, Math.min(months, (n.getFullYear() - s.getFullYear()) * 12 + n.getMonth() - s.getMonth() - (n.getDate() < s.getDate() ? 1 : 0))); return { per: (a.cost - a.salvage) / months, done: ((a.cost - a.salvage) / months) * el }; };
  return (
    <div className="space-y-3">
      <div className="bg-slate-50 p-3 rounded-xl border grid sm:grid-cols-3 gap-2">
        <input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="اسم الأصل (مثلاً: ثلاجة عرض)" className={inp + ' sm:col-span-2'} />
        <input type="number" value={f.cost} onChange={e => setF({ ...f, cost: e.target.value })} placeholder="تكلفة الشراء" className={inp} />
        <label className="text-xs">تاريخ الشراء<input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} className={inp + ' w-full'} /></label>
        <label className="text-xs">العمر الإنتاجي (سنة)<input type="number" min="1" value={f.lifeYears} onChange={e => setF({ ...f, lifeYears: e.target.value })} className={inp + ' w-full'} /></label>
        <label className="text-xs">قيمة الخردة<input type="number" value={f.salvage} onChange={e => setF({ ...f, salvage: e.target.value })} className={inp + ' w-full'} /></label>
        <label className="text-xs">طريقة الدفع<select value={f.payAcc} onChange={e => setF({ ...f, payAcc: e.target.value })} className={inp + ' w-full'}><option value="cash">من الصندوق</option><option value="bank">من البنك</option><option value="ap">آجل (دين على المورد)</option><option value="cap">مساهمة من رأس المال</option></select></label>
        <button onClick={add} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-sm self-end sm:col-span-2">إضافة أصل</button>
      </div>
      <p className="text-xs text-slate-500">الإهلاك بالقسط الثابت: يُسجَّل تلقائياً قيد شهري (مصروف إهلاك / مجمع الإهلاك) عن كل شهر مضى.</p>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">الأصل</th><th className="p-2">التكلفة</th><th className="p-2">إهلاك شهري</th><th className="p-2">المتراكم</th><th className="p-2">القيمة الدفترية</th><th /></tr></thead>
        <tbody>{list.map(a => { const d = dep(a); return <tr key={a.id} className="border-t"><td className="p-2">{a.name}<div className="text-[11px] text-slate-400">{a.date} · {a.lifeYears} سنة</div></td><td className="p-2">{m(a.cost)}</td><td className="p-2">{m(d.per)}</td><td className="p-2">{m(d.done)}</td><td className="p-2 font-bold">{m(a.cost - d.done)}</td>
          <td className="p-2"><button onClick={() => { if (confirm('حذف الأصل وقيوده؟')) save({ assets: list.filter(x => x.id !== a.id) }); }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></td></tr>; })}
          {!list.length && <tr><td colSpan={6} className="p-6 text-center text-slate-400">لا توجد أصول ثابتة</td></tr>}</tbody></table>
    </div>
  );
};

export const CentersTab: React.FC<P> = ({ acc, save, m, all, expenseCats }) => {
  const centers = (acc.centers || []) as { id: string; name: string }[]; const map: Record<string, string> = acc.expenseCenters || {};
  const [nm, setNm] = useState('');
  const totals = useMemo(() => { const t = new Map<string, number>(); for (const e of all || []) for (const l of e.lines) if (l.costCenter && (l.accountId.startsWith('exp:') || l.accountId === 'depr' || l.accountId === 'cogs')) t.set(l.costCenter, (t.get(l.costCenter) || 0) + l.debit - l.credit); return t; }, [all]);
  return (
    <div className="space-y-3">
      <div className="flex gap-2 bg-slate-50 p-3 rounded-xl border"><input value={nm} onChange={e => setNm(e.target.value)} placeholder="اسم مركز الكلفة (قسم/فرع/مشروع)" className={inp + ' flex-1'} />
        <button onClick={() => { if (nm.trim()) { save({ centers: [...centers, { id: 'cc_' + Date.now().toString(36), name: nm.trim() }] }); setNm(''); } }} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-bold">إضافة</button></div>
      <table className="w-full text-sm text-right bg-white rounded-xl border overflow-hidden"><thead className="bg-slate-100 text-xs"><tr><th className="p-2">مركز الكلفة</th><th className="p-2">إجمالي المصروفات عليه</th><th /></tr></thead>
        <tbody>{centers.map(c => <tr key={c.id} className="border-t"><td className="p-2">{c.name}</td><td className="p-2 font-bold">{m(totals.get(c.id) || 0)}</td>
          <td className="p-2"><button onClick={() => { if (confirm('حذف المركز؟')) { const nm2: any = { ...map }; Object.keys(nm2).forEach(k => nm2[k] === c.id && delete nm2[k]); save({ centers: centers.filter(x => x.id !== c.id), expenseCenters: nm2 }); } }} className="text-rose-600"><Trash2 className="w-4 h-4" /></button></td></tr>)}
          {!centers.length && <tr><td colSpan={3} className="p-6 text-center text-slate-400">أضف مركزاً أولاً</td></tr>}</tbody></table>
      {centers.length > 0 && (expenseCats || []).length > 0 && <div className="bg-white border rounded-xl p-3"><div className="font-bold text-sm mb-2">ربط تصنيفات المصروفات بالمراكز</div>
        <div className="grid sm:grid-cols-2 gap-2">{(expenseCats || []).map(cat => <label key={cat} className="flex items-center justify-between gap-2 text-sm"><span>{cat}</span>
          <select value={map[cat] || ''} onChange={e => save({ expenseCenters: { ...map, [cat]: e.target.value } })} className={inp}><option value="">— بدون —</option>{centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>)}</div></div>}
    </div>
  );
};

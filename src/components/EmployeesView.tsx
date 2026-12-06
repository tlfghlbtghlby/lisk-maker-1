import React, { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { BonusType, EmpBonus, Employee } from '../types';
import { bonusValue, compressImage, eligible, monthStats, todayStr } from '../utils/staff';

const inp = 'w-full px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-sm bg-white dark:bg-slate-800';
const RULES: Record<string, string> = { manual: 'يدوية (أمنحها بنفسي)', attendance_perfect: 'تلقائية: التزام كامل (بلا غياب ولا تأخير)', no_late: 'تلقائية: «منتظم» — حضور يومي بلا تأخير', rating: 'تقييم الزبائن (أمنحها يدوياً بعد مراجعة التقييم)' };

export default function EmployeesView() {
  const { settings, updateSettings, formatMoney } = useApp() as any;
  const acc = settings.accounting || {};
  const emps: Employee[] = acc.employees || [];
  const types: BonusType[] = acc.bonusTypes || [];
  const bonuses: EmpBonus[] = acc.empBonuses || [];
  const recs = acc.attendance || [];
  const m = (n: number) => (formatMoney ? formatMoney(n) : String(n));
  const save = (patch: any) => updateSettings({ accounting: { ...acc, ...patch } });
  const [sec, setSec] = useState<'list' | 'types'>('list');
  const [edit, setEdit] = useState<Employee | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const fileRef = useRef<HTMLInputElement>(null); const docRef = useRef<HTMLInputElement>(null);
  const [docLabel, setDocLabel] = useState('هوية');

  const upsert = (e: Employee) => save({ employees: emps.some(x => x.id === e.id) ? emps.map(x => x.id === e.id ? e : x) : [...emps, e] });
  const newEmp = (): Employee => ({ id: 'emp_' + Date.now().toString(36), name: '', salary: 0, active: true, hireDate: todayStr(), shiftStart: '09:00', graceMin: 10, docs: [] });
  const codeTaken = (c?: string, id?: string) => !!c && emps.some(x => x.code === c && x.id !== id);

  const cur = view ? emps.find(e => e.id === view) : null;

  return (
    <div className="space-y-4 p-1" data-testid="employees-view" dir="rtl">
      <div className="flex gap-2 flex-wrap items-center">
        <button onClick={() => setSec('list')} className={`px-4 py-2 rounded-xl text-sm font-bold ${sec === 'list' ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-800 border'}`}>👥 الموظفون</button>
        <button onClick={() => setSec('types')} data-testid="bonus-types-btn" className={`px-4 py-2 rounded-xl text-sm font-bold ${sec === 'types' ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-800 border'}`}>🎁 أنواع المكافآت والتخصيصات</button>
        <div className="mr-auto flex items-center gap-2 text-xs">شهر <input type="month" value={month} onChange={e => setMonth(e.target.value)} className="px-2 py-1 border rounded-lg" /></div>
      </div>

      {sec === 'list' && (
        <>
          <button data-testid="add-emp" onClick={() => setEdit(newEmp())} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold">➕ موظف جديد</button>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {emps.map(e => { const st = monthStats(recs, e.id, month); const bsum = bonuses.filter(b => b.empId === e.id && b.date.startsWith(month)).reduce((a, b) => a + b.amount, 0);
              return (
              <div key={e.id} className={`rounded-2xl border bg-white dark:bg-slate-800 p-3 space-y-2 ${e.active === false ? 'opacity-60' : ''}`}>
                <div className="flex gap-3 items-center">
                  {e.photo ? <img src={e.photo} onClick={() => setZoom(e.photo!)} className="w-14 h-14 rounded-full object-cover cursor-zoom-in" /> : <div className="w-14 h-14 rounded-full bg-slate-200 flex items-center justify-center text-xl">👤</div>}
                  <div className="min-w-0"><div className="font-bold truncate">{e.name || '—'}</div><div className="text-xs text-slate-500">{e.role || 'موظف'} · {e.phone || 'بلا هاتف'}</div></div>
                </div>
                <div className="text-xs grid grid-cols-2 gap-1 text-slate-600 dark:text-slate-300">
                  <span>الراتب: <b>{m(Number(e.salary) || 0)}</b></span><span>مكافآت الشهر: <b>{m(bsum)}</b></span>
                  <span>حضور: <b>{st.present}</b> يوم</span><span>تأخير: <b>{st.late}</b> · غياب: <b>{st.absent}</b></span>
                </div>
                <div className="flex gap-2"><button onClick={() => setView(e.id)} className="flex-1 px-2 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">ملف + مكافآت</button>
                  <button onClick={() => setEdit({ ...e })} className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-xs font-bold">تعديل</button></div>
              </div>); })}
            {!emps.length && <p className="text-slate-400 text-sm col-span-full text-center p-8">لا يوجد موظفون بعد. اضغط «موظف جديد».</p>}
          </div>
        </>
      )}

      {sec === 'types' && (
        <div className="space-y-3 max-w-2xl" data-testid="bonus-types">
          <p className="text-xs text-slate-500">عرّف أي نوع مكافأة تريده، ثم امنحه لأي موظف. الأنواع التلقائية تُحسب من سجل الحضور.</p>
          {types.map(t => (
            <div key={t.id} className="rounded-xl border bg-white dark:bg-slate-800 p-3 grid gap-2 sm:grid-cols-6 items-center">
              <input className={inp + ' sm:col-span-2'} value={t.name} onChange={e => save({ bonusTypes: types.map(x => x.id === t.id ? { ...x, name: e.target.value } : x) })} />
              <input type="number" className={inp} value={t.amount} onChange={e => save({ bonusTypes: types.map(x => x.id === t.id ? { ...x, amount: Number(e.target.value) } : x) })} />
              <select className={inp} value={t.kind} onChange={e => save({ bonusTypes: types.map(x => x.id === t.id ? { ...x, kind: e.target.value as any } : x) })}><option value="fixed">مبلغ ثابت</option><option value="percent">% من الراتب</option></select>
              <select className={inp} value={t.rule} onChange={e => save({ bonusTypes: types.map(x => x.id === t.id ? { ...x, rule: e.target.value as any } : x) })}>{Object.entries(RULES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <button onClick={() => save({ bonusTypes: types.filter(x => x.id !== t.id) })} className="text-rose-600 text-xs font-bold">حذف</button>
            </div>))}
          <button data-testid="add-bonus-type" onClick={() => save({ bonusTypes: [...types, { id: 'bt_' + Date.now().toString(36), name: 'مكافأة جديدة', amount: 0, kind: 'fixed', rule: 'manual', active: true }] })} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold">➕ نوع جديد</button>
          <p className="text-[11px] text-slate-400">أمثلة: «منتظم» = تلقائي بلا تأخير، «تقييم الزبائن» = يدوي، «عمل إضافي» = مبلغ يدوي.</p>
        </div>
      )}

      {cur && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-3" onClick={() => setView(null)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 w-full max-w-lg max-h-[90vh] overflow-auto space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center"><b>{cur.name} — مكافآت {month}</b><button onClick={() => setView(null)}>✕</button></div>
            <div className="text-xs space-y-1">
              {types.filter(t => t.active !== false).map(t => { const ok = eligible(t, recs, cur.id, month); const has = bonuses.some(b => b.empId === cur.id && b.typeId === t.id && b.date.startsWith(month));
                return (<div key={t.id} className="flex items-center justify-between border rounded-lg p-2"><span>{t.name} <b>({t.kind === 'percent' ? t.amount + '%' : m(t.amount)})</b>{ok === true && <span className="text-emerald-600 mr-1">✓ مستحق</span>}{ok === false && <span className="text-slate-400 mr-1">غير مستحق</span>}</span>
                  <button disabled={has} onClick={() => save({ empBonuses: [...bonuses, { id: 'b_' + Date.now().toString(36), empId: cur.id, typeId: t.id, name: t.name, amount: bonusValue(t, cur.salary), date: month + '-' + todayStr().slice(8) }] })} className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold disabled:opacity-40">{has ? 'ممنوحة' : 'منح'}</button></div>); })}
              {!types.length && <p className="text-slate-400">عرّف أنواع المكافآت أولاً من «أنواع المكافآت».</p>}
            </div>
            <div className="border-t pt-2 text-xs space-y-1">
              {bonuses.filter(b => b.empId === cur.id && b.date.startsWith(month)).map(b => <div key={b.id} className="flex justify-between"><span>{b.name} · {b.date}</span><span><b>{m(b.amount)}</b> <button onClick={() => save({ empBonuses: bonuses.filter(x => x.id !== b.id) })} className="text-rose-600">✕</button></span></div>)}
            </div>
            <div className="border-t pt-2 grid grid-cols-3 gap-1.5 text-xs" >
              {(cur.docs || []).map(d => <div key={d.id} className="text-center"><img src={d.img} onClick={() => setZoom(d.img)} className="w-full h-20 object-cover rounded cursor-zoom-in" /><span>{d.label}</span></div>)}
            </div>
            <div className="text-xs text-slate-500">{cur.address && `📍 ${cur.address} · `}{cur.area && `${cur.area} · `}{cur.age && `العمر ${cur.age} · `}{cur.nationalId && `رقم الهوية ${cur.nationalId}`}</div>
          </div>
        </div>)}

      {edit && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-3" onClick={() => setEdit(null)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 w-full max-w-xl max-h-[92vh] overflow-auto space-y-3" onClick={e => e.stopPropagation()} data-testid="emp-form">
            <div className="flex justify-between items-center"><b>{emps.some(x => x.id === edit.id) ? 'تعديل موظف' : 'موظف جديد'}</b><button onClick={() => setEdit(null)}>✕</button></div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label>الاسم<input data-testid="emp-name" className={inp} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></label>
              <label>المسمى الوظيفي<input className={inp} value={edit.role || ''} onChange={e => setEdit({ ...edit, role: e.target.value })} /></label>
              <label>الراتب<input data-testid="emp-salary" type="number" className={inp} value={edit.salary} onChange={e => setEdit({ ...edit, salary: Number(e.target.value) })} /></label>
              <label>العمر<input type="number" className={inp} value={edit.age || ''} onChange={e => setEdit({ ...edit, age: Number(e.target.value) || undefined })} /></label>
              <label>الهاتف<input className={inp} value={edit.phone || ''} onChange={e => setEdit({ ...edit, phone: e.target.value })} /></label>
              <label>هاتف آخر<input className={inp} value={edit.phone2 || ''} onChange={e => setEdit({ ...edit, phone2: e.target.value })} /></label>
              <label>منطقة السكن<input className={inp} value={edit.area || ''} onChange={e => setEdit({ ...edit, area: e.target.value })} /></label>
              <label>رقم الهوية<input className={inp} value={edit.nationalId || ''} onChange={e => setEdit({ ...edit, nationalId: e.target.value })} /></label>
              <label className="col-span-2">العنوان<input className={inp} value={edit.address || ''} onChange={e => setEdit({ ...edit, address: e.target.value })} /></label>
              <label>تاريخ التعيين<input type="date" className={inp} value={edit.hireDate || ''} onChange={e => setEdit({ ...edit, hireDate: e.target.value })} /></label>
              <label>بدء الدوام / سماح (د)<span className="flex gap-1"><input type="time" className={inp} value={edit.shiftStart || ''} onChange={e => setEdit({ ...edit, shiftStart: e.target.value })} /><input type="number" className={inp} value={edit.graceMin ?? 0} onChange={e => setEdit({ ...edit, graceMin: Number(e.target.value) })} /></span></label>
              <label className="col-span-2">رمز الحضور السري (أرقام أو حروف، فريد في المتجر)<input data-testid="emp-code" className={inp} value={edit.code || ''} onChange={e => setEdit({ ...edit, code: e.target.value.trim() })} />{codeTaken(edit.code, edit.id) && <span className="text-rose-600">هذا الرمز مستخدم لموظف آخر</span>}</label>
              <label className="col-span-2">ملاحظات<textarea className={inp} value={edit.notes || ''} onChange={e => setEdit({ ...edit, notes: e.target.value })} /></label>
            </div>
            <div className="flex items-center gap-3 text-xs">
              {edit.photo ? <img src={edit.photo} className="w-14 h-14 rounded-full object-cover" /> : <span className="w-14 h-14 rounded-full bg-slate-200 flex items-center justify-center">👤</span>}
              <button onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-slate-100 font-bold">صورة شخصية</button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) setEdit({ ...edit, photo: await compressImage(f, 400) }); e.target.value = ''; }} />
            </div>
            <div className="border-t pt-2 space-y-2 text-xs"><b>صور المستمسكات</b>
              <div className="grid grid-cols-3 gap-2">{(edit.docs || []).map(d => <div key={d.id} className="relative text-center"><img src={d.img} onClick={() => setZoom(d.img)} className="w-full h-20 object-cover rounded" /><span>{d.label}</span><button onClick={() => setEdit({ ...edit, docs: edit.docs!.filter(x => x.id !== d.id) })} className="absolute top-0 left-0 bg-rose-600 text-white rounded px-1">✕</button></div>)}</div>
              <div className="flex gap-2"><select value={docLabel} onChange={e => setDocLabel(e.target.value)} className={inp}>{['هوية', 'بطاقة سكن', 'جنسية', 'شهادة', 'عقد', 'كفيل', 'أخرى'].map(x => <option key={x}>{x}</option>)}</select>
                <button data-testid="add-doc" onClick={() => docRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-bold whitespace-nowrap">📷 إضافة صورة</button></div>
              <input ref={docRef} type="file" accept="image/*" capture="environment" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) setEdit({ ...edit, docs: [...(edit.docs || []), { id: 'd_' + Date.now().toString(36), label: docLabel, img: await compressImage(f) }] }); e.target.value = ''; }} />
            </div>
            <div className="flex gap-2 pt-2">
              <button data-testid="emp-save" disabled={!edit.name.trim() || codeTaken(edit.code, edit.id)} onClick={() => { upsert({ ...edit, name: edit.name.trim() }); setEdit(null); }} className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-40">حفظ</button>
              {emps.some(x => x.id === edit.id) && <>
                <button onClick={() => { upsert({ ...edit, active: edit.active === false }); setEdit(null); }} className="px-3 rounded-xl bg-amber-50 text-amber-700 text-xs font-bold">{edit.active === false ? 'تفعيل' : 'إيقاف'}</button>
                <button onClick={() => { if (confirm('حذف الموظف نهائياً؟')) { save({ employees: emps.filter(x => x.id !== edit.id) }); setEdit(null); } }} className="px-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">حذف</button></>}
            </div>
          </div>
        </div>)}
      {zoom && <div className="fixed inset-0 z-[110] bg-black/80 flex items-center justify-center p-4" onClick={() => setZoom(null)}><img src={zoom} className="max-w-full max-h-full rounded-xl" /></div>}
    </div>
  );
}

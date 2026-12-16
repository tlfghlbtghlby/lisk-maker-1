import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { AttendanceRec, Employee } from '../types';
import { todayStr } from '../utils/staff';

type FileRow = { file: string; date: string; time: string; kind: string; name: string; code: string; late: number; photo: boolean };
type DayRow = { key: string; date: string; name: string; inAt?: string; outAt?: string; late: number; absent?: boolean; inFile?: string; outFile?: string };
const api = (): any => (typeof window !== 'undefined' ? (window as any).electronAPI : undefined);
const LS = 'mufakir_att_host';
const lsGet = () => { try { return localStorage.getItem(LS) || ''; } catch { return ''; } };

function Thumb({ file, onZoom }: { file?: string; onZoom: (src: string) => void }) {
  const [src, setSrc] = useState('');
  useEffect(() => { let on = true; if (file) api()?.attendancePhoto?.(file).then((s: string) => on && setSrc(s || '')).catch(() => {}); return () => { on = false; }; }, [file]);
  if (!file) return <span className="w-10 h-10 inline-block" />;
  return src ? <img src={src} onClick={() => onZoom(src)} className="w-10 h-10 rounded object-cover cursor-pointer" /> : <span className="w-10 h-10 rounded bg-slate-100 dark:bg-slate-700 inline-block" />;
}

/** سجل الحضور الكامل (القديم + صور برنامج «تسجيل الموظفين»). الصور محفوظة على هذا الجهاز فقط. */
export default function AttendancePhotosLog() {
  const { settings } = useApp() as any;
  const acc = settings.accounting || {};
  const emps: Employee[] = acc.employees || [];
  const cloud: AttendanceRec[] = acc.attendance || [];
  const canRecv = !!api()?.attendancePull;
  const [host, setHost] = useState(lsGet());
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [who, setWho] = useState('');
  const [zoom, setZoom] = useState('');

  const reload = useCallback(() => { api()?.attendanceReadAll?.().then((r: FileRow[]) => setFiles(Array.isArray(r) ? r : [])).catch(() => {}); }, []);
  useEffect(() => { reload(); }, [reload]);

  const pull = async () => {
    if (!host.trim() || !pin.trim()) { setMsg({ ok: false, text: 'اكتب عنوان IP والرقم السري' }); return; }
    setBusy(true); setMsg(null);
    try { localStorage.setItem(LS, host.trim()); } catch { /* تجاهل */ }
    const r = await api().attendancePull({ host: host.trim(), pin: pin.trim() });
    setBusy(false);
    if (r?.ok) { setMsg({ ok: true, text: r.added ? `تم استلام ${r.added} صورة جديدة` : 'لا توجد صور جديدة' }); reload(); } else setMsg({ ok: false, text: r?.error || 'تعذّر الاتصال' });
  };
  const sendEmps = async () => {
    if (!host.trim() || !pin.trim()) { setMsg({ ok: false, text: 'اكتب عنوان IP والرقم السري' }); return; }
    setBusy(true); setMsg(null);
    const r = await api().attendancePushEmployees({ host: host.trim(), pin: pin.trim(), employees: emps });
    setBusy(false);
    setMsg(r?.ok ? { ok: true, text: 'تم إرسال قائمة الموظفين (الأسماء والرموز) إلى برنامج تسجيل الموظفين' } : { ok: false, text: r?.error || 'تعذّر الاتصال' });
  };

  const rows = useMemo(() => {
    const m = new Map<string, DayRow>();
    for (const f of files) {
      const k = f.date + '|' + f.name; const r = m.get(k) || { key: k, date: f.date, name: f.name, late: 0 };
      if (f.kind === 'حضور') { r.inAt = f.time; r.late = f.late; r.inFile = f.photo ? f.file : undefined; } else { r.outAt = f.time; r.outFile = f.photo ? f.file : undefined; }
      m.set(k, r);
    }
    for (const c of cloud) {
      const name = emps.find(e => e.id === c.empId)?.name; if (!name) continue;
      const k = c.date + '|' + name; const r = m.get(k) || { key: k, date: c.date, name, late: 0 };
      if (!r.inAt) { r.inAt = c.inAt; r.late = c.lateMin || 0; } if (!r.outAt) r.outAt = c.outAt; if (c.absent) r.absent = true;
      m.set(k, r);
    }
    return [...m.values()].filter(r => r.date.startsWith(month) && (!who || r.name === who)).sort((a, b) => (a.date === b.date ? a.name.localeCompare(b.name, 'ar') : a.date < b.date ? 1 : -1));
  }, [files, cloud, emps, month, who]);
  const names = useMemo(() => [...new Set([...emps.map(e => e.name), ...files.map(f => f.name)])].filter(Boolean), [emps, files]);
  const inp = 'px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-sm bg-white dark:bg-slate-800';

  return (
    <div className="rounded-2xl border bg-white dark:bg-slate-800 p-3 space-y-3" data-testid="att-photos-log">
      <b className="text-sm">📷 سجل الحضور بالصور</b>
      {canRecv && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-700/40 p-2.5 space-y-2">
          <p className="text-xs text-slate-500">لاستلام صور الحضور من برنامج «تسجيل الموظفين» على نفس الشبكة: شغّل المشاركة في البرنامج هناك (إعدادات المدير) ثم اكتب العنوان والرقم السري الظاهرَين لك. تبقى الصور على هذا الجهاز فقط حتى لو انقطع الاتصال.</p>
          <div className="flex flex-wrap gap-2 items-center">
            <input dir="ltr" value={host} onChange={e => setHost(e.target.value)} placeholder="IP مثل 192.168.1.5:7789" className={inp + ' w-48'} />
            <input dir="ltr" value={pin} onChange={e => setPin(e.target.value)} placeholder="الرقم السري" inputMode="numeric" className={inp + ' w-32'} />
            <button disabled={busy} onClick={pull} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-bold disabled:opacity-50">{busy ? 'جارٍ...' : 'استلام الصور'}</button>
            <button disabled={busy} onClick={sendEmps} className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-600 text-sm font-bold disabled:opacity-50">إرسال قائمة الموظفين</button>
            <button onClick={() => api().attendanceOpenFolder()} className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-600 text-sm font-bold">📂 المجلد</button>
          </div>
          {msg && <div className={`rounded-lg px-3 py-2 text-xs font-bold ${msg.ok ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'}`}>{msg.text}</div>}
        </div>)}
      <div className="flex flex-wrap gap-2">
        <input type="month" value={month} onChange={e => setMonth(e.target.value)} className={inp} />
        <select value={who} onChange={e => setWho(e.target.value)} className={inp}><option value="">كل الموظفين</option>{names.map(n => <option key={n} value={n}>{n}</option>)}</select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-right">
          <thead><tr className="text-xs text-slate-500"><th className="p-1.5">التاريخ</th><th className="p-1.5">الموظف</th><th className="p-1.5">حضور</th><th className="p-1.5">انصراف</th><th className="p-1.5">التأخير</th><th className="p-1.5">الصور</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.key} className="border-t">
              <td className="p-1.5 whitespace-nowrap">{r.date}</td><td className="p-1.5 font-bold">{r.name}</td>
              <td className="p-1.5">{r.absent ? <span className="text-rose-600">غائب</span> : r.inAt || '—'}</td><td className="p-1.5">{r.outAt || '—'}</td>
              <td className="p-1.5">{r.late > 0 ? `${r.late} د` : '—'}</td>
              <td className="p-1.5"><div className="flex gap-1"><Thumb file={r.inFile} onZoom={setZoom} /><Thumb file={r.outFile} onZoom={setZoom} /></div></td>
            </tr>))}</tbody>
        </table>
        {!rows.length && <p className="text-center text-slate-400 text-sm p-4">لا توجد سجلات في هذا الشهر</p>}
      </div>
      {zoom && <div className="fixed inset-0 z-[130] bg-black/80 flex items-center justify-center p-4" onClick={() => setZoom('')}><img src={zoom} className="max-h-[85vh] max-w-full rounded-xl" /></div>}
    </div>
  );
}

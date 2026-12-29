import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { AttendanceRec, Employee } from '../types';
import { todayStr } from '../utils/staff';
import QRCode from 'qrcode';
import { staffCloudAvailable, createStaffKey, revokeStaffKeys, publishStaffEmployees, staffKeyCount, readCloudAttendance, type CloudAtt } from '../utils/staffCloud';

type FileRow = { file: string; date: string; time: string; kind: string; name: string; code: string; late: number; photo: boolean };
type DayRow = { key: string; date: string; name: string; inAt?: string; outAt?: string; late: number; absent?: boolean; inFile?: string; outFile?: string };
const api = (): any => (typeof window !== 'undefined' ? (window as any).electronAPI : undefined);
const LS = 'mufakir_att_key';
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
  const [cloudRecs, setCloudRecs] = useState<CloudAtt[]>([]);
  const cloud = useMemo(() => [...(acc.attendance || []), ...cloudRecs] as AttendanceRec[], [acc.attendance, cloudRecs]);
  const hasAcct = staffCloudAvailable();
  const [keyText, setKeyText] = useState('');
  const [qr, setQr] = useState('');
  const [nKeys, setNKeys] = useState(0);
  const loadAcct = useCallback(() => {
    if (!hasAcct) return;
    readCloudAttendance().then(setCloudRecs).catch(() => {});
    staffKeyCount().then(setNKeys).catch(() => {});
  }, [hasAcct]);
  useEffect(() => { loadAcct(); }, [loadAcct]);
  const acct = async (fn: () => Promise<string>) => {
    setBusy(true); setMsg(null);
    try { const t = await fn(); setMsg({ ok: true, text: t }); } catch { setMsg({ ok: false, text: 'تعذّر الاتصال بحسابك، حاول بعد قليل' }); }
    setBusy(false); loadAcct();
  };
  const makeKey = () => acct(async () => { const k = await createStaffKey(emps); setKeyText(k); setQr(await QRCode.toDataURL(k, { errorCorrectionLevel: 'L', margin: 2, width: 560 })); return 'تم إنشاء المفتاح. انسخه أو اعرض رمز QR على جهاز التسجيل'; });
  const stopKeys = () => acct(async () => { await revokeStaffKeys(); setKeyText(''); setQr(''); return 'أُوقفت كل المفاتيح. لن يتصل أي جهاز تسجيل بها بعد الآن'; });
  const sendAcctEmps = () => acct(async () => `تم نشر ${await publishStaffEmployees(emps)} موظف لبرنامج التسجيل`);
  const canRecv = !!api()?.attendancePull;
  const [key, setKey] = useState(lsGet());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [who, setWho] = useState('');
  const [zoom, setZoom] = useState('');

  const reload = useCallback(() => { api()?.attendanceReadAll?.().then((r: FileRow[]) => setFiles(Array.isArray(r) ? r : [])).catch(() => {}); }, []);
  useEffect(() => { reload(); }, [reload]);

  const pull = async () => {
    if (!key.trim()) { setMsg({ ok: false, text: 'الصق مفتاح المشاركة أولاً' }); return; }
    setBusy(true); setMsg(null);
    try { localStorage.setItem(LS, key.trim()); } catch { /* تجاهل */ }
    const r = await api().attendancePull({ key: key.trim() });
    setBusy(false);
    if (r?.ok) { setMsg({ ok: true, text: r.added ? `تم استلام ${r.added} صورة جديدة` : 'لا توجد صور جديدة' }); reload(); } else setMsg({ ok: false, text: r?.error || 'تعذّر الاتصال' });
  };
  const sendEmps = async () => {
    if (!key.trim()) { setMsg({ ok: false, text: 'الصق مفتاح المشاركة أولاً' }); return; }
    setBusy(true); setMsg(null);
    const r = await api().attendancePushEmployees({ key: key.trim(), employees: emps });
    setBusy(false);
    setMsg(r?.ok ? { ok: true, text: 'تم إرسال قائمة الموظفين (الأسماء والرموز، تُحفظ هناك مشفّرة) إلى برنامج تسجيل الموظفين' } : { ok: false, text: r?.error || 'تعذّر الاتصال' });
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
          <p className="text-xs text-slate-500">لاستلام صور الحضور من برنامج «تسجيل الموظفين» على نفس الشبكة: شغّل المشاركة في البرنامج هناك (إعدادات المدير) ثم انسخ مفتاح المشاركة الظاهر هناك وألصقه هنا. الاتصال مشفّر. تبقى الصور على هذا الجهاز فقط حتى لو انقطع الاتصال.</p>
          <div className="flex flex-wrap gap-2 items-center">
            <input dir="ltr" value={key} onChange={e => setKey(e.target.value)} placeholder="مفتاح المشاركة" className={inp + ' w-72'} />
            <button disabled={busy} onClick={pull} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-bold disabled:opacity-50">{busy ? 'جارٍ...' : 'استلام الصور'}</button>
            <button disabled={busy} onClick={sendEmps} className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-600 text-sm font-bold disabled:opacity-50">إرسال قائمة الموظفين</button>
            <button onClick={() => api().attendanceOpenFolder()} className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-600 text-sm font-bold">📂 المجلد</button>
          </div>
          {msg && <div className={`rounded-lg px-3 py-2 text-xs font-bold ${msg.ok ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'}`}>{msg.text}</div>}
        </div>)}
      {hasAcct && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-700/40 p-2.5 space-y-2" data-testid="att-key-card">
          <b className="text-xs">🔑 مفتاح برنامج التسجيل</b>
          <p className="text-xs text-slate-500">يُدخَل المفتاح مرة واحدة فقط في برنامج «تسجيل الموظفين» (لصقاً أو بمسح الرمز بكاميرته)، وبعدها يعمل البرنامج وحده بلا تسجيل دخول. يفتح الحضور فقط ولا يصل إلى فواتيرك أو حساباتك، ويمكن إيقافه في أي وقت. المفاتيح الفعّالة الآن: {nKeys}</p>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} onClick={makeKey} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-bold disabled:opacity-50">إنشاء مفتاح</button>
            <button disabled={busy} onClick={sendAcctEmps} className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-600 text-sm font-bold disabled:opacity-50">نشر قائمة الموظفين للتسجيل</button>
            <button disabled={busy || !nKeys} onClick={stopKeys} className="px-3 py-2 rounded-lg bg-rose-100 text-rose-800 text-sm font-bold disabled:opacity-50">إيقاف كل المفاتيح</button>
            <button disabled={busy} onClick={loadAcct} className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-600 text-sm font-bold disabled:opacity-50">تحديث السجل</button>
          </div>
          {!canRecv && msg && <div className={`rounded-lg px-3 py-2 text-xs font-bold ${msg.ok ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'}`}>{msg.text}</div>}
          {keyText && (
            <div className="flex flex-wrap gap-3 items-start">
              {qr && <img src={qr} alt="" className="w-72 h-72 max-w-full rounded bg-white p-1" />}
              <div className="flex-1 min-w-[200px] space-y-1">
                <textarea readOnly dir="ltr" value={keyText} rows={4} onFocus={e => e.currentTarget.select()} className={inp + ' w-full text-xs break-all'} />
                <button onClick={() => navigator.clipboard?.writeText(keyText).then(() => setMsg({ ok: true, text: 'تم النسخ' }), () => setMsg({ ok: false, text: 'تعذّر النسخ، انسخه يدوياً' }))} className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-600 text-xs font-bold">📋 نسخ المفتاح</button>
                <p className="text-[11px] text-rose-600">لا تعرض هذا المفتاح لأحد غير جهاز التسجيل. لا يظهر مرة أخرى بعد إغلاق الصفحة.</p>
              </div>
            </div>)}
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

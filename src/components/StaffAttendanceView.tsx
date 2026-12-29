import React, { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { Employee } from '../types';
import { monthStats, punch, todayStr } from '../utils/staff';
import AttendancePhotosLog from './AttendancePhotosLog';
import { avgDesc, describeFace, loadFace, matchFace, openCamera } from '../utils/face';

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export default function StaffAttendanceView() {
  const { settings, updateSettings } = useApp() as any;
  const acc = settings.accounting || {};
  const emps: Employee[] = (acc.employees || []).filter((e: Employee) => e.active !== false);
  const recs = acc.attendance || [];
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [photoOn, setPhotoOn] = useState(false);
  const [manage, setManage] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const saveAcc = (patch: any) => updateSettings({ accounting: { ...acc, ...patch } });

  const snap = async (): Promise<string | undefined> => {
    if (!photoOn || !navigator.mediaDevices?.getUserMedia) return undefined;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }); const v = videoRef.current!; v.srcObject = st; await v.play();
      await new Promise(r => setTimeout(r, 500)); const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * (v.videoHeight || 240) / (v.videoWidth || 320));
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height); st.getTracks().forEach(t => t.stop()); return c.toDataURL('image/jpeg', 0.6);
    } catch { return undefined; }
  };

  const doPunch = async (e: Employee, method: 'code' | 'finger' | 'face') => {
    const photo = await snap();
    const r = punch(recs, e, method, photo);
    if (r.kind === 'done') { setMsg({ ok: false, text: `${e.name}: سجّلت الحضور والانصراف اليوم مسبقاً` }); return; }
    saveAcc({ attendance: r.recs });
    setMsg({ ok: true, text: r.kind === 'in' ? `أهلاً ${e.name} — تم تسجيل الحضور ${r.time}${r.late ? ` (تأخير ${r.late} د)` : ''}` : `إلى اللقاء ${e.name} — تم تسجيل الانصراف ${r.time}` });
  };

  // قفل مؤقت بعد 5 محاولات خاطئة متتالية (يمنع تجريب الأكواد لتسجيل حضور زميل)
  const failsRef = useRef({ n: 0, until: 0 });
  const submitCode = () => {
    const c = code.trim(); setCode('');
    const now = Date.now();
    if (failsRef.current.until > now) { setMsg({ ok: false, text: `محاولات خاطئة كثيرة. انتظر ${Math.ceil((failsRef.current.until - now) / 1000)} ثانية` }); return; }
    const e = c ? emps.find(x => x.code === c) : null;
    if (!e) {
      failsRef.current.n += 1;
      if (failsRef.current.n >= 5) { failsRef.current = { n: 0, until: now + 60_000 }; setMsg({ ok: false, text: 'محاولات خاطئة كثيرة. انتظر دقيقة' }); return; }
      setMsg({ ok: false, text: 'رمز غير صحيح' }); return;
    }
    failsRef.current.n = 0;
    void doPunch(e, 'code');
  };

  const fingerSupported = typeof window !== 'undefined' && !!(window as any).PublicKeyCredential && !!navigator.credentials && settings.staffFingerOn !== false;
  const fingerLogin = async () => {
    const ids = emps.filter(e => e.credId);
    if (!ids.length) { setMsg({ ok: false, text: 'لم تُسجَّل بصمة لأي موظف بعد (من «إدارة البصمة والوجه»)' }); return; }
    try {
      const cred: any = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), userVerification: 'required', timeout: 60000, allowCredentials: ids.map(e => ({ type: 'public-key', id: unb64(e.credId!) })) } as any });
      const id = b64(cred.rawId); const e = ids.find(x => x.credId === id);
      if (e) void doPunch(e, 'finger'); else setMsg({ ok: false, text: 'بصمة غير معروفة' });
    } catch { setMsg({ ok: false, text: 'فشلت أو أُلغيت قراءة البصمة' }); }
  };
  const enrollFinger = async (e: Employee) => {
    try {
      const cred: any = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'المفكر المحاسبي' }, user: { id: new TextEncoder().encode(e.id), name: e.name, displayName: e.name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { userVerification: 'required', authenticatorAttachment: 'platform' }, timeout: 60000 } as any });
      saveAcc({ employees: (acc.employees || []).map((x: Employee) => x.id === e.id ? { ...x, credId: b64(cred.rawId) } : x) });
      setMsg({ ok: true, text: `سُجّلت بصمة ${e.name} على هذا الجهاز` });
    } catch { setMsg({ ok: false, text: 'تعذّر تسجيل البصمة (الجهاز لا يدعمها أو أُلغيت)' }); }
  };

  // ===== التعرف على الوجه =====
  const [faceMode, setFaceMode] = useState<null | { kind: 'scan' } | { kind: 'enroll'; emp: Employee }>(null);
  const [faceMsg, setFaceMsg] = useState('');
  const faceVid = useRef<HTMLVideoElement>(null);
  const stopRef = useRef(false);
  const runFace = async (mode: { kind: 'scan' } | { kind: 'enroll'; emp: Employee }) => {
    setFaceMode(mode); setFaceMsg('جارٍ تحميل نموذج الوجه...'); stopRef.current = false;
    let stream: MediaStream | null = null;
    try {
      const f = await loadFace(); await new Promise(r => setTimeout(r, 50));
      stream = await openCamera(faceVid.current!); setFaceMsg(mode.kind === 'scan' ? 'انظر إلى الكاميرا...' : 'انظر للكاميرا وحرّك رأسك قليلاً...');
      const v = faceVid.current!; const samples: number[][] = []; let lastId = '', streak = 0; const t0 = Date.now();
      while (!stopRef.current && Date.now() - t0 < 30000) {
        const d = await describeFace(f, v);
        if (d && mode.kind === 'enroll') { samples.push(d); setFaceMsg(`تم التقاط ${samples.length}/6`); if (samples.length >= 6) { const cur = (settings.accounting?.employees || []) as Employee[]; saveAcc({ employees: cur.map(x => x.id === mode.emp.id ? { ...x, faceDesc: avgDesc(samples) } : x) }); setMsg({ ok: true, text: `سُجّل وجه ${mode.emp.name}` }); break; } }
        if (d && mode.kind === 'scan') {
          const m = matchFace(d, emps); if (m && m.id === lastId) streak++; else { streak = m ? 1 : 0; lastId = m?.id || ''; }
          if (m && streak >= 2) { const e = emps.find(x => x.id === m.id)!; stopRef.current = true; await doPunch(e, 'face'); break; }
          setFaceMsg(m ? 'جارٍ التأكد...' : 'وجه غير معروف — حاول مجدداً');
        }
        await new Promise(r => setTimeout(r, 250));
      }
      if (!stopRef.current && Date.now() - t0 >= 30000) setMsg({ ok: false, text: 'انتهت المهلة دون تعرّف' });
    } catch { setMsg({ ok: false, text: 'تعذّر تشغيل الكاميرا أو نموذج الوجه' }); }
    stream?.getTracks().forEach(t => t.stop()); setFaceMode(null);
  };
  const faceSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && settings.staffFaceOn !== false;

  const today = todayStr();
  return (
    <div className="max-w-3xl mx-auto space-y-4 p-1" dir="rtl" data-testid="staff-attendance">
      <div className="rounded-3xl bg-gradient-to-br from-sky-500 to-indigo-700 text-white p-5 text-center space-y-3">
        <div className="text-lg font-black">🕘 حضور الموظفين</div>
        <input data-testid="att-code" value={code} onChange={e => setCode(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitCode()} placeholder="اكتب رمز الحضور" className="w-full max-w-xs mx-auto block text-center text-2xl tracking-widest rounded-2xl px-4 py-3 text-slate-900 outline-none" autoComplete="off" />
        <div dir="ltr" className="grid grid-cols-3 gap-2 max-w-xs mx-auto">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map(k => (
            <button key={k} data-testid={'key-' + k} onClick={() => k === '⌫' ? setCode(code.slice(0, -1)) : k === '✓' ? submitCode() : setCode(code + k)} className={`py-4 rounded-2xl text-xl font-black active:scale-95 ${k === '✓' ? 'bg-emerald-400 text-emerald-950' : 'bg-white/20'}`}>{k}</button>))}
        </div>
        <div className="flex gap-2 justify-center flex-wrap">
          {faceSupported && emps.some(e => e.faceDesc) && <button data-testid="att-face" onClick={() => runFace({ kind: 'scan' })} className="px-5 py-2.5 rounded-2xl bg-white text-indigo-700 font-black text-sm">🙂 وجه</button>}
          {fingerSupported && <button data-testid="att-finger" onClick={fingerLogin} className="px-5 py-2.5 rounded-2xl bg-white text-indigo-700 font-black text-sm">🖐️ بصمة</button>}
          <label className="px-4 py-2.5 rounded-2xl bg-white/20 text-sm font-bold flex items-center gap-2"><input type="checkbox" checked={photoOn} onChange={e => setPhotoOn(e.target.checked)} />لقطة كاميرا مع كل تسجيل</label>
        </div>
        <video ref={videoRef} className="hidden" playsInline muted />
        {faceMode && <div className="fixed inset-0 z-[120] bg-black/80 flex flex-col items-center justify-center gap-3 p-4"><video ref={faceVid} playsInline muted className="rounded-2xl max-h-[60vh] -scale-x-100" /><div className="text-white font-bold">{faceMsg}</div><button onClick={() => { stopRef.current = true; }} className="px-5 py-2 rounded-xl bg-white text-slate-800 font-bold">إلغاء</button></div>}
        {msg && <div data-testid="att-msg" className={`rounded-2xl px-4 py-3 text-sm font-bold ${msg.ok ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'}`}>{msg.text}</div>}
      </div>

      <div className="rounded-2xl border bg-white dark:bg-slate-800 p-3">
        <div className="flex justify-between items-center mb-2"><b className="text-sm">سجل اليوم {today}</b><button onClick={() => setManage(!manage)} className="text-xs font-bold text-indigo-600">{manage ? 'إخفاء' : 'إدارة البصمة والوجه'}</button></div>
        {emps.map(e => { const r = recs.find((x: any) => x.empId === e.id && x.date === today); const st = monthStats(recs, e.id, today.slice(0, 7));
          return (<div key={e.id} className="flex items-center gap-2 py-1.5 border-t first:border-0 text-sm flex-wrap">
            <span className="w-32 font-bold">{e.name}</span>
            <span className="text-xs text-slate-500 flex-1">{r?.absent ? 'غائب' : r?.inAt ? `دخل ${r.inAt}${(r.lateMin || 0) > 0 ? ` (تأخير ${r.lateMin}د)` : ''}${r.outAt ? ' · خرج ' + r.outAt : ''}` : 'لم يسجّل'}</span>
            <span className="text-[11px] text-slate-400">الشهر: {st.present} حضور · {st.late} تأخير</span>
            {r?.photo && <img src={r.photo} className="w-8 h-8 rounded object-cover" />}
            {manage && faceSupported && <button onClick={() => runFace({ kind: 'enroll', emp: e })} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold">{e.faceDesc ? '✓ وجه — إعادة' : 'تسجيل وجه'}</button>}
            {manage && fingerSupported && <button onClick={() => enrollFinger(e)} className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">{e.credId ? '✓ بصمة — إعادة' : 'تسجيل بصمة'}</button>}
          </div>); })}
        {!emps.length && <p className="text-center text-slate-400 text-sm p-4">أضف موظفين من تبويب «الموظفون» وحدّد لكل منهم رمز حضور.</p>}
        {manage && (
          <div className="flex flex-wrap gap-4 mt-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-700/40 text-xs font-bold" data-testid="att-method-switches">
            <label className="flex items-center gap-1.5"><input data-testid="sw-face" type="checkbox" checked={settings.staffFaceOn !== false} onChange={e => updateSettings({ staffFaceOn: e.target.checked })} />🙂 التعرف على الوجه</label>
            <label className="flex items-center gap-1.5"><input data-testid="sw-finger" type="checkbox" checked={settings.staffFingerOn !== false} onChange={e => updateSettings({ staffFingerOn: e.target.checked })} />🖐️ البصمة</label>
          </div>)}
        {manage && <p className="text-[11px] text-slate-500 mt-2">البصمة تُخزَّن داخل الجهاز نفسه (مستشعر الهاتف/الحاسبة) ولا تغادره؛ يلزم تسجيلها على كل جهاز يُستخدم للحضور.</p>}
      </div>
      <AttendancePhotosLog />
    </div>
  );
}

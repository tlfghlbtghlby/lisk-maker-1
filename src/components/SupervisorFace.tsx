import React, { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { avgDesc, describeFace, loadFace, matchFace, openCamera } from '../utils/face';

/** دخول المشرف بالوجه كطريقة إضافية (مع الرمز والبصمة). يُضبط تشغيله من الإعدادات (supFaceOn). */
export default function SupervisorFace({ onMatch, enrollSupId, beforeEnroll }: { onMatch: (supId: string) => void; enrollSupId?: string | null; beforeEnroll?: () => Promise<boolean> }) {
  const { settings, updateSettings } = useApp() as any;
  const sups: any[] = settings.supervisors || [];
  const [busy, setBusy] = useState<null | 'scan' | 'enroll'>(null);
  const [msg, setMsg] = useState('');
  const vid = useRef<HTMLVideoElement>(null);
  const stop = useRef(false);
  const camOk = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  if (settings.supFaceOn === false || !camOk) return null;
  const has = sups.some(s => s.faceDesc);

  const run = async (mode: 'scan' | 'enroll') => {
    if (mode === 'enroll' && (!enrollSupId || (beforeEnroll && !(await beforeEnroll())))) return;
    setBusy(mode); setMsg('جارٍ تحميل نموذج الوجه...'); stop.current = false;
    let stream: MediaStream | null = null; let done = false;
    try {
      const f = await loadFace(); await new Promise(r => setTimeout(r, 50));
      stream = await openCamera(vid.current!); setMsg('انظر إلى الكاميرا...');
      const samples: number[][] = []; let last = '', streak = 0; const t0 = Date.now();
      while (!stop.current && Date.now() - t0 < 30000) {
        const d = await describeFace(f, vid.current!);
        if (d && mode === 'enroll') {
          samples.push(d); setMsg(`تم التقاط ${samples.length}/6`);
          if (samples.length >= 6) { const desc = avgDesc(samples); updateSettings({ supervisors: sups.map(s => s.id === enrollSupId ? { ...s, faceDesc: desc } : s) }); setMsg('✓ سُجّل الوجه'); done = true; break; }
        } else if (d) {
          const m = matchFace(d, sups); if (m && m.id === last) streak++; else { streak = m ? 1 : 0; last = m?.id || ''; }
          if (m && streak >= 2) { done = true; stop.current = true; stream?.getTracks().forEach(t => t.stop()); setBusy(null); setMsg(''); onMatch(m.id); return; }
          setMsg(m ? 'جارٍ التأكد...' : 'وجه غير معروف');
        }
        await new Promise(r => setTimeout(r, 250));
      }
      if (!done && !stop.current) setMsg('انتهت المهلة دون تعرّف');
    } catch { setMsg('تعذّر تشغيل الكاميرا أو نموذج الوجه'); }
    stream?.getTracks().forEach(t => t.stop()); setBusy(null);
  };

  return (
    <div className="space-y-1.5" data-testid="sup-face">
      <div className="flex gap-2 flex-wrap items-center">
        {has && <button type="button" data-testid="sup-face-login" onClick={() => run('scan')} className="px-3 py-2 rounded-lg text-xs font-bold text-sky-900 bg-white border border-sky-300 cursor-pointer">🙂 دخول بالوجه</button>}
        {enrollSupId && <button type="button" data-testid="sup-face-enroll" onClick={() => run('enroll')} className="text-[11px] font-bold text-sky-700 hover:underline cursor-pointer">{sups.find(s => s.id === enrollSupId)?.faceDesc ? 'إعادة تسجيل وجه هذا المشرف' : 'تسجيل وجه هذا المشرف'}</button>}
      </div>
      {msg && <div className="text-[11px] font-bold text-sky-800">{msg}</div>}
      {busy && <div className="fixed inset-0 z-[200] bg-black/80 flex flex-col items-center justify-center gap-3 p-4"><video ref={vid} playsInline muted className="rounded-2xl max-h-[60vh] -scale-x-100" /><div className="text-white font-bold">{msg}</div><button type="button" onClick={() => { stop.current = true; }} className="px-5 py-2 rounded-xl bg-white text-slate-800 font-bold">إلغاء</button></div>}
    </div>
  );
}

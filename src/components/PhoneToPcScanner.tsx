import React, { useRef, useState } from 'react';
import { X, Wifi, Scan, CheckCircle2, AlertTriangle } from 'lucide-react';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { loadPcLink, savePcLink, pingPc, sendCodeToPc, errText } from '../utils/lanScanner';

/** الهاتف يمسح ويرسل الباركود إلى الكمبيوتر عبر الشبكة المحلية (راوتر أو نقطة اتصال) بدون إنترنت. */
export const PhoneToPcScanner: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const [link, setLink] = useState(loadPcLink);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const reopen = useRef(false);
  const [count, setCount] = useState(0);

  if (!isOpen) return null;

  const connect = async () => {
    setBusy(true); setStatus(null);
    savePcLink(link);
    const r = await pingPc(link);
    setBusy(false);
    setStatus(r.ok ? { ok: true, text: 'تم الاتصال بالكمبيوتر ✓' } : { ok: false, text: errText(r.error) });
    return r.ok;
  };

  const start = async () => { if (await connect()) { reopen.current = false; setCamOpen(true); } };

  const onScan = async (code: string) => {
    reopen.current = true;
    const r = await sendCodeToPc(link, code);
    if (r.ok) { setCount((c) => c + 1); setStatus({ ok: r.found, text: r.found ? `أُضيفت: ${r.name}` : `الباركود ${code} غير مسجل` }); }
    else { setStatus({ ok: false, text: errText(r.error) }); reopen.current = r.error === 'offline'; }
  };

  const onCamClose = () => {
    setCamOpen(false);
    if (reopen.current) { reopen.current = false; setTimeout(() => setCamOpen(true), 700); }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-3" dir="rtl" data-testid="phone2pc">
        <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-4 text-slate-800 dark:text-slate-100 shadow-2xl">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 font-bold"><Wifi className="w-5 h-5 text-emerald-600" /> إرسال الباركود إلى الكمبيوتر</div>
            <button onClick={() => { reopen.current = false; setCamOpen(false); onClose(); }} className="p-1 cursor-pointer"><X className="w-5 h-5" /></button>
          </div>
          <p className="text-[11px] text-slate-500 mb-3">يعمل على الشبكة المحلية فقط (راوتر، أو نقطة اتصال من الكمبيوتر أو الهاتف) دون إنترنت. فعّل الميزة من إعدادات البرنامج على الكمبيوتر وانسخ العنوان ورمز PIN.</p>
          <label className="text-xs font-bold">عنوان الكمبيوتر (IP)</label>
          <input data-testid="pc-host" dir="ltr" value={link.host} onChange={(e) => setLink({ ...link, host: e.target.value })} placeholder="192.168.1.10" className="w-full mt-1 mb-2 p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-center" />
          <label className="text-xs font-bold">رمز PIN</label>
          <input data-testid="pc-pin" dir="ltr" inputMode="numeric" maxLength={6} value={link.pin} onChange={(e) => setLink({ ...link, pin: e.target.value.replace(/\D/g, '') })} placeholder="123456" className="w-full mt-1 mb-3 p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-center" />
          <div className="flex gap-2">
            <button disabled={busy || !link.host || link.pin.length !== 6} onClick={connect} className="flex-1 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold text-sm disabled:opacity-50 cursor-pointer">اختبار الاتصال</button>
            <button disabled={busy || !link.host || link.pin.length !== 6} onClick={start} data-testid="pc-start" className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-1 cursor-pointer"><Scan className="w-4 h-4" /> ابدأ المسح</button>
          </div>
          {status && (
            <div className={`mt-3 p-2 rounded-lg text-xs flex items-start gap-2 ${status.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
              {status.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}<span>{status.text}</span>
            </div>
          )}
          {count > 0 && <div className="mt-2 text-center text-xs text-slate-500">أُرسل {count} باركود</div>}
        </div>
      </div>
      <BarcodeScannerModal isOpen={camOpen} onClose={onCamClose} onScan={onScan} title="امسح وسيصل الباركود للكمبيوتر" />
    </>
  );
};

import React, { useEffect, useState } from 'react';
import { sendViaWhatsApp } from '../utils/whatsapp';

type St = { status: 'off' | 'starting' | 'qr' | 'connected'; qr: string | null; phone: string | null; error: string | null };

// ربط رقم واتساب للمحل داخل البرنامج (ويندوز فقط) ليُرسل الرسائل وملفات PDF مباشرة
export default function WhatsAppLinkCard() {
  const api = (window as any).electronAPI;
  const [st, setSt] = useState<St>({ status: 'off', qr: null, phone: null, error: null });
  const [testNum, setTestNum] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!api?.waStatus) return;
    api.waStatus().then(setSt).catch(() => {});
    return api.onWaStatus?.(setSt);
  }, []);

  if (!api?.waStart) return null;

  const sendTest = async () => {
    setMsg('جارٍ الإرسال...');
    const r = await sendViaWhatsApp(testNum, 'رسالة تجربة من برنامج المفكر المحاسبي ✅');
    setMsg(r.ok ? r.note || 'تم' : r.note || 'تعذّر الإرسال');
  };

  return (
    <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2">
      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">ربط رقم واتساب المحل (إرسال مباشر)</span>
      <p className="text-[11px] text-slate-600 dark:text-slate-300">بعد الربط يُرسل البرنامج الرسائل وملفات PDF للزبائن بنفسه دون فتح واتساب. إن انقطع الربط يعود للطريقة العادية فلا تضيع الرسالة.</p>
      {st.status === 'connected' ? (
        <div className="space-y-2">
          <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">متصل بالرقم {st.phone ? '+' + st.phone : ''}</div>
          <div className="flex gap-2 flex-wrap items-center">
            <input value={testNum} onChange={(e) => setTestNum(e.target.value)} placeholder="رقم لتجربة الإرسال" dir="ltr"
              className="bg-white dark:bg-[#060b13] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs w-44 text-slate-900 dark:text-white" />
            <button onClick={sendTest} disabled={!testNum.trim()} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">أرسل رسالة تجربة</button>
            <button onClick={() => api.waUnlink().then(setSt)} className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100">فصل الرقم</button>
          </div>
          {msg && <div className="text-[11px] text-slate-600 dark:text-slate-300">{msg}</div>}
        </div>
      ) : (
        <div className="space-y-2">
          {st.status === 'qr' && st.qr && (
            <div className="space-y-1">
              <img src={st.qr} alt="" className="w-56 h-56 bg-white rounded-lg p-1" />
              <p className="text-[11px] text-slate-600 dark:text-slate-300">من هاتفك: واتساب ← الإعدادات ← الأجهزة المرتبطة ← ربط جهاز، ثم صوّر الرمز.</p>
            </div>
          )}
          {st.status === 'starting' && <div className="text-[11px] text-slate-600 dark:text-slate-300">جارٍ الاتصال...</div>}
          {st.error && <div className="text-[11px] text-rose-600">{st.error}</div>}
          {st.status === 'off' && (
            <button onClick={() => api.waStart().then(setSt)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">ربط رقم واتساب</button>
          )}
          {st.status !== 'off' && (
            <button onClick={() => api.waUnlink().then(setSt)} className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100">إلغاء</button>
          )}
        </div>
      )}
      <p className="text-[11px] text-amber-700 dark:text-amber-400">تنبيه: واتساب قد يحظر الأرقام التي ترسل رسائل كثيرة أو دعائية. يُفضَّل استخدام رقم احتياطي، ولا ترسل إلا لزبائنك المعتادين.</p>
    </div>
  );
}

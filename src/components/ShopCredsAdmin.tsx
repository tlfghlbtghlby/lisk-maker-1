import React, { useState, useEffect } from 'react';
import { shopAdminCall, getAdminKey } from '../utils/shopCloudPush';

/** حسابات المحل المحفوظة (للمدير العام فقط): إيميل Supabase، إيميل Google Play، كلمة مرور Supabase.
 *  تُخزَّن في جدول مقفل على الخادم ولا تصل إلى جهاز صاحب المحل؛ تظهر هنا بعد إدخال مفتاح الإدارة. */
export default function ShopCredsAdmin({ uid }: { uid: string }) {
  const [sbEmail, setSbEmail] = useState('');
  const [playEmail, setPlayEmail] = useState('');
  const [sbPass, setSbPass] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const hasKey = getAdminKey().length >= 16;

  useEffect(() => {
    let off = false;
    if (!hasKey) return;
    shopAdminCall({ action: 'get_creds', uid }).then((r) => {
      if (off) return;
      setSbEmail(r?.supabaseEmail || ''); setPlayEmail(r?.playEmail || ''); setSbPass(r?.supabasePassword || '');
    }).catch((e) => { if (!off) setMsg({ ok: false, text: e?.message || 'تعذّر تحميل البيانات' }); });
    return () => { off = true; };
  }, [uid, hasKey]);

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await shopAdminCall({ action: 'save_creds', uid, supabaseEmail: sbEmail.trim(), playEmail: playEmail.trim(), supabasePassword: sbPass });
      setMsg({ ok: true, text: 'تم الحفظ ✅' });
    } catch (e: any) { setMsg({ ok: false, text: e?.message || 'فشل الحفظ' }); }
    setBusy(false);
  };

  const field = 'w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500';
  return (
    <div className="bg-slate-800/80 p-3.5 rounded-xl border border-amber-500/30 space-y-2.5" dir="rtl">
      <div className="text-xs font-bold text-amber-300">حسابات المحل المحفوظة (للمدير العام فقط)</div>
      {!hasKey ? (
        <div className="text-[11px] text-slate-400">أدخل مفتاح الإدارة في صندوق «تعديلات سحابات المحلات» أعلى الجدول لتظهر وتُحفظ هذه البيانات.</div>
      ) : (
        <>
          <label className="block text-[11px] text-slate-400">إيميل تسجيل دخول حساب Supabase
            <input type="email" dir="ltr" value={sbEmail} onChange={(e) => setSbEmail(e.target.value)} className={field} autoComplete="off" />
          </label>
          <label className="block text-[11px] text-slate-400">إيميل Google Play (رمز الإيميل)
            <input type="text" dir="ltr" value={playEmail} onChange={(e) => setPlayEmail(e.target.value)} className={field} autoComplete="off" />
          </label>
          <label className="block text-[11px] text-slate-400">كلمة مرور حساب Supabase
            <div className="flex gap-1.5">
              <input type={show ? 'text' : 'password'} dir="ltr" value={sbPass} onChange={(e) => setSbPass(e.target.value)} className={field} autoComplete="new-password" />
              <button type="button" onClick={() => setShow((v) => !v)} className="px-2 text-[11px] rounded-lg bg-slate-700 text-slate-200 shrink-0">{show ? 'إخفاء' : 'إظهار'}</button>
            </div>
          </label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={save} disabled={busy} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-50">{busy ? 'جارٍ الحفظ…' : 'حفظ الحسابات'}</button>
            {msg && <span className={`text-[11px] ${msg.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{msg.text}</span>}
          </div>
          <div className="text-[10px] text-slate-500">تُحفظ في جدول مقفل على الخادم لا يصله إلا مفتاح الإدارة، وكلمة المرور تُخزَّن كنص ظاهر؛ لا تستخدم كلمة مرور تستعملها في مواضع أخرى.</div>
        </>
      )}
    </div>
  );
}

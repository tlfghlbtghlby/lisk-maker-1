import React, { useEffect, useState } from 'react';
import { BranchTransferModal } from './BranchTransferModal';
import { BranchTransfersLog } from './BranchTransfersLog';
import { useApp } from '../context/AppContext';

/** شريط ثابت يظهر عندما يكون المالك داخل حساب فرع: يعرض اسم الفرع وزر العودة لحسابه الرئيسي. */
export const BranchBanner: React.FC = () => {
  const { parentSession, currentUser, returnToParent, branchPerm } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ro = !!parentSession && branchPerm === 'read';
  // قراءة فقط: امنع إرسال النماذج (إضافة/تسديد/حفظ). الرفع نفسه ممنوع أيضاً في saveStoreToCloud.
  useEffect(() => {
    if (!ro) return;
    const h = (e: Event) => { e.preventDefault(); e.stopPropagation(); setErr('وضع القراءة فقط: لا يمكن الحفظ في هذا الفرع.'); };
    document.addEventListener('submit', h, true);
    return () => document.removeEventListener('submit', h, true);
  }, [ro]);
  const [tr, setTr] = useState(false);
  const [tlog, setTlog] = useState(false);
  if (!parentSession) return null;
  const back = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    const r = await returnToParent();
    if (!r.success) { setErr(r.error || 'تعذّرت العودة.'); setBusy(false); }
  };
  return (
    <div className="bg-amber-100 dark:bg-amber-950 border-b border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100 px-4 py-1.5 text-xs flex items-center gap-3" data-testid="branch-banner">
      <span className="font-bold truncate">أنت داخل فرع: {currentUser?.storeName || currentUser?.displayName || currentUser?.username}{branchPerm === 'read' ? ' (قراءة فقط — لا تُحفظ التعديلات)' : ''}</span>
      {branchPerm !== 'read' && <button type="button" onClick={() => setTr(true)} className="ms-auto px-3 py-1 rounded-lg bg-white/70 text-amber-900 font-bold cursor-pointer shrink-0">🚚 نقل مخزون</button>}
      <button type="button" onClick={() => setTlog(true)} className={`${branchPerm === 'read' ? 'ms-auto ' : ''}px-3 py-1 rounded-lg bg-white/70 text-amber-900 font-bold cursor-pointer shrink-0`}>📦 المنقول</button>
      <button type="button" disabled={busy} onClick={back} className="px-3 py-1 rounded-lg bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50 shrink-0">{busy ? 'جاري الرفع والعودة…' : `العودة إلى ${parentSession.storeName || parentSession.displayName || 'الحساب الرئيسي'}`}</button>
      {tr && <BranchTransferModal onClose={() => setTr(false)} />}
      {tlog && <BranchTransfersLog onClose={() => setTlog(false)} />}
      {err && <span className="text-rose-700 dark:text-rose-300" role="alert">{err}</span>}
    </div>
  );
};

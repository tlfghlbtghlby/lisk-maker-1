import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isApplied, pendingAll, removePending, type TransferRec } from '../utils/branchTransfers';


/** شريط تقدم النقل: خُصمت من المصدر ← بانتظار دخول الفرع ← وصلت. */
const TransferProgress: React.FC<{ st: 'pending' | 'done' | 'unknown' | 'in' }> = ({ st }) => {
  const pct = st === 'done' || st === 'in' ? 100 : st === 'unknown' ? 66 : 50;
  const bar = st === 'unknown' ? 'bg-amber-500' : st === 'pending' ? 'bg-sky-500' : 'bg-emerald-500';
  const steps = st === 'in' ? ['خُصمت من الفرع المرسِل', 'وصلت', 'أُضيفت إلى مخزونك'] : ['خُصمت من مخزونك', st === 'unknown' ? 'لم يتأكد وصولها' : 'بانتظار دخول الفرع', 'وصلت'];
  const reached = st === 'pending' ? 1 : st === 'unknown' ? 1 : 3;
  return (
    <div className="mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="تقدم النقل">
      <div className="h-2 rounded-full bg-slate-200 overflow-hidden"><div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} /></div>
      <div className="flex justify-between mt-1 text-[11px] text-slate-600">
        {steps.map((t, i) => <span key={i} className={i < reached ? 'font-bold text-slate-800' : ''}>{i < reached ? '✓ ' : '○ '}{t}</span>)}
      </div>
    </div>
  );
};

/** «المنقول»: قوائم نقل المخزون بين الفروع، منفصلة عن المبيعات والفواتير. */
export const BranchTransfersLog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { settings, updateSettings, products, addProductsBulk, currentUser } = useApp() as any;
  const me = String(currentUser?.uid || '');
  const list: TransferRec[] = Array.isArray((settings as any)?.branchTransfers) ? (settings as any).branchTransfers : [];
  const [, bump] = useState(0);
  const [open, setOpen] = useState('');
  const pend = new Set(pendingAll().filter((t) => t.fromUid === me).map((t) => t.id));
  const cur = (settings as any)?.currency || '';
  // حالة النقل الصادر: بانتظار (سجل معلّق على هذا الجهاز) / وصل (استلمه المستلم من هذا الجهاز) / غير مؤكد (لا هذا ولا ذاك، مثلاً بعد مسح بيانات الجهاز)
  const state = (r: TransferRec): 'pending' | 'done' | 'unknown' => (pend.has(r.id) ? 'pending' : isApplied(r.id) ? 'done' : 'unknown');
  const cancel = async (r: TransferRec) => {
    const unk = state(r) === 'unknown';
    if (!window.confirm(unk
      ? `لا يوجد على هذا الجهاز ما يثبت أن «${r.peerName}» استلم هذه الكميات. افتح «${r.peerName}» وتأكد من «المنقول» فيه أولاً: إن وجدت القائمة هناك فلا تُرجع الكميات (ستتكرر). هل تريد إرجاع الكميات إلى مخزونك الآن؟`
      : `إلغاء النقل؟ ستعود الكميات إلى مخزونك لأن «${r.peerName}» لم يستلمها بعد.`)) return;
    const upd: any[] = [];
    for (const l of r.lines) { const p = (products as any[]).find((x) => (l.code && String(x.code) === l.code) || x.name === l.name); if (p) upd.push({ ...p, stock: Math.round(((Number(p.stock) || 0) + Number(l.qty)) * 1000) / 1000, updatedAt: new Date().toISOString() }); }
    if (upd.length) { const res = await addProductsBulk(upd); if (!res?.success) { window.alert(res?.error || 'تعذّر إرجاع الكميات.'); return; } }
    removePending(r.id);
    updateSettings({ branchTransfers: list.filter((x) => x.id !== r.id) } as any);
    bump((n) => n + 1);
  };
  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-4 no-print" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col" data-testid="transfers-log">
        <div className="flex items-center justify-between px-5 py-3 border-b"><h3 className="font-black text-sm text-slate-800">📦 المنقول</h3><button onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5" /></button></div>
        <div className="p-3 overflow-auto text-xs space-y-2">
          {list.length === 0 && <div className="text-slate-500 p-4 text-center">لا توجد قوائم منقولة بعد.</div>}
          {list.map((r) => (
            <div key={r.id} className="border border-slate-200 rounded-xl p-2.5">
              <button type="button" onClick={() => setOpen(open === r.id ? '' : r.id)} className="w-full text-start flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-bold text-slate-800">{r.dir === 'out' ? `منقول إلى «${r.peerName}»` : `منقول من «${r.peerName}»`}</span>
                <span className="text-slate-500 shrink-0">{new Date(r.at).toLocaleString('ar-IQ')}</span>
              </button>
              <div className="text-slate-600 mt-1">{r.lines.length} مادة · بالكلفة {Math.round(r.value).toLocaleString('en-US')} {cur}{r.dir === 'out' ? (state(r) === 'pending' ? ' · بانتظار دخول الفرع من هذا الجهاز' : state(r) === 'done' ? ' · ✓ وصل' : ' · ⚠ لم يتأكد وصوله') : ''}</div>
              <TransferProgress st={r.dir === 'out' ? state(r) : 'in'} />
              {open === r.id && <div className="mt-2 space-y-0.5">{r.lines.map((l, i) => <div key={i} className="flex justify-between"><span>{l.name}</span><span>× {l.qty}</span></div>)}
                {r.dir === 'out' && state(r) !== 'done' && <button type="button" onClick={() => cancel(r)} className="mt-2 px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer">{state(r) === 'pending' ? 'إلغاء النقل' : 'لم يصل: أرجع الكميات'}</button>}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { pendingAll, removePending, type TransferRec } from '../utils/branchTransfers';

/** «المنقول»: قوائم نقل المخزون بين الفروع، منفصلة عن المبيعات والفواتير. */
export const BranchTransfersLog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { settings, updateSettings, products, addProductsBulk, currentUser } = useApp() as any;
  const me = String(currentUser?.uid || '');
  const list: TransferRec[] = Array.isArray((settings as any)?.branchTransfers) ? (settings as any).branchTransfers : [];
  const [, bump] = useState(0);
  const [open, setOpen] = useState('');
  const pend = new Set(pendingAll().filter((t) => t.fromUid === me).map((t) => t.id));
  const cur = (settings as any)?.currency || '';
  const cancel = async (r: TransferRec) => {
    if (!window.confirm(`إلغاء النقل؟ ستعود الكميات إلى مخزونك لأن «${r.peerName}» لم يستلمها بعد.`)) return;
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
              <div className="text-slate-600 mt-1">{r.lines.length} مادة · بالكلفة {Math.round(r.value).toLocaleString('en-US')} {cur}{r.dir === 'out' && pend.has(r.id) ? ' · بانتظار دخول الفرع من هذا الجهاز' : ''}</div>
              {open === r.id && <div className="mt-2 space-y-0.5">{r.lines.map((l, i) => <div key={i} className="flex justify-between"><span>{l.name}</span><span>× {l.qty}</span></div>)}
                {r.dir === 'out' && pend.has(r.id) && <button type="button" onClick={() => cancel(r)} className="mt-2 px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer">إلغاء النقل</button>}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

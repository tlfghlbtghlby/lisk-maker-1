import React, { useState, useMemo, useRef, useEffect } from 'react';
import { X, ScanLine, Check } from 'lucide-react';

export interface SerialNeed {
  productId: string;
  name: string;
  count: number;
  available: string[];
  selected: string[];
}

interface Props {
  needs: SerialNeed[];
  onConfirm: (assign: Record<string, string[]>) => void;
  onCancel: () => void;
}

/** نافذة اختيار/مسح الأرقام التسلسلية للمواد المتتبَّعة قبل إتمام البيع */
const SerialPickerModal: React.FC<Props> = ({ needs, onConfirm, onCancel }) => {
  const [sel, setSel] = useState<Record<string, string[]>>(() => {
    const o: Record<string, string[]> = {};
    needs.forEach(n => { o[n.productId] = n.selected.filter(s => n.available.includes(s)).slice(0, n.count); });
    return o;
  });
  const [q, setQ] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => { firstRef.current?.focus(); }, []);

  const toggle = (pid: string, sn: string, count: number) => {
    setMsg('');
    setSel(prev => {
      const cur = prev[pid] || [];
      if (cur.includes(sn)) return { ...prev, [pid]: cur.filter(x => x !== sn) };
      if (cur.length >= count) { setMsg('اكتمل العدد المطلوب لهذه المادة، ألغِ رقماً أولاً.'); return prev; }
      return { ...prev, [pid]: [...cur, sn] };
    });
  };

  const submitScan = (n: SerialNeed) => {
    const code = (q[n.productId] || '').trim();
    if (!code) return;
    const hit = n.available.find(a => a.toLowerCase() === code.toLowerCase());
    if (!hit) { setMsg(`الرقم «${code}» غير موجود ضمن الأرقام المتاحة لهذه المادة.`); return; }
    if (!(sel[n.productId] || []).includes(hit)) toggle(n.productId, hit, n.count);
    setQ(prev => ({ ...prev, [n.productId]: '' }));
  };

  const allDone = needs.every(n => (sel[n.productId] || []).length === n.count);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 bg-slate-900/60" dir="rtl">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-4 border-b flex items-center justify-between bg-slate-900 text-white">
          <div className="flex items-center gap-2 font-bold"><ScanLine className="w-5 h-5" /> الأرقام التسلسلية للمواد المباعة</div>
          <button onClick={onCancel} className="p-1 hover:bg-white/10 rounded"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-4 overflow-y-auto space-y-5">
          {needs.map((n, idx) => {
            const chosen = sel[n.productId] || [];
            const term = (q[n.productId] || '').trim().toLowerCase();
            const shown = n.available.filter(a => !term || a.toLowerCase().includes(term)).slice(0, 60);
            return (
              <div key={n.productId} className="border border-slate-200 rounded-xl p-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="font-bold text-slate-800">{n.name}</div>
                  <div className={`text-sm font-bold ${chosen.length === n.count ? 'text-emerald-600' : 'text-amber-600'}`}>{chosen.length} / {n.count}</div>
                </div>
                <input
                  ref={idx === 0 ? firstRef : undefined}
                  value={q[n.productId] || ''}
                  onChange={e => setQ(prev => ({ ...prev, [n.productId]: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitScan(n); } }}
                  placeholder="امسح الرقم التسلسلي أو اكتبه ثم Enter"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm mb-2"
                  style={{ fontFamily: "'Segoe UI', Tahoma, Arial, sans-serif" }}
                />
                {n.available.length === 0 ? (
                  <div className="text-sm text-red-600">لا توجد أرقام تسلسلية متاحة لهذه المادة. أضفها من بطاقة المادة.</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                    {shown.map(sn => {
                      const on = chosen.includes(sn);
                      return (
                        <button key={sn} onClick={() => toggle(n.productId, sn, n.count)}
                          className={`px-2 py-1 rounded-lg text-xs border ${on ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}>
                          {on && <Check className="w-3 h-3 inline ml-1" />}{sn}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          {msg && <div className="text-sm text-red-600">{msg}</div>}
        </div>
        <div className="p-3 border-t flex gap-2 justify-end">
          <button onClick={onCancel} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-sm">رجوع</button>
          <button disabled={!allDone} onClick={() => onConfirm(sel)}
            className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold disabled:opacity-40">تأكيد ومتابعة البيع</button>
        </div>
      </div>
    </div>
  );
};

export default SerialPickerModal;

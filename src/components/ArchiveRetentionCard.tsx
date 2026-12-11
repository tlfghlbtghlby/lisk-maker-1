import React, { useEffect, useState } from 'react';
import { cancelArchiveRequest, getArchivePolicy, requestArchiveMonths, type ArchivePolicy } from '../utils/archivePolicy';

const lab = (m: number) => (m === 12 ? 'سنة' : `${m} أشهر`);

/** مدة بقاء السجلات في سحابة المحل: الافتراضي 3 أشهر، وأي زيادة تحتاج موافقة المدير. */
export const ArchiveRetentionCard: React.FC = () => {
  const [pol, setPol] = useState<ArchivePolicy | null>(null);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = () => getArchivePolicy().then(setPol).catch(() => setMsg('تعذّر قراءة الإعداد، تحقق من الاتصال.'));
  useEffect(() => { void load(); }, []);
  const change = async (m: number) => {
    if (!pol || m === pol.months || busy) return;
    setBusy(true); setMsg('');
    try { const p = await requestArchiveMonths(m); setPol(p); setMsg(p.pending ? `أُرسل طلب التغيير إلى ${lab(m)} للإدارة. تبقى المدة الحالية (${lab(p.months)}) إلى أن يوافق المدير.` : `تم ضبط المدة على ${lab(p.months)}.`); }
    catch (e: any) { setMsg(e?.message || 'تعذّر الإرسال.'); }
    setBusy(false);
  };
  const cancel = async () => { setBusy(true); try { setPol(await cancelArchiveRequest()); setMsg('أُلغي الطلب.'); } catch (e: any) { setMsg(e?.message || ''); } setBusy(false); };
  return (
    <div className="col-span-full p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2" data-testid="archive-retention">
      <h4 className="text-xs font-black text-slate-900 dark:text-white">🗄 مدة بقاء السجلات في سحابة المحل</h4>
      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">بعد نجاح نسخة احتياطية (تليجرام أو المجلد اليومي) تُخرَج السجلات الأقدم من هذه المدة من السحابة: الفواتير، السندات، الشفتات، عروض الخصم المنتهية، وحركات المواد. تبقى محفوظة على هذا الجهاز وفي ملفات النسخ الاحتياطية، وتستطيع تصفحها أو استعادتها من الزر أعلاه. لا تُخرَج الفواتير والسندات التي بقي عليها دين. المدة الافتراضية 3 أشهر، وزيادتها تحتاج موافقة الإدارة.</p>
      <div className="flex items-center gap-2 flex-wrap text-xs">
        <select disabled={!pol || busy} value={pol?.months ?? 3} onChange={(e) => change(Number(e.target.value))} className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white" data-testid="archive-months">
          {[3, 6, 9, 12].map((m) => <option key={m} value={m}>أقدم من {lab(m)}</option>)}
        </select>
        {pol?.pending && <><span className="text-amber-700 dark:text-amber-400 font-bold">⏳ بانتظار موافقة الإدارة على {lab(pol.pending.months)}</span><button type="button" disabled={busy} onClick={cancel} className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer">إلغاء الطلب</button></>}
      </div>
      {msg && <div className="text-xs text-emerald-700 dark:text-emerald-400" role="status">{msg}</div>}
    </div>
  );
};

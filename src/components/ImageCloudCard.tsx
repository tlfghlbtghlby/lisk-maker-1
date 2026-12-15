import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { IMG_LIMITS, imageUsageToday, onCloudUsage } from '../utils/cloudUsage';
import { imageCloudKind, onImgStats } from '../utils/cloudImages';
import { Meter, fmtBytes } from './CloudUsageCard';

const AVG_IMG = 30 * 1024; // صورة 480px ≈ 20-40 كيلوبايت

/** استهلاك سحابة الصور: النوع + الخروج والتخزين والعمليات، كل واحد خط ورقم */
export const ImageCloudCard: React.FC = () => {
  const { settings } = useApp() as any;
  const [, tick] = useState(0);
  useEffect(() => { const a = onCloudUsage(() => tick((n) => n + 1)); const b = onImgStats(() => tick((n) => n + 1)); return () => { a(); b(); }; }, []);
  const kind = imageCloudKind();
  const L = IMG_LIMITS[kind];
  const u = imageUsageToday();
  const stored = Object.keys(settings?.cloudImgMap || {}).length * AVG_IMG;
  const ops = u.reads + u.writes;
  const opsLimit = L.readsDay + L.writesDay;
  return (
    <div className="bg-white dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3" data-testid="image-cloud-card">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h4 className="text-sm font-black text-slate-900 dark:text-white">🖼 سحابة الصور</h4>
        <span className="px-2.5 py-1 rounded-lg text-xs font-black bg-sky-50 text-sky-800 border border-sky-200">{L.name}</span>
      </div>
      <Meter label="الخروج اليوم (صور نزّلها هذا الجهاز)" value={fmtBytes(u.down)} limit={L.egressDay ? fmtBytes(L.egressDay) : undefined} pct={L.egressDay ? (u.down / L.egressDay) * 100 : null} note={L.egressDay ? undefined : 'بلا حد للخروج في هذه السحابة'} />
      <Meter label="مساحة الصور المخزّنة (تقدير)" value={fmtBytes(stored)} limit={fmtBytes(L.storage)} pct={(stored / L.storage) * 100} />
      <Meter label="عمليات الصور اليوم (رفع + تنزيل)" value={ops.toLocaleString()} limit={Math.round(opsLimit).toLocaleString()} pct={(ops / opsLimit) * 100} />
      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">الأرقام تخص هذا الجهاز فقط ولا تشمل ما يشاهده الزبائن في كاشف الأسعار. الحدود: {kind === 'advanced' ? 'تخزين 10 جيجا، مليون عملية رفع و10 ملايين عملية قراءة شهرياً.' : 'تخزين 1 جيجا وخروج 5 جيجا شهرياً.'}</p>
    </div>
  );
};

export default ImageCloudCard;

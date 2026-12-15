import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { CLOUD_LIMITS, CloudKind, cloudUsageToday, onCloudUsage } from '../utils/cloudUsage';

export const fmtBytes = (n: number) => n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(2) + ' جيجابايت' : n >= 1024 ** 2 ? (n / 1024 ** 2).toFixed(1) + ' ميجابايت' : Math.round(n / 1024) + ' كيلوبايت';

export const Meter: React.FC<{ label: string; value: string; limit?: string; pct: number | null; note?: string }> = ({ label, value, limit, pct, note }) => {
  const p = pct === null ? 0 : Math.min(100, Math.max(0, pct));
  const color = p >= 90 ? 'bg-rose-500' : p >= 70 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="space-y-1" data-testid="cloud-meter">
      <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200"><span>{label}</span><span>{value}{limit ? ` / ${limit}` : ''}</span></div>
      <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div className={`h-full ${color} transition-all`} style={{ width: `${p}%` }} /></div>
      {note && <div className="text-[10px] text-slate-500 dark:text-slate-400">{note}</div>}
    </div>
  );
};

/** عدّادات استهلاك السحابة اليوم على شكل خط ورقم: البيانات المنزّلة، التخزين، الطلبات */
export const CloudUsageCard: React.FC = () => {
  const { currentUser, products, customers, invoices, settings } = useApp() as any;
  const [, tick] = useState(0);
  useEffect(() => onCloudUsage(() => tick((n) => n + 1)), []);
  const kind: CloudKind = (currentUser as any)?.cloudType === 'cloudflare' ? 'advanced' : 'regular';
  const L = CLOUD_LIMITS[kind];
  const u = cloudUsageToday();
  const dataBytes = useMemo(() => { try { return JSON.stringify({ products, customers, invoices, settings }).length; } catch { return 0; } }, [products, customers, invoices, settings]);
  return (
    <div className="bg-white dark:bg-[#0b1728] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3" data-testid="cloud-usage-card">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h4 className="text-sm font-black text-slate-900 dark:text-white">☁ استهلاك السحابة اليوم</h4>
        <span data-testid="cloud-kind" className="px-2.5 py-1 rounded-lg text-xs font-black bg-sky-50 text-sky-800 border border-sky-200">{L.name}</span>
      </div>
      <Meter label="البيانات المنزّلة اليوم" value={fmtBytes(u.bytes)} limit={L.egressDay ? fmtBytes(L.egressDay) : undefined} pct={L.egressDay ? (u.bytes / L.egressDay) * 100 : null} note={L.egressDay ? undefined : 'بلا حد يومي في هذه السحابة'} />
      <Meter label="حجم بيانات المحل المخزّنة" value={fmtBytes(dataBytes)} limit={fmtBytes(L.storage)} pct={(dataBytes / L.storage) * 100} />
      <Meter label="الطلبات والأحداث اليوم" value={u.req.toLocaleString()} limit={L.reqDay.toLocaleString()} pct={(u.req / L.reqDay) * 100} />
      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">الأرقام تقريبية وتخص هذا الجهاز فقط (تُصفَّر كل يوم)، والحدود تقدير يومي من حد الشهر. إن كان لديك أكثر من جهاز فاستهلاك الحساب أعلى منها.</p>
    </div>
  );
};

export default CloudUsageCard;

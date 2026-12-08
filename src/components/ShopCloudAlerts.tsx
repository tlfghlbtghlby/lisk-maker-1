import React, { useEffect, useState } from 'react';
import { shopAdminCall, getAdminKey } from '../utils/shopCloudPush';

type Alert = { uid: string; store: string; first_failed_at: string; fail_count: number; last_error: string };
const ago = (iso: string) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (!isFinite(m)) return '';
  return m < 60 ? `منذ ${Math.max(m, 1)} دقيقة` : m < 1440 ? `منذ ${Math.floor(m / 60)} ساعة` : `منذ ${Math.floor(m / 1440)} يوم`;
};

/** تحذيرات سحابات المحلات التي لم تردّ على الفحص اليومي (تختفي تلقائياً عند أول رد ناجح) */
export default function ShopCloudAlerts() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const load = async () => {
    if (getAdminKey().length < 16) return;
    try { const r = await shopAdminCall({ action: 'alerts_list' }); setAlerts(r.alerts || []); } catch { setAlerts(null); }
  };
  useEffect(() => { load(); }, []);
  if (!alerts || alerts.length === 0) return null;
  return (
    <div data-testid="cloud-alerts" className="mb-3 p-3 rounded-xl border border-rose-700 bg-rose-950/40 space-y-1.5">
      <div className="flex items-center justify-between">
        <div className="text-xs font-black text-rose-300">⚠ {alerts.length} سحابة لا ترد</div>
        <button type="button" onClick={load} className="text-[11px] font-bold px-2 py-1 rounded-lg bg-slate-700 text-white cursor-pointer">تحديث</button>
      </div>
      {alerts.map((a) => (
        <div key={a.uid} className="text-[11px] text-rose-100">
          <b>{a.store}</b> — لا ترد {ago(a.first_failed_at)} (فشل {a.fail_count} مرة)
          <div className="text-rose-300/80 break-words font-mono" dir="ltr">{String(a.last_error || '').slice(0, 120)}</div>
        </div>
      ))}
    </div>
  );
}

import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { detectPlatform, getOrCreateDeviceId, PLATFORM_LABELS, platformOf, type DevicePlatform } from '../utils/deviceSession';

/** تسمية أجهزة المحل (كاشير 1، هاتف المدير…) وتعيين الجهاز الرئيسي للمدير؛ تظهر في جلسة الأدمن فقط. */
export const DeviceNamesCard: React.FC = () => {
  const { settings, updateSettings, deviceSessions } = useApp();
  const myId = getOrCreateDeviceId();
  const myPlatform: DevicePlatform = detectPlatform();
  const labels: Record<string, string> = (settings as any).deviceLabels || {};
  const main: { web?: string; android?: string } = (settings as any).mainDevices || {};
  const [draft, setDraft] = useState<Record<string, string>>({});

  // الأجهزة المعروفة: جلسات السحابة + هذا الجهاز
  const devices: { id: string; name: string; platform: DevicePlatform; me: boolean }[] = [];
  const seen = new Set<string>();
  const push = (id: string, name: string, platform: DevicePlatform, me: boolean) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    devices.push({ id, name, platform, me });
  };
  push(myId, 'هذا الجهاز', myPlatform, true);
  for (const s of (deviceSessions || []) as any[]) push(s.deviceId, s.deviceName || 'جهاز', platformOf(s), s.deviceId === myId);

  const slot = (p: DevicePlatform): 'android' | 'web' => (p === 'android' ? 'android' : 'web');
  const saveName = (id: string) => {
    const v = (draft[id] ?? labels[id] ?? '').trim();
    const next = { ...labels };
    if (v) next[id] = v; else delete next[id];
    updateSettings({ deviceLabels: next } as any);
  };
  const toggleMain = (id: string, p: DevicePlatform) => {
    const k = slot(p);
    const next = { ...main };
    if (next[k] === id) delete next[k]; else next[k] = id;
    updateSettings({ mainDevices: next } as any);
  };

  return (
    <div className="bg-white dark:bg-[#0b1728] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3" data-testid="device-names-card">
      <div>
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">أسماء الأجهزة والجهاز الرئيسي</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          سمِّ كل جهاز (كاشير 1، كاشير 2، المشرف، حاسوب الإدارة…) لتظهر الأسماء في الجلسات وسجل التدقيق. والجهاز الرئيسي للمدير واحد للويب/ويندوز وواحد للأندرويد.
        </p>
      </div>
      <div className="space-y-2">
        {devices.map((d) => {
          const isMain = main[slot(d.platform)] === d.id;
          return (
            <div key={d.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070e1b] flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 sm:w-40 shrink-0">
                {d.name}{d.me ? ' (هذا الجهاز)' : ''}<br />{PLATFORM_LABELS[d.platform]}
              </div>
              <input
                value={draft[d.id] ?? labels[d.id] ?? ''}
                onChange={(e) => setDraft({ ...draft, [d.id]: e.target.value })}
                onBlur={() => { if (draft[d.id] !== undefined && draft[d.id] !== (labels[d.id] ?? '')) saveName(d.id); }}
                placeholder="اسم الجهاز: كاشير 1، هاتف المدير…"
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => toggleMain(d.id, d.platform)}
                className={`px-3 py-1.5 text-[11px] font-bold rounded-lg border cursor-pointer ${isMain ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white dark:bg-[#0b1728] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600'}`}
              >
                {isMain ? '★ الجهاز الرئيسي' : 'اجعله رئيسياً'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default DeviceNamesCard;

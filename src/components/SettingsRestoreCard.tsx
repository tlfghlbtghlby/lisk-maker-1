import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { readBackupFileText } from '../utils/backupFile';

const SECTIONS: { key: string; label: string; get: (s: any) => any[] }[] = [
  { key: 'promotions', label: 'العروض والخصومات', get: (s) => s?.promotions || [] },
  { key: 'employees', label: 'الموظفون (المحاسبة والحضور)', get: (s) => s?.accounting?.employees || [] },
  { key: 'suppliers', label: 'الموردون', get: (s) => s?.suppliers || [] },
  { key: 'deliveryCompanies', label: 'شركات التوصيل', get: (s) => s?.deliveryCompanies || [] },
  { key: 'ePayMethods', label: 'طرق الدفع الإلكتروني', get: (s) => s?.ePayMethods || [] },
  { key: 'fixedExpenses', label: 'المصاريف الثابتة', get: (s) => s?.fixedExpenses || [] },
  { key: 'supervisors', label: 'المشرفون', get: (s) => s?.supervisors || [] },
  { key: 'presetShifts', label: 'الشفتات الجاهزة', get: (s) => s?.presetShifts || [] },
  { key: 'stocktakes', label: 'سجلات الجرد', get: (s) => s?.stocktakes || [] },
];

/** استعادة أقسام محددة فقط (العروض، الموظفون…) من ملف نسخة احتياطية، بإضافة غير الموجود دون مسح أي شيء. */
export default function SettingsRestoreCard() {
  const { settings, restoreSettingsSections } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [bk, setBk] = useState<any>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    setErr(null); setMsg(null);
    try {
      const j = JSON.parse(await readBackupFileText(f));
      const st = j?.settings || (j && (j.promotions || j.accounting || j.suppliers) ? j : null);
      if (!st) throw new Error('هذا الملف لا يحتوي إعدادات المحل. اختر نسخة شاملة أو نسخة إعدادات.');
      setBk(st); setPicked({});
    } catch (x: any) { setBk(null); setErr(x?.message || 'تعذّر قراءة الملف'); }
    if (fileRef.current) fileRef.current.value = '';
  };

  const rows = bk ? SECTIONS.map((s) => {
    const from = s.get(bk), have = new Set((s.get(settings as any) as any[]).map((x: any) => String(x?.id)));
    return { ...s, total: from.length, missing: from.filter((x: any) => x?.id && !have.has(String(x.id))).length };
  }).filter((r) => r.total > 0) : [];

  const run = () => {
    const keys = rows.filter((r) => picked[r.key] && r.missing > 0).map((r) => r.key);
    if (!keys.length) { setErr('اختر قسماً فيه عناصر ناقصة.'); return; }
    const res = restoreSettingsSections(bk, keys);
    const label = (k: string) => SECTIONS.find((s) => s.key === k)?.label || k;
    setErr(null); setMsg('تمت الاستعادة: ' + keys.map((k) => `${label(k)} (${res[k]?.added || 0})`).join('، '));
    setBk(null); setPicked({});
  };

  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#070e1b] text-right" data-testid="settings-restore-card">
      <input type="file" ref={fileRef} onChange={onFile} accept=".json,.gz,application/gzip" className="hidden" />
      <div className="font-extrabold text-sm text-slate-900 dark:text-white">استعادة أقسام محددة من نسخة احتياطية</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">اختر ملف نسخة ثم أقساماً بعينها (العروض فقط، أو الموظفين فقط…). يُضاف الناقص فقط ولا يُمسح أو يُستبدل شيء من بياناتك الحالية.</div>
      <button type="button" onClick={() => fileRef.current?.click()} className="mt-3 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"><Upload className="w-4 h-4" />اختيار ملف النسخة</button>
      {bk && (rows.length === 0
        ? <div className="mt-3 text-xs text-slate-500">لا توجد أقسام قابلة للاستعادة في هذا الملف.</div>
        : <div className="mt-3 space-y-1.5">
            {rows.map((r) => (
              <label key={r.key} className={`flex items-center gap-2 text-xs ${r.missing ? '' : 'opacity-50'}`}>
                <input type="checkbox" disabled={!r.missing} checked={!!picked[r.key]} onChange={(e) => setPicked((p) => ({ ...p, [r.key]: e.target.checked }))} />
                <span className="font-bold text-slate-900 dark:text-white">{r.label}</span>
                <span className="text-slate-500">في النسخة {r.total} · الناقص عندك {r.missing}</span>
              </label>
            ))}
            <button type="button" onClick={run} className="mt-2 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer" data-testid="settings-restore-run">استعادة الأقسام المحددة</button>
          </div>)}
      {msg && <div className="mt-2 text-xs font-bold text-emerald-600">{msg}</div>}
      {err && <div className="mt-2 text-xs font-bold text-rose-600">{err}</div>}
    </div>
  );
}

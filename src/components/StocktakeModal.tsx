import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { logAudit } from '../utils/auditLog';
import type { StocktakeLine, StocktakeRecord } from '../types';
import { escapeHtml } from '../utils/escapeHtml';

const DRAFT = 'mufakir_stocktake_draft';
const rnd = (n: number) => Math.round(n * 1000) / 1000;

/** جرد دوري: أدخل الكمية الفعلية لكل مادة، ثم اعتمد الجرد لتُصحَّح الكميات ويُحفظ تقرير الفروقات. */
export function StocktakeModal({ onClose }: { onClose: () => void }) {
  const { products, settings, updateSettings, applyStockChanges, formatMoney, currentUser, hasPermission } = useApp() as any;
  const canSeeCost = hasPermission ? hasPermission('canViewCostPrice') : true;
  const [tab, setTab] = useState<'count' | 'history'>('count');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<StocktakeRecord | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(DRAFT) || '{}') || {}; } catch { return {}; }
  });
  useEffect(() => { try { localStorage.setItem(DRAFT, JSON.stringify(counts)); } catch { /* ignore */ } }, [counts]);

  const cats = useMemo(() => Array.from(new Set((products as any[]).map((p) => p.category).filter(Boolean))) as string[], [products]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (products as any[])
      .filter((p) => (cat === 'all' || p.category === cat) && (!t || String(p.name).toLowerCase().includes(t) || String(p.code || '').toLowerCase().includes(t)))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  }, [products, q, cat]);

  const lineOf = (p: any): StocktakeLine | null => {
    const raw = counts[p.id];
    if (raw === undefined || raw === '') return null;
    const counted = Math.max(0, parseFloat(raw));
    if (isNaN(counted)) return null;
    const diff = rnd(counted - (Number(p.stock) || 0));
    return { productId: p.id, name: p.name, code: p.code, system: Number(p.stock) || 0, counted, diff, diffCost: Math.round(diff * (Number(p.costPrice) || 0)) };
  };
  const all = useMemo(() => (products as any[]).map(lineOf).filter(Boolean) as StocktakeLine[], [products, counts]); // eslint-disable-line react-hooks/exhaustive-deps
  const diffs = all.filter((l) => Math.abs(l.diff) > 0.0001);
  const shortage = diffs.filter((l) => l.diff < 0).reduce((a, l) => a + l.diffCost, 0);
  const surplus = diffs.filter((l) => l.diff > 0).reduce((a, l) => a + l.diffCost, 0);
  const shown = onlyDiff ? list.filter((p) => { const l = lineOf(p); return l && Math.abs(l.diff) > 0.0001; }) : list;

  const commit = () => {
    if (!all.length) return;
    if (!window.confirm(`اعتماد الجرد؟\n• عدد المواد المعدودة: ${all.length}\n• مواد فيها فرق: ${diffs.length}\nسيُضبط مخزون المواد ذات الفروقات على الكمية المعدودة ويُحفظ التقرير.`)) return;
    const who = currentUser?.name || currentUser?.displayName || currentUser?.email || '';
    const rec: StocktakeRecord = {
      id: 'st_' + Date.now(), date: new Date().toISOString(), by: who, note: note.trim() || undefined,
      counted: all.length, shortageCost: shortage, surplusCost: surplus, lines: all,
    };
    if (diffs.length) applyStockChanges(diffs.map((l) => ({ id: l.productId, delta: l.diff, note: `جرد دوري (${l.system} ← ${l.counted})` })));
    updateSettings({ stocktakes: [rec, ...((settings.stocktakes as StocktakeRecord[]) || [])].slice(0, 100) });
    logAudit('جرد المخزن', `${all.length} مادة، فروقات ${diffs.length}، نقص ${shortage} / زيادة ${surplus}`, who);
    setCounts({}); setNote(''); setOpen(rec); setTab('history');
  };

  const printRec = (r: StocktakeRecord) => {
    const rows = r.lines.filter((l) => Math.abs(l.diff) > 0.0001).map((l) => `<tr><td>${escapeHtml(l.name)}</td><td>${escapeHtml(l.system)}</td><td>${escapeHtml(l.counted)}</td><td style="color:${l.diff < 0 ? '#b91c1c' : '#047857'}">${l.diff > 0 ? '+' : ''}${escapeHtml(l.diff)}</td>${canSeeCost ? `<td>${escapeHtml(l.diffCost)}</td>` : ''}</tr>`).join('');
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w) return;
    w.document.write(`<html dir="rtl"><head><meta charset="utf-8"><title>تقرير جرد</title><style>body{font-family:Tahoma,sans-serif;padding:20px}table{width:100%;border-collapse:collapse;font-size:13px}td,th{border:1px solid #ccc;padding:5px 8px;text-align:center}th{background:#f1f5f9}</style></head><body><h3>تقرير جرد المخزن — ${escapeHtml(settings.storeName || '')}</h3><p>${escapeHtml(new Date(r.date).toLocaleString('ar-IQ'))} · ${escapeHtml(r.by || '')} · معدود ${escapeHtml(r.counted)} مادة</p>${canSeeCost ? `<p>قيمة النقص: ${escapeHtml(r.shortageCost)} · قيمة الزيادة: ${escapeHtml(r.surplusCost)}</p>` : ''}<table><tr><th>المادة</th><th>بالنظام</th><th>الفعلي</th><th>الفرق</th>${canSeeCost ? '<th>قيمة الفرق</th>' : ''}</tr>${rows || '<tr><td colspan="5">لا فروقات</td></tr>'}</table><script>window.print()</script></body></html>`);
    w.document.close();
  };

  const inp = 'border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white text-slate-900';
  const history = (settings.stocktakes as StocktakeRecord[]) || [];

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-3" dir="rtl" onClick={onClose} data-testid="stocktake-modal">
      <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-extrabold text-sm">📋 جرد المخزن</h3>
          <div className="flex gap-1 text-xs font-bold">
            <button type="button" onClick={() => setTab('count')} className={`px-3 py-1.5 rounded-lg cursor-pointer ${tab === 'count' ? 'bg-slate-800 text-white' : 'bg-slate-100'}`}>جرد جديد</button>
            <button type="button" onClick={() => setTab('history')} data-testid="stocktake-history-tab" className={`px-3 py-1.5 rounded-lg cursor-pointer ${tab === 'history' ? 'bg-slate-800 text-white' : 'bg-slate-100'}`}>التقارير السابقة ({history.length})</button>
            <button type="button" onClick={onClose} className="px-2 text-slate-500 cursor-pointer">✕</button>
          </div>
        </div>

        {tab === 'count' && (
          <>
            <div className="p-3 flex flex-wrap items-center gap-2 border-b border-slate-100">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم أو الباركود" className={`${inp} flex-1 min-w-[160px]`} data-testid="stocktake-search" />
              <select value={cat} onChange={(e) => setCat(e.target.value)} className={inp}><option value="all">كل الأقسام</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              <label className="text-[11px] font-bold flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />الفروقات فقط</label>
              <button type="button" onClick={() => { if (window.confirm('مسح كل الأعداد المدخلة؟')) setCounts({}); }} className="text-[11px] px-2 py-1.5 rounded-lg bg-slate-100 font-bold cursor-pointer">مسح المدخلات</button>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 sticky top-0"><tr>
                  <th className="text-right px-3 py-2">المادة</th><th className="px-2 py-2">بالنظام</th><th className="px-2 py-2">الفعلي</th><th className="px-2 py-2">الفرق</th>{canSeeCost && <th className="px-2 py-2">قيمة الفرق</th>}
                </tr></thead>
                <tbody>
                  {shown.slice(0, 400).map((p) => {
                    const l = lineOf(p);
                    return (
                      <tr key={p.id} className="border-t border-slate-100" data-testid="stocktake-row">
                        <td className="px-3 py-1.5 font-bold">{p.name}<div className="text-[10px] text-slate-400 font-mono">{p.code}</div></td>
                        <td className="px-2 py-1.5 text-center">{p.stock}</td>
                        <td className="px-2 py-1.5 text-center"><input type="number" min={0} step="any" value={counts[p.id] ?? ''} onChange={(e) => setCounts({ ...counts, [p.id]: e.target.value })} className="w-20 border border-slate-300 rounded-lg px-1.5 py-1 text-center font-bold" /></td>
                        <td className={`px-2 py-1.5 text-center font-black ${!l || Math.abs(l.diff) < 0.0001 ? 'text-slate-300' : l.diff < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{l ? (l.diff > 0 ? '+' : '') + l.diff : '—'}</td>
                        {canSeeCost && <td className="px-2 py-1.5 text-center text-slate-600">{l && Math.abs(l.diff) > 0.0001 ? formatMoney(l.diffCost) : '—'}</td>}
                      </tr>
                    );
                  })}
                  {shown.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-slate-500">لا توجد مواد.</td></tr>}
                </tbody>
              </table>
              {shown.length > 400 && <div className="text-center text-[11px] text-slate-500 py-2">يُعرض أول 400 مادة — استخدم البحث أو القسم لتضييق القائمة.</div>}
            </div>
            <div className="p-3 border-t border-slate-200 flex flex-wrap items-center gap-2">
              <div className="text-xs font-bold flex-1 min-w-[200px]">معدود {all.length} · فروقات {diffs.length}{canSeeCost && <> · <span className="text-rose-600">نقص {formatMoney(Math.abs(shortage))}</span> · <span className="text-emerald-700">زيادة {formatMoney(surplus)}</span></>}</div>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" className={`${inp} w-44`} />
              <button type="button" disabled={!all.length} onClick={commit} data-testid="stocktake-commit" className="px-4 py-2 text-xs font-extrabold rounded-lg bg-emerald-600 text-white disabled:opacity-40 cursor-pointer">اعتماد الجرد وتصحيح الكميات</button>
            </div>
            <div className="px-4 pb-2 text-[10px] text-slate-500">الأعداد التي تدخلها تُحفظ مسودةً تلقائياً حتى لو أغلقت النافذة. المواد التي لم تُدخل لها عدداً لا تتغير.</div>
          </>
        )}

        {tab === 'history' && (
          <div className="overflow-auto p-3 space-y-2">
            {history.length === 0 && <div className="text-center text-xs text-slate-500 py-10">لا توجد عمليات جرد سابقة.</div>}
            {history.map((r) => (
              <div key={r.id} className="border border-slate-200 rounded-xl p-3" data-testid="stocktake-record">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs"><b>{new Date(r.date).toLocaleString('ar-IQ')}</b> · {r.by || '—'} · معدود {r.counted} · فروقات {r.lines.filter((l) => Math.abs(l.diff) > 0.0001).length}{r.note ? ` · ${r.note}` : ''}</div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => setOpen(open?.id === r.id ? null : r)} className="text-[11px] px-2 py-1 rounded-lg bg-slate-100 font-bold cursor-pointer">{open?.id === r.id ? 'إخفاء' : 'التفاصيل'}</button>
                    <button type="button" onClick={() => printRec(r)} className="text-[11px] px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold cursor-pointer">🖨 طباعة</button>
                  </div>
                </div>
                {canSeeCost && <div className="text-[11px] mt-1"><span className="text-rose-600 font-bold">نقص {formatMoney(Math.abs(r.shortageCost))}</span> · <span className="text-emerald-700 font-bold">زيادة {formatMoney(r.surplusCost)}</span></div>}
                {open?.id === r.id && (
                  <table className="w-full text-[11px] mt-2">
                    <thead className="bg-slate-50"><tr><th className="text-right px-2 py-1">المادة</th><th>بالنظام</th><th>الفعلي</th><th>الفرق</th>{canSeeCost && <th>القيمة</th>}</tr></thead>
                    <tbody>{r.lines.filter((l) => Math.abs(l.diff) > 0.0001).map((l) => (
                      <tr key={l.productId} className="border-t border-slate-100"><td className="px-2 py-1">{l.name}</td><td className="text-center">{l.system}</td><td className="text-center">{l.counted}</td><td className={`text-center font-bold ${l.diff < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{l.diff > 0 ? '+' : ''}{l.diff}</td>{canSeeCost && <td className="text-center">{formatMoney(l.diffCost)}</td>}</tr>
                    ))}</tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
export default StocktakeModal;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { listBranchesFull, unlinkNotice, type Branch } from '../utils/branches';
import { BranchTransferModal } from './BranchTransferModal';
import { BranchTransfersLog } from './BranchTransfersLog';
import { fetchBranchSummary, loadPeriod, savePeriod, PERIOD_LABELS, type Period, type PeriodKey, type Summary } from '../utils/branchSummary';

const money = (n: number) => Math.round(n).toLocaleString('en-US');
type Card = { sum?: Summary; err?: string; busy?: boolean };

/** خانة الفروع والمخازن: بطاقة ملخص لكل فرع (مبيعات، كلفة المباع، أرباح) بفترة تُحدَّد بكليك يمين أو ضغطة طويلة، والنقر يفتح الفرع كاملاً. */
export const BranchesView: React.FC = () => {
  const { enterBranch, settings } = useApp();
  const cur = (settings as any)?.currency || '';
  const [rows, setRows] = useState<Branch[] | null>(null);
  const [periods, setPeriods] = useState<Record<string, Period>>({});
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [menu, setMenu] = useState<{ uid: string; x: number; y: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [opening, setOpening] = useState('');
  const press = useRef<any>(null);
  const [transfer, setTransfer] = useState(false);
  const [tlog, setTlog] = useState(false);

  const load = useCallback(async (b: Branch, p: Period) => {
    if (!b.isActive || b.expired || !b.cloud) { setCards((c) => ({ ...c, [b.uid]: { err: !b.isActive ? 'الحساب معطّل' : b.expired ? 'الاشتراك منتهٍ' : 'بلا سحابة خاصة' } })); return; }
    setCards((c) => ({ ...c, [b.uid]: { ...c[b.uid], busy: true } }));
    try { const sum = await fetchBranchSummary(b, p); setCards((c) => ({ ...c, [b.uid]: { sum } })); }
    catch (e: any) { setCards((c) => ({ ...c, [b.uid]: { ...c[b.uid], busy: false, err: e?.message || 'تعذّر التحميل' } })); }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await listBranchesFull();
      if (r.removed.length) setMsg(unlinkNotice(r.removed));
      setRows(r.branches);
      const ps: Record<string, Period> = {};
      r.branches.forEach((b) => { ps[b.uid] = loadPeriod(b.uid); });
      setPeriods(ps);
      r.branches.forEach((b) => void load(b, ps[b.uid]));
    } catch (e: any) { setMsg(e?.message || 'تعذّر تحميل الفروع.'); setRows([]); }
  }, [load]);
  useEffect(() => { void refresh(); const t = setInterval(() => void refresh(), 5 * 60 * 1000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => { if (!menu) return; const h = () => setMenu(null); window.addEventListener('click', h); return () => window.removeEventListener('click', h); }, [menu]);

  const setPeriod = (b: Branch, p: Period) => { savePeriod(b.uid, p); setPeriods((x) => ({ ...x, [b.uid]: p })); setMenu(null); void load(b, p); };
  const open = async (b: Branch) => {
    if (opening) return;
    setOpening(b.uid); setMsg('');
    const r = await enterBranch(b.uid);
    if (!r.success) { setMsg(r.error || 'تعذّر الدخول للفرع.'); setOpening(''); }
  };
  const ctx = (e: React.MouseEvent, uid: string) => { e.preventDefault(); setMenu({ uid, x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - 260) }); };
  const touchStart = (e: React.TouchEvent, uid: string) => { const t = e.touches[0]; press.current = setTimeout(() => setMenu({ uid, x: Math.min(t.clientX, window.innerWidth - 220), y: Math.min(t.clientY, window.innerHeight - 260) }), 550); };
  const touchEnd = () => clearTimeout(press.current);

  const menuB = menu ? rows?.find((b) => b.uid === menu.uid) : null;
  const menuP = menu ? periods[menu.uid] || { k: 'today' as PeriodKey } : null;

  return (
    <div className="space-y-4" data-testid="branches-view" dir="rtl">
      <div>
        <h2 className="text-lg font-black text-slate-900 dark:text-white">الفروع والمخازن</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">اضغط على فرع لفتحه كاملاً. كليك يمين (أو ضغطة طويلة) لتحديد فترة الأرقام، وتبقى محفوظة.</p>
      </div>
      <div><button type="button" onClick={() => setTransfer(true)} className="px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-700 text-white cursor-pointer" data-testid="open-transfer">🚚 نقل مخزون</button> <button type="button" onClick={() => setTlog(true)} className="px-3 py-1.5 text-xs font-bold rounded-lg bg-white border border-slate-300 text-slate-800 cursor-pointer" data-testid="open-transfers-log">📦 المنقول</button></div>
      {transfer && <BranchTransferModal onClose={() => setTransfer(false)} />}
      {tlog && <BranchTransfersLog onClose={() => setTlog(false)} />}
      {msg && <div className="text-xs p-2 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-100" role="alert">{msg}</div>}
      {rows === null && <div className="text-sm text-slate-500">جاري التحميل…</div>}
      {rows?.length === 0 && <div className="text-sm text-slate-500">لا توجد فروع مربوطة. اربط فرعاً من الإعدادات ← الفروع والمخازن.</div>}
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {rows?.map((b) => {
          const c = cards[b.uid] || {};
          const p = periods[b.uid] || { k: 'today' as PeriodKey };
          return (
            <button
              key={b.uid}
              type="button"
              onClick={() => open(b)}
              onContextMenu={(e) => ctx(e, b.uid)}
              onTouchStart={(e) => touchStart(e, b.uid)}
              onTouchEnd={touchEnd}
              onTouchMove={touchEnd}
              disabled={!!opening}
              className="text-start p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b1728] shadow-xs hover:border-emerald-500 transition cursor-pointer disabled:opacity-60"
              data-testid="branch-card"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">{b.name}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">{p.k === 'custom' ? `${p.from || '…'} → ${p.to || '…'}` : PERIOD_LABELS[p.k]}</div>
              </div>
              {opening === b.uid ? <div className="text-xs text-emerald-700 mt-3">جاري الرفع والدخول…</div>
                : c.err && !c.sum ? <div className="text-xs text-rose-600 mt-3">{c.err}</div>
                : !c.sum ? <div className="text-xs text-slate-500 mt-3">جاري تحميل الأرقام…</div>
                : (
                  <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                    <div><div className="text-[11px] text-slate-500">المبيعات</div><div className="text-sm font-black text-slate-900 dark:text-white">{money(c.sum.sales)} {cur}</div></div>
                    <div><div className="text-[11px] text-slate-500">كلفة المباع</div><div className="text-sm font-black text-slate-900 dark:text-white">{money(c.sum.cost)} {cur}</div></div>
                    <div><div className="text-[11px] text-slate-500">الأرباح</div><div className={`text-sm font-black ${c.sum.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{money(c.sum.profit)} {cur}</div></div>
                  </div>
                )}
              {c.sum && <div className="text-[11px] text-slate-500 mt-2">{c.sum.count} قائمة{c.err ? ' · تعذّر التحديث الأخير' : ''}</div>}
            </button>
          );
        })}
      </div>


      {menu && menuB && menuP && (
        <div className="fixed z-50 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b1728] shadow-lg p-1.5 text-xs" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} data-testid="branch-period-menu">
          {(['today', 'week', 'month', 'year', 'all'] as PeriodKey[]).map((k) => (
            <button key={k} type="button" onClick={() => setPeriod(menuB, { k })} className={`w-full text-start px-3 py-1.5 rounded-lg cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 ${menuP.k === k ? 'font-black text-emerald-700' : 'text-slate-800 dark:text-slate-200'}`}>{PERIOD_LABELS[k]}</button>
          ))}
          <div className="border-t border-slate-200 dark:border-slate-700 mt-1 pt-1.5 px-2 space-y-1">
            <div className="text-slate-500">{PERIOD_LABELS.custom}</div>
            <input type="date" id="bp-from" defaultValue={menuP.k === 'custom' ? menuP.from || '' : ''} className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white" />
            <input type="date" id="bp-to" defaultValue={menuP.k === 'custom' ? menuP.to || '' : ''} className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#060b13] text-slate-900 dark:text-white" />
            <button type="button" onClick={() => setPeriod(menuB, { k: 'custom', from: (document.getElementById('bp-from') as HTMLInputElement)?.value || undefined, to: (document.getElementById('bp-to') as HTMLInputElement)?.value || undefined })} className="w-full py-1 rounded-lg bg-emerald-700 text-white font-bold cursor-pointer">تطبيق</button>
          </div>
        </div>
      )}
    </div>
  );
};

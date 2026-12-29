import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { inboxList, reqClaim, reqFinish, reqSource, type BranchRequest } from '../utils/branches';
import { isApplied, markApplied, pendingFor, removePending, valueOf, withLog, LOG_KEY } from '../utils/branchTransfers';
import { fetchProductsWith, planSync, PRICE_FIELD_LABELS, type SyncPlan } from '../utils/branchCatalog';
import { productMatcher } from '../utils/copiedLists';
import type { Product } from '../types';

/** وارد المحل: يضيف المخزون المنقول محلياً من فرع آخر على هذا الجهاز، ويعرض طلبات نسخ الأسعار. */
export const BranchInboxHost: React.FC = () => {
  const { currentUser, products, addProductsBulk, cloudReady, settings, updateSettings } = useApp() as any;
  const [msgs, setMsgs] = useState<string[]>([]);
  const [pulls, setPulls] = useState<BranchRequest[]>([]);
  const [prev, setPrev] = useState<{ r: BranchRequest; plan: SyncPlan } | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef({ products, addProductsBulk, cloudReady, settings, updateSettings });
  live.current = { products, addProductsBulk, cloudReady, settings, updateSettings };
  const working = useRef(false);
  const uid = String(currentUser?.uid || ''); const isAdmin = currentUser?.role === 'admin';
  const note = (m: string) => setMsgs((x) => [...x, m].slice(-5));

  const poll = useCallback(async () => {
    if (working.current || !uid || isAdmin) return;
    try { if (localStorage.getItem('mufakir_has_branches') !== '1') return; } catch { return; }
    working.current = true;
    try {
      const inbox = await inboxList();
      setPulls(inbox.filter((x) => x.type === 'catalog_pull'));
    } catch { /* لا اتصال/لا فروع */ } finally { working.current = false; }
  }, [uid, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!uid || isAdmin) return; const f = setTimeout(poll, 10_000); const t = setInterval(poll, 300_000); return () => { clearTimeout(f); clearInterval(t); }; }, [uid, isAdmin, poll]);

  const allowSave = () => { (window as any).__brApproveUntil = Date.now() + 20000; };
  // نقل مخزون من فرع آخر على هذا الجهاز: يُضاف عند دخول هذا الفرع بعد تحميل بياناته من السحابة، ثم يُرفع إلى سحابته كأي تعديل
  const applying = useRef(false);
  const applyLocal = useCallback(async () => {
    if (applying.current || !uid || isAdmin) return;
    const t = pendingFor(uid)[0]; if (!t) return;
    if (isApplied(t.id)) { removePending(t.id); return; }
    if (!live.current.cloudReady()) return;
    applying.current = true;
    try {
      allowSave();
      const find = productMatcher(live.current.products); const now = new Date().toISOString(); const upd: Product[] = [];
      for (const l of (t.lines || []).slice(0, 2000)) {
        const qty = Number(l.qty); if (!Number.isFinite(qty) || qty <= 0 || qty > 1e7) continue;
        const p = find(l.code, l.name);
        if (p) upd.push({ ...p, stock: Math.round(((Number(p.stock) || 0) + qty) * 1000) / 1000, updatedAt: now });
        else upd.push({ id: 'prod_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) + '_' + upd.length, name: l.name, code: l.code || '', unit: l.unit || 'قطعة', costPrice: Number(l.costPrice) || 0, retailPrice: Number(l.retailPrice) || 0, wholesalePrice: Number(l.wholesalePrice) || 0, piecesPerCarton: l.piecesPerCarton || 1, stock: qty, ownerUid: uid, createdAt: now, updatedAt: now } as any);
      }
      if (!upd.length) { removePending(t.id); return; }
      const res = await live.current.addProductsBulk(upd);
      if (res?.success) {
        markApplied(t.id); removePending(t.id);
        live.current.updateSettings({ [LOG_KEY]: withLog((live.current.settings as any)?.[LOG_KEY], { id: t.id, at: now, dir: 'in', peerUid: t.fromUid, peerName: t.fromName, lines: t.lines, value: valueOf(t.lines) }) } as any);
        note(`أُضيفت ${upd.length} مادة منقولة من «${t.fromName}». تجدها في «المنقول».`);
      }
    } catch { /* يُعاد لاحقاً */ } finally { applying.current = false; }
  }, [uid, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!uid || isAdmin) return; const t = setInterval(() => void applyLocal(), 5000); return () => clearInterval(t); }, [uid, isAdmin, applyLocal]);

  const startPull = async (r: BranchRequest) => {
    setBusy(true);
    try {
      const c = await reqClaim(r.id); if (!c) { setPulls((x) => x.filter((y) => y.id !== r.id)); setBusy(false); return; }
      try {
        const sess = await reqSource(r.id);
        const src = await fetchProductsWith(sess, sess.sourceUid);
        setPrev({ r, plan: planSync(live.current.products, src, { fields: r.payload?.fields || [], addMissing: r.payload?.addMissing === true }, uid) });
      } catch (e: any) { await reqFinish(r.id, 'rejected', 'source_failed').catch(() => {}); note(e?.message || 'تعذّر قراءة المصدر؛ أُلغي الطلب.'); }
      setPulls((x) => x.filter((y) => y.id !== r.id));
    } catch (e: any) { note(e?.message || 'تعذّر الاستلام'); }
    setBusy(false);
  };
  const applyPull = async () => {
    allowSave();
    if (!prev) return; setBusy(true);
    const res = await live.current.addProductsBulk([...prev.plan.updates, ...prev.plan.adds]);
    await reqFinish(prev.r.id, res?.success ? 'done' : 'rejected', res?.success ? '' : 'apply_failed').catch(() => {});
    note(res?.success ? `تم: تحديث ${prev.plan.updates.length} مادة وإضافة ${prev.plan.adds.length} (مخزونها صفر).` : (res?.error || 'تعذّر التطبيق'));
    setPrev(null); setBusy(false);
  };
  const cancelPull = async () => { if (prev) await reqFinish(prev.r.id, 'rejected', 'by_receiver').catch(() => {}); setPrev(null); };
  const declinePull = async (r: BranchRequest) => { setBusy(true); try { if (await reqClaim(r.id)) await reqFinish(r.id, 'rejected', 'by_receiver'); } catch { /* ignore */ } setPulls((x) => x.filter((y) => y.id !== r.id)); setBusy(false); };

  if (!msgs.length && !pulls.length && !prev) return null;
  return (
    <div className="fixed bottom-4 end-4 z-[115] w-80 max-w-[92vw] space-y-2 no-print" dir="rtl" data-testid="branch-inbox">
      {msgs.map((m, i) => <div key={i} className="bg-slate-900 text-white text-xs p-2 rounded-lg shadow-lg" role="status" onClick={() => setMsgs((x) => x.filter((_, j) => j !== i))}>{m}</div>)}
      {pulls.map((r) => (
        <div key={r.id} className="bg-white border border-sky-300 rounded-xl shadow-lg p-3 text-xs space-y-1.5">
          <b className="text-slate-800">📋 طلب نسخ من «{r.payload?.sourceName || 'محل'}»</b>
          <div className="text-slate-600">{(r.payload?.fields || []).map((f: string) => (PRICE_FIELD_LABELS as any)[f]).filter(Boolean).join('، ') || 'بلا أسعار'}{r.payload?.addMissing ? ' + المواد غير الموجودة (مخزون صفر)' : ''}</div>
          <div className="flex gap-2"><button disabled={busy} onClick={() => startPull(r)} className="flex-1 py-1.5 rounded-lg bg-sky-600 text-white font-bold disabled:opacity-50 cursor-pointer">معاينة</button><button disabled={busy} onClick={() => declinePull(r)} className="flex-1 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold disabled:opacity-50 cursor-pointer">رفض</button></div>
        </div>
      ))}
      {prev && (
        <div className="bg-white border border-emerald-300 rounded-xl shadow-lg p-3 text-xs space-y-1.5" data-testid="pull-preview">
          <b className="text-slate-800">سيتغير سعر {prev.plan.updates.length} مادة وتُضاف {prev.plan.adds.length} مادة جديدة (بلا تغيير: {prev.plan.unchanged}).</b>
          {prev.plan.changes.slice(0, 5).map((c, i) => <div key={i} className="text-slate-600">{c.name} · {(PRICE_FIELD_LABELS as any)[c.field]}: {c.from} ← {c.to}</div>)}
          <div className="flex gap-2"><button disabled={busy || (!prev.plan.updates.length && !prev.plan.adds.length)} onClick={applyPull} className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50 cursor-pointer">تطبيق</button><button disabled={busy} onClick={cancelPull} className="flex-1 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold cursor-pointer">إلغاء</button></div>
        </div>
      )}
    </div>
  );
};

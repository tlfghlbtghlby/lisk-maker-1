import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { inboxList, reqClaim, reqDeductClaim, reqDeductDone, reqFinish, reqList, reqSource, type BranchRequest } from '../utils/branches';
import { fetchProductsWith, planSync, PRICE_FIELD_LABELS, type SyncPlan } from '../utils/branchCatalog';
import { phoneKey } from '../utils/branchDebts';
import { productMatcher } from '../utils/copiedLists';
import type { Product } from '../types';

const REFUNDED = 'transfer_refunded_v1';
const refundedSet = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(REFUNDED) || '[]')); } catch { return new Set(); } };
const markRefunded = (id: string) => { try { const s = refundedSet(); s.add(id); localStorage.setItem(REFUNDED, JSON.stringify([...s].slice(-500))); } catch { /* ignore */ } };

/** وارد المحل: ينفّذ تسديدات الديون تلقائياً، ويعرض النقل للموافقة، ويُرجع المخزون المرفوض. يفحص كل دقيقتين. */
export const BranchInboxHost: React.FC = () => {
  const { currentUser, products, customers, addProductsBulk, recordPayment } = useApp() as any;
  const [transfers, setTransfers] = useState<BranchRequest[]>([]);
  const [msgs, setMsgs] = useState<string[]>([]);
  const [pulls, setPulls] = useState<BranchRequest[]>([]);
  const [prev, setPrev] = useState<{ r: BranchRequest; plan: SyncPlan } | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef({ products, customers, addProductsBulk, recordPayment });
  live.current = { products, customers, addProductsBulk, recordPayment };
  const working = useRef(false);
  const uid = String(currentUser?.uid || ''); const isAdmin = currentUser?.role === 'admin';
  const note = (m: string) => setMsgs((x) => [...x, m].slice(-5));

  const applyDebt = async (r: BranchRequest) => {
    const c = await reqClaim(r.id); if (!c) return; // سبقه حساب آخر
    const p = r.payload || {}; const L = live.current;
    const k = phoneKey(p.phone);
    const cust = (L.customers as any[]).find((x) => (k && phoneKey(x.phone) === k)) || (L.customers as any[]).find((x) => x.name && x.name === p.customerName);
    if (!cust) { await reqFinish(r.id, 'rejected', 'customer_not_found'); note(`تعذّر تسديد ${p.customerName || 'زبون'}: لا يوجد زبون مطابق عندك.`); return; }
    L.recordPayment(cust.id, Number(p.amount), `تسديد عبر فرع ${p.byName || ''}${p.notes ? ' — ' + p.notes : ''}`, { employee: p.employee, viaBranch: p.byName || 'فرع' });
    await reqFinish(r.id, 'done'); note(`تم تسجيل تسديد ${Number(p.amount).toLocaleString()} للزبون ${cust.name} (استُلم في ${p.byName || 'فرع'}).`);
  };

  const poll = useCallback(async () => {
    if (working.current || !uid || isAdmin) return;
    try { if (localStorage.getItem('mufakir_has_branches') !== '1') return; } catch { return; }
    working.current = true;
    try {
      const inbox = await inboxList();
      for (const r of inbox.filter((x) => x.type === 'debt_payment')) { try { await applyDebt(r); } catch { /* يُعاد لاحقاً إن لم يُستلم */ } }
      setTransfers(inbox.filter((x) => x.type === 'transfer'));
      // نقل أرسلناه وأكّده المستلم: نحذف الكميات من مخزوننا الآن (مرة واحدة لكل طلب)
      const mine = (await reqList().catch(() => [])).filter((x) => x.type === 'transfer' && x.from === uid && x.status === 'done' && !refundedSet().has(x.id));
      for (const r of mine) {
        // حجز الخصم في الخادم: جهاز واحد فقط يخصم (لا ازدواج بين أجهزة المحل ولا بعد مسح بيانات المتصفح)
        const first = await reqDeductClaim(r.id);
        if (first === false) continue; // جهاز آخر يخصمه الآن أو حُذف الطلب؛ يُعاد الفحص في الجولة التالية
        const find = productMatcher(live.current.products); const upd: Product[] = [];
        for (const l of r.payload?.lines || []) { const p = find(l.code, l.name); if (p) upd.push({ ...p, stock: Math.max(0, Math.round(((Number(p.stock) || 0) - Number(l.qty)) * 1000) / 1000), updatedAt: new Date().toISOString() }); }
        if (upd.length) { const res = await live.current.addProductsBulk(upd); if (res?.success) { markRefunded(r.id); if (first) await reqDeductDone(r.id); note('أكّد المستلم نقل المخزون وحُذفت الكميات من مخزونك.'); } }
        else { markRefunded(r.id); if (first) await reqDeductDone(r.id); }
      }
      setPulls(inbox.filter((x) => x.type === 'catalog_pull'));
    } catch { /* لا اتصال/لا فروع */ } finally { working.current = false; }
  }, [uid, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!uid || isAdmin) return; const f = setTimeout(poll, 10_000); const t = setInterval(poll, 300_000); return () => { clearTimeout(f); clearInterval(t); }; }, [uid, isAdmin, poll]);

  const allowSave = () => { (window as any).__brApproveUntil = Date.now() + 20000; };
  const accept = async (r: BranchRequest) => {
    allowSave();
    setBusy(true);
    try {
      const c = await reqClaim(r.id); if (!c) { setTransfers((x) => x.filter((y) => y.id !== r.id)); setBusy(false); return; }
      const find = productMatcher(live.current.products); const now = new Date().toISOString(); const upd: Product[] = [];
      // سقف لعدد السطور، وتُتجاهل أي كمية ليست رقمًا موجبًا معقولًا
      for (const l of (r.payload?.lines || []).slice(0, 2000)) {
        const qty = Number(l.qty); if (!Number.isFinite(qty) || qty <= 0 || qty > 1e7) continue;
        const p = find(l.code, l.name);
        if (p) upd.push({ ...p, stock: Math.round(((Number(p.stock) || 0) + qty) * 1000) / 1000, updatedAt: now });
        else upd.push({ id: 'prod_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) + '_' + upd.length, name: l.name, code: l.code || '', unit: l.unit || 'قطعة', costPrice: Number(l.costPrice) || 0, retailPrice: Number(l.retailPrice) || 0, wholesalePrice: Number(l.wholesalePrice) || 0, piecesPerCarton: l.piecesPerCarton || 1, stock: qty, ownerUid: uid, createdAt: now, updatedAt: now } as any);
      }
      const res = await live.current.addProductsBulk(upd);
      if (!res?.success) { await reqFinish(r.id, 'rejected', 'apply_failed'); note('تعذّر إضافة المخزون؛ أُعيد الطلب للمرسل.'); }
      else { await reqFinish(r.id, 'done'); note(`تمت إضافة ${upd.length} مادة من ${r.payload?.fromName || 'فرع'}.`); }
      setTransfers((x) => x.filter((y) => y.id !== r.id));
    } catch (e: any) { note(e?.message || 'تعذّر التنفيذ'); }
    setBusy(false);
  };
  const reject = async (r: BranchRequest) => {
    setBusy(true);
    try { const c = await reqClaim(r.id); if (c) await reqFinish(r.id, 'rejected', 'by_receiver'); setTransfers((x) => x.filter((y) => y.id !== r.id)); } catch (e: any) { note(e?.message || 'تعذّر الرفض'); }
    setBusy(false);
  };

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

  if (!transfers.length && !msgs.length && !pulls.length && !prev) return null;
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
      {transfers.map((r) => (
        <div key={r.id} className="bg-white border border-amber-300 rounded-xl shadow-lg p-3 text-xs space-y-1.5">
          <b className="text-slate-800">🚚 طلب نقل مخزون من {r.payload?.fromName || 'فرع'}</b>
          <div className="max-h-28 overflow-auto text-slate-600">{(r.payload?.lines || []).map((l: any, i: number) => <div key={i}>{l.name} × {l.qty}</div>)}</div>
          <div className="flex gap-2"><button disabled={busy} onClick={() => accept(r)} className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50 cursor-pointer">قبول وإضافة للمخزون</button><button disabled={busy} onClick={() => reject(r)} className="flex-1 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold disabled:opacity-50 cursor-pointer">رفض</button></div>
        </div>
      ))}
    </div>
  );
};

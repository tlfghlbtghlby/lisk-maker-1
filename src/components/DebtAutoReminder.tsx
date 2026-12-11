import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { buildAging, overdueRows } from '../utils/debtAging';
import { tgNotify, DEFAULT_TELEGRAM_SETTINGS } from '../utils/telegram';
import OverdueRemindersModal from './OverdueRemindersModal';

/**
 * تذكير تلقائي بالمتأخرين: كل N يوماً (يفحص عند التشغيل ثم كل ساعة) يجد الزبائن المتجاوزين لتاريخ الاستحقاق.
 * - المرتبطون بتيليجرام: تُرسل لهم رسالة تذكير تلقائياً (إن فُعّل الخيار).
 * - الباقون: يظهر شريط صغير يفتح نافذة التذكير بواتساب (الواتساب يحتاج ضغطة منك لكل زبون).
 */
export const DebtAutoReminder: React.FC = () => {
  const app = useApp() as any;
  const latest = useRef(app);
  latest.current = app;
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);
  const uid = app.currentUser?.uid || '';
  const enabled = app.settings?.autoDebtReminder === true;

  useEffect(() => {
    if (!enabled || !uid) return;
    const key = `mufakir_debt_remind_${uid}`;
    const run = async () => {
      const a = latest.current;
      if (!a.currentUser || !a.hasPermission('canViewCustomers')) return;
      const st = a.settings || {};
      const everyMs = Math.max(1, Number(st.autoDebtReminderEvery) || 7) * 86400000;
      let last = 0;
      try { last = Number(localStorage.getItem(key)) || 0; } catch { /* ignore */ }
      const due = Date.now() - last >= everyMs;
      const qKey = `mufakir_debt_q_${uid}`;
      let q: Record<string, number> = {};
      try { q = JSON.parse(localStorage.getItem(qKey) || '{}') || {}; } catch { q = {}; }
      if (!due && !Object.keys(q).length) return;
      if (due) { try { localStorage.setItem(key, String(Date.now())); } catch { /* ignore */ } }

      const rows = overdueRows(buildAging(a.customers, a.invoices, st.customerDebtEntries || []));
      const tg = { ...DEFAULT_TELEGRAM_SETTINGS, ...(st.telegram || {}) };
      let rest = due ? rows : [];
      if (st.autoDebtReminderTelegram !== true || !tg.secret) { try { localStorage.removeItem(qKey); } catch { /* ignore */ } }
      else {
        // طابور: كل متأخر مرتبط يُضاف مرة في الدورة، ويُرسل واحداً واحداً؛ الفاشل يبقى ويُعاد في الساعة التالية (3 محاولات ثم يذهب للتذكير اليدوي)
        if (due) for (const r of rows) if (r.customer.telegramLinked && !(r.customer.id in q)) q[r.customer.id] = 0;
        rest = due ? rows.filter(r => !r.customer.telegramLinked) : [];
        const byId = new Map(rows.map(r => [r.customer.id, r]));
        for (const id of Object.keys(q)) {
          const r = byId.get(id);
          if (!r || !r.customer.telegramLinked) { delete q[id]; continue; } // سدّد أو فُكّ ربطه: خرج من الطابور
          let ok = false;
          try {
            const cur = st.currency || '';
            const res = await tgNotify({
              storeUid: uid, secret: tg.secret, customerId: r.customer.id,
              customerText: `⏰ <b>تذكير بالسداد — ${st.storeName || ''}</b>\nلديك مبالغ آجلة تجاوزت تاريخ استحقاقها (${Number(r.overdueAmount).toLocaleString('en-US')} ${cur})، وإجمالي المتبقي <b>${Number(r.total).toLocaleString('en-US')} ${cur}</b>.\nنرجو التفضل بالتسديد. شكراً لتعاملكم.`,
            });
            ok = res?.sent > 0;
          } catch { ok = false; }
          if (ok) delete q[id];
          else if (++q[id] >= 3) { delete q[id]; rest.push(r); }
          try { localStorage.setItem(qKey, JSON.stringify(q)); } catch { /* ignore */ }
          await new Promise(res => setTimeout(res, ok ? 1000 : 3000)); // رسالة واحدة في كل مرة، وتمهّل أطول بعد الفشل
        }
      }
      if (rest.length) setPending(rest.length);
    };
    const t1 = setTimeout(run, 8000);
    const t2 = setInterval(run, 3600000);
    return () => { clearTimeout(t1); clearInterval(t2); };
  }, [enabled, uid]);

  if (!enabled) return null;
  return (
    <>
      {pending > 0 && !open && (
        <div className="fixed bottom-4 left-4 z-[70] bg-amber-500 text-white rounded-xl shadow-xl px-3 py-2 text-xs font-bold flex items-center gap-2" dir="rtl" data-testid="debt-remind-bar">
          <span>⏰ {pending} زبون متأخر عن السداد</span>
          <button type="button" onClick={() => setOpen(true)} className="bg-white text-amber-700 rounded-lg px-2 py-1 cursor-pointer">عرض وتذكير</button>
          <button type="button" onClick={() => setPending(0)} className="px-1 cursor-pointer">✕</button>
        </div>
      )}
      {open && <OverdueRemindersModal onClose={() => { setOpen(false); setPending(0); }} />}
    </>
  );
};
export default DebtAutoReminder;

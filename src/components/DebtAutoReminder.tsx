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
      if (Date.now() - last < everyMs) return;
      try { localStorage.setItem(key, String(Date.now())); } catch { /* ignore */ }

      const rows = overdueRows(buildAging(a.customers, a.invoices, st.customerDebtEntries || []));
      if (!rows.length) return;
      const tg = { ...DEFAULT_TELEGRAM_SETTINGS, ...(st.telegram || {}) };
      let rest = rows;
      if (st.autoDebtReminderTelegram === true && tg.secret) {
        rest = [];
        for (const r of rows) {
          if (!r.customer.telegramLinked) { rest.push(r); continue; }
          try {
            const cur = st.currency || '';
            const res = await tgNotify({
              storeUid: uid, secret: tg.secret, customerId: r.customer.id,
              customerText: `⏰ <b>تذكير بالسداد — ${st.storeName || ''}</b>\nلديك مبالغ آجلة تجاوزت تاريخ استحقاقها (${Number(r.overdueAmount).toLocaleString('en-US')} ${cur})، وإجمالي المتبقي <b>${Number(r.total).toLocaleString('en-US')} ${cur}</b>.\nنرجو التفضل بالتسديد. شكراً لتعاملكم.`,
            });
            if (!(res?.sent > 0)) rest.push(r);
          } catch { rest.push(r); }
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

import React, { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { DEFAULT_TELEGRAM_SETTINGS, tgNotify } from '../utils/telegram';
import { DEFAULT_SUMMARY, buildDailySummary, dayStr, type SummarySettings } from '../utils/dailySummary';

/** يعمل في الخلفية: يرسل ملخص اليوم مرة واحدة بعد الساعة المحددة (والبرنامج مفتوح على جهاز المحل). */
export const TelegramDailySummary: React.FC = () => {
  const app = useApp() as any;
  const ref = useRef(app); ref.current = app;
  const uid = app.currentUser?.uid;
  useEffect(() => {
    if (!uid) return;
    const tick = async () => {
      const a = ref.current; const st = a.settings || {};
      const tg = { ...DEFAULT_TELEGRAM_SETTINGS, ...(st.telegram || {}) };
      const sm: SummarySettings = { ...DEFAULT_SUMMARY, ...((st.telegram || {}).summary || {}) };
      if (!sm.enabled || !tg.linked || !tg.secret || navigator.onLine === false) return;
      const now = new Date(); const day = dayStr(now);
      if (sm.lastDate === day || now.getHours() < sm.hour) return;
      try { const last = Number(localStorage.getItem('mufakir_sum_try') || 0); if (Date.now() - last < 30 * 60 * 1000) return; localStorage.setItem('mufakir_sum_try', String(Date.now())); } catch { /* ignore */ }
      try {
        const text = buildDailySummary({ day, storeName: st.storeName || '', currency: st.currency || '', invoices: a.invoices || [], payments: a.payments || [], products: a.products || [], customers: a.customers || [], items: sm.items });
        const r = await tgNotify({ storeUid: uid, secret: tg.secret, text });
        if (r?.sent > 0 || r?.ok) a.updateSettings({ telegram: { ...tg, summary: { ...sm, lastDate: day } } });
      } catch { /* يُعاد المحاولة بعد نصف ساعة */ }
    };
    const t1 = setTimeout(tick, 25_000); const iv = setInterval(tick, 60_000);
    return () => { clearTimeout(t1); clearInterval(iv); };
  }, [uid]);
  return null;
};

import React, { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { DEFAULT_TELEGRAM_SETTINGS } from '../utils/telegram';
import { DEFAULT_SUMMARY, buildDailySummary, dayStr } from '../utils/dailySummary';
import { supabaseUrl } from '../supabaseConfig';

/**
 * يرفع إلى السيرفر آخر ملخص لليوم (بعد كل حركة بنصف دقيقة)، والسيرفر (pg_cron) يرسله في الساعة المحددة
 * حتى والبرنامج مغلق. المبيعات لا تحدث إلا والبرنامج مفتوح، فآخر نسخة مرفوعة هي نهاية اليوم الصحيحة.
 */
export const TelegramDailySummary: React.FC = () => {
  const app = useApp() as any;
  const uid = app.currentUser?.uid;
  const st = app.settings || {};
  const tg = { ...DEFAULT_TELEGRAM_SETTINGS, ...(st.telegram || {}) };
  const sm = { ...DEFAULT_SUMMARY, ...((st.telegram || {}).summary || {}) };
  const last = useRef('');
  const sig = `${app.invoices?.length}|${(app.invoices || []).reduce((a: number, i: any) => a + (i.total || 0) + (i.loyaltyAmount || 0) + (i.status === 'returned' ? 1 : 0), 0)}|${app.payments?.length}|${app.customers?.length}|${JSON.stringify(sm)}|${tg.linked}`;
  useEffect(() => {
    if (!uid || !tg.linked || !tg.secret) return;
    if (!sm.enabled && !last.current) return; // لم يُفعَّل قط: لا نرسل شيئاً
    const t = setTimeout(async () => {
      if (navigator.onLine === false) return;
      const day = dayStr();
      const text = sm.enabled ? buildDailySummary({ day, storeName: st.storeName || '', currency: st.currency || '', invoices: app.invoices || [], payments: app.payments || [], products: app.products || [], customers: app.customers || [], items: sm.items }) : '';
      const key = `${sm.enabled}|${sm.hour}|${day}|${text}`;
      if (key === last.current) return;
      try {
        const r = await fetch(`${supabaseUrl}/functions/v1/telegram-bot`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'summary_sync', storeUid: uid, secret: tg.secret, enabled: sm.enabled, hour: sm.hour, tz: -new Date().getTimezoneOffset(), day, text }) });
        if (r.ok) last.current = key;
      } catch { /* يُعاد مع الحركة التالية */ }
    }, 30_000);
    return () => clearTimeout(t);
  }, [sig, uid]);
  return null;
};

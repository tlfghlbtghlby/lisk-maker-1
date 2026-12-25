import { isOverlayOpen } from '../utils/modalKeyGuard';
import { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { broadcastSync, subscribeSync, CURRENT_WINDOW_ID } from '../utils/syncChannel';
import { handleByPos, isPosMountedHere } from '../utils/barcodeBus';
import { syncSharedCert } from '../utils/sharedCert';

/**
 * قارئ الباركود العام: يلتقط المسح من أي قسم في البرنامج (حتى لو لم تكن نقطة البيع هي المفتوحة)
 * ويضيف المادة للقائمة. إن كانت نقطة البيع مفتوحة في نافذة أخرى تُضاف هناك، وإلا تُضاف للقائمة النشطة هنا.
 * لا يمنع الحقل المفتوح من استلام الباركود أيضاً (للبحث في قسم آخر مثلاً).
 */
/** يحاكي ماسحاً سلكياً: يضع الرمز في الحقل المحدد ثم Enter (حتى تعمل منطقات الحقل كما لو كُتب باليد) */
function typeIntoField(el: HTMLInputElement | HTMLTextAreaElement, code: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, code); else el.value = code;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  (['keydown', 'keypress', 'keyup'] as const).forEach((t) => el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true })));
}

export const GlobalBarcodeListener: React.FC = () => {
  const { settings, addBarcodeToActiveDraft, hasPermission, setSyncNotice, currentUser } = useApp();

  const latest = useRef({ settings, addBarcodeToActiveDraft, hasPermission, setSyncNotice, currentUser });
  latest.current = { settings, addBarcodeToActiveDraft, hasPermission, setSyncNotice, currentUser };
  const acked = useRef<Set<string>>(new Set());

  const notify = (text: string) => {
    latest.current.setSyncNotice(text);
    setTimeout(() => latest.current.setSyncNotice(null), 3500);
  };

  const addHere = (code: string, external = false) => {
    const r = latest.current.addBarcodeToActiveDraft(code);
    notify(r.found ? `تمت إضافة «${r.name}» إلى قائمة البيع (+1)` : `الباركود #${code} غير مسجل في المخزن`);
    if (external) {
      try {
        (window as any).electronAPI?.scanOverlay?.(r.found
          ? { ok: true, title: `✓ ${r.name}`, sub: 'أُضيفت إلى قائمة البيع (+1)' }
          : { ok: false, title: `الباركود ${code}`, sub: 'غير مسجل في المخزن' });
      } catch { /* ignore */ }
    }
  };

  // المسح داخل هذه النافذة
  useEffect(() => {
    let buffer = '';
    let startedAt = 0;
    let lastAt = 0;

    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const now = Date.now() - Math.max(0, performance.now() - e.timeStamp); // وقت الضغطة الفعلي لا وقت معالجتها: عند ازدحام المعالج لا تتشوه الفواصل فتتقطع قراءة الباركود

      if (e.key === 'Enter') {
        const len = buffer.length;
        const code = buffer;
        const avg = len > 0 ? (lastAt - startedAt) / Math.max(1, len - 1) : 999;
        buffer = '';
        if (len < 4 || avg > 45) return; // كتابة يدوية وليست ماسحاً
        const { settings: st, hasPermission: can, currentUser: user } = latest.current;
        if (!user || st.globalBarcodeCapture === false || !can('canSell')) return;
        if (isPosMountedHere()) return; // نقطة البيع هنا تعالج الباركود بنفسها
        const target = e.target as HTMLElement | null;
        if (target && target.closest && target.closest('.fixed.inset-0')) return; // داخل نافذة منبثقة
        if (isOverlayOpen()) return; // نافذة مفتوحة: لا تُضف شيئاً للقائمة خلفها

        const id = `${CURRENT_WINDOW_ID}_${now}`;
        broadcastSync('BARCODE_SCANNED', { code, id }, user.uid);
        setTimeout(() => {
          if (acked.current.has(id)) { acked.current.delete(id); return; }
          addHere(code);
        }, 250);
        return;
      }

      if (e.key.length === 1) {
        if (now - lastAt > 100) { buffer = ''; startedAt = now; }
        if (buffer === '') startedAt = now;
        buffer += e.key;
        lastAt = now;
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // التقاط الخلفية (ويندوز): تشغيل/إيقاف حسب الإعداد، واستقبال الرموز الملتقطة خارج البرنامج
  const bgOn = !!(currentUser && settings.backgroundBarcodeCapture === true && settings.globalBarcodeCapture !== false && hasPermission('canSell'));
  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api?.setBackgroundScanner || api.platform && api.platform !== 'win32') return;
    api.setBackgroundScanner(bgOn);
    return () => { try { api.setBackgroundScanner(false); } catch { /* ignore */ } };
  }, [bgOn]);

  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api?.onExternalBarcode) return;
    return api.onExternalBarcode((code: string, toPos?: boolean) => {
      const { currentUser: user } = latest.current;
      if (!code || !user) return;
      // مثل قارئ الباركود السلكي: إن كان المؤشر داخل حقل في نافذة منبثقة (إضافة باركود، تعديل مادة، إرجاع…) يُكتب الرمز فيه ويُضغط Enter؛ خارج النوافذ يذهب إلى نقطة البيع/القائمة كالمعتاد مهما كان مكان المؤشر
      const ae = document.activeElement as HTMLElement | null;
      const editable = !!ae && ((ae instanceof HTMLInputElement && !ae.readOnly && !ae.disabled && !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(ae.type)) || (ae instanceof HTMLTextAreaElement && !ae.readOnly && !ae.disabled));
      const inModal = !!ae?.closest?.('.fixed.inset-0') || isOverlayOpen();
      if (!toPos && editable && inModal) {
        typeIntoField(ae as HTMLInputElement | HTMLTextAreaElement, code);
        notify(`وصل الباركود #${code}`);
        return;
      }
      if (!toPos && inModal) { notify('ضع المؤشر في حقل الباركود أولاً ثم امسح'); return; }
      const id = `${CURRENT_WINDOW_ID}_ext_${Date.now()}`;
      if (handleByPos(code)) return; // نقطة البيع هنا تعالجه
      broadcastSync('BARCODE_SCANNED', { code, id }, user.uid);
      setTimeout(() => {
        if (acked.current.has(id)) { acked.current.delete(id); return; }
        addHere(code, true);
      }, 250);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // الشهادة المشتركة لفاحص الأسعار المحلي (ويندوز): تحديث تلقائي كل 12 ساعة عند توفر الإنترنت إذا كانت مفعّلة
  const uidForCert = currentUser?.uid;
  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api?.lanDomainGet || !uidForCert) return;
    let stop = false;
    const run = async () => {
      try { const d = await api.lanDomainGet(); if (!stop && d?.shared) await syncSharedCert(uidForCert); } catch { /* ignore */ }
    };
    const t0 = setTimeout(run, 15000);
    const t = setInterval(run, 12 * 3600_000);
    return () => { stop = true; clearTimeout(t0); clearInterval(t); };
  }, [uidForCert]);

  // استقبال مسح جاء من نافذة أخرى
  useEffect(() => {
    return subscribeSync(msg => {
      if (msg.senderId === CURRENT_WINDOW_ID) return;
      if (msg.type === 'BARCODE_HANDLED') {
        if (msg.data?.id) acked.current.add(msg.data.id);
        return;
      }
      if (msg.type === 'BARCODE_SCANNED') {
        const uid = latest.current.currentUser?.uid;
        if (!uid || (msg.storeUid && msg.storeUid !== uid)) return;
        if (latest.current.settings.globalBarcodeCapture === false) return;
        if (handleByPos(String(msg.data?.code || ''))) {
          broadcastSync('BARCODE_HANDLED', { id: msg.data?.id }, uid);
        }
      }
    });
  }, []);

  return null;
}; 

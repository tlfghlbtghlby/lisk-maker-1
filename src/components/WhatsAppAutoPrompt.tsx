import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { InvoicePrintModal } from './InvoicePrintModal';
import { buildDebtMessage, buildInvoicePdf, buildStatementPdf, DebtEvent, normalizeWaPhone, sendViaWhatsApp } from '../utils/whatsapp';

interface Item { id: number; name: string; phone: string; text: string }

/** إشعارات صغيرة لا تحجب العمل: رسالة واتساب جاهزة لكل حركة دين لزبون فعّل له الخيار */
export const WhatsAppAutoPrompt: React.FC = () => {
  const { customers, settings, invoices, payments } = useApp() as any;
  const [items, setItems] = useState<Item[]>([]);
  const [a4, setA4] = useState<{ invoice: any; text: string; hidden?: boolean } | null>(null);

  useEffect(() => {
    const onEv = (e: Event) => {
      const ev = (e as CustomEvent).detail as DebtEvent;
      const c = customers.find((x: any) => x.id === ev.customerId);
      if (!c || c.whatsappAuto !== true) return;
      const phone = c.whatsappPhone || c.phone || '';
      if (!normalizeWaPhone(phone)) return;
      const text = buildDebtMessage(c, ev, settings.storeName || '', settings.currency || 'د.ع');
      const opts = { target: settings.waTarget as 'app' | 'web' | undefined, autoPaste: settings.waAutoPaste !== false };
      (async () => {
        // رقم المحل مربوط داخل البرنامج: إرسال تلقائي في الخلفية دون أن يظهر شيء، وبنفس شكل القائمة المختار في الإعدادات
        const eApi = (window as any).electronAPI;
        const linked = !!eApi?.waStatus && (await eApi.waStatus().catch(() => null))?.status === 'connected';
        if (!linked && settings.waAutoOpen === false) { setItems((p) => [...p, { id: Date.now() + Math.random(), name: c.name, phone, text }].slice(-3)); return; }
        if (settings.waAttachPdf !== false && settings.waInvoiceFormat === 'a4' && (ev.kind === 'invoice' || ev.kind === 'edit') && ev.invoice) {
          setA4({ invoice: { ...ev.invoice, customerPhone: phone }, text, hidden: linked });
          return;
        }
        // يفتح محادثة الزبون مباشرة بالرسالة جاهزة (وكشف الحساب PDF إن فُعّل)، أو يرسلها في الخلفية إن كان الرقم مربوطاً
        {
          try {
            let pdf;
            if (settings.waAttachPdf !== false) {
              const fresh = { ...c, totalDebt: ev.newDebt };
              if ((ev.kind === 'invoice' || ev.kind === 'edit') && ev.invoice) {
                pdf = await buildInvoicePdf(ev.invoice, fresh, settings.storeName || '', settings.currency || 'د.ع', ev.prevDebt ?? 0, ev.newDebt);
              } else {
                pdf = await buildStatementPdf(fresh, invoices, ev.kind === 'payment' && ev.payment && !payments.some((x: any) => x.id === ev.payment.id) ? [...payments, ev.payment] : payments, settings.storeName || '', settings.currency || 'د.ع', [...(ev.kind === 'manual' ? [{ customerId: c.id, amount: ev.amount, date: new Date().toISOString(), notes: ev.notes, receiptNumber: '' }] : []), ...(((settings as any).customerDebtEntries as any[]) || [])]);
              }
            }
            await sendViaWhatsApp(phone, text, pdf, opts);
          } catch { /* ignore */ }
        }
      })();
    };
    window.addEventListener('wa-debt', onEv);
    return () => window.removeEventListener('wa-debt', onEv);
  }, [customers, settings.storeName, settings.currency, settings.waTarget, settings.waAutoOpen, settings.waAutoPaste, settings.waAttachPdf, settings.waInvoiceFormat, (settings as any).customerDebtEntries, invoices, payments]);

  const a4Modal = a4 ? <InvoicePrintModal invoice={a4.invoice} autoWhatsApp hiddenSend={a4.hidden} whatsappText={a4.text} onClose={() => setA4(null)} /> : null;
  if (items.length === 0) return a4Modal;
  const drop = (id: number) => setItems((p) => p.filter((i) => i.id !== id));
  return (
    <>
    {a4Modal}
    <div className="fixed bottom-4 left-4 z-[90] flex flex-col gap-2 w-72" data-testid="wa-prompts">
      {items.map((i) => (
        <div key={i.id} className="rounded-xl border border-emerald-400 bg-white shadow-xl p-3 text-xs">
          <div className="font-bold text-slate-900 mb-1">💬 رسالة واتساب جاهزة لـ {i.name}</div>
          <div className="text-slate-600 whitespace-pre-line line-clamp-4 mb-2">{i.text}</div>
          <div className="flex gap-2">
            <button onClick={async () => { await sendViaWhatsApp(i.phone, i.text, undefined, { target: settings.waTarget }); drop(i.id); }} className="flex-1 bg-emerald-600 text-white font-bold py-1.5 rounded-lg cursor-pointer">فتح وإرسال</button>
            <button onClick={() => drop(i.id)} className="px-3 bg-slate-200 text-slate-700 font-bold rounded-lg cursor-pointer">تجاهل</button>
          </div>
        </div>
      ))}
    </div>
    </>
  );
};

export default WhatsAppAutoPrompt;

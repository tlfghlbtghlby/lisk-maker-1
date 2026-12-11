import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Link2, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEFAULT_TELEGRAM_SETTINGS, describeTelegramError, generateTelegramCode, tgRegister, tgStatus, tgImgUpload, tgInfo } from '../utils/telegram';
import { cloudImgBase, uploadCloudImage, prepareCloudImages } from '../utils/cloudImages';
import { listProductImageIds, readFullProductImage, readThumbProductImage } from '../utils/productImages';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// تصغير قبل الرفع: صورة قارئ الأسعار تمرّ عبر سوبربيز وتُحسب على الإجرس، فنرفع نحو 480px (≈20-40KB) بدل 1280px (≈150-350KB)
const shrink = (dataUrl: string, max = 480, q = 0.72): Promise<string> => new Promise(res => {
  const i = new Image();
  i.onload = () => {
    const k = Math.min(1, max / Math.max(i.width, i.height));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k));
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height);
    res(c.toDataURL('image/jpeg', q));
  };
  i.onerror = () => res(dataUrl);
  i.src = dataUrl;
});
const strip = (d: string) => d.replace(/^data:image\/\w+;base64,/, '');

export const TelegramImagesSection: React.FC = () => {
  const { settings, updateSettings, currentUser, products } = useApp() as any;
  const tg = { ...DEFAULT_TELEGRAM_SETTINGS, ...(settings.telegram || {}) };
  const storeUid = currentUser?.uid || '';
  const storeName = currentUser?.storeName || currentUser?.displayName || '';
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const stop = useRef(false);
  const mapRef = useRef<Record<string, string>>({});
  const cloudMap = useRef<Record<string, number>>({});

  const saveTg = (patch: any) => updateSettings({ telegram: { ...DEFAULT_TELEGRAM_SETTINGS, ...(settings.telegram || {}), ...patch } });
  const r2Enabled = currentUser?.enableR2Images === true;
  const [, tick] = useState(0);
  useEffect(() => { if (r2Enabled) prepareCloudImages(storeUid, true).then(() => tick(n => n + 1)); }, [r2Enabled, storeUid]);
  const cloudOn = !!cloudImgBase(storeUid);
  const mapped = Object.keys(settings.cloudImgBase ? (settings.cloudImgMap || {}) : (settings.tgImageMap || {})).length;

  const ensureCode = async () => {
    const code = tg.imgCode || generateTelegramCode('IM');
    await tgRegister({ storeUid, secret: tg.secret, kind: 'images', code, storeName });
    if (!tg.imgCode) saveTg({ imgCode: code });
    return code;
  };
  const addGroup = async () => {
    setBusy(true); setMsg(null);
    try {
      const code = await ensureCode();
      let bot = tg.botUsername;
      if (!bot) { const r = await tgInfo().catch(() => null); bot = r?.username; if (bot) saveTg({ botUsername: bot }); }
      if (!bot) throw new Error('bot_token_not_configured');
      window.open(`https://t.me/${bot}?startgroup=${code}&admin=post_messages`, '_blank');
      setMsg({ ok: true, text: 'في تليجرام اختر مجموعتك الخاصة ووافق على إضافة البوت كمشرف، ثم ارجع هنا واضغط «رفع الصور».' });
    } catch (e) { setMsg({ ok: false, text: describeTelegramError(e) }); }
    finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true); setMsg(null);
    try {
      await ensureCode();
      const r = await tgStatus({ storeUid, secret: tg.secret, kind: 'images' });
      saveTg({ imgLinked: r?.linked > 0 });
      setMsg(r?.linked > 0 ? { ok: true, text: 'تم ربط مجموعة الصور ✅' } : { ok: false, text: 'لم يصل الرمز بعد. تأكد أن البوت مشرف في المجموعة وأرسل الرمز فيها.' });
    } catch (e) { setMsg({ ok: false, text: describeTelegramError(e) }); }
    finally { setBusy(false); }
  };

  const upload = async (redo = false) => {
    setBusy(true); stop.current = false; setMsg(null);
    try {
      await prepareCloudImages(storeUid, r2Enabled);
      if (!cloudImgBase(storeUid) && !tg.imgLinked) {
        const r0 = await tgStatus({ storeUid, secret: tg.secret, kind: 'images' });
        if (!(r0?.linked > 0)) { setMsg({ ok: false, text: 'المجموعة غير مرتبطة بعد. اضغط «ربط مجموعة» أولاً وأضف البوت لمجموعتك.' }); return; }
        saveTg({ imgLinked: true });
      }
      const ids = await listProductImageIds();
      const nameOf = new Map<string, string>((products || []).map((p: any) => [p.id, p.name]));
      mapRef.current = { ...(settings.tgImageMap || {}) };
      const todo = ids.filter(id => nameOf.has(id) && (redo || !(cloudImgBase(storeUid) ? (settings.cloudImgMap || {})[id] : mapRef.current[id])));
      if (!todo.length) { setMsg({ ok: true, text: ids.length ? 'كل الصور مرفوعة مسبقاً.' : 'لا توجد صور محلية للمواد على هذا الجهاز.' }); return; }
      const useCloud = !!cloudImgBase(storeUid);
      cloudMap.current = { ...(settings.cloudImgMap || {}) };
      let done = 0, skipped = 0;
      for (const id of todo) {
        if (stop.current) break;
        const d = (await readFullProductImage(id)) || (await readThumbProductImage(id));
        const b64 = d ? strip(await shrink(d)) : '';
        if (!b64) { skipped++; continue; }
        setMsg({ ok: true, text: `جاري الرفع... ${done}/${todo.length}` });
        if (useCloud) {
          // سحابة المحل: رابط مباشر بلا مرور بسحابة POS؛ عند الفشل نتوقف ونعرض السبب (لا نرمي الصور على تليجرام بصمت)
          const err = await uploadCloudImage(storeUid, id, `data:image/jpeg;base64,${b64}`).catch((e: any) => String(e?.message || e));
          if (err) { updateSettings({ cloudImgMap: { ...cloudMap.current }, cloudImgBase: cloudImgBase(storeUid) }); setMsg({ ok: false, text: `تعذّر رفع الصور: ${err}. حاول لاحقاً أو تواصل مع الدعم.` }); return; }
          cloudMap.current[id] = Date.now(); done++;
          if (done % 10 === 0) updateSettings({ cloudImgMap: { ...cloudMap.current }, cloudImgBase: cloudImgBase(storeUid) });
          continue;
        }
        let ok = false;
        for (let attempt = 0; attempt < 3 && !ok; attempt++) {
          let r: any;
          try { r = await tgImgUpload({ storeUid, secret: tg.secret, items: [{ pid: id, name: nameOf.get(id) || '', b64 }] }); }
          catch (e: any) {
            if (e?.message === 'no_images_chat') { saveTg({ imgLinked: false }); setMsg({ ok: false, text: 'مجموعة الصور غير مرتبطة. اربطها أولاً.' }); return; }
            throw e;
          }
          const it = r?.results?.[0];
          if (it?.file_id) { mapRef.current[id] = it.file_id; ok = true; }
          else if (it?.error === 'rate') await sleep((it.retryAfter || 10) * 1000 + 500);
          else { skipped++; break; }
        }
        if (ok) { done++; if (done % 10 === 0) updateSettings({ tgImageMap: { ...mapRef.current } }); }
        await sleep(3200);
      }
      if (useCloud) updateSettings({ cloudImgMap: { ...cloudMap.current }, cloudImgBase: cloudImgBase(storeUid) });
      else updateSettings({ tgImageMap: { ...mapRef.current } });
      setMsg({ ok: true, text: `${stop.current ? 'أُوقف الرفع' : 'اكتمل الرفع'}: رُفعت ${done} صورة${skipped ? `، وتعذّر ${skipped}` : ''}.` });
    } catch (e) {
      updateSettings({ tgImageMap: { ...mapRef.current } });
      setMsg({ ok: false, text: describeTelegramError(e) });
    } finally { setBusy(false); }
  };

  return (
    <div className="bg-sky-50/60 dark:bg-[#070e1b] border border-sky-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
      <h4 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5"><ImageIcon className="w-4 h-4" />صور المواد</h4>
      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
        {cloudOn ? 'ترفع صور المواد المحفوظة على هذا الجهاز إلى حسابك، فتظهر لزبائنك في صفحة قارئ الأسعار. اضغط «رفع الصور» مرة واحدة، ويمكن إيقاف الرفع واستئنافه.' : 'ترفع صور المواد المحفوظة على هذا الكمبيوتر إلى مجموعة تليجرام خاصة بك (بلا استهلاك من مساحة السحابة)، فتظهر لزبائنك في صفحة قارئ الأسعار. الرفع بطيء (~19 صورة بالدقيقة) ويمكن إيقافه واستئنافه.'}
      </p>
      {!cloudOn && <ol className="text-[11px] text-slate-700 dark:text-slate-300 list-decimal pr-5 space-y-0.5">
        <li>أنشئ مجموعة تليجرام خاصة (فارغة).</li>
        <li>اضغط «ربط مجموعة» واختر مجموعتك في تليجرام: يُضاف البوت ويرتبط تلقائياً بلا رموز.</li>
        <li>اضغط «رفع الصور»: يرفع البرنامج كل الصور ويربط كل صورة بمادتها تلقائياً.</li>
      </ol>}
      <div className="flex flex-wrap items-center gap-2">
        {!cloudOn && <button type="button" disabled={busy || !tg.secret} onClick={addGroup} className="px-3 py-2 text-xs font-bold rounded-xl bg-sky-600 text-white flex items-center gap-1 cursor-pointer disabled:opacity-50"><Link2 className="w-4 h-4" />ربط مجموعة</button>}
        {!cloudOn && <button type="button" disabled={busy || !tg.imgCode} onClick={check} className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer disabled:opacity-50">تحقق من الربط</button>}
        <button type="button" disabled={busy || (!tg.imgCode && !cloudOn)} onClick={() => upload()} data-testid="img-upload" className="px-3 py-2 text-xs font-bold rounded-xl bg-emerald-600 text-white flex items-center gap-1 cursor-pointer disabled:opacity-50"><Upload className="w-4 h-4" />رفع الصور</button>
        <button type="button" disabled={busy || (!tg.imgCode && !cloudOn) || !mapped} onClick={() => { if (window.confirm('إعادة رفع كل الصور بحجم أصغر؟ يستغرق وقتاً (نحو 3 ثوانٍ لكل صورة) ويوفّر استهلاك الإنترنت لقارئ الأسعار.')) upload(true); }} data-testid="img-reupload" className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-700 cursor-pointer disabled:opacity-50">إعادة الرفع بحجم أصغر</button>
        {busy && <button type="button" onClick={() => { stop.current = true; }} className="px-3 py-2 text-xs font-bold rounded-xl border border-rose-300 text-rose-700 cursor-pointer">إيقاف</button>}
      </div>
      <div className="text-[11px] text-slate-600 dark:text-slate-400">{cloudOn ? 'الصور تُحفظ في حسابك' : tg.imgLinked ? 'المجموعة مرتبطة ✅' : 'المجموعة غير مرتبطة'} · صور مرفوعة: {mapped}</div>
      {msg && <div className={`text-xs font-bold rounded-lg px-3 py-2 border ${msg.ok ? 'text-emerald-800 bg-emerald-50 border-emerald-300' : 'text-rose-800 bg-rose-50 border-rose-300'}`}>{msg.text}</div>}
    </div>
  );
};
export default TelegramImagesSection;

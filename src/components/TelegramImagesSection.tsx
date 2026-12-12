import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Link2, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEFAULT_TELEGRAM_SETTINGS, describeTelegramError, generateTelegramCode, tgRegister, tgStatus, tgImgUpload, tgInfo } from '../utils/telegram';
import { cloudImgBase, uploadCloudImage, prepareCloudImages, shrink, imgStats, onImgStats } from '../utils/cloudImages';
import { useProductImageIds, listProductImageIds, readFullProductImage, readThumbProductImage } from '../utils/productImages';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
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
  const cloudOn = !!cloudImgBase(storeUid) && settings.checkerImgSource !== 'telegram';
  const syncOn = settings.imgCloudSync !== false;
  const localIds = useProductImageIds();
  useEffect(() => onImgStats(() => tick(n => n + 1)), []);
  const cmap = settings.cloudImgMap || {};
  const localCount = localIds.size;
  const uploaded = [...localIds].filter(id => cmap[id]).length;
  const pending = localCount - uploaded;
  const pct = localCount ? Math.round((uploaded / localCount) * 100) : 100;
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
      if (!cloudOn && !tg.imgLinked) {
        const r0 = await tgStatus({ storeUid, secret: tg.secret, kind: 'images' });
        if (!(r0?.linked > 0)) { setMsg({ ok: false, text: 'المجموعة غير مرتبطة بعد. اضغط «ربط مجموعة» أولاً وأضف البوت لمجموعتك.' }); return; }
        saveTg({ imgLinked: true });
      }
      const ids = await listProductImageIds();
      const nameOf = new Map<string, string>((products || []).map((p: any) => [p.id, p.name]));
      mapRef.current = { ...(settings.tgImageMap || {}) };
      const todo = ids.filter(id => nameOf.has(id) && (redo || !(cloudOn ? (settings.cloudImgMap || {})[id] : mapRef.current[id])));
      if (!todo.length) { setMsg({ ok: true, text: ids.length ? 'كل الصور مرفوعة مسبقاً.' : 'لا توجد صور محلية للمواد على هذا الجهاز.' }); return; }
      const useCloud = cloudOn;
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
      <label className="flex items-center gap-2 text-[11px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
        <input type="checkbox" checked={syncOn} onChange={e => updateSettings({ imgCloudSync: e.target.checked })} />
        مزامنة صور المواد مع حسابي (رفع وتنزيل تلقائي). عند الإطفاء تبقى الصور على هذا الجهاز فقط.
      </label>
      <div className="flex items-center gap-2 text-[11px]">
        <span className="font-bold text-slate-800 dark:text-slate-200">مصدر صور قارئ الأسعار:</span>
        {([['cloud', 'حسابي'], ['telegram', 'تليجرام']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => updateSettings({ checkerImgSource: k })}
            className={`px-3 py-1 rounded-lg border font-bold cursor-pointer ${(settings.checkerImgSource || 'cloud') === k ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-300 dark:border-slate-700'}`}>{l}</button>
        ))}
      </div>
      {syncOn && <div className="space-y-1">
        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"><div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${pct}%` }} /></div>
        <div className="text-[11px] text-slate-600 dark:text-slate-400">صور على الجهاز: {localCount} · مرفوعة: {uploaded} · معلّقة: {pending} · نجح رفعها الآن: {imgStats.up} · نزلت من الحساب: {imgStats.down} · فشلت: {imgStats.fail}</div>
      </div>}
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

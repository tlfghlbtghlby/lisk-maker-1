import { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { cloudImgBase, prepareOnce, shrink, uploadCloudImage } from '../utils/cloudImages';
import { listProductImageIds, readFullProductImage } from '../utils/productImages';

/** يرفع تلقائياً صور المواد المحفوظة على هذا الجهاز ولم تُرفع بعد (دفعات صغيرة)، إن كانت المزامنة مفعّلة */
export const ImageSyncHost = () => {
  const { settings, updateSettings, currentUser, products } = useApp() as any;
  const ref = useRef({ settings, products, busy: false });
  ref.current.settings = settings; ref.current.products = products;
  const uid = currentUser?.uid || '';
  const r2 = currentUser?.enableR2Images === true;
  useEffect(() => {
    if (!uid) return;
    const run = async () => {
      const cur = ref.current;
      if (cur.busy || cur.settings?.imgCloudSync === false || !(cur.products || []).length) return;
      cur.busy = true;
      try {
        await prepareOnce(uid, r2);
        const base = cloudImgBase(uid);
        if (!base) return;
        const known = new Set<string>((cur.products || []).map((p: any) => p.id));
        const map: Record<string, number> = { ...(cur.settings?.cloudImgMap || {}) };
        const todo = (await listProductImageIds()).filter(id => known.has(id) && !map[id]).slice(0, 15);
        let n = 0;
        for (const id of todo) {
          const d = await readFullProductImage(id);
          if (!d) continue;
          if (await uploadCloudImage(uid, id, await shrink(d))) continue;
          map[id] = Date.now(); n++;
        }
        if (n) updateSettings({ cloudImgMap: { ...(ref.current.settings?.cloudImgMap || {}), ...map }, cloudImgBase: base });
      } catch { /* يُعاد بعد دقائق */ } finally { cur.busy = false; }
    };
    const first = setTimeout(run, 20000);
    const t = setInterval(run, 180000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [uid, r2]);
  return null;
};

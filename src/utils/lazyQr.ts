/** QRCode محمّلة عند الحاجة (مكتبة ثقيلة لا تلزم عند الإقلاع) — تدعم صيغتي callback و Promise. */
type Cb = (err: Error | null | undefined, url: string) => void;
export const QRCode = {
  toDataURL(text: string, opts?: any, cb?: Cb): Promise<string> {
    if (typeof opts === 'function') { cb = opts; opts = undefined; }
    const p = import('qrcode').then((m: any) => (m.default || m).toDataURL(text, opts) as Promise<string>);
    if (cb) p.then((u) => cb!(null, u), (e) => cb!(e, ''));
    return p;
  },
};

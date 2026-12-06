// التعرف على الوجه محلياً داخل المتصفح (face-api.js، مجلد public/face) — لا شيء يُرسَل لأي خادم.
let loading: Promise<any> | null = null;
const base = () => new URL('./face/', document.baseURI).toString();

export function loadFace(): Promise<any> {
  if (loading) return loading;
  loading = (async () => {
    if (!(window as any).faceapi) {
      await new Promise<void>((res, rej) => { const s = document.createElement('script'); s.src = base() + 'face-api.js'; s.onload = () => res(); s.onerror = () => rej(new Error('face lib')); document.head.appendChild(s); });
    }
    const f = (window as any).faceapi;
    await Promise.all([f.nets.tinyFaceDetector.loadFromUri(base()), f.nets.faceLandmark68TinyNet.loadFromUri(base()), f.nets.faceRecognitionNet.loadFromUri(base())]);
    return f;
  })().catch(e => { loading = null; throw e; });
  return loading;
}

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 480 } });
  video.srcObject = st; await video.play(); return st;
}

/** بصمة وجه (128 رقماً) لأكبر وجه في الإطار، أو null */
export async function describeFace(f: any, video: HTMLVideoElement): Promise<number[] | null> {
  const r = await f.detectSingleFace(video, new f.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 })).withFaceLandmarks(true).withFaceDescriptor();
  return r ? Array.from(r.descriptor as Float32Array) : null;
}

export const dist = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s); };
export const avgDesc = (ds: number[][]) => ds[0].map((_, i) => ds.reduce((a, d) => a + d[i], 0) / ds.length);
/** أقرب موظف إذا كانت المسافة أقل من العتبة (0.5 أكثر صرامة من الافتراضي 0.6) */
export function matchFace(desc: number[], list: { id: string; faceDesc?: number[] }[], th = 0.5) {
  let best: { id: string; d: number } | null = null;
  for (const e of list) if (e.faceDesc) { const d = dist(desc, e.faceDesc); if (!best || d < best.d) best = { id: e.id, d }; }
  return best && best.d < th ? best : null;
}

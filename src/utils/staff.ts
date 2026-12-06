import type { AttendanceRec, BonusType, Employee } from '../types';

/** ضغط صورة إلى JPEG صغير (dataURL) لتخفيف حجم المزامنة */
export function compressImage(file: File | Blob, max = 900, q = 0.7): Promise<string> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', q));
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); }; im.src = url;
  });
}

export const hmNow = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const toMin = (t: string) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };

export function lateMinutes(e: Employee, inAt: string): number {
  if (!e.shiftStart) return 0;
  return Math.max(0, toMin(inAt) - toMin(e.shiftStart) - (Number(e.graceMin) || 0));
}

/** تسجيل حضور/انصراف: أول مرة في اليوم = حضور، والثانية = انصراف */
export function punch(recs: AttendanceRec[], e: Employee, method: AttendanceRec['method'], photo?: string): { recs: AttendanceRec[]; kind: 'in' | 'out' | 'done'; time: string; late: number } {
  const date = todayStr(), time = hmNow(); const ex = recs.find(r => r.empId === e.id && r.date === date);
  if (!ex || (!ex.inAt && !ex.outAt)) {
    const late = lateMinutes(e, time);
    const rec: AttendanceRec = { id: 'at_' + Date.now().toString(36) + e.id.slice(-3), empId: e.id, date, inAt: time, lateMin: late, method, ...(photo ? { photo } : {}) };
    return { recs: ex ? recs.map(r => r === ex ? { ...ex, ...rec, id: ex.id, absent: false } : r) : [...recs, rec], kind: 'in', time, late };
  }
  if (!ex.outAt) return { recs: recs.map(r => r === ex ? { ...r, outAt: time } : r), kind: 'out', time, late: 0 };
  return { recs, kind: 'done', time: ex.outAt, late: 0 };
}

export function monthStats(recs: AttendanceRec[], empId: string, month: string) {
  const rs = recs.filter(r => r.empId === empId && r.date.startsWith(month));
  const present = rs.filter(r => r.inAt && !r.absent).length, absent = rs.filter(r => r.absent).length;
  const late = rs.filter(r => (r.lateMin || 0) > 0).length, lateMin = rs.reduce((a, r) => a + (r.lateMin || 0), 0);
  return { present, absent, late, lateMin };
}

/** هل يستحق الموظف هذه المكافأة تلقائياً هذا الشهر؟ (null = تُمنح يدوياً) */
export function eligible(t: BonusType, recs: AttendanceRec[], empId: string, month: string): boolean | null {
  if (t.rule === 'manual' || t.rule === 'rating') return null;
  const s = monthStats(recs, empId, month);
  if (t.rule === 'no_late') return s.present > 0 && s.late === 0;
  if (t.rule === 'attendance_perfect') return s.present > 0 && s.late === 0 && s.absent === 0;
  return null;
}
export const bonusValue = (t: BonusType, salary: number) => t.kind === 'percent' ? Math.round((Number(salary) || 0) * (Number(t.amount) || 0) / 100) : Number(t.amount) || 0;

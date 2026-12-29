// ربط برنامج «تسجيل الموظفين» بحساب المحل: مفتاح خاص بالبرنامج (يفتح الحضور فقط)، وقائمة الموظفين برموز مجزّأة، وقراءة سجل الحضور.
// كله يُحفظ في سحابة المحل نفسه (مجموعتا r_staff و r_attendance). الصور تبقى على جهاز التسجيل.
import { shopClientFor, getShopCloudCfg } from './shopCloud';
import type { Employee } from '../types';

const uid = (): string => { try { return JSON.parse(localStorage.getItem('active_client_session') || 'null')?.uid || ''; } catch { return ''; } };
const client = () => { const u = uid(); return u ? shopClientFor('stores', 'store_' + u) : null; };
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b as ArrayBuffer), (x) => x.toString(16).padStart(2, '0')).join('');
const te = new TextEncoder();
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', te.encode(s)));
/** نفس معاملات برنامج التسجيل: PBKDF2-SHA256، 50000 دورة، الملح نص hex. */
async function pbkdf2(code: string, salt: string) {
  const k = await crypto.subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: 50000 }, k, 256));
}

export const staffCloudAvailable = () => !!client();

async function getDoc(collection: string, id: string): Promise<any | null> {
  const cl = client(); if (!cl) throw new Error('no cloud');
  const { data, error } = await cl.from('documents').select('data').eq('collection', collection).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as any)?.data || null;
}
async function putDoc(collection: string, id: string, data: any) {
  const cl = client(); if (!cl) throw new Error('no cloud');
  const { error } = await cl.from('documents').upsert({ collection, id, data: { ...data, updatedAt: new Date().toISOString() } }, { onConflict: 'collection,id' });
  if (error) throw error;
}

export async function staffKeyCount(): Promise<number> { return ((await getDoc('r_staff', 'keys'))?.keys || []).length; }

/** ينشئ مفتاحاً جديداً (يبقى آخر 4 مفاتيح فعّالة) ويرجع نصه الكامل ليُنسخ أو يُمسح. المخزّن في السحابة تجزئته فقط.
 *  صيغة المفتاح MFK2: عنوان سحابة المحل + مفتاحها العام + السرّ؛ برنامج التسجيل يكلّم سحابة المحل مباشرة بلا وسيط. */
export async function createStaffKey(emps?: Employee[]): Promise<string> {
  const u = uid(); if (!u) throw new Error('no user');
  const c = getShopCloudCfg(u); if (!c) throw new Error('no cloud');
  const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
  const keys = (((await getDoc('r_staff', 'keys'))?.keys || []) as any[]).slice(-3);
  keys.push({ hash: await sha256(secret), at: new Date().toISOString() });
  await putDoc('r_staff', 'keys', { keys });
  if (emps) await publishStaffEmployees(emps).catch(() => {}); // القائمة المنشورة قد تكون قديمة قبل وجود مفتاح
  const b = btoa(unescape(encodeURIComponent(JSON.stringify({ r: c.url, k: c.anonKey, s: secret })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return 'MFK2-' + b;
}
export async function revokeStaffKeys() { await putDoc('r_staff', 'keys', { keys: [] }); }

/** يبني قائمة الموظفين للتسجيل: يحافظ على الملح والرقم المرجعي إن لم يتغير الرمز، حتى لا تتغير القائمة بلا داعٍ. */
async function buildStaffList(emps: Employee[], old: any[]): Promise<any[]> {
  let next = Math.max(1000, ...old.map((e) => Number(e.ref) || 0)) + 1;
  const list: any[] = [];
  for (const e of emps) {
    const code = String(e.code || '').trim();
    if (!code || e.active === false) continue;
    const prev = old.find((o) => o.id === e.id);
    let salt = prev?.salt as string, hash = prev?.hash as string;
    if (!(salt && hash && (await pbkdf2(code, salt)) === hash)) { salt = hex(crypto.getRandomValues(new Uint8Array(8))); hash = await pbkdf2(code, salt); }
    list.push({ id: e.id, name: e.name, ref: prev?.ref || next++, salt, hash, alg: 'p50k', shiftStart: e.shiftStart || '', graceMin: Number(e.graceMin) || 0, faceDesc: e.faceDesc || undefined });
  }
  return list;
}

/** ينشر قائمة الموظفين لبرنامج التسجيل (أسماء + رقم مرجعي + تجزئة الرمز + بصمة الوجه، بلا رمز صريح). يعيد عدد المنشورين. */
export async function publishStaffEmployees(emps: Employee[]): Promise<number> {
  const old: any[] = (await getDoc('r_staff', 'employees'))?.list || [];
  const list = await buildStaffList(emps, old);
  await putDoc('r_staff', 'employees', { list });
  return list.length;
}

/** نشر تلقائي عند تغيّر الموظفين: فقط إن كان هناك مفتاح فعّال، ولا يكتب شيئاً إن لم تتغير القائمة. */
export async function autoPublishStaffEmployees(emps: Employee[]): Promise<void> {
  if (!client() || !((await getDoc('r_staff', 'keys'))?.keys || []).length) return;
  const old: any[] = (await getDoc('r_staff', 'employees'))?.list || [];
  const list = await buildStaffList(emps, old);
  if (JSON.stringify(list) !== JSON.stringify(old)) await putDoc('r_staff', 'employees', { list });
}

export interface CloudAtt { id: string; empId: string; date: string; inAt?: string; outAt?: string; lateMin?: number }
export async function readCloudAttendance(): Promise<CloudAtt[]> {
  const cl = client(); if (!cl) return [];
  const { data, error } = await cl.from('documents').select('data').eq('collection', 'r_attendance').order('id', { ascending: false }).limit(2000);
  if (error) throw error;
  return ((data as any[]) || []).map((r) => r.data).filter((d) => d && d.empId && d.date);
}

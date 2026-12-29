import { supabaseUrl, supabaseAnonKey, getActiveLocalSession } from '../supabase';

export interface Branch {
  uid: string;
  name: string;
  perm: 'full' | 'read';
  addedAt: string;
  isActive: boolean;
  expired: boolean;
  /** سحابة الفرع الخاصة (إن فُعّلت) */
  cloud: { url: string; anonKey: string; enabled: boolean; delta?: boolean } | null;
}

function ownerSession(): any {
  try { const p = JSON.parse(localStorage.getItem('parent_client_session') || 'null'); if (p?.uid) return p; } catch { /* ignore */ }
  return getActiveLocalSession();
}

/** يستدعي دالة branch-link بهوية المالك من جلسة الجهاز. يرمي Error برسالة عربية عند الفشل. */
async function call(op: string, extra: Record<string, unknown> = {}, self = false): Promise<any> {
  // داخل فرع: الهوية هي هوية المالك (الحساب الرئيسي المحفوظ عند الدخول) وليست جلسة الفرع
  const s: any = self ? getActiveLocalSession() : ownerSession(); // self: وارد المحل الحالي بهويته هو
  if (!s?.uid || typeof s.passwordHash !== 'string') throw new Error('سجّل الدخول أولاً.');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`${supabaseUrl}/functions/v1/branch-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
      body: JSON.stringify({ op, uid: s.uid, passwordHash: s.passwordHash, ...extra }),
      signal: ctl.signal,
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.message || (r.status === 403 ? 'تعذّر التحقق من حسابك.' : 'تعذّر إكمال الطلب، حاول لاحقاً.'));
    return j;
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('انتهت المهلة، تحقق من الاتصال.');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/** الفروع المربوطة + أسماء الفروع التي فُكَّ ربطها تلقائياً (تغيّرت كلمة سرها أو حُذفت). */
export const listBranchesFull = async (): Promise<{ branches: Branch[]; removed: string[] }> => {
  const j = await call('list');
  // علامة محلية: لا نستطلع صندوق الفروع (طلبات سيرفر) إلا لمن لديه فروع فعلاً
  try { localStorage.setItem('mufakir_has_branches', (j.branches || []).length ? '1' : '0'); } catch { /* ignore */ }
  return { branches: j.branches || [], removed: j.removed || [] };
};
export const listBranches = async (): Promise<Branch[]> => (await listBranchesFull()).branches;
export const unlinkNotice = (names: string[]) => `تم فك ربط الفرع «${names.join('، ')}» لأن كلمة سر حسابه تغيّرت. اربطه من جديد بكلمة السر الجديدة.`;
/** كلمة سر الفرع تُرسل مرة واحدة للتحقق ولا تُحفظ في أي مكان. */
export const addBranch = async (identifier: string, password: string, perm: 'full' | 'read'): Promise<Branch> => (await call('add', { identifier, password, perm })).branch;
export const removeBranch = async (branchUid: string): Promise<void> => { await call('remove', { branchUid }); };
/** سجل حساب الفرع لتسجيل دخول المالك فيه (الخادم يتحقق من الربط وأن الفرع فعّال). */
export const setBranchPerm = async (branchUid: string, perm: 'full' | 'read') => { await call('set_perm', { branchUid, perm }); };
export const enterBranchRecord = async (branchUid: string): Promise<{ record: any; perm: 'full' | 'read' }> => {
  const j = await call('enter', { branchUid });
  return { record: j.record, perm: j.perm === 'read' ? 'read' : 'full' };
};
/** جلسة سحابة الفرع (access token) لقراءة بياناته مباشرة. */
export const branchCloudSession = async (branchUid: string): Promise<{ access_token: string; cloud: NonNullable<Branch['cloud']> }> => {
  const j = await call('auth', { branchUid });
  return { access_token: j.session.access_token, cloud: j.cloud };
};

export const ownerUid = (): string => String(ownerSession()?.uid || '');

// ===== طلبات بين الفروع (نسخ الكتالوج؛ نقل المخزون صار محلياً) =====
export interface BranchRequest { id: string; owner: string; type: 'catalog_pull'; from: string; to: string; payload: any; status: 'pending' | 'claimed' | 'done' | 'rejected'; at: string; result?: string }
export const reqAdd = async (type: BranchRequest['type'], from: string, to: string, payload: any): Promise<string> => (await call('req_add', { type, from, to, payload })).id;
export const inboxList = async (): Promise<BranchRequest[]> => (await call('inbox', {}, true)).requests || [];
/** يستلم الطلب ذرّياً: يرجع الطلب لمرة واحدة فقط (null إن سبقك أحد). */
export const reqClaim = async (id: string): Promise<BranchRequest | null> => (await call('req_claim', { id }, true)).request || null;
export const reqFinish = async (id: string, status: 'done' | 'rejected', result = ''): Promise<void> => { await call('req_finish', { id, status, result }, true); };
/** جلسة قراءة لمصدر طلب نسخ كتالوج استلمتَه (claimed). */
export const reqSource = async (id: string): Promise<{ access_token: string; cloud: NonNullable<Branch['cloud']>; sourceUid: string }> => {
  const j = await call('req_source', { id }, true);
  return { access_token: j.session.access_token, cloud: j.cloud, sourceUid: j.sourceUid };
};

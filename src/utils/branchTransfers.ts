/** نقل المخزون بين فرعين على نفس الجهاز: يتم محلياً بلا أي طلب للسحابة. المرسل يخصم فوراً، والمستلم يضيف عند دخوله من هذا الجهاز ثم يرفع إلى سحابته الخاصة كأي تعديل. */
export interface TransferLine { code: string; name: string; qty: number; unit?: string; costPrice?: number; retailPrice?: number; wholesalePrice?: number; piecesPerCarton?: number }
/** نقل بانتظار دخول المستلم من هذا الجهاز */
export interface PendingTransfer { id: string; at: string; fromUid: string; fromName: string; toUid: string; toName: string; lines: TransferLine[]; employee?: string }
/** سطر في سجل «المنقول» (يُحفظ في إعدادات كل حساب) */
export interface TransferRec { id: string; at: string; dir: 'out' | 'in'; peerUid: string; peerName: string; lines: TransferLine[]; value: number; employee?: string }

const PENDING = 'branch_incoming_v1';
const APPLIED = 'branch_incoming_applied_v1';
const rd = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };

export const pendingAll = (): PendingTransfer[] => { const a = rd<PendingTransfer[]>(PENDING, []); return Array.isArray(a) ? a : []; };
export const pendingFor = (uid: string): PendingTransfer[] => pendingAll().filter((t) => t.toUid === uid);
export const addPending = (t: PendingTransfer): boolean => { try { localStorage.setItem(PENDING, JSON.stringify([...pendingAll().filter((x) => x.id !== t.id), t])); return true; } catch { return false; } };
export const removePending = (id: string): void => { try { localStorage.setItem(PENDING, JSON.stringify(pendingAll().filter((x) => x.id !== id))); } catch { /* ignore */ } };
export const isApplied = (id: string): boolean => (rd<string[]>(APPLIED, []) || []).includes(id);
export const markApplied = (id: string): void => { try { localStorage.setItem(APPLIED, JSON.stringify([...(rd<string[]>(APPLIED, []) || []), id].slice(-500))); } catch { /* ignore */ } };
/** الحساب موجود على هذا الجهاز (فُتح منه سابقاً فنسخته المحلية محفوظة) */
export const hasLocalCopy = (uid: string): boolean => { try { return localStorage.getItem(`stash_${uid}_cached_pos_products`) !== null; } catch { return false; } };
export const newTransferId = (): string => 'tr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
export const valueOf = (lines: TransferLine[]): number => Math.round(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.costPrice) || 0), 0) * 100) / 100;
export const LOG_KEY = 'branchTransfers';
export const withLog = (list: TransferRec[] | undefined, rec: TransferRec): TransferRec[] => [rec, ...(Array.isArray(list) ? list : [])].slice(0, 300);

// ===== نسخ الأسعار/المواد بين فرعين على نفس الجهاز: محلي بالكامل، يُعاين عند دخول المستلم ثم يُطبَّق =====
export interface PendingPriceCopy { id: string; at: string; fromUid: string; fromName: string; toUid: string; fields: string[]; addMissing: boolean; products: any[] }
const PCOPY = 'branch_pricecopy_v1';
export const copiesFor = (uid: string): PendingPriceCopy[] => { const a = rd<PendingPriceCopy[]>(PCOPY, []); return (Array.isArray(a) ? a : []).filter((c) => c.toUid === uid); };
export const addCopy = (c: PendingPriceCopy): boolean => { try { const a = rd<PendingPriceCopy[]>(PCOPY, []); localStorage.setItem(PCOPY, JSON.stringify([...(Array.isArray(a) ? a : []).filter((x) => x.id !== c.id), c])); return true; } catch { return false; } };
export const removeCopy = (id: string): void => { try { const a = rd<PendingPriceCopy[]>(PCOPY, []); localStorage.setItem(PCOPY, JSON.stringify((Array.isArray(a) ? a : []).filter((x) => x.id !== id))); } catch { /* ignore */ } };
/** مواد حساب آخر محفوظ نسخته على هذا الجهاز (فُتح منه سابقاً) */
export const localProductsOf = (uid: string): any[] => { try { const v = JSON.parse(localStorage.getItem(`stash_${uid}_cached_pos_products`) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

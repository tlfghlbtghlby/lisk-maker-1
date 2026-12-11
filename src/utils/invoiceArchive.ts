// أرشيف الفواتير القديمة المحلي (IndexedDB) — لا يُزامَن مع السحابة، ويُضمَّن في كل نسخة احتياطية تليجرام.
const DB_NAME = 'mufakir_invoice_archive';
const STORE = 'invoices';
/** أقسام الأرشيف المحلي (كل ما له سجل طويل). 'movements' = حركات المواد، مفتاحها productId__entryId. */
export type ArchSection = 'invoices' | 'payments' | 'shifts' | 'promotions' | 'movements';
export const ARCH_SECTIONS: ArchSection[] = ['invoices', 'payments', 'shifts', 'promotions', 'movements'];

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      for (const n of ARCH_SECTIONS) if (!req.result.objectStoreNames.contains(n)) req.result.createObjectStore(n, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

export async function archivePutMany(list: any[]): Promise<void> {
  const db = await open();
  const tx = db.transaction(STORE, 'readwrite');
  const st = tx.objectStore(STORE);
  list.forEach((x) => st.put(x));
  await done(tx);
  db.close();
}

export async function archiveGetAll(): Promise<any[]> {
  const db = await open();
  const out = await new Promise<any[]>((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return out;
}

export async function archiveCount(): Promise<number> {
  try {
    const db = await open();
    const n = await new Promise<number>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return n;
  } catch {
    return 0;
  }
}

/** هل كل المعرفات موجودة فعلاً في الأرشيف؟ (تحقق قبل إزالتها من المزامنة) */
export async function archiveHasAll(ids: string[]): Promise<boolean> {
  const db = await open();
  const st = db.transaction(STORE, 'readonly').objectStore(STORE);
  const results = await Promise.all(
    ids.map((id) => new Promise<boolean>((resolve) => {
      const r = st.getKey(id);
      r.onsuccess = () => resolve(r.result !== undefined);
      r.onerror = () => resolve(false);
    }))
  );
  db.close();
  return results.every(Boolean);
}

// ===== عام لكل الأقسام =====
export async function archPutMany(section: ArchSection, list: any[]): Promise<void> {
  const db = await open();
  const tx = db.transaction(section, 'readwrite');
  list.forEach((x) => tx.objectStore(section).put(x));
  await done(tx);
  db.close();
}
export async function archGetAll(section: ArchSection): Promise<any[]> {
  const db = await open();
  const out = await new Promise<any[]>((resolve, reject) => {
    const req = db.transaction(section, 'readonly').objectStore(section).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return out;
}
export async function archHasAll(section: ArchSection, ids: string[]): Promise<boolean> {
  const db = await open();
  const st = db.transaction(section, 'readonly').objectStore(section);
  const r = await Promise.all(ids.map((id) => new Promise<boolean>((res) => { const q = st.getKey(id); q.onsuccess = () => res(q.result !== undefined); q.onerror = () => res(false); })));
  db.close();
  return r.every(Boolean);
}
/** كل الأقسام ما عدا الفواتير (الفواتير تُضمَّن تحت archivedInvoices للتوافق مع النسخ القديمة). */
export async function archiveAllForBackup(): Promise<Record<string, any[]>> {
  const out: Record<string, any[]> = {};
  for (const n of ARCH_SECTIONS) if (n !== 'invoices') out[n] = await archGetAll(n).catch(() => []);
  return out;
}

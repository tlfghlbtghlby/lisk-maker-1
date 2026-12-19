import React, { useMemo, useRef, useState } from 'react';
import { X, FileSpreadsheet, Upload, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { readSpreadsheet, SheetData } from '../utils/sheetReader';
import { normalizeDigits, normalizeText, parseNumber } from '../utils/smartImport';

type F = 'name' | 'phone' | 'address' | 'debt' | 'notes';
const LABELS: Record<F, string> = { name: 'الاسم', phone: 'الهاتف', address: 'العنوان', debt: 'الدين', notes: 'ملاحظات' };
const WORDS: Record<F, string[]> = {
  name: ['الاسم', 'اسم', 'اسم الزبون', 'الزبون', 'العميل', 'اسم العميل', 'name', 'customer', 'client'],
  phone: ['الهاتف', 'هاتف', 'رقم الهاتف', 'الموبايل', 'موبايل', 'الجوال', 'جوال', 'رقم', 'تلفون', 'phone', 'mobile', 'tel'],
  address: ['العنوان', 'عنوان', 'المنطقة', 'المحافظة', 'address', 'city'],
  debt: ['الدين', 'دين', 'المبلغ', 'الرصيد', 'الباقي', 'المتبقي', 'عليه', 'debt', 'balance'],
  notes: ['ملاحظات', 'ملاحظة', 'notes', 'note'],
};

// يوحّد الرقم: أرقام إنجليزية، يحذف الفراغات والرموز، +964 / 00964 تصير 0
export const cleanPhone = (raw: string): string => {
  let d = normalizeDigits(String(raw || '')).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('964')) d = '0' + d.slice(3);
  else if (/^7\d{9}$/.test(d)) d = '0' + d;
  return d;
};

const guessMap = (rows: string[][]) => {
  let best = { row: -1, score: 0, map: {} as Partial<Record<F, number>> };
  rows.slice(0, 15).forEach((r, ri) => {
    const map: Partial<Record<F, number>> = {};
    let score = 0;
    r.forEach((cell, ci) => {
      const t = normalizeText(String(cell || ''));
      if (!t) return;
      (Object.keys(WORDS) as F[]).forEach(f => {
        if (map[f] !== undefined) return;
        if (WORDS[f].some(w => normalizeText(w) === t)) { map[f] = ci; score++; }
      });
    });
    if (score > best.score) best = { row: ri, score, map };
  });
  if (best.row >= 0 && best.map.name !== undefined) return { header: best.row, map: best.map };
  // بلا عناوين: عمود فيه أرقام هاتف = هاتف، وأول عمود نصي = اسم
  const data = rows.slice(0, 40);
  const width = Math.max(0, ...data.map(r => r.length));
  const map: Partial<Record<F, number>> = {};
  for (let c = 0; c < width; c++) {
    const vals = data.map(r => String(r[c] ?? '').trim()).filter(Boolean);
    if (!vals.length) continue;
    const phoneLike = vals.filter(v => cleanPhone(v).length >= 10).length / vals.length;
    if (phoneLike > 0.6 && map.phone === undefined) map.phone = c;
    else if (vals.filter(v => parseNumber(v) === null).length / vals.length > 0.7 && map.name === undefined) map.name = c;
  }
  return { header: -1, map };
};

export const CustomerImportModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { customers, importCustomers, formatMoney } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<SheetData[]>([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [header, setHeader] = useState(-1);
  const [map, setMap] = useState<Partial<Record<F, number>>>({});
  const [dupMode, setDupMode] = useState<'skip' | 'update'>('skip');
  const [withDebt, setWithDebt] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ added: number; updated: number } | null>(null);

  const rows = sheets[sheetIdx]?.rows || [];
  const width = Math.max(0, ...rows.slice(0, 40).map(r => r.length));

  const analyse = (r: string[][]) => { const g = guessMap(r); setHeader(g.header); setMap(g.map); };
  const reset = () => { setFileName(''); setSheets([]); setSheetIdx(0); setHeader(-1); setMap({}); setError(null); setDone(null); if (fileRef.current) fileRef.current.value = ''; };
  const close = () => { reset(); onClose(); };

  const onFile = async (file?: File) => {
    if (!file) return;
    setError(null); setDone(null);
    try {
      const data = await readSpreadsheet(file);
      if (!data.length) throw new Error('الملف فارغ');
      setFileName(file.name); setSheets(data); setSheetIdx(0); analyse(data[0].rows);
    } catch (e: any) { setError(e?.message || 'تعذرت قراءة الملف'); setSheets([]); }
  };

  const plan = useMemo(() => {
    const out = { adds: [] as any[], updates: [] as { id: string; patch: any; name: string }[], skippedDup: 0, skippedEmpty: 0, inFileDup: 0, badPhone: 0 };
    if (map.name === undefined) return out;
    const byPhone = new Map<string, any>(); const byName = new Map<string, any>();
    customers.forEach(c => {
      const ph = cleanPhone(c.phone || ''); if (ph.length >= 10) byPhone.set(ph, c);
      byName.set(normalizeText(c.name || ''), c);
    });
    const seen = new Set<string>();
    rows.slice(header + 1).forEach(r => {
      const g = (f: F) => (map[f] === undefined ? '' : String(r[map[f] as number] ?? '').trim());
      const name = g('name').replace(/\s+/g, ' ');
      if (!name || parseNumber(name) !== null) { if (r.some(x => String(x || '').trim())) out.skippedEmpty++; return; }
      const rawPh = g('phone'); const phone = cleanPhone(rawPh);
      if (rawPh && phone.length < 10) out.badPhone++;
      const key = (phone.length >= 10 ? 'p' + phone : 'n' + normalizeText(name));
      if (seen.has(key)) { out.inFileDup++; return; }
      seen.add(key);
      const debt = withDebt && map.debt !== undefined ? Math.max(0, parseNumber(g('debt')) || 0) : 0;
      const row = { name, phone: phone.length >= 10 ? phone : rawPh, address: g('address'), notes: g('notes'), initialDebt: debt };
      const ex = (phone.length >= 10 && byPhone.get(phone)) || byName.get(normalizeText(name));
      if (ex) {
        if (dupMode === 'update') {
          const patch: any = {};
          if (row.phone && !ex.phone) patch.phone = row.phone;
          if (row.address && !ex.address) patch.address = row.address;
          if (row.notes && !ex.notes) patch.notes = row.notes;
          if (Object.keys(patch).length) out.updates.push({ id: ex.id, patch, name }); else out.skippedDup++;
        } else out.skippedDup++;
        return;
      }
      out.adds.push(row);
    });
    return out;
  }, [rows, header, map, customers, dupMode, withDebt]);

  if (!isOpen) return null;
  const colName = (c: number) => (header >= 0 && rows[header]?.[c]) ? String(rows[header][c]) : `عمود ${c + 1}`;
  const totalDebt = plan.adds.reduce((a, x) => a + (x.initialDebt || 0), 0);
  const sel = 'px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900';

  const run = () => {
    const r = importCustomers(plan.adds, plan.updates.map(u => ({ id: u.id, patch: u.patch })));
    setDone(r);
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-2" dir="rtl" onClick={close}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()} data-testid="customer-import">
        <div className="p-3 border-b bg-slate-50 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5"><FileSpreadsheet className="w-4 h-4 text-emerald-600" /> استيراد الزبائن من Excel</h3>
          <button type="button" onClick={close} className="p-1 rounded-lg hover:bg-slate-200 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <div className="overflow-y-auto p-3 space-y-3 flex-1 text-xs">
          {done ? (
            <div className="text-center py-8 space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <div className="font-black text-sm text-slate-900">تم الاستيراد</div>
              <div className="text-slate-600">أُضيف {done.added} زبون{done.updated ? ` وحُدّثت بيانات ${done.updated}` : ''}.</div>
              <button type="button" onClick={close} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-bold cursor-pointer">إغلاق</button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv" className="hidden" onChange={e => onFile(e.target.files?.[0])} />
                <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1.5 cursor-pointer"><Upload className="w-4 h-4" /> اختر ملف Excel أو CSV</button>
                {fileName && <span className="font-mono text-slate-600">{fileName}</span>}
                {sheets.length > 1 && (
                  <select value={sheetIdx} onChange={e => { const i = Number(e.target.value); setSheetIdx(i); analyse(sheets[i].rows); }} className={sel}>
                    {sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
                  </select>
                )}
              </div>
              {!sheets.length && <div className="text-slate-500 leading-6">اختر ملفًا فيه قائمة الزبائن. يتعرّف البرنامج تلقائيًا على أعمدة الاسم والهاتف والعنوان والدين، ويوحّد الأرقام (مثل +964 تصير 0)، ويتجنب تكرار زبون موجود، وتراجع كل شيء قبل الحفظ.</div>}
              {error && <div className="p-2 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 font-bold">{error}</div>}

              {sheets.length > 0 && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(Object.keys(LABELS) as F[]).map(f => (
                      <div key={f}>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">{LABELS[f]}{f === 'name' ? ' *' : ''}</label>
                        <select value={map[f] === undefined ? '' : map[f]} onChange={e => setMap(m => ({ ...m, [f]: e.target.value === '' ? undefined : Number(e.target.value) }))} className={sel + ' w-full'}>
                          <option value="">— لا يوجد —</option>
                          {Array.from({ length: width }, (_, c) => <option key={c} value={c}>{colName(c)}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-4 flex-wrap">
                    <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={header >= 0} onChange={e => setHeader(e.target.checked ? Math.max(0, header) : -1)} /> الصف الأول عناوين</label>
                    {map.debt !== undefined && <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={withDebt} onChange={e => setWithDebt(e.target.checked)} /> استيراد الدين كدين افتتاحي</label>}
                    <label className="flex items-center gap-1.5">الزبون الموجود مسبقًا:
                      <select value={dupMode} onChange={e => setDupMode(e.target.value as any)} className={sel}>
                        <option value="skip">تخطَّه</option>
                        <option value="update">كمّل بياناته الناقصة فقط</option>
                      </select>
                    </label>
                  </div>

                  {map.name === undefined ? (
                    <div className="p-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-bold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> حدّد عمود الاسم لنكمل.</div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-2"><div className="text-[10px] text-slate-500">سيُضاف</div><div className="text-base font-black font-mono text-emerald-700">{plan.adds.length}</div></div>
                        <div className="rounded-xl border p-2"><div className="text-[10px] text-slate-500">موجود مسبقًا</div><div className="text-base font-black font-mono">{plan.skippedDup + plan.updates.length}</div></div>
                        <div className="rounded-xl border p-2"><div className="text-[10px] text-slate-500">مكرر داخل الملف</div><div className="text-base font-black font-mono">{plan.inFileDup}</div></div>
                        <div className="rounded-xl border p-2"><div className="text-[10px] text-slate-500">صفوف بلا اسم صالح</div><div className="text-base font-black font-mono">{plan.skippedEmpty}</div></div>
                      </div>
                      {plan.badPhone > 0 && <div className="text-amber-800">⚠ {plan.badPhone} رقم هاتف غير مكتمل، سيُحفظ كما هو.</div>}
                      {totalDebt > 0 && <div className="font-bold text-rose-700">مجموع الديون الافتتاحية: {formatMoney(totalDebt)}</div>}
                      <div className="border rounded-xl overflow-auto max-h-56">
                        <table className="w-full">
                          <thead className="bg-slate-100 text-slate-600"><tr><th className="p-1.5 text-right">الاسم</th><th className="p-1.5">الهاتف</th><th className="p-1.5 text-right">العنوان</th><th className="p-1.5">الدين</th></tr></thead>
                          <tbody>
                            {plan.adds.slice(0, 50).map((a, i) => (
                              <tr key={i} className="border-t"><td className="p-1.5 font-bold">{a.name}</td><td className="p-1.5 text-center font-mono">{a.phone}</td><td className="p-1.5">{a.address}</td><td className="p-1.5 text-center font-mono">{a.initialDebt ? formatMoney(a.initialDebt) : ''}</td></tr>
                            ))}
                          </tbody>
                        </table>
                        {plan.adds.length > 50 && <div className="p-1.5 text-center text-slate-500">… و{plan.adds.length - 50} آخرين</div>}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
        {!done && sheets.length > 0 && (
          <div className="p-3 border-t bg-slate-50 flex justify-between">
            <button type="button" onClick={close} className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-xs cursor-pointer">إلغاء</button>
            <button type="button" disabled={map.name === undefined || (!plan.adds.length && !plan.updates.length)} onClick={run} className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-black text-xs disabled:opacity-40 cursor-pointer">
              استيراد {plan.adds.length} زبون
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CustomerImportModal;

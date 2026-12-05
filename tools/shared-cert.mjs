// يُشغَّل على GitHub Actions: يصدر/يجدد شهادة Let's Encrypt لاسم DuckDNS المشترك ويرفعها إلى Supabase.
// متغيرات البيئة: DUCKDNS_SUB, DUCKDNS_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, FORCE (اختياري)
// لا تُطبع الأسرار ولا المفتاح الخاص أبداً (سجلات الورشة قد تكون عامة).
import { issueCertificate } from '../electron-acme.js';

const need = ['DUCKDNS_SUB', 'DUCKDNS_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
for (const k of need) if (!process.env[k]) { console.error('متغير ناقص: ' + k); process.exit(2); }
const sub = process.env.DUCKDNS_SUB.trim().toLowerCase().replace(/\.duckdns\.org$/, '');
const token = process.env.DUCKDNS_TOKEN.trim();
const domain = `${sub}.duckdns.org`;
const base = process.env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1';
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
// المفتاح الجديد (sb_secret_...) يُرسل في apikey فقط؛ المفتاح القديم (JWT) يحتاج Authorization أيضاً
// تشخيص آمن: نوع المفتاح فقط (بادئة ثابتة بلا أي جزء سري) وطوله
const kind = KEY.startsWith('sb_secret_') ? 'sb_secret (صحيح)' : KEY.startsWith('sb_publishable_') ? 'sb_publishable (خطأ: هذا المفتاح العلني، المطلوب sb_secret)' : KEY.startsWith('eyJ') ? 'JWT قديم' : 'غير معروف (تحقق من النسخ)';
console.log('شكل المفتاح سليم (أحرف وأرقام و_ و- فقط، بلا نقاط أو علامات حجب):', /^sb_secret_[A-Za-z0-9_-]+$/.test(KEY) || /^eyJ[A-Za-z0-9._-]+$/.test(KEY));
console.log('نوع مفتاح Supabase:', kind, '| الطول:', KEY.length, '| عنوان المشروع:', new URL(process.env.SUPABASE_URL).host);
const H = { apikey: KEY, 'Content-Type': 'application/json', ...(KEY.startsWith('sb_') ? {} : { Authorization: 'Bearer ' + KEY }) };
const DAY = 86400000;

async function sb(path, init = {}) {
  const r = await fetch(base + path, { ...init, headers: { ...H, ...(init.headers || {}) } });
  if (!r.ok) { let m = ''; try { m = (await r.text()).slice(0, 200); } catch { /* */ } throw new Error(`Supabase ${r.status} على ${path.split('?')[0]}: ${m}`); }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

const cur = (await sb('/shared_certs?id=eq.price&select=domain,exp'))?.[0];
const left = cur ? Number(cur.exp) - Date.now() : 0;
if (cur && cur.domain === domain && left > 30 * DAY && !process.env.FORCE) {
  console.log(`الشهادة سليمة (متبقي ${Math.floor(left / DAY)} يوماً). لا حاجة للتجديد.`);
  process.exit(0);
}

const acct = (await sb('/shared_cert_account?id=eq.price&select=account_key'))?.[0]?.account_key;

const duck = async (params) => {
  const qs = new URLSearchParams({ domains: sub, token, verbose: 'true', ...params });
  const r = await fetch('https://www.duckdns.org/update?' + qs);
  const t = (await r.text()).trim();
  if (!t.startsWith('OK')) throw new Error('DuckDNS رفض الطلب');
};

const out = await issueCertificate({
  domain,
  accountKeyPem: acct || undefined,
  setTxt: (v) => duck({ txt: v }),
  clearTxt: () => duck({ txt: '', clear: 'true' }),
  log: (m) => console.log(m),
});

const up = { 'Prefer': 'resolution=merge-duplicates,return=minimal' };
await sb('/shared_cert_account?on_conflict=id', { method: 'POST', headers: up, body: JSON.stringify({ id: 'price', account_key: out.accountKeyPem, updated_at: new Date().toISOString() }) });
await sb('/shared_certs?on_conflict=id', { method: 'POST', headers: up, body: JSON.stringify({ id: 'price', domain, cert: out.cert, key: out.key, exp: out.exp, updated_at: new Date().toISOString() }) });
console.log(`تم رفع الشهادة الجديدة لـ ${domain} (تنتهي بعد ${Math.floor((out.exp - Date.now()) / DAY)} يوماً).`);

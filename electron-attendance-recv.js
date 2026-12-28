// استلام صور الحضور من برنامج «تسجيل الموظفين» عبر الشبكة المحلية بمفتاح مشاركة واحد (IP + رقم سري + بصمة الشهادة).
// الاتصال مشفّر (TLS) ولا يُرسَل أي شيء قبل مطابقة بصمة الشهادة مع المفتاح. الصور تُحفظ على هذا الكمبيوتر فقط.
import fs from 'node:fs';
import nodePath from 'node:path';
import https from 'node:https';
import tls from 'node:tls';

const NAME_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2})-(\d{2})-(\d{2}) (حضور|انصراف) (.*) \(رمز (.+?)\)(?: تأخير (\d+))?\.(jpg|txt)$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
// اسم ملف آمن: بلا فواصل ولا نقطتين ولا «..» (على ويندوز '\\' فاصل مسار)
const safeName = (f) => typeof f === 'string' && f.length > 0 && f.length < 200 && !/[\\/:*?"<>|\u0000-\u001f]/.test(f) && !f.includes('..');
// المسار النهائي يبقى داخل المجلد المحدد
const insideDir = (dir, dest) => { const base = nodePath.resolve(dir) + nodePath.sep; return nodePath.resolve(dest).startsWith(base); };
const KEY_RE = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})-(\d{6})-([0-9a-f]{32})$/;

export function parseShareKey(k) {
  const m = KEY_RE.exec(String(k || '').trim().toLowerCase());
  if (!m || Number(m[2]) > 65535) throw new Error('مفتاح المشاركة غير صحيح');
  return { host: m[1], port: Number(m[2]), pin: m[3], fp: m[4] };
}

// اتصال TLS يتحقق من البصمة أولاً، وبعدها فقط يمرَّر لطلب HTTP
const connectPinned = ({ host, port, fp }) => new Promise((resolve, reject) => {
  const s = tls.connect({ host, port, rejectUnauthorized: false, minVersion: 'TLSv1.2' });
  s.setTimeout(15000, () => s.destroy(new Error('timeout')));
  s.once('error', reject);
  s.once('secureConnect', () => {
    const got = String(s.getPeerCertificate().fingerprint256 || '').replace(/:/g, '').toLowerCase().slice(0, 32);
    if (got !== fp) { s.destroy(); reject(new Error('fp')); return; }
    s.setTimeout(0); s.removeListener('error', reject); resolve(s);
  });
});

async function call(key, { method = 'GET', path, body }) {
  const sock = await connectPinned(key).catch(() => { throw new Error('تعذّر الاتصال، تأكد من المفتاح وأن البرنامج الآخر يعمل على نفس الشبكة'); });
  const agent = new https.Agent(); agent.createConnection = () => sock;
  return new Promise((resolve, reject) => {
    const r = https.request({ agent, host: key.host, port: key.port, path, method, timeout: 60000, headers: { 'x-pin': key.pin, 'Content-Type': 'application/json' } }, (res) => {
      const ch = []; res.on('data', (d) => ch.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(ch) }));
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', () => reject(new Error('تعذّر الاتصال')));
    r.end(body);
  });
}
const check = (r) => { if (r.status === 200) return; throw new Error(r.status === 403 ? 'المفتاح غير صحيح أو المشاركة متوقفة' : r.status === 429 ? 'محاولات كثيرة، انتظر قليلاً' : 'تعذّر الاتصال'); };

export function createAttendanceReceiver({ getDir }) {
  async function pull({ key }) {
    const k = parseShareKey(key);
    const lr = await call(k, { path: '/share/list' }); check(lr);
    const names = JSON.parse(lr.body.toString()).filter((n) => typeof n === 'string');
    let added = 0;
    for (const n of names) {
      const [mo, f, extra] = n.split('/');
      if (extra !== undefined || !MONTH_RE.test(mo || '') || !NAME_RE.test(f || '') || !safeName(f)) continue;
      const dest = nodePath.join(getDir(), mo, f);
      if (!insideDir(getDir(), dest)) continue;
      if (fs.existsSync(dest)) continue;
      const fr = await call(k, { path: `/share/file?name=${encodeURIComponent(n)}` });
      if (fr.status !== 200) continue;
      fs.mkdirSync(nodePath.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, fr.body);
      added++;
    }
    return { total: names.length, added };
  }

  async function pushEmployees({ key, employees }) {
    const list = (Array.isArray(employees) ? employees : []).filter((e) => e && e.code && e.active !== false)
      .map((e) => ({ id: e.id, name: e.name, code: e.code, shiftStart: e.shiftStart, graceMin: e.graceMin }));
    const r = await call(parseShareKey(key), { method: 'POST', path: '/share/employees', body: JSON.stringify({ employees: list }) }); check(r);
    return JSON.parse(r.body.toString());
  }

  function readAll() {
    const out = [];
    let months = [];
    try { months = fs.readdirSync(getDir(), { withFileTypes: true }).filter((d) => d.isDirectory() && MONTH_RE.test(d.name)).map((d) => d.name); } catch { return out; }
    for (const mo of months) {
      let files = [];
      try { files = fs.readdirSync(nodePath.join(getDir(), mo)); } catch { continue; }
      for (const f of files) {
        const x = NAME_RE.exec(f);
        if (x) out.push({ file: `${mo}/${f}`, date: x[1], time: `${x[2]}:${x[3]}`, kind: x[5], name: x[6], code: x[7], late: Number(x[8]) || 0, photo: x[9] === 'jpg' });
      }
    }
    return out;
  }

  function photo(file) {
    const [mo, f, extra] = String(file || '').split('/');
    if (extra !== undefined || !MONTH_RE.test(mo || '') || !NAME_RE.test(f || '') || !f.endsWith('.jpg') || !safeName(f)) return '';
    const full = nodePath.join(getDir(), mo, f);
    if (!insideDir(getDir(), full)) return '';
    try { return 'data:image/jpeg;base64,' + fs.readFileSync(full).toString('base64'); } catch { return ''; }
  }

  return { pull, pushEmployees, readAll, photo };
}

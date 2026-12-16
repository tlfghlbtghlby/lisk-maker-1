// استلام صور الحضور من برنامج «تسجيل الموظفين» عبر الشبكة المحلية (IP + رقم سري).
// الصور تُحفظ على هذا الكمبيوتر فقط ولا تُرفع إلى السحابة، وتبقى بعد فصل الاتصال.
import fs from 'node:fs';
import nodePath from 'node:path';

const NAME_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2})-(\d{2})-(\d{2}) (حضور|انصراف) (.*) \(رمز (.+?)\)(?: تأخير (\d+))?\.(jpg|txt)$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const HOST_RE = /^[0-9A-Za-z.-]{1,80}(:\d{1,5})?$/;

export function createAttendanceReceiver({ getDir }) {
  const base = (host) => {
    const h = String(host || '').trim();
    if (!HOST_RE.test(h)) throw new Error('عنوان IP غير صحيح');
    return `http://${h.includes(':') ? h : h + ':7789'}`;
  };
  const q = (pin) => `pin=${encodeURIComponent(String(pin || '').trim())}`;
  const fail = (r) => { throw new Error(r.status === 403 ? 'الرقم السري غير صحيح أو المشاركة متوقفة' : r.status === 429 ? 'محاولات كثيرة، انتظر قليلاً' : 'تعذّر الاتصال'); };

  async function pull({ host, pin }) {
    const b = base(host);
    const r = await fetch(`${b}/share/list?${q(pin)}`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) fail(r);
    const names = (await r.json()).filter((n) => typeof n === 'string');
    let added = 0;
    for (const n of names) {
      const [mo, f, extra] = n.split('/');
      if (extra !== undefined || !MONTH_RE.test(mo || '') || !NAME_RE.test(f || '')) continue;
      const dest = nodePath.join(getDir(), mo, f);
      if (fs.existsSync(dest)) continue;
      const fr = await fetch(`${b}/share/file?${q(pin)}&name=${encodeURIComponent(n)}`, { signal: AbortSignal.timeout(60000) });
      if (!fr.ok) continue;
      fs.mkdirSync(nodePath.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.from(await fr.arrayBuffer()));
      added++;
    }
    return { total: names.length, added };
  }

  async function pushEmployees({ host, pin, employees }) {
    const list = (Array.isArray(employees) ? employees : []).filter((e) => e && e.code && e.active !== false)
      .map((e) => ({ id: e.id, name: e.name, code: e.code, shiftStart: e.shiftStart, graceMin: e.graceMin }));
    const r = await fetch(`${base(host)}/share/employees?${q(pin)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ employees: list }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) fail(r);
    return r.json();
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
    if (extra !== undefined || !MONTH_RE.test(mo || '') || !NAME_RE.test(f || '') || !f.endsWith('.jpg')) return '';
    try { return 'data:image/jpeg;base64,' + fs.readFileSync(nodePath.join(getDir(), mo, f)).toString('base64'); } catch { return ''; }
  }

  return { pull, pushEmployees, readAll, photo };
}

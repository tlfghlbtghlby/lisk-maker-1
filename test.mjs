// فحص ذاتي للخدمة (بلا Electron): التسجيل، الأسماء، المشاركة بالرقم السري، المدير.
import { createService, NAME_RE } from './attendance.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import https from 'node:https';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'staff-'));
const svc = createService({ userDataDir: () => path.join(tmp, 'u'), documentsDir: () => path.join(tmp, 'd'), openPath: () => {} });
assert.equal(svc.saveEmployees([{ id: 'e1', name: 'أحمد', code: '12', shiftStart: '00:00' }, { id: 'e2', name: 'بلا رمز', code: '' }]), 1);
assert.equal(svc.punch('99').ok, false);
const jpg = 'data:image/jpeg;base64,' + Buffer.alloc(800, 1).toString('base64');
assert.equal(svc.punch('12', jpg).kind, 'حضور');
assert.equal(svc.punch('12', '').kind, 'انصراف');
assert.equal(svc.punch('12', jpg).ok, false);
const emps = fs.readFileSync(path.join(tmp, 'd', 'تسجيل الموظفين', 'الموظفون.json'), 'utf-8');
assert.ok(!/"code"/.test(emps) && /"hash"/.test(emps), 'الرمز يجب ألا يُخزَّن');
const files = svc.listFiles();
files.forEach((f) => assert.ok(f.includes('(رمز 1001)') && !f.includes('(رمز 12)'), f));
assert.equal(files.length, 2);
files.forEach((f) => assert.ok(NAME_RE.test(f.split('/')[1]), f));

const port = await svc.start();
const L = `http://127.0.0.1:${port}`;
assert.equal((await fetch(`${L}/attendance`)).status, 200);
const post = (p, b, h = {}) => fetch(L + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b) }).then((r) => r.json());
assert.equal((await fetch(`${L}/api/punch`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.com' }, body: '{}' })).status, 404);

// المدير: أول مرة يضع رمزاً، ثم لا يدخل إلا به
assert.equal((await post('/api/admin', { action: 'state' })).setup, true);
assert.equal((await post('/api/admin', { action: 'setup', code: '12' })).ok, false);
assert.equal((await post('/api/admin', { action: 'setup', code: '4321' })).ok, true);
assert.equal((await post('/api/admin', { action: 'state', code: 'bad1' })).ok, false);
let st = await post('/api/admin', { action: 'state', code: '4321' });
assert.equal(st.ok, true); assert.equal(st.shareOn, false);

// المشاركة: مطفأة = ممنوعة، ثم تعمل بالرقم السري فقط
st = await post('/api/admin', { action: 'share', on: true, code: '4321' });
await new Promise((r) => setTimeout(r, 300));
st = await post('/api/admin', { action: 'state', code: '4321' });
assert.equal(st.shareOn, true); assert.ok(st.sharePort >= 7789);
const km = /^(.+):(\d+)-(\d{6})-([0-9a-f]{32})$/.exec(st.keys[0]);
assert.ok(km, st.keys[0]);
const [, , , pin, fp] = km;
// مثل المستلم الحقيقي: اتصال TLS يتحقق من البصمة قبل إرسال أي شيء
const sh = (p, { method = 'GET', pin: pn = pin, body, wantFp = fp } = {}) => new Promise((resolve, reject) => {
  const q = https.request({ host: '127.0.0.1', port: st.sharePort, path: p, method, rejectUnauthorized: false, headers: { 'x-pin': pn, 'Content-Type': 'application/json' } }, (r) => {
    const ch = []; r.on('data', (d) => ch.push(d)); r.on('end', () => resolve({ status: r.statusCode, body: Buffer.concat(ch) }));
  });
  q.on('socket', (s) => s.on('secureConnect', () => { if (s.getPeerCertificate().fingerprint256.replace(/:/g, '').toLowerCase().slice(0, 32) !== wantFp) q.destroy(new Error('fp')); }));
  q.on('error', reject); q.end(body);
});
await assert.rejects(sh('/share/list', { wantFp: '0'.repeat(32) }));
await assert.rejects(new Promise((resolve, reject) => http.get(`http://127.0.0.1:${st.sharePort}/share/list`, resolve).on('error', reject)));
assert.equal((await sh('/share/list', { pin: '000000x' })).status, 403);
const list = JSON.parse((await sh('/share/list')).body.toString());
assert.equal(list.length, 2);
assert.equal((await sh(`/share/file?name=${encodeURIComponent(list[0])}`)).status, 200);
assert.equal((await sh(`/share/file?name=${encodeURIComponent('../../etc/passwd')}`)).status, 400);
const up = JSON.parse((await sh('/share/employees', { method: 'POST', body: JSON.stringify({ employees: [{ id: 'a', name: 'علي', code: '7' }] }) })).body.toString());
assert.equal(up.count, 1);
assert.equal(svc.punch('7').ok, true);
assert.equal(svc.punch('12').ok, false);
st = await post('/api/admin', { action: 'share', on: false, code: '4321' });
await new Promise((r) => setTimeout(r, 200));
await assert.rejects(sh('/share/list'));
// ملف موظفين قديم برموز صريحة يُحوَّل إلى تجزئة عند أول استعمال
const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'staff-'));
fs.mkdirSync(path.join(tmp2, 'd', 'تسجيل الموظفين'), { recursive: true });
fs.writeFileSync(path.join(tmp2, 'd', 'تسجيل الموظفين', 'الموظفون.json'), JSON.stringify([{ id: 'x', name: 'قديم', code: '55' }]));
const old = createService({ userDataDir: () => path.join(tmp2, 'u'), documentsDir: () => path.join(tmp2, 'd'), openPath: () => {} });
assert.equal(old.punch('55').ok, true);
assert.ok(!/"code"/.test(fs.readFileSync(path.join(tmp2, 'd', 'تسجيل الموظفين', 'الموظفون.json'), 'utf-8')));
svc.stop();
console.log('OK');
process.exit(0);

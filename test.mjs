// فحص ذاتي للخدمة (بلا Electron): التسجيل، الأسماء، المشاركة بالرقم السري، المدير.
import { createService, NAME_RE } from './attendance.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'staff-'));
const svc = createService({ userDataDir: () => path.join(tmp, 'u'), documentsDir: () => path.join(tmp, 'd'), openPath: () => {} });
assert.equal(svc.saveEmployees([{ id: 'e1', name: 'أحمد', code: '12', shiftStart: '00:00' }, { id: 'e2', name: 'بلا رمز', code: '' }]), 1);
assert.equal(svc.punch('99').ok, false);
const jpg = 'data:image/jpeg;base64,' + Buffer.alloc(800, 1).toString('base64');
assert.equal(svc.punch('12', jpg).kind, 'حضور');
assert.equal(svc.punch('12', '').kind, 'انصراف');
assert.equal(svc.punch('12', jpg).ok, false);
const files = svc.listFiles();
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
assert.equal(st.shareOn, true); assert.match(st.pin, /^\d{6}$/); assert.ok(st.sharePort >= 7789);
const S = `http://127.0.0.1:${st.sharePort}`;
assert.equal((await fetch(`${S}/share/list?pin=000000x`)).status, 403);
const list = await (await fetch(`${S}/share/list?pin=${st.pin}`)).json();
assert.equal(list.length, 2);
const one = await fetch(`${S}/share/file?pin=${st.pin}&name=${encodeURIComponent(list[0])}`);
assert.equal(one.status, 200);
assert.equal((await fetch(`${S}/share/file?pin=${st.pin}&name=${encodeURIComponent('../../etc/passwd')}`)).status, 400);
const up = await fetch(`${S}/share/employees?pin=${st.pin}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ employees: [{ id: 'a', name: 'علي', code: '7' }] }) }).then((r) => r.json());
assert.equal(up.count, 1);
st = await post('/api/admin', { action: 'share', on: false, code: '4321' });
await new Promise((r) => setTimeout(r, 200));
await assert.rejects(fetch(`${S}/share/list?pin=${st.pin}`));
svc.stop();
console.log('OK');
process.exit(0);

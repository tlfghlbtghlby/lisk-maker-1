// تسجيل الموظفين: كل تسجيل = صورة على هذا الكمبيوتر، واسمها يحمل التفاصيل. لا تُرفع الصور إلى أي مكان.
// الاسم: 2026-12-16 08-05-12 حضور أحمد (رمز 12) [تأخير 15].jpg  داخل مجلد الشهر.
// المشاركة: عبر الشبكة المحلية فقط، مشفّرة (HTTPS) ومثبّتة ببصمة الشهادة، بمفتاح واحد (IP + رقم سري + بصمة)، ومطفأة حتى يشغّلها المدير.
// رمز الموظف السري لا يُحفظ ولا يظهر في أي اسم ملف: يُحفظ ناتج تجزئته فقط، واسم الملف يحمل رقماً مرجعياً عاماً.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import crypto from 'node:crypto';
import nodePath from 'node:path';
import { createRequire } from 'node:module';
import { loadOrCreateCert } from './cert.js';
import { createCloud } from './cloud.js';

const KIND_IN = 'حضور';
const KIND_OUT = 'انصراف';
export const NAME_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2})-(\d{2})-(\d{2}) (حضور|انصراف) (.*) \(رمز (.+?)\)(?: تأخير (\d+))?\.(jpg|txt)$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const safe = (s) => String(s || '').replace(/[\u0000-\u001f/\\?%*:|"<>]/g, '').replace(/\s+/g, ' ').trim();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const scr = (code, salt) => crypto.scryptSync(String(code), salt, 32, { N: 4096 }).toString('hex');
const verifyHash = (e, c) => (e.alg === 'p50k' ? crypto.pbkdf2Sync(String(c), e.salt, 50000, 32, 'sha256').toString('hex') : scr(c, e.salt));

const CSS = `body{margin:0;font-family:Tahoma,Arial,sans-serif;background:#1e1b4b;color:#fff;min-height:100vh;display:flex;align-items:center;justify-content:center}
.box{width:min(92vw,400px);text-align:center}h1{font-size:22px;margin:0 0 14px}
input{width:100%;box-sizing:border-box;font-size:22px;text-align:center;padding:12px;border-radius:16px;border:0;outline:0;margin:6px 0}
button{font-size:16px;font-weight:700;padding:12px 16px;border:0;border-radius:14px;background:rgba(255,255,255,.2);color:#fff;cursor:pointer;margin:4px}
button.ok{background:#34d399;color:#064e3b}#msg{border-radius:16px;padding:12px;font-weight:700;min-height:20px}.g{background:#d1fae5;color:#065f46}.r{background:#ffe4e6;color:#9f1239}
a{color:#c7d2fe;font-size:12px}.card{background:rgba(255,255,255,.1);border-radius:16px;padding:12px;margin:8px 0;text-align:right;line-height:1.9}b.k{font-size:24px;letter-spacing:3px;direction:ltr;display:inline-block}`;

const PUNCH_PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>تسجيل الموظفين</title><style>${CSS}
.keys{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0;direction:ltr}.keys button{font-size:22px;padding:16px 0;margin:0}
#code{font-size:28px;letter-spacing:6px}video{position:fixed;width:1px;height:1px;opacity:0;pointer-events:none}video.on{position:static;width:100%;height:auto;opacity:1;pointer-events:auto;border-radius:16px;margin-top:8px;transform:scaleX(-1)}</style></head><body><div class="box"><h1>🕘 تسجيل الحضور والانصراف</h1>
<input id="code" inputmode="numeric" autocomplete="off" placeholder="اكتب رمزك" autofocus>
<div class="keys" id="keys"></div><button id="fb">🙂 تسجيل بالوجه</button><div id="msg"></div><video id="v" playsinline muted></video><p><a href="/admin">إعدادات المدير</a></p></div>
<script>
var c=document.getElementById('code'),m=document.getElementById('msg'),v=document.getElementById('v'),stream=null,busy=false;
var kb=document.getElementById('keys');['1','2','3','4','5','6','7','8','9','⌫','0','✓'].forEach(function(k){var b=document.createElement('button');b.textContent=k;if(k==='✓')b.className='ok';b.onclick=function(){if(k==='⌫')c.value=c.value.slice(0,-1);else if(k==='✓')go();else c.value+=k;c.focus()};kb.appendChild(b)});
c.addEventListener('keydown',function(e){if(e.key==='Enter')go()});
function show(ok,t){m.className=ok?'g':'r';m.textContent=t;clearTimeout(show.t);show.t=setTimeout(function(){m.className='';m.textContent=''},6000)}
async function cam(){try{if(!stream)stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'}});v.srcObject=stream;await v.play();await new Promise(function(r){setTimeout(r,500)});
var k=document.createElement('canvas');k.width=480;k.height=Math.round(480*(v.videoHeight||360)/(v.videoWidth||480));k.getContext('2d').drawImage(v,0,0,k.width,k.height);return k.toDataURL('image/jpeg',0.7)}catch(e){return ''}}
window.addEventListener('focus',function(){fetch('/api/sync',{method:'POST'}).catch(function(){})});
var fm=false,fapi=null,fb=document.getElementById('fb');
function lj(src){return new Promise(function(a,b){var t=document.createElement('script');t.src=src;t.onload=a;t.onerror=b;document.head.appendChild(t)})}
function faceOff(){fm=false;v.className='';fb.textContent='🙂 تسجيل بالوجه'}
fb.onclick=async function(){if(fm){faceOff();return}try{show(true,'جارٍ تجهيز التعرف على الوجه...');if(!window.faceapi)await lj('/face/face-api.js');fapi=window.faceapi;await Promise.all([fapi.nets.tinyFaceDetector.loadFromUri('/face/'),fapi.nets.faceLandmark68TinyNet.loadFromUri('/face/'),fapi.nets.faceRecognitionNet.loadFromUri('/face/')]);if(!stream)stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'}});v.srcObject=stream;await v.play();v.className='on';fm=true;fb.textContent='⏹ إيقاف الوجه';show(true,'انظر إلى الكاميرا');tickF()}catch(e){show(false,'تعذّر تشغيل الوجه')}};
async function tickF(){if(!fm)return;var wait=800;if(!busy){busy=true;try{var r=await fapi.detectSingleFace(v,new fapi.TinyFaceDetectorOptions({inputSize:224,scoreThreshold:0.5})).withFaceLandmarks(true).withFaceDescriptor();if(r){var k=document.createElement('canvas');k.width=480;k.height=Math.round(480*(v.videoHeight||360)/(v.videoWidth||480));k.getContext('2d').drawImage(v,0,0,k.width,k.height);var rs=await fetch('/api/face',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({desc:Array.from(r.descriptor),photo:k.toDataURL('image/jpeg',0.7)})});var j=await rs.json();if(j.text){show(!!j.ok,j.text);wait=5000}}}catch(e){}busy=false}setTimeout(tickF,wait)}
async function go(){if(busy)return;var code=c.value.trim();c.value='';if(!code)return;busy=true;
try{var photo=await cam();var r=await fetch('/api/punch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code,photo:photo})});var j=await r.json();show(!!j.ok,j.text||'تعذّر التسجيل')}catch(e){show(false,'تعذّر التسجيل')}busy=false;c.focus()}
</script></body></html>`;

const SETUP_PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ربط البرنامج</title><style>${CSS}
textarea{width:100%;box-sizing:border-box;font-size:13px;padding:10px;border-radius:14px;border:0;outline:0;direction:ltr;min-height:90px}video{width:100%;border-radius:16px;margin-top:8px;display:none}</style></head><body><div class="box"><h1>🔗 ربط البرنامج بحسابك</h1>
<p>افتح برنامج المفكر المحاسبي ← الحضور ← «إنشاء مفتاح»، ثم الصق المفتاح هنا أو امسح رمز QR بكاميرا هذا الجهاز. تفعل هذا مرة واحدة فقط.</p>
<textarea id="k" placeholder="الصق المفتاح هنا"></textarea>
<div><button class="ok" id="go">ربط</button><button id="scan">📷 مسح رمز QR</button></div>
<video id="v" playsinline muted></video><canvas id="c" style="display:none"></canvas><div id="msg"></div>
<p><a href="/attendance?local=1">استخدام البرنامج بدون ربط</a></p></div>
<script src="/jsqr.js"></script>
<script>
var k=document.getElementById('k'),m=document.getElementById('msg'),v=document.getElementById('v'),cv=document.getElementById('c'),stream=null,busy=false;
function show(ok,t){m.className=ok?'g':'r';m.textContent=t}
async function send(key){if(busy)return;busy=true;try{var r=await fetch('/api/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:key})});var j=await r.json();if(j.ok){if(stream)stream.getTracks().forEach(function(t){t.stop()});show(true,'تم الربط. اختر الآن رمز المدير...');setTimeout(function(){location.href='/admin'},1200);return}show(false,j.text||'تعذّر الربط')}catch(e){show(false,'تعذّر الربط')}busy=false}
document.getElementById('go').onclick=function(){send(k.value)};
function tick(){if(!stream)return;if(v.videoWidth&&!busy){cv.width=v.videoWidth;cv.height=v.videoHeight;var x=cv.getContext('2d');x.drawImage(v,0,0);var d=x.getImageData(0,0,cv.width,cv.height);var r=jsQR(d.data,cv.width,cv.height);if(r&&/^MFK2-/.test(r.data)){k.value=r.data;send(r.data)}}setTimeout(tick,250)}
document.getElementById('scan').onclick=async function(){try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'}});v.srcObject=stream;v.style.display='block';await v.play();show(true,'وجّه الرمز نحو الكاميرا');tick()}catch(e){show(false,'تعذّر تشغيل الكاميرا')}};
</script></body></html>`;

const ADMIN_PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>إعدادات المدير</title><style>${CSS}</style></head><body><div class="box"><h1>⚙️ إعدادات المدير</h1><div id="app"></div><div id="msg"></div><p><a href="/attendance">رجوع لتسجيل الحضور</a></p></div>
<script>
var code='',app=document.getElementById('app'),m=document.getElementById('msg');
function show(ok,t){m.className=ok?'g':'r';m.textContent=t}
async function api(body){body.code=code;var r=await fetch('/api/admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return r.json()}
function loginForm(setup){app.innerHTML='<p>'+(setup?'اختر رمزاً للمدير (4 أرقام أو أكثر). لن يستطيع غيرك فتح هذه الصفحة.':'اكتب رمز المدير')+'</p><input id="a" type="password" inputmode="numeric" autocomplete="off"><button class="ok" id="go">دخول</button>';
document.getElementById('go').onclick=async function(){code=document.getElementById('a').value;var j=await api({action:setup?'setup':'state'});if(j.ok)render(j);else show(false,j.text||'تعذّر')}}
function render(s){app.innerHTML='<div class="card">الموظفون المسجّلون: <b>'+s.employees+'</b></div>'+
'<div class="card">مشاركة الصور على الشبكة: <b>'+(s.shareOn?'مفعّلة':'متوقفة')+'</b><br><button id="t">'+(s.shareOn?'إيقاف المشاركة':'تشغيل المشاركة')+'</button></div>'+
(s.shareOn?'<div class="card">انسخ مفتاح المشاركة وألصقه في برنامج المفكر المحاسبي:<br><b class="k" style="font-size:13px;letter-spacing:0;word-break:break-all">'+s.keys.join('</b><br><b class="k" style="font-size:13px;letter-spacing:0;word-break:break-all">')+'</b><br><button id="cp">📋 نسخ</button> <button id="n">مفتاح جديد</button></div>':'')+
'<div class="card">الربط بحسابك: <b>'+(s.cloud.on?'مربوط':'غير مربوط')+'</b>'+(s.cloud.on?' (بانتظار الإرسال: '+s.cloud.pending+')<br><button id="u">فصل الربط</button>':'<br><a href="/setup">ربط الآن</a>')+'</div>'+
'<button id="f">📂 فتح مجلد الصور</button>';
document.getElementById('t').onclick=async function(){var j=await api({action:'share',on:!s.shareOn});j.ok?render(j):show(false,j.text)};
var cp=document.getElementById('cp');if(cp)cp.onclick=function(){navigator.clipboard.writeText(s.keys[0]).then(function(){show(true,'تم النسخ')},function(){show(false,'تعذّر النسخ، انسخه يدوياً')})};
var n=document.getElementById('n');if(n)n.onclick=async function(){var j=await api({action:'regen'});j.ok?render(j):show(false,j.text)};
var u=document.getElementById('u');if(u)u.onclick=async function(){if(!confirm('فصل الربط؟ لن يرسل البرنامج الحضور إلى حسابك حتى تربطه من جديد.'))return;var j=await api({action:'unlink'});j.ok?render(j):show(false,j.text)};
document.getElementById('f').onclick=function(){api({action:'folder'})}}
api({action:'state'}).then(function(j){if(j.setup)loginForm(true);else loginForm(false)});
</script></body></html>`;

export function createService({ userDataDir, documentsDir, openPath, keyStore, cloudUrlOk }) {
  const baseDir = () => nodePath.join(documentsDir(), 'تسجيل الموظفين');
  const empFile = () => nodePath.join(baseDir(), 'الموظفون.json');
  const cfgFile = () => nodePath.join(userDataDir(), 'config.json');
  const ensure = (d) => { fs.mkdirSync(d, { recursive: true }); return d; };
  let localServer = null, localPort = 0, shareServer = null, sharePort = 0, timers = [];
  let mem = ''; // بديل للاختبار فقط حين لا يوجد keyStore مشفّر
  const ks = keyStore || { get: () => mem, set: (k) => { mem = k; return true; }, clear: () => { mem = ''; } };
  const cloud = createCloud({ keyStore: ks, pendingFile: () => nodePath.join(userDataDir(), 'pending.json'), urlOk: cloudUrlOk });

  const loadCfg = () => { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf-8')); } catch { return {}; } };
  const saveCfg = (c) => { ensure(userDataDir()); fs.writeFileSync(cfgFile(), JSON.stringify(c)); };

  // قفل مؤقت بعد محاولات خاطئة كثيرة (رقم سري من 6 أرقام لا يُخمَّن)
  const tries = new Map();
  const blocked = (k) => { const t = tries.get(k); return !!t && t.until > Date.now(); };
  const fail = (k) => { const t = tries.get(k) || { n: 0, until: 0 }; t.n++; if (t.n >= 10) { t.n = 0; t.until = Date.now() + 10 * 60 * 1000; } tries.set(k, t); };
  const sameStr = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

  // الرمز السري لا يُخزَّن: salt + تجزئة scrypt. «ref» رقم عام ثابت لكل موظف يظهر في اسم الملف بدل الرمز.
  const nextRef = (l) => Math.max(1000, ...l.map((e) => Number(e.ref) || 0)) + 1;
  const writeEmployees = (l) => { ensure(baseDir()); fs.writeFileSync(empFile(), JSON.stringify(l, null, 1), 'utf-8'); };
  function loadEmployees() {
    let l; try { l = JSON.parse(fs.readFileSync(empFile(), 'utf-8')); } catch { return []; }
    if (!Array.isArray(l)) return [];
    if (!l.some((e) => e && e.code)) return l;
    // ملف قديم فيه رموز صريحة: يُحوَّل مرة واحدة إلى تجزئة
    let next = nextRef(l);
    l = l.map((e) => { if (!e.code) return e; const { code, ...r } = e; const salt = crypto.randomBytes(8).toString('hex'); return { ...r, ref: r.ref || next++, salt, hash: scr(code, salt) }; });
    writeEmployees(l);
    return l;
  }
  // بصمات الوجوه (قوالب بيومترية) في مجلد بيانات البرنامج لا في مجلد المستندات
  const facesFile = () => nodePath.join(userDataDir(), 'faces.json');
  const loadFaces = () => { try { const f = JSON.parse(fs.readFileSync(facesFile(), 'utf-8')); return f && typeof f === 'object' ? f : {}; } catch { return {}; } };
  const goodDesc = (d) => Array.isArray(d) && d.length === 128 && d.every((x) => Number.isFinite(x));
  const faceHits = { id: '', n: 0, t: 0 }, lastFace = new Map();
  /** مطابقة بصمة وجه (128 رقماً من الصفحة): تحتاج مطابقتين متتاليتين لنفس الموظف، ولا تتكرر له قبل دقيقة. */
  function punchFace(desc, photo) {
    if (!goodDesc(desc)) return { ok: false };
    let best = null;
    for (const [id, f] of Object.entries(loadFaces())) {
      if (!goodDesc(f)) continue;
      let sum = 0; for (let i = 0; i < 128; i++) { const x = desc[i] - f[i]; sum += x * x; }
      const dist = Math.sqrt(sum);
      if (!best || dist < best.dist) best = { id, dist };
    }
    if (!best || best.dist >= 0.5) { faceHits.n = 0; return { ok: false }; }
    const now = Date.now();
    if (faceHits.id === best.id && now - faceHits.t < 6000) faceHits.n++; else { faceHits.id = best.id; faceHits.n = 1; }
    faceHits.t = now;
    if (faceHits.n < 2) return { ok: false };
    faceHits.n = 0;
    if (now - (lastFace.get(best.id) || 0) < 60_000) return { ok: false };
    const e = loadEmployees().find((x) => x.id === best.id);
    if (!e) return { ok: false };
    lastFace.set(best.id, now);
    return record(e, photo);
  }

  // قائمة الموظفين من الحساب (رموز مجزّأة جاهزة): تحل محل المحلية
  // لا استطلاع دوري متكرر: تُحدَّث القائمة عند التشغيل، وعند رمز غير معروف، وعند عودة النافذة للواجهة، وكل ساعة كحد أدنى (حد أدنى 30 ثانية بين طلبين)
  let lastSyncTry = 0;
  async function syncEmployees(force = false) {
    const now = Date.now();
    if (!cloud.linked() || now - lastSyncTry < (force ? 30_000 : 0)) return false;
    lastSyncTry = now;
    const l = await cloud.employees();
    if (!l) return false;
    const clean = l.filter((e) => e && e.id && e.salt && e.hash).map((e) => ({ id: String(e.id), name: safe(e.name), ref: Number(e.ref) || 0, salt: String(e.salt), hash: String(e.hash), alg: e.alg === 'p50k' ? 'p50k' : undefined, shiftStart: /^\d{1,2}:\d{2}$/.test(e.shiftStart || '') ? e.shiftStart : '', graceMin: Number(e.graceMin) || 0 }));
    if (!clean.length) return false;
    writeEmployees(clean);
    const faces = {};
    for (const e of l) if (e && e.id && goodDesc(e.faceDesc)) faces[String(e.id)] = e.faceDesc;
    try { ensure(userDataDir()); fs.writeFileSync(facesFile(), JSON.stringify(faces)); } catch { /* تجاهل */ }
    return true;
  }
  function saveEmployees(list) {
    const old = loadEmployees();
    let next = nextRef(old);
    const slim = (Array.isArray(list) ? list : []).filter((e) => e && e.code && e.active !== false).map((e) => {
      const id = String(e.id || e.code), prev = old.find((o) => o.id === id), salt = crypto.randomBytes(8).toString('hex');
      return { id, name: safe(e.name), ref: prev ? prev.ref : next++, salt, hash: scr(safe(e.code), salt), shiftStart: /^\d{1,2}:\d{2}$/.test(e.shiftStart || '') ? e.shiftStart : '', graceMin: Number(e.graceMin) || 0 };
    });
    writeEmployees(slim);
    return slim.length;
  }

  function listFiles() {
    const out = [];
    let months = [];
    try { months = fs.readdirSync(baseDir(), { withFileTypes: true }).filter((d) => d.isDirectory() && MONTH_RE.test(d.name)).map((d) => d.name); } catch { return out; }
    for (const mo of months) {
      try { for (const f of fs.readdirSync(nodePath.join(baseDir(), mo))) if (NAME_RE.test(f)) out.push(`${mo}/${f}`); } catch { /* تجاهل */ }
    }
    return out;
  }

  function punch(code, photoDataUrl) {
    const c = String(code || '').trim();
    if (blocked('punch')) return { ok: false, text: 'محاولات كثيرة، انتظر 10 دقائق' };
    const e = c ? loadEmployees().find((x) => x.salt && x.hash && sameStr(verifyHash(x, c), x.hash)) : null;
    if (!e) { fail('punch'); if (cloud.linked()) void syncEmployees(true); return { ok: false, text: 'رمز غير صحيح' }; }
    tries.delete('punch');
    return record(e, photoDataUrl);
  }
  function record(e, photoDataUrl) {
    const d = new Date();
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const dir = ensure(nodePath.join(baseDir(), date.slice(0, 7)));
    const mine = fs.readdirSync(dir).map((f) => NAME_RE.exec(f)).filter((x) => x && x[1] === date && x[7] === String(e.ref));
    const hasIn = mine.some((x) => x[5] === KIND_IN), hasOut = mine.some((x) => x[5] === KIND_OUT);
    if (hasIn && hasOut) return { ok: false, text: `${e.name}: سجّلت الحضور والانصراف اليوم مسبقاً` };
    const kind = hasIn ? KIND_OUT : KIND_IN;
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    let late = 0;
    if (kind === KIND_IN && e.shiftStart) {
      const [a, b] = e.shiftStart.split(':').map(Number);
      late = Math.max(0, d.getHours() * 60 + d.getMinutes() - (a * 60 + b) - (e.graceMin || 0));
    }
    const base = `${date} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())} ${kind} ${safe(e.name)} (رمز ${e.ref})${late > 0 ? ` تأخير ${late}` : ''}`;
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(photoDataUrl || ''));
    const buf = m ? Buffer.from(m[1], 'base64') : null;
    const isPhoto = !!buf && buf.length > 500 && buf.length < 3_000_000;
    // بلا كاميرا: ملف نصي فارغ بنفس الاسم حتى لا يضيع التسجيل
    fs.writeFileSync(nodePath.join(dir, base + (isPhoto ? '.jpg' : '.txt')), isPhoto ? buf : '');
    cloud.enqueue({ empId: e.id, date, time: hm, kind: kind === KIND_IN ? 'in' : 'out', late });
    void cloud.flush();
    return { ok: true, kind, text: kind === KIND_IN ? `أهلاً ${e.name} — تم تسجيل الحضور ${hm}${late ? ` (تأخير ${late} د)` : ''}` : `إلى اللقاء ${e.name} — تم تسجيل الانصراف ${hm}` };
  }

  const lanIps = () => {
    const out = [];
    for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
    return out.sort((a, b) => (b.startsWith('192.168.') ? 1 : 0) - (a.startsWith('192.168.') ? 1 : 0));
  };

  const readJson = (req, res, cb, max = 4_000_000) => {
    let body = '', big = false;
    req.on('data', (ch) => { body += ch; if (body.length > max) { big = true; req.destroy(); } });
    req.on('end', async () => {
      if (big) return;
      let j; try { j = JSON.parse(body); } catch { j = null; }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      let out; try { out = j ? await cb(j) : { ok: false, text: 'طلب غير صالح' }; } catch { out = { ok: false, text: 'تعذّر' }; }
      res.end(JSON.stringify(out));
    });
  };
  const jsonReq = (req) => String(req.headers['content-type'] || '').startsWith('application/json');

  function adminState() {
    const c = loadCfg();
    const fp = c.shareOn ? certInfo().fp : '';
    return { ok: true, sharePort, shareOn: !!c.shareOn, keys: c.shareOn && sharePort ? lanIps().map((i) => `${i}:${sharePort}-${c.sharePin}-${fp}`) : [], folder: baseDir(), employees: loadEmployees().length, cloud: { on: cloud.linked(), pending: cloud.pending() } };
  }
  // شهادة ذاتية بلا ارتباط بعنوان IP (يتغير)، والمستلم يتحقق من بصمتها الموجودة في المفتاح
  const certInfo = () => {
    ensure(userDataDir());
    const c = loadOrCreateCert(nodePath.join(userDataDir(), 'share-cert.json'), [], 3650);
    return { cert: c.cert, key: c.key, fp: new crypto.X509Certificate(c.cert).fingerprint256.replace(/:/g, '').toLowerCase().slice(0, 32) };
  };
  const newPin = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

  async function admin(j) {
    const c = loadCfg();
    if (!c.adminHash) {
      if (j.action === 'setup' && String(j.code || '').length >= 4) { c.salt = crypto.randomBytes(8).toString('hex'); c.adminHash = sha(c.salt + j.code); saveCfg(c); return adminState(); }
      return { ok: false, setup: true, text: j.action === 'setup' ? 'اكتب 4 أرقام على الأقل' : '' };
    }
    if (blocked('admin')) return { ok: false, text: 'محاولات كثيرة، انتظر 10 دقائق' };
    if (!sameStr(sha(c.salt + String(j.code || '')), c.adminHash)) { fail('admin'); return { ok: false, text: 'رمز المدير غير صحيح' }; }
    if (j.action === 'share') {
      c.shareOn = !!j.on; if (c.shareOn && !c.sharePin) c.sharePin = newPin(); saveCfg(c);
      await applyShare();
    } else if (j.action === 'regen') { c.sharePin = newPin(); saveCfg(c); } else if (j.action === 'folder') { ensure(baseDir()); if (openPath) openPath(baseDir()); } else if (j.action === 'unlink') cloud.clear();
    return adminState();
  }

  function localHandler(req, res) {
    const url = String(req.url || '').split('?')[0];
    const origin = req.headers.origin;
    const okOrigin = !origin || origin === `http://127.0.0.1:${localPort}` || origin === `http://localhost:${localPort}`;
    if (req.method === 'GET' && url === '/jsqr.js') {
      try { const b = fs.readFileSync(createRequire(import.meta.url).resolve('jsqr/dist/jsQR.js')); res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); res.end(b); } catch { res.writeHead(404); res.end(); }
      return;
    }
    if (req.method === 'GET' && url.startsWith('/face/')) {
      const n = url.slice(6);
      try {
        if (!/^[A-Za-z0-9._-]{1,80}$/.test(n)) throw new Error('bad');
        const b = fs.readFileSync(new URL('./face/' + n, import.meta.url));
        res.writeHead(200, { 'Content-Type': n.endsWith('.js') ? 'text/javascript' : n.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'Cache-Control': 'max-age=86400' }); res.end(b);
      } catch { res.writeHead(404); res.end(); }
      return;
    }
    if (req.method === 'GET' && url === '/setup') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(SETUP_PAGE); return; }
    if (req.method === 'GET' && (url === '/attendance' || url === '/') && !cloud.linked() && !loadEmployees().length && !String(req.url).includes('local=1')) { res.writeHead(302, { Location: '/setup' }); res.end(); return; }
    if (req.method === 'GET' && (url === '/attendance' || url === '/')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(PUNCH_PAGE); return; }
    if (req.method === 'GET' && url === '/admin') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(ADMIN_PAGE); return; }
    if (req.method === 'POST' && okOrigin && jsonReq(req)) {
      if (url === '/api/sync') { void syncEmployees(true); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); return; }
      if (url === '/api/face') { readJson(req, res, (j) => { try { return punchFace(j.desc, j.photo); } catch { return { ok: false }; } }); return; }
      if (url === '/api/punch') { readJson(req, res, (j) => { try { return punch(j.code, j.photo); } catch { return { ok: false, text: 'تعذّر التسجيل' }; } }); return; }
      if (url === '/api/setup') { readJson(req, res, async (j) => { const r = await cloud.setKey(j.key); if (r.ok) await syncEmployees(); return r; }, 2000); return; }
      if (url === '/api/admin') { readJson(req, res, (j) => admin(j), 10_000); return; }
    }
    res.writeHead(404); res.end();
  }

  // واجهة المشاركة على الشبكة: لا تعمل إلا بالرقم السري، وبعد تشغيلها من المدير
  function shareHandler(req, res) {
    const u = new URL(req.url || '/', 'http://x');
    const key = 'share:' + req.socket.remoteAddress;
    const c = loadCfg();
    const pin = req.headers['x-pin'] || '';
    if (!c.shareOn || !c.sharePin || blocked(key)) { res.writeHead(blocked(key) ? 429 : 403); res.end(); return; }
    if (!sameStr(pin, c.sharePin)) { fail(key); res.writeHead(403); res.end(); return; }
    if (req.method === 'GET' && u.pathname === '/share/list') {
      const body = Buffer.from(JSON.stringify(listFiles())); res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length }); res.end(body); return; // طول ثابت ليقرأه الهاتف بلا ترميز مجزّأ
    }
    if (req.method === 'GET' && u.pathname === '/share/file') {
      const name = u.searchParams.get('name') || '';
      const [mo, f, extra] = name.split('/');
      if (extra !== undefined || !MONTH_RE.test(mo || '') || !NAME_RE.test(f || '')) { res.writeHead(400); res.end(); return; }
      try { const data = fs.readFileSync(nodePath.join(baseDir(), mo, f)); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length }); res.end(data); } catch { res.writeHead(404); res.end(); }
      return;
    }
    if (req.method === 'POST' && u.pathname === '/share/employees' && jsonReq(req)) {
      readJson(req, res, (j) => ({ ok: true, count: saveEmployees(j.employees) })); return;
    }
    res.writeHead(404); res.end();
  }

  const listen = (handler, host, preferred, mk = (h) => http.createServer(h)) => new Promise((resolve) => {
    let p = preferred;
    const attempt = () => {
      const s = mk(handler);
      s.once('error', () => { if (p < preferred + 10) { p++; attempt(); } else resolve(null); });
      s.listen(p, host, () => resolve({ s, p }));
    };
    attempt();
  });

  async function applyShare() {
    const on = !!loadCfg().shareOn;
    if (on && !shareServer) { const { cert, key } = certInfo(); const r = await listen(shareHandler, '0.0.0.0', 7789, (h) => https.createServer({ cert, key, minVersion: 'TLSv1.2' }, h)); if (r) { shareServer = r.s; sharePort = r.p; } }
    if (!on && shareServer) { shareServer.close(); shareServer = null; sharePort = 0; }
  }

  // الصفحة المحلية: 127.0.0.1 فقط (لا يصل إليها أي جهاز آخر)
  async function start() {
    if (!localServer) { const r = await listen(localHandler, '127.0.0.1', 7788); if (r) { localServer = r.s; localPort = r.p; } }
    await applyShare();
    if (cloud.linked() && !timers.length) {
      void syncEmployees().then(() => cloud.flush());
      timers = [setInterval(() => void syncEmployees(), 60 * 60_000), setInterval(() => { if (cloud.pending()) void cloud.flush(); }, 60_000)];
      timers.forEach((t) => t.unref && t.unref());
    }
    return localPort;
  }
  const stop = () => { timers.forEach(clearInterval); timers = []; try { localServer && localServer.close(); shareServer && shareServer.close(); } catch { /* تجاهل */ } };

  return { start, stop, punch, punchFace, saveEmployees, syncEmployees, cloud, listFiles, baseDir, url: () => (localPort ? `http://127.0.0.1:${localPort}/attendance` : ''), ports: () => ({ localPort, sharePort }) };
}

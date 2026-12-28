// استقبال الباركود من الهاتف عبر الشبكة المحلية (راوتر / نقطة اتصال) بلا إنترنت.
// الهاتف يرسل الرمز إلى http://<IP الكمبيوتر>:3456 بعد إدخال رمز PIN، فيُضاف للقائمة النشطة.
import fs from 'fs';
import crypto from 'crypto';
import nodePath from 'path';
import zlib from 'zlib';

export function createLanScanner({ filePath, onCode, lookup }) {
  let cfg = { enabled: false, pin: '', priceEnabled: false };
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(filePath, 'utf-8')) }; } catch { /* أول تشغيل */ }
  const newPin = () => String(crypto.randomInt(100000, 1000000));
  if (!/^\d{6}$/.test(cfg.pin || '')) cfg.pin = newPin();
  const save = () => { try { fs.writeFileSync(filePath, JSON.stringify(cfg), 'utf-8'); } catch { /* ignore */ } };
  save();

  const fails = new Map(); // ip -> {n, until}
  const blocked = (ip) => { const f = fails.get(ip); return !!(f && f.until > Date.now()); };
  const bad = (ip) => {
    const f = fails.get(ip) || { n: 0, until: 0 };
    f.n += 1;
    if (f.n >= 8) { f.until = Date.now() + 60_000; f.n = 0; }
    fails.set(ip, f);
  };
  const pinOk = (p) => {
    const a = Buffer.from(String(p || ''));
    const b = Buffer.from(cfg.pin);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  const json = (res, code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };

  /** يعالج الطلب إن كان يخصّ الماسح ويرجع true، وإلا false ليكمل السيرفر عمله. */
  function handle(req, res) {
    const url = String(req.url || '');
    const path = url.split('?')[0];
    if (!(path === '/scan' || path === '/api/scan' || path === '/api/ping')) return false;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return true; }

    if (path === '/scan') {
      if (!cfg.enabled) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('الميزة غير مفعّلة في إعدادات البرنامج'); return true; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(PAGE);
      return true;
    }

    const ip = req.socket && req.socket.remoteAddress || '?';
    if (!cfg.enabled) { json(res, 403, { ok: false, error: 'disabled' }); return true; }
    if (blocked(ip)) { json(res, 429, { ok: false, error: 'too_many_attempts' }); return true; }

    if (path === '/api/ping') {
      const p = new URL(url, 'http://x').searchParams.get('pin');
      if (!pinOk(p)) { bad(ip); json(res, 401, { ok: false, error: 'bad_pin' }); return true; }
      json(res, 200, { ok: true });
      return true;
    }

    // /api/scan
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return true; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      try {
        let d = {};
        try { d = JSON.parse(body || '{}'); } catch { /* ignore */ }
        // جسم الطلب قد يكون null أو رقماً أو مصفوفة: لا يُعامل ككائن
        if (!d || typeof d !== 'object' || Array.isArray(d)) d = {};
        if (!pinOk(d.pin)) { bad(ip); json(res, 401, { ok: false, error: 'bad_pin' }); return; }
        const code = String(d.code || '').trim().slice(0, 64);
        if (!code) { json(res, 400, { ok: false, error: 'empty' }); return; }
        const delivered = onCode(code, { toPos: d.toPos === true });
        const hit = lookup(code);
        json(res, 200, { ok: true, delivered: delivered !== false, found: !!hit, name: hit ? hit.name : '' });
      } catch (e) {
        try { json(res, 500, { ok: false }); } catch { /* ignore */ }
      }
    });
    return true;
  }

  return {
    handle,
    get: () => ({ enabled: cfg.enabled, pin: cfg.pin, priceEnabled: cfg.priceEnabled }),
    isPriceEnabled: () => !!cfg.priceEnabled,
    set: ({ enabled, regenPin, priceEnabled }) => {
      if (typeof enabled === 'boolean') cfg.enabled = enabled;
      if (typeof priceEnabled === 'boolean') cfg.priceEnabled = priceEnabled;
      if (regenPin) cfg.pin = newPin();
      save();
      return { enabled: cfg.enabled, pin: cfg.pin, priceEnabled: cfg.priceEnabled };
    },
  };
}

// صفحة الهاتف (تعمل من المتصفح بلا إنترنت: لا مكتبات خارجية)
const PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>ماسح الباركود ← الكمبيوتر</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,Tahoma,sans-serif;background:#0f172a;color:#e2e8f0;padding:14px}
h1{font-size:17px;margin:0 0 10px}.card{background:#1e293b;border-radius:14px;padding:12px;margin-bottom:12px}
input{width:100%;padding:14px;font-size:20px;border-radius:10px;border:2px solid #334155;background:#0b1220;color:#fff;text-align:center;direction:ltr}
button{padding:12px 14px;border:0;border-radius:10px;font-size:15px;font-weight:700;background:#10b981;color:#04130d;width:100%;margin-top:8px}
button.alt{background:#334155;color:#e2e8f0}#st{min-height:22px;font-size:14px;margin-top:8px;text-align:center}
.ok{color:#34d399}.no{color:#fbbf24}.er{color:#f87171}ul{list-style:none;margin:0;padding:0;font-size:13px}li{padding:6px 0;border-bottom:1px solid #334155;display:flex;justify-content:space-between;gap:8px}
video{width:100%;border-radius:10px;background:#000;max-height:320px;display:none}
</style></head><body>
<h1>📲 إرسال الباركود إلى الكمبيوتر</h1>
<div class="card" id="pinbox"><label>رمز PIN المعروض في إعدادات البرنامج</label><input id="pin" inputmode="numeric" maxlength="6" placeholder="••••••"><button id="savepin">حفظ</button></div>
<div class="card"><video id="v" playsinline muted></video><input type="range" id="zr" style="display:none;width:100%;margin-top:8px;padding:0;border:0"><button class="alt" id="tb" style="display:none">🔦 إضاءة</button><button class="alt" id="fl" style="display:none">🔓 تثبيت التركيز</button>
<button class="alt" id="tp" type="button"></button>
<button class="alt" id="gm" type="button"></button>
<button id="gs" type="button" style="display:none;touch-action:none;user-select:none;-webkit-user-select:none;padding:22px 0;font-size:18px">🔫 اضغط باستمرار للمسح</button>
<input id="code" inputmode="text" placeholder="امسح أو اكتب الباركود ثم Enter" autofocus>
<button id="send">إرسال</button><button class="alt" id="cam">فتح الكاميرا</button><div id="st"></div></div>
<div class="card"><ul id="log"></ul></div>
<script>
var $=function(i){return document.getElementById(i)},pin=localStorage.getItem('lanpin')||'',q=new URLSearchParams(location.search).get('pin');
if(q){pin=q;localStorage.setItem('lanpin',pin);history.replaceState(null,'','/scan')}
function show(){$('pinbox').style.display=pin?'none':'block'}show();
$('savepin').onclick=function(){pin=$('pin').value.trim();localStorage.setItem('lanpin',pin);show();$('code').focus()};
var last='',lastT=0,toPos=localStorage.getItem('lantopos')==='1';
var tp=$('tp');function tpShow(){tp.textContent=toPos?'🛒 إلى نقطة البيع دائماً: مفعّل':'🛒 إلى نقطة البيع دائماً: معطّل (حسب المؤشر)'}tpShow();tp.onclick=function(){toPos=!toPos;localStorage.setItem('lantopos',toPos?'1':'0');tpShow()};
function say(c,t){$('st').className=c;$('st').textContent=t}
function send(code){code=(code||'').trim();if(!code)return;
 last=code;lastT=Date.now();
 fetch('/api/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code,pin:pin,toPos:toPos})})
 .then(function(r){return r.json().then(function(j){return{s:r.status,j:j}})})
 .then(function(x){
  if(x.s===401){pin='';localStorage.removeItem('lanpin');show();say('er','رمز PIN غير صحيح');return}
  if(x.s===429){say('er','محاولات كثيرة، انتظر دقيقة');return}
  if(!x.j.ok){say('er','تعذّر الإرسال');return}
  var li=document.createElement('li');li.innerHTML='<span></span><b></b>';
  li.firstChild.textContent=x.j.found?x.j.name:code;li.lastChild.textContent=x.j.found?'✓':'غير مسجل';
  $('log').insertBefore(li,$('log').firstChild);
  say(x.j.found?'ok':'no',x.j.found?('أُضيف: '+x.j.name):('الباركود '+code+' غير مسجل'));
  if(navigator.vibrate)navigator.vibrate(60)})
 .catch(function(){say('er','لا اتصال بالكمبيوتر — تأكد أنكما على نفس الشبكة')})}
$('send').onclick=function(){send($('code').value);$('code').value='';$('code').focus()};
$('code').addEventListener('keydown',function(e){if(e.key==='Enter'){send($('code').value);$('code').value=''}});
$('cam').onclick=async function(){
 if(!('BarcodeDetector' in window)||!navigator.mediaDevices){say('no','الكاميرا غير متاحة في هذا المتصفح عبر http. استخدم تطبيق الأندرويد أو ماسحاً يدوياً/لوحة المفاتيح');return}
 try{var s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080},advanced:[{focusMode:'continuous'}]}});var v=$('v');v.srcObject=s;v.style.display='block';await v.play();
 var tr=s.getVideoTracks()[0],cp=(tr.getCapabilities&&tr.getCapabilities())||{};var curFocus={focusMode:'continuous'};function ap(o){var adv=[o||{}];if(curFocus)adv[0]=Object.assign({},curFocus,o||{});return tr.applyConstraints({advanced:adv}).catch(function(){})}
 // تركيز تلقائي مستمر على أقرب شيء، فلا «يغوش» ثم يلتقط
 if(cp.focusMode&&cp.focusMode.indexOf('continuous')>=0)tr.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(function(){});
 // تقريب (زووم) للابتعاد قليلاً عن الباركود مع بقائه واضحاً
 if(cp.zoom){var z=$('zr');z.min=cp.zoom.min;z.max=cp.zoom.max;z.step=cp.zoom.step||0.1;z.value=Math.min(cp.zoom.max,Math.max(cp.zoom.min,1.5));z.style.display='block';
  ap({zoom:+z.value});z.oninput=function(){ap({zoom:+z.value})}}
 // اضغط على الصورة لإعادة التركيز فوراً
 /* تثبيت التركيز: بعد أول قراءة ناجحة (أو بالضغط على الصورة/الزر) يثبَّت التركيز على المسافة الحالية فلا يتحرك مع مرور المواد؛ زر 🔒 يعيده تلقائياً */
 var locked=false,fl=$('fl');fl.style.display='block';
 var fm=cp.focusMode||[],canManual=fm.indexOf('manual')>=0&&cp.focusDistance,canSingle=fm.indexOf('single-shot')>=0;
 if(!canManual&&!canSingle){fl.style.display='none'}
 function lockFocus(){var st=(tr.getSettings&&tr.getSettings())||{};
  if(canManual){var fd=st.focusDistance;if(fd==null||!isFinite(fd))fd=Math.min(cp.focusDistance.max,Math.max(cp.focusDistance.min,0.15));curFocus={focusMode:'manual',focusDistance:fd};ap({})}
  else if(canSingle){curFocus={focusMode:'single-shot'};ap({})}
  else return;
  locked=true;fl.textContent='🔒 التركيز مثبّت (اضغط للإلغاء)'}
 function unlockFocus(){curFocus=(fm.indexOf('continuous')>=0)?{focusMode:'continuous'}:null;if(curFocus)ap({});locked=false;fl.textContent='🔓 تثبيت التركيز'}
 unlockFocus();fl.onclick=function(){locked?unlockFocus():lockFocus()};
 window.__lockOnRead=function(){if(!locked)lockFocus()};
 v.onclick=function(){if(canSingle){curFocus={focusMode:'single-shot'};ap({}).then(function(){setTimeout(lockFocus,1100)})}};
 if(cp.torch){var tb=$('tb');tb.style.display='block';var on=false;tb.onclick=function(){on=!on;ap({torch:on});tb.textContent=on?'🔦 إطفاء الإضاءة':'🔦 إضاءة'}}
 var gun=localStorage.getItem('langun')==='1',holding=false,gm=$('gm'),gs=$('gs');
 function gmShow(){gm.textContent=gun?'🔫 وضع المسدس: مفعّل (المسح عند الضغط فقط)':'🔫 وضع المسدس: معطّل (مسح تلقائي)';gs.style.display=gun?'block':'none';if(!gun){holding=false}}
 gmShow();gm.onclick=function(){gun=!gun;try{localStorage.setItem('langun',gun?'1':'0')}catch(e){}holding=false;armed='';gmShow()};
 function hold(on){return function(e){if(e&&e.cancelable)e.preventDefault();holding=on;if(!on)armed='';gs.style.background=on?'#059669':''}}
 gs.onpointerdown=hold(true);gs.onpointerup=hold(false);gs.onpointercancel=hold(false);gs.onpointerleave=hold(false);gs.oncontextmenu=function(e){e.preventDefault()};
 var d=new BarcodeDetector();var armed='',seenAt=0;/* مثل قارئ الباركود: يقرأ الرمز مرة واحدة ولا يعيده مهما بقي أمام الكاميرا؛ يُعاد فقط بعد إبعاده عنها (غياب نحو ثانية) */
 (function loop(){if(gun&&!holding){setTimeout(loop,120);return}d.detect(v).then(function(r){var now=Date.now();if(gun&&r.length){/* وضع المسدس: الباركود الأقرب لمنتصف الصورة فقط، وما بعُد عن المنتصف يُهمل */var W=v.videoWidth||1,H=v.videoHeight||1,best=null,bd=1e9;r.forEach(function(x){var b=x.boundingBox;if(!b)return;var dx=b.x+b.width/2-W/2,dy=b.y+b.height/2-H/2,dd=Math.sqrt(dx*dx+dy*dy);if(dd<bd){bd=dd;best=x}});r=(best&&bd<=0.3*Math.min(W,H))?[best]:[]}if(r[0]){var c=(r[0].rawValue||'').trim();if(c){seenAt=now;if(c!==armed){armed=c;send(c);if(window.__lockOnRead)window.__lockOnRead()}}}else if(armed&&now-seenAt>900){armed=''}}).catch(function(){});setTimeout(loop,120)})()}
 catch(e){say('er','تعذّر فتح الكاميرا (يتطلب اتصالاً آمناً). استخدم تطبيق الأندرويد')}};
</script></body></html>`;


/** يرسل المحتوى مضغوطاً (brotli/gzip) مع ETag؛ النسخ المضغوطة تُحفظ في الذاكرة لتسريع الطلبات اللاحقة. */
const zcache = new Map(); // key -> { etag, raw, br, gz }
export function sendCached(req, res, key, rawBuf, headers) {
  let e = zcache.get(key);
  if (!e || e.raw !== rawBuf) {
    const etag = '"' + crypto.createHash('sha1').update(rawBuf).digest('base64url').slice(0, 20) + '"';
    const compressible = /^(text\/|application\/(json|javascript)|image\/svg)/.test(String(headers['Content-Type'] || ''));
    e = { etag, raw: rawBuf };
    if (compressible && rawBuf.length > 1024) {
      e.br = zlib.brotliCompressSync(rawBuf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
      e.gz = zlib.gzipSync(rawBuf, { level: 6 });
    }
    zcache.set(key, e);
  }
  const h = { ...headers, ETag: e.etag, Vary: 'Accept-Encoding' };
  if (req.headers['if-none-match'] === e.etag) { res.writeHead(304, h); res.end(); return; }
  const ae = String(req.headers['accept-encoding'] || '');
  let body = rawBuf;
  if (e.br && /\bbr\b/.test(ae)) { body = e.br; h['Content-Encoding'] = 'br'; }
  else if (e.gz && /\bgzip\b/.test(ae)) { body = e.gz; h['Content-Encoding'] = 'gzip'; }
  h['Content-Length'] = body.length;
  res.writeHead(200, h);
  res.end(req.method === 'HEAD' ? undefined : body);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webp': 'image/webp' };

/** يقدّم صفحة «فاحص أسعار الزبائن» من مجلد dist عبر الشبكة المحلية (بلا إنترنت). يرجع true إن عالج الطلب. */
export function createPriceHost({ distDir, isEnabled, getCatalog, getImagesDir }) {
  const rootDir = nodePath.resolve(distDir);
  const fileCache = new Map();
  return function handlePrice(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const raw = String(req.url || '').split('?')[0];
    let rel;
    // صور المواد من الكمبيوتر نفسه (لا سحابة): /img/<id>.jpg أو /img/<id>_t.jpg، فقط عند تفعيل القارئ المتقدم
    const im = /^\/img\/([A-Za-z0-9_\-]{1,80}(?:_t)?)\.jpg$/.exec(raw);
    if (im) {
      const cat0 = getCatalog ? getCatalog() : null;
      if (!isEnabled() || !cat0 || !cat0.plus || !getImagesDir) { res.writeHead(403); res.end(); return true; }
      try {
        const f = nodePath.join(getImagesDir(), im[1] + '.jpg');
        const data = fs.readFileSync(f);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=300', 'Content-Length': data.length });
        res.end(req.method === 'HEAD' ? undefined : data);
      } catch { res.writeHead(404); res.end(); }
      return true;
    }
    if (raw === '/price' || raw === '/price/') rel = fs.existsSync(nodePath.join(rootDir, 'price.html')) ? 'price.html' : 'index.html';
    else if (/^\/(assets\/|icon\.png$|logo\.png$|favicon)/.test(raw)) { try { rel = decodeURIComponent(raw).replace(/^\/+/, ''); } catch { return false; } }
    else return false;
    if (!isEnabled()) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('فاحص الأسعار غير مفعّل'); return true; }
    const full = nodePath.resolve(rootDir, rel);
    if (!full.startsWith(rootDir + nodePath.sep)) { res.writeHead(400); res.end(); return true; }
    const st = (() => { try { return fs.statSync(full); } catch { return null; } })();
    if (!st || !st.isFile()) { res.writeHead(404); res.end('not found'); return true; }
    const ck = 'f:' + full;
    let c = fileCache.get(ck);
    const isPage = rel === 'index.html' || rel === 'price.html';
    const cat = isPage && getCatalog ? getCatalog() : null;
    if (!c || c.mtime !== st.mtimeMs || (isPage && c.cat !== cat)) {
      let data = fs.readFileSync(full);
      if (isPage) {
        // الكتالوج يُضمَّن في الصفحة نفسها فيظهر السعر فوراً بلا طلب إضافي (نُهرّب < كي لا يُغلق وسم script)
        let pre = '';
        if (cat) {
          const slim = { storeName: cat.storeName, plus: !!cat.plus, products: (cat.products || []).map((p) => ({ code: p.code, name: p.name, retailPrice: p.retailPrice, ...(p.offers ? { offers: p.offers, offerTag: p.offerTag, offerPrice: p.offerPrice } : {}), ...(p.pid ? { pid: p.pid } : {}), ...(p.img ? { img: 1 } : {}) })) };
          pre = ';window.__LAN_DATA__=' + JSON.stringify(slim).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
        }
        const inject = "<head><script>window.__LAN_PRICE__=1;try{history.replaceState(null,'','/price')}catch(e){}" + pre + '</script>';
        data = Buffer.from(String(data).replace('<head>', () => inject)); // دالة: كي لا تُفسَّر رموز $ داخل أسماء المواد
      }
      c = { mtime: st.mtimeMs, data, cat };
      fileCache.set(ck, c);
    }
    const hashed = /^assets\/.+-[A-Za-z0-9_-]{6,}\.\w+$/.test(rel);
    sendCached(req, res, ck, c.data, {
      'Content-Type': MIME[nodePath.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': isPage ? 'no-cache' : hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=86400',
    });
    return true;
  };
}

// خادم DNS صغير: يجيب عن اسم المتجر بعنوان هذا الكمبيوتر، ويمرّر كل ما عداه إلى DNS الأصلي (فلا ينقطع إنترنت الهواتف).
import dgram from 'dgram';
import dns from 'dns';
import os from 'os';

function parseQuestion(msg) {
  if (msg.length < 17) return null;
  let i = 12; const labels = [];
  while (i < msg.length && msg[i] !== 0) { const l = msg[i]; if (l & 0xc0 || i + 1 + l > msg.length) return null; labels.push(msg.toString('ascii', i + 1, i + 1 + l)); i += l + 1; }
  if (i + 5 > msg.length) return null;
  return { name: labels.join('.').toLowerCase(), type: msg.readUInt16BE(i + 1), end: i + 5, qd: msg.readUInt16BE(4) };
}

export function buildAnswer(msg, q, ip) {
  const head = Buffer.alloc(12);
  msg.copy(head, 0, 0, 2);
  head.writeUInt16BE(0x8580, 2);                // QR | AA | RD | RA
  head.writeUInt16BE(1, 4);
  head.writeUInt16BE(q.type === 1 && ip ? 1 : 0, 6);
  const question = msg.subarray(12, q.end);
  if (!(q.type === 1 && ip)) return Buffer.concat([head, question]);
  const a = Buffer.alloc(16);
  a.writeUInt16BE(0xc00c, 0); a.writeUInt16BE(1, 2); a.writeUInt16BE(1, 4); a.writeUInt32BE(60, 6); a.writeUInt16BE(4, 10);
  Buffer.from(ip.split('.').map(Number)).copy(a, 12);
  return Buffer.concat([head, question, a]);
}

/**
 * @param {{ getName:()=>string, getIps:()=>string[], port?:number, upstreams?:string[] }} o
 */
export function createDnsServer(o) {
  const socks = [];
  const status = { listening: false, error: '', bound: [] };
  let retry = null;
  let stopped = false;
  const ownIps = () => new Set([...Object.values(os.networkInterfaces()).flat().filter(Boolean).map((i) => i.address), '127.0.0.1']);

  const upstreams = () => {
    if (o.upstreams) return o.upstreams;
    const own = ownIps();
    const sys = (() => { try { return dns.getServers(); } catch { return []; } })().filter((s) => /^\d+\.\d+\.\d+\.\d+$/.test(s) && !own.has(s));
    return [...sys, '1.1.1.1', '8.8.8.8'].filter((v, i, a) => a.indexOf(v) === i);
  };

  const pickIp = (remote) => {
    const ips = o.getIps();
    const r = String(remote).split('.');
    return ips.find((x) => x.split('.').slice(0, 3).join('.') === r.slice(0, 3).join('.')) || ips[0] || null;
  };

  // حماية من الإغراق: سقف للتحويلات المتزامنة، وسقف للاستعلامات في الثانية لكل جهاز
  const MAX_ACTIVE = 64; const PER_SEC = 50;
  let active = 0; const rate = new Map();
  const allowed = (addr) => {
    const sec = Math.floor(Date.now() / 1000);
    if (rate.size > 2000) rate.clear();
    let e = rate.get(addr);
    if (!e || e.t !== sec) { e = { t: sec, n: 0 }; rate.set(addr, e); }
    return ++e.n <= PER_SEC;
  };

  const forward = (sock, msg, rinfo) => {
    if (active >= MAX_ACTIVE || !allowed(rinfo.address)) return;
    active++; let released = false;
    const release = () => { if (!released) { released = true; active--; } };
    const ups = upstreams();
    let k = 0;
    const tryNext = () => {
      if (k >= ups.length) { release(); return; }
      const u = ups[k++];
      const s = dgram.createSocket('udp4');
      const t = setTimeout(() => { try { s.close(); } catch { /* */ } tryNext(); }, 1500);
      s.on('message', (resp) => { clearTimeout(t); release(); try { sock.send(resp, rinfo.port, rinfo.address); } catch { /* */ } try { s.close(); } catch { /* */ } });
      s.on('error', () => { clearTimeout(t); try { s.close(); } catch { /* */ } tryNext(); });
      s.send(msg, 53, u, (e) => { if (e) { clearTimeout(t); try { s.close(); } catch { /* */ } tryNext(); } });
    };
    tryNext();
  };

  const onMessage = (sock) => (msg, rinfo) => {
    try {
      const q = parseQuestion(msg);
      const mine = (o.getName() || '').toLowerCase();
      if (q && q.qd === 1 && mine && q.name === mine) {
        sock.send(buildAnswer(msg, q, pickIp(rinfo.address)), rinfo.port, rinfo.address);
        return;
      }
      forward(sock, msg, rinfo);
    } catch { /* ignore */ }
  };

  // نرتبط بعناوين الشبكة الحقيقية فقط (لا 0.0.0.0): كروت WSL/Hyper-V/ICS تحجز المنفذ 53 على عناوينها هي
  const bindAll = () => new Promise((resolve) => {
    const targets = o.bindHosts ? o.bindHosts() : (o.getIps().length ? o.getIps() : ['0.0.0.0']);
    const port = o.port ?? 53;
    let pending = targets.length; let lastErr = '';
    if (!pending) { status.error = 'NO_NETWORK'; resolve(false); return; }
    for (const host of targets) {
      if (status.bound.includes(host)) { if (--pending === 0) resolve(status.listening); continue; }
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: false });
      sock.once('error', (e) => { lastErr = e && e.code ? String(e.code) : String(e); try { sock.close(); } catch { /* */ } if (--pending === 0) { status.listening = status.bound.length > 0; status.error = status.listening ? '' : lastErr; resolve(status.listening); } });
      sock.on('message', onMessage(sock));
      sock.bind(port, host, () => {
        sock.removeAllListeners('error');
        sock.on('error', () => { /* تجاهل أخطاء لاحقة */ });
        socks.push(sock); status.bound.push(host); status.listening = true; status.error = '';
        if (--pending === 0) resolve(true);
      });
    }
  });

  return {
    status: () => ({ listening: status.listening, error: status.error, bound: [...status.bound] }),
    async start() {
      const ok = await bindAll();
      // إن فشل (شبكة غير جاهزة/منفذ مشغول) نعيد المحاولة كل 30 ثانية بعناوين الشبكة الحالية
      retry = setInterval(() => { if (!stopped && !status.listening) bindAll(); }, 30000);
      return ok;
    },
    stop() { stopped = true; if (retry) clearInterval(retry); status.listening = false; for (const s of socks) { try { s.close(); } catch { /* */ } } socks.length = 0; status.bound = []; },
  };
}

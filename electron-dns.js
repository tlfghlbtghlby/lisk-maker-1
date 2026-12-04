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
  const sock = dgram.createSocket('udp4');
  const status = { listening: false, error: '' };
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

  const forward = (msg, rinfo) => {
    const ups = upstreams();
    let k = 0;
    const tryNext = () => {
      if (k >= ups.length) return;
      const u = ups[k++];
      const s = dgram.createSocket('udp4');
      const t = setTimeout(() => { try { s.close(); } catch { /* */ } tryNext(); }, 1500);
      s.on('message', (resp) => { clearTimeout(t); try { sock.send(resp, rinfo.port, rinfo.address); } catch { /* */ } try { s.close(); } catch { /* */ } });
      s.on('error', () => { clearTimeout(t); try { s.close(); } catch { /* */ } tryNext(); });
      s.send(msg, 53, u, (e) => { if (e) { clearTimeout(t); try { s.close(); } catch { /* */ } tryNext(); } });
    };
    tryNext();
  };

  sock.on('message', (msg, rinfo) => {
    try {
      const q = parseQuestion(msg);
      const mine = (o.getName() || '').toLowerCase();
      if (q && q.qd === 1 && mine && q.name === mine) {
        sock.send(buildAnswer(msg, q, pickIp(rinfo.address)), rinfo.port, rinfo.address);
        return;
      }
      forward(msg, rinfo);
    } catch { /* ignore */ }
  });
  sock.on('error', (e) => { status.listening = false; status.error = e && e.code ? String(e.code) : String(e); try { sock.close(); } catch { /* */ } });

  return {
    status: () => ({ ...status }),
    start() {
      return new Promise((res) => {
        sock.once('error', () => res(false));
        try { sock.bind(o.port ?? 53, '0.0.0.0', () => { status.listening = true; status.error = ''; res(true); }); } catch (e) { status.error = String(e); res(false); }
      });
    },
    stop() { status.listening = false; try { sock.close(); } catch { /* */ } },
  };
}

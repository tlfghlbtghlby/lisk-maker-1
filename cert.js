// شهادة HTTPS ذاتية التوقيع تُولَّد محلياً (بدون OpenSSL ولا إنترنت) لتمكين كاميرا الهاتف على الشبكة المحلية.
import crypto from 'crypto';
import fs from 'fs';

export const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
export const tlv = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(body.length), body]); };
export const seq = (...p) => tlv(0x30, ...p);
export const set = (...p) => tlv(0x31, ...p);
export const oid = (s) => {
  const a = s.split('.').map(Number);
  const out = [a[0] * 40 + a[1]];
  for (const n of a.slice(2)) { const b = [n & 127]; let v = n >> 7; while (v) { b.unshift((v & 127) | 128); v >>= 7; } out.push(...b); }
  return tlv(0x06, Buffer.from(out));
};
export const int = (buf) => { let b = Buffer.from(buf); while (b.length > 1 && b[0] === 0 && !(b[1] & 128)) b = b.subarray(1); if (b[0] & 128) b = Buffer.concat([Buffer.from([0]), b]); return tlv(0x02, b); };
const utc = (d) => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
export const ecdsaSha256 = seq(oid('1.2.840.10045.4.3.2'));

function buildCert(ips, days) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const name = seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from('Staff Attendance Share')))));
  const now = new Date(Date.now() - 3600_000);
  const end = new Date(Date.now() + days * 86400_000);
  const san = [tlv(0x82, Buffer.from('localhost'))];
  for (const ip of ips) { const p = ip.split('.').map(Number); if (p.length === 4 && p.every((x) => x >= 0 && x < 256)) san.push(tlv(0x87, Buffer.from(p))); }
  const ext = tlv(0xa3, seq(
    seq(oid('2.5.29.19'), tlv(0x04, seq())),                       // basicConstraints (not CA)
    seq(oid('2.5.29.17'), tlv(0x04, seq(...san))),                 // SAN
  ));
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))),
    int(crypto.randomBytes(16)),
    ecdsaSha256, name,
    seq(utc(now), utc(end)),
    name,
    Buffer.from(publicKey.export({ type: 'spki', format: 'der' })),
    ext,
  );
  const sig = crypto.sign('sha256', tbs, { key: privateKey, dsaEncoding: 'der' });
  const der = seq(tbs, ecdsaSha256, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
  const pem = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { cert: pem, key: privateKey.export({ type: 'pkcs8', format: 'pem' }), ips: ips.slice().sort(), exp: end.getTime() };
}

/** يعيد شهادة محفوظة إن كانت صالحة ولنفس العناوين، وإلا يولّد واحدة جديدة. */
export function loadOrCreateCert(filePath, ips, days = 365) {
  try {
    const c = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (c.cert && c.key && c.exp > Date.now() + 30 * 86400_000 && JSON.stringify(c.ips) === JSON.stringify(ips.slice().sort())) return c;
  } catch { /* توليد جديد */ }
  const c = buildCert(ips, days);
  try { fs.writeFileSync(filePath, JSON.stringify(c), 'utf-8'); } catch { /* ignore */ }
  return c;
}

/** طلب شهادة PKCS#10 (CSR) لاسم نطاق واحد بمفتاح P-256 جديد. */
export function buildCsr(domain) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const name = seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(domain)))));
  const san = seq(tlv(0x82, Buffer.from(domain)));
  const extReq = seq(oid('1.2.840.113549.1.9.14'), set(seq(seq(oid('2.5.29.17'), tlv(0x04, san)))));
  const info = seq(int(Buffer.from([0])), name, Buffer.from(publicKey.export({ type: 'spki', format: 'der' })), tlv(0xa0, extReq));
  const sig = crypto.sign('sha256', info, { key: privateKey, dsaEncoding: 'der' });
  const der = seq(info, ecdsaSha256, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
  return { csrDer: der, keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

// عميل ACME (RFC 8555) مبسّط بلا مكتبات: إصدار شهادة Let's Encrypt لاسم نطاق واحد عبر تحدّي DNS-01.
import crypto from 'crypto';
import dns from 'dns';
import { buildCsr } from './electron-cert.js';

export const LE_PROD = 'https://acme-v02.api.letsencrypt.org/directory';
export const LE_STAGING = 'https://acme-staging-v02.api.letsencrypt.org/directory';

const b64u = (b) => Buffer.from(b).toString('base64url');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class AcmeError extends Error {}

/**
 * @param {object} o
 * @param {string} o.domain  الاسم الكامل (myshop.duckdns.org)
 * @param {(value:string)=>Promise<void>} o.setTxt  يضع قيمة TXT للتحدّي
 * @param {()=>Promise<void>} [o.clearTxt]
 * @param {string} [o.directory]
 * @param {string} [o.accountKeyPem]  مفتاح الحساب المحفوظ (يُنشأ إن لم يوجد)
 * @param {(msg:string)=>void} [o.log]
 * @param {number} [o.dnsWaitMs]  أقصى انتظار لظهور TXT
 * @param {(name:string)=>Promise<string[]>} [o.resolveTxt]  للاختبار
 */
export async function issueCertificate(o) {
  const log = o.log || (() => {});
  const fetchFn = o.fetchFn || fetch;
  const directoryUrl = o.directory || LE_PROD;
  let acctPriv, acctPem = o.accountKeyPem;
  if (acctPem) acctPriv = crypto.createPrivateKey(acctPem);
  else {
    const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    acctPriv = kp.privateKey;
    acctPem = acctPriv.export({ type: 'pkcs8', format: 'pem' });
  }
  const jwk = (() => { const j = crypto.createPublicKey(acctPriv).export({ format: 'jwk' }); return { crv: j.crv, kty: j.kty, x: j.x, y: j.y }; })();
  const thumb = b64u(crypto.createHash('sha256').update(JSON.stringify(jwk)).digest());

  const dir = await (await fetchFn(directoryUrl)).json();
  let nonce = null;
  let kid = null;

  const getNonce = async () => {
    if (nonce) { const n = nonce; nonce = null; return n; }
    const r = await fetchFn(dir.newNonce, { method: 'HEAD' });
    return r.headers.get('replay-nonce');
  };

  async function post(url, payload, { useJwk = false, raw = false } = {}, attempt = 0) {
    const protectedH = { alg: 'ES256', nonce: await getNonce(), url, ...(useJwk ? { jwk } : { kid }) };
    const p64 = b64u(JSON.stringify(protectedH));
    const d64 = payload === '' ? '' : b64u(JSON.stringify(payload));
    const sig = crypto.sign('sha256', Buffer.from(`${p64}.${d64}`), { key: acctPriv, dsaEncoding: 'ieee-p1363' });
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/jose+json' },
      body: JSON.stringify({ protected: p64, payload: d64, signature: b64u(sig) }),
    });
    nonce = res.headers.get('replay-nonce');
    if (!res.ok) {
      let j = {};
      try { j = await res.json(); } catch { /* ignore */ }
      if (j.type === 'urn:ietf:params:acme:error:badNonce' && attempt < 3) return post(url, payload, { useJwk, raw }, attempt + 1);
      throw new AcmeError(`ACME ${res.status}: ${j.detail || j.type || 'error'}`);
    }
    if (raw) return { res, text: await res.text() };
    const text = await res.text();
    return { res, json: text ? JSON.parse(text) : {} };
  }

  log('إنشاء حساب ACME…');
  const acct = await post(dir.newAccount, { termsOfServiceAgreed: true }, { useJwk: true });
  kid = acct.res.headers.get('location');

  log('إنشاء الطلب…');
  const order = await post(dir.newOrder, { identifiers: [{ type: 'dns', value: o.domain }] });
  const orderUrl = order.res.headers.get('location');
  const authz = await post(order.json.authorizations[0], '');
  const ch = (authz.json.challenges || []).find((c) => c.type === 'dns-01');
  if (!ch) throw new AcmeError('لا يوجد تحدّي dns-01');

  const keyAuth = `${ch.token}.${thumb}`;
  const txt = b64u(crypto.createHash('sha256').update(keyAuth).digest());
  log('وضع سجل التحقق في DuckDNS…');
  await o.setTxt(txt);

  // انتظار ظهور TXT (أو مهلة) قبل طلب التحقق
  const resolveTxt = o.resolveTxt || ((n) => new Promise((res, rej) => { const r = new dns.Resolver(); r.setServers(['1.1.1.1', '8.8.8.8']); r.resolveTxt(n, (e, a) => (e ? rej(e) : res(a.map((x) => x.join(''))))); }));
  const until = Date.now() + (o.dnsWaitMs ?? 90000);
  while (Date.now() < until) {
    let seen = false;
    for (const n of [`_acme-challenge.${o.domain}`, o.domain]) { try { if ((await resolveTxt(n)).includes(txt)) { seen = true; break; } } catch { /* لم يظهر بعد */ } }
    if (seen) break;
    await sleep(o.pollMs ?? 4000);
  }

  log('طلب التحقق…');
  await post(ch.url, {});
  for (let i = 0; i < 30; i++) {
    await sleep(o.pollMs ?? 2000);
    const a = (await post(order.json.authorizations[0], '')).json;
    if (a.status === 'valid') break;
    if (a.status === 'invalid') {
      const err = (a.challenges || []).find((c) => c.error)?.error?.detail;
      throw new AcmeError('فشل التحقق من الاسم: ' + (err || 'invalid'));
    }
    if (i === 29) throw new AcmeError('انتهت مهلة التحقق');
  }
  try { await o.clearTxt?.(); } catch { /* ignore */ }

  log('إصدار الشهادة…');
  const { csrDer, keyPem } = buildCsr(o.domain);
  await post(order.json.finalize, { csr: b64u(csrDer) });
  let cur = null;
  for (let i = 0; i < 30; i++) {
    cur = (await post(orderUrl, '')).json;
    if (cur.status === 'valid') break;
    if (cur.status === 'invalid') throw new AcmeError('رُفض الطلب');
    await sleep(o.pollMs ?? 2000);
  }
  if (!cur || cur.status !== 'valid') throw new AcmeError('لم تصدر الشهادة');
  const { text } = await post(cur.certificate, '', { raw: true });
  const exp = new crypto.X509Certificate(text).validToDate.getTime();
  return { cert: text, key: keyPem, exp, accountKeyPem: acctPem };
}

// إدارة اسم المتجر المجاني (DuckDNS) + شهادة Let's Encrypt الموثوقة + DNS المحلي + التجديد التلقائي.
import fs from 'fs';
import crypto from 'crypto';
import { issueCertificate, LE_PROD } from './electron-acme.js';
import { createDnsServer } from './electron-dns.js';

const DAY = 86400000;
const RENEW_BEFORE = 30 * DAY;

export function normalizeDomain(input) {
  const label = String(input || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split('.')[0];
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(label) ? label : '';
}

export function createDomainManager({ filePath, getLanIps, onCertChanged, log = () => {}, directory = LE_PROD, dnsPort = 53, fetchFn = fetch, acmeOpts = {} }) {
  let cfg = { sub: '', token: '', enabled: false, dnsEnabled: false, cert: '', key: '', exp: 0, certDomain: '', accountKey: '', lastError: '', lastOk: 0, shared: false };
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(filePath, 'utf-8')) }; } catch { /* أول تشغيل */ }
  const save = () => { try { fs.writeFileSync(filePath, JSON.stringify(cfg), 'utf-8'); } catch { /* ignore */ } };

  let busy = false;
  let progress = '';
  let dnsSrv = null;
  let timer = null;
  const fqdn = () => (cfg.sub ? `${cfg.sub}.duckdns.org` : '');

  const duck = async (params) => {
    const qs = new URLSearchParams({ domains: cfg.sub, token: cfg.token, verbose: 'true', ...params });
    const r = await fetchFn(`https://www.duckdns.org/update?${qs}`);
    const t = (await r.text()).trim();
    if (!t.startsWith('OK')) throw new Error('DuckDNS رفض الطلب (تحقق من الاسم والتوكن)');
    return t;
  };

  const certValid = () => !!(cfg.cert && cfg.key && cfg.certDomain === fqdn() && cfg.exp > Date.now() + 60_000);

  function syncDns() {
    const want = cfg.enabled && cfg.dnsEnabled && cfg.sub;
    if (want && !dnsSrv) {
      dnsSrv = createDnsServer({ getName: fqdn, getIps: getLanIps, port: dnsPort });
      dnsSrv.start().then((ok) => { if (!ok) log('DNS: تعذّر تشغيل الخادم ' + dnsSrv.status().error); });
    } else if (!want && dnsSrv) { dnsSrv.stop(); dnsSrv = null; }
  }

  async function issue() {
    if (busy) return { ok: false, error: 'جاري التنفيذ' };
    if (!cfg.sub || !cfg.token) return { ok: false, error: 'أدخل اسم النطاق والتوكن' };
    busy = true; progress = 'بدء…';
    try {
      const domain = fqdn();
      try { const ip = getLanIps()[0]; if (ip) await duck({ ip }); } catch { /* سجل A اختياري */ }
      const out = await issueCertificate({
        domain, directory, accountKeyPem: cfg.accountKey || undefined, fetchFn,
        setTxt: async (v) => { await duck({ txt: v }); },
        clearTxt: async () => { await duck({ txt: '', clear: 'true' }); },
        log: (m) => { progress = m; log(m); },
        ...acmeOpts,
      });
      cfg = { ...cfg, cert: out.cert, key: out.key, exp: out.exp, certDomain: domain, accountKey: out.accountKeyPem, lastError: '', lastOk: Date.now() };
      save();
      onCertChanged && onCertChanged();
      return { ok: true };
    } catch (e) {
      cfg.lastError = e && e.message ? String(e.message) : String(e);
      save();
      return { ok: false, error: cfg.lastError };
    } finally { busy = false; progress = ''; }
  }

  async function tick() {
    if (cfg.shared || !cfg.enabled || !cfg.sub || !cfg.token || busy) return;
    const need = !certValid() || cfg.exp - Date.now() < RENEW_BEFORE;
    if (!need) return;
    if (cfg.lastError && Date.now() - (cfg.lastTry || 0) < 6 * 3600_000) return; // لا نكرر المحاولة الفاشلة بسرعة (حدود Let's Encrypt)
    cfg.lastTry = Date.now(); save();
    await issue();
  }

  return {
    start() { syncDns(); setTimeout(tick, 20_000); timer = setInterval(tick, 3 * 3600_000); },
    stop() { if (timer) clearInterval(timer); if (dnsSrv) dnsSrv.stop(); },
    tlsOptions: () => (certValid() ? { key: cfg.key, cert: cfg.cert } : null),
    host: () => (certValid() ? fqdn() : ''),
    state: () => ({
      domain: fqdn(), shared: !!cfg.shared, enabled: cfg.enabled, dnsEnabled: cfg.dnsEnabled, hasToken: !!cfg.token,
      certOk: certValid(), exp: cfg.exp, lastError: cfg.lastError, lastOk: cfg.lastOk, busy, progress,
      dns: dnsSrv ? dnsSrv.status() : { listening: false, error: '' },
    }),
    /** تثبيت الشهادة المشتركة المنزّلة من الخادم بعد التحقق منها محلياً. */
    installShared({ domain, cert, key }) {
      try {
        const d = String(domain || '').toLowerCase();
        if (!/^[a-z0-9][a-z0-9-]{0,62}\.duckdns\.org$/.test(d)) return { ok: false, error: 'اسم غير مقبول' };
        const x = new crypto.X509Certificate(String(cert));
        if (!x.checkPrivateKey(crypto.createPrivateKey(String(key)))) return { ok: false, error: 'المفتاح لا يطابق الشهادة' };
        if (!(x.subjectAltName || '').includes(`DNS:${d}`)) return { ok: false, error: 'الشهادة لا تغطي الاسم' };
        const exp = new Date(x.validTo).getTime();
        if (!(exp > Date.now() + DAY)) return { ok: false, error: 'الشهادة منتهية' };
        const changed = cfg.cert !== String(cert);
        cfg = { ...cfg, shared: true, enabled: true, sub: d.split('.')[0], cert: String(cert), key: String(key), exp, certDomain: d, lastError: '', lastOk: Date.now() };
        save(); syncDns();
        if (changed) onCertChanged && onCertChanged();
        return { ok: true, exp };
      } catch (e) { return { ok: false, error: e && e.message ? String(e.message) : 'شهادة غير صالحة' }; }
    },
    useOwn() { cfg.shared = false; cfg.cert = ''; cfg.key = ''; cfg.exp = 0; cfg.certDomain = ''; save(); onCertChanged && onCertChanged(); },
    set({ domain, token, enabled, dnsEnabled }) {
      if (typeof domain === 'string') { const s = normalizeDomain(domain); if (s !== cfg.sub) { cfg.sub = s; cfg.lastError = ''; } }
      if (typeof token === 'string' && token.trim()) cfg.token = token.trim();
      if (typeof enabled === 'boolean') cfg.enabled = enabled;
      if (typeof dnsEnabled === 'boolean') cfg.dnsEnabled = dnsEnabled;
      save(); syncDns();
      if (cfg.enabled) setTimeout(tick, 1000);
    },
    issue,
  };
}

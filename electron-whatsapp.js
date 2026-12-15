// ربط واتساب داخل البرنامج: رقم واحد لكل جهاز، الجلسة تُحفظ في مجلد بيانات التطبيق فقط ولا تُرفع لأي مكان.
import path from 'path';
import fs from 'fs';
import QRCode from 'qrcode';

const noop = () => {};
const silentLogger = { level: 'silent', trace: noop, debug: noop, info: noop, warn: noop, error: noop, fatal: noop, child() { return silentLogger; } };

export function createWhatsAppService({ dir }) {
  let lib = null;
  let sock = null;
  let state = { status: 'off', qr: null, phone: null, error: null }; // off | starting | qr | connected
  let wantRun = false;
  let retry = 0;
  const listeners = new Set();

  const emit = () => { const s = getStatus(); listeners.forEach((f) => { try { f(s); } catch (e) { /* تجاهل */ } }); };
  const set = (patch) => { state = { ...state, ...patch }; emit(); };
  const getStatus = () => ({ status: state.status, qr: state.qr, phone: state.phone, error: state.error });
  const hasSession = () => { try { return fs.existsSync(path.join(dir, 'creds.json')); } catch (e) { return false; } };

  async function start() {
    wantRun = true;
    if (sock) return;
    set({ status: 'starting', qr: null, error: null });
    try {
      if (!lib) lib = await import('@whiskeysockets/baileys');
      const makeWASocket = lib.makeWASocket || lib.default;
      fs.mkdirSync(dir, { recursive: true });
      const { state: auth, saveCreds } = await lib.useMultiFileAuthState(dir);
      const s = makeWASocket({ auth, logger: silentLogger, printQRInTerminal: false, browser: lib.Browsers.windows('Desktop'), syncFullHistory: false, markOnlineOnConnect: false });
      sock = s;
      s.ev.on('creds.update', saveCreds);
      s.ev.on('connection.update', async (u) => {
        if (sock !== s) return;
        if (u.qr) {
          try { set({ status: 'qr', qr: await QRCode.toDataURL(u.qr, { margin: 1, width: 280 }) }); } catch (e) { /* تجاهل */ }
        }
        if (u.connection === 'open') {
          retry = 0;
          const id = (s.user && s.user.id) || '';
          set({ status: 'connected', qr: null, error: null, phone: id.split(':')[0].split('@')[0] || null });
        }
        if (u.connection === 'close') {
          const code = u.lastDisconnect && u.lastDisconnect.error && u.lastDisconnect.error.output && u.lastDisconnect.error.output.statusCode;
          sock = null;
          if (code === lib.DisconnectReason.loggedOut) {
            clearSession();
            set({ status: 'off', qr: null, phone: null, error: 'تم فصل الرقم من الهاتف' });
          } else if (wantRun && retry < 8) {
            retry++;
            set({ status: 'starting', qr: null });
            setTimeout(() => { if (wantRun && !sock) start(); }, Math.min(30000, 2000 * retry));
          } else {
            set({ status: 'off', qr: null, error: 'انقطع الاتصال' });
          }
        }
      });
    } catch (e) {
      sock = null;
      set({ status: 'off', error: 'تعذّر تشغيل الربط' });
    }
  }

  function clearSession() { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* تجاهل */ } }

  async function unlink() {
    wantRun = false;
    const s = sock; sock = null;
    try { if (s) await s.logout(); } catch (e) { /* قد يكون مفصولاً أصلاً */ }
    try { if (s) s.end(undefined); } catch (e) { /* تجاهل */ }
    clearSession();
    set({ status: 'off', qr: null, phone: null, error: null });
  }

  const toJid = (phone) => String(phone || '').replace(/[^0-9]/g, '') + '@s.whatsapp.net';

  // يرسل نصاً، ومعه ملف PDF إن وُجد. يرجع { success, error }
  async function send({ phone, text, base64, fileName }) {
    if (!sock || state.status !== 'connected') return { success: false, error: 'not-connected' };
    const num = String(phone || '').replace(/[^0-9]/g, '');
    if (num.length < 8) return { success: false, error: 'bad-number' };
    try {
      const jid = toJid(num);
      const found = await sock.onWhatsApp(jid);
      if (!found || !found[0] || !found[0].exists) return { success: false, error: 'no-whatsapp' };
      const to = found[0].jid || jid;
      if (base64) {
        const name = String(fileName || 'invoice.pdf').replace(/[\\/:*?"<>|]/g, '_');
        await sock.sendMessage(to, { document: Buffer.from(base64, 'base64'), mimetype: 'application/pdf', fileName: name.toLowerCase().endsWith('.pdf') ? name : name + '.pdf', caption: text || undefined });
      } else {
        await sock.sendMessage(to, { text: String(text || '') });
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: 'send-failed' };
    }
  }

  return { start, unlink, send, getStatus, hasSession, onChange: (f) => { listeners.add(f); return () => listeners.delete(f); } };
}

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
  let timer = null;
  const logFile = path.join(path.dirname(dir), 'wa-log.txt');
  const log = (m) => { try { fs.appendFileSync(logFile, new Date().toISOString() + ' ' + m + '\n'); } catch (e) { /* تجاهل */ } };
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
          } else if (code === lib.DisconnectReason.connectionReplaced) {
            wantRun = false;
            log('close code=' + code + ' (replaced)');
            set({ status: 'off', qr: null, error: 'فُتح هذا الرقم في مكان آخر. اضغط «ربط رقم واتساب» لإعادته هنا. (رمز ' + code + ')' });
          } else if (wantRun) {
            log('close code=' + code + ' retry=' + (retry + 1));
            set({ status: 'starting', qr: null, error: 'جارٍ إعادة الاتصال... (رمز ' + (code || '؟') + ')' });
            schedule();
          } else {
            set({ status: 'off', qr: null, error: 'انقطع الاتصال (رمز ' + (code || '؟') + ')' });
          }
        }
      });
    } catch (e) {
      sock = null;
      log('start failed: ' + (e && e.message));
      if (wantRun) { set({ status: 'starting', error: 'جارٍ إعادة الاتصال... (' + String((e && e.message) || 'خطأ').slice(0, 60) + ')' }); schedule(); }
      else set({ status: 'off', error: 'تعذّر تشغيل الربط: ' + String((e && e.message) || 'خطأ').slice(0, 60) });
    }
  }

  // إعادة محاولة بلا حد: الفاصل يتزايد حتى 30 ثانية ثم يثبت
  function schedule() {
    if (timer) clearTimeout(timer);
    retry++;
    timer = setTimeout(() => { timer = null; if (wantRun && !sock) start(); }, Math.min(30000, 2000 * retry));
  }
  // يُستدعى عند رجوع الجهاز من النوم أو الشبكة: يعيد الاتصال فوراً إن كانت الجلسة محفوظة
  function nudge() {
    if (!wantRun || sock || !hasSession()) return;
    if (timer) { clearTimeout(timer); timer = null; }
    retry = 0;
    start();
  }
  const watchdog = setInterval(nudge, 60000);
  if (watchdog.unref) watchdog.unref();

  function clearSession() { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* تجاهل */ } }

  async function unlink() {
    wantRun = false;
    if (timer) { clearTimeout(timer); timer = null; }
    const s = sock; sock = null;
    try { if (s) await s.logout(); } catch (e) { /* قد يكون مفصولاً أصلاً */ }
    try { if (s) s.end(undefined); } catch (e) { /* تجاهل */ }
    clearSession();
    set({ status: 'off', qr: null, phone: null, error: null });
  }

  const toJid = (phone) => String(phone || '').replace(/[^0-9]/g, '') + '@s.whatsapp.net';

  // يرسل نصاً، ومعه ملف PDF إن وُجد. يرجع { success, error }
  async function send({ phone, text, base64, fileName }) {
    if ((!sock || state.status !== 'connected') && hasSession()) {
      nudge();
      for (let i = 0; i < 16 && state.status !== 'connected'; i++) await new Promise((r) => setTimeout(r, 500));
    }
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

  return { start, unlink, nudge, send, getStatus, hasSession, onChange: (f) => { listeners.add(f); return () => listeners.delete(f); } };
}

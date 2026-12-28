import { app, BrowserWindow, ipcMain, shell, dialog, screen, powerMonitor } from 'electron';
import { createBackgroundScanner, createScanOverlay } from './electron-scanner.js';
import { createLanScanner, createPriceHost, sendCached } from './electron-lan.js';
import { loadOrCreateCert } from './electron-cert.js';
import https from 'https';
import { createDomainManager } from './electron-domain.js';
import { createWhatsAppService } from './electron-whatsapp.js';
import { createAttendanceReceiver } from './electron-attendance-recv.js';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import os from 'os';
import fs from 'fs';
import { exec } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let localCatalogData = { storeName: 'المتجر', products: [] };
const LOCAL_PORT = 3456;
const allWindows = new Set();

// خريطة أسماء ومسارات كافة التبويبات المتاحة في التطبيق
const TAB_TITLES_MAP = {
  pos: 'نقطة البيع وقائمة جديدة',
  inventory: 'المواد والمخزون',
  invoices: 'سجل القوائم والفواتير',
  shifts: 'الشفتات',
  customers: 'البيع الآجل وحسابات الديون',
  debts: 'حسابات الديون',
  reports: 'الأرباح والتقارير المالية',
  settings: 'الإعدادات والنسخ الاحتياطي',
  'sales-reps': 'مندوبو المبيعات',
  quick_add: 'الإضافة السريعة',
  offers: 'العروض والخصومات'
};

// أيقونة النوافذ (تُنسخ من public إلى dist عند البناء)
const APP_ICON = path.join(__dirname, 'dist', 'icon.png');
const windowIcon = () => (fs.existsSync(APP_ICON) ? APP_ICON : undefined);

let catalogCachePath = '';
function initCachePath() {
  try {
    catalogCachePath = path.join(app.getPath('userData'), 'offline-catalog-cache.json');
    if (fs.existsSync(catalogCachePath)) {
      const saved = fs.readFileSync(catalogCachePath, 'utf-8');
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.products)) {
        localCatalogData = parsed;
      }
    }
  } catch (e) {
    console.warn('Could not initialize local cache:', e);
  }
}

function getLocalHotspotIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '192.168.137.1';
}

function parseOpenRoute(argvList = process.argv) {
  const list = Array.isArray(argvList) ? argvList : [];
  for (let i = 0; i < list.length; i++) {
    const arg = list[i];
    if (typeof arg !== 'string') continue;
    // يدعم --open-route=pos و --open-route="pos" و --open-route pos
    if (arg.startsWith('--open-route=')) {
      return arg.slice('--open-route='.length).replace(/^["']|["']$/g, '').trim();
    }
    if (arg === '--open-route' && typeof list[i + 1] === 'string') {
      return list[i + 1].replace(/^["']|["']$/g, '').trim();
    }
  }
  return '';
}

// 1. إنشاء نافذة منفصلة مستقلة (تعمل عند الكليك أيمن أو فتح اختصار مخصص)
function createSectionWindow(route = 'pos', title = '', modern) {
  const cleanRoute = (route || 'pos').replace(/^[#?]/, '').trim();

  const titlesMap = {
    pos: 'نقطة البيع',
    inventory: 'المواد والمخزون',
    invoices: 'سجل القوائم والفواتير',
    shifts: 'الشفتات',
    customers: 'حسابات الزبائن',
    debts: 'البيع الآجل والديون',
    reports: 'التقارير المالية',
    settings: 'الإعدادات العامة',
    'sales-reps': 'المندوبين',
    'offers': 'العروض',
    quick_add: 'إضافة مواد سريعة'
  };

  const windowTitle = title || titlesMap[cleanRoute] || 'نافذة مخصصة';

  const win = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 850,
    minHeight: 550,
    title: `المفكر المحاسبي - ${windowTitle}`,
    icon: windowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'electron-preload.cjs'),
    },
  });

  win.openRoute = cleanRoute;
  win.isStandalone = true;
  allWindows.add(win);

  win.on('closed', () => {
    allWindows.delete(win);
  });

  const indexPath = path.join(__dirname, 'dist/index.html');
  const targetHash = `${cleanRoute}?standalone=true`;
  // الوضع العصري يُمرَّر صراحةً من النافذة الأم حتى لا تفتح النافذة المستقلة بالكلاسيك
  const mq = modern === true ? { modern: '1' } : modern === false ? { modern: '0' } : {};

  if (app.isPackaged) {
    win.loadFile(indexPath, { hash: targetHash, query: { standalone: 'true', 'open-route': cleanRoute, ...mq } });
  } else {
    if (fs.existsSync(indexPath)) {
      win.loadFile(indexPath, { hash: targetHash, query: { standalone: 'true', 'open-route': cleanRoute, ...mq } });
    } else {
      win.loadURL(`http://localhost:5173/${mq.modern ? '?modern=' + mq.modern : ''}#${targetHash}`);
    }
  }

  return win;
}

// 2. إنشاء النافذة الرئيسية بكامل الأشرطة والهيدر
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 850,
    minWidth: 950,
    minHeight: 600,
    title: 'برنامج المفكر المحاسبي',
    icon: windowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'electron-preload.cjs'),
    },
  });

  mainWindow.openRoute = 'main';
  mainWindow.isStandalone = false;
  allWindows.add(mainWindow);

  mainWindow.on('closed', () => {
    allWindows.delete(mainWindow);
    mainWindow = null;
  });

  const indexPath = path.join(__dirname, 'dist/index.html');

  if (app.isPackaged) {
    mainWindow.loadFile(indexPath);
  } else {
    if (fs.existsSync(indexPath)) {
      mainWindow.loadFile(indexPath);
    } else {
      mainWindow.loadURL('http://localhost:5173/');
    }
  }

  return mainWindow;
}

// 3. دالة بدء التطبيق للتمييز بين الاختصار المباشر والتشغيل العادي
function startApp() {
  const openRoute = parseOpenRoute();
  if (openRoute) {
    createSectionWindow(openRoute, '');
  } else {
    createMainWindow();
  }
}

// 4. إنشاء اختصار سطح المكتب (.lnk) عبر Electron Shell الأصلي
function createWindowsShortcut({ route, name, title }) {
  try {
    if (process.platform !== 'win32') {
      return { success: false, error: 'اختصارات سطح المكتب تعمل على ويندوز فقط.' };
    }
    const desktopPath = app.getPath('desktop');
    if (!desktopPath || !fs.existsSync(desktopPath)) {
      return { success: false, error: 'تعذر الوصول إلى مجلد سطح المكتب.' };
    }
    const cleanRoute = (route || 'pos').replace(/^[#?]/, '').replace(/[^a-zA-Z0-9_-]/g, '').trim() || 'pos';
    const rawName = name || title || 'القسم';
    const safeName = rawName.replace(/[\u0000-\u001f/\\?%*:|"<>]/g, '').replace(/\s+/g, ' ').trim() || cleanRoute;
    // PORTABLE_EXECUTABLE_FILE يشير للملف الحقيقي في النسخة المحمولة؛ وإلا الملف التنفيذي الحالي
    const exePath = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    const options = {
      target: exePath,
      args: `--open-route=${cleanRoute}`,
      cwd: path.dirname(exePath),
      icon: exePath,
      iconIndex: 0,
      appUserModelId: 'com.listmanger.app',
      description: `المفكر المحاسبي - ${safeName}`,
    };

    // الاسم العربي أولاً، وإن لم يُكتب الملف فعلياً نجرّب اسماً لاتينياً آمناً
    const candidates = [
      `المفكر المحاسبي - ${safeName}.lnk`,
      `Almufakir-${cleanRoute}.lnk`,
    ];
    for (const fileName of candidates) {
      const lnkPath = path.join(desktopPath, fileName);
      let ok = false;
      try {
        ok = shell.writeShortcutLink(lnkPath, 'create', options);
      } catch (err) {
        console.error('writeShortcutLink failed for', fileName, err);
      }
      if (ok && fs.existsSync(lnkPath)) {
        // نقرأ الاختصار للتأكد أن الوجهة والوسائط محفوظة فعلاً
        let verified = true;
        try {
          const back = shell.readShortcutLink(lnkPath);
          verified = !!back && back.target === exePath && String(back.args || '').includes(`--open-route=${cleanRoute}`);
        } catch {}
        return { success: true, path: lnkPath, fileName, target: exePath, args: options.args, verified };
      }
    }
    return { success: false, error: 'تعذر كتابة ملف الاختصار على سطح المكتب (قد تمنعه صلاحيات المجلد).' };
  } catch (e) {
    console.error('Shortcut creation error:', e);
    return { success: false, error: e && e.message };
  }
}

// IPC Handlers
// ---------- صور المواد: تُحفظ محليًا فقط داخل مجلد بيانات التطبيق (لا تُرفع للسحابة) ----------
const productImagesDir = () => {
  const dir = path.join(app.getPath('userData'), 'product-images');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const safeImageId = (id) => String(id || '').replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 80);
const dataUrlToBuffer = (d) => {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(d || ''));
  if (!m) return null;
  const buf = Buffer.from(m[1], 'base64');
  return buf.length > 0 && buf.length < 8 * 1024 * 1024 ? buf : null;
};


// ===== النسخ الاحتياطي المحلي اليومي في مجلد يختاره المستخدم =====
const LOCAL_BK_RE = /^mufakir-backup-\d{4}-\d{2}-\d{2}[\w-]*\.json\.gz$/;
ipcMain.handle('local-backup-pick-folder', async () => {
  try {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'اختر مجلد النسخ الاحتياطية',
      defaultPath: app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  } catch { return null; }
});
ipcMain.handle('local-backup-save', (event, { dir, filename, dataB64, keep } = {}) => {
  try {
    if (!dir || typeof dir !== 'string' || !path.isAbsolute(dir)) return { success: false, error: 'bad_dir' };
    const name = path.basename(String(filename || ''));
    if (!LOCAL_BK_RE.test(name)) return { success: false, error: 'bad_name' };
    const buf = Buffer.from(String(dataB64 || ''), 'base64');
    if (buf.length < 20 || buf.length > 400 * 1024 * 1024) return { success: false, error: 'bad_data' };
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, name);
    const tmp = target + '.tmp';
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, target);
    // نحذف الأقدم فقط (ضمن ملفاتنا حصراً) ونُبقي آخر N
    // keep=0 يعني بلا حد: لا يُحذف شيء أبداً
    const unlimited = Number(keep) === 0;
    const n = Math.max(3, Math.min(100000, Number(keep) || 30));
    const files = fs.readdirSync(dir).filter((f) => LOCAL_BK_RE.test(f)).sort();
    let removed = 0;
    while (!unlimited && files.length > n) { try { fs.unlinkSync(path.join(dir, files.shift())); removed++; } catch { break; } }
    return { success: true, path: target, size: buf.length, removed };
  } catch (e) {
    return { success: false, error: e && e.message };
  }
});

ipcMain.handle('product-image-save', (event, { id, full, thumb } = {}) => {
  try {
    const safe = safeImageId(id);
    const f = dataUrlToBuffer(full);
    const t = dataUrlToBuffer(thumb);
    if (!safe || !f || !t) return { success: false, error: 'invalid' };
    const dir = productImagesDir();
    fs.writeFileSync(path.join(dir, safe + '.jpg'), f);
    fs.writeFileSync(path.join(dir, safe + '_t.jpg'), t);
    return { success: true };
  } catch (e) {
    return { success: false, error: e && e.message };
  }
});

ipcMain.handle('product-image-get', (event, { id, thumb } = {}) => {
  try {
    const safe = safeImageId(id);
    if (!safe) return null;
    const file = path.join(productImagesDir(), safe + (thumb ? '_t.jpg' : '.jpg'));
    if (!fs.existsSync(file)) return null;
    return 'data:image/jpeg;base64,' + fs.readFileSync(file).toString('base64');
  } catch (e) {
    return null;
  }
});

ipcMain.handle('product-image-delete', (event, { id } = {}) => {
  try {
    const safe = safeImageId(id);
    if (!safe) return { success: false };
    const dir = productImagesDir();
    for (const n of [safe + '.jpg', safe + '_t.jpg']) {
      const f = path.join(dir, n);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e && e.message };
  }
});

ipcMain.handle('product-image-list', () => {
  try {
    return fs.readdirSync(productImagesDir()).filter(n => n.endsWith('.jpg') && !n.endsWith('_t.jpg')).map(n => n.slice(0, -4));
  } catch (e) {
    return [];
  }
});

// فتح رابط (تحميل تحديث مثلاً) في المتصفح الافتراضي. http/https فقط
ipcMain.handle('open-external', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
  await shell.openExternal(url);
  return true;
});

// إرسال القائمة PDF عبر واتساب (ويندوز): حفظ الملف مؤقتاً، نسخه للحافظة كملف، وفتح محادثة واتساب ليلصقه المستخدم (Ctrl+V)
// فتح محادثة واتساب: target='app' (تطبيق ويندوز) أو 'web' (واتساب ويب في المتصفح)
async function openWhatsAppChat(num, text, target) {
  const q = text ? `text=${encodeURIComponent(String(text))}` : '';
  if (target === 'web') {
    const url = num ? `https://web.whatsapp.com/send?phone=${num}${q ? '&' + q : ''}` : 'https://web.whatsapp.com/';
    await shell.openExternal(url);
    return true;
  }
  try {
    await shell.openExternal(num ? `whatsapp://send?phone=${num}${q ? '&' + q : ''}` : `whatsapp://send${q ? '?' + q : ''}`);
    return true;
  } catch (e) {
    await shell.openExternal(num ? `https://wa.me/${num}${q ? '?' + q : ''}` : 'https://web.whatsapp.com/');
    return true;
  }
}

ipcMain.handle('whatsapp-send-pdf', async (event, { base64, fileName, phone, text, target, autoPaste } = {}) => {
  try {
    if (!base64) return { success: false, error: 'no data' };
    const dir = path.join(os.tmpdir(), 'mufakkir-share');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(fileName || 'invoice.pdf').replace(/[\\/:*?"<>|'`$%&;]/g, '_');
    const filePath = path.join(dir, safe.toLowerCase().endsWith('.pdf') ? safe : safe + '.pdf');
    fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));

    let copied = false;
    if (process.platform === 'win32') {
      copied = await new Promise((resolve) => {
        exec(`powershell -NoProfile -Command "Set-Clipboard -LiteralPath '${filePath.replace(/'/g, "''")}'"`, { windowsHide: true }, (err) => resolve(!err));
      });
    }
    try { shell.showItemInFolder && !copied && shell.showItemInFolder(filePath); } catch (e) {}

    const num = String(phone || '').replace(/[^0-9]/g, '');
    let opened = false;
    try { opened = await openWhatsAppChat(num, text, target); } catch (e) {}

    // لصق الملف تلقائياً في المحادثة (يظهر جاهزاً للإرسال؛ لا نضغط «إرسال» نيابة عنك)
    let pasted = false;
    if (opened && copied && autoPaste !== false && process.platform === 'win32') {
      await new Promise((r) => setTimeout(r, target === 'web' ? 7000 : 5000));
      // نُعيد التركيز لنافذة واتساب أولاً (وإلا ذهب اللصق لنافذة البرنامج نفسه) ثم نلصق
      pasted = await new Promise((resolve) => {
        const ps = "Add-Type -AssemblyName System.Windows.Forms; $w = New-Object -ComObject WScript.Shell; [void]$w.AppActivate('WhatsApp'); Start-Sleep -Milliseconds 900; [System.Windows.Forms.SendKeys]::SendWait('^v')";
        exec(`powershell -NoProfile -Command "${ps}"`, { windowsHide: true }, (err) => resolve(!err));
      });
    }
    return { success: true, copied, opened, pasted, filePath };
  } catch (e) {
    return { success: false, error: e && e.message };
  }
});

// فتح محادثة واتساب لرقم معيّن بنص جاهز
ipcMain.handle('whatsapp-open-chat', async (event, { phone, text, target } = {}) => {
  try {
    const num = String(phone || '').replace(/[^0-9]/g, '');
    await openWhatsAppChat(num, text, target);
    return { success: true };
  } catch (e) {
    return { success: false, error: e && e.message };
  }
});


// ===== ربط واتساب داخل البرنامج (إرسال مباشر بدون فتح المحادثة) =====
let waService = null;
function getWa() {
  if (!waService) {
    waService = createWhatsAppService({ dir: path.join(app.getPath('userData'), 'wa-session') });
    waService.onChange((st) => { BrowserWindow.getAllWindows().forEach((w) => { try { w.webContents.send('wa-status', st); } catch (e) { /* تجاهل */ } }); });
  }
  return waService;
}
ipcMain.handle('wa-status', () => getWa().getStatus());
ipcMain.handle('wa-start', async () => { await getWa().start(); return getWa().getStatus(); });
ipcMain.handle('wa-unlink', async () => { await getWa().unlink(); return getWa().getStatus(); });
ipcMain.handle('wa-send', (event, opts = {}) => getWa().send(opts));

// بعد alert/confirm الأصلية في ويندوز تفقد النافذة تركيز لوحة المفاتيح فلا تقبل حقول الإدخال الكتابة حتى إعادة التشغيل
ipcMain.on('refocus-window', (event) => {
  try {
    const w = BrowserWindow.fromWebContents(event.sender);
    if (!w || w.isDestroyed()) return;
    w.blur();
    w.focus();
    event.sender.focus();
  } catch (e) { /* تجاهل */ }
});

ipcMain.handle('get-printers', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!win) return [];
  return await win.webContents.getPrintersAsync();
});

ipcMain.handle('create-desktop-shortcut', async (event, payload) => {
  const route = payload?.route || 'pos';
  const name = payload?.name || payload?.title || 'القسم';
  return createWindowsShortcut({ route, name });
});

// صور الحضور المستلمة من برنامج «تسجيل الموظفين»: على هذا الكمبيوتر فقط
const attRecv = createAttendanceReceiver({ getDir: () => path.join(app.getPath('documents'), 'المفكر المحاسبي', 'صور الحضور') });
const attErr = (e) => ({ ok: false, error: String((e && e.message) || 'تعذّر الاتصال') });
ipcMain.handle('attendance-pull', async (_e, o) => { try { return { ok: true, ...(await attRecv.pull(o || {})) }; } catch (e) { return attErr(e); } });
ipcMain.handle('attendance-push-employees', async (_e, o) => { try { await attRecv.pushEmployees(o || {}); return { ok: true }; } catch (e) { return attErr(e); } });
ipcMain.handle('attendance-read-all', () => { try { return attRecv.readAll(); } catch { return []; } });
ipcMain.handle('attendance-photo', (_e, file) => attRecv.photo(file));
ipcMain.handle('attendance-open-folder', () => { const d = path.join(app.getPath('documents'), 'المفكر المحاسبي', 'صور الحضور'); try { fs.mkdirSync(d, { recursive: true }); } catch { /* تجاهل */ } return shell.openPath(d); });

ipcMain.handle('open-section-window', (event, { route, title, modern }) => {
  createSectionWindow(route || 'pos', title || '', typeof modern === 'boolean' ? modern : undefined);
  return { success: true };
});

ipcMain.handle('get-initial-route', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return win?.openRoute || parseOpenRoute() || '';
});

const relaySyncEvent = (event, payload) => {
  for (const win of allWindows) {
    if (win && !win.isDestroyed() && win.webContents !== event.sender) {
      win.webContents.send('sync-event', payload);
    }
  }
};

ipcMain.on('sync-event', relaySyncEvent);
ipcMain.on('broadcast-sync', relaySyncEvent);

// سيرفر فحص الأسعار الأوفلاين

// عناوين الشبكة المحلية الحقيقية (واي فاي/إيثرنت) مرتبة من الأفضل، وتُهمَل الكروت الافتراضية (WSL/Hyper-V/VirtualBox/VMware/Docker/VPN)
function getLanIps() {
  const VIRTUAL = /vethernet|wsl|hyper-v|virtualbox|vbox|vmware|vmnet|docker|loopback|bluetooth|tailscale|zerotier|hamachi|vpn|tap-|tun/i;
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const i of ifs[name] || []) {
      if (i.family !== 'IPv4' || i.internal || /^169\.254\./.test(i.address)) continue;
      const a = i.address.split('.').map(Number);
      let score = 0;
      if (VIRTUAL.test(name)) score -= 100;
      if (a[0] === 192 && a[1] === 168) score += 30;
      else if (a[0] === 10) score += 20;
      else if (a[0] === 172 && a[1] >= 16 && a[1] <= 31) score += 5;
      if (/wi-?fi|wlan|wireless|ethernet|local area|لاسلكي/i.test(name)) score += 10;
      if (a[0] === 192 && a[1] === 168 && a[2] === 56) score -= 50; // VirtualBox الافتراضي
      out.push({ ip: i.address, name, score });
    }
  }
  out.sort((x, y) => y.score - x.score);
  const real = out.filter((o) => o.score > -50);
  return (real.length ? real : out).map((o) => o.ip);
}

let lanScanner = null;
let domainMgr = null;
let httpsServerRef = null;
let selfSignedTls = null;
function applyTls() {
  if (!httpsServerRef) return;
  const o = (domainMgr && domainMgr.tlsOptions()) || selfSignedTls;
  if (o) { try { httpsServerRef.setSecureContext({ key: o.key, cert: o.cert }); } catch (e) { console.warn('[HTTPS] setSecureContext', e && e.message); } }
}
let productsJsonSrc = null, productsJson = null;
function startLocalServer() {
  lanScanner = createLanScanner({
    filePath: path.join(app.getPath('userData'), 'lan-scanner.json'),
    onCode: (code, o) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try { mainWindow.webContents.send('external-barcode', code, !!(o && o.toPos)); return true; } catch { /* ignore */ }
      }
      return false;
    },
    lookup: (code) => (localCatalogData.products || []).find((p) => String(p.code) === String(code)),
  });
  const priceHost = createPriceHost({ distDir: path.join(__dirname, 'dist'), isEnabled: () => lanScanner.isPriceEnabled(), getCatalog: () => localCatalogData, getImagesDir: productImagesDir });
  const handler = (req, res) => {
    if (lanScanner.handle(req, res)) return;
    if (priceHost(req, res)) return;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

    if (req.url === '/api/products') {
      // كتالوج الأسعار يخدم صفحة فاحص الأسعار فقط: لا يُعطى لأحد على الشبكة إن كان الفاحص موقوفًا من الإعدادات
      res.removeHeader('Access-Control-Allow-Origin');
      if (!lanScanner.isPriceEnabled()) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('disabled'); return; }
      if (productsJsonSrc !== localCatalogData) { productsJsonSrc = localCatalogData; productsJson = Buffer.from(JSON.stringify(localCatalogData)); }
      sendCached(req, res, 'api:products', productsJson, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ListMaker Local Server Active');
  };
  const server = http.createServer(handler);

  // منفذ مشغول (نسخة أخرى أو برنامج آخر) لا يجب أن يُسقط التطبيق بنافذة خطأ
  server.on('error', (err) => {
    console.warn('[Offline Server] could not start:', err && err.code);
  });

  // HTTPS بشهادة ذاتية (تُولَّد محلياً): يلزم لتشغيل كاميرا الهاتف في المتصفح على الشبكة المحلية
  try {
    const ips = getLanIps();
    const c = loadOrCreateCert(path.join(app.getPath('userData'), 'lan-cert.json'), ips);
    selfSignedTls = { key: c.key, cert: c.cert };
    domainMgr = createDomainManager({
      filePath: path.join(app.getPath('userData'), 'lan-domain.json'),
      getLanIps,
      onCertChanged: applyTls,
      log: (m) => console.log('[Domain]', m),
    });
    const tls0 = domainMgr.tlsOptions() || selfSignedTls;
    const sserver = https.createServer({ key: tls0.key, cert: tls0.cert }, handler);
    httpsServerRef = sserver;
    sserver.on('error', (err) => console.warn('[Offline HTTPS] could not start:', err && err.code));
    domainMgr.start();
    sserver.listen(LOCAL_PORT + 1, '0.0.0.0');
  } catch (err) {
    console.warn('[Offline HTTPS] cert error:', err && err.message);
  }

  server.listen(LOCAL_PORT, '0.0.0.0', () => {
    console.log(`[Offline Server] active on http://${getLocalHotspotIP()}:${LOCAL_PORT}`);
  });
}

ipcMain.on('update-local-catalog', (event, data) => {
  if (data) {
    localCatalogData = {
      storeName: data.storeName || 'المتجر',
      plus: !!data.plus,
      cats: !!data.cats,
      products: Array.isArray(data.products) ? data.products : []
    };
    if (catalogCachePath) {
      try {
        fs.writeFileSync(catalogCachePath, JSON.stringify(localCatalogData), 'utf-8');
      } catch (err) {}
    }
  }
});

ipcMain.handle('lan-scanner-get', () => {
  const st = lanScanner ? lanScanner.get() : { enabled: false, pin: '' };
  const ips = getLanIps();
  return { ...st, port: LOCAL_PORT, httpsPort: LOCAL_PORT + 1, ips };
});
// معلومات تجهيز الراوتر: عنوان الكمبيوتر + الماك + عنوان الراوتر (للعرض والنسخ فقط، لا يغيّر شيئاً). القيم تُقرأ من الجهاز ولا تُخمَّن.
ipcMain.handle('lan-router-info', async () => {
  try {
    const first = getLanIps()[0];
    const ip = (first && (first.ip || first)) || '';
    let mac = '', gateway = '';
    const ifs = os.networkInterfaces();
    for (const name of Object.keys(ifs)) for (const i of ifs[name] || []) if (i.family === 'IPv4' && i.address === ip) mac = String(i.mac || '').toUpperCase().replace(/-/g, ':');
    if (process.platform === 'win32' && ip) {
      try {
        const { execFile } = await import('child_process');
        const out = await new Promise((res) => execFile('ipconfig', [], { timeout: 4000, windowsHide: true }, (e, so) => res(String(so || ''))));
        const ipRe = new RegExp('(^|[^\\d.])' + ip.replace(/\./g, '\\.') + '([^\\d.]|$)');
        for (const block of out.split(/\r?\n\r?\n/)) {
          if (!ipRe.test(block)) continue;
          const lines = block.split(/\r?\n/);
          const at = lines.findIndex((l) => /Default Gateway|البوابة الافتراضية/i.test(l));
          if (at < 0) continue;
          const seg = [lines[at]];
          for (let k = at + 1; k < lines.length && /^\s{15,}\S/.test(lines[k]) && !/\s:\s/.test(lines[k]); k++) seg.push(lines[k]);
          const m = seg.join(' ').match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/);
          if (m) { gateway = m[1]; break; }
        }
      } catch { /* ignore */ }
    }
    return { ip, mac, gateway };
  } catch { return { ip: '', mac: '', gateway: '' }; }
});
ipcMain.handle('lan-domain-get', () => (domainMgr ? { ...domainMgr.state(), host: domainMgr.host() } : null));
ipcMain.handle('lan-domain-set', (event, o) => { if (domainMgr) domainMgr.set(o || {}); return domainMgr ? { ...domainMgr.state(), host: domainMgr.host() } : null; });
ipcMain.handle('lan-domain-install-shared', (event, o) => (domainMgr ? domainMgr.installShared(o || {}) : { ok: false, error: 'غير جاهز' }));
ipcMain.handle('lan-domain-use-own', () => { if (domainMgr) domainMgr.useOwn(); return true; });
ipcMain.handle('lan-domain-issue', async () => (domainMgr ? await domainMgr.issue() : { ok: false, error: 'غير جاهز' }));
ipcMain.handle('lan-scanner-set', (event, opts) => (lanScanner ? lanScanner.set(opts || {}) : null));

ipcMain.handle('get-hotspot-url', () => {
  const ip = getLocalHotspotIP();
  return `http://${ip}:${LOCAL_PORT}`;
});

const handlePrint = async (event, options = {}) => {
  // customPageMm يصل من الواجهة بصيغة {w,h}
  return new Promise(async (resolve) => {
    try {
      const isA4 = options.pageSize === 'A4';
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return resolve(false);

      const printOptions = {
        silent: true,
        printBackground: true,
        deviceName: options.deviceName || '',
        margins: { marginType: 'default' },
        pageSize: isA4 ? 'A4' : { width: 72000, height: options.heightMicrons || 80000 },
      };
      // ملصقات الباركود: مقاس ورق مخصص دقيق (مم → ميكرون) وبلا هوامش
      if (options.customPageMm && options.customPageMm.w > 0 && options.customPageMm.h > 0) {
        printOptions.pageSize = {
          width: Math.round(options.customPageMm.w * 1000),
          height: Math.round(options.customPageMm.h * 1000),
        };
        printOptions.margins = { marginType: 'none' };
      }

      win.webContents.print(printOptions, (success, failureReason) => {
        resolve(success);
      });
    } catch (err) {
      resolve(false);
    }
  });
};

// حفظ الصفحة الحالية (وصل/قائمة) كملف PDF بنفس محرّك الطباعة (صفحات كاملة، نص حقيقي)
ipcMain.handle('print-to-pdf', async (event, options = {}) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return { success: false };
    const pageSize = options.pageSize === 'A5' ? 'A5' : 'A4';
    const buf = await win.webContents.printToPDF({ printBackground: true, pageSize, margins: { marginType: 'default' } });
    return { success: true, base64: Buffer.from(buf).toString('base64') };
  } catch (err) {
    return { success: false, error: String(err && err.message || err) };
  }
});

ipcMain.handle('print-silent', handlePrint);
ipcMain.handle('print-direct', handlePrint);

// نسخة واحدة فقط من البرنامج: أي تشغيل ثانٍ (مثل اختصار قسم) يفتح نافذة جديدة داخل النسخة الأولى
// بدل تشغيل عملية جديدة تتعارض على المنفذ وقاعدة البيانات المحلية فتظهر رسالة خطأ.
app.setAppUserModelId('com.listmanger.app');

const gotSingleLock = app.requestSingleInstanceLock();

if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const route = parseOpenRoute(argv);
    if (route) {
      createSectionWindow(route, '');
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else {
      createMainWindow();
    }
  });

  app.whenReady().then(() => {
    try { if (getWa().hasSession()) getWa().start(); } catch (e) { /* تجاهل */ }
    try { ['resume', 'unlock-screen'].forEach((ev) => powerMonitor.on(ev, () => { try { getWa().nudge(); } catch (e) { /* تجاهل */ } })); } catch (e) { /* تجاهل */ }
    initCachePath();
    startLocalServer();
    startApp();
  });
}


// ===== التقاط الباركود في الخلفية (ويندوز) =====
let bgScanner = null;
let scanOverlay = null;
function ensureBgScanner() {
  if (bgScanner) return bgScanner;
  scanOverlay = createScanOverlay({ BrowserWindow, screen });
  bgScanner = createBackgroundScanner({
    onCode: (code) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try { mainWindow.webContents.send('external-barcode', code); return; } catch { /* ignore */ }
      }
      scanOverlay.show({ ok: false, title: 'البرنامج مغلق', sub: 'افتح المفكر المحاسبي لاستقبال المسح' });
    },
    onStatus: (st) => {
      if (!st.ok && scanOverlay) scanOverlay.show({ ok: false, title: 'تعذّر تشغيل التقاط الخلفية', sub: String(st.error || '').slice(0, 70) });
    },
  });
  return bgScanner;
}
ipcMain.on('bg-scanner-set', (_e, on) => {
  if (process.platform !== 'win32') return;
  if (!on && !bgScanner) return;
  ensureBgScanner().setEnabled(!!on);
});
ipcMain.on('bg-scanner-overlay', (_e, p) => {
  if (!scanOverlay || !bgScanner || !bgScanner.isEnabled()) return;
  scanOverlay.show({ ok: !!(p && p.ok), title: String((p && p.title) || ''), sub: String((p && p.sub) || '') });
});
// روابط الإنترنت (تليجرام، واتساب، ...) المفتوحة بـ window.open تُفتح في المتصفح الافتراضي بدل نافذة فارغة.
// نوافذ البرنامج نفسه (طباعة، شاشة الزبون) تبقى كما هي.
app.on('web-contents-created', (_e, contents) => {
  // لا تنتقل نافذة البرنامج إلى موقع خارجي أبداً (وفيها صلاحيات البرنامج): أي رابط خارجي يُفتح في المتصفح الافتراضي.
  contents.on('will-navigate', (e, url) => {
    try {
      const u = new URL(url);
      const isApp = ['file:', 'about:', 'data:', 'blob:'].includes(u.protocol) || u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      if (isApp) return;
      e.preventDefault();
      if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(url).catch(() => {});
    } catch (err) { e.preventDefault(); }
  });
  contents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      const isApp = u.protocol === 'file:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      if (!isApp && (u.protocol === 'https:' || u.protocol === 'http:')) {
        shell.openExternal(url).catch(() => {});
        return { action: 'deny' };
      }
    } catch (e) { /* رابط فارغ أو غير صالح: نترك السلوك الافتراضي (نافذة الطباعة) */ }
    return { action: 'allow' };
  });
});

app.on('browser-window-focus', () => { if (bgScanner) bgScanner.setAppFocused(true); });
app.on('browser-window-blur', () => {
  setTimeout(() => {
    if (bgScanner && !BrowserWindow.getFocusedWindow()) bgScanner.setAppFocused(false);
  }, 120);
});
app.on('before-quit', () => { try { bgScanner && bgScanner.stop(); scanOverlay && scanOverlay.destroy(); } catch { /* ignore */ } });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

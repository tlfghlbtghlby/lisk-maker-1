import { app, BrowserWindow, session, shell, dialog } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createService } from './attendance.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.setAppUserModelId('com.mufakir.staffattendance');

const svc = createService({
  userDataDir: () => app.getPath('userData'),
  documentsDir: () => app.getPath('documents'),
  openPath: (p) => shell.openPath(p),
});

let win = null;
async function openWindow() {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); return; }
  const port = await svc.start();
  if (!port) { dialog.showErrorBox('تسجيل الموظفين', 'تعذّر تشغيل صفحة التسجيل على هذا الكمبيوتر'); app.quit(); return; }
  const ses = session.fromPartition('persist:staff');
  // الكاميرا مسموحة لصفحة التسجيل المحلية فقط
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media' && /^http:\/\/127\.0\.0\.1:/.test(wc.getURL())));
  win = new BrowserWindow({ width: 520, height: 780, title: 'تسجيل الموظفين', icon: path.join(__dirname, 'build', 'icon.ico'), autoHideMenuBar: true, webPreferences: { nodeIntegration: false, contextIsolation: true, session: ses } });
  win.on('closed', () => { win = null; });
  win.loadURL(svc.url());
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { void openWindow(); });
  app.whenReady().then(openWindow);
  app.on('window-all-closed', () => { svc.stop(); app.quit(); });
}

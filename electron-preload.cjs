const { contextBridge, ipcRenderer } = require('electron');

const electronAPI = {
  // نظام التشغيل (لتفعيل ميزات خاصة بويندوز)
  platform: process.platform,

  // نسخ احتياطي محلي يومي
  pickBackupFolder: () => ipcRenderer.invoke('local-backup-pick-folder'),
  saveLocalBackup: (payload) => ipcRenderer.invoke('local-backup-save', payload),

  // صور المواد المحلية (لا تُرفع للسحابة)
  saveProductImage: (payload) => ipcRenderer.invoke('product-image-save', payload),
  getProductImage: (payload) => ipcRenderer.invoke('product-image-get', payload),
  deleteProductImage: (payload) => ipcRenderer.invoke('product-image-delete', payload),
  listProductImages: () => ipcRenderer.invoke('product-image-list'),

  // استعادة تركيز لوحة المفاتيح بعد نوافذ alert/confirm الأصلية (علّة معروفة في Electron تمنع الكتابة)
  refocusWindow: () => { try { ipcRenderer.send('refocus-window'); } catch {} },

  // جلب قائمة الطابعات المثبتة في النظام
  getPrinters: () => ipcRenderer.invoke('get-printers'),

  // أمر الطباعة المباشر السريع
  printDirect: (options) => ipcRenderer.invoke('print-direct', options),

  // التوافق مع أي استدعاء قديم للطباعة الصامتة
  printSilent: (options) => ipcRenderer.invoke('print-silent', options),

  // دوال الرابط وسيرفر الهوت سبوت الأوفلاين
  lanRouterInfo: () => ipcRenderer.invoke('lan-router-info'),
  lanDomainGet: () => ipcRenderer.invoke('lan-domain-get'),
  lanDomainSet: (o) => ipcRenderer.invoke('lan-domain-set', o),
  lanDomainInstallShared: (o) => ipcRenderer.invoke('lan-domain-install-shared', o),
  lanDomainUseOwn: () => ipcRenderer.invoke('lan-domain-use-own'),
  lanDomainIssue: () => ipcRenderer.invoke('lan-domain-issue'),
  lanScannerGet: () => ipcRenderer.invoke('lan-scanner-get'),
  lanScannerSet: (o) => ipcRenderer.invoke('lan-scanner-set', o),
  getHotspotUrl: () => ipcRenderer.invoke('get-hotspot-url'),
  updateLocalCatalog: (data) => ipcRenderer.send('update-local-catalog', data),

  // فتح في نافذة مستقلة جديدة (BrowserWindow)
  openSectionWindow: (options) => ipcRenderer.invoke('open-section-window', options),

  // إنشاء اختصار على سطح المكتب (.lnk)
  createDesktopShortcut: (options) => ipcRenderer.invoke('create-desktop-shortcut', options),

  // إرسال ملف PDF عبر واتساب (نسخ للحافظة + فتح المحادثة)
  whatsappSendPdf: (options) => ipcRenderer.invoke('whatsapp-send-pdf', options),
  whatsappOpenChat: (options) => ipcRenderer.invoke('whatsapp-open-chat', options),
  // ربط واتساب داخل البرنامج
  waStatus: () => ipcRenderer.invoke('wa-status'),
  waStart: () => ipcRenderer.invoke('wa-start'),
  waUnlink: () => ipcRenderer.invoke('wa-unlink'),
  waSend: (options) => ipcRenderer.invoke('wa-send', options),
  onWaStatus: (cb) => { const h = (_e, st) => cb(st); ipcRenderer.on('wa-status', h); return () => ipcRenderer.removeListener('wa-status', h); },
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  printToPdf: (options) => ipcRenderer.invoke('print-to-pdf', options),

  // صور حضور الموظفين المستلمة من برنامج «تسجيل الموظفين» (على هذا الكمبيوتر فقط)
  attendancePull: (o) => ipcRenderer.invoke('attendance-pull', o),
  attendancePushEmployees: (o) => ipcRenderer.invoke('attendance-push-employees', o),
  attendanceReadAll: () => ipcRenderer.invoke('attendance-read-all'),
  attendancePhoto: (file) => ipcRenderer.invoke('attendance-photo', file),
  attendanceOpenFolder: () => ipcRenderer.invoke('attendance-open-folder'),

  // استعلام المسار الأولي الممرر عبر الوسائط (--open-route=...)
  getInitialRoute: () => ipcRenderer.invoke('get-initial-route'),

  // بث ومزامنة الذاكرة الفورية بين النوافذ عبر IPC Relay (<1ms)
  broadcastSync: (payload) => {
    try {
      ipcRenderer.send('sync-event', payload);
      ipcRenderer.send('broadcast-sync', payload);
    } catch (e) {
      console.warn('IPC broadcastSync error:', e);
    }
  },

  onSyncEvent: (callback) => {
    const handler = (_event, payload) => {
      try {
        callback(payload);
      } catch (err) {
        console.error('onSyncEvent callback error:', err);
      }
    };
    ipcRenderer.on('sync-event', handler);
    return () => {
      try {
        ipcRenderer.removeListener('sync-event', handler);
      } catch {}
    };
  },

  setBackgroundScanner: (on) => { try { ipcRenderer.send('bg-scanner-set', !!on); } catch {} },
  scanOverlay: (p) => { try { ipcRenderer.send('bg-scanner-overlay', p); } catch {} },
  onExternalBarcode: (cb) => {
    const h = (_e, code, toPos) => { try { cb(String(code || ''), !!toPos); } catch {} };
    ipcRenderer.on('external-barcode', h);
    return () => { try { ipcRenderer.removeListener('external-barcode', h); } catch {} };
  },

  isElectron: true,
};

// إتاحة الجسر البرمجي للواجهة بشكل آمن ومباشر
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electronAPI', electronAPI);
    contextBridge.exposeInMainWorld('electron', electronAPI);
  } catch (error) {
    console.error('contextBridge exposure failed:', error);
  }
} else {
  window.electronAPI = electronAPI;
  window.electron = electronAPI;
}

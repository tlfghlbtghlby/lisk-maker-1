// اختبار شامل لنسخة Electron على ويندوز الحقيقي (يعمل في GitHub Actions على windows-latest).
// يشغّل البرنامج المبني فعلياً، يحقن بيانات تجريبية، ويجرّب أهم الشاشات والميزات ثم يكتب تقريراً ولقطات شاشة في e2e-out/.
const { _electron: electron } = require('playwright');
const fs = require('fs');
const cp = require('child_process');

const OUT = 'e2e-out';
fs.mkdirSync(OUT, { recursive: true });
const seed = JSON.parse(fs.readFileSync('e2e/seed.json', 'utf8'));
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function step(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('✔', name); }
  catch (e) { const err = String((e && e.message) || e).slice(0, 500); results.push({ name, ok: false, err }); console.log('✘', name, '\n   ', err); }
}
const psList = () => {
  try {
    return cp.execSync('powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq \'powershell.exe\' -and $_.CommandLine -match \'EncodedCommand\' } | Select-Object -ExpandProperty ProcessId"', { encoding: 'utf8' }).trim();
  } catch { return ''; }
};

(async () => {
  const app = await electron.launch({ args: ['.'], env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' } });
  const pageErrors = [];
  let win = await app.firstWindow();
  win.on('pageerror', (e) => pageErrors.push(e.message));
  await win.waitForLoadState('domcontentloaded');

  await step('النافذة تفتح ومعها واجهة electronAPI', async () => {
    const ok = await win.evaluate(() => !!(window.electronAPI && window.electronAPI.isElectron));
    if (!ok) throw new Error('electronAPI غير موجود');
    if (!(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))) throw new Error('لا نوافذ');
  });

  // حقن بيانات المتجر التجريبي ثم إعادة التحميل
  await win.evaluate(({ s }) => {
    const set = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    localStorage.setItem('is_admin_mode', 'true'); localStorage.setItem('pos_device_id', 'dev_demo');
    localStorage.setItem('mufakir_modern', '0'); localStorage.setItem('mufakir_desk', '0');
    const shift = { ...s.shifts[0], storeUid: 'demo_store' };
    set('active_client_session', s.session); set('cached_pos_products', s.products); set('cached_pos_customers', s.customers);
    set('cached_pos_invoices', s.invoices); set('cached_pos_payments', s.payments); set('cached_pos_shifts_demo_store', [shift]);
    set('cached_pos_active_shift_demo_store_dev_demo', shift); set('cached_pos_active_shift_dev_demo', shift);
    localStorage.setItem('cached_pos_owner_uid', 'demo_store'); set('cached_pos_settings', { ...s.settings, _ownerUid: 'demo_store' });
  }, { s: seed });
  await win.reload(); await sleep(3500);
  const skip = win.locator('button', { hasText: 'تخطي' }); if (await skip.count()) await skip.first().click();
  await sleep(2000);
  await win.screenshot({ path: `${OUT}/01-home.png` });
  const tab = async (t) => { await win.locator('button', { hasText: t }).first().click(); await sleep(1200); };

  await step('نقطة البيع: مسح باركود بالكيبورد يضيف المادة للسلة', async () => {
    await tab('نقطة البيع');
    const before = await win.locator('[data-testid=cart-row]').count();
    await win.keyboard.type('6281000000137', { delay: 8 });
    await win.keyboard.press('Enter');
    await sleep(900);
    const after = await win.locator('[data-testid=cart-row]').count();
    await win.screenshot({ path: `${OUT}/02-pos-scan.png` });
    if (after <= before) throw new Error(`السلة لم تتغير (${before} → ${after})`);
  });

  await step('المخزن: فتح نافذة الجرد وإدخال عدد', async () => {
    await tab('المواد');
    await win.locator('[data-testid=open-stocktake]').click(); await sleep(500);
    const rows = await win.locator('[data-testid=stocktake-row]').count();
    if (rows < 5) throw new Error('صفوف الجرد قليلة: ' + rows);
    await win.locator('[data-testid=stocktake-row] input').first().fill('1');
    await win.screenshot({ path: `${OUT}/03-stocktake.png` });
    await win.keyboard.press('Escape');
    await win.reload(); await sleep(3000);
  });

  await step('الزبائن: أعمار الديون', async () => {
    await tab('الديون');
    await win.locator('[data-testid=open-aging]').click(); await sleep(600);
    const rows = await win.locator('[data-testid=aging-row]').count();
    await win.screenshot({ path: `${OUT}/04-aging.png` });
    if (rows < 1) throw new Error('لا صفوف أعمار ديون');
    await win.reload(); await sleep(3000);
  });

  await step('الزبائن: كشف الحساب بالتسلسل الزمني', async () => {
    await tab('الديون');
    await win.locator('button[title*="كشف"]').first().click(); await sleep(600);
    await win.locator('[data-testid=stmt-mode-timeline]').click(); await sleep(400);
    const n = await win.locator('[data-testid^=tl-row]').count();
    await win.screenshot({ path: `${OUT}/05-statement-timeline.png` });
    if (n < 2) throw new Error('صفوف زمنية قليلة: ' + n);
    await win.reload(); await sleep(3000);
  });

  await step('الشفتات: تقارير الموظفين', async () => {
    await tab('الشفتات');
    await win.locator('[data-testid=open-emp-report]').click(); await sleep(600);
    await win.locator('button', { hasText: 'كامل الفترة' }).last().click(); await sleep(400);
    const n = await win.locator('[data-testid=emp-row]').count();
    await win.screenshot({ path: `${OUT}/06-employee-report.png` });
    if (n < 1) throw new Error('لا صفوف موظفين');
  });

  await step('التقاط الباركود في الخلفية: يشتغل المساعد (خطّاف لوحة المفاتيح) دون أخطاء', async () => {
    await win.reload(); await sleep(3000);
    const before = psList();
    await win.evaluate(() => window.electronAPI.setBackgroundScanner(true));
    let started = false;
    for (let i = 0; i < 30 && !started; i++) { await sleep(1000); if (psList() !== before && psList()) started = true; }
    await win.screenshot({ path: `${OUT}/07-bg-scanner.png` });
    if (!started) throw new Error('لم تظهر عملية PowerShell الخاصة بالخطّاف خلال 30 ثانية');
    // الكتابة العادية يجب ألا تتأثر والنافذة مركّزة (الاعتراض متوقف داخل البرنامج)
    await win.evaluate(() => window.electronAPI.setBackgroundScanner(false));
    await sleep(2500);
  });

  await step('لا أخطاء JavaScript غير ملتقطة أثناء الاختبار', async () => {
    if (pageErrors.length) throw new Error(pageErrors.slice(0, 5).join(' | '));
  });

  await app.close();
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\nالنتيجة: ${results.length - failed.length}/${results.length} نجح`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('فشل التشغيل:', e); process.exit(2); });

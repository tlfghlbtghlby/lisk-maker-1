// التقاط الباركود في الخلفية (ويندوز فقط).
// يشغّل مساعداً صغيراً (PowerShell + C#) يركّب Low-level keyboard hook.
// - يحتجز الحروف السريعة (سرعة ماسح الباركود) لحظة قصيرة.
// - إن انتهت بـ Enter وكانت أسرع من الكتابة اليدوية: يبتلعها فلا تُكتب في التطبيق الآخر، ويرسل الرمز للبرنامج.
// - وإلا (كتابة عادية): يعيد إرسال الحروف المحتجزة للتطبيق كما هي بالترتيب.
// - لا يخزّن ولا يسجّل أي شيء؛ الحروف تُحلَّل في الذاكرة فقط، وما لم يكن مسحاً يُعاد كما هو.
// - عند تركيز نافذة البرنامج نفسه يتوقف عن الاعتراض (المستمع الداخلي يتولى الأمر).
import { spawn } from 'child_process';

const CS = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class KH {
  delegate IntPtr Proc(int n, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct KB { public uint vk, sc, fl, t; public IntPtr x; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint md, fl, t; public IntPtr x; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, sc; public uint fl, t; public IntPtr x; }
  [StructLayout(LayoutKind.Explicit)] struct INPUTU { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTU u; }

  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, Proc f, IntPtr m, uint t);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int n, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern short GetKeyState(int v);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint t);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern int ToUnicodeEx(uint vk, uint sc, byte[] st, StringBuilder b, int n, uint f, IntPtr l);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] a, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);

  static Proc proc = Cb;
  static IntPtr hook = IntPtr.Zero;
  static Stopwatch sw = Stopwatch.StartNew();
  static volatile bool enabled = false;
  static List<char> held = new List<char>();
  static List<uint> heldVk = new List<uint>();
  static List<bool> heldSh = new List<bool>();
  static HashSet<uint> swallowed = new HashSet<uint>();
  static long firstT = 0, lastT = 0;
  static System.Windows.Forms.Timer timer;
  const int GAP_MS = 45;     // أقصى فاصل بين حرفين ليُعدّ مسحاً
  const int FIRST_MS = 40;   // مدة احتجاز أول حرف بانتظار الحرف الثاني
  const int END_MS = 70;     // بعد آخر حرف بانتظار Enter
  const int MIN_LEN = 4, MAX_LEN = 64;

  static IntPtr Next(IntPtr w, IntPtr l) { return CallNextHookEx(hook, 0, w, l); }

  // إعادة ضغطة حقيقية (مفتاح + Shift إن لزم) ليترجمها التطبيق الهدف بلغة الإدخال الحالية عنده.
  // لا نحقن حروف Unicode جاهزة: بعض التطبيقات تقرؤها خطأً فتظهر الحروف العربية رموزاً لاتينية.
  static void Replay(uint vk, bool shift) {
    bool physShift = (GetKeyState(0x10) & 0x8000) != 0;
    bool toggle = shift != physShift;
    List<INPUT> l = new List<INPUT>();
    INPUT i;
    if (toggle) { i = new INPUT(); i.type = 1; i.u.ki.vk = 0x10; i.u.ki.sc = (ushort)MapVirtualKey(0x10, 0); if (!shift) i.u.ki.fl = 0x2; l.Add(i); }
    i = new INPUT(); i.type = 1; i.u.ki.vk = (ushort)vk; i.u.ki.sc = (ushort)MapVirtualKey(vk, 0); l.Add(i);
    i = new INPUT(); i.type = 1; i.u.ki.vk = (ushort)vk; i.u.ki.sc = (ushort)MapVirtualKey(vk, 0); i.u.ki.fl = 0x2; l.Add(i);
    if (toggle) { i = new INPUT(); i.type = 1; i.u.ki.vk = 0x10; i.u.ki.sc = (ushort)MapVirtualKey(0x10, 0); if (shift) i.u.ki.fl = 0x2; l.Add(i); }
    SendInput((uint)l.Count, l.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }
  static void SendVk(uint vk) {
    INPUT[] a = new INPUT[2];
    a[0].type = 1; a[0].u.ki.vk = (ushort)vk;
    a[1].type = 1; a[1].u.ki.vk = (ushort)vk; a[1].u.ki.fl = 0x2;
    SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
  }

  // إعادة الحروف المحتجزة للتطبيق بالترتيب (كتابة عادية وليست مسحاً)
  static void Flush() {
    StopTimer();
    if (held.Count == 0) return;
    uint[] vs = heldVk.ToArray();
    bool[] shs = heldSh.ToArray();
    held.Clear(); heldVk.Clear(); heldSh.Clear();
    for (int n = 0; n < vs.Length; n++) Replay(vs[n], shs[n]);
  }

  static void StopTimer() { if (timer != null) timer.Stop(); }
  static void StartTimer(int ms) {
    if (timer == null) {
      timer = new System.Windows.Forms.Timer();
      timer.Tick += delegate { timer.Stop(); Flush(); };
    }
    timer.Stop(); timer.Interval = ms; timer.Start();
  }

  static char ToChar(KB k) {
    byte[] st = new byte[256];
    if ((GetKeyState(0x10) & 0x8000) != 0) st[0x10] = 0x80;
    if ((GetKeyState(0x14) & 1) != 0) st[0x14] = 1;
    uint pid; uint tid = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    StringBuilder sb = new StringBuilder(8);
    int r = ToUnicodeEx(k.vk, k.sc, st, sb, 8, 0x4, GetKeyboardLayout(tid));
    return (r == 1 && sb[0] >= 32) ? sb[0] : '\0';
  }

  static IntPtr Cb(int n, IntPtr w, IntPtr l) {
    if (n < 0) return CallNextHookEx(hook, n, w, l);
    try {
      KB k = (KB)Marshal.PtrToStructure(l, typeof(KB));
      if ((k.fl & 0x10) != 0) return CallNextHookEx(hook, n, w, l);   // مُرسَل برمجياً (إعادتنا أو برنامج آخر)
      int m = w.ToInt32();
      bool down = (m == 0x100 || m == 0x104);
      if (!down) {
        if (swallowed.Remove(k.vk)) return (IntPtr)1;
        return CallNextHookEx(hook, n, w, l);
      }
      if (!enabled) { if (held.Count > 0) Flush(); return CallNextHookEx(hook, n, w, l); }

      bool ctrl = (GetKeyState(0x11) & 0x8000) != 0, alt = (GetKeyState(0x12) & 0x8000) != 0;
      if (ctrl || alt || m == 0x104) { if (held.Count > 0) { Flush(); } return CallNextHookEx(hook, n, w, l); }
      // مفاتيح التعديل لا تقطع الاحتجاز
      if (k.vk == 0x10 || k.vk == 0xA0 || k.vk == 0xA1 || k.vk == 0x14) return CallNextHookEx(hook, n, w, l);

      long t = sw.ElapsedMilliseconds;

      if (k.vk == 0x0D) {
        if (held.Count == 0) return CallNextHookEx(hook, n, w, l);
        bool fast = held.Count >= MIN_LEN && held.Count <= MAX_LEN && ((lastT - firstT) / (double)Math.Max(1, held.Count - 1)) <= GAP_MS;
        StopTimer();
        if (fast) {
          StringBuilder o = new StringBuilder("S ");
          for (int i = 0; i < held.Count; i++) { if (i > 0) o.Append(','); o.Append((int)held[i]); }
          held.Clear(); heldVk.Clear(); heldSh.Clear();
          swallowed.Add(0x0D);
          Console.Out.WriteLine(o.ToString());
          return (IntPtr)1;
        }
        // ليس مسحاً: نعيد الحروف ثم Enter بنفس الترتيب
        swallowed.Add(0x0D);
        Flush();
        SendVk(0x0D);
        return (IntPtr)1;
      }

      char ch = ToChar(k);
      if (ch == '\0') {   // مفتاح غير قابل للطباعة (Backspace, Tab, أسهم...)
        if (held.Count > 0) { swallowed.Add(k.vk); Flush(); SendVk(k.vk); return (IntPtr)1; }
        return CallNextHookEx(hook, n, w, l);
      }

      if (held.Count == 0) {
        held.Add(ch); heldVk.Add(k.vk); heldSh.Add((GetKeyState(0x10) & 0x8000) != 0); firstT = t; lastT = t;
        swallowed.Add(k.vk);
        StartTimer(FIRST_MS);
        return (IntPtr)1;
      }
      if (t - lastT > GAP_MS) {   // فاصل طويل: السابق كتابة عادية
        Flush();
        held.Add(ch); heldVk.Add(k.vk); heldSh.Add((GetKeyState(0x10) & 0x8000) != 0); firstT = t; lastT = t;
        swallowed.Add(k.vk);
        StartTimer(FIRST_MS);
        return (IntPtr)1;
      }
      if (held.Count >= MAX_LEN) { Flush(); return CallNextHookEx(hook, n, w, l); }
      held.Add(ch); heldVk.Add(k.vk); heldSh.Add((GetKeyState(0x10) & 0x8000) != 0); lastT = t;
      swallowed.Add(k.vk);
      StartTimer(END_MS);
      return (IntPtr)1;
    } catch {
      try { Flush(); } catch { }
      return CallNextHookEx(hook, n, w, l);
    }
  }

  public static void Run() {
    // أوامر من البرنامج: E 1 (تفعيل الاعتراض) / E 0 (إيقافه)، وعند انقطاع القناة ينتهي المساعد
    Thread th = new Thread(delegate () {
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        if (line.StartsWith("E 1")) enabled = true;
        else if (line.StartsWith("E 0")) enabled = false;
      }
      Environment.Exit(0);
    });
    th.IsBackground = true; th.Start();
    hook = SetWindowsHookEx(13, proc, GetModuleHandle(Process.GetCurrentProcess().MainModule.ModuleName), 0);
    if (hook == IntPtr.Zero) { Console.Out.WriteLine("X hook_failed"); return; }
    Console.Out.WriteLine("R ready");
    Application.Run();
  }
}
`;

function buildScript() {
  const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
${CS}
'@
[KH]::Run()
`;
  return Buffer.from(ps, 'utf16le').toString('base64');
}

export function createBackgroundScanner({ onCode, onStatus }) {
  let child = null;
  let wantEnabled = false;   // هل المستخدم فعّل الميزة
  let intercept = false;     // هل الاعتراض يعمل الآن (يتوقف عند تركيز البرنامج)
  let ready = false;
  let buf = '';

  const send = (line) => { try { child?.stdin?.write(line + '\n'); } catch { /* ignore */ } };
  const apply = () => send(intercept && wantEnabled ? 'E 1' : 'E 0');

  function start() {
    if (process.platform !== 'win32' || child) return false;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', buildScript()], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (e) {
      child = null;
      onStatus?.({ ok: false, error: String(e && e.message || e) });
      return false;
    }
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line.startsWith('S ')) {
          const code = line.slice(2).split(',').map((n) => String.fromCharCode(parseInt(n, 10))).join('');
          if (code) onCode(code);
        } else if (line.startsWith('R ')) {
          ready = true; apply(); onStatus?.({ ok: true });
        } else if (line.startsWith('X ')) {
          onStatus?.({ ok: false, error: line.slice(2) });
        }
      }
    });
    let errBuf = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { errBuf = (errBuf + d).slice(-400); });
    child.on('exit', () => {
      const failed = !ready;
      child = null; ready = false; buf = '';
      if (failed && wantEnabled) onStatus?.({ ok: false, error: errBuf || 'helper_exited' });
    });
    return true;
  }

  function stop() {
    if (!child) return;
    try { send('E 0'); child.stdin.end(); } catch { /* ignore */ }
    setTimeout(() => { try { child && child.kill(); } catch { /* ignore */ } }, 500);
  }

  return {
    setEnabled(v) {
      wantEnabled = !!v;
      if (wantEnabled) { if (!child) start(); else apply(); }
      else { apply(); stop(); }
    },
    /** تُستدعى عند تركيز/فقدان تركيز نوافذ البرنامج: لا نعترض الإدخال وهو يعمل أمامك */
    setAppFocused(focused) { intercept = !focused; if (ready) apply(); },
    stop,
    isEnabled: () => wantEnabled,
  };
}

// نافذة الإشعار الصغيرة: دائمة الظهور فوق التطبيقات، لا تأخذ التركيز ولا تلتقط النقر، وتتلاشى تدريجياً
const OVERLAY_HTML = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;overflow:hidden;font-family:'Segoe UI',Tahoma,sans-serif}
#c{position:absolute;right:8px;top:8px;width:300px;box-sizing:border-box;padding:10px 14px;border-radius:14px;color:#fff;
background:rgba(16,24,40,.92);border-right:6px solid #10b981;box-shadow:0 8px 24px rgba(0,0,0,.35);
opacity:0;transform:translateX(30px)}
#c.bad{border-right-color:#ef4444}
#t{font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#s{font-size:12px;opacity:.8;margin-top:3px}
#c.show{animation:in .22s ease-out forwards,out 1.4s ease-in 2.3s forwards}
@keyframes in{to{opacity:1;transform:none}}
@keyframes out{from{opacity:1}to{opacity:0}}
</style></head><body><div id="c"><div id="t"></div><div id="s"></div></div>
<script>
function show(p){var c=document.getElementById('c');c.className='';void c.offsetWidth;
document.getElementById('t').textContent=p.title||'';document.getElementById('s').textContent=p.sub||'';
c.className=(p.ok===false?'bad ':'')+'show';}
</script></body></html>`;

export function createScanOverlay({ BrowserWindow, screen }) {
  let win = null;
  let hideTimer = null;
  let loaded = false;

  function ensure() {
    if (win && !win.isDestroyed()) return win;
    win = new BrowserWindow({
      width: 330, height: 100, show: false, frame: false, transparent: true, resizable: false,
      focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, thickFrame: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    loaded = false;
    win.webContents.once('did-finish-load', () => { loaded = true; });
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(OVERLAY_HTML));
    win.on('closed', () => { win = null; loaded = false; });
    return win;
  }

  function place(w) {
    try {
      const wa = screen.getPrimaryDisplay().workArea;
      w.setBounds({ x: wa.x + wa.width - 330, y: wa.y + Math.round(wa.height * 0.3), width: 330, height: 100 });
    } catch { /* ignore */ }
  }

  async function show(payload) {
    const w = ensure();
    for (let i = 0; i < 40 && !loaded; i++) await new Promise((r) => setTimeout(r, 50));
    if (!win || win.isDestroyed()) return;
    place(w);
    w.showInactive();
    try { await w.webContents.executeJavaScript('show(' + JSON.stringify({ ok: payload.ok !== false, title: String(payload.title || '').slice(0, 80), sub: String(payload.sub || '').slice(0, 80) }) + ')'); } catch { /* ignore */ }
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { try { if (win && !win.isDestroyed()) win.hide(); } catch { /* ignore */ } }, 4000);
  }

  return { show, destroy() { try { win && !win.isDestroyed() && win.destroy(); } catch { /* ignore */ } } };
}

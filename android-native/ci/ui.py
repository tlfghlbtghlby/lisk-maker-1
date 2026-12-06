#!/usr/bin/env python3
"""أدوات صغيرة لاختبار الواجهة على المحاكي عبر adb + uiautomator (بلا تبعيات)."""
import re, subprocess, sys, time, xml.etree.ElementTree as ET

def sh(*a, check=False):
    return subprocess.run(list(a), capture_output=True, text=True, check=check).stdout

def dump():
    for _ in range(5):
        sh('adb', 'shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
        x = sh('adb', 'exec-out', 'cat', '/sdcard/ui.xml')
        if x.strip().startswith('<?xml') or x.strip().startswith('<hierarchy'):
            try:
                return ET.fromstring(x[x.index('<hierarchy'):])
            except Exception:
                pass
        time.sleep(1)
    return None

def center(node):
    m = re.findall(r'\d+', node.get('bounds', ''))
    if len(m) != 4:
        return None
    x1, y1, x2, y2 = map(int, m)
    return (x1 + x2) // 2, (y1 + y2) // 2

def nodes(root):
    return list(root.iter('node')) if root is not None else []

def tap_text(text, contains=True):
    root = dump()
    for n in nodes(root):
        t = (n.get('text') or '') + ' ' + (n.get('content-desc') or '')
        if (text in t) if contains else (t.strip() == text):
            c = center(n)
            if c:
                sh('adb', 'shell', 'input', 'tap', str(c[0]), str(c[1]))
                return True
    return False

def edits():
    return [n for n in nodes(dump()) if n.get('class') == 'android.widget.EditText']

def type_into(i, value):
    e = edits()
    if len(e) <= i:
        return False
    c = center(e[i])
    sh('adb', 'shell', 'input', 'tap', str(c[0]), str(c[1]))
    time.sleep(0.5)
    sh('adb', 'shell', 'input', 'text', value.replace(' ', '%s'))
    return True

def texts():
    return [((n.get('text') or n.get('content-desc') or '').strip()) for n in nodes(dump()) if (n.get('text') or n.get('content-desc'))]

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'tap':
        print('ok' if tap_text(sys.argv[2]) else 'missing')
    elif cmd == 'type':
        print('ok' if type_into(int(sys.argv[2]), sys.argv[3]) else 'missing')
    elif cmd == 'texts':
        print(' | '.join(t for t in texts() if t))

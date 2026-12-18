src = open('/home/claude/vc/print.html').read()
head = open('/home/claude/app_parts/head.html').read()
body = open('/home/claude/app_parts/body.html').read()
appjs = open('/home/claude/app_parts/app.js').read()
scripts = src[src.index('<script src="stage.js'):]
def rep(s, a, b, cnt=1):
    assert s.count(a) == cnt, (a[:80], s.count(a)); return s.replace(a, b)
scripts = rep(scripts, '<script src="slicer.js?v=0.4"></script>', '<script src="slicer.js?v=0.4"></script>\n<script src="pm100.js?v=1.1"></script>')
scripts = rep(scripts, "const VERSION = 'print.html v0.4.1';", "const VERSION = 'app.html v0.1';")
scripts = rep(scripts, "$('ver').textContent = 'print ' + VERSION.replace('print.html ', '');", "$('ver').textContent = 'v' + VERSION.replace('app.html v', '');")
scripts = rep(scripts, "$('btnSt').textContent = stage && stage.connected ? 'Disconnect stage' : 'Connect stage';", "$('btnSt').textContent = stage && stage.connected ? 'Disconnect' : 'Connect';")
scripts = rep(scripts, "  const send = (m, transfer) => { if (!out || out.closed) return false; out.postMessage(Object.assign({ __vam: 1 }, m), '*', transfer || []); return true; };",
"""  // MON mirrors what the projector window is told to draw (app.html: monitor, pixel art, power-meter tags)
  const MON = { scene: { kind: 'black' }, x0: 0, y0: 0, mirror: false };
  function monNote(m) {
    switch (m.type) {
      case 'black': case 'abort': MON.scene = { kind: 'black' }; break;
      case 'geom': MON.scene = { kind: 'geom', g: m.g }; break;
      case 'pattern': MON.scene = { kind: 'pattern', gray: m.gray, rect: m.rect }; break;
      case 'still': MON.scene = { kind: 'still', k: m.k }; break;
      case 'print': MON.scene = { kind: 'print', dir: m.dir, offset: m.offset, ang0: m.ang0 }; MON.mirror = !!m.mirror; break;
      case 'sino': MON.x0 = m.x0; MON.y0 = m.y0; MON.mirror = !!m.mirror; break;
      case 'mirror': MON.mirror = !!m.mirror; break;
    }
  }
  const send = (m, transfer) => { monNote(m); if (!out || out.closed) return false; out.postMessage(Object.assign({ __vam: 1 }, m), '*', transfer || []); return true; };""")
scripts = rep(scripts, "    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag) || running) return;",
                       "    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag) || running || document.body.dataset.tab !== 'cal') return;")
scripts = rep(scripts, "  setSimple(store.get('simple', true)); sizeFields(); renderPatInfo();\n}",
                       appjs + "\n  sizeFields(); renderPatInfo(); appInit();\n}")
out = head + body + scripts
open('/home/claude/vc/app.html', 'w').write(out)
i = out.index("<script>\n'use strict';"); j = out.index('</script>', i); open('/tmp/a.js', 'w').write(out[i + 8:j])
print(len(out))

"""Calibrate tab, every configuration, in demo mode (../demo.js). Compares the pixels of the projector window with what
was asked for and with the Projector monitor. Local server on :8766 serving the repo.
  python3 dev/test_calib.py            everything except the slow background test
  (the hidden projector window is in test_hidden.mjs)"""
import asyncio, sys, io, base64, itertools, csv
from PIL import Image, ImageChops, ImageStat
from playwright.async_api import async_playwright
BASE = "http://localhost:8766/"
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
fails = []; n_ok = 0
def check(c, what):
    global n_ok
    if c: n_ok += 1
    else: fails.append(what); print("  FAIL", what, flush=True)
def sec(t): print("==", t, flush=True)

async def png(pg, sel):
    d = await pg.evaluate("s => document.querySelector(s).toDataURL('image/png')", sel)
    return Image.open(io.BytesIO(base64.b64decode(d.split(",")[1]))).convert("L")
async def txt(pg, s): return (await pg.evaluate("s => document.querySelector(s).textContent", s)).strip()
async def setv(pg, s, v):
    await pg.evaluate("([s,v]) => { const e = document.querySelector(s); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); }", [s, v])
async def click(pg, s): await pg.evaluate("s => document.querySelector(s).click()", s)
async def msgs(pg): return await txt(pg, "#msgs")
async def clearmsgs(pg): await pg.evaluate("document.getElementById('msgs').innerHTML=''")
async def wait(pg, ms): await pg.wait_for_timeout(ms)

async def fresh(b, **kw):
    ctx = await b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True, **kw)
    await ctx.add_init_script("try { localStorage.setItem('vamdemo.qsSeen','1'); localStorage.setItem('vamdemo.tab','\"cal\"'); } catch (e) {}")
    pg = await ctx.new_page(); pg.errs = []
    pg.on("pageerror", lambda e: pg.errs.append(str(e)))
    await pg.goto(BASE + "?demo=1"); await wait(pg, 1800)
    return ctx, pg
async def connect(pg):
    for x in ("#btnPmConn", "#btnHid"): await click(pg, x)
    await wait(pg, 3500)
async def openwin(ctx, pg):
    async with ctx.expect_page() as pi: await click(pg, "#btnOpen")
    o = await pi.value; await o.wait_for_load_state(); await wait(pg, 1300); return o

def expect_rect(W, H, gray, r):
    im = Image.new("L", (W, H), 0)
    x0, y0, x1, y1 = max(0, r[0]), max(0, r[1]), min(W, r[0] + r[2]), min(H, r[1] + r[3])
    if x1 > x0 and y1 > y0: im.paste(gray, (x0, y0, x1, y1))
    return im
def same(a, b): return a.size == b.size and ImageChops.difference(a, b).getbbox() is None
async def mon_matches(pg, out):
    m = await png(pg, "#mon"); W, H = out.size
    sc = min(m.width / W, m.height / H); dw, dh = round(W * sc), round(H * sc)
    x, y = (m.width - dw) // 2, (m.height - dh) // 2
    a = m.crop((x, y, x + dw, y + dh)); return ImageStat.Stat(ImageChops.difference(a, out.resize((dw, dh), Image.BOX))).mean[0]

async def patterns(b):
    sec("test pattern: every shape x gray x screen x target, pixel by pixel")
    ctx, pg = await fresh(b); await connect(pg); o = await openwin(ctx, pg)
    await click(pg, "#btnTp")
    for res, tgt in itertools.product(["912x1140", "1280x800"], repeat=2):
        W, H = map(int, res.split("x"))
        await setv(pg, "#dRes", res); await setv(pg, "#gTarget", tgt); await wait(pg, 900)
        g = {k: float(await pg.input_value("#" + k)) for k in ("gCx", "gW", "gTop", "gBot")}
        band = (round(g["gCx"] - g["gW"] / 2), int(g["gTop"]), int(g["gW"]), int(g["gBot"] - g["gTop"] + 1))
        for shape in ("full", "band", "rect"):
            rects = [(394, 400, 200, 200), (0, 0, 10, 10), (W - 20, H - 20, 20, 20), (100, 700, 300, 90), (-50, -50, 100, 100)] if shape == "rect" else [None]
            for r in rects:
                await setv(pg, "#tpShape", shape)
                if r:
                    for k, v in zip(("tpX", "tpY", "tpW", "tpH"), r): await setv(pg, "#" + k, str(v))
                for gray in (0, 1, 16, 128, 247, 255) if r in (None, rects[0]) else (247,):
                    await setv(pg, "#tpGray", str(gray)); await wait(pg, 230)
                    im = await png(o, "#out"); q = r or ((0, 0, W, H) if shape == "full" else band)
                    tag = f"{shape}{r or ''} gray {gray}, screen {res}, target {tgt}"
                    check(same(im, expect_rect(W, H, gray, q)), "projector pixels: " + tag + f" (window canvas {im.size})")
                    d = await mon_matches(pg, im); check(d < 4, f"monitor differs from projector ({d:.1f}): " + tag)
                    check(("vial band" if shape == "band" else "rectangle" if r else "full field") in await txt(pg, "#monInfo") or gray < 0, "monitor caption: " + tag + " → " + await txt(pg, "#monInfo"))
    await click(pg, "#btnTp"); await wait(pg, 300)
    check((await png(o, "#out")).getbbox() is None, "stop test pattern → black")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def alignment(b):
    sec("image alignment: style x gray x target, fields, arrow keys")
    ctx, pg = await fresh(b); await connect(pg); o = await openwin(ctx, pg)
    await click(pg, "#btnGeomShow")
    for res in ("912x1140", "1280x800"):
        await setv(pg, "#dRes", res); await setv(pg, "#gTarget", res); await wait(pg, 900)
        styles = await pg.evaluate("[...document.querySelectorAll('#gStyle option')].map(o=>o.value)")
        for st, gr in itertools.product(styles, (20, 60, 255)):
            await setv(pg, "#gStyle", st); await setv(pg, "#gGray", str(gr)); await wait(pg, 230)
            im = await png(o, "#out")
            check(im.getextrema()[1] == gr, f"alignment {st} gray {gr} {res}: max on projector {im.getextrema()[1]}")
            bb = im.getbbox(); top, bot = int(await pg.input_value("#gTop")), int(await pg.input_value("#gBot"))
            check(bb and bb[1] == top and bb[3] == bot + 1, f"alignment {st} {res}: rows {bb} vs {top}-{bot}")
            check(await mon_matches(pg, im) < 12, f"alignment {st} {gr} {res}: monitor differs")
        await pg.evaluate("document.activeElement.blur()")
        for key, f, d in (("ArrowRight", "gCx", 1), ("ArrowLeft", "gCx", -1), ("Shift+ArrowRight", "gW", 1), ("Shift+ArrowLeft", "gW", -1), ("ArrowDown", "gTop", 1), ("ArrowUp", "gTop", -1), ("Shift+ArrowDown", "gBot", 1), ("Shift+ArrowUp", "gBot", -1), ("Alt+ArrowRight", "gCx", 10), ("Alt+ArrowLeft", "gCx", -10)):
            a = float(await pg.input_value("#" + f)); await pg.keyboard.press(key)
            check(float(await pg.input_value("#" + f)) == a + d, f"key {key} → {f} {d:+d}")
    await click(pg, "#btnTp"); await wait(pg, 300)
    check("Project" in await txt(pg, "#btnGeomShow"), "test pattern switches alignment off")
    await click(pg, "#btnGeomShow"); await wait(pg, 200)
    check("Show" in await txt(pg, "#btnTp"), "alignment switches test pattern off")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def windowlife(b):
    sec("projector window: not open, opened late, reloaded, closed, controller reloaded")
    ctx, pg = await fresh(b); await connect(pg)
    await setv(pg, "#tpShape", "band"); await setv(pg, "#tpGray", "200")
    for btn in ("#btnTp", "#btnGeomShow"):
        await click(pg, btn); await wait(pg, 400)
        check("on" not in (await pg.get_attribute(btn, "class") or "").split(), f"{btn} without a window must not claim to project")
        check((await png(pg, "#mon")).getextrema()[1] < 60, f"{btn} without a window: monitor must be black")
        if "on" in (await pg.get_attribute(btn, "class") or "").split(): await click(pg, btn)
    o = await openwin(ctx, pg); await click(pg, "#btnTp"); await wait(pg, 400)
    check((await png(o, "#out")).getextrema()[1] == 200, "pattern shown")
    await o.reload(); await wait(pg, 1500)
    check((await png(o, "#out")).getextrema()[1] == 200, "projector window reloaded: pattern must come back (monitor says it is on)")
    await click(pg, "#btnOpen"); await wait(pg, 1800)
    check((await png(o, "#out")).getextrema()[1] == 200, "Open window pressed again: pattern must come back")
    await pg.reload(); await wait(pg, 2500)
    check((await png(o, "#out")).getbbox() is None, "controller reloaded: projector must be black like the monitor says")
    await click(pg, "#btnTp"); await wait(pg, 500); await click(pg, "#btnLedOn"); await wait(pg, 600)
    await clearmsgs(pg); await o.close(); await wait(pg, 1500)
    check("on" not in (await pg.get_attribute("#btnTp", "class") or "").split(), "window closed: test pattern button resets")
    check("closed" in await msgs(pg), "window closed with UV on: a message says so")
    check("not open" in await txt(pg, "#monInfo"), "monitor caption says window not open: " + await txt(pg, "#monInfo"))
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def modes(b):
    sec("projector mode: pattern / video, every place that shows it")
    ctx, pg = await fresh(b); await connect(pg)
    async def places(): return {k: await txt(pg, k) for k in ("#projMini", "#projNote", "#pMode", "#sbMode")}
    for btn, m, other in (("#btnPat", "pattern", "video"), ("#btnVid", "video", "pattern"), ("#btnPat", "pattern", "video")):
        await click(pg, btn); await wait(pg, 2200)
        for k, v in (await places()).items(): check(m in v and (other + " mode") not in v.replace("Switch to pattern mode", ""), f"{btn}: {k} shows '{v}'")
    o = await openwin(ctx, pg)
    await setv(pg, "#dRes", "1280x800"); await wait(pg, 3500)
    check("1280" in await txt(pg, "#pIn"), "screen resolution changed: Input line follows: " + await txt(pg, "#pIn"))
    check("912" in await txt(pg, "#projNote"), "pattern mode on a 1280x800 screen is flagged: " + await txt(pg, "#projNote"))
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def auto(b):
    sec("pattern mode by itself")
    ctx, pg = await fresh(b); note = lambda: txt(pg, "#projNote")
    await click(pg, "#btnHid"); await wait(pg, 3500)
    check("pattern mode" in await note() and "LED off" in await txt(pg, "#projMini"), "Connect → pattern mode, UV off: " + await note())
    await click(pg, "#btnVid"); await wait(pg, 1500); await pg.evaluate("VamDemo.setPlugged('proj',false)"); await wait(pg, 500)
    await pg.evaluate("VamDemo.setPlugged('proj',true)"); await wait(pg, 5000); check("video mode" in await note(), "video chosen by hand is kept after replug: " + await note())
    await ctx.close()
    ctx, pg = await fresh(b)                                             # device allowed earlier: connects while the page opens
    await setv(pg, "#dRes", "1280x800"); await click(pg, "#btnHid"); await wait(pg, 3000)
    check("video mode" in await txt(pg, "#projNote") and "912" in await txt(pg, "#projNote"), "1280x800: stays in video and says what is missing: " + await txt(pg, "#projNote"))
    o = await openwin(ctx, pg); await setv(pg, "#dRes", "912x1140"); await wait(pg, 5500)
    check("pattern mode" in await txt(pg, "#sbMode"), "resolution corrected later → pattern mode by itself")
    await ctx.close()
    ctx = await b.new_context()
    await ctx.route("**/demo.js*", lambda r: r.fulfill(body=open("demo.js").read().replace("validate: 0, granted: false", "validate: 0, granted: true"), content_type="text/javascript"))
    pg = await ctx.new_page(); await pg.goto(BASE + "?demo=1"); await wait(pg, 5000)
    check("pattern mode" in await txt(pg, "#projNote") and "LED off" in await txt(pg, "#projMini"), "page opened with a known projector → pattern mode, no click: " + await txt(pg, "#projNote"))
    await ctx.close()

async def fields(b):
    sec("odd values in the boxes")
    ctx, pg = await fresh(b); await connect(pg); o = await openwin(ctx, pg); await click(pg, "#btnTp"); await setv(pg, "#tpShape", "full")
    for v, want in (("300", 255), ("-5", 0), ("", 0), ("127.6", 128)):
        await setv(pg, "#tpGray", v); await wait(pg, 200)
        check((await png(o, "#out")).getextrema()[1] == want, f"gray '{v}' → {want}")
    await setv(pg, "#tpGray", "200"); await setv(pg, "#tpShape", "rect")
    for vals, what in (((2000, 0, 50, 50), "off screen"), ((10, 10, 0, 50), "zero width"), ((400, 400, -100, 50), "negative width")):
        for k, v in zip(("tpX", "tpY", "tpW", "tpH"), vals): await setv(pg, "#" + k, str(v))
        await wait(pg, 200)
        check((await png(o, "#out")).getbbox() is None and "nothing" in await txt(pg, "#tpInfo"), f"rectangle {what}: black and says so: " + await txt(pg, "#tpInfo"))
    await setv(pg, "#tpShape", "band")
    for k in ("gW", "gCx", "gTop", "gBot"):
        old = await pg.input_value("#" + k); await setv(pg, "#" + k, ""); await wait(pg, 200)
        t = await txt(pg, "#gDerived"); check("Infinity" not in t and "NaN" not in t, f"{k} empty: derived sizes '{t[:60]}'")
        await setv(pg, "#" + k, old)
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def sweeps(b):
    sec("gray curve")
    ctx, pg = await fresh(b); await connect(pg); o = await openwin(ctx, pg)
    async def cfg(lv, h=1.2, g=0.6, s=0.4):
        for k, v in (("swLevels", lv), ("swHold", h), ("swGap", g), ("swSettle", s)): await setv(pg, "#" + k, str(v))
    async def run(maxs=40):
        await clearmsgs(pg); await click(pg, "#btnSweep"); await wait(pg, 300)
        for _ in range(maxs * 5):
            if not await pg.evaluate("document.getElementById('btnSweep').disabled"): break
            await wait(pg, 200)
    async def table(): return await pg.evaluate("[...document.querySelectorAll('#gcTable tbody tr')].map(r=>[...r.cells].map(c=>c.textContent))")
    for mode, lo, hi in (("#btnPat", .46, .54), ("#btnVid", .17, .27)):
        await click(pg, mode); await wait(pg, 2200)
        for shape in ("full", "band", "rect"):
            await setv(pg, "#tpShape", shape)
            for k, v in zip(("tpX", "tpY", "tpW", "tpH"), (394, 400, 200, 200)): await setv(pg, "#" + k, str(v))
            await cfg("0, 128, 255"); await run(); t = await table()
            check(len(t) == 3 and lo < float(t[1][6]) < hi, f"sweep {mode} {shape}: {t}")
            await wait(pg, 500); check("LED off" in await txt(pg, "#projMini"), "LED off after sweep")
            check((await png(o, "#out")).getbbox() is None, "black after sweep")
    async with pg.expect_download() as di: await click(pg, "#btnGcCsv")
    rows = list(csv.DictReader(open(await (await di.value).path()))); check(len(rows) == 3 and rows[0]["projector_mode"] == "video", "CSV rows and mode")
    for bad in ("", "abc"):
        await cfg(bad); await run(5); check("Check the levels" in await msgs(pg), f"levels '{bad}' refused")
    await cfg("0, 300, x, 255"); await run(); check("300" in await msgs(pg), "invalid levels are named, not dropped silently")
    await cfg("255", h=1, s=2); await run(5); check("Settle" in await msgs(pg), "settle >= hold refused")
    await cfg("0,255", s=0); await run(); check(len(await table()) == 2, "settle 0")
    await cfg("128"); await run(); t = await table(); check(len(t) == 1 and t[0][6] == "" , "no 255 level: relative column empty")
    check(not pg.errs, "page errors after no-255 sweep: " + str(pg.errs[:3]))
    # reload on another tab then open Calibrate: curve must be drawn
    await cfg("0,128,255"); await run()
    await pg.evaluate("localStorage.setItem('vamdemo.tab','\"print\"')")
    await click(pg, ".tab[data-tab=print]"); await click(pg, ".tab[data-tab=cal]"); await wait(pg, 400)
    check((await png(pg, "#gcurve")).getbbox() is not None, "curve drawn after switching tabs")
    # stop / Esc
    await cfg("50,100,150,200,255", h=3); await click(pg, "#btnSweep"); await wait(pg, 1500); await click(pg, "#btnSweepStop"); await wait(pg, 1200)
    check("LED off" in await txt(pg, "#projMini") and (await png(o, "#out")).getbbox() is None, "Stop: black, LED off")
    # interrupted by lost devices
    for what, js, back in (("meter unplugged", "VamDemo.setPlugged('pm',false)", "VamDemo.setPlugged('pm',true)"), ("projector USB unplugged", "VamDemo.setPlugged('proj',false)", "VamDemo.setPlugged('proj',true)"), ("LEDs switched off by hand", "document.getElementById('btnLedOff').click()", "0"), ("Force black", "document.getElementById('btnBlack').click()", "0")):
        await cfg("50,100,150,200", h=2); await clearmsgs(pg); await click(pg, "#btnSweep"); await wait(pg, 1500); await pg.evaluate(js); await wait(pg, 2500)
        still = await pg.evaluate("document.getElementById('btnSweep').disabled"); m = await msgs(pg)
        check(not still and "sweep stopped" in m.lower(), f"sweep, {what}: must stop and say why ({'still running' if still else m[:120]})")
        await click(pg, "#btnSweepStop"); await wait(pg, 1200); await pg.evaluate(back); await wait(pg, 3500)
    await cfg("50,100,150,200", h=2); await clearmsgs(pg); await click(pg, "#btnSweep"); await wait(pg, 1500); await o.close(); await wait(pg, 2500)
    check(not await pg.evaluate("document.getElementById('btnSweep').disabled") and "LED off" in await txt(pg, "#projMini"), "sweep, projector window closed: stops, LED off")
    await click(pg, "#btnSweepStop"); await wait(pg, 1200)
    # UV ticked but projector USB not connected
    o = await openwin(ctx, pg); await pg.evaluate("VamDemo.setPlugged('proj',false)"); await wait(pg, 500)
    await cfg("255"); await run(6); check("projector" in (await msgs(pg)).lower() and "finished" not in await msgs(pg), "sweep with 'UV LED on' but no projector USB: refused: " + (await msgs(pg))[:100])
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def main():
    which = sys.argv[1:] or ["patterns", "alignment", "windowlife", "modes", "auto", "fields", "sweeps"]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=ARGS)
        for w in which:
            try: await globals()[w](b)
            except Exception as e: check(False, f"{w} crashed: {type(e).__name__} {str(e)[:300]}")
        await b.close()
    print(f"\n{n_ok} ok, {len(fails)} failures"); sys.exit(1 if fails else 0)
asyncio.run(main())

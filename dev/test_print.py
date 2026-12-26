"""Print tab in demo mode (../demo.js): every slicing setting compared with independently computed shapes, projected pixels compared
with the sinogram, timed prints for every direction/mirror/offset/speed, and prints interrupted in every way.
  python3 dev/test_print.py [sections…] [--url http://localhost:8766/]     server on :8766 serving the repo"""
import asyncio, sys, io, os, base64, itertools, json, struct, tempfile
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright
args = sys.argv[1:]; BASE = "http://localhost:8766/"
if "--url" in args: i = args.index("--url"); BASE = args[i + 1]; del args[i:i + 2]
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
fails = []; n_ok = 0
def check(c, what):
    global n_ok
    if c: n_ok += 1
    else: fails.append(what); print("  FAIL", what[:330], flush=True)
def sec(t): print("==", t, flush=True)
TMP = tempfile.mkdtemp()

# ---------- parts ----------
def box(x0, x1, y0, y1, z0, z1):
    v = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    q = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return [t for a, b, c, d in q for t in ((v[a], v[b], v[c]), (v[a], v[c], v[d]))]
def ring(ro, ri, h, n=96):
    T = []; a = [2 * np.pi * i / n for i in range(n + 1)]
    for i in range(n):
        p = lambda r, k, z: (r * np.cos(a[k]), r * np.sin(a[k]), z)
        T += [(p(ro, i, 0), p(ro, i + 1, 0), p(ro, i + 1, h)), (p(ro, i, 0), p(ro, i + 1, h), p(ro, i, h))]
        if ri:
            T += [(p(ri, i, 0), p(ri, i + 1, h), p(ri, i + 1, 0)), (p(ri, i, 0), p(ri, i, h), p(ri, i + 1, h))]
            for z in (0, h): T += [(p(ro, i, z), p(ri, i, z), p(ro, i + 1, z)), (p(ri, i, z), p(ri, i + 1, z), p(ro, i + 1, z))]
        else:
            for z in (0, h): T += [((0, 0, z), p(ro, i, z), p(ro, i + 1, z))]
    return T
def stl(name, tris):
    p = f"{TMP}/{name}.stl"
    with open(p, "wb") as f:
        f.write(b"\0" * 80 + struct.pack("<I", len(tris)))
        for t in tris: f.write(struct.pack("<12fH", 0, 0, 0, *[c for v in t for c in v], 0))
    return p
# asymmetric in every axis: three separate boxes (no two orientations or mirror images look alike)
ASYM = [(0, 4, 0, 2, 0, 1), (0, 1, 0, 2, 1.2, 6), (3, 4, 0, .8, 1.2, 3)]
P = {"asym": stl("asym", [t for b in ASYM for t in box(*b)]), "cyl": stl("cyl", ring(2, 0, 5)), "tube": stl("tube", ring(2.5, 1.2, 5)), "wide": stl("wide", box(0, 20, 0, 3, 0, 2)), "tall": stl("tall", box(0, 1, 0, 1, 0, 40))}
UP = {"z": np.eye(3), "y": np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]]), "x": np.array([[0, 1, 0], [0, 0, 1], [1, 0, 0]])}
for k in "zyx": UP["-" + k] = np.diag([1, -1, -1]) @ UP[k]          # turned over about X
def mask(up, rot, scale, dx, dz, nxy, nz):
    """asym part, computed from its boxes (not from triangles): [row from top][y][x]"""
    c, s = np.cos(np.radians(rot)), np.sin(np.radians(rot)); M = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]) @ UP[up]
    cor = np.array([M @ (x, y, z) for b in ASYM for x in b[:2] for y in b[2:4] for z in b[4:]]); lo, hi = cor.min(0), cor.max(0)
    H = (hi[2] - lo[2]) * scale; h = (nxy - 1) / 2
    X, Y = (np.arange(nxy) - h) * dx, (np.arange(nxy) - h) * dx; Z = H - (np.arange(nz) + .5) * dz
    zz, yy, xx = np.meshgrid(Z, Y, X, indexing="ij")
    q = np.stack([xx / scale + (lo[0] + hi[0]) / 2, yy / scale + (lo[1] + hi[1]) / 2, zz / scale + lo[2]], -1) @ M     # M^-1 = M^T
    out = np.zeros(xx.shape, bool)
    for b in ASYM: out |= np.all([(q[..., i] >= b[2 * i]) & (q[..., i] <= b[2 * i + 1]) for i in range(3)], 0)
    return out, H, (hi - lo) * scale
def project(m, nA, shift, top):
    """row-parity aware parallel projection, own implementation (scipy)"""
    from scipy.ndimage import map_coordinates
    nz, n, _ = m.shape; R = (n - 1) / 2; out = np.zeros((nA, nz, n), np.float32); t = np.arange(n) - R
    for k in range(nA):
        a = 2 * np.pi * k / nA; c, s = np.cos(a), np.sin(a)
        for par in (0, 1):
            rows = np.arange(nz)[(np.arange(nz) + top) % 2 == par]
            u = np.arange(n) - R + (shift if par else 0); U, T = np.meshgrid(u, t, indexing="ij")
            for r in rows: out[k, r] = map_coordinates(m[r].astype(np.float32), [U * c + T * s + R, -U * s + T * c + R], order=1).sum(1)
    return out

# ---------- page helpers ----------
async def txt(pg, s): return (await pg.evaluate("s => document.querySelector(s).textContent", s)).strip()
async def setv(pg, s, v): await pg.evaluate("([s,v]) => { const e = document.querySelector(s); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); }", ["#" + s, v if isinstance(v, bool) else str(v)])
async def sets(pg, **k):
    for a, v in k.items(): await setv(pg, a, v)
async def click(pg, s): await pg.evaluate("s => document.getElementById(s).click()", s)
async def dis(pg, s): return await pg.evaluate("s => { const e = document.getElementById(s); return e.disabled || !!e.closest('fieldset:disabled'); }", s)
async def wait(pg, ms): await pg.wait_for_timeout(ms)
async def msgs(pg): return await txt(pg, "#msgs")
async def clearmsgs(pg): await pg.evaluate("document.getElementById('msgs').innerHTML=''")
async def png(pg, sel):
    d = await pg.evaluate("s => document.querySelector(s).toDataURL('image/png')", sel)
    return np.array(Image.open(io.BytesIO(base64.b64decode(d.split(",")[1]))).convert("L"))
SMALL = dict(gCx=456, gW=80, gTop=101, gBot=300, gD=9.5)
async def fresh(b, hw=True, small=True):
    ctx = await b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True)
    await ctx.add_init_script("try { localStorage.setItem('vamdemo.qsSeen','1') } catch (e) {}")
    pg = await ctx.new_page(); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e))); pg.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await pg.goto(BASE + "?demo=1"); await wait(pg, 1500)
    if small: await sets(pg, **SMALL)
    await sets(pg, oAngles=24, oMargin=0)
    if hw:
        for x in ("btnHid", "btnSt", "btnPmConn"): await click(pg, x)
        async with ctx.expect_page() as pi: await click(pg, "btnOpen")
        pg.o = await pi.value; await wait(pg, 4500)
    return ctx, pg
async def load(pg, name): await pg.set_input_files("#fStl", P.get(name, name)); await wait(pg, 350)
async def slic(pg, maxs=90):
    await wait(pg, 60); await clearmsgs(pg)
    if await dis(pg, "btnSlice"): await wait(pg, 300)
    if await dis(pg, "btnSlice"): return False
    await click(pg, "btnSlice")
    for _ in range(maxs * 10):
        m = await msgs(pg)
        if "Sliced" in m or "failed" in m or "refused" in m.lower() or "Cannot slice" in m: return "Sliced" in m
        await wait(pg, 100)
    return False
async def export(pg):
    async with pg.expect_download() as di: await click(pg, "btnExport")
    d = await di.value; f = await d.path(); z = np.load(f); m = {}
    for s in z["meta"]: k, v = str(s).split("=", 1); m[k] = json.loads(v)
    fr = np.rint(z["array"] * 255).astype(int).transpose(1, 2, 0)           # [angle][row][u]
    p = f"{TMP}/{len(os.listdir(TMP))}_{d.suggested_filename}"; os.link(f, p) if not os.path.exists(p) else None
    return fr, z["angles"], m, p
def corr(a, b): a = a - a.mean(); b = b - b.mean(); return float((a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum() + 1e-9))

# ---------- sections ----------
async def shapes(b):
    sec("up axis x size mode x position x rotation x screen: size, place and handedness against shapes computed from scratch")
    ctx, pg = await fresh(b); await load(pg, "asym"); await sets(pg, oFilter="none", oNorm="f1")
    pos = itertools.cycle(["center", "bottom", "top"]); rots = itertools.cycle([0, 30, 90, -75])
    for tgt in ("912x1140", "1280x800"):
        await sets(pg, dRes=tgt, gTarget=tgt); await sets(pg, **SMALL); await wait(pg, 2500)
        dia = tgt == "912x1140"; dx = 9.5 / 80; dz = dx / 2 if dia else dx; full = 200 * dz
        for up, (mode, val) in itertools.product(UP, [("height", 7), ("width", 5), ("auto", 0), ("fit", 0), ("scale", 1.3)]):
            po, rot = next(pos), next(rots); await sets(pg, oUp=up, oMode=mode, oPos=po, oRot=rot)
            if mode in ("height", "width"): await sets(pg, oSizeMm=val)
            if mode == "scale": await sets(pg, oScale=val)
            _, h1, d1 = mask(up, rot, 1, .5, .5, 3, 3)
            M = np.array([[np.cos(np.radians(rot)), -np.sin(np.radians(rot))], [np.sin(np.radians(rot)), np.cos(np.radians(rot))]])
            cor = np.array([M @ (UP[up] @ (x, y, z))[:2] for bb in ASYM for x in bb[:2] for y in bb[2:4] for z in bb[4:]]); cor -= (cor.max(0) + cor.min(0)) / 2; r1 = np.hypot(*cor.T).max()
            fit = min(4.75 / r1, full / h1); s = {"height": val / h1, "width": val / max(d1[:2]), "auto": min(1, fit), "fit": fit, "scale": val}[mode]
            tag = f"{tgt} up {up} {mode} {val or ''} {po} rot {rot}"
            if s > fit * 1.0001:
                check(not await slic(pg), tag + f": part too big ({2*r1*s:.1f} mm wide, {h1*s:.1f} tall) must be refused"); continue
            if not await slic(pg): check(False, tag + ": slicing failed: " + (await msgs(pg))[:150]); continue
            fr, ang, me, _ = await export(pg); nA, nz, nu = fr.shape
            check(abs(nz * dz - h1 * s) <= dz * .51, f"{tag}: height {nz*dz:.3f} mm, wanted {h1*s:.3f}")
            top = {"top": 101, "bottom": 301 - nz, "center": 101 + (200 - nz) // 2}[po]; check(me["top_row"] == top, f"{tag}: top row {me['top_row']} vs {top}")
            m, H, _ = mask(up, rot, s, dx, dz, nu, nz); ref = project(m, nA, .5 if dia else 0, top); c = corr(fr.astype(float), ref); check(c > .985, f"{tag}: frames vs computed projections {c:.3f}")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def bright(b):
    sec("pattern x brightness x gain x smoothing: gray levels; dose really lands on the part")
    ctx, pg = await fresh(b, hw=False); await sets(pg, oMode="height", oSizeMm=5)
    for part, filt in (("cyl", "binary"), ("cyl", "ramp"), ("tube", "ramp"), ("cyl", "none"), ("asym", "ramp")):
        await load(pg, part); await sets(pg, oFilter=filt); clip = {}
        for nm, gain, sm in itertools.product(["p99.5", "p99.9", "f1", "f0.6", "f0.4", "fc"], (1, .5), (3, 5, 1)):
            if (filt != "ramp" and sm != 3) or (filt == "binary" and nm != "f1") or (gain == .5 and sm == 5): continue
            await sets(pg, oNorm=nm, oNormC=.5, oGain=gain, oSmooth=sm); tag = f"{part} {filt} {nm} gain {gain} smooth {sm}"
            if not await slic(pg): check(False, tag + ": " + (await msgs(pg))[:150]); continue
            fr, ang, me, _ = await export(pg); mx = fr.max(); want = round(255 * gain)
            check(mx == want, f"{tag}: brightest gray {mx}, max gray setting says {want}")
            check(abs(me["gain"] - gain) < 1e-6 and (filt != "ramp" or me["smoothing_px"] == sm), tag + ": saved settings")
            if filt == "binary": check(set(np.unique(fr)) == {0, want}, tag + ": only two grays")
            if gain == 1 and nm == "p99.5" and filt == "ramp" and sm == 3:
                nA, nz, nu = fr.shape; R = (nu - 1) / 2; r = nz // 2; sh = .5 if (r + me["top_row"]) % 2 else 0; g = np.arange(nu) - R; X, Y = np.meshgrid(g, g); D = 0
                for k in range(nA): a = np.radians(ang[k]); D = D + np.interp(-X * np.sin(a) + Y * np.cos(a) - sh + R, np.arange(nu), fr[k, r], 0, 0)
                rr = np.hypot(X, Y) * 9.5 / 80; sc = 1.0
                ins = (rr < 1.8) if part == "cyl" else ((rr > 1.4) & (rr < 2.3)) if part == "tube" else None
                if ins is not None: check(np.percentile(D[ins], 5) > np.percentile(D[(rr > 3)], 95), tag + ": light on the part vs far outside")
    await load(pg, "tube"); await sets(pg, oFilter="binary"); check(await dis(pg, "btnSlice"), "binary mask refused for a tube")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def stale(b):
    sec("anything changed after slicing: PRINT must not print the old part as if it were the new one")
    ctx, pg = await fresh(b); await load(pg, "asym"); await sets(pg, oMode="height", oSizeMm=6, oFilter="ramp", oUp="z", oPos="center", oRot=0, pT=.6, pDry=True)
    base = dict(oMode="height", oSizeMm=6, oUp="z", oPos="center", oRot=0, oFilter="ramp", oGain=1, oNorm="p99.5", oSmooth=3, oAngles=24, **SMALL)
    async def refused(tag):
        await clearmsgs(pg); await click(pg, "btnPrint"); await wait(pg, 500); m = await msgs(pg)
        ok = await dis(pg, "btnPrint") or "Cannot print" in m; info = await txt(pg, "#pInfo") + m
        check(ok, tag + ": PRINT must refuse until sliced again"); check("lice" in info or not ok, tag + ": says to slice again: " + info[:120])
        if not ok: await click(pg, "btnAbort"); await wait(pg, 1800)
    check(await slic(pg), "sliced")
    for k, v in dict(oSizeMm=4, oUp="x", oMode="fit", oPos="top", oRot=45, oGain=.5, oNorm="f1", oSmooth=1, oFilter="none", oAngles=48, gTop=120, gBot=280, gD=8, gW=90, gShift=0).items():
        old = base.get(k) if k in base else await pg.input_value("#" + k)
        await setv(pg, k, v); await wait(pg, 600); await refused(f"{k} → {v}"); await setv(pg, k, old); await wait(pg, 600)
        check(not await dis(pg, "btnPrint") and "lice again" not in await txt(pg, "#pInfo"), f"{k} put back: ready again: " + (await txt(pg, "#pInfo"))[:100])
    await setv(pg, "gCx", 460); await wait(pg, 300); check("lice again" not in await txt(pg, "#pInfo"), "axis column moved: frames just move, no slicing needed"); await setv(pg, "gCx", 456)
    await load(pg, "cyl"); await refused("another STL loaded")
    # size right after changing the vial geometry and slicing again
    await load(pg, "asym"); await setv(pg, "gW", 100); await wait(pg, 300); await slic(pg); fr, _, me, _ = await export(pg)
    dz = 9.5 / 100 / 2; check(abs(fr.shape[1] * dz - 6) < dz, f"vial width changed, sliced again: height {fr.shape[1]*dz:.2f} mm, wanted 6"); check(fr.shape[2] >= 101, f"grid follows the vial: {fr.shape[2]} columns")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def frames(b):
    sec("frame on the projector = sinogram frame, at the right place, mirrored correctly; button state")
    ctx, pg = await fresh(b); await load(pg, "asym"); await sets(pg, oMode="height", oSizeMm=6, oFilter="ramp", oUp="z", oPos="center")
    await slic(pg); fr, _, me, _ = await export(pg); nA, nz, nu = fr.shape
    async def compare(k, mir, tag):
        im = await png(pg.o, "#out"); exp = np.zeros(im.shape, int); x0 = round(int(await pg.input_value("#gCx")) - (nu - 1) / 2); f = fr[k]
        if mir:                                 # mirror about the axis in space: odd rows sit half a column over, so they flip about another pixel
            g = np.zeros_like(f)
            for r in range(nz):
                d = int(2 * me["half_shift"]) if (r + me["top_row"]) % 2 else 0
                for i in range(nu):
                    j = nu - 1 - i - d
                    if 0 <= j < nu: g[r, i] = f[r, j]
            f = g
        exp[me["top_row"]:me["top_row"] + nz, x0:x0 + nu] = f; n = int((im != exp).sum()); check(n == 0, f"{tag}: {n} wrong pixels")
    await click(pg, "btnStill"); await wait(pg, 500)
    for k, mir in itertools.product((0, 5, 13, 23), (0, 1)):
        await setv(pg, "pMirror", mir); await setv(pg, "sK", k); await wait(pg, 350); await compare(k, mir, f"frame {k} mirror {mir}")
    await setv(pg, "pMirror", 0); await setv(pg, "gCx", 470); await wait(pg, 400); await compare(23, 0, "axis column moved while a frame is shown"); await setv(pg, "gCx", 456); await wait(pg, 300)
    await setv(pg, "sK", 5); await sets(pg, oSizeMm=4); await slic(pg); fr, _, me, _ = await export(pg); nA, nz, nu = fr.shape; await wait(pg, 600)
    await compare(int(await pg.input_value("#sK")), 0, "sliced again while a frame is shown")
    await click(pg, "btnBlack"); await wait(pg, 300); check("Show" in await txt(pg, "#btnStill"), "Force black resets the frame button")
    await setv(pg, "sK", 9); await wait(pg, 300); check((await png(pg.o, "#out")).max() == 0, "after Force black, moving the slider must not project")
    await click(pg, "btnStill"); await wait(pg, 200); await click(pg, "btnTp"); await wait(pg, 300); check("Show" in await txt(pg, "#btnStill"), "test pattern resets the frame button")
    await click(pg, "btnStill"); await wait(pg, 300); check("Show" in await txt(pg, "#btnTp"), "frame resets the test-pattern button"); 
    if "Stop" in await txt(pg, "#btnStill"): await click(pg, "btnStill")
    await pg.o.close(); await wait(pg, 1200); await click(pg, "btnStill"); await wait(pg, 300); check("Show" in await txt(pg, "#btnStill"), "no window: frame button must not claim to project")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def files(b):
    sec("sinogram files: save → load, brightness kept, row parity kept, odd files")
    ctx, pg = await fresh(b); await load(pg, "asym"); await sets(pg, oMode="height", oSizeMm=6, oFilter="ramp", oPos="center")
    async def imp(p, w=900): await clearmsgs(pg); await pg.set_input_files("#fNpz", p); await wait(pg, w); return await msgs(pg)
    for gain, nm in ((1, "p99.5"), (.5, "p99.5"), (.25, "f1")):
        await sets(pg, oGain=gain, oNorm=nm); await slic(pg); fr, ang, me, p = await export(pg); await imp(p); f2, _, m2, _ = await export(pg)
        check(f2.shape == fr.shape and (f2 == fr).all(), f"gain {gain}: loading a saved sinogram changes its grays (max {fr.max()} → {f2.max()})"); check(m2["top_row"] == me["top_row"], "same place")
        check("sinogram" in (await txt(pg, "#willPrint")).lower(), "loaded sinogram: 'Will print' talks about the sinogram, not the old STL: " + (await txt(pg, "#willPrint"))[:90])
    for po in ("top", "bottom", "center"):
        await setv(pg, "oPos", po); await imp(p); _, _, m3, _ = await export(pg); check((m3["top_row"] - me["top_row"]) % 2 == 0, f"loaded at '{po}': rows {me['top_row']} → {m3['top_row']} must keep odd/even")
    await setv(pg, "oPos", "center"); await setv(pg, "gShift", 0); m = await imp(p); await wait(pg, 300); check("shift" in m + await txt(pg, "#pInfo"), "file made with another odd-row shift is flagged"); await setv(pg, "gShift", .5)
    z = np.load(p); A = z["array"]; nA = A.shape[1]
    def save(n, **k): q = f"{TMP}/{n}.npz"; np.savez(q, **k); return q
    m = await imp(save("half", array=A, angles=np.linspace(0, 180, nA, endpoint=False), meta=z["meta"])); check("180" in m or "turn" in m, "half-turn file (0–180°) must be refused or explained: " + m[:120])
    m = await imp(save("rev", array=A[:, ::-1], angles=z["angles"][::-1].copy(), meta=z["meta"])); f4, _, _, _ = await export(pg); check(f4.shape == fr.shape and (f4 == fr).all(), "file whose angles run backwards: frames must be matched by angle")
    m = await imp(save("nometa", array=A)); check("no pixel size" in m, "file without size: warned")
    open(f"{TMP}/bad.npz", "wb").write(b"hello"); m = await imp(f"{TMP}/bad.npz"); check("npz" in m, "garbage npz: message")
    m0 = await txt(pg, "#sStats"); open(f"{TMP}/bad.stl", "wb").write(b"hello"); await clearmsgs(pg); await load(pg, f"{TMP}/bad.stl"); check("not a valid STL" in await msgs(pg), "garbage STL: message")
    open(f"{TMP}/same.stl", "wb").write(open(P["cyl"], "rb").read()); await load(pg, f"{TMP}/same.stl"); a = await txt(pg, "#objInfo"); open(f"{TMP}/same.stl", "wb").write(open(P["asym"], "rb").read())
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def fields(b):
    sec("odd values in the boxes")
    ctx, pg = await fresh(b); await load(pg, "asym"); good = dict(oMode="height", oSizeMm=6, oGain=1, oAngles=24, oFilter="ramp", oNorm="p99.5"); await sets(pg, **good); check(await slic(pg), "sliced")
    for k, vals in dict(oSizeMm=["", 0, -3], oAngles=["", 0, -5, 7.5], oGain=["", 0, 2, -1]).items():
        for v in vals:
            await setv(pg, k, v); ok = await slic(pg, 15); 
            if ok: fr, _, me, _ = await export(pg); check(k == "oAngles" and v == 7.5 and fr.shape[0] == 8, f"{k} '{v}': must be refused, but sliced {fr.shape} max {fr.max()} saved gain {me['gain']}")
            else: check(len(await msgs(pg)) > 5 or await dis(pg, "btnSlice"), f"{k} '{v}' refused")
            await setv(pg, k, good[k])
    await sets(pg, oMode="scale"); 
    for v in ("", 0, -1): await setv(pg, "oScale", v); check(not await slic(pg, 15), f"scale factor '{v}' must be refused")
    await setv(pg, "oScale", 5); await setv(pg, "oMode", "auto"); await wait(pg, 300); check("6.00 mm tall" in await txt(pg, "#willPrint"), "real size ignores the hidden scale factor: " + (await txt(pg, "#willPrint"))[:80])
    await load(pg, "tall"); await wait(pg, 200); check("shrunk" in await txt(pg, "#objInfo") + await txt(pg, "#willPrint"), "real size that does not fit: says it was shrunk"); await load(pg, "asym"); await sets(pg, **good); await slic(pg)
    for k, v in (("pT", ""), ("pT", 0), ("pT", -5), ("pSpeed", ""), ("pSpeed", 0), ("ledCur", ""), ("ledCur", 0), ("ledCur", 300)):
        old = {"pT": 1, "pSpeed": 30, "ledCur": 110}[k]; await sets(pg, pT=1, pSpeed=30, ledCur=110); await setv(pg, k, v); await clearmsgs(pg); await click(pg, "btnPrint"); await wait(pg, 600); m = await msgs(pg)
        check("Cannot print" in m, f"{k} '{v}': must refuse: " + m[:80])
        if await dis(pg, "btnPrint"): await click(pg, "btnAbort"); await wait(pg, 1800)
        await setv(pg, k, old)
    await sets(pg, pT=60, pSpeed=30); a = await txt(pg, "#pInfo"); await setv(pg, "pT", 50); check("whole" in await txt(pg, "#pInfo") and "whole" not in a, "4.17 turns: says the dose is uneven; 5 turns: not"); await setv(pg, "pT", 60)
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def ready(pg, part="asym"):
    await load(pg, part); await sets(pg, oMode="height", oSizeMm=6, oFilter="ramp", oPos="center", oAngles=36); check(await slic(pg), "sliced"); await clearmsgs(pg)
SPY = """() => { const p = Object.getPrototypeOf(document.querySelector('#msgs')); window.__uv = []; clearInterval(window.__t); window.__t = setInterval(() => { const L = VamDemo.projLed(); window.__uv.push([Date.now(), L.uv ? 1 : 0, L.cur]); }, 20); }"""
async def finish(pg, maxs=20):
    for _ in range(maxs * 10):
        if await txt(pg, "#big") in ("DONE", "STOPPED") and not await dis(pg, "btnPrint"): return await txt(pg, "#big")
        await wait(pg, 100)
    return "STILL RUNNING"
async def detail(pg):
    async with pg.expect_download() as di: await click(pg, "btnLastJson")
    return json.load(open(await (await di.value).path()))

async def prints(b):
    sec("timed prints: speed x direction x mirror x offset x lead x dry")
    ctx, pg = await fresh(b); await ready(pg); await pg.evaluate(SPY); nA = 36
    combos = [(sp, d, mi, of, le, dry) for i, (sp, d, mi, of) in enumerate(itertools.product((30, 360, -90), (1, -1), (0, 1), (0, 90))) for le, dry in [((0, 25, 60)[i % 3], i % 4 == 3)]]
    for sp, d, mi, of, le, dry in combos:
        tag = f"{sp} °/s dir {d} mirror {mi} offset {of} lead {le}{' dry' if dry else ''}"; await sets(pg, pT=1.5, pSpeed=sp, pDir=d, pMirror=mi, pOff=of, pLead=le, pDry=dry); await clearmsgs(pg)
        if dry: await click(pg, "btnLedOn"); await wait(pg, 500)
        await pg.evaluate("window.__uv = []"); await click(pg, "btnPrint"); await wait(pg, 300); r = await finish(pg); j = await detail(pg) if r == "DONE" else None
        check(r == "DONE", tag + ": " + r + " " + (await msgs(pg))[:150]);
        if not j: continue
        rec = np.array([np.nan if v is None else v for v in j["records"]], float).reshape(-1, 3); t, a, k = rec.T; res = j["result"]
        check(abs(res["ms"] - 1500) < 40, f"{tag}: lasted {res['ms']:.0f} ms, set 1500")
        ph = (d * a + of) / 360 * nA; check((np.abs((ph - k + nA / 2) % nA - nA / 2) < .5002).all(), tag + ": frame does not match the stage angle")
        sl = np.polyfit(t[5:] / 1000, a[5:], 1); rs = np.abs(np.polyval(sl, t[5:] / 1000) - a[5:]).max(); check(abs(sl[0] / sp - 1) < .02, f"{tag}: angle speed {sl[0]:.2f}"); check(rs < max(1.5, abs(sp) * .02), f"{tag}: angle jitter {rs:.2f}°")
        uv = await pg.evaluate("window.__uv"); on = [u for u in uv if u[1]]
        if dry: check(not on or on[-1][0] - uv[0][0] < 700, tag + f": UV was on during a dry run ({len(on)*20} ms)")
        else: dur = (on[-1][0] - on[0][0]) / 1000 if on else 0; check(1.4 < dur < 2.6 and on[0][2] == 110, f"{tag}: UV on {dur:.2f} s for a 1.5 s print")
        await wait(pg, 700); check("off" in (await txt(pg, "#lamp")).lower() and (await png(pg.o, "#out")).max() == 0, tag + ": black and UV off afterwards"); check(not await pg.evaluate("document.getElementById('lamp').textContent.includes('TURNING')"), tag + ": stage stopped")
        turned = abs(a[-1] - a[0]) / 360; rv = await pg.evaluate("(() => { const h = [...document.querySelectorAll('#logT thead th')].map(x => x.textContent), c = document.querySelectorAll('#logT tbody tr')[0].cells; return +c[h.indexOf('revolutions')].textContent; })()")
        check(abs(abs(rv) - turned) < .004, f"{tag}: log says {rv} revolutions, light was on for {turned:.3f}")
    async with pg.expect_download() as di: await click(pg, "btnLogCsv")
    L = open(await (await di.value).path()).read().strip().split("\n"); check(len(L) >= len(combos), f"log rows {len(L)-1}")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def faults(b):
    sec("print interrupted: must stop within 2.5 s, black, UV off, stage stopped, reason given")
    ctx, pg = await fresh(b); await ready(pg); await pg.evaluate(SPY)
    J = lambda s: (lambda: pg.evaluate(s)); idc = lambda i: J(f"document.getElementById('{i}').click()")
    async def closeo(): await pg.o.close()
    async def reload(): await pg.o.reload()
    async def esc(): await pg.keyboard.press("Escape")
    async def esco(): await pg.o.bring_to_front(); await pg.o.keyboard.press("Escape"); await pg.bring_to_front()
    cases = [("ABORT", idc("btnAbort"), None), ("Esc", esc, None), ("Esc with the projector window in front", esco, None), ("Force black", idc("btnBlack"), None), ("UV LED Off", idc("btnLedOff"), None), ("stage STOP", idc("btnStStop"), None), ("stage Disconnect button", idc("btnSt"), idc("btnSt")),
             ("stage unplugged", J("VamDemo.setPlugged('stage',false)"), J("VamDemo.setPlugged('stage',true)")), ("stage stops answering", J("VamDemo.fail.stageMute = true"), J("VamDemo.fail.stageMute = false")), ("projector USB unplugged", J("VamDemo.setPlugged('proj',false)"), J("VamDemo.setPlugged('proj',true)")),
             ("projector screen resolution changed", J("{const e=document.getElementById('dRes'); e.value='1280x800'; e.dispatchEvent(new Event('change'))}"), J("{const e=document.getElementById('dRes'); e.value='912x1140'; e.dispatchEvent(new Event('change'))}")),
             ("projector window reloaded", reload, None), ("projector window closed", closeo, "open")]
    for name, act, back in cases:
        await sets(pg, pT=12, pSpeed=30, pDry=False); await clearmsgs(pg); await click(pg, "btnPrint"); await wait(pg, 4600)
        if not await dis(pg, "btnPrint"): check(False, f"{name}: print did not start: " + (await msgs(pg))[:200]); continue
        await act(); await wait(pg, 2500)
        st = await dis(pg, "btnPrint"); L = await pg.evaluate("VamDemo.projLed()"); m = await msgs(pg)
        check(not st, f"{name}: print {'is still running' if st else 'stopped'} 2.5 s later"); check(not L["uv"] , f"{name}: UV still ON 2.5 s later")
        if name != "projector window closed": check((await png(pg.o, "#out")).max() == 0, f"{name}: projector not black")
        if st: await click(pg, "btnAbort"); await wait(pg, 1500)
        if st and await dis(pg, "btnPrint"): await finish(pg, 25)
        check(await dis(pg, "btnAbort") and "TURNING" not in await txt(pg, "#lamp"), f"{name}: stage still turning"); m = await msgs(pg)
        if name not in ("ABORT", "Esc", "Esc with the projector window in front"): check("because" in m or "stopped:" in m.lower(), f"{name}: reason given: " + m[:130])
        if back == "open":
            async with ctx.expect_page() as pi: await click(pg, "btnOpen")
            pg.o = await pi.value; await wait(pg, 3000)
        elif back: await back(); await wait(pg, 6500)
    # abort at every moment of the start: nothing may stay on
    for ms in (200, 1500, 2950, 3010, 3030, 3060, 3090, 3120, 3160, 3250):
        await sets(pg, pT=4); await clearmsgs(pg); await click(pg, "btnPrint"); await wait(pg, ms); await click(pg, "btnAbort"); await wait(pg, 1500)
        L = await pg.evaluate("VamDemo.projLed()"); check(not await dis(pg, "btnPrint") and not L["uv"] and "TURNING" not in await txt(pg, "#lamp"), f"ABORT {ms} ms after PRINT: running {await dis(pg,'btnPrint')}, UV {L['uv']}, {await txt(pg,'#lamp')}"); await finish(pg)
    # things that must be locked while printing
    await sets(pg, pT=5, pMirror=0); await click(pg, "btnPrint"); await wait(pg, 4300); x = await txt(pg, "#sStats")
    for i in ("pDir", "pMirror", "pOff", "pLead", "oRot", "oAngles", "oGain", "fStl", "fNpz", "btnSlice", "btnStill", "pT", "btnPat", "btnVid", "btnOpen"): check(await dis(pg, i), f"while printing, {i} must be locked")
    check(await finish(pg) == "DONE", "print finished"); 
    # PRINT while slicing
    await sets(pg, oAngles=200, oSizeMm=5); await clearmsgs(pg); await click(pg, "btnSlice"); await wait(pg, 150); check(await dis(pg, "btnPrint") and await dis(pg, "oSizeMm") and await dis(pg, "fStl"), "while slicing: PRINT, size and file boxes locked")
    for _ in range(200):
        if "Sliced" in await msgs(pg): break
        await wait(pg, 200)
    # not ready
    await clearmsgs(pg); await click(pg, "btnVid"); await wait(pg, 1500); await click(pg, "btnPrint"); await wait(pg, 300); check("pattern mode" in await msgs(pg), "video mode with a pattern-mode sinogram refused")
    check(not pg.errs, "page errors: " + str(pg.errs[:3])); await ctx.close()

async def main():
    which = args or ["shapes", "bright", "stale", "frames", "files", "fields", "prints", "faults"]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=ARGS)
        for w in which:
            try: await globals()[w](b)
            except Exception as e: check(False, f"{w} crashed: {type(e).__name__} {str(e)[:300]} line {e.__traceback__.tb_next.tb_lineno if e.__traceback__.tb_next else '?'}")
        await b.close()
    print(f"\n{n_ok} ok, {len(fails)} failures"); sys.exit(1 if fails else 0)
asyncio.run(main())

import asyncio, csv
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
        ctx = await b.new_context(viewport={"width":1500,"height":950}, accept_downloads=True)
        await ctx.add_init_script(path="/home/claude/mock_usb_init.js")
        await ctx.add_init_script("""window.__followLamp = true; if (!localStorage.getItem('vamprint.geom')) {
          localStorage.setItem('vamprint.qsSeen','1'); localStorage.setItem('vamprint.geom', JSON.stringify({'912x1140':{gCx:480,gW:292,gTop:102,gBot:1040,gD:9.5,gShift:'0.5'}}));
          localStorage.setItem('vamprint.fields', JSON.stringify({oAngles:'24', oNorm:'p99.5', oMode:'height', oSizeMm:'6'})); }""")
        pg = await ctx.new_page(); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append("console:"+m.text) if m.type=="error" and '404' not in m.text else None)
        await pg.goto("http://localhost:8766/"); await pg.wait_for_timeout(1000)
        print("title:", await pg.inner_text(".title"), "| status:", await pg.inner_text(".statusbar"))
        await pg.screenshot(path="/tmp/app1.png")
        # dialogs + help
        await pg.click("button[data-dlg=dlgProj]"); await pg.click("button[data-help=part]"); await pg.wait_for_timeout(200)
        print("dialogs visible:", await pg.is_visible("#dlgProj"), await pg.is_visible("#dlgHelp"), "|", (await pg.inner_text("#helpTitle")))
        await pg.screenshot(path="/tmp/app2.png")
        await pg.click("#dlgHelp [data-close] >> nth=0"); await pg.click("#dlgProj [data-close]")
        # meter
        await pg.click("#btnPmConn"); await pg.wait_for_timeout(1200)
        print("pm:", await pg.inner_text("#pmMini"), "|", await pg.inner_text("#icPm"), "|", await pg.inner_text("#sbPower"))
        # slice
        await pg.set_input_files("#fStl", "/home/claude/vc/testdata/test_tube_2.stl"); await pg.wait_for_timeout(1500)
        print("willPrint:", await pg.inner_text("#willPrint"))
        await pg.click("#btnSlice"); await pg.wait_for_function("!document.getElementById('btnExport').disabled", timeout=600000)
        await pg.wait_for_timeout(1500)
        print("dose:", (await pg.inner_text("#sDose")).replace("\n"," ")[:200], "| title:", await pg.inner_text("#titleFile"))
        # projector window + still frame + monitor
        async with ctx.expect_page() as pi: await pg.click("#btnOpen")
        outp = await pi.value; await outp.wait_for_load_state(); await pg.wait_for_timeout(1500)
        await pg.click("button[data-dlg=dlgSino]"); await pg.fill("#sK", "6"); await pg.dispatch_event("#sK","input"); await pg.click("#btnStill"); await pg.wait_for_timeout(800)
        print("monInfo:", await pg.inner_text("#monInfo"))
        await pg.screenshot(path="/tmp/app3.png")
        await pg.click("#dlgSino [data-close]"); await pg.click("#btnStill") if False else None
        # meter tab recording
        await pg.click(".tab[data-tab=meter]"); await pg.click("#mpRec"); await pg.fill("#mpLabel", "testlabel"); await pg.press("#mpLabel","Enter"); await pg.wait_for_timeout(1500); await pg.click("#mpRec")
        async with pg.expect_download() as di: await pg.click("#mpCsv")
        d = await di.value; await d.save_as("/tmp/mp.csv"); rows=list(csv.DictReader(open("/tmp/mp.csv"))); print("mp csv:", len(rows), {k: rows[-1][k] for k in ['label','projector_scene','frame_k','uv_led','power_mW']})
        await pg.screenshot(path="/tmp/app4.png")
        # calibrate tab: gray sweep
        await pg.click(".tab[data-tab=cal]"); await pg.uncheck("#swLed"); await pg.fill("#swLevels","0, 128, 255"); await pg.fill("#swHold","1.5"); await pg.fill("#swGap","0.6"); await pg.fill("#swSettle","0.4")
        await pg.click("#btnSweep"); await pg.wait_for_timeout(8000)
        print("sweep:", await pg.inner_text("#swInfo"), "|", (await pg.inner_text("#gcTable")).replace("\n"," | "))
        async with pg.expect_download() as di: await pg.click("#btnGcCsv")
        d = await di.value; await d.save_as("/tmp/gc2.csv"); print(open("/tmp/gc2.csv").read()[:400])
        await pg.screenshot(path="/tmp/app5.png", full_page=True)
        # geometry keys only on cal tab
        await pg.click("h1") if False else None
        print("ERR", errs); await b.close()
asyncio.run(main())

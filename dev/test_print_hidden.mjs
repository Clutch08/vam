// A print goes on normally while another window covers the control page and Chrome slows its timers (the stage stops itself
// after 3 s without the page's keep-alive). Plain Chrome, not Playwright. node dev/test_print_hidden.mjs [url] [stl]
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
const url = process.argv[2] || 'http://localhost:8766/', stl = resolve(process.argv[3] || 'testdata/test_tube_2.stl'), port = 9833 + Math.floor(Math.random() * 100), sleep = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/vp${port}`, '--disable-popup-blocking',
  '--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/5', 'about:blank'], { stdio: 'ignore' });
const j = async p => (await fetch(`http://127.0.0.1:${port}${p}`)).json();
for (let i = 0; i < 50; i++) { try { await j('/json/version'); break; } catch { await sleep(200); } }
async function attach(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let n = 0; const w = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (w.has(m.id)) w.get(m.id)(m); };
  const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  return { cmd, ev: async e => (await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, userGesture: true, returnByValue: true })).result.result.value };
}
const c = await attach((await j('/json/list')).find(t => t.type === 'page'));
await c.cmd('Page.enable'); await c.cmd('DOM.enable'); await c.cmd('Page.navigate', { url: url + '?demo=1' }); await sleep(2500);
const set = (id, v) => c.ev(`{const e=document.getElementById('${id}');e.value='${v}';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}`), txt = id => c.ev(`document.getElementById('${id}').textContent`);
await c.ev(`(()=>{const w=window.open;window.open=(u,n)=>w.call(window,u,n);for(const b of ['btnHid','btnSt'])document.getElementById(b).click()})()`); await sleep(4000);
await c.ev(`document.getElementById('btnOpen').click()`); await sleep(2000);
const ot = (await j('/json/list')).find(t => t.type === 'page' && t.url.includes('view=output')), o = await attach(ot); await o.cmd('Page.enable');
await set('gW', 80); await set('oAngles', 24); await set('oSizeMm', 5); await set('pT', 48); await sleep(600);
const root = (await c.cmd('DOM.getDocument')).result.root.nodeId, node = (await c.cmd('DOM.querySelector', { nodeId: root, selector: '#fStl' })).result.nodeId;
await c.cmd('DOM.setFileInputFiles', { nodeId: node, files: [stl] }); await sleep(1200); await c.ev(`document.getElementById('btnSlice').click()`);
for (let i = 0; i < 60 && !/Sliced/.test(await txt('msgs')); i++) await sleep(500);
await c.ev(`document.getElementById('btnPrint').click()`); await sleep(1000); await o.cmd('Page.bringToFront'); await sleep(1000);
console.log('controller is', await c.ev('document.visibilityState'), '· projector window is', await o.ev('document.visibilityState'));
for (let i = 0; i < 16; i++) { await sleep(5000); const b = await txt('big'); if (process.env.V) console.log(i * 5 + 5, b, '|', await txt('runInfo'), '|', await txt('lamp')); if (/DONE|STOPPED/.test(b)) break; }
const big = await txt('big'), m = (await txt('msgs')).split('Sliced')[0]; console.log(big, '·', m.slice(0, 220));
ch.kill(); process.exit(big === 'DONE' ? 0 : 1);

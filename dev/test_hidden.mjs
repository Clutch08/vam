// Projector window hidden behind another tab, with Chrome's normal slowing of background timers (needs plain Chrome:
// Playwright keeps every page "visible"). node dev/test_hidden.mjs [url] ; server on :8766.
import { spawn } from 'node:child_process';
const url = process.argv[2] || 'http://localhost:8766/', port = 9333 + Math.floor(Math.random() * 500), sleep = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/vh${port}`, '--disable-popup-blocking',
  '--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/5', 'about:blank'], { stdio: 'ignore' });
const j = async (p, o) => (await fetch(`http://127.0.0.1:${port}${p}`, o)).json();
for (let i = 0; i < 50; i++) { try { await j('/json/version'); break; } catch { await sleep(200); } }
async function attach(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let n = 0; const w = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (w.has(m.id)) w.get(m.id)(m); };
  const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  return { cmd, ev: async (e, g = true) => (await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, userGesture: g, returnByValue: true })).result.result.value };
}
const c = await attach((await j('/json/list')).find(t => t.type === 'page'));
await c.cmd('Page.enable'); await c.cmd('Page.navigate', { url: url + '?demo=1' }); await sleep(2500);
await c.ev(`(()=>{const w=window.open;window.open=(u,n)=>w.call(window,u,n);for(const b of ['btnPmConn','btnHid'])document.getElementById(b).click()})()`); await sleep(3500);
await c.ev(`document.getElementById('btnOpen').click()`); await sleep(2000);
const o = await attach((await j('/json/list')).find(t => t.type === 'page' && t.url.includes('view=output')));
await c.cmd('Page.bringToFront'); await sleep(800);
console.log('projector window is', await o.ev('document.visibilityState'), '· controller is', await c.ev('document.visibilityState'));
await c.ev(`(()=>{const s=document.getElementById('tpShape');s.value='full';s.dispatchEvent(new Event('change'));const g=document.getElementById('tpGray');g.value=255;g.dispatchEvent(new Event('change'));document.getElementById('btnTp').click();document.getElementById('btnLedOn').click()})()`); await sleep(2000);
const N = +process.argv[3] || 75; let lost = 0, low = 0;
for (let i = 0; i < N; i++) { await sleep(1000); if (/NO PROJECTOR/.test(await c.ev(`document.getElementById('lamp').textContent`))) lost++; if (!/mW/.test(await c.ev(`document.getElementById('pmMini').textContent`))) low++; }
console.log(`window reported lost ${lost} of ${N} s; power reading collapsed ${low} of ${N} s`);
ch.kill(); process.exit(lost || low ? 1 : 0);

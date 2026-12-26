/* demo.js — simulated devices for the controller, index.html?demo=1 (does nothing on any other URL).
   Replaces navigator.usb (Thorlabs PM100D2 + S130C), navigator.hid (PRO4500 / DLPC350) and navigator.serial
   (ESP32 stage, firmware VAMCTL-2.1) with in-page fakes that speak the same protocols, so the real drivers
   (pm100.js, dlpc350.js, stage.js) run unchanged. Nothing real is touched while it is active.

   window.VamDemo:
     plat         null (real) | 'macOS' | 'Windows'   — what the page pretends to run on (messages, system check)
     plugged      { pm, proj, stage }                   — setPlugged(dev, on) fires disconnect / connect events
     fail         { pmNotListed, pmDriver, pmBusy, pmSilent, projNotListed, projBusy, projSilent,
                    stageNoPorts, stageBusy, stageNoFw }  — while true, that step fails the way real hardware does
     screen       { w, h, dpr, fs }                     — projector screen / output window as reported to the page
     lightFn      () => { gray, frac, uv, cur, mode }   — set by index.html: what the projector shows (for the fake meter)
*/
(function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  if (q.get('view') === 'output' || q.get('demo') !== '1') return;

  const D = window.VamDemo = {
    on: true, plat: null,
    plugged: { pm: true, proj: true, stage: true },
    fail: { pmNotListed: false, pmDriver: false, pmBusy: false, pmSilent: false, projNotListed: false, projBusy: false, projSilent: false,
            stageNoPorts: false, stageBusy: false, stageNoFw: false, stageMute: false },
    screen: { w: 912, h: 1140, dpr: 1, fs: true },
    lightFn: null,
  };
  const sleep = ms => window.VamBg ? window.VamBg.sleep(ms) : new Promise(r => setTimeout(r, ms));     // real devices don't slow down with the window
  const domErr = (msg, name) => new DOMException(msg, name);
  const evt = (type, props) => Object.assign(new Event(type), props);

  /* ================= power meter: WebUSB, USBTMC + SCPI ================= */
  const pm = { wl: 405, avg: 100, bw: 1, zeroing: 0, zero: 1.2e-9, pending: null, reqTag: 0, granted: false };
  function power() {
    const s = D.lightFn ? D.lightFn() : null;
    let W = 0.8e-6;                                                     // room light
    if (s && s.uv && s.gray > 0) {
      const g = s.gray / 255, resp = s.mode === 'pattern' ? g : Math.pow(g, 2.2);
      W += 4.2e-3 * (s.cur / 110) * resp * (s.frac ?? 1);
    }
    return Math.max(0, W * (1 + 0.004 * (Math.random() - 0.5)) + 2e-9 * (Math.random() - 0.5) - pm.zero + 1.2e-9);
  }
  function scpi(cmd) {
    const [k, v] = cmd.trim().split(/\s+/);
    switch (k) {
      case '*IDN?': return 'Thorlabs,PM100D2,P5000000,1.0.8.8 (simulated)';
      case 'SYST:SENS:IDN?': return 'S130C,00000000,01-Jan-2026,1,18,289';
      case 'SENS:CORR:WAV': pm.wl = +v; return null;
      case 'SENS:AVER:COUN': pm.avg = +v; return null;
      case 'INP:PDI:FILT:LPAS:STAT': pm.bw = +v; return null;
      case 'SENS:CORR:WAV?': return v === 'MIN' ? '400' : v === 'MAX' ? '1100' : String(pm.wl);
      case 'SENS:AVER:COUN?': return String(pm.avg);
      case 'INP:PDI:FILT:LPAS:STAT?': return String(pm.bw);
      case 'SENS:POW:RANG:UPP?': return '5.0e-3';
      case 'SENS:CORR:COLL:ZERO:MAGN?': return pm.zero.toExponential(3);
      case 'SENS:CORR:COLL:ZERO:INIT': pm.zeroing = 4; pm.zero = 0.8e-6; return null;
      case 'SENS:CORR:COLL:ZERO:STAT?': return String(pm.zeroing > 0 ? (pm.zeroing--, 1) : 0);
      case 'SYST:ERR?': return '0,"No error"';
      case 'READ?': return power().toExponential(6);
      default: return null;
    }
  }
  const pmDev = {
    vendorId: 0x1313, productId: 0x8079, productName: 'PM100D2 (simulated)', manufacturerName: 'Thorlabs', serialNumber: 'P5000000',
    opened: false, configuration: null,
    async open() {
      if (!D.plugged.pm) throw domErr('The device was disconnected.', 'NotFoundError');
      if (D.fail.pmDriver) throw domErr('Access denied.', 'SecurityError');
      await sleep(30); this.opened = true; D.asleep = false;
    },
    async close() { this.opened = false; },
    async selectConfiguration() {
      this.configuration = { configurationValue: 1, interfaces: [{ interfaceNumber: 0, claimed: false, alternates: [{ interfaceClass: 0xFE, interfaceSubclass: 3, alternateSetting: 0, endpoints: [
        { direction: 'out', type: 'bulk', endpointNumber: 2, packetSize: 64 }, { direction: 'in', type: 'bulk', endpointNumber: 3, packetSize: 64 }] }] }] };
    },
    async claimInterface() { if (D.fail.pmBusy) throw domErr('Unable to claim interface.', 'NetworkError'); },
    async releaseInterface() {}, async selectAlternateInterface() {}, async clearHalt() {},
    async controlTransferIn(setup) {
      this._alive();
      if (setup.request === 7) { const b = new Uint8Array(0x18); b[0] = 1; b[14] = 0x07; return { status: 'ok', data: new DataView(b.buffer) }; }   // USB488 caps: REN supported
      return { status: 'ok', data: new DataView(new Uint8Array([1, 0]).buffer) };
    },
    _alive() { if (!D.plugged.pm || !this.opened) throw domErr('The device was disconnected.', 'NotFoundError'); },
    async transferOut(ep, buf) {
      this._alive();
      const b = new Uint8Array(buf.buffer || buf, buf.byteOffset || 0), dv = new DataView(b.buffer, b.byteOffset);
      if (b[0] === 1) { const n = dv.getUint32(4, true), cmd = new TextDecoder().decode(b.slice(12, 12 + n)); const a = scpi(cmd); if (cmd.includes('?')) pm.pending = a; }
      else if (b[0] === 2) pm.reqTag = b[1];
      return { status: 'ok', bytesWritten: b.length };
    },
    async transferIn() {
      this._alive();
      if (D.asleep) { await sleep(9000); throw domErr('A transfer error has occurred.', 'NetworkError'); }
      if (D.fail.pmSilent) { await sleep(12000); throw domErr('A transfer error has occurred.', 'NetworkError'); }
      const isRead = pm.pending && /e[-+]\d/.test(pm.pending);
      await sleep(isRead ? Math.max(8, pm.avg * 0.3) : 2);
      this._alive();
      const txt = new TextEncoder().encode((pm.pending ?? '') + '\n'); pm.pending = null;
      const out = new Uint8Array(12 + txt.length), dv = new DataView(out.buffer);
      out[0] = 2; out[1] = pm.reqTag; out[2] = (~pm.reqTag) & 0xFF; dv.setUint32(4, txt.length, true); out[8] = 1; out.set(txt, 12);
      return { status: 'ok', data: new DataView(out.buffer) };
    },
  };
  const usb = new EventTarget();
  usb.getDevices = async () => (pm.granted && D.plugged.pm ? [pmDev] : []);
  usb.requestDevice = async () => {
    await sleep(150);                                    // "the user picks it in the chooser"
    if (D.fail.pmNotListed || !D.plugged.pm) throw domErr('No device selected.', 'NotFoundError');
    pm.granted = true; return pmDev;
  };

  /* ================= projector: WebHID, DLPC350 64-byte packets ================= */
  const pj = { en: 0, raw: [0, 0, 0], pol: 0, mode: 0, seq: false, validate: 0, granted: false };
  const projDev = new EventTarget();
  Object.assign(projDev, {
    vendorId: 0x0451, productId: 0x6401, productName: 'DLPC350 (simulated)', opened: false,
    collections: [{ usagePage: 0xFF00, usage: 1, inputReports: [], outputReports: [] }],
    async open() {
      if (!D.plugged.proj) throw domErr('Failed to open the device.', 'NotAllowedError');
      if (D.fail.projBusy) throw domErr('Failed to open the device.', 'NotAllowedError');
      this.opened = true;
    },
    async close() { this.opened = false; },
    async sendReport(id, data) {
      if (!D.plugged.proj || !this.opened) throw domErr('Failed to write the report.', 'NotAllowedError');
      const b = new Uint8Array(data.buffer || data, data.byteOffset || 0, 64);
      const read = !!(b[0] & 0x80), len = b[2] | (b[3] << 8), c3 = b[4], c2 = b[5], d = Array.from(b.slice(6, 4 + len));
      if (D.fail.projSilent) return;
      const reply = projCmd(read, c2, c3, d);
      sleep(3).then(() => {
        if (!this.opened) return;
        const r = new Uint8Array(64); r[0] = read ? 0xC0 : 0x40; r[1] = b[1]; r[2] = reply.length & 255; r[3] = reply.length >> 8; r.set(reply.slice(0, 60), 4);
        this.dispatchEvent(evt('inputreport', { device: this, reportId: 0, data: new DataView(r.buffer) }));
      });
    },
  });
  function inputSig() {
    const w = Math.round(D.screen.w), h = Math.round(D.screen.h), x = new Array(24).fill(0);
    x[0] = D.plugged.proj ? 2 : 0;                               // detected
    x[14] = 6000 & 255; x[15] = 6000 >> 8;                       // 60.00 Hz
    x[20] = w & 255; x[21] = w >> 8; x[22] = h & 255; x[23] = h >> 8;
    return x;
  }
  function projCmd(read, c2, c3, d) {
    const key = (c2 << 8) | c3;
    if (read) {
      switch (key) {
        case 0x1A07: return [pj.en];
        case 0x0B01: return pj.raw.slice();
        case 0x1A05: return [pj.pol];
        case 0x1A1B: return [pj.mode];
        case 0x1A0A: return [0x01];
        case 0x1A0C: return [pj.seq ? 0x02 : 0x00];
        case 0x1A1A: return [pj.validate];
        case 0x071C: return inputSig();
        default: return [0];
      }
    }
    switch (key) {
      case 0x1A07: pj.en = d[0] & 0x0F; break;
      case 0x1A05: pj.pol = d[0] & 1; break;
      case 0x0B01: pj.raw = d.slice(0, 3).map(v => pj.pol ? 255 - v : v); break;
      case 0x1A1B: pj.mode = d[0] & 1; pj.seq = false; break;
      case 0x1A24: pj.seq = d[0] === 2 && pj.mode === 1; break;
      case 0x1A1A: { const s = inputSig(); pj.validate = (s[20] | (s[21] << 8)) === 912 && (s[22] | (s[23] << 8)) === 1140 ? 0 : 0x01; break; }
    }
    return [0];
  }
  D.projLed = () => { const cur = pj.pol ? pj.raw.map(v => 255 - v) : pj.raw; return { uv: !!(pj.en & 1) || !!(pj.en & 8), cur: cur[0], mode: pj.mode ? 'pattern' : 'video' }; };
  const hid = new EventTarget();
  hid.getDevices = async () => (pj.granted && D.plugged.proj ? [projDev] : []);
  hid.requestDevice = async () => {                                  // a cancelled HID chooser resolves to []
    await sleep(150);
    if (D.fail.projNotListed || !D.plugged.proj) return [];
    pj.granted = true; return [projDev];
  };

  /* ================= stage: Web Serial, ESP32 firmware VAMCTL-2.1 ================= */
  const fw = { pos: 0, running: false, dps: 0, target: null, streamMs: 0, wdS: 0, heard: 0, boot: performance.now(), last: performance.now(), granted: false };
  const DPS = 0.225;
  let ctrl = null, timer = null, isOpen = false, rxBuf = '';
  const port = new EventTarget();
  port.getInfo = () => ({ usbVendorId: 0x10c4, usbProductId: 0xea60 });
  port.readable = null; port.writable = null;
  const espUs = () => Math.round((performance.now() - fw.boot) * 1000);
  const emit = (line) => { if (ctrl && !D.fail.stageMute) { try { ctrl.enqueue(new TextEncoder().encode(line + '\r\n')); } catch (_) {} } };
  function step() {
    const now = performance.now(), dt = (now - fw.last) / 1000; fw.last = now;
    if (fw.running) {
      let np = fw.pos + fw.dps / DPS * dt;
      if (fw.target != null && (fw.dps > 0 ? np >= fw.target : np <= fw.target)) { np = fw.target; fw.running = false; fw.dps = 0; fw.target = null; emit(`DONE ${Math.round(np)}`); }
      fw.pos = np;
      if (fw.wdS && now - fw.heard > fw.wdS * 1000) { fw.running = false; fw.dps = 0; fw.target = null; emit('ERR watchdog'); }
    }
    if (fw.streamMs && (!fw.lastP || now - fw.lastP >= fw.streamMs)) { fw.lastP = now; emit(`P ${Math.round(fw.pos)} ${espUs()}`); }
  }
  function fwLine(line) {
    fw.heard = performance.now();
    if (D.fail.stageNoFw) return;
    sleep(4).then(() => fwCmd(line));                  // serial + USB latency, as on the real board
  }
  function fwCmd(line) {
    const [cmd, a, b] = line.trim().split(/\s+/);
    switch (cmd) {
      case 'INFO': emit(`INFO fw=VAMCTL-2.1-sim deg_per_step=${DPS} pos=${Math.round(fw.pos)} running=${fw.running ? 1 : 0} speed=${fw.dps}`); break;
      case 'RUN': step(); fw.dps = +a; fw.running = fw.dps !== 0; fw.target = null; emit(`OK RUN ${a}`); break;
      case 'MOVE': step(); fw.dps = Math.sign(+a) * Math.abs(+b); fw.target = fw.pos + (+a) / DPS; fw.running = true; emit(`OK MOVE ${a} ${b}`); break;
      case 'STOP': step(); fw.running = false; fw.dps = 0; fw.target = null; emit('OK STOP'); break;
      case 'ZERO': fw.pos = 0; emit('OK ZERO'); break;
      case 'POS': emit(`POS ${Math.round(fw.pos)}`); break;
      case 'PING': emit('PONG'); break;
      case 'STREAM': fw.streamMs = +a > 0 ? Math.max(10, 1000 / +a) : 0; emit(`OK STREAM ${a}`); break;
      case 'WATCHDOG': fw.wdS = +a; emit(`OK WATCHDOG ${a}`); break;
      case 'SET': emit(`OK SET ${a} ${b}`); break;
      default: emit('ERR unknown command');
    }
  }
  port.open = async () => {
    if (!D.plugged.stage) throw domErr('Failed to open serial port.', 'NetworkError');
    if (isOpen) throw domErr('The port is already open.', 'InvalidStateError');
    if (D.fail.stageBusy) throw domErr('Failed to open serial port.', 'NetworkError');
    isOpen = true; rxBuf = ''; fw.streamMs = 0; fw.running = false; fw.dps = 0;
    port.readable = new ReadableStream({ start(c) { ctrl = c; }, cancel() { ctrl = null; } });
    port.writable = new WritableStream({ write(chunk) {
      rxBuf += new TextDecoder().decode(chunk);
      let i; while ((i = rxBuf.indexOf('\n')) >= 0) { const l = rxBuf.slice(0, i); rxBuf = rxBuf.slice(i + 1); if (l.trim()) fwLine(l); }
    } });
    timer = null; fw.last = performance.now(); { const tok = timer = {}, w = window.VamBg ? window.VamBg.sleep : sleep; (async () => { while (timer === tok) { step(); await w(10); } })(); }   // keeps time in a covered window, like the real board
    setTimeout(() => emit('ets Jun  8 2016 00:22:57 rst:0x1 (POWERON_RESET)'), 20);   // boot noise, ignored by stage.js
  };
  port.close = async () => {
    timer = null; isOpen = false; fw.running = false; fw.dps = 0;
    try { ctrl && ctrl.close(); } catch (_) {} ctrl = null;
    port.readable = null; port.writable = null;
  };
  const serial = new EventTarget();
  serial.getPorts = async () => (fw.granted && D.plugged.stage && !D.fail.stageNoPorts ? [port] : []);
  serial.requestPort = async () => {
    await sleep(150);
    if (D.fail.stageNoPorts || !D.plugged.stage) throw domErr('No port selected by the user.', 'NotFoundError');
    fw.granted = true; return port;
  };
  D.stageAngle = () => fw.pos * DPS;

  /* ================= plug / unplug ================= */
  D.setPlugged = (dev, on) => {
    if (D.plugged[dev] === on) return;
    D.plugged[dev] = on;
    if (dev === 'pm') {
      if (!on) { pmDev.opened = false; usb.dispatchEvent(evt('disconnect', { device: pmDev })); }
      else if (pm.granted) usb.dispatchEvent(evt('connect', { device: pmDev }));
    } else if (dev === 'proj') {
      if (!on) { projDev.opened = false; pj.en = 0; pj.seq = false; hid.dispatchEvent(evt('disconnect', { device: projDev })); }
      else if (pj.granted) hid.dispatchEvent(evt('connect', { device: projDev }));
    } else if (dev === 'stage') {
      if (!on) {
        if (isOpen) { timer = null; isOpen = false; try { ctrl && ctrl.error(domErr('The device has been lost.', 'NetworkError')); } catch (_) {} ctrl = null; port.readable = null; port.writable = null; }
        serial.dispatchEvent(evt('disconnect', { port }));
      } else if (fw.granted) serial.dispatchEvent(evt('connect', { port }));
    }
  };

  /* ================= screens (for the system check) ================= */
  window.getScreenDetails = async () => {
    const s = D.screen, main = { label: 'Built-in Display', isPrimary: true, isInternal: true, left: 0, top: 0, width: 1512, height: 982,
      availLeft: 0, availTop: 0, availWidth: 1512, availHeight: 950, devicePixelRatio: window.devicePixelRatio, colorDepth: 24 };
    const lcr = { label: 'LCr 4500 (simulated)', isPrimary: false, isInternal: false, left: 1512, top: 0, width: Math.round(s.w / s.dpr), height: Math.round(s.h / s.dpr),
      availLeft: 1512, availTop: 0, availWidth: Math.round(s.w / s.dpr), availHeight: Math.round(s.h / s.dpr), devicePixelRatio: s.dpr, colorDepth: 24 };
    return { screens: [main, lcr], currentScreen: main };
  };

  const def = (name, obj) => Object.defineProperty(Navigator.prototype, name, { get: () => obj, configurable: true });
  def('usb', usb); def('hid', hid); def('serial', serial);
})();

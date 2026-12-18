// Fake WebUSB PM100 for headless tests (injected before page scripts)
(() => {
  const st = { wl: 405, avg: 100, bw: 1, zeroing: 0, pending: null, reqTag: 0, t0: Date.now(), shown: 0 };
  function power() {   // follows window.__fakeLight (W) if a test sets it, else 2 mW
    let base = (typeof window.__fakeLight === 'number') ? window.__fakeLight : 2e-3;
    const lamp = document.getElementById('monInfo') || document.getElementById('lamp');
    if (window.__followLamp && lamp) { const m = lamp.textContent.match(/gray (\d+)/); base = m ? 1e-6 + 3e-3 * Math.pow(+m[1] / 255, 1.6) : 1e-6; }
    return base * (1 + 0.003 * (Math.random() - 0.5)) + 1e-9;
  }
  function answer(cmd) {
    const [k, v] = cmd.trim().split(' ');
    if (k === '*IDN?') return 'Thorlabs,PM100D2,P5005555,1.2.3';
    if (k === 'SYST:SENS:IDN?') return 'S130C,123456,01-Dec-2026,1,18,289';
    if (k === 'SENS:CORR:WAV') st.wl = +v; if (k === 'SENS:AVER:COUN') st.avg = +v; if (k === 'INP:PDI:FILT:LPAS:STAT') st.bw = +v;
    if (k === 'SENS:CORR:WAV?') return v === 'MIN' ? '400' : v === 'MAX' ? '1100' : String(st.wl);
    if (k === 'SENS:AVER:COUN?') return String(st.avg);
    if (k === 'INP:PDI:FILT:LPAS:STAT?') return String(st.bw);
    if (k === 'SENS:POW:RANG:UPP?') return '5.0e-3';
    if (k === 'SENS:CORR:COLL:ZERO:MAGN?') return '1.2e-9';
    if (k === 'SENS:CORR:COLL:ZERO:INIT') st.zeroing = 3;
    if (k === 'SENS:CORR:COLL:ZERO:STAT?') return String(st.zeroing > 0 ? (st.zeroing--, 1) : 0);
    if (k === 'SYST:ERR?') return '0,"No error"';
    if (k === 'READ?') return power().toExponential(6);
    return null;
  }
  const dev = {
    vendorId: 0x1313, productId: 0x8079, productName: 'PM100D2 (fake)', opened: false, configuration: null,
    async open() { this.opened = true; }, async close() { this.opened = false; },
    async selectConfiguration() { this.configuration = { interfaces: [
      { interfaceNumber: 0, alternates: [{ interfaceClass: 0xFE, interfaceSubclass: 3, alternateSetting: 0, endpoints: [
        { direction: 'out', type: 'bulk', endpointNumber: 2, packetSize: 64 }, { direction: 'in', type: 'bulk', endpointNumber: 3, packetSize: 64 }] }] }] }; },
    async claimInterface() {}, async releaseInterface() {}, async selectAlternateInterface() {}, async clearHalt() {},
    async controlTransferIn() { return { status: 'ok', data: new DataView(new Uint8Array([1, 0]).buffer) }; },
    async transferOut(ep, buf) {
      const b = new Uint8Array(buf.buffer || buf), dv = new DataView(b.buffer, b.byteOffset);
      if (b[0] === 1) { const n = dv.getUint32(4, true); const cmd = new TextDecoder().decode(b.slice(12, 12 + n)); const a = answer(cmd); if (cmd.includes('?')) st.pending = a; }
      else if (b[0] === 2) st.reqTag = b[1];
      return { status: 'ok' };
    },
    async transferIn() {
      await new Promise(r => setTimeout(r, st.pending && st.pending.match(/e-0/) ? Math.max(5, st.avg * 0.3) : 2));
      const txt = new TextEncoder().encode((st.pending ?? '') + '\n'); st.pending = null;
      const out = new Uint8Array(12 + txt.length), dv = new DataView(out.buffer);
      out[0] = 2; out[1] = st.reqTag; out[2] = (~st.reqTag) & 0xFF; dv.setUint32(4, txt.length, true); out[8] = 1; out.set(txt, 12);
      return { status: 'ok', data: new DataView(out.buffer) };
    },
  };
  const usb = { addEventListener() {}, getDevices: async () => (window.__granted ? [dev] : []), requestDevice: async () => { window.__granted = true; return dev; } };
  Object.defineProperty(Navigator.prototype, 'usb', { get: () => usb, configurable: true });
})();

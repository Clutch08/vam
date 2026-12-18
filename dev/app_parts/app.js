
  /* =====================================================================
     APP SHELL (app.html): tabs, dialogs, help, status, projector monitor,
     pixel-art printer, power meter, meter recording, gray sweep
     ===================================================================== */
  const fmtP = (W) => (window.VamPMUtil ? VamPMUtil.fmtPower(W) : (W * 1e3).toFixed(4) + ' mW');

  // ---------------- tabs ----------------
  function setTab(t) {
    document.body.dataset.tab = t;
    document.querySelectorAll('.menubar .tab').forEach(b => b.classList.toggle('cur', b.dataset.tab === t));
    document.querySelectorAll('.pane').forEach(p => { p.hidden = p.dataset.pane !== t; });
    store.set('tab', t);
    if (t === 'cal') renderGrayCurve();
  }
  document.querySelectorAll('.menubar .tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

  // ---------------- floating dialogs (draggable Win95 windows) ----------------
  let zTop = 60;
  function openDlg(id) {
    const d = $(id); if (!d) return;
    if (d.hidden) {
      d.hidden = false;
      if (!d.dataset.placed) {
        const r = d.getBoundingClientRect();
        d.style.left = Math.max(10, (innerWidth - r.width) / 2) + 'px'; d.style.top = Math.max(10, (innerHeight - r.height) / 3) + 'px';
        d.dataset.placed = '1';
      }
    }
    d.style.zIndex = ++zTop;
  }
  document.querySelectorAll('[data-dlg]').forEach(b => b.addEventListener('click', () => openDlg(b.dataset.dlg)));
  document.querySelectorAll('.dlg').forEach(d => {
    d.addEventListener('mousedown', () => { d.style.zIndex = ++zTop; });
    d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => { d.hidden = true; }));
    const t = d.querySelector('.title');
    t.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      const r = d.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const mv = (ev) => { d.style.left = Math.max(0, Math.min(innerWidth - 60, ev.clientX - dx)) + 'px'; d.style.top = Math.max(0, Math.min(innerHeight - 30, ev.clientY - dy)) + 'px'; };
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up); e.preventDefault();
    });
  });

  // ---------------- help ----------------
  const HELP = {
    about: ['VAM Controller', `<p>One page for the whole printer: devices on the left, the job in the middle, what is happening on the right.</p>
      <p>Chrome or Edge only: Safari cannot talk to USB devices. Only one page or program can hold each device, so close the classic pages first.</p>
      <p>Settings are shared with the classic Print page (same browser storage), including the vial geometry.</p>`],
    proj: ['Projector', `<p><b>Connect</b> takes the projector's USB (LED control, pattern mode) and switches the LEDs off.
      <b>Open window</b> opens the black output window on the projector screen; click once inside it so it goes fullscreen.</p>
      <p><b>UV LED On/Off</b> with <b>Intensity</b> (dlp.py units, 110 in our tests). PRINT switches the LED on and off by itself.</p>
      <p>Pattern mode (Advanced…) needs the projector display set to 912 × 1140 and gives 1:1 mirrors with a linear gray response.</p>`],
    stage: ['Rotation stage', `<p><b>Connect</b> picks the ESP32's USB serial port (CP2102N / "usbserial"). <b>STOP</b> stops it at once; it also stops by itself 3 s after the page stops talking to it.</p>
      <p>PRINT zeroes and spins the stage by itself at the print speed. If connecting fails, another program (e.g. the old power-meter logger) may hold the port.</p>`],
    pm: ['Power meter', `<p>Thorlabs PM100D2 with the S130C sensor, over USB. <b>Zero</b> with the sensor covered.</p>
      <p>Every reading is stored with what the projector was showing at that moment (gray level, frame, stage angle, LED), so the CSVs pair light with output.
      The S130C reads at most 5 mW without its ND slider (~7 mW/cm² over the aperture): slide the filter in for full-white projector light.</p>`],
    part: ['Part', `<p>Drop an STL, choose which of its axes points <b>up</b> in the vial and its final <b>size</b>, then <b>Slice</b>. Check the side view: the part should stand the way you want it printed.</p>
      <p><b>Pattern</b>: ramp works for any part; binary mask uses all the light but only for solid round parts (refused otherwise). <b>Brightness</b>: 99.5th percentile is the safe default.
      After slicing, the dose check says whether the whole part gets more light than the resin around it.</p>
      <p>Advanced: rotation, wall margin, vertical position, number of angles, smoothing, gain.</p>`],
    print: ['Print', `<p>Needs the projector window fullscreen, the stage connected and a sinogram made for the current geometry.
      PRINT zeroes the stage, spins it at <b>Speed</b> and shows the frame that matches the measured angle, for the <b>Exposure time</b>. The UV LED is on only during the print (unless dry run).</p>
      <p><b>Esc</b> or ABORT stops everything and switches the LED off. Every print goes into the Print log (top right).</p>`],
    geom: ['Image alignment', `<p>Calibrate once per setup. With the alignment pattern on (LED at low current, or white paper at the vial), move the two vertical lines onto the vial's inner walls,
      the dashed line onto the rotation axis, and the horizontal lines to the printable height. Vial Ø sets the pixel size: one column = Ø ÷ width; in pattern mode one row = half a column.</p>`],
    tp: ['Test pattern', `<p>Shows an exact gray (no scaling) on the full field, the vial band, or a rectangle. Changes apply live while it is shown. The gray sweep uses the same shape.</p>`],
    gc: ['Gray curve', `<p>With the power meter connected and its sensor where the vial sits, the sweep shows each gray level for <b>Hold</b> seconds with black in between,
      and measures the mean power after <b>Settle</b> seconds, the dark level in the black gap before it, and the net power relative to gray 255. Uses the test pattern's shape.</p>
      <p>Run it in pattern mode for the printing response. Results stay in this browser until the next sweep; download the CSV.</p>`],
    pmrec: ['Power meter recording', `<p>The chart always shows the live reading. <b>Start recording</b> stores every reading with your label and with the projector state at that moment.
      The per-label table uses the last half of each label's readings, so the switching moment doesn't count.</p>`],
  };
  document.querySelectorAll('[data-help]').forEach(b => b.addEventListener('click', () => {
    const h = HELP[b.dataset.help]; if (!h) return;
    $('helpTitle').textContent = h[0]; $('helpBody').innerHTML = h[1]; openDlg('dlgHelp');
  }));

  // ---------------- projector monitor (mirror of what the output window draws) ----------------
  const monFull = document.createElement('canvas'), mctx = monFull.getContext('2d');
  let monImg = null, monKey = '';
  function monDims() { if (linked() && ost && ost.W) return [ost.W, ost.H]; const [w, h] = geomKey().split('x').map(Number); return [w, h]; }
  function monFrameK() {
    const s = MON.scene;
    if (s.kind === 'still') return s.k;
    if (s.kind === 'print' && sino && running && stage && stage.connected) {
      const a = stage.angleNow(); if (a == null) return null;
      const phi = s.dir * (a - (s.ang0 || 0)) + (s.offset || 0);
      return ((Math.round(phi / 360 * sino.nA) % sino.nA) + sino.nA) % sino.nA;
    }
    return null;
  }
  function renderMonitor() {
    const [W, H] = monDims();
    if (monFull.width !== W || monFull.height !== H) { monFull.width = W; monFull.height = H; monKey = ''; }
    const s = MON.scene, k = monFrameK();
    const key = JSON.stringify([s.kind, s.gray, s.rect, s.g, k, s.kind === 'print' && !running, W, H, MON.x0, MON.y0, MON.mirror, sino ? sino.nA : 0]);
    if (key === monKey) return false;
    monKey = key;
    mctx.fillStyle = '#000'; mctx.fillRect(0, 0, W, H);
    if (s.kind === 'geom' && s.g) {
      const g = s.g, col = `rgb(${g.gray | 0},${g.gray | 0},${g.gray | 0})`, L = Math.round(g.cx - g.w / 2), R = Math.round(g.cx + g.w / 2);
      mctx.fillStyle = col;
      if (g.style !== 'outline') mctx.fillRect(L, g.top, R - L + 1, g.bot - g.top + 1);
      if (g.style !== 'band') { mctx.fillRect(L - 3, g.top, 4, g.bot - g.top + 1); mctx.fillRect(R, g.top, 4, g.bot - g.top + 1); mctx.fillRect(L, g.top, R - L + 1, 3); mctx.fillRect(L, g.bot - 2, R - L + 1, 3);
        for (let y = g.top; y <= g.bot; y += 16) mctx.fillRect(Math.round(g.cx) - 1, y, 3, 8); }
    } else if (s.kind === 'pattern' && s.gray > 0) {
      mctx.fillStyle = `rgb(${s.gray},${s.gray},${s.gray})`; const r = s.rect; if (r) mctx.fillRect(r.x, r.y, r.w, r.h); else mctx.fillRect(0, 0, W, H);
    } else if (k != null && sino && (s.kind === 'still' || (s.kind === 'print' && running))) {
      const { frames, nu, nz } = sino;
      if (!monImg || monImg.width !== nu || monImg.height !== nz) monImg = mctx.createImageData(nu, nz);
      const d32 = new Uint32Array(monImg.data.buffer), off = k * nz * nu;
      for (let r = 0; r < nz; r++) for (let i = 0; i < nu; i++) { const v = frames[off + r * nu + (MON.mirror ? nu - 1 - i : i)]; d32[r * nu + i] = 0xFF000000 | (v << 16) | (v << 8) | v; }
      mctx.putImageData(monImg, MON.x0 ?? 0, MON.y0 ?? 0);
    }
    const mc = $('mon'), c2 = mc.getContext('2d');
    const sc = Math.min(mc.width / W, mc.height / H), dw = Math.round(W * sc), dh = Math.round(H * sc);
    c2.fillStyle = '#202020'; c2.fillRect(0, 0, mc.width, mc.height);
    c2.imageSmoothingEnabled = true; c2.drawImage(monFull, (mc.width - dw) / 2, (mc.height - dh) / 2, dw, dh);
    const what = { black: 'black', geom: 'alignment pattern', pattern: `gray ${s.gray}${s.rect ? ' · rectangle' : ' · full field'}`, still: `frame ${k}`, print: running ? `printing · frame ${k ?? '—'}` : 'black' }[s.kind] || s.kind;
    $('monInfo').textContent = `${what} · ${W}×${H}` + (linked() ? '' : ' · window not open');
    return true;
  }

  // ---------------- pixel-art printer ----------------
  const art = $('art'), actx = art.getContext('2d');
  const SPR = {   // 7×7 glyphs
    yes: ['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....', '.......'],
    no: ['#.....#', '##...##', '.##.##.', '..###..', '.##.##.', '##...##', '#.....#'],
  };
  function sprite(name, x, y, col) { actx.fillStyle = col; SPR[name].forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') actx.fillRect(x + i, y + j, 1, 1); }); }
  function px(x, y, w, h, c) { actx.fillStyle = c; actx.fillRect(x, y, w, h); }
  function drawArt() {
    const W = art.width, H = art.height;
    px(0, 0, W, H, '#0b1a24');
    for (let i = 0; i < 40; i++) { const x = (i * 53) % W, y = (i * 29) % 52; px(x, y, 1, 1, '#16303f'); }
    px(0, 78, W, 12, '#4a4a4a'); px(0, 78, W, 1, '#6e6e6e');
    const pc = proj && proj.connected, uv = pc && proj.led && proj.led.uv, sc = stage && stage.connected, mc = pm && pm.connected;
    const shown = MON.scene.kind !== 'black' && !(MON.scene.kind === 'print' && !running) && linked();
    // projector
    px(6, 44, 50, 30, '#2a2a2e'); px(7, 45, 48, 2, '#4a4a52'); px(8, 50, 30, 18, '#1b1b1f'); px(10, 52, 26, 1, '#3a3a42'); px(10, 56, 26, 1, '#3a3a42'); px(10, 60, 26, 1, '#3a3a42');
    px(42, 52, 10, 4, pc ? '#1f6a3d' : '#5a1f1f'); px(56, 52, 5, 12, '#111'); px(57, 54, 3, 8, uv ? '#b18cff' : '#333');
    px(10, 74, 6, 4, '#222'); px(46, 74, 6, 4, '#222');
    sprite(pc ? 'yes' : 'no', 27, 34, pc ? '#3cdc5a' : '#ff4040');
    // beam
    if (uv && shown) { actx.fillStyle = 'rgba(160,110,255,0.28)'; actx.beginPath(); actx.moveTo(61, 54); actx.lineTo(108, 18); actx.lineTo(108, 76); actx.lineTo(61, 62); actx.closePath(); actx.fill(); }
    // vial with the projected frame
    px(106, 10, 28, 4, '#d0d0d0'); px(108, 14, 24, 62, '#9fc7e6'); px(110, 16, 20, 58, '#0d2433');
    if (shown) {
      const g = geom();
      try {
        actx.save(); actx.imageSmoothingEnabled = true; actx.globalAlpha = uv ? 1 : 0.45;
        actx.drawImage(monFull, Math.round(g.cx - g.w / 2), g.top, Math.round(g.w), g.bot - g.top, 110, 16, 20, 58);
        actx.globalCompositeOperation = 'multiply'; actx.fillStyle = '#b48cff'; actx.fillRect(110, 16, 20, 58); actx.restore();
      } catch (_) { actx.restore(); }
    }
    px(108, 14, 1, 62, '#d8f0ff');
    // stage
    px(100, 76, 40, 3, '#8a8a8a'); px(102, 79, 36, 7, sc ? '#3a3a3a' : '#2a2a2a'); px(116, 86, 8, 4, '#222');
    const a = sc ? stage.angleNow() : null;
    if (a != null) { const x = Math.round(120 + 17 * Math.sin(a * Math.PI / 180)), front = Math.cos(a * Math.PI / 180) > 0; px(x, 77, 2, 1, front ? '#ffd24a' : '#806a20'); }
    sprite(sc ? 'yes' : 'no', 141, 70, sc ? '#3cdc5a' : '#ff4040');
    // power meter sensor (S130C slab) + cable
    px(140, 36, 5, 26, '#151515'); px(141, 40, 3, 12, mc ? '#3a3a40' : '#262626');
    actx.fillStyle = '#1a1a1a'; for (let i = 0; i < 26; i++) px(145 + i, 60 + Math.round(6 * Math.sin(i / 8)), 1, 1, '#1a1a1a');
    // PM100D2: red rubber body, white face, screen, d-pad
    px(170, 30, 64, 44, '#c8202a'); px(169, 32, 1, 40, '#c8202a'); px(234, 32, 1, 40, '#c8202a'); px(170, 30, 1, 1, '#0b1a24'); px(233, 30, 1, 1, '#0b1a24');
    px(173, 33, 58, 38, '#ececec'); px(176, 36, 34, 26, '#14243a'); px(176, 36, 34, 4, '#22364f');
    if (mc && pmLast) {
      const mw = pmLast.W * 1e3, txt = Math.abs(mw) >= 100 ? mw.toFixed(1) : Math.abs(mw) >= 10 ? mw.toFixed(2) : mw.toFixed(3);
      actx.fillStyle = '#9fe8d8'; actx.font = '9px monospace'; actx.textBaseline = 'top'; actx.fillText(txt, 178, 43);
      actx.font = '6px monospace'; actx.fillText('mW', 200, 54);
    } else { actx.fillStyle = '#44607a'; actx.font = '9px monospace'; actx.textBaseline = 'top'; actx.fillText('----', 182, 43); }
    px(216, 40, 5, 5, '#9a9a9a'); px(216, 50, 5, 5, '#9a9a9a'); px(211, 45, 5, 5, '#9a9a9a'); px(221, 45, 5, 5, '#9a9a9a'); px(216, 45, 5, 5, '#bdbdbd');
    px(224, 34, 5, 4, '#8090c0'); px(178, 64, 8, 4, '#9a9a9a'); px(190, 64, 8, 4, '#9a9a9a'); px(202, 64, 8, 4, '#9a9a9a');
    sprite(mc ? 'yes' : 'no', 198, 20, mc ? '#3cdc5a' : '#ff4040');
  }

  // ---------------- power meter ----------------
  const pm = ('VamPM100' in window) ? new VamPM100() : null;
  const pmBuf = [];     // every reading while connected (last ~4 h)
  let pmLast = null;
  const pmChart = pm ? new VamChart($('pmChart'), { yLabel: 'mW', window: 120, markLabels: false }) : null;
  const mpChart = pm ? new VamChart($('mpChart'), { yLabel: 'mW', window: 120 }) : null;
  for (const id of ['pmWl', 'pmAvg', 'pmBw', 'pmArea', 'mpUnits', 'mpWin', 'swLevels', 'swHold', 'swGap', 'swSettle']) {
    if (saved[id] != null) $(id).value = saved[id];
    $(id).addEventListener('change', () => { saved[id] = $(id).value; store.set('fields', saved); });
  }
  if (saved.swLed != null) $('swLed').checked = !!saved.swLed;
  $('swLed').addEventListener('change', () => { saved.swLed = $('swLed').checked; store.set('fields', saved); });
  const pmArea = () => Math.max(1e-6, parseFloat($('pmArea').value) || 0.7088);
  const pmCfg = () => ({ wl: parseFloat($('pmWl').value) || 405, avg: Math.max(1, parseInt($('pmAvg').value) || 100), lowBandwidth: $('pmBw').value === 'low' });
  function projState() {
    const s = MON.scene, k = monFrameK(), a = stage && stage.connected ? stage.angleNow() : null;
    const live = linked() && !(s.kind === 'print' && !running);
    return { scene: live ? s.kind : 'no window', gray: live && s.kind === 'pattern' ? s.gray : live && s.kind === 'black' ? 0 : null, k: live ? k : null,
      ang: a == null ? null : a, uv: !!(proj && proj.connected && proj.led && proj.led.uv), cur: proj && proj.led && proj.led.cur ? proj.led.cur[0] : '', mode: proj && proj.mode || '' };
  }
  function renderPm() {
    const c = pm && pm.connected;
    $('icPm').textContent = c ? '✓' : '✗'; $('icPm').className = 'ic ' + (c ? 'yes' : 'no');
    $('btnPmConn').textContent = c ? 'Disconnect' : 'Connect';
    $('btnPmZero').disabled = !c; $('btnPmApply').disabled = !c;
    $('pmIdn').innerHTML = !pm || !VamPM100.supported ? '<span class="err">WebUSB unavailable (use Chrome or Edge)</span>' : c ? `${pm.idn}<br>${pm.sensor}` : 'not connected';
    const s = pm && pm.settings;
    $('pmSet').textContent = c && s ? `λ ${s.wavelength_nm} nm · avg ${s.avg_count} · bandwidth ${s.bandwidth_low ? 'low' : 'high'} · zero ${fmtP(s.zero_W)}` : '—';
    if (!c) { $('pmMini').textContent = '—'; $('pmBig').textContent = ''; $('pmBig2').textContent = ''; }
  }
  async function pmAfterConnect() { const s = await pm.setup(pmCfg()); if (s.error) msg('warn', 'Power meter reports: ' + s.error); pm.start(); renderPm(); }
  if (pm) {
    pm.addEventListener('reading', (e) => {
      const { t, wall, W } = e.detail, ps = projState();
      const r = Object.assign({ wall, W }, ps);
      pmBuf.push(r); if (pmBuf.length > 60000) pmBuf.splice(0, 10000);
      pmLast = e.detail;
      const lab = ps.scene === 'pattern' ? 'g' + ps.gray : ps.scene;
      pmChart.push(t, W * 1e3, lab);
      const u = $('mpUnits').value;
      mpChart.push(t, u === 'uW' ? W * 1e6 : u === 'irr' ? W * 1e3 / pmArea() : W * 1e3, mpLabel || lab);
      $('pmMini').textContent = fmtP(W); $('pmBig').textContent = fmtP(W) + ` · ${(W * 1e3 / pmArea()).toFixed(4)} mW/cm²`;
      $('mpBig').textContent = fmtP(W); $('mpBig2').textContent = `${(W * 1e3 / pmArea()).toFixed(4)} mW/cm²`;
      if (mpRecording) { mpRec.push(Object.assign({ label: mpLabel, wl: pm.settings.wavelength_nm, area: pmArea() }, r)); if (mpRec.length % 20 === 0) renderMpInfo(); }
    });
    pm.addEventListener('status', renderPm);
    pm.addEventListener('error', (e) => msg('warn', 'Power meter: ' + e.detail));
    if (VamPM100.supported) pm.autoConnect().then(ok => { if (ok) pmAfterConnect().then(() => msg('ok', 'Power meter reconnected.')).catch(e => msg('err', 'Power meter: ' + e.message)); });
  }
  $('btnPmConn').addEventListener('click', async () => {
    if (!pm || !VamPM100.supported) return msg('err', 'WebUSB is not available in this browser. Use Chrome or Edge.');
    if (pm.connected) { await pm.disconnect(); renderPm(); return; }
    try { await pm.connect(); await pmAfterConnect(); msg('ok', `Power meter connected: ${pm.idn}.`); } catch (e) { if (e.name !== 'NotFoundError') msg('err', 'Power meter: ' + e.message); }
    renderPm();
  });
  $('btnPmApply').addEventListener('click', async () => {
    try { pm.stop(); await pm.chain; const s = await pm.setup(pmCfg()); if (s.error) msg('warn', 'Power meter reports: ' + s.error); pm.start(); renderPm(); msg('ok', 'Meter settings applied.'); }
    catch (e) { msg('err', 'Power meter: ' + e.message); }
  });
  $('btnPmZero').addEventListener('click', async () => {
    msg('', 'Zeroing the power meter: keep the sensor covered…');
    try { const z = await pm.zero(); msg('ok', `Meter zeroed (offset ${fmtP(z)}).`); renderPm(); } catch (e) { msg('err', 'Zero: ' + e.message); }
  });
  $('mpWin').addEventListener('change', () => { mpChart.opts.window = +$('mpWin').value; });
  $('mpUnits').addEventListener('change', () => { mpChart.clear(); mpChart.opts.yLabel = { mW: 'mW', uW: 'µW', irr: 'mW/cm²' }[$('mpUnits').value]; });
  if (mpChart) { mpChart.opts.window = +$('mpWin').value; mpChart.opts.yLabel = { mW: 'mW', uW: 'µW', irr: 'mW/cm²' }[$('mpUnits').value]; }

  const isoL = (ms) => { const d = new Date(ms), p = (n, k = 2) => String(n).padStart(k, '0'), off = -d.getTimezoneOffset(), sg = off >= 0 ? '+' : '-';
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}${sg}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`; };
  const csvEsc = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const stampNow = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  function downloadText(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
  const PMCOLS = 'timestamp,t_s,power_W,power_mW,irradiance_mW_cm2,label,projector_scene,gray_shown,frame_k,stage_angle_deg,uv_led,led_current,projector_mode,wavelength_nm,area_cm2';
  const pmRow = (r, t0, label) => [isoL(r.wall), ((r.wall - t0) / 1000).toFixed(3), r.W.toExponential(6), (r.W * 1e3).toFixed(6), (r.W * 1e3 / (r.area || pmArea())).toFixed(6), csvEsc(label ?? r.label ?? ''),
    r.scene, r.gray ?? '', r.k ?? '', r.ang == null ? '' : r.ang.toFixed(2), r.uv ? 'on' : 'off', r.cur ?? '', r.mode ?? '', r.wl ?? (pm && pm.settings ? pm.settings.wavelength_nm : ''), (r.area || pmArea()).toFixed(5)].join(',');
  $('btnPmCsv').addEventListener('click', () => {
    if (!pmBuf.length) return msg('err', 'No meter readings yet.');
    downloadText(`pm100_all_${stampNow()}.csv`, [PMCOLS].concat(pmBuf.map(r => pmRow(r, pmBuf[0].wall, ''))).join('\r\n') + '\r\n');
  });

  // ---------------- power meter tab: recording with labels ----------------
  let mpRec = [], mpRecording = false, mpLabel = '';
  function renderMpInfo() {
    $('mpRec').textContent = mpRecording ? 'Stop recording' : 'Start recording'; $('mpRec').classList.toggle('on', mpRecording);
    $('mpInfo').textContent = `${mpRec.length} rows` + (mpRec.length ? ` · ${((mpRec[mpRec.length - 1].wall - mpRec[0].wall) / 1000).toFixed(0)} s` : '') + (mpLabel ? ` · label ${mpLabel}` : '');
  }
  function mpGroups() {
    const groups = [];
    for (const r of mpRec) { const g = groups[groups.length - 1]; if (g && g.label === r.label) g.rows.push(r); else groups.push({ label: r.label, rows: [r] }); }
    return groups.map(g => { const half = g.rows.slice(Math.floor(g.rows.length / 2)); return { label: g.label, from: g.rows[0].wall, to: g.rows[g.rows.length - 1].wall, n: g.rows.length, s: VamPMUtil.stats(half.map(r => r.W)), area: g.rows[0].area }; });
  }
  function renderMpSum() {
    const rows = mpGroups();
    $('mpSum').tHead.innerHTML = '<tr><th>label</th><th>start</th><th>s</th><th>n</th><th>mean (last half)</th><th>sd %</th><th>mW/cm²</th></tr>';
    $('mpSum').tBodies[0].innerHTML = rows.slice(-200).reverse().map(r => `<tr><td>${csvEsc(r.label).replace(/</g, '&lt;') || '(none)'}</td><td>${isoL(r.from).slice(11, 19)}</td><td>${((r.to - r.from) / 1000).toFixed(1)}</td><td>${r.n}</td>` +
      `<td>${r.s ? fmtP(r.s.mean) : ''}</td><td>${r.s && r.s.mean ? (100 * r.s.sd / r.s.mean).toFixed(2) : ''}</td><td>${r.s ? (r.s.mean * 1e3 / r.area).toFixed(4) : ''}</td></tr>`).join('');
  }
  $('mpRec').addEventListener('click', () => {
    if (!mpRecording && !(pm && pm.connected)) return msg('err', 'Connect the power meter first.');
    mpRecording = !mpRecording; renderMpInfo(); msg('', mpRecording ? 'Recording power meter readings.' : 'Recording stopped.');
  });
  const setMpLabel = () => { mpLabel = $('mpLabel').value.trim(); renderMpInfo(); };
  $('mpSetLabel').addEventListener('click', setMpLabel);
  $('mpLabel').addEventListener('keydown', e => { if (e.key === 'Enter') setMpLabel(); });
  $('mpCsv').addEventListener('click', () => {
    if (!mpRec.length) return msg('err', 'Nothing recorded yet.');
    downloadText(`pm100_${stampNow()}.csv`, [PMCOLS].concat(mpRec.map(r => pmRow(r, mpRec[0].wall))).join('\r\n') + '\r\n');
  });
  $('mpSumCsv').addEventListener('click', () => {
    const rows = mpGroups(); if (!rows.length) return msg('err', 'Nothing recorded yet.');
    const lines = ['label,start,end,duration_s,n_all,n_used,mean_W,sd_W,sd_pct,irradiance_mW_cm2'];
    for (const r of rows) lines.push([csvEsc(r.label), isoL(r.from), isoL(r.to), ((r.to - r.from) / 1000).toFixed(2), r.n, r.s ? r.s.n : 0, r.s ? r.s.mean.toExponential(6) : '', r.s ? r.s.sd.toExponential(3) : '',
      r.s && r.s.mean ? (100 * r.s.sd / r.s.mean).toFixed(3) : '', r.s ? (r.s.mean * 1e3 / r.area).toFixed(6) : ''].join(','));
    downloadText(`pm100_${stampNow()}_per_label.csv`, lines.join('\r\n') + '\r\n');
  });
  let mpClrArm = 0;
  $('mpClear').addEventListener('click', () => {
    if (Date.now() - mpClrArm > 3000) { mpClrArm = Date.now(); $('mpClear').textContent = `Click again to delete ${mpRec.length} rows`; setTimeout(() => { $('mpClear').textContent = 'Clear…'; }, 3000); return; }
    mpRec = []; renderMpInfo(); renderMpSum(); $('mpClear').textContent = 'Clear…'; mpClrArm = 0;
  });
  addEventListener('beforeunload', (e) => { if (mpRec.length) { e.preventDefault(); e.returnValue = ''; } });

  // ---------------- gray sweep (power meter) ----------------
  let sweep = null, gc = store.get('gc', null);
  const sleepAbortable = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (!sweep || sweep.abort) return false; await new Promise(r => setTimeout(r, Math.min(100, end - Date.now()))); } return true; };
  const pmStats = (a, b) => VamPMUtil.stats(pmBuf.filter(x => x.wall >= a && x.wall <= b).map(x => x.W));
  $('btnSweep').addEventListener('click', async () => {
    if (sweep || running) return;
    if (!pm || !pm.connected) return msg('err', 'Connect the power meter first: the gray curve is measured with it.');
    if (!linked()) return msg('err', 'Open the projector window first.');
    if (!ost.fs) msg('warn', 'Projector window is not fullscreen: the sweep lights whatever area the window covers.');
    const lv = $('swLevels').value.split(/[,;\s]+/).filter(Boolean).map(Number).filter(v => Number.isFinite(v) && v >= 0 && v <= 255).map(Math.round);
    const hold = +$('swHold').value, gap = +$('swGap').value, settle = Math.max(0, +$('swSettle').value);
    if (!lv.length || !(hold > 0) || !(gap > 0)) return msg('err', 'Check the levels, hold and black times.');
    if (settle >= hold) return msg('err', 'Settle must be shorter than hold.');
    const shape = tpSpec();
    sweep = { abort: false };
    gc = { id: 'S' + stampNow(), levels: [], shape: shape.desc, hold, gap, settle, mode: proj && proj.mode || '', led: $('swLed').checked ? +$('ledCur').value : 'not switched', wl: pm.settings.wavelength_nm, area: pmArea(), started: isoL(Date.now()) };
    running = true; renderPrintReady(); $('fsSweep').disabled = true; $('btnSweep').disabled = true; $('btnSweepStop').disabled = false;
    geomShown = false; renderGeomBtn(); if (tpShown) { tpShown = false; $('btnTp').textContent = 'Show test pattern'; $('btnTp').classList.remove('on'); }
    let ledOn = false;
    try {
      if ($('swLed').checked && proj && proj.connected) { await proj.ledUv(+$('ledCur').value); ledOn = true; }
      for (let i = 0; i < lv.length && !sweep.abort; i++) {
        const g = lv[i];
        send({ type: 'black' }); const d0 = Date.now();
        $('swInfo').textContent = `level ${i + 1}/${lv.length}: black, then gray ${g}`;
        if (!await sleepAbortable(gap * 1000)) break;
        const d1 = Date.now();
        send({ type: 'pattern', gray: g, rect: shape.rect }); const t0 = Date.now();
        $('swInfo').textContent = `level ${i + 1}/${lv.length}: gray ${g} for ${hold} s`;
        if (!await sleepAbortable(hold * 1000)) break;
        const t1 = Date.now();
        const on = pmStats(t0 + settle * 1000, t1), dark = pmStats(d0 + Math.min(settle, gap / 2) * 1000, d1);
        if (on) gc.levels.push({ gray: g, mean: on.mean, sd: on.sd, n: on.n, dark: dark ? dark.mean : null, t0, t1 });
        store.set('gc', gc); renderGrayCurve();
      }
    } catch (e) { msg('err', 'Sweep: ' + e.message); }
    send({ type: 'black' });
    if (ledOn) { try { await proj.ledOff(); } catch (_) {} }
    const n = gc.levels.length, aborted = sweep.abort;
    sweep = null; running = false; renderPrintReady(); $('fsSweep').disabled = false; $('btnSweep').disabled = false; $('btnSweepStop').disabled = true;
    $('swInfo').textContent = aborted ? `stopped after ${n} levels` : `done: ${n} levels`;
    msg(aborted ? 'warn' : 'ok', `Gray sweep ${aborted ? 'stopped' : 'finished'}: ${n} levels measured.`);
    store.set('gc', gc); renderGrayCurve();
  });
  $('btnSweepStop').addEventListener('click', () => { if (sweep) sweep.abort = true; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && sweep) sweep.abort = true; });
  function renderGrayCurve() {
    const rows = gc ? gc.levels.slice().sort((a, b) => a.gray - b.gray) : [];
    const ref = rows.find(x => x.gray === 255), refNet = ref ? ref.mean - (ref.dark ?? 0) : null, norm = $('gcNorm').checked && refNet > 0;
    $('gcTable').tHead.innerHTML = '<tr><th>gray</th><th>mean</th><th>sd %</th><th>n</th><th>dark</th><th>net</th><th>rel. 255</th><th>mW/cm²</th></tr>';
    $('gcTable').tBodies[0].innerHTML = rows.map(x => { const net = x.mean - (x.dark ?? 0);
      return `<tr><td>${x.gray}</td><td>${fmtP(x.mean)}</td><td>${x.mean ? (100 * x.sd / x.mean).toFixed(2) : ''}</td><td>${x.n}</td><td>${x.dark == null ? '' : fmtP(x.dark)}</td><td>${fmtP(net)}</td>` +
        `<td>${refNet ? (net / refNet).toFixed(4) : ''}</td><td>${(x.mean * 1e3 / (gc.area || pmArea())).toFixed(4)}</td></tr>`; }).join('');
    if (gc && !sweep) $('swInfo').textContent = rows.length ? `last sweep ${gc.started.slice(0, 16).replace('T', ' ')} · ${rows.length} levels · ${gc.mode || 'mode ?'} · LED ${gc.led}` : '';
    const cv = $('gcurve'), dpr = devicePixelRatio || 1, W = Math.round(cv.clientWidth * dpr) || 500, H = Math.round(cv.clientHeight * dpr) || 180;
    if (!cv.clientWidth) return;
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    if (!rows.length) { c.fillStyle = '#808080'; c.font = `${12 * dpr}px Tahoma, sans-serif`; c.fillText('no sweep yet', 12 * dpr, 20 * dpr); return; }
    const val = x => norm ? (x.mean - (x.dark ?? 0)) / refNet : x.mean * 1e3, err = x => norm ? x.sd / refNet : x.sd * 1e3;
    const hi = Math.max(...rows.map(x => val(x) + err(x)), norm ? 1 : 0) * 1.05 || 1, lo = Math.min(0, ...rows.map(val));
    const L = 52 * dpr, R = 10 * dpr, T = 8 * dpr, B = 22 * dpr, X = v => L + v / 255 * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    c.font = `${10 * dpr}px "Lucida Console", monospace`; c.fillStyle = '#9a9a9a'; c.strokeStyle = '#303030'; c.lineWidth = 1;
    for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = Y(v); c.beginPath(); c.moveTo(L, y); c.lineTo(W - R, y); c.stroke(); c.textAlign = 'right'; c.fillText(v.toFixed(norm ? 2 : 3), L - 4 * dpr, y + 3 * dpr); }
    c.textAlign = 'center'; for (const v of [0, 64, 128, 192, 255]) c.fillText(v, X(v), H - 6 * dpr);
    if (norm) { c.strokeStyle = '#806a20'; c.setLineDash([4 * dpr, 4 * dpr]); c.beginPath(); c.moveTo(X(0), Y(0)); c.lineTo(X(255), Y(1)); c.stroke(); c.setLineDash([]); }
    c.strokeStyle = '#7fffd4'; c.fillStyle = '#7fffd4'; c.lineWidth = 1.5 * dpr; c.beginPath();
    rows.forEach((x, i) => { const p = [X(x.gray), Y(val(x))]; i ? c.lineTo(...p) : c.moveTo(...p); }); c.stroke();
    for (const x of rows) { c.beginPath(); c.arc(X(x.gray), Y(val(x)), 2.5 * dpr, 0, 2 * Math.PI); c.fill(); }
  }
  $('gcNorm').addEventListener('change', renderGrayCurve);
  $('btnGcCsv').addEventListener('click', () => {
    if (!gc || !gc.levels.length) return msg('err', 'No gray sweep yet.');
    const rows = gc.levels.slice().sort((a, b) => a.gray - b.gray), ref = rows.find(x => x.gray === 255), refNet = ref ? ref.mean - (ref.dark ?? 0) : null;
    const lines = ['sweep_id,gray,mean_W,sd_W,n,dark_W,net_W,rel_to_255,irradiance_mW_cm2,projector_mode,led_current,shape,hold_s,gap_s,settle_s,wavelength_nm,area_cm2,level_start'];
    for (const x of rows) { const net = x.mean - (x.dark ?? 0);
      lines.push([gc.id, x.gray, x.mean.toExponential(6), x.sd.toExponential(3), x.n, x.dark == null ? '' : x.dark.toExponential(4), net.toExponential(6), refNet ? (net / refNet).toFixed(5) : '',
        (x.mean * 1e3 / gc.area).toFixed(6), gc.mode, gc.led, csvEsc(gc.shape), gc.hold, gc.gap, gc.settle, gc.wl, (+gc.area).toFixed(5), isoL(x.t0)].join(',')); }
    downloadText(`gray_curve_${gc.id}_${gc.mode || 'mode'}.csv`, lines.join('\r\n') + '\r\n');
  });

  // ---------------- status: device icons, status bar, title ----------------
  function renderShell() {
    const pc = proj && proj.connected;
    $('icProj').textContent = pc ? '✓' : '✗'; $('icProj').className = 'ic ' + (pc ? 'yes' : 'no');
    $('btnHid').textContent = pc ? 'Connected' : 'Connect';
    const c = linked();
    $('projMini').innerHTML = `window: ${c ? (ost.fs ? '<span class="ok">fullscreen</span>' : '<span class="warn">not fullscreen</span>') : 'not open'}` +
      (pc && proj.mode ? ` · ${proj.mode} mode` : '') + (pc && proj.led ? ` · ${proj.led.uv ? '<span class="err">UV on</span>' : 'LED off'}` : '');
    const sc = stage && stage.connected;
    $('icStage').textContent = sc ? '✓' : '✗'; $('icStage').className = 'ic ' + (sc ? 'yes' : 'no');
    $('btnSt').textContent = sc ? 'Disconnect' : 'Connect';
    $('sbMode').textContent = pc && proj.mode ? `${proj.mode} mode` : 'projector —';
    const a = sc ? stage.angleNow() : null;
    $('sbAngle').textContent = a == null ? 'stage —' : `stage ${(((a % 360) + 360) % 360).toFixed(1)}°`;
    $('sbPower').textContent = pm && pm.connected && pmLast ? `meter ${fmtP(pmLast.W)}` : 'meter —';
    $('sbHint').textContent = running ? (sweep ? 'Gray sweep running (Esc stops)' : 'Printing (Esc aborts)') : sino ? `Sinogram ready: ${sino.nA} angles × ${sino.nu} × ${sino.nz}` : 'Ready';
    $('titleFile').textContent = (sinoInfo && sinoInfo.name) || stlName || 'no part loaded';
  }

  // ---------------- animation loop ----------------
  let lastShell = 0;
  function frameLoop(t) {
    renderMonitor();
    drawArt();
    if (t - lastShell > 250) { lastShell = t; renderShell(); if (pmChart) pmChart.draw(); if (mpChart && document.body.dataset.tab === 'meter') { mpChart.draw(); renderMpSum(); } }
    setTimeout(() => requestAnimationFrame(frameLoop), 80);
  }

  function appInit() {
    setTab(store.get('tab', 'print'));
    renderPm(); renderMpInfo(); renderGrayCurve();
    requestAnimationFrame(frameLoop);
  }

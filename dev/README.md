# dev/ — test harness for vam-controller (not used by the live pages)

- `mock_usb_init.js` — fake WebUSB PM100D2 (USBTMC + SCPI) injected with Playwright `add_init_script`.
  `window.__fakeLight = W` sets the power; `window.__followLamp = true` makes the power follow the gray named in
  `#monInfo` (app.html) or `#lamp` (calibration.html): 1 µW dark + 3 mW × (gray/255)^1.6.
- `test_app.py` — headless test of app.html: dialogs, help, meter connect, STL slice (24 angles), projector window,
  still frame + monitor, power-meter recording CSV, gray sweep + CSV. Expects a local server on :8766 serving the repo (the controller is index.html)
  and STLs in `testdata/` (copy `test_tube_2.stl` from `vam-calibration/data/parts/`). Uses /usr/bin/google-chrome.
- `test_meter.py`, `test_cal.py` — same for meter.html and calibration.html.
- `build_app.py` + `app_parts/` — how app.html v0.1 was first generated from print.html's script (head/body/app.js).
  **app.html is now the source of truth: edit it directly.** Do not re-run the build (print.html is frozen).
- `test_robust.py` — app.html v0.2 robustness: demo mode (`../demo.js` = fake WebUSB meter, WebHID projector, Web Serial stage),
  every simulated failure and its explanation, Copy/Download report contents, system check (Windows-like projector screen
  1920×1080 at 125 %), unplug/replug, sleep/wake, page errors, and a browser without USB APIs. 56 checks, ~2 min.
  `demo.js` is also the fake projector and stage the older tests lacked.
- `test_calib.py` — Calibrate tab in demo mode, every shape × gray × screen × target compared pixel by pixel with the projector window
  and the monitor; alignment, arrow keys, window closed/reloaded/reopened, pattern/video mode, odd values, gray curve and its interruptions. 422 checks, ~6 min.
- `test_hidden.mjs` — projector window covered while Chrome slows background timers (plain Chrome, not Playwright). ~90 s.
- `test_print.py` — Print tab in demo mode: every up axis × size mode × position × screen against shapes computed from scratch, gray levels for every
  brightness/gain/smoothing, stale-sinogram protection, projected pixels incl. mirror, npz round trip, timed prints, 13 ways to interrupt a print,
  ABORT at every moment of the start. 799 checks, ~12 min; run sections separately, e.g. `test_print.py prints faults`.
- `test_print_hidden.mjs` — a 48 s print while the control page is covered (needs any STL as 2nd argument). ~70 s.

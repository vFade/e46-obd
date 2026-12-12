// E46 OBD: UI and app flow.
import { PIDS, defFor, formatValue, convert, unitLabel, decodeMonitorStatus, readinessVerdict, isRangePid } from './obd.js';
import { Elm327 } from './elm327.js';
import { BleTransport, hasWebBluetooth } from './ble.js';
import { DemoTransport, SCENARIOS } from './demo.js';
import { Poller } from './poller.js';
import { describeDtc, searchUrl } from './dtc-db.js';
import { analyzeThermostat, analyzeTrims, analyzeO2, analyzeCharging, THERMO, CRUISE_SPEED } from './checks.js';
import { loadSettings, saveSettings, ENGINES, saveSession, listSessions, deleteSession, newId, sessionCsv } from './store.js';
import { gaugeSvg, updateGauge, sparkline, timeChart, trimBar, esc } from './charts.js';

const VERSION = '1.0.0';
const BLUEFY_URL = 'https://apps.apple.com/app/id1492822055';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s, el = document) => el.querySelector(s);

// ---------------------------------------------------------------- icons
const P = {
  gauge: '<path d="M12 14l4-4"/><path d="M3.3 17a9 9 0 1 1 17.4 0"/>',
  alert: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  pulse: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  more: '<circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/><circle cx="5" cy="12" r="1.2"/>',
  bt: '<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
  thermo: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/>',
  wind: '<path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/>',
  wave: '<path d="M2 12c2-5 4-5 6 0s4 5 6 0 4-5 6 0"/>',
  battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 11v2M10 11v2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  dash: '<path d="M5 12h14"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  engine: '<path d="M3 10v6M3 13h3M6 9h3V7h5v2h2l2 2h3v5h-3l-2 2H9l-3-3V9z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
  car: '<path d="M5 17h14M5 17a2 2 0 1 1-4 0v-4l2-5h18l2 5v4a2 2 0 1 1-4 0"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;

// ---------------------------------------------------------------- state
const settings = loadSettings();
const state = {
  tab: 'live',
  seg: { live: 'gauges', codes: 'codes' },
  conn: 'idle', // idle | connecting | connected | reconnecting | error
  connStep: 0,
  connError: null,
  kind: null,
  transport: null,
  elm: null,
  poller: null,
  values: {},
  hist: {},
  dtc: emptyDtc(),
  monitor: null,
  vehicle: {},
  recording: null,
  check: null,
  checkView: null,
  sessions: [],
  sheetKind: null,
  term: [],
};
function emptyDtc() {
  return { loaded: false, loading: false, stored: [], pending: [], permanent: [], freeze: null, error: null };
}

const units = () => ({ temp: settings.temp, speed: settings.speed === 'mph' ? 'mph' : 'kmh' });
const engine = () => ENGINES[settings.engine] || ENGINES.petrol6;
const clock = () => (state.transport?.now ? state.transport.now() : Date.now());
const connected = () => state.conn === 'connected';
const supported = (key) => key === 'RV' || !!state.elm?.supported.has(key);
const parseKey = (k) => (k === 'RV' ? 'RV' : Number(k));
const val = (key) => state.values[key]?.v;
const fresh = (key, ms = 3500, since = 0) => {
  const x = state.values[key];
  return x && Date.now() - x.at < ms && x.at >= since ? x.v : undefined;
};
const disp = (key, v) => convert(defFor(key), v, units());
const unit = (key) => unitLabel(defFor(key), units());
const fmt = (key, v) => formatValue(defFor(key), v, units());
const fmtT = (c) => `${Math.round(disp(0x05, c))} ${unit(0x05)}`;
const fmtRange = (a, b) => `${Math.round(disp(0x05, a))}–${Math.round(disp(0x05, b))} ${unit(0x05)}`;
// Speed thresholds, rounded up to a friendly number in the user's units (60 km/h -> 40 mph).
const fmtS = (kmh) => `${Math.ceil(disp(0x0d, kmh) / 5) * 5} ${unit(0x0d)}`;
const tempWord = (c) => `${Math.round(disp(0x05, c))}${unit(0x05)}`;
const signed = (v) => (typeof v === 'number' ? `${v > 0 ? '+' : ''}${v.toFixed(1)}` : '—');

// ---------------------------------------------------------------- debug log
const debug = {
  lines: [],
  add(dir, text) {
    const t = new Date().toISOString().slice(11, 23);
    this.lines.push(`${t} ${dir === 'tx' ? '>' : '<'} ${String(text).replace(/\r/g, '\\r').replace(/\n/g, '\\n')}`);
    if (this.lines.length > 600) this.lines.splice(0, this.lines.length - 600);
  },
  note(text) {
    this.lines.push(`${new Date().toISOString().slice(11, 23)} # ${text}`);
  },
  text() {
    const head = [
      `E46 OBD ${VERSION} debug log`,
      `Browser: ${navigator.userAgent}`,
      `Web Bluetooth: ${hasWebBluetooth()}`,
      `Adapter: ${state.transport?.name || '-'} ${state.elm?.version || ''}`,
      `Service: ${state.transport?.serviceUuid || '-'}`,
      `Protocol: ${state.elm?.protocol || '-'} fast=${state.elm?.fast}`,
      `Supported: ${state.elm ? [...state.elm.supported].map((p) => p.toString(16)).join(',') : '-'}`,
      '',
    ];
    return head.concat(this.lines).join('\n');
  },
};

// ---------------------------------------------------------------- toast & sheet
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function openSheet(kind, html) {
  state.sheetKind = kind;
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-backdrop" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true"><div class="sheet-grab"></div><div class="sheet-body">${html}</div></div>`;
  requestAnimationFrame(() => root.classList.add('open'));
}
function setSheet(html) {
  const b = $('#sheet-root .sheet-body');
  if (b) b.innerHTML = html;
}
function closeSheet() {
  const root = $('#sheet-root');
  root.classList.remove('open');
  state.sheetKind = null;
  setTimeout(() => {
    if (!state.sheetKind) root.innerHTML = '';
  }, 250);
}

// ---------------------------------------------------------------- wake lock
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && settings.wakeLock && 'wakeLock' in navigator) {
      if (!wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => (wakeLock = null));
      }
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    /* not supported here */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && connected()) keepAwake(true);
});

// ---------------------------------------------------------------- connection
function friendlyError(e) {
  const code = e?.code || e?.message || '';
  if (code === 'NO_WEB_BLUETOOTH') {
    return { title: "This browser can't use Bluetooth", text: 'On iPhone, Safari and Chrome have no Web Bluetooth. Open this page in the free Bluefy browser instead.', bluefy: true };
  }
  if (code === 'NO_SERIAL_SERVICE') {
    const found = (e.found || []).join(', ') || 'none';
    return {
      title: "Couldn't find the adapter's data channel",
      text: `The adapter connected, but it didn't offer a Bluetooth service this app knows (services seen: ${found}). Open the free nRF Connect app, connect to the adapter and note the service UUID that has "notify" and "write" characteristics. Then enter it under More › Custom Bluetooth service and try again.`,
    };
  }
  if (code === 'ADAPTER_SILENT' || (code === 'TIMEOUT' && state.connStep <= 1)) {
    return { title: "The adapter isn't answering", text: 'Close the Carista app (the adapter talks to one app at a time), unplug the adapter for 10 seconds, plug it back in and try again.' };
  }
  if (['UNABLE TO CONNECT', 'BUS INIT ERROR', 'NO_RESPONSE', 'NO DATA', 'TIMEOUT', 'BUS ERROR', 'STOPPED'].includes(code)) {
    return { title: "The car didn't answer", text: 'The adapter is connected, but the engine computer did not reply. Turn the key to position 2 (dashboard lights on) or start the engine, check the adapter is pushed fully into the port, and try again. Waking the K-line takes a few seconds.' };
  }
  if (e?.name === 'NetworkError' || /GATT/i.test(e?.message || '')) {
    return { title: 'Bluetooth connection failed', text: 'Move the phone closer, make sure no other app is connected to the adapter, or switch Bluetooth off and on.' };
  }
  return { title: 'Connection failed', text: String(e?.message || e) };
}

async function connect(kind, scenario) {
  if (state.conn === 'connecting') return;
  const transport =
    kind === 'demo'
      ? new DemoTransport({ scenario, speed: settings.demoSpeed })
      : new BleTransport({ extraServices: settings.customService ? [settings.customService] : [] });
  state.conn = 'connecting';
  state.connError = null;
  state.connStep = 0;
  state.kind = kind;
  const picking = transport.connect(); // Bluetooth picker must open inside the tap
  refreshChrome();
  refreshConnectSheet();
  try {
    await picking;
    debug.note(`Connected to ${transport.name}${transport.serviceUuid ? ' via ' + transport.serviceUuid : ''}`);
    state.connStep = 1;
    refreshConnectSheet();
    const elm = new Elm327(transport, { log: (d, t) => debug.add(d, t) });
    await elm.initAdapter();
    state.connStep = 2;
    refreshConnectSheet();
    await elm.connectCar(settings.protocol);
    debug.note(`Car answered: protocol ${elm.protocol}, ${elm.supported.size} values`);
    state.transport = transport;
    state.elm = elm;
    transport.onDisconnect = () => onTransportLost();
    state.poller = new Poller(elm, { onValue, onLost: (e) => onAdapterLost(e) });
    state.values = {};
    state.hist = {};
    state.dtc = emptyDtc();
    state.monitor = null;
    state.monitorError = false;
    state.vehicle = {};
    state.conn = 'connected';
    state.poller.start();
    keepAwake(true);
    closeSheet();
    toast(kind === 'demo' ? 'Demo car connected' : `Connected · ${elm.protocolName}`);
    render();
    readMonitor();
  } catch (e) {
    debug.note(`Connect failed: ${e?.code || ''} ${e?.message || e}`);
    try {
      await transport.disconnect();
    } catch {
      /* ignore */
    }
    if (e?.name === 'NotFoundError' || /cancel/i.test(e?.message || '')) {
      state.conn = 'idle';
    } else {
      state.conn = 'error';
      state.connError = friendlyError(e);
    }
    refreshChrome();
    refreshConnectSheet();
  }
}

async function onTransportLost() {
  if (state.conn !== 'connected') return;
  state.poller?.stop();
  state.conn = 'reconnecting';
  refreshChrome();
  toast('Bluetooth dropped, reconnecting…');
  for (let i = 0; i < 3; i++) {
    await sleep(1500);
    try {
      await state.transport.reconnect();
      await state.elm.initAdapter();
      await state.elm.connectCar(settings.protocol);
      state.conn = 'connected';
      state.poller.start();
      updateWanted();
      refreshChrome();
      toast('Reconnected');
      return;
    } catch (e) {
      debug.note(`Reconnect ${i + 1} failed: ${e?.message || e}`);
    }
  }
  teardown('Connection lost. Tap the status button to connect again.');
}

async function onAdapterLost(e) {
  debug.note(`Adapter stopped answering: ${e?.code || e?.message || e}`);
  if (state.conn !== 'connected') return;
  state.conn = 'reconnecting';
  refreshChrome();
  try {
    await state.elm.initAdapter();
    await state.elm.connectCar(settings.protocol);
    state.conn = 'connected';
    state.poller.start();
    refreshChrome();
  } catch {
    teardown('The car stopped answering. Is the ignition still on?');
  }
}

function teardown(msg) {
  state.poller?.stop();
  state.transport?.disconnect().catch?.(() => {});
  if (state.recording) stopRecording(true);
  if (state.check?.running) {
    state.check.running = false;
    state.check.paused = true;
    if (state.check.id === 'thermostat') saveThermostat();
  }
  state.poller = null;
  state.elm = null;
  state.transport = null;
  state.conn = 'idle';
  keepAwake(false);
  if (msg) toast(msg);
  render();
}

// ---------------------------------------------------------------- values & polling
const RECORD_KEYS = [0x0c, 0x0d, 0x05, 0x0f, 0x10, 0x11, 0x04, 0x0e, 0x06, 0x07, 0x08, 0x09, 'RV'];
const HIST_MS = 10 * 60 * 1000;

function onValue(key, v) {
  const t = clock();
  state.values[key] = { v, t, at: Date.now() };
  const h = (state.hist[key] ||= []);
  h.push([t, v]);
  while (h.length && t - h[0][0] > HIST_MS) h.shift();
  if (state.recording) state.recording.samples.push([t, key, v]);
  const c = state.check;
  if (c?.running && c.id === 'thermostat') {
    if (key === 0x05) c.samples.push({ t, coolant: v, speed: fresh(0x0d, 8000) ?? null });
  }
  markDirty();
}

function viewKeys() {
  if (state.tab === 'live') {
    const s = state.seg.live;
    if (s === 'gauges') return [0x0c, 0x0d, 0x05, 'RV', ...settings.tiles];
    if (s === 'fuel') return [0x06, 0x07, 0x08, 0x09, 0x03, 0x0c, 0x05, ...o2Keys()];
    if (s === 'all') return allKeys();
  }
  if (state.tab === 'checks' && state.checkView && !state.check?.running) return [0x05, 0x0c, 0x0d, 'RV'];
  return [];
}

function updateWanted() {
  if (!state.poller) return;
  let keys = viewKeys();
  if (state.check?.running) keys = keys.concat(checkKeys());
  if (state.recording) keys = keys.concat(RECORD_KEYS);
  state.poller.setWanted(keys);
}

function o2Keys() {
  const sup = state.elm?.supported || new Set();
  const narrow = [0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b].filter((p) => sup.has(p));
  if (narrow.length) return narrow;
  const w1 = [0x24, 0x25, 0x28, 0x29].filter((p) => sup.has(p));
  return w1.length ? w1 : [0x34, 0x35, 0x38, 0x39].filter((p) => sup.has(p));
}

function allKeys() {
  const sup = state.elm?.supported || new Set();
  return [...sup].filter((p) => PIDS[p] && !isRangePid(p) && !PIDS[p].info).sort((a, b) => a - b).concat('RV');
}

async function readMonitor() {
  if (!connected()) return;
  try {
    const raw = await state.elm.readMonitorStatus();
    state.monitor = raw ? decodeMonitorStatus(raw) : null;
    state.monitorError = !raw;
  } catch {
    state.monitorError = true;
  }
  refreshChrome();
  if (state.tab === 'codes') render();
}

// ---------------------------------------------------------------- live updating
let dirty = false;
let raf = 0;
function markDirty() {
  dirty = true;
  if (!raf) raf = requestAnimationFrame(updateLive);
}

function gaugeCfg(key) {
  if (key === 0x0c) return { min: 0, max: 7000, zones: [{ from: 6500, to: 7000, cls: 'bad' }] };
  if (key === 0x0d) return { min: 0, max: Math.round(disp(0x0d, 260)), zones: [] };
  if (key === 0x05) {
    const T = THERMO[engine().fuel];
    const c = (v) => disp(0x05, v);
    return { min: c(40), max: c(130), zones: [{ from: c(40), to: c(70), cls: 'cold' }, { from: c(T.normal[0]), to: c(T.normal[1]), cls: 'good' }, { from: c(T.hot), to: c(130), cls: 'bad' }] };
  }
  return { min: 10, max: 16, zones: [{ from: 10, to: 12, cls: 'bad' }, { from: 13.3, to: 14.8, cls: 'good' }] };
}

function level(key, v) {
  if (typeof v !== 'number') return '';
  if (key === 0x05) {
    const T = THERMO[engine().fuel];
    if (v >= T.hot) return 'bad';
    if (v < 70) return 'cold';
    if (v >= T.normal[0] - 5 && v <= T.normal[1] + 3) return 'good';
    return '';
  }
  if (key === 0x0c) return v >= 6500 ? 'bad' : '';
  if (key === 'RV') return v < 12.2 ? 'bad' : v > 15 ? 'bad' : v >= 13.3 ? 'good' : '';
  return '';
}

function liveText(key) {
  if (connected() && !supported(key)) return 'n/a';
  return fmt(key, val(key));
}

let lastSlow = 0;
function updateLive() {
  raf = 0;
  if (!dirty) return;
  dirty = false;
  const root = $('#view');
  root.querySelectorAll('[data-live]').forEach((el) => {
    const t = liveText(parseKey(el.dataset.live));
    if (el.textContent !== t) el.textContent = t;
  });
  root.querySelectorAll('[data-gauge]').forEach((el) => {
    const key = parseKey(el.dataset.gauge);
    const cfg = gaugeCfg(key);
    const v = val(key);
    updateGauge(el, typeof v === 'number' ? disp(key, v) : null, cfg.min, cfg.max);
    el.dataset.level = level(key, v);
  });
  root.querySelectorAll('[data-trimbar]').forEach((el) => (el.innerHTML = trimBar(val(parseKey(el.dataset.trimbar)))));
  root.querySelectorAll('[data-total]').forEach((el) => {
    const b = Number(el.dataset.total);
    const tot = bankTotal(b);
    el.textContent = tot === null ? '—' : `${signed(tot)}%`;
    el.className = 'total ' + (tot === null ? '' : Math.abs(tot) > 10 ? 'bad' : Math.abs(tot) > 6 ? 'warn' : 'good');
  });
  if (Date.now() - lastSlow > 900) slowUpdate();
}

function slowUpdate() {
  lastSlow = Date.now();
  const root = $('#view');
  root.querySelectorAll('[data-spark]').forEach((el) => {
    const key = parseKey(el.dataset.spark);
    const h = (state.hist[key] || []).filter((p) => p[0] > clock() - 90000).map(([t, v]) => [t, disp(key, v)]);
    el.innerHTML = sparkline(h, { w: 120, h: 30 });
  });
  const o2 = $('[data-o2chart]', root);
  if (o2) o2.innerHTML = o2Chart();
  const fv = $('[data-fuel-verdict]', root);
  if (fv) fv.innerHTML = fuelVerdict();
  if (state.tab === 'checks' && state.checkView) updateCheckPanel();
  const rec = $('[data-rec]', root);
  if (rec && state.recording) rec.textContent = `${dur(clock() - state.recording.start)} · ${state.recording.samples.length.toLocaleString()} readings`;
  refreshPill();
}

setInterval(() => {
  checkTick();
  if (connected()) slowUpdate();
}, 500);

// ---------------------------------------------------------------- chrome (header, tabs)
const TABS = [
  ['live', 'Live', 'gauge'],
  ['codes', 'Codes', 'alert'],
  ['checks', 'Checks', 'pulse'],
  ['log', 'Log', 'list'],
  ['more', 'More', 'more'],
];

function refreshPill() {
  const el = $('#conn');
  const map = {
    idle: ['off', 'Connect'],
    error: ['bad', 'Connect'],
    connecting: ['busy', 'Connecting…'],
    reconnecting: ['busy', 'Reconnecting…'],
    connected: ['on', state.kind === 'demo' ? 'Demo car' : state.transport?.name || 'Connected'],
  };
  const [cls, text] = map[state.conn];
  const rate = connected() && state.poller?.rate ? `<small>${state.poller.rate.toFixed(1)}/s</small>` : '';
  const html = `<span class="dot ${cls}"></span><span class="pill-text">${esc(text)}</span>${rate}`;
  if (el.innerHTML !== html) el.innerHTML = html;
}

function refreshChrome() {
  refreshPill();
  $('#mil-flag').hidden = !(connected() && state.monitor?.mil);
  $('#mil-flag').innerHTML = icon('engine');
  $('.tabs').innerHTML = TABS.map(
    ([id, label, ic]) => `<button class="tab ${state.tab === id ? 'active' : ''}" data-action="tab" data-tab="${id}" aria-current="${state.tab === id ? 'page' : 'false'}">${icon(ic)}<span>${label}</span>${id === 'codes' && state.dtc.stored.length ? `<i class="badge">${state.dtc.stored.length}</i>` : ''}${id === 'log' && state.recording ? '<i class="badge rec"></i>' : ''}</button>`,
  ).join('');
}

// ---------------------------------------------------------------- views
function render() {
  const views = { live: viewLive, codes: viewCodes, checks: viewChecks, log: viewLog, more: viewMore };
  $('#view').innerHTML = views[state.tab]();
  refreshChrome();
  updateWanted();
  dirty = true;
  updateLive();
  slowUpdate();
}

function seg(group, items) {
  return `<div class="seg" role="tablist">${items
    .map(([v, label]) => `<button role="tab" class="${state.seg[group] === v ? 'active' : ''}" data-action="seg" data-group="${group}" data-value="${v}">${label}</button>`)
    .join('')}</div>`;
}

function emptyConnect(title = 'Connect to your car', text = 'Plug in the adapter, turn the ignition on, then connect.') {
  const noBt = !hasWebBluetooth();
  return `<div class="empty">
    <div class="empty-icon">${icon('car')}</div>
    <h2>${title}</h2>
    <p>${text}</p>
    <button class="btn primary" data-action="open-connect">${icon('bt')} Connect</button>
    ${noBt ? `<p class="hint">${icon('info')} Bluetooth isn't available in this browser. On iPhone, open this page in <a href="${BLUEFY_URL}" target="_blank" rel="noopener">Bluefy</a>. You can still try the demo car.</p>` : ''}
  </div>`;
}

// ---- Live
function viewLive() {
  const head = `<div class="page-head"><h1>Live</h1></div>${seg('live', [['gauges', 'Gauges'], ['fuel', 'Fuel & O2'], ['all', 'All data']])}`;
  if (!connected() && !Object.keys(state.values).length) return head + emptyConnect();
  if (state.seg.live === 'fuel') return head + viewFuel();
  if (state.seg.live === 'all') return head + viewAll();
  const gauge = (key) => {
    const d = defFor(key);
    return `<div class="gauge card" data-gauge="${key}">
      ${gaugeSvg(gaugeCfg(key))}
      <div class="g-center"><div class="g-val" data-live="${key}">—</div><div class="g-unit">${esc(unit(key))}</div></div>
      <div class="g-label">${esc(d.short)}</div>
    </div>`;
  };
  const tile = (pid) => {
    const d = PIDS[pid];
    if (!d) return '';
    return `<div class="tile card"><div class="t-label">${esc(d.short)}</div><div class="t-val"><span data-live="${pid}">—</span><small>${esc(unit(pid))}</small></div><div class="t-spark" data-spark="${pid}"></div></div>`;
  };
  const coolant = val(0x05);
  const T = THERMO[engine().fuel];
  let note = '';
  if (typeof coolant === 'number' && coolant >= T.hot) note = `<div class="banner bad">${icon('thermo')} Coolant is ${fmtT(coolant)}. Stop somewhere safe and let the engine cool.</div>`;
  return `${head}${note}
    <div class="gauges">${[0x0c, 0x0d, 0x05, 'RV'].map(gauge).join('')}</div>
    <div class="section-head"><h3>More values</h3><button class="link" data-action="edit-tiles">Edit</button></div>
    <div class="tiles">${settings.tiles.map(tile).join('')}</div>
    <p class="foot">The coolant gauge's green band is normal for your engine (${fmtRange(T.normal[0], T.normal[1])}). Values marked n/a aren't reported by this car.</p>`;
}

function bankTotal(b) {
  const s = val(b === 1 ? 0x06 : 0x08);
  const l = val(b === 1 ? 0x07 : 0x09);
  if (typeof s !== 'number' && typeof l !== 'number') return null;
  return (s || 0) + (l || 0);
}

function fuelVerdict() {
  const banks = [1, 2].map(bankTotal).filter((x) => x !== null);
  if (!banks.length) return `<div class="verdict info">${icon('info', 'v-icon')}<div><h3>Waiting for fuel trims…</h3></div></div>`;
  const fs = val(0x03);
  if (typeof fs === 'number' && fs !== 2) {
    return `<div class="verdict info">${icon('clock', 'v-icon')}<div><h3>${esc(PIDS[0x03].text(fs))}</h3><p>Trims are only meaningful in closed loop, once the engine is warm and cruising or idling.</p></div></div>`;
  }
  const worst = banks.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
  if (worst > 10) return `<div class="verdict bad">${icon('wind', 'v-icon')}<div><h3>Running lean (${signed(worst)}%)</h3><p>The engine computer is adding fuel. On an E46 that's usually a vacuum leak. Run the vacuum-leak check to confirm.</p><button class="btn small" data-action="goto-check" data-check="trims">Open vacuum-leak check</button></div></div>`;
  if (worst < -10) return `<div class="verdict bad">${icon('wind', 'v-icon')}<div><h3>Running rich (${signed(worst)}%)</h3><p>The engine computer is taking fuel away: think leaking injector, purge valve or a sensor reading wrong.</p></div></div>`;
  return `<div class="verdict good">${icon('check', 'v-icon')}<div><h3>Fuel trims look normal</h3><p>Total trim (short + long term) is within ±10%.</p></div></div>`;
}

function viewFuel() {
  const sup = state.elm?.supported || new Set();
  const six = engine().cyl === 6;
  const bank = (b) => {
    const s = b === 1 ? 0x06 : 0x08;
    const l = b === 1 ? 0x07 : 0x09;
    if (connected() && !sup.has(s) && !sup.has(l)) return '';
    return `<div class="card bank">
      <div class="bank-head"><h3>Bank ${b}</h3><span class="muted">${six ? (b === 1 ? 'cylinders 1–3' : 'cylinders 4–6') : ''}</span><span class="total" data-total="${b}">—</span></div>
      <div class="trim-row"><span>Short-term</span><div data-trimbar="${s}"></div><b><span data-live="${s}">—</span>%</b></div>
      <div class="trim-row"><span>Long-term</span><div data-trimbar="${l}"></div><b><span data-live="${l}">—</span>%</b></div>
    </div>`;
  };
  return `<div data-fuel-verdict></div>
    ${bank(1)}${bank(2)}
    <div class="card">
      <div class="card-head"><h3>O2 sensors</h3><span class="muted">last 30 s</span></div>
      <div data-o2chart class="chart-wrap"></div>
      <p class="foot">Front sensors (before the cat) should swing between about 0.1 and 0.9 V. Rear sensors should stay fairly steady.</p>
    </div>
    <div class="kv card"><div><span>Fuel system</span><b data-live="3">—</b></div><div><span>Coolant</span><b><span data-live="5">—</span> ${esc(unit(0x05))}</b></div><div><span>RPM</span><b data-live="12">—</b></div></div>
    <p class="foot">Over the K-line, each trim updates about once a second.</p>`;
}

function o2Chart() {
  const keys = o2Keys();
  if (!keys.length) return `<p class="muted pad">${connected() ? 'This car does not report O2 sensor voltages.' : 'Waiting for data…'}</p>`;
  const wide = PIDS[keys[0]].wide;
  const cls = { B1S1: 'o2a', B2S1: 'o2b', B1S2: 'o2c', B2S2: 'o2d' };
  const since = clock() - 30000;
  const series = keys.map((k) => ({ cls: cls[PIDS[k].o2] || 'o2c', points: (state.hist[k] || []).filter((p) => p[0] >= since) }));
  const legend = keys.map((k) => `<span class="lg ${cls[PIDS[k].o2] || 'o2c'}">${PIDS[k].o2.replace('B', 'Bank ').replace('S', ' · sensor ')}</span>`).join('');
  return (
    timeChart({ series, yMin: wide ? 0.7 : 0, yMax: wide ? 1.3 : 1, lines: [{ v: wide ? 1 : 0.45, cls: 'mid' }], w: 340, h: 150, t0: since, minSpan: 30000, yUnit: wide ? '' : '' }) +
    `<div class="legend">${legend}</div>`
  );
}

function viewAll() {
  if (!connected()) return emptyConnect('Not connected', 'Connect to see every value your car reports.');
  const keys = allKeys();
  return `<div class="card list">${keys
    .map((k) => `<div class="row"><span>${esc(defFor(k).name)}</span><b><span data-live="${k}">—</span> <small>${esc(unit(k))}</small></b></div>`)
    .join('')}</div>
    <p class="foot">${keys.length} values. The K-line is slow, so with everything on screen each value refreshes every few seconds.</p>`;
}

// ---- Codes
function viewCodes() {
  const head = `<div class="page-head"><h1>Codes</h1></div>${seg('codes', [['codes', 'Fault codes'], ['ready', 'Readiness'], ['vehicle', 'Vehicle']])}`;
  if (!connected()) return head + emptyConnect('Connect to read codes', 'Ignition on (engine off is fine) for reading and clearing codes.');
  if (state.seg.codes === 'ready') return head + viewReadiness();
  if (state.seg.codes === 'vehicle') return head + viewVehicle();
  const d = state.dtc;
  if (!d.loaded && !d.loading && !d.error) setTimeout(readCodes, 0);
  if (d.loading || (!d.loaded && !d.error)) return head + `<div class="card loading"><div class="spinner"></div><p>Reading codes… The K-line is slow, so this takes a few seconds.</p></div>`;
  if (d.error) return head + `<div class="verdict bad">${icon('alert', 'v-icon')}<div><h3>Couldn't read codes</h3><p>${esc(d.error)}</p><button class="btn small" data-action="read-codes">Try again</button></div></div>`;
  const mil = state.monitor?.mil;
  const all = [...d.stored.map((c) => [c, 'stored']), ...d.pending.filter((c) => !d.stored.includes(c)).map((c) => [c, 'pending']), ...d.permanent.filter((c) => !d.stored.includes(c)).map((c) => [c, 'permanent'])];
  const milCard = `<div class="card mil ${mil ? 'on' : ''}">
    ${icon('engine', 'mil-ic')}
    <div><h3>Check-engine light ${mil === undefined ? '' : mil ? 'on' : 'off'}</h3><p>${d.stored.length} stored · ${d.pending.length} pending</p></div>
    <button class="btn small ghost" data-action="read-codes">Read again</button>
  </div>`;
  const list = all.length
    ? all.map(([c, kind]) => codeCard(c, kind)).join('')
    : `<div class="verdict good">${icon('check', 'v-icon')}<div><h3>No fault codes</h3><p>The engine computer has no stored or pending codes. A thermostat can still be lazy without setting a code, so the thermostat check is the better test for that.</p><button class="btn small" data-action="goto-check" data-check="thermostat">Thermostat check</button></div></div>`;
  return `${head}${milCard}${list}
    ${all.length ? `<button class="btn danger block" data-action="clear-codes">Clear codes</button>` : ''}
    <p class="foot">Stored codes turned on (or once turned on) the check-engine light. Pending codes were seen once and will be stored if the fault comes back. This adapter reads the engine computer only. ABS, airbag and other modules need a BMW-specific tool.</p>`;
}

function codeCard(code, kind) {
  const info = describeDtc(code);
  const ff = state.dtc.freeze?.dtc === code ? state.dtc.freeze : null;
  const chip = { stored: 'Stored', pending: 'Pending', permanent: 'Permanent' }[kind];
  const freeze = ff
    ? `<h4>When it was stored</h4><div class="kv small">${Object.entries(ff.values)
        .map(([pid, v]) => `<div><span>${esc(PIDS[pid].short)}</span><b>${esc(fmt(Number(pid), v))} ${esc(unit(Number(pid)))}</b></div>`)
        .join('')}</div>`
    : '';
  const checkLink = { P0128: 'thermostat', P0125: 'thermostat', P0171: 'trims', P0174: 'trims', P0172: 'trims', P0175: 'trims', P0420: 'o2', P0430: 'o2', P0562: 'charging', P0563: 'charging' }[code];
  return `<details class="card code" ${state.dtc.stored.length + state.dtc.pending.length <= 2 ? 'open' : ''}>
    <summary><span class="code-id">${code}</span><span class="chip ${kind}">${chip}</span><span class="code-text">${esc(info.text)}</span></summary>
    <div class="code-body">
      ${info.tips.length ? `<h4>${info.bmw ? 'About this code' : 'Likely causes on an E46'}</h4><ul>${info.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${freeze}
      <div class="row-btns">
        ${checkLink ? `<button class="btn small" data-action="goto-check" data-check="${checkLink}">Run the ${CHECKS[checkLink].short} check</button>` : ''}
        <a class="btn small ghost" href="${searchUrl(code)}" target="_blank" rel="noopener">Search ${code}</a>
      </div>
    </div>
  </details>`;
}

async function readCodes() {
  if (!connected() || state.dtc.loading) return;
  state.dtc = { ...emptyDtc(), loading: true };
  if (state.tab === 'codes') render();
  try {
    const raw = await state.elm.readMonitorStatus();
    if (raw) state.monitor = decodeMonitorStatus(raw);
    const codes = await state.elm.readCodes();
    let freeze = null;
    if (codes.stored.length) freeze = await state.elm.readFreezeFrame().catch(() => null);
    state.dtc = { ...emptyDtc(), ...codes, freeze, loaded: true };
  } catch (e) {
    state.dtc = { ...emptyDtc(), error: friendlyError(e).text };
  }
  if (state.tab === 'codes') render();
  else refreshChrome();
}

function confirmClear() {
  const running = (fresh(0x0c, 5000) || 0) > 300;
  openSheet(
    'clear',
    `<h2>Clear fault codes?</h2>
    <ul class="warn-list">
      <li>${icon('alert')} The check-engine light goes off, but the code comes back if the fault is still there.</li>
      <li>${icon('alert')} The readiness monitors reset. The car may fail an emissions test until it has been driven for a few days.</li>
      <li>${icon('alert')} The freeze-frame data is erased.</li>
      ${running ? `<li class="bad">${icon('engine')} The engine is running. Codes clear more reliably with the ignition on and the engine off.</li>` : ''}
    </ul>
    <div class="row-btns end"><button class="btn ghost" data-action="close-sheet">Cancel</button><button class="btn danger" data-action="do-clear">Clear codes</button></div>`,
  );
}

async function doClear() {
  closeSheet();
  try {
    await state.elm.clearCodes();
    toast('Codes cleared');
  } catch (e) {
    toast("The car didn't accept the clear command");
    debug.note(`Clear failed: ${e?.code || e}`);
  }
  state.dtc = emptyDtc();
  await readCodes();
}

function viewReadiness() {
  const m = state.monitor;
  if (!m && state.monitorError) {
    return `<div class="verdict warn">${icon('alert', 'v-icon')}<div><h3>Couldn't read the monitor status</h3><p>The engine computer didn't answer the readiness request.</p><button class="btn small" data-action="refresh-monitor">Try again</button></div></div>`;
  }
  if (!m) {
    if (connected() && !state.monitorBusy) {
      state.monitorBusy = true;
      setTimeout(() => readMonitor().finally(() => (state.monitorBusy = false)), 0);
    }
    return `<div class="card loading"><div class="spinner"></div><p>Reading monitor status…</p></div>`;
  }
  const v = readinessVerdict(m);
  const row = (x) => {
    const st = !x.supported ? ['na', icon('dash'), 'Not on this car'] : x.complete ? ['good', icon('check'), x.continuous ? 'Running' : 'Complete'] : ['warn', icon('clock'), 'Not ready'];
    return `<div class="mon ${st[0]}"><span class="mon-ic">${st[1]}</span><span class="mon-name">${esc(x.name)}${x.continuous ? '<small>continuous</small>' : ''}</span><span class="mon-st">${st[2]}</span></div>`;
  };
  const sup = m.monitors.filter((x) => x.supported);
  const unsup = m.monitors.filter((x) => !x.supported);
  return `<div class="verdict ${v.level}">${icon(v.level === 'good' ? 'check' : 'alert', 'v-icon')}<div><h3>${esc(v.title)}</h3><p>Check-engine light ${m.mil ? 'on' : 'off'} · ${m.count} stored code${m.count === 1 ? '' : 's'}.${v.incomplete.length ? ' Not ready: ' + v.incomplete.map((x) => x.name).join(', ') + '.' : ''}</p></div></div>
    <div class="card list">${sup.map(row).join('')}</div>
    <details class="card plain"><summary>Not on this car (${unsup.length})</summary><div class="list">${unsup.map(row).join('')}</div></details>
    <div class="row-btns"><button class="btn ghost" data-action="refresh-monitor">Refresh</button></div>
    <p class="foot">Monitors finish after the car has been driven in different conditions: a cold start, steady cruising and idling. Most US test stations allow one incomplete monitor on 2001-and-later cars. Rules differ by country and state.</p>`;
}

function viewVehicle() {
  const v = state.vehicle;
  if (!v.loaded && !v.loading) setTimeout(loadVehicle, 0);
  const e = state.elm;
  const row = (k, val2) => `<div class="row"><span>${k}</span><b>${val2}</b></div>`;
  return `<div class="card list">
    ${row('Adapter', esc(state.transport?.name || '—'))}
    ${row('Adapter chip', esc(e?.version || '—'))}
    ${row('Protocol', esc(e?.protocolName || '—'))}
    ${row('OBD standard', v.loading ? '…' : esc(v.obd || '—'))}
    ${row('VIN', v.loading ? '…' : esc(v.vin || 'Not reported (normal on 2003 K-line cars)'))}
    ${row('Values supported', String(e?.supported.size ?? '—'))}
    ${row('Battery', `<span data-live="RV">—</span> V`)}
    ${row('Polling', `${state.poller?.rate ? state.poller.rate.toFixed(1) : '—'} requests/s${e?.fast ? ' · fast mode' : ''}`)}
    ${row('Engine (set in More)', esc(engine().label))}
  </div>`;
}

async function loadVehicle() {
  if (!connected() || state.vehicle.loading) return;
  state.vehicle = { loading: true };
  if (state.tab === 'codes') render();
  const out = { loaded: true };
  try {
    if (state.elm.supported.has(0x1c)) {
      const r = await state.elm.readPid(0x1c);
      if (r.value != null) out.obd = PIDS[0x1c].text(r.value);
    }
    out.vin = await state.elm.readVin();
  } catch {
    /* keep what we have */
  }
  state.vehicle = out;
  if (state.tab === 'codes') render();
}

// ---- Checks
const CHECKS = {
  thermostat: {
    title: 'Thermostat',
    short: 'thermostat',
    icon: 'thermo',
    desc: 'Is it stuck open? Logs the warm-up from a cold start and watches the temperature at speed.',
    time: '15–20 min drive',
  },
  trims: {
    title: 'Vacuum leak & fuel trims',
    short: 'vacuum-leak',
    icon: 'wind',
    desc: 'Compares fuel trims at idle and at 2,500 rpm. Parked, engine warm.',
    time: '2 min, parked',
    needWarm: true,
    intro: 'Park, engine warm (coolant above 70 °C), lights and blower off.',
    steps: [
      { id: 'idle', title: 'Let it idle', text: 'Foot off the pedal, let the engine idle.', secs: 40, ok: (v) => v.rpm > 400 && v.rpm < 1100, wait: 'Waiting for a steady idle (under 1,100 rpm)', demo: 'idle', keys: [0x0c, 0x06, 0x07, 0x08, 0x09] },
      { id: 'high', title: 'Hold 2,500 rpm', text: 'Press the pedal gently and hold the engine at about 2,500 rpm.', secs: 30, ok: (v) => v.rpm >= 2200 && v.rpm <= 2800, wait: 'Bring the engine to 2,200–2,800 rpm', demo: 'rev2500', keys: [0x0c, 0x06, 0x07, 0x08, 0x09] },
    ],
    collect: (v) => ({ stft1: v[0x06], ltft1: v[0x07], stft2: v[0x08], ltft2: v[0x09] }),
    analyze: (d) => analyzeTrims({ idle: d.idle || [], high: d.high || [] }),
  },
  o2: {
    title: 'O2 sensors',
    short: 'O2 sensor',
    icon: 'wave',
    desc: 'Checks that the front sensors switch and the rear sensors stay steady (cat health).',
    time: '1 min, parked',
    needWarm: true,
    intro: 'Park, engine warm (coolant above 70 °C).',
    steps: [
      { id: 'high', title: 'Hold 2,500 rpm', text: 'Hold the engine at about 2,500 rpm for 30 seconds.', secs: 30, ok: (v) => v.rpm >= 2200 && v.rpm <= 2800, wait: 'Bring the engine to 2,200–2,800 rpm', demo: 'rev2500', keys: [0x0c, 0x14, 0x15, 0x18, 0x19] },
    ],
    collect: (v) => ({ B1S1: v[0x14], B1S2: v[0x15], B2S1: v[0x18], B2S2: v[0x19] }),
    analyze: (d) => analyzeO2(d.high || []),
  },
  charging: {
    title: 'Battery & charging',
    short: 'charging',
    icon: 'battery',
    desc: 'Battery at rest, then alternator output with and without electrical load.',
    time: '1 min',
    intro: 'Start with the ignition on and the engine off if you can.',
    steps: [
      { id: 'off', title: 'Ignition on, engine off', text: 'Key in position 2, dashboard lights on, engine not running. Skip this step if the engine is already running.', secs: 6, ok: (v) => typeof v.RV === 'number' && !(v.rpm > 100), wait: 'Waiting for engine off', demo: 'off', keys: ['RV', 0x0c], skippable: true },
      { id: 'idle', title: 'Start the engine', text: 'Start it and let it idle with everything switched off.', secs: 12, ok: (v) => typeof v.RV === 'number' && v.rpm > 500, wait: 'Waiting for the engine to run', demo: 'idle', keys: ['RV', 0x0c] },
      { id: 'load', title: 'Switch on electrical loads', text: 'Headlights on, rear demister on and the blower on full.', secs: 12, ok: (v) => typeof v.RV === 'number' && v.rpm > 500, wait: 'Waiting for the engine to run', demo: 'load', keys: ['RV', 0x0c] },
    ],
    collect: (v) => v.RV,
    analyze: (d) => analyzeCharging({ off: (d.off || []).filter(Number.isFinite), idle: (d.idle || []).filter(Number.isFinite), load: (d.load || []).filter(Number.isFinite) }),
  },
};
const SESSION_TITLES = { drive: 'Drive log', thermostat: 'Thermostat check', trims: 'Vacuum leak check', o2: 'O2 sensor check', charging: 'Charging check' };

function checkKeys() {
  const c = state.check;
  if (!c) return [];
  if (c.id === 'thermostat') return [0x05, 0x0d, 0x0c];
  const step = CHECKS[c.id].steps[c.stepIdx];
  return step ? step.keys.concat(0x05) : [];
}

function viewChecks() {
  if (state.checkView) return viewCheck(state.checkView);
  const last = (id) => state.sessions.find((s) => s.type === id && s.result);
  const card = (id) => {
    const c = CHECKS[id];
    const l = last(id);
    const running = state.check?.running && state.check.id === id;
    return `<button class="card check-card ${id === 'thermostat' ? 'featured' : ''}" data-action="open-check" data-check="${id}">
      <span class="cc-icon">${icon(c.icon)}</span>
      <span class="cc-body"><b>${c.title}</b><span>${c.desc}</span>
        <small>${running ? '<i class="live-dot"></i> Running now' : l ? `<i class="lv ${l.result.level}"></i>${esc(l.result.title)} · ${ago(l.end || l.start)}` : c.time}</small></span>
      ${icon('right', 'cc-go')}
    </button>`;
  };
  return `<div class="page-head"><h1>Health checks</h1></div>
    <p class="lead">Guided tests that turn raw numbers into a plain answer.</p>
    ${Object.keys(CHECKS).map(card).join('')}
    <p class="foot">Do the parked checks with the handbrake on, in neutral or park, outdoors. The thermostat check runs while you drive. Start it as soon as the engine is running, set off straight away and leave the phone in a mount.</p>`;
}

function viewCheck(id) {
  const back = `<button class="back" data-action="close-check">${icon('back')} Checks</button>`;
  if (id === 'thermostat') return back + viewThermostat();
  const def = CHECKS[id];
  const c = state.check?.id === id ? state.check : null;
  const steps = def.steps
    .map((s, i) => {
      const st = !c ? 'todo' : c.result || i < c.stepIdx ? 'done' : i === c.stepIdx && c.running ? 'active' : c.skipped?.[s.id] ? 'done' : 'todo';
      return `<li class="step ${st}" data-step="${i}">
        <div class="step-n">${st === 'done' ? icon('check') : i + 1}</div>
        <div class="step-body"><b>${s.title}</b><p>${s.text}</p>
          ${st === 'active' ? `<div class="progress"><div data-progress style="width:0%"></div></div><div class="step-status" data-step-status></div>${s.skippable ? `<button class="btn small ghost" data-action="skip-step">Skip this step</button>` : ''}` : ''}
        </div></li>`;
    })
    .join('');
  const live = def.steps[0].keys.includes('RV')
    ? `<div><span data-live="RV" class="huge">—</span><label>Battery (V)</label></div><div><span data-live="12" class="huge">—</span><label>RPM</label></div>`
    : `<div><span data-live="12" class="huge">—</span><label>RPM</label></div><div><span data-live="5" class="huge">—</span><label>Coolant (${esc(unit(0x05))})</label></div>`;
  const result = c?.result ? verdictCard(c.result) : '';
  const btn = !connected()
    ? `<button class="btn primary block" data-action="open-connect">${icon('bt')} Connect first</button>`
    : c?.running
      ? `<button class="btn ghost block" data-action="check-cancel">Cancel</button>`
      : `<button class="btn primary block" data-action="check-start" data-check="${id}">${c?.result ? 'Run again' : 'Start'}</button>`;
  return `${back}<div class="page-head"><h1>${def.title}</h1></div>
    <p class="lead">${def.intro}</p>
    ${result}
    <ol class="steps">${steps}</ol>
    <div class="big-stats card">${live}</div>
    <div data-warm></div>
    ${btn}`;
}

function verdictCard(r) {
  const ic = r.level === 'good' ? 'check' : r.level === 'info' ? 'clock' : 'alert';
  const notes = r.notes?.length ? `<ul class="notes">${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
  return `<div class="verdict ${r.level}">${icon(ic, 'v-icon')}<div><h3>${esc(r.title)}</h3><p>${esc(r.detail)}</p>${notes}</div></div>`;
}

function viewThermostat() {
  const c = state.check?.id === 'thermostat' ? state.check : null;
  const T = THERMO[engine().fuel];
  const intro = `<div class="card instructions">
    <h3>How to run it</h3>
    <ol>
      <li><b>Start from cold</b>: the car should have sat overnight, or for at least 4 hours.</li>
      <li>Connect, start the engine and tap <b>Start</b>.</li>
      <li><b>Drive off straight away. Don't wait for it to warm up.</b> The warm-up is part of the test, and idling barely tests the thermostat.</li>
      <li>Drive normally for 15–20 minutes, including at least 5 minutes at a steady ${esc(fmtS(CRUISE_SPEED))} or more, ideally towards the end. That's where a stuck-open thermostat shows.</li>
      <li><b>Keep this app on screen</b>, with the phone in a mount. iPhones pause web pages in the background, so switching to another app stops the readings.</li>
      <li>Need directions? Start them in your maps app first, then come back here and follow the voice. Don't use the phone while driving: the result appears on its own.</li>
    </ol>
  </div>`;
  const result = c ? verdictCard(c.result || thermoResult()) : '';
  const stats = `<div class="big-stats card">
      <div><span data-live="5" class="huge">—</span><label>Coolant (${esc(unit(0x05))})</label></div>
      <div><span data-th-elapsed class="huge">0:00</span><label>Elapsed</label></div>
      <div><span data-th-max class="huge">—</span><label>Highest</label></div>
    </div>`;
  const chart = c ? `<div class="card"><div class="card-head"><h3>Warm-up curve</h3><span class="muted">green = normal (${fmtRange(T.normal[0], T.normal[1])})</span></div><div data-th-chart class="chart-wrap"></div></div>` : '';
  const btn = !connected()
    ? `<button class="btn primary block" data-action="open-connect">${icon('bt')} Connect first</button>`
    : c?.running
      ? `<button class="btn primary block" data-action="th-stop">Stop and save</button>`
      : `<button class="btn primary block" data-action="check-start" data-check="thermostat">${c ? 'Start a new run' : 'Start'}</button>`;
  return `<div class="page-head"><h1>Thermostat check</h1></div>
    <p class="lead">E46 thermostats often fail open. The dash gauge is damped and sits in the middle over a wide range, so it hides this. Slow cabin heat is the usual giveaway.</p>
    ${c ? '' : intro}
    ${result}
    ${stats}
    ${chart}
    ${btn}
    ${c?.running ? '<p class="foot">You can switch tabs. The check keeps running while the app stays open and connected.</p>' : ''}`;
}

function thermoResult() {
  const c = state.check;
  return analyzeThermostat(c.samples, { fuel: engine().fuel, codes: c.codes || [], fmtT, fmtRange, fmtS });
}

function updateCheckPanel() {
  const c = state.check;
  const root = $('#view');
  if (state.checkView === 'thermostat' && c?.id === 'thermostat') {
    const r = c.result || thermoResult();
    const v = $('.verdict', root);
    if (v) v.outerHTML = verdictCard(r);
    const end = c.running ? clock() : c.end || clock();
    const el = $('[data-th-elapsed]', root);
    if (el) el.textContent = dur(end - c.start);
    const mx = $('[data-th-max]', root);
    if (mx) mx.textContent = c.samples.length ? tempWord(Math.max(...c.samples.map((s) => s.coolant))) : '—';
    const ch = $('[data-th-chart]', root);
    if (ch) ch.innerHTML = thermoChart(c);
    return;
  }
  if (c && state.checkView === c.id && CHECKS[c.id].steps) {
    const step = CHECKS[c.id].steps[c.stepIdx];
    const p = $('[data-progress]', root);
    if (p && step) p.style.width = `${Math.min(100, (c.progress / step.secs) * 100)}%`;
    const s = $('[data-step-status]', root);
    if (s && step) s.innerHTML = c.status || '';
    const w = $('[data-warm]', root);
    if (w) w.innerHTML = c.warmMsg ? `<div class="banner warn">${icon('thermo')} ${esc(c.warmMsg)}</div>` : '';
  }
}

function thermoChart(c) {
  const T = THERMO[engine().fuel];
  const conv = (v) => disp(0x05, v);
  const pts = c.samples.map((s) => [s.t, conv(s.coolant)]);
  const sp = c.samples.filter((s) => typeof s.speed === 'number').map((s) => [s.t, disp(0x0d, s.speed)]);
  const yMin = Math.min(conv(0), ...(pts.length ? pts.map((p) => p[1]) : [conv(0)]));
  const main = timeChart({
    series: [{ points: pts, cls: 'coolant' }],
    yMin: Math.floor(yMin / 10) * 10,
    yMax: conv(120),
    bands: [{ from: conv(T.normal[0]), to: conv(T.normal[1]), cls: 'good', label: 'normal' }],
    w: 340,
    h: 190,
    t0: c.start,
    minSpan: 15 * 60000,
    yUnit: '°',
  });
  const speed = timeChart({ series: [{ points: sp, cls: 'speed' }], yMin: 0, yMax: Math.round(disp(0x0d, 160)), w: 340, h: 80, t0: c.start, minSpan: 15 * 60000 });
  return `${main}<div class="sub-chart"><span class="muted">Speed (${esc(unit(0x0d))})</span>${speed}</div>`;
}

function startCheck(id) {
  if (!connected()) return;
  if (state.check?.running) {
    toast('Another check is running. Stop it first.');
    return;
  }
  state.transport?.prepareForCheck?.(id);
  if (id === 'thermostat') {
    state.check = { id, running: true, start: clock(), samples: [], codes: [], sessionId: newId(), savedAt: Date.now() };
    state.elm
      .readCodes()
      .then((r) => {
        if (state.check?.id === 'thermostat') state.check.codes = [...r.stored, ...r.pending];
      })
      .catch(() => {});
  } else {
    state.check = { id, running: true, stepIdx: 0, progress: 0, data: {}, skipped: {}, start: clock(), status: '', stepAt: Date.now() };
    const step = CHECKS[id].steps[0];
    if (step.demo) state.transport?.setMode?.(step.demo);
  }
  keepAwake(true);
  render();
}

function checkTick() {
  const c = state.check;
  if (!c?.running || !connected()) return;
  if (c.id === 'thermostat') {
    if (Date.now() - c.savedAt > 30000) {
      c.savedAt = Date.now();
      saveThermostat(true);
    }
    return;
  }
  const def = CHECKS[c.id];
  const step = def.steps[c.stepIdx];
  const since = c.stepAt || 0;
  const snap = { rpm: fresh(0x0c, 3500, since), coolant: fresh(0x05, 8000), RV: fresh('RV', 6000, since) };
  for (const k of step.keys) if (k !== 'RV') snap[k] = fresh(k, 3500, since);
  c.warmMsg = '';
  if (def.needWarm && !(snap.coolant >= 70)) {
    c.warmMsg = typeof snap.coolant === 'number' ? `Warm the engine first: coolant is ${fmtT(snap.coolant)}, the check needs ${fmtT(70)} or more.` : 'Waiting for the coolant temperature…';
    c.status = '';
    return;
  }
  if (step.ok(snap)) {
    c.progress += 0.5;
    (c.data[step.id] ||= []).push(def.collect(snap));
    c.status = `<span class="ok">${icon('check')} Recording… ${Math.ceil(step.secs - c.progress)} s left</span>`;
  } else {
    c.status = `<span class="wait">${icon('clock')} ${esc(step.wait)}${typeof snap.rpm === 'number' ? ` · now ${Math.round(snap.rpm)} rpm` : ''}</span>`;
  }
  if (c.progress >= step.secs) nextStep();
}

function nextStep(skipped = false) {
  const c = state.check;
  const def = CHECKS[c.id];
  if (skipped) c.skipped[def.steps[c.stepIdx].id] = true;
  c.stepIdx++;
  c.progress = 0;
  c.stepAt = Date.now();
  if (c.stepIdx >= def.steps.length) {
    c.running = false;
    c.end = clock();
    c.result = def.analyze(c.data);
    state.transport?.setMode?.('drive');
    saveSession({ id: newId(), type: c.id, start: c.start, end: c.end, samples: [], data: c.data, result: pickResult(c.result) }).then(refreshSessions);
  } else {
    const step = def.steps[c.stepIdx];
    if (step.demo) state.transport?.setMode?.(step.demo);
  }
  updateWanted();
  render();
}

const pickResult = (r) => ({ verdict: r.verdict, level: r.level, title: r.title, detail: r.detail, notes: r.notes || [] });

async function saveThermostat(progress = false) {
  const c = state.check;
  if (!c || c.id !== 'thermostat' || !c.samples.length) return;
  const r = thermoResult();
  const samples = [];
  for (const s of c.samples) {
    samples.push([s.t, 0x05, s.coolant]);
    if (typeof s.speed === 'number') samples.push([s.t, 0x0d, s.speed]);
  }
  await saveSession({ id: c.sessionId, type: 'thermostat', start: c.start, end: c.end || clock(), samples, result: pickResult(r), inProgress: progress });
  refreshSessions();
}

// ---- Log
function viewLog() {
  const rec = state.recording;
  const recCard = rec
    ? `<div class="card rec on"><div class="rec-dot"></div><div class="rec-body"><b>Recording</b><span data-rec>0:00</span></div><button class="btn small" data-action="rec-stop">Stop and save</button></div>`
    : `<div class="card rec"><div class="rec-body"><b>Record a drive</b><span>Logs RPM, speed, temperatures, MAF, throttle, load, fuel trims and battery voltage until you stop.</span></div><button class="btn small primary" data-action="rec-start" ${connected() ? '' : 'disabled'}>Start</button></div>`;
  const items = state.sessions.length
    ? state.sessions
        .map(
          (s) => `<button class="card session" data-action="open-session" data-id="${s.id}">
          <span class="s-title"><b>${SESSION_TITLES[s.type] || 'Session'}</b>${s.result ? `<i class="lv ${s.result.level}"></i><span>${esc(s.result.title)}</span>` : ''}</span>
          <small>${new Date(s.start).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${dur((s.end || s.start) - s.start)}${s.samples?.length ? ` · ${s.samples.length.toLocaleString()} readings` : ''}</small>
          ${icon('right', 'cc-go')}
        </button>`,
        )
        .join('')
    : `<p class="muted pad">Nothing saved yet. Recordings and check results appear here.</p>`;
  return `<div class="page-head"><h1>Log</h1></div>${recCard}<div class="section-head"><h3>Saved on this phone</h3></div>${items}`;
}

function startRecording() {
  state.recording = { id: newId(), type: 'drive', start: clock(), samples: [], savedAt: Date.now() };
  updateWanted();
  render();
  toast('Recording');
}

async function stopRecording(silent = false) {
  const r = state.recording;
  if (!r) return;
  state.recording = null;
  r.end = clock();
  if (r.samples.length) await saveSession(r);
  await refreshSessions();
  updateWanted();
  if (!silent) {
    toast(r.samples.length ? 'Saved' : 'Nothing was recorded');
    render();
  }
}

setInterval(() => {
  const r = state.recording;
  if (r && Date.now() - r.savedAt > 60000) {
    r.savedAt = Date.now();
    saveSession({ ...r, end: clock() });
  }
}, 5000);

async function refreshSessions() {
  state.sessions = await listSessions();
  if (state.tab === 'log' || (state.tab === 'checks' && !state.checkView)) render();
}

function openSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  const keys = [...new Set((s.samples || []).map((x) => x[1]))];
  const key = keys.includes(0x05) ? 0x05 : keys[0];
  openSheet(
    'session',
    `<h2>${SESSION_TITLES[s.type] || 'Session'}</h2>
    <p class="muted">${new Date(s.start).toLocaleString([], { dateStyle: 'full', timeStyle: 'short' })} · ${dur((s.end || s.start) - s.start)}</p>
    ${s.result ? verdictCard(s.result) : ''}
    ${
      keys.length
        ? `<label class="field"><span>Show</span><select data-change="session-key" data-id="${s.id}">${keys
            .map((k) => `<option value="${k}" ${k === key ? 'selected' : ''}>${esc(defFor(k)?.name || k)}</option>`)
            .join('')}</select></label>
      <div class="chart-wrap" data-session-chart>${sessionChart(s, key)}</div>
      <div class="row-btns"><button class="btn" data-action="share-csv" data-id="${s.id}">${icon('share')} Share CSV</button><button class="btn ghost" data-action="copy-csv" data-id="${s.id}">${icon('copy')} Copy CSV</button></div>`
        : ''
    }
    <div class="row-btns end"><button class="btn danger small" data-action="delete-session" data-id="${s.id}">${icon('trash')} Delete</button></div>`,
  );
}

function sessionChart(s, key) {
  const k = parseKey(String(key));
  const pts = s.samples.filter((x) => x[1] === k).map(([t, , v]) => [t, disp(k, v)]);
  if (pts.length < 2) return '<p class="muted pad">Not enough readings to draw.</p>';
  const vs = pts.map((p) => p[1]);
  let lo = Math.min(...vs);
  let hi = Math.max(...vs);
  const pad = (hi - lo) * 0.1 || 1;
  lo -= pad;
  hi += pad;
  return timeChart({ series: [{ points: pts, cls: 'coolant' }], yMin: lo, yMax: hi, w: 340, h: 180, t0: s.start });
}

async function shareCsv(id, copy) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  const csv = sessionCsv(s, units());
  const name = `e46-${s.type}-${new Date(s.start).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
  if (copy) {
    try {
      await navigator.clipboard.writeText(csv);
      toast('CSV copied');
    } catch {
      fallbackCopy(csv);
    }
    return;
  }
  try {
    const file = new File([csv], name, { type: 'text/csv' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    toast('Copied');
  } catch {
    toast("Couldn't copy");
  }
  ta.remove();
}

// ---- More
function viewMore() {
  const opt = (key, v, label) => `<button class="${settings[key] === v ? 'active' : ''}" data-action="set" data-key="${key}" data-value="${v}">${label}</button>`;
  return `<div class="page-head"><h1>More</h1></div>
    <div class="section-head"><h3>Units</h3></div>
    <div class="card list">
      <div class="row"><span>Temperature</span><div class="seg mini">${opt('temp', 'C', '°C')}${opt('temp', 'F', '°F')}</div></div>
      <div class="row"><span>Speed</span><div class="seg mini">${opt('speed', 'kmh', 'km/h')}${opt('speed', 'mph', 'mph')}</div></div>
    </div>
    <div class="section-head"><h3>Your car</h3></div>
    <div class="card list">
      <label class="row"><span>Engine</span><select data-change="engine">${Object.entries(ENGINES)
        .map(([k, e]) => `<option value="${k}" ${settings.engine === k ? 'selected' : ''}>${esc(e.label)}</option>`)
        .join('')}</select></label>
    </div>
    <p class="foot">Sets the normal coolant range and bank labels. Petrol E46s run at ${fmtRange(THERMO.petrol.normal[0], THERMO.petrol.normal[1])}, diesels cooler.</p>
    <div class="section-head"><h3>Connection</h3></div>
    <div class="card list">
      <label class="row"><span>Keep screen on while connected</span><input type="checkbox" data-change="wakeLock" ${settings.wakeLock ? 'checked' : ''}></label>
      <label class="row"><span>Protocol</span><select data-change="protocol">
        ${[['ATSPA3', 'Auto, K-line first'], ['ATSP0', 'Full auto'], ['ATSP3', 'ISO 9141-2 only'], ['ATSP5', 'KWP2000 only']]
          .map(([v, l]) => `<option value="${v}" ${settings.protocol === v ? 'selected' : ''}>${l}</option>`)
          .join('')}</select></label>
      <label class="row col"><span>Custom Bluetooth service UUID</span><input type="text" inputmode="text" autocapitalize="off" spellcheck="false" placeholder="e.g. fff0 or a full UUID" value="${esc(settings.customService)}" data-change="customService"></label>
      <div class="row"><span>Demo car clock</span><div class="seg mini">${opt('demoSpeed', 1, 'Real time')}${opt('demoSpeed', 10, '10×')}</div></div>
    </div>
    <p class="foot">Only fill in the custom UUID if connecting fails with "couldn't find the adapter's data channel". The free nRF Connect app shows it.</p>
    <div class="section-head"><h3>Tools</h3></div>
    <div class="card list">
      <button class="row link-row" data-action="open-terminal">${icon('terminal')}<span>Adapter terminal</span>${icon('right', 'cc-go')}</button>
      <button class="row link-row" data-action="open-debug">${icon('list')}<span>Debug log</span>${icon('right', 'cc-go')}</button>
      ${connected() ? `<button class="row link-row" data-action="disconnect">${icon('x')}<span>Disconnect</span></button>` : ''}
    </div>
    <div class="section-head"><h3>Help</h3></div>
    <details class="card plain"><summary>Connecting on iPhone</summary><ol class="help">
      <li>Install the free <a href="${BLUEFY_URL}" target="_blank" rel="noopener">Bluefy</a> browser. Safari can't use Bluetooth devices.</li>
      <li>Open this page in Bluefy and add it to Bluefy's bookmarks.</li>
      <li>Plug the adapter in, turn the key to position 2 or start the engine.</li>
      <li>Close the Carista app. The adapter talks to one app at a time.</li>
      <li>Tap Connect and pick the adapter from the list.</li>
    </ol></details>
    <details class="card plain"><summary>What this app can and can't read</summary><p class="help">It reads the engine computer over standard OBD2: live data, engine fault codes, freeze frames and readiness. A 2003 E46's other modules (ABS/DSC, airbag, instrument cluster, immobiliser, climate) use BMW's DS2 protocol, which ELM327-style adapters can't speak. Those need a BMW tool such as INPA or ISTA with a K+DCAN cable.</p></details>
    <details class="card plain"><summary>Safety</summary><p class="help">Don't use the phone while driving. Set things up before you set off, keep the phone in a mount, and let a passenger interact with it. Do parked checks outdoors with the handbrake on.</p></details>
    <p class="foot center">E46 OBD ${VERSION} · Not affiliated with BMW or Carista. Data stays on this phone.</p>`;
}

function openTerminal() {
  const quick = ['ATI', 'ATRV', 'ATDP', '0100', '010C', '0105', '03'];
  openSheet(
    'terminal',
    `<h2>Adapter terminal</h2>
    <p class="muted">Commands go straight to the adapter. Mode 04 clears codes.</p>
    <div class="term" data-term>${termHtml()}</div>
    <form class="term-form" data-form="term"><input name="cmd" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. 010C" ${connected() ? '' : 'disabled'}><button class="btn small primary" ${connected() ? '' : 'disabled'}>Send</button></form>
    <div class="chips">${quick.map((q) => `<button class="chip-btn" data-action="term-quick" data-cmd="${q}" ${connected() ? '' : 'disabled'}>${q}</button>`).join('')}</div>`,
  );
}
const termHtml = () => (state.term.length ? state.term.map((l) => `<div class="${l.dir}">${esc(l.text)}</div>`).join('') : '<div class="muted">No commands sent yet.</div>');

async function termSend(cmd) {
  cmd = cmd.trim().toUpperCase();
  if (!cmd || !connected()) return;
  state.term.push({ dir: 'tx', text: '> ' + cmd });
  try {
    const raw = await state.elm.raw(cmd, 8000);
    state.term.push({ dir: 'rx', text: raw.replace(/\r+/g, '\n').trim() || '(empty)' });
  } catch (e) {
    state.term.push({ dir: 'err', text: e?.code || String(e) });
  }
  if (state.term.length > 200) state.term.splice(0, state.term.length - 200);
  const t = $('[data-term]');
  if (t) {
    t.innerHTML = termHtml();
    t.scrollTop = t.scrollHeight;
  }
}

function openDebug() {
  openSheet(
    'debug',
    `<h2>Debug log</h2>
    <p class="muted">If connecting fails, copy this and send it to whoever is helping you.</p>
    <textarea class="debug" readonly>${esc(debug.text())}</textarea>
    <div class="row-btns"><button class="btn" data-action="copy-debug">${icon('copy')} Copy</button><button class="btn ghost" data-action="clear-debug">Clear</button></div>`,
  );
}

// ---- Connect sheet
function connectSheetHtml() {
  const steps = ['Bluetooth', 'Adapter', 'Car'];
  if (state.conn === 'connecting') {
    return `<h2>Connecting…</h2>
      <ol class="conn-steps">${steps
        .map((s, i) => `<li class="${i < state.connStep ? 'done' : i === state.connStep ? 'active' : ''}"><span>${i < state.connStep ? icon('check') : i === state.connStep ? '<i class="spinner sm"></i>' : i + 1}</span>${s}${i === 2 && state.connStep === 2 ? '<small>Waking the K-line, this takes a few seconds</small>' : ''}${i === 0 && state.connStep === 0 && state.kind === 'ble' ? '<small>Pick your adapter in the list</small>' : ''}</li>`)
        .join('')}</ol>`;
  }
  if (connected()) {
    const e = state.elm;
    return `<h2>${esc(state.transport.name)}</h2>
      <div class="card list">
        <div class="row"><span>Protocol</span><b>${esc(e.protocolName)}</b></div>
        <div class="row"><span>Adapter</span><b>${esc(e.version || '—')}</b></div>
        <div class="row"><span>Values supported</span><b>${e.supported.size}</b></div>
        <div class="row"><span>Battery</span><b>${fmt('RV', val('RV'))} V</b></div>
      </div>
      <button class="btn danger block" data-action="disconnect">Disconnect</button>`;
  }
  const err = state.connError
    ? `<div class="verdict bad">${icon('alert', 'v-icon')}<div><h3>${esc(state.connError.title)}</h3><p>${esc(state.connError.text)}</p>${state.connError.bluefy ? `<div class="row-btns"><a class="btn small" href="${BLUEFY_URL}" target="_blank" rel="noopener">Get Bluefy</a><button class="btn small ghost" data-action="copy-link">Copy this page's link</button></div>` : `<button class="btn small ghost" data-action="open-debug">See debug log</button>`}</div></div>`
    : '';
  const noBt = !hasWebBluetooth();
  return `<h2>Connect</h2>
    ${err}
    <ul class="checklist">
      <li>${icon('check')} Adapter plugged into the OBD port under the dash</li>
      <li>${icon('check')} Key in position 2 (dash lights on) or engine running</li>
      <li>${icon('check')} Carista app closed (the adapter talks to one app at a time)</li>
    </ul>
    <button class="btn primary block big" data-action="connect-ble" ${noBt ? 'disabled' : ''}>${icon('bt')} Connect to adapter</button>
    ${noBt && !err ? `<p class="hint">${icon('info')} This browser has no Bluetooth access. On iPhone use <a href="${BLUEFY_URL}" target="_blank" rel="noopener">Bluefy</a>. <button class="link" data-action="copy-link">Copy link</button></p>` : ''}
    <div class="divider"><span>or try the demo car</span></div>
    <div class="demo-grid">${Object.entries(SCENARIOS)
      .map(([k, s]) => `<button class="btn ghost" data-action="connect-demo" data-scenario="${k}">${esc(s.label)}</button>`)
      .join('')}</div>`;
}

function openConnect() {
  openSheet('connect', connectSheetHtml());
}
function refreshConnectSheet() {
  if (state.sheetKind === 'connect') setSheet(connectSheetHtml());
  else if (state.conn === 'connecting' || state.conn === 'error') openConnect();
}

function editTiles() {
  const keys = connected() ? allKeys().filter((k) => k !== 'RV' && !PIDS[k].text && ![0x0c, 0x0d, 0x05].includes(k)) : Object.keys(PIDS).map(Number).filter((k) => !PIDS[k].text && !PIDS[k].wide && ![0x0c, 0x0d, 0x05].includes(k) && k < 0x20);
  openSheet(
    'tiles',
    `<h2>Dashboard tiles</h2><p class="muted">Pick what shows under the gauges. Fewer tiles means faster updates.</p>
    <div class="card list">${keys
      .map((k) => `<label class="row"><span>${esc(PIDS[k].name)}</span><input type="checkbox" data-tile="${k}" ${settings.tiles.includes(k) ? 'checked' : ''}></label>`)
      .join('')}</div>
    <button class="btn primary block" data-action="save-tiles">Done</button>`,
  );
}

// ---------------------------------------------------------------- helpers
function dur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString();
}

// ---------------------------------------------------------------- events
const actions = {
  tab: (el) => {
    state.tab = el.dataset.tab;
    if (state.tab !== 'checks') state.checkView = state.checkView && state.check?.running ? state.checkView : null;
    render();
    $('#view').scrollTo?.(0, 0);
    window.scrollTo(0, 0);
  },
  seg: (el) => {
    state.seg[el.dataset.group] = el.dataset.value;
    render();
  },
  'open-connect': () => openConnect(),
  'close-sheet': () => closeSheet(),
  'connect-ble': () => connect('ble'),
  'connect-demo': (el) => connect('demo', el.dataset.scenario),
  disconnect: () => {
    closeSheet();
    teardown('Disconnected');
  },
  'copy-link': async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link copied. Paste it into Bluefy.');
    } catch {
      fallbackCopy(location.href);
    }
  },
  'edit-tiles': () => editTiles(),
  'save-tiles': () => {
    settings.tiles = [...document.querySelectorAll('[data-tile]')].filter((x) => x.checked).map((x) => Number(x.dataset.tile));
    saveSettings(settings);
    closeSheet();
    render();
  },
  'read-codes': () => {
    state.dtc = emptyDtc();
    readCodes();
  },
  'clear-codes': () => confirmClear(),
  'do-clear': () => doClear(),
  'refresh-monitor': () => {
    state.monitor = null;
    state.monitorError = false;
    render();
  },
  'open-check': (el) => {
    state.checkView = el.dataset.check;
    render();
    window.scrollTo(0, 0);
  },
  'goto-check': (el) => {
    state.tab = 'checks';
    state.checkView = el.dataset.check;
    render();
    window.scrollTo(0, 0);
  },
  'close-check': () => {
    state.checkView = null;
    render();
  },
  'check-start': (el) => startCheck(el.dataset.check),
  'check-cancel': () => {
    state.check = null;
    state.transport?.setMode?.('drive');
    render();
  },
  'skip-step': () => nextStep(true),
  'th-stop': async () => {
    const c = state.check;
    c.running = false;
    c.end = clock();
    c.result = thermoResult();
    await saveThermostat(false);
    render();
    toast('Saved to Log');
  },
  'rec-start': () => startRecording(),
  'rec-stop': () => stopRecording(),
  'open-session': (el) => openSession(el.dataset.id),
  'share-csv': (el) => shareCsv(el.dataset.id, false),
  'copy-csv': (el) => shareCsv(el.dataset.id, true),
  'delete-session': async (el) => {
    if (el.dataset.armed !== '1') {
      el.dataset.armed = '1';
      el.innerHTML = `${icon('trash')} Tap again to delete`;
      return;
    }
    await deleteSession(el.dataset.id);
    closeSheet();
    await refreshSessions();
    render();
  },
  set: (el) => {
    const k = el.dataset.key;
    settings[k] = k === 'demoSpeed' ? Number(el.dataset.value) : el.dataset.value;
    saveSettings(settings);
    render();
  },
  'open-terminal': () => openTerminal(),
  'term-quick': (el) => termSend(el.dataset.cmd),
  'open-debug': () => openDebug(),
  'copy-debug': async () => {
    try {
      await navigator.clipboard.writeText(debug.text());
      toast('Debug log copied');
    } catch {
      fallbackCopy(debug.text());
    }
  },
  'clear-debug': () => {
    debug.lines = [];
    openDebug();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) {
    e.preventDefault();
    fn(el, e);
  }
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const k = el.dataset.change;
  if (k === 'session-key') {
    const s = state.sessions.find((x) => x.id === el.dataset.id);
    const c = $('[data-session-chart]');
    if (s && c) c.innerHTML = sessionChart(s, el.value);
    return;
  }
  settings[k] = el.type === 'checkbox' ? el.checked : el.value.trim();
  saveSettings(settings);
  if (k === 'wakeLock') keepAwake(settings.wakeLock && connected());
  if (k === 'engine') render();
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-form="term"]');
  if (!f) return;
  e.preventDefault();
  const input = f.querySelector('input');
  termSend(input.value);
  input.value = '';
});

// ---------------------------------------------------------------- start
render();
refreshSessions();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// expose for debugging in the browser console
window.__e46 = { state, settings, debug };

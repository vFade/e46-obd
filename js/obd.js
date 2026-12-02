// SAE J1979 decoding: PIDs, fault codes, readiness, VIN.
// No DOM here, so the same file runs in the browser and in Node tests.

export const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const hex1 = (n) => n.toString(16).toUpperCase();

const pct = ([a]) => (a * 100) / 255;
const trim = ([a]) => ((a - 128) * 100) / 128;
const temp = ([a]) => a - 40;
const word = ([a, b]) => a * 256 + b;

export const FUEL_STATUS = {
  0: 'Engine off',
  1: 'Open loop (warming up)',
  2: 'Closed loop',
  4: 'Open loop (load or decel)',
  8: 'Open loop (fault)',
  16: 'Closed loop (O2 fault)',
};

const SECONDARY_AIR = { 1: 'Upstream', 2: 'Downstream of cat', 4: 'Outside air / off', 8: 'Pump on for diagnostics' };

export const OBD_STANDARDS = {
  1: 'OBD-II (California ARB)', 2: 'OBD (US EPA)', 3: 'OBD and OBD-II', 4: 'OBD-I', 5: 'Not OBD compliant',
  6: 'EOBD (Europe)', 7: 'EOBD and OBD-II', 8: 'EOBD and OBD', 9: 'EOBD, OBD and OBD-II', 10: 'JOBD (Japan)',
  11: 'JOBD and OBD-II', 12: 'JOBD and EOBD', 13: 'JOBD, EOBD and OBD-II',
};

const FUEL_TYPES = { 1: 'Petrol', 2: 'Methanol', 3: 'Ethanol', 4: 'Diesel', 5: 'LPG', 6: 'CNG', 8: 'Electric' };

export const PROTOCOLS = {
  1: 'SAE J1850 PWM', 2: 'SAE J1850 VPW', 3: 'ISO 9141-2 (K-line)', 4: 'ISO 14230-4 KWP (slow init)',
  5: 'ISO 14230-4 KWP (fast init)', 6: 'ISO 15765-4 CAN (11-bit, 500k)', 7: 'ISO 15765-4 CAN (29-bit, 500k)',
  8: 'ISO 15765-4 CAN (11-bit, 250k)', 9: 'ISO 15765-4 CAN (29-bit, 250k)', A: 'SAE J1939 CAN',
  B: 'User CAN 1', C: 'User CAN 2',
};

export const isCanProtocol = (p) => /^[6-9A-C]$/i.test(String(p || ''));

// rate: how often the poller asks for it. fast = every cycle, medium ~1 s, slow ~3 s.
const defs = [
  { pid: 0x03, name: 'Fuel system status', short: 'Fuel system', unit: '', decode: ([a]) => a, text: (v) => FUEL_STATUS[v] ?? `Code ${v}`, rate: 'slow' },
  { pid: 0x04, name: 'Engine load', short: 'Load', unit: '%', decode: pct, min: 0, max: 100, dec: 0, rate: 'medium' },
  { pid: 0x05, name: 'Coolant temperature', short: 'Coolant', unit: '°C', kind: 'temp', decode: temp, min: -40, max: 130, dec: 0, rate: 'slow' },
  { pid: 0x06, name: 'Short-term fuel trim, bank 1', short: 'STFT B1', unit: '%', decode: trim, min: -25, max: 25, dec: 1, rate: 'medium' },
  { pid: 0x07, name: 'Long-term fuel trim, bank 1', short: 'LTFT B1', unit: '%', decode: trim, min: -25, max: 25, dec: 1, rate: 'slow' },
  { pid: 0x08, name: 'Short-term fuel trim, bank 2', short: 'STFT B2', unit: '%', decode: trim, min: -25, max: 25, dec: 1, rate: 'medium' },
  { pid: 0x09, name: 'Long-term fuel trim, bank 2', short: 'LTFT B2', unit: '%', decode: trim, min: -25, max: 25, dec: 1, rate: 'slow' },
  { pid: 0x0a, name: 'Fuel pressure', short: 'Fuel press.', unit: 'kPa', decode: ([a]) => a * 3, min: 0, max: 765, dec: 0, rate: 'slow' },
  { pid: 0x0b, name: 'Intake manifold pressure', short: 'MAP', unit: 'kPa', decode: ([a]) => a, min: 0, max: 255, dec: 0, rate: 'medium' },
  { pid: 0x0c, name: 'Engine speed', short: 'RPM', unit: 'rpm', decode: (b) => word(b) / 4, min: 0, max: 7000, dec: 0, rate: 'fast' },
  { pid: 0x0d, name: 'Vehicle speed', short: 'Speed', unit: 'km/h', kind: 'speed', decode: ([a]) => a, min: 0, max: 260, dec: 0, rate: 'fast' },
  { pid: 0x0e, name: 'Timing advance', short: 'Timing', unit: '°', decode: ([a]) => a / 2 - 64, min: -10, max: 60, dec: 1, rate: 'medium' },
  { pid: 0x0f, name: 'Intake air temperature', short: 'Intake air', unit: '°C', kind: 'temp', decode: temp, min: -40, max: 80, dec: 0, rate: 'slow' },
  { pid: 0x10, name: 'Mass air flow', short: 'MAF', unit: 'g/s', decode: (b) => word(b) / 100, min: 0, max: 200, dec: 1, rate: 'fast' },
  { pid: 0x11, name: 'Throttle position', short: 'Throttle', unit: '%', decode: pct, min: 0, max: 100, dec: 0, rate: 'fast' },
  { pid: 0x12, name: 'Secondary air status', short: 'Sec. air', unit: '', decode: ([a]) => a, text: (v) => SECONDARY_AIR[v] ?? `Code ${v}`, rate: 'slow' },
  { pid: 0x1c, name: 'OBD standard', short: 'OBD std', unit: '', decode: ([a]) => a, text: (v) => OBD_STANDARDS[v] ?? `Code ${v}`, rate: 'slow', info: true },
  { pid: 0x1f, name: 'Run time since engine start', short: 'Run time', unit: 's', decode: word, min: 0, max: 65535, dec: 0, rate: 'slow' },
  { pid: 0x21, name: 'Distance with check-engine light on', short: 'Dist. MIL on', unit: 'km', kind: 'dist', decode: word, dec: 0, rate: 'slow' },
  { pid: 0x2c, name: 'Commanded EGR', short: 'EGR cmd', unit: '%', decode: pct, min: 0, max: 100, dec: 0, rate: 'slow' },
  { pid: 0x2d, name: 'EGR error', short: 'EGR error', unit: '%', decode: trim, min: -100, max: 100, dec: 0, rate: 'slow' },
  { pid: 0x2e, name: 'Commanded evap purge', short: 'Purge', unit: '%', decode: pct, min: 0, max: 100, dec: 0, rate: 'slow' },
  { pid: 0x2f, name: 'Fuel level', short: 'Fuel level', unit: '%', decode: pct, min: 0, max: 100, dec: 0, rate: 'slow' },
  { pid: 0x30, name: 'Warm-ups since codes cleared', short: 'Warm-ups', unit: '', decode: ([a]) => a, dec: 0, rate: 'slow' },
  { pid: 0x31, name: 'Distance since codes cleared', short: 'Dist. cleared', unit: 'km', kind: 'dist', decode: word, dec: 0, rate: 'slow' },
  { pid: 0x33, name: 'Barometric pressure', short: 'Baro', unit: 'kPa', decode: ([a]) => a, min: 0, max: 255, dec: 0, rate: 'slow' },
  { pid: 0x3c, name: 'Catalyst temperature, bank 1', short: 'Cat B1', unit: '°C', kind: 'temp', decode: (b) => word(b) / 10 - 40, dec: 0, rate: 'slow' },
  { pid: 0x3d, name: 'Catalyst temperature, bank 2', short: 'Cat B2', unit: '°C', kind: 'temp', decode: (b) => word(b) / 10 - 40, dec: 0, rate: 'slow' },
  { pid: 0x42, name: 'Control module voltage', short: 'ECU volts', unit: 'V', decode: (b) => word(b) / 1000, min: 0, max: 18, dec: 1, rate: 'slow' },
  { pid: 0x43, name: 'Absolute load', short: 'Abs. load', unit: '%', decode: (b) => (word(b) * 100) / 255, dec: 0, rate: 'medium' },
  { pid: 0x44, name: 'Commanded lambda', short: 'Lambda cmd', unit: 'λ', decode: (b) => (word(b) * 2) / 65536, dec: 3, rate: 'medium' },
  { pid: 0x45, name: 'Relative throttle', short: 'Rel. throttle', unit: '%', decode: pct, dec: 0, rate: 'medium' },
  { pid: 0x46, name: 'Ambient air temperature', short: 'Ambient', unit: '°C', kind: 'temp', decode: temp, dec: 0, rate: 'slow' },
  { pid: 0x47, name: 'Throttle position B', short: 'Throttle B', unit: '%', decode: pct, dec: 0, rate: 'medium' },
  { pid: 0x49, name: 'Accelerator pedal D', short: 'Pedal D', unit: '%', decode: pct, dec: 0, rate: 'fast' },
  { pid: 0x4a, name: 'Accelerator pedal E', short: 'Pedal E', unit: '%', decode: pct, dec: 0, rate: 'medium' },
  { pid: 0x4c, name: 'Commanded throttle', short: 'Throttle cmd', unit: '%', decode: pct, dec: 0, rate: 'medium' },
  { pid: 0x4d, name: 'Time with check-engine light on', short: 'MIL time', unit: 'min', decode: word, dec: 0, rate: 'slow' },
  { pid: 0x4e, name: 'Time since codes cleared', short: 'Since clear', unit: 'min', decode: word, dec: 0, rate: 'slow' },
  { pid: 0x51, name: 'Fuel type', short: 'Fuel type', unit: '', decode: ([a]) => a, text: (v) => FUEL_TYPES[v] ?? `Code ${v}`, rate: 'slow', info: true },
  { pid: 0x5c, name: 'Engine oil temperature', short: 'Oil temp', unit: '°C', kind: 'temp', decode: temp, min: -40, max: 160, dec: 0, rate: 'slow' },
  { pid: 0x5e, name: 'Engine fuel rate', short: 'Fuel rate', unit: 'L/h', decode: (b) => word(b) / 20, dec: 1, rate: 'medium' },
];

// O2 sensors (layout from PID 0x13: bank 1 sensors 1-4, then bank 2 sensors 1-4).
export const O2_POS = ['B1S1', 'B1S2', 'B1S3', 'B1S4', 'B2S1', 'B2S2', 'B2S3', 'B2S4'];
const o2Label = (i) => `bank ${i < 4 ? 1 : 2}, sensor ${(i % 4) + 1}`;
O2_POS.forEach((pos, i) => {
  defs.push({ pid: 0x14 + i, name: `O2 voltage, ${o2Label(i)}`, short: `O2 ${pos}`, unit: 'V', decode: ([a]) => a / 200, min: 0, max: 1.275, dec: 2, rate: 'fast', o2: pos });
  defs.push({ pid: 0x24 + i, name: `Wideband lambda, ${o2Label(i)}`, short: `λ ${pos}`, unit: 'λ', decode: (b) => (word(b) * 2) / 65536, min: 0, max: 2, dec: 3, rate: 'fast', o2: pos, wide: true });
  defs.push({ pid: 0x34 + i, name: `Wideband lambda (current), ${o2Label(i)}`, short: `λ ${pos}`, unit: 'λ', decode: (b) => word(b) / 32768, min: 0, max: 2, dec: 3, rate: 'fast', o2: pos, wide: true });
});

export const PIDS = Object.fromEntries(defs.map((d) => [d.pid, d]));
export const VOLTAGE = { key: 'RV', name: 'Battery voltage', short: 'Battery', unit: 'V', min: 10, max: 16, dec: 1, rate: 'slow' };
export const defFor = (key) => (key === 'RV' ? VOLTAGE : PIDS[key]);

export const isRangePid = (pid) => pid % 0x20 === 0; // 0x00, 0x20, 0x40 ... list support

// Data bytes after "41 PP" for a support PID -> list of supported PIDs.
export function parseSupported(bytes, base) {
  const out = [];
  for (let i = 0; i < 32; i++) {
    const byte = bytes[i >> 3];
    if (byte === undefined) break;
    if (byte & (0x80 >> (i & 7))) out.push(base + i + 1);
  }
  return out;
}

export function decodeDtc(b0, b1) {
  const letter = 'PCBU'[b0 >> 6];
  return letter + ((b0 >> 4) & 0x03) + hex1(b0 & 0x0f) + hex1(b1 >> 4) + hex1(b1 & 0x0f);
}

// messages: arrays of bytes, one per ECU reply. mode: 3, 7 or 0x0A.
// On CAN the byte after the mode echo is a DTC count; on K-line there is none.
export function parseDtcs(messages, mode, isCan) {
  const resp = 0x40 + mode;
  const out = [];
  for (const m of messages) {
    if (m[0] !== resp) continue;
    const data = isCan ? m.slice(2) : m.slice(1);
    for (let i = 0; i + 1 < data.length; i += 2) {
      if (data[i] === 0 && data[i + 1] === 0) continue;
      const code = decodeDtc(data[i], data[i + 1]);
      if (!out.includes(code)) out.push(code);
    }
  }
  return out;
}

// PID 0x01: check-engine light, code count and readiness monitors.
export function decodeMonitorStatus([a = 0, b = 0, c = 0, d = 0]) {
  const diesel = !!(b & 0x08);
  const monitors = [
    { name: 'Misfire', supported: !!(b & 0x01), complete: !(b & 0x10), continuous: true },
    { name: 'Fuel system', supported: !!(b & 0x02), complete: !(b & 0x20), continuous: true },
    { name: 'Comprehensive components', supported: !!(b & 0x04), complete: !(b & 0x40), continuous: true },
  ];
  const names = diesel
    ? ['NMHC catalyst', 'NOx / SCR aftertreatment', null, 'Boost pressure', null, 'Exhaust gas sensor', 'Particulate filter', 'EGR / VVT system']
    : ['Catalyst', 'Heated catalyst', 'Evaporative system', 'Secondary air', 'A/C refrigerant', 'O2 sensor', 'O2 sensor heater', 'EGR system'];
  names.forEach((name, i) => {
    if (name) monitors.push({ name, supported: !!(c & (1 << i)), complete: !(d & (1 << i)), continuous: false });
  });
  return { mil: !!(a & 0x80), count: a & 0x7f, diesel, monitors };
}

export function readinessVerdict(status) {
  const incomplete = status.monitors.filter((m) => m.supported && !m.continuous && !m.complete);
  if (status.mil) return { level: 'bad', title: 'Would fail: check-engine light is on', incomplete };
  if (incomplete.length === 0) return { level: 'good', title: 'Ready for an emissions test', incomplete };
  if (incomplete.length === 1) return { level: 'warn', title: 'Probably OK: one monitor not ready', incomplete };
  return { level: 'bad', title: `Not ready: ${incomplete.length} monitors incomplete`, incomplete };
}

// Mode 09 PID 02. K-line sends 5 lines of "49 02 NN" + 4 bytes; CAN sends one "49 02 01" + 17 bytes.
export function parseVin(messages) {
  const bytes = [];
  for (const m of messages) if (m[0] === 0x49 && m[1] === 0x02) bytes.push(...m.slice(3));
  const text = bytes.filter((b) => b >= 0x30 && b <= 0x5a).map((b) => String.fromCharCode(b)).join('');
  return text.length >= 17 ? text.slice(-17) : null;
}

export function convert(def, v, units) {
  if (typeof v !== 'number' || !def) return v;
  if (def.kind === 'temp' && units.temp === 'F') return (v * 9) / 5 + 32;
  if ((def.kind === 'speed' || def.kind === 'dist') && units.speed === 'mph') return v / 1.609344;
  return v;
}

export function unitLabel(def, units) {
  if (!def) return '';
  if (def.kind === 'temp') return units.temp === 'F' ? '°F' : '°C';
  if (def.kind === 'speed') return units.speed === 'mph' ? 'mph' : 'km/h';
  if (def.kind === 'dist') return units.speed === 'mph' ? 'mi' : 'km';
  return def.unit;
}

export function formatValue(def, v, units) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (def.text) return def.text(v);
  const c = convert(def, v, units);
  return c.toFixed(def.dec ?? 0);
}

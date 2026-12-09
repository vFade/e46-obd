// Demo mode: a simulated 2003 E46 behind a fake ELM327. It answers the same
// text commands a real adapter does, so the whole app (and the tests) run
// through the real code paths without a car.

import { hex2 } from './obd.js';

export const SCENARIOS = {
  healthy: { label: 'Healthy car', stored: [], pending: [], thermostat: 'ok', leak: 0, incomplete: [] },
  thermostat: { label: 'Stuck-open thermostat', stored: ['P0128'], pending: [], thermostat: 'stuck', leak: 0, incomplete: ['Catalyst'] },
  leak: { label: 'Vacuum leak', stored: ['P0171'], pending: ['P0174'], thermostat: 'ok', leak: 1, incomplete: ['O2 sensor'] },
};

const SUPPORTED = [0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x13, 0x14, 0x15, 0x18, 0x19, 0x1c];
const FREEZE_PIDS = [0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0c, 0x0d, 0x0e, 0x0f, 0x11];
const MONITOR_BITS = { Catalyst: 0x01, 'Evaporative system': 0x04, 'Secondary air': 0x08, 'O2 sensor': 0x20, 'O2 sensor heater': 0x40 };
const MONITORS_SUPPORTED = 0x6d;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const byte = (v) => clamp(Math.round(v), 0, 255);

function maskHex(pids, base) {
  let v = 0;
  for (const p of pids) if (p > base && p <= base + 32) v += 2 ** (32 - (p - base));
  return v.toString(16).toUpperCase().padStart(8, '0');
}

export function encodeDtc(code) {
  const letter = 'PCBU'.indexOf(code[0]);
  const first = ((letter << 2) | parseInt(code[1], 16)).toString(16).toUpperCase();
  return first + code.slice(2);
}

export class CarSim {
  constructor({ scenario = 'healthy', ambient = 6, thermostat } = {}) {
    this.scenario = SCENARIOS[scenario] ? scenario : 'healthy';
    this.s = SCENARIOS[this.scenario];
    this.ambient = ambient;
    // ok | stuck | weak (opens early and never fully closes). Tests can override the scenario.
    this.thermostat = thermostat || this.s.thermostat;
    this.t = 0;
    this.profileStart = 0;
    this.mode = 'drive'; // drive | idle | rev2500 | off | load
    this.coolant = ambient + 1;
    this.iat = ambient + 3;
    this.speed = 0;
    this.accel = 0;
    this.stored = [...this.s.stored];
    this.pending = [...this.s.pending];
    this.incomplete = new Set(this.s.incomplete);
    this.clearedAt = null;
    this.freeze = this.stored.length ? this._freezeFor(this.stored[0]) : null;
    this._derive();
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'drive') this.profileStart = this.t;
  }

  coldStart() {
    this.coolant = this.ambient + 1;
    this.iat = this.ambient + 3;
    this.speed = 0;
    this.setMode('drive');
  }

  warmUp() {
    if (this.coolant < 85) this.coolant = this.thermostat === 'stuck' ? 78 : 92;
  }

  // Simple drive cycle: idle, city stop-go, a long fast stretch, main road, idle.
  targetSpeed(t) {
    if (t < 45) return 0;
    const c = (t - 45) % 900;
    if (c < 240) return c % 60 < 42 ? 50 : 0;
    if (c < 600) return 112 + 6 * Math.sin(c / 40);
    if (c < 840) return (c - 600) % 80 < 60 ? 60 : 30;
    return 0;
  }

  advanceTo(t) {
    while (this.t < t - 1e-9) this.step(Math.min(0.5, t - this.t));
  }

  step(dt) {
    this.t += dt;
    const on = this.mode !== 'off';
    const target = this.mode === 'drive' ? this.targetSpeed(this.t - this.profileStart) : 0;
    const dv = clamp(target - this.speed, -10 * dt, 8 * dt);
    this.accel = dv / dt;
    this.speed = Math.max(0, this.speed + dv);

    // Coolant: heat from burning fuel, lost through the radiator when the
    // thermostat is open. A stuck-open thermostat over-cools at speed.
    const heat = on ? 0.011 * (this.maf + 2) : 0;
    let airflow = 0.2 + this.speed / 50;
    if (this.coolant > 104) airflow += 0.6; // electric fan
    const open = this.thermostat === 'stuck' ? 0.75 : this.thermostat === 'weak' ? clamp((this.coolant - 80) / 10, 0.15, 1) : clamp((this.coolant - 97) / 8, 0.01, 1);
    const loss = (this.coolant - this.ambient) * (0.00043 + 0.003 * open * airflow);
    this.coolant += (heat - loss) * dt;

    const iatTarget = this.ambient + 3 + (this.speed < 10 && on ? 9 : 1);
    this.iat += (iatTarget - this.iat) * 0.01 * dt;

    // A cleared fault comes back as pending if the problem is still there.
    if (this.clearedAt !== null && this.t - this.clearedAt > 240 && this.s.stored.length && !this.pending.length) {
      this.pending.push(this.s.stored[0]);
    }
    this._derive();
  }

  _derive() {
    const t = this.t;
    const on = this.mode !== 'off';
    if (!on) this.rpm = 0;
    else if (this.mode === 'rev2500') this.rpm = 2500 + 40 * Math.sin(t * 1.7);
    else if (this.speed < 4) this.rpm = (this.coolant < 40 ? 900 : 720) + 15 * Math.sin(t * 2);
    else {
      const ratios = [8, 14, 21, 29, 36];
      const s = this.speed;
      const gear = s < 16 ? 0 : s < 32 ? 1 : s < 52 ? 2 : s < 78 ? 3 : 4;
      this.rpm = Math.max(1100, (s / ratios[gear]) * 1000);
    }
    const overrun = this.accel < -1 && this.speed > 10;
    if (!on) this.throttle = 0;
    else if (this.mode === 'rev2500') this.throttle = 9;
    else if (this.speed < 4) this.throttle = 2.4;
    else if (overrun) this.throttle = 0;
    else this.throttle = clamp(6 + this.speed * 0.11 + Math.max(0, this.accel) * 3.2, 0, 100);

    if (!on) this.load = 0;
    else if (this.mode === 'rev2500') this.load = 16;
    else if (this.speed < 4) this.load = this.mode === 'load' ? 24 : 19;
    else if (overrun) this.load = 8;
    else this.load = clamp(14 + this.throttle * 1.6 + this.accel * 2, 10, 100);

    this.maf = (this.rpm * this.load * 0.025) / 100;
    this.timing = !on ? 0 : this.mode === 'rev2500' ? 32 : this.speed < 4 ? 8 + 2 * Math.sin(t) : clamp(38 - this.load * 0.3, 5, 40);

    this.closed = on && this.coolant > 35 && t > 40 && !overrun;
    this.fuelStatus = !on ? 0 : overrun ? 4 : this.closed ? 2 : 1;

    const leakTrim = this.s.leak && on ? 52 / Math.max(this.maf, 3) : 0;
    this.stft1 = this.closed ? 2.2 * Math.sin(t * 0.9) + 0.25 * leakTrim : 0;
    this.stft2 = this.closed ? 2.0 * Math.sin(t * 0.8 + 1) + 0.22 * leakTrim : 0;
    this.ltft1 = 1.6 + 0.75 * leakTrim;
    this.ltft2 = -0.8 + 0.7 * leakTrim;

    const sw = (phase) => 0.45 + 0.38 * Math.tanh(3 * Math.sin(2 * Math.PI * 1.1 * t + phase)) - (this.s.leak ? 0.05 : 0);
    if (!on) this.o2 = [0.45, 0.45, 0.45, 0.45];
    else if (!this.closed) this.o2 = overrun ? [0.06, 0.1, 0.06, 0.1] : [0.82, 0.5, 0.8, 0.5];
    else this.o2 = [sw(0), 0.68 + 0.03 * Math.sin(t * 0.2), sw(1.3), 0.66 + 0.03 * Math.sin(t * 0.23)];

    this.voltage = !on ? 12.45 : this.mode === 'load' ? 13.85 + 0.04 * Math.sin(t) : 14.1 + 0.05 * Math.sin(t * 0.7);
  }

  _freezeFor(code) {
    if (code === 'P0128') return { dtc: code, coolant: 71, rpm: 2650, speed: 96, load: 31, timing: 29, iat: 9, throttle: 15, fuelStatus: 2, stft1: 1.6, ltft1: 2.3, stft2: -0.8, ltft2: -1.6 };
    if (code === 'P0171') return { dtc: code, coolant: 92, rpm: 740, speed: 0, load: 19, timing: 9, iat: 24, throttle: 2, fuelStatus: 2, stft1: 6.3, ltft1: 15.6, stft2: 4.7, ltft2: 13.3 };
    return { dtc: code, coolant: 85, rpm: 1800, speed: 50, load: 30, timing: 25, iat: 15, throttle: 12, fuelStatus: 2, stft1: 0, ltft1: 0, stft2: 0, ltft2: 0 };
  }

  clearCodes() {
    this.stored = [];
    this.pending = [];
    this.freeze = null;
    this.incomplete = new Set(Object.keys(MONITOR_BITS));
    this.clearedAt = this.t;
  }

  pidData(pid, st = this) {
    const trimB = (v) => byte((v * 128) / 100 + 128);
    switch (pid) {
      case 0x01: {
        let d = 0;
        for (const name of this.incomplete) d |= MONITOR_BITS[name] || 0;
        return [(this.stored.length ? 0x80 : 0) | this.stored.length, 0x07, MONITORS_SUPPORTED, d & MONITORS_SUPPORTED];
      }
      case 0x03: return [st.fuelStatus, 0];
      case 0x04: return [byte((st.load * 255) / 100)];
      case 0x05: return [byte(st.coolant + 40)];
      case 0x06: return [trimB(st.stft1)];
      case 0x07: return [trimB(st.ltft1)];
      case 0x08: return [trimB(st.stft2)];
      case 0x09: return [trimB(st.ltft2)];
      case 0x0c: { const r = Math.round(st.rpm * 4); return [r >> 8, r & 0xff]; }
      case 0x0d: return [byte(st.speed)];
      case 0x0e: return [byte((st.timing + 64) * 2)];
      case 0x0f: return [byte(st.iat + 40)];
      case 0x10: { const m = Math.round((st.maf ?? 0) * 100); return [m >> 8, m & 0xff]; }
      case 0x11: return [byte((st.throttle * 255) / 100)];
      case 0x13: return [0x33];
      case 0x14: return [byte(this.o2[0] * 200), 0xff];
      case 0x15: return [byte(this.o2[1] * 200), 0xff];
      case 0x18: return [byte(this.o2[2] * 200), 0xff];
      case 0x19: return [byte(this.o2[3] * 200), 0xff];
      case 0x1c: return [1];
      default: return null;
    }
  }
}

const toHex = (bytes) => bytes.map(hex2).join('');

// Fake adapter. speed > 1 runs the car's clock faster (for the demo only).
export class DemoTransport {
  constructor({ scenario = 'healthy', speed = 1, latency = 1 } = {}) {
    this.sim = new CarSim({ scenario });
    this.speed = speed;
    this.latency = latency;
    this.onData = null;
    this.onDisconnect = null;
    this.name = `Demo car (${SCENARIOS[this.sim.scenario].label.toLowerCase()})`;
    this.isDemo = true;
    this.busInit = false;
  }

  async connect() {
    this.t0 = Date.now();
    this.connected = true;
  }

  _sync() {
    this.sim.advanceTo(((Date.now() - this.t0) / 1000) * this.speed);
  }

  // Car clock in ms (matches real time when speed is 1).
  now() {
    this._sync();
    return this.t0 + this.sim.t * 1000;
  }

  prepareForCheck(id) {
    this._sync();
    if (id === 'thermostat') this.sim.coldStart();
    if (id === 'trims' || id === 'o2') {
      this.sim.warmUp();
      this.sim.setMode('idle');
    }
  }

  setMode(mode) {
    this._sync();
    this.sim.setMode(mode);
  }

  async write(text) {
    if (!this.connected) throw new Error('Not connected');
    const cmd = text.replace(/\s/g, '').toUpperCase();
    this._sync();
    let resp;
    let delay = 30 + Math.random() * 25;
    if (cmd.startsWith('AT')) resp = this._at(cmd);
    else {
      resp = this._obd(cmd);
      delay = 80 + Math.random() * 60;
      if (!this.busInit && /^[0-9A-F]+$/.test(cmd)) {
        delay = 2400;
        resp = 'BUS INIT: ...OK\r' + resp;
        this.busInit = true;
      }
    }
    setTimeout(() => this.onData?.(resp + '\r\r>'), delay * this.latency);
  }

  async disconnect() {
    this.connected = false;
  }

  _at(cmd) {
    if (cmd === 'ATZ') {
      this.busInit = false;
      return '\r\rELM327 v1.5';
    }
    if (cmd === 'ATI') return 'ELM327 v1.5';
    if (cmd === 'ATRV') return this.sim.voltage.toFixed(1) + 'V';
    if (cmd === 'ATDPN') return 'A3';
    if (cmd === 'ATDP') return 'AUTO, ISO 9141-2';
    if (/^AT(E[01]|L[01]|S[01]|H[01]|AT[0-2]|SP.+|TP.+|ST..|D|WS|M[01])$/.test(cmd)) return 'OK';
    return '?';
  }

  _obd(cmd) {
    if (!/^[0-9A-F]+$/.test(cmd) || cmd.length < 2) return '?';
    const sim = this.sim;
    const mode = cmd.slice(0, 2);
    if (mode === '01') {
      if (cmd.length < 4 || cmd.length > 5) return '?';
      const pid = parseInt(cmd.slice(2, 4), 16);
      if (pid % 0x20 === 0) {
        const mask = maskHex(SUPPORTED, pid);
        if (mask === '00000000' && pid > 0) return 'NO DATA';
        return '41' + hex2(pid) + mask;
      }
      if (!SUPPORTED.includes(pid)) return 'NO DATA';
      const d = sim.pidData(pid);
      return d ? '41' + hex2(pid) + toHex(d) : 'NO DATA';
    }
    if (mode === '03' || mode === '07') {
      const codes = mode === '03' ? sim.stored : sim.pending;
      const echo = mode === '03' ? '43' : '47';
      const lines = [];
      for (let i = 0; i < Math.max(1, codes.length); i += 3) {
        const chunk = codes.slice(i, i + 3).map(encodeDtc);
        while (chunk.length < 3) chunk.push('0000');
        lines.push(echo + chunk.join(''));
      }
      return lines.join('\r');
    }
    if (mode === '04') {
      sim.clearCodes();
      return '44';
    }
    if (mode === '02') {
      if (!sim.freeze || cmd.length !== 6) return 'NO DATA';
      const pid = parseInt(cmd.slice(2, 4), 16);
      if (pid === 0) return '420000' + maskHex(FREEZE_PIDS, 0);
      if (pid === 2) return '420200' + encodeDtc(sim.freeze.dtc);
      if (!FREEZE_PIDS.includes(pid)) return 'NO DATA';
      const d = sim.pidData(pid, sim.freeze);
      return d ? '42' + hex2(pid) + '00' + toHex(d) : 'NO DATA';
    }
    return 'NO DATA'; // 09 (VIN), 0A and others: not on a 2003 K-line car
  }
}

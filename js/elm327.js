// ELM327 command layer: one command at a time, response parsing, and the
// connection sequence for an older K-line car. Works over any transport
// that has write(text) and calls onData(text).

import { hex2, PIDS, parseSupported, parseDtcs, decodeDtc, parseVin, isCanProtocol, PROTOCOLS } from './obd.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ElmError extends Error {
  constructor(code, cmd) {
    super(code);
    this.code = code;
    this.cmd = cmd;
  }
}

const ERROR_PATTERNS = [
  ['UNABLE TO CONNECT', /UNABLE\s*TO\s*CONNECT/],
  ['BUS INIT ERROR', /BUS\s*INIT.*ERR/],
  ['NO DATA', /NO\s*DATA/],
  ['CAN ERROR', /CAN\s*ERROR/],
  ['BUS ERROR', /BUS\s*ERROR/],
  ['BUS BUSY', /BUS\s*BUSY/],
  ['FB ERROR', /FB\s*ERROR/],
  ['DATA ERROR', /DATA\s*ERROR/],
  ['BUFFER FULL', /BUFFER\s*FULL/],
  ['STOPPED', /STOPPED/],
  ['LV RESET', /LV\s*RESET/],
  ['ACT ALERT', /ACT\s*ALERT/],
  ['ERROR', /^ERROR/],
  ['?', /^\?$/],
];

// Raw adapter text -> clean lines plus the first error the adapter reported.
export function splitResponse(raw, cmd) {
  let lines = String(raw)
    .replace(/>/g, '')
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const flat = (s) => s.replace(/\s/g, '').toUpperCase();
  if (lines.length && cmd && flat(lines[0]) === flat(cmd)) lines.shift(); // echo left on
  lines = lines
    .filter((l) => !/^SEARCHING/i.test(l))
    .map((l) => l.replace(/^BUS\s*INIT:?\s*\.*\s*OK\s*/i, ''))
    .filter(Boolean);
  let error = null;
  const keep = [];
  for (const l of lines) {
    const u = l.toUpperCase();
    const hit = ERROR_PATTERNS.find(([, re]) => re.test(u));
    if (hit) error = error || hit[0];
    else keep.push(l);
  }
  return { lines: keep, error };
}

// Clean lines -> one byte array per ECU message. Handles CAN multi-frame
// output ("014", "0: 49 02 01 ...", "1: ...") and plain K-line lines.
export function parseMessages(lines) {
  const out = [];
  let multi = null;
  for (const line of lines) {
    const s = line.replace(/\s/g, '').toUpperCase();
    if (/^[0-9A-F]{3}$/.test(s)) {
      // CAN multi-frame byte count header
      multi = [];
      out.push(multi);
      continue;
    }
    const seg = s.match(/^([0-9A-F]):([0-9A-F]*)$/);
    if (seg) {
      if (!multi) {
        multi = [];
        out.push(multi);
      }
      multi.push(...toBytes(seg[2]));
      continue;
    }
    if (!/^[0-9A-F]+$/.test(s) || s.length % 2) continue; // not data
    multi = null;
    out.push(toBytes(s));
  }
  return out.filter((m) => m.length);
}

function toBytes(s) {
  const b = [];
  for (let i = 0; i + 1 < s.length; i += 2) b.push(parseInt(s.slice(i, i + 2), 16));
  return b;
}

export class Elm327 {
  constructor(transport, { log } = {}) {
    this.t = transport;
    this.log = log || (() => {});
    this.queue = Promise.resolve();
    this.buffer = '';
    this.pending = null;
    this.dirty = false;
    this.version = '';
    this.protocol = null;
    this.protocolName = '';
    this.isCan = false;
    this.fast = false;
    this.supported = new Set();
    this.hasVoltage = true;
    transport.onData = (text) => this._onData(text);
  }

  _onData(text) {
    if (!this.pending) return; // late reply after a timeout: drop it
    this.buffer += text;
    const idx = this.buffer.indexOf('>');
    if (idx < 0) return;
    const resp = this.buffer.slice(0, idx);
    this.buffer = this.buffer.slice(idx + 1);
    const p = this.pending;
    this.pending = null;
    clearTimeout(p.timer);
    p.resolve(resp);
  }

  // Send one command and resolve with the raw text before the ">" prompt.
  raw(cmd, timeout = 3000) {
    const run = async () => {
      if (this.dirty) {
        // a previous command timed out; give the adapter a moment to finish
        await sleep(250);
        this.dirty = false;
      }
      this.buffer = '';
      const text = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending = null;
          this.dirty = true;
          reject(new ElmError('TIMEOUT', cmd));
        }, timeout);
        this.pending = { resolve, reject, timer, cmd };
        this.log('tx', cmd);
        Promise.resolve(this.t.write(cmd + '\r')).catch((e) => {
          clearTimeout(timer);
          this.pending = null;
          reject(new ElmError('WRITE_FAILED: ' + (e?.message || e), cmd));
        });
      });
      this.log('rx', text);
      return text;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  async at(cmd, timeout = 2000) {
    const { lines } = splitResponse(await this.raw(cmd, timeout), cmd);
    return lines.join(' ').trim();
  }

  async request(cmd, timeout = 3000) {
    const { lines, error } = splitResponse(await this.raw(cmd, timeout), cmd);
    return { messages: parseMessages(lines), error };
  }

  // Step 1: is the adapter there and answering?
  async initAdapter() {
    try {
      await this.raw('ATZ', 4000);
    } catch (e) {
      if (e.code !== 'TIMEOUT') throw e;
      // some clones never send a prompt after a reset; try a plain command
      await this.raw('ATI', 3000).catch(() => {
        throw new ElmError('ADAPTER_SILENT', 'ATZ');
      });
    }
    await sleep(300);
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0']) await this.at(c).catch(() => {});
    this.version = await this.at('ATI').catch(() => '');
    return this.version;
  }

  // Step 2: wake the car and learn what it supports.
  // ATSPA3 = try ISO 9141-2 (what a 2003 E46 uses) first, then search the rest.
  async connectCar(protocolCmd = 'ATSPA3') {
    await this.at(protocolCmd).catch(() => {});
    const first = await this.request('0100', 25000);
    const m0 = first.messages.find((m) => m[0] === 0x41 && m[1] === 0x00);
    if (!m0) throw new ElmError(first.error || 'NO_RESPONSE', '0100');

    const dpn = await this.at('ATDPN').catch(() => '');
    this.protocol = dpn.replace(/^A/i, '').trim().toUpperCase().slice(0, 1) || null;
    this.isCan = isCanProtocol(this.protocol);
    this.protocolName = PROTOCOLS[this.protocol] || (await this.at('ATDP').catch(() => '')) || 'Unknown';

    this.supported = new Set(parseSupported(m0.slice(2), 0));
    for (let base = 0x20; base <= 0xa0 && this.supported.has(base); base += 0x20) {
      const r = await this.request('01' + hex2(base)).catch(() => null);
      const m = r?.messages.find((x) => x[0] === 0x41 && x[1] === base);
      if (!m) break;
      parseSupported(m.slice(2), base).forEach((p) => this.supported.add(p));
    }

    // Response-count suffix ("01001") makes the adapter return as soon as
    // the first answer arrives. Use it only if the adapter handles it.
    const f = await this.request('01001', 3000).catch(() => null);
    this.fast = !!f?.messages.some((m) => m[0] === 0x41 && m[1] === 0x00);

    return { protocol: this.protocol, protocolName: this.protocolName, supported: this.supported, fast: this.fast };
  }

  async readPid(pid) {
    const cmd = '01' + hex2(pid) + (this.fast ? '1' : '');
    const { messages, error } = await this.request(cmd);
    const m = messages.find((x) => x[0] === 0x41 && x[1] === pid);
    if (!m) return { error: error || 'NO DATA' };
    const def = PIDS[pid];
    return { data: m.slice(2), value: def ? def.decode(m.slice(2)) : null };
  }

  async readVoltage() {
    if (!this.hasVoltage) return null;
    const r = await this.at('ATRV');
    const m = r.match(/(\d+(?:\.\d+)?)/);
    if (!m) {
      this.hasVoltage = false;
      return null;
    }
    return parseFloat(m[1]);
  }

  async _dtcMode(modeHex) {
    const { messages } = await this.request(modeHex, 8000);
    return parseDtcs(messages, parseInt(modeHex, 16), this.isCan);
  }

  async readCodes() {
    const stored = await this._dtcMode('03');
    const pending = await this._dtcMode('07').catch(() => []);
    const permanent = await this._dtcMode('0A').catch(() => []);
    return { stored, pending, permanent };
  }

  async clearCodes() {
    const { messages, error } = await this.request('04', 10000);
    if (!messages.some((m) => m[0] === 0x44)) throw new ElmError(error || 'CLEAR_REFUSED', '04');
    return true;
  }

  async readMonitorStatus() {
    const r = await this.readPid(0x01);
    return r.data || null;
  }

  // Freeze frame 0: the code that stored it and the values at that moment.
  async readFreezeFrame() {
    const r = await this.request('020200', 4000);
    const m = r.messages.find((x) => x[0] === 0x42 && x[1] === 0x02);
    if (!m || m.length < 5) return null;
    const dtc = decodeDtc(m[3], m[4]);
    if (dtc === 'P0000') return null;

    let pids = [];
    const s = await this.request('020000', 4000).catch(() => null);
    const sm = s?.messages.find((x) => x[0] === 0x42 && x[1] === 0x00);
    if (sm) pids = parseSupported(sm.slice(3), 0);
    else pids = [0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11];
    pids = pids.filter((p) => PIDS[p] && p !== 0x01 && p !== 0x02);

    const values = {};
    for (const pid of pids) {
      const fr = await this.request('02' + hex2(pid) + '00', 3000).catch(() => null);
      const fm = fr?.messages.find((x) => x[0] === 0x42 && x[1] === pid);
      if (fm && fm.length > 3) values[pid] = PIDS[pid].decode(fm.slice(3));
    }
    return { dtc, values };
  }

  async readVin() {
    const r = await this.request('0902', 6000).catch(() => null);
    return r ? parseVin(r.messages) : null;
  }
}

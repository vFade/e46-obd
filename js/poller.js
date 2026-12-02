// Polls the values the current screen needs, one request at a time.
// The K-line answers only ~5-8 requests a second, so fast-changing values
// (RPM, speed) are asked every cycle and slow ones (temperatures) every few
// seconds. Whatever is most overdue goes next.

import { PIDS } from './obd.js';

const INTERVAL = { fast: 0, medium: 1000, slow: 3000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Poller {
  constructor(elm, { onValue, onLost } = {}) {
    this.elm = elm;
    this.onValue = onValue || (() => {});
    this.onLost = onLost || (() => {});
    this.wanted = [];
    this.last = new Map();
    this.fails = new Map();
    this.running = false;
    this.rate = 0; // requests per second, for the UI
    this._count = 0;
    this._rateAt = Date.now();
  }

  // keys: PID numbers or 'RV' (battery voltage). Unsupported PIDs are skipped.
  setWanted(keys) {
    const sup = this.elm.supported;
    const uniq = [...new Set(keys)];
    this.wanted = uniq.filter((k) => k === 'RV' || (sup.has(k) && PIDS[k]));
  }

  _interval(key) {
    const base = key === 'RV' ? 2500 : INTERVAL[PIDS[key]?.rate || 'slow'];
    return (this.fails.get(key) || 0) >= 3 ? Math.max(base, 10000) : base;
  }

  _next() {
    const now = Date.now();
    let best = null;
    let bestScore = -Infinity;
    for (const key of this.wanted) {
      const last = this.last.get(key) ?? 0;
      const score = now - last - this._interval(key);
      if (score > bestScore) {
        bestScore = score;
        best = key;
      }
    }
    return best === null ? null : { key: best, wait: -bestScore };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._loop();
  }

  stop() {
    this.running = false;
  }

  async _loop() {
    let timeouts = 0;
    while (this.running) {
      const item = this._next();
      if (!item) {
        await sleep(150);
        continue;
      }
      if (item.wait > 0) {
        await sleep(Math.min(item.wait, 200));
        continue;
      }
      const key = item.key;
      this.last.set(key, Date.now());
      try {
        if (key === 'RV') {
          const v = await this.elm.readVoltage();
          if (v !== null) this.onValue('RV', v);
          else this.wanted = this.wanted.filter((k) => k !== 'RV');
        } else {
          const r = await this.elm.readPid(key);
          if (r.value !== undefined && r.value !== null) {
            this.fails.set(key, 0);
            this.onValue(key, r.value);
          } else {
            this.fails.set(key, (this.fails.get(key) || 0) + 1);
          }
        }
        timeouts = 0;
        this._tick();
      } catch (e) {
        if (!this.running) break;
        if (e.code === 'TIMEOUT') {
          timeouts++;
          if (timeouts >= 4) {
            this.running = false;
            this.onLost(e);
          }
        } else {
          this.running = false;
          this.onLost(e);
        }
      }
    }
  }

  _tick() {
    this._count++;
    const now = Date.now();
    if (now - this._rateAt >= 2000) {
      this.rate = (this._count * 1000) / (now - this._rateAt);
      this._count = 0;
      this._rateAt = now;
    }
  }
}

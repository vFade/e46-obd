// Health-check analysis. Pure functions: samples in, verdict out.
// Thresholds are rules of thumb, shown to the user as guidance, not proof.

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const nums = (arr, k) => arr.map((s) => s[k]).filter((v) => typeof v === 'number' && !Number.isNaN(v));
const r0 = (v) => Math.round(v);

export const THERMO = {
  // 2003 petrol E46s have map-controlled thermostats that run hot by design:
  // about 95–110 °C, and no lower than about 90 °C even when the engine
  // computer cools the engine for hard driving.
  petrol: { okTemp: 90, holdMin: 85, stuckMax: 85, cruiseLow: 82, coolMax: 88, driveMinutes: 15, hot: 115, normal: [95, 110] },
  diesel: { okTemp: 80, holdMin: 75, stuckMax: 75, cruiseLow: 72, coolMax: 78, driveMinutes: 20, hot: 112, normal: [80, 95] },
};

export const DRIVING_SPEED = 25; // km/h: moving, not idling or creeping in traffic
export const CRUISE_SPEED = 60; // km/h: steady main-road speed, strong airflow through the radiator
const GAP = 30000; // ms: a longer gap between readings (app in the background, dropped connection) doesn't count as time

// Contiguous stretches at or above minSpeed lasting at least minSec. A gap in
// the readings ends a stretch: the car may have been parked in between.
function speedWindows(pts, minSpeed, minSec) {
  const out = [];
  let cur = null;
  for (const p of pts) {
    if (cur && p.t - cur.at(-1).t > GAP) {
      out.push(cur);
      cur = null;
    }
    if (typeof p.speed === 'number' && p.speed >= minSpeed) {
      if (!cur) cur = [];
      cur.push(p);
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out.filter((w) => w.length > 1 && (w.at(-1).t - w[0].t) / 1000 >= minSec);
}

// Minutes with readings at or above minSpeed (null = any speed), counting from
// index `from`. Gaps are left out.
function minutesAt(pts, minSpeed, from = 0) {
  let ms = 0;
  for (let i = Math.max(from, 0) + 1; i < pts.length; i++) {
    const dt = pts[i].t - pts[i - 1].t;
    const v = pts[i - 1].speed;
    if (dt <= GAP && (minSpeed === null || (typeof v === 'number' && v >= minSpeed))) ms += dt;
  }
  return ms / 60000;
}

// The coolest 3-minute stretch at speed where the temperature had stopped
// climbing. While the thermostat is shut the coolant keeps rising, even at
// speed, so a level (or falling) stretch well below normal means coolant is
// already going through the radiator. Stretches that are still warming up
// don't count, however cold they are.
function coolestPlateau(windows, secs = 180, maxRise = 2) {
  let best = null;
  for (const w of windows) {
    const pre = [0];
    for (const p of w) pre.push(pre.at(-1) + p.coolant);
    let j = 0;
    for (let i = 0; i < w.length; i++) {
      while (j < w.length && w[j].t - w[i].t < secs * 1000) j++;
      if (j >= w.length) break;
      if (w[j].coolant - w[i].coolant >= maxRise) continue;
      const level = (pre[j + 1] - pre[i]) / (j + 1 - i);
      if (!best || level < best.level) best = { level, at: w[i].t };
    }
  }
  return best;
}

// Fell 5° or more while at speed and ended below `below`.
function dropAtSpeed(windows, below) {
  for (const w of windows) {
    let peak = -Infinity;
    for (const p of w) {
      peak = Math.max(peak, p.coolant);
      if (peak - p.coolant >= 5 && p.coolant < below) return { from: peak, to: p.coolant, at: p.t };
    }
  }
  return null;
}

// samples: [{t (ms), coolant (°C), speed (km/h)}]
export function analyzeThermostat(
  samples,
  { fuel = 'petrol', codes = [], fmtT = (v) => `${r0(v)} °C`, fmtRange = (a, b) => `${r0(a)}–${r0(b)} °C`, fmtS = (v) => `${r0(v)} km/h` } = {},
) {
  const T = THERMO[fuel] || THERMO.petrol;
  const pts = samples.filter((s) => typeof s.coolant === 'number');
  const range = fmtRange(T.normal[0], T.normal[1]);
  const cruise = fmtS(CRUISE_SPEED);
  const hasP0128 = codes.includes('P0128');
  const notes = [];
  if (pts.length < 3) {
    return { verdict: 'waiting', level: 'info', title: 'Waiting for coolant readings', detail: 'Start the engine and keep the app connected.', notes, stats: {} };
  }
  const t0 = pts[0].t;
  const mins = (p) => (p.t - t0) / 60000;
  const minutes = mins(pts.at(-1));
  const start = pts[0].coolant;
  const max = Math.max(...pts.map((p) => p.coolant));
  const current = pts.at(-1).coolant;
  const timeTo = (th) => {
    const p = pts.find((x) => x.coolant >= th);
    return p ? mins(p) : null;
  };
  const okAt = pts.findIndex((p) => p.coolant >= T.okTemp);
  // Without speed readings, treat all the time as driving and skip the at-speed rules.
  const hasSpeed = pts.some((p) => typeof p.speed === 'number');
  const drive = hasSpeed ? minutesAt(pts, DRIVING_SPEED) : minutesAt(pts, null);
  const missed = minutes - minutesAt(pts, null);
  const warmCruise = okAt >= 0 ? minutesAt(pts, CRUISE_SPEED, okAt) : 0;
  const plateau = coolestPlateau(speedWindows(pts, CRUISE_SPEED, 180));
  const drop = dropAtSpeed(speedWindows(pts, CRUISE_SPEED, 120), T.holdMin);
  const stats = { minutes, drive, start, max, current, to70: timeTo(70), to80: timeTo(80), to90: timeTo(T.okTemp), warmCruise, cruiseLevel: plateau?.level ?? null };

  if (start > 50) notes.push(`The engine was already warm at the start (${fmtT(start)}), so the warm-up part says less. How it holds temperature at speed still counts.`);
  if (hasP0128) notes.push('The engine computer has also stored P0128 (coolant below thermostat regulating temperature), which points the same way.');
  if (!hasSpeed) notes.push('The car isn\'t reporting road speed, so the at-speed part of the test can\'t run. This result is based on the warm-up alone.');

  if (missed >= 0.5) notes.push(`No readings for about ${Math.max(1, r0(missed))} min, because the app was in the background or disconnected. That time doesn't count.`);

  if (max >= T.hot) {
    return {
      verdict: 'hot', level: 'bad', title: 'Engine is running hot',
      detail: `Coolant reached ${fmtT(max)}. Stop somewhere safe and let it cool. Likely causes are low coolant, a thermostat stuck closed, the water pump (E46 pumps often have plastic impellers) or the cooling fans.`,
      notes, stats,
    };
  }
  if (plateau && plateau.level < T.cruiseLow) {
    return {
      verdict: 'stuck-open', level: 'bad', title: 'Thermostat looks stuck open',
      detail: `At a steady ${cruise} or more, the coolant stopped rising at ${fmtT(plateau.level)} instead of climbing to ${range}. With the thermostat shut it would keep rising, so levelling off this low means coolant is already going through the radiator. That's also why the cabin heat is slow.`,
      notes, stats,
    };
  }
  if (drop) {
    return {
      verdict: 'stuck-open', level: 'bad', title: 'Thermostat looks stuck open',
      detail: `Coolant fell from ${fmtT(drop.from)} to ${fmtT(drop.to)} while driving at speed. A working thermostat closes and holds the temperature there. A stuck-open one lets the radiator over-cool the engine, which is also why the cabin heat is slow.`,
      notes, stats,
    };
  }
  if (drive >= T.driveMinutes && max < T.stuckMax) {
    return {
      verdict: 'stuck-open', level: 'bad', title: 'Thermostat looks stuck open',
      detail: `After ${r0(drive)} minutes of driving the engine never got above ${fmtT(max)}. A healthy engine like yours settles around ${range}, so the thermostat is letting coolant through to the radiator too early.`,
      notes, stats,
    };
  }

  // Reached a healthy temperature, then sat well below it for 2+ minutes without
  // climbing. Warming up again after a stop doesn't count.
  let sagged = null;
  if (okAt >= 0) {
    let runStart = null;
    for (let i = okAt; i < pts.length; i++) {
      if (i > okAt && pts[i].t - pts[i - 1].t > GAP) runStart = null;
      if (pts[i].coolant < T.holdMin - 3) {
        if (!runStart || pts[i].coolant - runStart.coolant >= 2) runStart = pts[i];
        if ((pts[i].t - runStart.t) / 1000 >= 120) {
          sagged = pts[i];
          break;
        }
      } else runStart = null;
    }
  }
  if (sagged) {
    return {
      verdict: 'partly-open', level: 'warn', title: 'Thermostat may be partly open',
      detail: `It reached ${fmtT(max)} but then sat around ${fmtT(sagged.coolant)} for several minutes. That usually means a thermostat that doesn't close fully.`,
      notes, stats,
    };
  }
  if (plateau && plateau.level < T.coolMax) {
    return {
      verdict: 'runs-cool', level: 'warn', title: 'Runs cool at speed: thermostat may be weak',
      detail: `At a steady ${cruise} or more it levelled off around ${fmtT(plateau.level)}. A healthy engine like yours holds ${range} there, so the thermostat may be opening early or not closing fully. If you were driving hard (fast motorway, long uphill, towing), the engine computer runs it cooler on purpose, so repeat at a moderate steady speed to be sure.`,
      notes, stats,
    };
  }

  const held = okAt >= 0 ? minutesAt(pts, null, okAt) : 0;
  if (okAt >= 0 && held >= 3) {
    if (warmCruise >= 3 || !hasSpeed) {
      return {
        verdict: 'ok', level: 'good', title: 'Thermostat looks healthy',
        detail: `Reached ${fmtT(max)} and held it${hasSpeed ? `, including ${r0(warmCruise)} minutes at ${cruise} or more` : ''}. A stuck-open thermostat can't keep the engine this warm at speed. If the cabin heat is still slow, check the coolant level and bleed the system for trapped air.`,
        notes, stats,
      };
    }
    return {
      verdict: 'warm-ok', level: 'good', title: 'Warm-up looks normal',
      detail: `Reached ${fmtT(max)} and held it. To finish the test, drive at least 3 minutes at a steady ${cruise} or more${warmCruise >= 0.5 ? ` (${r0(warmCruise)} so far)` : ''}. That's where a thermostat that doesn't close fully gives itself away.`,
      notes, stats,
    };
  }
  if (drive < T.driveMinutes) {
    const idling = minutes >= 2 && drive < 0.5;
    return {
      verdict: 'warming', level: 'info', title: idling ? 'Drive off to start the test' : 'Warming up…',
      detail: idling
        ? `${fmtT(current)} so far. No need to let it warm up first: idling barely tests the thermostat. A stuck-open one shows when air rushes through the radiator at speed.`
        : `${fmtT(current)} after ${r0(drive)} min of driving. Keep driving normally, and include at least 5 minutes at a steady ${cruise} or more.`,
      notes, stats,
    };
  }
  return {
    verdict: 'inconclusive', level: 'warn', title: 'Not conclusive yet',
    detail: `Reached ${fmtT(max)}. Drive a steady stretch at ${cruise} or more for 5 minutes to finish the test.`,
    notes, stats,
  };
}

// Fuel trims at idle vs ~2,500 rpm. idle/high: [{stft1, ltft1, stft2, ltft2}]
export function analyzeTrims({ idle = [], high = [] }) {
  const bank = (b) => {
    const total = (arr) => {
      const s = avg(nums(arr, 'stft' + b));
      const l = avg(nums(arr, 'ltft' + b));
      if (s === null && l === null) return null;
      return (s ?? 0) + (l ?? 0);
    };
    return { idle: total(idle), high: total(high) };
  };
  const banks = [1, 2].map((b) => ({ b, ...bank(b) })).filter((x) => x.idle !== null || x.high !== null);
  if (!banks.length) return { verdict: 'nodata', level: 'info', title: 'No fuel trim data', detail: 'This car did not report fuel trims.', banks };

  const classify = ({ idle: i, high: h }) => {
    if ((i ?? 0) < -10 || (h ?? 0) < -10) return 'rich';
    if (i !== null && i > 10 && (h === null || i - h >= 5)) return 'leak';
    if ((i ?? 0) > 10 || (h ?? 0) > 10) return 'lean';
    return 'ok';
  };
  banks.forEach((x) => (x.result = classify(x)));
  const has = (r) => banks.some((x) => x.result === r);
  const fmt = (v) => (v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
  const side = (x) => `bank ${x.b} (cylinders ${x.b === 1 ? '1–3' : '4–6'} on a 6-cylinder)`;
  const notes = banks.map((x) => `Bank ${x.b}: ${fmt(x.idle)} at idle, ${fmt(x.high)} at 2,500 rpm.`);
  if (banks.length === 2 && banks.filter((x) => x.result !== 'ok').length === 1) {
    const bad = banks.find((x) => x.result !== 'ok');
    notes.push(`Only ${side(bad)} is off, which points to something on that side: an intake gasket, an injector or an exhaust leak near its O2 sensor.`);
  }

  if (has('leak')) {
    return {
      verdict: 'leak', level: 'bad', title: 'Looks like a vacuum leak',
      detail: 'The engine runs lean at idle and improves at higher rpm, the classic pattern of unmetered air getting in. On an E46, check the crankcase vent (CCV) valve and hoses, the rubber intake boot after the MAF, the DISA valve (6-cylinder), the oil filler cap and dipstick seals, and the brake booster hose.',
      banks, notes,
    };
  }
  if (has('lean')) {
    return {
      verdict: 'lean', level: 'bad', title: 'Running lean at all speeds',
      detail: 'Lean at idle and at 2,500 rpm points less to a vacuum leak and more to fuel delivery (clogged filter, weak pump or pressure regulator) or a MAF sensor that under-reads.',
      banks, notes,
    };
  }
  if (has('rich')) {
    return {
      verdict: 'rich', level: 'bad', title: 'Running rich',
      detail: 'The engine computer is taking fuel away. Look at leaking injectors, high fuel pressure, a purge valve stuck open, or a MAF or front O2 sensor reading wrong.',
      banks, notes,
    };
  }
  const worst = Math.max(...banks.flatMap((x) => [Math.abs(x.idle ?? 0), Math.abs(x.high ?? 0)]));
  return {
    verdict: 'ok', level: 'good', title: 'Fuel trims look normal',
    detail: worst > 6 ? 'Within ±10%, but drifting. Worth re-checking in a few weeks.' : 'Total trims are within ±10%, so no sign of a vacuum leak or fuelling fault.',
    banks, notes,
  };
}

function switching(values, lo = 0.35, hi = 0.55) {
  let state = null;
  let crossings = 0;
  for (const v of values) {
    const s = v >= hi ? 'rich' : v <= lo ? 'lean' : state;
    if (state && s !== state) crossings++;
    state = s;
  }
  return crossings;
}

// Narrowband O2 sensors at ~2,500 rpm. samples: [{B1S1, B1S2, B2S1, B2S2}] in volts.
export function analyzeO2(samples) {
  const sensors = ['B1S1', 'B2S1', 'B1S2', 'B2S2']
    .map((pos) => {
      const v = nums(samples, pos);
      if (v.length < 4) return null;
      const min = Math.min(...v);
      const max = Math.max(...v);
      const crossings = switching(v);
      const up = pos.endsWith('S1');
      let result;
      if (up) {
        if (max < 0.45) result = 'lean';
        else if (min > 0.45) result = 'rich';
        else if (max - min >= 0.5 && crossings >= 2) result = 'ok';
        else result = 'lazy';
      } else {
        result = max - min > 0.5 && crossings >= 3 ? 'mirrors' : 'ok';
      }
      return { pos, up, min, max, crossings, result };
    })
    .filter(Boolean);
  if (!sensors.length) return { verdict: 'nodata', level: 'info', title: 'No O2 voltage data', detail: 'This car did not report narrowband O2 voltages.', sensors };

  const label = (s) => `${s.up ? 'Front' : 'Rear'} sensor, bank ${s.pos[1]}`;
  const notes = sensors.map((s) => `${label(s)}: ${s.min.toFixed(2)}–${s.max.toFixed(2)} V, ${s.crossings} switches.`);
  const bad = sensors.filter((s) => s.result !== 'ok');
  if (!bad.length) {
    return { verdict: 'ok', level: 'good', title: 'O2 sensors look healthy', detail: 'Front sensors swing between lean and rich as they should, and the rear sensors stay steady, which means the catalytic converters are storing oxygen.', sensors, notes };
  }
  const lines = bad.map((s) => {
    if (s.result === 'lean') return `${label(s)} stays low (lean). That means unmetered air (vacuum or exhaust leak) or a failing sensor.`;
    if (s.result === 'rich') return `${label(s)} stays high (rich). That means too much fuel or a failing sensor.`;
    if (s.result === 'lazy') return `${label(s)} moves slowly or not far. Ageing sensors get lazy and slow down the engine computer's fuel control.`;
    return `${label(s)} copies the front sensor's swings. The catalytic converter on that bank may not be storing oxygen (often paired with P0420/P0430).`;
  });
  return { verdict: 'issue', level: 'warn', title: bad.length === 1 ? 'One O2 sensor needs a look' : 'Some O2 sensors need a look', detail: lines.join(' '), sensors, notes };
}

// Battery and charging. off/idle/load: arrays of volts (off may be empty).
export function analyzeCharging({ off = [], idle = [], load = [] }) {
  const o = avg(off);
  const i = avg(idle);
  const l = avg(load);
  const items = [];
  if (o !== null) {
    if (o >= 12.4) items.push({ level: 'good', text: `Battery at rest: ${o.toFixed(2)} V, healthy.` });
    else if (o >= 12.2) items.push({ level: 'warn', text: `Battery at rest: ${o.toFixed(2)} V, partly discharged. Give it a long drive or a charge.` });
    else items.push({ level: 'bad', text: `Battery at rest: ${o.toFixed(2)} V, low. It may be failing or something drains it while parked.` });
  }
  if (i !== null) {
    if (i < 13.2) items.push({ level: 'bad', text: `Running: ${i.toFixed(2)} V, not charging. Check the alternator, its regulator and the belt.` });
    else if (i > 15.0) items.push({ level: 'bad', text: `Running: ${i.toFixed(2)} V, overcharging. The alternator's voltage regulator is likely faulty.` });
    else items.push({ level: 'good', text: `Running: ${i.toFixed(2)} V, the alternator is charging.` });
  }
  if (l !== null) {
    if (l < 13.0) items.push({ level: 'bad', text: `With loads on: ${l.toFixed(2)} V. The alternator can't keep up, so its brushes or regulator may be worn.` });
    else items.push({ level: 'good', text: `With loads on: ${l.toFixed(2)} V, holding up well.` });
  }
  if (!items.length) return { verdict: 'nodata', level: 'info', title: 'No voltage readings', detail: 'The adapter did not report battery voltage.', items };
  const level = items.some((x) => x.level === 'bad') ? 'bad' : items.some((x) => x.level === 'warn') ? 'warn' : 'good';
  const title = level === 'good' ? 'Battery and charging look healthy' : level === 'warn' ? 'Battery needs attention' : 'Charging system problem';
  return { verdict: level, level, title, detail: items.map((x) => x.text).join(' '), items };
}

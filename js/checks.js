// Health-check analysis. Pure functions: samples in, verdict out.
// Thresholds are rules of thumb, shown to the user as guidance, not proof.

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const nums = (arr, k) => arr.map((s) => s[k]).filter((v) => typeof v === 'number' && !Number.isNaN(v));
const r0 = (v) => Math.round(v);

export const THERMO = {
  // Map-controlled thermostats on 2003 petrol E46s run hot by design.
  petrol: { okTemp: 90, holdMin: 85, stuckMax: 85, cruiseLow: 82, minMinutes: 15, hot: 115, normal: [95, 110] },
  diesel: { okTemp: 80, holdMin: 75, stuckMax: 75, cruiseLow: 72, minMinutes: 20, hot: 112, normal: [80, 95] },
};

// Contiguous stretches at speed (>= minSpeed) lasting at least minSec.
function cruiseWindows(pts, minSpeed = 60, minSec = 120) {
  const out = [];
  let cur = null;
  for (const p of pts) {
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

// samples: [{t (ms), coolant (°C), speed (km/h)}]
export function analyzeThermostat(samples, { fuel = 'petrol', codes = [], fmtT = (v) => `${r0(v)} °C`, fmtRange = (a, b) => `${r0(a)}–${r0(b)} °C` } = {}) {
  const T = THERMO[fuel] || THERMO.petrol;
  const pts = samples.filter((s) => typeof s.coolant === 'number');
  const range = fmtRange(T.normal[0], T.normal[1]);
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
  const stats = { minutes, start, max, current, to70: timeTo(70), to80: timeTo(80), to90: timeTo(T.okTemp) };

  if (start > 50) notes.push(`The engine was already warm at the start (${fmtT(start)}), so the warm-up part says less. A drop at speed still counts.`);
  if (hasP0128) notes.push('The engine computer has also stored P0128 (coolant below thermostat regulating temperature), which points the same way.');

  if (max >= T.hot) {
    return {
      verdict: 'hot', level: 'bad', title: 'Engine is running hot',
      detail: `Coolant reached ${fmtT(max)}. Stop somewhere safe and let it cool. Likely causes are low coolant, a thermostat stuck closed, the water pump (E46 pumps often have plastic impellers) or the cooling fans.`,
      notes, stats,
    };
  }

  // Stretches at speed after the engine has had time to warm.
  const wins = cruiseWindows(pts).filter((w) => mins(w.at(-1)) >= 8);
  stats.cruiseWindows = wins.length;
  if (wins.length) stats.cruiseAvg = avg(wins.flat().map((p) => p.coolant));
  const coldCruise = wins.find((w) => avg(w.map((p) => p.coolant)) < T.cruiseLow || (w[0].coolant - w.at(-1).coolant >= 4 && w.at(-1).coolant < T.okTemp));

  // Reached a healthy temperature, then sat well below it for 2+ minutes.
  let sagged = null;
  const okAt = pts.findIndex((p) => p.coolant >= T.okTemp);
  if (okAt >= 0) {
    let runStart = null;
    for (let i = okAt; i < pts.length; i++) {
      if (pts[i].coolant < T.holdMin - 3) {
        runStart = runStart ?? pts[i];
        if ((pts[i].t - runStart.t) / 1000 >= 120) {
          sagged = pts[i];
          break;
        }
      } else runStart = null;
    }
  }

  if (minutes >= T.minMinutes && max < T.stuckMax) {
    return {
      verdict: 'stuck-open', level: 'bad', title: 'Thermostat looks stuck open',
      detail: `After ${r0(minutes)} minutes the engine never got above ${fmtT(max)}. A healthy engine like yours settles around ${range}, so the thermostat is letting coolant through to the radiator too early.`,
      notes, stats,
    };
  }
  if (coldCruise) {
    const low = Math.min(...coldCruise.map((p) => p.coolant));
    return {
      verdict: 'stuck-open', level: 'bad', title: 'Thermostat looks stuck open',
      detail: `Coolant fell to ${fmtT(low)} during a steady run at speed. A working thermostat stays closed and holds temperature there. A stuck-open one lets the radiator over-cool the engine, which is also why the cabin heat is slow.`,
      notes, stats,
    };
  }
  if (sagged) {
    return {
      verdict: 'stuck-open', level: 'warn', title: 'Thermostat may be partly open',
      detail: `It reached ${fmtT(max)} but then sat around ${fmtT(sagged.coolant)} for several minutes. That usually means a thermostat that doesn't close fully.`,
      notes, stats,
    };
  }
  if (okAt >= 0 && minutes - mins(pts[okAt]) >= 3) {
    const atSpeed = wins.length ? ' including at speed' : '';
    if (!wins.length) notes.push('For extra certainty, include a few minutes at a steady main-road or motorway speed. That is where a stuck-open thermostat shows most.');
    return {
      verdict: 'ok', level: 'good', title: 'Thermostat looks healthy',
      detail: `Reached ${fmtT(max)} and held there${atSpeed}. A stuck-open thermostat can't keep the engine this warm. If the cabin heat is still slow, check the coolant level and bleed the system for trapped air.`,
      notes, stats,
    };
  }
  if (minutes < T.minMinutes) {
    return {
      verdict: 'warming', level: 'info', title: 'Warming up…',
      detail: `${fmtT(current)} after ${minutes < 1 ? 'under a minute' : r0(minutes) + ' min'}. Keep driving normally, including a few minutes at a steady main-road speed.`,
      notes, stats,
    };
  }
  return {
    verdict: 'inconclusive', level: 'warn', title: 'Not conclusive yet',
    detail: `Reached ${fmtT(max)}. Drive a steady stretch at speed for 5 minutes or more to finish the test.`,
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

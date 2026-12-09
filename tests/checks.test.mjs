import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeThermostat, analyzeTrims, analyzeO2, analyzeCharging } from '../js/checks.js';

const series = (pairs) => pairs.map(([min, coolant, speed = 50]) => ({ t: min * 60000, coolant, speed }));

test('thermostat: overheating wins over everything', () => {
  const r = analyzeThermostat(series([[0, 20], [5, 80], [10, 117]]));
  assert.equal(r.verdict, 'hot');
});

test('thermostat: never warm after 15+ minutes = stuck open', () => {
  const pts = [];
  for (let m = 0; m <= 16; m += 0.25) pts.push([m, Math.min(78, 10 + m * 7), 50]);
  const r = analyzeThermostat(series(pts));
  assert.equal(r.verdict, 'stuck-open');
});

test('thermostat: cools off at motorway speed = stuck open', () => {
  const pts = [];
  for (let m = 0; m <= 8; m += 0.5) pts.push([m, 10 + m * 9, 50]);
  for (let m = 8.5; m <= 13; m += 0.25) pts.push([m, 82 - (m - 8.5) * 2, 115]);
  const r = analyzeThermostat(series(pts));
  assert.equal(r.verdict, 'stuck-open', r.detail);
});

test('thermostat: diesel thresholds are lower', () => {
  const pts = [];
  for (let m = 0; m <= 12; m += 0.25) pts.push([m, Math.min(86, 10 + m * 10), 70]);
  assert.equal(analyzeThermostat(series(pts), { fuel: 'diesel' }).verdict, 'ok');
});

test('thermostat: still warming up at speed is not "stuck open", however cold', () => {
  // Straight onto a main road from cold: below 82 °C for the first minutes at speed.
  const pts = [];
  for (let m = 0; m <= 9; m += 0.25) pts.push([m, 5 + m * 9, m < 1 ? 0 : 90]);
  const r = analyzeThermostat(series(pts));
  assert.notEqual(r.verdict, 'stuck-open', r.detail);
});

test('thermostat: idling does not count as driving time', () => {
  const pts = [];
  for (let m = 0; m <= 18; m += 0.25) pts.push([m, 5 + m * 3, 0]);
  const r = analyzeThermostat(series(pts));
  assert.equal(r.verdict, 'warming', r.detail);
  assert.match(r.title, /Drive off/);
});

test('thermostat: levelling off below normal at speed = stuck open', () => {
  const pts = [];
  for (let m = 0; m <= 6; m += 0.25) pts.push([m, 10 + m * 10, 50]);
  for (let m = 6.25; m <= 12; m += 0.25) pts.push([m, 70 + Math.min(4, (m - 6) * 2), 100]);
  const r = analyzeThermostat(series(pts));
  assert.equal(r.verdict, 'stuck-open', r.detail);
  assert.match(r.detail, /stopped rising/);
});

test('thermostat: holding high-80s at speed = runs cool (warn, not healthy)', () => {
  const pts = [];
  for (let m = 0; m <= 8; m += 0.25) pts.push([m, Math.min(86, 10 + m * 10), 45]);
  for (let m = 8.25; m <= 14; m += 0.25) pts.push([m, 86, 100]);
  const r = analyzeThermostat(series(pts));
  assert.equal(r.verdict, 'runs-cool', r.detail);
  assert.equal(r.level, 'warn');
});

test('thermostat: warm but never at speed = provisional, not the final "healthy"', () => {
  const pts = [];
  for (let m = 0; m <= 14; m += 0.25) pts.push([m, Math.min(100, 10 + m * 10), 45]);
  const r = analyzeThermostat(series(pts));
  assert.equal(r.verdict, 'warm-ok', r.detail);
  assert.match(r.detail, /3 minutes at a steady 60 km\/h/);
});

test('thermostat: warm and held at speed = healthy, even at map-thermostat 90 °C', () => {
  const pts = [];
  for (let m = 0; m <= 9; m += 0.25) pts.push([m, Math.min(104, 10 + m * 11), 45]);
  for (let m = 9.25; m <= 16; m += 0.25) pts.push([m, Math.max(90, 104 - (m - 9) * 4), 140]);
  const r = analyzeThermostat(series(pts));
  assert.equal(r.verdict, 'ok', r.detail);
});

test('thermostat: no speed readings still gives an answer, with a note', () => {
  const pts = [];
  for (let m = 0; m <= 16; m += 0.25) pts.push({ t: m * 60000, coolant: Math.min(78, 10 + m * 7), speed: null });
  const r = analyzeThermostat(pts);
  assert.equal(r.verdict, 'stuck-open', r.detail);
  assert.ok(r.notes.some((n) => /road speed/.test(n)));
});

test('thermostat: speed thresholds use the caller\'s units', () => {
  const pts = [];
  for (let m = 0; m <= 14; m += 0.25) pts.push([m, Math.min(100, 10 + m * 10), 45]);
  const r = analyzeThermostat(series(pts), { fmtS: () => '40 mph' });
  assert.match(r.detail, /40 mph/);
});

test('thermostat: P0128 adds a note', () => {
  const r = analyzeThermostat(series([[0, 10], [1, 20], [2, 30]]), { codes: ['P0128'] });
  assert.ok(r.notes.some((n) => /P0128/.test(n)));
});

const rep = (o, n = 10) => Array.from({ length: n }, () => ({ ...o }));

test('trims: lean at idle, better at 2500 = vacuum leak', () => {
  const r = analyzeTrims({ idle: rep({ stft1: 4, ltft1: 12, stft2: 3, ltft2: 11 }), high: rep({ stft1: 1, ltft1: 3, stft2: 0, ltft2: 3 }) });
  assert.equal(r.verdict, 'leak');
});

test('trims: lean everywhere = fuel delivery / MAF', () => {
  const r = analyzeTrims({ idle: rep({ stft1: 3, ltft1: 10 }), high: rep({ stft1: 4, ltft1: 9 }) });
  assert.equal(r.verdict, 'lean');
});

test('trims: rich', () => {
  assert.equal(analyzeTrims({ idle: rep({ stft1: -5, ltft1: -9 }), high: rep({ stft1: -2, ltft1: -4 }) }).verdict, 'rich');
});

test('trims: normal', () => {
  assert.equal(analyzeTrims({ idle: rep({ stft1: 1, ltft1: 2, stft2: -1, ltft2: 0 }), high: rep({ stft1: 0, ltft1: 1, stft2: 1, ltft2: -1 }) }).verdict, 'ok');
});

test('O2: switching front sensor and steady rear sensor = ok', () => {
  const s = Array.from({ length: 30 }, (_, i) => ({ B1S1: i % 4 < 2 ? 0.1 : 0.8, B1S2: 0.66 + (i % 2) * 0.02 }));
  assert.equal(analyzeO2(s).verdict, 'ok');
});

test('O2: stuck lean front sensor is flagged', () => {
  const s = Array.from({ length: 30 }, () => ({ B1S1: 0.12, B1S2: 0.6 }));
  const r = analyzeO2(s);
  assert.equal(r.verdict, 'issue');
  assert.equal(r.sensors.find((x) => x.pos === 'B1S1').result, 'lean');
});

test('O2: rear sensor copying the front = worn cat', () => {
  const s = Array.from({ length: 30 }, (_, i) => ({ B1S1: i % 4 < 2 ? 0.1 : 0.8, B1S2: i % 4 < 2 ? 0.15 : 0.78 }));
  assert.equal(analyzeO2(s).sensors.find((x) => x.pos === 'B1S2').result, 'mirrors');
});

test('charging', () => {
  assert.equal(analyzeCharging({ off: [12.6], idle: [14.1], load: [13.9] }).level, 'good');
  assert.equal(analyzeCharging({ idle: [12.4] }).level, 'bad');
  assert.equal(analyzeCharging({ off: [12.3], idle: [14.0] }).level, 'warn');
  assert.equal(analyzeCharging({ idle: [14.2], load: [12.8] }).level, 'bad');
});

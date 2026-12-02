import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeThermostat, analyzeTrims, analyzeO2, analyzeCharging } from '../js/checks.js';

const series = (pairs) => pairs.map(([min, coolant, speed = 50]) => ({ t: min * 60000, coolant, speed }));

test('thermostat: overheating wins over everything', () => {
  const r = analyzeThermostat(series([[0, 20], [5, 80], [10, 117]]));
  assert.equal(r.verdict, 'hot');
});

test('thermostat: never warm after 15+ minutes = stuck open', () => {
  const r = analyzeThermostat(series([[0, 10], [5, 55], [10, 72], [16, 78]]));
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
  for (let m = 0; m <= 12; m += 0.5) pts.push([m, Math.min(86, 10 + m * 10)]);
  assert.equal(analyzeThermostat(series(pts), { fuel: 'diesel' }).verdict, 'ok');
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

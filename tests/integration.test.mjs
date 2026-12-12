// End to end through the real ELM327 layer and poller, against the demo car.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Elm327 } from '../js/elm327.js';
import { DemoTransport, CarSim } from '../js/demo.js';
import { Poller } from '../js/poller.js';
import { decodeMonitorStatus } from '../js/obd.js';
import { analyzeThermostat } from '../js/checks.js';

async function connect(scenario) {
  const t = new DemoTransport({ scenario, latency: 0.02 });
  await t.connect();
  const elm = new Elm327(t);
  await elm.initAdapter();
  await elm.connectCar();
  return { t, elm };
}

test('connects, detects ISO 9141 and the supported PIDs', async () => {
  const { elm } = await connect('healthy');
  assert.match(elm.version, /ELM327/);
  assert.equal(elm.protocol, '3');
  assert.equal(elm.isCan, false);
  assert.ok(elm.supported.has(0x05));
  assert.ok(elm.supported.has(0x0c));
  assert.ok(!elm.supported.has(0x42));
  assert.equal(elm.fast, true);
});

test('reads live values and voltage', async () => {
  const { elm } = await connect('healthy');
  const rpm = await elm.readPid(0x0c);
  assert.ok(rpm.value >= 600 && rpm.value <= 1000, `idle rpm ${rpm.value}`);
  const ct = await elm.readPid(0x05);
  assert.ok(ct.value > -10 && ct.value < 40, `cold coolant ${ct.value}`);
  assert.ok((await elm.readVoltage()) > 13);
  const none = await elm.readPid(0x5c);
  assert.equal(none.error, 'NO DATA');
});

test('reads, then clears, fault codes and freeze frame', async () => {
  const { elm } = await connect('leak');
  const codes = await elm.readCodes();
  assert.deepEqual(codes.stored, ['P0171']);
  assert.deepEqual(codes.pending, ['P0174']);
  assert.deepEqual(codes.permanent, []);
  const ff = await elm.readFreezeFrame();
  assert.equal(ff.dtc, 'P0171');
  assert.equal(Math.round(ff.values[0x05]), 92);
  assert.ok(ff.values[0x07] > 14);
  let st = decodeMonitorStatus(await elm.readMonitorStatus());
  assert.equal(st.mil, true);
  await elm.clearCodes();
  const after = await elm.readCodes();
  assert.deepEqual(after.stored, []);
  st = decodeMonitorStatus(await elm.readMonitorStatus());
  assert.equal(st.mil, false);
  assert.ok(st.monitors.filter((m) => m.supported && !m.continuous).every((m) => !m.complete));
  assert.equal(await elm.readFreezeFrame(), null);
});

test('poller delivers values for the wanted PIDs', async () => {
  const { elm } = await connect('healthy');
  const seen = new Set();
  const p = new Poller(elm, { onValue: (k) => seen.add(k) });
  p.setWanted([0x0c, 0x0d, 0x05, 'RV', 0x5c]);
  assert.ok(!p.wanted.includes(0x5c), 'unsupported PID skipped');
  p.start();
  await new Promise((r) => setTimeout(r, 400));
  p.stop();
  for (const k of [0x0c, 0x0d, 0x05, 'RV']) assert.ok(seen.has(k), `got ${k}`);
});

function thermoRun(scenario, minutes, { ambient, thermostat, profile, mode } = {}) {
  const sim = new CarSim({ scenario, ambient, thermostat });
  if (profile) sim.targetSpeed = profile;
  if (mode) sim.setMode(mode);
  const samples = [];
  for (let s = 0; s <= minutes * 60; s += 3) {
    sim.advanceTo(s);
    samples.push({ t: s * 1000, coolant: sim.coolant, speed: sim.speed });
  }
  return samples;
}

test('thermostat check: healthy car passes', () => {
  const r = analyzeThermostat(thermoRun('healthy', 20));
  assert.equal(r.verdict, 'ok', r.detail);
});

test('thermostat check: stuck-open thermostat is caught', () => {
  const r = analyzeThermostat(thermoRun('thermostat', 20));
  assert.equal(r.verdict, 'stuck-open', r.detail);
});

test('thermostat check: early in the drive it says warming up', () => {
  const r = analyzeThermostat(thermoRun('healthy', 3));
  assert.equal(r.verdict, 'warming', r.detail);
});

const mainRoad = (t) => (t < 60 ? 0 : 90);
const without = (samples, from, to) => samples.filter((s) => s.t <= from * 60000 || s.t >= to * 60000);

test('thermostat check: engine cooling down while the app was in the background is not "stuck open"', () => {
  // Warm at speed, app hidden 12-50 min, parked with the engine off 14-48 min.
  const sim = new CarSim({ scenario: 'healthy', ambient: 4 });
  sim.targetSpeed = mainRoad;
  const all = [];
  for (let s = 0; s <= 60 * 60; s += 3) {
    if (s === 14 * 60) sim.setMode('off');
    if (s === 48 * 60) sim.setMode('drive');
    sim.advanceTo(s);
    all.push({ t: s * 1000, coolant: sim.coolant, speed: sim.speed });
  }
  for (const minute of [51, 53, 60]) {
    const r = analyzeThermostat(without(all, 12, 50).filter((s) => s.t <= minute * 60000));
    assert.equal(r.level, 'good', `at ${minute} min: ${r.verdict}: ${r.detail}`);
    assert.ok(r.notes.some((n) => /No readings for about 38 min/.test(n)), r.notes.join(' '));
  }
});

test('thermostat check: stuck-open car is still caught after a spell in the background', () => {
  const r = analyzeThermostat(without(thermoRun('thermostat', 20, { profile: mainRoad }), 4, 14));
  assert.equal(r.verdict, 'stuck-open', r.detail);
});

test('thermostat check: time in the background does not count as driving', () => {
  const r = analyzeThermostat(without(thermoRun('thermostat', 20, { profile: mainRoad }), 3, 19.8));
  assert.equal(r.verdict, 'warming', r.detail);
});

test('thermostat check: healthy car driven straight onto a main road in frost passes', () => {
  const r = analyzeThermostat(thermoRun('healthy', 15, { ambient: -2, profile: mainRoad }));
  assert.equal(r.verdict, 'ok', r.detail);
});

test('thermostat check: healthy car left idling is told to drive, not failed', () => {
  const r = analyzeThermostat(thermoRun('healthy', 16, { ambient: -2, mode: 'idle' }));
  assert.equal(r.verdict, 'warming', r.detail);
});

test('thermostat check: stuck-open car on a main road is caught', () => {
  const r = analyzeThermostat(thermoRun('thermostat', 15, { profile: mainRoad }));
  assert.equal(r.verdict, 'stuck-open', r.detail);
});

test('thermostat check: weak thermostat that reaches high-80s is flagged, not passed', () => {
  const r = analyzeThermostat(thermoRun('healthy', 20, { thermostat: 'weak' }));
  assert.ok(['runs-cool', 'partly-open', 'stuck-open'].includes(r.verdict), `${r.verdict}: ${r.detail}`);
});

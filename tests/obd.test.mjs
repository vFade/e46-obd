import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PIDS, parseSupported, decodeDtc, parseDtcs, decodeMonitorStatus, readinessVerdict, parseVin, convert, formatValue } from '../js/obd.js';
import { splitResponse, parseMessages } from '../js/elm327.js';
import { describeDtc } from '../js/dtc-db.js';

const close = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('PID formulas match SAE J1979', () => {
  assert.equal(PIDS[0x0c].decode([0x1a, 0xf8]), 1726); // (26*256+248)/4
  assert.equal(PIDS[0x05].decode([0x7b]), 83);
  assert.equal(PIDS[0x0d].decode([0x50]), 80);
  close(PIDS[0x06].decode([0x80]), 0);
  close(PIDS[0x07].decode([0x94]), 15.625);
  close(PIDS[0x04].decode([0xff]), 100);
  close(PIDS[0x0e].decode([0x8c]), 6);
  close(PIDS[0x10].decode([0x01, 0x5e]), 3.5);
  close(PIDS[0x14].decode([0x5a, 0xff]), 0.45);
});

test('supported PID bitmask', () => {
  // BE 1F A8 13 -> 01 03 04 05 06 07 0C 0D 0E 0F 10 11 13 15 1C 1F 20
  const s = parseSupported([0xbe, 0x1f, 0xa8, 0x13], 0);
  assert.deepEqual(s, [0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x13, 0x15, 0x1c, 0x1f, 0x20]);
});

test('DTC decoding', () => {
  assert.equal(decodeDtc(0x01, 0x71), 'P0171');
  assert.equal(decodeDtc(0x01, 0x28), 'P0128');
  assert.equal(decodeDtc(0x10, 0x83), 'P1083');
  assert.equal(decodeDtc(0x41, 0x23), 'C0123');
  assert.equal(decodeDtc(0xc1, 0x00), 'U0100');
});

test('mode 03 on K-line: 3 codes per line, zero padding, no count byte', () => {
  const msgs = parseMessages(splitResponse('43 01 71 01 74 00 00\r43 01 28 00 00 00 00\r\r>', '03').lines);
  assert.deepEqual(parseDtcs(msgs, 3, false), ['P0171', 'P0174', 'P0128']);
});

test('mode 03 on CAN: count byte and multi-frame', () => {
  const raw = '00A\r0: 43 04 01 71 01\r1: 74 03 00 01 28 00\r\r>';
  const msgs = parseMessages(splitResponse(raw, '03').lines);
  assert.deepEqual(parseDtcs(msgs, 3, true), ['P0171', 'P0174', 'P0300', 'P0128']);
});

test('no codes', () => {
  const msgs = parseMessages(splitResponse('43 00 00 00 00 00 00\r>', '03').lines);
  assert.deepEqual(parseDtcs(msgs, 3, false), []);
});

test('adapter chatter and errors are recognised', () => {
  let r = splitResponse('0100\rSEARCHING...\rBUS INIT: ...OK\r41 00 BE 3E B8 11\r\r>', '0100');
  assert.equal(r.error, null);
  assert.deepEqual(parseMessages(r.lines), [[0x41, 0x00, 0xbe, 0x3e, 0xb8, 0x11]]);
  r = splitResponse('BUS INIT: ...ERROR\r\r>', '0100');
  assert.equal(r.error, 'BUS INIT ERROR');
  r = splitResponse('UNABLE TO CONNECT\r>', '0100');
  assert.equal(r.error, 'UNABLE TO CONNECT');
  r = splitResponse('NO DATA\r>', '0142');
  assert.equal(r.error, 'NO DATA');
  r = splitResponse('?\r>', 'ATXX');
  assert.equal(r.error, '?');
});

test('readiness decoding', () => {
  // MIL on, 2 codes; spark; cat + evap + O2 + O2 heater supported; cat incomplete
  const s = decodeMonitorStatus([0x82, 0x07, 0x65, 0x01]);
  assert.equal(s.mil, true);
  assert.equal(s.count, 2);
  assert.equal(s.diesel, false);
  const cat = s.monitors.find((m) => m.name === 'Catalyst');
  assert.equal(cat.supported, true);
  assert.equal(cat.complete, false);
  assert.equal(s.monitors.find((m) => m.name === 'EGR system').supported, false);
  assert.equal(readinessVerdict(s).level, 'bad');
  const ok = decodeMonitorStatus([0x00, 0x07, 0x65, 0x00]);
  assert.equal(readinessVerdict(ok).level, 'good');
  const one = decodeMonitorStatus([0x00, 0x07, 0x65, 0x20]);
  assert.equal(readinessVerdict(one).level, 'warn');
});

test('VIN over K-line (5 lines of 4 bytes)', () => {
  const vin = 'WBAEV53403KM12345';
  const bytes = [0, 0, 0, ...[...vin].map((c) => c.charCodeAt(0))];
  const msgs = [];
  for (let i = 0; i < 5; i++) msgs.push([0x49, 0x02, i + 1, ...bytes.slice(i * 4, i * 4 + 4)]);
  assert.equal(parseVin(msgs), vin);
});

test('unit conversion', () => {
  close(convert(PIDS[0x05], 100, { temp: 'F' }), 212);
  close(convert(PIDS[0x0d], 100, { speed: 'mph' }), 62.14);
  assert.equal(formatValue(PIDS[0x03], 2, {}), 'Closed loop');
  assert.equal(formatValue(PIDS[0x05], null, {}), '—');
});

test('code descriptions', () => {
  assert.match(describeDtc('P0128').text, /thermostat/i);
  assert.ok(describeDtc('P0128').tips.length > 0);
  assert.ok(describeDtc('P0171').tips.some((t) => /CCV/.test(t)));
  assert.equal(describeDtc('P1083').bmw, true);
  assert.match(describeDtc('P0399').text, /Ignition/);
});

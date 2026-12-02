// Fault code meanings. Generic codes follow the standard SAE J2012 wording
// (lightly shortened). BMW-specific codes (P1xxx) are not guessed: the app
// labels them and offers a web search instead.

const D = {
  P0010: 'Intake camshaft (VANOS) actuator circuit, bank 1',
  P0011: 'Intake camshaft timing over-advanced or system performance, bank 1',
  P0012: 'Intake camshaft timing over-retarded, bank 1',
  P0013: 'Exhaust camshaft (VANOS) actuator circuit, bank 1',
  P0014: 'Exhaust camshaft timing over-advanced or system performance, bank 1',
  P0015: 'Exhaust camshaft timing over-retarded, bank 1',
  P0016: 'Crankshaft / camshaft position correlation, bank 1 sensor A',
  P0017: 'Crankshaft / camshaft position correlation, bank 1 sensor B',
  P0018: 'Crankshaft / camshaft position correlation, bank 2 sensor A',
  P0019: 'Crankshaft / camshaft position correlation, bank 2 sensor B',
  P0020: 'Intake camshaft actuator circuit, bank 2',
  P0021: 'Intake camshaft timing over-advanced or system performance, bank 2',
  P0022: 'Intake camshaft timing over-retarded, bank 2',
  P0030: 'O2 sensor heater control circuit, bank 1 sensor 1',
  P0031: 'O2 sensor heater circuit low, bank 1 sensor 1',
  P0032: 'O2 sensor heater circuit high, bank 1 sensor 1',
  P0036: 'O2 sensor heater control circuit, bank 1 sensor 2',
  P0037: 'O2 sensor heater circuit low, bank 1 sensor 2',
  P0038: 'O2 sensor heater circuit high, bank 1 sensor 2',
  P0050: 'O2 sensor heater control circuit, bank 2 sensor 1',
  P0051: 'O2 sensor heater circuit low, bank 2 sensor 1',
  P0052: 'O2 sensor heater circuit high, bank 2 sensor 1',
  P0056: 'O2 sensor heater control circuit, bank 2 sensor 2',
  P0057: 'O2 sensor heater circuit low, bank 2 sensor 2',
  P0058: 'O2 sensor heater circuit high, bank 2 sensor 2',
  P0100: 'Mass air flow (MAF) circuit',
  P0101: 'Mass air flow (MAF) circuit range / performance',
  P0102: 'Mass air flow (MAF) circuit low input',
  P0103: 'Mass air flow (MAF) circuit high input',
  P0104: 'Mass air flow (MAF) circuit intermittent',
  P0105: 'Manifold pressure / barometric pressure circuit',
  P0106: 'Manifold pressure sensor range / performance',
  P0107: 'Manifold pressure sensor circuit low input',
  P0108: 'Manifold pressure sensor circuit high input',
  P0110: 'Intake air temperature sensor circuit',
  P0111: 'Intake air temperature sensor range / performance',
  P0112: 'Intake air temperature sensor circuit low input',
  P0113: 'Intake air temperature sensor circuit high input',
  P0115: 'Engine coolant temperature sensor circuit',
  P0116: 'Engine coolant temperature sensor range / performance',
  P0117: 'Engine coolant temperature sensor circuit low input',
  P0118: 'Engine coolant temperature sensor circuit high input',
  P0120: 'Throttle position sensor A circuit',
  P0121: 'Throttle position sensor A range / performance',
  P0122: 'Throttle position sensor A circuit low input',
  P0123: 'Throttle position sensor A circuit high input',
  P0125: 'Coolant temperature too low for closed-loop fuel control',
  P0128: 'Coolant thermostat: coolant temperature below thermostat regulating temperature',
  P0130: 'O2 sensor circuit, bank 1 sensor 1',
  P0131: 'O2 sensor circuit low voltage, bank 1 sensor 1',
  P0132: 'O2 sensor circuit high voltage, bank 1 sensor 1',
  P0133: 'O2 sensor circuit slow response, bank 1 sensor 1',
  P0134: 'O2 sensor circuit no activity detected, bank 1 sensor 1',
  P0135: 'O2 sensor heater circuit, bank 1 sensor 1',
  P0136: 'O2 sensor circuit, bank 1 sensor 2',
  P0137: 'O2 sensor circuit low voltage, bank 1 sensor 2',
  P0138: 'O2 sensor circuit high voltage, bank 1 sensor 2',
  P0139: 'O2 sensor circuit slow response, bank 1 sensor 2',
  P0140: 'O2 sensor circuit no activity detected, bank 1 sensor 2',
  P0141: 'O2 sensor heater circuit, bank 1 sensor 2',
  P0150: 'O2 sensor circuit, bank 2 sensor 1',
  P0151: 'O2 sensor circuit low voltage, bank 2 sensor 1',
  P0152: 'O2 sensor circuit high voltage, bank 2 sensor 1',
  P0153: 'O2 sensor circuit slow response, bank 2 sensor 1',
  P0154: 'O2 sensor circuit no activity detected, bank 2 sensor 1',
  P0155: 'O2 sensor heater circuit, bank 2 sensor 1',
  P0156: 'O2 sensor circuit, bank 2 sensor 2',
  P0157: 'O2 sensor circuit low voltage, bank 2 sensor 2',
  P0158: 'O2 sensor circuit high voltage, bank 2 sensor 2',
  P0159: 'O2 sensor circuit slow response, bank 2 sensor 2',
  P0160: 'O2 sensor circuit no activity detected, bank 2 sensor 2',
  P0161: 'O2 sensor heater circuit, bank 2 sensor 2',
  P0170: 'Fuel trim, bank 1',
  P0171: 'System too lean, bank 1',
  P0172: 'System too rich, bank 1',
  P0173: 'Fuel trim, bank 2',
  P0174: 'System too lean, bank 2',
  P0175: 'System too rich, bank 2',
  P0190: 'Fuel rail pressure sensor circuit',
  P0191: 'Fuel rail pressure sensor range / performance',
  P0192: 'Fuel rail pressure sensor circuit low input',
  P0193: 'Fuel rail pressure sensor circuit high input',
  P0200: 'Injector circuit',
  P0201: 'Injector circuit, cylinder 1',
  P0202: 'Injector circuit, cylinder 2',
  P0203: 'Injector circuit, cylinder 3',
  P0204: 'Injector circuit, cylinder 4',
  P0205: 'Injector circuit, cylinder 5',
  P0206: 'Injector circuit, cylinder 6',
  P0220: 'Throttle / pedal position sensor B circuit',
  P0221: 'Throttle / pedal position sensor B range / performance',
  P0222: 'Throttle / pedal position sensor B circuit low input',
  P0223: 'Throttle / pedal position sensor B circuit high input',
  P0230: 'Fuel pump primary circuit',
  P0261: 'Cylinder 1 injector circuit low',
  P0262: 'Cylinder 1 injector circuit high',
  P0264: 'Cylinder 2 injector circuit low',
  P0265: 'Cylinder 2 injector circuit high',
  P0267: 'Cylinder 3 injector circuit low',
  P0268: 'Cylinder 3 injector circuit high',
  P0270: 'Cylinder 4 injector circuit low',
  P0271: 'Cylinder 4 injector circuit high',
  P0273: 'Cylinder 5 injector circuit low',
  P0274: 'Cylinder 5 injector circuit high',
  P0276: 'Cylinder 6 injector circuit low',
  P0277: 'Cylinder 6 injector circuit high',
  P0300: 'Random / multiple cylinder misfire detected',
  P0301: 'Cylinder 1 misfire detected',
  P0302: 'Cylinder 2 misfire detected',
  P0303: 'Cylinder 3 misfire detected',
  P0304: 'Cylinder 4 misfire detected',
  P0305: 'Cylinder 5 misfire detected',
  P0306: 'Cylinder 6 misfire detected',
  P0313: 'Misfire detected with low fuel',
  P0325: 'Knock sensor 1 circuit, bank 1',
  P0326: 'Knock sensor 1 range / performance, bank 1',
  P0327: 'Knock sensor 1 circuit low, bank 1',
  P0328: 'Knock sensor 1 circuit high, bank 1',
  P0330: 'Knock sensor 2 circuit, bank 2',
  P0335: 'Crankshaft position sensor A circuit',
  P0336: 'Crankshaft position sensor A range / performance',
  P0337: 'Crankshaft position sensor A circuit low',
  P0338: 'Crankshaft position sensor A circuit high',
  P0339: 'Crankshaft position sensor A circuit intermittent',
  P0340: 'Camshaft position sensor A circuit, bank 1',
  P0341: 'Camshaft position sensor A range / performance, bank 1',
  P0342: 'Camshaft position sensor A circuit low, bank 1',
  P0343: 'Camshaft position sensor A circuit high, bank 1',
  P0344: 'Camshaft position sensor A circuit intermittent, bank 1',
  P0345: 'Camshaft position sensor A circuit, bank 2',
  P0351: 'Ignition coil A primary / secondary circuit',
  P0352: 'Ignition coil B primary / secondary circuit',
  P0353: 'Ignition coil C primary / secondary circuit',
  P0354: 'Ignition coil D primary / secondary circuit',
  P0355: 'Ignition coil E primary / secondary circuit',
  P0356: 'Ignition coil F primary / secondary circuit',
  P0365: 'Camshaft position sensor B circuit, bank 1',
  P0366: 'Camshaft position sensor B range / performance, bank 1',
  P0367: 'Camshaft position sensor B circuit low, bank 1',
  P0368: 'Camshaft position sensor B circuit high, bank 1',
  P0400: 'Exhaust gas recirculation (EGR) flow',
  P0401: 'EGR flow insufficient',
  P0402: 'EGR flow excessive',
  P0410: 'Secondary air injection system',
  P0411: 'Secondary air injection system incorrect flow',
  P0412: 'Secondary air injection switching valve A circuit',
  P0418: 'Secondary air injection pump relay A circuit',
  P0420: 'Catalyst system efficiency below threshold, bank 1',
  P0430: 'Catalyst system efficiency below threshold, bank 2',
  P0440: 'Evaporative emission system',
  P0441: 'Evaporative emission system incorrect purge flow',
  P0442: 'Evaporative emission system small leak detected',
  P0443: 'Evaporative emission purge control valve circuit',
  P0446: 'Evaporative emission vent control circuit',
  P0455: 'Evaporative emission system large leak detected',
  P0456: 'Evaporative emission system very small leak detected',
  P0460: 'Fuel level sensor A circuit',
  P0461: 'Fuel level sensor A range / performance',
  P0462: 'Fuel level sensor A circuit low',
  P0463: 'Fuel level sensor A circuit high',
  P0480: 'Cooling fan 1 control circuit',
  P0491: 'Secondary air injection insufficient flow, bank 1',
  P0492: 'Secondary air injection insufficient flow, bank 2',
  P0500: 'Vehicle speed sensor A',
  P0501: 'Vehicle speed sensor A range / performance',
  P0502: 'Vehicle speed sensor A circuit low input',
  P0503: 'Vehicle speed sensor A intermittent / erratic / high',
  P0505: 'Idle air control system',
  P0506: 'Idle control system rpm lower than expected',
  P0507: 'Idle control system rpm higher than expected',
  P0560: 'System voltage',
  P0561: 'System voltage unstable',
  P0562: 'System voltage low',
  P0563: 'System voltage high',
  P0571: 'Brake switch A circuit',
  P0597: 'Thermostat heater control circuit open',
  P0598: 'Thermostat heater control circuit low',
  P0599: 'Thermostat heater control circuit high',
  P0600: 'Serial communication link',
  P0601: 'Engine computer memory checksum error',
  P0602: 'Engine computer programming error',
  P0603: 'Engine computer keep-alive memory error',
  P0604: 'Engine computer RAM error',
  P0605: 'Engine computer ROM error',
  P0606: 'Engine computer processor fault',
  P0700: 'Transmission control system: gearbox module requested the check-engine light',
  P0705: 'Transmission range sensor circuit',
  P0715: 'Transmission input / turbine speed sensor circuit',
  P0720: 'Transmission output speed sensor circuit',
  P0730: 'Incorrect gear ratio',
  P0740: 'Torque converter clutch circuit',
};

const RANGES = [
  [/^P00/, 'Fuel / air metering and emission controls (cam timing, O2 heaters)'],
  [/^P01/, 'Fuel and air metering (sensors)'],
  [/^P02/, 'Fuel and air metering (injector circuits)'],
  [/^P03/, 'Ignition system or misfire'],
  [/^P04/, 'Emission controls (EGR, secondary air, catalyst, evaporative)'],
  [/^P05/, 'Vehicle speed, idle control or electrical inputs'],
  [/^P06/, 'Engine computer or its outputs'],
  [/^P0[789]/, 'Transmission'],
  [/^P2/, 'Generic powertrain code (newer SAE range)'],
  [/^P3/, 'Powertrain code (manufacturer or generic)'],
];

const LEAN = [
  'Vacuum leaks are the classic E46 cause: the crankcase vent (CCV) valve and hoses, the rubber intake boot between the MAF and throttle, the DISA valve (6-cylinder), the oil filler cap and dipstick tube seals, and the brake booster hose.',
  'A dirty or failing MAF sensor under-reads airflow.',
  'Weak fuel delivery: clogged fuel filter or a tired fuel pump.',
  'Run the vacuum-leak check in the Checks tab. Lean at idle that improves at 2,500 rpm points to a leak.',
];
const RICH = ['A leaking injector or high fuel pressure.', 'The purge valve stuck open, pulling in fuel vapour all the time.', 'A MAF or front O2 sensor reading wrong.'];
const THERMOSTAT = [
  'Thermostat stuck open, which is very common on E46s. 2003 petrol engines use an electrically heated (map-controlled) thermostat.',
  'Less often, a coolant temperature sensor that reads low.',
  'Run the thermostat check in the Checks tab to confirm it with a warm-up curve.',
];
const MISFIRE = [
  'Ignition coils are the usual E46 cause. Swap the misfiring cylinder\'s coil with a neighbour and see if the misfire follows it.',
  'Worn spark plugs.',
  'An injector fault, or a vacuum leak if lean codes are also stored.',
  'On a 6-cylinder, cylinders 1–3 are bank 1 and 4–6 are bank 2.',
];
const O2 = [
  'The oxygen sensor or its heater. Check the connector and wiring near the exhaust before replacing the sensor.',
  'Sensor 1 is before the catalytic converter, sensor 2 after it. Bank 1 is cylinders 1–3 on a 6-cylinder.',
];
const CAM_TIMING = ['VANOS (variable cam timing): worn VANOS seals, a sticking solenoid, or low or old oil. Check the oil level first.'];
const CAM_SENSOR = ['Camshaft position sensors are a known E46 failure. Also check the sensor connector for oil getting in.'];
const EVAP = [
  'Check the fuel cap seal first: tighten it, or replace it if the rubber is cracked.',
  'US-market E46s have a leak detection pump (LDP) near the fuel tank. It and its hoses are common EVAP leak sources.',
];
const SECONDARY_AIR = ['The secondary air pump, its check valve or the hoses. Check valves often clog with carbon.'];
const MAF = ['An air leak in the intake boot after the MAF (a cracked boot makes the MAF read wrong).', 'A dirty or failing MAF sensor.'];
const IDLE = ['The idle control valve (6-cylinder) dirty or failing. Cleaning it often helps.', 'Vacuum leaks also raise or unsettle the idle.'];
const CAT = [
  'The catalytic converter may be tired. First rule out exhaust leaks before the cat and a faulty rear O2 sensor.',
  'The O2 sensor check in the Checks tab shows whether the rear sensor copies the front one, a sign of a worn cat.',
];
const VOLT = ['The battery, alternator or charging wiring. Run the charging check in the Checks tab.'];

const TIPS = {};
const tip = (codes, list) => codes.forEach((c) => (TIPS[c] = list));
tip(['P0170', 'P0171', 'P0173', 'P0174'], LEAN);
tip(['P0172', 'P0175'], RICH);
tip(['P0125', 'P0128'], THERMOSTAT);
tip(['P0597', 'P0598', 'P0599'], ['The heating element in the map-controlled thermostat, or its wiring and connector. The thermostat is usually replaced as one unit.']);
tip(['P0300', 'P0301', 'P0302', 'P0303', 'P0304', 'P0305', 'P0306'], MISFIRE);
tip(['P0010', 'P0011', 'P0012', 'P0013', 'P0014', 'P0015', 'P0020', 'P0021', 'P0022'], CAM_TIMING);
tip(['P0340', 'P0341', 'P0342', 'P0343', 'P0344', 'P0345', 'P0365', 'P0366', 'P0367', 'P0368'], CAM_SENSOR);
tip(['P0335', 'P0336', 'P0337', 'P0338', 'P0339'], ['The crankshaft position sensor. A failing one can cause stalling or a no-start, often when hot.']);
tip(['P0420', 'P0430'], CAT);
tip(['P0440', 'P0441', 'P0442', 'P0446', 'P0455', 'P0456'], EVAP);
tip(['P0410', 'P0411', 'P0412', 'P0418', 'P0491', 'P0492'], SECONDARY_AIR);
tip(['P0100', 'P0101', 'P0102', 'P0103', 'P0104'], MAF);
tip(['P0505', 'P0506', 'P0507'], IDLE);
tip(['P0115', 'P0116', 'P0117', 'P0118'], ['The coolant temperature sensor or its wiring.']);
tip(['P0560', 'P0561', 'P0562', 'P0563'], VOLT);
tip(['P0700'], ['The automatic gearbox module has its own fault stored. This adapter can\'t read the gearbox module, but a BMW-capable tool (for example INPA or ISTA with a K+DCAN cable) can.']);
tip(['P0351', 'P0352', 'P0353', 'P0354', 'P0355', 'P0356'], ['The ignition coil or its connector. Coils A to F are cylinders 1 to 6.']);
tip(['P0201', 'P0202', 'P0203', 'P0204', 'P0205', 'P0206'], ['The injector or its connector and wiring.']);
for (let c = 0x130; c <= 0x161; c++) {
  const code = 'P0' + c.toString(16).toUpperCase();
  if (D[code]) TIPS[code] = O2;
}
['P0030', 'P0031', 'P0032', 'P0036', 'P0037', 'P0038', 'P0050', 'P0051', 'P0052', 'P0056', 'P0057', 'P0058'].forEach((c) => (TIPS[c] = O2));

export function describeDtc(code) {
  const type = { P: 'Engine / powertrain', C: 'Chassis', B: 'Body', U: 'Network' }[code[0]] || 'Code';
  if (D[code]) return { code, text: D[code], tips: TIPS[code] || [], known: true, type };
  if (/^P1/.test(code)) {
    return { code, text: 'BMW-specific engine code', tips: ['BMW defines this code itself, so its exact meaning needs a BMW source. Use the search button for E46-specific results.'], known: false, bmw: true, type };
  }
  const range = RANGES.find(([re]) => re.test(code));
  return { code, text: range ? range[1] : `${type} code`, tips: [], known: false, type };
}

export const searchUrl = (code) => `https://www.google.com/search?q=${encodeURIComponent(`BMW E46 ${code}`)}`;

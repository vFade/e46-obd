// Settings (localStorage) and saved sessions (IndexedDB). Everything stays on
// the phone; nothing is uploaded anywhere.

import { defFor, convert, unitLabel } from './obd.js';

const KEY = 'e46obd.settings.v1';
const lang = (typeof navigator !== 'undefined' && navigator.language) || '';
const usLocale = /^en-US/i.test(lang);
const mphLocale = /^en-(US|GB)/i.test(lang); // the UK uses °C but mph

export const DEFAULTS = {
  temp: usLocale ? 'F' : 'C',
  speed: mphLocale ? 'mph' : 'kmh',
  engine: 'petrol6',
  tiles: [0x0f, 0x10, 0x11, 0x04, 0x0e, 0x03],
  wakeLock: true,
  protocol: 'ATSPA3',
  customService: '',
  demoSpeed: 1,
};

export const ENGINES = {
  petrol6: { label: '320i / 325i / 330i', fuel: 'petrol', cyl: 6 },
  petrol4: { label: '316i / 318i', fuel: 'petrol', cyl: 4 },
  m3: { label: 'M3', fuel: 'petrol', cyl: 6 },
  diesel: { label: 'Diesel (318d–330d)', fuel: 'diesel', cyl: 4 },
};

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: settings last for this visit only */
  }
}

// ---- sessions ----
let dbp = null;
const memory = new Map();

function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open('e46obd', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('sessions', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}

const tx = async (mode, fn) => {
  const d = await db();
  if (!d) return fn(null);
  return new Promise((resolve, reject) => {
    const t = d.transaction('sessions', mode);
    const store = t.objectStore('sessions');
    const req = fn(store);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
};

export async function saveSession(session) {
  memory.set(session.id, session);
  await tx('readwrite', (s) => s?.put(session)).catch(() => {});
}

export async function listSessions() {
  const all = await tx('readonly', (s) => s?.getAll()).catch(() => null);
  const list = all || [...memory.values()];
  return list.sort((a, b) => b.start - a.start);
}

export async function deleteSession(id) {
  memory.delete(id);
  await tx('readwrite', (s) => s?.delete(id)).catch(() => {});
}

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// samples: [[t, key, value]] -> CSV with one column per value, filled forward.
export function sessionCsv(session, units) {
  const keys = [...new Set(session.samples.map((s) => s[1]))];
  const head = ['time_s', 'clock'].concat(
    keys.map((k) => {
      const d = defFor(k);
      const u = d ? unitLabel(d, units) : '';
      return `"${(d?.name || k).replace(/"/g, '')}${u ? ' (' + u + ')' : ''}"`;
    }),
  );
  const rows = [head.join(',')];
  const cur = {};
  const t0 = session.samples[0]?.[0] ?? session.start;
  let lastT = null;
  const flush = (t) => {
    const time = new Date(t);
    const clock = time.toTimeString().slice(0, 8);
    rows.push([((t - t0) / 1000).toFixed(1), clock].concat(keys.map((k) => (cur[k] === undefined ? '' : cur[k]))).join(','));
  };
  for (const [t, k, v] of session.samples) {
    if (lastT !== null && t - lastT >= 250) flush(lastT);
    const d = defFor(k);
    const c = d ? convert(d, v, units) : v;
    cur[k] = typeof c === 'number' ? +c.toFixed(Math.max(d?.dec ?? 2, 1)) : c;
    lastT = t;
  }
  if (lastT !== null) flush(lastT);
  return rows.join('\n');
}

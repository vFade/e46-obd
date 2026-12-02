// Small SVG builders: round gauges, sparklines and time charts.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 240° arc gauge. Static markup; update() moves the value arc.
const START = 150;
const SWEEP = 240;
const polar = (cx, cy, r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
function arcPath(cx, cy, r, from, to) {
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

// zones: [{from, to, cls}] in display units
export function gaugeSvg({ min, max, zones = [] }) {
  const cx = 60, cy = 60, r = 48;
  const pos = (v) => START + (clamp((v - min) / (max - min), 0, 1)) * SWEEP;
  const z = zones.map((zn) => `<path class="g-zone ${zn.cls}" d="${arcPath(cx, cy, r + 7, pos(zn.from), pos(zn.to))}"/>`).join('');
  return `<svg class="gauge-svg" viewBox="0 0 120 104" aria-hidden="true">
    ${z}
    <path class="g-track" d="${arcPath(cx, cy, r, START, START + SWEEP)}"/>
    <path class="g-value" pathLength="100" stroke-dasharray="0 1000" style="opacity:0" d="${arcPath(cx, cy, r, START, START + SWEEP)}"/>
  </svg>`;
}

export function updateGauge(el, value, min, max) {
  const p = el.querySelector('.g-value');
  if (!p) return;
  const f = typeof value === 'number' ? clamp((value - min) / (max - min), 0, 1) : 0;
  // a long gap stops the dash pattern repeating (which drew a dot at the far end)
  p.setAttribute('stroke-dasharray', `${(f * 100).toFixed(2)} 1000`);
  p.style.opacity = f > 0.004 ? '1' : '0';
}

// points: [[t, v]]
export function sparkline(points, { w = 120, h = 32, min, max } = {}) {
  if (!points || points.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;
  const t0 = points[0][0], t1 = points.at(-1)[0];
  const vs = points.map((p) => p[1]);
  let lo = min ?? Math.min(...vs), hi = max ?? Math.max(...vs);
  if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
  const d = points
    .map(([t, v], i) => `${i ? 'L' : 'M'}${(((t - t0) / Math.max(1, t1 - t0)) * w).toFixed(1)} ${(h - 2 - ((v - lo) / (hi - lo)) * (h - 4)).toFixed(1)}`)
    .join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${d}"/></svg>`;
}

// Time chart. series: [{points:[[t,v]], cls, label}], bands: [{from,to,cls,label}], lines: [{v, cls, label}]
export function timeChart({ series, yMin, yMax, bands = [], lines = [], w = 340, h = 180, xLabel = 'min', yUnit = '', t0: t0In, minSpan = 60000 }) {
  const padL = 34, padR = 8, padT = 10, padB = 22;
  const all = series.flatMap((s) => s.points);
  const t0 = t0In ?? (all.length ? Math.min(...all.map((p) => p[0])) : 0);
  const tMax = all.length ? Math.max(...all.map((p) => p[0])) : t0;
  const span = Math.max(minSpan, tMax - t0);
  const X = (t) => padL + ((t - t0) / span) * (w - padL - padR);
  const Y = (v) => padT + (1 - (clamp(v, yMin, yMax) - yMin) / (yMax - yMin)) * (h - padT - padB);
  const parts = [];
  for (const b of bands) {
    parts.push(`<rect class="c-band ${b.cls || ''}" x="${padL}" y="${Y(b.to).toFixed(1)}" width="${w - padL - padR}" height="${(Y(b.from) - Y(b.to)).toFixed(1)}"/>`);
    if (b.label) parts.push(`<text class="c-band-label" x="${w - padR - 4}" y="${(Y(b.to) + 11).toFixed(1)}" text-anchor="end">${esc(b.label)}</text>`);
  }
  // y ticks
  const step = niceStep((yMax - yMin) / 4);
  for (let v = Math.ceil(yMin / step) * step; v <= yMax + 1e-9; v += step) {
    parts.push(`<line class="c-grid" x1="${padL}" x2="${w - padR}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`);
    parts.push(`<text class="c-tick" x="${padL - 5}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${+v.toFixed(2)}${esc(yUnit)}</text>`);
  }
  // x ticks in minutes (or seconds for short spans); the last tick carries the unit
  const spanMin = span / 60000;
  const useSec = spanMin < 2;
  const xStep = useSec ? niceStep(span / 1000 / 4) : niceStep(spanMin / 4);
  const ticks = [];
  for (let k = 0; t0 + k * (useSec ? 1000 : 60000) <= t0 + span + 1; k += xStep) ticks.push(k);
  ticks.forEach((k, i) => {
    const t = t0 + k * (useSec ? 1000 : 60000);
    const last = i === ticks.length - 1;
    const label = `${+k.toFixed(1)}${last ? (useSec ? ' s' : ' ' + xLabel) : ''}`;
    parts.push(`<text class="c-tick" x="${X(t).toFixed(1)}" y="${h - 6}" text-anchor="${last && X(t) > w - padR - 30 ? 'end' : 'middle'}">${esc(label)}</text>`);
  });
  for (const l of lines) {
    parts.push(`<line class="c-ref ${l.cls || ''}" x1="${padL}" x2="${w - padR}" y1="${Y(l.v).toFixed(1)}" y2="${Y(l.v).toFixed(1)}"/>`);
    if (l.label) parts.push(`<text class="c-band-label" x="${padL + 4}" y="${(Y(l.v) - 4).toFixed(1)}">${esc(l.label)}</text>`);
  }
  for (const s of series) {
    if (s.points.length < 2) continue;
    const d = s.points.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
    parts.push(`<path class="c-line ${s.cls || ''}" d="${d}"/>`);
  }
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img">${parts.join('')}</svg>`;
}

function niceStep(raw) {
  if (raw <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

// Horizontal bar centred on zero, for fuel trims (±range).
export function trimBar(value, range = 25) {
  const f = typeof value === 'number' ? clamp(value / range, -1, 1) : 0;
  const left = f < 0 ? 50 + f * 50 : 50;
  const width = Math.abs(f) * 50;
  const cls = typeof value !== 'number' ? '' : Math.abs(value) > 10 ? 'bad' : Math.abs(value) > 6 ? 'warn' : 'good';
  return `<div class="tbar"><div class="tbar-ok"></div><div class="tbar-zero"></div><div class="tbar-fill ${cls}" style="left:${left}%;width:${width}%"></div></div>`;
}

export { esc };

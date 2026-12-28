// Contrails: worked out from the forecast wind, temperature and humidity at each plane's own height.
// Whether one forms uses the Schmidt-Appleman rule; how long it lasts depends on how close the air is to saturated over ice.
import { D2R, clamp, polar, store, compass } from './geo.js';
export const trails = { mode: store.get('trails', 'off'), state: '' };
const LEVELS = [700, 600, 500, 400, 300, 250, 200, 150], cells = new Map(), HOUR = 3600e3; let failUntil = 0;
function cell(lat, lon) {
  const la = Math.round(lat / 2) * 2, lo = Math.round(lon / 2) * 2, k = la + ',' + lo; let c = cells.get(k); if (c && (c.busy || Date.now() - c.t < HOUR)) return c.rows; if (Date.now() < failUntil) return c?.rows || null;
  const saved = store.get('air.' + k, null); if (!c && saved && Date.now() - saved.t < HOUR) { cells.set(k, saved); return saved.rows; }
  c = { busy: true, t: 0, rows: c?.rows || null }; cells.set(k, c); trails.state = 'wait'; const v = ['temperature', 'relative_humidity', 'wind_speed', 'wind_direction', 'geopotential_height'];
  fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=${LEVELS.flatMap(l => v.map(n => `${n}_${l}hPa`)).join(',')}&forecast_hours=1&wind_speed_unit=ms&timeformat=unixtime`, { signal: AbortSignal.timeout(20000) }).then(async r => {
    if (!r.ok) throw new Error('air ' + r.status); const h = (await r.json()).hourly, g = (n, l) => h[`${n}_${l}hPa`]?.[0]; c.rows = LEVELS.map(l => { const s = g(v[2], l), a = g(v[3], l) * D2R; return { p: l * 100, T: g(v[0], l), rh: g(v[1], l) / 100, u: -s * Math.sin(a), v: -s * Math.cos(a), z: g(v[4], l) }; }).filter(o => Object.values(o).every(Number.isFinite)); if (c.rows.length < 2) throw new Error('air empty'); c.t = Date.now(); store.set('air.' + k, { t: c.t, rows: c.rows }); trails.state = 'ok';
  }).catch(() => { cells.delete(k); failUntil = Date.now() + 180000; trails.state = 'bad'; }).finally(() => c.busy = false); return c.rows;
}
/** Wind (metres a second, toward east and north), temperature, humidity and pressure at a height. */
export function air(lat, lon, alt) {
  const r = cell(lat, lon); if (!r) return null; let i = 0; while (i < r.length - 2 && r[i + 1].z < alt) i++; const a = r[i], b = r[i + 1], t = clamp((alt - a.z) / (b.z - a.z), -.6, 1.3), o = {}; for (const k of ['T', 'rh', 'u', 'v']) o[k] = a[k] + (b[k] - a[k]) * t; o.p = a.p * (b.p / a.p) ** t; o.rh = clamp(o.rh, 0, 1.2); return o;
}
const water = T => 611.2 * Math.exp(17.62 * T / (243.12 + T)), ice = T => 611.2 * Math.exp(22.46 * T / (272.62 + T));
/** Seconds a trail lasts in this air, or 0 if none would form. */
export function life(q) {
  const G = 1.25 * 1004 * q.p / (.622 * 43e6 * .7), l = Math.log(Math.max(.06, G - .053)), TM = -46.46 + 9.43 * l + .72 * l * l; let T = TM - 8; for (let i = 0; i < 12; i++) T = TM - (water(TM) - q.rh * water(T)) / G; if (q.T > T) return 0;
  const s = q.rh * water(q.T) / ice(q.T); return s >= 1 ? 720 : 25 + 150 * s ** 4;
}
function was(p, t, base) {      // where the plane was at time t: along its reports, or straight back before the first of them
  if (p.demo) { const a = (t / 1000 * 1.1) % 360 * D2R, r = 6500; return [p.oLat + Math.cos(a) * r / 111320, p.oLon + Math.sin(a) * r / (111320 * Math.cos(p.oLat * D2R)), p.oAlt]; }
  const go = (h, s) => [h[0] + h[5] * s * Math.cos(h[4] * D2R) / 111320, h[1] + h[5] * s * Math.sin(h[4] * D2R) / (111320 * Math.cos(h[0] * D2R)), h[2] + h[6] * clamp(s, -240, 60)], H = p.hist; let i = H.length - 1; while (i > 0 && H[i][3] > t) i--; const h = H[i]; if (!h) return null;
  if (t >= h[3] && H[i + 1]) { const n = H[i + 1], f = (t - h[3]) / (n[3] - h[3]); return [0, 1, 2].map(k => h[k] + (n[k] - h[k]) * f); } const o = go(h, (t - h[3]) / 1000); return base ? o.map((v, k) => v + base[k]) : o;
}
/** Points along a plane's trail, newest first: place, height, age, width in metres and how solid it is. Null where there's none. */
export function trail(p, now) {
  if (trails.mode === 'off') return null; const all = trails.mode === 'all', here = air(p.lat, p.lon, p.alt); if (!here && !all) return null; const q0 = was(p, now), fix = q0 ? [p.lat - q0[0], p.lon - q0[1], p.alt - q0[2]] : null, max = here ? Math.max(life(here), all ? 200 : 0, 60) : 200, out = []; let any = false;
  for (let i = 0; i <= 44; i++) {
    const age = max * (i / 44) ** 2.8 + (p.kind === 'jet' ? 19 : 8) / Math.max(30, p.gs), w = was(p, now - age * 1000, fix); if (!w) break; const q = here && (i % 6 ? out.air : out.air = air(w[0], w[1], w[2]) || here), real = q ? life(q) : 0, L = all ? Math.max(real, 200) : real; if (!L || age > L || w[2] < 40) { out.push(null); continue; } any = true;
    const f = age / L, u = q ? q.u : 0, v = q ? q.v : 0; out.push({ lat: w[0] + v * age / 111320, lon: w[1] + u * age / (111320 * Math.cos(w[0] * D2R)), alt: w[2] - Math.min(150, age * 1.5), w: 2.5 + Math.min(p.kind === 'jet' ? 24 : 10, age * 5) + age * (L > 600 ? 1.6 : .45), a: .92 * (1 - f) ** .8 * Math.min(1, .35 + age) / (1 + age / 420) });
  } return any ? out : null;
}
/** Soft white ribbon. put(point) gives { x, y, k } on screen, k being pixels to a metre there, or null when it's out of view or hidden. */
export function drawTrail(g, pts, put, bright = 1) {
  const s = pts.map(q => { const o = q && put(q); return o ? { x: o.x, y: o.y, w: Math.max(1.3, q.w * o.k), a: q.a * bright } : null; }); g.save(); g.lineCap = 'butt'; g.lineJoin = 'round';
  for (const [m, al] of [[1, .4], [.62, .4], [.3, .5]]) for (let i = 0; i < s.length - 1; i++) { const a = s[i], b = s[i + 1]; if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 6000) continue; const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); if (l < .05) continue; const n = s[i - 1] || a, e = s[i + 2] || b, nrm = (p, q) => { const x = q.x - p.x, y = q.y - p.y, d = Math.hypot(x, y) || 1; return [-y / d, x / d]; }, A = nrm(n, b), B = nrm(a, e), wa = Math.max(.65, a.w * m / 2), wb = Math.max(.65, b.w * m / 2); g.fillStyle = `rgba(255,255,255,${((a.a + b.a) / 2 * al).toFixed(3)})`; g.beginPath(); g.moveTo(a.x + A[0] * wa, a.y + A[1] * wa); g.lineTo(b.x + B[0] * wb, b.y + B[1] * wb); g.lineTo(b.x - B[0] * wb, b.y - B[1] * wb); g.lineTo(a.x - A[0] * wa, a.y - A[1] * wa); g.fill(); } g.restore();
}
/** One line for a plane's card. */
export function about(p) { if (trails.mode === 'off') return ''; const q = air(p.lat, p.lon, p.alt); if (!q) return trails.state === 'bad' ? 'Contrail: can’t get the winds right now.' : 'Contrail: checking the winds.'; const s = life(q), ws = Math.hypot(q.u, q.v), to = compass(Math.atan2(q.u, q.v) / D2R); return `Contrail: ${!s ? 'none likely, the air is too warm' : s > 600 ? 'likely, and it should linger' : 'likely, but short'} (${Math.round(q.T)}°). Wind up there ${Math.round(ws * 3.6)} km/h, drifting ${to}.`; }

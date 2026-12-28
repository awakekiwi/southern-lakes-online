import Model from 'geomagnetism/lib/model.js';
import wmm from 'geomagnetism/data/wmm-2025.json';
export const D2R = Math.PI / 180, R = 6371000, wrap180 = a => ((a + 540) % 360 + 360) % 360 - 180, norm = a => (a % 360 + 360) % 360, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let model; // how far compass north is from true north here (about 22 to 25 degrees across New Zealand)
export function declination(lat, lon) { try { model ||= new Model(wmm); return model.point([lat, lon]).decl || 0; } catch { return 0; } }
/** Bearing (deg, true) and ground distance (m) from a to b. */
export function polar(la1, lo1, la2, lo2) {
  const p1 = la1 * D2R, p2 = la2 * D2R, dl = (lo2 - lo1) * D2R, s = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return { d: 2 * R * Math.asin(Math.min(1, Math.sqrt(s))), az: norm(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / D2R) };
}
/** Angle above level, allowing for the curve of the Earth and the usual bending of light. */
export const elev = (d, up) => Math.atan2(up - .87 * d * d / (2 * R), d) / D2R;
export function sun(lat, lon, t = Date.now()) {
  const n = t / 864e5 - 10957.5, L = norm(280.46 + .9856474 * n), g = norm(357.528 + .9856003 * n) * D2R, l = (L + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * D2R, e = 23.439 * D2R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l)), H = norm(280.46062 + 360.98564737 * n + lon) * D2R - ra, p = lat * D2R;
  return { el: Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)) / D2R, az: norm(Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(H)) / D2R) };
}
export const tileX = (lon, z) => (lon + 180) / 360 * 2 ** z, tileY = (lat, z) => (1 - Math.asinh(Math.tan(lat * D2R)) / Math.PI) / 2 * 2 ** z;
export const lonOf = (x, z) => x / 2 ** z * 360 - 180, latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / D2R;
const DIR = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compass = az => DIR[Math.round(norm(az) / 45) % 8];
export const store = { get(k, d) { try { const v = localStorage.getItem('pl.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('pl.' + k, JSON.stringify(v)); } catch { } } };

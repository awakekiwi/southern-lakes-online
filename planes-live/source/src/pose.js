// Which way the phone is pointing, from its compass and tilt sensors, or from dragging when there are none.
import { D2R, clamp, norm, wrap180, store } from './geo.js';
export const pose = { sensor: false, manual: true, h: 0, p: 12, last: 0, offAz: 0, offEl: 0, raw: 0, live: false, marks: [], decl: 0, r: [1, 0, 0], u: [0, 0, 1], f: [0, 1, 0], jitter: 0 };
let q = null, target = null, iosOff = null;
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const ax = (i, d) => { const v = [0, 0, 0, Math.cos(d * D2R / 2)]; v[i] = Math.sin(d * D2R / 2); return v; };
const turn = (q, v) => { const [x, y, z, w] = q, [a, b, c] = v, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; };
function onAbs(e) {
  if (e.alpha === null || e.beta === null) return; let a = e.alpha;
  if (typeof e.webkitCompassHeading === 'number') { if (Math.abs(e.beta) < 70 && e.webkitCompassAccuracy >= 0) { const o = 360 - e.webkitCompassHeading - e.alpha; iosOff = iosOff === null ? o : iosOff + (norm(o - iosOff + 180) - 180) * .05; } if (iosOff === null) return; a += iosOff; }
  else if (e.type === 'deviceorientation' && !e.absolute) return;
  target = mul(mul(ax(2, a), ax(0, e.beta)), ax(1, e.gamma)); pose.last = performance.now(); pose.sensor = true;
}
export async function startPose() {
  try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) await DeviceOrientationEvent.requestPermission(); } catch { }
  addEventListener('deviceorientationabsolute', onAbs); if (!('ondeviceorientationabsolute' in window)) addEventListener('deviceorientation', onAbs);
  await new Promise(r => { const t0 = performance.now(), i = setInterval(() => { if (pose.sensor || performance.now() - t0 > 1500) { clearInterval(i); r(); } }, 60); }); pose.manual = !pose.sensor; return pose.sensor;
}
// A phone's compass is often out by different amounts in different directions, so each line-up is remembered for the way you
// were facing, and the correction blends from one to the next as you pan around.
const KEEP = 6 * 3600e3; { const m = store.get('marks', null); if (m && Date.now() - m.t < KEEP) pose.marks = m.l; }
const save = () => store.set('marks', { t: Date.now(), l: pose.marks });
export function mark() { const m = { h: pose.raw, az: pose.offAz, el: pose.offEl }; pose.marks = pose.marks.filter(o => Math.abs(wrap180(o.h - m.h)) > 25).concat(m).sort((a, b) => a.h - b.h); save(); }
export function unmark() { pose.marks = []; pose.offAz = pose.offEl = 0; save(); }
export function fix(h) { const l = pose.marks, n = l.length; if (!n) return [0, 0]; if (n < 2) return [l[0].az, l[0].el]; let i = l.findIndex(m => m.h > h); if (i < 0) i = 0; const b = l[i], a = l[(i + n - 1) % n], t = norm(h - a.h) / (norm(b.h - a.h) || 360); return [a.az + wrap180(b.az - a.az) * t, a.el + (b.el - a.el) * t]; }
/** Phones without a gyroscope have jumpy sensors, so small shakes are smoothed hard and real turns followed quickly. */
export function step(dt) {
  if (pose.manual || !target) { const h = pose.h * D2R, p = pose.p * D2R; pose.f = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)]; pose.r = [Math.cos(h), -Math.sin(h), 0]; pose.u = [-Math.sin(h) * Math.sin(p), -Math.cos(h) * Math.sin(p), Math.cos(p)]; return; }
  if (!q) q = target.slice(); let dot = q[0] * target[0] + q[1] * target[1] + q[2] * target[2] + q[3] * target[3]; const s = dot < 0 ? -1 : 1, ang = 2 * Math.acos(Math.min(1, Math.abs(dot))) / D2R; pose.jitter += (ang - pose.jitter) * .02;
  const tau = .5 - .43 * clamp((ang - 1.5) / 13, 0, 1), k = 1 - Math.exp(-dt / tau); q = q.map((v, i) => v + (target[i] * s - v) * k); const l = Math.hypot(...q); q = q.map(v => v / l);
  const o = (screen.orientation?.angle ?? window.orientation ?? 0) * D2R, X = turn(q, [1, 0, 0]), Y = turn(q, [0, 1, 0]), Z = turn(q, [0, 0, 1]), c = Math.cos(o), n = Math.sin(o);
  // turn everything from compass north to true north, plus whatever the person lined up by hand
  pose.raw = norm(Math.atan2(-Z[0], -Z[1]) / D2R + pose.decl); if (!pose.live) [pose.offAz, pose.offEl] = fix(pose.raw);
  const a = (pose.decl + pose.offAz) * D2R, ca = Math.cos(a), sa = Math.sin(a), t = v => [v[0] * ca + v[1] * sa, v[1] * ca - v[0] * sa, v[2]];
  pose.r = t(X.map((v, i) => v * c - Y[i] * n)); pose.u = t(X.map((v, i) => v * n + Y[i] * c)); pose.f = t(Z.map(v => -v));
  pose.h = norm(Math.atan2(pose.f[0], pose.f[1]) / D2R); pose.p = Math.asin(clamp(pose.f[2], -1, 1)) / D2R;
}
/** Screen position of a direction, or null if it is behind you. F is the lens length in pixels. */
export function project(az, el, F, w, h, out = {}) { const a = az * D2R, e = (el + pose.offEl) * D2R, c = Math.cos(e), x = Math.sin(a) * c, y = Math.cos(a) * c, z = Math.sin(e), { r, u, f } = pose, d = x * f[0] + y * f[1] + z * f[2]; out.z = d; if (d < .05) return null; out.x = w / 2 + F * (x * r[0] + y * r[1] + z * r[2]) / d; out.y = h / 2 - F * (x * u[0] + y * u[1] + z * u[2]) / d; return out; }

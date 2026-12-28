// The map: shaded relief made on the phone from the same height tiles, or LINZ aerial photos if there is a key.
import { tileX, tileY, lonOf, latOf, clamp, store, D2R } from './geo.js';
import { tile } from './land.js';
import { all } from './planes.js';
import AIRPORTS from './airports.json';
import { glyph, C } from './draw.js';
export const view = { lat: -41.2, lon: 172.8, z: 4.6 }; const shade = new Map(), hits = []; let g, cv, W, H, dirty = () => { };
async function relief(z, x, y) {
  const key = store.get('linz', ''); if (key) { const r = await fetch(`https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/${z}/${((x % 2 ** z) + 2 ** z) % 2 ** z}/${y}.webp?api=${encodeURIComponent(key)}`); if (r.ok) return createImageBitmap(await r.blob()); }
  const h = await tile(z, x, y); if (!h) return null; const c = document.createElement('canvas'); c.width = c.height = 256; const q = c.getContext('2d'), im = q.createImageData(256, 256), d = im.data, px = 156543 * Math.cos(latOf(y + .5, z) * D2R) / 2 ** z, k = 1 / (px * .9);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const o = j * 256 + i, a = o * 4, v = h[o]; d[a + 3] = 255; if (v <= 0) { const s = clamp(-v / 4000, 0, 1); d[a] = 15 - s * 6; d[a + 1] = 38 - s * 14; d[a + 2] = 54 - s * 16; continue; } const e = h[j * 256 + Math.min(255, i + 1)] - h[j * 256 + Math.max(0, i - 1)], s = h[Math.min(255, j + 1) * 256 + i] - h[Math.max(0, j - 1) * 256 + i], l = clamp(.62 + (e + s) * k * .42, .3, 1.25), t = clamp(v / 2200, 0, 1); d[a] = (58 + t * 92) * l; d[a + 1] = (80 + t * 72) * l; d[a + 2] = (74 + t * 78) * l; }
  q.putImageData(im, 0, 0); return c;
}
function get(z, x, y) { const k = `${z}/${x}/${y}`; let t = shade.get(k); if (!t) { t = { im: null }; shade.set(k, t); relief(z, x, y).then(i => { t.im = i; dirty(); }).catch(() => setTimeout(() => shade.delete(k), 5000)); if (shade.size > 160) shade.delete(shade.keys().next().value); } return t.im; }
export const forget = () => shade.clear();
export function initMap(canvas, pick, redraw) {
  cv = canvas; g = cv.getContext('2d'); dirty = redraw; const pts = new Map(); let moved = 0, gap = 0;
  const pan = (dx, dy) => { const s = 256 * 2 ** view.z; view.lon = ((lonOf(tileX(view.lon, 0) - dx / s, 0) + 540) % 360) - 180; view.lat = clamp(latOf(tileY(view.lat, 0) - dy / s, 0), -80, 80); };
  const zoom = (dz, x, y) => { const z = clamp(view.z + dz, 2.5, 11.5), k = 2 ** (z - view.z), ox = x - W / 2, oy = y - H / 2; pan(-ox, -oy); view.z = z; pan(ox, oy); };
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]); if (pts.size === 1) moved = 0; gap = 0; };
  cv.onpointermove = e => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.offsetX - p[0], dy = e.offsetY - p[1]; moved += Math.hypot(dx, dy); p[0] = e.offsetX; p[1] = e.offsetY; pan(dx / pts.size, dy / pts.size); if (pts.size === 2) { const [a, b] = [...pts.values()], n = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(Math.log2(n / gap), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); gap = n; } dirty(); };
  cv.onpointerup = cv.onpointercancel = e => { if (pts.delete(e.pointerId) && e.type === 'pointerup' && moved < 9 && !pts.size) { let best = null, bd = 30; for (const h of hits) { const d = Math.hypot(h.x - e.offsetX, h.y - e.offsetY); if (d < bd) { bd = d; best = h.p; } } pick(best); } gap = 0; };
  cv.onwheel = e => { e.preventDefault(); zoom(-e.deltaY / 400, e.offsetX, e.offsetY); dirty(); };
}
export function drawMap(me, heading, sel, pad) {
  const dpr = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0b2130'; g.fillRect(0, 0, W, H); const s = 256 * 2 ** view.z, cxw = tileX(view.lon, 0), cyw = tileY(view.lat, 0), XY = (la, lo) => { let dx = tileX(lo, 0) - cxw; dx -= Math.round(dx); return [W / 2 + dx * s, H / 2 + (tileY(la, 0) - cyw) * s]; };
  const z = clamp(Math.floor(view.z + .35), 2, 11), n = 2 ** z, ts = s / n, x0 = Math.floor(cxw * n - W / 2 / ts), x1 = Math.floor(cxw * n + W / 2 / ts), y0 = Math.max(0, Math.floor(cyw * n - H / 2 / ts)), y1 = Math.min(n - 1, Math.floor(cyw * n + H / 2 / ts)); g.imageSmoothingQuality = 'high';
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const im = get(z, x, y), X = W / 2 + (x - cxw * n) * ts, Y = H / 2 + (y - cyw * n) * ts; if (im) g.drawImage(im, X, Y, ts + .6, ts + .6); else { const u = shade.get(`${z - 1}/${x >> 1}/${y >> 1}`)?.im; if (u) { const w = (u.width || 256) / 2; g.drawImage(u, (x & 1) * w, (y & 1) * w, w, w, X, Y, ts + .6, ts + .6); } } }
  if (store.get('linz', '')) { g.fillStyle = 'rgba(8,18,26,.35)'; g.fillRect(0, 0, W, H); }
  g.textBaseline = 'middle'; g.font = '12px B612'; const used = [];
  for (const [nm, , la, lo, big] of [...AIRPORTS].sort((a, b) => b[4] - a[4])) { if (big < 2 && view.z < 6 || big < 1 && view.z < 7.4) continue; const [x, y] = XY(la, lo); if (x < -60 || y < -20 || x > W + 60 || y > H + 20) continue; g.fillStyle = '#dfe9ea'; g.fillRect(x - 2.5, y - 2.5, 5, 5); const w = g.measureText(nm).width; if (used.some(u => Math.abs(u[1] - y) < 15 && x + 7 < u[0] + u[2] && x + 7 + w > u[0])) continue; used.push([x + 7, y, w]); g.lineWidth = 3; g.strokeStyle = 'rgba(9,24,34,.8)'; g.strokeText(nm, x + 7, y); g.fillText(nm, x + 7, y); }
  if (me) { const [x, y] = XY(me.lat, me.lon), a = (heading - 90) * D2R; const gr = g.createRadialGradient(x, y, 4, x, y, 60); gr.addColorStop(0, 'rgba(126,224,255,.6)'); gr.addColorStop(1, 'rgba(126,224,255,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(x, y); g.arc(x, y, 60, a - .5, a + .5); g.fill(); g.fillStyle = '#7ee0ff'; g.strokeStyle = C.ink; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6.5, 0, 7); g.fill(); g.stroke(); }
  hits.length = 0;
  for (const p of all.values()) {
    const [x, y] = XY(p.lat, p.lon); if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue; const on = p.id === sel; hits.push({ p, x, y });
    if (on && p.hist.length) { g.strokeStyle = C.sign; g.lineWidth = 2; g.setLineDash([5, 5]); g.beginPath(); p.hist.forEach((q, i) => { const [a, b] = XY(q[0], q[1]); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.lineTo(x, y); g.stroke(); g.setLineDash([]); }
    if (on) { g.strokeStyle = C.sign; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 19, 0, 7); g.stroke(); }
    glyph(g, p.kind, x, y, p.track * D2R, p.kind === 'jet' ? 25 : 20, C.sign, C.ink); if (on || view.z > 6.8) { g.font = 'bold 12px B612'; const w = g.measureText(p.name).width, ty = y + 21; if (on || !used.some(u => Math.abs(u[1] - ty) < 15 && x - w / 2 < u[0] + u[2] && x + w / 2 > u[0])) { used.push([x - w / 2, ty, w]); g.lineWidth = 3.5; g.strokeStyle = 'rgba(9,24,34,.85)'; g.strokeText(p.name, x - w / 2, ty); g.fillStyle = C.sign; g.fillText(p.name, x - w / 2, ty); } }
  }
}

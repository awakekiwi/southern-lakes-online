// The land: height tiles (LINZ data inside New Zealand), the skyline as seen from where you stand, and the names of the peaks on it.
import { D2R, R, elev, polar, tileX, tileY, clamp, store } from './geo.js';
const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d', { willReadFrequently: true }), mem = new Map();
/** One 256 px square of heights in metres. Kept on the phone after the first download. */
export function tile(z, x, y) {
  const n = 2 ** z; x = ((x % n) + n) % n; const k = `${z}/${x}/${y}`; if (y < 0 || y >= n) return Promise.resolve(null); if (mem.has(k)) return mem.get(k);
  const job = (async () => {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${k}.png`; let c = null, r; try { c = await caches.open('pl-land-1'); r = await c.match(url); } catch { }
    if (!r) { r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('land ' + r.status); try { c?.put(url, r.clone()).catch(() => { }); } catch { } }
    const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); cx.clearRect(0, 0, 256, 256); cx.drawImage(im, 0, 0); im.close?.(); const d = cx.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
    for (let i = 0, a = 0; i < 65536; i++, a += 4) h[i] = d[a] * 256 + d[a + 1] + d[a + 2] / 256 - 32768; return h;
  })(); mem.set(k, job); job.catch(() => mem.delete(k)); if (mem.size > 140) mem.delete(mem.keys().next().value); return job;
}
const N = 1440, ZS = [12, 10, 8];
export const land = { ready: false, eye: 0, ground: 0, lat: 0, lon: 0, sky: new Float32Array(N).fill(-.2), bands: null, peaks: [], state: '' };
export function horizon(az) { const i = az / 360 * N, a = Math.floor(i), f = i - a; return land.sky[(a % N + N) % N] * (1 - f) + land.sky[((a + 1) % N + N) % N] * f; }
let run = 0;
export async function survey(lat, lon) {
  const me = ++run; land.state = 'Loading the hills around you'; const sets = await Promise.all(ZS.map(async z => { const X = Math.floor(tileX(lon, z)), Y = Math.floor(tileY(lat, z)), t = await Promise.all([...Array(9).keys()].map(i => tile(z, X - 1 + i % 3, Y - 1 + (i / 3 | 0)).catch(() => null))); return { z, X: X - 1, Y: Y - 1, t }; }));
  if (me !== run) return; if (!sets.some(s => s.t.some(Boolean))) { land.state = 'Could not load the hills'; return; }
  const h = (s, la, lo) => { const x = (tileX(lo, s.z) - s.X) * 256 - .5, y = (tileY(la, s.z) - s.Y) * 256 - .5, i = Math.floor(x), j = Math.floor(y), g = (a, b) => { if (a < 0 || b < 0 || a > 767 || b > 767) return NaN; const t = s.t[(b >> 8) * 3 + (a >> 8)]; return t ? Math.max(0, t[(b & 255) * 256 + (a & 255)]) : NaN; }, u = x - i, v = y - j; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
  const at = (la, lo, d) => { for (let i = d < 6000 ? 0 : d < 26000 ? 1 : 2; i < 3; i++) { const v = h(sets[i], la, lo); if (v === v) return v; } return NaN; };
  const g = at(lat, lon, 0) || 0, eye = g + 2, bands = [new Float32Array(N).fill(-9), new Float32Array(N).fill(-9), new Float32Array(N).fill(-9)], sky = new Float32Array(N), cos = Math.cos(lat * D2R);
  for (let k = 0; k < N; k++) {
    const az = k / N * 2 * Math.PI, s = Math.sin(az), c = Math.cos(az);
    for (let d = 120; d < 110000; d += Math.max(35, d * .011)) { const la = lat + d * c / 111320, v = at(la, lon + d * s / (111320 * (cos + Math.cos(la * D2R)) / 2), d); if (v !== v) continue; const e = elev(d, v - eye), b = bands[d < 7000 ? 0 : d < 26000 ? 1 : 2]; if (e > b[k]) b[k] = e; }
    sky[k] = Math.max(bands[0][k], bands[1][k], bands[2][k], -1.5); if (k % 120 === 119) { await new Promise(r => setTimeout(r)); if (me !== run) return; }
  }
  Object.assign(land, { ready: true, eye, ground: g, lat, lon, sky, bands, state: '', at }); names(lat, lon, me);
}
async function names(lat, lon, me) {
  const key = 'pk.' + lat.toFixed(1) + ',' + lon.toFixed(1); let l = store.get(key, null);
  if (!l) for (const host of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try { const q = `[out:json][timeout:20];node(around:55000,${lat.toFixed(1)},${lon.toFixed(1)})[natural=peak][name];out 900;`, r = await fetch(host, { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(25000) }); if (!r.ok) continue; l = (await r.json()).elements.map(e => [e.tags['name:en'] && !/[a-zāēīōū]/i.test(e.tags.name) ? e.tags['name:en'] : e.tags.name, +e.lat.toFixed(4), +e.lon.toFixed(4), Math.round(parseFloat(e.tags.ele)) || 0]); if (l.length) store.set(key, l); break; } catch { }
  }
  if (!l || me !== run) return; const out = [];
  for (const [n, la, lo, ele] of l) { const q = polar(lat, lon, la, lo); if (q.d < 400) continue; const top = Math.max(ele, land.at(la, lo, q.d) || 0), el = elev(q.d, top - land.eye); if (el > horizon(q.az) - .4 && el > -.3) out.push({ n, az: q.az, el: Math.max(el, horizon(q.az)), d: q.d, top, w: el + top / 900 - q.d / 30000 }); }
  land.peaks = out.sort((a, b) => b.w - a.w).slice(0, 90);
}

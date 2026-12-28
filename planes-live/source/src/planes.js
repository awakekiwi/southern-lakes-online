// The planes: fetching, naming, and working out where each one is right now.
import { D2R, polar, elev, clamp, store, wrap180 } from './geo.js';
export const RELAY = 'https://planes.awakekiwi.workers.dev/', FT = .3048, KT = .514444;
const AIR = { ANZ: ['Air New Zealand', 'NZ'], RLK: ['Air New Zealand Link', 'NZ'], NZM: ['Air New Zealand', 'NZ'], JST: ['Jetstar', 'JQ'], QFA: ['Qantas', 'QF'], QLK: ['QantasLink', 'QF'], VOZ: ['Virgin Australia', 'VA'], SDA: ['Sounds Air', 'S8'], CVA: ['Air Chathams', '3C'], OGN: ['Originair', 'OG'], UAE: ['Emirates', 'EK'], SIA: ['Singapore Airlines', 'SQ'], FJI: ['Fiji Airways', 'FJ'], QTR: ['Qatar Airways', 'QR'], CPA: ['Cathay Pacific', 'CX'], CES: ['China Eastern', 'MU'], CSN: ['China Southern', 'CZ'], CCA: ['Air China', 'CA'], MAS: ['Malaysia Airlines', 'MH'], KAL: ['Korean Air', 'KE'], UAL: ['United', 'UA'], DAL: ['Delta', 'DL'], AAL: ['American Airlines', 'AA'], HAL: ['Hawaiian Airlines', 'HA'], LAN: ['LATAM', 'LA'], THY: ['Turkish Airlines', 'TK'], THA: ['Thai Airways', 'TG'], ACA: ['Air Canada', 'AC'], AWK: ['Airwork', ''], TFX: ['Toll', ''], KIW: ['NZ Air Force', ''], BAW: ['British Airways', 'BA'], DLH: ['Lufthansa', 'LH'], AFR: ['Air France', 'AF'] };
const TYPE = { A319: 'Airbus A319', A320: 'Airbus A320', A20N: 'Airbus A320neo', A321: 'Airbus A321', A21N: 'Airbus A321neo', B738: 'Boeing 737-800', B737: 'Boeing 737', B38M: 'Boeing 737 MAX 8', B734: 'Boeing 737 freighter', B763: 'Boeing 767', B788: 'Boeing 787-8', B789: 'Boeing 787-9', B78X: 'Boeing 787-10', B77W: 'Boeing 777-300', B77L: 'Boeing 777', B772: 'Boeing 777-200', B744: 'Boeing 747', B748: 'Boeing 747-8', A332: 'Airbus A330', A333: 'Airbus A330', A339: 'Airbus A330neo', A359: 'Airbus A350', A35K: 'Airbus A350-1000', A388: 'Airbus A380', AT76: 'ATR 72', AT75: 'ATR 72', AT72: 'ATR 72', DH8A: 'Dash 8', DH8C: 'Dash 8 Q300', DH8D: 'Dash 8 Q400', SF34: 'Saab 340', SW4: 'Metroliner', JS32: 'Jetstream 32', C208: 'Cessna Caravan', C172: 'Cessna 172', C152: 'Cessna 152', C182: 'Cessna 182', C185: 'Cessna 185', C206: 'Cessna 206', C210: 'Cessna 210', P208: 'Tecnam P2008', P28A: 'Piper Cherokee', PA38: 'Piper Tomahawk', DA40: 'Diamond DA40', DA42: 'Diamond DA42', PC12: 'Pilatus PC-12', PC6T: 'Pilatus Porter', PC21: 'Pilatus PC-21', BE20: 'King Air 200', B350: 'King Air 350', GA8: 'Airvan', DHC2: 'Beaver', DH82: 'Tiger Moth', EC45: 'Airbus H145 helicopter', EC20: 'EC120 helicopter', EC30: 'EC130 helicopter', EC35: 'EC135 helicopter', AS50: 'Squirrel helicopter', AS55: 'Twin Squirrel helicopter', BK17: 'BK117 helicopter', B06: 'JetRanger helicopter', H500: 'Hughes 500 helicopter', R44: 'Robinson R44', R22: 'Robinson R22', R66: 'Robinson R66', A109: 'Agusta 109 helicopter', NH90: 'NH90 helicopter', C130: 'Hercules', C30J: 'Super Hercules', P8: 'Poseidon', C68A: 'Cessna Latitude', GLF6: 'Gulfstream G650', GLEX: 'Bombardier Global' };
const kindOf = (t, gs) => /^(EC|AS[35]|H1[2-7]|H5|H60|B06|B47|B40|B41|B42|R22|R44|R66|MD[56]|MD9|BK|S76|UH|NH|A109|A139|A169|G2CA)/.test(t) ? 'heli' : /^(A[23]|B7|B3|E[17]|E29|CRJ|F[79]|GL|C2[56]|C5|C6|C7|CL|LJ|MD8|F2T|FA|H25|BCS|P8)/.test(t) && !/^B350|^FA[RS]/.test(t) || (!t && gs > 150) ? 'jet' : 'prop';
export const isLine = f => /^[A-Z]{3}\d/.test(f);
/** Airlines get their flight number. Small private aircraft are shown by what they are, not whose they are. */
function name(p) {
  if (p.demo) return p.name = 'DEMO 1', p.sub = 'Made-up plane', p.long = 'Demo plane';
  const k = AIR[p.flight.slice(0, 3)], t = TYPE[p.type] || p.type, num = p.flight.slice(3).replace(/^0+/, '');
  if (isLine(p.flight)) { p.name = (k?.[1] || p.flight.slice(0, 3)) + ' ' + num; p.sub = t || ''; p.long = (k ? k[0] : p.flight.slice(0, 3)) + ' ' + num; }
  else { p.name = p.long = t || (p.kind === 'heli' ? 'Helicopter' : p.kind === 'jet' ? 'Private jet' : 'Light aircraft'); p.sub = 'Local flight'; }
  p.typeName = t;
}
export const all = new Map();
export const feed = { state: 'idle', at: 0, area: null, error: '', next: 0, busy: false };
export async function poll(me, wide, force) {
  const now = Date.now(); if (feed.busy || document.hidden || !me || (!force && now < feed.next)) return false; feed.busy = true;
  try {
    const r = await fetch(`${window.PL_RELAY || RELAY}?lat=${me.lat.toFixed(1)}&lon=${me.lon.toFixed(1)}${wide ? '&all=1' : ''}`, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(), sent = j.at || Date.now(), age0 = clamp((sent - (j.now > 1e12 ? j.now : j.now * 1000)) / 1000, 0, 600), got = Date.now();
    for (const a of j.ac || []) {
      if (typeof a.lat !== 'number' || typeof a.lon !== 'number' || a.alt_baro === 'ground' || a.t === 'TWR') continue;
      const ft = a.alt_geom ?? a.alt_baro; if (typeof ft !== 'number') continue;
      put({ id: a.hex, flight: (a.flight || '').trim(), type: a.t || '', lat0: a.lat, lon0: a.lon, alt0: ft * FT, gs: (a.gs || 0) * KT, track: a.track || 0, vs: (a.baro_rate ?? a.geom_rate ?? 0) * FT / 60, t0: got - (age0 + (a.seen_pos || 0)) * 1000 }, got);
    }
    feed.area = j.area || 'old'; feed.at = got; feed.state = 'ok'; feed.next = got + (wide ? 60000 : 30000); return true;
  } catch (e) { feed.state = 'bad'; feed.error = String(e.message || e); feed.next = Date.now() + 25000; return true; }
  finally { feed.busy = false; }
}
export function put(n, now) {
  const old = all.get(n.id), p = old || { id: n.id, ex: 0, ey: 0, ez: 0, tx: now, hist: [] };
  if (old && n.t0 < old.t0 - 1000) { old.seen = now; return; }
  const o = old && [old.lat, old.lon, old.alt]; Object.assign(p, n, { seen: now, flight: n.flight || p.flight || '', type: n.type || p.type || '' }); p.kind = kindOf(p.type, p.gs / KT); name(p); p.ex = p.ey = p.ez = 0; at(p, now);
  if (o && Math.abs(o[0] - p.lat) < .1 && Math.abs(wrap180(o[1] - p.lon)) < .14) { p.ex = o[0] - p.lat; p.ey = wrap180(o[1] - p.lon); p.ez = o[2] - p.alt; } p.tx = now;
  const h = p.hist.at(-1); if (!h || Math.abs(h[0] - n.lat0) + Math.abs(h[1] - n.lon0) > .004) { p.hist.push([n.lat0, n.lon0, n.alt0, n.t0, n.track, n.gs, n.vs]); if (p.hist.length > 60) p.hist.shift(); } all.set(p.id, p); at(p, now);
}
/** Straight on from the last report, easing out any correction so planes glide rather than jump. */
export function at(p, now) {
  if (p.demo) { const a = (now / 1000 * 1.1) % 360 * D2R, r = 6500; p.lat = p.oLat + Math.cos(a) * r / 111320; p.lon = p.oLon + Math.sin(a) * r / (111320 * Math.cos(p.oLat * D2R)); p.alt = p.oAlt; p.track = (a / D2R + 90) % 360; p.gs = 125; p.vs = 0; p.t0 = p.seen = now; return; }
  const t = (now - p.t0) / 1000, k = Math.exp(-(now - p.tx) / 1500), dn = p.gs * t * Math.cos(p.track * D2R), de = p.gs * t * Math.sin(p.track * D2R);
  p.lat = p.lat0 + dn / 111320 + p.ex * k; p.lon = p.lon0 + de / (111320 * Math.cos(p.lat0 * D2R)) + p.ey * k; p.alt = Math.max(30, p.alt0 + p.vs * Math.min(t, 60) + p.ez * k);
}
export function demo(on, me, ground) { if (!on || !me) return all.delete('demo'); all.set('demo', { id: 'demo', demo: true, flight: '', type: 'A320', kind: 'jet', hist: [], oLat: me.lat, oLon: me.lon, oAlt: ground + 3000, tx: 0 }); const p = all.get('demo'); name(p); at(p, Date.now()); }
/** Where each plane is as seen from here: bearing, height angle, distance, and whether you'd be able to spot it. */
export function look(me, eye, horizon, now) {
  for (const p of all.values()) {
    if (now - p.seen > 240000) { all.delete(p.id); continue; }
    at(p, now); if (!me) continue; const q = polar(me.lat, me.lon, p.lat, p.lon); p.d = q.d; p.az = q.az; p.el = elev(q.d, p.alt - eye); p.slant = Math.hypot(q.d, p.alt - eye);
    const reach = p.kind === 'jet' ? 70000 : p.kind === 'prop' && p.gs > 80 ? 35000 : p.kind === 'prop' ? 16000 : 12000;
    p.why = p.el < horizon(p.az) + .2 ? 'hills' : p.slant > reach ? 'far' : 'yes';
  }
}
/** If it is coming your way: how close it will pass and in how many seconds. */
export function closest(p) { const r = p.az * D2R, t = p.track * D2R, x = Math.sin(r) * p.d, y = Math.cos(r) * p.d, vx = Math.sin(t) * p.gs, vy = Math.cos(t) * p.gs, v2 = vx * vx + vy * vy; if (v2 < 100) return null; const s = -(x * vx + y * vy) / v2; return s > 20 && s < 1500 ? { s, d: Math.hypot(x + vx * s, y + vy * s) } : null; }
const routes = new Map(), wait = []; let going = false;
/** The usual route for a flight number, from adsbdb. Dropped if the plane isn't anywhere near that route. */
export function route(p) {
  if (!isLine(p.flight)) return null; const f = p.flight; let r = routes.get(f);
  if (r === undefined) { const c = store.get('rt.' + f, null); if (c && Date.now() - c.t < 2592e5) routes.set(f, r = c.v); else { routes.set(f, r = null); wait.push(f); run(); } }
  if (!r) return null; const a = polar(p.lat, p.lon, r[2], r[3]).d, b = polar(p.lat, p.lon, r[6], r[7]).d, l = polar(r[2], r[3], r[6], r[7]).d;
  return a + b > l * 1.25 + 120000 ? null : { from: r[0], fromCode: r[1], to: r[4], toCode: r[5] };
}
async function run() {
  if (going) return; going = true;
  while (wait.length) { const f = wait.pop(); try { const r = await fetch('https://api.adsbdb.com/v0/callsign/' + encodeURIComponent(f), { signal: AbortSignal.timeout(12000) }); let v = null; if (r.ok) { const q = (await r.json()).response?.flightroute, o = q?.origin, d = q?.destination; if (o && d) v = [o.municipality || o.name, o.iata_code, o.latitude, o.longitude, d.municipality || d.name, d.iata_code, d.latitude, d.longitude]; } else if (r.status !== 404 && r.status !== 400) throw 0; routes.set(f, v); store.set('rt.' + f, { t: Date.now(), v }); } catch { } await new Promise(s => setTimeout(s, 350)); }
  going = false;
}

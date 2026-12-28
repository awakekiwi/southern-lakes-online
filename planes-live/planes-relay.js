// Planes relay for Planes Live and Great Southern Lakes Online.
// Runs as a free Cloudflare Worker. Web pages aren't allowed to read adsb.lol directly, so this fetches the planes,
// keeps each answer for a while so everyone shares one request, and passes on only what the apps need.
//
//   /                      planes within 460 km of the lower South Island (what the game asks for)
//   /?lat=-36.8&lon=174.7  planes around that spot. In New Zealand: the whole half of the country it sits in
//   /?lat=..&lon=..&all=1  the same, plus the other half of New Zealand
//
// Optional settings (Worker > Settings > Variables): KEY = your adsb.lol key, KEEP = seconds to hold each answer (default 60).
// Data: adsb.lol, Open Database Licence (ODbL).
const HEAD = { 'access-control-allow-origin': '*', 'content-type': 'application/json; charset=utf-8' };
const SOUTH = { id: 'nz-south', lat: -44.6, lon: 169.9, nm: 250 }, NORTH = { id: 'nz-north', lat: -38, lon: 175.4, nm: 250 };
const held = new Map(); let slowUntil = 0;

async function area(a, env) {
  const now = Date.now(), keep = Math.max(20, Number(env?.KEEP) || 60) * 1000; let h = held.get(a.id);
  if (h?.job) return h.job; if (h && now < h.until) return h;
  if (now < slowUntil && h?.ac) return h;                      // adsb.lol asked us to slow down: use what we have
  const job = (async () => {
    try {
      const headers = { 'user-agent': 'PlanesLive/1.0 (+https://github.com/awakekiwi)', accept: 'application/json' }; if (env?.KEY) headers['x-api-key'] = env.KEY;
      const r = await fetch(`https://api.adsb.lol/v2/point/${a.lat}/${a.lon}/${a.nm}`, { headers, cf: { cacheTtl: Math.round(keep / 1000), cacheEverything: true } });
      if (r.status === 429) slowUntil = now + 300000; if (!r.ok) throw new Error('adsb.lol said ' + r.status); const j = await r.json(), at = j.now || now;
      const ac = (j.ac || []).filter(p => p.t !== 'TWR' && p.alt_baro !== 'ground' && typeof p.lat === 'number').map(({ hex, flight, t, alt_baro, alt_geom, gs, track, baro_rate, geom_rate, lat, lon, seen_pos }) => ({
        hex, flight: /^[A-Z]{3}\d/.test(flight || '') ? flight : '',   // small private aircraft: what they are, not whose they are
        t, alt_baro, alt_geom, gs, track, baro_rate, geom_rate, lat, lon, seen_pos: seen_pos || 0 }));
      return { ac, at, until: now + keep };
    } catch (e) { return { ac: h?.ac || null, at: h?.at || now, until: now + 30000, error: String(e.message || e) }; }
  })();
  held.set(a.id, { ...h, job }); h = await job; held.delete(a.id); held.set(a.id, h); if (held.size > 200) held.delete(held.keys().next().value); return h;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: { ...HEAD, 'access-control-allow-methods': 'GET' } });
    if (request.method !== 'GET') return new Response('{"error":"GET only"}', { status: 405, headers: HEAD });
    const q = new URL(request.url).searchParams, has = q.has('lat') && q.has('lon'), lat = has ? Number(q.get('lat')) : -44.7, lon = has ? Number(q.get('lon')) : 169.1;
    if (!(Math.abs(lat) <= 85 && Math.abs(lon) <= 180)) return new Response('{"error":"bad lat or lon"}', { status: 400, headers: HEAD });
    let want;
    if (lat < -33 && lat > -49 && lon > 164 && lon < 180) want = q.get('all') ? [SOUTH, NORTH] : [lat < -41.3 ? SOUTH : NORTH];
    else { const la = Math.round(lat / 2) * 2, lo = Math.round(lon / 2) * 2; want = [{ id: la + ',' + lo, lat: la, lon: lo, nm: 200 }]; }   // rest of the world: shared 2-degree squares
    const got = await Promise.all(want.map(a => area(a, env))), ok = got.filter(g => g.ac);
    if (!ok.length) return new Response(JSON.stringify({ error: got[0].error }), { status: 502, headers: HEAD });
    const seen = new Map(), now = Math.min(...ok.map(g => g.at));                // one clock for both halves, so each plane's age stays right
    for (const g of ok) for (const p of g.ac) { const s = p.seen_pos - (g.at - now) / 1000, o = seen.get(p.hex); if (!o || s < o.seen_pos) seen.set(p.hex, { ...p, seen_pos: s }); }
    return new Response(JSON.stringify({ at: Date.now(), now, area: want.map(a => a.id).join('+'), ac: [...seen.values()] }), { headers: { ...HEAD, 'cache-control': 'public, max-age=10' } });
  },
};

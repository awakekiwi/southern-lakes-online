// Planes relay for Great Southern Lakes Online.
// Runs as a free Cloudflare Worker. Web pages aren't allowed to read adsb.lol directly, so this fetches the planes near Wānaka,
// keeps the answer for a few minutes so everyone playing shares one request, and passes on only what the game needs.
//
// Optional settings (Worker > Settings > Variables): KEY = your adsb.lol key, KEEP = seconds to hold each answer (default 180).
// Data: adsb.lol, Open Database Licence (ODbL).
const WHERE = 'https://api.adsb.lol/v2/point/-44.70/169.14/200';
const HEAD = { 'access-control-allow-origin': '*', 'content-type': 'application/json; charset=utf-8' };
let held = null, until = 0;

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: { ...HEAD, 'access-control-allow-methods': 'GET' } });
    if (request.method !== 'GET') return new Response('{"error":"GET only"}', { status: 405, headers: HEAD });
    const keep = Math.max(30, Number(env?.KEEP) || 180), now = Date.now();
    if (!held || now > until) {
      try {
        const headers = { 'user-agent': 'GreatSouthernLakesOnline/1.0 (+https://awakekiwi.github.io/southern-lakes-online/)', accept: 'application/json' };
        if (env?.KEY) headers['x-api-key'] = env.KEY;
        const r = await fetch(WHERE, { headers, cf: { cacheTtl: keep, cacheEverything: true } });
        if (!r.ok) throw new Error('adsb.lol said ' + r.status);
        const j = await r.json();
        const ac = (j.ac || []).filter(a => a.t !== 'TWR' && a.alt_baro !== 'ground' && typeof a.lat === 'number')
          .map(({ hex, flight, t, alt_baro, alt_geom, gs, track, baro_rate, lat, lon, seen_pos }) => ({ hex, flight, t, alt_baro, alt_geom, gs, track, baro_rate, lat, lon, seen_pos }));
        held = JSON.stringify({ now: j.now || now, ac }); until = now + keep * 1000;
      } catch (e) {
        until = now + 60000;                                   // give it a minute before asking again
        if (!held) return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: HEAD });
      }
    }
    return new Response(held, { headers: { ...HEAD, 'cache-control': 'public, max-age=30' } });
  },
};

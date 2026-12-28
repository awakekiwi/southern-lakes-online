import { store, declination, polar, compass, clamp, norm } from './geo.js';
import { all, feed, poll, look, demo, closest, route } from './planes.js';
import { land, survey, horizon } from './land.js';
import { pose, startPose, step, mark, unmark } from './pose.js';
import { sky, drawSky, turnWords, km } from './sky.js';
import { view, initMap, drawMap, forget } from './map.js';
import { ride, start as board, drawRide, words, stillRide } from './ride.js';
import { trails, about } from './trails.js';
import { svg } from './draw.js';
import AIRPORTS from './airports.json';
const $ = id => document.getElementById(id), S = $('sky'), V = $('cam'), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let me = null, tab = 'sky', sel = null, stream = null, wantCam = false, demoOn = false, mapDirty = true, lock = null, camBad = '', watch = null, toastTill = 0, toast = '';
const say = (t, s = 6) => { toast = t; toastTill = Date.now() + s * 1000; };

// ---- where you are
function moveTo(lat, lon, src) {
  const far = !me || polar(me.lat, me.lon, lat, lon).d; const first = !me; me = { lat, lon, src }; pose.decl = declination(lat, lon);
  if (first) { view.lat = lat; view.lon = lon; view.z = 6.6; } if (first || polar(land.lat, land.lon, lat, lon).d > 250) { if (first || far > 250 || !land.ready) survey(lat, lon).then(() => { if (demoOn) demo(true, me, land.ground); }); }
  if (first || far > 20000) { feed.next = 0; } if (demoOn && far !== 0 && (first || far > 250)) demo(true, me, land.ground); mapDirty = true;
}
function locate() {
  return new Promise(done => { if (!navigator.geolocation) return done('This browser can’t share a location.'); if (watch !== null) navigator.geolocation.clearWatch(watch); let ok = false;
    watch = navigator.geolocation.watchPosition(p => { ok = true; if (me?.src === 'pick') return; const waiting = !me; moveTo(p.coords.latitude, p.coords.longitude, 'gps'); if (waiting && $('where').open) $('where').close(); done(''); }, e => { if (!ok) done(e.code === 1 ? 'Location is turned off for this page.' : 'Your phone couldn’t find where it is.'); }, { enableHighAccuracy: true, maximumAge: 60000, timeout: 20000 }); });
}
$('ap').innerHTML = AIRPORTS.map((a, i) => `<option value="${i}"${a[0] === 'Wānaka' ? ' selected' : ''}>${esc(a[0])}</option>`).join('');
const askWhere = why => { $('whereS').textContent = why; if (!$('where').open) $('where').showModal(); };
$('apGo').onclick = () => { const a = AIRPORTS[$('ap').value]; me = null; moveTo(a[2], a[3], 'pick'); $('where').close(); };
$('apTry').onclick = async () => { $('whereS').textContent = 'Looking for you…'; const old = me; if (me?.src === 'pick') me = null; const e = await locate(); if (e) { me = me || old; $('whereS').textContent = e; } else $('where').close(); };
$('where').oncancel = e => { if (!me) e.preventDefault(); };

// ---- camera
async function camera(on) {
  wantCam = on; if (!on || tab !== 'sky' || document.hidden || ride.on) { stream?.getTracks().forEach(t => t.stop()); stream = null; V.srcObject = null; V.hidden = true; sky.cam = false; label(); return; } if (stream) return;
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } } }); if (!wantCam || tab !== 'sky' || ride.on) { s.getTracks().forEach(t => t.stop()); return; } stream = s; V.srcObject = s; V.hidden = false; await V.play().catch(() => { }); sky.cam = true; }
  catch (e) { wantCam = false; say(e.name === 'NotAllowedError' ? 'The camera is turned off for this page, so here’s a drawn sky instead.' : 'Couldn’t open the camera, so here’s a drawn sky instead.', 9); } label();
}
const label = () => { $('bCam').textContent = wantCam ? 'Camera off' : 'Camera on'; };
$('bCam').onclick = () => camera(!wantCam);
const awake = async () => { try { if (!document.hidden && !lock) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => lock = null; } } catch { } };
document.addEventListener('visibilitychange', () => { if ($('start').hidden) { const w = wantCam; camera(w); wantCam = w; if (!document.hidden) { awake(); feed.next = Math.min(feed.next, Date.now() + 500); } } });

async function start(cam) {
  $('go').disabled = $('goNo').disabled = true; $('go').textContent = 'Finding you…'; const posing = startPose(), loc = locate(); if (cam) await camera(true); else label(); const s = await posing, why = await Promise.race([loc, new Promise(r => setTimeout(r, 9000, 'Still looking for you. You can pick a spot for now.'))]);
  $('start').hidden = true; awake(); if (!me) askWhere(why); if (!s) say('No compass found here. Drag to look around.', 8); else say('If signs look off to one side, use Line up in Settings.', 8);
}
$('go').onclick = () => start(true); $('goNo').onclick = () => start(false);

// ---- tabs
function show(t) { tab = t; toastTill = 0; for (const b of document.querySelectorAll('nav [data-t]')) b.setAttribute('aria-pressed', b.dataset.t === t); S.hidden = t !== 'sky'; $('map').hidden = t !== 'map'; $('list').hidden = t !== 'list'; $('tools').hidden = t !== 'sky'; if (sky.lineup) endLine(); const w = wantCam; camera(w); wantCam = w; label(); if (t === 'map') feed.next = Math.min(feed.next, Date.now()); mapDirty = true; listAt = 0; panels(true); }
document.querySelector('nav').onclick = e => { const b = e.target.closest('[data-t]'); if (b) show(b.dataset.t); };

// ---- touching the sky: tap a plane, drag to look (no compass) or to line up
const pts = new Map(); let moved = 0, gap = 0;
S.onpointerdown = e => { S.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]); if (pts.size === 1) moved = 0; gap = 0; };
S.onpointermove = e => { const p = pts.get(e.pointerId); if (!p) return; const dx = (e.offsetX - p[0]) / pts.size, dy = (e.offsetY - p[1]) / pts.size, k = 57.3 / sky.F; p[0] = e.offsetX; p[1] = e.offsetY; moved += Math.hypot(dx, dy);
  if (sky.lineup && !pose.manual) { pose.offAz -= dx * k; pose.offEl = clamp(pose.offEl - dy * k, -25, 25); } else if (pose.manual) { pose.h = norm(pose.h - dx * k / Math.max(.3, Math.cos(pose.p / 57.3))); pose.p = clamp(pose.p + dy * k, -30, 89); }
  if (pts.size === 2) { const [a, b] = [...pts.values()], n = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) { if (sky.lineup) setFov(sky.fov * gap / n); else if (!sky.cam) sky.zoom = clamp(sky.zoom * n / gap, .7, 5); } gap = n; } };
S.onpointerup = S.onpointercancel = e => { if (pts.delete(e.pointerId) && e.type === 'pointerup' && moved < 9 && !pts.size && !sky.lineup) { const h = sky.hits.find(h => e.offsetX > h.x - 4 && e.offsetX < h.x + h.w + 4 && e.offsetY > h.y - 4 && e.offsetY < h.y + h.h + 4); pick(h?.p); } gap = 0; };
S.onwheel = e => { e.preventDefault(); sky.zoom = clamp(sky.zoom * Math.exp(-e.deltaY / 600), .7, 5); };
const setFov = v => { sky.fov = clamp(v, 45, 95); $('oFov').value = sky.fov; $('fovO').textContent = Math.round(sky.fov) + '°'; };
const endLine = () => { sky.lineup = pose.live = false; $('lineBar').hidden = true; $('tools').hidden = tab !== 'sky'; store.set('fov', sky.fov); };
$('bLine').onclick = () => { $('set').close(); show('sky'); if (!land.ready) return say(land.state || 'The hills haven’t loaded yet.'); if (pose.manual) return say('Lining up needs a phone with a compass.'); pick(null); sky.lineup = pose.live = true; $('lineBar').hidden = false; $('tools').hidden = true; };
$('lineReset').onclick = () => { unmark(); setFov(67); }; $('lineDone').onclick = () => { mark(); endLine(); };

function pick(p) { sel = p ? p.id : null; mapDirty = true; panels(true); }
function find(id) { sel = id; show('sky'); const p = all.get(id); if (pose.manual && p) { pose.h = p.az; pose.p = clamp(p.el - 4, -10, 85); } panels(true); }

function getOn(id) { const w = wantCam; if (!board(id, (last, why) => { camera(w); wantCam = w; label(); sel = all.has(last) ? last : null; mapDirty = true; if (why) say(why); panels(true); })) return say('This browser can’t show the 3D view.'); camera(w); wantCam = w; feed.next = Math.min(feed.next, Date.now()); }

// ---- the words
const ROUTE = p => { const r = route(p); return r ? `${r.from} to ${r.to}` : ''; };
const WHY = { yes: 'Should be in sight if the sky is clear', hills: 'Behind the hills or too low from here', far: 'Probably too far away to see' };
function rows(l) { return l.map(p => `<button class="p${p.why === 'yes' ? '' : ' no'}" data-id="${esc(p.id)}">${svg(p.kind)}<div><b>${esc(p.long)}</b><em>${km(p.slant)}</em></div><div><span>${esc(ROUTE(p) || p.sub || 'Local flight')}</span><i>${compass(p.az)}, ${(Math.round(p.alt / 30.48) * 100).toLocaleString('en-NZ')} ft</i></div></button>`).join(''); }
let listAt = 0, cardKey = '';
function list(now) {
  if (tab !== 'list' || now - listAt < 4000) return; listAt = now; const a = [...all.values()].filter(p => p.d !== undefined).sort((x, y) => x.slant - y.slant), see = a.filter(p => p.why === 'yes'), rest = a.filter(p => p.why !== 'yes' && p.d < 6e5), L = $('list'), t = L.scrollTop;
  const soon = a.map(p => [p, closest(p)]).filter(x => x[1] && x[1].d < 15000 && x[1].s > 50 && !x[0].demo).sort((x, y) => x[1].s - y[1].s).slice(0, 4);
  const T = document.createElement('template'); T.innerHTML = `<h2>In sight now</h2>${rows(see) || `<p class="none">${feed.at ? 'Nothing close enough to see right now.' : 'Looking for planes…'}</p>`}` + (soon.length ? `<h2>Coming your way</h2>${soon.map(([p, c]) => `<button class="p" data-id="${esc(p.id)}">${svg(p.kind)}<div><b>${esc(p.long)}</b><em>${Math.max(1, Math.round(c.s / 60))} min</em></div><div><span>${esc(ROUTE(p) || p.sub || '')}</span><i>passes ${km(c.d)} away</i></div></button>`).join('')}` : '') + `<h2>Further off or hidden</h2>${rows(rest.slice(0, 60)) || '<p class="none">No others being picked up.</p>'}`; 
  // reuse the rows already there, so a tap or keyboard focus is never lost when the list refreshes
  const old = new Map(); let part = 0; for (const e of L.children) { if (e.tagName === 'H2') part = e.textContent; old.set(part + '|' + (e.dataset.id || e.tagName), e); } const keep = [...T.content.children].map(e => { if (e.tagName === 'H2') part = e.textContent; const o = old.get(part + '|' + (e.dataset.id || e.tagName)); if (!o) return e; if (o.className !== e.className) o.className = e.className; if (o.innerHTML !== e.innerHTML) o.innerHTML = e.innerHTML; return o; });
  for (const e of [...L.children]) if (!keep.includes(e)) e.remove(); keep.forEach((e, n) => { if (L.children[n] !== e) L.insertBefore(e, L.children[n] || null); }); L.scrollTop = t;
}
$('list').onclick = e => { const b = e.target.closest('[data-id]'); if (b) pick(all.get(b.dataset.id)); };
function panels(force) {
  const p = sel && all.get(sel), C = $('card'), now = Date.now(); list(now); if (sel && !p) sel = null;
  C.hidden = !p || sky.lineup; if (p) {
    const c = closest(p), age = Math.round((now - p.t0) / 1000), climb = p.vs > 2 ? 'climbing' : p.vs < -2 ? 'descending' : 'level', r = ROUTE(p), key = p.id + tab; if (key !== cardKey || force) { cardKey = key; C.innerHTML = `<header><div><h2></h2><p></p></div><button aria-label="Close">Close</button></header><dl><div><dt>Height</dt><dd></dd></div><div><dt>Speed</dt><dd></dd></div><div><dt>Distance</dt><dd></dd></div><div><dt>Look</dt><dd></dd></div><div><dt>Heading</dt><dd></dd></div><div><dt>Now</dt><dd></dd></div></dl><p></p><footer><button class="go" data-ride>Ride along</button>${tab === 'sky' ? '' : '<button data-find>Find in the sky</button>'}</footer><p class="small"></p>`; C.querySelector('[data-ride]').onclick = () => getOn(p.id); C.querySelector('header button').onclick = () => pick(null); const f = C.querySelector('[data-find]'); if (f) f.onclick = () => find(p.id); }
    C.querySelector('h2').textContent = p.long; C.querySelector('header p').textContent = [r, isNaN(p.name) && p.typeName !== p.long ? p.typeName : ''].filter(Boolean).join(' · ') || p.sub; const v = [`${(Math.round(p.alt / 10) * 10).toLocaleString('en-NZ')} m`, `${Math.round(p.gs * 3.6)} km/h`, km(p.slant), `${compass(p.az)}, ${Math.max(0, Math.round(p.el))}° up`, compass(p.track), climb]; C.querySelectorAll('dd').forEach((d, i) => { if (d.textContent !== v[i]) d.textContent = v[i]; });
    C.querySelector(':scope > p').textContent = (tab === 'sky' ? WHY[p.why] + '. ' : '') + (c && c.d < 30000 ? `Closest in about ${Math.max(1, Math.round(c.s / 60))} min, ${km(c.d)} away.` : '') + (trails.mode === 'off' || p.demo ? '' : ' ' + about(p)); C.querySelector('p.small').textContent = p.demo ? 'Not a real plane' : `Reported ${age} s ago, position worked forward since`;
  }
  const H = $('hint'), up = me ? [...all.values()].filter(q => q.why === 'yes').sort((a, b) => a.slant - b.slant) : []; H.hidden = tab !== 'sky' || sky.lineup || !!p || !$('start').hidden; if (!H.hidden) { if (up.length) { H.textContent = `${up.length} in sight. Nearest: ${up[0].name}, ${turnWords(up[0])}`; H.dataset.id = up[0].id; } else { const n = [...all.values()].filter(q => q.d < 3e5).length; H.textContent = !feed.at ? 'Looking for planes…' : n ? `None in sight. ${n} further off or hidden` : 'No planes being picked up near you'; H.dataset.id = ''; } }
  const M = $('msg'); let m = now < toastTill ? toast : ''; if (!m && me) { if (feed.state === 'bad' && now - feed.at > 90000) m = 'Can’t reach the plane feed. Trying again.'; else if (feed.area === 'old' && polar(me.lat, me.lon, -44.7, 169.14).d > 330000) m = 'The planes relay only covers the lower South Island so far. It needs its update to cover here.'; else if (tab === 'map' && feed.area === 'old') m = 'Showing the lower South Island only until the planes relay is updated.'; else if (tab === 'sky' && land.state) m = land.state; } M.hidden = !m || sky.lineup || !$('start').hidden || tab === 'list' && now >= toastTill; if (M.textContent !== m) M.textContent = m;
}
$('hint').onclick = e => { const id = e.currentTarget.dataset.id; if (id) find(id); else show('list'); };

// ---- photos: the picture as it is now, with the signs, and a strip underneath saying when
let shot = null;
async function photo() {
  if (!me && !ride.on) return; const now = Date.now(), W = innerWidth, H = innerHeight, big = Math.min(3, 2400 / Math.max(W, H)), c = document.createElement('canvas'), bar = 40; c.width = Math.round(W * big); c.height = Math.round(H * big) + Math.round(bar * big); const g = c.getContext('2d');
  if (ride.on) stillRide(g, c.width, Math.round(H * big)); else {
    const pic = document.createElement('canvas'); pic.width = c.width; pic.height = Math.round(H * big); const q = pic.getContext('2d'); if (sky.cam && V.videoWidth) { const s = Math.max(pic.width / V.videoWidth, pic.height / V.videoHeight), w = V.videoWidth * s, h = V.videoHeight * s; q.drawImage(V, (pic.width - w) / 2, (pic.height - h) / 2, w, h); }
    const hits = sky.hits, F = sky.F; drawSky(pic, V, me, sel, now, { W, H, k: big }); sky.hits = hits; sky.F = F; g.drawImage(pic, 0, 0);
  }
  const y = Math.round(H * big); g.setTransform(big, 0, 0, big, 0, y); g.fillStyle = '#11181d'; g.fillRect(0, 0, W, bar + 1); g.textBaseline = 'middle'; g.fillStyle = '#f3f1e7'; g.font = '12px B612'; g.fillText((ride.on ? `From ${all.get(ride.id)?.name || 'a plane'}, ` : '') + new Date(now).toLocaleString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }), 12, bar / 2); g.textAlign = 'right'; g.fillStyle = '#ffc629'; g.font = 'bold 12px B612'; g.fillText('Planes Live', W - 12, bar / 2 - 6); g.fillStyle = '#a9b6ba'; g.font = '9px B612'; g.fillText('plane data adsb.lol', W - 12, bar / 2 + 9);
  const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); if (!b) return say('That photo didn’t work. Try again.'); const d = new Date(now), z = n => String(n).padStart(2, '0'); if (shot) URL.revokeObjectURL(shot.url);
  shot = { file: new File([b], `planes-live-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.jpg`, { type: 'image/jpeg' }), url: URL.createObjectURL(b) }; $('shotI').src = shot.url; $('shotShare').hidden = !navigator.canShare?.({ files: [shot.file] }); $('shotSave').className = $('shotShare').hidden ? 'go' : ''; $('shot').showModal();
}
$('bPhoto').onclick = $('rPhoto').onclick = photo; $('shotX').onclick = () => $('shot').close();
$('shotSave').onclick = () => { const a = document.createElement('a'); a.href = shot.url; a.download = shot.file.name; a.click(); $('shot').close(); say('Photo saved to your Downloads.'); };
$('shotShare').onclick = async () => { try { await navigator.share({ files: [shot.file] }); $('shot').close(); } catch (e) { if (e.name !== 'AbortError') { $('shotShare').hidden = true; } } };

// ---- settings
$('bSet').onclick = () => { const n = pose.marks.length; $('lineS').textContent = n ? `Lined up facing ${pose.marks.map(m => compass(m.h)).join(', ')}` : 'Fixes signs that sit off to one side of the real plane'; $('info').textContent = me ? `Your spot: ${me.src === 'pick' ? 'picked by hand' : 'from your phone'}, about ${Math.round(land.ground)} m up. Compass north is ${Math.abs(pose.decl).toFixed(0)}° ${pose.decl > 0 ? 'east' : 'west'} of true north here, which is allowed for.` : ''; $('set').showModal(); }; $('setX').onclick = () => $('set').close();
$('oPeaks').checked = sky.showPeaks; $('oPeaks').onchange = e => store.set('peaks', sky.showPeaks = e.target.checked);
$('oLine').checked = sky.outline; $('oLine').onchange = e => store.set('outline', sky.outline = e.target.checked);
const trailWords = () => $('trailS').textContent = { off: 'White trails that drift with the forecast wind up high', real: 'Only where the air is cold enough, lasting longer when it’s damp', all: 'Just for looks, but still drifting with the real wind' }[trails.mode]; $('oTrail').value = trails.mode; trailWords(); $('oTrail').onchange = e => { store.set('trails', trails.mode = e.target.value); trailWords(); };
$('oDemo').onchange = e => { demoOn = e.target.checked; demo(demoOn, me, land.ground); if (!demoOn && sel === 'demo') pick(null); };
setFov(sky.fov); $('oFov').oninput = e => setFov(+e.target.value); $('oFov').onchange = () => store.set('fov', sky.fov);
$('oLinz').value = store.get('linz', ''); $('oLinz').onchange = e => { store.set('linz', e.target.value.trim().replace(/^.*api=/, '')); forget(); mapDirty = true; };
$('spot').onclick = () => { $('set').close(); askWhere(''); };
for (const d of [$('set')]) d.onclick = e => { if (e.target === d) d.close(); };

initMap($('map'), pick, () => mapDirty = true);
const probe = document.createElement('i'); probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top,0px)'; document.body.append(probe); let inset = 0; const measure = () => { inset = probe.offsetHeight || 0; mapDirty = true; }; measure(); addEventListener('resize', measure);
let last = performance.now(), lookAt = 0, mapAt = 0;
function tick(t) {
  requestAnimationFrame(tick); const dt = Math.min(.2, (t - last) / 1000); if (dt < .024) return; last = t; if (!$('start').hidden) return; const now = Date.now(); step(dt); sky.top = 22 + inset;
  look(me, land.eye, horizon, now); if (me && now >= feed.next) poll(me, tab === 'map' || ride.on).then(() => { mapDirty = true; listAt = 0; });
  if (ride.on) { drawRide(dt, now, me); if (now - lookAt > 300) { lookAt = now; words(); } return; }
  if (tab === 'sky') { if (me) drawSky(S, V, me, sel, now); } else if (tab === 'map' && (mapDirty || now - mapAt > 200)) { mapAt = now; mapDirty = false; drawMap(me, pose.h, sel); }
  if (now - lookAt > 300) { lookAt = now; panels(); }
}
requestAnimationFrame(tick);
if (/[?&]test/.test(location.search)) window.PL = { ride, all, land, pose, sky, feed, view, moveTo, find, show, get me() { return me; } };

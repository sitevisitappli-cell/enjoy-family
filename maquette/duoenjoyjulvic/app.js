'use strict';
/* Page à deux bateaux (adresse …/duoenjoyjulvic/, liée nulle part depuis la page principale) : Enjoy Family et Julvic
   sur la même carte et la même frise, avec les mêmes données et calculs que la page d'Enjoy Family (../app.js).
   Enjoy Family : ../track.json (balise MapShare), ../ais.json, ../route.json, ../meteo_bateau.json.
   Julvic : ../julvic/track.json (balise inReach lue sur Garmin LiveTrack), ../julvic/ais.json, ../julvic/route.json, ../julvic/meteo_bateau.json.
   Météo commune : ../meteo.json (grille large de la traversée ; grille fine autour d'Enjoy Family). */

const H = 3600e3, D = 24 * H;
const $ = id => document.getElementById(id);
const LE_MARIN = { name: 'Le Marin', lat: 14.46815, lon: -60.86818 };
// start : début de la trace ; departT : top départ (jour 1, temps de mer) ; dest : null si la destination n'est pas connue (ni route, ni arrivée)
// color : flèche, bordure de la trace, route, cartes ; night : route en mode nuit
// relay : chemin du bateau sur le relais Cloudflare ('' = Enjoy Family) ; depSide : côté du nom du port de départ (à l'opposé de la trace)
const BOATS = [
  { id: 'ef', name: 'Enjoy Family', color: '#b38b36', night: '#e0b552', dir: '../', mmsi: 228336550, relay: '', departName: 'Quinta do Lorde', depSide: 'right',
    start: Date.parse('2026-11-30T00:00:00Z'), departT: Date.parse('2026-11-30T14:15:20Z'), dest: LE_MARIN },
  { id: 'jv', name: 'Julvic', color: '#7a5af5', night: '#a99bff', dir: '../julvic/', mmsi: 228011600, relay: 'julvic', departName: 'Mindelo', depSide: 'left',
    start: Date.parse('2026-12-01T13:39:00Z'), departT: Date.parse('2026-12-01T13:39:00Z'), dest: LE_MARIN },
];
for (const b of BOATS) Object.assign(b, { TRACK: [], LIVE: [], ROUTE: null, MB: null, S: null });
const BY = Object.fromEntries(BOATS.map(b => [b.id, b]));
const has = b => b.TRACK.length > 0;

/* ---------- Géodésie ---------- */
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
function nm(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, dl = rad(b.lon - a.lon);
  return 2 * 3440.065 * Math.asin(Math.sqrt(Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2)); }
function brg(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
  return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360; }
function move(p, h, d) { const δ = d / 3440.065, θ = rad(h), φ1 = rad(p.lat), λ1 = rad(p.lon);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  return { lat: deg(φ2), lon: deg(λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2))) }; }
const merc = lat => Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2));
const imerc = y => deg(2 * Math.atan(Math.exp(y)) - Math.PI / 2);

/* ---------- Formats (fr-FR, fuseau du visiteur) ---------- */
const f1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const fnm = v => v < 100 ? f1.format(v) : f0.format(v);
const fD = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const fW = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const fDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric' });
const fHM = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fdt = t => `${fD.format(t)} ${fHM.format(t)}`;
const CARD = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const card = d => CARD[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
function dm(p) { const f = (v, P, N) => { const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60;
  return `${d}°${m.toFixed(2).replace('.', ',').padStart(5, '0')}′ ${v >= 0 ? P : N}`; }; return `${f(p.lat, 'N', 'S')}  ${f(p.lon, 'E', 'O')}`; }
function ago(ms) { const m = Math.max(0, Math.round(ms / 60000)); if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60); if (h < 48) return `il y a ${h} h ${String(m % 60).padStart(2, '0')}`; return `il y a ${Math.floor(h / 24)} j`; }
function dur(ms) { const h = Math.round(ms / H), d = Math.floor(h / 24); return d ? `${d} j ${h % 24} h` : (h ? `${h} h` : `${Math.round(ms / 60000)} min`); }
function range(a, b) { return new Date(a).getMonth() === new Date(b).getMonth() ? `${fDay.format(a)}–${fD.format(b)}` : `${fD.format(a)} – ${fD.format(b)}`; }
const unit = (v, u) => `${v}<small>${u}</small>`;
/* ---------- Unités : nœuds et milles, ou km/h et km (choix mémorisé sur l'appareil) ---------- */
let UNITS = localStorage.getItem('ef.units') === 'km' ? 'km' : 'nm';
const KM = 1.852;
const sv = kn => UNITS === 'km' ? kn * KM : kn, su = () => UNITS === 'km' ? 'km/h' : 'nd';  // vitesse
const dv = n => UNITS === 'km' ? n * KM : n, du = () => UNITS === 'km' ? 'km' : 'milles';   // distance
const fsp = (kn, d = 1) => `${(d ? f1 : f0).format(sv(kn))} ${su()}`;
const fdist = n => fnm(dv(n)), fdi = n => `${f0.format(dv(n))} ${du()}`;

/* ---------- Rampes de couleurs ---------- */
const RAMPS = {
  wind: { unit: 'nœuds', max: 40, ticks: [0, 10, 20, 30, 40], ticksKm: [0, 20, 40, 60], stops: [[0, [63, 95, 168]], [5, [58, 143, 192]], [10, [63, 183, 166]], [15, [108, 193, 96]], [20, [227, 201, 74]], [25, [234, 138, 53]], [30, [214, 70, 58]], [35, [178, 58, 122]], [45, [109, 58, 150]]] },
  wave: { unit: 'mètres', max: 6, ticks: [0, 1, 2, 3, 4, 6], stops: [[0, [214, 236, 244]], [0.5, [160, 214, 234]], [1, [95, 186, 222]], [2, [58, 138, 205]], [3, [88, 92, 192]], [4, [138, 70, 181]], [5, [194, 54, 143]], [7, [224, 72, 76]]] },
  swell: { unit: 'mètres', max: 6, ticks: [0, 1, 2, 3, 4, 6], stops: [[0, [214, 236, 244]], [0.5, [160, 214, 234]], [1, [95, 186, 222]], [2, [58, 138, 205]], [3, [88, 92, 192]], [4, [138, 70, 181]], [5, [194, 54, 143]], [7, [224, 72, 76]]] },
  current: { unit: 'nœuds', max: 1.5, ticks: [0, .5, 1, 1.5], ticksKm: [0, 1, 2], stops: [[0, [226, 240, 236]], [.2, [170, 222, 208]], [.4, [96, 196, 180]], [.7, [42, 157, 160]], [1, [38, 110, 150]], [1.5, [70, 60, 140]], [2.5, [140, 50, 130]]] },
  rain: { unit: 'mm/h', max: 10, ticks: [0, 2, 5, 10], stops: [[0, [214, 220, 228]], [.1, [160, 210, 240]], [.5, [90, 160, 230]], [1, [60, 120, 210]], [2, [70, 180, 120]], [4, [230, 200, 70]], [8, [230, 120, 50]], [15, [200, 50, 60]]] },
  pressure: { unit: 'hPa', min: 990, max: 1035, ticks: [990, 1005, 1020, 1035], stops: [[990, [96, 84, 172]], [1000, [80, 140, 210]], [1008, [150, 200, 230]], [1013, [232, 236, 238]], [1018, [244, 228, 192]], [1025, [238, 196, 142]], [1035, [218, 128, 98]]] },
  speed: { stops: [[0, [154, 164, 173]], [2, [91, 143, 209]], [4, [63, 183, 166]], [6, [108, 193, 96]], [8, [227, 201, 74]], [10, [234, 138, 53]]] },
};
function rampColor(ramp, v) { const s = ramp.stops; if (v <= s[0][0]) return s[0][1]; for (let i = 1; i < s.length; i++) if (v <= s[i][0]) {
  const f = (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]), a = s[i - 1][1], b = s[i][1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
  return s[s.length - 1][1]; }
const css = c => `rgb(${c.map(Math.round).join(',')})`;
const speedExpr = ['interpolate', ['linear'], ['get', 'sog'], ...RAMPS.speed.stops.flatMap(([v, c]) => [v, css(c)])];

/* ---------- Données ---------- */
let METEO = null;
// relais Cloudflare pour lire les balises Garmin depuis la page ; Julvic (chemin /julvic) n'est pris en compte que si le relais répond pour lui
const LIVE_GARMIN = 'https://enjoy-family-relais.enjoy-family-relais.workers.dev/';
// ?t=… : GitHub Pages garde sinon une copie des fichiers jusqu'à 10 min sur ses serveurs
const json = u => fetch(`${u}?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname); // ais_prive.json (traces MarineTraffic complètes) : ordinateur local seulement, jamais publié
let meteoAt = 0;
async function loadAll() {
  const etat = await json('../etat.json'); // résumé léger : dit si une nouvelle météo a été publiée
  const wantMeteo = !METEO || Date.now() - meteoAt > 30 * 60e3 || (etat?.meteo?.generated && etat.meteo.generated !== METEO.generated);
  const files = b => ['track.json', 'ais.json', b.dest ? 'route.json' : null, LOCAL ? 'ais_prive.json' : null, 'meteo_bateau.json'];
  const [meteo, ...per] = await Promise.all([wantMeteo ? json('../meteo.json') : null, ...BOATS.map(b => Promise.all(files(b).map(f => f ? json(b.dir + f) : null)))]);
  if (meteo) meteoAt = Date.now();
  BOATS.forEach((b, i) => {
    const [trk, ais0, route, prive, mb] = per[i]; if (mb) b.MB = mb;
    if (!trk && !ais0) return; // fichiers momentanément illisibles : on garde la trace déjà affichée
    const ais = [...(ais0?.points || []), ...(prive?.points || [])].filter((p, k, a) => a.findIndex(q => q[0] === p[0]) === k);
    const pts = []; // src : 'a' AIS, 'g' balise, 'p' départ (heure AIS, position du port)
    ais.forEach(p => pts.push({ t: Date.parse(p[0]), lat: p[1], lon: p[2], sog: p[3], cog: p[4], src: p[5] === 'port' ? 'p' : 'a', via: p[5] || 'marinetraffic' }));
    (trk?.points || []).forEach(p => pts.push({ t: Date.parse(p[0]), lat: p[1], lon: p[2], sog: p[3], cog: p[4], src: 'g' }));
    for (const p of b.LIVE) if (!pts.some(q => Math.abs(q.t - p.t) < 30e3)) pts.push(p); // positions reçues en direct, pas encore dans les fichiers
    pts.sort((x, y) => x.t - y.t);
    b.TRACK = pts.filter(p => p.t >= b.start); b.ROUTE = route;
  });
  if (meteo) { METEO = meteo; for (const g of Object.values(meteo.grids)) prepGrid(g); wxKey = ''; } // calque redessiné avec la nouvelle météo
}
function prepGrid(g) {
  const n = g.nlat * g.nlon; g.n = n; g.U = new Float32Array(g.nt * n); g.V = new Float32Array(g.nt * n);
  for (let k = 0; k < g.nt * n; k++) { const s = g.ws[k] / 10, d = rad(g.wd[k]); g.U[k] = -s * Math.sin(d); g.V[k] = -s * Math.cos(d); }
  g.lat1 = g.lat0 + (g.nlat - 1) * g.dlat; g.lon1 = g.lon0 + (g.nlon - 1) * g.dlon;
  if (g.cv) { const m = g.ntw * n; g.CU = new Float32Array(m); g.CV = new Float32Array(m); // courant : vers où il porte, en nœuds
    for (let k = 0; k < m; k++) { if (g.cv[k] < 0 || g.cd[k] < 0) { g.CU[k] = g.CV[k] = NaN; continue; } const s = g.cv[k] / 100, d = rad(g.cd[k]); g.CU[k] = s * Math.sin(d); g.CV[k] = s * Math.cos(d); } }
  g.tEnd = (g.t0 + (g.nt - 1) * g.dt) * 1000; g.tEndW = (g.t0 + (g.ntw - 1) * g.dt) * 1000;
}
const inGrid = (g, lat, lon) => lat >= g.lat0 && lat <= g.lat1 && lon >= g.lon0 && lon <= g.lon1;
function bil(g, A, ti, fy, fx) { const i = Math.min(Math.floor(fy), g.nlat - 2), j = Math.min(Math.floor(fx), g.nlon - 2), ay = fy - i, ax = fx - j, b = ti * g.n, k = i * g.nlon + j;
  const v00 = A[b + k], v01 = A[b + k + 1], v10 = A[b + k + g.nlon], v11 = A[b + k + g.nlon + 1];
  if (v00 < 0 || v01 < 0 || v10 < 0 || v11 < 0) { if (A === g.U || A === g.V || A === g.CU || A === g.CV) {} else return -1; }
  return (v00 * (1 - ax) + v01 * ax) * (1 - ay) + (v10 * (1 - ax) + v11 * ax) * ay; }
function sample(lat, lon, t) { // conditions interpolées (grille fine si possible)
  if (!METEO) return null;
  const F = METEO.grids.fine, L = METEO.grids.large;
  const g = (F && inGrid(F, lat, lon) && t <= F.tEnd) ? F : L;
  const ft = Math.min(Math.max((t / 1000 - g.t0) / g.dt, 0), g.nt - 1), t0 = Math.floor(ft), t1 = Math.min(t0 + 1, g.nt - 1), a = ft - t0;
  const fy = Math.min(Math.max((lat - g.lat0) / g.dlat, 0), g.nlat - 1.001), fx = Math.min(Math.max((lon - g.lon0) / g.dlon, 0), g.nlon - 1.001);
  const tl = (A) => bil(g, A, t0, fy, fx) * (1 - a) + bil(g, A, t1, fy, fx) * a;
  const u = tl(g.U), v = tl(g.V);
  const out = { tws: Math.hypot(u, v), twd: (deg(Math.atan2(-u, -v)) + 360) % 360, gust: tl(g.wg) / 10, beyond: t > L.tEnd };
  if (t <= g.tEndW) { const tw = Math.min(t0, g.ntw - 1), h = bil(g, g.wh, tw, fy, fx); if (h >= 0) { out.wave = h / 10; out.wavep = bil(g, g.whp, tw, fy, fx) / 10; out.waved = bil(g, g.whd, tw, fy, fx); }
    if (g.sh) { const sh = bil(g, g.sh, tw, fy, fx); if (sh >= 0) { out.swell = sh / 10; out.swellp = bil(g, g.shp, tw, fy, fx) / 10; out.swelld = bil(g, g.shd, tw, fy, fx); } }
    if (g.st) { const v = bil(g, g.st, tw, fy, fx); if (v >= 0) out.sst = v / 10 - 50; }
    if (g.CU) { const cu = bil(g, g.CU, tw, fy, fx), cv = bil(g, g.CV, tw, fy, fx); if (!isNaN(cu) && !isNaN(cv)) { out.cur = Math.hypot(cu, cv); out.curd = (deg(Math.atan2(cu, cv)) + 360) % 360; } } }
  // température de l'air, pluie (mm/h), nuages, pression : absents des anciens fichiers météo
  const tlv = A => { if (!A) return null; const x = bil(g, A, t0, fy, fx), y = bil(g, A, t1, fy, fx); return x < 0 || y < 0 ? null : x * (1 - a) + y * a; };
  const ta = tlv(g.ta), pr = tlv(g.pr), cc = tlv(g.cc), ps = tlv(g.ps);
  if (ta != null) out.air = ta / 10 - 50; if (pr != null) out.rain = pr / 10 / (g.dt / 3600); if (cc != null) out.cloud = cc; if (ps != null) out.pres = ps / 10 + 900;
  return out;
}
/* ---------- Calculs sur la trace ---------- */
const PORTS = [['Quinta do Lorde', 32.741, -16.713], ['Funchal', 32.645, -16.912], ['Las Palmas', 28.128, -15.425],
  ['Santa Cruz de Tenerife', 28.47, -16.24], ['Mindelo', 16.886, -24.99], ['Le Marin', 14.468, -60.868]];
function nearestPort(p) { let best = null, bd = 15; for (const [n, lat, lon] of PORTS) { const d = nm(p, { lat, lon }); if (d < bd) { bd = d; best = n; } } return best; }
function stats(b, now) {
  const pts = b.TRACK, last = pts[pts.length - 1], legs = []; let cur = [pts[0]];
  for (let i = 1; i < pts.length; i++) { if (pts[i].t - pts[i - 1].t > 12 * H) { legs.push(cur); cur = [pts[i]]; } else cur.push(pts[i]); }
  legs.push(cur);
  const L = legs.map((l, i) => { let dist = 0; for (let k = 1; k < l.length; k++) dist += nm(l[k - 1], l[k]);
    const a = l[0], z = l[l.length - 1], live = i === legs.length - 1 && now - z.t <= 12 * H && z.sog >= 1;
    return { pts: l, dist, dur: z.t - a.t, avg: dist / Math.max(1e-9, (z.t - a.t) / H), live,
      from: nearestPort(a) || dm(a), to: live ? '…' : (nearestPort(z) || dm(z)) }; });
  const done = L.reduce((s, l) => s + l.dist, 0);
  let avg = null;
  if (now - last.t <= 12 * H) { const w = pts.filter(p => p.t >= last.t - 24 * H);
    if (w.length >= 2 && w[w.length - 1].t - w[0].t >= 6 * H) { let d = 0; for (let k = 1; k < w.length; k++) d += nm(w[k - 1], w[k]); avg = d / ((w[w.length - 1].t - w[0].t) / H); } }
  const g = pts.filter(p => p.src === 'g').slice(-11), gaps = g.slice(1).map((p, i) => p.t - g[i].t).sort((x, y) => x - y);
  return { legs: L, last, done, avg, live: L[L.length - 1].live, interval: gaps.length ? gaps[Math.floor(gaps.length / 2)] : null };
}
const routeLine = b => (b.ROUTE?.courte?.points || []).map(([lat, lon]) => [lon, lat]);
const leftOf = b => b.dest ? (b.ROUTE?.courte?.milles ?? null) : null; // distance restante : seulement si la destination est connue
function along(list, t) { // position interpolée dans une liste horodatée
  if (!list.length) return null; if (t <= list[0].t) return { ...list[0] };
  for (let i = 1; i < list.length; i++) if (t <= list[i].t) { const a = list[i - 1], b = list[i], f = (t - a.t) / Math.max(1, b.t - a.t);
    return { t, lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, sog: b.sog, hdg: brg(a, b) }; }
  return { ...list[list.length - 1] };
}

/* ---------- Mise en page : panneau latéral ou glissant ---------- */
const body = document.body, panel = $('panel'), head = $('head');
const sideMQ = matchMedia('(min-width: 900px), (max-height: 540px)');
const narrowSide = matchMedia('(max-height: 540px) and (max-width: 1100px)');
const probe = document.createElement('div'); probe.style.cssText = 'position:fixed;bottom:0;width:0;height:env(safe-area-inset-bottom);visibility:hidden'; body.appendChild(probe);
// panneau : réduit à droite (ordinateur) ; sur iPhone trois hauteurs : mini (titre seul), normal, déplié
let collapsed = localStorage.getItem('ef.collapsed') === '1', sheetState = 'peek';
function sheetPx() { const sab = parseFloat(getComputedStyle(probe).height) || 0, top = head.getBoundingClientRect().top;
  return { peek: head.offsetHeight + sab, mini: Math.round($('herotop').getBoundingClientRect().bottom - top + 10 + sab) }; }
function layout() {
  body.classList.toggle('side', sideMQ.matches); body.classList.toggle('sheet', !sideMQ.matches);
  const pw = narrowSide.matches ? '300px' : '360px', root = document.documentElement.style;
  root.setProperty('--panel-w', pw); root.setProperty('--side-w', sideMQ.matches && collapsed ? '0px' : pw);
  body.classList.toggle('collapsed', sideMQ.matches && collapsed);
  body.classList.toggle('mini', !sideMQ.matches && sheetState === 'mini');
  if (!sideMQ.matches) { const px = sheetPx(); body.style.setProperty('--peek', px.peek + 'px'); body.style.setProperty('--sheetvis', (sheetState === 'mini' ? px.mini : px.peek) + 'px'); }
  if (window.map?.resize) map.resize();
}
function setSheet(st) { sheetState = st; panel.classList.toggle('open', st === 'open'); layout(); }
function setCollapsed(c) { collapsed = c; localStorage.setItem('ef.collapsed', c ? '1' : '0'); layout(); }
function pad() {
  const tl = $('timeline').offsetHeight + 24;
  if (body.classList.contains('side')) return { top: 70, bottom: tl + 20, left: 50, right: (collapsed ? 0 : panel.offsetWidth) + 50 };
  const vis = parseFloat(getComputedStyle(body).getPropertyValue('--sheetvis')) || 176; return { top: 80, bottom: vis + tl + 10, left: 30, right: 70 };
}
let drag = null;
head.addEventListener('pointerdown', e => { if (!body.classList.contains('sheet') || e.target.closest('#fold, #useg')) return;
  const px = sheetPx(), H = panel.offsetHeight, pos = { open: 0, peek: H - px.peek, mini: H - px.mini };
  drag = { y0: e.clientY, t0: performance.now(), base: pos[sheetState], pos, maxT: pos.mini, moved: false, t: pos[sheetState], card: e.target.closest('.bcard') };
  panel.classList.add('dragging'); head.setPointerCapture(e.pointerId); });
head.addEventListener('pointermove', e => { if (!drag) return; const dy = e.clientY - drag.y0; if (Math.abs(dy) > 5) drag.moved = true;
  drag.t = Math.min(drag.maxT, Math.max(0, drag.base + dy)); panel.style.transform = `translateY(${drag.t}px)`; });
const ORDER = ['open', 'peek', 'mini'];
const endDrag = e => { if (!drag) return; const v = (e.clientY - drag.y0) / Math.max(1, performance.now() - drag.t0), i = ORDER.indexOf(sheetState); let st;
  if (!drag.moved && drag.card && e.type === 'pointerup') { // toucher la fiche d'un bateau : la carte se centre sur lui
    const id = drag.card.dataset.b; panel.classList.remove('dragging'); panel.style.transform = ''; drag = null; focusOne(BY[id]); return; }
  if (!drag.moved) st = sheetState === 'peek' ? 'open' : 'peek'; // toucher : normal ↔ déplié, mini → normal
  else if (v > .4) st = ORDER[Math.min(2, i + 1)]; else if (v < -.4) st = ORDER[Math.max(0, i - 1)];
  else st = ORDER.reduce((a, c) => Math.abs(drag.pos[c] - drag.t) < Math.abs(drag.pos[a] - drag.t) ? c : a);
  panel.classList.remove('dragging'); panel.style.transform = ''; drag = null; setSheet(st); };
head.addEventListener('pointerup', endDrag); head.addEventListener('pointercancel', endDrag);
document.addEventListener('gesturestart', e => e.preventDefault());
$('fold').addEventListener('click', e => { e.stopPropagation(); if (body.classList.contains('side')) setCollapsed(true); else setSheet(sheetState === 'mini' ? 'peek' : 'mini'); });
$('reopen').addEventListener('click', () => setCollapsed(false));
// ordinateur et clavier : un clic sur la fiche d'un bateau centre la carte sur lui (sur iPhone, c'est le toucher ci-dessus)
$('boats').addEventListener('click', e => { const c = e.target.closest('.bcard'); if (!c || (body.classList.contains('sheet') && e.detail !== 0)) return; focusOne(BY[c.dataset.b]); });

/* ---------- Carte ---------- */
const map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openwaters.io/seamap/style.json', // carte marine Open Waters (ODbL)
  center: [-24, 24], zoom: 4,
  attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false });
map.touchZoomRotate.disableRotation();
map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Météo <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> · AIS <a href="https://openwaters.io/ais/" target="_blank" rel="noopener">Open Waters</a>' }), 'top-left');
// flèches recalculées à chaque déplacement de la carte ; coordonnées sous le curseur (ordinateur)
// étiquette sous le curseur : coordonnées, vent et houle au point, à l'heure affichée sur la frise
function pointInfo(lat, lon) { const lines = [dm({ lat, lon })]; const w = METEO && inGrid(METEO.grids.large, lat, lon) ? sample(lat, lon, T) : null;
  if (w) { lines.push(`Vent ${fsp(w.tws, 0)} ${card(w.twd)} · rafales ${fsp(w.gust, 0)}`);
    if (w.swell != null) lines.push(`Houle ${f1.format(w.swell)} m · ${f0.format(w.swellp)} s · ${card(w.swelld)}`);
    if (wxMode === 'current' && w.cur != null) lines.push(`Courant ${fsp(w.cur)} vers ${card(w.curd)}`);
    if (wxMode === 'rain' && w.rain != null) lines.push(`Pluie ${w.rain >= .1 ? f1.format(w.rain) + ' mm/h' : 'aucune'} · nuages ${f0.format(w.cloud ?? 0)} %`);
    if (wxMode === 'pressure' && w.pres != null) lines.push(`Pression ${f0.format(w.pres)} hPa`); }
  return lines; }
const infoPop = new maplibregl.Popup({ closeButton: false, offset: 10 }); // une seule fiche à la fois
map.on('mousemove', e => { const c = $('coords'); if (!c) return; c.textContent = '';
  if (infoPop.isOpen() || (mapReady && map.queryRenderedFeatures(e.point, { layers: ['tpts-hit'] }).length)) return; // fiche ouverte ou point survolé : pas d'étiquette
  pointInfo(e.lngLat.lat, e.lngLat.lng).forEach((t, i) => { const d = document.createElement(i ? 'div' : 'b'); d.textContent = t; c.append(d); });
  const x = e.originalEvent.clientX, y = e.originalEvent.clientY; c.style.left = Math.min(x + 16, innerWidth - c.offsetWidth - 8) + 'px'; c.style.top = Math.max(y - c.offsetHeight - 12, 8) + 'px'; });
map.on('mouseout', () => { const c = $('coords'); if (c) c.textContent = ''; });
map.on('click', e => { if (matchMedia('(hover: hover)').matches) return; if (map.queryRenderedFeatures(e.point, { layers: ['tpts-hit'] }).length) return;
  const el = document.createElement('div'); el.className = 'pop'; pointInfo(e.lngLat.lat, e.lngLat.lng).forEach((t, i) => { const d = document.createElement(i ? 'div' : 'b'); d.textContent = t; el.append(d); });
  infoPop.setLngLat(e.lngLat).setDOMContent(el).addTo(map); });
window.map = map;
/* ---------- Mode nuit : carte marine assombrie (luminosité inversée, teinte gardée), interface en sombre ---------- */
const NIGHT_OWN = { grat5: { 'line-color': '#c9d4df' }, grat1: { 'line-color': '#c9d4df' }, isob: { 'line-color': '#b8c6d4' },
  'isob-lab': { 'text-color': '#c9d4df', 'text-halo-color': '#0e1824' }, isohl: { 'text-halo-color': '#0e1824', 'text-color': ['match', ['get', 'k'], 'A', '#8cc0ff', '#ff8a7a'] }, 'rshort-case': { 'line-color': '#0e1824' }, rshort: { 'line-color': ['match', ['get', 'b'], ...BOATS.flatMap(b => [b.id, b.night]), '#e0b552'] },
  night: { 'fill-color': '#000', 'fill-opacity': .22 }, wxL: { 'raster-opacity': .7 }, wxF: { 'raster-opacity': .7 } };
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };
function parseCol(v) { v = v.trim().toLowerCase(); if (NAMED[v]) return NAMED[v];
  let m = v.match(/^#([0-9a-f]{3,8})$/); if (m) { let h = m[1]; if (h.length <= 4) h = [...h].map(c => c + c).join(''); if (h.length !== 6 && h.length !== 8) return null;
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1); }
  m = v.match(/^rgba?\(([^)]+)\)$/); if (m) { const a = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return a.length >= 3 && a.every(x => !isNaN(x)) ? [a[0], a[1], a[2], a[3] ?? 1] : null; }
  m = v.match(/^hsla?\(([^)]+)\)$/); if (m) { const a = m[1].replace(/%/g, '').split(/[\s,\/]+/).filter(Boolean).map(Number); if (a.length < 3) return null;
    const [h, sa, l] = [a[0] / 360, a[1] / 100, a[2] / 100], q = l < .5 ? l * (1 + sa) : l + sa - l * sa, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3), a[3] ?? 1]; }
  return null; }
function nightCol(v) { const c = parseCol(v); if (!c) return v;
  const [r, g, b] = c.slice(0, 3).map(x => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, sa = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const L = .07 + (1 - l) * .78; sa *= .75; // le clair devient sombre et inversement ; couleurs un peu adoucies
  const C = (1 - Math.abs(2 * L - 1)) * sa, X = C * (1 - Math.abs(h % 2 - 1)), m0 = L - C / 2;
  const [R, G, B] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][Math.floor(h) % 6];
  return `rgba(${Math.round((R + m0) * 255)},${Math.round((G + m0) * 255)},${Math.round((B + m0) * 255)},${+c[3].toFixed(3)})`; }
const walkCol = v => typeof v === 'string' ? nightCol(v) : Array.isArray(v) ? v.map(walkCol) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walkCol(x)])) : v;
let nightBase = null, nightShown = false;
function applyNight() {
  let lys; try { lys = map.getStyle()?.layers; } catch { } if (!lys?.length) return; // style pas encore chargé
  const dark = document.documentElement.classList.contains('dark');
  if (!nightBase) nightBase = lys.filter(l => !(l.id in NIGHT_OWN) && l.paint && !/^(est|track|tpts|arrows|rshort|grat|night|wx|iso)/.test(l.id))
    .map(l => [l.id, Object.entries(l.paint).filter(([k]) => /color/.test(k) && !/shadow|accent/.test(k)).map(([k, v]) => [k, v, walkCol(v)])]).filter(x => x[1].length);
  if (dark === nightShown) return; nightShown = dark;
  for (const [id, props] of nightBase) for (const [k, day, nit] of props) { try { map.setPaintProperty(id, k, dark ? nit : day); } catch { } }
  for (const [id, props] of Object.entries(NIGHT_OWN)) if (map.getLayer(id)) for (const k in props) {
    const day = NIGHT_DAY[id + k] ??= map.getPaintProperty(id, k); map.setPaintProperty(id, k, dark ? props[k] : day); }
}
const NIGHT_DAY = {};
function setDark(d, save) {
  document.documentElement.classList.toggle('dark', d); if (save) localStorage.setItem('ef.dark', d ? '1' : '0');
  $('nightbtn').setAttribute('aria-pressed', d); document.querySelector('meta[name=theme-color]').content = d ? '#0b131c' : '#faf8f4';
  applyNight();
}
$('nightbtn').addEventListener('click', () => setDark(!document.documentElement.classList.contains('dark'), true));
$('nightbtn').setAttribute('aria-pressed', document.documentElement.classList.contains('dark'));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => { if (localStorage.getItem('ef.dark') === null) setDark(e.matches, false); });
map.on('style.load', applyNight);

function icon(name, draw, size = 40) { const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); draw(x, size);
  map.addImage(name, x.getImageData(0, 0, size, size), { pixelRatio: 2 }); }
const SPEED_BUCKETS = [0, 2, 4, 6, 8, 10];

const boatSvg = (moving, fill) => moving
  ? `<svg viewBox="-17 -17 34 34"><path d="M0-13 L8 10 L0 5 L-8 10 Z" fill="${fill}" stroke="#23262a" stroke-width="1.6" stroke-linejoin="round"/></svg>`
  : `<svg viewBox="-17 -17 34 34"><circle r="7" fill="${fill}" stroke="#23262a" stroke-width="1.6"/></svg>`;
// position pendant le replay : flèche claire bordée de la couleur du bateau
const ghostSvg = c => `<svg viewBox="-17 -17 34 34"><path d="M0-13 L8 10 L0 5 L-8 10 Z" fill="#faf8f4" stroke="${c}" stroke-width="2.6" stroke-linejoin="round"/></svg>`;
const EST_COLOR = '#d6336c'; // framboise : distinct des bateaux et de la route
const estSvg = `<svg viewBox="-17 -17 34 34"><path d="M0-13 L8 10 L0 5 L-8 10 Z" fill="${EST_COLOR}" fill-opacity=".92" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const mkLabel = (cls, name) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = '<i></i><span></span>'; el.querySelector('span').textContent = name; return el; };
const divOf = (cls, html) => { const el = document.createElement('div'); el.className = cls; if (html) el.innerHTML = html; return el; };
for (const b of BOATS) { // marqueurs de chaque bateau : position, nom, position du replay, position estimée, départ
  b.el = divOf('boat'); b.mk = new maplibregl.Marker({ element: b.el, rotationAlignment: 'map' }).setLngLat([0, 0]);
  const lbl = divOf('bname'); lbl.textContent = b.name; b.lblMk = new maplibregl.Marker({ element: lbl, anchor: 'bottom', offset: [0, -15] }).setLngLat([0, 0]);
  b.ghostMk = new maplibregl.Marker({ element: divOf('boat ghost', ghostSvg(b.color)), rotationAlignment: 'map' }).setLngLat([0, 0]);
  b.estMk = new maplibregl.Marker({ element: divOf('boat est', estSvg), rotationAlignment: 'map' }).setLngLat([0, 0]);
  b.depMk = null;
}
const DESTS = [...new Map(BOATS.filter(b => b.dest).map(b => [b.dest.name, b.dest])).values()];
const destMks = DESTS.map(d => new maplibregl.Marker({ element: mkLabel('destm', d.name), anchor: 'left', offset: [-6, 0] }).setLngLat([d.lon, d.lat]));
const BCOL = ['match', ['get', 'b'], ...BOATS.flatMap(b => [b.id, b.color]), '#23262a']; // bordure de la trace : couleur du bateau
const SRC = { a: 'AIS', g: 'balise', p: 'départ · position du port' };
const BY_ = id => BY[id] || BOATS[0];

const EMPTY = { type: 'FeatureCollection', features: [] };
const BLANK = (() => { const c = document.createElement('canvas'); c.width = c.height = 1; return c.toDataURL(); })();
const fc = features => ({ type: 'FeatureCollection', features });
let mapReady = false;

map.on('load', () => {
  document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  map.once('idle', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')); // crédits repliés (ⓘ)
  icon('ef-arrow', (x, s) => { x.beginPath(); x.moveTo(s / 2, 4); x.lineTo(s * .74, s * .5); x.lineTo(s * .57, s * .46); x.lineTo(s * .57, s - 4);
    x.lineTo(s * .43, s - 4); x.lineTo(s * .43, s * .46); x.lineTo(s * .26, s * .5); x.closePath();
    x.lineWidth = 3; x.strokeStyle = 'rgba(250,248,244,.85)'; x.stroke(); x.fillStyle = 'rgba(35,38,42,.8)'; x.fill(); });
  SPEED_BUCKETS.forEach(v => icon('ef-chev' + v, (x, s) => { x.beginPath(); x.moveTo(s / 2, 4); x.lineTo(s - 7, s - 6); x.lineTo(s / 2, s * .66); x.lineTo(7, s - 6); x.closePath();
    x.lineWidth = 2.5; x.strokeStyle = '#23262a'; x.stroke(); x.fillStyle = css(rampColor(RAMPS.speed, v + 1)); x.fill(); }, 28));
  // calques météo glissés sous la couche « terres » de la carte marine : ils ne colorent que la mer
  const lys = map.getStyle().layers, underLand = lys.find(l => l.id === 'land_area')?.id || lys[lys.findIndex(l => /^water/.test(l.id)) + 1]?.id;
  for (const g of ['wxL', 'wxF']) {
    map.addSource(g, { type: 'image', url: BLANK, coordinates: [[-62, 33], [-14, 33], [-14, 12], [-62, 12]] });
    map.addLayer({ id: g, type: 'raster', source: g, paint: { 'raster-opacity': 0.55, 'raster-resampling': 'linear', 'raster-fade-duration': 0 }, layout: { visibility: 'none' } }, underLand);
  }
  ['arrows', 'rshort', 'track', 'tpts', 'est'].forEach(id => map.addSource(id, { type: 'geojson', data: EMPTY }));
  map.addLayer({ id: 'est-case', type: 'line', source: 'est', paint: { 'line-color': '#fff', 'line-width': 4, 'line-opacity': .8 }, layout: { 'line-cap': 'round' } });
  map.addLayer({ id: 'est', type: 'line', source: 'est', paint: { 'line-color': EST_COLOR, 'line-width': 2.2, 'line-dasharray': [1.2, 1.4] }, layout: { 'line-cap': 'round' } });
  // quadrillage (5° de loin, 1° de près) et zone de nuit
  map.addSource('grat', { type: 'geojson', data: graticule() }); map.addSource('night', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'night', type: 'fill', source: 'night', paint: { 'fill-color': '#0b1e3a', 'fill-opacity': .16 } });
  map.addLayer({ id: 'grat5', type: 'line', source: 'grat', filter: ['==', ['get', 'm'], 1], paint: { 'line-color': '#23262a', 'line-opacity': .22, 'line-width': .8 } });
  map.addLayer({ id: 'grat1', type: 'line', source: 'grat', minzoom: 6, filter: ['==', ['get', 'm'], 0], paint: { 'line-color': '#23262a', 'line-opacity': .12, 'line-width': .6 } });
  // isobares (tous les 4 hPa) et centres A / D, en mode Pression
  map.addSource('isob', { type: 'geojson', data: EMPTY }); map.addSource('isohl', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'isob', type: 'line', source: 'isob', layout: { visibility: 'none', 'line-join': 'round' }, paint: { 'line-color': '#34465a', 'line-width': ['match', ['%', ['get', 'v'], 20], 0, 1.8, 1.1], 'line-opacity': .85 } });
  map.addLayer({ id: 'isob-lab', type: 'symbol', source: 'isob', layout: { visibility: 'none', 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['to-string', ['get', 'v']],
    'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-keep-upright': true }, paint: { 'text-color': '#34465a', 'text-halo-color': '#faf8f4', 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'isohl', type: 'symbol', source: 'isohl', layout: { visibility: 'none', 'text-field': ['concat', ['get', 'k'], '\n', ['to-string', ['get', 'v']]],
    'text-font': ['Noto Sans SemiBold'], 'text-size': ['match', ['get', 'k'], 'A', 15, 15], 'text-line-height': 1.05, 'text-allow-overlap': true },
    paint: { 'text-color': ['match', ['get', 'k'], 'A', '#1f5fa8', '#c2362f'], 'text-halo-color': '#faf8f4', 'text-halo-width': 1.8 } });
  map.addLayer({ id: 'arrows', type: 'symbol', source: 'arrows', layout: { 'icon-image': 'ef-arrow', 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map',
    'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': .85 }, paint: { 'icon-opacity': .85 } });
  map.addLayer({ id: 'rshort-case', type: 'line', source: 'rshort', paint: { 'line-color': '#faf8f4', 'line-width': 5 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
  map.addLayer({ id: 'rshort', type: 'line', source: 'rshort', paint: { 'line-color': BCOL, 'line-width': 2.5, 'line-dasharray': [2, 1.6] }, layout: { 'line-join': 'round' } });
  map.addLayer({ id: 'track-case', type: 'line', source: 'track', paint: { 'line-color': BCOL, 'line-width': 6 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
  map.addLayer({ id: 'track', type: 'line', source: 'track', paint: { 'line-color': speedExpr, 'line-width': 3.5 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
  map.addLayer({ id: 'tpts-dot', type: 'circle', source: 'tpts', filter: ['!', ['has', 'cog']], minzoom: 9,
    paint: { 'circle-radius': 3.5, 'circle-color': speedExpr, 'circle-stroke-color': BCOL, 'circle-stroke-width': 1.4 } });
  map.addLayer({ id: 'tpts', type: 'symbol', source: 'tpts', filter: ['has', 'cog'], minzoom: 9,
    layout: { 'icon-image': ['step', ['get', 'sog'], 'ef-chev0', 2, 'ef-chev2', 4, 'ef-chev4', 6, 'ef-chev6', 8, 'ef-chev8', 10, 'ef-chev10'], 'icon-rotate': ['get', 'cog'],
      'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, .7, 14, 1.1] } });
  map.addLayer({ id: 'tpts-hit', type: 'circle', source: 'tpts', paint: { 'circle-radius': 10, 'circle-opacity': 0 } });
  map.on('click', 'tpts-hit', e => { const p = e.features[0].properties, el = document.createElement('div'); el.className = 'pop';
    const b = document.createElement('b'); b.textContent = `${BY_(p.b).name} · ${fdt(p.t)}`; const d = document.createElement('div');
    d.textContent = p.src === 'p' ? SRC.p : `${fsp(p.sog)} · ${p.cog != null && p.sog >= .5 ? Math.round(p.cog) + '°' : '—'} · ${SRC[p.src]}`;
    el.append(b, d); $('coords').textContent = ''; infoPop.setLngLat(e.lngLat).setDOMContent(el).addTo(map); });
  map.on('mouseenter', 'tpts-hit', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'tpts-hit', () => map.getCanvas().style.cursor = '');
  destMks.forEach(m => m.addTo(map));
  if (nightShown) { nightShown = false; applyNight(); } else applyNight();
  mapReady = true; if (BOATS.some(b => b.S)) { drawMapData(); drawEstimate(); focusBoats(false); setT(T, true); if (wxMode !== 'off') flowStart(); }
});

function drawMapData() {
  if (!mapReady) return;
  const segs = [], pts = [], routes = [];
  for (const b of BOATS) { const L = b.TRACK;
    for (let i = 1; i < L.length; i++) segs.push({ type: 'Feature', properties: { sog: L[i].sog, b: b.id }, geometry: { type: 'LineString', coordinates: [[L[i - 1].lon, L[i - 1].lat], [L[i].lon, L[i].lat]] } });
    L.forEach(p => pts.push({ type: 'Feature', properties: { b: b.id, t: p.t, sog: p.sog, src: p.src, ...(p.cog != null && p.sog >= .5 ? { cog: p.cog } : {}) }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }));
    const rc = routeLine(b); if (rc.length > 1) routes.push({ type: 'Feature', properties: { b: b.id }, geometry: { type: 'LineString', coordinates: rc } });
    if (!b.S) continue;
    const last = b.S.last, moving = last.sog >= .5;
    b.el.innerHTML = boatSvg(moving, b.color); b.mk.setLngLat([last.lon, last.lat]).setRotation(moving && last.cog != null ? last.cog : 0); if (!b.mk._map) b.mk.addTo(map);
    b.lblMk.setLngLat([last.lon, last.lat]); if (!b.lblMk._map) b.lblMk.addTo(map);
    if (!b.depMk) { const d = L[0]; const left = b.depSide === 'left'; b.depMk = new maplibregl.Marker({ element: mkLabel(left ? 'destm depl' : 'destm dep', b.departName), anchor: left ? 'left' : 'right', offset: [left ? -6 : 6, 0] }).setLngLat([d.lon, d.lat]).addTo(map); }
  }
  map.getSource('track').setData(fc(segs)); map.getSource('tpts').setData(fc(pts)); map.getSource('rshort').setData(fc(routes));
  if (!declutter.on) { map.on('move', declutter); declutter.on = true; } declutter();
}
// vue éloignée : le nom d'un port de départ s'efface tant que le nom d'un bateau le recouvre
function declutter() {
  const boxes = BOATS.filter(b => b.lblMk._map).map(b => b.lblMk.getElement().getBoundingClientRect());
  for (const b of BOATS) { const sp = b.depMk?.getElement().querySelector('span'); if (!sp) continue; const r = sp.getBoundingClientRect();
    sp.style.visibility = boxes.some(o => r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom) ? 'hidden' : ''; }
}
/* Position estimée : depuis le dernier point reçu, à la vitesse et au cap moyens récents.
   Recalée à chaque nouveau point (balise toutes les 4 h, AIS dès qu'il capte). Pas d'estimation au-delà de 24 h. */
function estimate(b, now) {
  if (!b.S) return null; const L = b.TRACK, last = b.S.last, dt = (now - last.t) / H; if (dt < 1 / 60 || dt > 24) return null;
  const prev = L.length > 1 ? L[L.length - 2] : null;
  // cap : celui du dernier point reçu (sinon la direction entre les deux derniers points)
  let cog = last.cog != null && last.sog >= .5 ? last.cog : (prev ? brg(prev, last) : null);
  // vitesse : moyenne des 15 dernières minutes si l'AIS est dense, sinon entre les deux derniers points, sinon la vitesse du dernier point
  let sog = last.sog, w = L.filter(p => p.t >= last.t - 15 * 60e3);
  if (w.length >= 3) { let d = 0; for (let k = 1; k < w.length; k++) d += nm(w[k - 1], w[k]); sog = d / ((last.t - w[0].t) / H); }
  else if (prev && last.t - prev.t > 10 * 60e3) sog = nm(prev, last) / ((last.t - prev.t) / H);
  if (!sog || sog < .5 || cog == null) return null;
  return { ...move(last, cog, sog * dt), sog, cog, from: last.t };
}
function drawEstimate() {
  const now = Date.now(), lines = [];
  for (const b of BOATS) { const e = estimate(b, now), row = $(`estrow-${b.id}`), val = $(`estval-${b.id}`);
    if (row) row.hidden = val.hidden = !e;
    if (!e) { b.estMk.remove(); continue; }
    if (mapReady) { b.estMk.setLngLat([e.lon, e.lat]).setRotation(e.cog); if (!b.estMk._map) b.estMk.addTo(map); }
    lines.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[b.S.last.lon, b.S.last.lat], [e.lon, e.lat]] } });
    if (val) { val.textContent = ''; const key = document.createElement('i'); key.style.cssText = `background:${EST_COLOR};width:9px;height:9px;border-radius:50%`;
      val.append(key, `${dm(e)} · à ${fHM.format(now)} · ${fsp(e.sog)} au ${Math.round(e.cog)}° depuis le point de ${fHM.format(e.from)}`); }
  }
  if (mapReady) map.getSource('est')?.setData(fc(lines));
}
setInterval(drawEstimate, 5000);
// décompte jusqu'à la prochaine position attendue de chaque balise : dernier point + intervalle mesuré sur ses propres points (4 h par défaut)
for (const b of BOATS) { const r = document.createElement('div'); r.className = 'nrow'; r.id = `next-${b.id}`; r.hidden = true;
  r.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="bg" cx="10" cy="10" r="8"/><circle class="fg" cx="10" cy="10" r="8"/></svg><span></span>';
  r.querySelector('.fg').style.stroke = b.color; $('next').append(r); }
function tickNext() {
  const now = Date.now(), small = body.classList.contains('sheet'); let any = false;
  for (const b of BOATS) { const row = $(`next-${b.id}`), g = b.TRACK.filter(p => p.src === 'g');
    if (!g.length) { row.hidden = true; continue; } row.hidden = false; any = true;
    const iv = (b.S && b.S.interval) || 4 * H, next = g[g.length - 1].t + iv + 30e3; // +30 s : le point met une demi-minute à arriver chez Garmin
    const rem = next - now, frac = Math.min(1, Math.max(0, 1 - rem / iv));
    row.querySelector('.fg').style.strokeDashoffset = (50.27 * (1 - frac)).toFixed(2);
    const t = row.querySelector('span'), bEl = document.createElement('b'); t.textContent = '';
    if (rem > 0) { const totm = Math.ceil(rem / 60e3), hh = Math.floor(totm / 60), mm = String(totm % 60).padStart(2, '0'); // minutes arrondies au-dessus : jamais « 0 h 00 »
      bEl.textContent = small ? `${hh} h ${mm}` : `${hh} h ${mm} min`; t.append(`${b.name} · ${small ? 'dans ' : 'mise à jour dans '}`, bEl); }
    else { bEl.textContent = fHM.format(next); t.append(`${b.name} · ${small ? 'attendue ' : 'mise à jour attendue à '}`, bEl); }
  }
  $('next').hidden = !any;
}
setInterval(tickNext, 1000);
// cadrage sur une zone : la marge du panneau laissée par un recentrage précédent s'ajouterait à celle-ci (carte trop dézoomée)
function fitPad(bb, opts) { const p = pad(); map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 }); map.fitBounds(bb, { ...opts, padding: p }); }
// à l'ouverture et avec le bouton « recentrer » : les deux bateaux dans l'écran
function focusBoats(anim) { const ps = BOATS.filter(b => b.S).map(b => estimate(b, Date.now()) || b.S.last); if (!ps.length) return;
  if (ps.length === 1) { map.easeTo({ center: [ps[0].lon, ps[0].lat], zoom: 9.5, padding: pad(), duration: anim ? 700 : 0 }); return; }
  const bb = new maplibregl.LngLatBounds(); ps.forEach(p => bb.extend([p.lon, p.lat])); fitPad(bb, { duration: anim ? 700 : 0, maxZoom: 9.5 }); }
function focusOne(b, anim = true) { if (!b?.S) return; const e = estimate(b, Date.now()) || b.S.last;
  map.easeTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 9.5), padding: pad(), duration: anim ? 700 : 0 }); }
function overview(anim) { const bb = new maplibregl.LngLatBounds(); let n = 0;
  for (const b of BOATS) { b.TRACK.forEach(p => { bb.extend([p.lon, p.lat]); n++; }); routeLine(b).forEach(c => bb.extend(c)); if (b.dest) bb.extend([b.dest.lon, b.dest.lat]); }
  if (n) fitPad(bb, { duration: anim ? 700 : 0, maxZoom: 9 }); }

/* ---------- Calques météo (rendu d'une grille en projection Mercator) ---------- */
let wxMode = localStorage.getItem('ef.wxmode') || 'off', wxKey = '';
if (wxMode === 'wave') wxMode = 'swell'; // ancien choix « Vagues » mémorisé
const MARINE = m => m === 'swell' || m === 'current';      // champs de l'API marine (vagues, houle, eau, courants)
const FLOWMODES = ['wind', 'swell', 'current'];               // calques animés en particules
function gridImage(g, mode, t, hole) {
  const ti = Math.min(Math.max(Math.round((t / 1000 - g.t0) / g.dt), 0), (MARINE(mode) ? g.ntw : g.nt) - 1);
  const ppd = g.dlat <= .1 ? 120 : g.dlat < 1 ? 64 : 16, W = Math.round((g.lon1 - g.lon0) * ppd), yN = merc(g.lat1), yS = merc(g.lat0);
  const Hh = Math.round(W * (yN - yS) / rad(g.lon1 - g.lon0));
  const c = document.createElement('canvas'); c.width = W; c.height = Hh; const ctx = c.getContext('2d'), img = ctx.createImageData(W, Hh), px = img.data;
  const ramp = RAMPS[mode];
  for (let y = 0; y < Hh; y++) {
    const lat = imerc(yN - (y + .5) / Hh * (yN - yS)), fy = Math.min(Math.max((lat - g.lat0) / g.dlat, 0), g.nlat - 1.001);
    for (let x = 0; x < W; x++) {
      const fx = Math.min(Math.max((x + .5) / W * (g.nlon - 1), 0), g.nlon - 1.001); let v;
      const lonP = g.lon0 + fx * g.dlon, FE = .3; // fondu de 0,3° sur les bords de la grille fine
      if (hole && lat > hole.lat0 + FE && lat < hole.lat1 - FE && lonP > hole.lon0 + FE && lonP < hole.lon1 - FE) continue;
      const alpha = g.dlat <= .1 ? Math.max(0, Math.min(1, Math.min(lat - g.lat0, g.lat1 - lat, lonP - g.lon0, g.lon1 - lonP) / FE)) * 255 : 255;
      let a2 = 1;
      if (mode === 'wind') { const u = bil(g, g.U, ti, fy, fx), w = bil(g, g.V, ti, fy, fx); v = Math.hypot(u, w); }
      else if (mode === 'current') { if (!g.CU) continue; const u = bil(g, g.CU, ti, fy, fx), w = bil(g, g.CV, ti, fy, fx); if (isNaN(u) || isNaN(w)) continue; v = Math.hypot(u, w); }
      else if (mode === 'rain') { if (!g.pr) continue; const p = bil(g, g.pr, ti, fy, fx), c = bil(g, g.cc, ti, fy, fx); if (p < 0) continue;
        v = p / 10 / (g.dt / 3600); if (v < .1) { v = 0; a2 = Math.max(0, c) / 100 * .85; } } // pas de pluie : voile gris selon les nuages
      else if (mode === 'pressure') { if (!g.ps) continue; v = bil(g, g.ps, ti, fy, fx); if (v < 0) continue; v = v / 10 + 900; }
      else { const A = mode === 'swell' ? g.sh : g.wh; if (!A) continue; v = bil(g, A, ti, fy, fx); if (v < 0) continue; v /= 10; }
      const col = rampColor(ramp, v), o = (y * W + x) * 4; px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2]; px[o + 3] = alpha * a2;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { url: c.toDataURL(), coordinates: [[g.lon0, g.lat1], [g.lon1, g.lat1], [g.lon1, g.lat0], [g.lon0, g.lat0]], ti };
}
function arrows(mode, t) { // une flèche tous les ~70 px à l'écran, valeur interpolée au point
  const feats = [], L = METEO.grids.large, c = map.getCanvas(), W = c.clientWidth, Hh = c.clientHeight, step = 70;
  for (let y = step / 2; y < Hh; y += step) for (let x = step / 2; x < W; x += step) {
    const ll = map.unproject([x, y]); if (!inGrid(L, ll.lat, ll.lng)) continue;
    const w = sample(ll.lat, ll.lng, t); if (!w) continue;
    const dir = mode === 'wind' ? w.twd : w.waved; if (dir == null || (mode === 'wave' && w.wave == null)) continue;
    feats.push({ type: 'Feature', properties: { rot: (dir + 180) % 360 }, geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] } });
  }
  return { type: 'FeatureCollection', features: feats };
}
/* Isobares : pression de la grille large affinée ×4 (bilinéaire), courbes de niveau tous les 4 hPa (carrés marchants), centres A / D */
function isobars(t) {
  const g = METEO?.grids?.large; if (!g?.ps) return null;
  const ti = Math.min(Math.max(Math.round((t / 1000 - g.t0) / g.dt), 0), g.nt - 1), K = 4, NY = (g.nlat - 1) * K + 1, NX = (g.nlon - 1) * K + 1;
  const P = new Float32Array(NY * NX); let lo = 1e9, hi = -1e9;
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) { const v = bil(g, g.ps, ti, Math.min(y / K, g.nlat - 1.001), Math.min(x / K, g.nlon - 1.001));
    const p = v < 0 ? NaN : v / 10 + 900; P[y * NX + x] = p; if (p < lo) lo = p; if (p > hi) hi = p; }
  const ll = (y, x) => [+(g.lon0 + x / K * g.dlon).toFixed(4), +(g.lat0 + y / K * g.dlat).toFixed(4)];
  const feats = [];
  for (let L = Math.ceil(lo / 4) * 4; L <= hi; L += 4) {
    const segs = [], E = (y1, x1, y2, x2) => { // point du niveau L sur l'arête (toujours calculé dans le même sens : extrémités identiques entre cellules voisines)
      if (y2 < y1 || (y2 === y1 && x2 < x1)) [y1, x1, y2, x2] = [y2, x2, y1, x1];
      const a = P[y1 * NX + x1], b = P[y2 * NX + x2], f = (L - a) / (b - a); return ll(y1 + (y2 - y1) * f, x1 + (x2 - x1) * f); };
    for (let y = 0; y < NY - 1; y++) for (let x = 0; x < NX - 1; x++) {
      const a = P[y * NX + x], b = P[y * NX + x + 1], c = P[(y + 1) * NX + x + 1], d = P[(y + 1) * NX + x]; if ([a, b, c, d].some(isNaN)) continue;
      const k = (a > L ? 1 : 0) | (b > L ? 2 : 0) | (c > L ? 4 : 0) | (d > L ? 8 : 0); if (k === 0 || k === 15) continue;
      const S = () => E(y, x, y, x + 1), R = () => E(y, x + 1, y + 1, x + 1), N = () => E(y + 1, x, y + 1, x + 1), W = () => E(y, x, y + 1, x);
      const mid = (a + b + c + d) / 4 > L;
      switch (k) { case 1: case 14: segs.push([S(), W()]); break; case 2: case 13: segs.push([S(), R()]); break; case 3: case 12: segs.push([W(), R()]); break;
        case 4: case 11: segs.push([R(), N()]); break; case 6: case 9: segs.push([S(), N()]); break; case 7: case 8: segs.push([W(), N()]); break;
        case 5: if (mid) { segs.push([S(), R()], [W(), N()]); } else { segs.push([S(), W()], [R(), N()]); } break;
        case 10: if (mid) { segs.push([S(), W()], [R(), N()]); } else { segs.push([S(), R()], [W(), N()]); } break; }
    }
    // segments raccordés en lignes (pour que les étiquettes suivent la courbe)
    const key = p => p[0] + ',' + p[1], ends = new Map(), used = new Uint8Array(segs.length);
    segs.forEach((s, i) => s.forEach(p => { const k2 = key(p); if (!ends.has(k2)) ends.set(k2, []); ends.get(k2).push(i); }));
    for (let i = 0; i < segs.length; i++) { if (used[i]) continue; used[i] = 1; const line = [...segs[i]];
      for (const atEnd of [true, false]) for (;;) { const p = atEnd ? line[line.length - 1] : line[0], j = (ends.get(key(p)) || []).find(j => !used[j]); if (j == null) break;
        used[j] = 1; const q = key(segs[j][0]) === key(p) ? segs[j][1] : segs[j][0]; if (atEnd) line.push(q); else line.unshift(q); }
      if (line.length > 3) feats.push({ type: 'Feature', properties: { v: L }, geometry: { type: 'LineString', coordinates: line } }); }
  }
  // centres : extremum sur la grille d'origine (voisinage de 2 mailles), hors des bords
  const hl = [], at = (i, j) => { const v = g.ps[ti * g.n + i * g.nlon + j]; return v < 0 ? NaN : v / 10 + 900; };
  for (let i = 2; i < g.nlat - 2; i++) for (let j = 2; j < g.nlon - 2; j++) { const v = at(i, j); if (isNaN(v)) continue; let mx = true, mn = true;
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) { if (!di && !dj) continue; const w = at(i + di, j + dj); if (!(v > w)) mx = false; if (!(v < w)) mn = false; }
    if ((mx && v >= 1016) || (mn && v <= 1012)) hl.push({ type: 'Feature', properties: { k: mx ? 'A' : 'D', v: Math.round(v) }, geometry: { type: 'Point', coordinates: [g.lon0 + j * g.dlon, g.lat0 + i * g.dlat] } }); }
  // un seul centre par zone (8°) : le plus marqué
  hl.sort((a, b) => Math.abs(b.properties.v - 1013) - Math.abs(a.properties.v - 1013));
  const keep = hl.filter((f, i) => !hl.slice(0, i).some(o => o.properties.k === f.properties.k && Math.hypot(o.geometry.coordinates[0] - f.geometry.coordinates[0], o.geometry.coordinates[1] - f.geometry.coordinates[1]) < 8));
  return { lines: { type: 'FeatureCollection', features: feats }, hl: { type: 'FeatureCollection', features: keep } };
}
function graticule() { const f = [];
  for (let lon = -80; lon <= 0; lon++) f.push({ type: 'Feature', properties: { m: lon % 5 === 0 ? 1 : 0 }, geometry: { type: 'LineString', coordinates: [[lon, 0], [lon, 50]] } });
  for (let lat = 0; lat <= 50; lat++) f.push({ type: 'Feature', properties: { m: lat % 5 === 0 ? 1 : 0 }, geometry: { type: 'LineString', coordinates: [[-80, lat], [0, lat]] } });
  return { type: 'FeatureCollection', features: f }; }
function nightPoly(t) { // zone de nuit à l'instant t (position du soleil, approximation à ~0,5°)
  const d = new Date(t), jd = t / 864e5 + 2440587.5, n = jd - 2451545, L = (280.46 + .9856474 * n) % 360, g = rad((357.528 + .9856003 * n) % 360);
  const lam = rad(L + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)), eps = rad(23.439 - 4e-7 * n), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), gmst = (280.46061837 + 360.98564736629 * n) % 360, sunLon = ((deg(ra) - gmst + 540) % 360) - 180;
  const pts = []; for (let lon = -180; lon <= 180; lon += 2) pts.push([lon, deg(Math.atan(-Math.cos(rad(lon - sunLon)) / Math.tan(dec)))]);
  const pole = dec > 0 ? -89.9 : 89.9; pts.push([180, pole], [-180, pole], pts[0]);
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] } }; }
function drawWx(t) {
  if (!mapReady || !METEO) return;
  const on = wxMode !== 'off';
  ['wxL', 'wxF'].forEach(id => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  map.setLayoutProperty('arrows', 'visibility', 'none'); // les particules animées remplacent les flèches
  ['isob', 'isob-lab', 'isohl'].forEach(id => map.setLayoutProperty(id, 'visibility', wxMode === 'pressure' ? 'visible' : 'none'));
  $('scale').hidden = !on;
  if (!on) return;
  const L = METEO.grids.large, F = METEO.grids.fine, step = Math.round((t / 1000 - L.t0) / L.dt);
  const fstep = F ? Math.round((t / 1000 - F.t0) / F.dt) : 0, key = `${wxMode}|${step}|${t <= (F?.tEnd || 0) ? fstep : ''}`; if (key === wxKey) return; wxKey = key;
  const fineOn = F && t <= F.tEnd && (!MARINE(wxMode) || t <= F.tEndW) && (wxMode !== 'swell' || F.sh) && (wxMode !== 'current' || F.CU) && (wxMode !== 'rain' || F.pr) && (wxMode !== 'pressure' || F.ps);
  const li = gridImage(L, wxMode, t, fineOn ? F : null); map.getSource('wxL').updateImage({ url: li.url, coordinates: li.coordinates });
  if (fineOn) { const fi = gridImage(F, wxMode, t); map.getSource('wxF').updateImage({ url: fi.url, coordinates: fi.coordinates }); map.setLayoutProperty('wxF', 'visibility', 'visible'); }
  else map.setLayoutProperty('wxF', 'visibility', 'none');
  if (wxMode === 'pressure') { const iso = isobars(t); map.getSource('isob').setData(iso?.lines || EMPTY); map.getSource('isohl').setData(iso?.hl || EMPTY); }
  if (FLOW.on) flowField();
  drawScale();
}
function drawScale() { // légende de couleurs du calque, dans l'unité choisie
  if (wxMode === 'off') return; const r = RAMPS[wxMode], mn = r.min || 0, span = r.max - mn, km = UNITS === 'km' && r.ticksKm;
  $('scaleu').textContent = km ? 'km/h' : r.unit;
  $('scalebar').style.background = `linear-gradient(90deg,${r.stops.filter(s => s[0] <= r.max).map(([v, c]) => `${css(c)} ${(v - mn) / span * 100}%`).join(',')})`;
  $('scaleticks').innerHTML = ''; (km ? r.ticksKm.map(k => [k / KM, k]) : r.ticks.map(v => [v, v])).forEach(([v, lab]) => { const s = document.createElement('span');
    s.style.left = ((v - mn) / span * 100) + '%'; s.textContent = f1.format(lab).replace(/,0$/, ''); $('scaleticks').append(s); });
}
/* ---------- Vent animé : particules qui suivent le vent (mode Vent) ---------- */
const FLOW = { el: null, ctx: null, parts: [], field: null, raf: 0, on: false, dpr: 1 };
// côtes (Natural Earth) pour empêcher les particules de passer sur les terres
let LANDP = null; json('../land.json').then(d => { if (d) LANDP = d.polygons.map(r => { const xs = r.map(c => c[0]), ys = r.map(c => c[1]);
  return { r, w: Math.min(...xs), e: Math.max(...xs), s: Math.min(...ys), n: Math.max(...ys) }; }); });
function onLand(lat, lon) { if (!LANDP) return false; for (const P of LANDP) { if (lon < P.w || lon > P.e || lat < P.s || lat > P.n) continue;
  let ins = false; const r = P.r; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) ins = !ins; } if (ins) return true; } return false; }
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function flowInit() {
  if (FLOW.el) return; const el = document.createElement('canvas'); el.className = 'flow';
  el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  map.getCanvas().after(el); FLOW.el = el; FLOW.ctx = el.getContext('2d'); flowResize();
}
function flowResize() { if (!FLOW.el) return; const r = map.getCanvas().getBoundingClientRect(); FLOW.dpr = Math.min(devicePixelRatio || 1, 2);
  FLOW.el.width = Math.round(r.width * FLOW.dpr); FLOW.el.height = Math.round(r.height * FLOW.dpr); FLOW.w = r.width; FLOW.h = r.height; }
// vecteur affiché par les particules : vent (vers où il souffle, en nœuds) ; vagues et houle (sens de propagation, vitesse ∝ période)
function flowVec(w) { let dir, spd;
  if (wxMode === 'wind') { dir = w.twd; spd = w.tws; }
  else if (wxMode === 'wave') { if (w.wave == null) return null; dir = w.waved; spd = w.wavep * 1.2; }
  else if (wxMode === 'current') { if (w.cur == null) return null; const d = rad(w.curd), s = w.cur * 22; return [s * Math.sin(d), s * Math.cos(d)]; } // vers où il porte
  else { if (w.swell == null) return null; dir = w.swelld; spd = w.swellp * 1.2; }
  const d = rad(dir); return [-spd * Math.sin(d), -spd * Math.cos(d)]; }
function flowField() { // champ sur une grille d'écran de 16 px (mer seulement)
  if (!METEO || !FLOW.el) return; const s = 16, cols = Math.ceil(FLOW.w / s) + 1, rows = Math.ceil(FLOW.h / s) + 1, L = METEO.grids.large;
  const U = new Float32Array(cols * rows), V = new Float32Array(cols * rows), ok = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const ll = map.unproject([c * s, r * s]); if (!inGrid(L, ll.lat, ll.lng)) continue;
    if (onLand(ll.lat, ll.lng)) continue; const w = sample(ll.lat, ll.lng, T); if (!w || w.wave == null) continue; // terre : pas de particule
    const vec = flowVec(w); if (!vec) continue; const k = r * cols + c; U[k] = vec[0]; V[k] = vec[1]; ok[k] = 1;
  }
  FLOW.field = { s, cols, rows, U, V, ok };
}
function flowAt(x, y) { const f = FLOW.field; if (!f) return null; const c = x / f.s, r = y / f.s, c0 = Math.floor(c), r0 = Math.floor(r);
  if (c0 < 0 || r0 < 0 || c0 >= f.cols - 1 || r0 >= f.rows - 1) return null; const k = r0 * f.cols + c0;
  if (!f.ok[k] || !f.ok[k + 1] || !f.ok[k + f.cols] || !f.ok[k + f.cols + 1]) return null; const a = c - c0, b = r - r0;
  const bl = A => (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + f.cols] * (1 - a) + A[k + f.cols + 1] * a) * b; return [bl(f.U), bl(f.V)]; }
function flowSeed(p) { p.x = Math.random() * FLOW.w; p.y = Math.random() * FLOW.h; p.age = 0; p.max = 40 + Math.random() * 70; return p; }
function flowFrame() {
  if (!FLOW.on) return; const ctx = FLOW.ctx, d = FLOW.dpr, W = FLOW.el.width, Hh = FLOW.el.height;
  const sea = wxMode !== 'wind';
  ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = `rgba(0,0,0,${sea ? .95 : .92})`; ctx.fillRect(0, 0, W, Hh);
  ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = sea ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.85)'; ctx.lineWidth = (sea ? 1.8 : 1.1) * d; ctx.lineCap = 'round'; ctx.beginPath();
  for (const p of FLOW.parts) {
    const v = p.age < p.max ? flowAt(p.x, p.y) : null; if (!v) { flowSeed(p); continue; }
    const nx = p.x + v[0] * 0.09, ny = p.y - v[1] * 0.09; ctx.moveTo(p.x * d, p.y * d); ctx.lineTo(nx * d, ny * d); p.x = nx; p.y = ny; p.age++;
  }
  ctx.stroke(); FLOW.raf = requestAnimationFrame(flowFrame);
}
function flowStart() { if (reduceMotion || !mapReady || !METEO || !FLOWMODES.includes(wxMode)) return; flowInit(); flowField();
  const n = Math.min(2600, Math.round(FLOW.w * FLOW.h / 380)); FLOW.parts = Array.from({ length: n }, () => flowSeed({}));
  if (!FLOW.on) { FLOW.on = true; FLOW.raf = requestAnimationFrame(flowFrame); } }
function flowStop() { FLOW.on = false; cancelAnimationFrame(FLOW.raf); if (FLOW.ctx) FLOW.ctx.clearRect(0, 0, FLOW.el.width, FLOW.el.height); }
map.on('movestart', () => { if (FLOW.on) { flowStop(); FLOW.wasOn = true; } });
map.on('moveend', () => { if (FLOW.wasOn && FLOWMODES.includes(wxMode)) { FLOW.wasOn = false; flowStart(); } });
map.on('resize', () => { flowResize(); if (FLOW.on) flowStart(); });

function setWxMode(m) {
  wxMode = m; localStorage.setItem('ef.wxmode', m); wxKey = '';
  $('wxbtn').setAttribute('aria-pressed', String(m !== 'off'));
  document.querySelectorAll('#wxseg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.wx === m)));
  drawWx(T); drawWxPanel();
  if (FLOWMODES.includes(m)) flowStart(); else flowStop();
}
$('wxbtn').addEventListener('click', () => { const seg = $('wxseg');
  if (wxMode === 'off') { seg.hidden = false; setWxMode('wind'); } else if (!seg.hidden) { seg.hidden = true; setWxMode('off'); } else seg.hidden = false; });
document.querySelectorAll('#wxseg button').forEach(b => b.addEventListener('click', () => setWxMode(b.dataset.wx)));

/* ---------- Frise : replay des deux traces, du premier départ à maintenant ---------- */
let T = Date.now(), NOW = Date.now(), anim = null, nightT = 0;
let follow = true; // la frise suit l'heure qui passe, sauf si on la déplace ou qu'on rejoue les traces
const tRange = () => { const ts = BOATS.filter(has).map(b => b.TRACK[0].t), t0 = ts.length ? Math.min(...ts) : NOW; return [t0, Math.max(Date.now(), t0 + 60e3)]; };
// position d'un bateau à l'instant t : ni avant son départ, ni inventée dans le futur
function posAt(b, t) { const L = b.TRACK; if (!L.length || t < L[0].t || t > L[L.length - 1].t) return null; return along(L, t); }
const boatAt = (b, t) => b.S ? (posAt(b, t) || (t < b.TRACK[0].t ? b.TRACK[0] : b.S.last)) : null; // pour la météo : point de départ avant, dernier point après
function setT(t, force) {
  const [a, c] = tRange(); T = Math.min(Math.max(t, a), c);
  $('slider').value = Math.round((T - a) / (c - a) * 10000);
  document.documentElement.style.setProperty('--now', `${(T - a) / (c - a) * 100}%`);
  const live = Date.now() - T < 2 * 60e3, sp = [];
  for (const b of BOATS) { const p = posAt(b, T);
    if (live || !p) b.ghostMk.remove(); else { b.ghostMk.setLngLat([p.lon, p.lat]).setRotation(p.hdg ?? p.cog ?? 0); if (mapReady && !b.ghostMk._map) b.ghostMk.addTo(map); }
    if (p && !live) sp.push(`${b.name} ${fsp(p.sog || 0)}`); }
  if (mapReady && map.getSource('night') && Math.abs((nightT || 0) - T) > 10 * 60e3) { nightT = T; map.getSource('night').setData(nightPoly(T)); }
  const lab = $('tllabel'); lab.textContent = '';
  const bEl = document.createElement('b'); bEl.textContent = `${fW.format(T)} ${fHM.format(T)}`;
  lab.append(bEl, ` · ${live ? 'maintenant' : 'trace réelle'}${sp.length ? ' · ' + sp.join(' · ') : ''}`);
  drawWx(T); drawWxPanel();
}
$('slider').addEventListener('input', e => { stop(); follow = e.target.value >= 9980; const [a, b] = tRange(); setT(follow ? Date.now() : a + (b - a) * e.target.value / 10000); });
function stop() { if (anim) cancelAnimationFrame(anim.raf); anim = null; $('play').setAttribute('aria-pressed', 'false'); $('playicon').setAttribute('d', 'M7 5l12 7-12 7z'); }
// lecture à la vitesse choisie (1 = temps réel) jusqu'à maintenant
const speed = () => Number($('speed').value) || 60;
function run(from) { stop(); follow = false; let prev = performance.now(); setT(from);
  anim = { raf: 0 }; $('play').setAttribute('aria-pressed', 'true'); $('playicon').setAttribute('d', 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z');
  const tick = now => { if (!anim) return; const nt = T + speed() * (now - prev); prev = now; if (nt >= Date.now()) { follow = true; setT(Date.now()); stop(); return; } setT(nt); anim.raf = requestAnimationFrame(tick); };
  anim.raf = requestAnimationFrame(tick); }
$('play').addEventListener('click', () => { if (anim) return stop(); const [a, b] = tRange(); run(b - T < 2 * 60e3 ? a : T); }); // lecture jusqu'à maintenant
$('speed').addEventListener('change', () => localStorage.setItem('ef.speed', $('speed').value));
if (localStorage.getItem('ef.speed')) $('speed').value = localStorage.getItem('ef.speed');
$('replay').addEventListener('click', () => { const [a] = tRange(), bb = new maplibregl.LngLatBounds(); let n = 0;
  BOATS.forEach(b => b.TRACK.forEach(p => { bb.extend([p.lon, p.lat]); n++; })); if (n) fitPad(bb, { duration: 0, maxZoom: 13 }); run(a); });

/* ---------- Panneau : une colonne par bateau ---------- */
const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const bhead = b => { const h = mk('div', 'bh', b.name); h.style.setProperty('--bc', b.color); return h; };
const ICON = { // icônes des lignes « Position », comme sur la page principale
  pos: '<path d="M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  src: '<path d="M12 13v8"/><path d="M8.5 9.5a5 5 0 0 1 7 0"/><path d="M5.6 6.6a9 9 0 0 1 12.8 0"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  dep: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14"/><path d="M5 13a7 7 0 0 0 14 0"/><path d="M9 11h6"/>',
};
function kvRow(dl, k, v, icon) { const dt = mk('dt'); if (icon) dt.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${ICON[icon]}</svg>`;
  dt.append(k); const dd = mk('dd'); if (v instanceof Node) dd.append(v); else dd.textContent = v; dl.append(dt, dd); return [dt, dd]; }
// tableau côte à côte : rows = [libellé, précision du libellé, b => valeur ou [valeur, précision]]
function cmpTable(tb, boats, rows) {
  tb.textContent = ''; const thead = mk('thead'), tr = mk('tr'); tr.append(mk('th'));
  boats.forEach(b => { const th = mk('th'), s = mk('span', null, b.name); s.style.setProperty('--bc', b.color); th.append(s); tr.append(th); });
  thead.append(tr); const tbody = mk('tbody');
  for (const [k, sub, f] of rows) { const r = mk('tr'), td0 = mk('td', null, k); if (sub) td0.append(mk('small', null, sub)); r.append(td0);
    boats.forEach(b => { const v = f(b), td = mk('td'); if (Array.isArray(v)) { td.append(v[0] ?? '—'); if (v[1]) td.append(mk('small', null, v[1])); } else td.textContent = v ?? '—'; r.append(td); });
    tbody.append(r); }
  tb.append(thead, tbody);
}
function drawWxPanel() { // météo du modèle à la position de chaque bateau, à l'instant de la frise
  if (!METEO) return; const boats = BOATS.filter(b => b.S), W = new Map();
  for (const b of boats) { const p = boatAt(b, T), s = p && sample(p.lat, p.lon, T); if (s) W.set(b, s); }
  if (!W.size) return; $('wx').hidden = false;
  $('wxh').textContent = `Météo aux bateaux · ${fdt(T)}`;
  const w = b => W.get(b), any = k => [...W.values()].some(x => x[k] != null);
  const rows = [['Vent', null, b => w(b) && `${fsp(w(b).tws, 0)} · ${card(w(b).twd)} (${Math.round(w(b).twd)}°)`],
    ['Rafales', null, b => w(b) && fsp(w(b).gust, 0)],
    ['Houle', null, b => w(b)?.swell != null ? `${f1.format(w(b).swell)} m · ${f0.format(w(b).swellp)} s · ${card(w(b).swelld)}` : null]];
  if (any('cur')) rows.push(['Courant', null, b => w(b)?.cur != null ? `${fsp(w(b).cur)} vers ${card(w(b).curd)}` : null]);
  if (any('air') || any('sst')) rows.push(['Air · eau', null, b => w(b) && `${w(b).air != null ? f0.format(w(b).air) + ' °C' : '—'} · ${w(b).sst != null ? f1.format(w(b).sst) + ' °C' : '—'}`]);
  if (any('rain')) rows.push(['Pluie', null, b => w(b)?.rain != null ? (w(b).rain >= .1 ? `${f1.format(w(b).rain)} mm/h` : 'aucune') : null],
    ['Nuages', null, b => w(b)?.cloud != null ? `${f0.format(w(b).cloud)} %` : null]);
  if (any('pres')) rows.push(['Pression', null, b => w(b)?.pres != null ? `${f0.format(w(b).pres)} hPa` : null]);
  if ([...W.values()].some(x => x.beyond)) rows.push(['Modèle', null, b => w(b)?.beyond ? 'au-delà de 16 jours : dernière prévision prolongée' : '']);
  cmpTable($('wxtable'), boats, rows);
}
const compass = (cog, ok) => `<svg class="compass" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="11.5" fill="#eef4f8" stroke="#cdd9e3"/><text x="13" y="6.6" font-size="5.2" text-anchor="middle" fill="#14507a" font-weight="700" font-family="Inter,system-ui,sans-serif">N</text><g class="carrow" transform="rotate(${ok ? cog : 0} 13 13)" style="opacity:${ok ? 1 : .25}"><path d="M13 7.5 L16 18 L13 16 L10 18 Z" fill="#14507a"/></g></svg>`;
const dayOf = (b, now) => now >= b.departT ? Math.floor((now - b.departT) / D) + 1 : null;
function seaTime(b, now) { const el = now - b.departT; if (el < 0) return null; const tm = Math.floor(el / 60e3);
  return `${Math.floor(tm / 1440)} j ${String(Math.floor(tm / 60) % 24).padStart(2, '0')} h ${String(tm % 60).padStart(2, '0')} min`; }
const etaOf = (b, now) => { const left = leftOf(b); return b.S?.avg && b.S.avg >= 1 && left != null ? now + left / b.S.avg * H : null; }; // route la plus courte ÷ moyenne 24 h
const dotClass = b => { const age = Date.now() - b.S.last.t; return 'dot' + (age < 20 * 60e3 ? ' live' : age < 6 * H ? ' recent' : ''); }; // vert < 20 min, jaune < 6 h, gris au-delà
function drawCards() { // fiches des deux bateaux, visibles dans le bandeau (iPhone : sans déplier le panneau)
  const box = $('boats'), now = Date.now(); box.textContent = '';
  for (const b of BOATS) {
    const c = mk('button', 'bcard'); c.type = 'button'; c.dataset.b = b.id; c.style.setProperty('--bc', b.color); c.setAttribute('aria-label', `${b.name} : centrer la carte`);
    const top = mk('div', 'bt'); top.append(mk('span', 'bn', b.name), mk('span', 'bday num', b.S && dayOf(b, now) ? `J${dayOf(b, now)}` : ''));
    c.append(top, mk('div', 'bd', b.dest ? `→ ${b.dest.name}` : `depuis ${b.departName}`));
    if (!b.S) { box.append(c); continue; }
    const last = b.S.last, okc = last.sog >= .5 && last.cog != null, left = leftOf(b);
    const v = mk('div', 'bv num'); v.innerHTML = `<span class="bsog">${unit(f1.format(sv(last.sog)), su())}</span><span class="bcog">${compass(last.cog, okc)}${okc ? unit(Math.round(last.cog) + '°', card(last.cog)) : '—'}</span>`;
    c.append(v);
    const s = mk('div', 'bs num'), bb = mk('b');
    if (left != null) { const pct = b.S.done / (b.S.done + left), pr = mk('div', 'bprog'), fill = mk('i'); fill.style.width = `${(pct * 100).toFixed(2)}%`; pr.append(fill); c.append(pr);
      bb.textContent = f0.format(dv(left)); s.append(bb, ` ${du()} restants`); }
    else { bb.textContent = fdist(b.S.done); s.append(bb, ` ${du()} parcourus`); }
    const l = mk('div', 'bl num'); l.append(mk('span', dotClass(b)), `Point ${ago(now - last.t)}`);
    c.append(s, l); box.append(c);
  }
}
function drawGap() { // distance entre les derniers points reçus des deux bateaux
  const [a, c] = BOATS.map(b => b.S?.last); $('gapchip').hidden = !(a && c); if (a && c) $('gap').textContent = `${fdi(nm(a, c))} entre les bateaux`; }
function drawCmp() {
  const now = Date.now();
  cmpTable($('cmptable'), BOATS.filter(b => b.S), [
    ['Moy. 24 h', null, b => b.S.avg ? fsp(b.S.avg) : null],
    ['Parcouru', null, b => fdi(b.S.done)],
    ['Restant', 'route la plus courte', b => leftOf(b) != null ? fdi(leftOf(b)) : null],
    ['Progression', null, b => { const l = leftOf(b); return l != null ? `${(b.S.done / (b.S.done + l) * 100).toFixed(1).replace('.', ',')} %` : null; }],
    ['Arrivée', 'moyenne 24 h', b => { const e = etaOf(b, now); return e ? `${fD.format(e)}, ${new Date(e).getHours()} h` : null; }],
    ['Temps de mer', null, b => seaTime(b, now)],
    ['Départ', null, b => [fdt(b.departT), b.departName]],
  ]);
}
const srcLabel = (b, p) => p.src === 'a' ? `AIS · ${p.via === 'openwaters' ? 'Open Waters' : 'MarineTraffic'}` : p.src === 'p' ? 'Départ (position du port)'
  : `Balise Garmin${b.S.interval ? ` · toutes les ${Math.round(b.S.interval / H)} h` : ''}`;
function drawPos() {
  const box = $('posbox'); box.textContent = '';
  for (const b of BOATS) { if (!b.S) continue; const last = b.S.last, d0 = b.TRACK[0], dl = mk('dl', 'kv num'); box.append(bhead(b), dl);
    kvRow(dl, 'Coordonnées', dm(last), 'pos'); kvRow(dl, 'Heure du point', fdt(last.t), 'time'); kvRow(dl, 'Source', srcLabel(b, last), 'src');
    const [et, ed] = kvRow(dl, 'Estimée', ''); et.id = `estrow-${b.id}`; ed.id = `estval-${b.id}`; et.hidden = ed.hidden = true;
    et.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" fill="none" stroke="#d6336c" stroke-width="2" stroke-linecap="round" stroke-dasharray="2.5 2.5" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>');
    kvRow(dl, 'Départ', `${b.departName} · ${fdt(d0.t)} (${d0.src === 'a' ? 'AIS' : d0.src === 'p' ? 'heure AIS, position du port' : 'balise'})`, 'dep');
  }
}
function drawRoute() {
  const box = $('routebox'), rb = BOATS.filter(b => b.dest && b.ROUTE?.courte); box.textContent = ''; $('routesec').hidden = !rb.length;
  for (const b of rb) { const R = b.ROUTE, dl = mk('dl', 'kv num'); box.append(bhead(b), dl);
    const key = mk('i'); key.style.background = `repeating-linear-gradient(90deg,${b.color} 0 5px,transparent 5px 8px)`;
    const dd = mk('span'); dd.append(key, fdi(R.courte.milles)); kvRow(dl, `Plus courte → ${b.dest.name}`, dd);
    kvRow(dl, 'Ligne droite', fdi(R.directe_milles)); kvRow(dl, 'Marge aux côtes', fdi(R.marge_cotes_milles));
    kvRow(dl, 'Calculée', `${fdt(Date.parse(R.generated))} · depuis le point de ${fHM.format(Date.parse(R.start.t))}`); }
}
function drawLegs() {
  const box = $('legsbox'); box.textContent = '';
  for (const b of BOATS) { if (!b.S) continue; const ol = mk('ol', 'legs'); box.append(bhead(b), ol);
    b.S.legs.forEach((l, i) => { const li = mk('li'), n = mk('div', 'i', i + 1); n.style.background = b.color;
      li.append(n, mk('div', 'n', `${l.from} → ${l.to}`), mk('div', 'd num', `${l.live ? `depuis le ${fdt(l.pts[0].t)}` : range(l.pts[0].t, l.pts[l.pts.length - 1].t)} · ${fdist(l.dist)} ${du()} · ${dur(l.dur)} · ${fsp(l.avg)}`));
      ol.append(li); }); }
}
function drawPanel() {
  drawCards(); drawGap(); drawCmp(); drawClocks(); drawPos(); drawEstimate(); tickNext(); drawRoute(); drawLegs();
  const series = BOATS.filter(b => b.S).map(b => ({ b, pts: [...b.S.legs].reverse().find(l => l.pts.length >= 2)?.pts })).filter(s => s.pts);
  $('chartsec').hidden = !series.length;
  if (series.length) { $('charth').textContent = `Vitesse · étapes en cours (${UNITS === 'km' ? 'km/h' : 'nœuds'})`; drawChart(series); }
  drawDays(); drawForecast();
}

/* ---------- Milles par jour de mer (jour 1 = 24 h depuis le top départ de chaque bateau) et records ---------- */
function dayMiles(b) {
  const out = [], pts = b.TRACK, T0 = b.departT;
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], c = pts[i]; if (c.t <= T0 || c.t <= a.t) continue;
    const per = nm(a, c) / (c.t - a.t); let t = Math.max(a.t, T0); // distance répartie au prorata du temps de part et d'autre de minuit de bord
    while (t < c.t) { const k = Math.floor((t - T0) / D), end = Math.min(c.t, T0 + (k + 1) * D); out[k] = (out[k] || 0) + per * (end - t); t = end; } }
  return Array.from(out, v => v || 0);
}
function drawDays() {
  const sec = $('dayssec'), now = Date.now();
  const data = BOATS.filter(b => b.S).map(b => { const days = dayMiles(b), cur = Math.floor((now - b.departT) / D);
    return { b, cur, full: days.map((v, k) => ({ k, v, done: k < cur })) }; }).filter(x => x.full.length);
  if (!data.length) { sec.hidden = true; return; } sec.hidden = false;
  data.forEach(x => { x.best = x.full.filter(d => d.done).reduce((a, d) => !a || d.v > a.v ? d : a, null); });
  // barres groupées par jour de mer : une barre par bateau, à sa couleur (jour en cours en clair)
  const box = $('dayschart'), tip = $('daystip'); box.querySelectorAll('svg').forEach(e => e.remove());
  const W = Math.max(220, box.clientWidth || 300), Hh = 120, m = { l: 6, r: 6, t: 18, b: 18 }, n = Math.max(5, ...data.map(x => x.full.length)), nb = data.length;
  const vmax = Math.max(10, ...data.flatMap(x => x.full.map(d => dv(d.v)))), bw = (W - m.l - m.r) / n, gap = Math.min(8, bw * .25), sub = (bw - gap) / nb;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Distance par jour de mer, en ${du()}`);
  let g = `<line x1="${m.l}" x2="${W - m.r}" y1="${Hh - m.b}" y2="${Hh - m.b}" style="stroke:var(--hair)"/>`;
  for (let k = 0; k < n; k++) {
    data.forEach((x, j) => { const d = x.full[k]; if (!d) return; const bx = m.l + k * bw + gap / 2 + j * sub, w = Math.max(1, sub - (nb > 1 ? 1.5 : 0)), hgt = Math.max(2, dv(d.v) / vmax * (Hh - m.t - m.b)), y = Hh - m.b - hgt, r = Math.min(4, w / 2);
      g += `<path d="M${bx},${Hh - m.b} V${y + r} Q${bx},${y} ${bx + r},${y} H${bx + w - r} Q${bx + w},${y} ${bx + w},${y + r} V${Hh - m.b} Z" fill="${x.b.color}" opacity="${d.done ? 1 : .45}"/>`;
      if (w >= 15) g += `<text x="${bx + w / 2}" y="${y - 4}" text-anchor="middle" font-size="10" font-weight="600" style="fill:var(--ink)">${f0.format(dv(d.v))}</text>`; });
    if (data.some(x => x.full[k])) g += `<text x="${m.l + (k + .5) * bw}" y="${Hh - 5}" text-anchor="middle" font-size="10" style="fill:var(--ink3)">J${k + 1}</text>`;
    g += `<rect class="hit" data-k="${k}" x="${m.l + k * bw}" y="0" width="${bw}" height="${Hh}" fill="transparent"/>`;
  }
  svg.innerHTML = g; box.prepend(svg);
  const show = e => { const k = +e.target.dataset.k, r = svg.getBoundingClientRect(); if (!data.some(x => x.full[k])) return;
    tip.textContent = ''; tip.append(mk('strong', null, `Jour ${k + 1}`));
    data.forEach(x => { const d = x.full[k]; if (!d) return; const hrs = d.done ? 24 : Math.max(.01, (now - x.b.departT) / H - 24 * k);
      tip.append(mk('span', null, `${x.b.name} ${fdi(d.v)} · ${fsp(d.v / hrs)}${d.done ? '' : ' · en cours'}`)); });
    const half = tip.offsetWidth / 2 + 4; tip.style.left = Math.min(r.width - half, Math.max(half, (m.l + (k + .5) * bw) * r.width / W)) + 'px'; tip.style.opacity = 1; };
  svg.querySelectorAll('.hit').forEach(h => { h.addEventListener('pointermove', show); h.addEventListener('pointerdown', show); h.addEventListener('pointerleave', () => tip.style.opacity = 0); });
  // tableau pour les lecteurs d'écran
  const tb = $('daystable'); tb.textContent = '';
  for (let k = 0; k < n; k++) { if (!data.some(x => x.full[k])) continue; const tr = mk('tr'); tr.append(mk('td', null, `Jour ${k + 1}`));
    data.forEach(x => { const d = x.full[k]; tr.append(mk('td', null, d ? `${x.b.name} : ${fdi(d.v)}${d.done ? '' : ' (en cours)'}` : '')); }); tb.append(tr); }
  // records de chaque bateau
  const rb = $('recbox'); rb.textContent = '';
  for (const x of data) { const b = x.b, dl = mk('dl', 'kv num'); rb.append(bhead(b), dl);
    kvRow(dl, 'Meilleure journée', x.best ? `Jour ${x.best.k + 1} · ${fdi(x.best.v)} · ${fsp(x.best.v / 24)}` : `Jour 1 en cours · ${fdi(x.full[0].v)}`);
    const sp = b.TRACK.filter(p => p.t >= b.departT && p.sog != null).reduce((a, p) => !a || p.sog > a.sog ? p : a, null);
    kvRow(dl, 'Vitesse max', sp ? `${fsp(sp.sog)} · ${fdt(sp.t)}` : '—');
    // rafales du modèle au passage du bateau : archive (meteo_bateau.json) + points récents encore couverts par la prévision
    const gusts = (b.MB?.points || []).filter(p => p[2] != null).map(p => ({ t: Date.parse(p[0]), v: p[2] }));
    const L = METEO?.grids?.large; if (L) b.TRACK.filter(p => p.t >= b.departT && p.t >= L.t0 * 1000 && !gusts.some(q => Math.abs(q.t - p.t) < 30e3))
      .forEach(p => { const w = sample(p.lat, p.lon, p.t); if (w) gusts.push({ t: p.t, v: w.gust }); });
    const gm = gusts.reduce((a, q) => !a || q.v > a.v ? q : a, null);
    kvRow(dl, 'Plus forte rafale', gm ? `${fsp(gm.v, 0)} · ${fdt(gm.t)} (modèle)` : '—');
  }
}

/* ---------- Météo attendue sur la route : positions estimées toutes les 12 h sur 3 jours (bateaux dont la destination est connue) ---------- */
function routeAt(b, d) { // point de la route la plus courte à d milles de son départ
  const r = b.ROUTE?.courte?.points; if (!r || r.length < 2) return null; let acc = 0;
  for (let i = 1; i < r.length; i++) { const a = { lat: r[i - 1][0], lon: r[i - 1][1] }, c = { lat: r[i][0], lon: r[i][1] }, s = nm(a, c);
    if (acc + s >= d) { const f = (d - acc) / s; return { lat: a.lat + (c.lat - a.lat) * f, lon: a.lon + (c.lon - a.lon) * f }; } acc += s; }
  return null; // au-delà de l'arrivée
}
const fWd = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' }), fHh = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit' });
function drawForecast() {
  const box = $('fcbox'); box.textContent = ''; let any = false;
  for (const b of BOATS) {
    if (!METEO || !b.dest || !b.ROUTE?.courte?.points || !b.S) continue; const v = b.S.avg || b.S.last.sog; if (!v || v < 1) continue;
    const t0 = Date.parse(b.ROUTE.start.t), now = Date.now(), tb = mk('table', 'fct num'), thead = mk('thead'), tr0 = mk('tr'), tbody = mk('tbody');
    ['', 'Vent', 'Rafales', 'Houle', 'Pluie'].forEach(h => tr0.append(mk('th', null, h))); thead.append(tr0); tb.append(thead, tbody);
    for (let k = 1; k <= 6; k++) {
      const t = Math.ceil((now + k * 12 * H) / H) * H, p = routeAt(b, v * (t - t0) / H); if (!p) break;
      const w = sample(p.lat, p.lon, t); if (!w) break; const tr = mk('tr');
      const td = (x, cls) => { const c = mk('td', cls); if (x instanceof Node) c.append(x); else c.textContent = x; tr.append(c); };
      td(`${fWd.format(t)} · ${fHh.format(t).replace(/\s*h$/, '')} h`, 'q');
      const wv = mk('span'), sw = mk('i'); sw.style.background = css(rampColor(RAMPS.wind, w.tws)); wv.append(sw, `${card(w.twd)} ${f0.format(sv(w.tws))}`); td(wv);
      td(f0.format(sv(w.gust))); td(w.swell != null ? `${f1.format(w.swell)} m` : '—'); td(w.rain != null && w.rain >= .1 ? f1.format(w.rain) : '—');
      tbody.append(tr);
    }
    if (!tbody.children.length) continue;
    any = true; box.append(bhead(b), mk('div', 'sub', `Route la plus courte, à ${fsp(v)} (${b.S.avg ? 'moyenne 24 h' : 'vitesse du dernier point'})`), tb);
  }
  $('fcsec').hidden = !any;
  $('fcunit').textContent = `Vent et rafales en ${su()}, pluie en mm/h, heures de ${Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Paris' ? 'Paris' : 'votre appareil'}`;
}

/* ---------- Choix des unités ---------- */
function setUnits(u) { UNITS = u; localStorage.setItem('ef.units', u);
  document.querySelectorAll('#useg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.u === u)));
  if (BOATS.some(b => b.S)) { drawPanel(); setT(T); } drawScale(); }
document.querySelectorAll('#useg button').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); setUnits(b.dataset.u); }));
document.querySelectorAll('#useg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.u === UNITS)));

/* ---------- Profil de vitesse : étape en cours de chaque bateau, une ligne à sa couleur ---------- */
function drawChart(series) {
  const box = $('chart'), tip = $('tip'); box.querySelectorAll('svg').forEach(s => s.remove());
  const all = series.flatMap(s => s.pts), W = Math.max(220, box.clientWidth || 300), Hh = 132, m = { l: 24, r: 34, t: 12, b: 20 };
  const t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t)), km = UNITS === 'km';
  const vmax = Math.max(km ? 15 : 8, Math.ceil(Math.max(...all.map(p => sv(p.sog))) / 2) * 2), vstep = km ? 5 : 4;
  const X = t => m.l + (t - t0) / (t1 - t0 || 1) * (W - m.l - m.r), Y = kn => Hh - m.b - (sv(kn) / vmax) * (Hh - m.t - m.b), Yd = v => Hh - m.b - (v / vmax) * (Hh - m.t - m.b);
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', series.map(s => `${s.b.name} : vitesse de ${fsp(Math.min(...s.pts.map(p => p.sog)))} à ${fsp(Math.max(...s.pts.map(p => p.sog)))}`).join(' ; '));
  const short = t1 - t0 < 36 * H, tf = t => short ? fHM.format(t) : fD.format(t);
  let g = '';
  for (let v = 0; v <= vmax; v += vstep) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Yd(v)}" y2="${Yd(v)}" style="stroke:var(--hair)"/><text x="${m.l - 6}" y="${Yd(v) + 3.5}" text-anchor="end" font-size="10" style="fill:var(--ink3)">${v}</text>`;
  [t0, t0 + (t1 - t0) / 2, t1].forEach((t, i) => { g += `<text x="${X(t)}" y="${Hh - 4}" text-anchor="${['start', 'middle', 'end'][i]}" font-size="10" style="fill:var(--ink3)">${tf(t)}</text>`; });
  for (const s of series) { const P = s.pts;
    g += `<polyline points="${P.map(p => `${X(p.t).toFixed(1)},${Y(p.sog).toFixed(1)}`).join(' ')}" fill="none" stroke="${s.b.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    const lp = P[P.length - 1];
    g += `<circle cx="${X(lp.t)}" cy="${Y(lp.sog)}" r="4" fill="${s.b.color}" style="stroke:var(--bg)" stroke-width="2"/><text x="${X(lp.t) + 8}" y="${Y(lp.sog) + 4}" font-size="11" font-weight="600" style="fill:var(--ink)">${f1.format(sv(lp.sog))}</text>`; }
  g += `<line id="xh" y1="${m.t}" y2="${Hh - m.b}" style="stroke:var(--ink)" opacity="0"/><circle id="xd" r="4" style="stroke:var(--bg)" stroke-width="2" opacity="0"/><rect id="hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${Hh}" fill="transparent"/>`;
  svg.innerHTML = g; box.prepend(svg);
  const xh = svg.querySelector('#xh'), xd = svg.querySelector('#xd'), hit = svg.querySelector('#hit');
  const show = e => { const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * Hh / r.height; let best = null, bd = 1e9;
    for (const s of series) for (const p of s.pts) { const d = Math.abs(X(p.t) - x) + Math.abs(Y(p.sog) - y) * .3; if (d < bd) { bd = d; best = { b: s.b, p }; } } // point le plus proche, toutes lignes confondues
    const { b, p } = best;
    xh.setAttribute('x1', X(p.t)); xh.setAttribute('x2', X(p.t)); xh.setAttribute('opacity', .35); xd.setAttribute('cx', X(p.t)); xd.setAttribute('cy', Y(p.sog)); xd.style.fill = b.color; xd.setAttribute('opacity', 1);
    tip.textContent = ''; tip.append(mk('strong', null, `${b.name} · ${fsp(p.sog)}`), mk('span', null, fdt(p.t)));
    const half = tip.offsetWidth / 2 + 4; tip.style.left = Math.min(r.width - half, Math.max(half, X(p.t) * r.width / W)) + 'px'; tip.style.opacity = 1; };
  const hide = () => { xh.setAttribute('opacity', 0); xd.setAttribute('opacity', 0); tip.style.opacity = 0; };
  hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show); hit.addEventListener('pointerleave', hide); hit.addEventListener('pointercancel', hide);
  const tb = $('charttable'); tb.textContent = '';
  series.forEach(s => s.pts.forEach(p => { const tr = mk('tr'); tr.append(mk('td', null, s.b.name), mk('td', null, fdt(p.t)), mk('td', null, fsp(p.sog))); tb.append(tr); }));
}

/* ---------- Direct : dès qu'une nouvelle position existe, elle s'affiche (sans attendre la tâche GitHub) ---------- */
function addLive(b, p) {
  if (!p || !isFinite(p.t) || p.t < b.start || b.TRACK.some(q => Math.abs(q.t - p.t) < 30e3)) return false;
  b.LIVE.push(p); b.TRACK.push(p); b.TRACK.sort((x, y) => x.t - y.t); return true;
}
async function pollLive() {
  if (!BOATS.some(has)) return; let added = false;
  for (const b of BOATS) {
    try { const v = await fetch(`https://ais.openwaters.io/v1/vessels/${b.mmsi}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null);
      if (v?.geometry && v.properties?.seen) added = addLive(b, { t: Date.parse(v.properties.seen), lat: v.geometry.coordinates[1], lon: v.geometry.coordinates[0], sog: v.properties.sog ?? 0, cog: v.properties.cog ?? null, src: 'a', via: 'openwaters' }) || added; } catch {}
    if (LIVE_GARMIN) try { const g = b.TRACK.filter(p => p.src === 'g').at(-1), since = new Date((g ? g.t : b.start) + 1000).toISOString().slice(0, 16) + 'Z';
      const d = await fetch(`${LIVE_GARMIN}${b.relay}?since=${since}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null);
      // un relais pas encore mis à jour répond à toutes les adresses avec la balise d'Enjoy Family : réponse ignorée si elle ne nomme pas le bateau
      if (b.relay && d?.boat !== b.relay) continue;
      for (const q of d?.points || []) added = addLive(b, { t: Date.parse(q[0]), lat: q[1], lon: q[2], sog: q[3], cog: q[4], src: 'g' }) || added; } catch {}
  }
  if (added) { NOW = Date.now(); BOATS.forEach(b => { if (has(b)) b.S = stats(b, NOW); }); drawPanel(); layout(); if (mapReady) drawMapData(); if (!anim) setT(follow ? Date.now() : T); }
}
// toutes les minutes ; toutes les 20 s autour de l'heure attendue du prochain point d'une balise
(function loopLive() { pollLive().finally(() => { const near = BOATS.some(b => { const g = b.TRACK.filter(p => p.src === 'g').at(-1), iv = (b.S && b.S.interval) || 4 * H;
  return g && Math.abs(g.t + iv - Date.now()) < 10 * 60e3; }); setTimeout(loopLive, near ? 20e3 : 60e3); }); })();
// mise à jour automatique : si une nouvelle version a été publiée, la page se recharge d'elle-même
// (le navigateur garderait sinon l'ancienne jusqu'à 10 min, ce que GitHub Pages impose)
async function checkVersion() {
  if (!window.BUILD || window.BUILD === 'dev') return;
  try { const v = (await fetch(`version.txt?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.text() : '')).trim();
    if (v && v !== window.BUILD && !anim) { await fetch(location.pathname, { cache: 'reload' }); location.reload(); } } catch {}
}

/* ---------- Heures : Paris, à bord (fuseau nautique), Le Marin ; soleil et lune au bateau ---------- */
const fTZ = tz => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz });
const fParis = fTZ('Europe/Paris'), fMarin = fTZ('America/Martinique'), fUTC = fTZ('UTC');
const tzLabel = (tz, t) => (new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(t).find(x => x.type === 'timeZoneName')?.value || 'GMT').replace('GMT', 'UTC').replace('-', '−');
// lever / coucher du soleil (méthode NOAA, précision ~1 min) pour le jour qui contient `noon` (ms UTC)
function sunTimes(noon, lat, lon) {
  const R = Math.PI / 180, J1970 = 2440588, J2000 = 2451545, e = R * 23.4397, J0 = 0.0009;
  const d = noon / 864e5 - .5 + J1970 - J2000, lw = R * -lon, phi = R * lat;
  const n = Math.round(d - J0 - lw / (2 * Math.PI)), ds = J0 + lw / (2 * Math.PI) + n;
  const M = R * (357.5291 + .98560028 * ds), L = M + R * (1.9148 * Math.sin(M) + .02 * Math.sin(2 * M) + .0003 * Math.sin(3 * M)) + R * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)), Jnoon = J2000 + ds + .0053 * Math.sin(M) - .0069 * Math.sin(2 * L);
  const cosw = (Math.sin(-.833 * R) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)); if (Math.abs(cosw) > 1) return null;
  const w = Math.acos(cosw), Jset = J2000 + (J0 + (w + lw) / (2 * Math.PI) + n) + .0053 * Math.sin(M) - .0069 * Math.sin(2 * L);
  const toMs = j => (j + .5 - J1970) * 864e5; return { rise: toMs(Jnoon - (Jset - Jnoon)), set: toMs(Jset) };
}
// âge de la lune (0 = nouvelle lune, 0,5 = pleine lune), mois synodique moyen
const moonAge = t => ((((t / 864e5 + 2440587.5) - 2451550.26) / 29.530588853) % 1 + 1) % 1;
const MOON = [[.0339, 'Nouvelle lune'], [.216, 'Premier croissant'], [.284, 'Premier quartier'], [.466, 'Gibbeuse croissante'], [.534, 'Pleine lune'], [.716, 'Gibbeuse décroissante'], [.784, 'Dernier quartier'], [.9661, 'Dernier croissant'], [1, 'Nouvelle lune']];
const moonName = a => MOON.find(([x]) => a < x)[1];
function moonSvg(a) { const k = Math.cos(2 * Math.PI * a), waxing = a < .5, gib = k < 0, rx = (Math.abs(k) * 10).toFixed(2);
  const so = waxing ? 1 : 0, st = waxing ? (gib ? 1 : 0) : (gib ? 0 : 1);
  return `<svg viewBox="-12 -12 24 24" aria-hidden="true"><circle r="10" fill="#22334a"/><path d="M0,-10 A10,10 0 0 ${so} 0,10 A${rx},10 0 0 ${st} 0,-10Z" fill="#f2e6b8"/></svg>`; }
function initClocks() { // une horloge « à bord » (fuseau nautique) et une ligne soleil par bateau
  const box = $('clocks'), sky = $('sky');
  for (const b of BOATS) {
    const c = mk('div', 'clk onboard bc'), t = mk('div', 't'), z = mk('div', 'z'); c.style.setProperty('--bc', b.color); t.id = `clk-${b.id}`; z.id = `z-${b.id}`;
    c.append(mk('div', 'l', b.name), t, z); box.append(c);
    const s = mk('div', 'skyi'), i = mk('i'), sp = mk('span'); i.style.setProperty('--bc', b.color); sp.id = `sun-${b.id}`; s.append(i, sp); sky.insertBefore(s, sky.lastElementChild);
  }
}
function drawClocks() {
  const now = Date.now();
  $('clkparis').textContent = fParis.format(now); $('zparis').textContent = tzLabel('Europe/Paris', now);
  $('clkmarin').textContent = fMarin.format(now); $('zmarin').textContent = tzLabel('America/Martinique', now);
  for (const b of BOATS) { const t = $(`clk-${b.id}`); if (!t) continue; if (!b.S) { t.textContent = '—'; continue; }
    const p = estimate(b, now) || b.S.last, off = Math.round(p.lon / 15); // fuseau nautique : 1 h par 15° de longitude
    t.textContent = fUTC.format(now + off * H); $(`z-${b.id}`).textContent = `à bord · UTC${off >= 0 ? '+' : '−'}${Math.abs(off)}`;
    const bd = new Date(now + off * H), noon = Date.UTC(bd.getUTCFullYear(), bd.getUTCMonth(), bd.getUTCDate(), 12) - off * H, sn = sunTimes(noon, p.lat, p.lon);
    $(`sun-${b.id}`).textContent = sn ? `${b.name} · lever ${fUTC.format(sn.rise + off * H)} · coucher ${fUTC.format(sn.set + off * H)} (à bord)` : `${b.name} · —`; }
  const a = moonAge(now); $('moonico').innerHTML = moonSvg(a); $('moontxt').textContent = `${moonName(a)} · ${Math.round((1 - Math.cos(2 * Math.PI * a)) / 2 * 100)} %`;
}

/* ---------- Démarrage ---------- */
$('recenter').addEventListener('click', () => focusBoats(true));
$('overview').addEventListener('click', () => overview(true));
sideMQ.addEventListener('change', () => { layout(); if (BOATS.some(b => b.S)) overview(false); });
window.addEventListener('resize', () => { layout(); if (BOATS.some(b => b.S)) { const series = BOATS.filter(b => b.S).map(b => ({ b, pts: [...b.S.legs].reverse().find(l => l.pts.length >= 2)?.pts })).filter(s => s.pts);
  if (series.length) drawChart(series); drawDays(); } });
async function refresh(first) {
  await loadAll(); if (!BOATS.some(has)) return;
  NOW = Date.now(); BOATS.forEach(b => { b.S = has(b) ? stats(b, NOW) : null; }); drawPanel(); layout();
  if (mapReady) { drawMapData(); if (first) focusBoats(false); }
  if (first) { setT(NOW, true); setWxMode(wxMode); $('wxseg').hidden = wxMode === 'off'; pollLive(); } // ouverture : derniers points cherchés tout de suite
  else if (!anim) setT(follow ? Date.now() : T);
}
initClocks();
checkVersion(); setInterval(checkVersion, 5 * 60e3);
layout(); refresh(true);
document.fonts?.ready.then(() => layout());
setInterval(() => refresh(false), 60e3); // positions relues chaque minute
setInterval(() => { if (BOATS.some(b => b.S)) { drawCards(); drawCmp(); drawClocks(); if (follow && !anim) setT(Date.now()); } }, 30e3); // âge des points, heures et frise avancent seuls
// une carte ouverte dans un onglet caché ne se dessine pas : on la redessine quand l'onglet redevient visible
document.addEventListener('visibilitychange', () => { if (document.hidden) return;
  if (window.map?.resize) { map.resize(); map.triggerRepaint(); }
  pollLive(); refresh(false); // retour sur la page : positions cherchées tout de suite (les onglets en arrière-plan sont ralentis)
});

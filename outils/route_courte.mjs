// Route la plus courte du dernier point connu jusqu'au Marin, en contournant les terres
// (côtes Natural Earth 1:10 M, marge de sécurité de 2 milles). Pas de météo, pas de polaire.
// Écrit maquette/route.json. Usage : node outils/route_courte.mjs
// Autre bateau : BATEAU=julvic node outils/route_courte.mjs (lit et écrit dans maquette/julvic/)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const M = p => join(ROOT, 'maquette', p);
const B = p => join(ROOT, 'maquette', process.env.BATEAU || '', p); // fichiers du bateau (trace, AIS, route)
const MARINA = { name: 'Le Marin', lat: 14.46815, lon: -60.86818 };
// la marina est au fond d'une baie ouverte au sud-ouest : on vise un point d'approche, puis l'entrée de baie
const APPROCHE = { lat: 14.40, lon: -60.92 };
const FINAL = [{ lat: 14.445, lon: -60.895 }, MARINA];
const MARGE_NM = 2, PAS_NM = 18, CAP_DEG = 5;

/* ---------- Point de départ : dernier point connu (balise ou AIS) ---------- */
const pts = [];
for (const f of ['track.json', 'ais.json']) if (existsSync(B(f))) pts.push(...JSON.parse(readFileSync(B(f), 'utf8')).points);
pts.sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
const last = pts.at(-1), START = { t: last[0], lat: last[1], lon: last[2] };

/* ---------- Géodésie ---------- */
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
function nm(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, dl = rad(b.lon - a.lon);
  return 2 * 3440.065 * Math.asin(Math.sqrt(Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2)); }
function brg(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
  return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360; }
function move(p, h, d) { const δ = d / 3440.065, θ = rad(h), φ1 = rad(p.lat), λ1 = rad(p.lon);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  return { lat: deg(φ2), lon: deg(λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2))) }; }
const adiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

/* ---------- Terres : index des arêtes, intersection et marge ---------- */
const land = JSON.parse(readFileSync(M('land.json'), 'utf8')), CELL = 0.25, edges = new Map();
for (const poly of land.polygons) for (let k = 0; k < poly.length; k++) {
  const [x1, y1] = poly[k], [x2, y2] = poly[(k + 1) % poly.length], e = [x1, y1, x2, y2];
  for (let cx = Math.floor(Math.min(x1, x2) / CELL); cx <= Math.floor(Math.max(x1, x2) / CELL); cx++)
    for (let cy = Math.floor(Math.min(y1, y2) / CELL); cy <= Math.floor(Math.max(y1, y2) / CELL); cy++) {
      const key = cx * 100000 + cy; (edges.get(key) || edges.set(key, []).get(key)).push(e); }
}
function edgesNear(a, b, margin) {
  const mlat = margin / 60, mlon = margin / (60 * Math.cos(rad((a.lat + b.lat) / 2))), out = [];
  for (let cx = Math.floor((Math.min(a.lon, b.lon) - mlon) / CELL); cx <= Math.floor((Math.max(a.lon, b.lon) + mlon) / CELL); cx++)
    for (let cy = Math.floor((Math.min(a.lat, b.lat) - mlat) / CELL); cy <= Math.floor((Math.max(a.lat, b.lat) + mlat) / CELL); cy++) {
      const list = edges.get(cx * 100000 + cy); if (list) out.push(...list); }
  return out;
}
const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
const hits = (a, b, [x1, y1, x2, y2]) => ccw(a.lon, a.lat, x1, y1, x2, y2) !== ccw(b.lon, b.lat, x1, y1, x2, y2) && ccw(a.lon, a.lat, b.lon, b.lat, x1, y1) !== ccw(a.lon, a.lat, b.lon, b.lat, x2, y2);
function segDist(a, b, [x1, y1, x2, y2]) {
  const k = 60 * Math.cos(rad(a.lat)), P = (lon, lat) => [(lon - a.lon) * k, (lat - a.lat) * 60];
  const A = [0, 0], B = P(b.lon, b.lat), C = P(x1, y1), D = P(x2, y2);
  const pd = (p, s0, s1) => { const dx = s1[0] - s0[0], dy = s1[1] - s0[1], L = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, L ? ((p[0] - s0[0]) * dx + (p[1] - s0[1]) * dy) / L : 0)); return Math.hypot(p[0] - s0[0] - t * dx, p[1] - s0[1] - t * dy); };
  return Math.min(pd(A, C, D), pd(B, C, D), pd(C, A, B), pd(D, A, B));
}
const distToLand = (p) => { let d = Infinity; for (const e of edgesNear(p, p, MARGE_NM)) d = Math.min(d, segDist(p, p, e)); return d; };
const intersectsLand = (a, b) => edgesNear(a, b, 0).some(e => hits(a, b, e));
function blocked(a, b) { // coupe une terre, ou passe à moins de MARGE_NM d'une côte (sauf si l'on part de la marge et qu'on s'en éloigne)
  const near = edgesNear(a, b, MARGE_NM);
  if (near.some(e => hits(a, b, e))) return true;
  if (!near.some(e => segDist(a, b, e) < MARGE_NM)) return false;
  const da = distToLand(a); if (da >= MARGE_NM) return true;
  return distToLand(b) < Math.min(MARGE_NM, da + 0.5);
}

/* ---------- Front d'onde à pas constant (plus court chemin autour des îles) ---------- */
function shortest(start, goal) {
  let front = [{ ...start, d: 0, parent: null }];
  for (let step = 0; step < 400; step++) {
    let best = null;
    for (const p of front) { const dd = nm(p, goal); if (dd <= PAS_NM && !intersectsLand(p, goal)) { const tot = p.d + dd; if (!best || tot < best.d) best = { ...goal, d: tot, parent: p }; } }
    if (best) { const path = []; for (let n = best; n; n = n.parent) path.push(n); return path.reverse(); }
    const cand = [];
    for (const p of front) { const bd = brg(p, goal);
      for (let h = 0; h < 360; h += CAP_DEG) { if (adiff(h, bd) > 100) continue; const q = move(p, h, PAS_NM); if (!blocked(p, q)) cand.push({ ...q, d: p.d + PAS_NM, parent: p }); } }
    const far = new Map(), near = new Map();
    for (const c of cand) { const k = Math.round(brg(start, c) * 2), d = nm(start, c), o = far.get(k); if (!o || d > o.v) far.set(k, { c, v: d });
      const dg = nm(c, goal); if (dg < 400) { const k2 = Math.round(brg(goal, c)), o2 = near.get(k2); if (!o2 || dg < o2.v) near.set(k2, { c, v: dg }); } }
    const set = new Set([...far.values()].map(x => x.c)); for (const { c } of near.values()) set.add(c);
    front = [...set];
  }
  return null;
}
// arc de grand cercle découpé tous les ~20 milles
function gc(a, b, step = 20) { const n = Math.max(1, Math.ceil(nm(a, b) / step)), out = [];
  const v = p => [Math.cos(rad(p.lat)) * Math.cos(rad(p.lon)), Math.cos(rad(p.lat)) * Math.sin(rad(p.lon)), Math.sin(rad(p.lat))];
  const A = v(a), B = v(b), w = Math.acos(Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
  for (let i = 0; i <= n; i++) { const f = i / n; if (w < 1e-9) { out.push({ ...a }); continue; }
    const s1 = Math.sin((1 - f) * w) / Math.sin(w), s2 = Math.sin(f * w) / Math.sin(w), x = s1 * A[0] + s2 * B[0], y = s1 * A[1] + s2 * B[1], z = s1 * A[2] + s2 * B[2];
    out.push({ lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) }); }
  return out; }
const gcBlocked = (a, b) => { const g = gc(a, b); for (let i = 1; i < g.length; i++) if (blocked(g[i - 1], g[i])) return true; return false; };
// lisse le tracé : on remplace les zigzags par des arcs de grand cercle tant qu'ils restent libres
function smooth(path) {
  const out = [path[0]]; let i = 0;
  while (i < path.length - 1) { let j = path.length - 1; while (j > i + 1 && gcBlocked(path[i], path[j])) j--; out.push(path[j]); i = j; }
  return out;
}

const t0 = Date.now();
const raw = shortest(START, APPROCHE);
if (!raw) { console.error('route introuvable'); process.exit(1); }
const knots = smooth(raw), line = [];
for (let k = 1; k < knots.length; k++) { const g = gc(knots[k - 1], knots[k]); line.push(...(k === 1 ? g : g.slice(1))); }
line.push(...FINAL);
let milles = 0; for (let k = 1; k < line.length; k++) milles += nm(line[k - 1], line[k]);
const r4 = v => Math.round(v * 1e4) / 1e4;
writeFileSync(B('route.json'), JSON.stringify({
  generated: new Date().toISOString(), start: START, dest: MARINA, marge_cotes_milles: MARGE_NM,
  directe_milles: Math.round(nm(START, MARINA)),
  courte: { milles: Math.round(milles), points: line.map(p => [r4(p.lat), r4(p.lon)]) },
}));
console.log(`route la plus courte : ${Math.round(milles)} milles (${line.length} points, ${Date.now() - t0} ms) ; orthodromie ${Math.round(nm(START, MARINA))} milles`);

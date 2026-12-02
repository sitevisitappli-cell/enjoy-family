// Archive la météo du modèle au passage du bateau, point par point, dans maquette/meteo_bateau.json.
// Les fichiers météo sont remplacés à chaque téléchargement : sans cette archive, la météo des jours
// passés serait perdue (records « plus forte rafale », etc.). Chaque point n'est archivé qu'une fois,
// avec la prévision la plus récente qui couvre son heure.
// Format : { points: [[heure ISO, vent nd, rafales nd, direction °, houle m, air °C, eau °C], …] }
// Autre bateau : BATEAU=julvic DEPART=2026-12-01T13:39:00Z node outils/meteo_bateau.mjs (fichiers de maquette/julvic/)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'maquette');
const DIR = process.env.BATEAU ? join(ROOT, process.env.BATEAU) : ROOT; // trace et archive du bateau ; la météo est commune
const read = f => existsSync(join(DIR, f)) ? JSON.parse(readFileSync(join(DIR, f), 'utf8')) : null;
const meteo = existsSync(join(ROOT, 'meteo.json')) ? JSON.parse(readFileSync(join(ROOT, 'meteo.json'), 'utf8')) : null;
if (!meteo) { console.log('pas de meteo.json'); process.exit(0); }
const out = read('meteo_bateau.json') || { points: [] };
const have = new Set(out.points.map(p => p[0]));
const DEPART = Date.parse(process.env.DEPART || '2026-11-30T14:15:20Z');

const pts = [...(read('track.json')?.points || []), ...(read('ais.json')?.points || [])]
  .filter(p => Date.parse(p[0]) >= DEPART && !have.has(p[0]));

const G = Object.fromEntries(Object.entries(meteo.grids).map(([k, g]) => [k, { ...g, n: g.nlat * g.nlon,
  lat1: g.lat0 + (g.nlat - 1) * g.dlat, lon1: g.lon0 + (g.nlon - 1) * g.dlon }]));
const inside = (g, lat, lon, t) => lat >= g.lat0 && lat <= g.lat1 && lon >= g.lon0 && lon <= g.lon1 && t >= g.t0 && t <= g.t0 + (g.nt - 1) * g.dt;
// valeur bilinéaire au pas de temps le plus proche ; null si une maille manque
function val(g, A, lat, lon, t, nt) {
  if (!A) return null;
  const ti = Math.min(Math.max(Math.round((t - g.t0) / g.dt), 0), nt - 1);
  const fy = Math.min((lat - g.lat0) / g.dlat, g.nlat - 1.001), fx = Math.min((lon - g.lon0) / g.dlon, g.nlon - 1.001);
  const i = Math.floor(fy), j = Math.floor(fx), ay = fy - i, ax = fx - j, k = ti * g.n + i * g.nlon + j;
  const v = [A[k], A[k + 1], A[k + g.nlon], A[k + g.nlon + 1]]; if (v.some(x => x == null || x < 0)) return null;
  return (v[0] * (1 - ax) + v[1] * ax) * (1 - ay) + (v[2] * (1 - ax) + v[3] * ax) * ay;
}
const r1 = v => v == null ? null : Math.round(v * 10) / 10;
let add = 0;
for (const [iso, lat, lon] of pts) {
  const t = Date.parse(iso) / 1000, g = ['fine', 'large'].map(k => G[k]).find(g => g && inside(g, lat, lon, t));
  if (!g) continue; // heure pas (encore ou plus) couverte par la prévision
  const ws = val(g, g.ws, lat, lon, t, g.nt), wg = val(g, g.wg, lat, lon, t, g.nt);
  // direction : moyenne vectorielle des 4 mailles (évite 359° + 1° = 180°)
  const ti = Math.min(Math.max(Math.round((t - g.t0) / g.dt), 0), g.nt - 1);
  const fy = Math.floor(Math.min((lat - g.lat0) / g.dlat, g.nlat - 1.001)), fx = Math.floor(Math.min((lon - g.lon0) / g.dlon, g.nlon - 1.001));
  let u = 0, w = 0; for (const k of [0, 1, g.nlon, g.nlon + 1]) { const d = g.wd[ti * g.n + fy * g.nlon + fx + k] * Math.PI / 180; u += Math.sin(d); w += Math.cos(d); }
  const sh = val(g, g.sh, lat, lon, t, g.ntw), ta = val(g, g.ta, lat, lon, t, g.nt), st = val(g, g.st, lat, lon, t, g.ntw);
  if (ws == null) continue;
  out.points.push([iso, r1(ws / 10), r1(wg / 10), Math.round((Math.atan2(u, w) * 180 / Math.PI + 360) % 360),
    r1(sh == null ? null : sh / 10), r1(ta == null ? null : ta / 10 - 50), r1(st == null ? null : st / 10 - 50)]);
  add++;
}
out.points.sort((a, b) => a[0].localeCompare(b[0]));
out.generated = new Date().toISOString();
writeFileSync(join(DIR, 'meteo_bateau.json'), JSON.stringify(out));
console.log(`météo au bateau${process.env.BATEAU ? ' (' + process.env.BATEAU + ')' : ''} : +${add} point(s), ${out.points.length} archivés`);

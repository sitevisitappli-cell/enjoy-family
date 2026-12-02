// Récupère la trace de la balise inReach de Julvic, partagée par Garmin LiveTrack, et écrit maquette/julvic/track.json
// (même format que maquette/track.json : [heure ISO, lat, lon, vitesse en nœuds, cap, événement]).
//
// LiveTrack n'a pas de flux public comme le KML de MapShare : on charge la page de la session, on en tire
// le jeton csrf-token et le cookie de session, puis on appelle l'API des positions avec les deux (sinon 403).
// API non documentée : si Garmin la change, le fichier garde simplement les points déjà connus.
// LiveTrack ne donne pas le cap : il est calculé entre deux points reçus. Le nom du titulaire n'est jamais gardé.
//
// Le lien de partage (« session/jeton ») ne figure pas dans le code : variable JULVIC_LIVETRACK
// (secret GitHub, ou fichier .env en local) : JULVIC_LIVETRACK=<session>/<jeton>, les deux codes du lien live.garmin.com
// Usage : node outils/julvic_livetrack.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'maquette', 'julvic', 'track.json');
const UA = 'Mozilla/5.0 (enjoy-family-tracker)'; // ASCII seulement : un caractère accentué fait refuser la requête (403)
const START = Date.parse('2026-12-01T13:39:00Z'); // départ de Mindelo (MarineTraffic)

let link = process.env.JULVIC_LIVETRACK || '';
if (!link && existsSync(join(ROOT, '.env'))) link = readFileSync(join(ROOT, '.env'), 'utf8').match(/^JULVIC_LIVETRACK=(.+)$/m)?.[1]?.trim() || '';
const [S, T] = link.split('/');
if (!S || !T) { console.log('JULVIC_LIVETRACK absent : rien à lire'); process.exit(0); }

const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const brg = (a, b) => { const p1 = rad(a[1]), p2 = rad(b[1]), dl = rad(b[2] - a[2]);
  return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360; };

const page = await fetch(`https://live.garmin.com/session/${S}/token/${T}`, { headers: { 'User-Agent': UA } });
if (!page.ok) throw new Error(`page LiveTrack → HTTP ${page.status}`);
const csrf = (await page.text()).match(/<meta[^>]+name="csrf-token"[^>]+content="([^"]+)"/)?.[1];
const cookie = page.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
if (!csrf) throw new Error('jeton csrf introuvable dans la page LiveTrack');
const r = await fetch(`https://live.garmin.com/api/sessions/${S}/track-points/common?token=${T}`,
  { headers: { 'Livetrack-Csrf-Token': csrf, Cookie: cookie, 'User-Agent': UA } });
if (!r.ok) throw new Error(`positions LiveTrack → HTTP ${r.status}`);
const { trackPoints = [] } = await r.json();

const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).points : [];
const byT = new Map(old.map(p => [p[0], p]));
for (const p of trackPoints) {
  const t = Date.parse(p.dateTime), lat = p.position?.lat, lon = p.position?.lon;
  if (!isFinite(t) || t < START || !isFinite(lat) || !isFinite(lon)) continue;
  const ev = p.eventTypes?.includes('BEGIN') ? 'on' : p.eventTypes?.includes('END') ? 'off' : '';
  const iso = new Date(t).toISOString().replace('.000', '');
  byT.set(iso, [iso, +lat.toFixed(5), +lon.toFixed(5), Math.round((p.speed || 0) * 1.943844 * 10) / 10, null, ev]);
}
const points = [...byT.values()].sort((a, b) => a[0].localeCompare(b[0]));
points.forEach((p, i) => { p[4] = i ? Math.round(brg(points[i - 1], p)) : null; }); // cap : direction depuis le point précédent

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), points }));
const last = points.at(-1);
console.log(`Julvic LiveTrack : ${trackPoints.length} point(s) reçus, ${points.length} gardés`);
if (last) console.log(`dernier point : ${last[0]}  ${last[1]}, ${last[2]}  ${last[3]} nd  ${last[4] ?? '—'}°`);

// Récupère les positions AIS d'ENJOY FAMILY (MMSI 228336550) sur Open Waters AIS (gratuit, sans clé)
// et les ajoute à maquette/ais.json, sans effacer les points relevés à la main.
// Open Waters agrège AISHub (antennes à terre du monde entier), des antennes bénévoles,
// les flux norvégien et finlandais, et aisstream quand il fonctionne.
// Usage : node outils/ais_openwaters.mjs
// Autre bateau : AIS_MMSI=228011600 AIS_OUT=maquette/julvic/ais.json AIS_START=2026-12-01T13:39:00Z node outils/ais_openwaters.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.AIS_OUT ? join(ROOT, process.env.AIS_OUT) : join(ROOT, 'maquette', 'ais.json');
const MMSI = Number(process.env.AIS_MMSI) || 228336550, START = process.env.AIS_START || '2026-11-30T00:00:00Z';
// Open Waters demande un User-Agent qui nomme l'application et un moyen de contact (URL ou e-mail).
// À remplacer par l'adresse de la page une fois en ligne : OW_UA="enjoy-family-tracker/1.0 (https://…)"
const UA = process.env.OW_UA || 'enjoy-family-tracker/0.1 (maquette)';
const api = p => fetch(`https://ais.openwaters.io${p}`, { headers: { 'User-Agent': UA } }).then(r => { if (!r.ok) throw new Error(`${p} → HTTP ${r.status}`); return r.json(); });

const data = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { points: [] };
const have = data.points.map(p => Date.parse(p[0]));
const fresh = [];
const add = (iso, lat, lon, sog, cog, src) => { const t = Date.parse(iso);
  if (t >= Date.parse(START) && !have.some(h => Math.abs(h - t) < 30e3)) { fresh.push([new Date(t).toISOString().replace('.000', ''), +lat.toFixed(6), +lon.toFixed(6), sog ?? 0, cog ?? null, src]); have.push(t); } };

const track = await api(`/v1/vessels/${MMSI}/track?start=${START}`);
const c = track.geometry ? (track.geometry.type === 'Point' ? [track.geometry.coordinates] : track.geometry.coordinates) : [];
const pr = track.properties || {};
c.forEach(([lon, lat], i) => add(pr.times[i], lat, lon, pr.sog?.[i], pr.cog?.[i], 'openwaters'));
const v = await api(`/v1/vessels/${MMSI}`);
if (v.geometry && v.properties.seen) add(v.properties.seen, v.geometry.coordinates[1], v.geometry.coordinates[0], v.properties.sog, v.properties.cog, 'openwaters');

console.log(`Open Waters (${MMSI}) : dernier signal ${v.properties.seen} (${v.properties.source}, près de ${v.properties.near || '?'}) ; trace depuis le départ : ${pr.points ?? 0} point(s) ; nouveaux : ${fresh.length}`);
if (fresh.length) {
  data.points.push(...fresh); data.points.sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
  if (!process.env.AIS_OUT) data.source = 'MarineTraffic (relevé manuel) + Open Waters AIS (automatique)';
  writeFileSync(OUT, JSON.stringify(data));
  console.log('ajouté à', OUT);
}

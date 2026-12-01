// Écrit maquette/etat.json : résumé léger de l'état des données pour la page technique
// (évite de télécharger meteo.json, plusieurs Mo, juste pour connaître son heure).
// Lancé à chaque passage de la tâche GitHub, après l'enregistrement : publié, jamais versionné.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'maquette');
const read = f => { try { return existsSync(join(DIR, f)) ? JSON.parse(readFileSync(join(DIR, f), 'utf8')) : null; } catch { return null; } };
const trk = read('track.json'), ais = read('ais.json'), route = read('route.json'), meteo = read('meteo.json'), mb = read('meteo_bateau.json');
const last = a => a?.points?.length ? a.points[a.points.length - 1] : null;

const etat = {
  generated: new Date().toISOString(),
  declencheur: process.env.GITHUB_EVENT_NAME ? `${process.env.GITHUB_EVENT_NAME}${process.env.ORIGINE ? ' · ' + process.env.ORIGINE : ''}` : 'local',
  balise: { points: trk?.points?.length || 0, dernier: last(trk)?.[0] || null },
  ais: { dernier: last(ais)?.[0] || null, source: last(ais)?.[5] || null },
  route: route ? { calculee: route.generated, milles: route.courte?.milles, depuis: route.start?.t } : null,
  meteo: meteo ? { generated: meteo.generated, grilles: Object.fromEntries(Object.entries(meteo.grids).map(([k, g]) =>
    [k, { at: g.at || meteo.generated, appels: g.appels || g.nlat * g.nlon * 2, points: g.nlat * g.nlon, jours: Math.round(g.nt * g.dt / 86400) }])) } : null,
  meteo_bateau: { points: mb?.points?.length || 0, dernier: last(mb)?.[0] || null },
};
writeFileSync(join(DIR, 'etat.json'), JSON.stringify(etat));
console.log('état écrit', etat.generated, etat.declencheur);

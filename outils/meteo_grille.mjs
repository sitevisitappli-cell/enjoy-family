// Télécharge les prévisions Open-Meteo sur deux grilles et écrit maquette/meteo.json
//  - « large » : couloir Madère → Martinique, maille 1,5°, 14 j (vagues et courants ~10 j), pas de 3 h
//  - « fine »  : ±1° autour du bateau, maille 0,1°, 3 jours, pas horaire
// Variables : vent, rafales, température de l'air, pluie, nuages, pression (API forecast) ;
// vagues, houle, température de l'eau, courants (API marine). 7 et 9 variables par appel :
// sous le seuil de 10 au-delà duquel Open-Meteo compte un appel double.
// Usage : node outils/meteo_grille.mjs [lat] [lon]   (centre de la grille fine, sinon dernier point connu)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'maquette', 'meteo.json');

function lastPosition() {
  const pts = [];
  for (const f of ['track.json', 'ais.json']) {
    const p = join(ROOT, 'maquette', f);
    if (existsSync(p)) pts.push(...JSON.parse(readFileSync(p, 'utf8')).points);
  }
  pts.sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
  const l = pts.at(-1);
  return l ? [l[1], l[2]] : [32.7, -16.7];
}

const [cLat, cLon] = process.argv[3] ? [Number(process.argv[2]), Number(process.argv[3])] : lastPosition();
const r4 = v => Math.round(v * 4) / 4, r1 = v => Math.round(v * 10) / 10;

const GRIDS = {
  large: { lat0: 12, dlat: 1.5, nlat: 17, lon0: -62, dlon: 1.5, nlon: 33, days: 14, waveDays: 11 }, // 12° N → 36° N ; 14 j (au-delà, un appel compte double)
  // grille fine : 0,1° (≈ 6 milles), ±1° en latitude et ±1,4° en longitude, au pas horaire sur 3 jours
  fine: { lat0: r1(cLat) - 1, dlat: 0.1, nlat: 21, lon0: r1(cLon) - 1.4, dlon: 0.1, nlon: 29, days: 3, waveDays: 3, hourly: true },
};

async function fetchChunked(base, params, lats, lons, size = 150) {
  const out = [];
  for (let i = 0; i < lats.length; i += size) {
    const q = new URLSearchParams({ ...params, latitude: lats.slice(i, i + size).join(','), longitude: lons.slice(i, i + size).join(',') });
    let r;
    for (let essai = 0; ; essai++) {
      try { r = await fetch(`${base}?${q}`); }
      catch (e) { // coupure réseau passagère : on réessaie
        if (essai > 5) throw e;
        console.log(`  réseau indisponible (${e.cause?.code || e.message}), nouvelle tentative dans 20 s…`);
        await new Promise(ok => setTimeout(ok, 20000)); continue;
      }
      if (r.status !== 429 || essai > 6) break;
      console.log('  limite par minute atteinte, pause 62 s…');
      await new Promise(ok => setTimeout(ok, 62000));
    }
    if (!r.ok) throw new Error(`${base} → HTTP ${r.status} ${await r.text()}`);
    const j = await r.json();
    out.push(...(Array.isArray(j) ? j : [j]));
  }
  return out;
}

async function grid(name, g) {
  const lats = [], lons = [];
  for (let i = 0; i < g.nlat; i++) for (let j = 0; j < g.nlon; j++) {
    lats.push(+(g.lat0 + i * g.dlat).toFixed(3)); lons.push(+(g.lon0 + j * g.dlon).toFixed(3));
  }
  const common = g.hourly ? { timeformat: 'unixtime' } : { timeformat: 'unixtime', temporal_resolution: 'hourly_3' };
  const wind = await fetchChunked('https://api.open-meteo.com/v1/forecast',
    { ...common, hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation,cloud_cover,pressure_msl', wind_speed_unit: 'kn', forecast_days: g.days }, lats, lons);
  const wave = await fetchChunked('https://marine-api.open-meteo.com/v1/marine',
    { ...common, hourly: 'wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction', forecast_days: g.waveDays }, lats, lons);

  const t = wind[0].hourly.time, tw = wave[0].hourly.time;
  const n = lats.length, pack = (arr, k, f) => { const o = new Array(arr[0].hourly[k].length * n);
    arr.forEach((p, i) => p.hourly[k].forEach((v, s) => { o[s * n + i] = v == null ? -1 : f(v); })); return o; };
  console.log(`${name} : ${n} points, vent ${t.length} pas, vagues ${tw.length} pas`);
  return {
    lat0: g.lat0, dlat: g.dlat, nlat: g.nlat, lon0: g.lon0, dlon: g.dlon, nlon: g.nlon,
    t0: t[0], dt: t[1] - t[0], nt: t.length, ntw: tw.length,
    at: new Date().toISOString(), appels: n * 2, // date du téléchargement et appels consommés (une grille = 2 appels par point)
    ws: pack(wind, 'wind_speed_10m', v => Math.round(v * 10)),
    wg: pack(wind, 'wind_gusts_10m', v => Math.round(v * 10)),
    wd: pack(wind, 'wind_direction_10m', v => Math.round(v)),
    wh: pack(wave, 'wave_height', v => Math.round(v * 10)),
    whd: pack(wave, 'wave_direction', v => Math.round(v)),
    whp: pack(wave, 'wave_period', v => Math.round(v * 10)),
    sh: pack(wave, 'swell_wave_height', v => Math.round(v * 10)),
    shd: pack(wave, 'swell_wave_direction', v => Math.round(v)),
    shp: pack(wave, 'swell_wave_period', v => Math.round(v * 10)),
    // ajouts : -1 = pas de donnée ; décalages pour garder des entiers positifs et courts
    ta: pack(wind, 'temperature_2m', v => Math.round((v + 50) * 10)),       // (°C + 50) × 10
    pr: pack(wind, 'precipitation', v => Math.round(v * 10)),               // mm × 10, cumul du pas (1 h ou 3 h)
    cc: pack(wind, 'cloud_cover', v => Math.round(v)),                      // %
    ps: pack(wind, 'pressure_msl', v => Math.round((v - 900) * 10)),        // (hPa − 900) × 10
    st: pack(wave, 'sea_surface_temperature', v => Math.round((v + 50) * 10)), // (°C + 50) × 10
    cv: pack(wave, 'ocean_current_velocity', v => Math.round(v / 1.852 * 100)), // nœuds × 100 (Open-Meteo donne des km/h)
    cd: pack(wave, 'ocean_current_direction', v => Math.round(v)),           // ° vers où porte le courant
  };
}

// GRILLES=fine ne met à jour que la grille fine (les autres sont reprises du fichier existant)
const ONLY = (process.env.GRILLES || 'large,fine').split(',');
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const data = { generated: new Date().toISOString(), source: 'Open-Meteo (best match, CC-BY 4.0)', grids: {} };
for (const [k, g] of Object.entries(GRIDS)) {
  if (ONLY.includes(k)) data.grids[k] = await grid(k, g);
  else if (prev?.grids?.[k]) { data.grids[k] = prev.grids[k]; console.log(`${k} : reprise du fichier existant`); }
}
writeFileSync(OUT, JSON.stringify(data));
console.log('écrit', OUT, Math.round(JSON.stringify(data).length / 1024), 'Ko');

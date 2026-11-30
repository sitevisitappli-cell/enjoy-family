// Écoute le flux aisstream.io autour de Madère et cherche ENJOY FAMILY (MMSI 228336550).
// Clé lue dans AISSTREAM_KEY ou dans ../.env (jamais dans la page).
// Usage : node outils/ais_ecoute.mjs [secondes=180]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MMSI = 228336550;
const SECONDS = Number(process.argv[2] || 180);
const BOX = [[[32.2, -17.8], [33.3, -15.9]]]; // Madère et ses abords

let key = process.env.AISSTREAM_KEY;
if (!key) {
  try { key = readFileSync(join(ROOT, '.env'), 'utf8').match(/^AISSTREAM_KEY=(.+)$/m)?.[1].trim(); } catch {}
}
if (!key) { console.error('AISSTREAM_KEY manquante'); process.exit(1); }

const ships = new Map();
const hits = [];
let total = 0;

const ws = new WebSocket('wss://stream.aisstream.io/v0/stream');
ws.binaryType = 'arraybuffer';
ws.onopen = () => {
  ws.send(JSON.stringify({ APIKey: key, BoundingBoxes: BOX }));
  console.log(`connecté, écoute ${SECONDS} s sur la zone de Madère…`);
};
ws.onmessage = (ev) => {
  const txt = typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data);
  let m; try { m = JSON.parse(txt); } catch { return; }
  if (m.error) { console.error('erreur aisstream :', m.error); return; }
  if (m.MessageType === 'SubscriptionConfirmation') { console.log('abonnement confirmé'); return; }
  const md = m.MetaData || {};
  total++;
  ships.set(md.MMSI, (md.ShipName || '').trim());
  if (md.MMSI === MMSI) {
    const body = m.Message?.[m.MessageType] || {};
    const hit = {
      type: m.MessageType, time_utc: md.time_utc, lat: md.latitude, lon: md.longitude,
      sog: body.Sog ?? null, cog: body.Cog ?? null, heading: body.TrueHeading ?? null, name: (md.ShipName || '').trim(),
    };
    hits.push(hit);
    console.log('ENJOY FAMILY :', JSON.stringify(hit));
  }
};
ws.onerror = (e) => console.error('erreur WebSocket :', e.message || e.type);
ws.onclose = (e) => console.log(`connexion fermée (${e.code}${e.reason ? ' ' + e.reason : ''})`);

setTimeout(() => {
  try { ws.close(); } catch {}
  console.log(`\n${total} messages, ${ships.size} navires différents dans la zone`);
  for (const [id, name] of ships) console.log(`  ${id}  ${name}`);
  console.log(hits.length ? `ENJOY FAMILY vu ${hits.length} fois` : 'ENJOY FAMILY non reçu pendant l’écoute');
  if (hits.length) writeFileSync(join(ROOT, 'maquette', 'ais.json'), JSON.stringify({ updated: new Date().toISOString(), hits }));
  setTimeout(() => process.exit(0), 300);
}, SECONDS * 1000);

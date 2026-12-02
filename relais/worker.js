// Relais en lecture seule pour la page de suivi d'Enjoy Family.
// Le site Garmin MapShare interdit qu'une page web le lise directement (pas d'en-tête CORS) :
// ce Worker lit le flux de la balise, n'en garde que l'heure, la position, la vitesse et le cap
// (jamais le nom du titulaire ni l'IMEI), et renvoie le tout en JSON avec l'en-tête CORS.
// Réponse mise en cache 30 s pour ne pas solliciter Garmin à chaque visite.
//
// /julvic : même chose pour la balise inReach de Julvic, partagée par Garmin LiveTrack (page …/duoenjoyjulvic/).
// LiveTrack n'a pas de flux : on charge la page de la session pour son jeton csrf et son cookie, puis on lit
// l'API des positions (non documentée). Le cap est calculé entre deux points ; le nom du titulaire n'est jamais gardé.
// Le lien de partage est un secret Cloudflare : wrangler secret put JULVIC_LIVETRACK (valeur « <session>/<jeton> »).
// Réponse { boat: 'julvic', points } mise en cache 60 s.
//
// Minuteur (toutes les 15 min, voir wrangler.toml) : relance la tâche GitHub « Mise à jour du suivi »
// (balise, AIS, météo, route, publication), car les tâches planifiées de GitHub ne démarrent pas.
// Il faut un jeton GitHub limité à ce dépôt (droit « Actions : lecture et écriture »), enregistré
// comme secret Cloudflare : wrangler secret put GH_TOKEN. Le jeton ne figure jamais dans le code.
const FEED = 'https://eur-share.explore.garmin.com/Feed/Share/MOFBEF4O2W';

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors() });
    const url = new URL(req.url);
    const asked = url.searchParams.get('since') || '';
    const since = /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(asked) ? asked : new Date(Date.now() - 24 * 3600e3).toISOString().slice(0, 16) + 'Z';
    if (url.pathname === '/julvic') return julvic(env, ctx, since);
    const key = new Request(`https://relais.local/garmin?since=${since}`);
    const cache = caches.default;
    let res = await cache.match(key);
    if (!res) {
      const r = await fetch(`${FEED}?d1=${since}`, { headers: { 'User-Agent': 'enjoy-family-relais/1.0' } });
      if (!r.ok) return json({ error: `garmin ${r.status}` }, 502);
      const kml = await r.text(), points = [];
      for (const m of kml.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)) {
        const b = m[1], when = b.match(/<when>([^<]+)<\/when>/)?.[1];
        if (!when) continue;
        const v = n => b.match(new RegExp(`<Data name="${n}">\\s*<value>([^<]*)</value>`))?.[1];
        if (v('Valid GPS Fix') === 'False') continue;
        points.push([when, +(+v('Latitude')).toFixed(5), +(+v('Longitude')).toFixed(5),
          Math.round(parseFloat(v('Velocity')) / 1.852 * 10) / 10, parseFloat(v('Course'))]);
      }
      res = json({ points }, 200, 30);
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    return res;
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(relancer(env, event.cron));
  },
};

const UA = 'Mozilla/5.0 (enjoy-family-relais)'; // ASCII seulement : LiveTrack refuse un caractère accentué (403)
async function julvic(env, ctx, since) {
  const [S, T] = (env.JULVIC_LIVETRACK || '').split('/');
  if (!S || !T) return json({ boat: 'julvic', error: 'lien LiveTrack absent' }, 503);
  const key = new Request(`https://relais.local/julvic?since=${since}`);
  const cache = caches.default;
  let res = await cache.match(key);
  if (res) return res;
  const page = await fetch(`https://live.garmin.com/session/${S}/token/${T}`, { headers: { 'User-Agent': UA } });
  if (!page.ok) return json({ boat: 'julvic', error: `livetrack page ${page.status}` }, 502);
  const csrf = (await page.text()).match(/<meta[^>]+name="csrf-token"[^>]+content="([^"]+)"/)?.[1];
  if (!csrf) return json({ boat: 'julvic', error: 'livetrack csrf' }, 502);
  const cookie = page.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const r = await fetch(`https://live.garmin.com/api/sessions/${S}/track-points/common?token=${T}`,
    { headers: { 'Livetrack-Csrf-Token': csrf, Cookie: cookie, 'User-Agent': UA, Accept: 'application/json' } });
  if (!r.ok) return json({ boat: 'julvic', error: `livetrack api ${r.status}` }, 502);
  const { trackPoints = [] } = await r.json(), all = [];
  for (const p of trackPoints) {
    const t = Date.parse(p.dateTime), lat = p.position?.lat, lon = p.position?.lon;
    if (!isFinite(t) || !isFinite(lat) || !isFinite(lon)) continue;
    all.push([new Date(t).toISOString().replace('.000', ''), +lat.toFixed(5), +lon.toFixed(5), Math.round((p.speed || 0) * 1.943844 * 10) / 10, null]);
  }
  all.sort((a, b) => a[0].localeCompare(b[0]));
  all.forEach((p, i) => { p[4] = i ? Math.round(brg(all[i - 1], p)) : null; }); // cap : depuis le point précédent (calculé avant le filtre « since »)
  const from = Date.parse(since);
  res = json({ boat: 'julvic', points: all.filter(p => Date.parse(p[0]) >= from) }, 200, 60);
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
const rad = d => d * Math.PI / 180;
const brg = (a, b) => { const p1 = rad(a[1]), p2 = rad(b[1]), dl = rad(b[2] - a[2]);
  return (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * 180 / Math.PI + 360) % 360; };

async function relancer(env, cron) {
  if (!env.GH_TOKEN) { console.log('minuteur : pas de jeton GH_TOKEN, rien à relancer'); return; }
  const r = await fetch(`https://api.github.com/repos/${env.REPO}/actions/workflows/maj.yml/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28', 'user-agent': 'enjoy-family-relais/1.0', 'content-type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main', inputs: { origine: 'minuteur' } }),
  });
  // 204 = tâche lancée ; sinon le message de GitHub apparaît dans les journaux du Worker
  console.log(`minuteur ${cron} : GitHub ${r.status}${r.status === 204 ? '' : ' ' + (await r.text()).slice(0, 200)}`);
}

const cors = () => ({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' });
const json = (o, status = 200, maxAge = 0) => new Response(JSON.stringify(o), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${maxAge}`, ...cors() },
});

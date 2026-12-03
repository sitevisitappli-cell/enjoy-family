# Enjoy Family : suivi de traversée vers Le Marin

Plan détaillé de la V1 (carte et données). La 3D et le replay viendront dans un second temps.
**Périmètre :** la traversée commence au quai de Quinta do Lorde (Madère), le 30 novembre 2026. Ce qui précède n'est pas suivi.
Rédigé le 30 novembre 2026. Maquette : [maquette/index.html](maquette/index.html).
Outil provisoire : [outils/maj_trace.py](outils/maj_trace.py) lit la balise et écrit `maquette/track.json`, que la maquette recharge toutes les 5 min. Il préfigure `/api/track`.

---

## 0. Ce qui a été vérifié le 30 novembre 2026

| Élément | Résultat | Conséquence |
|---|---|---|
| Lien MapShare `eur-share.explore.garmin.com/MOFBEF4O2W` | Page publique, sans mot de passe (HTTP 200) | OK |
| Flux brut `…/Feed/Share/MOFBEF4O2W` | KML lisible (HTTP 200), sans clé | Source principale validée |
| Lecture directe depuis le navigateur | Refusée (pas d'en-tête CORS) | Le Worker doit servir de relais : c'était prévu |
| Appareil | inReach Mini 3 Plus | — |
| **Intervalle de suivi** | **Un point toutes les 4 h** (43 intervalles, tous de 4 h pile) | Pas 10 min comme supposé. La page sera à jour au mieux toutes les 4 h, sauf si l'équipage change le réglage |
| Historique avant le départ | 44 points du 8 au 15 oct. (Bretagne → Madère) | Hors périmètre : on demande le flux à partir du 30 nov. |
| **Point de départ (AIS dans la marina)** | MarineTraffic, AIS terrestre classe B : **32,741112° N, 16,712982° O** (32°44,47′ N, 16°42,78′ O), reçu le **30 nov. à 14:20:08 UTC**, 2,7 nœuds au 255°. C'est le bateau qui quitte son quai, à 61 m de sa place d'octobre (VesselFinder) | 1er point de la trace, marqué « AIS ». Relevé une fois à la main : le Worker n'interroge jamais MarineTraffic, ce que leurs conditions interdisent |
| AIS MarineTraffic | Reçoit le bateau chaque minute autour de Madère : 42 positions relevées à la main, du quai (14:15 UTC) à 15:36 UTC | Données utilisées dans la maquette (`maquette/ais.json`). API payante, et collecte automatique interdite par les conditions d'utilisation |
| aisstream.io (doc relue) | Usage conforme : abonnement en moins de 3 s, zone, MMSI en texte, compression activée. Aucun navire reçu autour de Madère (pas d'antenne). Vers 16:45 UTC, le serveur ne répond plus du tout, même pour Rotterdam | Inutilisable pour ce projet. Le service n'offre aucune garantie |
| aprs.fi (gratuit, non commercial) | Connaît ENJOY FAMILY, mais son dernier point date du 10 oct., au large de la Galice. Pas d'antenne à Madère | Complément possible près des côtes européennes. Ne remplace pas la balise |
| **Alternative gratuite retenue** | La balise Garmin, déjà payée : elle fonctionne partout, y compris au large où aucun AIS terrestre ne capte | Demander à l'équipage un intervalle de 10 à 30 min pour une trace aussi fine que celle de MarineTraffic |
| **Départ du 30 nov.** | **Balise relancée à 15:13 UTC** (« Tracking turned on from device ») : 32°42,10′ N 16°43,55′ O, 6,0 nœuds, cap 202,5°, à 2,5 milles au SSO du point AIS de départ | 1er point de la balise. Le prochain dira si l'intervalle est toujours de 4 h (vers 19:13 UTC) |
| AIS « vers Boqueirão » | Boqueirão est un lieu-dit de Caniçal, à 3 km du dernier point de la balise | Les deux sources concordent : le bateau est à Madère |
| MMSI 228336550 | Confirmé sur VesselFinder : ENJOY FAMILY, indicatif FAM5899, voilier de 14 × 4 m, pavillon français | Filtre AIS validé |
| Le Marin | Marina du Marin : 14,46815° N, 60,86818° O (OpenStreetMap) | Point d'arrivée |
| Distance directe point du 30 nov. → Le Marin | 2 640 milles (orthodromie) | La vraie route passera plus au sud, elle sera plus longue |
| Champs du flux | Vitesse en km/h, cap arrondi par pas de 22,5°, **nom du titulaire et IMEI de la balise inclus** | Conversion en nœuds. Le nom et l'IMEI ne sont jamais stockés ni affichés |
| Open-Meteo Marine | OK sans clé : hauteur, direction et période de vagues et de houle, température de l'eau, courant | — |
| Open-Meteo Forecast | OK sans clé : vent et rafales en nœuds, plusieurs points par requête | Grille de vent possible |
| Conditions Open-Meteo | Gratuit et non commercial : moins de 10 000 appels/jour, 5 000/h et 600/min. Licence CC-BY 4.0 | Mention « Open-Meteo » obligatoire dans les crédits de la carte |
| aisstream.io | Filtre jusqu'à 200 MMSI. Zone géographique obligatoire. Connexion directe depuis un navigateur interdite. 3 connexions par compte et 3 par IP | Faisable depuis le Worker, avec un risque lié aux IP partagées de Cloudflare (voir § 8) |
| Fond de carte OpenFreeMap | Styles `positron` et `liberty` OK, sans clé et sans quota | — |
| MapLibre GL | Version 5.24.1 disponible | — |
| OpenSeaMap (balisage marin) | Tuiles OK | Calque en option |
| Cloudflare Workers (gratuit) | 100 000 requêtes/jour, 10 ms de CPU (l'attente réseau ne compte pas), 5 crons par compte, 15 min max par cron, 50 sous-requêtes par exécution | Largement suffisant |
| Cloudflare KV (gratuit) | 100 000 lectures et 1 000 écritures par jour | Environ 130 écritures/jour prévues |

---

## 1. Objectif et périmètre de la V1

Un lien unique à envoyer à la famille. Il s'ouvre sur ordinateur et sur iPhone, sans application ni compte, et n'affiche que de la donnée.

**Dans la V1 :** carte plein écran avec la trace, la route directe restante et la position. Chiffres clés, étapes, profil de vitesse, météo affichable ou masquable. Mise à jour automatique.

**Hors V1 :** vue 3D, replay, AIS (option V1.1), messages de l'équipage.

---

## 2. Sources de données

### 2.1 Balise Garmin (source principale)

- URL : `https://eur-share.explore.garmin.com/Feed/Share/MOFBEF4O2W`
- Sans paramètre, le flux ne renvoie que le dernier point.
- Avec `?d1=2026-11-30T00:00Z`, il renvoie tous les points depuis le départ.
- **Lecture incrémentale :** à chaque passage, on demande `d1 = horodatage du dernier point connu + 1 s`. Le fichier reste petit et l'analyse prend moins de 10 ms de CPU.
- Champs conservés par point :

| Champ KML | Stocké sous | Traitement |
|---|---|---|
| `TimeStamp/when` | `t` | ISO UTC |
| `Latitude` / `Longitude` | `lat` / `lon` | 5 décimales |
| `Velocity` | `sog` | km/h ÷ 1,852 → nœuds, 1 décimale |
| `Course` | `cog` | degrés (précision 22,5°) |
| `Event` | `ev` | sert à détecter « Tracking turned on/off » |
| `Valid GPS Fix` | — | point ignoré s'il vaut `False` |

- Champs **jamais** conservés : `Name`, `Map Display Name`, `IMEI`, `Device Type`, `Elevation`.
- Champs à décider (voir § 9) : `Text` (messages envoyés depuis la balise) et `In Emergency`.
- Le KML est analysé avec des expressions régulières, car il n'y a pas de DOMParser dans les Workers. Un fichier d'exemple réel sert de test.

### 2.2 Météo Open-Meteo

- Au point du bateau :
  - `marine-api.open-meteo.com/v1/marine` → `wave_height`, `wave_direction`, `wave_period`, `swell_wave_height`, `swell_wave_direction`, `swell_wave_period`, `sea_surface_temperature`
  - `api.open-meteo.com/v1/forecast` → `wind_speed_10m`, `wind_direction_10m`, `wind_gusts_10m`, `temperature_2m` avec `wind_speed_unit=kn`
- Grille de vent : 5 × 5 points espacés de 1° autour du bateau, en une seule requête `forecast`.
- Rafraîchissement : toutes les heures, ou dès que le bateau a bougé de plus de 10 milles. Le Worker met le résultat en cache, et les visiteurs n'appellent jamais Open-Meteo directement.
- Budget : environ 27 appels par heure, soit 650 par jour pour une limite de 10 000.

### 2.3 AIS via aisstream.io (option V1.1)

- Intérêt : des positions près des côtes et au port, même quand la balise est coupée (le cas actuel).
- Le cron ouvre le WebSocket `wss://stream.aisstream.io/v0/stream` et envoie l'abonnement dans les 3 secondes :
  `{APIKey, BoundingBoxes: [[[-90,-180],[90,180]]], FiltersShipMMSI: ["228336550"], FilterMessageTypes: ["StandardClassBPositionReport","PositionReport"]}`
- Il écoute au maximum 90 s, garde la première position reçue, puis ferme la connexion. La clé est rangée dans le secret `AISSTREAM_KEY`.
- Les points AIS sont marqués `src: "a"` et ceux de la balise `src: "g"`. La page affiche toujours le plus récent des deux.

### 2.4 Carte

- MapLibre GL 5, avec le fond OpenFreeMap `positron` recoloré aux teintes crème du site. Pas de clé.
- Calque OpenSeaMap (balisage) en option, désactivé par défaut.
- Crédits obligatoires (OpenStreetMap, OpenFreeMap, Open-Meteo) dans le bouton « ⓘ » replié de MapLibre.

---

## 3. Architecture (Cloudflare, gratuit, sans GitHub)

```
                ┌──────────── Cloudflare Worker ─────────────┐
 Garmin KML ──▶ │ scheduled() toutes les 15 min              │
 Open-Meteo ──▶ │   1. lit les nouveaux points balise        │
 (aisstream) ─▶ │   2. ajoute à KV « track » si nouveaux     │
                │   3. météo si > 1 h ou > 10 milles         │
                │                                            │
 Navigateur ◀── │ fetch()                                    │
                │   /            → fichiers statiques        │
                │   /api/track   → KV « track » + « meta »   │
                │   /api/weather → KV « weather »            │
                └────────────────────────────────────────────┘
```

### 3.1 Arborescence

```
enjoy-family/
├─ wrangler.jsonc
├─ package.json            (wrangler en dépendance de dev)
├─ src/
│  ├─ worker.js            fetch() + scheduled()
│  ├─ garmin.js            lecture et analyse du KML
│  ├─ weather.js           appels Open-Meteo
│  └─ ais.js               V1.1
├─ public/
│  ├─ index.html
│  ├─ app.js               carte, calculs, panneau
│  ├─ style.css
│  ├─ fonts/Inter-*.woff2  hébergée sur place, sans appel à Google Fonts
│  ├─ robots.txt           Disallow: /
│  └─ _headers             X-Robots-Tag: noindex, nofollow
└─ test/
   └─ garmin-sample.kml    vrai flux (nom et IMEI retirés)
```

### 3.2 Configuration

```jsonc
{
  "name": "enjoy-family-XXXXXX",        // suffixe aléatoire = URL non devinable
  "main": "src/worker.js",
  "compatibility_date": "2026-11-30",
  "assets": { "directory": "public", "binding": "ASSETS" },
  "kv_namespaces": [{ "binding": "KV", "id": "…" }],
  "triggers": { "crons": ["*/15 * * * *"] },
  "vars": {
    "MAPSHARE_HOST": "eur-share.explore.garmin.com",
    "MAPSHARE_ID": "MOFBEF4O2W",
    "TRACK_START": "2026-11-30T00:00Z",
    "DEPART_NAME": "Quinta do Lorde",
    "DEPART_TIME": "2026-11-30T14:20:08Z", // fix AIS MarineTraffic dans la marina
    "DEPART_LAT": "32.741112",
    "DEPART_LON": "-16.712982",
    "DEST_NAME": "Le Marin",
    "DEST_LAT": "14.46815",
    "DEST_LON": "-60.86818"
  }
}
```

### 3.3 Stockage KV

| Clé | Contenu | Écritures |
|---|---|---|
| `track` | `[[t, lat, lon, sog, cog, src, ev], …]` | seulement s'il y a de nouveaux points |
| `meta` | dernier passage, dernière erreur, nombre de points | à chaque passage (96/jour) |
| `weather` | conditions au bateau + grille de vent + heure du modèle | ~24/jour |

Volume : 4 h d'intervalle → 6 points/jour. Même à 10 min, un mois de traversée ferait environ 4 300 points (~250 Ko), bien sous la limite de 25 Mo d'une valeur KV.

### 3.4 Réponses de l'API

`GET /api/track`, avec un cache navigateur de 60 s :

```json
{
  "boat": { "name": "Enjoy Family" },
  "dest": { "name": "Le Marin", "lat": 14.46815, "lon": -60.86818 },
  "checkedAt": "2026-11-30T15:00:12Z",
  "points": [["2026-10-08T07:24:30Z", 47.49269, -3.03002, 9.4, 180, "g", "on"], …]
}
```

`GET /api/weather` :

```json
{
  "at": "2026-11-30T15:00Z",
  "boat": { "wind": 4.8, "windDir": 76, "gust": 12.2, "wave": 0.84, "waveDir": 17,
            "wavePeriod": 9.2, "swell": 0.62, "swellDir": 339, "swellPeriod": 10.6, "sst": 21.5 },
  "grid": [[lat, lon, wind, windDir], …]
}
```

### 3.5 Budget gratuit

| Ressource | Limite gratuite | Usage prévu |
|---|---|---|
| Exécutions du cron | 5 crons par compte | 1 cron, 96 exécutions/jour |
| CPU par exécution | 10 ms | ~2 à 4 ms (lecture incrémentale) |
| Sous-requêtes par exécution | 50 | 3 à 6 |
| Écritures KV | 1 000/jour | ~125 |
| Lectures KV | 100 000/jour | 2 par visite |
| Requêtes Worker | 100 000/jour | 2 appels API par visite + 1 toutes les 5 min par onglet ouvert |
| Open-Meteo | 10 000/jour | ~650 |

---

## 4. Calculs (faits dans le navigateur)

Le Worker ne fait que collecter. Tous les chiffres sont calculés par la page à partir des points.

- **Distance :** formule de haversine, rayon 3 440,065 milles.
- **Parcouru :** somme des segments entre points consécutifs, à partir du point AIS de départ dans la marina. Valeur minimale, puisque le bateau ne va pas en ligne droite pendant 4 h. Affiché avec une décimale sous 100 milles.
- **Restant :** distance directe entre le dernier point et Le Marin. Le libellé est « Restant (direct) ».
- **Vitesse et cap :** valeurs du dernier point de la balise, en nœuds et en degrés.
- **Moyenne 24 h :** distance parcourue entre les points des 24 dernières heures, divisée par la durée réelle entre le premier et le dernier de ces points. Affiche « — » si ces points couvrent moins de 6 h (les manœuvres de sortie de port fausseraient la moyenne).
- **Arrivée estimée :** maintenant + restant ÷ moyenne 24 h. Affiche « — » si la moyenne est sous 1 nœud ou si le bateau est en escale.
- **Étapes :** une escale commence quand le bateau reste dans un rayon de 1 mille pendant au moins 6 h, quand la balise envoie « Tracking turned off », ou quand aucun point n'arrive pendant plus de 12 h. Chaque étape affiche son départ, son arrivée, sa distance, sa durée et sa vitesse moyenne.
- **Noms des escales :** une petite table de ports connus (Quinta do Lorde, Funchal, Las Palmas, Santa Cruz de Tenerife, Mindelo, Le Marin) est comparée au point le plus proche dans un rayon de 15 milles. Sinon, on affiche les coordonnées.
- **Jour X :** compté depuis le départ de l'étape en cours.
- **Formats :** français (`6,8`, `1 176`), heures dans le fuseau du visiteur, coordonnées en degrés et minutes décimales (`32°44,49′ N`), « il y a 2 h » mis à jour chaque minute.

---

## 5. Interface

Design : fond crème `#faf8f4` (panneaux) et `#f0ece4` (terre sur la carte), texte anthracite, police Inter, sobre. Aucune légende, aucun message éditorial.

### 5.1 Carte

- Trace parcourue : trait plein anthracite.
- Points de la balise : petits ronds. Un clic ou un toucher affiche l'heure, la vitesse et le cap du point.
- Route restante : tirets fins jusqu'au Marin, en orthodromie.
- Bateau : flèche orientée selon le cap.
- Le Marin : un point et son nom.
- Boutons, de 44 px minimum : recentrer sur le bateau, afficher ou masquer la météo, crédits « ⓘ ».
- Réservé pour la phase 2 : une bascule Carte / 3D.

### 5.2 Panneau de données

**Ordre des blocs :**
1. Nom du bateau, destination, jour X de l'étape et heure du dernier point (« il y a … »)
2. Vitesse, cap, moyenne 24 h
3. Parcouru, restant, arrivée estimée
4. Position (coordonnées) et source (balise ou AIS)
5. Profil de vitesse de l'étape en cours (courbe simple, une valeur par point)
6. Étapes (tableau)
7. Météo, si elle est affichée

### 5.3 Disposition selon l'écran

| Écran | Disposition |
|---|---|
| Ordinateur (≥ 900 px) | Carte plein écran, panneau fixe à droite (360 px) qui défile, carte décalée pour que le bateau reste centré dans la zone visible |
| iPhone portrait | Carte plein écran et panneau en bas qu'on fait glisser. Replié : vitesse, cap, dernier point. Déplié (~75 % de la hauteur) : tout le reste |
| iPhone paysage (hauteur ≤ 540 px) | Comme l'ordinateur, panneau à droite de 300 px |

**Contraintes iPhone :** respect de l'encoche et de la barre du bas (`viewport-fit=cover` et `env(safe-area-inset-*)`), hauteur en `100dvh`, pas de zoom de la page (seule la carte se zoome), double-tap désactivé sur les boutons, gestes de carte fluides.

### 5.4 Météo affichable

- Bouton « Météo », masqué par défaut. Le choix est retenu sur l'appareil (`localStorage`).
- **Activée :**
  - un bloc Météo dans le panneau : vent (force, direction, rafales), mer (hauteur, direction, période), houle, température de l'eau et heure du modèle ;
  - des flèches de vent sur la grille 5 × 5, chacune avec sa force en nœuds.
- Masquer la météo ne coupe pas sa collecte, qui servira à la 3D.

### 5.5 Mise à jour

- La page recharge `/api/track` toutes les 5 minutes et dès que l'onglet redevient visible.
- Pas de rechargement complet : seuls la trace et les chiffres sont mis à jour.

---

## 6. Confidentialité

- **URL non devinable :** nom du Worker avec un suffixe aléatoire, et un sous-domaine de compte `*.workers.dev` neutre (pas ton nom).
- **Non indexée :** balise `<meta name="robots" content="noindex,nofollow">`, en-tête `X-Robots-Tag` et `robots.txt` qui interdit tout.
- **Aucune donnée personnelle :** ni nom du titulaire, ni IMEI, ni lien vers la page MapShare.
- **Aucun traceur :** pas d'analytics ni de Google Fonts.
- **Aperçu de lien :** une balise Open Graph « Enjoy Family → Le Marin » pour WhatsApp et iMessage, sans carte ni position.

---

## 7. Étapes de réalisation et critères de validation

### Phase 0 : préparation (toi, ~10 min)
- [ ] Compte Cloudflare gratuit, avec un sous-domaine `workers.dev` neutre
- [ ] Node.js installé sur l'ordi (`node -v` ≥ 20)
- [ ] Claude Code lance `npx wrangler login`, et tu valides dans le navigateur

### Phase 1 : collecte
- [ ] Le Worker et le KV sont créés, le cron toutes les 15 min est actif
- [ ] Le premier passage récupère tout l'historique depuis `TRACK_START`
- [ ] **Test à faire en premier :** vérifier que Garmin répond bien aux serveurs de Cloudflare
- ✅ Validé quand `/api/track` renvoie les points depuis le 30 nov., sans nom ni IMEI, et que `meta.checkedAt` avance tous les quarts d'heure

### Phase 2 : page carte et données
- [ ] Carte, trace, points, route restante, bateau et Le Marin
- [ ] Panneau sur les trois dispositions (ordinateur, iPhone portrait, iPhone paysage)
- [ ] Chiffres, profil de vitesse et étapes
- ✅ Validé quand la trace part du quai de Quinta do Lorde, que « Parcouru » vaut 2,5 milles au 1er point, que l'arrivée estimée affiche « — » tant qu'il n'y a pas assez de points, et que tout fonctionne sur iPhone Safari

### Phase 3 : météo
- [ ] Collecte horaire, endpoint `/api/weather`, bouton et flèches de vent
- ✅ Validé quand les valeurs affichées sont identiques à un appel Open-Meteo manuel au même point

### Phase 4 : tests et envoi
- [ ] iPhone Safari (portrait et paysage), un Android avec Chrome, ordinateur avec Chrome, Safari et Firefox
- [ ] 4G faible : la page s'affiche en moins de 3 s
- [ ] Envoi du lien à la famille

### Option V1.1 : AIS
- [x] Clé aisstream obtenue. Elle est rangée en local dans `.env` (hors des fichiers servis) et deviendra le secret `AISSTREAM_KEY` du Worker
- [ ] `ais.js`, vérification du MMSI via le nom renvoyé par `ShipStaticData`. Script d'essai : [outils/ais_ecoute.mjs](outils/ais_ecoute.mjs)
- ✅ Validé quand une position AIS plus récente que le dernier point de la balise apparaît près d'une côte

---

## 8. Risques

| Risque | Probabilité | Parade |
|---|---|---|
| La balise est coupée lors d'une escale ou d'une panne de batterie | Moyenne : c'est déjà arrivé du 15 oct. au 30 nov. | La page affiche le dernier point et son heure. L'AIS (V1.1) prend le relais près des côtes |
| Intervalle de 4 h jugé trop espacé | Certaine | Demander un réglage à 30 min ou 1 h, à arbitrer avec la batterie et le forfait. La page n'a rien à changer |
| Garmin bloque les requêtes venant de Cloudflare | Faible | Test en phase 1. Repli : lecture depuis le navigateur via un petit relais |
| aisstream refuse la connexion (IP partagées Cloudflare, service en bêta) | Moyenne | L'AIS reste une option, et la balise suffit |
| Le format du flux Garmin change | Faible | Test sur le fichier d'exemple et erreur enregistrée dans `meta` |
| Dépassement des 10 ms de CPU | Faible | Lecture incrémentale et calculs dans le navigateur |

---

## 9. À demander à l'équipage ou à décider

1. ~~Relancer le suivi de la balise~~ : fait le 30 nov. à 15:13 UTC.
2. **Intervalle de suivi :** garder 4 h ou passer à 30 min ou 1 h ?
3. **Escale prévue** avant la traversée : directe depuis Madère, ou via les Canaries ou le Cap-Vert ?
4. **Messages de la balise** (champ `Text`) : les afficher ou non ? Désactivés par défaut.
5. **Champ « In Emergency »** (déclenchement d'un SOS) : l'afficher sur la page familiale ou l'ignorer ?

---

## 10. Phase suivante : 3D et replay

Elle reprend le brief existant : monocoque de 14 m gris anthracite avec liseré doré, Three.js, gîte selon le vent réel, houle réelle, jour et nuit, caméras libre, pont, drone et poursuite, interpolation entre les points, replay accéléré.

La V1 la prépare déjà : la météo est collectée même quand elle est masquée, la bascule Carte / 3D est réservée, et les points sont horodatés et orientés.

---

## 11. Ajouts du 30 novembre : météo colorée, route la plus courte, AIS, replay

Ces ajouts sont dans la maquette ([maquette/index.html](maquette/index.html) et [maquette/app.js](maquette/app.js)). La 3D reste pour plus tard.

### 11.1 Carte et ouverture
- **Fond de carte :** OpenFreeMap « liberty » (mer bleue, relief, routes, noms), à la place du fond crème.
- **À l'ouverture :** centré sur le bateau, zoom 9,5 (on voit le bateau et l'île la plus proche). Le bouton ⛶ montre toute la traversée.

### 11.2 Calques météo colorés
- **Bouton Météo → Vent | Vagues.** Masqué par défaut, le choix est retenu sur l'appareil.
- **Lisibilité des îles :** le calque météo est glissé juste au-dessus de la mer. Les terres (Natural Earth) et leurs côtes sont redessinées par-dessus, puis les routes et les noms. Opacité 55 %.
- **Grille large :** couloir de Madère à la Martinique, maille de 1,5°. Vent sur 16 jours, vagues sur environ 10 jours, pas de 3 h.
- **Grille fine :** 0,25° sur ±2,5° autour du bateau, à 3 jours.
- **Rendu :** couleurs de 0 à 40 nœuds (vent) ou de 0 à 6 m (vagues). Flèches de direction plus ou moins denses selon le zoom, échelle chiffrée.
- **Bloc « Météo au bateau » :** à l'heure choisie sur la frise. Dans le futur, c'est la météo prévue au dernier point connu.
- **Script :** [outils/meteo_grille.mjs](outils/meteo_grille.mjs) écrit `maquette/meteo.json`. Une mise à jour complète coûte environ 2 500 appels Open-Meteo. En production : grille large 2 fois par jour et grille fine toutes les 6 h, soit environ 7 200 appels par jour pour une limite gratuite de 10 000.

### 11.3 Route la plus courte (pas de routage météo, à la demande)
- **Script :** [outils/route_courte.mjs](outils/route_courte.mjs) écrit `maquette/route.json`. Ni météo ni polaire.
- **Méthode :**
  - plus court chemin du dernier point connu jusqu'au Marin, en contournant les terres (côtes Natural Earth 1:10 M, [maquette/land.json](maquette/land.json)) avec une **marge de sécurité de 2 milles** ;
  - le tracé est ensuite lissé en arcs de grand cercle (un point tous les 20 milles) ;
  - pour arriver dans la baie du Marin : point d'approche au sud-ouest de Sainte-Anne, puis entrée de baie.
- **Résultat (depuis le point AIS de 15:36 UTC) : 2 655 milles**, contre 2 639 en ligne droite pure, qui ne contourne pas Madère. Aucun segment ne touche une terre, ce qui est vérifié après calcul.
- **Sur la carte :** pointillé doré. Dans le panneau : « Restant » vaut la distance de cette route, et « Arrivée » vaut cette distance divisée par la moyenne sur 24 h (« — » tant qu'il y a moins de 6 h de points).
- **En production :** à recalculer à chaque nouveau point. Le calcul prend environ 2,5 s : dans le navigateur, ou par le script lancé depuis un ordinateur. C'est trop lourd pour le Worker gratuit.

### 11.4 Trace façon MarineTraffic et replay
- **Trace :** AIS et balise fusionnés. Segments colorés selon la vitesse, flèches de cap colorées à partir du zoom 9, popup par point (heure, vitesse, cap, source).
- **Profil de vitesse :** mêmes couleurs. Axe en heures pour une étape de moins de 36 h.
- **Frise :**
  - « Rejouer » zoome sur la trace et la rejoue du quai jusqu'à maintenant, avec un bateau fantôme blanc ;
  - « Lecture » ou le curseur font défiler la prévision météo jusqu'à 16 jours ;
  - aucune position future n'est inventée.

### 11.5 AIS : ce qui marche, ce qui ne marche pas (tests du 30 nov.)
| Source | Gratuit | Résultat pour ENJOY FAMILY |
|---|---|---|
| MarineTraffic | site oui, API non | **Reçoit le bateau chaque minute autour de Madère.** Seule source qui le voit aujourd'hui. Collecte automatique interdite, donc relevé à la main (`ais.json`) |
| aisstream.io | oui | **En panne générale** (handshake qui expire, ticket GitHub du 29 nov.). Pas d'antenne à Madère quand il marchait |
| **Open Waters AIS** | **oui, sans clé** | Agrège AISHub, des antennes bénévoles, la Norvège, la Finlande et aisstream. Connaît le bateau, mais son dernier signal date du 15 oct. Couverture mesurée en 30 min : **Madère 0 navire, Canaries 473, Martinique 0**. Branché automatiquement : [outils/ais_openwaters.mjs](outils/ais_openwaters.mjs) |
| aprs.fi | oui (clé gratuite) | Dernier point le 10 oct. (Galice). Pas d'antenne à Madère |
| VesselFinder (site, widget) | oui | Dernier signal terrestre le 15 oct. Ne voit pas le départ |
| VesselAPI | 150 appels/mois | AIS terrestre seulement, couverture à tester (compte nécessaire) |
| VesselFinder API satellite | non (≈ 330 € / 10 000 crédits, 10 crédits par position satellite) | Voit le bateau partout, y compris au large |

**Conclusion :**
- **Aucun réseau AIS gratuit ne couvre Madère, ni l'océan au large.** L'AIS terrestre porte à quelques dizaines de milles des antennes.
- **Ce qui est branché :** Open Waters (gratuit, automatique). Il ajoutera les positions dès qu'une antenne du réseau entend le bateau, aux Canaries ou au Cap-Vert s'il y passe, et en Martinique si une antenne y est ajoutée.
- **Pour un AIS qui marche partout gratuitement,** il faut que **le bateau envoie lui-même sa position par Internet**. Il faut une connexion à bord (Starlink, par exemple) et Signal K avec le module `aisreporter`, qui publie vers MarineTraffic, AISHub ou Open Waters. À demander à l'équipage.
- **La balise Garmin** reste la source garantie au large. À passer de 4 h à 10–30 min si possible.

### 11.6 Données de la maquette
| Fichier | Contenu | Produit par |
|---|---|---|
| `maquette/track.json` | Points de la balise depuis le 30 nov. | [outils/maj_trace.py](outils/maj_trace.py) |
| `maquette/ais.json` | Positions AIS : MarineTraffic (relevé manuel) + Open Waters (automatique) | à la main + [outils/ais_openwaters.mjs](outils/ais_openwaters.mjs) |
| `maquette/meteo.json` | Grilles vent et vagues | [outils/meteo_grille.mjs](outils/meteo_grille.mjs) |
| `maquette/route.json` | Route la plus courte | [outils/route_courte.mjs](outils/route_courte.mjs) |
| `maquette/land.json` | Côtes de la zone (Natural Earth, domaine public) | extraction unique |

---

## 12. Mise en ligne (30 novembre)

- **Hébergement retenu : GitHub Pages + GitHub Actions** (plutôt que Cloudflare). Les scripts tournent tels quels, sans réécriture, même quand l'ordinateur est éteint.
- **Dépôt public :** https://github.com/sitevisitappli-cell/enjoy-family. Commits signés avec l'adresse anonyme GitHub, sans e-mail personnel.
- **Page :** https://sitevisitappli-cell.github.io/enjoy-family/ (exclue des moteurs de recherche).
- **Tâche automatique** [.github/workflows/maj.yml](.github/workflows/maj.yml) :
  - toutes les 15 min : balise Garmin, AIS Open Waters, route la plus courte ;
  - météo : grille fine (0,1°, horaire, 3 jours) toutes les 6 h, grille large (1,5°, 14 jours) à 00 h et 12 h UTC, soit environ 7 100 appels par jour pour une limite de 10 000 ;
  - puis enregistrement des fichiers JSON et publication. Chaque étape peut échouer sans bloquer les autres.
- **Données MarineTraffic :** la page publique ne garde que le point de départ (quai, 14:15 UTC) et la dernière position relue à la main (16:27 UTC). La trace minute par minute reste en local dans `prive/` (exclu de Git), par respect des conditions de MarineTraffic.
- **Carte :** fond marin Open Waters Seamap (ODbL), météo sous les terres, **vent, vagues et houle animés** (particules comme le suivi de la Route du Rhum ; les vagues et la houle avancent dans leur sens de propagation, à une vitesse liée à leur période ; plus de flèches noires), étiquette sous le curseur avec coordonnées, vent, vagues et houle, limite jour/nuit, quadrillage, compteur de temps en mer, coordonnées sous le curseur.
- **Météo :** grille fine de 0,1° au pas horaire sur 3 jours autour du bateau, grille large de 1,5° sur 16 jours.
- **Points à surveiller :**
  - GitHub peut retarder les tâches planifiées de quelques minutes ;
  - Open-Meteo est appelé depuis des adresses partagées par GitHub : en cas de refus, l'ancienne météo est conservée ;
  - prévenir l'équipage pour l'intervalle de la balise (10 à 30 min).

- **Position estimée (ajout du 30 nov., à la demande) :** entre deux vrais points, un bateau en tirets dorés avance tout seul depuis le dernier point reçu. Il utilise la vitesse et le cap moyens de la dernière heure d'AIS, ou des deux derniers points de la balise. Il se recale à chaque nouveau point, n'est pas estimé au-delà de 24 h et figure dans le panneau (ligne « Estimée »).
- **Décompte « Mise à jour de la position » :** une pastille en haut de la carte indique le temps restant avant le prochain point de la balise Garmin (intervalle mesuré, 4 h par défaut). Le point apparaît ensuite sur la page au prochain passage de la tâche automatique (15 min au plus).
- **Frise :** uniquement ce qui a été fait, du départ jusqu'à maintenant, sans prévision. Réglage de vitesse : Temps réel, ×2, ×10, ×60, ×600, ×3600.
- **Direct :** la page interroge elle-même Open Waters (AIS) toutes les minutes, et toutes les 20 s autour de l'heure attendue du prochain point de la balise. Pour la balise Garmin, dont le site refuse les lectures depuis une page web, un relais Cloudflare Worker gratuit ([relais/worker.js](relais/worker.js)) lit le flux, retire nom et IMEI, et renvoie du JSON (cache de 30 s). Dès qu'il est en ligne, son adresse va dans `LIVE_GARMIN` (maquette/app.js). La tâche GitHub continue d'archiver les données toutes les 15 min.
- **Relais en ligne (30 nov., 18:58 UTC) :** https://enjoy-family-relais.enjoy-family-relais.workers.dev (compte Cloudflare gratuit, déploiement : `cd relais && npx wrangler deploy`). La page l'interroge toutes les minutes, et toutes les 20 s autour de l'heure attendue du prochain point.
- **Position estimée (réglage) :** cap du dernier point reçu, vitesse moyenne des 15 dernières minutes, sinon entre les deux derniers points.
- **Panneau redessiné (30 nov.) :** bandeau marine en dégradé (nom, badge « Jour », voyant en direct vert, jaune ou gris selon la fraîcheur du dernier point), barre de progression de la traversée avec un voilier, cartes de chiffres colorées avec icônes, mini-boussole pour le cap, blocs en cartes arrondies, étapes en frise.
- **Panneau réductible :** sur ordinateur, un bouton le replie à droite et un bouton « Infos » le rouvre (choix mémorisé). Sur iPhone, trois hauteurs : titre seul, normal, déplié (bouton ou glissement).
- **Temps de mer :** sous « Jour N », temps écoulé depuis le top départ officiel (quai de Quinta do Lorde, 15:15 heure de Paris), en jours, heures et minutes.
- **Heures (30 nov.) :** bloc « Heures » dans le panneau avec trois horloges : Paris, à bord (fuseau nautique, 1 h par 15° de longitude, qui recule au fil de la traversée) et Le Marin. En dessous, lever et coucher du soleil à la position du bateau (heure de bord, méthode NOAA) et phase de la lune avec son pourcentage d'éclairement.
- **Mode nuit :** bouton lune dans les boutons de la carte. Par défaut, la page suit le réglage clair ou sombre de l'appareil ; un choix fait avec le bouton est mémorisé. La carte marine est recolorée (clair et sombre inversés, teintes gardées), le panneau, la frise, les boutons et le graphique passent en sombre.
- **Carte Cap :** la mini-boussole est au-dessus de la valeur (ex. « 223° SSO »).

## 13. Ajouts du 1er décembre (relus en local avant publication)

- **Minuteur Cloudflare :** les tâches planifiées de GitHub ne démarraient pas. Le relais ([relais/worker.js](relais/worker.js)) relance la tâche « Mise à jour du suivi » toutes les 15 min (déclencheur `*/15 * * * *`, jeton GitHub limité au dépôt, droit Actions en écriture, rangé en secret Cloudflare `GH_TOKEN`). La planification GitHub est retirée pour ne pas doubler les appels météo.
- **Page technique :** `technique.html`, non liée et non référencée : balise, relais, minuteur et passages GitHub, AIS Open Waters, données publiées, estimation du quota Open-Meteo. Elle lit `etat.json`, écrit à chaque passage (publié, jamais versionné).
- **Météo :** en plus du vent et de la houle, température de l'air, pluie, nuages, pression (API forecast, 7 variables) et température de l'eau, courants (API marine, 9 variables), sans appel supplémentaire. Nouveaux calques Courant (particules), Pluie (nuages en voile gris, pluie en couleur) et Pression (isobares tous les 4 hPa, centres A et D). Bloc « Météo au bateau » toujours affiché.
- **Sur la route · 3 jours :** vent, rafales, houle et pluie toutes les 12 h aux positions estimées sur la route la plus courte, à la moyenne 24 h (pas de routage).
- **Distance par jour et records :** barres par jour de mer, meilleure journée, vitesse max, plus forte rafale (modèle). La météo au passage du bateau est archivée dans `meteo_bateau.json` (outils/meteo_bateau.mjs).
- **Unités :** nœuds et milles, ou km/h et km (bouton dans le bandeau, choix mémorisé).
- **Correction :** la vue d'ensemble dézoomait jusqu'au monde entier (marge du panneau comptée deux fois).

## 14. Vue 3D (2 décembre, écrite et vérifiée en local)

- **Bouton 3D** (cube) en haut des boutons de la carte : la scène remplace la carte ; le panneau, la frise et les chiffres restent. Un second appui revient à la carte. Choix mémorisé sur l'appareil.
- **Fichier :** [maquette/3d.js](maquette/3d.js) (module), chargé au premier appui avec Three.js 0.182 depuis unpkg (355 Ko) : rien n'est téléchargé tant qu'on reste sur la carte. `3d.js` entre dans le calcul du numéro de version de la tâche GitHub.
- **Ce que montre la scène, à l'instant de la frise (replay compris) :** le bateau à la position du moment (trace, puis estime au-delà du dernier point), au cap et à la vitesse du moment ; la mer construite avec la houle (hauteur, période, direction), la mer du vent et le clapot du modèle Open-Meteo au bateau (8 composantes de Gerstner, calculées sur la carte graphique) ; la gîte estimée depuis le vent réel et l'angle au bateau (25° au plus) ; les voiles réglées selon l'allure (bôme et génois sous le vent, creux selon la force, faseyement face au vent, affalées à l'arrêt ou avant le départ) ; le pavillon dans le vent apparent ; sillage et vagues d'étrave selon la vitesse ; moutons par vent fort ; ciel et lumière selon la hauteur réelle du soleil (aube, crépuscule, nuit), couverture nuageuse du modèle, pluie dessinée quand le modèle en prévoit, étoiles et lune (phase et position) la nuit, feux de navigation et hublots éclairés la nuit ; couleur de l'eau selon sa température.
- **Caméras :** Poursuite (derrière le bateau, suit le cap ; glisser pour tourner, molette ou pincement pour la distance), Pont (à la barre bâbord ; glisser pour regarder autour), Drone (tourne lentement autour du bateau).
- **Étiquette** en bas à gauche : allure et amures, gîte estimée, vent apparent (valeurs calculées, pas mesurées).
- **Bateau :** Sun Odyssey 490 construit en géométrie, sans modèle téléchargé, aux cotes publiées (Jeanneau, Wikipédia d'après sailboatdata) : coque 14,0 m, hors tout 14,42 m avec la delphinière, flottaison 13,2 m, bau 4,47 m, tirant d'eau 2,23 m ; gréement fractionné I 16,61 m, J 5,69 m, P 16,79 m, E 5,79 m (grand-voile 57,8 m², génois 53,6 m²), deux étages de barres de flèche poussantes, mât sur le rouf, tête de mât à 20,3 m au-dessus de l'eau. Formes du modèle : étrave droite et delphinière, bouchain vif à l'arrière qui s'efface vers l'avant, bau maximal porté loin sur l'arrière, tableau inversé fermé par la plage de bain, passavants qui descendent au niveau du cockpit, rouf bas et long à face avant en pente avec grandes baies et casquette vitrée, deux longues baies de coque par bord, cockpit en teck ouvert sur l'arrière (banquettes, table, hiloires, sièges de barreur), arceau de grand-voile, deux barres à roue, quille à bulbe, deux safrans inclinés, balcons, chandeliers et filières, winches, écoutes, capots de pont. Nom sur le tableau et les hanches.
- **Rendu :** le bateau se reflète dans l'eau (rendu en miroir à demi-résolution, déformé par les vagues) ; les voiles et la coque portent leur ombre sur la mer selon la position réelle du soleil ; le ciel du moment sert d'éclairage d'ambiance et de reflet sur le gelcoat, l'inox et les vitrages (recalculé toutes les 2,5 s ou quand le soleil bouge) ; sillage en relief (bourrelet d'étrave, vagues divergentes à l'angle de Kelvin, vagues transversales derrière le tableau, longueur selon la vitesse) en plus de l'écume ; teck à lattes et antidérapant dessinés dans le shader (pas de texture téléchargée) ; laizes des voiles ; ombres portées en 2048 px.
- **Couleurs et équipements d'après deux photos du bord (2 déc. au soir) :** coque anthracite à fin liseré orange sous le livet ; pont, passavants, plage avant et dessus de rouf en teck (seule la face avant du rouf reste en gelcoat) ; grand-voile et génois en membrane gris clair (lignes de fibres et laizes dessinées) ; gennaker rouge amuré sur la delphinière, hissé aux allures portantes par vent maniable (angle au vent entre 95° et 165°, vent réel ≤ 18 nd), le génois restant enroulé ; son point d'écoute reste devant le plan de la grand-voile quelle que soit l'ouverture de la bôme ; capote sombre entre le rouf et l'arceau ; portique arrière blanc avec deux panneaux solaires, jambes de force et bossoirs ; annexe semi-rigide blanche suspendue en travers derrière le tableau.
- **Lecture et interaction (2 déc. au soir) :** la trace parcourue est dessinée sur l'eau derrière le bateau (ligne pleine, couleur de la vitesse comme sur la carte) et la route devant (en replay la suite réelle de la trace, sinon la route la plus courte, en tirets dorés) ; les deux suivent les vagues puisqu'elles sont peintes par le shader de la mer, et s'effacent sous la coque. En vue Pont sur téléphone, le gyroscope fait tourner le regard (permission iPhone demandée au premier choix de la vue Pont, le cap de départ est pris à ce moment, le doigt ajoute un décalage) ; le pincement et la molette zooment en vue Pont (champ divisé jusqu'à 3) comme ils rapprochent dans les autres vues. Mode Cinéma dans le groupe caméra : six plans de 11 s qui s'enchaînent (arrière, travers, étrave, hanche bâbord, dessus, drone) avec dérive lente et léger rapprochement. Bouton image (appareil photo) : rendu immédiat de la vue, recadré sur la zone visible (sans ce qui est sous le panneau), avec en bas la date, la position, la vitesse et le cap de l'instant affiché ; encodage synchrone pour rester dans le geste de l'utilisateur, feuille de partage sur écran tactile, téléchargement sur ordinateur. Julvic n'apparaît pas sur cette page : décision de l'utilisateur, les pages Enjoy Family et duoenjoyjulvic restent séparées.
- **Réalité augmentée (2 déc. au soir, demande de l'utilisateur) :** rien ne cache le bateau (première version à étiquettes HTML refusée : « on ne voit plus le bateau »). Sur l'eau, peints par le shader de la mer façon retransmission de voile et **fixes par rapport au bateau** (retour sur la version tournée vers la caméra : « cela bouge trop, je le veux propre dans le sens du bateau, plus transparent ») : rose des caps autour du bateau (anneau à 11 m, graduation tous les 30°, nord plus long et plus marqué), « N » à 17,6 m au nord, et « 6,4 nd / cap 248° » dans le sillage, 16 m derrière le bateau et 6 m à tribord de la trace, qui s'efface sous le texte (sur téléphone, où le sillage est sous les commandes : par le travers tribord, 7 m, un peu sur l'arrière). Les textes se lisent dans le sens de la marche (haut des lettres vers l'étrave, comme un marquage au sol), étirés dans ce sens pour rester lisibles vus de bas ; ils sont lus sur la position de grille de la mer (vP0) et non sur la position déplacée par les vagues, donc ils montent et descendent avec la houle sans se déformer ; opacité 60 % au plus (rose 45 %) ; atlas canvas (bandes de 512×128, blanc à fin liseré sombre, redessiné quand le texte change) lu dans des rectangles orientés ; masqués par la coque, atténués la nuit et au loin, unité choisie. Le vent est aussi sur l'eau : flèche blanche translucide posée au vent du bateau (de 13,5 m à 4,5 m du centre, 2,6 m de large : vue de bas elle se raccourcit), traversant la rose et pointant vers la coque, et « Vent 7 nd · SE » juste au-delà de la rose, à 15,5 m au vent, lu dans le sens de la marche. Historique des retours : la première flèche à 16–25 m était « trop loin » ; l'utilisateur a proposé « la flèche dans le ciel avec la vitesse et ce vent en bas » ; une flèche 3D blanche (« pas transparent, vraiment moche ») puis un cadran de vent vectoriel translucide fixe à l'écran (« pas assez RA, je préférais avant ») ont été refusés → retour à la flèche peinte sur l'eau, rapprochée du bateau pour rester dans le champ.
- **Néon (2 déc. au soir, demande de l'utilisateur) :** la nuit, le nom « ENJOY FAMILY » du tableau arrière et des hanches s'allume en néon rouge : même texte dessiné avec un halo et un cœur rose clair, ajouté par-dessus le décalque doré en mélange additif avec une couleur supérieure à 1 (le tube sature en rose clair, le rouge domine), plus un halo rouge très flou sur un plan plus grand que le nom (2,8 × 0,72 m au tableau, bande de 3,8 à 6,6 m sur les hanches) qui déborde sur la coque ; opacité égale à la nuit (du crépuscule civil à −14° de soleil). Le reflet dans l'eau les reprend automatiquement.
- **Performance :** 61 images/s à pleine résolution (écran Retina) sur Mac M3 dans le volet navigateur de l'app, 60 000 triangles, une centaine d'appels de dessin. Si une image dépasse 34 ms environ, le reflet est d'abord coupé, puis la résolution baisse (anciens iPhone). Le rendu s'arrête quand on revient à la carte.
- **Vérification :** sur la vraie carte graphique dans le volet navigateur de l'app (toutes les caméras, jour, crépuscule, nuit, vues rapprochées sous tous les angles) et par captures sans fenêtre (Chrome, rendu logiciel) sur ordinateur et iPhone ; aucune erreur de page. Sur iPhone (panneau en bas), la distance et le champ de la caméra sont corrigés pour que le décalage de vue ne grossisse pas l'image.
- **Limites :** gîte, réglage des voiles et mouvement sur les vagues sont des estimations tirées du modèle météo, pas des mesures ; le cap n'est connu qu'aux points reçus (rotation lissée à 30°/s) ; les vagues s'animent en temps réel même pendant le replay accéléré.

## 15. Page à deux bateaux : Enjoy Family et Julvic (2 décembre, écrite et vérifiée en local)

- **Adresse :** …/enjoy-family/duoenjoyjulvic/, liée nulle part depuis la page principale. Fichiers : [maquette/duoenjoyjulvic/index.html](maquette/duoenjoyjulvic/index.html) et [maquette/duoenjoyjulvic/app.js](maquette/duoenjoyjulvic/app.js), même présentation et mêmes calculs que la page principale (sans la vue 3D).
- **Julvic :** MMSI 228011600, parti de Mindelo (Cap-Vert) le 1er décembre à 13 h 39 UTC (heure MarineTraffic), à destination du Marin comme Enjoy Family. Route la plus courte : `BATEAU=julvic node outils/route_courte.mjs` écrit `maquette/julvic/route.json` (1 926 milles le 2 déc. au point de 16 h 59 UTC). Un bateau sans destination connue (`dest: null` dans `BOATS`) n'aurait ni route, ni distance restante, ni arrivée.
- **Sources de Julvic :**
  - balise inReach partagée par Garmin LiveTrack (pas de MapShare) : [outils/julvic_livetrack.mjs](outils/julvic_livetrack.mjs) écrit `maquette/julvic/track.json`. LiveTrack n'a pas de flux : la page de la session donne un jeton csrf et un cookie, puis l'API des positions (non documentée) répond. Pas de cap fourni : il est calculé entre deux points ;
  - AIS Open Waters : le même outil que pour Enjoy Family (`AIS_MMSI`, `AIS_OUT`, `AIS_START`) écrit `maquette/julvic/ais.json` ;
  - MarineTraffic (gratuit, 24 h d'historique) : la trace du 1er déc. 20 h 15 → 22 h 00 UTC a été relue à la main et reste dans `prive/` et `maquette/julvic/ais_prive.json` (non publiés). Seuls le départ (heure MarineTraffic, position de la Marina Mindelo d'après OpenStreetMap) et la dernière position relue sont publiés. Le segment 13 h 39 → 20 h 15 n'est plus disponible ;
  - météo au bateau : `BATEAU=julvic DEPART=… node outils/meteo_bateau.mjs` (grille large de meteo.json ; pas de grille fine, quota Open-Meteo).
- **Lien LiveTrack :** jamais dans le code. Secret GitHub `JULVIC_LIVETRACK`, fichier `.env` en local, secret Cloudflare pour le relais. Valeur : `<session>/<jeton>`.
- **Relais :** route `/julvic` dans [relais/worker.js](relais/worker.js), réponse `{ boat: 'julvic', points }` en cache 60 s. La page ignore toute réponse qui ne nomme pas le bateau (l'ancien relais renvoie Enjoy Family à toutes les adresses).
- **Ce qui change par rapport à la page principale :** couleur par bateau (Enjoy Family doré, Julvic violet) sur la flèche, la bordure de la trace, les cartes, l'horloge à bord et les courbes ; deux cartes résumé côte à côte (toucher une carte centre le bateau) ; distance entre les deux bateaux dans le bandeau ; tableaux comparatifs (Chiffres, position, météo, étapes, distance par jour) ; frise commune depuis le premier départ ; bouton recentrer : les deux bateaux dans l'écran.
- **Prochaine position :** un décompte par bateau en haut de la carte (anneau à sa couleur), calculé sur l'intervalle médian de ses propres points de balise (4 h pour les deux ; Julvic émet à hh:59:30 UTC).
- **Noms sur la carte :** en vue éloignée, le nom d'un port de départ s'efface tant que le nom d'un bateau le recouvre.
- **Tâche GitHub :** quatre étapes ajoutées (balise, AIS, météo et route de Julvic) ; numéro de version propre à la page à deux bateaux (`maquette/duoenjoyjulvic/version.txt`).

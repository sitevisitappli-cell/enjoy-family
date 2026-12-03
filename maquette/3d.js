// Vue 3D : le voilier Enjoy Family dans la mer, le vent et la lumière réels de l'instant affiché sur la frise.
// Chargé à la demande par app.js (bouton 3D) ; Three.js n'est téléchargé qu'à ce moment-là.
// Repère monde : X vers l'est, Y vers le haut, Z vers le sud (−Z = nord). Le bateau reste à l'origine : la mer défile sous lui.
// Repère bateau : avant = −Z, tribord = +X, y = 0 à la flottaison. Les angles de la météo sont des caps compas « d'où ça vient ».
const THREE_URL = 'https://unpkg.com/three@0.182.0/build/three.module.min.js';
const G = 9.81, PI = Math.PI, rad = d => d * PI / 180, deg = r => r * 180 / PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, f) => a + (b - a) * f;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => ((b - a + 540) % 360) - 180; // de a vers b, en degrés signés
let THREE = null, R = null; // R : tout l'état de la scène

/* ---------- Astronomie : soleil et lune vus du bateau (précision ~0,5°, suffisante pour la lumière) ---------- */
function altAz(ra, dec, gmst, lat, lon) { // ra, dec, gmst en radians ; azimut depuis le nord vers l'est
  const ha = gmst + rad(lon) - ra, phi = rad(lat);
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) + PI;
  return { alt, az };
}
const gmstOf = d => rad(((280.46061837 + 360.98564736629 * d) % 360 + 360) % 360);
function sunPos(t, lat, lon) {
  const d = t / 864e5 - 10957.5, g = rad((357.529 + .98560028 * d) % 360), q = (280.459 + .98564736 * d) % 360;
  const L = rad(q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)), e = rad(23.439 - 3.6e-7 * d);
  return altAz(Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), Math.asin(Math.sin(e) * Math.sin(L)), gmstOf(d), lat, lon);
}
function moonPos(t, lat, lon) {
  const d = t / 864e5 - 10957.5, L = rad(218.316 + 13.176396 * d), M = rad(134.963 + 13.064993 * d), F = rad(93.272 + 13.22935 * d);
  const l = L + rad(6.289) * Math.sin(M), b = rad(5.128) * Math.sin(F), e = rad(23.439);
  const ra = Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)), dec = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
  return altAz(ra, dec, gmstOf(d), lat, lon);
}
const dirOf = ({ alt, az }) => [Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)];

/* ---------- Mer : vagues de Gerstner (houle + mer du vent + clapot) et sillage, calculés sur la carte graphique ---------- */
const NW = 8;
const OCEAN_VS = `
uniform float uTime, uSpeed; uniform vec2 uOffset, uFwd; uniform vec4 uW[${NW}]; uniform float uQ[${NW}];
varying vec3 vPos; varying vec3 vN; varying float vH; varying vec2 vP0;
// sillage : bourrelet d'étrave, vagues divergentes (angle de Kelvin) et vagues transversales derrière le tableau
float wake(vec2 p) {
  float along = dot(p, uFwd), across = abs(dot(p, vec2(-uFwd.y, uFwd.x))), d = 7. - along; if (d < 0.) return 0.;
  float sp = clamp(uSpeed / 3., 0., 1.4), lam = max(6.2832 * uSpeed * uSpeed / 9.81, 1.5);
  float h = .13 * sp * exp(-pow((across - .7 - .14 * d) / .8, 2.)) * exp(-pow((d - 1.4) / 1.7, 2.));
  float dv = across - .354 * d; h += .045 * sp * cos(6.2832 * dv / (lam * .55)) * exp(-dv * dv / 1.4) * exp(-d / 32.) * smoothstep(0., 3., d);
  float b = d - 14.; if (b > 0.) h += .07 * sp * sin(6.2832 * b / lam - 1.3) * exp(-b / (14. + 6. * sp)) * exp(-pow(across / (2.3 + .12 * b), 2.));
  return h;
}
void main() {
  vec2 P = position.xz + uOffset; float rr = length(position.xz);
  vec3 disp = vec3(0.); vec3 n = vec3(0., 1., 0.);
  for (int i = 0; i < ${NW}; i++) {
    float A = uW[i].z, k = uW[i].w; if (A <= 0.) continue;
    float L = 6.2832 / k; float fade = 1. - smoothstep(L * 25., L * 70., rr); A *= fade; // les petites vagues ne sont plus dessinées au loin
    vec2 D = uW[i].xy; float w = sqrt(9.81 * k), ph = k * dot(D, P) - w * uTime, C = cos(ph), S = sin(ph), Q = uQ[i], WA = k * A;
    disp.x += Q * A * D.x * C; disp.z += Q * A * D.y * C; disp.y += A * S;
    n.x -= D.x * WA * C; n.z -= D.y * WA * C; n.y -= Q * WA * S;
  }
  if (uSpeed > .3 && rr < 90.) { float e = .3, wk = wake(position.xz); disp.y += wk;
    n.x -= (wake(position.xz + vec2(e, 0.)) - wk) / e; n.z -= (wake(position.xz + vec2(0., e)) - wk) / e; }
  vec3 wp = vec3(position.x + disp.x, disp.y, position.z + disp.z);
  vPos = wp; vN = normalize(n); vH = disp.y; vP0 = position.xz; // vP0 : position de grille, sans le déplacement horizontal des vagues (les décalques ne se déforment pas)
  gl_Position = projectionMatrix * modelViewMatrix * vec4(wp, 1.);
}`;
const OCEAN_FS = `
uniform float uTime; uniform vec2 uOffset, uFwd; uniform vec3 uSun, uSunCol, uMoon, uSkyZ, uSkyH, uWater;
uniform float uSunI, uMoonI, uAmb, uFoam, uRipple, uHmax, uFog, uSpeed;
uniform mat4 uMirVP; uniform sampler2D uMir; uniform float uMirOn;          // reflet du bateau (rendu en miroir)
uniform vec2 uShd[6]; uniform float uShdOn; uniform vec2 uHullC; uniform float uHullOn; // ombres des voiles (2 triangles) et de la coque (ellipse) sur l'eau
uniform vec2 uPath[18]; uniform vec3 uPathCol[18]; uniform int uPathN, uPathCur; uniform float uPathOn;   // trace parcourue et route restante, en mètres autour du bateau
uniform float uRoseOn;                                                                                        // rose des caps peinte sur l'eau autour du bateau (nord marqué)
uniform sampler2D uLab; uniform vec4 uLabA[4], uLabB[4]; uniform int uLabN;                                   // textes peints sur l'eau : centre et direction de lecture (A), demi-tailles et bande de l'atlas (B)
varying vec3 vPos; varying vec3 vN; varying float vH; varying vec2 vP0;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
float edge(vec2 a, vec2 b, vec2 p) { vec2 e = b - a; return (e.x * (p.y - a.y) - e.y * (p.x - a.x)) / max(length(e), 1e-3); }
float tri(vec2 a, vec2 b, vec2 c, vec2 p) { float sg = sign(edge(a, b, c)); return smoothstep(-.5, .35, min(min(edge(a, b, p), edge(b, c, p)), edge(c, a, p)) * sg); }
void main() {
  vec3 V = normalize(cameraPosition - vPos); float dist = length(cameraPosition - vPos);
  vec2 W = vPos.xz + uOffset, q = W * .9 + vec2(uTime * .5, -uTime * .35);
  float det = 1. / (1. + dist * .02);
  vec3 N = normalize(normalize(vN) + vec3(noise(q) - .5, 0., noise(q.yx * 1.7 + 3.1) - .5) * .14 * uRipple * det
    + vec3(noise(W * 3.1 + uTime * .9) - .5, 0., noise(W * 2.7 - uTime * .7) - .5) * .06 * uRipple * det);
  float NdV = max(dot(N, V), 0.), F = .02 + .98 * pow(1. - NdV, 5.);
  // ombres portées sur l'eau : voiles (translucides) et coque
  float occl = 0.;
  if (uShdOn > .5) occl = max(tri(uShd[0], uShd[1], uShd[2], vPos.xz), tri(uShd[3], uShd[4], uShd[5], vPos.xz)) * .55;
  if (uHullOn > .5) { vec2 qh = vPos.xz - uHullC; float u = dot(qh, uFwd), v = dot(qh, vec2(-uFwd.y, uFwd.x));
    occl = max(occl, (1. - smoothstep(.75, 1.25, u * u / 46. + v * v / 5.3)) * .8); }
  float lit = 1. - occl * uSunI;
  vec3 Rf = reflect(-V, N); vec3 sky = mix(uSkyH, uSkyZ, pow(clamp(Rf.y, 0., 1.), .5)), reflCol = sky;
  if (uMirOn > .5) { vec4 cp = uMirVP * vec4(vPos, 1.); if (cp.w > 0.) { vec2 suv = cp.xy / cp.w * .5 + .5 + N.xz * .07 * det;
    if (suv.x > 0. && suv.x < 1. && suv.y > 0. && suv.y < 1.) { vec4 m = texture2D(uMir, suv); reflCol = mix(sky, m.rgb, m.a); } } }
  vec3 water = uWater * (uAmb + uSunI * lit * (.3 + .7 * max(dot(N, uSun), 0.)) + uMoonI * .25);
  float sss = max(dot(V, -uSun), 0.) * clamp(vH / max(uHmax, .05) * .7 + .3, 0., 1.) * uSunI * lit; // soleil derrière la crête : eau translucide
  water += vec3(.03, .30, .32) * sss * .45;
  vec3 col = mix(water, reflCol, F);
  float rs = max(dot(Rf, uSun), 0.); col += uSunCol * (pow(rs, 700.) * 2.5 + pow(rs, 60.) * .22) * uSunI * lit;
  float rm = max(dot(Rf, uMoon), 0.); col += vec3(.75, .8, .95) * (pow(rm, 600.) * 1.3 + pow(rm, 40.) * .07) * uMoonI;
  // écume : moutons par vent fort, sillage et vague d'étrave du bateau
  float crest = smoothstep(.5, 1., vH / max(uHmax, .05)) * uFoam;
  float n2 = noise(W * 1.5 + uTime * .25) * noise(W * .35 - uTime * .05);
  float foam = crest * smoothstep(.2, .5, n2);
  float along = dot(vPos.xz, uFwd), across = abs(vPos.x * uFwd.y - vPos.z * uFwd.x);
  if (uSpeed > .3 && along < 7.) {
    float back = max(-along, 0.), sp = clamp(uSpeed / 3., 0., 1.), len = 14. + uSpeed * 9.;
    float width = 1.7 + .09 * back;
    float wk = (1. - smoothstep(width * .4, width, across)) * exp(-back / len) * sp * .55 * (.2 + .8 * noise(vPos.xz * .9 + vec2(0., uTime * .6)) * noise(vPos.xz * 2.3 - vec2(uTime * .3, 0.)) * 1.6);
    float v = abs(across - 1.9 - back * .354); // vagues d'étrave en V (angle de Kelvin)
    wk += (1. - smoothstep(.25, 1.0, v)) * exp(-back / 13.) * sp * .4 * (.4 + .6 * noise(vPos.xz * 1.4 + uTime * .4)); // écume des vagues divergentes, près du bateau seulement
    float bw = 7. - along; wk += smoothstep(1.6, .4, abs(across - .75 - .14 * bw)) * smoothstep(0., .5, bw) * smoothstep(4., 1.5, bw) * sp * .9; // écume de l'étrave
    wk *= smoothstep(7., 3., along) + smoothstep(3.5, 5.5, along) * step(along, 7.); foam += wk;
  }
  vec3 foamCol = vec3(.93, .95, .97) * (uAmb * .9 + uSunI * lit * .95 + uMoonI * .35);
  col = mix(col, foamCol, clamp(foam, 0., 1.));
  // rose des caps en transparence : anneau à 11 m, graduation tous les 30°, nord plus long et plus marqué
  float arb = (.3 + .7 * clamp(uAmb * 1.3 + uSunI + uMoonI, 0., 1.)) * (1. - smoothstep(400., 900., dist)); // luminosité des éléments de réalité augmentée (jour, nuit, lointain)
  float labm = 0.; // 1 sous un texte posé sur l'eau : la trace s'y efface
  if (uRoseOn > .5) { float rr = length(vP0), prx = fwidth(rr) + .02, brg = atan(vP0.x, -vP0.y); // relèvement depuis le bateau, 0 = nord, sens horaire
    float ring = 1. - smoothstep(.1, .1 + prx, abs(rr - 11.)), ang = mod(brg + .2618, .5236) - .2618, tw = max(.0055, prx * .5 / 11.); // demi-largeur angulaire : 6 cm à 11 m, au moins un demi-pixel
    float cardinal = step(abs(mod(brg + .7854, 1.5708) - .7854), tw * 1.5), tick = (1. - smoothstep(tw, tw + prx / 11., abs(ang))) * step(11., rr) * (1. - step(12.1 + 1.1 * cardinal, rr));
    float north = (1. - smoothstep(tw * 1.6, tw * 1.6 + prx / 11., abs(brg))) * step(11., rr) * (1. - step(14.4, rr));
    float ra = max(max(ring * .5, tick * .6), north) * arb;
    col = mix(col, vec3(.97, .98, 1.), ra * .45);
    // textes et flèche posés sur l'eau (vitesse et cap, N, flèche de vent, vent) : rectangles orientés, lus dans l'atlas
    for (int i = 0; i < 4; i++) { if (i >= uLabN) break; vec4 la = uLabA[i], lb = uLabB[i]; vec2 lu = la.zw, lv = vec2(lu.y, -lu.x), lp = vP0 - la.xy; float ls = dot(lp, lu) / lb.x, lt = dot(lp, lv) / lb.y;
      if (abs(ls) < 1. && abs(lt) < 1.) { vec4 tx = texture2D(uLab, vec2(ls * .5 + .5, lb.z + (.5 - lt * .5) * lb.w)); col = mix(col, tx.rgb * (.4 + .6 * arb), tx.a * .6 * (.55 + .45 * arb)); labm = max(labm, 1. - smoothstep(.78, 1., max(abs(ls), abs(lt)))); } } }
  // trace parcourue (pleine, couleur de la vitesse comme sur la carte) et route restante (tiretée, dorée), posées sur l'eau, effacées sous le bateau
  if (uPathOn > .5) { float bright = .12 + .88 * clamp(uAmb * 1.3 + uSunI * .9 + uMoonI * .6, 0., 1.);
    for (int i = 0; i < 17; i++) { if (i >= uPathN - 1) break;
      vec2 a = uPath[i], ab = uPath[i + 1] - a; float L = max(length(ab), .01); vec2 dv = ab / L, ap = vP0 - a; float tt = clamp(dot(ap, dv), 0., L), d = length(ap - dv * tt);
      float px = fwidth(d) + .02, w = max(.42, 1.3 * px), al = (1. - smoothstep(w - px, w + px, d)) * smoothstep(6., 13., length(vPos.xz)) * (1. - labm * .9); // demi-largeur : 0,42 m au moins, sinon un peu plus d'un pixel
      if (i >= uPathCur) al *= mix(1. - smoothstep(5.4, 6., mod(tt, 9.5)), .7, clamp(px / 2.5, 0., 1.)); // tirets de 6 m devant, fondus en ligne continue au loin
      col = mix(col, uPathCol[i + 1] * bright, al * .85); } }
  float fog = 1. - exp(-pow(dist * uFog, 2.)); col = mix(col, uSkyH, fog);
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
/* ---------- Ciel : dégradé selon la hauteur du soleil, halo, nuages (couverture du modèle), étoiles la nuit ---------- */
const SKY_VS = `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position.z = gl_Position.w; }`;
const SKY_FS = `
uniform vec3 uSun, uSunCol, uZen, uHor, uCloudCol; uniform float uSunI, uNight, uCloud, uTime; uniform vec2 uDrift;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p) { return noise(p) * .5 + noise(p * 2.03 + 1.7) * .25 + noise(p * 4.1 + 9.2) * .125 + noise(p * 8.3 + 3.3) * .0625; }
void main() {
  vec3 d = normalize(vDir); float y = max(d.y, 0.);
  vec3 col = mix(uHor, uZen, pow(y, .42));
  float cs = dot(d, uSun);
  col += uSunCol * (pow(max(cs, 0.), 6.) * .22 + pow(max(cs, 0.), 160.) * 1.2) * uSunI * (1. - uCloud * .6);
  col += uSunCol * smoothstep(.99955, .99985, cs) * 5. * step(-.03, uSun.y) * (1. - uCloud * .4);
  if (uNight > 0.) { vec3 c = floor(d * 260.); vec3 f = fract(d * 260.) - .5; float h = hash3(c);
    float st = step(.9965, h) * smoothstep(.42, .08, length(f)) * (.35 + .65 * hash3(c + 7.)) * uNight * (1. - uCloud);
    col += vec3(st) * .9; }
  if (d.y > .005) { vec2 uv = d.xz / d.y * 1500.; float c = fbm(uv * .00055 + uDrift);
    float th = .92 - .78 * uCloud, cl = smoothstep(th, th + .3, c) * smoothstep(.0, .09, d.y);
    col = mix(col, uCloudCol, cl * .96); }
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* ---------- Géométrie : loft (surfaces réglées entre sections), bouchage, foils, couleurs par sommet ---------- */
// couleurs : [r, g, b] ou [r, g, b, m] ; m = matière lue par deckMat() (0 gelcoat lisse, 1 antidérapant, 2 teck)
function geom(pos, col, mat, idx) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('mat', new THREE.Float32BufferAttribute(mat, 1)); g.setIndex(idx); g.computeVertexNormals(); return g; }
function loft(rings, cols, closed) { // rings : stations × points [x,y,z] ; cols : même forme
  const pos = [], col = [], mat = [], idx = [], n = rings[0].length;
  rings.forEach((r, i) => r.forEach((p, j) => { pos.push(...p); const c = cols[i][j]; col.push(c[0], c[1], c[2]); mat.push(c[3] || 0); }));
  const m = closed ? n : n - 1;
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < m; j++) {
    const a = i * n + j, b = i * n + (j + 1) % n, c = (i + 1) * n + j, d = (i + 1) * n + (j + 1) % n; idx.push(a, c, b, b, c, d); }
  return geom(pos, col, mat, idx);
}
function fan(ring, c) { // bouche un contour plan fermé par un éventail depuis son centre
  const pos = [], col = [], mat = [], idx = [], n = ring.length, cx = ring.reduce((s, p) => s + p[0], 0) / n, cy = ring.reduce((s, p) => s + p[1], 0) / n, cz = ring.reduce((s, p) => s + p[2], 0) / n;
  const put = p => { pos.push(...p); col.push(c[0], c[1], c[2]); mat.push(c[3] || 0); }; put([cx, cy, cz]); ring.forEach(put);
  for (let j = 0; j < n; j++) idx.push(0, j + 1, (j + 1) % n + 1);
  return geom(pos, col, mat, idx);
}
function tint(g, c) { // géométrie Three (boîte, tube…) peinte d'une couleur par sommet
  const n = g.attributes.position.count, col = new Float32Array(n * 3), mat = new Float32Array(n).fill(c[3] || 0); for (let i = 0; i < n; i++) col.set([c[0], c[1], c[2]], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('mat', new THREE.BufferAttribute(mat, 1)); return g;
}
const naca = (u, c) => 5 * .12 * c * (.2969 * Math.sqrt(u) - .126 * u - .3516 * u * u + .2843 * u ** 3 - .1015 * u ** 4); // demi-épaisseur d'un profil NACA 0012
function foil(root, tip, ny = 6) { // root / tip : { c : corde, z : bord d'attaque, y } ; quille et safrans
  const rings = [], cols = [], NU = 14;
  for (let j = 0; j <= ny; j++) { const f = j / ny, c = lerp(root.c, tip.c, f), z0 = lerp(root.z, tip.z, f), y = lerp(root.y, tip.y, f), ring = [];
    for (let i = 0; i <= NU; i++) { const u = i / NU; ring.push([naca(u, c), y, z0 + u * c]); } for (let i = NU - 1; i > 0; i--) { const u = i / NU; ring.push([-naca(u, c), y, z0 + u * c]); }
    rings.push(ring); cols.push(ring.map(() => COL.dark)); }
  return loft(rings, cols, true);
}
function deckMat(extra = {}) { // gelcoat, antidérapant ou teck selon l'attribut « mat » de chaque sommet (motifs calculés dans le shader, sans texture)
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: 0, side: THREE.DoubleSide, envMapIntensity: .55, ...extra });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float mat; varying float vMat; varying vec3 vLoc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = mat; vLoc = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vMat; varying vec3 vLoc;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vMat > 1.5) { float px = vLoc.x / .07, pz = vLoc.z / 2.2 + h21(vec2(floor(px), 0.)), fx = fract(px), fz = fract(pz);
  float seam = smoothstep(0., .1, fx) * smoothstep(1., .9, fx) * smoothstep(0., .015, fz) * smoothstep(1., .985, fz);
  float grain = .88 + .12 * vn(vec2(vLoc.x * 120., vLoc.z * 3.)), tone = .88 + .24 * h21(vec2(floor(px), floor(pz)));
  diffuseColor.rgb *= mix(vec3(.3), vec3(1.), seam) * grain * tone; }
else if (vMat > .5) diffuseColor.rgb *= .94 + .06 * vn(vLoc.xz * 80.);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vMat > 1.5) roughnessFactor = .8; else if (vMat > .5) roughnessFactor = .92; else roughnessFactor = .55;');
  };
  return m;
}
/* ---------- Le bateau : Jeanneau Sun Odyssey 490 ----------
   Cotes du constructeur et des bases de données : coque 14,0 m, hors tout 14,42 m (delphinière), flottaison 13,2 m, bau 4,47 m, tirant d'eau 2,23 m ;
   gréement fractionné I 16,61 m, J 5,69 m, P 16,79 m, E 5,79 m (grand-voile 57,8 m², génois 53,6 m²), deux étages de barres de flèche poussantes ;
   étrave droite, bouchain vif à l'arrière, tableau inversé ouvert sur une plage de bain, passavants qui descendent au niveau du cockpit, deux barres, deux safrans. */
const LH = 14.0, HB = 2.235, MAST_Z = -1.6, TOP_Y = 20.3, SPRIT_Z = -7.42, SOLE = .62, WELL_Z = 2.1, E = 5.79;
const zAt = s => LH / 2 - LH * s, sAt = z => (LH / 2 - z) / LH;                    // s = 0 au tableau arrière, 1 à l'étrave
const halfBeam = s => { if (s < .42) return HB * (.875 + .125 * Math.sqrt(1 - ((.42 - s) / .42) ** 2)); const t = (s - .42) / .58; return Math.max(.02, HB * Math.pow(Math.max(0, 1 - t * t * t), .75)); };
const sheer = s => 1.3 + .42 * s * s - .4 * sstep(.34, 0, s);                        // livet : 1,72 m à l'étrave, 0,90 m au tableau
const bottom = s => .14 - .7 * Math.pow(Math.sin(PI * Math.pow(s, .9)), .6);          // fond de carène sans la quille ; sort de l'eau près des extrémités
const chineY = s => .3 + .25 * s, chineFade = s => sstep(.5, .68, s), nSec = s => 2.7 - 1.5 * s; // bouchain (hauteur, effacement vers l'avant), rondeur des sections
const camb = (x, b) => .08 * (1 - (x / b) ** 2);                                     // bouge du pont
const COL = { hull: [.15, .16, .18], gold: [.93, .5, .12], boot: [.85, .83, .78], anti: [.1, .1, .12], deck: [.9, .89, .85, 1], gel: [.95, .94, .9, 0], teak: [.6, .5, .38, 2], glass: [.09, .13, .18], dark: [.12, .12, .14], canvas: [.2, .21, .23, 1], rib: [.9, .9, .88, 0] };
function chineX(s) { const b = halfBeam(s), sh = sheer(s), bo = bottom(s), ych = chineY(s), n = nSec(s);
  const smooth = b * Math.pow(Math.max(0, 1 - Math.pow((sh - ych) / (sh - bo), n)), 1 / n); return lerp(b * (.955 - .03 * s), smooth, chineFade(s)); }
function hullX(s, y) { const ych = chineY(s), xc = chineX(s); return y >= ych ? lerp(xc, halfBeam(s), (y - ych) / (sheer(s) - ych)) : xc; } // demi-largeur à la hauteur y (au-dessus du bouchain)
function section(s) { // demi-section tribord, du livet à la quille : [points, couleurs]
  const b = halfBeam(s), sh = sheer(s), bo = bottom(s), ych = chineY(s), xch = chineX(s), n = nSec(s), pts = [], cs = [];
  const z = s === 0 ? y => LH / 2 - (sh - y) * .21 : () => zAt(s); // tableau arrière inversé (12°)
  const add = (x, y, c) => { pts.push([x, y, z(y)]); cs.push(c); };
  add(b, sh, COL.hull); add(b * .997, sh - .1, COL.hull); add(b * .997, sh - .1, COL.gold); add(b * .994, sh - .14, COL.gold); add(b * .994, sh - .14, COL.hull); // fin liseré orange sous le livet
  add(lerp(xch, b, .62) + .012, lerp(ych, sh, .62), COL.hull); add(lerp(xch, b, .3) + .01, lerp(ych, sh, .3), COL.hull);
  add(xch, ych, COL.hull); add(xch, ych, COL.hull); // bouchain (sommet doublé : arête nette)
  const low = []; for (let k = 1; k <= 7; k++) { const th = k / 8 * PI / 2; low.push([xch * Math.pow(Math.cos(th), 2 / n), ych + (bo - ych) * Math.pow(Math.sin(th), 2 / n)]); }
  const atY = y => { const sn = Math.pow(clamp((y - ych) / (bo - ych), 0, 1), n / 2); return xch * Math.pow(Math.sqrt(Math.max(0, 1 - sn * sn)), 2 / n); };
  [[.14, COL.hull], [.139, COL.boot], [.03, COL.boot], [.029, COL.anti]].forEach(([y, c]) => { const yy = Math.max(y, bo); low.push([atY(yy), yy, c]); });
  low.sort((p, q) => q[1] - p[1]);
  for (const [x, y, c] of low) add(x, y, c || (y > .14 ? COL.hull : y > .03 ? COL.boot : COL.anti));
  add(0, bo, bo > .03 ? COL.hull : COL.anti);
  return [pts, cs];
}
function buildBoat() {
  const boat = new THREE.Group(), NS = 44;
  const hullMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .3, metalness: 0, clearcoat: 1, clearcoatRoughness: .08, side: THREE.DoubleSide });
  const dm = deckMat();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: .6, side: THREE.DoubleSide });
  const alu = new THREE.MeshStandardMaterial({ color: 0xd6d8db, roughness: .35, metalness: .6, side: THREE.DoubleSide });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x1c2630, roughness: .1, metalness: .55, clearcoat: 1, clearcoatRoughness: .05, emissive: 0xffb060, emissiveIntensity: 0, side: THREE.DoubleSide }); // vitrage teinté : reflète le ciel
  const mesh = (g, m, shadow = true) => { const o = new THREE.Mesh(g, m); if (shadow) o.castShadow = o.receiveShadow = true; boat.add(o); return o; };
  const box = (w, h, d, x, y, z, c) => { const o = mesh(tint(new THREE.BoxGeometry(w, h, d), c), dm); o.position.set(x, y, z); return o; };
  const bar = (a, b, r0, r1, m, segs = 8) => { const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), L = d.length();
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, L, segs), m); c.position.copy(A).addScaledVector(d, .5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); c.castShadow = true; boat.add(c); return c; };
  // coque : sections tribord puis bâbord (miroir) ; tableau arrière bouché
  const rings = [], cols = [];
  for (let i = 0; i <= NS; i++) { const [p, c] = section(i / NS); const mir = p.slice(0, -1).reverse().map(q => [-q[0], q[1], q[2]]), mc = c.slice(0, -1).reverse(); rings.push([...p, ...mir]); cols.push([...c, ...mc]); }
  mesh(loft(rings, cols, false), hullMat); mesh(fan(rings[0], COL.hull), hullMat);
  // hublots de coque : deux longues baies par bord (cabine avant, carré)
  [[-5.3, -3.5], [-2.7, -.5]].forEach(([z0, z1]) => [1, -1].forEach(sg => { const r = [[], []], c = [[], []];
    for (let k = 0; k <= 8; k++) { const z = lerp(z0, z1, k / 8), s = sAt(z); [.72, .94].forEach((y, j) => { r[j].push([sg * (hullX(s, y) + .012), y, z]); c[j].push(COL.glass); }); }
    mesh(loft(r, c, false), glassMat, false); }));
  // pont : passavants qui descendent vers l'arrière, baignoire en teck ouverte sur la plage arrière
  const dr = [], dc = [];
  for (let i = 0; i <= NS; i++) { const s = i / NS, b = halfBeam(s), sh = sheer(s), z = zAt(s), well = z > WELL_Z;
    const wo = well ? 1.76 : Math.min(1.6, b * .78), wi = well ? (z > 4.75 ? 1.14 : 1.06) : wo * .5, yo = sh + camb(wo, b), yi = well ? SOLE : sh + camb(wi, b), t = well ? COL.teak : COL.deck;
    dr.push([[-b, sh, z], [-wo, yo, z], [-wi, yi, z], [wi, yi, z], [wo, yo, z], [b, sh, z]]); dc.push([COL.teak, COL.teak, COL.teak, COL.teak, COL.teak, COL.teak]); }
  mesh(loft(dr, dc, false), dm);
  // cockpit : banquettes, hiloires, table, sièges de barreur, barres à roue, winches
  [1, -1].forEach(sg => {
    box(.56, .4, 2.6, sg * 1.34, SOLE + .2, 3.4, COL.gel); box(.56, .04, 2.6, sg * 1.34, SOLE + .42, 3.4, COL.teak);
    box(.18, .82, 2.6, sg * 1.7, SOLE + .41, 3.4, COL.gel);
    box(.56, .38, .85, sg * 1.42, SOLE + .19, 6.2, COL.gel); box(.56, .04, .85, sg * 1.42, SOLE + .4, 6.2, COL.teak);
    box(.16, .9, .32, sg * 1.0, SOLE + .45, 5.3, COL.gel); const wheel = new THREE.Mesh(new THREE.TorusGeometry(.5, .025, 8, 32), alu); wheel.position.set(sg * 1.0, SOLE + 1.0, 5.12); wheel.castShadow = true; boat.add(wheel);
  });
  box(.55, .66, 1.5, 0, SOLE + .33, 3.5, COL.gel); box(.6, .04, 1.55, 0, SOLE + .68, 3.5, COL.teak);
  box(.62, .07, .62, 0, sheer(sAt(-5.7)) + camb(0, 1) + .03, -5.7, COL.glass); // capot de pont avant
  // rouf bas et long, face avant en pente douce, vitrages latéraux et avant, casquette vitrée, descente
  const roofH = z => .62 * sstep(-4.4, -3.1, z), roofW = z => Math.min(1.74, halfBeam(sAt(z)) - .5), roofBase = z => { const s = sAt(z); return sheer(s) + camb(roofW(z), halfBeam(s)); }, roofTop = z => roofBase(z) + roofH(z) + .05;
  const cr = [], cc = [], wr = [[], []], wc = [[], []];
  for (let z = -4.4; z <= WELL_Z + .001; z += .25) { const dy = roofBase(z), h = roofH(z), wb = roofW(z), wt = wb - .3;
    cr.push([[-wb, dy, z], [-wt - .04, dy + h * .96, z], [-wt, dy + h, z], [0, dy + h + .05, z], [wt, dy + h, z], [wt + .04, dy + h * .96, z], [wb, dy, z]]); const tp = z > -3.0 ? COL.teak : COL.gel; cc.push([COL.gel, COL.gel, tp, tp, tp, COL.gel, COL.gel]);
    if (z > -3.0 && z < 1.85) [1, -1].forEach((sg, k) => { const x1 = lerp(wb, wt, .28) + .012, x2 = lerp(wb, wt, .74) + .012; wr[k].push([[sg * x1, dy + h * .28, z], [sg * x2, dy + h * .74, z]]); wc[k].push([COL.glass, COL.glass]); }); }
  mesh(loft(cr, cc, false), dm); wr.forEach((w, k) => mesh(loft(w, wc[k], false), glassMat, false));
  box(.56, .05, .56, 0, roofTop(-2.4) + .02, -2.4, COL.glass); // capot de rouf
  [1, -1].forEach(sg => { const r = [], c = []; for (let k = 0; k <= 6; k++) { const z = lerp(-4.15, -3.2, k / 6), y = roofBase(z) + roofH(z) + .045; r.push([[sg * .12, y, z], [sg * (roofW(z) - .42), y, z]]); c.push([COL.glass, COL.glass]); } mesh(loft(r, c, false), glassMat, false); });
  { const zb = 1.0, zt = 1.35, yb = roofTop(zb) + .01, yt = yb + .5, w0 = roofW(zb) - .38, w1 = w0 - .1;
    mesh(loft([[[-w0, yb, zb], [w0, yb, zb]], [[-w1, yt, zt], [w1, yt, zt]]], [[COL.glass, COL.glass], [COL.glass, COL.glass]], false), glassMat, false);
    boat.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-w0, yb, zb], [-w1 - .02, yt - .04, zt], [-w1, yt, zt], [w1, yt, zt], [w1 + .02, yt - .04, zt], [w0, yb, zb]].map(p => new THREE.Vector3(...p)), false, 'centripetal'), 32, .028, 6, false), alu)); }
  { const z = WELL_Z, dy = roofBase(z), h = roofH(z), wb = roofW(z), wt = wb - .3;
    mesh(fan([[-wb, dy, z], [-wt, dy + h, z], [0, dy + h + .05, z], [wt, dy + h, z], [wb, dy, z]], COL.gel), dm);
    mesh(fan([[-.4, dy + .04, z + .012], [-.4, dy + h - .03, z + .012], [.4, dy + h - .03, z + .012], [.4, dy + .04, z + .012]], COL.glass), glassMat, false);
    [1, -1].forEach(sg => { const wn = new THREE.Mesh(new THREE.CylinderGeometry(.1, .11, .2, 12), dark); wn.position.set(sg * .78, roofTop(1.5) + .1, 1.5); boat.add(wn);
      const w2 = new THREE.Mesh(new THREE.CylinderGeometry(.1, .11, .2, 12), dark); w2.position.set(sg * 1.72, SOLE + .92, 4.3); boat.add(w2); }); }
  // capote (toile sombre) du rouf à l'arceau
  { const hr = [], hc = []; [[1.15, .04, -.02, 1.36], [1.4, .42, .0, 1.42], [1.8, .62, .3, 1.5], [2.1, .66, .55, 1.54], [2.42, .66, .72, 1.56]].forEach(([z, up, side, w]) => { const base = roofTop(1.15); const yH = base + up, yL = base - side;
      hr.push([[-w, yL, z], [-w * .92, yH - .12, z], [-w * .5, yH - .02, z], [0, yH, z], [w * .5, yH - .02, z], [w * .92, yH - .12, z], [w, yL, z]]); hc.push(Array(7).fill(COL.canvas)); });
    mesh(loft(hr, hc, false), dm); }
  // arceau de grand-voile au-dessus du cockpit
  const archPts = [[-1.76, 1.38, 2.4], [-1.78, 2.0, 2.42], [-1.6, 2.58, 2.45], [-.9, 2.78, 2.46], [0, 2.82, 2.46]];
  const arch = new THREE.CatmullRomCurve3([...archPts, ...archPts.slice(0, -1).reverse().map(p => [-p[0], p[1], p[2]])].map(p => new THREE.Vector3(...p)), false, 'centripetal');
  mesh(tint(new THREE.TubeGeometry(arch, 64, .05, 10, false), COL.gel), dm);
  // quille à bulbe et safrans jumeaux (inclinés vers l'extérieur)
  mesh(foil({ c: 1.9, z: -.75, y: -.45 }, { c: 1.45, z: -.45, y: -1.9 }), dark);
  const bulb = mesh(new THREE.SphereGeometry(1, 18, 12), dark); bulb.scale.set(.24, .21, 1.2); bulb.position.set(0, -2.02, .4);
  [1, -1].forEach(sg => { const grp = new THREE.Group(); grp.position.set(sg * 1.05, -.28, 5.1); grp.rotation.z = sg * rad(12); boat.add(grp);
    const r = new THREE.Mesh(foil({ c: .6, z: 0, y: 0 }, { c: .42, z: .1, y: -1.3 }, 4), dark); r.castShadow = true; grp.add(r); });
  // portique arrière blanc : deux panneaux solaires, bossoirs et annexe semi-rigide suspendue en travers
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f0ea, roughness: .5, side: THREE.DoubleSide }), yPort = 3.05, zP0 = 6.3, zP1 = 7.25;
  [-1, 1].forEach(sg => { const yd = sheer(sAt(6.45)) + .02; bar([sg * 1.45, yd, 6.5], [sg * 1.45, yPort, zP0], .04, .04, white); bar([sg * 1.45, yd - .05, 6.0], [sg * 1.45, yPort - .3, zP0 - .1], .03, .03, white);
    bar([sg * 1.45, yPort, zP0], [sg * 1.45, yPort, zP1], .035, .035, white); bar([sg * .95, yPort, zP1], [sg * .95, yPort - .35, 8.45], .035, .03, white); }); // montants, jambes de force, longerons, bossoirs
  bar([-1.45, yPort, zP0], [1.45, yPort, zP0], .035, .035, white); bar([-1.45, yPort, zP1], [1.45, yPort, zP1], .035, .035, white);
  const panelMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1824, roughness: .22, metalness: .5, clearcoat: 1, clearcoatRoughness: .06, side: THREE.DoubleSide }); // panneaux solaires : sombres, sans la lueur nocturne des vitrages
  [-1, 1].forEach(sg => { const pn = new THREE.Mesh(new THREE.BoxGeometry(1.4, .04, .92), panelMat); pn.position.set(sg * .72, yPort + .04, (zP0 + zP1) / 2); pn.castShadow = true; boat.add(pn); });
  { const dg = new THREE.Group(); dg.position.set(0, 1.55, 8.05); boat.add(dg);
    const tube = new THREE.Mesh(tint(new THREE.TorusGeometry(1.0, .22, 10, 32), COL.rib), dm); tube.rotation.x = PI / 2; tube.scale.set(1.35, .62, 1); tube.castShadow = true; dg.add(tube);
    const floor = new THREE.Mesh(tint(new THREE.BoxGeometry(2.3, .3, .95), [.8, .8, .78, 0]), dm); floor.position.y = -.12; dg.add(floor);
    const dl = []; [-1, 1].forEach(sg => dl.push(sg * .95, yPort - .35 - 1.55, 8.45 - 8.05, sg * .95, .2, .15)); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(dl, 3)); dg.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x8a9099 }))); }
  // delphinière, mât sur le rouf, barres de flèche poussantes, bôme, gréement dormant
  const sprit = new THREE.Mesh(new THREE.BoxGeometry(.3, .14, .62), dark); sprit.position.set(0, sheer(1) + .01, -7.12); boat.add(sprit);
  const yMast = roofTop(MAST_Z), MAST_H = TOP_Y - yMast, yTop = TOP_Y, bow = [0, sheer(1) + .14, SPRIT_Z + .1], stayTop = [0, 1.72 + 16.61, MAST_Z - .06];
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(.07, .1, MAST_H, 12), alu); mast.scale.x = .68; mast.position.set(0, yMast + MAST_H / 2, MAST_Z); mast.castShadow = true; boat.add(mast);
  const spr = []; [[.36, 2.05], [.68, 1.6]].forEach(([f, l]) => { const y = yMast + MAST_H * f; [-1, 1].forEach(sg => { const tip = [sg * l * .94, y, MAST_Z + l * .34]; bar([0, y, MAST_Z], tip, .04, .025, alu, 6); spr.push(tip); }); });
  const boomY = yMast + .88, boom = new THREE.Group(); boom.position.set(0, boomY, MAST_Z); boat.add(boom);
  const bm = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, E + .2, 8), alu); bm.rotation.x = PI / 2; bm.scale.z = .75; bm.position.z = (E + .2) / 2; bm.castShadow = true; boom.add(bm);
  const lazy = new THREE.Mesh(new THREE.CylinderGeometry(.22, .26, E - .3, 8), new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: .9, side: THREE.DoubleSide })); lazy.rotation.x = PI / 2; lazy.position.set(0, .22, E / 2 + .1); boom.add(lazy);
  const rigPts = [], seg = (a, b) => rigPts.push(...a, ...b);
  seg(stayTop, bow);                                                                                                           // étai
  const bsY = yMast + 8; seg([0, yTop, MAST_Z], [0, bsY, 6.0]); seg([0, bsY, 6.0], [-1.6, sheer(.03) + .1, 6.85]); seg([0, bsY, 6.0], [1.6, sheer(.03) + .1, 6.85]); // pataras en V
  [-1, 1].forEach(sg => { const cp = [sg * (halfBeam(sAt(-1.1)) - .12), sheer(sAt(-1.1)) + .06, -1.1], t2 = spr.find(p => Math.sign(p[0]) === sg && p[1] > yMast + 10), t1 = spr.find(p => Math.sign(p[0]) === sg && p[1] < yMast + 10);
    seg([0, yTop - .2, MAST_Z], t2); seg(t2, t1); seg(t1, cp); seg([0, t2[1], MAST_Z], t1); seg([0, t1[1], MAST_Z], cp); }); // galhaubans, intermédiaires, bas-haubans
  // balcons, chandeliers, filières
  const stZ = [-6.1, -4.5, -2.9, -1.3, .3, 1.9, 3.5, 5.0, 6.4], life = [], rail = (a, b) => bar(a, b, .018, .018, alu, 6);
  [-1, 1].forEach(sg => { const bowT = [sg * .3, sheer(1) + .68, -6.75]; let prev = bowT, prevM = [sg * .3, sheer(1) + .36, -6.75];
    rail([sg * .58, sheer(.985) + .68, -5.95], bowT); rail([sg * .58, sheer(.985) - .02, -5.95], [sg * .58, sheer(.985) + .68, -5.95]); rail([sg * .3, sheer(1) + .02, -6.75], bowT);
    stZ.forEach(z => { const s = sAt(z), x = sg * (halfBeam(s) - .09), y = sheer(s); const st = new THREE.Mesh(new THREE.CylinderGeometry(.013, .018, .66, 5), alu); st.position.set(x, y + .33, z); boat.add(st);
      const top = [x, y + .66, z], mid = [x, y + .34, z]; life.push(...prev, ...top, ...prevM, ...mid); prev = top; prevM = mid; });
    const q = [sg * 1.62, sheer(.02) + .68, 6.85], qi = [sg * 1.05, sheer(.02) + .68, 6.88]; rail(prev, q); rail([q[0], sheer(.02), q[2]], q); rail(q, qi); rail([qi[0], sheer(.02), qi[2]], qi);
    life.push(...prevM, ...[q[0], q[1] - .32, q[2]]); });
  rail([-.3, sheer(1) + .68, -6.75], [.3, sheer(1) + .68, -6.75]);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x8a9099 }), mk = arr => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(g, lineMat); };
  boat.add(mk(rigPts), mk(life));
  const run = mk(new Array(4 * 6).fill(0)); run.frustumCulled = false; boat.add(run); // gréement courant (écoute de GV, hale-bas, écoutes de génois), mis à jour avec le réglage
  // voiles : grand-voile (dans le repère de la bôme) et génois (repère bateau), reconstruites selon le vent ; toile à laizes horizontales
  const sailTex = (base, seam, fibres) => { const c = document.createElement('canvas'); c.width = 256; c.height = 1024; const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 256, 1024);
    const id = x.getImageData(0, 0, 256, 1024); for (let i = 0; i < id.data.length; i += 4) { const n = (Math.random() - .5) * 9; id.data[i] += n; id.data[i + 1] += n; id.data[i + 2] += n; } x.putImageData(id, 0, 0);
    if (fibres) { x.strokeStyle = 'rgba(80,84,96,.28)'; x.lineWidth = 1.2; for (let k = 0; k < 22; k++) { const a = .15 + k / 22 * 1.3; x.beginPath(); x.moveTo(0, 1024); x.lineTo(1400 * Math.cos(a), 1024 - 1400 * Math.sin(a)); x.stroke();
      x.beginPath(); x.moveTo(256, 1024); x.lineTo(256 - 1400 * Math.cos(a), 1024 - 1400 * Math.sin(a)); x.stroke(); } }
    x.strokeStyle = seam; x.lineWidth = 2; for (let y = 70; y < 1024; y += 86) { x.beginPath(); x.moveTo(0, y); x.lineTo(256, y); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  const sailMat = new THREE.MeshStandardMaterial({ map: sailTex('#cfd0d5', 'rgba(70,72,80,.35)', true), roughness: .8, metalness: 0, side: THREE.DoubleSide, emissive: 0xe9e9ee, emissiveIntensity: .3 }); // membrane gris clair
  const kiteMat = new THREE.MeshStandardMaterial({ map: sailTex('#e0301a', 'rgba(255,200,180,.35)', false), roughness: .9, metalness: 0, side: THREE.DoubleSide, emissive: 0xff4020, emissiveIntensity: .3 });  // gennaker rouge, translucide à contre-jour
  const main = new THREE.Mesh(new THREE.BufferGeometry(), sailMat), genoa = new THREE.Mesh(new THREE.BufferGeometry(), sailMat), kite = new THREE.Mesh(new THREE.BufferGeometry(), kiteMat);
  main.castShadow = genoa.castShadow = kite.castShadow = true; main.frustumCulled = genoa.frustumCulled = kite.frustumCulled = false; boom.add(main); boat.add(genoa, kite);
  const furl = new THREE.Mesh(new THREE.CylinderGeometry(.14, .17, 1, 8), new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: .9, side: THREE.DoubleSide }));
  { const a = new THREE.Vector3(...bow), b = new THREE.Vector3(...stayTop), d = b.clone().sub(a); furl.scale.y = d.length(); furl.position.copy(a).addScaledVector(d, .5); furl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); boat.add(furl); }
  // nom du bateau : tableau arrière et hanches
  const nameTex = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const x = c.getContext('2d');
    x.font = '600 90px Inter, "Helvetica Neue", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#e9b84c'; if ('letterSpacing' in x) x.letterSpacing = '8px'; x.fillText('ENJOY FAMILY', 512, 66);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
  const nameMat = new THREE.MeshStandardMaterial({ map: nameTex, transparent: true, roughness: .45, metalness: .3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // la nuit, le nom s'allume en néon rouge : même texte avec un halo, ajouté par-dessus (mélange additif), opacité pilotée par la nuit dans lighting()
  const neonTex = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const x = c.getContext('2d');
    x.font = '600 76px Inter, "Helvetica Neue", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; if ('letterSpacing' in x) x.letterSpacing = '8px';
    x.shadowColor = 'rgba(255,40,18,1)'; x.shadowBlur = 20; x.fillStyle = '#ff2a14'; x.fillText('ENJOY FAMILY', 512, 66); x.fillText('ENJOY FAMILY', 512, 66); // halo
    x.shadowBlur = 5; x.fillStyle = '#ffb4a4'; x.fillText('ENJOY FAMILY', 512, 66);                                                               // cœur du tube
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
  const neonMat = new THREE.MeshBasicMaterial({ map: neonTex, color: new THREE.Color(1.5, 1.1, 1.1), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); // couleur > 1 : le tube sature en rose clair, le rouge domine
  const nameOn = (g, place) => [nameMat, neonMat].forEach(m => { const o = new THREE.Mesh(g, m); if (place) place(o); boat.add(o); });
  // halo du néon : le même texte très flou, rouge, sur un plan plus grand que le nom (le halo déborde sur la coque), à la même échelle physique (2,7 mm par pixel)
  const neonGlowTex = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 264; const x = c.getContext('2d');
    x.font = '600 59px Inter, "Helvetica Neue", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; if ('letterSpacing' in x) x.letterSpacing = '6px';
    x.shadowColor = 'rgba(255,30,10,1)'; x.fillStyle = 'rgba(255,30,10,1)'; x.shadowBlur = 60; for (let i = 0; i < 3; i++) x.fillText('ENJOY FAMILY', 512, 132); x.shadowBlur = 16; x.fillText('ENJOY FAMILY', 512, 132);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
  const neonGlowMat = new THREE.MeshBasicMaterial({ map: neonGlowTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const zName = LH / 2 - (sheer(0) - .6) * .21 + .01;
  nameOn(new THREE.PlaneGeometry(2.0, .25), o => { o.position.set(0, .6, zName); o.rotation.x = rad(12); });
  { const o = new THREE.Mesh(new THREE.PlaneGeometry(2.8, .72), neonGlowMat); o.position.set(0, .61, zName + .01); o.rotation.x = rad(12); boat.add(o); }
  const strip = (sg, z0, z1, y0, y1, off) => { const pos = [], uv = [], idx = [], n = 10; for (let k = 0; k <= n; k++) { const z = lerp(z0, z1, k / n), s = sAt(z); [y0, y1].forEach((y, j) => { pos.push(sg * (hullX(s, y) + off), y, z); uv.push(sg > 0 ? 1 - k / n : k / n, j); }); }
    for (let k = 0; k < n; k++) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  [1, -1].forEach(sg => { nameOn(strip(sg, 4.1, 6.3, .47, .745, .012)); boat.add(new THREE.Mesh(strip(sg, 3.8, 6.6, .25, .97, .02), neonGlowMat)); }); // nom sur les hanches, et son halo
  // pavillon à la poupe (bandes bleu, blanc, rouge), feux de navigation
  const fg = new THREE.PlaneGeometry(.62, .42, 14, 4), fc = []; const fp = fg.attributes.position; for (let i = 0; i < fp.count; i++) { const u = (fp.getX(i) + .31) / .62; fc.push(...(u < 1 / 3 ? [.0, .14, .5] : u < 2 / 3 ? [.95, .95, .95] : [.85, .1, .12])); fp.setX(i, fp.getX(i) + .31); }
  fg.setAttribute('color', new THREE.Float32BufferAttribute(fc, 3));
  const flag = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .9 })), flagG = new THREE.Group();
  const staffY = sheer(.03) + .68; flagG.position.set(1.5, staffY + .95, 6.8); flagG.add(flag); boat.add(flagG);
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(.013, .018, 1.3, 5), alu); staff.position.set(1.5, staffY + .55, 6.8); boat.add(staff);
  const lights = [];
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(.25, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  [[0xff2a2a, -.5, sheer(.99) + .55, -6.4], [0x25e05a, .5, sheer(.99) + .55, -6.4], [0xffffff, 0, sheer(.02) + .5, 7.1], [0xffffff, 0, yTop + .15, MAST_Z]].forEach(([c, x, y, z]) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.set(1.1, 1.1, 1); s.position.set(x, y, z); s.visible = false; boat.add(s); lights.push(s); });
  return { boat, boom, main, genoa, kite, furl, lazy, flag, flagG, lights, glassMat, sailMat, kiteMat, neonMat, neonGlowMat, run, yMast, yTop, boomY, bow, stayTop, archTop: [0, 2.82, 2.46], hsTack: new THREE.Vector3(), hsHead: new THREE.Vector3(), hsClew: new THREE.Vector3(1.4, 2.4, -.6), twa: 60 };
}
/* voiles paramétriques : u le long de la corde (guindant → chute), v le long du guindant ; creux vers le côté sous le vent */
function sailGeom(mesh, fn, NU = 14, NV = 22) {
  const pos = [], uv = [], idx = []; for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { pos.push(...fn(i / NU, j / NV)); uv.push(i / NU, j / NV); }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = mesh.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
}
function trimSails(B, wind, cmb, flog, kite) { // wind ∈ [−1, 1] : côté d'où vient le vent (+ = tribord) ; le creux part sous le vent ; cmb : creux relatif ; flog : voiles qui faseyent ; kite : gennaker à la place du génois
  const lee = -wind, P = B.yTop - .55 - B.boomY, tw = rad(9) * lee, fl = flog ? Math.sin(performance.now() / 90) * .06 : 0;
  sailGeom(B.main, (u, v) => { const ch = E * (1 - v) * (1 + .2 * Math.sin(PI * v)), c = (cmb * (1 - .4 * v) * lee + fl * Math.sin(v * 9)) * ch * Math.pow(Math.sin(PI * u), 1.1);
    return [c + Math.sin(tw * v) * u * ch, v * P, Math.cos(tw * v) * u * ch]; });
  if (kite) { // gennaker : amuré sur la delphinière, drisse en tête de mât, guindant libre qui s'arrondit sous le vent, point d'écoute loin sur l'arrière
    const th = Math.max(.15, Math.abs(B.boom.rotation.y)), cx = 3.4, cz = clamp(MAST_Z + (cx * Math.cos(th) - .6) / Math.sin(th), -2.6, 2.4); // devant le plan de la GV (bôme ouverte de th)
    const tack = new THREE.Vector3(0, sheer(1) + .3, SPRIT_Z + .05), head = new THREE.Vector3(0, B.yTop - .3, MAST_Z - .15), clew = new THREE.Vector3(lee * cx, 2.2, cz), k2 = cmb + .1;
    sailGeom(B.kite, (u, v) => { const sv = Math.sin(PI * v), Lf = tack.clone().lerp(head, v); Lf.x += lee * 1.7 * sv; Lf.z -= .7 * sv; const Rt = clew.clone().lerp(head, v), ch = Rt.distanceTo(Lf), p = Lf.lerp(Rt, u), bu = Math.sin(PI * u) * ch;
      p.x += (lee * k2 * (1 - .25 * v) + fl * Math.sin(v * 6 + 2)) * bu; p.z -= .35 * k2 * bu; return [p.x, p.y, p.z]; }, 16, 24);
    B.hsTack.copy(tack); B.hsHead.copy(head); B.hsClew.copy(clew); return; }
  const tack = new THREE.Vector3(B.bow[0], B.bow[1] + .3, B.bow[2] + .1), head = new THREE.Vector3(...B.stayTop).lerp(tack, .04);
  const ease = clamp((Math.abs(B.twa) - 35) / 110, 0, 1), clew = new THREE.Vector3(lee * (1.35 + 1.5 * ease), 2.35 + .5 * ease, MAST_Z + 1.0 - 1.6 * ease), cv = clew.clone().sub(tack), L = cv.length();
  sailGeom(B.genoa, (u, v) => { const lf = tack.clone().lerp(head, v), k = Math.pow(1 - v, 1.03) * u, c = ((cmb + .02) * (1 - .3 * v) * lee + fl * Math.sin(v * 7 + 1)) * L * (1 - v) * Math.pow(Math.sin(PI * u), 1.1);
    return [lf.x + cv.x * k + c, lf.y + cv.y * k, lf.z + cv.z * k]; });
  B.hsTack.copy(tack); B.hsHead.set(...B.stayTop); B.hsClew.copy(clew);
}

/* ---------- Scène ---------- */
export async function start(host, bridge) {
  if (!THREE) THREE = await import(THREE_URL);
  if (R) { R.host.hidden = false; R.on = true; R.prev = performance.now(); R.raf = requestAnimationFrame(frame); resize(); return; }
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; host.append(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, .3, 9000);
  // mer : grille radiale, 1 m de maille jusqu'à 60 m (sillage), puis géométrique jusqu'à 4 000 m
  const RINGS = 160, SECT = 150, pos = [], idx = [];
  for (let i = 0; i <= RINGS; i++) { const r = i <= 60 ? .4 + i : 60.4 * Math.pow(4000 / 60.4, (i - 60) / 100); for (let j = 0; j < SECT; j++) { const a = j / SECT * 2 * PI; pos.push(r * Math.cos(a), 0, r * Math.sin(a)); } }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SECT; j++) { const a = i * SECT + j, b = i * SECT + (j + 1) % SECT, c = a + SECT, d = b + SECT; idx.push(a, b, c, b, d, c); }
  const og = new THREE.BufferGeometry(); og.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); og.setIndex(idx);
  const mirRT = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
  // réalité augmentée : atlas de textes (4 bandes de 512×128 : vitesse et cap, vent, N, flèche) peints sur l'eau par le shader de la mer
  const labCv = document.createElement('canvas'); labCv.width = 512; labCv.height = 512; const labTex = new THREE.CanvasTexture(labCv); labTex.colorSpace = THREE.SRGBColorSpace; labTex.flipY = false; labTex.anisotropy = 8;
  const ar = { cv: labCv, ctx: labCv.getContext('2d'), tex: labTex, txt: '' };
  const uni = { uTime: { value: 0 }, uOffset: { value: new THREE.Vector2() }, uFwd: { value: new THREE.Vector2(0, -1) }, uW: { value: Array.from({ length: NW }, () => new THREE.Vector4(0, 1, 0, .1)) }, uQ: { value: new Array(NW).fill(0) },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Vector3(1, .95, .85) }, uMoon: { value: new THREE.Vector3(0, -1, 0) }, uSkyZ: { value: new THREE.Vector3(.2, .4, .8) }, uSkyH: { value: new THREE.Vector3(.7, .8, .9) },
    uWater: { value: new THREE.Vector3(.01, .12, .22) }, uSunI: { value: 1 }, uMoonI: { value: 0 }, uAmb: { value: .5 }, uFoam: { value: 0 }, uRipple: { value: .5 }, uHmax: { value: 1 }, uFog: { value: 1 / 1500 }, uSpeed: { value: 0 },
    uMirVP: { value: new THREE.Matrix4() }, uMir: { value: mirRT.texture }, uMirOn: { value: 0 }, uPath: { value: Array.from({ length: 18 }, () => new THREE.Vector2()) }, uPathCol: { value: Array.from({ length: 18 }, () => new THREE.Vector3()) }, uPathN: { value: 0 }, uPathCur: { value: 0 }, uPathOn: { value: 0 }, uRoseOn: { value: 1 }, uLab: { value: labTex }, uLabA: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uLabB: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uLabN: { value: 0 }, uShd: { value: Array.from({ length: 6 }, () => new THREE.Vector2()) }, uShdOn: { value: 0 }, uHullC: { value: new THREE.Vector2() }, uHullOn: { value: 0 } };
  const ocean = new THREE.Mesh(og, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: OCEAN_VS, fragmentShader: OCEAN_FS })); ocean.frustumCulled = false; scene.add(ocean);
  const skyU = { uSun: uni.uSun, uSunCol: uni.uSunCol, uZen: uni.uSkyZ, uHor: uni.uSkyH, uCloudCol: { value: new THREE.Vector3(.9, .9, .92) }, uSunI: uni.uSunI, uNight: { value: 0 }, uCloud: { value: 0 }, uTime: uni.uTime, uDrift: { value: new THREE.Vector2() } };
  const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(6000, 40, 20), skyMat); sky.frustumCulled = false; scene.add(sky);
  // environnement : le même ciel, rendu en petit, éclaire et se reflète sur le bateau (gelcoat, inox, vitrages)
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), skyMat));
  const envSea = new THREE.Mesh(new THREE.CircleGeometry(49, 24), new THREE.MeshBasicMaterial({ color: 0x0a2030 })); envSea.rotation.x = -PI / 2; envSea.position.y = -.6; envScene.add(envSea);
  // lune : image dessinée selon la phase
  const moonCv = document.createElement('canvas'); moonCv.width = moonCv.height = 128; const moonTex = new THREE.CanvasTexture(moonCv);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false })); moon.scale.set(70, 70, 1); scene.add(moon);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 23, bottom: -8, near: 1, far: 140 }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0005; sun.shadow.normalBias = .025; scene.add(sun, sun.target);
  const moonL = new THREE.DirectionalLight(0x9fb4ff, 0); scene.add(moonL, moonL.target);
  const hemi = new THREE.HemisphereLight(0xbfd4ee, 0x0a2030, .4); scene.add(hemi);
  const B = buildBoat(); scene.add(B.boat);
  // pluie : traits verticaux autour de la caméra, seulement quand le modèle en prévoit
  const RN = 900, rp = new Float32Array(RN * 6), rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  const rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xcfd8e6, transparent: true, opacity: .32 })); rain.visible = false; rain.frustumCulled = false; scene.add(rain);
  for (let i = 0; i < RN; i++) { rp[i * 6] = rp[i * 6 + 3] = (Math.random() - .5) * 50; rp[i * 6 + 1] = Math.random() * 30; rp[i * 6 + 4] = rp[i * 6 + 1] - .6; rp[i * 6 + 2] = rp[i * 6 + 5] = (Math.random() - .5) * 50; }
  const chip = document.createElement('div'); chip.className = 'chip3d num'; host.append(chip);
  const mirCam = new THREE.PerspectiveCamera(); mirCam.matrixAutoUpdate = false; mirCam.matrixWorldAutoUpdate = false;
  R = { host, bridge, renderer, scene, camera, ocean, uni, ar, sky, skyU, moon, moonCv, moonTex, sun, moonL, hemi, B, rain, rp, chip, pmrem, envScene, envSea, envRT: null, envT: 0, envAlt: 99,
    mirRT, mirCam, mirror: new THREE.Matrix4().makeScale(1, -1, 1), clipUp: new THREE.Plane(new THREE.Vector3(0, 1, 0), .15), q: 2, sunI: 0,
    on: true, t0: performance.now(), prev: performance.now(), tAstro: 0, tChip: 0,
    hdg: null, sog: 0, heel: 0, side: 1, offset: new THREE.Vector2(), waves: [], wT: Array.from({ length: NW }, () => ({ dx: 0, dz: 1, A: 0, k: .1, q: 0, f: 1 })), wC: null, hmax: 1,
    cam: { mode: localStorage.getItem('ef.cam') || 'chase', az: rad(25), el: rad(13), dist: 36, yaw: 0, pitch: -.06, pos: new THREE.Vector3(), tgt: new THREE.Vector3(), zoom: 1, shot: -1, tShot: 0 }, pr: Math.min(devicePixelRatio || 1, 2), ft: [], ro: null, sunAlt: 0, moonDir: [0, -1, 0] };
  R.wC = R.wT.map(w => ({ ...w }));
  renderer.setPixelRatio(R.pr);
  pointerSetup(host); gyroSetup();
  R.ro = new ResizeObserver(resize); R.ro.observe(host); resize();
  R.raf = requestAnimationFrame(frame);
}
export function stop() { if (!R) return; R.on = false; cancelAnimationFrame(R.raf); R.host.hidden = true; }
export function setCamera(mode) { if (!R) return; const c = R.cam; c.mode = mode; localStorage.setItem('ef.cam', mode);
  if (mode === 'chase') { c.az = rad(25); c.el = rad(13); c.dist = 36; } if (mode === 'drone') { c.el = rad(27); c.dist = 70; } if (mode === 'cine') { c.shot = -1; c.tShot = 0; }
  c.yaw = 0; c.pitch = -.06; c.zoom = 1; if (mode === 'deck') R.gyro?.enable(); }
export function snapshot(caption) { // image de la vue telle qu'elle est : rendu immédiat (dans le geste de l'utilisateur, pour pouvoir la partager), légende en bas, partage ou téléchargement
  if (!R) return; const r = R.renderer; r.render(R.scene, R.camera); const gl = r.domElement, c = document.createElement('canvas'), pd = R.bridge.pad(), k = gl.width / Math.max(1, R.host.clientWidth);
  c.width = Math.round(gl.width - Math.max(0, pd.right - pd.left) * k); c.height = Math.round(gl.height - Math.max(0, pd.bottom - pd.top) * k); const x = c.getContext('2d'); x.drawImage(gl, 0, 0); // zone visible seulement (sans ce qui est sous le panneau), le bateau reste centré
  if (caption) { const s = Math.max(13, Math.round(c.width / 72)); x.font = `600 ${s}px Inter, "Helvetica Neue", Arial, sans-serif`; x.textBaseline = 'middle'; const m = s * .9, w = x.measureText(caption).width, h = s * 1.9;
    x.fillStyle = 'rgba(14,24,36,.6)'; x.beginPath(); x.roundRect(m, c.height - m - h, w + s * 1.2, h, s * .5); x.fill(); x.fillStyle = '#faf8f4'; x.fillText(caption, m + s * .6, c.height - m - h / 2); }
  // encodage synchrone : le partage doit être demandé dans le geste de l'utilisateur (Safari), sans étape asynchrone entre le toucher et navigator.share
  const url = c.toDataURL('image/png'), bin = atob(url.slice(url.indexOf(',') + 1)), u8 = new Uint8Array(bin.length); for (let i = 0; i < u8.length; i++) u8[i] = bin.charCodeAt(i);
  const name = `enjoy-family-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`, file = new File([u8], name, { type: 'image/png' });
  const download = () => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); setTimeout(() => a.remove(), 3000); };
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) navigator.share({ files: [file], title: 'Enjoy Family' }).catch(e => { if (e?.name !== 'AbortError') download(); }); // téléphone et tablette : feuille de partage
  else download(); // ordinateur : téléchargement
}
/* ---------- Trace et route sur l'eau : points en mètres autour du bateau (X est, Z sud), 18 au plus, segments à moins de 4,5 km ---------- */
const SPEED_RAMP = [[0, [154, 164, 173]], [2, [91, 143, 209]], [4, [63, 183, 166]], [6, [108, 193, 96]], [8, [227, 201, 74]], [10, [234, 138, 53]]]; let SPEED_STOPS = null, ROUTE_COL = null, _pc = null; // même rampe que la trace de la carte ; couleurs créées au premier usage (Three n'est chargé qu'au démarrage de la vue)
function speedCol(sog) {
  if (!SPEED_STOPS) { SPEED_STOPS = SPEED_RAMP.map(([v, c]) => [v, new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace)]); ROUTE_COL = new THREE.Color().setRGB(.75, .58, .22, THREE.SRGBColorSpace); _pc = new THREE.Color(); }
  if (sog == null) return ROUTE_COL; const st = SPEED_STOPS; if (sog <= st[0][0]) return st[0][1]; for (let i = 1; i < st.length; i++) if (sog <= st[i][0]) return _pc.copy(st[i - 1][1]).lerp(st[i][1], (sog - st[i - 1][0]) / (st[i][0] - st[i - 1][0])); return st[st.length - 1][1]; }
function pathUniforms(S) {
  const { uni } = R, P = S.path; if (!P || P.length < 2 || S.cur == null) { uni.uPathOn.value = 0; return; }
  const kx = 111320 * Math.cos(rad(S.lat)), kz = 110574, pts = P.map(([la, lo, sog]) => [(lo - S.lon) * kx, -(la - S.lat) * kz, sog]);
  const near = i => { const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = clamp(-(a[0] * dx + a[1] * dz) / L2, 0, 1); return Math.hypot(a[0] + dx * t, a[1] + dz * t); };
  let i0 = S.cur, i1 = S.cur; while (i0 > 0 && S.cur - i0 < 9 && near(i0 - 1) < 4500) i0--; while (i1 < pts.length - 1 && i1 - S.cur < 8 && near(i1) < 4500) i1++;
  const n = i1 - i0 + 1; if (n < 2) { uni.uPathOn.value = 0; return; }
  for (let k = 0; k < n; k++) { const p = pts[i0 + k], c = speedCol(p[2]); uni.uPath.value[k].set(p[0], p[1]); uni.uPathCol.value[k].set(c.r, c.g, c.b); }
  uni.uPathN.value = n; uni.uPathCur.value = S.cur - i0; uni.uPathOn.value = 1;
}
/* ---------- Atlas des textes de réalité augmentée : blanc avec un liseré sombre pour rester lisible sur l'eau claire comme sur l'eau sombre ---------- */
function drawLabels(A, speed, cap, wind) {
  const x = A.ctx, W = 512, RH = 128, txt = (s, y, px, w = 700) => { x.font = `${w} ${px}px Inter, "Helvetica Neue", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    x.lineWidth = px * .13; x.strokeStyle = 'rgba(8,16,26,.5)'; x.strokeText(s, W / 2, y); x.fillStyle = '#ffffff'; x.fillText(s, W / 2, y); };
  x.clearRect(0, 0, W, 4 * RH);
  txt(speed, 44, 76); txt(cap, 100, 40, 600);   // bande 0 : vitesse, cap (sur l'eau, dans le sillage)
  txt(wind, RH + 64, 54);                       // bande 1 : vent, vitesse et secteur
  txt('N', 2 * RH + 64, 100);                   // bande 2 : nord (sur l'eau)
  x.save(); x.translate(0, 3 * RH + 64); x.beginPath(); x.moveTo(30, -13); x.lineTo(372, -13); x.lineTo(372, -42); x.lineTo(492, 0); x.lineTo(372, 42); x.lineTo(372, 13); x.lineTo(30, 13); x.closePath(); // bande 3 : flèche vers la droite
  x.lineWidth = 8; x.strokeStyle = 'rgba(8,16,26,.45)'; x.stroke(); x.fillStyle = 'rgba(255,255,255,.92)'; x.fill(); x.restore();
  A.tex.needsUpdate = true;
}
/* ---------- Gyroscope (vue Pont sur téléphone) : tourner l'appareil tourne le regard ; le cap de départ est pris au moment où la vue s'active ---------- */
function gyroSetup() {
  const G = R.gyro = { on: false, bound: false, yaw: 0, pitch: 0, yaw0: null, q: new THREE.Quaternion(), e: new THREE.Euler(), q1: new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), qz: new THREE.Quaternion(), f: new THREE.Vector3() };
  const onOrient = ev => { if (ev.alpha == null || ev.beta == null) return; const o = rad(screen.orientation?.angle ?? window.orientation ?? 0);
    G.e.set(rad(ev.beta), rad(ev.alpha), -rad(ev.gamma || 0), 'YXZ'); G.q.setFromEuler(G.e).multiply(G.q1).multiply(G.qz.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -o));
    G.f.set(0, 0, -1).applyQuaternion(G.q); const yaw = Math.atan2(-G.f.x, -G.f.z); if (G.yaw0 == null) G.yaw0 = yaw;
    G.yaw = Math.atan2(Math.sin(yaw - G.yaw0), Math.cos(yaw - G.yaw0)); G.pitch = Math.asin(clamp(G.f.y, -1, 1)); G.on = true; };
  G.enable = () => { G.yaw0 = null; if (G.bound) return; const DOE = window.DeviceOrientationEvent; if (!DOE || !('ontouchstart' in window)) return; // ordinateur : rien
    const bind = () => { if (G.bound) return; G.bound = true; window.addEventListener('deviceorientation', onOrient, true); };
    if (typeof DOE.requestPermission === 'function') DOE.requestPermission().then(s => { if (s === 'granted') bind(); }).catch(() => {}); else bind(); }; // iPhone : permission demandée dans le geste
}
export function resize() {
  if (!R) return; const host = R.host, w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
  R.renderer.setSize(w, h, false); R.mirRT.setSize(Math.ceil(w * R.pr * .5), Math.ceil(h * R.pr * .5)); const p = R.bridge.pad(), P = Math.max(0, p.right - p.left), Bt = Math.max(0, p.bottom - p.top); R.pad = p;
  R.camera.aspect = w / h; R.camera.setViewOffset(w + P, h + Bt, P, Bt, w, h); R.camera.updateProjectionMatrix(); R.vScale = (h + Bt) / h; // le bateau au centre de la zone visible (hors panneau), sans grossissement
}
/* souris et doigts : orbite (glisser), distance (molette, pincement) ; en vue Pont : regarder autour */
function pointerSetup(host) {
  const pts = new Map(); let pinch0 = 0, dist0 = 0;
  host.addEventListener('pointerdown', e => { if (e.target.closest('.chip3d')) return; host.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); dist0 = R.cam.mode === 'deck' ? R.cam.zoom : R.cam.dist; } });
  host.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; const [x0, y0] = pts.get(e.pointerId), dx = e.clientX - x0, dy = e.clientY - y0; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) { if (R.cam.mode === 'deck') R.cam.zoom = clamp(dist0 * d / pinch0, 1, 3); else R.cam.dist = clamp(dist0 * pinch0 / d, 9, 180); } return; } // deux doigts : zoom (vue Pont) ou distance
    const c = R.cam; if (c.mode === 'deck') { c.yaw -= dx * .004; c.pitch = clamp(c.pitch - dy * .004, -.9, .9); } else { c.az -= dx * .006; c.el = clamp(c.el + dy * .005, rad(2), rad(80)); } });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; }; host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
  host.addEventListener('wheel', e => { e.preventDefault(); if (R.cam.mode === 'deck') R.cam.zoom = clamp(R.cam.zoom * Math.exp(-e.deltaY * .0015), 1, 3); else R.cam.dist = clamp(R.cam.dist * Math.exp(e.deltaY * .0015), 9, 180); }, { passive: false });
}
/* ---------- Les vagues du moment : 8 composantes à partir de la houle et de la mer du vent du modèle ---------- */
function waveTargets(w) {
  const out = [], tws = w?.tws ?? 0, twd = w?.twd ?? 0;
  const add = (from, H, per, q, f) => { if (!(H > .015) || !(per > .6)) return; const L = G * per * per / (2 * PI), k = 2 * PI / L, to = rad(from + 180); out.push({ dx: Math.sin(to), dz: -Math.cos(to), A: H / 2, k, q, f }); };
  const sH = w?.swell ?? 0, sP = w?.swellp ?? 9, sD = w?.swelld ?? twd;
  add(sD, sH * .74, sP, .55, 1); add(sD - 22, sH * .3, sP * .86, .5, 1); add(sD + 27, sH * .3, sP * 1.12, .5, 1);       // houle : principale et deux secondaires
  const Hs = w?.wave ?? sH, Hw = Math.sqrt(Math.max(0, Hs * Hs - sH * sH)), wd = (w?.waved != null && Hw > sH) ? w.waved : twd, Pw = clamp(3 + .27 * tws, 2.6, Math.min(w?.wavep ?? 8, 9));
  add(wd, Hw * .62, Pw, .6, .7); add(wd - 30, Hw * .33, Pw * .76, .6, .5); add(wd + 36, Hw * .29, Pw * .84, .6, .5);    // mer du vent : énergie restante (Hs² = houle² + mer du vent²)
  const c = .035 + .011 * tws; add(twd - 14, c, 2.3, .7, 0); add(twd + 22, c * .8, 1.7, .7, 0);                                // clapot (le bateau ne le suit pas)
  while (out.length < NW) out.push({ dx: 0, dz: 1, A: 0, k: .5, q: 0, f: 0 });
  return out.slice(0, NW);
}
function seaHeight(x, z, t, boat) { // hauteur de la mer au point (x, z) du repère scène ; boat : composantes suivies par la coque seulement
  let h = 0; for (const w of R.wC) { if (w.A <= 0) continue; const A = boat ? w.A * w.f : w.A; if (!A) continue; const ph = w.k * (w.dx * (x + R.offset.x) + w.dz * (z + R.offset.y)) - Math.sqrt(G * w.k) * t; h += A * Math.sin(ph); } return h;
}
const CINE = [{ az: 25, el: 13, dist: 36, drift: .025 }, { az: 95, el: 7, dist: 28, drift: .02 }, { az: 150, el: 6, dist: 27, drift: -.02 }, { az: -130, el: 10, dist: 30, drift: .02 }, { az: 40, el: 55, dist: 34, drift: .03 }, { az: 70, el: 27, dist: 80, drift: .04 }]; // plans du mode Cinéma : azimut relatif au cap (0 = par l'arrière, 180 = par l'avant), site, distance, dérive en rad/s
/* ---------- Image par image ---------- */
function frame(now) {
  if (!R?.on) return; R.raf = requestAnimationFrame(frame);
  const dt = Math.min(.1, (now - R.prev) / 1000); R.prev = now; const t = (now - R.t0) / 1000;
  const S = R.bridge.scene(); if (!S) return;
  const w = S.w || {}, tws = w.tws ?? 0, twd = w.twd ?? 0, gust = w.gust ?? tws, { uni, B, cam } = R;
  // cap et vitesse lissés (un point de balise toutes les 4 h : la rotation ne doit pas sauter)
  if (R.hdg == null) R.hdg = S.hdg; const dh = angDiff(R.hdg, S.hdg); R.hdg = (R.hdg + clamp(dh, -30 * dt, 30 * dt) + 360) % 360;
  R.sog = lerp(R.sog, S.sog, Math.min(1, dt * .8)); const ms = R.sog * .5144;
  const fwd = [Math.sin(rad(R.hdg)), -Math.cos(rad(R.hdg))], right = [-fwd[1], fwd[0]];
  R.offset.x += fwd[0] * ms * dt; R.offset.y += fwd[1] * ms * dt; uni.uOffset.value.copy(R.offset); uni.uFwd.value.set(fwd[0], fwd[1]); uni.uSpeed.value = ms; pathUniforms(S);
  // vent : angle au bateau, gîte estimée, vent apparent
  const twa = angDiff(R.hdg, twd), atwa = Math.abs(twa), sideT = atwa < 5 ? R.side : Math.sign(twa) || 1;
  const sailing = S.sog >= 1 && S.departed, g = sailing ? Math.sin(rad(atwa)) * (atwa <= 90 ? 1 : 1 - .85 * (atwa - 90) / 90) : 0;
  const heelT = 25 * (1 - Math.exp(-tws / 14)) * g * (1 + .08 * Math.sin(t * .9) * (gust - tws) / Math.max(1, tws)) * sideT;
  R.heel = lerp(R.heel, heelT, Math.min(1, dt / 2.5));
  R.side = lerp(R.side, sideT, Math.min(1, dt / 1.2));
  const twTo = rad(twd + 180), awx = tws * Math.sin(twTo) - R.sog * fwd[0], awz = -tws * Math.cos(twTo) - R.sog * fwd[1]; // vecteur vent apparent (vers où), en nœuds
  const aws = Math.hypot(awx, awz), awaTo = (deg(Math.atan2(awx, -awz)) + 360) % 360, awa = angDiff(R.hdg, (awaTo + 180) % 360);
  B.twa = twa;
  // vagues : cibles selon la météo du moment, atteintes en douceur
  if (!R.wNext || now > R.wNext) { R.wT = waveTargets(w); R.wNext = now + 1000; }
  let hmax = 0; const f = Math.min(1, dt * .6);
  R.wC.forEach((c, i) => { const T = R.wT[i]; c.dx = lerp(c.dx, T.dx, f); c.dz = lerp(c.dz, T.dz, f); const n = Math.hypot(c.dx, c.dz) || 1; c.dx /= n; c.dz /= n; c.A = lerp(c.A, T.A, f); c.k = lerp(c.k, T.k, f); c.q = lerp(c.q, T.q, f); c.f = lerp(c.f, T.f, f);
    uni.uW.value[i].set(c.dx, c.dz, c.A, c.k); uni.uQ.value[i] = c.A > 0 ? c.q / (c.k * c.A * NW) : 0; hmax += c.A; });
  R.hmax = uni.uHmax.value = Math.max(hmax, .05); uni.uTime.value = t;
  uni.uFoam.value = clamp((tws - 11) / 18, 0, 1); uni.uRipple.value = clamp(tws / 12, .15, 1);
  // attitude : pilonnement, tangage et roulis sur les vagues (échantillonnées à l'avant, à l'arrière et sur les côtés), plus la gîte
  const hC = seaHeight(0, 0, t, true), hF = seaHeight(fwd[0] * 5, fwd[1] * 5, t, true), hA = seaHeight(-fwd[0] * 5, -fwd[1] * 5, t, true), hS = seaHeight(right[0] * 2, right[1] * 2, t, true), hP = seaHeight(-right[0] * 2, -right[1] * 2, t, true);
  B.boat.position.y = hC * .9; B.boat.rotation.order = 'YXZ'; B.boat.rotation.y = -rad(R.hdg);
  B.boat.rotation.x = Math.atan2(hF - hA, 10) * .8 + rad(.6) * clamp(R.sog / 7, 0, 1); B.boat.rotation.z = Math.atan2(hS - hP, 4) * .7 + rad(R.heel);
  // voiles : réglage selon l'angle du vent, creux selon sa force ; affalées à l'arrêt
  // voile d'avant : gennaker rouge aux allures portantes par vent maniable (comme sur les photos du bord), génois gris sinon ; génois enroulé et lazy-bag à l'arrêt
  const kite = sailing && atwa >= 95 && atwa <= 165 && tws <= 18;
  B.main.visible = sailing; B.genoa.visible = sailing && !kite; B.kite.visible = kite; B.furl.visible = !sailing || kite; B.lazy.visible = !sailing;
  if (sailing) { const sheet = clamp(.6 * (atwa - 25), 6, 85); B.boom.rotation.y = -rad(sheet) * R.side; // la bôme part sous le vent
    const flog = atwa < 28, sEff = R.side * (flog ? .15 : 1), key = `${sEff.toFixed(2)}|${Math.round(atwa / 4)}|${Math.round(tws / 3)}|${kite ? 'k' : 'g'}|${flog ? Math.floor(now / 80) : 0}`;
    if (key !== R.sailKey) { R.sailKey = key; trimSails(B, sEff, .13 - .055 * clamp(tws / 25, 0, 1), flog, kite); } }
  else B.boom.rotation.y = lerp(B.boom.rotation.y, 0, Math.min(1, dt));
  // gréement courant : écoute de grand-voile (depuis l'arceau), hale-bas, écoutes de génois vers les winches d'hiloire
  { const rp = B.run.geometry.attributes.position, th = B.boom.rotation.y, bp = (L, drop) => [L * Math.sin(th), B.boomY - drop, MAST_Z + L * Math.cos(th)], cl = sailing ? B.hsClew.toArray() : [0, SOLE + 1.0, 4.3];
    [[B.archTop, bp(3.9, .09)], [[0, B.yMast + .3, MAST_Z], bp(1.9, .07)], [cl, [1.72, SOLE + 1.0, 4.3]], [cl, [-1.72, SOLE + 1.0, 4.3]]].forEach(([a, b], i) => { rp.setXYZ(i * 2, ...a); rp.setXYZ(i * 2 + 1, ...b); }); rp.needsUpdate = true; }
  // pavillon dans le vent apparent
  const beta = rad(awa + 180); B.flagG.rotation.y = PI / 2 - beta; const fp = B.flag.geometry.attributes.position;
  for (let i = 0; i < fp.count; i++) { const x = fp.getX(i); fp.setZ(i, Math.sin(x * 11 - t * (5 + aws * .6)) * .05 * x / .62 * (0.3 + Math.min(1, aws / 10))); } fp.needsUpdate = true;
  // lumière : soleil et lune à la position du bateau et à l'heure affichée
  if (now - R.tAstro > 1000 || R.lastT !== S.T) { R.tAstro = now; R.lastT = S.T; lighting(S, w); }
  // pluie
  if (R.rain.visible) { const rp = R.rp, fall = 9 * dt, cp = R.camera.position; for (let i = 0; i < rp.length; i += 6) { rp[i + 1] -= fall; rp[i + 4] -= fall; if (rp[i + 1] < cp.y - 10) { rp[i + 1] += 30; rp[i + 4] += 30; rp[i] = rp[i + 3] = cp.x + (Math.random() - .5) * 50; rp[i + 2] = rp[i + 5] = cp.z + (Math.random() - .5) * 50; } } R.rain.geometry.attributes.position.needsUpdate = true; }
  // caméra
  const camera = R.camera, target = B.boat.position.clone().add(new THREE.Vector3(0, 2.4, 0)); B.boat.updateMatrixWorld(true);
  if (cam.mode === 'deck') { const local = new THREE.Vector3(-.95, SOLE + 1.68, 5.65), G = R.gyro; camera.position.copy(B.boat.localToWorld(local)); camera.fov = Math.min(100, deg(2 * Math.atan(Math.tan(rad(36)) * (R.vScale || 1)))) / cam.zoom;
    const yaw = cam.yaw + (G?.on ? G.yaw : 0), pitch = clamp(cam.pitch + (G?.on ? G.pitch + .06 : 0), -1.3, 1.3); // gyroscope : regard de l'appareil ; le doigt ajoute un décalage
    camera.quaternion.copy(B.boat.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'))); }
  else { if (cam.mode === 'drone') { cam.az += dt * .12; cam.dist = clamp(cam.dist, 30, 180); }
    if (cam.mode === 'cine') { if (!cam.tShot || now - cam.tShot > 11000) { cam.shot = (cam.shot + 1) % CINE.length; cam.tShot = now; const s = CINE[cam.shot]; cam.az = rad(s.az); cam.el = rad(s.el); cam.dist = s.dist; } // plan suivant toutes les 11 s
      const s = CINE[cam.shot]; cam.az += dt * s.drift; cam.dist = Math.max(12, cam.dist * (1 - .012 * dt)); } // dérive lente et léger rapprochement pendant le plan
    const az = cam.az - rad(R.hdg), dd = cam.dist * (R.vScale || 1), p = new THREE.Vector3(Math.sin(az) * Math.cos(cam.el) * dd, Math.sin(cam.el) * dd, Math.cos(az) * Math.cos(cam.el) * dd).add(target);
    p.y = Math.max(p.y, seaHeight(p.x, p.z, t, false) + 1.2);
    cam.pos.lerp(p, Math.min(1, dt * (cam.mode === 'drone' ? 2 : cam.mode === 'cine' ? 1.6 : 5))); cam.tgt.lerp(target, Math.min(1, dt * 6)); camera.position.copy(cam.pos); camera.lookAt(cam.tgt); camera.fov = 55; }
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(); R.sky.position.copy(camera.position);
  // réalité augmentée peinte sur l'eau, fixe par rapport au bateau : les textes se lisent dans le sens de la marche (haut des lettres vers l'étrave), étirés dans ce sens pour rester lisibles vus de bas ; la flèche de vent est posée au vent du bateau, tout près, et pointe vers lui
  { const hf = rad(R.hdg), fx = Math.sin(hf), fz = -Math.cos(hf), sx = -fz, sz = fx, bp = B.boat.position, narrow = (R.host.clientWidth || 1) - Math.max(0, (R.pad?.right ?? 0) - (R.pad?.left ?? 0)) < 600; // (fx, fz) : avant du bateau ; (sx, sz) : tribord, sens de lecture
    const sw = Math.sin(rad(twd)), cw = -Math.cos(rad(twd)); // (sw, cw) : vers d'où vient le vent
    const set = (i, cx, cz, ux, uz, hw, hh, row) => { uni.uLabA.value[i].set(cx, cz, ux, uz); uni.uLabB.value[i].set(hw, hh, row / 4, .25); };
    if (narrow) set(0, bp.x + sx * 7 - fx * 5, bp.z + sz * 7 - fz * 5, sx, sz, 3.4, 2.5, 0); // téléphone : par le travers tribord, un peu sur l'arrière (le sillage est sous les commandes)
    else set(0, bp.x + sx * 6 - fx * 16, bp.z + sz * 6 - fz * 16, sx, sz, 4, 2.9, 0);        // ordinateur : dans le sillage, 16 m derrière, un peu à tribord de la trace
    set(1, 0, -17.6, sx, sz, 3.4, 2.4, 2);                                                   // N : au nord de la rose
    set(2, sw * 9, cw * 9, -sw, -cw, 4.5, 1.3, 3);                                           // flèche de vent : de 13,5 m à 4,5 m au vent, traverse la rose et pointe vers la coque ; large, car vue de bas elle se raccourcit
    set(3, sw * 15.5, cw * 15.5, sx, sz, 5, 3.6, 1);                                         // vent : vitesse et secteur, juste au-delà de la rose, au vent
    uni.uLabN.value = tws > .5 ? 4 : 2; }
  const md = R.moonDir; R.moon.position.set(camera.position.x + md[0] * 5200, camera.position.y + md[1] * 5200, camera.position.z + md[2] * 5200);
  // ombres portées sur l'eau : les deux voiles (triangles projetés selon le soleil) et la coque
  const sd = uni.uSun.value, shadows = sd.y > .08 && R.sunI > .05, proj = p => [p.x - sd.x / sd.y * p.y, p.z - sd.z / sd.y * p.y], lw = (o, x, y, z) => o.localToWorld(new THREE.Vector3(x, y, z));
  if (shadows && sailing) { [lw(B.boat, 0, B.boomY, MAST_Z), lw(B.boat, 0, B.yTop - .55, MAST_Z), lw(B.boom, 0, 0, E), lw(B.boat, B.hsTack.x, B.hsTack.y, B.hsTack.z), lw(B.boat, B.hsHead.x, B.hsHead.y, B.hsHead.z), lw(B.boat, B.hsClew.x, B.hsClew.y, B.hsClew.z)]
    .forEach((p, i) => uni.uShd.value[i].set(...proj(p))); uni.uShdOn.value = 1; } else uni.uShdOn.value = 0;
  uni.uHullOn.value = shadows ? 1 : 0; if (shadows) uni.uHullC.value.set(-sd.x / sd.y * .6, -sd.z / sd.y * .6).clampLength(0, 8);
  // rendu : d'abord le bateau vu en miroir sous la surface (reflet lu par le shader de la mer), puis la scène
  const r = R.renderer; r.shadowMap.needsUpdate = true;
  if (R.q >= 2) { const mc = R.mirCam; mc.matrixWorld.copy(camera.matrixWorld).premultiply(R.mirror); mc.matrixWorldInverse.copy(mc.matrixWorld).invert(); mc.projectionMatrix.copy(camera.projectionMatrix); mc.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    uni.uMirVP.value.multiplyMatrices(mc.projectionMatrix, mc.matrixWorldInverse);
    const mv = R.moon.visible, rv = R.rain.visible; R.ocean.visible = R.sky.visible = R.moon.visible = R.rain.visible = false; r.clippingPlanes = [R.clipUp];
    r.setRenderTarget(R.mirRT); r.setClearColor(0x000000, 0); r.clear(); r.render(R.scene, mc); r.setRenderTarget(null); r.clippingPlanes = [];
    R.ocean.visible = R.sky.visible = true; R.moon.visible = mv; R.rain.visible = rv; uni.uMirOn.value = 1; }
  else uni.uMirOn.value = 0;
  r.render(R.scene, camera);
  // étiquette : allure, gîte estimée, vent apparent (2 fois par seconde)
  if (now - R.tChip > 500) { R.tChip = now; R.pad = R.bridge.pad(); const fm = R.bridge.fmt, tack = twa > 0 ? 'tribord amures' : 'bâbord amures';
    const allure = !sailing ? (S.departed ? 'au moteur' : 'à quai') : atwa < 30 ? 'face au vent' : atwa < 60 ? 'près' : atwa < 110 ? 'travers' : atwa < 160 ? 'largue' : 'vent arrière';
    R.chip.textContent = `${allure[0].toUpperCase()}${allure.slice(1)}${sailing ? ` · ${tack}` : ''} · gîte estimée ${Math.round(Math.abs(R.heel))}° · vent apparent ${fm.fsp(aws, 0)} à ${Math.round(Math.abs(awa))}°`;
    const A = R.ar, sp = fm.fsp(R.sog), cp = `cap ${Math.round(R.hdg)}°`, wd = `Vent ${fm.fsp(tws, 0)} · ${fm.card(twd)}`; if (A.txt !== sp + cp + wd) { A.txt = sp + cp + wd; drawLabels(A, sp, cp, wd); } }
  // qualité adaptative : si l'image est lente, d'abord sans reflet, puis résolution réduite (iPhone anciens)
  R.ft.push(dt); if (R.ft.length >= 90) { const avg = R.ft.reduce((a, b) => a + b, 0) / R.ft.length; R.ft = []; if (avg > .034) { if (R.q >= 2) R.q = 1; else if (R.pr > 1) { R.pr = Math.max(1, R.pr - .25); R.renderer.setPixelRatio(R.pr); resize(); } } }
}
function lighting(S, w) {
  const { uni, skyU, B } = R, sp = sunPos(S.T, S.lat, S.lon), mp = moonPos(S.T, S.lat, S.lon), alt = deg(sp.alt), cloud = clamp((w.cloud ?? 0) / 100, 0, 1), rain = w.rain ?? 0;
  const day = sstep(-9, 7, alt), dusk = clamp(1 - Math.abs(alt - 1) / 8, 0, 1) * (1 - cloud * .6), night = sstep(-4, -14, alt);
  const sd = dirOf(sp), md = dirOf(mp); uni.uSun.value.set(...sd); uni.uMoon.value.set(...md); R.sunAlt = alt;
  const warm = sstep(0, 16, alt); uni.uSunCol.value.set(lerp(1, 1, warm), lerp(.5, .96, warm), lerp(.25, .88, warm));
  const sunI = sstep(-5, 9, alt) * (1 - .78 * cloud) * (1 - .3 * clamp(rain, 0, 1)); uni.uSunI.value = sunI; R.sunI = sunI;
  const illum = (1 - Math.cos(2 * PI * S.moon)) / 2, moonI = .5 * illum * sstep(-2, 12, deg(mp.alt)) * (1 - .8 * cloud) * (1 - day); uni.uMoonI.value = moonI;
  const mix3 = (a, b, f) => [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
  let zen = mix3([.004, .006, .018], [.07, .24, .72], day), hor = mix3([.012, .016, .03], [.5, .66, .86], day);
  hor = mix3(hor, [.95, .42, .14], dusk * .75); zen = mix3(zen, [.3, .18, .3], dusk * .25);
  const grayZ = [.22 * day + .004, .24 * day + .005, .27 * day + .008], grayH = [.42 * day + .01, .44 * day + .012, .47 * day + .018], cc = cloud * cloud;
  zen = mix3(zen, grayZ, cc * .9); hor = mix3(hor, grayH, cc * .8);
  uni.uSkyZ.value.set(...zen); uni.uSkyH.value.set(...hor);
  const cl = lerp(.02, lerp(.95, .55, cloud), day), sunset = dusk * .5; skyU.uCloudCol.value.set(cl + sunset * .15, cl * (1 - sunset * .2), cl * (1 - sunset * .4)); skyU.uCloud.value = cloud; skyU.uNight.value = night * (1 - cloud);
  const drift = rad((w.twd ?? 0) + 180); skyU.uDrift.value.set(Math.sin(drift) * (performance.now() - R.t0) / 1000 * .0004, -Math.cos(drift) * (performance.now() - R.t0) / 1000 * .0004);
  const sst = clamp(((w.sst ?? 22) - 17) / 11, 0, 1); uni.uWater.value.set(lerp(.012, .004, sst), lerp(.075, .11, sst), lerp(.1, .2, sst));
  uni.uAmb.value = .11 + .55 * day * (1 - .25 * cloud) + moonI * .3; uni.uFog.value = 1 / lerp(1700, 650, clamp(rain * .8 + cloud * .25, 0, 1));
  // lampes Three pour le bateau ; le ciel lui-même sert d'environnement (reflets), recalculé quand la lumière change
  B.sailMat.emissiveIntensity = .05 + .3 * sunI + .12 * moonI; B.kiteMat.emissiveIntensity = .06 + .45 * sunI + .1 * moonI;
  B.neonMat.opacity = night; B.neonGlowMat.opacity = night * .9; // néon du nom et son halo : s'allument au crépuscule civil, pleins la nuit
  R.sun.intensity = 2.8 * sunI; R.sun.color.setRGB(uni.uSunCol.value.x, uni.uSunCol.value.y, uni.uSunCol.value.z); R.sun.position.set(sd[0] * 60, Math.max(sd[1], .05) * 60, sd[2] * 60); R.sun.castShadow = sunI > .05;
  R.moonL.intensity = 1.1 * moonI; R.moonL.position.set(md[0] * 60, Math.max(md[1], .05) * 60, md[2] * 60);
  R.hemi.intensity = .12 + .45 * day * (1 - .3 * cloud) + moonI * .6; R.hemi.color.setRGB(...zen.map(v => Math.min(1, v * 1.6 + .12))); R.hemi.groundColor.setRGB(.03, .1, .16);
  const nowMs = performance.now();
  if (!R.envRT || nowMs - R.envT > 2500 || Math.abs(alt - R.envAlt) > 1) { R.envT = nowMs; R.envAlt = alt; const wc = uni.uWater.value, k = (uni.uAmb.value + sunI * .5) * 2.2; R.envSea.material.color.setRGB(wc.x * k, wc.y * k, wc.z * k);
    const rt = R.pmrem.fromScene(R.envScene, 0, .5, 200); R.envRT?.dispose(); R.envRT = rt; R.scene.environment = rt.texture; }
  // lune : phase dessinée, placée dans sa direction
  const mc = R.moonCv.getContext('2d'); mc.clearRect(0, 0, 128, 128); mc.save(); mc.translate(64, 64);
  const a = S.moon, kc = Math.cos(2 * PI * a), waxing = a < .5, gib = kc < 0, rx = Math.abs(kc) * 56;
  mc.fillStyle = 'rgba(70,78,92,.55)'; mc.beginPath(); mc.arc(0, 0, 56, 0, 2 * PI); mc.fill();
  mc.fillStyle = '#f4eedc'; mc.beginPath(); mc.arc(0, 0, 56, -PI / 2, PI / 2, !waxing); mc.ellipse(0, 0, Math.max(rx, .01), 56, 0, PI / 2, -PI / 2, !(waxing ? (gib ? 1 : 0) : (gib ? 0 : 1))); mc.fill(); mc.restore();
  R.moonTex.needsUpdate = true; R.moon.visible = mp.alt > -.02 && day < .9; R.moon.material.opacity = (1 - day * .85) * (1 - cloud * .9); R.moonDir = md;
  // feux de navigation et hublots éclairés la nuit
  const dark = alt < -3; B.lights.forEach((l, i) => l.visible = dark && (i < 3 ? S.sog >= .5 : S.sog < .5)); B.glassMat.emissiveIntensity = dark ? .9 : 0;
  R.rain.visible = rain >= .1; R.rain.material.opacity = clamp(.15 + rain * .08, .15, .5);
}

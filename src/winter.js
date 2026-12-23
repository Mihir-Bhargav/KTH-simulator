import * as THREE from 'three';

// ============================================================================================================
// WINTER PASS: December in Stockholm. Season toggle (K, saved in localStorage 'kth-season'), snow everywhere by shader
// blends (no extra meshes for snow), bare deciduous trees (winter leaf atlas), frozen Brunnsviken, short low-sun day,
// overcast sky, snowfall (L cycles off / light / heavy), footprints behind the player, a lit Christmas tree + string
// lights, advent stars / candlesticks in windows, winter clothes. See NOTES_winter.md for every hook into other files.
// ============================================================================================================
export const WINTER_DEFAULT = true;                       // the default season when nothing is saved
const saved = (() => { try { return new URLSearchParams(location.search).get('season') || localStorage.getItem('kth-season'); } catch (e) { return null; } })();   // ?season=summer|winter overrides
export const S = {
  on: saved ? saved === 'winter' : WINTER_DEFAULT,        // live season flag
  oc: 0.82,                                               // overcast amount 0 (clear) .. 1 (full grey deck)
  fall: +(localStorage.getItem('kth-snowfall') ?? 1),     // snowfall 0 off, 1 light, 2 heavy
  envDirty: false,
};
export let WINTER = S.on;
export const WU = { uWinter: { value: S.on ? 1 : 0 }, uSnowK: { value: 1.18 }, uSh0: { value: new THREE.Vector4(0, 0, 1, 0) }, uSh1: { value: new THREE.Vector4(0, 0, 0, -1) } };   // uSh*: one sheltered (roofed) oriented box: no snow settles inside
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const D2R = Math.PI / 180;

// ---------------------------------------------------------------- sun: real 59.35 N winter-solstice geometry
// solar noon ~11:50 CET; sunrise ~08:45, sunset ~14:50 (with refraction), max elevation ~7 deg.
const LAT = 59.35 * D2R, DEC = -23.2 * D2R, NOON = 11.8;
export function sunAngles(h) {
  if (!S.on) return null;
  const H = (h - NOON) * 15 * D2R;
  const se = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H);
  const el = Math.asin(se) / D2R + 0.55;                  // + refraction / horizon dip fudge
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(DEC) * Math.cos(LAT)) + Math.PI; // from north, clockwise
  return { el, az };
}
// street lamps / headlights / lanterns: on from ~14:30 to ~09:00 in winter (null in summer -> callers use their formula)
export function lampNight(h) {
  if (!S.on) return null;
  return h >= 12 ? smooth(14.05, 14.6, h) : 1 - smooth(8.55, 9.1, h);
}

// ---------------------------------------------------------------- people: winter clothes (peopleRig finishLook hook)
const wpick = (s, a) => a[Math.floor((((s * 9301 + 49297) % 233280) / 233280) * a.length)];
export function winterLook(d) {
  if (!S.on || !d || d.__w) return d; d.__w = true;
  const s = (d.seed || 1) * 7 + 3, r = (k) => ((Math.sin(s * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
  // thin tops become puffers / parkas / coats for most people; hoodies stay under a coat now and then
  if (/hoodie|denim|sweater/.test(d.topType) && r(1) < 0.75) {
    d.topType = r(2) < 0.55 ? 'puffer' : r(2) < 0.8 ? 'parka' : 'coat';
    d.top = wpick(Math.floor(r(3) * 1000), d.topType === 'coat' ? [0x2a2a2d, 0x3a3c42, 0x5b3a2c, 0x1d2639, 0xa67b50, 0x6c2a2e] : [0x17181b, 0x1c2438, 0x2b2d31, 0x3d4430, 0xd8cdb6, 0x0f2f4f, 0x6d4b3b, 0x9aa4ad]);
    d.top2 = new THREE.Color(d.top).multiplyScalar(0.72).getHex();
    if (d.topType === 'coat') d.hem = 0.62 + r(4) * 0.2; if (d.topType === 'parka') d.hem = 0.78;
    d.hood = d.topType !== 'coat' && r(5) < 0.45; d.strings = null; d.twoTone = false;
    if (d.topType === 'parka' && r(6) < 0.5) d.hoodFur = true;
    d.armAbd = (d.armAbd || 0) + 0.06;
  }
  if (!d.hat && r(7) < 0.62) { d.hat = 'beanie'; d.hatCol = wpick(Math.floor(r(8) * 1000), [0x1b1b1e, 0x6d6f73, 0xc69a2c, 0x9e2b25, 0x23304b, 0x2e4a3a, 0xe3dccb, 0xd9622b, 0x7a4f8a]); d.pompom = r(9) < 0.3 ? d.hatCol : null; }
  if (d.hat === 'cap') { d.hat = 'beanie'; d.hatCol = d.hatCol || 0x1b1b1e; }
  if (!d.scarf && !d.hood && r(10) < 0.65) d.scarf = wpick(Math.floor(r(11) * 1000), [0x8a8d92, 0x6c2430, 0xb4915e, 0x2b3a56, 0xd8cfbc, 0x395c48, 0xb44a2f]);
  if (!d.glove && r(12) < 0.45) d.glove = wpick(Math.floor(r(13) * 1000), [0x1b1b1d, 0x3d2a1c, 0x6d6f73, 0x6c2430]);
  if (d.shoeType === 'sneaker' && r(14) < 0.6) { d.shoeType = 'boot'; d.shoe = wpick(Math.floor(r(15) * 1000), [0x1a1714, 0x3d2a1c, 0x5b3d26, 0x8a6a45]); d.sole = 0x1a1a1a; d.stripe = undefined; }
  if (d.skirt) d.tights = 0x18181b;
  return d;
}
// the player keeps the maroon two-tone hooded jacket; winter adds a dark beanie, gloves and boots
export function winterHero(look) {
  if (!S.on) return look;
  return { ...look, hat: 'beanie', hatCol: 0x24262b, pompom: null, glove: 0x1b1b1d, shoeType: 'boot', shoe: 0x2a2119, sole: 0x1a1a1a, stripe: undefined };
}

// ---------------------------------------------------------------- shader snippets
// value noise from a 256^2 random texture (one bilinear fetch instead of four sin-hashes per call)
const NOISE = `
uniform sampler2D tWzNoise;
float wzNoise(vec2 p){ return texture2D(tWzNoise, (p + 0.5) / 256.0).r; }
`;
const noiseTex = (() => {
  const n = 256, d = new Uint8Array(n * n * 4); let sd = 12345;
  for (let i = 0; i < n * n; i++) { sd = (sd * 16807) % 2147483647; const v = sd & 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t;
})();
WU.tWzNoise = { value: noiseTex };
const SNOWCOL = 'vec3(0.86, 0.89, 0.94)';
function addWorldPos(sh) {
  if (!sh.vertexShader.includes('#include <project_vertex>')) return false;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWzP;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvWzP = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWinter; uniform float uSnowK; uniform vec4 uSh0, uSh1; varying vec3 vWzP;\n' + NOISE);
  sh.uniforms.uWinter = WU.uWinter; sh.uniforms.uSnowK = WU.uSnowK; sh.uniforms.uSh0 = WU.uSh0; sh.uniforms.uSh1 = WU.uSh1; sh.uniforms.tWzNoise = WU.tWzNoise;
  return true;
}
// generic: snow settles on every upward-facing surface (roofs, ledges, sills, piers, benches, car roofs, kerbs ...)
const SNOW = (amt, lo, hi) => `
vec3 wzN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
vec2 wzD = vWzP.xz - uSh0.xy; bool wzIn = abs(dot(wzD, uSh0.zw)) < uSh1.x && abs(dot(wzD, vec2(-uSh0.w, uSh0.z))) < uSh1.y && vWzP.y > uSh1.z && vWzP.y < uSh1.w;
if (uWinter > 0.5 && !wzIn && wzN.y > ${(lo - 0.25).toFixed(2)}) {
  float wzn = wzNoise(vWzP.xz * 1.3 + vWzP.y * 0.7) * 0.55 + wzNoise(vWzP.xz * 5.1 - vWzP.y * 1.3) * 0.45;
  float wzS = smoothstep(${lo.toFixed(2)}, ${hi.toFixed(2)}, wzN.y + (wzn - 0.5) * 0.42) * uWinter * ${amt.toFixed(2)};
  diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOWCOL} * uSnowK * (0.9 + 0.1 * wzn), wzS);
  roughnessFactor = mix(roughnessFactor, 0.78, wzS); metalnessFactor = mix(metalnessFactor, 0.0, wzS);
}`;
const INJ = {
  snow(sh, o) {
    if (!addWorldPos(sh)) return;
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SNOW(o.amt ?? 1, o.lo ?? 0.42, o.hi ?? 0.74));
  },
  // leaf cards (leaf atlas): broadleaf cells -> bare twigs (winter atlas swapped in), conifer cells keep needles and get a
  // snow load on top, flower / grass cells vanish under the snow.
  foliage(sh, o) {
    if (!addWorldPos(sh)) return;
    // per-card random id (cards are indexed quads, 4 vertices each) + a little per-instance variation
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWzCard;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      float wzIid = 0.0;
      #ifdef USE_INSTANCING
        wzIid = instanceMatrix[3].x * 0.731 + instanceMatrix[3].z * 0.317;
      #endif
      vWzCard = fract(sin(float(gl_VertexID / 4) * 12.9898 + floor(wzIid)) * 43758.5453);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWzCard;').replace('#include <color_fragment>', `#include <color_fragment>
      float wzTwig = 0.0;
      if (uWinter > 0.5) {
        if (vMapUv.y < 0.5 && vMapUv.x > 0.5) discard;                         // flowers / grass under the snow
        wzTwig = step(0.5, vMapUv.y);
        if (wzTwig > 0.5 && vWzCard < ${o.thin ?? 0.4}) discard;           // bare crowns are airy: drop a share of the cards
        if (wzTwig > 0.5) {
          #ifdef USE_COLOR
          diffuseColor.rgb = sampledDiffuseColor.rgb * (0.85 + 0.2 * dot(vColor.rgb, vec3(0.4)));
          #else
          diffuseColor.rgb = sampledDiffuseColor.rgb;
          #endif
          // keep thin twigs visible at distance: mip-averaged alpha is boosted so the crown reads as a fine grey haze
          vec2 wzd = fwidth(vMapUv) * 1024.0; float wzl = log2(max(max(wzd.x, wzd.y), 1.0));
          diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + wzl * 0.45));
        }
      }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (uWinter > 0.5) {
        vec3 wzN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
        float wzn = wzNoise(vWzP.xz * 2.1 + vWzP.y * 1.7);
        float wzS = smoothstep(0.05, 0.55, wzN.y + (wzn - 0.5) * 0.6) * mix(0.85, 0.16, wzTwig);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOWCOL} * uSnowK, wzS);
      }`);
  },
  // the campus ground (terrain.js GROUND_FRAG): deep snow on lawns, thin broken snow on paving (white joints, wet
  // trodden stone), wet asphalt with slush and kerb banks, trodden trails across lawns.
  ground(sh) {
    const A = 'diffuseColor.rgb *= col * 0.62;';
    if (!sh.fragmentShader.includes(A)) { console.warn('winter: ground anchor missing'); return; }
    sh.uniforms.uWinter = WU.uWinter; sh.uniforms.uSnowK = WU.uSnowK; sh.uniforms.tWzNoise = WU.tWzNoise;
    sh.fragmentShader = 'uniform float uWinter; uniform float uSnowK;\n' + NOISE + sh.fragmentShader.replace(A, `
  if (uWinter > 0.5) {
    float wnA = wzNoise(wxz * 0.31), wnB = wzNoise(wxz * 1.9 + 3.1), wnC = wzNoise(wxz * 7.7);
    vec3 snowC = vec3(0.93, 0.95, 1.0) * uSnowK * 1.22;
    float isP = clamp(1.0 - isG - isA - isL, 0.0, 1.0);
    // lawns + beds: deep snow with soft wind drifts and meandering trodden trails
    vec3 deep = snowC * (0.93 + 0.05 * dn + 0.04 * wnB) * (1.0 - 0.025 * hiF * wnC);
    float trail = (1.0 - smoothstep(0.004, 0.016, abs(dn - 0.5))) * smoothstep(0.35, 0.6, dm);
    deep = mix(deep, snowC * vec3(0.8, 0.82, 0.86) * (0.9 + 0.12 * wnC), trail * 0.75);
    // gravel / loose paths: packed snow, trodden grey in the middle of narrow paths
    float tread = smoothstep(0.55, 0.95, mskB.b);
    vec3 packed = mix(snowC * 0.97, snowC * vec3(0.72, 0.73, 0.76) * (0.85 + 0.2 * wnB), tread * 0.8);
    // paving: thin broken snow; joints stay white, stone tops wet and dark where people walk, more snow near lawns
    float cov = smoothstep(0.3, 0.7, 0.55 * dm + 0.3 * wnA + 0.25 * df + 0.45 * mskB.r - 0.02);
    float joint = max(seamS * fadeS * wSlab, seamC * fadeC * wSett);
    vec3 wetStone = paved * vec3(0.66, 0.68, 0.72);
    vec3 pav = mix(wetStone, snowC * (0.9 + 0.1 * wnC), clamp(cov * 0.85 + joint * mix(0.6, 0.38, wSlab) + 0.12 * smoothstep(0.6, 0.85, wnC), 0.0, 1.0));
    // asphalt: wet and dark, grey-brown slush mottling, white-grey plough banks along the kerbs
    float edge = 1.0 - smoothstep(0.55, 0.93, mskB.g);
    float slush = smoothstep(0.5, 0.78, wnA * 0.6 + wnB * 0.4) * 0.55;
    vec3 wetA = asph * vec3(0.55, 0.56, 0.6);
    vec3 roadW = mix(wetA, vec3(0.62, 0.6, 0.58) * (0.85 + 0.2 * wnB), slush);
    roadW = mix(roadW, snowC * (0.82 + 0.15 * wnB) * vec3(0.95, 0.94, 0.92), smoothstep(0.25, 0.6, edge + (wnB - 0.5) * 0.4));
    vec3 wcol = pav * isP;
    wcol += packed * isL; wcol += roadW * isA; wcol += deep * isG;
    col = wcol;
    gRough = mix(0.42, 0.85, clamp(isG + isL + cov * isP + edge * isA * 0.6, 0.0, 1.0));
  }
  ${A}`);
  },
  // distant terrain (far.js): white fields, dark conifer forest dusted, grey-white town
  farground(sh) {
    if (!addWorldPos(sh)) return;
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (uWinter > 0.5) {
        vec3 c0 = diffuseColor.rgb; float lum = dot(c0, vec3(0.3, 0.55, 0.15));
        float green = smoothstep(0.004, 0.04, c0.g - c0.r);
        float forest = green * (1.0 - smoothstep(0.08, 0.16, lum));
        float n = wzNoise(vWzP.xz * 0.05) * 0.6 + wzNoise(vWzP.xz * 0.37) * 0.4;
        vec3 snow = ${SNOWCOL} * uSnowK * 0.78 * (0.92 + 0.1 * n);
        vec3 woods = mix(snow * vec3(0.62, 0.66, 0.68), snow * 0.9, smoothstep(0.35, 0.75, n));
        diffuseColor.rgb = mix(mix(snow, c0 * 0.9 + snow * 0.35, (1.0 - green) * 0.35), woods, forest);
      }`);
  },
  // billboard trees far away: desaturate the per-tree tint (winter sprites are swapped in by setSeason)
  fartree(sh) {
    sh.uniforms.uWinter = WU.uWinter;
    sh.fragmentShader = 'uniform float uWinter;\n' + sh.fragmentShader.replace('diffuseColor.rgb *= vTCol * 0.75;', 'diffuseColor.rgb *= mix(vTCol, vec3(dot(vTCol, vec3(0.333))), uWinter) * 0.75;');
  },
  // lakes / ponds: snow-covered ice with wind-polished dark patches (Brunnsviken + campus ponds); the sea stays open
  ice(sh, o) {
    if (!addWorldPos(sh)) return;
    const region = o.all ? '1.0' : 'smoothstep(-250.0, -450.0, vWzP.x) * smoothstep(-150.0, -350.0, vWzP.z)';
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `
      if (uWinter > 0.5) {
        float wzF = ${region};
        float n = wzNoise(vWzP.xz * 0.012) * 0.55 + wzNoise(vWzP.xz * 0.09) * 0.3 + wzNoise(vWzP.xz * 0.6) * 0.15;
        float clear = smoothstep(0.58, 0.66, n);
        vec3 iceC = mix(${SNOWCOL} * uSnowK * 0.95 * (0.92 + 0.08 * n), vec3(0.16, 0.2, 0.24), clear);
        diffuseColor.rgb = mix(diffuseColor.rgb, iceC, wzF); diffuseColor.a = mix(diffuseColor.a, 1.0, wzF);
        roughnessFactor = mix(roughnessFactor, mix(0.85, 0.12, clear), wzF);
        normal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, wzF));
      }
      #include <lights_physical_fragment>`);
  },
  // advent stars and candlesticks in a share of the windows (glass shader in textures.js); glow scales with the window
  // emissive (night) like the rooms behind them
  glass(sh) {
    const A = '(0.75 + 0.5 * fract(vWin2.y * 5.3));';
    if (!sh.fragmentShader.includes(A)) return;
    sh.uniforms.uWinter = WU.uWinter;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWinter;').replace(A, A + `
{
  float wsd = fract(vWin2.y * 31.7);
  if (uWinter > 0.5 && vWin2.w < 0.5 && wsd < 0.5 && vWin.x > 0.55 && vWin.y > 0.8) {
    vec2 wp = vWuv * vec2(vWin.x, vWin.y); float glow = 0.0;
    if (wsd < 0.27) {            // paper advent star hanging in the upper middle
      float R = min(vWin.x, vWin.y) * 0.15; vec2 d = wp - vec2(vWin.x * 0.5, vWin.y * 0.7); float r = length(d), a = atan(d.y, d.x) + 1.5708;
      float edge = R * (0.5 + 0.5 * pow(abs(cos(a * 2.5)), 2.0));
      glow = (1.0 - smoothstep(edge - 0.012, edge + 0.012, r)) * 1.6 + exp(-r / (R * 0.9)) * 0.7;
      glow += (1.0 - smoothstep(0.004, 0.009, abs(wp.x - vWin.x * 0.5))) * step(vWin.y * 0.7 + R, wp.y) * 0.25;   // cord
    } else {                     // seven-light candlestick on the sill
      float wid = min(vWin.x * 0.72, 0.62), cx = vWin.x * 0.5;
      vec2 q = wp - vec2(cx, 0.05);
      for (int i = 0; i < 7; i++) {
        float t = float(i) / 6.0 - 0.5; vec2 b = vec2(t * wid, (0.5 - abs(t)) * wid * 0.42 + 0.07);
        glow += exp(-length((q - b) * vec2(1.0, 0.7)) / 0.011) * 1.4;
      }
      float body = step(0.0, q.y) * step(abs(q.x) / (wid * 0.5) + q.y / (wid * 0.26 + 0.06), 1.0);
      glow += body * 0.12;
    }
    totalEmissiveRadiance += emissive * glow * (1.0 - gFm) * 2.2;
  }
}`);
  },
  // Boston ivy on the main building is deciduous: a sparse brown net of stems in winter
  ivy(sh) {
    if (!addWorldPos(sh)) return;
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (uWinter > 0.5) {
        float wzn = wzNoise(vWzP.xy * 2.7 + vWzP.z * 1.9) * 0.6 + wzNoise(vWzP.zy * 6.1) * 0.4;
        if (wzn < 0.5) discard;
        diffuseColor.rgb = vec3(0.2, 0.15, 0.11) * (0.8 + 0.4 * wzn) * (0.7 + 0.5 * sampledDiffuseColor.g);
      }`);
  },
};

// chain an injection onto a material without losing its own onBeforeCompile / program cache key
function patch(m, mode, o = {}) {
  if (!m || m.userData.wz || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) return;
  m.userData.wz = mode;
  const prev = m.onBeforeCompile, pk = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); INJ[mode](sh, o); };
  m.customProgramCacheKey = () => pk + '|wz:' + mode + (o.amt ?? '') + (o.all ? 'a' : '') + (o.thin ?? '') + (o.lo ?? '');
  m.needsUpdate = true;
}
const keyOf = (m) => { try { return String(m.customProgramCacheKey.call(m)); } catch (e) { return ''; } };

// ---------------------------------------------------------------- textures
// winter leaf atlas: broadleaf + birch cells repainted as bare twig sprays, conifer cell kept (snow comes from the shader)
function winterAtlas(src) {
  const img = src && src.image; if (!img) return null;
  const W = img.width || 1024, H = img.height || 1024, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0, W, H);
  x.clearRect(0, H / 2, W, H / 2);
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const k = W / 1024;
  const twig = (px, py, ang, len, w, depth, droop) => {
    const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len + droop * len * 0.25;
    const t = Math.max(0, Math.min(1, depth / 5));
    x.strokeStyle = `rgb(${Math.round(92 + 60 * (1 - t))},${Math.round(80 + 56 * (1 - t))},${Math.round(70 + 52 * (1 - t))})`;
    x.lineWidth = Math.max(0.9 * k, w); x.lineCap = 'round';
    x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo((px + ex) / 2 + (R() - 0.5) * len * 0.25, (py + ey) / 2 + (R() - 0.5) * len * 0.25, ex, ey); x.stroke();
    if (depth <= 0 || len < 9 * k) return;
    const n = depth > 3 ? 3 : 2;
    for (let i = 0; i < n; i++) twig(ex, ey, ang + (R() - 0.5) * 1.3 + (i - (n - 1) / 2) * 0.5, len * (0.58 + R() * 0.2), w * 0.66, depth - 1, droop);
  };
  // broadleaf clump cell (bottom-left): radial sprays from the centre
  const cx = 256 * k, cy = 768 * k;
  for (let i = 0; i < 8; i++) twig(cx + (R() - 0.5) * 30 * k, cy + (R() - 0.5) * 30 * k, i / 8 * 6.283 + R() * 0.4, (100 + R() * 50) * k, 4.5 * k, 4, 0);
  // birch cell (bottom-right): drooping fans from the top
  for (let i = 0; i < 7; i++) twig((600 + i * 50 + (R() - 0.5) * 20) * k, 545 * k, Math.PI / 2 + (R() - 0.5) * 0.9, (130 + R() * 60) * k, 4.5 * k, 4, 0.6);
  const t = new THREE.CanvasTexture(c); t.flipY = src.flipY; t.colorSpace = src.colorSpace; t.anisotropy = src.anisotropy; t.wrapS = src.wrapS; t.wrapT = src.wrapT;
  return t;
}
// far billboard trees: left half bare broadleaf, right half snow-laden spruce (same layout as far.js treeSprites)
function winterTreeSprites() {
  const W = 512, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  let seed = 3; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const br = (px, py, ang, len, w, d) => {
    const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
    x.strokeStyle = d > 2 ? '#4b4540' : '#6e6a66'; x.lineWidth = Math.max(2, w); x.lineCap = 'round';
    x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
    if (d <= 0) return; for (let i = 0; i < 3; i++) br(ex, ey, ang + (R() - 0.5) * 1.1, len * (0.62 + R() * 0.15), w * 0.62, d - 1);
  };
  x.fillStyle = '#463a30'; x.fillRect(122, 330, 12, 182);
  for (let i = 0; i < 9; i++) br(128, 330 - i * 10, -Math.PI / 2 + (i / 8 - 0.5) * 1.5 + (R() - 0.5) * 0.2, 44 + R() * 16, 6, 4);
  // fine-twig haze so the crown stays readable once mip-mapped
  x.globalAlpha = 0.5; for (let i = 0; i < 900; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * 95; x.fillStyle = '#6f675f'; x.fillRect(128 + Math.cos(a) * r, 200 + Math.sin(a) * r * 1.05, 2, 2); } x.globalAlpha = 1;
  x.fillStyle = '#3d2c20'; x.fillRect(380, 440, 10, 72);
  for (let i = 0; i < 9; i++) {
    const y = 40 + i * 46, w = 20 + i * 14;
    const g = x.createLinearGradient(384 - w, 0, 384 + w, 0); g.addColorStop(0, '#2c4a34'); g.addColorStop(0.5, '#1c3a26'); g.addColorStop(1, '#10261a');
    x.fillStyle = g; x.beginPath(); x.moveTo(384, y - 20); x.lineTo(384 + w, y + 58); x.lineTo(384 - w, y + 58); x.closePath(); x.fill();
    x.fillStyle = '#b9c3cd'; x.beginPath(); x.moveTo(384, y - 20); x.lineTo(384 + w * 0.55, y + 26); x.lineTo(384 + w * 0.2, y + 18); x.lineTo(384, y + 24); x.lineTo(384 - w * 0.3, y + 16); x.lineTo(384 - w * 0.6, y + 28); x.closePath(); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------------------------------------------------------------- sky / light (called at the end of main.js applySky)
const _c = new THREE.Color(), _g = new THREE.Color();
let wasOn = null;
export function winterSky(C, h, el) {
  const U = C.sky.U, E = C.sky.EU;
  if (wasOn !== S.on) { wasOn = S.on; S.envDirty = true; }
  if (!S.on) { U.uCover.value = 0.56; E.uCloudAmt.value = 0.6; U.uCloudAmt.value = 1; return consumeDirty(); }
  const oc = S.oc, dl = smooth(-12, 6, el), day = smooth(-4, 10, el);
  const toward = (col, r, g, b, k) => col.lerp(_g.setRGB(r * dl, g * dl, b * dl), k);
  toward(U.uZen.value, 0.5, 0.54, 0.6, oc * 0.92);
  const twi = 1 - smooth(1.5, 6.5, el);                    // keep the dawn / dusk colours low on the horizon
  toward(U.uHor.value, 0.88, 0.91, 0.97, oc * (0.92 - 0.45 * twi));
  toward(U.uHaze.value, 0.92, 0.94, 0.99, oc * (0.98 - 0.45 * twi));
  toward(U.uCloudLit.value, 1.0, 1.02, 1.06, oc);
  toward(U.uCloudShade.value, 0.62, 0.66, 0.73, oc);
  U.uSunCol.value.multiplyScalar(1 - 0.75 * oc);
  U.uCover.value = 0.56 - 0.5 * oc; U.uCloudAmt.value = 1; U.uDisc.value *= 1 - oc;
  U.uGround.value.copy(U.uHaze.value).multiply(_c.setRGB(0.8, 0.82, 0.86));
  E.uCloudAmt.value = 0.6 + 0.4 * oc;
  // overcast: the sun only leaves soft shadows, the snow-bright sky does the lighting; cool bluish shade
  C.sun.intensity *= 1 - 0.72 * oc;
  C.hemi.intensity *= 1 + 0.35 * oc;
  C.hemi.color.lerp(_c.setRGB(0.86, 0.92, 1.0), 0.6); C.hemi.groundColor.setRGB(0.68, 0.7, 0.75);
  C.scene.environmentIntensity *= 1.1;
  C.scene.fog.color.copy(U.uHaze.value);
  C.scene.fog.density = 0.00034 + 0.00026 * oc * day + 0.0001 * (1 - day);
  C.stars.material.opacity *= (1 - oc) * (1 - oc);
  // overcast city night: low clouds glow a dull orange-grey from the street lights reflected off the snow
  const nk = (1 - dl) * oc;
  if (nk > 0) for (const [k, r, g, b] of [['uZen', 0.03, 0.026, 0.026], ['uHor', 0.075, 0.058, 0.048], ['uHaze', 0.085, 0.064, 0.05], ['uCloudLit', 0.05, 0.042, 0.04], ['uCloudShade', 0.03, 0.026, 0.026]]) U[k].value.lerp(_g.setRGB(r, g, b), nk);
  if (nk > 0) C.scene.fog.color.copy(U.uHaze.value);
  for (const k of ['uZen', 'uHor', 'uHaze', 'uGround', 'uSunCol', 'uCloudLit', 'uCloudShade']) { const c = U[k].value, l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15; E[k].value.setRGB(l + (c.r - l) * 0.3, l + (c.g - l) * 0.3, l + (c.b - l) * 0.3); }
  C.renderer.toneMappingExposure *= 0.94 + 0.12 * (1 - day);
  return consumeDirty();
}
function consumeDirty() { const d = S.envDirty; S.envDirty = false; return d; }

// ---------------------------------------------------------------- snowfall: one Points draw, wrapped around the camera
function makeSnowfall(scene) {
  const N = 22000, a = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) a.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(a, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const U = { uTime: { value: 0 }, uScale: { value: 800 }, uSpeed: { value: 1.0 }, uWind: { value: new THREE.Vector2(0.6, 0.25) }, uCol: { value: new THREE.Color(1, 1, 1) }, uOp: { value: 0.95 } };
  const m = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, fog: false,
    vertexShader: `attribute vec4 aSeed; uniform float uTime, uScale, uSpeed; uniform vec2 uWind; varying float vA;
      void main(){
        vec3 box = vec3(40.0, 22.0, 40.0);
        vec3 p = aSeed.xyz * box;
        float sp = uSpeed * (0.75 + 0.5 * aSeed.w);
        p.y -= uTime * sp;
        p.xz += uWind * uTime * (0.8 + 0.4 * aSeed.w) + vec2(sin(uTime * 1.3 + aSeed.w * 40.0), cos(uTime * 1.1 + aSeed.x * 30.0)) * 0.35;
        vec3 o = cameraPosition - vec3(box.x * 0.5, box.y * 0.45, box.z * 0.5);
        p = o + mod(p - o, box);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float z = -mv.z;
        gl_PointSize = clamp(uScale * (0.026 + 0.03 * aSeed.w) / max(z, 0.1), 1.2, 22.0);
        vA = smoothstep(0.4, 2.0, z) * (1.0 - smoothstep(13.0, 20.0, z));
      }`,
    fragmentShader: `uniform vec3 uCol; uniform float uOp; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.12, d) * vA * uOp; if (a < 0.01) discard; gl_FragColor = vec4(uCol, a); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5; pts.name = 'snowfall'; scene.add(pts);
  return { pts, U, N };
}

// ---------------------------------------------------------------- footprints: ring buffer of decal quads behind the player
function printTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d');
  const sole = (cy, rx, ry, a) => { const g = x.createRadialGradient(32, cy, 2, 32, cy, Math.max(rx, ry)); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.8, `rgba(255,255,255,${a * 0.85})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(32, cy, rx, ry, 0, 0, 7); x.fill(); };
  sole(42, 22, 34, 0.9); sole(98, 18, 22, 0.85);
  for (let i = 0; i < 6; i++) { x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(14, 20 + i * 9, 36, 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}
function makeFootprints(scene, heightAt) {
  const N = 360, geo = new THREE.PlaneGeometry(0.17, 0.34).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0x5c6470, alphaMap: printTexture(), transparent: true, opacity: 0.78, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const im = new THREE.InstancedMesh(geo, mat, N); im.count = 0; im.frustumCulled = false; im.receiveShadow = true; im.name = 'footprints'; scene.add(im);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  let head = 0, acc = 0, side = 1, lx = null, lz = null;
  return {
    im,
    update(st) {
      if (lx === null) { lx = st.x; lz = st.z; return; }
      const d = Math.hypot(st.x - lx, st.z - lz); lx = st.x; lz = st.z;
      if (d > 3 || d < 1e-4) return;
      const g = heightAt(st.x, st.z); if (st.y > g + 0.08) return;    // in the air
      acc += d; const stride = st.biking ? 0.42 : 0.68 + Math.min(0.5, (st.speed || 3) * 0.04);
      if (acc < stride) return; acc = 0; side = -side;
      const off = st.biking ? 0 : 0.11 * side, yaw = st.yaw, x = st.x + Math.cos(yaw) * off, z = st.z - Math.sin(yaw) * off;
      e.set(0, yaw + (st.biking ? 0 : side * 0.08), 0); q.setFromEuler(e); s.set(st.biking ? 0.3 : 1, 1, st.biking ? 1.6 : 1);
      m4.compose(p.set(x, heightAt(x, z) + 0.025, z), q, s); im.setMatrixAt(head, m4);
      head = (head + 1) % N; im.count = Math.min(N, im.count + 1); im.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- Christmas: lit tree on the Entré plaza + string lights
function makeChristmas(scene, heightAt, blocked, hooks, state) {
  // a free spot ~13 m north-east of the spawn, in view when the game starts
  let spot = null;
  for (const [dx, dz] of [[9, -13], [6, -15], [12, -11], [4, -12], [14, -16], [0, -16], [-6, -14], [16, -8]]) { const x = 221 + dx, z = 56 + dz; if (!blocked(x, z, 2.6)) { spot = [x, z]; break; } }
  if (!spot) spot = [230, 43];
  const [tx, tz] = spot, ty = heightAt(tx, tz);
  const parts = [], col = [];
  const add = (g, c) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); parts.push(g); };
  add(new THREE.CylinderGeometry(0.18, 0.26, 1.6, 8).translate(0, 0.8, 0), [0.22, 0.15, 0.1]);
  for (let i = 0; i < 8; i++) { const r = 2.6 - i * 0.3, h = 2.3; const g = new THREE.ConeGeometry(r, h, 14, 1, true); const p = g.attributes.position; for (let k = 0; k < p.count; k++) { const y = p.getY(k); if (y < 0) { const a = Math.atan2(p.getZ(k), p.getX(k)); p.setY(k, y - 0.18 * (0.5 + 0.5 * Math.sin(a * 7 + i))); } } g.computeVertexNormals(); g.translate(0, 1.6 + i * 0.98 + h / 2, 0); add(g, [0.035, 0.085 + 0.01 * (i % 3), 0.045]); }
  // planter box under it
  add(new THREE.BoxGeometry(2.2, 0.55, 2.2).translate(0, 0.27, 0), [0.32, 0.22, 0.14]);
  const { mergeGeometries } = THREE.BufferGeometryUtils || {};
  const geo = parts.length > 1 && mergeGeometries ? mergeGeometries(parts) : mergeSimple(parts);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  patch(mat, 'snow', { amt: 0.75, lo: 0.6, hi: 0.86 });
  const tree = new THREE.Mesh(geo, mat); tree.position.set(tx, ty, tz); tree.castShadow = true; tree.receiveShadow = true; tree.name = 'xmastree'; scene.add(tree);
  // star on top
  const shape = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.17 : 0.42, a = i / 10 * Math.PI * 2 + Math.PI / 2; i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const starM = new THREE.MeshStandardMaterial({ color: 0xffe7a8, emissive: 0xffc860, emissiveIntensity: 1.2, roughness: 0.4, metalness: 0.3, name: 'XmasGlow' });
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false }).translate(0, 0, -0.04), starM); star.position.set(tx, ty + 10.0, tz); scene.add(star);
  // bulbs: tree spiral + plaza tree crowns, one Points draw (additive glow)
  const P = [], C = [];
  for (let i = 0; i < 260; i++) { const t = i / 260, y = 1.9 + t * 7.6, r = (2.55 - t * 2.35) * (0.96 + Math.random() * 0.08), a = t * 6.283 * 7 + Math.random() * 0.3; P.push(tx + Math.cos(a) * r, ty + y - 0.1, tz + Math.sin(a) * r); C.push(1, 0.78 + Math.random() * 0.12, 0.45); }
  const lights = { P, C };
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  const U = { uOn: { value: 1 }, uScale: { value: 800 }, uTime: { value: 0 } };
  const bm = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, vertexColors: true,
    vertexShader: `uniform float uScale, uTime, uOn; varying vec3 vC; varying float vTw;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; vC = color;
        vTw = 0.75 + 0.25 * sin(uTime * 2.3 + position.x * 13.1 + position.y * 7.7);
        gl_PointSize = clamp(uScale * 0.16 / -mv.z, 1.5, 22.0); }`,
    fragmentShader: `uniform float uOn; varying vec3 vC; varying float vTw;
      void main(){ float d = length(gl_PointCoord - 0.5); float core = smoothstep(0.22, 0.0, d), halo = smoothstep(0.5, 0.0, d) * 0.35;
        float k = (core * 3.0 + halo) * vTw; gl_FragColor = vec4(vC * k * mix(0.35, 2.6, uOn), 1.0); }`,
  });
  const bulbs = new THREE.Points(g, bm); bulbs.frustumCulled = false; bulbs.name = 'xmaslights'; scene.add(bulbs);
  hooks.push((dt, t, st) => {
    const n = lampNight(st.hour) ?? 0; U.uOn.value = n; U.uTime.value = t; starM.emissiveIntensity = 0.4 + 2.8 * n;
    star.rotation.y = t * 0.3;
  });
  return { group: [tree, star, bulbs], U, spot, lights };
}
function mergeSimple(parts) {
  let n = 0; for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const p of parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeBoundingSphere(); return g;
}

// ---------------------------------------------------------------- boot: classify + patch every material, add effects
export async function applyWinter(ctx) {
  const { scene, renderer, hooks, state, heightAt, blocked, models, ground } = ctx;
  const atlas = models && models.leafAtlas, wAtlas = winterAtlas(atlas), wSprites = winterTreeSprites();
  const swaps = [], hideW = [], counts = {};
  const glassSet = new Set(ctx.windowMaterials || []);
  const visit = (o, m) => {
    if (!m || m.userData.wz) return;
    const key = keyOf(m), name = m.name || '';
    let mode = null, opt = {};
    if (glassSet.has(m)) mode = 'glass';
    else if (ground && m === ground.mat) mode = 'ground';
    else if (key === 'farground') mode = 'farground';
    else if (key.startsWith('fartree')) { mode = 'fartree'; swaps.push([m, m.map, wSprites]); }
    else if (key.startsWith('water')) { mode = 'ice'; opt = { all: o.name !== 'water' }; }
    else if (key === 'kthwater') { mode = 'ice'; opt = { all: true }; }
    else if (/grasscards|flowercards|fern/.test(key)) { hideW.push(o); return; }
    else if (ground && ground.tex && m.map === ground.tex.colT && o !== ground.mesh && o.name !== 'ground') { hideW.push(o); return; }   // camera grass field
    else if (atlas && m.map === atlas) {
      if (m.polygonOffset) { hideW.push(o); return; }        // fallen leaves
      mode = 'foliage'; if (wAtlas) swaps.push([m, atlas, wAtlas]);
      if (m.alphaTest === 0.5) opt = { thin: 0.72 };        // landmarks.js foliageMatLite: the Borggården poplars (dense columns)
    }
    else if (m.alphaTest === 0.45 && m.side === THREE.DoubleSide && Math.abs(m.roughness - 0.78) < 1e-3) mode = 'ivy';
    else if (m.transparent || m.flatShading || /Glass|Glow|Light|Lamp|Flag|Water|Spray/i.test(name) || o.isPoints || o.isLine || o.isSprite) return;
    else if (m.isMeshStandardMaterial && m.emissiveMap) return;
    else { mode = 'snow'; if (m.polygonOffset) opt = { amt: 0.35 }; if (key === 'farbld') opt = { amt: 1, lo: 0.6, hi: 0.8 }; }
    patch(m, mode, opt); counts[mode] = (counts[mode] || 0) + 1;
  };
  scene.traverse(o => { if (!o.isMesh && !o.isInstancedMesh) return; if (Array.isArray(o.material)) o.material.forEach(m => visit(o, m)); else visit(o, o.material); });

  { const sh = ctx.world && ctx.world.shelters && ctx.world.shelters[0]; if (sh) { WU.uSh0.value.set(sh.c[0], sh.c[1], sh.A[0], sh.A[1]); WU.uSh1.value.set(sh.ha, sh.hb, sh.y0, sh.y1); } }
  const snow = makeSnowfall(scene);
  const prints = makeFootprints(scene, heightAt);
  let xmas = null; try { xmas = makeChristmas(scene, heightAt, blocked, hooks, state); } catch (e) { console.warn('winter xmas', e); }
  const toggles = [snow.pts, prints.im, ...(xmas ? xmas.group : [])];

  function setSeason(on) {
    S.on = on; WINTER = on; WU.uWinter.value = on ? 1 : 0; S.envDirty = true;
    try { localStorage.setItem('kth-season', on ? 'winter' : 'summer'); } catch (e) { }
    for (const [m, sum, win] of swaps) m.map = on ? win : sum;
    for (const o of hideW) o.layers.set(on ? 7 : 0);
    for (const o of toggles) o.visible = on;
    if (!on) { prints.im.count = 0; }
    snow.pts.visible = on && S.fall > 0;
    const el = document.getElementById('season'); if (el) el.textContent = (on ? 'winter' : 'summer') + '  (K)';
  }
  function setFall(f) {
    S.fall = f; try { localStorage.setItem('kth-snowfall', String(f)); } catch (e) { }
    snow.pts.visible = S.on && f > 0;
    snow.pts.geometry.setDrawRange(0, f === 2 ? snow.N : Math.round(snow.N * 0.22));
    snow.U.uSpeed.value = f === 2 ? 1.25 : 0.9; snow.U.uWind.value.set(f === 2 ? 1.8 : 0.6, f === 2 ? 0.7 : 0.25);
  }
  setSeason(S.on); setFall(S.fall);
  if (S.on && state) state.hour = 11.0;   // a short December day: start late morning
  addEventListener('keydown', e => {
    if (e.code === 'KeyK') setSeason(!S.on);
    if (e.code === 'KeyL') setFall((S.fall + 1) % 3);
  });
  const _v = new THREE.Vector2();
  hooks.push((dt, t, st) => {
    if (!S.on) return;
    snow.U.uTime.value = t;
    renderer.getDrawingBufferSize(_v); const cam = ctx.camera, sc = _v.y / (2 * Math.tan(cam.fov * D2R / 2));
    snow.U.uScale.value = sc; if (xmas) xmas.U.uScale.value = sc;
    // flakes take the sky / haze brightness (grey against the bright sky, white against dark walls, faint at night)
    const hz = scene.fog.color; snow.U.uCol.value.setRGB(hz.r, hz.g, hz.b).multiplyScalar(1.4).addScalar(0.04);
    prints.update(st);
  });
  console.log('winter:', S.on ? 'on' : 'off', JSON.stringify(counts), 'xmas at', xmas && xmas.spot);
  window.__winter = { S, WU, setSeason, setFall, snow, prints, xmas, counts };
  return window.__winter;
}

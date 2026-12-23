// Materials and procedural (canvas-painted, original) textures for buildings.
// Contract: windowMaterials holds every material whose emissiveIntensity main.js drives for night glow.
import * as THREE from 'three';
import { rng } from './config.js';

export const windowMaterials = [];
const cache = new Map();

function mkTex(cv, srgb, repeatM) {
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeatM) t.repeat.set(1 / repeatM[0], 1 / repeatM[1]);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const hex = (r, g, b) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
const clamp = (v, a = 0, b = 255) => Math.max(a, Math.min(b, v));

// ================================================================ realism layer (shared shader pieces)
// RU: uniforms shared by every patched material. main.js fills sun / sky values each frame (applySky), terrain.js sets
// the ground height texture. uReal = feature switches / strengths: x surface weathering, y glass reflection,
// z back-lit translucency (leaves, grass, flags), w wet ground / water extras. All 1 by default.
function realNoiseTex() {
  // 256^2 tileable value noise, one frequency per channel: R 4 cells, G 8, B 16, A 32 (each + half-amplitude octave)
  const S = 256, d = new Uint8Array(S * S * 4), R = rng(9127);
  const lat = [4, 8, 16, 32, 64].map(n => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = R(); return [n, a]; });
  const vn = ([n, a], x, y) => { // x,y in 0..1
    const fx = x * n, fy = y * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const s = (t) => t * t * t * (t * (t * 6 - 15) + 10), g = (i, j) => a[((j % n + n) % n) * n + ((i % n + n) % n)];
    const u = s(tx), v = s(ty); return (g(ix, iy) * (1 - u) + g(ix + 1, iy) * u) * (1 - v) + (g(ix, iy + 1) * (1 - u) + g(ix + 1, iy + 1) * u) * v;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) for (let c = 0; c < 4; c++) {
    const v = vn(lat[c], x / S, y / S) * 0.7 + vn(lat[c + 1], x / S, y / S) * 0.3;
    d[(y * S + x) * 4 + c] = Math.max(0, Math.min(255, Math.round(((v - 0.5) * 1.35 + 0.5) * 255)));
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}
const _rh = new THREE.DataTexture(new Float32Array([0]), 1, 1, THREE.RedFormat, THREE.FloatType); _rh.needsUpdate = true;
export const RU = {
  tRN: { value: realNoiseTex() }, tRH: { value: _rh }, uRH: { value: new THREE.Vector4(0, 0, 1, 0) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0, 0, 0) },
  uZen: { value: new THREE.Color(0.03, 0.3, 1.2) }, uHor: { value: new THREE.Color(0.45, 0.9, 1.6) }, uHaze: { value: new THREE.Color(0.9, 1.2, 1.6) },
  uCloud: { value: new THREE.Color(2, 2, 2) }, uRTime: { value: 0 }, uReal: { value: new THREE.Vector4(1, 1, 1, 1) },
};
export const REAL_PARS = `uniform sampler2D tRN, tRH; uniform vec4 uRH, uReal; uniform vec3 uSunDir, uSunCol, uZen, uHor, uHaze, uCloud; uniform float uRTime;
float rGround(vec2 xz){ vec2 f = (xz - uRH.xy) / uRH.z + 0.5; return texture2D(tRH, f / vec2(textureSize(tRH, 0))).r; }
// analytic copy of the sky dome (sky.js) for mirror-like reflections: gradient, horizon haze, cloud hint, sun glint;
// below the horizon a dark street / opposite-facade band
vec3 rSky(vec3 d){
  float h = d.y;
  vec3 c = mix(uHor, uZen, pow(smoothstep(0.0, 1.0, clamp(h, 0.0, 1.0)), 0.62));
  c = mix(c, uHaze, exp(-max(h, 0.0) * 14.0) * 0.85);
  if (h > 0.0) { float cl = texture2D(tRN, d.xz / (h + 0.12) * 0.045 + vec2(uRTime * 0.0012, 0.0)).g; c = mix(c, uCloud, smoothstep(0.55, 0.8, cl) * 0.35 * smoothstep(0.02, 0.2, h)); }
  float az = texture2D(tRN, vec2(atan(d.z, d.x) * 0.35, 0.37)).b;                 // reflected neighbour roofline
  float bld = smoothstep(0.02, -0.02, h - 0.06 - 0.22 * az);
  c = mix(c, uHaze * vec3(0.22, 0.2, 0.19), bld * 0.85);
  c += uSunCol * pow(max(dot(d, uSunDir), 0.0), 400.0) * 3.0;
  return c;
}
`;
// world position / normal varyings (handles instancing)
export const REAL_VERT = `{ vec4 rw = vec4(transformed, 1.0); vec3 rn = objectNormal;
#ifdef USE_INSTANCING
  rw = instanceMatrix * rw; rn = mat3(instanceMatrix) * rn;
#endif
  vRw = (modelMatrix * rw).xyz; vRn = mat3(modelMatrix) * rn; }`;
export function realVertex(sh) {
  Object.assign(sh.uniforms, RU);
  sh.vertexShader = 'varying vec3 vRw; varying vec3 vRn;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + REAL_VERT);
  sh.fragmentShader = REAL_PARS + 'varying vec3 vRw; varying vec3 vRn;\n' + sh.fragmentShader;
}
// Surface weathering for walls / roofs / trims: world-space macro tone + hue drift (breaks texture tiling), rain-wash
// streaks, rising damp / splash zone above the ground, lichen on tile roofs, per-pixel roughness.
// kind: 0 plaster/concrete/wood, 1 brick, 2 dressed stone (polished granite plinths), 3 tile roof, 4 metal roof, 5 flat roof, 6 trim
const WEATHER_FRAG = `
#if RW_KIND == 0
float rK = uReal.x * 0.6;   // painted stucco / plaster is kept cleaner
#else
float rK = uReal.x;
#endif
vec4 rA = vec4(0.5), rB = vec4(0.5); float rStreak = 0.0, rDamp = 0.0;
vec3 rN = normalize(vRn); float rVert = 1.0 - smoothstep(0.35, 0.6, abs(rN.y));
vec2 rP = rVert > 0.5 ? vec2(dot(vRw.xz, normalize(vec2(-rN.z, rN.x) + 1e-5)), vRw.y) : vRw.xz;
float rDist = length(vViewPosition);
if (rK > 0.0 && rDist > 110.0) {   // far: macro tone only (one fetch)
  rA = texture2D(tRN, rP * 0.022);
  diffuseColor.rgb *= (1.0 + ((rA.r - 0.5) * 0.34 + (rA.g - 0.5) * 0.2) * rK) * mix(vec3(1.0), vec3(1.06, 1.0, 0.92), (rA.b - 0.5) * 0.9 * rK);
} else if (rK > 0.0) {
rA = texture2D(tRN, rP * 0.022); rB = texture2D(tRN, rP * 0.11 + 0.37);
float rMac = (rA.r - 0.5) * 0.34 + (rA.g - 0.5) * 0.2 + (rB.g - 0.5) * 0.1;
vec3 rC = diffuseColor.rgb * (1.0 + rMac * rK);
rC *= mix(vec3(1.0), vec3(1.06, 1.0, 0.92), (rA.b - 0.5) * 0.9 * rK);
float rSt = texture2D(tRN, vec2(rP.x * 0.09, rP.y * 0.007 + rA.r * 0.08)).a;
rStreak = smoothstep(0.52, 0.86, rSt) * rVert;
rC *= 1.0 - 0.16 * rStreak * rK;
if (rVert > 0.01) { float rG = vRw.y - rGround(vRw.xz); rDamp = (1.0 - smoothstep(0.05, 0.9 + rB.r * 0.9, rG)) * rVert; }
rC = mix(rC, rC * vec3(0.62, 0.6, 0.56), rDamp * 0.6 * rK);
#if RW_KIND == 3
  float rLich = smoothstep(0.6, 0.82, rA.g * 0.55 + rB.a * 0.45) * (1.0 - rVert);
  rC = mix(rC, vec3(dot(rC, vec3(0.33))) * vec3(0.95, 1.0, 0.72), rLich * 0.55 * rK);
#endif
diffuseColor.rgb = rC;
}
`;
const WEATHER_ROUGH = `
#if RW_KIND == 1
  roughnessFactor = mix(roughnessFactor, mix(0.98, 0.8, smoothstep(0.3, 0.62, texture2D(bumpMap, vBumpMapUv).r)), rK);
#elif RW_KIND == 2
  roughnessFactor = mix(roughnessFactor, 0.42 + 0.3 * rB.b + 0.2 * rStreak, rK);
#elif RW_KIND == 4
  roughnessFactor = mix(roughnessFactor, 0.32 + 0.4 * rA.g + 0.2 * rB.b, rK);
#elif RW_KIND == 6
  roughnessFactor = mix(roughnessFactor, roughnessFactor * (0.85 + 0.3 * rB.b), rK);
#endif
roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.8, rDamp * rK);
`;
export function weatherMaterial(m, kind, key = '') {
  const prev = m.onBeforeCompile;
  m.defines = { ...(m.defines || {}), RW_KIND: kind };
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    realVertex(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + WEATHER_FRAG)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + WEATHER_ROUGH);
  };
  const pk = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => pk() + '|rw' + kind + key;
  return m;
}
// Back-lit translucency (fake subsurface scattering): when the camera looks towards the sun through a thin surface
// (leaves, grass blades, flag cloth) the surface glows with its own colour tinted by the sun.
export function translucentMaterial(m, strength = 0.35, key = '') {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, RU);
    if (!sh.fragmentShader.includes('uniform sampler2D tRN')) sh.fragmentShader = REAL_PARS + sh.fragmentShader;
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 sL = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz); vec3 vD = normalize(-vViewPosition);
        float sb = pow(max(dot(vD, sL), 0.0), 3.0) * 0.8 + pow(max(dot(vD, sL), 0.0), 12.0) * 1.2;
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.05, 1.0, 0.6) * uSunCol * sb * ${strength.toFixed(3)} * uReal.z; }`);
  };
  const pk = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => pk() + '|sss' + strength + key;
  return m;
}

// soft value noise used to give surfaces a hand-painted, slightly mottled look
function mottle(ctx, W, H, rand, amt, scale = 8) {
  const n = scale, cells = []; for (let i = 0; i < (n + 1) * (n + 1); i++) cells.push(rand());
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = x / W * n, fy = y / H * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const g = (i, j) => cells[((j % n) * (n + 1)) + (i % n)];
    const s = (u) => u * u * (3 - 2 * u);
    const v = (g(ix, iy) * (1 - s(tx)) + g(ix + 1, iy) * s(tx)) * (1 - s(ty)) + (g(ix, iy + 1) * (1 - s(tx)) + g(ix + 1, iy + 1) * s(tx)) * s(ty);
    const k = (v - 0.5) * amt + (rand() - 0.5) * amt * 0.35, o = (y * W + x) * 4;
    d[o] = clamp(d[o] * (1 + k)); d[o + 1] = clamp(d[o + 1] * (1 + k)); d[o + 2] = clamp(d[o + 2] * (1 + k));
  }
  ctx.putImageData(img, 0, 0);
}

// ---------------- wall surfaces ----------------
// Brick: coloured (mortar must stay light). palettes: kth = deep brown-red (1917 campus), red = hospital/church red,
// yellow = 1940s Stockholm yellow brick.
const BRICKS = {
  kth: { base: [104, 44, 32], vary: 0.24, mortar: [168, 158, 144], dark: 0.16, purple: 0.08 },
  red: { base: [158, 70, 48], vary: 0.18, mortar: [205, 196, 182], dark: 0.06 },
  yellow: { base: [206, 168, 104], vary: 0.12, mortar: [222, 214, 196], dark: 0.04 },
  brown: { base: [112, 64, 46], vary: 0.18, mortar: [170, 160, 146], dark: 0.10 },
};
function brickTex(kind) {
  const P = BRICKS[kind], S = 512, c = canvas(S), a = c.getContext('2d'), rand = rng(kind.length * 1013 + 7);
  const bm = canvas(S), b = bm.getContext('2d');
  a.fillStyle = hex(...P.mortar); a.fillRect(0, 0, S, S); b.fillStyle = '#3a3a3a'; b.fillRect(0, 0, S, S);
  const rows = 27, per = 8, bh = S / rows, bw = S / per, mo = 2.2;
  for (let j = 0; j < rows; j++) for (let i = -1; i <= per; i++) {
    const x = i * bw + (j % 2 ? bw / 2 : 0), y = j * bh;
    let k = 1 + (rand() - 0.5) * 2 * P.vary; if (rand() < P.dark) k *= 0.62;
    let col = P.base.map((v, q) => v * k * (q === 0 ? 1 : 1 + (rand() - 0.5) * 0.08));
    if (P.purple && rand() < P.purple) col = [col[0] * 0.8, col[1] * 0.78, col[2] * 1.05];   // over-fired purple-brown headers
    else if (rand() < 0.06) col = [col[0] * 1.12, col[1] * 1.15, col[2] * 1.05];             // pale under-fired
    a.fillStyle = hex(...col); a.fillRect(x + mo / 2, y + mo / 2, bw - mo, bh - mo);
    a.fillStyle = 'rgba(255,240,220,0.10)'; a.fillRect(x + mo / 2, y + mo / 2, bw - mo, 1.6);   // lit top arris
    a.fillStyle = 'rgba(0,0,0,0.12)'; a.fillRect(x + mo / 2, y + bh - mo / 2 - 1.6, bw - mo, 1.6); // shadowed bottom
    const g = 150 + rand() * 60; b.fillStyle = `rgb(${g},${g},${g})`; b.fillRect(x + mo / 2, y + mo / 2, bw - mo, bh - mo);
  }
  mottle(a, S, S, rand, 0.10, 6);
  const t = mkTex(c, true, [2, 2]), bt = mkTex(bm, false, [2, 2]);
  return { map: t, bump: bt };
}

// Greyscale surfaces, tinted per building by vertex colour.
function greyTex(kind) {
  const S = 512, c = canvas(S), a = c.getContext('2d'), rand = rng(kind.length * 337 + 11);
  const bm = canvas(S), b = bm.getContext('2d');
  a.fillStyle = '#f2f2f2'; a.fillRect(0, 0, S, S); b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
  let rep = [4, 4];
  if (kind === 'plaster') {
    mottle(a, S, S, rand, 0.035, 5); mottle(a, S, S, rand, 0.03, 16);
    for (let i = 0; i < 2500; i++) { a.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '60,50,40'},${rand() * 0.05})`; a.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2); }
    rep = [5, 5];
  } else if (kind === 'rustic') { // banded rustication: 8 courses of 0.45 m in 3.6 m, deep V grooves
    rep = [3.6, 3.6]; const ch = S / 8;
    mottle(a, S, S, rand, 0.06, 5);
    for (let j = 0; j < 8; j++) {
      const y = j * ch;
      a.fillStyle = 'rgba(40,30,20,0.42)'; a.fillRect(0, y, S, 4); a.fillStyle = 'rgba(255,255,255,0.25)'; a.fillRect(0, y + 4, S, 2.5);
      a.fillStyle = 'rgba(40,30,20,0.12)'; a.fillRect(0, y + ch - 8, S, 8);
      b.fillStyle = '#202020'; b.fillRect(0, y, S, 6);
    }
  } else if (kind === 'ashlar') { // dressed stone blocks 0.45 x 0.9, staggered
    rep = [3.6, 3.6]; const ch = S / 8, cw = S / 4;
    for (let j = 0; j < 8; j++) for (let i = -1; i <= 4; i++) {
      const x = i * cw + (j % 2 ? cw / 2 : 0), y = j * ch, k = 0.93 + rand() * 0.12;
      a.fillStyle = hex(242 * k, 240 * k, 236 * k); a.fillRect(x + 1.5, y + 1.5, cw - 3, ch - 3);
      a.fillStyle = 'rgba(255,255,255,0.18)'; a.fillRect(x + 1.5, y + 1.5, cw - 3, 2);
      a.fillStyle = 'rgba(0,0,0,0.10)'; a.fillRect(x + 1.5, y + ch - 4, cw - 3, 2.5);
      b.fillStyle = '#b0b0b0'; b.fillRect(x + 1.5, y + 1.5, cw - 3, ch - 3);
    }
    mottle(a, S, S, rand, 0.08, 7);
  } else if (kind === 'stone') { // dressed sandstone ashlar: 0.6 m courses of random-length blocks, tonal variety, drafted margins
    rep = [4.8, 4.8]; const rows = 8, ch = S / rows, pxm = S / 4.8;
    a.fillStyle = '#c9c6c0'; a.fillRect(0, 0, S, S); b.fillStyle = '#303030'; b.fillRect(0, 0, S, S);
    for (let j = 0; j < rows; j++) {
      let x = -rand() * pxm; const y = j * ch;
      while (x < S) {
        const bw = pxm * (0.8 + rand() * 0.9), k = 0.84 + rand() * 0.22, warm = (rand() - 0.5) * 0.08;
        const draw = (ox) => {
          a.fillStyle = hex(244 * k * (1 + warm), 240 * k, 232 * k * (1 - warm)); a.fillRect(x + ox + 1.5, y + 1.5, bw - 3, ch - 3);
          a.fillStyle = 'rgba(255,255,255,0.16)'; a.fillRect(x + ox + 1.5, y + 1.5, bw - 3, 3); a.fillRect(x + ox + 1.5, y + 1.5, 3, ch - 3);
          a.fillStyle = 'rgba(0,0,0,0.13)'; a.fillRect(x + ox + 1.5, y + ch - 5, bw - 3, 3.5); a.fillRect(x + ox + bw - 5, y + 1.5, 3.5, ch - 3);
          for (let q = 0; q < 14; q++) { a.fillStyle = `rgba(${rand() < 0.5 ? '255,250,240' : '70,50,30'},${rand() * 0.07})`; a.fillRect(x + ox + 4 + rand() * (bw - 10), y + 4 + rand() * (ch - 10), 2 + rand() * 9, 1 + rand() * 3); }
          const g = 170 + rand() * 50; b.fillStyle = `rgb(${g},${g},${g})`; b.fillRect(x + ox + 2, y + 2, bw - 4, ch - 4);
          b.fillStyle = '#d8d8d8'; b.fillRect(x + ox + 7, y + 7, bw - 14, ch - 14);
        };
        draw(0); if (x + bw > S) draw(-S);
        x += bw;
      }
    }
    mottle(a, S, S, rand, 0.07, 6);
  } else if (kind === 'concrete') { // board-formed, vertical boards 0.12 m, tie holes
    rep = [3, 3]; const bw = S / 25;
    for (let i = 0; i < 25; i++) { const k = 0.9 + rand() * 0.12; a.fillStyle = hex(232 * k, 232 * k, 228 * k); a.fillRect(i * bw, 0, bw, S); a.fillStyle = 'rgba(0,0,0,0.08)'; a.fillRect(i * bw, 0, 1.2, S); }
    for (let y = 0; y < S; y += 2) { a.fillStyle = `rgba(0,0,0,${rand() * 0.03})`; a.fillRect(0, y, S, 2); }
    for (let x = S / 6; x < S; x += S / 3) for (let y = S / 6; y < S; y += S / 3) { a.fillStyle = 'rgba(40,40,40,0.35)'; a.beginPath(); a.arc(x, y, 3.5, 0, 7); a.fill(); }
    mottle(a, S, S, rand, 0.12, 6);
  } else if (kind === 'metal') { // weathering steel / copper panels 0.6 m wide with seams and streaks
    rep = [3.6, 3.6]; const pw = S / 6;
    mottle(a, S, S, rand, 0.22, 9);
    for (let i = 0; i < 1800; i++) { a.fillStyle = `rgba(${rand() < 0.5 ? '255,235,215' : '40,25,15'},${rand() * 0.07})`; a.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 8 + rand() * 50); }
    for (let i = 0; i <= 6; i++) { a.fillStyle = 'rgba(20,10,5,0.45)'; a.fillRect(i * pw - 1.5, 0, 3, S); b.fillStyle = '#202020'; b.fillRect(i * pw - 2, 0, 4, S); }
    for (let j = 0; j <= 3; j++) { a.fillStyle = 'rgba(20,10,5,0.35)'; a.fillRect(0, j * S / 3 - 1, S, 2); }
  } else if (kind === 'wood') { // vertical cladding boards
    rep = [2.4, 2.4]; const bw = S / 16;
    for (let i = 0; i < 16; i++) { const k = 0.85 + rand() * 0.2; a.fillStyle = hex(240 * k, 240 * k, 240 * k); a.fillRect(i * bw, 0, bw, S); a.fillStyle = 'rgba(0,0,0,0.3)'; a.fillRect(i * bw, 0, 2, S); }
    mottle(a, S, S, rand, 0.1, 10);
  } else if (kind === 'smooth') {
    mottle(a, S, S, rand, 0.04, 4);
  }
  return { map: mkTex(c, true, rep), bump: mkTex(bm, false, rep) };
}

const WALLDEF = {
  brick_kth: () => brickTex('kth'), brick_red: () => brickTex('red'), brick_yellow: () => brickTex('yellow'), brick_brown: () => brickTex('brown'),
  plaster: () => greyTex('plaster'), rustic: () => greyTex('rustic'), ashlar: () => greyTex('ashlar'), concrete: () => greyTex('concrete'),
  metal: () => greyTex('metal'), wood: () => greyTex('wood'), smooth: () => greyTex('smooth'), stone: () => greyTex('stone'),
};
export function wallMat(kind) {
  const key = 'wall|' + kind; if (cache.has(key)) return cache.get(key);
  const T = WALLDEF[kind]();
  const m = new THREE.MeshStandardMaterial({ map: T.map, bumpMap: T.bump, bumpScale: kind.startsWith('brick') ? 1.2 : 0.8, roughness: kind === 'metal' ? 0.6 : 0.92, metalness: 0, vertexColors: true });
  weatherMaterial(m, kind.startsWith('brick') ? 1 : /ashlar|rustic|stone/.test(kind) ? 2 : 0);
  cache.set(key, m); return m;
}

// trims: flat colour stone/paint. merged geometry uses vertex colours, instanced boxes use instanceColor.
export function trimMat(instanced) {
  const key = 'trim|' + instanced; if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, vertexColors: !instanced });
  weatherMaterial(m, 6, instanced ? 'i' : 'm');
  cache.set(key, m); return m;
}
export function metalMat() {
  const key = 'metal'; if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.3 });
  cache.set(key, m); return m;
}

// ---------------- roofs ----------------
function roofTex(kind) {
  const S = 512, c = canvas(S), a = c.getContext('2d'), rand = rng(kind.length * 71 + 3);
  const bm = canvas(S), b = bm.getContext('2d'); let rep = [4, 4];
  a.fillStyle = '#e8e8e8'; a.fillRect(0, 0, S, S); b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
  if (kind === 'tile') { // clay pantiles: rows of 0.33 m, tiles 0.25 m
    rep = [3, 3]; const rows = 9, per = 12, rh = S / rows, tw = S / per;
    for (let j = 0; j < rows; j++) for (let i = 0; i < per; i++) {
      const x = i * tw, y = j * rh, k = 0.85 + rand() * 0.25;
      const g = a.createLinearGradient(x, 0, x + tw, 0); g.addColorStop(0, hex(150 * k, 150 * k, 150 * k)); g.addColorStop(0.5, hex(255 * k, 255 * k, 255 * k)); g.addColorStop(1, hex(170 * k, 170 * k, 170 * k));
      a.fillStyle = g; a.fillRect(x, y, tw, rh);
      a.fillStyle = 'rgba(0,0,0,0.38)'; a.fillRect(x, y + rh - 4, tw, 4);
      const gb = b.createLinearGradient(x, 0, x + tw, 0); gb.addColorStop(0, '#404040'); gb.addColorStop(0.5, '#e0e0e0'); gb.addColorStop(1, '#505050'); b.fillStyle = gb; b.fillRect(x, y, tw, rh - 4);
    }
    mottle(a, S, S, rand, 0.12, 6);
  } else if (kind === 'seam') { // standing-seam sheet metal, seams every 0.55 m
    rep = [4.4, 4.4]; const n = 8, sw = S / n;
    mottle(a, S, S, rand, 0.10, 5);
    for (let i = 0; i < n; i++) { a.fillStyle = 'rgba(0,0,0,0.30)'; a.fillRect(i * sw, 0, 3, S); a.fillStyle = 'rgba(255,255,255,0.35)'; a.fillRect(i * sw + 3, 0, 2, S); b.fillStyle = '#f0f0f0'; b.fillRect(i * sw, 0, 4, S); }
  } else if (kind === 'flat') {
    rep = [6, 6];
    for (let i = 0; i < 16000; i++) { const g = 160 + rand() * 90; a.fillStyle = hex(g, g, g); a.fillRect(rand() * S, rand() * S, 2 + rand() * 2, 2 + rand() * 2); }
    mottle(a, S, S, rand, 0.15, 5);
  }
  return { map: mkTex(c, true, rep), bump: mkTex(bm, false, rep) };
}
export function roofMat(kind) {
  const key = 'roof|' + kind; if (cache.has(key)) return cache.get(key);
  const T = roofTex(kind);
  const m = new THREE.MeshStandardMaterial({ map: T.map, bumpMap: T.bump, bumpScale: 1.0, roughness: kind === 'seam' ? 0.55 : 0.9, metalness: kind === 'seam' ? 0.25 : 0, vertexColors: true, side: THREE.DoubleSide });
  weatherMaterial(m, kind === 'tile' ? 3 : kind === 'seam' ? 4 : 5);
  cache.set(key, m); return m;
}

// ---------------- glazing ----------------
// One material draws every window, door and shopfront procedurally from per-vertex data:
//   wuv  : 0..1 across the opening
//   aWin : (width m, height m, mullion columns, pane rows)
//   aWin2: (lit at night 0/1, random seed, arch radius m (0 = square head), kind)  kind 0 window, 1 timber door, 2 shopfront/curtain wall
// vertex colour = frame (or door) colour.
export function glassMat() {
  if (cache.has('glass')) return cache.get('glass');
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.3, metalness: 0, emissive: 0xffc27a, emissiveIntensity: 0, envMapIntensity: 0.45 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 wuv; attribute vec4 aWin; attribute vec4 aWin2; varying vec2 vWuv; varying vec4 vWin; varying vec4 vWin2;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
vWuv = wuv; vWin = aWin; vWin2 = aWin2;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vWuv; varying vec4 vWin; varying vec4 vWin2;
float gFm = 0.0; float gBl = 0.0; float gGlass = 1.0; vec2 gPane = vec2(0.0);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float w = vWin.x, h = vWin.y, r = vWin2.z, kind = vWin2.w, sd = vWin2.y;
  vec2 p = vWuv * vec2(w, h);
  float aa = max(fwidth(p.x), fwidth(p.y)) * 0.8 + 1e-4;
  float de = min(min(p.x, w - p.x), p.y);
  float tp = h - p.y;
  if (r > 0.0 && p.y > h - r) tp = r - length(p - vec2(w * 0.5, h - r));
  de = min(de, tp);
  float fw = kind > 1.5 ? 0.06 : 0.085;
  float frame = 1.0 - smoothstep(fw - aa, fw + aa, de);
  float hr = r > 0.0 ? h - r : h;
  float cw = w / max(vWin.z, 1.0), rh = hr / max(vWin.w, 1.0);
  float mv = vWin.z > 1.0 ? abs(fract(p.x / cw + 0.5) - 0.5) * cw : 9.0;
  float mh = (vWin.w > 1.0 && p.y < hr) ? abs(fract(p.y / rh + 0.5) - 0.5) * rh : 9.0;
  if (r > 0.0) mh = min(mh, abs(p.y - hr) * 0.8);
  float mwid = kind > 1.5 ? 0.03 : 0.024;
  float mul = 1.0 - smoothstep(mwid - aa, mwid + aa, min(mv, mh));
  float fm = max(frame, mul);
  gPane = vec2(vWin.z > 1.0 ? floor(p.x / cw) : 0.0, (vWin.w > 1.0 && p.y < hr) ? floor(p.y / rh) : 9.0);
  // dark room behind the glass: ceiling a little lighter, floor / furniture darker towards the bottom and the reveals
  vec2 pq = vWuv - 0.5;
  float room = (0.55 + 0.45 * smoothstep(0.1, 0.95, vWuv.y)) * (1.0 - 0.45 * smoothstep(0.25, 0.5, abs(pq.x))) * (0.7 + 0.6 * fract(sd * 3.7));
  vec3 sky = mix(vec3(0.018, 0.028, 0.045), vec3(0.10, 0.14, 0.20), smoothstep(0.05, 1.0, vWuv.y) * (0.55 + 0.45 * fract(sd * 3.7)));
  sky = mix(sky, vec3(0.03, 0.028, 0.026) * room, uReal.y);
  float bl = 0.0;
  if (kind < 0.5) {
    float bh = 0.2 + fract(sd * 7.13) * 0.55;
    bl = step(0.8, sd) * step(h * (1.0 - bh), p.y);
    sky = mix(sky, vec3(0.30, 0.30, 0.28) * (0.85 + 0.15 * fract(sd * 11.0)), bl);
    if (sd < 0.08) sky = mix(sky, vec3(0.30, 0.16, 0.12), step(0.25, vWuv.y));   // curtains
  }
  if (kind > 0.5 && kind < 1.5) {           // timber door: raised panels + small top light
    float gl = step(h - 0.55, p.y) * step(0.12, p.x) * step(p.x, w - 0.12) * step(p.y, h - 0.12);
    vec2 q = vec2(fract(p.x / (w * 0.5)), fract(p.y / ((h - 0.6) / 3.0)));
    float pe = min(min(q.x, 1.0 - q.x) * w * 0.5, min(q.y, 1.0 - q.y) * (h - 0.6) / 3.0);
    float panel = smoothstep(0.08, 0.1, pe) * (1.0 - smoothstep(0.12, 0.14, pe));
    vec3 wood = diffuseColor.rgb * (1.0 - 0.35 * panel) * (0.9 + 0.1 * vWuv.y);
    diffuseColor.rgb = mix(wood, sky, gl);
    fm = 1.0 - gl; gGlass = gl;
  } else {
    diffuseColor.rgb = mix(sky, diffuseColor.rgb, fm);
  }
  gFm = fm; gBl = bl;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.12, 0.75, gFm);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= vWin2.x * (1.0 - gFm) * (1.0 - 0.45 * gBl) * (0.75 + 0.5 * fract(vWin2.y * 5.3));`)
      .replace('#include <opaque_fragment>', `
{ // mirror-like sky reflection with Fresnel; every pane tilts a hair differently (real glazing is never coplanar)
  vec3 gN = normalize(vRn);
  float ph = fract(sin(dot(gPane + vWin2.y * 17.0, vec2(12.9898, 78.233))) * 43758.5453), ph2 = fract(ph * 13.71);
  vec3 gT = normalize(vec3(-gN.z, 0.0, gN.x) + 1e-5);
  gN = normalize(gN + gT * (ph - 0.5) * 0.12 + vec3(0.0, (ph2 - 0.5) * 0.09, 0.0));
  vec3 gV = normalize(vRw - cameraPosition), gR = reflect(gV, gN);
  float gF = 0.04 + 0.96 * pow(1.0 - clamp(dot(-gV, gN), 0.0, 1.0), 5.0);
  float gw = clamp(gF * 2.0 + 0.2, 0.0, 1.0) * gGlass * (1.0 - gFm) * (1.0 - 0.6 * gBl) * uReal.y;
  if (gw > 0.002) {
  vec3 gS = rSky(gR); gS = mix(vec3(dot(gS, vec3(0.3, 0.55, 0.15))), gS, 0.8) * vec3(0.9, 0.97, 0.95);
  outgoingLight = mix(outgoingLight, gS, gw); }
}
#include <opaque_fragment>`);
    realVertex(sh);
  };
  m.customProgramCacheKey = () => 'kth-glass-v2';
  windowMaterials.push(m); cache.set('glass', m); return m;
}

import * as THREE from 'three';
import { proj, hash, rng, pointInPoly } from './config.js';
import { RU, REAL_PARS, translucentMaterial, weatherMaterial } from './textures.js';

let meta, grid;
export const AREA = { x0: -700, x1: 600, z0: -360, z1: 520 };

export async function loadTerrain() {
  meta = await (await fetch('/terrain.json')).json();
  grid = new Float32Array(await (await fetch('/terrain.bin')).arrayBuffer());
  regrade();
  // ground height as a linear-filtered half-float texture for shaders (wall splash zone, wet kerbs ...)
  const hf = new Uint16Array(grid.length); for (let i = 0; i < grid.length; i++) hf[i] = THREE.DataUtils.toHalfFloat(grid[i]);
  const ht = new THREE.DataTexture(hf, meta.nx, meta.nz, THREE.RedFormat, THREE.HalfFloatType); ht.minFilter = ht.magFilter = THREE.LinearFilter; ht.needsUpdate = true;
  RU.tRH.value = ht; RU.uRH.value.set(meta.x0, meta.z0, meta.step, 0);
}
// The DEM is too coarse to show the hill where Teknikringen drops to Brinellvägen (visitor report, checked on Street View).
// Lower the junction by SLOPE_DROP metres, easing out uphill and to the sides. The depth is an estimate.
const SLOPE_DROP = 3.5;
function regrade() {
  const ease = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < meta.nz; j++) for (let i = 0; i < meta.nx; i++) {
    const x = meta.x0 + i * meta.step, z = meta.z0 + j * meta.step;
    const k = ease(0, 70, x) * (1 - ease(100, 200, x)) * ease(-340, -280, z) * (1 - ease(-215, -150, z));
    grid[j * meta.nx + i] -= SLOPE_DROP * k;
  }
}
export const terrainMeta = () => meta;
export const terrainGrid = () => grid;

export function heightAt(x, z) {
  if (!grid) return 0;
  const fx = (x - meta.x0) / meta.step, fz = (z - meta.z0) / meta.step;
  const ix = Math.max(0, Math.min(meta.nx - 2, Math.floor(fx))), iz = Math.max(0, Math.min(meta.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const g = (a, b) => grid[(iz + b) * meta.nx + ix + a];
  return (g(0, 0) * (1 - tx) + g(1, 0) * tx) * (1 - tz) + (g(0, 1) * (1 - tx) + g(1, 1) * tx) * tz;
}

// tiny fractal value noise canvas used as a tiling detail map
export function noiseCanvas(size, seed, octaves = 4) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d'), img = ctx.createImageData(size, size), r = rng(seed);
  const lat = []; for (let o = 0; o < octaves; o++) { const n = 8 << o; const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); lat.push([n, a]); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, amp = 0.5, tot = 0;
    for (const [n, a] of lat) {
      const fx = x / size * n, fy = y / size * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const s = (u) => u * u * (3 - 2 * u), g = (i, j) => a[((j % n) * n) + (i % n)];
      const top = g(ix, iy) * (1 - s(tx)) + g(ix + 1, iy) * s(tx), bot = g(ix, iy + 1) * (1 - s(tx)) + g(ix + 1, iy + 1) * s(tx);
      v += (top * (1 - s(ty)) + bot * s(ty)) * amp; tot += amp; amp *= 0.5;
    }
    v = v / tot; const k = (y * size + x) * 4, b = Math.max(0, Math.min(255, v * 255));
    img.data[k] = img.data[k + 1] = img.data[k + 2] = b; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); return c;
}

export const HW = { motorway: 11, trunk: 11, primary: 10, secondary: 9, tertiary: 8, residential: 6.5, unclassified: 6.5, living_street: 5, service: 4, pedestrian: 5, footway: 2.2, path: 1.6, steps: 2, cycleway: 2.2, track: 3, busway: 7, secondary_link: 7, primary_link: 7, tertiary_link: 6.5 };
export const isPathType = (h) => /footway|path|steps|pedestrian|cycleway|track|platform|elevator|corridor/.test(h);
const LOOSE = /gravel|fine_gravel|compacted|dirt|ground|sand|earth|pebblestone|grass_paver|woodchips|unpaved|mud/;
const SETT = /sett|cobblestone|unhewn_cobblestone|stone/;

// ============================================================================================================
// Ground: three painted layers draped over the DEM mesh, combined by a procedural shader.
//   mask  (4 px/m)  R = lawn / green, G = asphalt, B = loose (gravel, sand, mulch); black = paved.
//                   The shader thresholds the bilinear mask (SDF-like) so class edges stay crisp at 25 cm texels.
//   color (2 px/m)  albedo tint per area (lawn shades, sand, asphalt tone, plinth contact darkening ...)
//   pat   (2 px/m)  R = setts, G = slabs (paved) / mowing-stripe strength (lawn), B = pattern / stripe angle
// Kerbs, road markings, crossings and the pond surface are real geometry (merged, chunked, distance culled).
// ============================================================================================================
const S = 4, SC = 2;
const G = { canvases: null, tex: null, mat: null, uniforms: null };
export const ground = G;
// landcover class of the city map under a campus point: 0 none, 1 forest/scrub, 2 park/grass (see the underlay below)
export function underClass(x, z) {
  const u = G.underCls; if (!u) return 0;
  const i = Math.floor((x - u.ox) / u.px), j = Math.floor((z - u.oz) / u.px);
  return i < 0 || j < 0 || i >= u.uw || j >= u.ud ? 0 : u.cls[j * u.uw + i];
}

function polyLongestAngle(pts) {
  let best = 0, ang = 0;
  for (let i = 0; i < pts.length - 1; i++) { const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = dx * dx + dz * dz; if (L > best) { best = L; ang = Math.atan2(dz, dx); } }
  return ang;
}
const angByte = (a) => { let t = (a % Math.PI + Math.PI) % Math.PI; return Math.round(t / Math.PI * 255); };

export function buildTerrain(scene, osm, detailTex, world = null) {
  const W = AREA.x1 - AREA.x0, D = AREA.z1 - AREA.z0;
  const mk = (s) => { const c = document.createElement('canvas'); c.width = Math.round(W * s); c.height = Math.round(D * s); const x = c.getContext('2d'); x.setTransform(s, 0, 0, s, -AREA.x0 * s, -AREA.z0 * s); x.lineCap = 'round'; x.lineJoin = 'round'; return [c, x]; };
  const [mC, m] = mk(S), [cC, c] = mk(SC), [pC, p] = mk(SC);
  const all = [m, c, p];
  const path = (ctx, pts, close) => { ctx.beginPath(); pts.forEach(([x, z], i) => i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)); if (close) ctx.closePath(); };
  // draw a shape into the layers; a style is {m, c, p} (CSS colours, any may be null)
  const fill = (pts, st) => { for (const [ctx, k] of [[m, 'm'], [c, 'c'], [p, 'p']]) if (st[k]) { path(ctx, pts, true); ctx.fillStyle = st[k]; ctx.fill(); } };
  const stroke = (pts, w, st) => { for (const [ctx, k] of [[m, 'm'], [c, 'c'], [p, 'p']]) if (st[k]) { path(ctx, pts, false); ctx.strokeStyle = st[k]; ctx.lineWidth = w; ctx.stroke(); } };
  const segStroke = (pts, w, st, patFor) => { // per-segment so paving follows each segment's direction
    for (const [ctx, k] of [[m, 'm'], [c, 'c']]) if (st[k]) { path(ctx, pts, false); ctx.strokeStyle = st[k]; ctx.lineWidth = w; ctx.stroke(); }
    for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; p.beginPath(); p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); p.strokeStyle = patFor(Math.atan2(b[1] - a[1], b[0] - a[0])); p.lineWidth = w; p.stroke(); }
  };
  const rgb = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;
  const jit = (hex, id, amt = 10) => { const R = rng(hash(id)), v = parseInt(hex.slice(1), 16); return rgb((v >> 16 & 255) + (R() - 0.5) * amt, (v >> 8 & 255) + (R() - 0.5) * amt, (v & 255) + (R() - 0.5) * amt * 0.8); };

  // ---- background: warm granite/concrete slab paving of the courtyards and plazas
  m.fillStyle = '#000'; m.fillRect(AREA.x0, AREA.z0, W, D);
  c.fillStyle = '#c8b89c'; c.fillRect(AREA.x0, AREA.z0, W, D);
  p.fillStyle = rgb(0, 230, 0); p.fillRect(AREA.x0, AREA.z0, W, D);
  // ---- landcover underlay from the city-scale map (far.js): the campus extract has no multipolygon relations, so
  // Lill-Jansskogen, Gärdet and other big parks would otherwise come out as paving. OSM ways painted below win.
  G.underCls = null;
  if (G.underlay) {
    const { img, R } = G.underlay, iw = img.width, sx = (AREA.x0 + R) / (2 * R) * iw, sz = (AREA.z0 + R) / (2 * R) * iw, sw = W / (2 * R) * iw, sd = D / (2 * R) * iw;
    const uw = Math.ceil(sw) + 2, ud = Math.ceil(sd) + 2, uc = document.createElement('canvas'); uc.width = uw; uc.height = ud;
    const ux = uc.getContext('2d', { willReadFrequently: true }); ux.imageSmoothingEnabled = false; ux.drawImage(img, Math.floor(sx), Math.floor(sz), uw, ud, 0, 0, uw, ud);
    const src = ux.getImageData(0, 0, uw, ud).data, cls = new Uint8Array(uw * ud);
    const lay = [0, 1, 2].map(() => { const k = document.createElement('canvas'); k.width = uw; k.height = ud; const x = k.getContext('2d'); return [k, x, x.createImageData(uw, ud)]; });
    const near = (i, r, g, b, t) => Math.abs(src[i] - r) < t && Math.abs(src[i + 1] - g) < t && Math.abs(src[i + 2] - b) < t;
    for (let j = 0; j < ud; j++) for (let i = 0; i < uw; i++) {
      const q = (j * uw + i) * 4, k = near(q, 52, 96, 42, 16) ? 1 : near(q, 92, 128, 58, 12) ? 1 : near(q, 104, 158, 62, 16) || near(q, 110, 168, 70, 12) ? 2 : 0;
      cls[j * uw + i] = k; if (!k) continue;
      const n = (hash(i * 7919 + j * 104729) % 1000) / 1000 - 0.5;
      const M = lay[0][2].data, C = lay[1][2].data, P = lay[2][2].data;
      M[q] = 255; M[q + 3] = 255;
      if (k === 1) { C[q] = 78 + n * 14; C[q + 1] = 122 + n * 16; C[q + 2] = 53 + n * 10; } else { C[q] = 98 + n * 12; C[q + 1] = 162 + n * 16; C[q + 2] = 58 + n * 10; }
      C[q + 3] = 255; P[q + 1] = k === 2 ? 120 : 0; P[q + 2] = 40; P[q + 3] = 255;
    }
    const ox = AREA.x0 - (sx - Math.floor(sx)) * (2 * R) / iw, oz = AREA.z0 - (sz - Math.floor(sz)) * (2 * R) / iw, mw = uw * (2 * R) / iw, md = ud * (2 * R) / iw;
    lay.forEach(([k, x, d], li) => { x.putImageData(d, 0, 0); const ctx = all[li]; ctx.save(); ctx.imageSmoothingEnabled = li !== 2; ctx.drawImage(k, ox, oz, mw, md); ctx.restore(); });
    G.underCls = { cls, uw, ud, ox, oz, px: (2 * R) / iw };
  }

  const ways = osm.elements.filter(e => e.geometry && e.tags).map(e => ({ t: e.tags, pts: e.geometry.map(q => proj(q.lat, q.lon)), id: e.id }));
  const extra = (G.extraWays || []);
  const roads = ways.filter(w => w.t.highway && !isPathType(w.t.highway) && HW[w.t.highway] && w.t.area !== 'yes' && w.t.tunnel !== 'yes');
  const paths = ways.filter(w => w.t.highway && isPathType(w.t.highway) && w.t.tunnel !== 'yes');

  // ---- greens: lawns (mown stripes along the long side), parks, pitches, woods
  const greens = [...ways, ...extra].filter(w => w.pts.length > 3 && (w.t.leisure === 'park' || w.t.leisure === 'garden' || w.t.landuse === 'grass' || w.t.landuse === 'urban_green' || w.t.natural === 'grassland' || w.t.natural === 'wood' || w.t.natural === 'scrub' || w.t.leisure === 'pitch' || w.t.leisure === 'dog_park' || w.t.natural === 'shrubbery' || w.t.landuse === 'flowerbed'));
  const order = (w) => (w.t.leisure === 'park' ? 0 : w.t.natural === 'wood' || w.t.natural === 'scrub' ? 1 : w.t.leisure === 'pitch' ? 3 : 2);
  greens.sort((a, b) => order(a) - order(b));
  for (const w of greens) {
    const t = w.t, ang = angByte(polyLongestAngle(w.pts));
    if (t.leisure === 'pitch') {
      const surf = t.surface || '';
      if (/tartan|acrylic|clay/.test(surf)) fill(w.pts, { m: '#000', c: surf === 'clay' ? '#b8684a' : '#a5523f', p: rgb(0, 0, ang) });
      else if (/asphalt|concrete/.test(surf)) fill(w.pts, { m: '#0f0', c: '#6c6f73', p: rgb(0, 0, ang) });
      else if (/sand|gravel|dirt/.test(surf)) fill(w.pts, { m: '#00f', c: '#c9a979', p: rgb(0, 0, ang) });
      else fill(w.pts, { m: '#f00', c: jit(surf === 'artificial_turf' ? '#4f9c3c' : '#5fa23a', w.id, 8), p: rgb(0, 255, ang) });
    } else if (t.natural === 'wood' || t.natural === 'scrub' || t.natural === 'shrubbery') fill(w.pts, { m: '#f00', c: jit('#4e7a35', w.id, 14), p: rgb(0, 0, ang) });
    else if (t.landuse === 'flowerbed') fill(w.pts, { m: '#00f', c: '#5a4030', p: rgb(0, 0, 0) });
    else fill(w.pts, { m: '#f00', c: jit(t.leisure === 'park' ? '#62a23a' : '#66a83c', w.id, 16), p: rgb(0, t.leisure === 'park' ? 150 : 215, ang) });
  }
  const lawnClip = new Path2D(); for (const w of greens) if (!(w.t.leisure === 'pitch')) { w.pts.forEach(([x, z], i) => i ? lawnClip.lineTo(x, z) : lawnClip.moveTo(x, z)); lawnClip.closePath(); }
  G.lawnPolys = greens.filter(w => w.t.leisure !== 'pitch' && w.t.natural !== 'wood' && w.t.natural !== 'scrub').map(w => w.pts);
  G.woodPolys = greens.filter(w => w.t.natural === 'wood' || w.t.natural === 'scrub').map(w => w.pts);

  // ---- planting beds (mulch) under the building-base shrub / flower rows, only where the building meets lawn
  if (world && world.walls) {
    for (const ctx of all) { ctx.save(); ctx.clip(lawnClip); }
    for (const wl of world.walls) {
      const mode = baseMode(wl); if (mode === 4) continue;
      const L = Math.hypot(wl.x1 - wl.x0, wl.z1 - wl.z0); if (L < 4) continue;
      const dx = (wl.x1 - wl.x0) / L, dz = (wl.z1 - wl.z0) / L, wd = mode === 2 ? 1.25 : 2.0, e = 0.4;
      const q = [[wl.x0 + dx * e - wl.nx * 0.3, wl.z0 + dz * e - wl.nz * 0.3], [wl.x1 - dx * e - wl.nx * 0.3, wl.z1 - dz * e - wl.nz * 0.3], [wl.x1 - dx * e + wl.nx * wd, wl.z1 - dz * e + wl.nz * wd], [wl.x0 + dx * e + wl.nx * wd, wl.z0 + dz * e + wl.nz * wd]];
      fill(q, { m: '#00f', c: mode === 2 ? '#5b4a37' : '#4a3628', p: rgb(0, 0, 0) });
      // stone edging line at the lawn side
      stroke([q[2], q[3]], 0.16, { m: '#000', c: '#b9b2a4', p: rgb(0, 0, 0) });
    }
    for (const ctx of all) ctx.restore();
  }

  // ---- water: muddy-sand shore band, then the (dark) pond bed; the water surface is a separate mesh
  const waters = ways.filter(w => w.t.natural === 'water' && w.pts.length > 3);
  for (const w of waters) { stroke(w.pts, 2.2, { m: '#00f', c: '#9c8a66', p: '#000' }); fill(w.pts, { m: '#000', c: '#2c3f3a', p: '#000' }); }

  // ---- implied sidewalks along vehicle roads (granite slabs), drawn under the paths / roads
  for (const w of roads) { if (/service|track/.test(w.t.highway)) continue; const hw = HW[w.t.highway]; segStroke(w.pts, hw + 3.4, { m: '#000', c: '#bdb3a3' }, (a) => rgb(0, 255, angByte(a))); }

  // ---- footpaths, cycleways, plazas
  const pathStyle = (t) => {
    const s = t.surface || (t.highway === 'cycleway' ? 'asphalt' : t.highway === 'steps' ? 'paving_stones' : t.highway === 'path' || t.highway === 'track' ? 'fine_gravel' : 'paving_stones');
    if (LOOSE.test(s)) return { m: '#00f', c: s === 'sand' ? '#d8c08e' : s === 'dirt' || s === 'ground' || s === 'earth' ? '#a8865e' : '#cdb68c', pat: () => '#000' };
    if (/asphalt|paved/.test(s)) return { m: '#0f0', c: t.highway === 'cycleway' ? '#a2958c' : '#a5a29c', pat: () => '#000' };
    if (/concrete/.test(s)) return { m: '#000', c: '#c3beb5', pat: (a) => rgb(0, 90, angByte(a)) };
    if (SETT.test(s)) return { m: '#000', c: '#a49d93', pat: (a) => rgb(255, 0, angByte(a)) };
    if (/wood|metal/.test(s)) return { m: '#000', c: '#8a6d4e', pat: (a) => rgb(0, 0, angByte(a)) };
    return { m: '#000', c: '#cfbf9f', pat: (a) => rgb(0, 255, angByte(a)) };
  };
  for (const w of paths.filter(w => w.t.area === 'yes' || (w.t.highway === 'pedestrian' && w.pts.length > 3 && w.pts[0][0] === w.pts[w.pts.length - 1][0]))) {
    const st = pathStyle(w.t), ang = polyLongestAngle(w.pts); fill(w.pts, { m: st.m, c: st.c, p: st.pat(ang) });
  }
  // loose first (gravel paths sit lowest), then hard paths on top
  const pw = (w) => (HW[w.t.highway] || 2) * (w.t.width ? Math.min(2.5, Math.max(0.6, parseFloat(w.t.width) / (HW[w.t.highway] || 2))) || 1 : 1);
  const linPaths = paths.filter(w => w.t.area !== 'yes' && w.t.highway !== 'platform');
  for (const pass of [0, 1]) for (const w of linPaths) {
    const st = pathStyle(w.t), loose = st.m === '#00f'; if ((pass === 0) !== loose) continue;
    if (loose) stroke(w.pts, pw(w) + 0.5, { c: '#b49c74' });          // trodden, darker margin
    segStroke(w.pts, pw(w), { m: st.m, c: st.c }, st.pat);
  }

  // ---- roads: asphalt (slightly varied per street)
  for (const w of roads) {
    // living streets paved in stone (the shared-space plaza at the spawn, Osquars backe ...): flush granite setts, no asphalt
    if (w.t.highway === 'living_street' && /paving|sett|stone|cobble/.test(w.t.surface || 'paving_stones')) { segStroke(w.pts, HW[w.t.highway], { m: '#000', c: jit('#aaa8a3', w.id, 5) }, (a) => rgb(255, 0, angByte(a))); continue; }
    segStroke(w.pts, HW[w.t.highway], { m: '#0f0', c: jit('#8b8d91', w.id, 7) }, () => '#000');
  }

  // ---- building footprints + contact darkening
  for (const w of ways.filter(w => w.t.building)) {
    fill(w.pts, { m: '#000', c: '#6d6458', p: '#000' });
    path(c, w.pts, true); c.lineWidth = 1.4; c.strokeStyle = 'rgba(60,48,36,.22)'; c.stroke();
  }

  G.canvases = { mC, cC, pC, m, c, p };
  G.fill = fill; G.stroke = stroke;

  const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; return t; };
  const maskT = tex(mC, false), colT = tex(cC, true), patT = tex(pC, false);
  G.tex = { maskT, colT, patT };

  // ---- mesh
  const { nx, nz, step, x0, z0 } = meta;
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), idx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos.set([x0 + i * step, grid[k], z0 + j * step], k * 3);
    uv.set([(i * step) / W, 1 - (j * step) / D], k * 2);
  }
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, cc = a + nx, d = cc + 1; idx.push(a, cc, b, b, cc, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: colT, roughness: 0.95, metalness: 0 });
  const U = { detail: { value: detailTex }, tMask: { value: maskT }, tPat: { value: patT }, uTexel: { value: new THREE.Vector2(1 / mC.width, 1 / mC.height) }, uDbg: { value: 0 } };
  G.uniforms = U;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWp = (modelMatrix * vec4(position, 1.0)).xyz;');
    Object.assign(sh.uniforms, RU);
    sh.fragmentShader = 'uniform sampler2D detail, tMask, tPat; uniform vec2 uTexel; uniform float uDbg; varying vec3 vWp;\n' + REAL_PARS + GROUND_FUNCS + sh.fragmentShader
      .replace('#include <map_fragment>', GROUND_FRAG)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float hx = dFdx(gH) * uReal.x, hy = dFdy(gH) * uReal.x;
        vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
        normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2)); }`)
      .replace('#include <opaque_fragment>', `if (gWet > 0.002) { // puddles mirror the sky (Fresnel weighted)
        vec3 wV = normalize(vWp - cameraPosition); vec3 wR = reflect(wV, vec3(0.0, 1.0, 0.0));
        float wF = 0.03 + 0.97 * pow(1.0 - clamp(-wV.y, 0.0, 1.0), 5.0);
        outgoingLight = mix(outgoingLight, rSky(wR) * 0.5, clamp(wF + 0.03, 0.0, 1.0) * gWet * 0.4); }
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'ground3';
  G.mat = mat;
  const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.name = 'ground'; scene.add(mesh);

  buildRoadDetail(scene, roads, paths, world);
  buildWater(scene, waters);
  return mesh;
}
// shared with props.js: what grows at the base of a wall (0,1 shrubs, 2 hedge, 3 flower bed, 4 bare)
export function baseMode(wl) { const mx = (wl.x0 + wl.x1) / 2; return hash(wl.id + ':' + Math.round(mx)) % 5; }
// after props painted extra things (tree pits ...) into the canvases
// Canvas paths come out aliased on these huge canvases, so the mask / colour layers get a ~1 texel blur before upload:
// the shader thresholds the mask at 0.5, which turns the blur back into a smooth, crisp edge.
function blurred(cv, px) { const o = document.createElement('canvas'); o.width = cv.width; o.height = cv.height; const x = o.getContext('2d'); x.filter = `blur(${px}px)`; x.drawImage(cv, 0, 0); return o; }
export function commitGround() {
  if (!G.tex) return; const { mC, cC } = G.canvases;
  G.tex.maskT.image = blurred(mC, 1.1); G.tex.colT.image = blurred(cC, 0.8);
  for (const t of Object.values(G.tex)) t.needsUpdate = true;
}

const GROUND_FUNCS = `
float gHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float gAA(float v, float w){ return smoothstep(0.5 - w, 0.5 + w, v); }
vec2 gRot(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }
`;
const GROUND_FRAG = `
  vec2 wxz = vWp.xz;
  vec4 tint = texture2D(map, vMapUv);
  vec3 msk = texture2D(tMask, vMapUv).rgb;
  vec3 mskB = texture2D(tMask, vMapUv, 3.0).rgb;           // blurred (~2 m): edge proximity
  vec4 pat = texture2D(tPat, vMapUv);
  pat.b = texelFetch(tPat, ivec2(vMapUv * vec2(textureSize(tPat, 0))), 0).b;
  float dn = texture2D(detail, wxz * 0.021).r;              // ~48 m blotches
  float dm = texture2D(detail, wxz * 0.11 + 0.37).r;        // ~9 m
  float df = texture2D(detail, wxz * 1.7).r;                // ~0.6 m grain
  float dff = texture2D(detail, wxz * 6.3 + 0.5).r;         // ~0.15 m grain
  float pxw = length(fwidth(wxz));                          // metres per pixel
  float hiF = 1.0 - smoothstep(0.03, 0.12, pxw);           // fine detail fades with distance
  // crisp class masks from the bilinear 25 cm mask (edge width ~ one screen pixel)
  vec3 fw = fwidth(msk) * 0.7 + 0.015;
  float isG = gAA(msk.r, fw.r), isA = gAA(msk.g, fw.g), isL = gAA(msk.b, fw.b);
  vec3 base = tint.rgb;
  // colour bleed fix: the colour canvas is softer than the mask, so near a class edge fetch the colour ~0.8 m further
  // inside this pixel's own class (along the gradient of its mask channel)
  {
    vec3 cw = isG > 0.5 ? vec3(1.0, 0.0, 0.0) : isA > 0.5 ? vec3(0.0, 1.0, 0.0) : isL > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(-1.0);
    float c0 = isG + isA + isL > 0.5 ? 0.0 : 1.0;
    vec2 e = vec2(0.5 / ${(AREA.x1 - AREA.x0).toFixed(1)}, 0.5 / ${(AREA.z1 - AREA.z0).toFixed(1)});
    float own = c0 + dot(textureLod(tMask, vMapUv, 1.0).rgb, cw);
    if (own < 0.97) {
      vec2 gr = vec2(dot(textureLod(tMask, vMapUv + vec2(e.x, 0.0), 1.0).rgb - textureLod(tMask, vMapUv - vec2(e.x, 0.0), 1.0).rgb, cw),
                     dot(textureLod(tMask, vMapUv + vec2(0.0, e.y), 1.0).rgb - textureLod(tMask, vMapUv - vec2(0.0, e.y), 1.0).rgb, cw));
      if (dot(gr, gr) > 1e-6) base = textureGrad(map, vMapUv + normalize(gr) * e * 1.8 * (1.0 - smoothstep(0.7, 0.97, own)), dFdx(vMapUv), dFdy(vMapUv)).rgb;
    }
  }

  // ---------- paved: slabs / setts aligned to the painted direction
  float ang = pat.b * 3.14159265;
  vec2 q = gRot(wxz, ang);
  float slabW = isA > 0.5 ? 1.0 : 0.0;
  vec2 sp = q / vec2(0.62, 0.31); sp.x += floor(sp.y) * 0.5;
  vec2 fp = fract(sp); vec2 sw = fwidth(sp);
  float seamS = 1.0 - smoothstep(0.0, 1.0, min(min(fp.x, 1.0 - fp.x) / max(sw.x * 1.2, 0.035), min(fp.y, 1.0 - fp.y) / max(sw.y * 1.2, 0.07)));
  float toneS = 0.9 + 0.2 * gHash(floor(sp));
  vec2 cp = q / 0.16; cp.x += floor(cp.y) * 0.37; vec2 fc = fract(cp); vec2 cw = fwidth(cp);
  float seamC = 1.0 - smoothstep(0.0, 1.0, min(min(fc.x, 1.0 - fc.x) / max(cw.x * 1.2, 0.09), min(fc.y, 1.0 - fc.y) / max(cw.y * 1.2, 0.09)));
  float toneC = 0.82 + 0.3 * gHash(floor(cp) + 3.1);
  float fadeS = 1.0 - smoothstep(0.08, 0.3, max(sw.x * 0.62, sw.y * 0.31));
  float fadeC = 1.0 - smoothstep(0.05, 0.18, max(cw.x, cw.y) * 0.16);
  float wSlab = smoothstep(0.35, 0.65, pat.g), wSett = smoothstep(0.35, 0.65, pat.r);
  vec3 paved = base * (0.92 + 0.12 * dm) * (0.95 + 0.1 * df);
  paved *= mix(1.0, mix(1.0, toneS, fadeS) * (1.0 - 0.42 * seamS * fadeS), wSlab);
  paved *= mix(1.0, mix(1.0, toneC, fadeC) * (1.0 - 0.5 * seamC * fadeC), wSett);
  paved *= 1.0 - 0.06 * smoothstep(0.55, 0.8, dff) * hiF;
  float gRough = 0.86;

  // ---------- asphalt: aggregate grain, faint patches and wear
  float agg = gHash(floor(wxz * 22.0));
  vec3 asph = base * (0.9 + 0.16 * dm + 0.06 * (dn - 0.5)) * (1.0 + (0.1 * (agg - 0.5) + 0.06 * (df - 0.5)) * hiF);
  asph *= 1.0 - 0.05 * smoothstep(0.62, 0.7, texture2D(detail, wxz * 0.05 + 0.2).r);   // repair patches

  // ---------- loose: gravel / sand / mulch speckle
  float pebble = gHash(floor(wxz * 14.0) + 7.0);
  vec3 loose = base * (0.9 + 0.14 * dm) * (1.0 + (0.16 * (pebble - 0.5) + 0.1 * (dff - 0.5)) * hiF);

  // ---------- lawn: mowing stripes, dry / lush blotches, flower specks, worn edges
  float sAng = pat.b * 3.14159265; vec2 sd = vec2(cos(sAng), sin(sAng));
  float stripe = sin(dot(wxz, vec2(-sd.y, sd.x)) * 3.14159265 / 2.4);
  stripe = smoothstep(-0.25, 0.25, stripe) * 2.0 - 1.0;
  float mown = smoothstep(0.3, 0.9, pat.g) * isG;
  vec3 lawn = base;
  lawn *= 1.0 + 0.11 * stripe * mown * (1.0 - smoothstep(0.5, 2.5, pxw));
  lawn = mix(lawn, lawn * vec3(1.18, 1.08, 0.72), smoothstep(0.52, 0.78, dn) * 0.55);     // dry, yellowish patches
  lawn = mix(lawn, lawn * vec3(0.78, 0.92, 0.82), smoothstep(0.55, 0.2, dm) * 0.45);      // lush, deeper patches
  lawn *= 0.9 + 0.2 * df * (0.5 + 0.5 * hiF);
  lawn *= 1.0 - 0.12 * smoothstep(0.45, 0.8, dff) * hiF;
  float edgeG = smoothstep(0.98, 0.55, mskB.r);                     // near a path or bed
  lawn = mix(lawn, base * vec3(1.2, 1.0, 0.62) * (0.9 + 0.2 * df), edgeG * 0.5 * smoothstep(0.35, 0.65, dm + df * 0.4));
  // tiny daisies / clover flowers
  vec2 fcell = floor(wxz * 3.0); float fh = gHash(fcell);
  vec2 fpos = fract(wxz * 3.0) - 0.5 - (vec2(gHash(fcell + 1.7), gHash(fcell + 4.3)) - 0.5) * 0.6;
  float fl = (1.0 - smoothstep(0.05, 0.1, length(fpos))) * step(0.965, fh) * hiF * (1.0 - edgeG);
  lawn = mix(lawn, fh > 0.985 ? vec3(0.9, 0.78, 0.25) : vec3(0.92, 0.92, 0.86), fl * mown * 0.9);

  // ---------- compose + edgings (stone edging where lawn meets paving or gravel)
  vec3 col = paved;
  col = mix(col, loose, isL); col = mix(col, asph, isA); col = mix(col, lawn, isG);
  float eb = 1.0 - smoothstep(0.12, 0.26, abs(msk.r - 0.5));
  float edgeVis = (1.0 - smoothstep(0.04, 0.09, pxw)) * (1.0 - isA * 0.0);
  col = mix(col, vec3(0.62, 0.6, 0.55) * (0.9 + 0.1 * df), eb * edgeVis * 0.75 * (1.0 - mskB.g * 0.8));
  gRough = mix(gRough, 0.92, isA); gRough = mix(gRough, 1.0, max(isG, isL));
  // ---------- relief for the lighting (bump from a height function): slab / sett joints are recessed, asphalt aggregate
  float gH = -(0.005 * seamS * fadeS * wSlab + 0.008 * seamC * fadeC * wSett) * (1.0 - isA) * (1.0 - isG) * (1.0 - isL);
  gH += isA * hiF * (0.004 * (df - 0.5) + 0.002 * (dff - 0.5));
  gH += isL * hiF * 0.006 * (pebble - 0.5);
  // ---------- wet: dark glossy puddle patches on asphalt + damp gutters along the road edge, wet joints between setts
  float gWet = isA * smoothstep(0.7, 0.86, texture2D(detail, wxz * 0.045 + 0.61).r + 0.25 * (dm - 0.5));
  gWet = max(gWet, isA * smoothstep(0.97, 0.8, mskB.g) * smoothstep(0.4, 0.7, dm) * 0.6);
  gWet = max(gWet, (1.0 - isA) * (1.0 - isG) * (1.0 - isL) * seamC * fadeC * wSett * 0.6);
  gWet *= uReal.w;
  col *= 1.0 - 0.4 * gWet;
  gRough = mix(gRough, 0.38, gWet);
  gH *= 1.0 - gWet;
  diffuseColor.rgb *= col * 0.62;
  if (uDbg > 0.5) diffuseColor.rgb = uDbg > 1.5 ? vec3(fract(vMapUv * 200.0), 0.0) : msk;
`;

// ============================================================================================================
// kerbs (granite strips with height), lane markings, zebra crossings, cycle crossings
// ============================================================================================================
function segIndex(list, cell = 24) {
  const grid = new Map(), k = (i, j) => i * 100003 + j;
  for (const s of list) {
    const r = s.hw + 2, i0 = Math.floor((Math.min(s.a[0], s.b[0]) - r) / cell), i1 = Math.floor((Math.max(s.a[0], s.b[0]) + r) / cell), j0 = Math.floor((Math.min(s.a[1], s.b[1]) - r) / cell), j1 = Math.floor((Math.max(s.a[1], s.b[1]) + r) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const kk = k(i, j); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(s); }
  }
  return (x, z) => grid.get(k(Math.floor(x / cell), Math.floor(z / cell))) || [];
}
const segDist = (s, x, z) => { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2)); return Math.hypot(x - s.a[0] - dx * t, z - s.a[1] - dz * t); };

class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; }
  quad(a, b, cc, d, nrm, col) { for (const v of [a, b, cc, a, cc, d]) { this.p.push(v[0], v[1], v[2]); this.n.push(nrm[0], nrm[1], nrm[2]); this.c.push(col[0], col[1], col[2]); } }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.computeBoundingSphere(); return g; }
}
// chunked merged meshes with distance culling
const CHUNKED = [];
export function updateGroundCulling(cam) { for (const ch of CHUNKED) ch.mesh.visible = Math.hypot(ch.x - cam.x, ch.z - cam.z) - ch.r < ch.max; }
function chunked(scene, items, mat, maxD, name, size = 160) {
  const cells = new Map();
  for (const it of items) { const k = Math.floor(it.x / size) + ':' + Math.floor(it.z / size); if (!cells.has(k)) cells.set(k, new Geo()); it.emit(cells.get(k)); }
  for (const gg of cells.values()) { if (!gg.p.length) continue; const geo = gg.geo(); const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.name = name; mesh.matrixAutoUpdate = false; scene.add(mesh); CHUNKED.push({ mesh, x: geo.boundingSphere.center.x, z: geo.boundingSphere.center.z, r: geo.boundingSphere.radius, max: maxD }); }
}

function buildRoadDetail(scene, roads, paths, world) {
  const inArea = (x, z) => x > AREA.x0 + 2 && x < AREA.x1 - 2 && z > AREA.z0 + 2 && z < AREA.z1 - 2;
  const rsegs = [];
  roads.forEach((w, wi) => { const hw = HW[w.t.highway] / 2; for (let i = 0; i < w.pts.length - 1; i++) rsegs.push({ a: w.pts[i], b: w.pts[i + 1], hw, wi, type: w.t.highway }); });
  const near = segIndex(rsegs);
  const insideRoad = (x, z, slack = 0.05, skipWi = -1) => near(x, z).some(s => s.wi !== skipWi && segDist(s, x, z) < s.hw - slack);
  const plazas = paths.filter(w => w.t.area === 'yes' || (w.t.highway === 'pedestrian' && w.pts.length > 3 && w.pts[0][0] === w.pts[w.pts.length - 1][0])).map(w => w.pts);
  const inPlaza = (x, z) => plazas.some(pp => pointInPoly(x, z, pp));
  const blockedB = (x, z) => world && world.colliders.some(cc => !(x < cc.minx || x > cc.maxx || z < cc.minz || z > cc.maxz) && pointInPoly(x, z, cc.poly));

  // ---- crossings: footway / cycleway segments crossing a vehicle road
  const crossings = [];
  for (const w of paths) {
    if (!/footway|cycleway|path|pedestrian|steps/.test(w.t.highway) || w.t.area === 'yes' || w.t.bridge || w.t.tunnel) continue;
    for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i], b = w.pts[i + 1];
      const cands = new Set([...near(a[0], a[1]), ...near(b[0], b[1]), ...near((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)]);
      for (const s of cands) {
        if ((/service/.test(s.type) && w.t.footway !== 'crossing') || s.type === 'living_street') continue;   // no zebras in a shared space
        const r = s.b[0] - s.a[0], rz = s.b[1] - s.a[1], px = b[0] - a[0], pz = b[1] - a[1], den = r * pz - rz * px; if (Math.abs(den) < 1e-6) continue;
        const t = ((a[0] - s.a[0]) * pz - (a[1] - s.a[1]) * px) / den, u = ((a[0] - s.a[0]) * rz - (a[1] - s.a[1]) * r) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = s.a[0] + r * t, z = s.a[1] + rz * t; if (!inArea(x, z)) continue;
        const L = Math.hypot(r, rz), tx = r / L, tz = rz / L;
        // skip crossings right inside junctions
        if (near(x, z).some(o => o.wi !== s.wi && segDist(o, x, z) < o.hw + 1.5)) continue;
        if (crossings.some(cr => Math.hypot(cr.x - x, cr.z - z) < 7)) continue;
        crossings.push({ x, z, tx, tz, hw: s.hw, cycle: w.t.highway === 'cycleway' });
      }
    }
  }
  const nearCrossing = (x, z, r) => crossings.some(cr => Math.hypot(cr.x - x, cr.z - z) < r);

  // ---- kerbs: offset both edges of every vehicle road, sampled at 1 m; drop samples inside any carriageway / at crossings
  const kerbItems = [];
  roads.forEach((w, wi) => {
    if (/service|living_street|pedestrian|track/.test(w.t.highway)) return;
    const hw = HW[w.t.highway] / 2, pts = w.pts, n = pts.length; if (n < 2) return;
    const nrm = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; let nx = -dz / L, nz = dx / L;
      if (i > 0 && i < n - 1) { const d0 = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]], L0 = Math.hypot(...d0) || 1, n0 = [-d0[1] / L0, d0[0] / L0]; const cos = n0[0] * nx + n0[1] * nz; const s = 1 / Math.max(0.6, cos); nx *= s; nz *= s; }
      return [nx, nz];
    });
    for (const side of [1, -1]) {
      const off = pts.map((q, i) => [q[0] + nrm[i][0] * hw * side, q[1] + nrm[i][1] * hw * side]);
      let run = [];
      const flush = () => { if (run.length > 1) { const r = run; const mx = r[r.length >> 1]; kerbItems.push({ x: mx[0], z: mx[1], emit: (gg) => emitKerb(gg, r, side) }); } run = []; };
      for (let i = 0; i < off.length - 1; i++) {
        const a = off[i], b = off[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(L / 1.0));
        for (let j = (i === 0 ? 0 : 1); j <= k; j++) {
          const x = a[0] + (b[0] - a[0]) * j / k, z = a[1] + (b[1] - a[1]) * j / k;
          const ok = inArea(x, z) && !insideRoad(x, z, 0.08) && !nearCrossing(x, z, 2.2) && !blockedB(x, z) && !inPlaza(x, z);
          if (ok) { run.push([x, z]); if (run.length > 40) { const last = run[run.length - 1]; flush(); run.push(last); } } else flush();
        }
      }
      flush();
    }
  });
  function emitKerb(gg, r, side) {
    const H = 0.12, Wd = 0.17;
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i], b = r[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05 || L > 3) continue;
      const nx = -dz / L * side, nz = dx / L * side;   // points away from the road
      const ya = heightAt(a[0], a[1]), yb = heightAt(b[0], b[1]);
      const sh = 0.86 + 0.14 * ((hash(Math.round(a[0] * 7) + ':' + Math.round(a[1] * 7)) % 100) / 100), col = [0.63 * sh, 0.61 * sh, 0.58 * sh], top = [0.72 * sh, 0.7 * sh, 0.66 * sh];
      const A0 = [a[0], ya - 0.06, a[1]], B0 = [b[0], yb - 0.06, b[1]], A1 = [a[0], ya + H, a[1]], B1 = [b[0], yb + H, b[1]];
      const A2 = [a[0] + nx * Wd, ya + H, a[1] + nz * Wd], B2 = [b[0] + nx * Wd, yb + H, b[1] + nz * Wd], A3 = [a[0] + nx * Wd, ya - 0.02, a[1] + nz * Wd], B3 = [b[0] + nx * Wd, yb - 0.02, b[1] + nz * Wd];
      gg.quad(A0, B0, B1, A1, [-nx, 0, -nz], col);            // road-facing face
      gg.quad(A1, B1, B2, A2, [0, 1, 0], top);                // top
      gg.quad(A2, B2, B3, A3, [nx, 0, nz], col);              // back (towards the sidewalk)
    }
  }
  const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  weatherMaterial(kerbMat, 2, 'kerb');   // granite: worn glossy top, damp darker faces
  chunked(scene, kerbItems, kerbMat, 320, 'kerbs');

  // ---- markings: dashed centre lines on the larger streets, zebra + cycle crossings
  const markItems = [];
  const decal = (gg, cx, cz, ux, uz, len, wid, col) => {
    const vx = -uz, vz = ux, h = 0.035;
    const P = (s, t) => { const x = cx + ux * s * len / 2 + vx * t * wid / 2, z = cz + uz * s * len / 2 + vz * t * wid / 2; return [x, heightAt(x, z) + h, z]; };
    gg.quad(P(-1, -1), P(-1, 1), P(1, 1), P(1, -1), [0, 1, 0], col);
  };
  roads.forEach((w, wi) => {
    const hwFull = HW[w.t.highway]; if (hwFull < 8 || w.t.oneway === 'yes') return;
    let acc = 0;
    for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i], b = w.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.5) continue;
      const ux = dx / L, uz = dz / L;
      for (let d = 0; d < L; d += 1) {
        acc = (acc + 1) % 12; if (acc !== 0) continue;
        const x = a[0] + ux * (d + 1.5), z = a[1] + uz * (d + 1.5); if (!inArea(x, z) || insideRoad(x, z, -1.5, wi) || nearCrossing(x, z, 4)) continue;
        markItems.push({ x, z, emit: (gg) => decal(gg, x, z, ux, uz, 3, 0.13, [0.86, 0.86, 0.82]) });
      }
    }
  });
  for (const cr of crossings) {
    const { x, z, tx, tz, hw } = cr, nx = -tz, nz = tx, wd = hw * 2 - 0.4;
    if (cr.cycle) { // Swedish cycle crossing: two rows of square blocks
      for (const sgn of [-1, 1]) for (let t = -wd / 2 + 0.25; t <= wd / 2 - 0.25; t += 0.9) { const px = x + tx * sgn * 1.4 + nx * t, pz = z + tz * sgn * 1.4 + nz * t; markItems.push({ x: px, z: pz, emit: (gg) => decal(gg, px, pz, tx, tz, 0.5, 0.5, [0.9, 0.9, 0.86]) }); }
    } else {
      for (let t = -wd / 2 + 0.3; t <= wd / 2 - 0.3; t += 1.0) { const px = x + nx * t, pz = z + nz * t; markItems.push({ x: px, z: pz, emit: (gg) => decal(gg, px, pz, tx, tz, 3.2, 0.5, [0.92, 0.92, 0.88]) }); }
    }
  }
  const markMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  markMat.onBeforeCompile = (sh) => { // worn paint: break up with the world-space noise
    sh.vertexShader = 'varying vec3 vWp2;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWp2 = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = 'uniform sampler2D detail; varying vec3 vWp2;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n float wn = texture2D(detail, vWp2.xz * 0.9).r; diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.25, 0.6, wn));');
    sh.uniforms.detail = G.uniforms.detail;
  };
  chunked(scene, markItems, markMat, 260, 'markings');
  G.crossings = crossings;
  console.log('ground: kerb runs', kerbItems.length, 'markings', markItems.length, 'crossings', crossings.length);
}

// ---- small ponds: flat water surface with sky reflection + ripples (big lakes live in far.js)
export const waterUniforms = { uTime: { value: 0 } };
export function waterMaterial(opts = {}) {
  const mt = new THREE.MeshStandardMaterial({ color: opts.color ?? 0x2d5d73, roughness: 0.06, metalness: 0.0, transparent: false, envMapIntensity: 1.0 });
  mt.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = waterUniforms.uTime; sh.uniforms.detail = opts.detail ? { value: opts.detail } : G.uniforms ? G.uniforms.detail : { value: null };
    sh.vertexShader = 'varying vec3 vWw;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWw = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uTime; uniform sampler2D detail; varying vec3 vWw;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 wq = vWw.xz;
      float h1 = texture2D(detail, wq * 0.09 + vec2(uTime * 0.012, uTime * 0.007)).r, h2 = texture2D(detail, wq * 0.23 - vec2(uTime * 0.017, -uTime * 0.01)).r;
      float hx = texture2D(detail, wq * 0.09 + vec2(uTime * 0.012 + 0.01, uTime * 0.007)).r - h1, hz = texture2D(detail, wq * 0.09 + vec2(uTime * 0.012, uTime * 0.007 + 0.01)).r - h1;
      float gx = texture2D(detail, wq * 0.23 - vec2(uTime * 0.017 - 0.01, -uTime * 0.01)).r - h2, gz = texture2D(detail, wq * 0.23 - vec2(uTime * 0.017, -uTime * 0.01 - 0.01)).r - h2;
      // fine capillary ripples close to the camera (fade out with distance so the far lake does not shimmer)
      float wnear = (1.0 - smoothstep(25.0, 90.0, length(vViewPosition))) * uReal.w;
      float h3 = texture2D(detail, wq * 0.9 + vec2(uTime * 0.05, -uTime * 0.035)).r;
      float kx = texture2D(detail, wq * 0.9 + vec2(uTime * 0.05 + 0.004, -uTime * 0.035)).r - h3, kz = texture2D(detail, wq * 0.9 + vec2(uTime * 0.05, -uTime * 0.035 + 0.004)).r - h3;
      vec3 wn = normalize(vec3(-(hx + gx * 0.6) * ${(opts.wave ?? 2.2).toFixed(2)} - kx * 0.9 * wnear, 1.0, -(hz + gz * 0.6) * ${(opts.wave ?? 2.2).toFixed(2)} - kz * 0.9 * wnear));
      normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
      diffuseColor.rgb *= 1.0 - 0.6 * fres;`)
      .replace('#include <opaque_fragment>', `{
        // sky reflection (analytic sky, Fresnel) + shallow / foam band along the shore (far lake: from the land-cover map)
        vec3 wV = normalize(vWw - cameraPosition), wR = reflect(wV, wn); wR.y = abs(wR.y);
        float wF = 0.02 + 0.98 * pow(1.0 - clamp(dot(-wV, wn), 0.0, 1.0), 5.0);
        vec3 wRef = rSky(wR);
        float shore = 0.0;
        ${opts.land ? `{ vec2 luv = vec2((vWw.x + uLandR) / (2.0 * uLandR), 1.0 - (vWw.z + uLandR) / (2.0 * uLandR));
          vec3 WC = vec3(0.021, 0.107, 0.188);
          float w1 = 1.0 - smoothstep(0.03, 0.1, distance(textureLod(tLand, luv, 1.5).rgb, WC));
          float w2 = 1.0 - smoothstep(0.03, 0.1, distance(textureLod(tLand, luv, 3.5).rgb, WC));
          shore = clamp((1.0 - w2) * 1.4, 0.0, 1.0) * w1; }` : ''}
        float fn = texture2D(detail, vWw.xz * 0.35 + vec2(uTime * 0.02, uTime * 0.013)).r;
        float foam = smoothstep(0.55, 0.95, shore + 0.35 * (fn - 0.5)) * uReal.w;
        outgoingLight = mix(outgoingLight, outgoingLight * vec3(1.25, 1.35, 1.05) + vec3(0.004, 0.008, 0.004), shore * 0.6 * uReal.w);
        outgoingLight = mix(outgoingLight, wRef, clamp(wF * 1.15, 0.0, 1.0) * uReal.w * (1.0 - foam));
        outgoingLight = mix(outgoingLight, uHaze * 0.55 * (0.3 + 0.7 * dot(uSunCol, vec3(0.33)) / 3.0), foam * 0.55);
      }
      #include <opaque_fragment>`);
    Object.assign(sh.uniforms, RU);
    sh.fragmentShader = REAL_PARS + (opts.land ? 'uniform sampler2D tLand; uniform float uLandR;\n' : '') + sh.fragmentShader;
    if (opts.land) { sh.uniforms.tLand = { value: opts.land }; sh.uniforms.uLandR = { value: opts.landR }; }
  };
  mt.customProgramCacheKey = () => 'water' + (opts.wave ?? 2.2) + (opts.land ? 'L' : '');
  return mt;
}
function buildWater(scene, waters) {
  for (const w of waters) {
    const pts = w.pts; const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cz = pts.reduce((s, q) => s + q[1], 0) / pts.length;
    if (cx < AREA.x0 || cx > AREA.x1 || cz < AREA.z0 || cz > AREA.z1) continue;
    let ymin = 1e9; for (const q of pts) ymin = Math.min(ymin, heightAt(q[0], q[1]));
    const shape = new THREE.Shape(pts.map(q => new THREE.Vector2(q[0], -q[1])));
    const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(g, waterMaterial({ wave: 1.2 })); mesh.position.y = ymin - 0.25; mesh.receiveShadow = true; scene.add(mesh);
  }
}

// ============================================================================================================
// Dense lawn grass around the camera: one static field of blade tufts on a 36 m tile that wraps with the camera
// (each tuft snaps to the copy of its tile position nearest the camera). The vertex shader drops tufts that are not on
// lawn (mask R), sits them on the DEM, colours them from the ground tint and shrinks them towards the field edge.
// One draw call, ~70k triangles, no shadow casting.
// ============================================================================================================
export function buildGrassField(scene, hooks, windU) {
  if (!G.tex) return null;
  const T = 36, N = Math.round(T * T * 8), BL = 9, R = rng(99);
  const pos = new Float32Array(N * BL * 3 * 3), root = new Float32Array(N * BL * 3 * 4), tip = new Float32Array(N * BL * 3);
  let v = 0;
  for (let i = 0; i < N; i++) {
    const x = R() * T, z = R() * T, rnd = R(), big = 0.75 + R() * 0.6;
    for (let b = 0; b < BL; b++) {
      const a = R() * 6.283, r = Math.sqrt(R()) * 0.13, bx = Math.cos(a) * r, bz = Math.sin(a) * r;
      const h = (0.1 + R() * 0.15) * big, w = 0.03 + R() * 0.025, fa = R() * 3.1416, ca = Math.cos(fa) * w, sa = Math.sin(fa) * w;
      const lean = 0.06 + R() * 0.12, la = a + (R() - 0.5);
      const verts = [[bx - ca, 0, bz - sa, 0], [bx + ca, 0, bz + sa, 0], [bx + Math.cos(la) * lean * h * 3, h, bz + Math.sin(la) * lean * h * 3, 1]];
      for (const q of verts) { pos.set([q[0], q[1], q[2]], v * 3); root.set([x, z, rnd, b / BL], v * 4); tip[v] = q[3]; v++; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aRoot', new THREE.BufferAttribute(root, 4)); g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const hT = new THREE.DataTexture(grid, meta.nx, meta.nz, THREE.RedFormat, THREE.FloatType); hT.minFilter = hT.magFilter = THREE.NearestFilter; hT.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map: G.tex.colT, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const U = { tMask: { value: G.tex.maskT }, tHeight: { value: hT }, uWind: windU || { value: 0 }, detail: G.uniforms.detail };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = `attribute vec4 aRoot; attribute float aTip; uniform sampler2D tMask, tHeight, detail; uniform float uWind; varying float vTip; varying vec2 vGuv; varying float vShade;
      float hAt(vec2 w){ vec2 f = (w - vec2(${meta.x0.toFixed(1)}, ${meta.z0.toFixed(1)})) / ${meta.step.toFixed(1)}; ivec2 i = ivec2(clamp(floor(f), vec2(0.0), vec2(${meta.nx - 2}.0, ${meta.nz - 2}.0))); vec2 t = clamp(f - vec2(i), 0.0, 1.0);
        float a = texelFetch(tHeight, i, 0).r, b = texelFetch(tHeight, i + ivec2(1, 0), 0).r, c = texelFetch(tHeight, i + ivec2(0, 1), 0).r, d = texelFetch(tHeight, i + ivec2(1, 1), 0).r;
        return mix(mix(a, b, t.x), mix(c, d, t.x), t.y); }
      ` + sh.vertexShader
      .replace('#include <uv_vertex>', '')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `
        vec2 cam = cameraPosition.xz;
        vec2 rw = aRoot.xy + ${T.toFixed(1)} * floor((cam - aRoot.xy) / ${T.toFixed(1)} + 0.5);
        vec2 guv = vec2((rw.x - ${AREA.x0.toFixed(1)}) / ${(AREA.x1 - AREA.x0).toFixed(1)}, 1.0 - (rw.y - ${AREA.z0.toFixed(1)}) / ${(AREA.z1 - AREA.z0).toFixed(1)});
        float lawn = smoothstep(0.62, 0.85, textureLod(tMask, guv, 0.0).r);
        float dist = length(rw - cam);
        float sc = lawn * (1.0 - smoothstep(${(T * 0.5 - 9).toFixed(1)}, ${(T * 0.5 - 0.5).toFixed(1)}, dist)) * step(0.0, guv.x) * step(guv.x, 1.0) * step(0.0, guv.y) * step(guv.y, 1.0);
        float pn = textureLod(detail, rw * 0.11, 0.0).r;
        sc *= 0.6 + 0.8 * pn;
        vec3 transformed = position * sc;
        float sway = sin(uWind * 1.7 + rw.x * 0.35 + rw.y * 0.27) * 0.05 + sin(uWind * 3.1 + rw.x * 1.3) * 0.02;
        transformed.xz += vec2(sway, sway * 0.6) * aTip * sc;
        transformed += vec3(rw.x, hAt(rw) - 0.02, rw.y);
        vTip = aTip; vGuv = guv; vShade = 0.85 + 0.3 * aRoot.z;`);
    sh.fragmentShader = 'varying float vTip; varying vec2 vGuv; varying float vShade;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        vec3 gc = texture2D(map, vGuv).rgb;
        diffuseColor.rgb *= gc * 0.62 * mix(0.5, 1.22, vTip) * vShade * vec3(1.0, 1.02, 0.9);`);
  };
  mat.customProgramCacheKey = () => 'grassfield';
  translucentMaterial(mat, 0.35);
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.name = 'grassfield';
  scene.add(mesh); G.grass = mesh;
  return mesh;
}

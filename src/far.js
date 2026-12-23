import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AREA, heightAt, waterMaterial, ground } from './terrain.js';
import { hash, rng } from './config.js';
import { RU, REAL_PARS } from './textures.js';

// The city around the campus (12 x 12 km, preprocessed by data/far/build_far.py from OSM + terrarium DEM):
// landcover-painted DEM terrain, the Baltic / lakes as one water plane, ~7.8k extruded block buildings with a cheap
// window shader, and ~26k billboard trees for Lill-Jansskogen, Hagaparken, Djurgården ... Everything is fogged by
// the scene's exponential fog, so it dissolves into the horizon haze.
let D = null, OFS = 34.3;   // campus heights are relative to the origin; the far DEM is metres above sea level
const farH = (x, z) => {
  const { R, step, n, h } = D, fx = (x + R) / step, fz = (z + R) / step;
  const i = Math.max(0, Math.min(n - 2, Math.floor(fx))), j = Math.max(0, Math.min(n - 2, Math.floor(fz))), tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j));
  return (h[j * n + i] * (1 - tx) + h[j * n + i + 1] * tx) * (1 - tz) + (h[(j + 1) * n + i] * (1 - tx) + h[(j + 1) * n + i + 1] * tx) * tz;
};
// outside the campus mesh: far DEM, blended into the campus DEM over 200 m so the edge has no step;
// inside the campus rectangle the far mesh is tucked 2 m under the campus ground
function groundH(x, z) {
  const cx = Math.max(AREA.x0, Math.min(AREA.x1, x)), cz = Math.max(AREA.z0, Math.min(AREA.z1, z)), d = Math.hypot(x - cx, z - cz);
  if (d === 0) { const e = Math.min(x - AREA.x0, AREA.x1 - x, z - AREA.z0, AREA.z1 - z); return heightAt(x, z) - (e < 1 ? 0.35 : 4.0); }
  const t = Math.min(1, d / 200), s = t * t * (3 - 2 * t), raw = farH(x, z), f = raw - OFS;
  if (raw < -0.5) return f;   // water stays water
  return heightAt(cx, cz) * (1 - s) + f * s - 0.05;
}

export async function buildFar(scene, detailTex, hooks) {
  const [bin, js, tex] = await Promise.all([
    fetch('/far/dem.bin').then(r => r.arrayBuffer()), fetch('/far/far.json').then(r => r.json()),
    new THREE.TextureLoader().loadAsync('/far/land.png'),
  ]);
  D = { R: js.R, step: js.step, n: js.n, h: new Float32Array(bin) };
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; ground.underlay = { img: tex.image, R: js.R };
  const R = D.R;
  OFS = farH(0, 0) - heightAt(0, 0);

  // ---------------- terrain: 20 m inner grid (to 2.4 km) + 80 m outer ring
  const mats = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
  mats.onBeforeCompile = (sh) => {
    sh.uniforms.detail = { value: detailTex };
    sh.vertexShader = 'varying vec3 vFw;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFw = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = 'uniform sampler2D detail; varying vec3 vFw;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float fd = texture2D(detail, vFw.xz * 0.012).r, fe = texture2D(detail, vFw.xz * 0.07).r;
      float green = smoothstep(0.02, 0.12, diffuseColor.g - diffuseColor.r);
      diffuseColor.rgb *= (0.86 + 0.28 * fd) * mix(1.0, 0.8 + 0.4 * fe, green) * 0.62;`);
  };
  mats.customProgramCacheKey = () => 'farground';
  const grid = (half, step, holeHalf) => {
    const n = Math.round(2 * half / step) + 1, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + i * step, z = -half + j * step, k = j * n + i;
      pos[k * 3] = x; pos[k * 3 + 1] = groundH(x, z) - (holeHalf ? 0.6 : 0); pos[k * 3 + 2] = z;
      uv[k * 2] = (x + R) / (2 * R); uv[k * 2 + 1] = 1 - (z + R) / (2 * R);
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const x = -half + i * step, z = -half + j * step;
      if (holeHalf && x >= -holeHalf && x + step <= holeHalf && z >= -holeHalf && z + step <= holeHalf) continue;
      if (x >= AREA.x0 + step && x + step <= AREA.x1 - step && z >= AREA.z0 + step && z + step <= AREA.z1 - step) continue;   // under the campus mesh (one skirt ring kept)
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  for (const g of [grid(2400, 20, 0), grid(R, 80, 2320)]) { const m = new THREE.Mesh(g, mats); m.receiveShadow = true; m.name = 'farground'; scene.add(m); }

  // ---------------- water: one plane at sea level (lakes ~ the same height here)
  const wg = new THREE.PlaneGeometry(4 * R, 4 * R).rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(wg, waterMaterial({ color: 0x2a5a72, wave: 3.0, detail: detailTex, land: tex, landR: R })); water.position.y = 0.15 - OFS; water.receiveShadow = true; water.name = 'water'; scene.add(water);

  // ---------------- buildings
  const PAL = [[0.86, 0.78, 0.6], [0.83, 0.64, 0.48], [0.9, 0.86, 0.78], [0.78, 0.55, 0.42], [0.72, 0.7, 0.66], [0.88, 0.74, 0.52], [0.62, 0.38, 0.3], [0.92, 0.9, 0.86], [0.75, 0.66, 0.56]];
  const cells = new Map();
  for (const b of js.buildings) {
    const h = b[0], roof = b[1], pts = []; for (let i = 2; i < b.length; i += 2) pts.push([b[i], b[i + 1]]);
    if (pts.length < 3) continue;
    let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= pts.length; cz /= pts.length;
    let y0 = 1e9; for (const p of pts) { const inA = p[0] > AREA.x0 && p[0] < AREA.x1 && p[1] > AREA.z0 && p[1] < AREA.z1; y0 = Math.min(y0, inA ? heightAt(p[0], p[1]) : groundH(p[0], p[1])); } if (y0 < 0.3 - OFS) y0 = 0.5 - OFS;
    const key = Math.floor(cx / 1000) + ':' + Math.floor(cz / 1000); if (!cells.has(key)) cells.set(key, { p: [], c: [], u: [], idx: [] });
    const C = cells.get(key), Rr = rng(hash(cx.toFixed(0) + ':' + cz.toFixed(0))), col = PAL[Math.floor(Rr() * PAL.length)], v = 0.9 + Rr() * 0.15;
    const wc = [col[0] * v, col[1] * v, col[2] * v], rc = roof ? [0.36, 0.55, 0.46] : (Rr() < 0.55 ? [0.36, 0.33, 0.32] : [0.55, 0.3, 0.24]);
    let per = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], q = pts[(i + 1) % pts.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L < 0.3) continue;
      const base = C.p.length / 3;
      C.p.push(a[0], y0 - 1, a[1], q[0], y0 - 1, q[1], q[0], y0 + h, q[1], a[0], y0 + h, a[1]);
      for (let k = 0; k < 4; k++) C.c.push(...wc);
      C.u.push(per, -1, per + L, -1, per + L, h, per, h); per += L;
      C.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    // flat roof (fan; footprints are simplified and mostly convex-ish blocks)
    const base = C.p.length / 3;
    for (const p of pts) { C.p.push(p[0], y0 + h, p[1]); C.c.push(...rc); C.u.push(0, -50); }
    const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
    const tri = THREE.ShapeUtils.triangulateShape(sh.getPoints(), []);
    for (const t of tri) C.idx.push(base + t[0], base + t[2], base + t[1]);
  }
  const bmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  bmat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec2 aWall; varying vec2 vWall;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWall = aWall;');
    sh.fragmentShader = 'varying vec2 vWall;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (vWall.y > -10.0) {
        vec2 c = vec2(vWall.x / 3.4, (vWall.y - 1.2) / 3.2); vec2 f = fract(c); vec2 w = fwidth(c);
        float win = step(0.28, f.x) * step(f.x, 0.72) * step(0.25, f.y) * step(f.y, 0.75) * step(0.5, vWall.y);
        win *= 1.0 - smoothstep(0.25, 0.6, max(w.x, w.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.15, 0.2), win * 0.85);
        diffuseColor.rgb *= 0.94 + 0.06 * step(0.5, fract(vWall.y / 3.2 + 0.1));
      }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      // Fresnel rim: a thin cool sky-lit edge on grazing walls / roof edges so far silhouettes separate from each other
      totalEmissiveRadiance += uHaze * 0.035 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 4.0) * uReal.w;`);
    Object.assign(sh.uniforms, RU); sh.fragmentShader = REAL_PARS + sh.fragmentShader;
  };
  bmat.customProgramCacheKey = () => 'farbld';
  let nb = 0;
  for (const C of cells.values()) {
    if (!C.idx.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(C.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C.c, 3)); g.setAttribute('aWall', new THREE.Float32BufferAttribute(C.u, 2)); g.setIndex(C.idx);
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, bmat); m.receiveShadow = true; m.name = 'farbld'; scene.add(m); nb++;
  }

  // ---------------- billboard trees
  const sprite = treeSprites();
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const kinds = [[], [], []];
  for (const [x, z, k] of js.trees) kinds[k].push([x, z]);
  let nt = 0;
  kinds.forEach((list, k) => {
    if (!list.length) return;
    const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
    const a = new Float32Array(list.length * 4), col = new Float32Array(list.length * 3), R2 = rng(11 + k);
    list.forEach(([x, z], i) => {
      const s = k === 1 ? 14 + R2() * 9 : 10 + R2() * 8;
      a.set([x, z, groundH(x, z) - 0.5, s], i * 4);
      const v = 0.75 + R2() * 0.35, autumn = k !== 1 && R2() < 0.12;
      col.set(autumn ? [v * 1.5, v * 1.05, v * 0.45] : [v * (0.9 + R2() * 0.15), v, v * 0.85], i * 3);
    });
    g.setAttribute('aTree', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aTCol', new THREE.InstancedBufferAttribute(col, 3));
    g.instanceCount = list.length;
    const m = new THREE.MeshStandardMaterial({ map: sprite, alphaTest: 0.5, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    const uOff = k === 1 ? '0.5' : '0.0';
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec4 aTree; attribute vec3 aTCol; varying vec3 vTCol;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
          vec2 fwd = normalize(cameraPosition.xz - aTree.xy + 1e-4); vec2 right = vec2(fwd.y, -fwd.x);
          vec3 transformed = vec3(aTree.x, aTree.z, aTree.y) + vec3(right.x, 0.0, right.y) * position.x * aTree.w * 0.8 + vec3(0.0, position.y * aTree.w, 0.0);
          vTCol = aTCol;`)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = vec2(uv.x * 0.5 + ' + uOff + ', uv.y);');
      sh.fragmentShader = 'varying vec3 vTCol;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= vTCol * 0.75;');
    };
    m.customProgramCacheKey = () => 'fartree' + k;
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.name = 'fartrees'; scene.add(mesh); nt += list.length;
  });
  console.log('far: buildings', js.buildings.length, 'in', nb, 'chunks; trees', nt);
  return { farH: groundH };
}

// two tree silhouettes (broadleaf, conifer) painted on a canvas, lit from the upper left
function treeSprites() {
  const W = 512, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), R = rng(5);
  const blob = (cx, cy, r, col) => { const g = x.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r); g.addColorStop(0, col[0]); g.addColorStop(1, col[1]); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  // broadleaf (left half)
  x.fillStyle = '#4a3828'; x.fillRect(122, 360, 12, 152);
  for (let i = 0; i < 70; i++) { const a = R() * 6.28, rr = Math.sqrt(R()) * 88, cx = 128 + Math.cos(a) * rr, cy = 220 + Math.sin(a) * rr * 0.95 + 20; const up = (300 - cy) / 200; blob(cx, cy, 26 + R() * 22, [`rgb(${120 + up * 40 | 0},${170 + up * 40 | 0},${70 + up * 20 | 0})`, `rgb(${40 | 0},${80 | 0},${30 | 0})`]); }
  // conifer (right half)
  x.fillStyle = '#3d2c20'; x.fillRect(380, 440, 10, 72);
  for (let i = 0; i < 9; i++) {
    const y = 40 + i * 46, w = 20 + i * 14;
    const g = x.createLinearGradient(384 - w, 0, 384 + w, 0); g.addColorStop(0, '#5e9a52'); g.addColorStop(0.5, '#2f6436'); g.addColorStop(1, '#1d4228');
    x.fillStyle = g; x.beginPath(); x.moveTo(384, y - 20); x.lineTo(384 + w, y + 58); x.lineTo(384 - w, y + 58); x.closePath(); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

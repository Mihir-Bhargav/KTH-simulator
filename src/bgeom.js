// Compact geometry builders for the building generator.
import * as THREE from 'three';

class Grow {
  constructor(T, n = 4096) { this.T = T; this.a = new T(n); this.l = 0; }
  ensure(k) { if (this.l + k > this.a.length) { let n = this.a.length * 2; while (n < this.l + k) n *= 2; const b = new this.T(n); b.set(this.a.subarray(0, this.l)); this.a = b; } }
  out() { return this.a.slice(0, this.l); }
}

// Merged, indexed builder. Colours are linear RGB 0..1 (stored as Uint16), normals as Int8.
// extra: [[name, size], ...] float attributes, passed per vertex as one flat array.
export class MB {
  constructor(extra = []) {
    this.P = new Grow(Float32Array); this.N = new Grow(Int8Array); this.C = new Grow(Uint16Array); this.U = new Grow(Float32Array);
    this.I = new Grow(Uint32Array); this.n = 0; this.extra = extra; this.esz = extra.reduce((s, e) => s + e[1], 0);
    this.E = this.esz ? new Grow(Float32Array) : null;
  }
  vert(x, y, z, nx, ny, nz, c, u, v, ex) {
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) { const D = (globalThis.__bldNaN ||= { n: 0, ids: {}, st: {} }); D.n++; D.ids[MB.cur] = (D.ids[MB.cur] || 0) + 1; const k = new Error().stack.split('\n').slice(2, 5).map(l => l.trim().replace(/\(http.*?src\//, '(').replace(/\?t=\d+/, '')).join(' | '); D.st[k] = (D.st[k] || 0) + 1; }
    const P = this.P, N = this.N, C = this.C, U = this.U;
    P.ensure(3); N.ensure(3); C.ensure(3); U.ensure(2);
    P.a[P.l++] = x; P.a[P.l++] = y; P.a[P.l++] = z;
    N.a[N.l++] = Math.round(nx * 127); N.a[N.l++] = Math.round(ny * 127); N.a[N.l++] = Math.round(nz * 127);
    C.a[C.l++] = Math.max(0, Math.min(65535, c[0] * 65535)); C.a[C.l++] = Math.max(0, Math.min(65535, c[1] * 65535)); C.a[C.l++] = Math.max(0, Math.min(65535, c[2] * 65535));
    U.a[U.l++] = u; U.a[U.l++] = v;
    if (this.E) { this.E.ensure(this.esz); for (let i = 0; i < this.esz; i++) this.E.a[this.E.l++] = ex[i]; }
    return this.n++;
  }
  tri(i0, i1, i2) { const I = this.I; I.ensure(3); I.a[I.l++] = i0; I.a[I.l++] = i1; I.a[I.l++] = i2; }
  // p0..p3 around the quad; n = intended normal; c = colour or [c0,c1,c2,c3]; uv = [[u,v]x4]
  quad(p0, p1, p2, p3, n, c, uv, ex) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
    const gx = ay * bz - az * by, gy = az * bx - ax * bz, gz = ax * by - ay * bx;
    const flip = gx * n[0] + gy * n[1] + gz * n[2] < 0;
    const multi = Array.isArray(c[0]);
    const P = [p0, p1, p2, p3], ids = [];
    for (let k = 0; k < 4; k++) { const p = P[k]; ids.push(this.vert(p[0], p[1], p[2], n[0], n[1], n[2], multi ? c[k] : c, uv ? uv[k][0] : 0, uv ? uv[k][1] : 0, ex)); }
    if (flip) { this.tri(ids[0], ids[2], ids[1]); this.tri(ids[0], ids[3], ids[2]); }
    else { this.tri(ids[0], ids[1], ids[2]); this.tri(ids[0], ids[2], ids[3]); }
  }
  // triangle with explicit normal (winding fixed to match)
  tri3(p0, p1, p2, n, c, uv, ex) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    const gx = ay * bz - az * by, gy = az * bx - ax * bz, gz = ax * by - ay * bx;
    const multi = Array.isArray(c[0]);
    const i0 = this.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], multi ? c[0] : c, uv ? uv[0][0] : 0, uv ? uv[0][1] : 0, ex);
    const i1 = this.vert(p1[0], p1[1], p1[2], n[0], n[1], n[2], multi ? c[1] : c, uv ? uv[1][0] : 0, uv ? uv[1][1] : 0, ex);
    const i2 = this.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], multi ? c[2] : c, uv ? uv[2][0] : 0, uv ? uv[2][1] : 0, ex);
    if (gx * n[0] + gy * n[1] + gz * n[2] < 0) this.tri(i0, i2, i1); else this.tri(i0, i1, i2);
  }
  get empty() { return this.n === 0; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.P.out(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.N.out(), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.C.out(), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.U.out(), 2));
    if (this.E) {
      const all = this.E.out(); let off = 0;
      for (const [name, size] of this.extra) {
        const arr = new Float32Array(this.n * size);
        for (let i = 0; i < this.n; i++) for (let k = 0; k < size; k++) arr[i * size + k] = all[i * this.esz + off + k];
        g.setAttribute(name, new THREE.BufferAttribute(arr, size)); off += size;
      }
    }
    const idx = this.I.out();
    g.setIndex(new THREE.BufferAttribute(this.n < 65536 ? new Uint16Array(idx) : idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// Instanced boxes. Unit box: x in [-.5,.5] (along tangent), y in [0,1] (up), z in [0,1] (out of the wall).
let unitBox = null;
function getUnitBox() {
  if (unitBox) return unitBox;
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0.5); unitBox = g; return g;
}
export class Boxes {
  constructor() { this.M = new Grow(Float32Array); this.C = new Grow(Float32Array); this.n = 0; }
  // origin (x,y,z); tangent (tx,tz); outward normal (nx,nz); size w (along t), h (up), d (along n)
  add(x, y, z, tx, tz, nx, nz, w, h, d, c) {
    const M = this.M; M.ensure(16);
    const a = M.a, o = M.l;
    a[o] = tx * w; a[o + 1] = 0; a[o + 2] = tz * w; a[o + 3] = 0;
    a[o + 4] = 0; a[o + 5] = h; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = nx * d; a[o + 9] = 0; a[o + 10] = nz * d; a[o + 11] = 0;
    a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1; M.l += 16;
    this.C.ensure(3); this.C.a[this.C.l++] = c[0]; this.C.a[this.C.l++] = c[1]; this.C.a[this.C.l++] = c[2];
    this.n++;
  }
  // general box from basis columns X (spans x -.5..5), Y (0..1), Z (0..1) and origin O
  addBasis(O, X, Y, Z, c) {
    const M = this.M; M.ensure(16); const a = M.a, o = M.l;
    a[o] = X[0]; a[o + 1] = X[1]; a[o + 2] = X[2]; a[o + 3] = 0;
    a[o + 4] = Y[0]; a[o + 5] = Y[1]; a[o + 6] = Y[2]; a[o + 7] = 0;
    a[o + 8] = Z[0]; a[o + 9] = Z[1]; a[o + 10] = Z[2]; a[o + 11] = 0;
    a[o + 12] = O[0]; a[o + 13] = O[1]; a[o + 14] = O[2]; a[o + 15] = 1; M.l += 16;
    this.C.ensure(3); this.C.a[this.C.l++] = c[0]; this.C.a[this.C.l++] = c[1]; this.C.a[this.C.l++] = c[2];
    this.n++;
  }
  mesh(mat) {
    const im = new THREE.InstancedMesh(getUnitBox(), mat, this.n);
    im.instanceMatrix = new THREE.InstancedBufferAttribute(this.M.out(), 16);
    im.instanceColor = new THREE.InstancedBufferAttribute(this.C.out(), 3);
    im.computeBoundingSphere(); im.computeBoundingBox && im.computeBoundingBox();
    return im;
  }
}

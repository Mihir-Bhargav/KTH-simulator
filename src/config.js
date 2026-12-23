// Shared constants and projection. World: x = east (m), z = south (m), y = up.
export const LAT0 = 59.3472, LON0 = 18.0685;
export const MX = 111320 * Math.cos(LAT0 * Math.PI / 180), MY = 110574;
export const proj = (lat, lon) => [(lon - LON0) * MX, -(lat - LAT0) * MY]; // -> [x, z]
export const FLOOR = 3.4;   // storey height (m)
export const BAY = 3.4;     // window bay width (m)

export function hash(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
export function rng(seed) { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }

export function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function polyArea(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]); return a / 2; }

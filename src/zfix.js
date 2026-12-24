// Faces that lie in exactly the same plane fight over the depth buffer and flash as you walk past (window trim on wall trim,
// bands on brick, two boxes of a bench or sign). Rather than hunting each one down, give every pair a fixed winner:
//  1. between materials: trim draws over walls, instanced trim over merged trim (polygon offset);
//  2. within one merged mesh: parts of different colour are nudged a few millimetres apart along their normals.
const RANK = { 'bld:trim': 1, trim: 1, 'bld:i:trimS': 2, 'bld:i:trim': 3, misc: 1 };

export function separateCoplanar(scene) {
  const done = new Set();
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m || done.has(m) || !m.isMeshStandardMaterial) continue;
      const name = o.name || m.name || '', rank = RANK[name] ?? RANK[m.name] ?? 0;
      if (!rank && !/^bld:|^roof/.test(name)) continue;
      done.add(m);
      if (rank) { m.polygonOffset = true; m.polygonOffsetFactor = -rank; m.polygonOffsetUnits = -4 * rank; }
      if (!m.vertexColors || m.alphaTest > 0 || m.transparent) continue;
      const compile = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.onBeforeCompile = (sh, r) => {
        compile.call(m, sh, r);
        sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', 'transformed += normalize(objectNormal) * fract(dot(color.rgb, vec3(12.9, 78.2, 37.7))) * 0.006;\n#include <project_vertex>');
      };
      m.customProgramCacheKey = () => key + ':zfix';
      m.needsUpdate = true;
    }
  });
  return done.size;
}

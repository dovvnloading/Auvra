import type { KitSurface } from './kit';

/** Each vertex's normal: the normals of the triangles around it, weighted by their size. */
export const vertexNormals = (surface: KitSurface, positions: Float32Array, vertexCount: number, out: Float32Array = new Float32Array(vertexCount * 3)): Float32Array => {
  out.fill(0);
  const { corners, triangles } = surface;
  for (let at = 0; at < triangles.length; at += 3) {
    const a = corners[triangles[at]] * 3;
    const b = corners[triangles[at + 1]] * 3;
    const c = corners[triangles[at + 2]] * 3;
    const abx = positions[b] - positions[a];
    const aby = positions[b + 1] - positions[a + 1];
    const abz = positions[b + 2] - positions[a + 2];
    const acx = positions[c] - positions[a];
    const acy = positions[c + 1] - positions[a + 1];
    const acz = positions[c + 2] - positions[a + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    for (const vertex of [a, b, c]) {
      out[vertex] += nx;
      out[vertex + 1] += ny;
      out[vertex + 2] += nz;
    }
  }
  for (let at = 0; at < vertexCount * 3; at += 3) {
    const length = Math.hypot(out[at], out[at + 1], out[at + 2]);
    if (length > 0) {
      out[at] /= length;
      out[at + 1] /= length;
      out[at + 2] /= length;
    } else {
      out[at + 1] = 1;
    }
  }
  return out;
};

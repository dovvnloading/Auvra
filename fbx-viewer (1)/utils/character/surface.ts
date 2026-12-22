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
  for (const [vertex, to, share] of surface.leans ?? []) {
    const lean = [0, 1, 2].map((axis) => out[vertex * 3 + axis] * (1 - share) + out[to * 3 + axis] * share);
    const length = Math.hypot(...lean) || 1;
    lean.forEach((value, axis) => { out[vertex * 3 + axis] = value / length; });
  }
  return out;
};

/** Which way u grows along the surface at each corner, square to the corner's normal, and in the fourth number which side up the picture is on: what pictures of directions are read against. */
export const cornerTangents = (surface: KitSurface, positions: Float32Array, normals: Float32Array, out: Float32Array = new Float32Array(surface.corners.length * 4)): Float32Array => {
  const { corners, triangles, uvs } = surface;
  const along = new Float32Array(corners.length * 3);
  const down = new Float32Array(corners.length * 3);
  for (let at = 0; at < triangles.length; at += 3) {
    const [a, b, c] = [triangles[at], triangles[at + 1], triangles[at + 2]];
    const u1 = uvs[b * 2] - uvs[a * 2];
    const v1 = uvs[b * 2 + 1] - uvs[a * 2 + 1];
    const u2 = uvs[c * 2] - uvs[a * 2];
    const v2 = uvs[c * 2 + 1] - uvs[a * 2 + 1];
    const side = Math.sign(u1 * v2 - u2 * v1);
    for (let axis = 0; axis < 3; axis += 1) {
      const from = positions[corners[a] * 3 + axis];
      const e1 = positions[corners[b] * 3 + axis] - from;
      const e2 = positions[corners[c] * 3 + axis] - from;
      for (const corner of [a, b, c]) {
        along[corner * 3 + axis] += (e1 * v2 - e2 * v1) * side;
        down[corner * 3 + axis] += (e2 * u1 - e1 * u2) * side;
      }
    }
  }
  for (let corner = 0; corner < corners.length; corner += 1) {
    const at = corner * 3;
    const normal = corners[corner] * 3;
    const [nx, ny, nz] = [normals[normal], normals[normal + 1], normals[normal + 2]];
    const into = along[at] * nx + along[at + 1] * ny + along[at + 2] * nz;
    let x = along[at] - nx * into;
    let y = along[at + 1] - ny * into;
    let z = along[at + 2] - nz * into;
    let length = Math.hypot(x, y, z);
    if (!(length > 1e-9)) {
      // No picture is laid along it: any direction square to the normal.
      [x, y, z] = Math.abs(ny) < 0.9 ? [nz, 0, -nx] : [0, -nz, ny];
      length = Math.hypot(x, y, z) || 1;
    }
    out[corner * 4] = x / length;
    out[corner * 4 + 1] = y / length;
    out[corner * 4 + 2] = z / length;
    // Up a picture is against v, as v runs down from its top.
    const upX = ny * z - nz * y;
    const upY = nz * x - nx * z;
    const upZ = nx * y - ny * x;
    out[corner * 4 + 3] = upX * down[at] + upY * down[at + 1] + upZ * down[at + 2] > 0 ? -1 : 1;
  }
  return out;
};

/** Where the eyes' texture positions put the middle of each iris (left, then right), and an iris's radius there. */
export const EYE_MIDDLES: readonly [number, number, number, number] = [0.293, 0.709, 0.707, 0.297];
export const IRIS_SIZE = 0.113;

/**
 * Bends the eyes' normals over the iris into the clear dome that covers a real one, so light glints off it as off a
 * drop of water. The mesh has only the iris behind it, which is a shallow dish. `normals` are the mesh's own.
 */
export const domeEyeNormals = (surface: KitSurface, positions: Float32Array, normals: Float32Array): void => {
  const { corners, uvs } = surface;
  for (let eye = 0; eye < 4; eye += 2) {
    const away = new Map<number, number>();
    for (let corner = 0; corner < corners.length; corner += 1) {
      const reach = Math.hypot(uvs[corner * 2] - EYE_MIDDLES[eye], uvs[corner * 2 + 1] - EYE_MIDDLES[eye + 1]) / IRIS_SIZE;
      if (reach < 1.7) away.set(corners[corner], reach);
    }
    // The way the eye looks, and the middle of its iris.
    const axis = [0, 0, 0];
    const middle = [0, 0, 0];
    let count = 0;
    for (const [vertex, reach] of away) {
      if (reach > 1.12) for (let at = 0; at < 3; at += 1) axis[at] += normals[vertex * 3 + at];
      if (reach < 0.5) {
        for (let at = 0; at < 3; at += 1) middle[at] += positions[vertex * 3 + at];
        count += 1;
      }
    }
    const length = Math.hypot(...axis);
    if (!count || !(length > 0)) continue;
    for (let at = 0; at < 3; at += 1) {
      axis[at] /= length;
      middle[at] /= count;
    }
    for (const [vertex, reach] of away) {
      if (reach >= 1.2) continue;
      const out = [0, 1, 2].map((at) => positions[vertex * 3 + at] - middle[at]);
      const forward = out[0] * axis[0] + out[1] * axis[1] + out[2] * axis[2];
      const side = out.map((value, at) => value - axis[at] * forward);
      const sideLength = Math.hypot(...side);
      // A dome's normal leans out by how far across it a point is.
      const lean = Math.min(0.72, 0.62 * reach);
      const straight = Math.sqrt(1 - lean * lean);
      const share = Math.min(1, Math.max(0, (1.2 - reach) / 0.22));
      const bent = [0, 1, 2].map((at) => {
        const dome = axis[at] * straight + (sideLength > 1e-9 ? (side[at] / sideLength) * lean : 0);
        return normals[vertex * 3 + at] * (1 - share) + dome * share;
      });
      const bentLength = Math.hypot(...bent) || 1;
      for (let at = 0; at < 3; at += 1) normals[vertex * 3 + at] = bent[at] / bentLength;
    }
  }
};

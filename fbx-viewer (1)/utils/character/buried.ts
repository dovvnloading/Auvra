import type { KitSurface } from './kit';
import { vertexNormals } from './surface';

/**
 * What nobody can see of a dressed character: skin under a sleeve, a shirt tucked into trousers. Drawn in full it is only
 * wasted, but once each layer has lost most of its points one comes through another, so light models leave it out.
 */

export interface Layer {
  surface: KitSurface;
  vertexCount: number;
  /** In decimetres. */
  positions: Float32Array;
  /** Whether it hides what is under it. */
  covers: boolean;
}

/** Cloth farther off than this is not over a point but beside it (decimetres). */
const REACH = 0.6;
/** Nearer than this it is the point's own. */
const OWN = 0.01;
/** Cloth and its lining are no thicker than this together: the outside of something farther off is a view of it. */
const LINED = 0.25;
/** How far to the side the four looks beside the one straight out go. */
const ASIDE = 1.9;

/** Triangles by the cells they are in, to look for the few near a point. */
class Cells {
  private readonly cells = new Map<number, number[]>();
  private readonly corners: number[] = [];

  private static keyOf(x: number, y: number, z: number): number {
    return ((x + 128) * 256 + y + 128) * 256 + z + 128;
  }

  add({ surface: { corners, triangles }, positions }: Layer): void {
    for (let at = 0; at < triangles.length; at += 3) {
      const first = this.corners.length;
      for (let corner = 0; corner < 3; corner += 1) {
        const vertex = corners[triangles[at + corner]] * 3;
        this.corners.push(positions[vertex], positions[vertex + 1], positions[vertex + 2]);
      }
      const span = [0, 1, 2].map((axis) => {
        const along = [0, 3, 6].map((corner) => this.corners[first + corner + axis]);
        return [Math.floor(Math.min(...along) / REACH), Math.floor(Math.max(...along) / REACH)];
      });
      for (let x = span[0][0]; x <= span[0][1]; x += 1) for (let y = span[1][0]; y <= span[1][1]; y += 1) for (let z = span[2][0]; z <= span[2][1]; z += 1) {
        const key = Cells.keyOf(x, y, z);
        const held = this.cells.get(key);
        if (held) held.push(first);
        else this.cells.set(key, [first]);
      }
    }
  }

  /** Whether a look from a place, along a way of length 1, ends on the inside of something before it meets the outside of anything else. */
  covered(x: number, y: number, z: number, wayX: number, wayY: number, wayZ: number): boolean {
    let inside = Infinity;
    let outside = Infinity;
    const [fromX, toX, fromY, toY, fromZ, toZ] = [x, x + wayX * REACH, y, y + wayY * REACH, z, z + wayZ * REACH].map((value) => Math.floor(value / REACH));
    for (let cellX = Math.min(fromX, toX); cellX <= Math.max(fromX, toX); cellX += 1) {
      for (let cellY = Math.min(fromY, toY); cellY <= Math.max(fromY, toY); cellY += 1) {
        for (let cellZ = Math.min(fromZ, toZ); cellZ <= Math.max(fromZ, toZ); cellZ += 1) {
          for (const first of this.cells.get(Cells.keyOf(cellX, cellY, cellZ)) ?? []) {
            const all = this.corners;
            const [ax, ay, az] = [all[first], all[first + 1], all[first + 2]];
            const [ux, uy, uz] = [all[first + 3] - ax, all[first + 4] - ay, all[first + 5] - az];
            const [vx, vy, vz] = [all[first + 6] - ax, all[first + 7] - ay, all[first + 8] - az];
            const [px, py, pz] = [wayY * vz - wayZ * vy, wayZ * vx - wayX * vz, wayX * vy - wayY * vx];
            const facing = ux * px + uy * py + uz * pz;
            if (Math.abs(facing) < 1e-9) continue;
            const [sx, sy, sz] = [x - ax, y - ay, z - az];
            const u = (sx * px + sy * py + sz * pz) / facing;
            if (u < 0 || u > 1) continue;
            const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
            const v = (wayX * qx + wayY * qy + wayZ * qz) / facing;
            if (v < 0 || u + v > 1) continue;
            const far = (vx * qx + vy * qy + vz * qz) / facing;
            if (far < OWN || far > REACH) continue;
            // Met from behind, a triangle's way out goes along with the look.
            if (facing < 0) inside = Math.min(inside, far);
            else outside = Math.min(outside, far);
          }
        }
      }
    }
    return inside <= REACH && inside - outside <= LINED;
  }
}

/** The least of some values at each vertex and at those it shares a triangle with. */
const lowestAround = ({ corners, triangles }: KitSurface, values: Float32Array): Float32Array => {
  const out = Float32Array.from(values);
  for (let at = 0; at < triangles.length; at += 3) {
    const three = [0, 1, 2].map((corner) => corners[triangles[at + corner]]);
    const least = Math.min(...three.map((vertex) => values[vertex]));
    for (const vertex of three) out[vertex] = Math.min(out[vertex], least);
  }
  return out;
};

/** What cloth over a layer leaves of it to be seen. */
export interface Buried {
  /** Which of its points are covered whichever way they are looked at. */
  hidden: Uint8Array;
  /** How far to move its places to have what is all but covered `by` farther in (decimetres), and what is less covered less. */
  inward: (by: number) => Float32Array;
}

export const buriedUnder = (layers: readonly Layer[]): Buried[] => {
  const cloth = new Cells();
  for (const layer of layers) if (layer.covers) cloth.add(layer);
  return layers.map(({ surface, vertexCount, positions }) => {
    const normals = vertexNormals(surface, positions, vertexCount);
    const hidden = new Uint8Array(vertexCount);
    const shares = new Float32Array(vertexCount);
    for (let vertex = 0; vertex < vertexCount; vertex += 1) {
      const at = vertex * 3;
      const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]];
      const [nx, ny, nz] = [normals[at], normals[at + 1], normals[at + 2]];
      if (!cloth.covered(x, y, z, nx, ny, nz)) continue;
      // Two ways across the look straight out.
      const [hx, hy, hz] = Math.abs(ny) < 0.8 ? [nz, 0, -nx] : [0, -nz, ny];
      const long = Math.hypot(hx, hy, hz) || 1;
      const [ax, ay, az] = [hx / long, hy / long, hz / long];
      const [bx, by, bz] = [ny * az - nz * ay, nz * ax - nx * az, nx * ay - ny * ax];
      const length = Math.hypot(1, ASIDE);
      const looks = [[ASIDE, 0], [-ASIDE, 0], [0, ASIDE], [0, -ASIDE]].filter(([a, b]) => cloth.covered(
        x, y, z, (nx + ax * a + bx * b) / length, (ny + ay * a + by * b) / length, (nz + az * a + bz * b) / length,
      )).length;
      shares[vertex] = looks / 4;
    }
    // Once there are few points an edge over it may lie farther back, so what is beside a point that is seen is kept.
    const covered = lowestAround(surface, shares);
    for (let vertex = 0; vertex < vertexCount; vertex += 1) hidden[vertex] = Number(covered[vertex] === 1);
    return {
      hidden,
      inward: (by) => normals.map((value, at) => -value * by * shares[Math.floor(at / 3)]),
    };
  });
};

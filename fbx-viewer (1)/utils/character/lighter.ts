import { MeshoptSimplifier } from 'meshoptimizer';

/** Meshes with fewer triangles, for characters seen from farther off. */

/** What a mesh to be simplified is, three numbers to a place and a normal and two to a place in its pictures. */
export interface Surface {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Where shapes of the face take its points, which it has to have the points for: how far each moves them, three numbers to a point. */
  moves?: readonly Float32Array[];
  /** And where poses of the body take them, so that knees and elbows keep the points to bend with. */
  bends?: readonly Float32Array[];
  /** Which points stay, where another mesh goes on. */
  fixed?: Uint8Array;
}

/** What a change of a place in the pictures, of a normal, and of where a shape of the face or a pose takes a point weigh against one of the surface as large as the mesh. */
const PICTURE_WEIGHT = 1.5;
const NORMAL_WEIGHT = 0.4;
const MOVE_WEIGHT = 2;
const BEND_WEIGHT = 1.5;
/** How far the surface may go, as a share of the mesh's size, before there are more triangles than asked for instead. */
const FARTHEST = 0.12;

/** Resolves once meshes can be simplified. */
export const simplifierReady: Promise<void> = MeshoptSimplifier.ready;

/** `triangles` brought down to about `wanted`, on the same points. */
export const simplified = (triangles: Uint32Array, { positions, normals, uvs, moves = [], bends = [], fixed }: Surface, wanted: number): Uint32Array => {
  if (wanted * 3 >= triangles.length) return triangles;
  const count = positions.length / 3;
  const size = MeshoptSimplifier.getScale(positions, 3) || 1;
  const taken = [...moves, ...bends];
  const stride = 5 + taken.length * 3;
  const values = new Float32Array(count * stride);
  for (let point = 0; point < count; point += 1) {
    const at = point * stride;
    values[at] = uvs[point * 2];
    values[at + 1] = uvs[point * 2 + 1];
    values.set(normals.subarray(point * 3, point * 3 + 3), at + 2);
    taken.forEach((move, index) => {
      for (let axis = 0; axis < 3; axis += 1) values[at + 5 + index * 3 + axis] = move[point * 3 + axis] / size;
    });
  }
  const weights = [PICTURE_WEIGHT, PICTURE_WEIGHT, NORMAL_WEIGHT, NORMAL_WEIGHT, NORMAL_WEIGHT, ...taken.flatMap((_, index) => Array.from({ length: 3 }, () => (index < moves.length ? MOVE_WEIGHT : BEND_WEIGHT)))];
  return MeshoptSimplifier.simplifyWithAttributes(triangles, positions, 3, values, stride, weights, fixed ?? null, wanted * 3, FARTHEST)[0];
};

/** Fewer locks, wider for it. */
export interface FewerLocks {
  triangles: Uint16Array | Uint32Array;
  /** The locks' points as they are now, each lock drawn out sideways. */
  wider: (positions: Float32Array) => Float32Array;
}

/** No lock is drawn wider than this many times what it was: they would show as strips. */
const WIDEST = 2.4;
/** Those kept are taken from so many times as many, the outermost. */
const OUTER = 2;

/**
 * About a `share` of a style's locks, so much wider that they cover nearly as much. They are taken evenly from the outer
 * ones, which come last: those deep in it get little light, and would be holes with fewer over them.
 * Locks are rows of two points, the left and the right, one lock's after another's, with two triangles between rows.
 */
export const fewerLocks = (triangles: Uint16Array | Uint32Array, share: number): FewerLocks => {
  const width = Math.min(WIDEST, (1 / Math.max(0.01, share)) ** 0.7);
  const locks: number[][] = [];
  let next = -1;
  for (let at = 0; at < triangles.length; at += 6) {
    const rows = triangles.subarray(at, at + 6);
    const first = Math.min(...rows);
    if (first !== next) locks.push([]);
    next = first + 2;
    locks[locks.length - 1].push(...rows);
  }
  const from = Math.min(1, share * OUTER);
  const outer = locks.slice(Math.floor(locks.length * (1 - from)));
  const each = share / from;
  const kept = outer.filter((_, lock) => Math.floor((lock + 1) * each) > Math.floor(lock * each)).flat();
  return {
    triangles: Uint32Array.from(kept),
    wider: (positions) => {
      const out = new Float32Array(positions);
      for (let at = 0; at < out.length; at += 6) {
        for (let axis = 0; axis < 3; axis += 1) {
          const left = positions[at + axis];
          const right = positions[at + 3 + axis];
          const middle = (left + right) / 2;
          out[at + axis] = middle + (left - middle) * width;
          out[at + 3 + axis] = middle + (right - middle) * width;
        }
      }
      return out;
    },
  };
};

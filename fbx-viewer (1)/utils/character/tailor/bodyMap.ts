import type { TailorsKit } from './layers';
import { SurfaceFinder } from './finder';
import type { Vector } from '../vectors';

/** Where the joints cloth hangs round are on a body: of the left side; the right's are across from them. */
export interface Joints { shoulder: Vector; elbow: Vector; wrist: Vector; hip: Vector; knee: Vector; ankle: Vector; neck: Vector }

/** What the tailor knows of the kit's body: its skin without head, hands and feet, and what each of its vertices is part of. */
export interface BodyMap {
  /** The skin's triangles, three body vertices each: from the ankles to under the chin. */
  triangles: Uint32Array;
  /** The same with the feet, which cloth that comes down to them lies on. */
  footed: Uint32Array;
  /** How much of each body vertex moves with an arm, 0 to 1: below 0 on the right. */
  arm: Float32Array;
  joints: Joints;
  /** How far down an arm or a leg each body vertex is, as the kit's own body has it: `downArm` for one, heights for the other. */
  down: Float32Array;
  /** The kit's own body as cloth is laid out on it, and its skin. */
  even: Float32Array;
  skin: SurfaceFinder;
  /** The body vertices cloth runs straight over: those its skin is so finely made of. */
  dense: Uint8Array;
  /** The same for cloth that hangs round both legs as one: it runs straight across between them too. */
  whole: Pick<BodyMap, 'even' | 'skin' | 'dense'>;
}

/** The skin is looked at this far off, in decimetres. */
export const SKIN_REACH = 0.6;
const HEAD_FROM = 6.5;
const FEET_FROM = -7.9;

export const jointsOf = (kit: TailorsKit, places: Float32Array): Joints => {
  const start = (name: string): Vector => {
    const { head } = kit.bones.find((bone) => bone.name === name)!;
    const sum: Vector = [0, 0, 0];
    for (const vertex of head) for (let axis = 0; axis < 3; axis += 1) sum[axis] += places[vertex * 3 + axis] / head.length;
    return sum;
  };
  return { shoulder: start('LeftArm'), elbow: start('LeftForeArm'), wrist: start('LeftHand'), hip: start('LeftUpLeg'), knee: start('LeftLeg'), ankle: start('LeftFoot'), neck: start('Neck') };
};

/** Skin whose edges are shorter than this, in decimetres, is a detail. */
const DENSE = 0.105;

const denseIn = (triangles: ArrayLike<number>, places: ArrayLike<number>, count: number): Uint8Array => {
  const [lengths, edges] = [new Float32Array(count), new Uint16Array(count)];
  for (let at = 0; at < triangles.length; at += 1) {
    const [one, other] = [triangles[at], triangles[at % 3 === 2 ? at - 2 : at + 1]];
    lengths[one] += Math.hypot(places[one * 3] - places[other * 3], places[one * 3 + 1] - places[other * 3 + 1], places[one * 3 + 2] - places[other * 3 + 2]);
    edges[one] += 1;
  }
  return Uint8Array.from(lengths, (length, vertex) => (edges[vertex] && length / edges[vertex] < DENSE ? 1 : 0));
};

/** A body with its small bumps and hollows evened out, as cloth runs over it. */
export const evenedOut = (triangles: ArrayLike<number>, places: Float32Array, dense: Uint8Array): Float32Array => {
  const out = places.slice();
  const degree = new Uint16Array(places.length / 3);
  const sums = new Float32Array(places.length);
  for (let at = 0; at < triangles.length; at += 1) degree[triangles[at]] += 2;
  for (let round = 0; round < 14; round += 1) {
    sums.fill(0);
    for (let at = 0; at < triangles.length; at += 3) {
      for (let corner = 0; corner < 3; corner += 1) {
        const [one, next, last] = [triangles[at + corner] * 3, triangles[at + (corner + 1) % 3] * 3, triangles[at + (corner + 2) % 3] * 3];
        for (let axis = 0; axis < 3; axis += 1) sums[one + axis] += out[next + axis] + out[last + axis];
      }
    }
    // In and out again by turns, so that nothing grows thinner.
    const by = round % 2 ? -0.52 : 0.5;
    for (let vertex = 0; vertex < degree.length; vertex += 1) {
      if (!degree[vertex]) continue;
      for (let axis = vertex * 3; axis < vertex * 3 + 3; axis += 1) out[axis] += (sums[axis] / degree[vertex] - out[axis]) * by;
    }
  }
  // Over what is finely made cloth is drawn tight, like a skin on a drum.
  const inside: number[] = [];
  for (let at = 0; at < triangles.length; at += 3) if (dense[triangles[at]] || dense[triangles[at + 1]] || dense[triangles[at + 2]]) inside.push(triangles[at], triangles[at + 1], triangles[at + 2]);
  for (let round = 0; round < 90; round += 1) {
    for (const vertex of inside) sums.fill(0, vertex * 3, vertex * 3 + 3);
    for (let at = 0; at < inside.length; at += 3) {
      for (let corner = 0; corner < 3; corner += 1) {
        const [one, next, last] = [inside[at + corner], inside[at + (corner + 1) % 3] * 3, inside[at + (corner + 2) % 3] * 3];
        if (dense[one]) for (let axis = 0; axis < 3; axis += 1) sums[one * 3 + axis] += out[next + axis] + out[last + axis];
      }
    }
    for (let vertex = 0; vertex < degree.length; vertex += 1) {
      if (dense[vertex] && degree[vertex]) for (let axis = vertex * 3; axis < vertex * 3 + 3; axis += 1) out[axis] += (sums[axis] / degree[vertex] - out[axis]) * 0.9;
    }
  }
  return out;
};

const maps = new WeakMap<TailorsKit, BodyMap>();

export const bodyMapOf = (kit: TailorsKit): BodyMap => {
  const known = maps.get(kit);
  if (known) return known;
  const { corners, triangles: faces } = kit.body;
  const base = kit.basePositions;
  const named = (pattern: RegExp) => new Set(kit.bones.flatMap(({ name }, bone) => (pattern.test(name) ? [bone] : [])));
  const [left, right, hands] = [named(/^Left(Arm|ForeArm|Hand)/), named(/^Right(Arm|ForeArm|Hand)/), named(/Hand/)];
  const arm = new Float32Array(kit.bodyVertexCount);
  const hand = new Float32Array(kit.bodyVertexCount);
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
      const share = kit.weightValues[slot] / 255;
      if (left.has(kit.weightBones[slot])) arm[vertex] += share;
      if (right.has(kit.weightBones[slot])) arm[vertex] -= share;
      if (hands.has(kit.weightBones[slot])) hand[vertex] += share;
    }
  }
  const kept: number[] = [];
  const feet: number[] = [];
  for (let at = 0; at < faces.length; at += 3) {
    const on = [corners[faces[at]], corners[faces[at + 1]], corners[faces[at + 2]]];
    const height = Math.max(...on.map((vertex) => base[vertex * 3 + 1]));
    if (height > HEAD_FROM || on.some((vertex) => hand[vertex] > 0.9)) continue;
    (height < FEET_FROM ? feet : kept).push(...on);
  }
  const dense = denseIn(kept, base, kit.bodyVertexCount);
  const even = evenedOut(kept, base, dense);
  const joints = jointsOf(kit, base);
  const down = Float32Array.from({ length: kit.bodyVertexCount }, (_, vertex) => {
    const place = [base[vertex * 3], base[vertex * 3 + 1], base[vertex * 3 + 2]] as Vector;
    return Math.abs(arm[vertex]) > 0.3 ? downArm(joints, place, Math.sign(arm[vertex])) : -place[1];
  });
  const across = dense.map((is, vertex) => (is || (Math.abs(base[vertex * 3]) < 0.5 && base[vertex * 3 + 1] < 1.5 && base[vertex * 3 + 1] > -1 && base[vertex * 3 + 2] < 0.6) ? 1 : 0));
  const spanned = evenedOut(kept, base, across);
  const map: BodyMap = {
    triangles: Uint32Array.from(kept), footed: Uint32Array.from([...kept, ...feet]), arm, down, joints, even, dense, skin: new SurfaceFinder(even, kept, SKIN_REACH / 2),
    whole: { even: spanned, dense: across, skin: new SurfaceFinder(spanned, kept, SKIN_REACH / 2) },
  };
  maps.set(kit, map);
  return map;
};

/** How far down the arm a place is, in decimetres from the shoulder joint; `side` is 1 on the left and -1 on the right. */
export const downArm = ({ shoulder, elbow, wrist }: Joints, [x, y, z]: Vector, side: number): number => {
  const along = (from: Vector, to: Vector): { far: number; off: number; length: number } => {
    const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(dx, dy, dz);
    const [px, py, pz] = [x * side - from[0], y - from[1], z - from[2]];
    const far = (px * dx + py * dy + pz * dz) / length;
    const held = Math.max(0, Math.min(length, far));
    return { far, off: Math.hypot(px - (dx * held) / length, py - (dy * held) / length, pz - (dz * held) / length), length };
  };
  const [upper, lower] = [along(shoulder, elbow), along(elbow, wrist)];
  return upper.off <= lower.off ? Math.min(upper.far, upper.length) : upper.length + Math.max(0, lower.far);
};

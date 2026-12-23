import { vertexNormals } from '../surface';
import { cross, minus, unit, type Vector } from '../vectors';
import { SKIN_REACH, bodyMapOf, evenedOut, jointsOf, type Joints } from './bodyMap';
import { ClothMesh } from './clothMesh';
import type { CutCloth, OnBody } from './cutting';
import { drape, type ClothFeel } from './drape';
import { SurfaceFinder } from './finder';
import { Hang, type Frame } from './hang';
import type { Solid, TailorsKit } from './layers';

/** How loose cloth is on a part of the body, going along it: how far off the skin it stands, in decimetres, and how much of what is above it hangs on a decimetre further, 0 to 1. */
export interface Loose { ease: (along: number) => number; falls: (along: number) => number }

/** How a garment sits, given how it was cut. Heights and lengths are those of the kit's own body, whatever body it is worn on. */
export interface Sits {
  /** Along the trunk and the legs, by height; along an arm, by how far down it. */
  trunk: Loose;
  legs: Loose;
  arms: Loose;
  /** How far below the body the cloth between the legs hangs. */
  drop: number;
  /** How far off the skin it is where it lies closest. */
  off: number;
  feel: ClothFeel;
  /** How firmly a vertex is held where it was cut to be, how much longer the cloth there is than the body, and how much tighter it runs round it. */
  held: (vertex: number) => number;
  slack: (vertex: number) => number;
  tight: (vertex: number) => number;
  steps: number;
  /** It hangs round the trunk alone, legs and all, as a shirt does and trousers do not. */
  whole?: boolean;
  /** Its hems go round the shoes, not into them. */
  overShoes?: boolean;
  /** How deep the folds are that loose cloth lies in, in decimetres. */
  folds?: number;
  /** Folds cloth that hangs free falls in: how many all round, and how deep at each height. */
  waves?: { count: number; deep: (y: number) => number };
}

const smooth = (value: number, from: number, to: number): number => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};
const CROTCH = -0.42;
/** Between these heights cloth goes from hanging round the trunk to hanging round a leg. */
const LEGS_FROM = 0.25;
const LEGS_WHOLE = -0.95;
/** Rows of heights round the hips, so far apart from here up. */
const [LEVEL_FROM, LEVEL, LEVELS] = [-0.4, 0.2, 12];
/** Cloth that comes down farther than this lies on the feet. */
const TO_THE_FEET = -6;
/** So far below a hem, in decimetres, the shoe still counts towards how wide it is. */
const HEM_ROOM = 0.1;
const NO_UVS = new Float32Array(0);
/** So many edges apart, cloth is kept from being folded together. */
const BOWED = 3;
/** Where on each triangle of the skin it is looked at. */
const SAMPLES: readonly Vector[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]];

/** A number from -1 to 1 that runs smoothly from place to place, much the same a little way off. */
const wander = (x: number, y: number, z: number): number => {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [x - i, y - j, z - k].map((share) => share * share * (3 - 2 * share));
  let sum = 0;
  for (let corner = 0; corner < 8; corner += 1) {
    const [a, b, c] = [corner & 1, (corner >> 1) & 1, corner >> 2];
    const seed = Math.sin((i + a) * 127.1 + (j + b) * 311.7 + (k + c) * 74.7) * 43758.5453;
    sum += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * (seed - Math.floor(seed));
  }
  return sum * 2 - 1;
};
/** Ridges with hollows between them, sharper above than below, as folds are. */
const ridged = (value: number): number => 1 - 2.6 * Math.abs(value);

/** How cloth that is loose lies in folds at a place, about -1 to 1: down the trunk and the legs, and across a limb where it bends or the cloth is pushed together. */
const foldAt = (spot: OnBody, own: Joints, whole = false): number => {
  const { z, sleeve, down } = spot;
  const y = whole ? Math.max(spot.y, -0.6) : spot.y;
  const x = spot.right ? -spot.x : spot.x;
  if (sleeve > 0) {
    const elbow = Math.hypot(...minus(own.elbow, own.shoulder));
    const bent = Math.exp(-(((down - elbow) / 0.75) ** 2));
    const pushed = smooth(down, 3.2, 4.2);
    const across = ridged(wander(spot.front * 0.7 + 7, down * 1.7 + spot.under * 0.9, x > 0 ? 3 : 11));
    const along = wander(spot.front * 1.4, down * 0.45, spot.under * 1.4 + (x > 0 ? 5 : 17));
    return across * Math.max(bent, pushed) + along * 0.7 * (1 - Math.max(bent, pushed));
  }
  if (y < -0.6) {
    const knee = Math.exp(-(((y - own.knee[1]) / 0.8) ** 2)) * (z < 0.1 ? 1 : 0.35);
    const foot = smooth(-y, 5.6, 7);
    const across = ridged(wander(x * 0.6 + (x > 0 ? 21 : 0), y * 1.5 + z * 0.5, z * 0.6 + 4));
    const along = wander(x * 1.5, y * 0.35, z * 1.5 + 8);
    return across * Math.max(knee, foot) + along * 0.6 * (1 - Math.max(knee, foot));
  }
  const waist = Math.exp(-(((y - 1.7) / 1.1) ** 2));
  const across = ridged(wander(x * 0.4 + 31, y * 1.5 - Math.abs(x) * 0.5, z * 0.4));
  const along = wander(x * 1.35 + 13, y * 0.3 + Math.abs(x) * 0.12, z * 1.35);
  return along * (1 - 0.6 * waist) + across * 0.75 * waist;
};

const mirrored = (side: number) => ([x, y, z]: Vector): Vector => [x * side, y, z];
const between = (from: Vector, to: Vector, share: number): Vector => [0, 1, 2].map((axis) => from[axis] + (to[axis] - from[axis]) * share) as Vector;

/** The directions of an arm at a place so far down it as the kit's own body has it: the elbow is rounded off. */
const armFrame = (own: Joints, { shoulder, elbow, wrist }: Joints, side: number) => {
  const [first, second] = [Math.hypot(...minus(own.elbow, own.shoulder)), Math.hypot(...minus(own.wrist, own.elbow))];
  const [upper, lower] = [unit(minus(elbow, shoulder)), unit(minus(wrist, elbow))];
  const turned = mirrored(side);
  return (along: number): Frame => {
    const way = unit(between(upper, lower, smooth(along, first - 0.6, first + 0.6)));
    const middle = along < first ? between(shoulder, elbow, along / first) : between(elbow, wrist, (along - first) / second);
    const across = unit(cross(way, [0, 0, 1]));
    return { middle: turned(middle), across: turned(across), out: turned(cross(across, way)) };
  };
};

/** The middle of a leg at a height of the kit's own body. */
const legFrame = (own: Joints, { hip, knee, ankle }: Joints, side: number) => {
  const turned = mirrored(side);
  return (along: number): Frame => {
    const y = -along;
    const middle = y > own.knee[1] ? between(hip, knee, Math.max(0, (own.hip[1] - y) / (own.hip[1] - own.knee[1]))) : between(knee, ankle, (own.knee[1] - y) / (own.knee[1] - own.ankle[1]));
    return { middle: turned(middle), across: [1, 0, 0], out: [0, 0, 1] };
  };
};

/** One surface made of several. */
const joined = (parts: readonly { places: ArrayLike<number>; normals: ArrayLike<number>; triangles: ArrayLike<number> }[]) => {
  const size = (of: 'places' | 'triangles') => parts.reduce((sum, part) => sum + part[of].length, 0);
  const all = { places: new Float32Array(size('places')), normals: new Float32Array(size('places')), triangles: new Uint32Array(size('triangles')) };
  let [first, from] = [0, 0];
  for (const { places, normals, triangles } of parts) {
    all.places.set(places, first * 3);
    all.normals.set(normals, first * 3);
    for (let at = 0; at < triangles.length; at += 1) all.triangles[from + at] = triangles[at] + first;
    first += places.length / 3;
    from += triangles.length;
  }
  return all;
};

/** Cloth put on a body and left to hang there, over the shoes it wears if it is cut to go over them: where each of its vertices is. */
export const putOn = (kit: TailorsKit, { mesh, spots, hanging }: CutCloth, places: Float32Array, sits: Sits, shoes: readonly Solid[] = []): Float32Array => {
  const { triangles: skin, footed, arm, down, dense, whole, joints: own } = bodyMapOf(kit);
  const joints = jointsOf(kit, places);
  const { count } = mesh;
  const even = evenedOut(skin, places, sits.whole ? whole.dense : dense);
  const normals = vertexNormals(kit.body, even, kit.bodyVertexCount);
  // How much higher each height round the hips is than on the kit's own body: hems hang level by it.
  const [rises, seen] = [new Float32Array(LEVELS), new Float32Array(LEVELS)];
  if (sits.whole) {
    for (const vertex of skin) {
      const row = Math.round((kit.basePositions[vertex * 3 + 1] - LEVEL_FROM) / LEVEL);
      if (row < 0 || row >= LEVELS || whole.dense[vertex] || Math.abs(arm[vertex]) > 0.1) continue;
      rises[row] += places[vertex * 3 + 1] - kit.basePositions[vertex * 3 + 1];
      seen[row] += 1;
    }
  }
  const levelAt = (y: number): number => {
    const row = Math.max(0, Math.min(LEVELS - 1.001, (y - LEVEL_FROM) / LEVEL));
    const [below, share] = [Math.floor(row), row - Math.floor(row)];
    return y + (rises[below] / seen[below]) * (1 - share) + (rises[below + 1] / seen[below + 1]) * share;
  };
  const at = new Float32Array(count * 3);
  const facing = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      for (let one = vertex * 3; one < vertex * 3 + 3; one += 1) {
        at[vertex * 3 + axis] += mesh.shares[one] * even[mesh.on[one] * 3 + axis];
        facing[vertex * 3 + axis] += mesh.shares[one] * normals[mesh.on[one] * 3 + axis];
      }
    }
    // A front runs straight down the middle of the body, however the muscles under it lie.
    const { x, y, right, sleeve } = spots[vertex];
    if (sleeve <= 0 && y > 0) at[vertex * 3] += ((right ? -x : x) - at[vertex * 3]) * (1 - smooth(x, 0.35, 1.2)) * smooth(y, 0, 0.6);
    if (sits.whole && sleeve <= 0 && y < 1.6) at[vertex * 3 + 1] += (levelAt(y) - at[vertex * 3 + 1]) * (1 - smooth(y, 0.6, 1.6));
  }

  // Where it would stand if it held its shape: round the trunk, each arm and each leg, blended where they meet.
  const top = Math.min(4.75, Math.max(...spots.map(({ sleeve, y }) => (sleeve <= 0 ? y : -9))));
  const low = Math.min(...spots.map(({ y, sleeve }) => (sleeve <= 0 ? y : 9)));
  let [front, back] = [-9, 9];
  for (const vertex of skin) {
    if (Math.abs(arm[vertex]) > 0.3 || -down[vertex] > top || -down[vertex] < low) continue;
    front = Math.max(front, even[vertex * 3 + 2]);
    back = Math.min(back, even[vertex * 3 + 2]);
  }
  const depth = (front + back) / 2;
  const trunk = new Hang(-top, Math.max(-low, 0.6), 0.15, 60, () => ({ middle: [0, 0, depth], across: [1, 0, 0], out: [0, 0, 1] }));
  const limbs = ([1, -1] as const).map((side) => ({
    arm: new Hang(0.2, 5, 0.15, 24, armFrame(own, joints, side)),
    leg: new Hang(-LEGS_FROM, 7.9, 0.15, 28, legFrame(own, joints, side)),
  }));
  const takeIn = (place: Vector, armShare: number, along: number, height: number) => {
    const limb = limbs[place[0] < 0 ? 1 : 0];
    if (armShare > 0.3) limb.arm.add(place, along);
    if (armShare < 0.5) {
      trunk.add([place[0], 0, place[2]], -height);
      limb.leg.add(place, -height);
    }
  };
  // The skin is taken in at more places than its vertices: closer together than the cloth's own.
  for (let triangle = 0; triangle < skin.length; triangle += 3) {
    const on = [skin[triangle], skin[triangle + 1], skin[triangle + 2]];
    for (const shares of SAMPLES) {
      const mean = (value: (vertex: number) => number) => shares[0] * value(on[0]) + shares[1] * value(on[1]) + shares[2] * value(on[2]);
      takeIn([0, 1, 2].map((axis) => mean((vertex) => even[vertex * 3 + axis])) as Vector, Math.abs(mean((vertex) => arm[vertex])), mean((vertex) => down[vertex]), mean((vertex) => kit.basePositions[vertex * 3 + 1]));
    }
  }
  // A hem is as wide as the shoe it falls on.
  const solids = sits.overShoes ? shoes : [];
  for (const { places: on, heights } of solids) {
    heights.forEach((height, vertex) => {
      if (height > low - HEM_ROOM) limbs[on[vertex * 3] < 0 ? 1 : 0].leg.add([on[vertex * 3], on[vertex * 3 + 1], on[vertex * 3 + 2]], -height);
    });
  }
  trunk.settle((along) => sits.trunk.ease(-along), (along) => sits.trunk.falls(-along));
  for (const { arm: sleeve, leg } of limbs) {
    sleeve.settle(sits.arms.ease, sits.arms.falls);
    leg.settle((along) => sits.legs.ease(-along), (along) => sits.legs.falls(-along));
  }
  /** How high a height of the kit's own body below the hips is on this one. */
  const heightOf = (y: number): number => {
    const [from, to] = y > own.knee[1] ? (['hip', 'knee'] as const) : (['knee', 'ankle'] as const);
    return joints[from][1] + ((joints[to][1] - joints[from][1]) * (own[from][1] - y)) / (own[from][1] - own[to][1]);
  };
  const cloth = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const free = hanging.get(vertex);
    if (free) {
      const from: Vector = [at[free.from * 3], 0, at[free.from * 3 + 2]];
      const [x, , z] = trunk.toward(from, -spots[free.from].y, -free.y);
      const turn = Math.atan2(z - depth, x) * (sits.waves?.count ?? 0) + 0.7;
      const by = 1 + ((sits.waves?.deep(free.y) ?? 0) * Math.sin(turn)) / (Math.hypot(x, z - depth) || 1);
      // It goes on down from the skin it hangs from.
      const height = at[free.from * 3 + 1] + heightOf(free.y) - heightOf(spots[free.from].y);
      cloth.set([x * by, height, depth + (z - depth) * by], vertex * 3);
      continue;
    }
    const place: Vector = [at[vertex * 3], at[vertex * 3 + 1], at[vertex * 3 + 2]];
    const { sleeve, right, y, down: along, x } = spots[vertex];
    const limb = limbs[right ? 1 : 0];
    let stands = place.map((value, axis) => value + facing[vertex * 3 + axis] * sits.off) as Vector;
    if (sleeve <= 0) {
      const [nearX, , nearZ] = trunk.place([place[0], 0, place[2]], -y);
      // Between the legs cloth faces down, not out: there it stays by the skin.
      const outward = Math.hypot(place[0], place[2] - depth) / (Math.hypot(nearX, nearZ - depth) || 1);
      const share = (1 - smooth(y, 4.0, 4.7)) * (sits.whole ? 1 : 1 - smooth(-y, -0.35, 0.2) * (1 - smooth(outward, 0.5, 0.85)));
      stands = between(stands, [nearX, place[1], nearZ], share);
      const onLeg = sits.whole ? 0 : smooth(-y, -LEGS_FROM, -LEGS_WHOLE) * smooth(x, 0, 0.45);
      if (onLeg > 0) {
        const hung = limb.leg.place(place, -y);
        stands = between(stands, [hung[0], place[1], hung[2]], onLeg);
      }
      if (sits.drop) stands[1] -= sits.drop * (1 - smooth(Math.hypot(x, (y - CROTCH) * 0.6), 0, 1.3));
    } else stands = between(stands, limb.arm.place(place, along), smooth(sleeve, 0.05, 0.7));
    cloth.set(stands, vertex * 3);
  }

  const edges = [...mesh.edges()];
  // Cloth lies on the body as it is without its smallest bumps.
  const touched = low < TO_THE_FEET ? footed : skin;
  const body = joined([{ places: even, normals, triangles: touched }, ...solids.map(({ places: on, triangles }) => ({
    places: on, triangles, normals: vertexNormals({ corners: Uint16Array.from({ length: on.length / 3 }, (_, vertex) => vertex), triangles, uvs: NO_UVS }, on, on.length / 3),
  }))]);
  const finder = new SurfaceFinder(body.places, body.triangles, SKIN_REACH / 2);
  const ends = Uint32Array.from(edges.flatMap(([edge]) => ClothMesh.ends(edge)));
  const folds = Uint32Array.from(edges.flatMap(([edge, on]) => {
    if (on.length !== 2) return [];
    const [a, b] = ClothMesh.ends(edge);
    return on.map((triangle) => [0, 1, 2].map((corner) => mesh.triangles[triangle + corner]).find((vertex) => vertex !== a && vertex !== b)!);
  }));
  const beside: number[][] = Array.from({ length: count }, () => []);
  for (let edge = 0; edge < ends.length; edge += 2) {
    beside[ends[edge]].push(ends[edge + 1]);
    beside[ends[edge + 1]].push(ends[edge]);
  }
  const bows = Uint32Array.from(beside.flatMap((ring, vertex) => {
    const seen = new Set([vertex, ...ring]);
    let edgeOfIt = ring;
    for (let step = 1; step < BOWED; step += 1) {
      edgeOfIt = [...new Set(edgeOfIt.flatMap((other) => beside[other]))].filter((other) => !seen.has(other));
      for (const other of edgeOfIt) seen.add(other);
    }
    // One in four of them is enough to hold it.
    return edgeOfIt.filter((other) => other > vertex && (other + vertex) % 4 === 0).flatMap((other) => [vertex, other]);
  }));
  // How far it stands from the skin runs smoothly from one part into the next; along the skin it stays where it was cut.
  const degree = new Uint8Array(count);
  // Cloth that hangs free has no skin to stand off from.
  const pairs = ends.filter((_, end) => !hanging.has(ends[end]) && !hanging.has(ends[end ^ 1]));
  for (const end of pairs) degree[end] += 1;
  const off = cloth.map((value, one) => value - at[one]);
  const straight = off.slice();
  for (let round = 0; round < 14; round += 1) {
    const sums = new Float32Array(count * 3);
    for (let edge = 0; edge < pairs.length; edge += 2) {
      for (let axis = 0; axis < 3; axis += 1) {
        sums[pairs[edge] * 3 + axis] += off[pairs[edge + 1] * 3 + axis];
        sums[pairs[edge + 1] * 3 + axis] += off[pairs[edge] * 3 + axis];
      }
    }
    for (let value = 0; value < off.length; value += 1) if (degree[Math.floor(value / 3)]) off[value] += (sums[value] / degree[Math.floor(value / 3)] - off[value]) * 0.5;
  }
  for (let value = 0; value < off.length; value += 1) {
    // What hangs round the hips as one is smooth as it is: there it spans the hollows between.
    const { sleeve, y } = spots[Math.floor(value / 3)];
    const spans = sits.whole && sleeve <= 0 ? 1 - smooth(y, 0.7, 1.9) : 0;
    off[value] += (straight[value] - off[value]) * spans;
    cloth[value] = at[value] + off[value];
  }
  if (sits.folds) {
    for (let vertex = 0; vertex < count; vertex += 1) {
      const spot = spots[vertex];
      const free = hanging.has(vertex);
      const loose = free ? 1 : Math.hypot(off[vertex * 3], off[vertex * 3 + 1], off[vertex * 3 + 2]) - sits.off;
      const deep = sits.folds * foldAt(spot, own, sits.whole) * smooth(loose, 0.02, 0.25) * (1 - Math.min(1, sits.held(vertex)));
      const way = free ? unit([cloth[vertex * 3], 0, cloth[vertex * 3 + 2] - depth]) : facing.subarray(vertex * 3, vertex * 3 + 3);
      for (let axis = 0; axis < 3; axis += 1) cloth[vertex * 3 + axis] += way[axis] * deep;
    }
  }
  const [slack, tight] = [sits.slack, sits.tight].map((of) => Float32Array.from({ length: count }, (_, vertex) => of(vertex)));
  const lengths = (pairs: Uint32Array): Float32Array => Float32Array.from({ length: pairs.length / 2 }, (_, pair) => {
    const [a, b] = [pairs[pair * 2], pairs[pair * 2 + 1]];
    const length = Math.hypot(...[0, 1, 2].map((axis) => cloth[a * 3 + axis] - cloth[b * 3 + axis]));
    // How much of it runs along the limb rather than round it.
    const [from, to] = [spots[a], spots[b]];
    const along = Math.min(1, ((from.sleeve > 0 && to.sleeve > 0 ? from.down - to.down : from.y - to.y) / (mesh.apart(a, b) || 1)) ** 2);
    return length * (1 + ((slack[a] + slack[b]) / 2) * along - ((tight[a] + tight[b]) / 2) * (1 - along));
  });
  // Cloth stays as long as it was cut, but for what it gives and what it was given over.
  const longer = Math.max(0, ...slack) * 2.5;
  drape({
    places: cloth,
    edges: { ends, rest: lengths(ends) },
    folds: { ends: folds, rest: lengths(folds) },
    bows: { ends: bows, rest: Float32Array.from({ length: bows.length / 2 }, (_, pair) => Math.hypot(...[0, 1, 2].map((axis) => cloth[bows[pair * 2] * 3 + axis] - cloth[bows[pair * 2 + 1] * 3 + axis]))) },
    feel: sits.feel,
    skin: { finder, ...body },
    off: new Float32Array(count).fill(sits.off),
    held: Float32Array.from({ length: count }, (_, vertex) => sits.held(vertex)),
    sags: Float32Array.from(spots, ({ sleeve, y }) => (sleeve > 0 ? 9 : 0.05 + 0.02 * Math.max(0, top - y) + 0.3 * Math.max(0, -y) + longer)),
    steps: sits.steps,
  });
  return cloth;
};

import { vertexNormals } from '../surface';
import { cross, dot, minus, plus, readAt, unit, type Vector } from '../vectors';
import { bodyMapOf, downArm } from './bodyMap';
import { ClothMesh } from './clothMesh';
import { farFrom, onBody, type CutCloth, type EdgeName, type OwnCloth, type PieceName, type SeamName } from './cutting';
import type { TailorsKit } from './layers';

/**
 * Gloves. They are cut from the skin of the hands itself, as finely as that is made: into a back and a palm, and a back
 * and a front for each finger, sewn together down their sides. Lengths are decimetres.
 */

/** Which part of the arms and hands is covered. */
interface HandPattern {
  /** How far down the arm they begin. */
  from: number;
  /** How much of each finger is covered, 0 to 1. */
  fingers: number;
}

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'] as const;
const SIDES = ['Left', 'Right'] as const;
/** Skin that moves with a finger by more than this is that finger's piece. */
const OWN = 0.6;
/** Where a finger with no cover ends, as a share of it from its knuckle; a thumb begins further back. */
const BARE = [0.46, 0.46, 0.46, 0.46, 0.56];

/** What the hands of the kit's own body are like, by body vertex. */
interface HandMap {
  /** The skin from above the elbows down, three body vertices a triangle. */
  triangles: number[];
  /** How far outside the seam it is: above 0 on the back of the hand and below on the palm. */
  back: Float32Array;
  /** By finger, the left hand's first: how much of it moves with that finger, and how far along the finger it is, 0 to 1. */
  own: Float32Array[];
  along: Float32Array[];
  /** Where it goes as cloth laid flat, across and down: with the hand, then with each finger. */
  flat: Float32Array[];
  /** How far across the back of the hand from its middle it is, towards the little finger. */
  across: Float32Array;
}

/** Which way a hand or a finger lies: along it, across it towards the little finger, and out of its back. */
interface Frame { at: Vector; along: Vector; across: Vector; out: Vector }

const maps = new WeakMap<TailorsKit, HandMap>();

const handMapOf = (kit: TailorsKit): HandMap => {
  const known = maps.get(kit);
  if (known) return known;
  const { bones, basePositions: base, bodyVertexCount: count, weightBones, weightValues, body } = kit;
  const { arm, joints } = bodyMapOf(kit);
  const numbers = new Map(bones.map(({ name }, bone) => [name, bone]));
  const middleOf = (vertices: Uint16Array): Vector => [...vertices].reduce<Vector>((sum, vertex) => plus(sum, readAt(base, vertex * 3), 1 / vertices.length), [0, 0, 0]);
  const start = (name: string) => middleOf(bones[numbers.get(name)!].head);
  const end = (name: string) => middleOf(bones[numbers.get(name)!].tail);
  const map: HandMap = {
    triangles: [], back: new Float32Array(count), across: new Float32Array(count),
    own: Array.from({ length: SIDES.length * FINGERS.length }, () => new Float32Array(count)),
    along: Array.from({ length: SIDES.length * FINGERS.length }, () => new Float32Array(count)),
    flat: Array.from({ length: 1 + SIDES.length * FINGERS.length }, () => new Float32Array(count * 2)),
  };
  const down = (vertex: number) => downArm(joints, readAt(base, vertex * 3), Math.sign(arm[vertex]));
  for (let at = 0; at < body.triangles.length; at += 3) {
    const on = [0, 1, 2].map((corner) => body.corners[body.triangles[at + corner]]);
    if (on.every((vertex) => Math.abs(arm[vertex]) > 0.3 && down(vertex) > 1.8)) map.triangles.push(...on);
  }
  const mine = [...new Set(map.triangles)];
  SIDES.forEach((side, hand) => {
    const frame = (at: Vector, to: Vector, across: Vector, upright: Vector | null): Frame => {
      const along = unit(minus(to, at));
      const level = unit(plus(across, along, -dot(across, along)));
      const out = cross(level, along);
      return { at, along, across: level, out: upright && dot(out, upright) < 0 ? [-out[0], -out[1], -out[2]] : out };
    };
    const knuckles = minus(start(`${side}HandPinky1`), start(`${side}HandIndex1`));
    const wrist = start(`${side}Hand`);
    const palm = frame(wrist, start(`${side}HandMiddle1`), knuckles, null);
    // Fingers bend towards the palm.
    const [first, last] = [`${side}HandMiddle1`, `${side}HandMiddle3`].map((name) => unit(minus(end(name), start(name))));
    if (dot(minus(last, first), palm.out) > 0) palm.out = [-palm.out[0], -palm.out[1], -palm.out[2]];
    const fore = frame(start(`${side}ForeArm`), wrist, palm.across, palm.out);
    const chains = FINGERS.map((finger) => {
      const joint = [1, 2, 3].map((one) => start(`${side}Hand${finger}${one}`));
      const places = [...joint, end(`${side}Hand${finger}3`)];
      // A thumb lies across the hand: it bends on its own way round.
      const turn = cross(minus(places[1], places[0]), minus(places[3], places[2]));
      const across: Vector = finger === 'Thumb' ? (dot(turn, palm.across) < 0 ? [-turn[0], -turn[1], -turn[2]] : turn) : palm.across;
      const frames = [0, 1, 2].map((one) => frame(places[one], places[one + 1], unit(across), null));
      const bent = dot(minus(frames[2].along, frames[0].along), frames[1].out);
      if (bent > 0) for (const one of frames) one.out = [-one.out[0], -one.out[1], -one.out[2]];
      const lengths = [0, 1, 2].map((one) => Math.hypot(...minus(places[one + 1], places[one])));
      return { frames, lengths, whole: lengths[0] + lengths[1] + lengths[2] };
    });
    const handBone = numbers.get(`${side}Hand`)!;
    const fingerOf = new Map(FINGERS.flatMap((finger, at) => [1, 2, 3].map((one) => [numbers.get(`${side}Hand${finger}${one}`)!, at] as const)));
    for (const vertex of mine) {
      if (arm[vertex] * (hand ? -1 : 1) < 0) continue;
      const place = readAt(base, vertex * 3);
      const share = { hand: 0, fore: 0 };
      const fingers = new Float32Array(FINGERS.length);
      for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
        const [bone, weight] = [weightBones[slot], weightValues[slot] / 255];
        if (bone === handBone) share.hand += weight;
        else if (fingerOf.has(bone)) fingers[fingerOf.get(bone)!] += weight;
        else share.fore += weight;
      }
      const off = ({ at, along, across, out }: Frame) => {
        const from = minus(place, at);
        return { along: dot(from, along), across: dot(from, across), out: dot(from, out) };
      };
      const [onPalm, onArm] = [off(palm), off(fore)];
      const reach = Math.hypot(...minus(wrist, fore.at));
      let out = share.hand * onPalm.out + share.fore * onArm.out;
      const wristed = share.fore / Math.max(1e-6, share.fore + share.hand + fingers.reduce((sum, value) => sum + value, 0));
      map.across[vertex] = onPalm.across * (1 - wristed) + onArm.across * wristed;
      map.flat[0].set([map.across[vertex], onPalm.along * (1 - wristed) + (onArm.along - reach) * wristed], vertex * 2);
      chains.forEach(({ frames, lengths, whole }, finger) => {
        const number = hand * FINGERS.length + finger;
        // The joint it is nearest to being beside.
        let [best, near] = [Infinity, off(frames[0])];
        let before = 0;
        frames.forEach((one, at) => {
          const here = off(one);
          const past = here.along - Math.max(at ? 0 : -9, Math.min(at === 2 ? 9 : lengths[at], here.along));
          const apart = Math.hypot(past, here.across, here.out);
          if (apart < best) [best, near] = [apart, { ...here, along: here.along + before }];
          before += lengths[at];
        });
        map.own[number][vertex] = fingers[finger];
        map.along[number][vertex] = near.along / whole;
        map.flat[1 + number].set([near.across, near.along], vertex * 2);
        out += fingers[finger] * near.out;
      });
      map.back[vertex] = out;
    }
  });
  maps.set(kit, map);
  return map;
};

/** Gloves cut out: like any other cloth, but laid on the skin they are cut from. */
const cutGloves = (kit: TailorsKit, { from, fingers }: HandPattern): CutCloth => {
  const map = handMapOf(kit);
  const { arm, joints } = bodyMapOf(kit);
  const mesh = new ClothMesh(kit.basePositions);
  const numbers = new Map<number, number>();
  for (const body of map.triangles) {
    if (!numbers.has(body)) numbers.set(body, mesh.add([body, body, body], [1, 0, 0]));
    mesh.triangles.push(numbers.get(body)!);
  }
  const placeOf = (vertex: number): Vector => [mesh.places[vertex * 3], mesh.places[vertex * 3 + 1], mesh.places[vertex * 3 + 2]];
  const downOf = (vertex: number) => downArm(joints, placeOf(vertex), Math.sign(mesh.places[vertex * 3]));
  const trim = (valueOf: (vertex: number) => number) => {
    mesh.cut(valueOf);
    const values = Array.from({ length: mesh.count }, (_, vertex) => valueOf(vertex));
    mesh.keep((a, b, c) => values[a] + values[b] + values[c] > 1e-6);
  };
  trim((vertex) => downOf(vertex) - from);
  const bare = BARE.map((least) => least + (1.12 - least) * fingers);
  if (fingers < 0.95) map.along.forEach((along, finger) => trim((vertex) => (mesh.mix(map.own[finger], vertex) > 0.4 ? bare[finger % FINGERS.length] - mesh.mix(along, vertex) : 1)));
  for (const own of map.own) for (const edge of mesh.cut((vertex) => mesh.mix(own, vertex) - OWN)) mesh.seams.add(edge);
  for (const edge of mesh.cut((vertex) => mesh.mix(map.back, vertex))) mesh.seams.add(edge);
  mesh.tidy();

  const { triangles, seams } = mesh;
  const uses = mesh.edges();
  const parents = Int32Array.from({ length: triangles.length / 3 }, (_, triangle) => triangle);
  const lead = (triangle: number): number => {
    let at = triangle;
    while (parents[at] !== at) {
      parents[at] = parents[parents[at]];
      at = parents[at];
    }
    return at;
  };
  for (const [edge, [one, two]] of uses) if (two !== undefined && !seams.has(edge)) parents[lead(one / 3)] = lead(two / 3);
  /** By piece: the finger it is of, or -1, and which side of the seam it is on. */
  const held = new Map<number, { fingers: Float32Array; back: number; right: number }>();
  for (let triangle = 0; triangle < parents.length; triangle += 1) {
    const of = lead(triangle);
    if (!held.has(of)) held.set(of, { fingers: new Float32Array(map.own.length), back: 0, right: 0 });
    const sum = held.get(of)!;
    for (let corner = triangle * 3; corner < triangle * 3 + 3; corner += 1) {
      map.own.forEach((own, finger) => { sum.fingers[finger] += mesh.mix(own, triangles[corner]) - OWN; });
      sum.back += mesh.mix(map.back, triangles[corner]);
      sum.right -= mesh.places[triangles[corner] * 3];
    }
  }
  const known = new Map([...held].map(([of, { fingers: shares, back, right }]) => {
    const finger = shares.findIndex((share) => share > 0);
    const name: PieceName = finger >= 0 ? 'other' : back > 0 ? (right > 0 ? 'right sleeve' : 'left sleeve') : right > 0 ? 'right front' : 'left front';
    return [of, { name, finger }] as const;
  }));
  const spots = Array.from({ length: mesh.count }, (_, vertex) => {
    const spot = onBody(joints, placeOf(vertex), mesh.mix(arm, vertex));
    // Trims are put on the back of the hand by how far across it and how far down the arm they are.
    return { ...spot, sleeve: 1, front: mesh.mix(map.across, vertex), down: downOf(vertex) };
  });
  const sewn = new Map<number, SeamName>();
  for (const edge of seams) {
    if (uses.get(edge)?.length !== 2) continue;
    const ends = ClothMesh.ends(edge);
    sewn.set(edge, map.own.some((own) => ends.every((vertex) => Math.abs(mesh.mix(own, vertex) - OWN) < 1e-3)) ? 'join' : 'side');
  }
  const rims = new Map<number, EdgeName>();
  for (const [edge, on] of uses) if (on.length === 1) rims.set(edge, ClothMesh.ends(edge).every((vertex) => Math.abs(downOf(vertex) - from) < 0.03) ? 'cuff' : 'hem');
  const named = new Map<EdgeName | SeamName, number[]>();
  for (const [edge, name] of [...rims, ...sewn]) named.set(name, [...(named.get(name) ?? []), edge]);
  return {
    mesh, spots, rims, sewn, hanging: new Map(),
    pieces: Array.from(parents, (_, triangle) => known.get(lead(triangle))!.name),
    away: new Map([...named].map(([name, lines]) => [name, farFrom(mesh, lines, mesh.places, mesh.count)] as const)),
    laid: (vertex, triangle) => {
      const flat = map.flat[1 + known.get(lead(triangle))!.finger];
      return [0, 1].map((axis) => [0, 1, 2].reduce((sum, one) => sum + mesh.shares[vertex * 3 + one] * flat[mesh.on[vertex * 3 + one] * 2 + axis], 0)) as [number, number];
    },
  };
};

/** The body vertices gloves hide: those so far inside their edges. */
const underGloves = (kit: TailorsKit, { mesh, rims }: CutCloth, { from, fingers }: HandPattern): number[] => {
  const map = handMapOf(kit);
  const { arm, joints } = bodyMapOf(kit);
  const base = kit.basePositions;
  const under = [...new Set(map.triangles)].filter((vertex) => downArm(joints, readAt(base, vertex * 3), Math.sign(arm[vertex])) > from
    && (fingers >= 0.95 || map.own.every((own, finger) => own[vertex] < 0.4 || map.along[finger][vertex] < BARE[finger % FINGERS.length] + (1.12 - BARE[finger % FINGERS.length]) * fingers))).sort((a, b) => a - b);
  const places = Float32Array.from(under.flatMap((vertex) => readAt(base, vertex * 3)));
  const off = farFrom(mesh, [...rims.keys()], places, under.length);
  return under.filter((_, at) => off[at] > 0.09);
};

/** Gloves on the hands of a body: so far off the skin, over its nails and creases. */
const hugged = (kit: TailorsKit, { mesh, rims }: CutCloth, positions: Float32Array, off: number): Float32Array => {
  const normals = vertexNormals(kit.body, positions, kit.bodyVertexCount);
  const { count } = mesh;
  const [skin, facing] = [new Float32Array(count * 3), new Float32Array(count * 3)];
  for (let vertex = 0; vertex < count; vertex += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      for (let one = vertex * 3; one < vertex * 3 + 3; one += 1) {
        skin[vertex * 3 + axis] += mesh.shares[one] * positions[mesh.on[one] * 3 + axis];
        facing[vertex * 3 + axis] += mesh.shares[one] * normals[mesh.on[one] * 3 + axis];
      }
    }
  }
  const out = skin.map((value, at) => value + facing[at] * off);
  const ends = [...mesh.edges().keys()].map((edge) => ClothMesh.ends(edge));
  const still = new Uint8Array(count);
  for (const edge of rims.keys()) for (const vertex of ClothMesh.ends(edge)) still[vertex] = 1;
  const sums = new Float32Array(count * 4);
  for (let round = 0; round < 6; round += 1) {
    sums.fill(0);
    for (const [a, b] of ends) {
      for (const [one, other] of [[a, b], [b, a]]) {
        for (let axis = 0; axis < 3; axis += 1) sums[one * 4 + axis] += out[other * 3 + axis];
        sums[one * 4 + 3] += 1;
      }
    }
    // In and out again by turns, so that no finger grows thinner.
    const by = round % 2 ? -0.42 : 0.4;
    for (let vertex = 0; vertex < count; vertex += 1) {
      if (still[vertex] || !sums[vertex * 4 + 3]) continue;
      for (let axis = 0; axis < 3; axis += 1) out[vertex * 3 + axis] += (sums[vertex * 4 + axis] / sums[vertex * 4 + 3] - out[vertex * 3 + axis]) * by;
    }
  }
  for (let vertex = 0; vertex < count; vertex += 1) {
    let gap = 0;
    for (let axis = 0; axis < 3; axis += 1) gap += (out[vertex * 3 + axis] - skin[vertex * 3 + axis]) * facing[vertex * 3 + axis];
    if (gap < off * 0.8) for (let axis = 0; axis < 3; axis += 1) out[vertex * 3 + axis] += facing[vertex * 3 + axis] * (off * 0.8 - gap);
  }
  return out;
};

/** Gloves that begin so far down the arm, cover so much of each finger and are so far off the skin. */
export const gloves = (hands: HandPattern, off: number): OwnCloth => (kit) => {
  const cut = cutGloves(kit, hands);
  return { cut, puts: (positions) => hugged(kit, cut, positions, off), hides: underGloves(kit, cut, hands) };
};

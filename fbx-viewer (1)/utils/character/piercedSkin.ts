import type { CharacterKit } from './kit';
import { sizesOf, spotOf, type PiercingId, type PiercingSpot, type Piercings } from './piercings';
import { cross, dot, meets, minus, nearestInTriangle, plus, readAt, unit, type Vector } from './vectors';

/**
 * Where on a body its piercings are. A place is found once on the body as the kit has it, as a triangle of its skin and
 * a share of each corner; from then on it moves with that skin, whatever shape the body takes and whatever its face does.
 */

/** A place on the skin: three kit vertices and its share of each. */
export interface SkinPlace {
  vertices: Vector;
  shares: Vector;
  /** The skin round it, as triangles of kit vertices. */
  near: readonly Vector[];
}

/** One end of a piercing: where it is on a body, which way the skin faces there, and what it moves with. */
export interface PiercedEnd { at: Vector; out: Vector; on: SkinPlace }

export interface PiercedPlace {
  spot: PiercingSpot;
  front: PiercedEnd;
  /** Where it comes out again, if it does. */
  back: PiercedEnd | null;
  /** The way to the edge of the skin a ring goes round, square to the hole, and how far that edge is from it. */
  edge: Vector;
  toEdge: number;
}

/** Skin this far off, in decimetres, still counts as round a place. */
const ROUND = 0.3;
/** A hole goes through no more than this much. */
const DEEPEST = 0.16;
/** The skin's facing is evened out over about this much: its triangles are coarse. */
const EVENED = 0.026;
/** Rings go this far at most to an edge that is not found nearer. */
const FARTHEST_EDGE = 0.3;
/** Something that goes along under the skin has no edge: a ring there stands out by this much. */
const STANDS_OUT = 0.045;

interface Found { front: SkinPlace; back: SkinPlace | null; edge: Vector; along: boolean }

const facesOfKit = new WeakMap<CharacterKit, readonly Vector[]>();
/** The body's triangles, by kit vertex. */
const facesOf = (kit: CharacterKit): readonly Vector[] => {
  let faces = facesOfKit.get(kit);
  if (!faces) {
    const { corners, triangles } = kit.body;
    faces = Array.from({ length: triangles.length / 3 }, (_, at): Vector => [corners[triangles[at * 3]], corners[triangles[at * 3 + 1]], corners[triangles[at * 3 + 2]]]);
    facesOfKit.set(kit, faces);
  }
  return faces;
};

const cornersOf = (face: Vector, places: ArrayLike<number>): [Vector, Vector, Vector] => [readAt(places, face[0] * 3), readAt(places, face[1] * 3), readAt(places, face[2] * 3)];

/** The share of each corner of a triangle in a place on it. */
const sharesIn = (place: Vector, [a, b, c]: readonly [Vector, Vector, Vector]): Vector => {
  const across = cross(minus(b, a), minus(c, a));
  const whole = dot(across, across) || 1;
  const second = dot(cross(minus(place, a), minus(c, a)), across) / whole;
  const third = dot(cross(minus(b, a), minus(place, a)), across) / whole;
  return [1 - second - third, second, third];
};

/** The place on a body, the kit's own unless another is given, nearest to another. */
const placeNear = (kit: CharacterKit, at: Vector, among: readonly Vector[], base: ArrayLike<number> = kit.basePositions): SkinPlace => {
  const near = among.filter((face) => Math.hypot(base[face[0] * 3] - at[0], base[face[0] * 3 + 1] - at[1], base[face[0] * 3 + 2] - at[2]) < ROUND);
  let found: { face: Vector; place: Vector; off: number } | null = null;
  for (const face of near) {
    const place = nearestInTriangle(at, ...cornersOf(face, base));
    const off = Math.hypot(...minus(place, at));
    if (!found || off < found.off) found = { face, place, off };
  }
  if (!found) throw new Error('The character kit has no skin where it should be pierced.');
  return { vertices: found.face, shares: sharesIn(found.place, cornersOf(found.face, base)), near };
};

/** Where a place on the skin is on a body. */
export const placeOnBody = ({ vertices, shares }: Pick<SkinPlace, 'vertices' | 'shares'>, positions: ArrayLike<number>): Vector => (
  vertices.reduce<Vector>((sum, vertex, corner) => plus(sum, readAt(positions, vertex * 3), shares[corner]), [0, 0, 0]));

/** A place on the skin as an end of a piercing. */
const endAt = (on: SkinPlace, positions: ArrayLike<number>): PiercedEnd => {
  const at = placeOnBody(on, positions);
  const facing = (face: Vector): Vector => {
    const [a, b, c] = cornersOf(face, positions);
    return cross(minus(b, a), minus(c, a));
  };
  const own = unit(facing(on.vertices));
  let sum: Vector = [0, 0, 0];
  for (const face of on.near) {
    const [a, b, c] = cornersOf(face, positions);
    const middle = plus(plus(plus([0, 0, 0], a, 1 / 3), b, 1 / 3), c, 1 / 3);
    const off = minus(middle, at);
    const share = Math.exp(-dot(off, off) / (EVENED * EVENED));
    if (share < 0.002) continue;
    const way = facing(face);
    // Not the skin on the other side of an ear.
    if (dot(way, own) > 0) sum = plus(sum, way, share);
  }
  return { at, out: unit(plus(sum, own, 1e-9)), on };
};

/**
 * Where a straight bar between two places on the skin goes through more of it on its way: out of the rim of an ear and
 * into the other side of it. That depends on how the ear is shaped, so it is found on the body as it is.
 */
const placesBetween = (kit: CharacterKit, front: SkinPlace, back: SkinPlace, positions: ArrayLike<number>): SkinPlace[] => {
  const [from, to] = [placeOnBody(front, positions), placeOnBody(back, positions)];
  const way = unit(minus(to, from));
  const long = Math.hypot(...minus(to, from));
  const places: SkinPlace[] = [];
  let gone = 0.004;
  for (;;) {
    const met = meets(plus(from, way, gone), way, front.near, positions);
    if (!met || gone + met.far > long - 0.004) return places;
    gone += met.far;
    places.push(placeNear(kit, plus(from, way, gone), front.near, positions));
    gone += 0.001;
  }
};

const foundIn = new WeakMap<CharacterKit, Map<PiercingId, Found>>();
/** A piercing's places on the kit's body, found once. */
const findPlaces = (kit: CharacterKit, { id, site, side }: PiercingSpot): Found => {
  let known = foundIn.get(kit);
  if (!known) {
    known = new Map();
    foundIn.set(kit, known);
  }
  let found = known.get(id);
  if (found) return found;
  const mine = ([x, y, z]: Vector): Vector => [x * side, y, z];
  const front = placeNear(kit, mine(site.place), facesOf(kit));
  let back: SkinPlace | null = null;
  if (site.other) back = placeNear(kit, mine(site.other), facesOf(kit));
  else {
    const { at, out } = endAt(front, kit.basePositions);
    const into = site.into ? unit(mine(site.into)) : [-out[0], -out[1], -out[2]] as Vector;
    const from = plus(at, into, 0.0015);
    const met = meets(from, into, front.near, kit.basePositions);
    if (met && met.far < DEEPEST && dot(met.facing, into) > 0) back = placeNear(kit, plus(from, into, met.far), front.near);
  }
  found = { front, back, edge: unit(mine(site.edge)), along: Boolean(site.other) };
  known.set(id, found);
  return found;
};

/** Where a piercing is on a body, whose kit vertices are at `positions`. */
export const piercedPlace = (kit: CharacterKit, id: PiercingId, positions: ArrayLike<number>): PiercedPlace | null => {
  const spot = spotOf(id);
  // The tongue is not skin: jewellery.ts knows where that is.
  if (!spot || spot.site.region === 'tongue') return null;
  const found = findPlaces(kit, spot);
  const front = endAt(found.front, positions);
  const back = found.back && endAt(found.back, positions);
  const through = back ? unit(minus(front.at, back.at)) : front.out;
  const towards = found.along ? plus(front.out, back?.out ?? front.out) : found.edge;
  const edge = unit(plus(towards, through, -dot(towards, through)));
  if (found.along) return { spot, front, back, edge, toEdge: STANDS_OUT };
  const middle = back ? plus(front.at, minus(back.at, front.at), 0.5) : plus(front.at, front.out, -0.02);
  const met = meets(middle, edge, front.on.near, positions);
  return { spot, front, back, edge, toEdge: spot.site.round ?? Math.min(met?.far ?? FARTHEST_EDGE, FARTHEST_EDGE) };
};

/** Where a place that can be pierced is on a body, and which way the skin faces there; null for the tongue, which is no skin. */
export const spotOnBody = (kit: CharacterKit, spot: PiercingSpot, positions: ArrayLike<number>): PiercedEnd | null => (
  spot.site.region === 'tongue' ? null : endAt(findPlaces(kit, spot).front, positions));

/** The most holes the painter is told of; no one has as many. */
export const MOST_HOLES = 64;

/** Every hole in the skin as the painter wants it, eight numbers each: where it is on the kit's body (decimetres) and how wide; how far what sits on it reaches, how sore it is, how much longer than wide, and a number of its own. */
export const holesInSkin = (kit: CharacterKit, worn: Piercings, positions: ArrayLike<number>): number[] => Object.keys(worn).flatMap((id, at) => {
  const spot = spotOf(id);
  if (!spot || spot.site.region === 'tongue') return [];
  const { front, back } = findPlaces(kit, spot);
  const { bare } = spot.site;
  const { jewel, fresh } = worn[id];
  const { hole, foot, behind, wire } = sizesOf(spot.site, worn[id]);
  // Weight draws the hole in a lobe out downwards.
  const slit = jewel === 'plug' || jewel === 'tunnel' ? 2 : spot.site.edge[1] < -0.9 && spot.site.region === 'ear' ? 1 : 0;
  // One stretched open is seen through from in front; behind, it is lost in the fold where the ear meets the head.
  const ends = slit === 2 ? [front] : [front, back, ...(bare && back ? placesBetween(kit, front, back, positions) : [])];
  return ends.flatMap((place, end) => (place
    // To a tenth of a millimetre, so that the skin is not painted again for less.
    ? [...placeOnBody(place, kit.basePositions).map((value) => Math.round(value * 1000) / 1000), hole, bare ? foot && wire : end && !spot.site.other ? behind : foot, fresh, slit, (at * 7 + end * 3) % 50]
    : []));
}).slice(0, MOST_HOLES * 8);

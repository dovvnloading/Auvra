import type { FantasyEars } from './fantasy';
import { offsetScales, fitItem } from './fit';
import type { CharacterKit, KitItem } from './kit';
import { mix, smooth } from './scalp';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Draws the tips of a character's ears out to a point, upward, back or hanging, whatever shape its ears are. Places are in
 * the kit's decimetres. What the ears wear and the hair about them follow, as they do any shape of the body.
 */

/** Where the left ear is on the kit's own body, from where it meets the head outwards. */
const EAR = { low: 6.8, high: 7.4, back: 0.25, front: 0.72, root: 0.66, free: 0.735 } as const;
/** How far the tip goes at the most. */
const LONGEST = 1.15;
/** From this far up the ear, as a share of the way from its middle to its tip, it is drawn out. */
const FROM = -0.35;

interface Ear { vertices: Uint16Array; /** How much of each is the ear's rather than the head's. */ shares: Float32Array }

const ears = new WeakMap<CharacterKit, readonly [Ear, Ear]>();
/** The left ear and the right one. */
const earsOf = (kit: CharacterKit): readonly [Ear, Ear] => {
  const made = ears.get(kit);
  if (made) return made;
  const [left, right] = [1, -1].map((side): Ear => {
    const found: [number, number][] = [];
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
      const [x, y, z] = readAt(kit.basePositions, vertex * 3);
      if (x * side < EAR.root || y < EAR.low || y > EAR.high || z < EAR.back || z > EAR.front) continue;
      const share = smooth(EAR.root, EAR.free, x * side) * smooth(EAR.front, EAR.front - 0.1, z);
      if (share > 0) found.push([vertex, share]);
    }
    return { vertices: Uint16Array.from(found, ([vertex]) => vertex), shares: Float32Array.from(found, ([, share]) => share) };
  });
  ears.set(kit, [left, right]);
  return [left, right];
};

export const earsKey = ({ long, lift, out }: FantasyEars): string => (long > 0 ? `${long}/${lift}/${out}` : '');

/** Draws both ears out on a body whose kit vertices are at `positions`. */
export const pointEars = (kit: CharacterKit, { long, lift, out }: FantasyEars, positions: Float32Array): void => {
  if (long <= 0) return;
  earsOf(kit).forEach(({ vertices, shares }, at) => {
    const side = at ? -1 : 1;
    let middle: Vector = [0, 0, 0];
    let whole = 0;
    vertices.forEach((vertex, one) => {
      middle = plus(middle, readAt(positions, vertex * 3), shares[one]);
      whole += shares[one];
    });
    middle = middle.map((value) => value / whole) as Vector;
    // Hanging, up and back, or straight up; and off the head.
    const down = Math.max(0, -lift);
    const up = Math.max(0, lift);
    const way = unit([side * mix(0.18, 1.25, out) * mix(1, 1.5, down), mix(mix(0.85, 1, up), -0.55, down), mix(mix(-0.7, -0.12, up), -0.35, down)]);
    // Seen along the way it is drawn it narrows to a line, and that to a point.
    let reach = 0;
    vertices.forEach((vertex, one) => { if (shares[one] > 0.5) reach = Math.max(reach, dot(minus(readAt(positions, vertex * 3), middle), way)); });
    if (reach <= 0) return;
    const flat = unit(cross(way, [side, 0, 0]));
    // The line the point lies on goes through what is farthest along already.
    let [tip, tipWhole]: [Vector, number] = [[0, 0, 0], 0];
    vertices.forEach((vertex, one) => {
      const place = minus(readAt(positions, vertex * 3), middle);
      const near = shares[one] * smooth(0.86, 1, dot(place, way) / reach);
      tip = plus(tip, place, near);
      tipWhole += near;
    });
    tip = tip.map((value) => value / (tipWhole || 1)) as Vector;
    const axis = plus(tip, way, -dot(tip, way));
    const drawn = long * LONGEST;
    vertices.forEach((vertex, one) => {
      const place = minus(readAt(positions, vertex * 3), middle);
      const along = dot(place, way) / reach;
      const share = Math.max(0, (along - FROM) / (1 - FROM)) * shares[one];
      if (share <= 0) return;
      const off = minus(plus(place, way, -dot(place, way)), axis);
      const across = dot(off, flat);
      const pinch = smooth(0.3, 1, share) * mix(0.35, 0.92, Math.min(1, long * 2.2));
      let moved = plus(plus(readAt(positions, vertex * 3), way, drawn * share ** 1.7), flat, -across * pinch);
      moved = plus(moved, minus(off, plus([0, 0, 0], flat, across)), -0.5 * pinch);
      positions.set(moved, vertex * 3);
    });
  });
};

const clear = new WeakMap<KitItem, KitItem>();
/** Hair beside ears that are drawn out stays where it grew: what of it hangs from an ear hangs from the head next to it instead. */
export const hairOffEars = (kit: CharacterKit, hair: KitItem): KitItem => {
  const known = clear.get(hair);
  if (known) return known;
  const { basePositions } = kit;
  const own = new Float32Array(kit.bodyVertexCount);
  for (const { vertices, shares } of earsOf(kit)) vertices.forEach((vertex, one) => { own[vertex] = shares[one]; });
  /** The head about the ears. */
  const beside: number[] = [];
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    const [x, y, z] = readAt(basePositions, vertex * 3);
    if (!own[vertex] && Math.abs(x) > 0.45 && y > EAR.low - 0.2 && y < EAR.high + 0.4 && z > EAR.back - 0.4 && z < EAR.front + 0.3) beside.push(vertex);
  }
  const [anchorVertices, anchorWeights, anchorOffsets] = [hair.anchorVertices.slice(), hair.anchorWeights.slice(), hair.anchorOffsets.slice()];
  const places = fitItem(hair, basePositions);
  const scale = offsetScales(hair, basePositions);
  for (let vertex = 0; vertex < hair.vertexCount; vertex += 1) {
    const at = vertex * 3;
    if (![0, 1, 2].some((axis) => anchorWeights[at + axis] && own[anchorVertices[at + axis]])) continue;
    const place = readAt(places, at);
    let [nearest, least] = [beside[0], Infinity];
    for (const other of beside) {
      const [x, y, z] = readAt(basePositions, other * 3);
      const away = (x - place[0]) ** 2 + (y - place[1]) ** 2 + (z - place[2]) ** 2;
      if (away < least) [nearest, least] = [other, away];
    }
    anchorVertices.fill(nearest, at, at + 3);
    anchorWeights.set([1, 0, 0], at);
    const from = readAt(basePositions, nearest * 3);
    anchorOffsets.set(place.map((value, axis) => (value - from[axis]) / scale[axis]), at);
  }
  const { besideEars: _besideEars, ...rest } = hair;
  const off: KitItem = { ...rest, anchorVertices, anchorWeights, anchorOffsets };
  clear.set(hair, off);
  return off;
};

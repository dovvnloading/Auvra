import { GARMENTS, type GarmentPart, type PictureBox } from './clothLook';
import { fitItem } from './fit';
import type { CharacterKit, KitItem } from './kit';
import { dot, minus, readAt, unit, type Vector } from './vectors';

/**
 * How a garment is cut from cloth. Its picture shows it as flat pieces, very nearly as true to size as a tailor's: what is
 * missing is how large each piece is and which way it hangs. With both, a pattern can be printed on it as on cloth, at the
 * same size everywhere, running straight down the body and along the sleeves.
 */
export interface ClothCut {
  /** For each corner, where on the cloth it is in decimetres: across, then along; the third number is unused. */
  cloth: Float32Array;
  /** The garment's triangles, those of each part together. */
  triangles: Uint16Array | Uint32Array;
  /** Which part each stretch of them belongs to; null for what is never dyed. */
  runs: readonly { part: GarmentPart | null; start: number; count: number }[];
}

const DOWN: Vector = [0, -1, 0];
/** The way an arm hangs in the pose the kit is in, for the left one. */
const DOWN_THE_ARM: Vector = unit([0.66, -0.75, 0.05]);

/** A piece of a garment: triangles that hang together in its picture. */
const piecesOf = (cornerCount: number, triangles: ArrayLike<number>): number[][] => {
  const leads = Int32Array.from({ length: cornerCount }, (_, corner) => corner);
  const leadOf = (corner: number): number => {
    let at = corner;
    while (leads[at] !== at) {
      leads[at] = leads[leads[at]];
      at = leads[at];
    }
    return at;
  };
  for (let at = 0; at < triangles.length; at += 3) {
    leads[leadOf(triangles[at])] = leadOf(triangles[at + 1]);
    leads[leadOf(triangles[at + 1])] = leadOf(triangles[at + 2]);
  }
  const pieces = new Map<number, number[]>();
  for (let at = 0; at < triangles.length; at += 3) {
    const lead = leadOf(triangles[at]);
    if (!pieces.has(lead)) pieces.set(lead, []);
    pieces.get(lead)!.push(at);
  }
  return [...pieces.values()];
};

const holds = (boxes: readonly PictureBox[] | undefined, u: number, v: number): boolean =>
  (boxes ?? []).some(([left, upper, right, lower]) => u >= left && u <= right && v >= upper && v <= lower);

/** Above this (decimetres) a piece reaches the waist, so it is no pair of trousers. */
const WAIST = 2;

export const cutCloth = (kit: CharacterKit, item: KitItem): ClothCut => {
  const { corners, uvs, triangles } = item.surface;
  const places = fitItem(item, kit.basePositions);
  const placeOf = (corner: number): Vector => readAt(places, corners[corner] * 3);
  const cloth = new Float32Array(corners.length * 3);
  const garment = GARMENTS[item.id];
  const byPart = new Map<GarmentPart | null, number[]>();

  for (const piece of piecesOf(corners.length, triangles)) {
    const members = new Set<number>();
    for (const at of piece) for (let corner = 0; corner < 3; corner += 1) members.add(triangles[at + corner]);
    let nearest = Infinity;
    let furthest = 0;
    let highest = -Infinity;
    let left = Infinity;
    let right = -Infinity;
    let upper = Infinity;
    let lower = -Infinity;
    let side = 0;
    for (const corner of members) {
      const [x, y] = placeOf(corner);
      nearest = Math.min(nearest, Math.abs(x));
      furthest = Math.max(furthest, Math.abs(x));
      highest = Math.max(highest, y);
      side += x;
      left = Math.min(left, uvs[corner * 2]);
      right = Math.max(right, uvs[corner * 2]);
      upper = Math.min(upper, uvs[corner * 2 + 1]);
      lower = Math.max(lower, uvs[corner * 2 + 1]);
    }
    const sleeve = nearest > 1.1 && furthest > 2.4 && highest > WAIST;
    const along: Vector = sleeve ? [Math.sign(side) * DOWN_THE_ARM[0], DOWN_THE_ARM[1], DOWN_THE_ARM[2]] : DOWN;
    const across: Vector = sleeve ? [0, 0, 1] : [1, 0, 0];

    // How the piece's surface runs as one goes across and down its picture, on the whole.
    let area = 0;
    let size = 0;
    const down = [0, 0];
    const steepness = [0, 0];
    const sideways = [0, 0];
    for (const at of piece) {
      const [a, b, c] = [triangles[at], triangles[at + 1], triangles[at + 2]];
      const first = placeOf(a);
      const one = minus(placeOf(b), first);
      const two = minus(placeOf(c), first);
      const [oneU, oneV] = [uvs[b * 2] - uvs[a * 2], uvs[b * 2 + 1] - uvs[a * 2 + 1]];
      const [twoU, twoV] = [uvs[c * 2] - uvs[a * 2], uvs[c * 2 + 1] - uvs[a * 2 + 1]];
      const flat = oneU * twoV - oneV * twoU;
      if (Math.abs(flat) < 1e-9) continue;
      const perU = one.map((value, axis) => (value * twoV - two[axis] * oneV) / flat) as Vector;
      const perV = one.map((value, axis) => (two[axis] * oneU - value * twoU) / flat) as Vector;
      const weight = Math.abs(flat);
      area += weight;
      size += weight * (Math.hypot(...perU) + Math.hypot(...perV)) / 2;
      down[0] += weight * dot(perU, along);
      down[1] += weight * dot(perV, along);
      steepness[0] += weight * dot(perU, along) ** 2;
      steepness[1] += weight * dot(perV, along) ** 2;
      sideways[0] += weight * dot(perU, across);
      sideways[1] += weight * dot(perV, across);
    }
    if (area > 0) {
      const scale = size / area;
      const steep = Math.hypot(down[0], down[1]);
      // A piece laid out round the neck hangs down on every side: it is printed along whichever way it falls more.
      const falls = steepness[1] > steepness[0] ? [0, 1] : [1, 0];
      const way = steep / area > 0.5 * scale ? [down[0] / steep, down[1] / steep] : falls;
      const turn = Math.sign(sideways[0] * way[1] - sideways[1] * way[0]) || 1;
      const aside = [way[1] * turn, -way[0] * turn];
      const middle = [(left + right) / 2, (upper + lower) / 2];
      let hangs = 0;
      let lies = 0;
      for (const corner of members) {
        const [u, v] = [uvs[corner * 2] - middle[0], uvs[corner * 2 + 1] - middle[1]];
        cloth[corner * 3] = scale * (u * aside[0] + v * aside[1]);
        cloth[corner * 3 + 1] = scale * (u * way[0] + v * way[1]);
        hangs += dot(placeOf(corner), along) - cloth[corner * 3 + 1];
        lies += dot(placeOf(corner), across) - cloth[corner * 3];
      }
      // Pieces sewn together line up: each is as far along as it is down the body.
      for (const corner of members) {
        cloth[corner * 3] += lies / members.size;
        cloth[corner * 3 + 1] += hangs / members.size;
      }
    }

    const [u, v] = [(left + right) / 2, (upper + lower) / 2];
    const free = (garment?.parts ?? []).filter(({ boxes, outline }) => !boxes && !outline);
    const part = !garment || holds(garment.fixed, u, v)
      ? null
      : garment.parts.find(({ boxes }) => holds(boxes, u, v)) ?? free.find((other) => (other.part === 'bottom') === (highest < WAIST)) ?? free[0] ?? null;
    if (!byPart.has(part)) byPart.set(part, []);
    byPart.get(part)!.push(...piece);
  }

  const sorted = triangles.slice();
  let count = 0;
  const runs = [...byPart].map(([part, pieces]) => {
    const start = count;
    for (const at of pieces) for (let corner = 0; corner < 3; corner += 1) sorted[count++] = triangles[at + corner];
    return { part, start, count: count - start };
  });
  return { cloth, triangles: sorted, runs };
};

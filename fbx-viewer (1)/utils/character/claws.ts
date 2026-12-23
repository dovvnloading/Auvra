import type { FantasyClaws, FantasyTusks } from './fantasy';
import { coveredBodyVertices } from './fit';
import { channelsOf } from './horns';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { NAILS } from './naturalSkin';
import { mix, noiseAt, smooth } from './scalp';
import { Swept, courseOf, grownItem, nearestVertex, turned } from './swept';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/** Claws, which grow in place of nails, and tusks, which stand up out of the mouth from the lower jaw. Places are in the kit's decimetres. */

interface Nail { middle: Vector; out: Vector; tip: Vector; half: readonly [number, number] }

/** Toenails, as NAILS has fingers': the great toe's first. */
const TOENAILS: readonly Nail[] = ([
  [1.905, -7.875, 1.69, 0.092, 0.1], [2.145, -7.87, 1.71, 0.07, 0.066], [2.312, -7.885, 1.62, 0.064, 0.06], [2.46, -7.905, 1.49, 0.06, 0.056], [2.612, -7.92, 1.35, 0.056, 0.052],
] as const).map(([x, y, z, long, wide]) => ({ middle: [x, y, z], out: unit([0.05, 0.96, 0.27]), tip: unit([0.06, -0.27, 0.96]), half: [long, wide] }));

/** How long a claw is at the least and the most, against how wide its nail is, and how far it hooks, for fingers and for toes. */
const FINGERS = { least: 2.6, most: 11, hooks: 0.95 } as const;
const TOES = { least: 2.4, most: 6, hooks: 0.35 } as const;
const [ROWS, SIDES] = [26, 16];
const TURN = Math.PI * 2;

/** What holds a claw: the kit vertex under its nail and one farther back on the finger, of the left hand or foot and of the right one. */
interface Held { nail: Nail; toe: boolean; left: readonly [number, number]; right: readonly [number, number] }
const holds = new WeakMap<CharacterKit, readonly Held[]>();
const holdsOf = (kit: CharacterKit): readonly Held[] => {
  let known = holds.get(kit);
  if (!known) {
    known = [...NAILS.map((nail) => ({ nail: nail as unknown as Nail, toe: false })), ...TOENAILS.map((nail) => ({ nail, toe: true }))].map(({ nail, toe }): Held => {
      const back = plus(plus(nail.middle, nail.tip, toe ? -0.3 : -0.42), nail.out, -0.02);
      const [left, right] = [1, -1].map((side) => [nail.middle, back].map(([x, y, z]) => nearestVertex(kit, [x * side, y, z])) as [number, number]);
      return { nail, toe, left, right };
    });
    holds.set(kit, known);
  }
  return known;
};

export const CLAWS_ID = 'claws';
const madeClaws = new WeakMap<CharacterKit, { key: string; item: KitItem | null }>();

/** The claws a character has as an add-on, on a body whose kit vertices are at `positions`: none where gloves or shoes are over them. The same are given again while nothing about them changes. */
export const clawsOn = (kit: CharacterKit, claws: FantasyClaws, positions: Float32Array, worn: readonly KitItem[]): KitItem | null => {
  if (claws.long <= 0) return null;
  const covered = coveredBodyVertices(kit, worn.filter(({ hiddenRuns }) => hiddenRuns));
  const shown = holdsOf(kit).flatMap(({ nail, toe, left, right }) => ([[left, 1], [right, -1]] as const).flatMap(([hold, side]) => (covered[hold[0]] ? [] : [{ nail, toe, hold, side }])));
  const key = `${claws.long}/${shown.flatMap(({ hold }) => hold.flatMap((vertex) => readAt(positions, vertex * 3).map((value) => Math.round(value * 1e4)))).join()}`;
  const before = madeClaws.get(kit);
  if (before?.key === key) return before.item;
  const swept = new Swept();
  const on: number[] = [];
  for (const { nail, toe, hold: [under, back], side } of shown) {
    const own = ([x, y, z]: Vector): Vector => [x * side, y, z];
    const { basePositions } = kit;
    // The finger may be turned and larger than the kit's: its claw is with it.
    const [was, is] = [minus(readAt(basePositions, under * 3), readAt(basePositions, back * 3)), minus(readAt(positions, under * 3), readAt(positions, back * 3))];
    const size = Math.hypot(...is) / (Math.hypot(...was) || 1);
    const axis = cross(unit(was), unit(is));
    const by = Math.asin(Math.min(1, Math.hypot(...axis)));
    const carried = (way: Vector): Vector => (by > 1e-4 ? turned(way, unit(axis), by) : way);
    const [tip, out] = [carried(own(nail.tip)), carried(own(nail.out))];
    const middle = plus(readAt(positions, under * 3), carried(minus(own(nail.middle), readAt(basePositions, under * 3))), size);
    const [halfLong, halfWide] = [nail.half[0] * size, nail.half[1] * size];
    const { least, most, hooks } = toe ? TOES : FINGERS;
    const long = halfWide * mix(least, most, claws.long);
    const across = unit(cross(tip, out));
    // It rises out of the nail's bed, runs along the finger and hooks down past its end.
    const course = courseOf(plus(plus(middle, tip, -halfLong * 1.15), out, halfWide * (toe ? -0.2 : -0.62)), unit(plus(tip, out, 0.24)), out, long + halfLong, ROWS, (share) => {
      const turn = -hooks * (0.35 + 1.3 * share) - 0.3;
      return [across[0] * turn, across[1] * turn, across[2] * turn];
    });
    const first = swept.count;
    const rings = course.slice(0, -1).map(({ at, way }, row) => {
      const share = row / ROWS;
      const taper = Math.max(0.04, (1 - share ** 1.7) ** 0.85) * smooth(-0.14, 0.09, share);
      const up = unit(plus(out, way, -dot(out, way)));
      const beside = unit(cross(way, up));
      const flat = mix(0.62, 0.92, smooth(0, 0.6, share));
      return Array.from({ length: SIDES }, (_, step) => {
        const turn = (step / SIDES) * TURN;
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        // Its back is round and its underside hollow.
        const high = c > 0 ? c * flat * 1.15 : c * flat * 0.62;
        return plus(plus(at, up, high * halfWide * 1.12 * taper), beside, s * halfWide * 1.12 * taper);
      });
    });
    swept.tube(rings, (round, ring) => [round, Math.max(0, ring) / ROWS], course[ROWS].at);
    for (let vertex = first; vertex < swept.count; vertex += 1) on.push(under);
  }
  const item = shown.length ? grownItem(CLAWS_ID, 'part', 'Claws', swept, (vertex) => on[vertex], positions) : null;
  madeClaws.set(kit, { key, item });
  return item;
};

/** A picture of something horny that runs from its root at the top to its tip at the bottom. */
const hornyPictures = (own: Vector, root: Vector, end: Vector, rough: number, streaks: number): JewelleryPictures => {
  const [width, height] = [64, 256];
  const [colour, surface, normal] = [0, 0, 0].map(() => new Uint8Array(width * height * 4).fill(255));
  const high = new Float32Array(width * height);
  const grain = (x: number, y: number) => {
    const turn = ((x + 0.5) / width) * TURN;
    return 0.6 * noiseAt([Math.cos(turn) * 4, Math.sin(turn) * 4, (y / height) * 3], 31) + 0.4 * noiseAt([Math.cos(turn) * 9, Math.sin(turn) * 9, (y / height) * 9], 32);
  };
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) high[y * width + x] = grain(x, y);
  for (let y = 0; y < height; y += 1) {
    const share = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      const by = high[at] - 0.5;
      const light = 1 + streaks * by;
      const [fromRoot, toTip] = [smooth(0.32, 0.02, share + by * 0.12), smooth(0.45, 0.95, share + by * 0.2)];
      colour.set(own.map((value, channel) => Math.min(255, mix(mix(value, end[channel], toTip), root[channel], fromRoot) * light)), at * 4);
      surface.set([255, 255 * Math.min(1, Math.max(0.1, rough + 0.3 * by + 0.12 * fromRoot)), 0], at * 4);
      const across = high[y * width + ((x + 1) % width)] - high[y * width + ((x + width - 1) % width)];
      const [nx, ny, nz] = unit([-across * streaks * 0.8, 0, 1]);
      normal.set([128 + 127 * nx, 128 + 127 * ny, 128 + 127 * nz], at * 4);
    }
  }
  return { width, height, colour, surface, normal };
};

export const clawPictures = ({ colour }: FantasyClaws): JewelleryPictures => {
  const own = channelsOf(colour);
  return hornyPictures(own, own.map((value, channel) => mix(value, [150, 104, 86][channel], 0.45)) as Vector, own.map((value) => value * 0.72) as Vector, 0.34, 0.5);
};

export const TUSKS_ID = 'tusks';
/** On the kit's own face: down in the lower jaw behind the lip, between the lips, out before them and up. */
const TUSK = { from: [0.172, 6.53, 1.13], lips: [0.196, 6.61, 1.37], over: [0.212, 6.715, 1.505] } as const;
/** How far to either side of a tusk the lips are parted for it, and by how much of a wide open mouth. */
const [PARTED, PARTED_BY] = [0.115, 0.3] as const;

/** Parts the lips round tusks. `opened` is where everything is with the mouth open. */
export const partLips = (kit: CharacterKit, { long }: FantasyTusks, opened: () => Float32Array, positions: Float32Array): void => {
  if (long <= 0) return;
  const open = opened();
  const { basePositions } = kit;
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    const [x, y, z] = readAt(basePositions, vertex * 3);
    if (y < 6.3 || y > 6.85 || z < 1.2) continue;
    const share = PARTED_BY * mix(0.8, 1.2, long) * smooth(PARTED, PARTED * 0.2, Math.abs(Math.abs(x) - TUSK.lips[0])) * smooth(6.32, 6.5, y);
    for (let at = vertex * 3; share > 0 && at < vertex * 3 + 3; at += 1) positions[at] += (open[at] - positions[at]) * share;
  }
};
const [TUSK_ROWS, TUSK_SIDES] = [44, 18];
const TUSK_THICK = 0.052;

const madeTusks = new WeakMap<CharacterKit, { key: string; item: KitItem }>();
const jaws = new WeakMap<CharacterKit, { on: readonly [number, number, number]; lips: number }>();

/** The tusks a character has as an add-on, on a body whose kit vertices are at `positions`. */
export const tusksOn = (kit: CharacterKit, { long, spread }: FantasyTusks, positions: Float32Array): KitItem | null => {
  if (long <= 0) return null;
  let jaw = jaws.get(kit);
  if (!jaw) {
    // The kit has the lower teeth go with three vertices of their own, which are all of the jaw.
    const teeth = kit.item('teeth')!;
    let [lowest, height] = [0, Infinity];
    for (let vertex = 0; vertex < teeth.vertexCount; vertex += 1) {
      const y = [0, 1, 2].reduce((sum, anchor) => sum + teeth.anchorWeights[vertex * 3 + anchor] * kit.basePositions[teeth.anchorVertices[vertex * 3 + anchor] * 3 + 1], 0) + teeth.anchorOffsets[vertex * 3 + 1];
      if (y < height) [lowest, height] = [vertex, y];
    }
    jaw = { on: [0, 1, 2].map((anchor) => teeth.anchorVertices[lowest * 3 + anchor]) as [number, number, number], lips: nearestVertex(kit, TUSK.lips as unknown as Vector) };
    jaws.set(kit, jaw);
  }
  const { on, lips } = jaw;
  const corners = on.map((vertex) => readAt(positions, vertex * 3)) as [Vector, Vector, Vector];
  const lip = readAt(positions, lips * 3);
  const key = JSON.stringify([long, spread, ...[...corners, lip].map((place) => place.map((value) => Math.round(value * 1e4)))]);
  const before = madeTusks.get(kit);
  if (before?.key === key) return before.item;
  // Where the lips are says how the face was shaped there.
  const moved = minus(lip, readAt(kit.basePositions, lips * 3));
  const at = (place: readonly number[]): Vector => plus([place[0], place[1], place[2]], moved);
  const reach = mix(0.1, 0.78, long);
  const end: Vector = plus(at(TUSK.over), unit([mix(-0.12, 0.75, spread), 1, 0.12]), reach);
  const bow: Vector = plus(plus(at(TUSK.over), minus(end, at(TUSK.over)), 0.5), [mix(0.04, 0.16, spread), 0, 0.1], reach);
  const line = [at(TUSK.from), at(TUSK.lips), at(TUSK.over), bow, end];
  const places = (share: number): Vector => {
    // Through its places, by how far apart they are.
    const far = line.map((_, index) => line.slice(1, index + 1).reduce((sum, place, one) => sum + Math.hypot(...minus(place, line[one])), 0));
    const goal = share * far[line.length - 1];
    let one = 0;
    while (one < line.length - 2 && far[one + 1] < goal) one += 1;
    const t = (goal - far[one]) / (far[one + 1] - far[one] || 1);
    const [a, b, c, d] = [Math.max(0, one - 1), one, one + 1, Math.min(line.length - 1, one + 2)].map((index) => line[index]);
    return [0, 1, 2].map((axis) => 0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t ** 3)) as Vector;
  };
  const thick = TUSK_THICK * mix(0.72, 1.35, long);
  const swept = new Swept();
  const rings = Array.from({ length: TUSK_ROWS }, (_, row) => {
    const share = row / TUSK_ROWS;
    const place = places(share);
    const way = unit(minus(places(Math.min(1, share + 0.01)), places(Math.max(0, share - 0.01))));
    const side = unit(cross(way, [0, 0, 1]));
    const front = cross(side, way);
    const taper = thick * Math.max(0.03, 1 - share ** 2.1) ** 0.8 * mix(0.6, 1, smooth(0, 0.3, share * line.length / 5));
    return Array.from({ length: TUSK_SIDES }, (_side, step) => {
      const turn = (step / TUSK_SIDES) * TURN;
      return plus(plus(place, front, Math.cos(turn) * taper), side, Math.sin(turn) * taper);
    });
  });
  swept.tube(rings, (round, ring) => [round, Math.max(0, ring) / TUSK_ROWS], end);
  swept.mirror();
  // Every place on them goes with the jaw as the teeth do: by where it is among the jaw's three vertices.
  const item = grownItem(TUSKS_ID, 'part', 'Tusks', swept, () => on[0], positions);
  const [a, b, c] = corners;
  const [ab, ac] = [minus(b, a), minus(c, a)];
  const [bb, bc, cc] = [dot(ab, ab), dot(ab, ac), dot(ac, ac)];
  const whole = bb * cc - bc * bc;
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    const place = readAt(swept.places, vertex * 3);
    const from = minus(place, a);
    const [d, e] = [dot(from, ab), dot(from, ac)];
    const [s, t] = whole ? [(cc * d - bc * e) / whole, (bb * e - bc * d) / whole] : [0, 0];
    item.anchorVertices.set(on, vertex * 3);
    item.anchorWeights.set([1 - s - t, s, t], vertex * 3);
    item.anchorOffsets.set(minus(place, plus(plus(a, ab, s), ac, t)), vertex * 3);
  }
  madeTusks.set(kit, { key, item });
  return item;
};

/** Ivory, stained at the root. */
export const tuskPictures = (): JewelleryPictures => hornyPictures([226, 214, 186], [150, 116, 78], [236, 228, 208], 0.3, 0.32);

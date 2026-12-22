import type { GemCut } from './teeth';
import { plus, type Vector } from './vectors';

/**
 * Stones and small pieces of metal, for teeth (dentistry.ts) and piercings (jewellery.ts): each is built on a seat, a
 * place on a surface and the ways across and out of it, and coloured from a strip of plain colours in its picture.
 */

/** Gives a place in a swatch, from 0 to 1 across and down it, as a place in the picture that holds the swatches. */
export type SwatchPlace = (swatch: number, across: number, down: number) => readonly [number, number];

/** Something small made in metal and stone: faces, each with vertices of its own so that it is flat, or shared where it is round. */
export class Fittings {
  readonly places: number[] = [];
  readonly uvs: number[] = [];
  readonly heldBy: number[] = [];
  readonly triangles: number[] = [];
  private readonly swatchPlace: SwatchPlace;

  constructor(swatchPlace: SwatchPlace) {
    this.swatchPlace = swatchPlace;
  }

  /** Adds points of one swatch, held by a tooth or whatever else `heldBy` numbers, and returns the number of the first. `shade` says where in the swatch they are. */
  points(points: readonly Vector[], swatch: number, heldBy: number, shade: readonly [number, number] = [0.5, 0.5]): number {
    const first = this.heldBy.length;
    points.forEach((point, at) => {
      this.places.push(...point);
      // Hardly apart, but not in one spot: a surface's pictures have to run some way across it.
      const turn = (at / points.length) * Math.PI * 2;
      this.uvs.push(...this.swatchPlace(swatch, 0.2 + 0.6 * shade[0] + 0.03 * Math.cos(turn), 0.2 + 0.6 * shade[1] + 0.03 * Math.sin(turn)));
      this.heldBy.push(heldBy);
    });
    return first;
  }

  /** Adds a flat face with these corners, which run counterclockwise seen from outside. */
  face(corners: readonly Vector[], swatch: number, heldBy: number, shade?: readonly [number, number]): void {
    const first = this.points(corners, swatch, heldBy, shade);
    for (let at = 2; at < corners.length; at += 1) this.triangles.push(first, first + at - 1, first + at);
  }
}

/** A place in a drawing: across and up. */
export type Flat2 = readonly [number, number];

const ring = (count: number, at: (turn: number) => Flat2): Flat2[] => Array.from({ length: count }, (_, step) => at((step / count) * Math.PI * 2));

/** The outline of each cut, about its middle and reaching about 1 from it, counterclockwise with up as y. */
export const CUT_OUTLINES: Readonly<Record<Exclude<GemCut, 'studded'>, readonly Flat2[]>> = {
  round: ring(12, (turn) => [Math.cos(turn), Math.sin(turn)]),
  square: [[0.72, -0.86], [0.86, -0.72], [0.86, 0.72], [0.72, 0.86], [-0.72, 0.86], [-0.86, 0.72], [-0.86, -0.72], [-0.72, -0.86]],
  drop: ring(14, (turn) => {
    const up = Math.sin(turn);
    return [Math.cos(turn) * 0.8 * (up > 0 ? (1 - up) ** 0.55 + 0.02 : 1), up > 0 ? up * 1.25 - 0.1 : up * 0.8 - 0.1];
  }),
  marquise: ring(12, (turn) => [Math.sign(Math.cos(turn)) * Math.abs(Math.cos(turn)) ** 1.35 * 0.62, Math.sin(turn) * 1.2]),
  heart: ring(18, (turn) => [(16 * Math.sin(-turn) ** 3) / 17, (13 * Math.cos(turn) - 5 * Math.cos(2 * turn) - 2 * Math.cos(3 * turn) - Math.cos(4 * turn)) / 17 + 0.12]),
  star: Array.from({ length: 10 }, (_, step): Flat2 => {
    const turn = Math.PI / 2 + (step / 10) * Math.PI * 2;
    const reach = step % 2 ? 0.58 : 1.12;
    return [Math.cos(turn) * reach, Math.sin(turn) * reach];
  }),
};

/** Where something sits: a place on a surface, and to its right, up and out of it as seen from outside. */
export interface Seat { at: Vector; right: Vector; up: Vector; out: Vector }

export const onSeat = ({ at, right, up, out }: Seat, x: number, y: number, high: number): Vector => plus(plus(plus(at, right, x), up, y), out, high);

/** An outline moved `by` outwards all along; a sharp corner goes no further than half as much again. */
const widened = (outline: readonly Flat2[], by: number): Flat2[] => outline.map((point, at) => {
  const before = outline[(at + outline.length - 1) % outline.length];
  const after = outline[(at + 1) % outline.length];
  const outward = ([ax, ay]: Flat2, [bx, endY]: Flat2): Flat2 => {
    const length = Math.hypot(bx - ax, endY - ay) || 1;
    return [(endY - ay) / length, (ax - bx) / length];
  };
  const [a, b] = [outward(before, point), outward(point, after)];
  const reach = by * Math.min(1.5 / (Math.hypot(a[0] + b[0], a[1] + b[1]) || 1), 1 / Math.max(0.05, 1 + a[0] * b[0] + a[1] * b[1]));
  return [point[0] + (a[0] + b[0]) * reach, point[1] + (a[1] + b[1]) * reach];
});

/** Sets a stone in a rim of metal. */
export const setStone = (into: Fittings, seat: Seat, outline: readonly Flat2[], radius: number, gem: number, rim: number | null, heldBy: number): void => {
  const count = outline.length;
  const level = (size: number, high: number): Vector[] => outline.map(([x, y]) => onSeat(seat, x * size * radius, y * size * radius, high * radius));
  // Its crown: a wide band of facets below, a narrow one above it, and a flat top.
  const [base, girdle, middle, table] = [level(1, -0.4), level(1, 0.12), level(0.8, 0.4), level(0.54, 0.56)];
  /** Each facet throws back light of its own. */
  const shade = (at: number, band: number): [number, number] => [((at * 7 + band * 5) % 11) / 10, ((at * 5 + band * 3) % 7) / 6];
  for (let at = 0; at < count; at += 1) {
    const next = (at + 1) % count;
    into.face([base[at], base[next], girdle[next], girdle[at]], gem, heldBy, shade(at, 0));
    into.face([girdle[at], girdle[next], middle[next]], gem, heldBy, shade(at, 1));
    into.face([girdle[at], middle[next], middle[at]], gem, heldBy, shade(at, 2));
    into.face([middle[at], middle[next], table[at]], gem, heldBy, shade(at, 3));
    into.face([middle[next], table[next], table[at]], gem, heldBy, shade(at, 4));
  }
  into.face(table, gem, heldBy, [0.95, 0.5]);
  if (rim === null) return;
  // The rim slopes, so that it catches the light seen from in front.
  const walls = [[0.42, -0.4], [0.24, 0.1], [0.12, 0.2], [0, 0.15]].map(([by, high]) => (
    into.points(widened(outline, by).map(([x, y]) => onSeat(seat, x * radius, y * radius, high * radius)), rim, heldBy)
  ));
  for (let wall = 1; wall < walls.length; wall += 1) {
    for (let at = 0; at < count; at += 1) {
      const next = (at + 1) % count;
      const [a, b, c, d] = [walls[wall - 1] + at, walls[wall - 1] + next, walls[wall] + next, walls[wall] + at];
      into.triangles.push(a, b, c, a, c, d);
    }
  }
};

/** A box with its front drawn in, sitting on its seat. */
export const setBox = (into: Fittings, seat: Seat, wide: number, tall: number, from: number, to: number, swatch: number, heldBy: number): void => {
  const level = (size: number, high: number): Vector[] => ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).map(([x, y]) => onSeat(seat, x * wide * size, y * tall * size, high));
  const [base, edge, front] = [level(1, from), level(1, from + (to - from) * 0.72), level(0.86, to)];
  for (const [low, high] of [[base, edge], [edge, front]] as const) {
    for (let at = 0; at < 4; at += 1) into.face([low[at], low[(at + 1) % 4], high[(at + 1) % 4], high[at]], swatch, heldBy);
  }
  into.face(front, swatch, heldBy);
};

const STUD_OUTLINE = ring(8, (turn) => [Math.cos(turn), Math.sin(turn)]);

/** Sets one of the many small stones of a studded tooth, cut more simply than a single one. */
export const setStud = (into: Fittings, seat: Seat, radius: number, gem: number, heldBy: number, which: number): void => {
  const level = (size: number, high: number): Vector[] => STUD_OUTLINE.map(([x, y]) => onSeat(seat, x * size * radius, y * size * radius, high * radius));
  const [base, girdle, table] = [level(1, -0.3), level(1, 0.1), level(0.46, 0.55)];
  STUD_OUTLINE.forEach((_, at) => {
    const next = (at + 1) % STUD_OUTLINE.length;
    into.face([base[at], base[next], girdle[next], girdle[at]], gem, heldBy, [0.1, 0.5]);
    into.face([girdle[at], girdle[next], table[next], table[at]], gem, heldBy, [((at * 5 + which * 3) % 8) / 7, ((at * 3 + which) % 7) / 6]);
  });
  into.face(table, gem, heldBy, [0.75 + 0.25 * ((which * 5) % 4) / 3, ((which * 3) % 7) / 6]);
};

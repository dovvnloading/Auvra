import type { CharacterKit } from './kit';
import { vertexNormals } from './surface';
import { cross, dot, meets, minus, plus, readAt, steadyRandom, unit, type Vector } from './vectors';

/**
 * THE SCALP
 *
 * What hair that is rooted in the skin (coilyHair.ts) grows on: the skin of the head, where on it hair starts and stops,
 * how it is parted, and the skin hanging hair has to lie on. Places are on the kit's plain body.
 *
 * How thickly a style grows at each place is written once, here in code. For the painter it is laid out as a picture of
 * the head seen from above, unrolled about its crown (`scalpPlace`, whose twin in skinShaders.ts reads it).
 */

/** The middle of the head: hair is told apart by which way it lies from here. */
export const HEAD_MIDDLE: Vector = [0, 7.5, 0.55];
/** How far round from the crown the picture of the scalp reaches, in radians. */
export const SCALP_REACH = 2.8;
export const SCALP_SIZE = 1024;

export const smooth = (from: number, to: number, at: number): number => {
  const share = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return share * share * (3 - 2 * share);
};
export const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

/** Where a place on the head is in the picture of the scalp, 0 to 1 both ways. */
export const scalpPlace = (place: Vector): [number, number] => {
  const [x, y, z] = unit(minus(place, HEAD_MIDDLE));
  const round = Math.acos(Math.min(1, Math.max(-1, y))) / SCALP_REACH / 2;
  const across = Math.hypot(x, z) || 1;
  return [0.5 + (x / across) * round, 0.5 + (z / across) * round];
};

/** A place on the skin: the body triangle it is on (by its first corner), where in it, and which way the skin faces. */
export interface Rooted { triangle: number; s: number; t: number; place: Vector; out: Vector }

/** Cells of the space round the body, for finding the skin nearest a place. */
const CELL = 0.1;
const REACH = 0.38;
const ROOM = { from: [-2.6, 3.6, -1.7] as Vector, cells: [52, 54, 42] as const };

/** The head's skin, and that of the neck and shoulders hair hangs on. */
export class Head {
  readonly kit: CharacterKit;
  readonly normals: Float32Array;
  /** The triangles hair can grow on, by their first corners. */
  readonly triangles: readonly number[];
  private readonly corners: readonly Vector[];
  /** The middle of each of those, and the square of how far it reaches from there. */
  private readonly rounds: readonly { middle: Vector; reach: number }[];
  /** The body vertex nearest the middle of each cell, or -1. */
  private readonly nearest: Int32Array;
  /** Body vertices of the neck, the shoulders, the back and the chest. */
  private readonly below: readonly number[];

  constructor(kit: CharacterKit) {
    this.kit = kit;
    const { corners, triangles } = kit.body;
    const { basePositions: places } = kit;
    this.normals = vertexNormals(kit.body, places, kit.bodyVertexCount);
    const found: number[] = [];
    for (let triangle = 0; triangle < triangles.length; triangle += 3) {
      const [a, b, c] = [0, 1, 2].map((at) => readAt(places, corners[triangles[triangle + at]] * 3));
      const middle = plus(plus(a, b), c).map((value) => value / 3) as Vector;
      if (middle[1] < 6.35 || dot(cross(minus(b, a), minus(c, a)), minus(middle, HEAD_MIDDLE)) <= 0) continue;
      // Not the face, nor the ears.
      if ([a, b, c, middle].some((place) => Math.max(insideHairline('soft', place), insideHairline('sharp', place)) > -0.05)) found.push(triangle);
    }
    this.triangles = found;
    this.corners = found.map((triangle) => [0, 1, 2].map((at) => corners[triangles[triangle + at]]) as Vector);

    this.rounds = this.corners.map((triangle) => {
      const places3 = triangle.map((vertex) => readAt(places, vertex * 3));
      const middle = plus(plus(places3[0], places3[1]), places3[2]).map((value) => value / 3) as Vector;
      return { middle, reach: Math.max(...places3.map((place) => dot(minus(place, middle), minus(place, middle)))) * 1.02 };
    });

    const [wide, high, deep] = ROOM.cells;
    this.nearest = new Int32Array(wide * high * deep).fill(-1);
    const away = new Float32Array(this.nearest.length).fill(REACH * REACH);
    const below: number[] = [];
    const span = Math.ceil(REACH / CELL);
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
      const place = readAt(places, vertex * 3);
      const at = place.map((value, axis) => Math.floor((value - ROOM.from[axis]) / CELL));
      // Not the mouth, nor anything else shut in.
      if (at.some((value, axis) => value < 0 || value >= ROOM.cells[axis]) || kit.openness[vertex] < 60) continue;
      if (place[1] < 6.5) below.push(vertex);
      for (let x = Math.max(0, at[0] - span); x <= Math.min(wide - 1, at[0] + span); x += 1) {
        for (let y = Math.max(0, at[1] - span); y <= Math.min(high - 1, at[1] + span); y += 1) {
          for (let z = Math.max(0, at[2] - span); z <= Math.min(deep - 1, at[2] + span); z += 1) {
            const cell = (x * high + y) * deep + z;
            const far = (ROOM.from[0] + (x + 0.5) * CELL - place[0]) ** 2 + (ROOM.from[1] + (y + 0.5) * CELL - place[1]) ** 2 + (ROOM.from[2] + (z + 0.5) * CELL - place[2]) ** 2;
            if (far < away[cell]) {
              away[cell] = far;
              this.nearest[cell] = vertex;
            }
          }
        }
      }
    }
    this.below = below;
  }

  /** The skin met going out from a place inside the head. */
  meet(way: Vector, from: Vector = HEAD_MIDDLE): Rooted | null {
    const { basePositions: places } = this.kit;
    let nearest: Rooted | null = null;
    let least = Infinity;
    this.corners.forEach((triangle, at) => {
      const { middle, reach } = this.rounds[at];
      const [x, y, z] = [middle[0] - from[0], middle[1] - from[1], middle[2] - from[2]];
      const along = x * way[0] + y * way[1] + z * way[2];
      if (along < 0 || x * x + y * y + z * z - along * along > reach) return;
      const met = meets(from, way, [triangle], places);
      if (!met || met.far >= least) return;
      least = met.far;
      const place = plus(from, way, met.far);
      const [a, b, c] = triangle.map((vertex) => readAt(places, vertex * 3));
      const [ab, ac, ap] = [minus(b, a), minus(c, a), minus(place, a)];
      const [bb, bc, cc, pb, pc] = [dot(ab, ab), dot(ab, ac), dot(ac, ac), dot(ap, ab), dot(ap, ac)];
      const size = bb * cc - bc * bc || 1;
      nearest = this.rooted(this.triangles[at], (pb * cc - pc * bc) / size, (pc * bb - pb * bc) / size);
    });
    return nearest;
  }

  rooted(triangle: number, s: number, t: number): Rooted {
    const { basePositions: places, body: { corners, triangles } } = this.kit;
    const [a, b, c] = [0, 1, 2].map((at) => corners[triangles[triangle + at]] * 3);
    const mixed = (values: Float32Array) => plus(plus(readAt(values, a).map((value) => value * (1 - s - t)) as Vector, readAt(values, b), s), readAt(values, c), t);
    return { triangle, s, t, place: mixed(places), out: unit(mixed(this.normals)) };
  }

  /** `count` places spread evenly over the scalp, the more of them where `weight` says more; none where it says 0. */
  spread(count: number, seed: number, weight: (root: Rooted) => number): Rooted[] {
    const { basePositions: places } = this.kit;
    const random = steadyRandom(seed);
    const sizes = this.corners.map((triangle) => {
      const [a, b, c] = triangle.map((vertex) => readAt(places, vertex * 3));
      return Math.hypot(...cross(minus(b, a), minus(c, a))) / 2;
    });
    const weights = this.triangles.map((triangle, at) => sizes[at] * Math.max(...[[0.33, 0.33], [0.08, 0.08], [0.84, 0.08], [0.08, 0.84]].map(([s, t]) => weight(this.rooted(triangle, s, t)))));
    const whole = weights.reduce((sum, value) => sum + value, 0);
    const out: Rooted[] = [];
    let at = 0;
    let upTo = weights[0];
    for (let made = 0; made < count; made += 1) {
      const wanted = ((made + random()) / count) * whole;
      while (at < weights.length - 1 && upTo < wanted) upTo += weights[at += 1];
      const [s, t] = [random(), random()];
      const root = s + t > 1 ? this.rooted(this.triangles[at], 1 - s, 1 - t) : this.rooted(this.triangles[at], s, t);
      if (weight(root) * sizes[at] > random() * weights[at]) out.push(root);
    }
    return out;
  }

  /** The body vertex whose skin is nearest a place, if any is near. */
  private skinBy(place: Vector): number {
    const [x, y, z] = place.map((value, axis) => Math.floor((value - ROOM.from[axis]) / CELL));
    const [wide, high, deep] = ROOM.cells;
    return x < 0 || y < 0 || z < 0 || x >= wide || y >= high || z >= deep ? -1 : this.nearest[(x * high + y) * deep + z];
  }

  /** Which way the skin nearest a place faces, and how far off it the place is, if any is near. */
  offSkin(place: Vector): { out: Vector; above: number } | null {
    const vertex = this.skinBy(place);
    if (vertex < 0) return null;
    const out = readAt(this.normals, vertex * 3);
    return { out, above: dot(minus(place, readAt(this.kit.basePositions, vertex * 3)), out) };
  }

  /** The vertex of the neck or shoulders nearest a place. */
  underneath(place: Vector): number {
    const near = this.skinBy(place);
    if (near >= 0 && this.kit.basePositions[near * 3 + 1] < 6.5) return near;
    let best = this.below[0];
    let least = Infinity;
    for (const vertex of this.below) {
      const far = Math.hypot(...minus(readAt(this.kit.basePositions, vertex * 3), place));
      if (far < least) [best, least] = [vertex, far];
    }
    return best;
  }
}

const heads = new WeakMap<CharacterKit, Head>();
export const headOf = (kit: CharacterKit): Head => {
  let head = heads.get(kit);
  if (!head) heads.set(kit, head = new Head(kit));
  return head;
};

/**
 * Hairlines, as the edge of the hair seen from the side: how far forward, then how high. A `sharp` one is cut with clippers:
 * straight over the forehead, with corners at the temples and square sideburns. A `soft` one is as it grew.
 */
const ROUND_THE_EAR = [[-1, 6.74], [-0.06, 6.74], [0.1, 6.78], [0.2, 6.88], [0.27, 7.08], [0.33, 7.33], [0.47, 7.43], [0.6, 7.4], [0.665, 7.26]] as const;
const HAIRLINES = {
  sharp: [...ROUND_THE_EAR, [0.67, 7.03], [0.83, 7.03], [0.85, 7.36], [1.03, 7.56], [1.09, 7.9], [1.16, 7.95], [2.2, 7.97], [2.2, 9.4], [-1, 9.4]],
  soft: [...ROUND_THE_EAR, [0.7, 7.12], [0.8, 7.2], [0.86, 7.42], [1.02, 7.62], [1.15, 7.84], [1.28, 7.96], [1.4, 8.02], [2.2, 8.04], [2.2, 9.4], [-1, 9.4]],
} as const;
export type Hairline = keyof typeof HAIRLINES;

/** How far inside a hairline a place is, measured from every piece of it. */
const measuredInside = (line: Hairline, y: number, z: number): number => {
  const edge = HAIRLINES[line];
  let least = Infinity;
  let inside = false;
  for (let at = 0; at < edge.length; at += 1) {
    const [az, ay] = edge[at];
    const [bz, by] = edge[(at + 1) % edge.length];
    const [ez, ey] = [bz - az, by - ay];
    const along = Math.min(1, Math.max(0, ((z - az) * ez + (y - ay) * ey) / (ez * ez + ey * ey)));
    least = Math.min(least, Math.hypot(z - az - ez * along, y - ay - ey * along));
    if (ay > y !== by > y && z < az + (ez * (y - ay)) / ey) inside = !inside;
  }
  return inside ? least : -least;
};

/** The same, measured once on a grid from the side: it is asked for at every dot of the scalp. */
const GRID = { from: [6.2, -1], step: 0.02, rows: 160, columns: 162 } as const;
const measured = new Map<Hairline, Float32Array>();

/** How far inside a hairline a place is (decimetres), and less than 0 outside it. */
export const insideHairline = (line: Hairline, [x, high, z]: Vector): number => {
  const { from, step, rows, columns } = GRID;
  // As it grew, it is not straight over the forehead: it wanders, and comes a little lower in the middle than beside it.
  const y = line === 'soft' && z > 0.9 ? high + smooth(0.9, 1.15, z) * (0.07 * (noiseAt([x * 7, 0, 0], 41) - 0.5) + 0.05 * smooth(0.22, 0, Math.abs(x)) - 0.04 * smooth(0.2, 0.4, Math.abs(x)) * smooth(0.62, 0.45, Math.abs(x))) : high;
  let grid = measured.get(line);
  if (!grid) {
    grid = Float32Array.from({ length: rows * columns }, (_, at) => measuredInside(line, from[0] + Math.floor(at / columns) * step, from[1] + (at % columns) * step));
    measured.set(line, grid);
  }
  const [down, along] = [Math.min(rows - 1.001, Math.max(0, (y - from[0]) / step)), Math.min(columns - 1.001, Math.max(0, (z - from[1]) / step))];
  const [row, column] = [Math.floor(down), Math.floor(along)];
  const at = row * columns + column;
  return mix(mix(grid[at], grid[at + 1], along - column), mix(grid[at + columns], grid[at + columns + 1], along - column), down - row);
};

/** Smooth noise over the body, 0 to 1. */
export const noiseAt = ([x, y, z]: Vector, seed = 0): number => {
  const [cx, cy, cz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const own = (i: number, j: number, k: number): number => {
    let mixed = Math.imul(cx + i, 374761393) + Math.imul(cy + j, 668265263) + Math.imul(cz + k, 2147483647) + Math.imul(seed, 1274126177);
    mixed = Math.imul(mixed ^ (mixed >>> 13), 1274126177);
    return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
  };
  const [tx, ty, tz] = [x - cx, y - cy, z - cz].map((share) => share * share * (3 - 2 * share));
  const layer = (k: number) => mix(mix(own(0, 0, k), own(1, 0, k), tx), mix(own(0, 1, k), own(1, 1, k), tx), ty);
  return mix(layer(0), layer(1), tz);
};

/**
 * How the scalp is parted into boxes for braids, twists and locs: in rows about a line, a parting that runs from the
 * forehead (`front`) to the crown (`back`), or if there is none, about the crown. Ways are out from the middle of the head.
 * Each row's boxes stand over the gaps of the next, as bricks do, so that what hangs from one covers the parting below it.
 */
export interface Parting {
  /** How large a box is, in decimetres. */
  size: number;
  back: Vector;
  front?: Vector;
}
/** A box: where its middle is, and how far inside its edges a place is (decimetres). */
export interface ScalpBox { id: number; row: number; along: number; inside: number }

/** A head is about this far from its middle to its skin. */
const HEAD_FAR = 0.95;
interface PartingFrame { step: number; line: boolean; long: number; back: Vector; ahead: Vector; aside: Vector; front: Vector; on: Vector }
const partingFrames = new WeakMap<Parting, PartingFrame>();
const frameOf = (parting: Parting): PartingFrame => {
  let frame = partingFrames.get(parting);
  if (!frame) {
    const back = unit(parting.back);
    const front = parting.front ? unit(parting.front) : back;
    const ahead = unit(plus(parting.front ? front : [0, 0, 1], back, -dot(parting.front ? front : [0, 0, 1], back)));
    const long = parting.front ? Math.acos(dot(front, back)) : 0;
    partingFrames.set(parting, frame = {
      step: parting.size / HEAD_FAR, line: Boolean(parting.front), long, back, ahead, front,
      // To the character's left.
      aside: unit(cross(back, ahead)).map((value, _, all) => value * (Math.sign(all[0]) || 1)) as Vector,
      on: plus(ahead.map((value) => value * Math.cos(long)) as Vector, back, -Math.sin(long)),
    });
  }
  return frame;
};
/** How far a row is from the line, how long the round back end of it and its straight side are, and how wide its boxes are: round the crown so that they go up in it. */
const rowOf = ({ step, line, long }: PartingFrame, row: number): [down: number, end: number, side: number, wide: number, count: number] => {
  const down = (row + (line ? 0.5 : 0)) * step;
  const end = (Math.PI / 2) * Math.sin(down);
  const count = line ? 0 : Math.max(4, Math.round((4 * end) / step));
  return [down, end, long * Math.cos(down), line ? step : (4 * end) / count, count];
};

/** The box a place is in. */
export const boxAt = (place: Vector, parting: Parting): ScalpBox => {
  const frame = frameOf(parting);
  const { step, line, long, back, ahead, aside, front, on } = frame;
  const from = minus(place, HEAD_MIDDLE);
  const far = Math.hypot(...from);
  const way = from.map((value) => value / far) as Vector;
  const across = dot(way, aside);
  const over = Math.atan2(dot(way, ahead), dot(way, back));
  const beside = line && over >= 0 && over <= long;
  const behind = !beside && over < 0 && over > long / 2 - Math.PI;
  const down = beside ? Math.asin(Math.min(1, Math.abs(across))) : Math.acos(Math.min(1, Math.max(-1, dot(way, behind || !line ? back : front))));
  const row = Math.max(0, Math.floor(down / step + (line ? 0 : 0.5)));
  const [middle, end, side, wide, count] = rowOf(frame, row);
  const off = step / 2 - Math.abs(down - middle);
  if (!row && !line) return { id: 0, row, along: 0, inside: off * far };
  // How far round from the back of the row.
  let round = beside ? end + (over / long) * side
    : behind || !line ? (Math.atan2(Math.abs(across), -dot(way, ahead)) / (Math.PI / 2)) * end
      : end + side + (Math.atan2(dot(way, on), Math.abs(across)) / (Math.PI / 2)) * end;
  if (across < 0) round = -round;
  const shift = (row % 2) / 2;
  const box = Math.round(round / wide + shift);
  const along = (box - shift) * wide;
  return { id: row * 1000 + (count ? ((box % count) + count) % count : box), row, along, inside: Math.min(off, wide / 2 - Math.abs(round - along)) * far };
};

/** The way out from the middle of the head to a place in a row, `down` from its middle and `round` along it (both in boxes). */
export const wayToBox = (parting: Parting, { row, along }: Pick<ScalpBox, 'row' | 'along'>, down = 0, round = 0): Vector => {
  const frame = frameOf(parting);
  const { step, long, back, ahead, aside, front, on } = frame;
  const [middle, end, side, wide] = rowOf(frame, row);
  const far = Math.max(0, middle + down * step);
  const at = along + round * wide;
  const [length, hand] = [Math.abs(at), Math.sign(at) || 1];
  const sum = (a: Vector, by: number, b: Vector, and: number): Vector => plus(a.map((value) => value * by) as Vector, b, and);
  if (!row && !frame.line) return sum(back, Math.cos(Math.hypot(down, round) * step), unit(sum(ahead, down + 1e-6, aside, round)), Math.sin(Math.hypot(down, round) * step));
  if (length <= end || !frame.line) {
    const turn = (length / end) * (Math.PI / 2);
    return sum(back, Math.cos(far), sum(ahead, -Math.cos(turn), aside, hand * Math.sin(turn)), Math.sin(far));
  }
  if (length <= end + side) {
    const over = ((length - end) / side) * long;
    return sum(sum(back, Math.cos(over), ahead, Math.sin(over)), Math.cos(far), aside, hand * Math.sin(far));
  }
  const turn = ((length - end - side) / end) * (Math.PI / 2);
  return sum(front, Math.cos(far), sum(aside, hand * Math.cos(turn), on, Math.sin(turn)), Math.sin(far));
};

/**
 * Rows that run back over the head from the forehead to the nape, as cornrows do: which row a place is in, counted from
 * the left, how far it is from that row's middle, and how far the row reaches to each side of that (decimetres).
 */
const ROW_MIDDLE: Vector = [0, 7.1, 0.68];
const ROW_ALONG = unit([0, -0.7, -1.65]);
const ROW_UP = unit([0, 1.65, -0.7]);
/** How far the head is from the rows' middle line, straight up from it and out to a side. */
const ROW_FAR = [1.3, 0.78] as const;
const arcOf = (angle: number): number => {
  const steps = 12;
  let arc = 0;
  for (let at = 0; at < steps; at += 1) arc += mix(ROW_FAR[0], ROW_FAR[1], Math.sin(((at + 0.5) / steps) * angle) ** 2) * (angle / steps);
  return arc;
};
const HALF_ARC = arcOf(Math.PI / 2);
export const rowAt = (place: Vector, count: number): { row: number; off: number; half: number } => {
  const from = minus(place, ROW_MIDDLE);
  const angle = Math.atan2(from[0], dot(from, ROW_UP));
  const across = (Math.sign(angle) * arcOf(Math.abs(angle))) / HALF_ARC;
  const at = ((across + 1) / 2) * count;
  const row = Math.min(count - 1, Math.max(0, Math.floor(at)));
  return { row, off: ((at - row - 0.5) / count) * 2 * HALF_ARC, half: HALF_ARC / count };
};
/** The way out from the rows' middle to a place on a row: `round` from 0 at the face to pi at the back of the neck. */
export const rowWay = (row: number, count: number, round: number): { from: Vector; way: Vector } => {
  const wanted = Math.abs(((row + 0.5) / count) * 2 - 1) * HALF_ARC;
  let [low, high] = [0, Math.PI];
  for (let at = 0; at < 24; at += 1) {
    const middle = (low + high) / 2;
    if (arcOf(middle) < wanted) low = middle;
    else high = middle;
  }
  const angle = low * Math.sign(row + 0.5 - count / 2);
  const up = plus([Math.sin(angle), 0, 0], ROW_UP, Math.cos(angle));
  return { from: ROW_MIDDLE, way: unit(plus(ROW_ALONG.map((value) => value * -Math.cos(round)) as Vector, up, Math.sin(round))) };
};

/** The scalp as the painter takes it: how thickly hair grows at each place, a byte each, `SCALP_SIZE` across. */
export const scalpPicture = (kit: CharacterKit, cover: (place: Vector) => number): Uint8Array => {
  const head = headOf(kit);
  const picture = new Uint8Array(SCALP_SIZE * SCALP_SIZE);
  const { basePositions: places, body: { corners, triangles } } = kit;
  for (const triangle of head.triangles) {
    const [a, b, c] = [0, 1, 2].map((at) => readAt(places, corners[triangles[triangle + at]] * 3));
    if (Math.max(a[1], b[1], c[1]) < 6.4) continue;
    const [pa, pb, pc] = [a, b, c].map((place) => scalpPlace(place).map((value) => value * SCALP_SIZE - 0.5));
    const size = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    if (Math.abs(size) < 1e-6) continue;
    const [left, right] = [Math.floor(Math.min(pa[0], pb[0], pc[0])) - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])) + 1];
    const [top, bottom] = [Math.floor(Math.min(pa[1], pb[1], pc[1])) - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])) + 1];
    // A little past its edges, so that no line is left between two.
    const past = 1.2 / Math.sqrt(Math.abs(size));
    for (let row = Math.max(0, top); row <= Math.min(SCALP_SIZE - 1, bottom); row += 1) {
      for (let column = Math.max(0, left); column <= Math.min(SCALP_SIZE - 1, right); column += 1) {
        const s = ((column - pa[0]) * (pc[1] - pa[1]) - (row - pa[1]) * (pc[0] - pa[0])) / size;
        const t = ((pb[0] - pa[0]) * (row - pa[1]) - (pb[1] - pa[1]) * (column - pa[0])) / size;
        if (s < -past || t < -past || s + t > 1 + past) continue;
        const share = Math.min(1, Math.max(0, cover(plus(plus(a, minus(b, a), s), minus(c, a), t))));
        const at = row * SCALP_SIZE + column;
        picture[at] = Math.max(picture[at], Math.round(share * 255));
      }
    }
  }
  return picture;
};

import { COLUMN_DOTS, COLUMN_HALF, COLUMN_LENGTH, DRAWN_TO_MIDDLE, DRAWN_TO_ROW, FINE_HAIRS, FULL_MAT, MATS, TUFTS_OF_COILS, WOUND, columnPart, type CoilColumn, type PicturePart } from './coilPictures';
import { strandChance } from './hairStrands';
import type { CharacterKit, GrownHair, HairCord, KitItem, KitScale } from './kit';
import type { CharacterRecipe } from './recipe';
import { HEAD_MIDDLE, boxAt, headOf, insideHairline, mix, noiseAt, rowAt, rowWay, smooth, wayToBox, type Hairline, type Head, type Parting, type Rooted, type ScalpBox } from './scalp';
import { cross, dot, minus, plus, steadyRandom, unit, type Vector } from './vectors';

/**
 * COILY HAIR
 *
 * Hair that coils grows out from the head, not down it, and is worn in ways straight hair is not: cut close and faded,
 * picked out round, twisted, locked, or parted and braided. So these styles are not sheets laid over the head like the
 * kit's own (hairLocks.ts) but grown here, each hair rooted in the scalp: afros are mats of coils in many layers, and
 * braids, twists and locs are cords with a thickness, which hang and lie on the neck and shoulders.
 *
 * A style is grown once on the kit's plain body, when it is first worn, and is then an add-on like any other: every
 * point hangs from the skin it is rooted in, and what falls past the jaw partly from the shoulder under it.
 */

/** The body vertices a point hangs from, and how much from each. */
interface Hold { vertices: Vector; shares: Vector }

interface CoilyStyle {
  id: string;
  label: string;
  /** How strongly it shines: coils that stand every way hardly do, but braids and what is combed flat does. */
  shine: number;
  /** How thickly its roots show at a place on the head, 0 to 1: where it is parted or cut to the skin, not at all. */
  cover: (place: Vector) => number;
  /** The shortest and the longest it can be, in times as long as it is made; without this it has only its own length. */
  length?: readonly [least: number, most: number];
  grow: (into: Growth, long: number) => void;
}

/** How many times as long hair is at a setting: `least` at -1, 1 at 0 and `most` at 1. */
export const lengthened = (setting: number, [least, most]: readonly [number, number]): number => 1 + (setting < 0 ? 1 - least : most - 1) * setting;

/** Where what hangs down to a height ends when it is so many times as long: measured from the crown. */
const downTo = (level: number, long: number): number => 8.1 - (8.1 - level) * long;

const UP: Vector = [0, 1, 0];
const around = (random: () => number): Vector => unit([random() - 0.5, random() - 0.5, random() - 0.5]);
/** Any direction across another. */
const acrossFrom = (way: Vector, like: Vector = Math.abs(way[1]) < 0.9 ? UP : [1, 0, 0]): Vector => unit(cross(like, way));

interface CordLook { up: Vector; deep?: number; column: CoilColumn; sides?: number; light: number | ((at: number) => number); wide: number; /** Where in the picture it starts. */ far?: number; /** How far along its strand it is so far down, if not as far. */ along?: (down: number) => number; /** Something can be threaded on it, and it hangs free of the head from this ring on. */ free?: number }

/** Where the strands of something wound are across it, and how thick, where the picture of it is `far` down. */
const strandsAt = ({ turns, strands, across, thick, deep, twice }: (typeof WOUND)[keyof typeof WOUND], far: number): Vector[] => Array.from({ length: strands }, (_, strand) => {
  const angle = (far * turns + strand / strands) * 2 * Math.PI;
  return [(Math.sin(angle) * across) / COLUMN_HALF, ((twice ? Math.sin(2 * angle) : Math.cos(angle)) * deep) / COLUMN_HALF, thick / COLUMN_HALF];
});

/** A style being grown: its points, what each hangs from, and the triangles between them. */
class Growth {
  readonly head: Head;
  readonly random: () => number;
  private readonly places: number[] = [];
  private readonly normals: number[] = [];
  private readonly tints: number[] = [];
  private readonly uvs: number[] = [];
  private readonly holds: number[] = [];
  private readonly shares: number[] = [];
  private readonly triangles: number[] = [];
  /** How far along its strand each point is, and which strand that is and where it grows: the one being grown now. */
  private readonly alongs: number[] = [];
  private readonly strands: number[] = [];
  private readonly homes: number[] = [];
  private strandNow = -1;
  private homeNow: Vector = [0, 0, 0];
  private strandCount = 0;
  private readonly cords: HairCord[] = [];

  constructor(kit: CharacterKit, seed: number) {
    this.head = headOf(kit);
    this.random = steadyRandom(seed);
  }

  /** What a point hangs from: the skin it is rooted in. */
  hold({ triangle, s, t }: Rooted): Hold {
    const { corners, triangles } = this.head.kit.body;
    const vertices = [0, 1, 2].map((at) => corners[triangles[triangle + at]]) as Vector;
    return { vertices, shares: [1 - s - t, s, t] };
  }

  /**
   * What the points of something long hang from: past the jaw less and less from the skin it is rooted in, and more and
   * more from the shoulder it passes and from what is under its end. All of its points share these, or it would stretch.
   */
  hangs(root: Rooted, path: readonly Vector[]): Hold[] {
    const own = this.hold(root);
    const last = path.length - 1;
    const passes = path.findIndex(([, y]) => y < 5.9);
    const at = passes < 0 ? last : passes;
    const [from, end] = [path[at], path[last]];
    if (end[1] > 6.7) return path.map(() => own);
    const [shoulder, under] = [this.head.underneath(from), this.head.underneath(end)];
    return path.map((place, one) => {
      const low = smooth(6.7, 5.8, place[1]);
      if (!low) return own;
      const down = one > at ? (low * (one - at)) / (last - at) : 0;
      return { vertices: [own.vertices[0], shoulder, under], shares: [1 - low, low - down, down] };
    });
  }

  /** What comes next is another strand: the next one, or one of a number where several things are of the same; null for many strands at once. */
  strand(home: Vector, number: number | null = this.strandCount += 1): void {
    this.strandNow = number === null ? -1 : strandChance(number);
    this.homeNow = home;
  }

  point(place: Vector, normal: Vector, light: number, u: number, v: number, { vertices, shares }: Hold, along: number): number {
    this.alongs.push(along);
    this.strands.push(this.strandNow);
    this.homes.push(...this.homeNow);
    this.places.push(...place);
    this.normals.push(...normal);
    this.tints.push(light);
    this.uvs.push(u, v);
    this.holds.push(...vertices);
    this.shares.push(...shares);
    return this.tints.length - 1;
  }

  triangle(a: number, b: number, c: number): void { this.triangles.push(a, b, c); }

  /** A square card of coils: its corners droop round the head, and take light as part of what it lies on. */
  card(middle: Vector, facing: Vector, round: Vector, half: number, light: number, [left, right, top, bottom]: PicturePart, hold: Hold, along: number): void {
    this.strand(middle);
    const one = acrossFrom(facing, around(this.random));
    const other = cross(facing, one);
    const first = this.tints.length;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const off = plus(one.map((value) => value * x) as Vector, other, y);
      this.point(plus(plus(middle, off, half), round, -half * half * 0.6), unit(plus(round, off, 0.14)), light, x < 0 ? left : right, y < 0 ? top : bottom, hold, along);
    }
    this.triangle(first, first + 1, first + 2);
    this.triangle(first, first + 2, first + 3);
  }

  /** A card standing on its edge, of coils that grow along `way`. */
  tuft(from: Vector, way: Vector, round: Vector, half: number, length: number, light: number, [left, right, top, bottom]: PicturePart, hold: Hold): void {
    this.strand(from);
    const across = acrossFrom(way, around(this.random));
    const first = this.tints.length;
    for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      this.point(plus(plus(from, across, x * half), way, y * length), unit(plus(round, across, 0.2 * x)), light, x < 0 ? left : right, y ? bottom : top, hold, 0.6 + 0.4 * y);
    }
    this.triangle(first, first + 1, first + 2);
    this.triangle(first, first + 2, first + 3);
  }

  /** A flat strip along a path, `half` as wide at each point, lying across `flat`. */
  strip(path: readonly Vector[], holds: readonly Hold[], half: (down: number) => number, flat: (at: number, way: Vector) => Vector, normal: (at: number) => Vector, light: number, column: CoilColumn, wide: number, along: (down: number) => number): void {
    this.strand(path[path.length >> 1]);
    const [left, right] = columnPart(column);
    let far = this.random();
    const first = this.tints.length;
    path.forEach((place, at) => {
      const way = unit(minus(path[Math.min(path.length - 1, at + 1)], path[Math.max(0, at - 1)]));
      const across = flat(at, way);
      if (at) far += Math.hypot(...minus(place, path[at - 1])) / (2 * wide * COLUMN_LENGTH);
      const reach = half(at / (path.length - 1));
      for (const side of [-1, 1]) this.point(plus(place, across, side * reach), unit(plus(normal(at), across, side * 0.45)), light, side < 0 ? left : right, far, holds[at], along(at / (path.length - 1)));
      if (at) {
        const here = first + at * 2;
        this.triangle(here - 2, here - 1, here);
        this.triangle(here - 1, here + 1, here);
      }
    });
  }

  /** A cord along a path, its broad side turned to `up` where it starts: `half` as wide at each point, and shaped by what it is wound of. */
  cord(path: readonly Vector[], holds: readonly Hold[], half: (down: number) => number, { up, deep = 1, column, sides = 6, light, wide, far: start, along = (down) => down, free }: CordLook): void {
    const [left, right] = columnPart(column);
    const wound = column === 'braid' || column === 'twist' ? WOUND[column] : null;
    let far = start ?? this.random();
    let over = up;
    const ups: Vector[] = [];
    const first = this.tints.length;
    path.forEach((place, at) => {
      const way = unit(minus(path[Math.min(path.length - 1, at + 1)], path[Math.max(0, at - 1)]));
      over = unit(plus(over, way, -dot(over, way)));
      ups.push(over);
      const across = cross(over, way);
      if (at) far += Math.hypot(...minus(place, path[at - 1])) / (2 * wide * COLUMN_LENGTH);
      const reach = half(at / (path.length - 1));
      const strands = wound && strandsAt(wound, far);
      const lit = typeof light === 'number' ? light : light(at);
      for (let side = 0; side < sides; side += 1) {
        const angle = (side / sides) * 2 * Math.PI;
        const [x, y] = [Math.cos(angle), Math.sin(angle)];
        const normal = unit(plus(across.map((value) => value * x * deep) as Vector, over, y));
        // Out to the farthest of its strands that way.
        const out = strands ? Math.max(0.34, ...strands.map(([sx, sy, thick]) => {
          const along = sx * x + sy * y;
          const under = thick * thick - (sx * sx + sy * sy - along * along);
          return under > 0 ? along + Math.sqrt(under) : 0;
        })) : 1;
        // Not quite as deep as they are: the picture has the rest, and few points would make spikes of it.
        const round = mix(1, out, 0.62);
        this.point(plus(plus(place, across, x * round * reach), over, y * round * reach * deep), normal, lit, mix(left, right, 0.5 + (x * out * COLUMN_HALF) / COLUMN_DOTS), far, holds[at], along(at / (path.length - 1)));
      }
      if (!at) return;
      const here = first + at * sides;
      for (let side = 0; side < sides; side += 1) {
        const next = (side + 1) % sides;
        this.triangle(here - sides + side, here - sides + next, here + side);
        this.triangle(here - sides + next, here + next, here + side);
      }
    });
    if (free !== undefined) this.cords.push({ number: this.cords.length + 1, first, sides, places: path, reach: path.map((_, at) => half(at / (path.length - 1))), ups, deep, free });
    // Its end, closed.
    const last = this.tints.length - sides;
    for (let side = 1; side < sides - 1; side += 1) this.triangle(last, last + side, last + side + 1);
  }

  /** Something dark and full of coils under the rest, so that no skin is seen through it: a triangle of it. */
  patch(places: readonly [Vector, Vector, Vector], normals: readonly Vector[], light: number, holds: readonly Hold[], along: number): void {
    this.strand(places[0], null);
    const [left, right, top, bottom] = FULL_MAT;
    const [ab, ac] = [minus(places[1], places[0]), minus(places[2], places[0])];
    const one = unit(ab);
    const other = unit(plus(ac, one, -dot(ac, one)));
    const flat = [[0, 0], [dot(ab, one), 0], [dot(ac, one), dot(ac, other)]];
    const low = Math.min(...flat.map(([x]) => x));
    // 3 centimetres of it to the picture, or less where the triangle is larger.
    const size = Math.max(0.3, ...flat.map(([x, y]) => Math.max(x - low, y) * 1.05));
    const room = [Math.max(...flat.map(([x]) => x - low)), Math.max(...flat.map(([, y]) => y))].map((reach) => this.random() * (1 - reach / size));
    const made = places.map((place, at) => this.point(place, normals[at], light, mix(left, right, (flat[at][0] - low) / size + room[0]), mix(top, bottom, flat[at][1] / size + room[1]), holds[at], along));
    this.triangle(made[0], made[1], made[2]);
  }

  /** What was grown, as the parts of an add-on. */
  finish(scales: readonly (KitScale | null)[]): Pick<KitItem, 'vertexCount' | 'anchorVertices' | 'anchorWeights' | 'anchorOffsets' | 'surface'> & { grown: GrownHair } {
    const count = this.tints.length;
    if (count > 65535) throw new Error(`A hair style has grown too large: ${count}.`);
    const { basePositions } = this.head.kit;
    const offsets = Float32Array.from(this.places, (value, at) => {
      const [vertex, axis] = [Math.floor(at / 3) * 3, at % 3];
      let from = 0;
      for (let hold = 0; hold < 3; hold += 1) from += basePositions[this.holds[vertex + hold] * 3 + axis] * this.shares[vertex + hold];
      return value - from;
    });
    const tints = new Uint8Array(count * 3);
    this.tints.forEach((light, at) => {
      // No two locks are quite as warm.
      const warm = (((at >> 2) * 0.618) % 1 - 0.5) * 0.06;
      tints.set([light * (1 + warm), light, light * (1 - warm)].map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255)), at * 3);
    });
    if (scales.some((scale) => scale && !(scale.length > 0))) throw new Error('The kit measures its hair by nothing.');
    return {
      vertexCount: count,
      anchorVertices: Uint16Array.from(this.holds), anchorWeights: Float32Array.from(this.shares), anchorOffsets: offsets,
      surface: { corners: Uint16Array.from({ length: count }, (_, at) => at), uvs: Float32Array.from(this.uvs), triangles: Uint16Array.from(this.triangles) },
      grown: { cords: this.cords, normals: Float32Array.from(this.normals), tints, strands: { along: Float32Array.from(this.alongs), strand: Float32Array.from(this.strands), home: Float32Array.from(this.homes) } },
    };
  }
}

/** Where coils stand: from a place, which way, how far, and how far from the edge of the hair. */
interface Stand { place: Vector; out: Vector; long: number; edge: number; hold: Hold; /** Which way the outside of the hair faces there, if not the way it grows. */ facing?: Vector; /** How far along its strands it is where it starts, if not at their roots. */ from?: number }

/** How coils are laid: how large the cards of them are, how far they tilt, how many loose tufts there are, how deep they start and how much clumps differ in light. */
interface Fluff { size: number; tilt?: number; tufts?: number; deepest?: number; uneven?: number }

/** Coils in many layers, thickest at the outside, with loose ones standing out of them. */
const fluff = (into: Growth, stands: readonly Stand[], { size, tilt = 0.5, tufts = 0.4, deepest = 0.45, uneven = 1 }: Fluff): void => {
  const { random } = into;
  for (const { place, out, long, edge, hold, facing = out, from = 0 } of stands) {
    // At the edge of the hair its depth is seen, so there are coils all the way down.
    const high = edge < 0.28 ? 0.1 + 0.92 * random() ** 0.7 : random() < 0.3 ? mix(deepest, 0.8, random()) : 0.8 + 0.24 * random();
    // Shorter than it is wide it would stick out in flakes.
    const near = Math.min(1, 0.45 + edge / 0.22) * Math.min(1, 0.45 + long / 0.1);
    // Clumps of it catch the light, others not.
    const clump = noiseAt(place.map((value, axis) => (value + out[axis] * long) * 5) as Vector, 3);
    const light = (0.6 + 0.36 * high) * mix(0.95, (0.66 + 0.55 * clump) * (0.94 + 0.12 * random()), uneven);
    // Some stand on their edge, or where the hair is seen against what is behind it there would be only edges.
    const lean = random() < 0.38 ? 2.4 : tilt;
    into.card(plus(place, out, long * high), unit(plus(facing, around(random), lean)), facing, size * (0.7 + 0.6 * random()) * near, light, MATS[Math.floor(random() * MATS.length)], hold, from + (1 - from) * Math.min(1, high));
    if (random() < tufts) {
      const way = unit(plus(out, around(random), 0.55));
      const length = Math.min(size * 1.5, 0.01 + long * 1.2) * (0.6 + 0.6 * random()) * near;
      into.tuft(plus(place, out, long * 0.99 - length * 0.55), way, facing, length * 0.62, length, 0.75 + 0.3 * random(), TUFTS_OF_COILS[Math.floor(random() * TUFTS_OF_COILS.length)], hold);
    }
  }
};

/** The scalp lifted, dark and full of coils: what is seen between the outer ones. */
const core = (into: Growth, stands: (root: Rooted) => Pick<Stand, 'out' | 'long' | 'edge' | 'facing'>, share: number, light = 0.4): void => {
  const { head } = into;
  for (const triangle of head.triangles) {
    const roots = [[0, 0], [1, 0], [0, 1]].map(([s, t]) => head.rooted(triangle, s, t));
    const stood = roots.map(stands);
    if (stood.every(({ long, edge }) => edge <= 0 || long < 0.05)) continue;
    const places = roots.map(({ place }, at) => plus(place, stood[at].out, Math.max(-0.02, stood[at].long * share * smooth(0, 0.32, stood[at].edge) - 0.01))) as [Vector, Vector, Vector];
    into.patch(places, stood.map(({ out, facing }) => facing ?? out), light, roots.map((root) => into.hold(root)), share);
  }
};

/** How far along its strands hair is where it is tied. */
const TIED = 0.35;

/** A ball of coils on a head, all of it hanging from one place. */
const puff = (into: Growth, root: Rooted, middle: Vector, reach: Vector, count: number, size: number): void => {
  const { random } = into;
  const hold = into.hold(root);
  const stands = Array.from({ length: count }, (_, at): Stand => {
    // Evenly round it.
    const y = 1 - (2 * (at + 0.5)) / count;
    const angle = at * 2.39996 + random() * 0.4;
    const way: Vector = [Math.sqrt(1 - y * y) * Math.cos(angle), y, Math.sqrt(1 - y * y) * Math.sin(angle)];
    const far = 1 / Math.hypot(way[0] / reach[0], way[1] / reach[1], way[2] / reach[2]);
    return { place: middle, out: way, long: far * (0.94 + 0.1 * noiseAt(way.map((value) => value * 2.5) as Vector, 5)), edge: 1, hold, from: TIED };
  });
  fluff(into, stands, { size, deepest: 0.72 });
  const [rows, columns] = [8, 12];
  const at = (row: number, column: number): Vector => {
    const [down, round] = [(row / rows) * Math.PI, (column / columns) * 2 * Math.PI];
    return [Math.sin(down) * Math.cos(round), Math.cos(down), Math.sin(down) * Math.sin(round)];
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const [a, b, c, d] = [at(row, column), at(row, column + 1), at(row + 1, column + 1), at(row + 1, column)];
      for (const three of [[a, b, c], [a, c, d]]) {
        into.patch(three.map((way) => plus(middle, way.map((value, axis) => value * reach[axis] * 0.74) as Vector)) as [Vector, Vector, Vector], three, 0.36, [hold, hold, hold], mix(TIED, 1, 0.74));
      }
    }
  }
};

/** Something that hangs from the head, before it falls. */
interface Hanging {
  root: Rooted;
  thick: number;
  /** Which way it leaves the head. */
  start: Vector;
  /** How long it is, or how far down it reaches. */
  length?: number;
  level?: number;
  /** How far the hair under it holds it off the head, once it has come some way. */
  lift?: number;
  /** Which side of the face it goes to, if not the one it is on; 0 for one that may fall over the forehead. */
  side?: number;
  /** Laid along these places first. */
  laid?: readonly Vector[];
}

/** The face is kept clear: what would fall over it goes to its side. */
const offFace = ([x, y, z]: Vector, side: number): Vector => {
  if (!side || y > 8.1 || y < 6 || z < 0.85) return [x, y, z];
  // What comes down by the temple hangs beside the cheek, not on it.
  const back = 0.014 * smooth(0.92, 1.12, z) * smooth(8, 7.7, y) * smooth(6.2, 6.6, y);
  const least = 0.8 * smooth(0.85, 1.15, z) * smooth(8.1, 7.75, y) * smooth(6, 6.4, y);
  return x * side < least ? [x + (least * side - x) * 0.35, y, z - 0.012 - back] : [x, y, z - back];
};

/** The top of the shoulder, front to back: what comes down on it slides off before it or behind it. */
const SHOULDER_TOP = 0.14;

/**
 * Lets things hang. Each is first laid out from its root as it would fall alone, over the head and the hair under it, and
 * then all of them together come to rest: they bend but have no corners, keep off the skin, the clothes and each other.
 */
const hang = (into: Growth, hangings: readonly Hanging[], { stiff = 0.25, droop = 2.2, gap = 0.1, passes = 60 }: { stiff?: number; droop?: number; gap?: number; passes?: number } = {}): Vector[][] => {
  const { head } = into;
  /** Moves a place clear of the skin, and of the clothes on it. */
  const clear = (place: Vector, by: number, fore: number): Vector => {
    const found = head.offSkin(place);
    if (!found) return place;
    const { out, above } = found;
    const low = smooth(6.45, 6.05, place[1]);
    const wanted = by + (0.13 + 0.09 * smooth(0, -0.3, place[2])) * low;
    if (above >= wanted) return place;
    const most = Math.min(0.12, wanted - above);
    if (!low) return plus(place, out, most);
    // Pushed up and forward or back, but hardly out along the shoulder.
    const slide = low * smooth(0.35, 0.8, out[1]);
    return plus(plus(place, [out[0] * (1 - 0.85 * low), out[1], out[2]], most), [0, 0, fore], 0.05 * slide);
  };
  const strands = hangings.map(({ root, length = Infinity, level = -Infinity, thick, start, lift = 0, side = sideOf(root), laid }) => {
    const from = laid ? laid[laid.length - 1] : plus(root.place, root.out, thick * 0.35);
    const points: Vector[] = [from];
    let fore = 0;
    let way = start;
    for (let gone = gap; gone <= length + gap / 2 && points.length < 84; gone += gap) {
      const last = points[points.length - 1];
      if (last[1] < level && gone > 0.3) break;
      way = unit(plus(way, [0, -1, 0], droop * gap));
      let next = plus(last, way, gap);
      if (!fore && next[1] < 6.7) fore = next[2] > SHOULDER_TOP + 0.05 ? 1 : -1;
      next = clear(offFace(next, side), offAt(thick, lift, gone), fore);
      way = unit(minus(next, last));
      points.push(plus(last, way, gap));
    }
    // None falls quite straight, or those of every other row would hang one before the other with gaps between.
    return { points, thick, lift, start, side, fore: fore || 1, sway: 0.004 * (into.random() - 0.5), level };
  });
  const widest = Math.max(...strands.map(({ thick }) => thick)) * 2;
  const cellOf = (point: Vector) => (Math.floor(point[0] / widest) + 500) * 1e6 + (Math.floor(point[1] / widest) + 500) * 1e3 + Math.floor(point[2] / widest) + 500;
  for (let pass = 0; pass < passes; pass += 1) {
    // Pushed apart where they lie in one another; at the end each only evens out the bends that has left in it.
    const near = new Map<number, { points: Vector[]; at: number; thick: number }[]>();
    if (pass < passes - 8) for (const { points, thick } of strands) {
      for (let at = 2; at < points.length; at += 1) {
        const key = cellOf(points[at]);
        for (let x = -1; x <= 1; x += 1) for (let y = -1; y <= 1; y += 1) for (let z = -1; z <= 1; z += 1) {
          for (const other of near.get(key + x * 1e6 + y * 1e3 + z) ?? []) {
            if (other.points === points) continue;
            const apart = minus(points[at], other.points[other.at]);
            const far = Math.hypot(...apart) || 1;
            const wanted = (thick + other.thick) * 0.94;
            if (far >= wanted) continue;
            const push = (0.35 * (wanted - far)) / far;
            points[at] = plus(points[at], apart, push);
            other.points[other.at] = plus(other.points[other.at], apart, -push);
          }
        }
        if (!near.has(key)) near.set(key, []);
        near.get(key)!.push({ points, at, thick });
      }
    }
    // Down the back they close up side by side, so that the neck is not seen between them.
    const levels = new Map<number, { points: Vector[]; at: number; thick: number }[]>();
    for (const { points, thick, fore } of strands) {
      if (fore > 0) continue;
      points.forEach(([x, y], at) => {
        if (at < 2 || y > 7.3 || Math.abs(x) > 0.95) return;
        const level = Math.floor(y / gap);
        if (!levels.has(level)) levels.set(level, []);
        levels.get(level)!.push({ points, at, thick });
      });
    }
    for (const row of levels.values()) {
      row.sort((one, other) => one.points[one.at][0] - other.points[other.at][0]);
      for (let at = 1; at < row.length; at += 1) {
        const [one, other] = [row[at - 1], row[at]];
        const open = other.points[other.at][0] - one.points[one.at][0] - (one.thick + other.thick) * 0.68;
        if (open <= 0) continue;
        one.points[one.at] = plus(one.points[one.at], [1, 0, 0], open * 0.38);
        other.points[other.at] = plus(other.points[other.at], [-1, 0, 0], open * 0.38);
      }
    }
    for (const { points, thick, lift, start, side, fore, sway } of strands) {
      for (let at = 1; at < points.length; at += 1) {
        const before = points[at - 1];
        const ahead = at > 1 ? unit(minus(before, points[at - 2])) : start;
        // It falls, but would rather go on the way it came: most of all where it leaves the head, or a corner would be left in it.
        const past = smooth(7.1, 6.3, points[at][1]);
        let here = plus(points[at], [at * gap > 0.5 ? sway : 0, -0.012 - 0.02 * past, 0], 1);
        here = plus(here, minus(plus(before, ahead, gap), here), at === 1 ? 0.7 : stiff * (1 - 0.6 * past));
        // It comes down before the shoulder or behind it, not on it; and what falls down the back falls together.
        if (past) here = [here[0] * (1 - 0.0024 * past), here[1], here[2] + 0.012 * past * fore * smooth(0.5, 0.2, (here[2] - SHOULDER_TOP) * fore)];
        here = clear(offFace(here, side), offAt(thick, lift, at * gap), fore);
        points[at] = plus(before, unit(minus(here, before)), gap);
      }
      // Evened out along its length.
      for (let at = 2; at < points.length - 1; at += 1) points[at] = points[at].map((value, axis) => value * 0.7 + 0.15 * (points[at - 1][axis] + points[at + 1][axis])) as Vector;
    }
  }
  // Some have come to hang lower than they were to.
  return strands.map(({ points, level }, at) => [...(hangings[at].laid?.slice(0, -1) ?? []), ...points.filter(([, y], one) => one < 6 || y > level - 0.04)]);
};
/** How far off the skin something is kept that has come so far from its root. */
const offAt = (thick: number, lift: number, gone: number): number => thick * 0.8 + 0.006 + lift * smooth(0.1, 1.3, gone);

/** A path with more points along it, curving through those it has. */
const finer = (path: readonly Vector[], step: number): Vector[] => {
  const out: Vector[] = [path[0]];
  for (let at = 0; at < path.length - 1; at += 1) {
    const [a, b, c, d] = [path[Math.max(0, at - 1)], path[at], path[at + 1], path[Math.min(path.length - 1, at + 2)]];
    const count = Math.max(1, Math.round(Math.hypot(...minus(c, b)) / step));
    for (let part = 1; part <= count; part += 1) {
      const t = part / count;
      out.push(b.map((_, axis) => 0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t ** 3)) as Vector);
    }
  }
  return out;
};

/** A path cut where the strands of a braid or twist that starts `far` down its picture stand out most to one side and then the other, so that few points show each; or only every so many times. */
const cutToStrands = (path: readonly Vector[], column: 'braid' | 'twist', wide: number, far: number, times = 1): Vector[] => {
  const { turns, strands, twice } = WOUND[column];
  const picture = 2 * wide * COLUMN_LENGTH;
  // A braid's go out to the left and the right in turn; a twist's to both at once, and then to neither.
  const every = 1 / (turns * strands * 2);
  const least = twice ? every / 2 : 0;
  const out: Vector[] = [path[0]];
  let gone = far;
  let next = (Math.floor((far - least) / every) + 1) * every + least;
  for (let at = 1; at < path.length; at += 1) {
    const [from, to] = [path[at - 1], path[at]];
    const long = Math.hypot(...minus(to, from)) / picture;
    while (next <= gone + long) {
      if (next - far > every * 0.3) out.push(plus(from, minus(to, from), (next - gone) / long));
      next += every * times;
    }
    gone += long;
  }
  return out;
};

/** What cords are made of. */
interface Corded {
  column: 'braid' | 'twist' | 'loc';
  deep?: number;
  sides?: number;
  /** How far apart the points of a loc are. */
  step?: number;
  /** Braids and twists have points for every so many of the strands that stand out of them. */
  times?: number;
  stiff?: number;
  droop?: number;
  gap?: number;
}

/** Hangs cords of a kind from places on the scalp. */
const cords = (into: Growth, hangings: readonly Hanging[], { column, deep, sides, step = 0.09, times = 1, ...rest }: Corded): void => {
  const { random } = into;
  const paths = hang(into, hangings, rest);
  paths.forEach((path, one) => {
    const { root, thick, lift = 0 } = hangings[one];
    const far = random();
    // Those that start low down lie under all the others.
    const points = column === 'loc' ? finer(path, step) : cutToStrands(finer(path, 0.03), column, thick, far, root.place[1] < 7.6 ? 3 : times);
    const holds = into.hangs(root, points);
    // Darker near the head, and what lies under the rest of it darker all the way.
    const own = (0.82 + 0.26 * random()) * mix(0.72, 1, smooth(0, 0.12, lift));
    const uneven = random() * 40;
    const whole = points.length - 1;
    // A loc is nowhere quite as thick as it is elsewhere.
    const half = (down: number) => thick * (0.3 + 0.7 * smooth(0, 0.12 / (whole * 0.04), down)) * (1 - 0.5 * smooth(0.95, 1, down))
      * (column === 'loc' ? 0.84 + 0.32 * noiseAt([down * whole * step * 4.5, uneven, 0], 9) : 1 - 0.14 * down);
    into.strand(root.place, one + 1);
    into.cord(points, holds, half, { up: root.out, deep, column, sides, light: (at) => own * (0.7 + 0.3 * smooth(0, 0.16, at / whole)), wide: thick, far, free: 0 });
  });
};

/** A box of the scalp that hair hangs from. */
interface BoxRoot { root: Rooted; box: ScalpBox }

/** A root for each box the scalp is parted into, where enough of the box is hair. */
const boxRoots = (into: Growth, line: Hairline, parting: Parting): BoxRoot[] => {
  const best = new Map<number, BoxRoot & { inside: number }>();
  for (const root of into.head.spread(9000, 11, ({ place }) => (insideHairline(line, place) > 0.02 ? 1 : 0))) {
    const box = boxAt(root.place, parting);
    const inside = Math.min(box.inside, insideHairline(line, root.place) - 0.02);
    if (inside > parting.size * 0.16 && inside > (best.get(box.id)?.inside ?? 0)) best.set(box.id, { root, box, inside });
  }
  return [...best.values()];
};

const bald = new WeakMap<Parting, Map<number, boolean>>();
/** Whether the hair of a box is too little for something to hang from it, as at the edge of the hair. It is drawn into the boxes beside it. */
const isSliver = (line: Hairline, parting: Parting, box: ScalpBox, far: number): boolean => {
  let known = bald.get(parting);
  if (!known) bald.set(parting, known = new Map());
  let sliver = known.get(box.id);
  if (sliver === undefined) {
    const steps = [-0.32, -0.16, 0, 0.16, 0.32];
    known.set(box.id, sliver = !steps.some((down) => steps.some((round) => insideHairline(line, plus(HEAD_MIDDLE, wayToBox(parting, box, down, round), far)) - 0.02 > parting.size * 0.16)));
  }
  return sliver;
};

/** The hair of a box drawn together from all over it to where what hangs from it starts, `thick` as that is and going off its own `way`: it lies flat at the parting and rises to the middle. */
const drawnUp = (into: Growth, line: Hairline, parting: Parting, { root, box }: BoxRoot, number: number, thick: number, way: Vector = [0, 0, 0]): void => {
  const { head, random } = into;
  into.strand(root.place, number);
  const around = 12;
  const [left, right, top, bottom] = DRAWN_TO_MIDDLE[Math.floor(random() * DRAWN_TO_MIDDLE.length)];
  // No two boxes are alike: each has the picture turned its own way.
  const [turned, across, down] = [random() < 0.5, random() < 0.5 ? -1 : 1, random() < 0.5 ? -1 : 1];
  const rings = [0, 0.3, 0.62, 0.9];
  const middle = unit(minus(root.place, HEAD_MIDDLE));
  const light = 0.92 + 0.16 * random();
  const add = (place: Vector, normal: Vector, x: number, y: number, hold: Hold): number => {
    const [u, v] = turned ? [y * across, x * down] : [x * across, y * down];
    return into.point(place, normal, light, mix(left, right, 0.5 + 0.5 * u), mix(top, bottom, 0.5 + 0.5 * v), hold, 0);
  };
  let first = 0;
  for (let at = 0; at < around; at += 1) {
    // From the edge of a square, or where the hair ends, to its middle. A few hairs lie over the parting.
    const [corner1, corner2] = [0, 1].map((next) => [[1, 1], [-1, 1], [-1, -1], [1, -1]][(Math.floor(at / 3) + next) % 4]);
    const [x, y] = [0, 1].map((axis) => mix(corner1[axis], corner2[axis], (at % 3) / 3));
    const corner = unit(wayToBox(parting, box, y * 0.505, x * 0.505));
    let reach = 1;
    const on = (share: number): Rooted | null => head.meet(unit(mixed(corner, middle, 1 - reach * (1 - share))));
    // Hair does not all start on one line.
    const least = 0.002 + 0.045 * random();
    const ends = (edge: Rooted | null) => !edge || insideHairline(line, edge.place) < least;
    // It takes in the hair before it that is too little for a box of its own.
    for (reach = 1.06; reach < 2; reach += 0.06) {
      const edge = on(0);
      if (ends(edge)) break;
      const next = boxAt(edge!.place, parting);
      if (next.id !== box.id && !isSliver(line, parting, next, Math.hypot(...minus(edge!.place, HEAD_MIDDLE)))) break;
    }
    reach -= 0.06;
    while (reach > 0.15 && ends(on(0))) reach -= 0.06;
    for (const [ring, share] of rings.entries()) {
      const under = on(share) ?? root;
      const outward = minus(under.place, root.place);
      const slope = Math.hypot(...outward) > 1e-4 ? unit(outward) : [0, 0, 0] as Vector;
      const made = add(plus(plus(under.place, under.out, 0.004 + thick * 0.95 * share ** 2.4), way, thick * 1.4 * share ** 3), unit(plus(under.out, slope, 0.25 + 0.75 * share)), x * (1 - share), y * (1 - share), into.hold(under));
      if (!at && !ring) first = made;
    }
  }
  const last = add(plus(plus(root.place, root.out, thick * 1.1), way, thick * 2), root.out, 0, 0, into.hold(root));
  const many = rings.length;
  for (let at = 0; at < around; at += 1) {
    const [here, next] = [first + at * many, first + ((at + 1) % around) * many];
    for (let ring = 0; ring < many - 1; ring += 1) {
      into.triangle(here + ring, next + ring, here + ring + 1);
      into.triangle(next + ring, next + ring + 1, here + ring + 1);
    }
    into.triangle(here + many - 1, next + many - 1, last);
  }
};

/** Hangs cords from the boxes the scalp is parted into, with the hair of each drawn up into it. */
const hangFrom = (into: Growth, line: Hairline, parting: Parting, boxes: readonly BoxRoot[], hangings: readonly Hanging[], look: Corded): void => {
  boxes.forEach((box, at) => drawnUp(into, line, parting, box, at + 1, hangings[at].thick, hangings[at].start));
  cords(into, hangings, look);
};

/** The fine short hairs that grow a little way out over the forehead and by the ears, too short to be braided in: they lie back towards the hair. */
const fineHairs = (into: Growth, line: Hairline, count = 90): void => {
  const { head, random } = into;
  // Not to its very edges, where the picture beside it would show.
  const [left, right, top, bottom] = FINE_HAIRS.map((edge, at) => edge + (at % 2 ? -0.006 : 0.006));
  for (const root of head.spread(count, 43, ({ place }) => (Math.abs(insideHairline(line, place) - 0.012) < 0.028 && place[2] > 0.55 && place[1] > 7.05 ? 1 : 0))) {
    const { place, out } = root;
    const [one, other] = [acrossFrom(out), cross(out, acrossFrom(out))];
    // Which way is in.
    const at = (way: Vector) => insideHairline(line, plus(place, way, 0.03)) - insideHairline(line, plus(place, way, -0.03));
    const steep = plus(one.map((value) => value * at(one)) as Vector, other, at(other));
    if (Math.hypot(...steep) < 1e-4) continue;
    const back = unit(plus(unit(steep), around(random), 0.32));
    // Swept away from the middle of the forehead.
    const over = unit(cross(out, back));
    const aside = over.map((value) => value * (Math.sign(over[0] * place[0]) || 1)) as Vector;
    const [half, long, hold, light] = [0.07 + 0.04 * random(), 0.15 + 0.08 * random(), into.hold(root), 0.75 + 0.25 * random()];
    into.strand(place);
    const made = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([x, y]) => {
      const near = plus(plus(place, aside, x * half), back, (y - 0.4) * long);
      const met = head.meet(unit(minus(near, HEAD_MIDDLE)));
      const on = met && Math.hypot(...minus(met.place, near)) < 0.06 ? met : { place: near, out };
      return into.point(plus(on.place, on.out, 0.005), on.out, light, x < 0 ? left : right, y ? bottom : top, hold, 0);
    });
    into.triangle(made[0], made[1], made[2]);
    into.triangle(made[0], made[2], made[3]);
  }
};
const mixed = (from: Vector, to: Vector, share: number): Vector => from.map((value, axis) => mix(value, to[axis], share)) as Vector;

/** The scalp under hair that is drawn up from boxes: skin at the partings and between the hairs near them, and in shade where they come together. */
const boxCover = (line: Hairline, parting: Parting) => (place: Vector): number => {
  const edge = insideHairline(line, place);
  if (edge < -0.03) return 0;
  // The parting is not ruled: it wavers a little.
  const about = plus(place, [noiseAt(place.map((value) => value * 14) as Vector, 5) - 0.5, 0, noiseAt(place.map((value) => value * 14) as Vector, 6) - 0.5], 0.014);
  const box = boxAt(about, parting);
  const out = minus(about, HEAD_MIDDLE);
  const far = Math.hypot(...out);
  const middle = wayToBox(parting, box);
  // There is none before hair that is too little for a box of its own.
  const beyond = () => boxAt(plus(HEAD_MIDDLE, unit(plus(out, minus(out, middle.map((value) => value * far) as Vector), 0.3)), far), parting);
  const inside = isSliver(line, parting, box, far) || (box.inside < 0.03 && isSliver(line, parting, beyond(), far)) ? 0.05 : box.inside;
  // Roots are little dark dots, more or fewer here and there.
  const roots = 0.7 + 0.6 * noiseAt(place.map((value) => value * 60) as Vector, 21);
  const deep = smooth(0, Math.min(0.07, parting.size * 0.3), Math.min(inside, edge));
  return Math.min(1, mix(0.22, 0.6, smooth(0, 0.007, inside)) * roots + 0.4 * deep) * smooth(-0.03, 0.07, edge + 0.05 * (roots - 1));
};

/** Roots everywhere inside a hairline: cut off by clippers, or thinning out as they grew. */
const allOver = (line: Hairline) => (place: Vector): number => {
  const edge = insideHairline(line, place);
  return line === 'sharp' ? smooth(-0.006, 0.012, edge) : smooth(-0.05, 0.07, edge + 0.09 * (noiseAt(place.map((value) => value * 9) as Vector, 2) - 0.5));
};

/** How much is left by the clippers at a place: none low down at the sides and back, all of it above. */
const fade = (from: number, to: number) => ([, y, z]: Vector): number => {
  // It runs a little lower behind the ear, and only starts behind the temple.
  const drop = 0.16 * smooth(0.45, -0.1, z);
  return Math.max(smooth(from - drop, to - drop, y), smooth(1.02, 1.12, z));
};

/** Which way coils stand at a place: out from the skin there, and from the middle of the head. */
const outward = ({ place, out }: Rooted): Vector => unit(plus(plus(out, unit(minus(place, HEAD_MIDDLE)), 0.8), UP, 0.12));

/** How far it is from a place to the inside of a rounded shape, going one way. */
const toRound = (place: Vector, way: Vector, middle: Vector, reach: Vector): number => {
  const [from, by] = [minus(place, middle).map((value, axis) => value / reach[axis]) as Vector, way.map((value, axis) => value / reach[axis]) as Vector];
  const [a, b, c] = [dot(by, by), dot(from, by), dot(from, from) - 1];
  const under = b * b - a * c;
  return under > 0 ? Math.max(0, (Math.sqrt(under) - b) / a) : 0;
};

/** Hair picked or cut to a shape: how far it stands at each place. */
const shaped = (line: Hairline, stands: (root: Rooted, out: Vector, long: number) => number, { count, share = 0.62, way = outward, faces, ...rest }: Fluff & { count: number; share?: number; way?: (root: Rooted) => Vector; faces?: (top: Vector, long: number) => Vector }) => (into: Growth, times: number): void => {
  const stand = (root: Rooted) => {
    const out = way(root);
    const far = stands(root, out, times);
    return { out, long: far, edge: insideHairline(line, root.place), facing: faces?.(plus(root.place, out, far), times) };
  };
  core(into, stand, share);
  const roots = into.head.spread(count, 7, (root) => {
    const { long: far, edge } = stand(root);
    // Longer hair covers more, so more of it is needed; and it thins out to where it is cut to the skin. A line that is cut is left to the roots to draw.
    return edge > (line === 'sharp' ? 0.04 : 0.012) ? smooth(0.004, 0.06, far) * (1 + far) ** 2 : 0;
  });
  fluff(into, roots.map((root) => ({ place: root.place, hold: into.hold(root), ...stand(root) })), rest);
};

/** How much is left where the clippers are done and hair starts to stand: below this it is only roots. */
const SHORN = 0.6;
const FADED = fade(7.12, 7.86);
const HIGH_FADE = fade(7.36, 7.95);
const LOW_FADE = fade(6.85, 7.5);

/** Where a place is in the block a high top is cut to: 1 on its outside. Its edges are a little round. */
const blockAt = ([x, y, z]: Vector, long: number): number => ((x / 0.71) ** 6 + ((z - 0.49) / 0.98) ** 6 + Math.max(0, (y - 7.4) / (0.95 + 0.55 * long)) ** 10) ** (1 / 6);

/** Ripples round the crown: 0 in their furrows and 1 along their tops, and which way they slope, away from the crown. */
const CROWN: Vector = [0, 8.28, -0.02];
const rippleAt = (place: Vector): [height: number, slope: number] => {
  const far = Math.hypot(...minus(place, CROWN)) + 0.09 * (noiseAt(place.map((value) => value * 2.6) as Vector, 4) - 0.5);
  return [0.5 + 0.5 * Math.sin(far * 44), Math.cos(far * 44)];
};
const shorn = (left: (place: Vector) => number) => (place: Vector): number => allOver('sharp')(place) * mix(0.03, 1, Math.min(1, left(place) / SHORN) ** 1.3);

/** Hair combed flat to a place on the head and tied there. */
const gathered = (into: Growth, line: Hairline, tie: Rooted, from: (root: Rooted) => boolean, bands: number): void => {
  const { head, random } = into;
  const axis = unit(minus(tie.place, HEAD_MIDDLE));
  const [one, other] = [acrossFrom(axis), cross(axis, acrossFrom(axis))];
  for (let band = 0; band < bands; band += 1) {
    const angle = ((band + random() * 0.6) / bands) * 2 * Math.PI;
    const way = plus(one.map((value) => value * Math.cos(angle)) as Vector, other, Math.sin(angle));
    const path: Rooted[] = [];
    const short = 0.1 * random() ** 2;
    for (let round = 0.1; round < 2.5; round += 0.11) {
      const root = head.meet(unit(plus(axis.map((value) => value * Math.cos(round)) as Vector, way, Math.sin(round))));
      if (!root || !from(root) || insideHairline(line, root.place) < 0.012 + short) break;
      path.push(root);
    }
    if (path.length < 2) continue;
    const lift = 0.008 + 0.022 * random();
    const wide = path.map(({ place }) => Math.max(0.03, (Math.hypot(...cross(minus(place, HEAD_MIDDLE), axis)) * 2 * Math.PI * 0.85) / bands));
    into.strip(
      path.map(({ place, out }, at) => plus(place, out, lift * smooth(path.length, path.length - 3, at) + 0.004)), path.map((root) => into.hold(root)),
      // It thins out to the hairline, where it starts.
      (down) => wide[Math.round(down * (path.length - 1))] * (0.35 + 0.65 * smooth(1, 0.7, down)), (at, along) => unit(cross(path[at].out, along)), (at) => path[at].out, 0.72 + 0.35 * random(), 'laid', 0.075, (down) => TIED * (1 - down),
    );
  }
};

/** A tie round gathered hair. */
const tied = (into: Growth, root: Rooted, axis: Vector, reach: number): void => {
  const [one, other] = [acrossFrom(axis), cross(axis, acrossFrom(axis))];
  const path = Array.from({ length: 13 }, (_, at): Vector => {
    const angle = (at / 12) * 2 * Math.PI;
    return plus(plus(plus(root.place, axis, 0.05), one, Math.cos(angle) * reach), other, Math.sin(angle) * reach);
  });
  into.strand(root.place, null);
  into.cord(path, path.map(() => into.hold(root)), () => 0.045, { up: axis, column: 'laid', sides: 5, light: 0.45, wide: 0.05, along: () => TIED });
};

const ROWS = 12;
/** How far a cornrow and its hair reach, from parting to parting. */
const HALF_ROW = 0.2;
/** Parted down the middle from the forehead to the crown, and from there in rows. */
const BRAIDS: Parting = { size: 0.235, front: [0, 0.42, 0.9], back: [0, 1, -0.22] };
/** The same to one side. */
const LONG_LOCS: Parting = { size: 0.19, front: [0.34, 0.42, 0.84], back: [0.1, 1, -0.24] };
const LOCS: Parting = { size: 0.185, front: [-0.2, 0.42, 0.88], back: [-0.05, 1, -0.2] };
const TWISTS: Parting = { size: 0.16, back: [0, 1, -0.3] };
const KNOTS: Parting = { size: 0.6, back: [0, 1, 0.08] };

/** The side a hair falls to. By the middle of the head that is either, or a bare line would run down it. */
const sideOf = ({ place }: Rooted): number => Math.sign(place[0] + 1.1 * (noiseAt(place.map((value) => value * 23) as Vector, 12) - 0.5)) || 1;

/** Where hair leaves the head to hang: along it, down and back or to the side, and by `stand` out of it. */
const leaving = (root: Rooted, stand: number): Vector => {
  const { place, out } = root;
  // Behind the crown it falls down the back; before it, to its side.
  const falls: Vector = [mix(place[0] * 0.5, sideOf(root) * 0.8, smooth(0.1, 0.9, place[2])), -0.55, -0.75 * smooth(-0.3, 0.6, place[2])];
  return unit(plus(unit(plus(falls, out, -dot(falls, out))), out, stand));
};
/** The same from a box: away from the parting, across the boxes below it, and at the front back off the face as well. */
const fromBox = (parting: Parting, { root, box }: BoxRoot, stand: number, back = 0.8): Vector => {
  const { place, out } = root;
  const down = minus(wayToBox(parting, box, 0.6), wayToBox(parting, box, 0));
  const falls = plus(unit(down), [0, -0.1, -1], back * smooth(0.7, 1.25, place[2]) * (1 + 0.9 * smooth(8.05, 7.6, place[1])));
  return unit(plus(unit(plus(falls, out, -dot(falls, out))), out, stand));
};
const sideOfBox = ({ root, box }: BoxRoot): number => Math.sign(box.along) || sideOf(root);
/** How far what hangs from a place lies over the hair under it, `most` from the crown. */
const liftAt = ({ place }: Rooted, most: number): number => most * smooth(6.7, 8.35, place[1]);

export const COILY_STYLES: readonly CoilyStyle[] = [
  {
    id: 'hair-waves', label: 'Waves', shine: 0.4,
    // Brushed round from the crown until it lies in ripples.
    cover: (place) => allOver('sharp')(place) * mix(0.03, 1, Math.min(1, LOW_FADE(place) / SHORN) ** 1.3),
    grow: (into) => {
      const roots = into.head.spread(7600, 23, ({ place }) => (insideHairline('sharp', place) > 0.045 ? smooth(SHORN - 0.1, SHORN + 0.15, LOW_FADE(place)) : 0));
      for (const root of roots) {
        const { place, out } = root;
        const [ripple, slope] = rippleAt(place);
        // Each ripple has a side that faces the light and one that does not.
        const facing = unit(plus(out, unit(minus(place, CROWN)), -0.5 * slope));
        into.card(plus(place, out, 0.008 + 0.014 * ripple), unit(plus(out, around(into.random), 0.08)), facing, 0.034 + 0.01 * into.random(), 0.38 + 0.8 * ripple, MATS[Math.floor(into.random() * MATS.length)], into.hold(root), 0.3 + 0.7 * ripple);
      }
      core(into, (root) => ({ out: root.out, long: LOW_FADE(root.place) > SHORN ? 0.06 : 0, edge: insideHairline('sharp', root.place) - 0.02 }), 0.28, 0.3);
    },
  },
  {
    id: 'hair-fade', label: 'Fade', shine: 0.32,
    cover: shorn(FADED), length: [0.45, 2.4],
    grow: shaped('sharp', ({ place }, _, long) => 0.17 * long * smooth(SHORN - 0.04, 1, FADED(place)) ** 1.5 * (0.3 + 0.7 * smooth(7.75, 8.25, place[1])), { count: 4200, size: 0.06, tilt: 0.35, uneven: 0.5 }),
  },
  {
    id: 'hair-high-top', label: 'High top', shine: 0.26,
    cover: shorn(HIGH_FADE), length: [0.35, 2.1],
    // Cut level on top and square at the sides.
    grow: shaped('sharp', ({ place }, out, long) => {
      // Up to the block, by halves.
      let [near, far] = [0, 2.2];
      for (let turn = 0; turn < 12; turn += 1) {
        const middle = (near + far) / 2;
        if (blockAt(plus(place, out, middle), long) < 1) near = middle; else far = middle;
      }
      return Math.max(0.02, near) * smooth(SHORN - 0.16, 0.8, HIGH_FADE(place));
    }, {
      count: 4400, size: 0.09, tilt: 0.35, uneven: 0.6,
      way: ({ out }) => unit([out[0] * 0.45, 1, out[2] * 0.45]),
      faces: (top, long) => {
        const here = blockAt(top, long);
        return unit([0, 1, 2].map((axis) => blockAt(top.map((value, at) => value + (at === axis ? 0.02 : 0)) as Vector, long) - here) as Vector);
      },
    }),
  },
  {
    id: 'hair-close-crop', label: 'Close coils', shine: 0.3,
    cover: allOver('soft'), length: [0.5, 1.9],
    grow: shaped('soft', ({ place }, _, long) => (0.05 + 0.06 * smooth(7, 7.9, place[1])) * long, { count: 6000, size: 0.075, tilt: 0.4, share: 0.5, uneven: 0.45 }),
  },
  {
    // In place of the kit's own, whose coils lie as straight hair does.
    id: 'hair-short-afro', label: 'Short afro', shine: 0.26,
    cover: allOver('soft'), length: [0.5, 1.7],
    grow: shaped('soft', ({ place }, _, long) => (0.12 + 0.24 * smooth(6.8, 8, place[1])) * long, { count: 3600, size: 0.115, uneven: 0.7 }),
  },
  {
    id: 'hair-afro', label: 'Afro', shine: 0.26,
    cover: allOver('soft'), length: [0.45, 1.6],
    grow: shaped('soft', ({ place }, out, long) => Math.max(0.08, toRound(place, out, [0, 7.84, 0.45], [1.3, 1.33, 1.4]) * long), { count: 4600, size: 0.14, uneven: 0.8 }),
  },
  {
    id: 'hair-big-afro', label: 'Big afro', shine: 0.26,
    cover: allOver('soft'), length: [0.7, 1.45],
    grow: shaped('soft', ({ place }, out, long) => Math.max(0.1, toRound(place, out, [0, 7.95, 0.4], [1.72, 1.66, 1.72]) * long), { count: 5600, size: 0.165, uneven: 0.8 }),
  },
  {
    id: 'hair-curls', label: 'Coily curls', shine: 0.7,
    cover: allOver('soft'), length: [0.5, 1.8],
    grow: (into, times) => {
      const { random } = into;
      const roots = into.head.spread(270, 17, ({ place }) => (insideHairline('soft', place) > 0.03 ? 1 : 0));
      // Shorter ones stand on top, where the others fall away to the sides.
      const over = into.head.spread(110, 19, ({ place }) => (insideHairline('soft', place) > 0.05 ? smooth(7.7, 8.2, place[1]) : 0));
      const low = (root: Rooted) => ({ out: outward(root), long: 0.15, edge: insideHairline('soft', root.place) });
      core(into, low, 0.6);
      fluff(into, into.head.spread(800, 29, ({ place }) => (insideHairline('soft', place) > 0.02 ? smooth(7.3, 8, place[1]) : 0)).map((root) => ({ place: root.place, hold: into.hold(root), ...low(root) })), { size: 0.1, tufts: 0.15 });
      // Over the forehead they are short and spring up and out: long ones would lie across it on their way to a side, and leave the scalp bare between them.
      const atFront = ({ place }: Rooted) => place[2] > 0.75 && insideHairline('soft', place) < 0.34;
      const front = into.head.spread(150, 23, (root) => (atFront(root) && insideHairline('soft', root.place) > 0.015 ? 1 : 0));
      const tresses = roots.filter((root) => !atFront(root));
      const hangings = [...tresses, ...over.filter((root) => !atFront(root))].map((root, at): Hanging => {
        const long = at < tresses.length;
        return {
          root, thick: 0.085, length: (long ? (1.3 + 0.8 * smooth(7, 8.3, root.place[1])) * (0.8 + 0.3 * random()) : 0.45 + 0.4 * random()) * times,
          start: unit(plus(leaving(root, long ? 1.5 : 2.4), around(random), long ? 0.3 : 0.9)),
        };
      });
      const springs = front.map((root) => {
        const [way, long] = [unit(plus(plus(root.out, UP, 0.7), around(random), 0.8)), (0.34 + 0.36 * smooth(0, 0.3, insideHairline('soft', root.place)) + 0.18 * random()) * Math.min(1.25, times)];
        const path = [plus(root.place, root.out, 0.02)];
        let ahead = way;
        while (path.length * 0.06 < long) {
          path.push(plus(path[path.length - 1], ahead, 0.06));
          ahead = unit(plus(ahead, [root.out[0] * 0.3, -1, root.out[2] * 0.3], 0.24));
        }
        return { root, thick: 0.078, path };
      });
      const hung = hang(into, hangings, { stiff: 0.3, droop: 2.4, gap: 0.12, passes: 40 }).map((path, at) => ({ ...hangings[at], path }));
      [...hung, ...springs].forEach(({ root, thick, path }) => {
        // Each is a spring of its own, wound one way or the other.
        const step = 0.024 * Math.max(1, times / 1.2);
        const axis = finer(path, step);
        const [wide, ribbon, pitch, uneven] = [thick * (0.5 + 0.6 * random()), 0.018 + 0.018 * random(), 0.13 + 0.09 * random(), random() * 90];
        // Looser at the root than at its end, and no turn quite like the next.
        const wander = (one: number, by: number) => noiseAt([one * 0.055, uneven, by], 6) - 0.5;
        const [turn, hand, light] = [random() * 2 * Math.PI, random() < 0.5 ? -1 : 1, 0.62 + 0.45 * random()];
        const whole = axis.length - 1;
        const outs: Vector[] = [];
        const points = axis.map((place, one): Vector => {
          const way = unit(minus(axis[Math.min(whole, one + 1)], axis[Math.max(0, one - 1)]));
          const across = acrossFrom(way, [0.31, 0.2, 0.93]);
          const angle = turn + (hand * (one * (0.8 + (0.35 * one) / whole) * step * 2 * Math.PI)) / pitch + 2.4 * wander(one, 0);
          const from = plus(across.map((value) => value * Math.cos(angle)) as Vector, cross(way, across), Math.sin(angle));
          outs.push(from);
          return plus(place, from, wide * smooth(0, 9, one) * (1 + 0.9 * wander(one, 1)) * (1 - 0.45 * smooth(whole - 24, whole, one)));
        });
        // Lit as part of the whole head of hair, and a little by which way it winds there.
        into.strip(points, into.hangs(root, axis), (down) => ribbon * (1 - 0.7 * smooth(0.93, 1, down)), (one, way) => unit(cross(outs[one], way)),
          (one) => unit(plus(plus(minus(points[one], [0, points[one][1], 0.4]), UP, 0.25), outs[one], 0.55)), light, 'laid', ribbon, (down) => down);
      });
    },
  },
  {
    id: 'hair-twists', label: 'Short twists', shine: 0.5,
    cover: boxCover('soft', TWISTS), length: [0.6, 2.3],
    grow: (into, long) => {
      const boxes = boxRoots(into, 'soft', TWISTS);
      fineHairs(into, 'soft');
      hangFrom(into, 'soft', TWISTS, boxes, boxes.map(({ root, box }) => ({
        // Those at the front fall over the forehead, and are cut above the brows; too long for that they go to the sides.
        root, side: long > 1.3 ? sideOfBox({ root, box }) : 0, thick: 0.041, length: (0.45 + 0.28 * smooth(7, 8.2, root.place[1])) * (0.86 + 0.28 * into.random()) * long,
        level: long <= 1.3 && root.place[2] > 0.8 ? 7.84 + 0.1 * into.random() : undefined, lift: liftAt(root, 0.12),
        start: unit(plus(fromBox(TWISTS, { root, box }, 0.85, long > 1.3 ? 0.8 : 0), around(into.random), 0.25)),
      })), { column: 'twist', stiff: 0.35, droop: 2.4, times: long > 1.35 ? 2 : 1 });
    },
  },
  {
    id: 'hair-short-locs', label: 'Short locs', shine: 0.42,
    cover: boxCover('soft', LOCS), length: [0.55, 1.9],
    grow: (into, long) => {
      const boxes = boxRoots(into, 'soft', LOCS);
      fineHairs(into, 'soft');
      hangFrom(into, 'soft', LOCS, boxes, boxes.map(({ root, box }) => ({
        root, side: sideOfBox({ root, box }), thick: 0.043, level: downTo(6.75, long) + 0.28 * into.random(), length: 1.75 * long, lift: liftAt(root, 0.17),
        start: unit(plus(fromBox(LOCS, { root, box }, 0.7), around(into.random), 0.2)),
      })), { column: 'loc', sides: 6, step: 0.07, stiff: 0.32 });
    },
  },
  {
    id: 'hair-long-locs', label: 'Long locs', shine: 0.42,
    cover: boxCover('soft', LONG_LOCS), length: [0.6, 1.75],
    grow: (into, long) => {
      const boxes = boxRoots(into, 'soft', LONG_LOCS);
      fineHairs(into, 'soft');
      hangFrom(into, 'soft', LONG_LOCS, boxes, boxes.map(({ root, box }) => ({
        root, side: sideOfBox({ root, box }), thick: 0.045, level: downTo(4.95, long) + 0.6 * into.random(), lift: liftAt(root, 0.2), start: unit(plus(fromBox(LONG_LOCS, { root, box }, 0.6), around(into.random), 0.16)),
      })), { column: 'loc', sides: 6, step: 0.1, gap: long > 1.3 ? 0.135 : 0.1 });
    },
  },
  {
    id: 'hair-box-braids', label: 'Box braids', shine: 0.5,
    cover: boxCover('soft', BRAIDS), length: [0.5, 1.6],
    grow: (into, long) => {
      const boxes = boxRoots(into, 'soft', BRAIDS);
      fineHairs(into, 'soft');
      hangFrom(into, 'soft', BRAIDS, boxes, boxes.map(({ root, box }) => ({
        root, side: sideOfBox({ root, box }), thick: 0.053, level: downTo(4.5, long) + 0.13 * into.random(), lift: liftAt(root, 0.18), start: unit(plus(fromBox(BRAIDS, { root, box }, 0.5), around(into.random), 0.14)),
      })), { column: 'braid', times: long > 1.05 ? 2 : 1 });
    },
  },
  {
    id: 'hair-cornrows', label: 'Cornrows', shine: 0.5,
    cover: (place) => {
      const edge = insideHairline('soft', place);
      const { off, half } = rowAt(place, ROWS);
      const inside = half - Math.abs(off);
      const roots = 0.7 + 0.6 * noiseAt(place.map((value) => value * 60) as Vector, 21);
      return Math.min(1, mix(0.22, 0.6, smooth(0, 0.007, inside)) * roots + 0.4 * smooth(0, 0.06, Math.min(inside, edge))) * smooth(-0.03, 0.07, edge + 0.05 * (roots - 1)) * (place[2] > 0.62 ? smooth(7.3, 7.46, place[1]) : 1);
    },
    length: [0.4, 3.2],
    grow: (into, long) => {
      const { head, random } = into;
      const [half, deep] = [0.062, 0.62];
      const rows = Array.from({ length: ROWS }, (_, row): Rooted[] => {
        const path: Rooted[] = [];
        for (let round = 0.05; round < 3.1; round += 0.055) {
          const { from, way } = rowWay(row, ROWS, round);
          const root = head.meet(way, from);
          if (root && insideHairline('soft', root.place) > 0.03) path.push(root);
          else if (path.length > 6) break;
          else path.length = 0;
        }
        return path;
      }).filter((path) => path.length > 5);
      fineHairs(into, 'soft');
      // Between the braids the hair is combed from each parting back into them.
      const [left, right, top, bottom] = DRAWN_TO_ROW;
      for (let row = 0; row < ROWS; row += 1) {
        const long = (HALF_ROW * (bottom - top)) / (right - left);
        const start = random();
        const across = [-1, -0.55, -0.22, 0.22, 0.55, 1];
        // Hair does not all start on one line.
        const least = across.map(() => 0.02 + 0.035 * random());
        let before: number[] | null = null;
        let last: Vector | null = null;
        let gone = start;
        for (let round = 0.05; round < 3.1; round += 0.055) {
          const centre = rowWay(row, ROWS, round);
          const middle = head.meet(centre.way, centre.from)?.place;
          const made = across.map((x, at) => {
            const on = (by: number): Rooted | null => {
              const { from, way } = rowWay(row + x * 0.505, ROWS, round + by * 0.055);
              const root = head.meet(way, from);
              return root && insideHairline('soft', root.place) > least[at] && (root.place[2] < 0.62 || root.place[1] > 7.4) ? root : null;
            };
            const root = on(0);
            if (root) return { root, x, by: 0 };
            // Where the hair starts or ends between this place and the next, it does so there.
            const next = on(1) ? 1 : on(-1) ? -1 : 0;
            if (!next) return null;
            let [without, within] = [0, next];
            for (let turn = 0; turn < 5; turn += 1) {
              const half = (without + within) / 2;
              if (on(half)) within = half;
              else without = half;
            }
            return { root: on(within)!, x, by: within };
          });
          if (!middle || made.every((one) => !one)) {
            before = null;
            last = null;
            continue;
          }
          const step = last ? Math.hypot(...minus(middle, last)) / long : 0;
          // The picture is used from its top to its bottom, over and over.
          const wraps = Math.floor(gone + step) > Math.floor(gone);
          into.strand(middle, null);
          const line = (down: number) => made.map((one) => {
            if (!one) return -1;
            const { root, x, by } = one;
            return into.point(plus(root.place, root.out, 0.004 + 0.03 * (1 - Math.abs(x)) ** 1.5), unit(plus(root.out, unit(minus(root.place, middle)), 0.001)), 0.95, mix(left, right, 0.5 + 0.5 * x), mix(top, bottom, Math.min(1, Math.max(0, down + (by * 0.075) / long))), into.hold(root), 0);
          });
          const from = gone - Math.floor(gone);
          const here = line(wraps ? 1 : from + step);
          if (before) for (let at = 0; at < here.length - 1; at += 1) {
            const [one, two, three, four] = [before[at], before[at + 1], here[at], here[at + 1]];
            if (one >= 0 && two >= 0 && three >= 0) into.triangle(one, two, three);
            if (two >= 0 && four >= 0 && three >= 0) into.triangle(two, four, three);
          }
          gone = wraps ? Math.ceil(gone + 1e-6) : gone + step;
          before = wraps ? line(0) : here;
          last = middle;
        }
      }
      const laid = rows.map((path) => path.map(({ place, out }) => plus(place, out, half * deep * 0.5)));
      const hangings = rows.map((path, at): Hanging => {
        const last = laid[at].length - 1;
        return { root: path[last], thick: 0.048,
          // The ones that end behind an ear are tucked in there.
          length: path[last].place[2] > 0.02 ? 0.22 : (1.15 + 0.3 * random()) * long, start: unit(plus(plus(minus(laid[at][last], laid[at][last - 1]), path[last].out, 0.02), [0, -0.05, 0])), laid: laid[at] };
      });
      hang(into, hangings).forEach((path, at) => {
        const far = random();
        const points = cutToStrands(finer(path, 0.03), 'braid', half * 0.92, far);
        const count = rows[at].length - 1;
        let near = 0;
        const roots = points.map((point) => {
          while (near < count && Math.hypot(...minus(laid[at][near + 1], point)) <= Math.hypot(...minus(laid[at][near], point))) near += 1;
          return rows[at][near];
        });
        const whole = points.length - 1;
        const free = roots.findIndex((root) => root === rows[at][count]) / whole;
        // Thin where it starts at the hairline and hair is fed into it, and again where it hangs.
        const wide = (down: number) => half * (0.45 + 0.55 * smooth(0, 0.16, down)) * (1 - 0.32 * smooth(free - 0.1, free + 0.15, down)) * (1 - 0.5 * smooth(0.96, 1, down));
        const loose = into.hangs(rows[at][count], points);
        into.strand(points[0]);
        into.cord(points, points.map((_, one) => (one / whole > free ? loose[one] : into.hold(roots[one]))), wide, { up: rows[at][0].out, deep, column: 'braid', sides: 8, light: 0.85 + 0.2 * random(), wide: half * 0.92, far, free: Math.round(free * whole) });
      });
    },
  },
  {
    id: 'hair-bantu-knots', label: 'Bantu knots', shine: 0.55,
    // The nape is too short to wind up, and is brushed into the lowest ones.
    cover: (place) => boxCover('soft', KNOTS)(place) * smooth(6.72, 6.8, place[1]),
    grow: (into) => {
      const { random } = into;
      fineHairs(into, 'soft');
      for (const [at, box] of boxRoots(into, 'soft', KNOTS).entries()) {
        const { root } = box;
        drawnUp(into, 'soft', KNOTS, box, at + 1, 0.1);
        const { place, out } = root;
        const [one, other] = [acrossFrom(out), cross(out, acrossFrom(out))];
        const start = random() * 2 * Math.PI;
        // Twisted, then wound round itself from the skin up to a point.
        const path = Array.from({ length: 58 }, (_, at): Vector => {
          const up = at / 57;
          const angle = start + up * 3.6 * 2 * Math.PI;
          const far = 0.2 * (1 - up) ** 0.7 + 0.012;
          return plus(plus(plus(place, one, Math.cos(angle) * far), other, Math.sin(angle) * far), out, 0.03 + 0.22 * up);
        });
        into.strand(place, at + 1);
        into.cord(path, path.map(() => into.hold(root)), (down) => 0.062 * (1 - 0.35 * down) * (1 - 0.6 * smooth(0.95, 1, down)), { up: out, column: 'twist', sides: 6, light: 0.82 + 0.25 * random(), wide: 0.055 });
      }
    },
  },
  {
    id: 'hair-puff', label: 'High puff', shine: 0.42,
    cover: allOver('soft'), length: [0.65, 1.45],
    grow: (into, long) => {
      const tie = into.head.meet(unit([0, 1, -0.22]))!;
      const axis = unit([0, 1, -0.3]);
      gathered(into, 'soft', tie, () => true, 230);
      tied(into, tie, axis, 0.26);
      puff(into, tie, plus(tie.place, axis, 0.55 * long), [0.86 * long, 0.66 * long, 0.82 * long], Math.round(900 * long ** 1.5), 0.15);
    },
  },
  {
    id: 'hair-two-puffs', label: 'Two puffs', shine: 0.42,
    // Parted down the middle.
    cover: (place) => allOver('soft')(place) * smooth(0.006, 0.02, Math.abs(place[0])),
    length: [0.65, 1.5],
    grow: (into, long) => {
      for (const side of [-1, 1]) {
        const axis = unit([side * 0.78, 0.82, -0.12]);
        const tie = into.head.meet(axis)!;
        gathered(into, 'soft', tie, ({ place }) => place[0] * side > 0.022, 170);
        tied(into, tie, axis, 0.2);
        puff(into, tie, plus(tie.place, axis, 0.42 * long), [0.56 * long, 0.54 * long, 0.58 * long], Math.round(560 * long ** 1.5), 0.13);
      }
    },
  },
];

/** The style with this id, if it is one of these. */
export const coilyStyle = (id: string | null): CoilyStyle | undefined => COILY_STYLES.find((style) => style.id === id);

/** Whether a beard grows in coils: with coily hair, and with African ancestry whatever is done with the hair. */
export const beardCoils = ({ hair, macros }: Pick<CharacterRecipe, 'hair' | 'macros'>): boolean => Boolean(coilyStyle(hair)) || macros.african >= 0.5;

/** Where in the row of styles one is: what its coils are strewn by, whatever its length. */
const seedOf = (id: string): number => 5000 + COILY_STYLES.findIndex((style) => style.id === id) * 97;

/** One of these styles as an add-on, measured as the kit's own hair is. It is grown when something first asks for its shape. */
const itemOf = (kit: CharacterKit, { id, label, shine, grow }: CoilyStyle, { depth, scales }: Pick<KitItem, 'depth' | 'scales'>, long: number): KitItem => {
  let made: ReturnType<Growth['finish']> | null = null;
  const shape = () => {
    if (!made) {
      const growth = new Growth(kit, seedOf(id));
      grow(growth, long);
      made = growth.finish(scales);
    }
    return made;
  };
  return {
    id, kind: 'hair', label, depth, scales, hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null,
    material: { mode: 'mask', doubleSided: true, coils: shine },
    get vertexCount() { return shape().vertexCount; },
    get anchorVertices() { return shape().anchorVertices; },
    get anchorWeights() { return shape().anchorWeights; },
    get anchorOffsets() { return shape().anchorOffsets; },
    get surface() { return shape().surface; },
    get grown() { return shape().grown; },
  };
};

/** All of these styles as they are made, `like` being a style of the kit's own. */
export const coilyItems = (kit: CharacterKit, like: KitItem): KitItem[] => {
  const scales = like.scales.map((scale, axis) => scale && { ...scale, length: Math.abs(kit.basePositions[scale.from * 3 + axis] - kit.basePositions[scale.to * 3 + axis]) }) as unknown as KitItem['scales'];
  return COILY_STYLES.map((style) => itemOf(kit, style, { depth: like.depth, scales }, 1));
};

/** One of them at a length: -1 for its shortest, 1 for its longest. */
export const coilyItem = (kit: CharacterKit, item: KitItem, setting: number): KitItem => {
  const style = coilyStyle(item.id);
  return style?.length ? itemOf(kit, style, item, lengthened(setting, style.length)) : item;
};

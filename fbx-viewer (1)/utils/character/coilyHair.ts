import { COLUMN_LENGTH, FULL_MAT, MATS, TUFTS_OF_COILS, columnPart, type CoilColumn, type PicturePart } from './coilPictures';
import type { CharacterKit, GrownHair, KitItem, KitScale } from './kit';
import type { CharacterRecipe } from './recipe';
import { HEAD_MIDDLE, boxAt, headOf, insideHairline, mix, noiseAt, rowAt, rowWay, smooth, type Hairline, type Head, type Rooted } from './scalp';
import { cross, dot, minus, plus, readAt, steadyRandom, unit, type Vector } from './vectors';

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
  grow: (into: Growth) => void;
}

const UP: Vector = [0, 1, 0];
const around = (random: () => number): Vector => unit([random() - 0.5, random() - 0.5, random() - 0.5]);
/** Any direction across another. */
const acrossFrom = (way: Vector, like: Vector = Math.abs(way[1]) < 0.9 ? UP : [1, 0, 0]): Vector => unit(cross(like, way));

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

  point(place: Vector, normal: Vector, light: number, u: number, v: number, { vertices, shares }: Hold): number {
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
  card(middle: Vector, facing: Vector, round: Vector, half: number, light: number, [left, right, top, bottom]: PicturePart, hold: Hold): void {
    const one = acrossFrom(facing, around(this.random));
    const other = cross(facing, one);
    const first = this.tints.length;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const off = plus(one.map((value) => value * x) as Vector, other, y);
      this.point(plus(plus(middle, off, half), round, -half * half * 0.6), unit(plus(round, off, 0.14)), light, x < 0 ? left : right, y < 0 ? top : bottom, hold);
    }
    this.triangle(first, first + 1, first + 2);
    this.triangle(first, first + 2, first + 3);
  }

  /** A card standing on its edge, of coils that grow along `way`. */
  tuft(from: Vector, way: Vector, round: Vector, half: number, length: number, light: number, [left, right, top, bottom]: PicturePart, hold: Hold): void {
    const across = acrossFrom(way, around(this.random));
    const first = this.tints.length;
    for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      this.point(plus(plus(from, across, x * half), way, y * length), unit(plus(round, across, 0.2 * x)), light, x < 0 ? left : right, y ? bottom : top, hold);
    }
    this.triangle(first, first + 1, first + 2);
    this.triangle(first, first + 2, first + 3);
  }

  /** A flat strip along a path, `half` as wide at each point, lying across `flat`. */
  strip(path: readonly Vector[], holds: readonly Hold[], half: (down: number) => number, flat: (at: number, way: Vector) => Vector, normal: (at: number) => Vector, light: number, column: CoilColumn, wide: number): void {
    const [left, right] = columnPart(column);
    let far = this.random();
    const first = this.tints.length;
    path.forEach((place, at) => {
      const way = unit(minus(path[Math.min(path.length - 1, at + 1)], path[Math.max(0, at - 1)]));
      const across = flat(at, way);
      if (at) far += Math.hypot(...minus(place, path[at - 1])) / (2 * wide * COLUMN_LENGTH);
      const reach = half(at / (path.length - 1));
      for (const side of [-1, 1]) this.point(plus(place, across, side * reach), unit(plus(normal(at), across, side * 0.45)), light, side < 0 ? left : right, far, holds[at]);
      if (at) {
        const here = first + at * 2;
        this.triangle(here - 2, here - 1, here);
        this.triangle(here - 1, here + 1, here);
      }
    });
  }

  /** A cord along a path: a braid, a twist or a loc, `deep` as thick as it is wide, its broad side turned to `up` where it starts. */
  cord(path: readonly Vector[], holds: readonly Hold[], half: (down: number) => number, { up, deep = 1, column, sides = 6, light, wide }: { up: Vector; deep?: number; column: CoilColumn; sides?: number; light: number; wide: number }): void {
    const [left, right] = columnPart(column);
    let far = this.random();
    let over = up;
    const first = this.tints.length;
    path.forEach((place, at) => {
      const way = unit(minus(path[Math.min(path.length - 1, at + 1)], path[Math.max(0, at - 1)]));
      over = unit(plus(over, way, -dot(over, way)));
      const across = cross(over, way);
      if (at) far += Math.hypot(...minus(place, path[at - 1])) / (2 * wide * COLUMN_LENGTH);
      const reach = half(at / (path.length - 1));
      for (let side = 0; side < sides; side += 1) {
        const angle = ((side + 0.5) / sides) * 2 * Math.PI;
        const [x, y] = [Math.cos(angle), Math.sin(angle)];
        this.point(
          plus(plus(place, across, x * reach), over, y * reach * deep), unit(plus(across.map((value) => value * x * deep) as Vector, over, y)),
          light, mix(left, right, 0.5 + 0.47 * x), far, holds[at],
        );
      }
      if (!at) return;
      const here = first + at * sides;
      for (let side = 0; side < sides; side += 1) {
        const next = (side + 1) % sides;
        this.triangle(here - sides + side, here - sides + next, here + side);
        this.triangle(here - sides + next, here + next, here + side);
      }
    });
    // Its end, closed.
    const last = this.tints.length - sides;
    for (let side = 1; side < sides - 1; side += 1) this.triangle(last, last + side, last + side + 1);
  }

  /** Something dark and full of coils under the rest, so that no skin is seen through it: a triangle of it. */
  patch(places: readonly [Vector, Vector, Vector], normals: readonly Vector[], light: number, holds: readonly Hold[]): void {
    const [left, right, top, bottom] = FULL_MAT;
    const [ab, ac] = [minus(places[1], places[0]), minus(places[2], places[0])];
    const one = unit(ab);
    const other = unit(plus(ac, one, -dot(ac, one)));
    const flat = [[0, 0], [dot(ab, one), 0], [dot(ac, one), dot(ac, other)]];
    const low = Math.min(...flat.map(([x]) => x));
    // 3 centimetres of it to the picture, or less where the triangle is larger.
    const size = Math.max(0.3, ...flat.map(([x, y]) => Math.max(x - low, y) * 1.05));
    const room = [Math.max(...flat.map(([x]) => x - low)), Math.max(...flat.map(([, y]) => y))].map((reach) => this.random() * (1 - reach / size));
    const made = places.map((place, at) => this.point(place, normals[at], light, mix(left, right, (flat[at][0] - low) / size + room[0]), mix(top, bottom, flat[at][1] / size + room[1]), holds[at]));
    this.triangle(made[0], made[1], made[2]);
  }

  /** What was grown, as the parts of an add-on. */
  finish(scales: readonly (KitScale | null)[]): Pick<KitItem, 'vertexCount' | 'anchorVertices' | 'anchorWeights' | 'anchorOffsets' | 'surface'> & { grown: GrownHair } {
    const count = this.tints.length;
    if (count > 65535) throw new Error('A hair style has grown too large.');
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
      grown: { normals: Float32Array.from(this.normals), tints },
    };
  }
}

/** Where coils stand: from a place, which way, how far, and how far from the edge of the hair. */
interface Stand { place: Vector; out: Vector; long: number; edge: number; hold: Hold; /** Which way the outside of the hair faces there, if not the way it grows. */ facing?: Vector }

/** How coils are laid: how large the cards of them are, how far they tilt, how many loose tufts there are, how deep they start and how much clumps differ in light. */
interface Fluff { size: number; tilt?: number; tufts?: number; deepest?: number; uneven?: number }

/** Coils in many layers, thickest at the outside, with loose ones standing out of them. */
const fluff = (into: Growth, stands: readonly Stand[], { size, tilt = 0.5, tufts = 0.4, deepest = 0.45, uneven = 1 }: Fluff): void => {
  const { random } = into;
  for (const { place, out, long, edge, hold, facing = out } of stands) {
    // At the edge of the hair its depth is seen, so there are coils all the way down.
    const high = edge < 0.28 ? 0.1 + 0.92 * random() ** 0.7 : random() < 0.3 ? mix(deepest, 0.8, random()) : 0.8 + 0.24 * random();
    // Shorter than it is wide it would stick out in flakes.
    const near = Math.min(1, 0.45 + edge / 0.22) * Math.min(1, 0.45 + long / 0.1);
    // Clumps of it catch the light, others not.
    const clump = noiseAt(place.map((value, axis) => (value + out[axis] * long) * 5) as Vector, 3);
    const light = (0.6 + 0.36 * high) * mix(0.95, (0.66 + 0.55 * clump) * (0.94 + 0.12 * random()), uneven);
    // Some stand on their edge, or where the hair is seen against what is behind it there would be only edges.
    const lean = random() < 0.38 ? 2.4 : tilt;
    into.card(plus(place, out, long * high), unit(plus(facing, around(random), lean)), facing, size * (0.7 + 0.6 * random()) * near, light, MATS[Math.floor(random() * MATS.length)], hold);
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
    into.patch(places, stood.map(({ out, facing }) => facing ?? out), light, roots.map((root) => into.hold(root)));
  }
};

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
    return { place: middle, out: way, long: far * (0.94 + 0.1 * noiseAt(way.map((value) => value * 2.5) as Vector, 5)), edge: 1, hold };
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
        into.patch(three.map((way) => plus(middle, way.map((value, axis) => value * reach[axis] * 0.74) as Vector)) as [Vector, Vector, Vector], three, 0.36, [hold, hold, hold]);
      }
    }
  }
};

/** Something that hangs from the head, before it falls. */
interface Hanging { root: Rooted; length: number; thick: number; /** Which way it leaves the head. */ start: Vector; /** Laid along these places first. */ laid?: readonly Vector[] }

/** The face is kept clear: what would fall over it goes to its side. */
const offFace = (place: Vector, side: number): Vector => {
  const [x, y, z] = place;
  if (y > 7.95 || z < 0.85) return place;
  const least = 0.76 * smooth(0.85, 1.05, z) * smooth(7.98, 7.7, y);
  return x * side < least ? [x + (least * side - x) * 0.5, y, z] : place;
};

/** Lets things hang: each falls, lies on the skin and on what is beside it, and comes to rest. */
const settle = (into: Growth, hangings: readonly Hanging[], { stiff = 3, gap = 0.13, steps = 110, sweep = 0.5 }: { stiff?: number; gap?: number; steps?: number; sweep?: number } = {}): Vector[][] => {
  const { head } = into;
  const strands = hangings.map(({ root, length, thick, start, laid }) => {
    const count = Math.max(4, Math.round(length / gap) + 1);
    const step = length / (count - 1);
    const from = laid ? laid[laid.length - 1] : plus(root.place, root.out, -0.015);
    const points = Array.from({ length: count }, (_, at) => plus(from, start, at * step));
    const side = sideOf(root);
    // Past the jaw it goes before the shoulder or behind it.
    const fore = root.place[2] + 0.3 * (into.random() - 0.5) > 0.75 ? 1 : -1;
    return { points, before: points.map((point) => point), step, thick, start, side, fore };
  });
  for (let pass = 0; pass < steps; pass += 1) {
    const slack = 0.9;
    for (const { points, before, step, thick, start, side, fore } of strands) {
      for (let at = 2; at < points.length; at += 1) {
        const here = points[at];
        const own = Math.max(0, 1 - (at - 2) / stiff);
        const [x, y, z] = here;
        // It falls, and what is over the forehead is swept to the side and back.
        const front = smooth(0.6, 1.2, z) * smooth(7.5, 8, y);
        const past = smooth(6.7, 6.1, y);
        const pull: Vector = [
          side * front * 0.006 * sweep - Math.sign(x) * past * 0.005 * smooth(0.55, 1.1, Math.abs(x)),
          -0.0085 * (1 - 0.7 * own),
          past * fore * 0.005 * (fore > 0 ? smooth(1.3, 0.8, z) : smooth(-0.7, -0.2, z)) - front * 0.004 * sweep,
        ];
        points[at] = plus(plus(plus(here, minus(here, before[at]), slack), pull), start, own * 0.012);
        before[at] = [x, y, z];
      }
      for (let turn = 0; turn < 3; turn += 1) {
        for (let at = 1; at < points.length; at += 1) {
          const apart = minus(points[at], points[at - 1]);
          const far = Math.hypot(...apart) || 1;
          if (at === 1) points[1] = plus(points[0], start, step);
          else if (at === 2) points[2] = plus(points[1], apart, step / far);
          else {
            points[at] = plus(points[at], apart, (0.5 * (step - far)) / far);
            points[at - 1] = plus(points[at - 1], apart, (-0.5 * (step - far)) / far);
          }
        }
      }
      for (let at = 2; at < points.length; at += 1) {
        // Clothes lie on the shoulders under it.
        const low = smooth(6.35, 6, points[at][1]);
        const from = offFace(points[at], side);
        const kept = head.keepOff(from, thick + 0.012 + (0.13 + 0.1 * smooth(0, -0.3, points[at][2])) * low);
        // What lies on a shoulder stays there: it does not slide off.
        points[at] = low && kept !== from ? [mix(kept[0], before[at][0], 0.6 * low), kept[1], mix(kept[2], before[at][2], 0.6 * low)] : kept;
      }
    }
    if (pass % 2 || pass < 10) continue;
    // Pushed apart where they lie in one another.
    const cell = Math.max(...strands.map(({ thick }) => thick)) * 2;
    const near = new Map<number, { points: Vector[]; at: number; thick: number }[]>();
    const cellOf = (point: Vector) => (Math.floor(point[0] / cell) + 500) * 1e6 + (Math.floor(point[1] / cell) + 500) * 1e3 + Math.floor(point[2] / cell) + 500;
    for (const { points, thick } of strands) {
      for (let at = 2; at < points.length; at += 1) {
        const key = cellOf(points[at]);
        for (const [x, y, z] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]]) {
          for (const other of near.get(key + x * 1e6 + y * 1e3 + z) ?? []) {
            if (other.points === points) continue;
            const apart = minus(points[at], other.points[other.at]);
            const far = Math.hypot(...apart) || 1;
            const wanted = (thick + other.thick) * 0.92;
            if (far >= wanted) continue;
            const push = (0.3 * (wanted - far)) / far;
            points[at] = plus(points[at], apart, push);
            other.points[other.at] = plus(other.points[other.at], apart, -push);
          }
        }
        if (!near.has(key)) near.set(key, []);
        near.get(key)!.push({ points, at, thick });
      }
    }
  }
  return strands.map(({ points }, at) => [...(hangings[at].laid?.slice(0, -1) ?? []), ...points]);
};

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

/** Hangs cords of a kind from places on the scalp. */
const cords = (into: Growth, hangings: readonly Hanging[], { column, deep, sides, step = 0.09, frizz = 1.7, ...rest }: { column: CoilColumn; deep?: number; sides?: number; step?: number; frizz?: number; stiff?: number; gap?: number; sweep?: number }): void => {
  const { random } = into;
  settle(into, hangings, rest).forEach((path, one) => {
    const { root, thick } = hangings[one];
    // It leaves the skin in a bend, not at a corner.
    path[1] = plus(path[0].map((value, axis) => (value + path[2][axis]) / 2) as Vector, root.out, thick * 0.9);
    const points = finer(path, step);
    const holds = into.hangs(root, points);
    const light = 0.78 + 0.3 * random();
    const uneven = random() * 40;
    // A loc is nowhere quite as thick as it is elsewhere.
    const half = (down: number) => thick * (0.6 + 0.4 * smooth(0, 0.1, down)) * (1 - 0.5 * smooth(0.93, 1, down))
      * (column === 'loc' ? 0.86 + 0.28 * noiseAt([down * points.length * 0.45, uneven, 0], 9) : 1 - 0.18 * down);
    into.cord(points, holds, half, { up: root.out, deep, column, sides, light, wide: thick });
    if (!frizz) return;
    const few = points.filter((_, at) => at % 3 === 0 || at === points.length - 1);
    const fewHolds = holds.filter((_, at) => at % 3 === 0 || at === points.length - 1);
    into.strip(few, fewHolds, () => thick * frizz, (_, way) => acrossFrom(way, root.out), (at) => unit([few[at][0], 0.25, few[at][2] - 0.4]), light, 'frizz', thick * frizz);
  });
};

/** A root for each box the scalp is parted into, where most of the box is hair. */
const boxRoots = (into: Growth, line: Hairline, size: number, turned = 0): Rooted[] => {
  const best = new Map<number, { root: Rooted; inside: number }>();
  for (const root of into.head.spread(9000, 11, ({ place }) => (insideHairline(line, place) > 0.02 ? 1 : 0))) {
    const box = boxAt(root.place, size, turned);
    const inside = Math.min(box.inside, insideHairline(line, root.place) - 0.02);
    if (inside > size * 0.16 && inside > (best.get(box.id)?.inside ?? 0)) best.set(box.id, { root, inside });
  }
  return [...best.values()].map(({ root }) => root);
};

/** Roots drawn from the edges of a box to its middle, with a clean parting between boxes. */
const boxCover = (line: Hairline, size: number, turned = 0) => (place: Vector): number => {
  const edge = insideHairline(line, place);
  if (edge < -0.03) return 0;
  const box = boxAt(place, size, turned);
  const off = minus(unit(minus(place, HEAD_MIDDLE)), box.middle);
  // Drawn tight, so that fine streaks run to the middle.
  const streak = noiseAt([Math.atan2(off[0], off[2] + off[1] * 0.3) * 9, box.id, 0], 21);
  return smooth(0.004, 0.015, box.inside) * smooth(-0.01, 0.03, edge) * (0.86 + 0.14 * mix(streak, 1, smooth(size * 0.18, size * 0.4, box.inside)));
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
const shaped = (line: Hairline, long: (root: Rooted, out: Vector) => number, { count, share = 0.62, way = outward, faces, ...rest }: Fluff & { count: number; share?: number; way?: (root: Rooted) => Vector; faces?: (top: Vector) => Vector }) => (into: Growth): void => {
  const stand = (root: Rooted) => {
    const out = way(root);
    const far = long(root, out);
    return { out, long: far, edge: insideHairline(line, root.place), facing: faces?.(plus(root.place, out, far)) };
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
const blockAt = ([x, y, z]: Vector): number => ((x / 0.71) ** 6 + ((z - 0.49) / 0.98) ** 6 + Math.max(0, (y - 7.4) / 1.5) ** 10) ** (1 / 6);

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
      (down) => wide[Math.round(down * (path.length - 1))] * (0.35 + 0.65 * smooth(1, 0.7, down)), (at, along) => unit(cross(path[at].out, along)), (at) => path[at].out, 0.72 + 0.35 * random(), 'laid', 0.075,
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
  into.cord(path, path.map(() => into.hold(root)), () => 0.045, { up: axis, column: 'laid', sides: 5, light: 0.45, wide: 0.05 });
};

const ROWS = 12;
const BRAIDS = 0.158;
const TWISTS = 0.145;
const LOCS = 0.168;
const KNOTS = 0.6;

/** The side a hair falls to. By the middle of the head that is either, or a bare line would run down it. */
const sideOf = ({ place }: Rooted): number => Math.sign(place[0] + 1.1 * (noiseAt(place.map((value) => value * 23) as Vector, 12) - 0.5)) || 1;

/** Where hair leaves the head to hang: along it, down and back or to the side, and by `stand` out of it. */
const leaving = (root: Rooted, stand: number): Vector => {
  const { place, out } = root;
  // Behind the crown it falls down the back; before it, to its side.
  const falls: Vector = [mix(place[0] * 0.5, sideOf(root) * 0.8, smooth(0.1, 0.9, place[2])), -0.55, -0.75 * smooth(-0.3, 0.6, place[2])];
  return unit(plus(unit(plus(falls, out, -dot(falls, out))), out, stand));
};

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
        into.card(plus(place, out, 0.008 + 0.014 * ripple), unit(plus(out, around(into.random), 0.08)), facing, 0.034 + 0.01 * into.random(), 0.38 + 0.8 * ripple, MATS[Math.floor(into.random() * MATS.length)], into.hold(root));
      }
      core(into, (root) => ({ out: root.out, long: LOW_FADE(root.place) > SHORN ? 0.06 : 0, edge: insideHairline('sharp', root.place) - 0.02 }), 0.28, 0.3);
    },
  },
  {
    id: 'hair-fade', label: 'Fade', shine: 0.32,
    cover: shorn(FADED),
    grow: shaped('sharp', ({ place }) => 0.17 * smooth(SHORN - 0.04, 1, FADED(place)) ** 1.5 * (0.3 + 0.7 * smooth(7.75, 8.25, place[1])), { count: 4200, size: 0.06, tilt: 0.35, uneven: 0.5 }),
  },
  {
    id: 'hair-high-top', label: 'High top', shine: 0.26,
    cover: shorn(HIGH_FADE),
    // Cut level on top and square at the sides.
    grow: shaped('sharp', ({ place }, out) => {
      // Up to the block, by halves.
      let [near, far] = [0, 1.6];
      for (let turn = 0; turn < 12; turn += 1) {
        const middle = (near + far) / 2;
        if (blockAt(plus(place, out, middle)) < 1) near = middle; else far = middle;
      }
      return Math.max(0.02, near) * smooth(SHORN - 0.16, 0.8, HIGH_FADE(place));
    }, {
      count: 4400, size: 0.09, tilt: 0.35, uneven: 0.6,
      way: ({ out }) => unit([out[0] * 0.45, 1, out[2] * 0.45]),
      faces: (top) => {
        const here = blockAt(top);
        return unit([0, 1, 2].map((axis) => blockAt(top.map((value, at) => value + (at === axis ? 0.02 : 0)) as Vector) - here) as Vector);
      },
    }),
  },
  {
    id: 'hair-close-crop', label: 'Close coils', shine: 0.3,
    cover: allOver('soft'),
    grow: shaped('soft', ({ place }) => 0.05 + 0.06 * smooth(7, 7.9, place[1]), { count: 6000, size: 0.075, tilt: 0.4, share: 0.5, uneven: 0.45 }),
  },
  {
    // In place of the kit's own, whose coils lie as straight hair does.
    id: 'hair-short-afro', label: 'Short afro', shine: 0.26,
    cover: allOver('soft'),
    grow: shaped('soft', ({ place }) => 0.12 + 0.24 * smooth(6.8, 8, place[1]), { count: 3600, size: 0.115, uneven: 0.7 }),
  },
  {
    id: 'hair-afro', label: 'Afro', shine: 0.26,
    cover: allOver('soft'),
    grow: shaped('soft', ({ place }, out) => Math.max(0.08, toRound(place, out, [0, 7.84, 0.45], [1.3, 1.33, 1.4])), { count: 4600, size: 0.14, uneven: 0.8 }),
  },
  {
    id: 'hair-big-afro', label: 'Big afro', shine: 0.26,
    cover: allOver('soft'),
    grow: shaped('soft', ({ place }, out) => Math.max(0.1, toRound(place, out, [0, 7.95, 0.4], [1.72, 1.66, 1.72])), { count: 5600, size: 0.165, uneven: 0.8 }),
  },
  {
    id: 'hair-curls', label: 'Coily curls', shine: 0.7,
    cover: allOver('soft'),
    grow: (into) => {
      const { random } = into;
      const roots = into.head.spread(270, 17, ({ place }) => (insideHairline('soft', place) > 0.03 ? 1 : 0));
      // Shorter ones stand on top, where the others fall away to the sides.
      const over = into.head.spread(110, 19, ({ place }) => (insideHairline('soft', place) > 0.05 ? smooth(7.7, 8.2, place[1]) : 0));
      const low = (root: Rooted) => ({ out: outward(root), long: 0.15, edge: insideHairline('soft', root.place) });
      core(into, low, 0.6);
      fluff(into, into.head.spread(800, 29, ({ place }) => (insideHairline('soft', place) > 0.02 ? smooth(7.3, 8, place[1]) : 0)).map((root) => ({ place: root.place, hold: into.hold(root), ...low(root) })), { size: 0.1, tufts: 0.15 });
      const hangings = [...roots, ...over].map((root, at): Hanging => ({
        root, thick: 0.085, length: at < roots.length ? (1.3 + 0.8 * smooth(7, 8.3, root.place[1])) * (0.8 + 0.3 * random()) : 0.45 + 0.4 * random(),
        start: unit(plus(leaving(root, at < roots.length ? 1.5 : 2.4), around(random), at < roots.length ? 0.3 : 0.9)),
      }));
      settle(into, hangings, { stiff: 4, gap: 0.18, steps: 70, sweep: 0.9 }).forEach((path, at) => {
        const { root, thick } = hangings[at];
        // Each is a spring of its own, wound one way or the other.
        const axis = finer(path, 0.024);
        const [wide, ribbon, pitch, uneven] = [thick * (0.5 + 0.6 * random()), 0.018 + 0.018 * random(), 0.13 + 0.09 * random(), random() * 90];
        // Looser at the root than at its end, and no turn quite like the next.
        const wander = (one: number, by: number) => noiseAt([one * 0.055, uneven, by], 6) - 0.5;
        const [turn, hand, light] = [random() * 2 * Math.PI, random() < 0.5 ? -1 : 1, 0.62 + 0.45 * random()];
        const whole = axis.length - 1;
        const outs: Vector[] = [];
        const points = axis.map((place, one): Vector => {
          const way = unit(minus(axis[Math.min(whole, one + 1)], axis[Math.max(0, one - 1)]));
          const across = acrossFrom(way, [0.31, 0.2, 0.93]);
          const angle = turn + (hand * (one * (0.8 + (0.35 * one) / whole) * 0.024 * 2 * Math.PI)) / pitch + 2.4 * wander(one, 0);
          const from = plus(across.map((value) => value * Math.cos(angle)) as Vector, cross(way, across), Math.sin(angle));
          outs.push(from);
          return plus(place, from, wide * smooth(0, 9, one) * (1 + 0.9 * wander(one, 1)) * (1 - 0.45 * smooth(whole - 24, whole, one)));
        });
        // Lit as part of the whole head of hair, and a little by which way it winds there.
        into.strip(points, into.hangs(root, axis), (down) => ribbon * (1 - 0.7 * smooth(0.93, 1, down)), (one, way) => unit(cross(outs[one], way)),
          (one) => unit(plus(plus(minus(points[one], [0, points[one][1], 0.4]), UP, 0.25), outs[one], 0.55)), light, 'laid', ribbon);
      });
    },
  },
  {
    id: 'hair-twists', label: 'Short twists', shine: 0.7,
    cover: boxCover('soft', TWISTS),
    grow: (into) => cords(into, boxRoots(into, 'soft', TWISTS).map((root) => ({
      root, thick: 0.038, length: (0.55 + 0.25 * smooth(7, 8.2, root.place[1])) * (0.85 + 0.3 * into.random()), start: unit(plus(plus(root.out, UP, 0.35), around(into.random), 0.35)),
    })), { column: 'twist', sides: 6, gap: 0.09, step: 0.07, stiff: 5, sweep: 0.3 }),
  },
  {
    id: 'hair-short-locs', label: 'Short locs', shine: 0.5,
    cover: boxCover('soft', LOCS),
    grow: (into) => cords(into, boxRoots(into, 'soft', LOCS).map((root) => ({
      root, thick: 0.046, length: (0.95 + 0.4 * smooth(7, 8.2, root.place[1])) * (0.8 + 0.4 * into.random()), start: unit(plus(leaving(root, 1), around(into.random), 0.35)),
    })), { column: 'loc', sides: 7, gap: 0.11, step: 0.08, stiff: 4 }),
  },
  {
    id: 'hair-long-locs', label: 'Long locs', shine: 0.5,
    cover: boxCover('soft', LOCS),
    grow: (into) => cords(into, boxRoots(into, 'soft', LOCS).map((root) => ({
      root, thick: 0.047, length: (2.5 + 0.9 * smooth(6.8, 8.3, root.place[1])) * (0.85 + 0.25 * into.random()), start: unit(plus(leaving(root, 0.55), around(into.random), 0.15)),
    })), { column: 'loc', sides: 5, step: 0.15, gap: 0.16 }),
  },
  {
    id: 'hair-box-braids', label: 'Box braids', shine: 0.9,
    cover: boxCover('soft', BRAIDS),
    grow: (into) => cords(into, boxRoots(into, 'soft', BRAIDS).map((root) => ({
      root, thick: 0.037, length: (2.7 + 1.1 * smooth(6.8, 8.3, root.place[1])) * (0.96 + 0.08 * into.random()), start: unit(plus(leaving(root, 0.5), around(into.random), 0.1)),
    })), { column: 'braid', deep: 0.8, sides: 5, step: 0.15, gap: 0.16, frizz: 1.45 }),
  },
  {
    id: 'hair-cornrows', label: 'Cornrows', shine: 0.9,
    cover: (place) => {
      const edge = insideHairline('soft', place);
      const { row, off, half } = rowAt(place, ROWS);
      // Combed from each parting back into the braid beside it.
      const streak = noiseAt([(place[2] * 1.1 - place[1] * 0.45 + Math.abs(off) * 0.9) * 34, row * 7, 0], 13);
      return smooth(0.008, 0.024, half - Math.abs(off)) * smooth(-0.02, 0.05, edge) * (place[2] > 0.62 ? smooth(7.3, 7.46, place[1]) : 1) * (0.55 + 0.45 * mix(streak, 1, smooth(0.1, 0.05, Math.abs(off))));
    },
    grow: (into) => {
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
      const laid = rows.map((path) => path.map(({ place, out }) => plus(place, out, half * deep * 0.5)));
      const hangings = rows.map((path, at): Hanging => {
        const last = laid[at].length - 1;
        return { root: path[last], thick: 0.048,
          // The ones that end behind an ear are tucked in there.
          length: path[last].place[2] > 0.02 ? 0.22 : 1.15 + 0.3 * random(), start: unit(plus(plus(minus(laid[at][last], laid[at][last - 1]), path[last].out, 0.02), [0, -0.05, 0])), laid: laid[at] };
      });
      settle(into, hangings, { gap: 0.12 }).forEach((path, at) => {
        const points = finer(path, 0.075);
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
        // It bulges where its strands cross.
        const loose = into.hangs(rows[at][count], points);
        into.cord(points, points.map((_, one) => (one / whole > free ? loose[one] : into.hold(roots[one]))), (down) => wide(down) * (1 + 0.07 * Math.sin(down * whole * 2.1)), { up: rows[at][0].out, deep, column: 'braid', sides: 8, light: 0.85 + 0.2 * random(), wide: half * 0.92 });
      });
    },
  },
  {
    id: 'hair-bantu-knots', label: 'Bantu knots', shine: 0.8,
    // The nape is too short to wind up, and is brushed into the lowest ones.
    cover: (place) => boxCover('soft', KNOTS, 0.25)(place) * smooth(6.72, 6.8, place[1]),
    grow: (into) => {
      const { random } = into;
      for (const root of boxRoots(into, 'soft', KNOTS, 0.25)) {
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
        into.cord(path, path.map(() => into.hold(root)), (down) => 0.062 * (1 - 0.35 * down) * (1 - 0.6 * smooth(0.95, 1, down)), { up: out, column: 'twist', sides: 6, light: 0.82 + 0.25 * random(), wide: 0.055 });
      }
    },
  },
  {
    id: 'hair-puff', label: 'High puff', shine: 0.42,
    cover: allOver('soft'),
    grow: (into) => {
      const tie = into.head.meet(unit([0, 1, -0.22]))!;
      const axis = unit([0, 1, -0.3]);
      gathered(into, 'soft', tie, () => true, 230);
      tied(into, tie, axis, 0.26);
      puff(into, tie, plus(tie.place, axis, 0.55), [0.86, 0.66, 0.82], 900, 0.15);
    },
  },
  {
    id: 'hair-two-puffs', label: 'Two puffs', shine: 0.42,
    // Parted down the middle.
    cover: (place) => allOver('soft')(place) * smooth(0.006, 0.02, Math.abs(place[0])),
    grow: (into) => {
      for (const side of [-1, 1]) {
        const axis = unit([side * 0.78, 0.82, -0.12]);
        const tie = into.head.meet(axis)!;
        gathered(into, 'soft', tie, ({ place }) => place[0] * side > 0.022, 170);
        tied(into, tie, axis, 0.2);
        puff(into, tie, plus(tie.place, axis, 0.42), [0.56, 0.54, 0.58], 560, 0.13);
      }
    },
  },
];

/** The style with this id, if it is one of these. */
export const coilyStyle = (id: string | null): CoilyStyle | undefined => COILY_STYLES.find((style) => style.id === id);

/** Whether a beard grows in coils: with coily hair, and with African ancestry whatever is done with the hair. */
export const beardCoils = ({ hair, macros }: Pick<CharacterRecipe, 'hair' | 'macros'>): boolean => Boolean(coilyStyle(hair)) || macros.african >= 0.5;

/** These styles as add-ons, measured as the kit's own hair is. Each is grown when something first asks for its shape. */
export const coilyItems = (kit: CharacterKit, like: KitItem): KitItem[] => {
  const scales = like.scales.map((scale, axis) => scale && { ...scale, length: Math.abs(kit.basePositions[scale.from * 3 + axis] - kit.basePositions[scale.to * 3 + axis]) }) as unknown as KitItem['scales'];
  return COILY_STYLES.map(({ id, label, shine, grow }, at): KitItem => {
    let made: ReturnType<Growth['finish']> | null = null;
    const shape = () => {
      if (!made) {
        const growth = new Growth(kit, 5000 + at * 97);
        grow(growth);
        made = growth.finish(scales);
      }
      return made;
    };
    return {
      id, kind: 'hair', label, depth: like.depth, scales, hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null,
      material: { mode: 'mask', doubleSided: true, coils: shine },
      get vertexCount() { return shape().vertexCount; },
      get anchorVertices() { return shape().anchorVertices; },
      get anchorWeights() { return shape().anchorWeights; },
      get anchorOffsets() { return shape().anchorOffsets; },
      get surface() { return shape().surface; },
      get grown() { return shape().grown; },
    };
  });
};

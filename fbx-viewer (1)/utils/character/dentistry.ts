import { fitItem } from './fit';
import type { CharacterKit, KitItem } from './kit';
import { isUpperJaw } from './mouth';
import { wornItemIds, type CharacterRecipe } from './recipe';
import { GEM_CUTS, TEETH, breakOf, toothChance, wornTo, type GemCut, type TeethLook, type ToothCare } from './teeth';
import { SLICE_HEIGHTS, shapeOfTooth, type Slice } from './toothShapes';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Dentistry: makes of the kit's teeth those a character has. Teeth are moved, turned, worn, broken and taken out, and
 * stones and braces are made to sit on them. What comes of it is one add-on like any other, all of it wearing the
 * teeth's own pictures (painted by skinPainter.ts), so it is drawn at once and moves with the jaw by itself.
 *
 * Lengths are the kit's decimetres.
 */

/** The strip at the foot of the teeth's pictures that plain colours are kept in: what stones, bands and metal are made of. */
export const SWATCHES = { columns: 32, rows: 2, top: 0.9375 } as const;
/** The first swatches: metals, then the bands. Each tooth's stone has the one its number is past them. */
export const SWATCH = { gold: 0, silver: 1, rose: 2, steel: 3, band: 4, gems: 8 } as const;
type Metal = 'gold' | 'silver' | 'rose' | 'steel';

/** A place in a swatch, from 0 to 1 across and down it, in the teeth's pictures. */
const swatchPlace = (swatch: number, across: number, down: number): [number, number] => [
  ((swatch % SWATCHES.columns) + across) / SWATCHES.columns,
  SWATCHES.top + ((Math.floor(swatch / SWATCHES.columns) + down) / SWATCHES.rows) * (1 - SWATCHES.top),
];

/** A tooth in the row, as grown. */
interface GrownTooth {
  vertices: readonly number[];
  /** How many of them go round it, and in how many rings up its side (see ToothShape). */
  round: number;
  sides: number;
  /** The middle of its box, at its root's end. */
  middle: Vector;
  /** Along the row away from the middle of the mouth, out towards the lips and cheeks, and the way it bites. */
  along: Vector;
  out: Vector;
  bite: Vector;
  /** Half its width, its height from the end in the gum to the edge it bites with, and half its depth. */
  size: Vector;
  /** How far up it the gum ends, from 0 at its root's end to 1. */
  gumLine: number;
}

/** A whole set of teeth in their gums: the kit's gums, and teeth of our own shapes (toothShapes.ts) where the kit's were. */
interface Mouthful {
  item: KitItem;
  /** What a length along each axis is scaled by when it is fitted to the kit's own body. */
  scale: Vector;
  teeth: readonly GrownTooth[];
  vertexCount: number;
  places: Float32Array;
  /** By vertex: its tooth, by place in TEETH, or -1 for the gums; where on its tooth it is, or on the gums its place in millimetres; and the vertex of the kit's teeth it hangs as. */
  toothOf: Int8Array;
  on: Float32Array;
  hangsAs: Uint16Array;
  corners: Uint16Array;
  uvs: Float32Array;
  triangles: Uint16Array;
  /** Each tooth's triangles, by vertex. */
  faces: readonly (readonly Vector[])[];
}

/** Where in the pictures the gums go: how the kit's own places are scaled and moved. */
const GUMS_PATCH = { size: 0.52, left: 0, top: 0.411 } as const;

/** Where in the pictures each tooth's patch is. The four each side that show most have the upper half to themselves. */
const patchOf = (tooth: number): { left: number; top: number; wide: number; high: number } => {
  const { number, left, upper } = TEETH[tooth];
  const quarter = (upper ? 0 : 2) + (left ? 1 : 0);
  if (number <= 4) {
    const at = quarter * 4 + number - 1;
    return { left: (at % 6) / 6, top: Math.floor(at / 6) / 6, wide: 1 / 6, high: 1 / 6 };
  }
  const high = (SWATCHES.top - 0.5) / 4;
  return { left: 0.5 + (number - 5) / 8, top: 0.5 + quarter * high, wide: 1 / 8, high };
};
/** The room left round a patch, so that none runs into the next. */
const PATCH_EDGE = 0.004;

/** Where a line first meets some triangles: how far along it, and which way the triangle faces. */
const meets = (from: Vector, way: Vector, triangles: Iterable<Vector>, places: ArrayLike<number>): { far: number; facing: Vector } | null => {
  let nearest: { far: number; facing: Vector } | null = null;
  for (const triangle of triangles) {
    const a = readAt(places, triangle[0] * 3);
    const ab = minus(readAt(places, triangle[1] * 3), a);
    const ac = minus(readAt(places, triangle[2] * 3), a);
    const p = cross(way, ac);
    const size = dot(ab, p);
    if (Math.abs(size) < 1e-12) continue;
    const s = minus(from, a);
    const u = dot(s, p) / size;
    if (u < 0 || u > 1) continue;
    const q = cross(s, ab);
    const v = dot(way, q) / size;
    if (v < 0 || u + v > 1) continue;
    const far = dot(ac, q) / size;
    if (far > 0 && (!nearest || far < nearest.far)) nearest = { far, facing: unit(cross(ab, ac)) };
  }
  return nearest;
};

/** Far enough out from a tooth's middle to be clear of it and its gum. */
const OUTSIDE = 0.2;

/** The middle of the row of teeth, which out is away from. */
const ROW_MIDDLE_Z = 1.1;

const takeApart = (kit: CharacterKit): Mouthful => {
  const item = kit.items.find(({ kind }) => kind === 'teeth')!;
  const places = fitItem(item, kit.basePositions);
  const { corners, triangles } = item.surface;
  // What is joined is one piece: a tooth, or the gums.
  const joined = Array.from({ length: item.vertexCount }, (_, vertex) => vertex);
  const rootOf = (vertex: number): number => {
    let at = vertex;
    while (joined[at] !== at) {
      joined[at] = joined[joined[at]];
      at = joined[at];
    }
    return at;
  };
  const all: Vector[] = [];
  for (let at = 0; at < triangles.length; at += 3) {
    const face: Vector = [corners[triangles[at]], corners[triangles[at + 1]], corners[triangles[at + 2]]];
    all.push(face);
    joined[rootOf(face[1])] = rootOf(face[0]);
    joined[rootOf(face[2])] = rootOf(face[0]);
  }
  const pieces = new Map<number, number[]>();
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    const root = rootOf(vertex);
    const piece = pieces.get(root);
    if (piece) piece.push(vertex);
    else pieces.set(root, [vertex]);
  }
  const middleOf = (vertices: readonly number[]): Vector => vertices.reduce<Vector>((sum, vertex) => plus(sum, readAt(places, vertex * 3), 1 / vertices.length), [0, 0, 0]);
  const [gums, ...single] = [...pieces.values()].sort((a, b) => b.length - a.length);
  if (single.length !== TEETH.length) throw new Error('The character kit does not have the teeth it should.');
  // Along each side of a jaw teeth run back from the front.
  const found = single.map((vertices) => ({ vertices, middle: middleOf(vertices), jaw: isUpperJaw(item, vertices[0]) }));
  const rows = TEETH.map(({ upper, left, number }) => found
    .filter(({ middle, jaw }) => jaw === upper && (middle[0] > 0) === left)
    .sort((a, b) => b.middle[2] - a.middle[2])[number - 1]);
  if (rows.some((tooth) => !tooth)) throw new Error('The character kit does not have the teeth it should.');

  const pieceOf = new Int8Array(item.vertexCount).fill(-1);
  rows.forEach(({ vertices }, tooth) => { for (const vertex of vertices) pieceOf[vertex] = tooth; });
  const kitFaces = rows.map((): Vector[] => []);
  const gumFaces: Vector[] = [];
  for (const face of all) (pieceOf[face[0]] < 0 ? gumFaces : kitFaces[pieceOf[face[0]]]).push(face);

  // The gums first, then each tooth.
  const made = {
    places: gums.flatMap((vertex) => readAt(places, vertex * 3)), on: gums.flatMap((vertex) => readAt(places, vertex * 3).map((value) => value * 100)),
    toothOf: gums.map(() => -1), hangsAs: [...gums], corners: [] as number[], uvs: [] as number[], triangles: [] as number[],
  };
  const gumVertex = new Map(gums.map((vertex, at) => [vertex, at]));
  const gumCorner = new Map<number, number>();
  for (const corner of triangles) {
    const vertex = gumVertex.get(corners[corner]);
    if (vertex === undefined) continue;
    let at = gumCorner.get(corner);
    if (at === undefined) {
      at = made.corners.length;
      gumCorner.set(corner, at);
      made.corners.push(vertex);
      made.uvs.push(GUMS_PATCH.left + item.surface.uvs[corner * 2] * GUMS_PATCH.size, GUMS_PATCH.top + item.surface.uvs[corner * 2 + 1] * GUMS_PATCH.size);
    }
    made.triangles.push(at);
  }

  const faces: Vector[][] = [];
  const teeth = rows.map(({ vertices }, tooth): GrownTooth => {
    const { upper, left, number } = TEETH[tooth];
    const beside = (other: number): Vector => rows[TEETH.findIndex((entry) => entry.upper === upper && (other > 0 ? entry.left === left && entry.number === other : entry.left !== left && entry.number === 1))].middle;
    const way = minus(beside(Math.min(8, number + 1)), beside(number - 1));
    const along = unit([way[0], 0, way[2]]);
    const { middle } = rows[tooth];
    let out: Vector = [along[2], 0, -along[0]];
    if (dot(out, [middle[0], 0, middle[2] - ROW_MIDDLE_Z]) < 0) out = [-out[0], 0, -out[2]];
    const bite: Vector = [0, upper ? -1 : 1, 0];
    // Its box on its own axes, and its middle there.
    const low: Vector = [Infinity, Infinity, Infinity];
    const high: Vector = [-Infinity, -Infinity, -Infinity];
    for (const vertex of vertices) {
      const from = minus(readAt(places, vertex * 3), middle);
      [along, bite, out].forEach((axis, at) => {
        low[at] = Math.min(low[at], dot(from, axis));
        high[at] = Math.max(high[at], dot(from, axis));
      });
    }
    const size: Vector = [(high[0] - low[0]) / 2, high[1] - low[1], (high[2] - low[2]) / 2];
    let root = plus(middle, along, (high[0] + low[0]) / 2);
    root = plus(plus(root, out, (high[2] + low[2]) / 2), bite, low[1]);
    // Down its front from the edge, the last place where the tooth is seen and not the gum over it.
    let gumLine = 0.76;
    const inwards: Vector = [-out[0], -out[1], -out[2]];
    const gumsHere = gumFaces.filter((face) => face.some((vertex) => Math.hypot(places[vertex * 3] - root[0], places[vertex * 3 + 2] - root[2]) < OUTSIDE));
    for (let height = 0.76; height > 0.06; height -= 0.02) {
      const from = plus(plus(root, bite, height * size[1]), out, OUTSIDE);
      const seen = meets(from, inwards, kitFaces[tooth], places);
      const gum = meets(from, inwards, gumsHere, places);
      if (!seen || (gum && gum.far < seen.far)) break;
      gumLine = height;
    }

    const onKit = (vertex: number): Vector => {
      const from = minus(readAt(places, vertex * 3), root);
      return [dot(from, along) / size[0], dot(from, bite) / size[1], dot(from, out) / size[2]];
    };
    const edges = kitFaces[tooth].flatMap(([a, b, c]) => [[a, b], [b, c], [c, a]].map((edge) => edge.map(onKit)));
    const slices = SLICE_HEIGHTS.map((height): Slice => {
      const slice: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [a, b] of edges) {
        if ((a[1] - height) * (b[1] - height) > 0 || a[1] === b[1]) continue;
        const at = plus(a, minus(b, a), (height - a[1]) / (b[1] - a[1]));
        slice[0] = Math.min(slice[0], at[0]);
        slice[1] = Math.max(slice[1], at[0]);
        slice[2] = Math.min(slice[2], at[2]);
        slice[3] = Math.max(slice[3], at[2]);
      }
      return slice;
    });
    const shape = shapeOfTooth(tooth, slices, gumLine, size[2] / size[0]);
    const [firstVertex, firstCorner] = [made.toothOf.length, made.corners.length];
    const own: number[] = [];
    for (let at = 0; at < shape.on.length; at += 3) {
      const [x, y, z] = readAt(shape.on, at);
      own.push(made.toothOf.length);
      made.toothOf.push(tooth);
      made.hangsAs.push(vertices[0]);
      made.on.push(x, y, z);
      made.places.push(...plus(plus(plus(root, along, x * size[0]), bite, y * size[1]), out, z * size[2]));
    }
    const patch = patchOf(tooth);
    shape.corners.forEach((vertex, corner) => {
      made.corners.push(firstVertex + vertex);
      made.uvs.push(patch.left + PATCH_EDGE + shape.uvs[corner * 2] * (patch.wide - 2 * PATCH_EDGE), patch.top + PATCH_EDGE + shape.uvs[corner * 2 + 1] * (patch.high - 2 * PATCH_EDGE));
    });
    // Teeth are mirrored from side to side and jaw to jaw, and which way round a face runs with them.
    const outward = left !== upper;
    const face: Vector[] = [];
    for (let at = 0; at < shape.triangles.length; at += 3) {
      const [a, b, c] = readAt(shape.triangles, at);
      const turned: Vector = outward ? [a, b, c] : [a, c, b];
      made.triangles.push(...turned.map((corner) => firstCorner + corner));
      face.push(turned.map((corner) => firstVertex + shape.corners[corner]) as Vector);
    }
    faces.push(face);
    return { vertices: own, round: shape.round, sides: shape.sides, middle: root, along, out, bite, size, gumLine };
  });
  const scale = [0, 1, 2].map((axis) => {
    const { from, to, length } = item.scales[axis] ?? { from: 0, to: 0, length: 0 };
    return length > 0 ? Math.abs(kit.basePositions[from * 3 + axis] - kit.basePositions[to * 3 + axis]) / length : 1;
  }) as Vector;
  return {
    item, scale, teeth, faces, vertexCount: made.toothOf.length, places: Float32Array.from(made.places), toothOf: Int8Array.from(made.toothOf), on: Float32Array.from(made.on),
    hangsAs: Uint16Array.from(made.hangsAs), corners: Uint16Array.from(made.corners), uvs: Float32Array.from(made.uvs), triangles: Uint16Array.from(made.triangles),
  };
};

const mouthfuls = new WeakMap<CharacterKit, Mouthful>();
const mouthfulOf = (kit: CharacterKit): Mouthful => {
  let known = mouthfuls.get(kit);
  if (!known) {
    known = takeApart(kit);
    mouthfuls.set(kit, known);
  }
  return known;
};

/** What the painter needs of the kit's teeth, by corner of their surface. */
export interface TeethToPaint {
  uvs: Float32Array;
  triangles: Uint16Array | Uint32Array;
  /** Where on its tooth a corner is: across (-1 towards the middle of the mouth, 1 away from it), up from the root (0 to 1), and out (-1 to 1). On the gums, its place in millimetres. */
  on: Float32Array;
  /** The number of its tooth in TEETH, or 255 for the gums. */
  tooth: Uint8Array;
  /** How far up each tooth the gum ends. */
  gumLines: readonly number[];
}

export const teethToPaint = (kit: CharacterKit): TeethToPaint => {
  const { on, toothOf, teeth, corners, uvs, triangles } = mouthfulOf(kit);
  const places = new Float32Array(corners.length * 3);
  corners.forEach((vertex, corner) => places.set(on.subarray(vertex * 3, vertex * 3 + 3), corner * 3));
  return { uvs, triangles, on: places, tooth: Uint8Array.from(corners, (vertex) => (toothOf[vertex] < 0 ? 255 : toothOf[vertex])), gumLines: teeth.map(({ gumLine }) => gumLine) };
};

/** By how many degrees at most teeth turn about themselves and lean to a side, and how far they stand out of the row and up, from the middle of the mouth back. */
const TURNS = [30, 46, 34, 28, 23, 12, 9, 18] as const;
const LEANS = [9, 14, 14, 10, 8, 5, 5, 11] as const;
const STANDS_OUT = [0.011, 0.02, 0.02, 0.014, 0.012, 0.007, 0.006, 0.01] as const;
const STANDS_UP = [0.013, 0.019, 0.024, 0.012, 0.01, 0.006, 0.006, 0.012] as const;
/** How far a gap between the front teeth moves each tooth of its side along the row. */
const FRONT_GAP = [0.0135, 0.011, 0.007, 0.003, 0, 0, 0, 0] as const;

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

/** What each kind of work makes of a tooth's width and depth. */
const CAP_SWELL = 1.045;
const ROTTEN_SHRINK = 0.93;

const metalOf = (care: ToothCare | undefined): Metal => (care?.work === 'gold' || care?.work === 'frame' || care?.work === 'goldFilled' ? 'gold' : care?.work === 'rose' ? 'rose' : 'silver');

const turned = (at: Vector, about: Vector, angle: number): Vector => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return plus(plus([at[0] * c, at[1] * c, at[2] * c], cross(about, at), s), about, dot(about, at) * (1 - c));
};

/**
 * Breaks a tooth off along a line, by where on it each vertex is: round its rim the line cuts it, and what was above that
 * closes over the break.
 */
const breakOff = (places: Vector[], round: number, { from, slope }: { from: number; slope: number }, tooth: number): void => {
  const lineAt = (x: number, z: number) => from + slope * x + 0.025 * Math.sin(x * 7 + z * 5 + tooth);
  const last = places.length - 1;
  const rings = last / round;
  const middle = places[last];
  middle[1] = Math.min(middle[1], lineAt(middle[0], middle[2]) - 0.02);
  for (let step = 0; step < round; step += 1) {
    const column = Array.from({ length: rings }, (_, ring) => places[ring * round + step]);
    const over = column.map(([x, y, z]) => y - lineAt(x, z));
    const first = over.findIndex((above) => above > 0);
    if (first < 1) continue;
    const share = over[first - 1] / (over[first - 1] - over[first]);
    const rim = plus(column[first - 1], minus(column[first], column[first - 1]), share);
    for (let ring = first; ring < rings; ring += 1) {
      const inward = (ring - first) / (rings - first);
      const [x, , z] = plus(rim, minus(middle, rim), inward);
      // Splintered: no two places on it are quite as high.
      places[ring * round + step] = [x, mix(rim[1], middle[1], inward) + (inward ? 0.022 * Math.sin(step * 2.3 + ring * 1.7 + tooth) : 0), z];
    }
  }
};

/** Moves one tooth's vertices to where the look has them. */
const shapeTooth = ({ teeth, on }: Mouthful, look: TeethLook, tooth: number, places: Float32Array): void => {
  const { vertices, round, middle, along, out, bite, size, gumLine } = teeth[tooth];
  const { number } = TEETH[tooth];
  const care = look.care[TEETH[tooth].id];
  const chance = (what: number) => toothChance(look, tooth, what);
  /** From -1 to 1, seldomer near either. */
  const stray = (what: number) => 1.4 * chance(what) + 0.6 * chance(what + 50) - 1;
  const { crooked } = look;
  const turn = (stray(1) * TURNS[number - 1] * crooked * Math.PI) / 180;
  const lean = (stray(2) * LEANS[number - 1] * crooked * Math.PI) / 180;
  // Canines come in last and find no room: they stand out and up, never in.
  const forward = (number === 3 ? Math.abs(stray(3)) : stray(3)) * STANDS_OUT[number - 1] * crooked;
  const up = (number === 3 ? -Math.abs(stray(4)) : stray(4)) * STANDS_UP[number - 1] * crooked;
  const narrow = 1 - look.gaps * (0.06 + 0.14 * chance(5)) - (care?.work === 'rotten' ? 1 - ROTTEN_SHRINK : 0);
  const swell = care && (care.work === 'gold' || care.work === 'silver' || care.work === 'rose' || care.work === 'frame' || care.gem?.cut === 'studded') ? CAP_SWELL : 1;
  const flat = wornTo(look, tooth);
  const broken = breakOf(look, tooth);
  const point = number === 3 ? look.canines : 0;
  const grown = vertices.map((vertex) => readAt(on, vertex * 3));
  if (broken) breakOff(grown, round, broken, tooth);
  vertices.forEach((vertex, at) => {
    let [x, y, z] = grown[at];
    const free = Math.max(0, (y - gumLine) / (1 - gumLine));
    if (look.worn) {
      // Worn flat: what stood above the line lies just under it.
      const line = flat + 0.02 * stray(7) * x;
      if (y > line - 0.06) y = line - 0.06 + (y - line + 0.06) * 0.25;
    }
    if (care?.work === 'rotten' && y > 0.75) y -= 0.2 * (y - 0.75) * (1 + Math.sin(x * 6 + tooth * 2.1) + 0.6 * Math.sin(z * 9 + tooth));
    if (point) {
      const taper = 1 - 0.55 * point * free * free;
      x *= taper;
      z *= taper;
      y += 0.24 * point * free * free;
    }
    let from: Vector = plus(plus([along[0] * x * size[0] * narrow * swell, 0, along[2] * x * size[0] * narrow * swell], out, z * size[2] * swell), bite, 0);
    // It leans and turns about where it comes out of the gum.
    from = turned(turned(plus(from, bite, (y - gumLine) * size[1]), out, lean), bite, turn);
    const place = plus(plus(plus(middle, bite, gumLine * size[1] + up), out, forward), along, TEETH[tooth].upper ? look.frontGap * FRONT_GAP[number - 1] : 0);
    places.set(plus(place, from), vertex * 3);
  });
};

/** Something made to sit on the teeth: faces, each with vertices of its own so that it is flat, or shared where it is round. */
class Fittings {
  readonly places: number[] = [];
  readonly uvs: number[] = [];
  readonly heldBy: number[] = [];
  readonly triangles: number[] = [];

  /** Adds points of one swatch held by a tooth, and returns the number of the first. `shade` says where in the swatch they are. */
  points(points: readonly Vector[], swatch: number, tooth: number, shade: readonly [number, number] = [0.5, 0.5]): number {
    const first = this.heldBy.length;
    points.forEach((point, at) => {
      this.places.push(...point);
      // Hardly apart, but not in one spot: a surface's pictures have to run some way across it.
      const turn = (at / points.length) * Math.PI * 2;
      this.uvs.push(...swatchPlace(swatch, 0.2 + 0.6 * shade[0] + 0.03 * Math.cos(turn), 0.2 + 0.6 * shade[1] + 0.03 * Math.sin(turn)));
      this.heldBy.push(tooth);
    });
    return first;
  }

  /** Adds a flat face with these corners, which run counterclockwise seen from outside. */
  face(corners: readonly Vector[], swatch: number, tooth: number, shade?: readonly [number, number]): void {
    const first = this.points(corners, swatch, tooth, shade);
    for (let at = 2; at < corners.length; at += 1) this.triangles.push(first, first + at - 1, first + at);
  }
}

type Flat2 = readonly [number, number];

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

/** Where something sits on a tooth: a place on it, and to its right, up and out of it as seen from outside. */
interface Seat { at: Vector; right: Vector; up: Vector; out: Vector }

const onSeat = ({ at, right, up, out }: Seat, x: number, y: number, high: number): Vector => plus(plus(plus(at, right, x), up, y), out, high);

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
const setStone = (into: Fittings, seat: Seat, outline: readonly Flat2[], radius: number, gem: number, rim: number | null, tooth: number): void => {
  const count = outline.length;
  const level = (size: number, high: number): Vector[] => outline.map(([x, y]) => onSeat(seat, x * size * radius, y * size * radius, high * radius));
  // Its crown: a wide band of facets below, a narrow one above it, and a flat top.
  const [base, girdle, middle, table] = [level(1, -0.4), level(1, 0.12), level(0.8, 0.4), level(0.54, 0.56)];
  /** Each facet throws back light of its own. */
  const shade = (at: number, band: number): [number, number] => [((at * 7 + band * 5) % 11) / 10, ((at * 5 + band * 3) % 7) / 6];
  for (let at = 0; at < count; at += 1) {
    const next = (at + 1) % count;
    into.face([base[at], base[next], girdle[next], girdle[at]], gem, tooth, shade(at, 0));
    into.face([girdle[at], girdle[next], middle[next]], gem, tooth, shade(at, 1));
    into.face([girdle[at], middle[next], middle[at]], gem, tooth, shade(at, 2));
    into.face([middle[at], middle[next], table[at]], gem, tooth, shade(at, 3));
    into.face([middle[next], table[next], table[at]], gem, tooth, shade(at, 4));
  }
  into.face(table, gem, tooth, [0.95, 0.5]);
  if (rim === null) return;
  // The rim slopes, so that it catches the light seen from in front.
  const walls = [[0.42, -0.4], [0.24, 0.1], [0.12, 0.2], [0, 0.15]].map(([by, high]) => (
    into.points(widened(outline, by).map(([x, y]) => onSeat(seat, x * radius, y * radius, high * radius)), rim, tooth)
  ));
  for (let wall = 1; wall < walls.length; wall += 1) {
    for (let at = 0; at < count; at += 1) {
      const next = (at + 1) % count;
      const [a, b, c, d] = [walls[wall - 1] + at, walls[wall - 1] + next, walls[wall] + next, walls[wall] + at];
      into.triangles.push(a, b, c, a, c, d);
    }
  }
};

/** A box with its front drawn in, sitting on a tooth. */
const setBox = (into: Fittings, seat: Seat, wide: number, tall: number, from: number, to: number, swatch: number, tooth: number): void => {
  const level = (size: number, high: number): Vector[] => ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).map(([x, y]) => onSeat(seat, x * wide * size, y * tall * size, high));
  const [base, edge, front] = [level(1, from), level(1, from + (to - from) * 0.72), level(0.86, to)];
  for (const [low, high] of [[base, edge], [edge, front]] as const) {
    for (let at = 0; at < 4; at += 1) into.face([low[at], low[(at + 1) % 4], high[(at + 1) % 4], high[at]], swatch, tooth);
  }
  into.face(front, swatch, tooth);
};

/** The least a tooth's front may slope away before a stone there would be edge on. */
const FACES_OUT = 0.25;

/** The seat on the front of a tooth as shaped, at a place across it (-1 to 1) and up the part of it that shows (0 to 1). */
const seatOn = ({ teeth, faces }: Mouthful, places: Float32Array, tooth: number, across: number, up: number): Seat | null => {
  const { vertices, along, out, bite } = teeth[tooth];
  const { left } = TEETH[tooth];
  // Its box as it stands now.
  let [low, high, lowest, highest] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const vertex of vertices) {
    const at = readAt(places, vertex * 3);
    low = Math.min(low, dot(at, along));
    high = Math.max(high, dot(at, along));
    lowest = Math.min(lowest, dot(at, bite));
    highest = Math.max(highest, dot(at, bite));
  }
  const line = lowest + (highest - lowest) * teeth[tooth].gumLine;
  const x = (low + high) / 2 + ((high - low) / 2) * across * (left ? 1 : -1);
  const y = line + (highest - line) * up;
  const far = 4;
  const from = plus(plus([along[0] * x, along[1] * x, along[2] * x], bite, y), out, far);
  const met = meets(from, [-out[0], -out[1], -out[2]], faces[tooth], places);
  if (!met) return null;
  const facing = dot(met.facing, out) < 0 ? [-met.facing[0], -met.facing[1], -met.facing[2]] as Vector : met.facing;
  if (dot(facing, out) < FACES_OUT) return null;
  // Halfway between the way this one triangle faces and the way the tooth does: triangles are coarse.
  const outward = unit(plus(facing, out, 0.6));
  const right = unit(cross([0, 1, 0], outward));
  return { at: plus(from, out, -met.far), right, up: cross(outward, right), out: outward };
};

/** The rows and columns of a studded tooth's stones. */
const STUDS = { across: 4, up: 5 } as const;

const STUD_OUTLINE = ring(8, (turn) => [Math.cos(turn), Math.sin(turn)]);

/** Sets one of the many small stones of a studded tooth, cut more simply than a single one. */
const setStud = (into: Fittings, seat: Seat, radius: number, gem: number, tooth: number, which: number): void => {
  const level = (size: number, high: number): Vector[] => STUD_OUTLINE.map(([x, y]) => onSeat(seat, x * size * radius, y * size * radius, high * radius));
  const [base, girdle, table] = [level(1, -0.3), level(1, 0.1), level(0.46, 0.55)];
  STUD_OUTLINE.forEach((_, at) => {
    const next = (at + 1) % STUD_OUTLINE.length;
    into.face([base[at], base[next], girdle[next], girdle[at]], gem, tooth, [0.1, 0.5]);
    into.face([girdle[at], girdle[next], table[next], table[at]], gem, tooth, [((at * 5 + which * 3) % 8) / 7, ((at * 3 + which) % 7) / 6]);
  });
  into.face(table, gem, tooth, [0.75 + 0.25 * ((which * 5) % 4) / 3, ((which * 3) % 7) / 6]);
};

const fitGem = (into: Fittings, mouthful: Mouthful, places: Float32Array, look: TeethLook, tooth: number): void => {
  const care = look.care[TEETH[tooth].id];
  if (!care?.gem || care.work === 'missing') return;
  const gem = SWATCH.gems + tooth;
  const metal = SWATCH[metalOf(care)];
  const wide = mouthful.teeth[tooth].size[0] * (1 - look.gaps * 0.15);
  if (care.gem.cut === 'studded') {
    const top = care.work === 'broken' ? 0.5 : 0.92;
    for (let row = 0; row < STUDS.up; row += 1) {
      const shifted = row % 2;
      for (let column = 0; column < STUDS.across - shifted; column += 1) {
        const across = ((column + 0.5 + shifted * 0.5) / STUDS.across) * 2 - 1;
        const seat = seatOn(mouthful, places, tooth, across * 0.86, 0.12 + (row / (STUDS.up - 1)) * (top - 0.12));
        if (seat) setStud(into, seat, wide * 0.235, gem, tooth, row * STUDS.across + column);
      }
    }
    return;
  }
  const seat = seatOn(mouthful, places, tooth, 0, care.work === 'broken' ? 0.25 : 0.5);
  if (seat) setStone(into, seat, CUT_OUTLINES[care.gem.cut], wide * 0.46, gem, metal, tooth);
};

/** Braces reach back to this tooth, and each bracket stands this far out. */
const BRACED_TO = 6;
const BRACKET_OUT = 0.0095;
const WIRE = { round: 0.0026, sides: 6, steps: 6 } as const;

const fitBraces = (into: Fittings, mouthful: Mouthful, places: Float32Array, look: TeethLook): void => {
  if (!look.braces) return;
  for (const upper of [true, false]) {
    const held: { seat: Seat; tooth: number }[] = [];
    TEETH.forEach(({ upper: own, number, id }, tooth) => {
      if (own !== upper || number > BRACED_TO || look.care[id]?.work === 'missing') return;
      const seat = seatOn(mouthful, places, tooth, 0, look.care[id]?.work === 'broken' ? 0.25 : 0.46);
      if (!seat) return;
      const wide = mouthful.teeth[tooth].size[0];
      setBox(into, seat, wide * 0.42, wide * 0.5, -0.006, BRACKET_OUT * 0.6, SWATCH.band, tooth);
      setBox(into, seat, wide * 0.29, wide * 0.36, -0.006, BRACKET_OUT, SWATCH.steel, tooth);
      held.push({ seat, tooth });
    });
    // One wire runs through all of them, bending smoothly from each to the next.
    const through = held.map(({ seat }) => plus(seat.at, seat.out, BRACKET_OUT * 0.78));
    const line: { at: Vector; tooth: number }[] = [];
    for (let at = 0; at + 1 < through.length; at += 1) {
      const [a, b, c, d] = [through[Math.max(0, at - 1)], through[at], through[at + 1], through[Math.min(through.length - 1, at + 2)]];
      for (let step = 0; step < WIRE.steps + (at + 2 === through.length ? 1 : 0); step += 1) {
        const t = step / WIRE.steps;
        const point = [0, 1, 2].map((axis) => 0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t ** 3)) as Vector;
        line.push({ at: point, tooth: held[t < 0.5 ? at : at + 1].tooth });
      }
    }
    let before = -1;
    line.forEach(({ at, tooth }, index) => {
      const way = unit(minus(line[Math.min(line.length - 1, index + 1)].at, line[Math.max(0, index - 1)].at));
      const side = unit(cross(way, [0, 1, 0]));
      const over = cross(side, way);
      const first = into.points(Array.from({ length: WIRE.sides }, (_, corner) => {
        const turn = (corner / WIRE.sides) * Math.PI * 2;
        return plus(plus(at, side, Math.cos(turn) * WIRE.round), over, Math.sin(turn) * WIRE.round);
      }), SWATCH.steel, tooth);
      if (before >= 0) {
        for (let corner = 0; corner < WIRE.sides; corner += 1) {
          const next = (corner + 1) % WIRE.sides;
          into.triangles.push(before + corner, before + next, first + next, before + corner, first + next, first + corner);
        }
      }
      before = first;
    });
  }
};

/** A character's own teeth: an add-on, and which tooth each of its vertices is of, or -1. */
export interface Denture { item: KitItem; toothOf: Int8Array }

const makeDenture = (kit: CharacterKit, look: TeethLook): Denture => {
  const mouthful = mouthfulOf(kit);
  const { item, scale, teeth, toothOf, hangsAs, corners, uvs, triangles } = mouthful;
  const places = mouthful.places.slice();
  teeth.forEach((_, tooth) => shapeTooth(mouthful, look, tooth, places));
  const fittings = new Fittings();
  teeth.forEach((_, tooth) => fitGem(fittings, mouthful, places, look, tooth));
  fitBraces(fittings, mouthful, places, look);

  const gone = TEETH.map(({ id }) => look.care[id]?.work === 'missing');
  const stays = (vertex: number) => toothOf[vertex] < 0 || !gone[toothOf[vertex]];
  const kept = Array.from({ length: mouthful.vertexCount }, (_, vertex) => vertex).filter(stays);
  const numberOf = new Int32Array(mouthful.vertexCount).fill(-1);
  kept.forEach((vertex, at) => { numberOf[vertex] = at; });
  const keptCorners = Array.from(corners, (_, corner) => corner).filter((corner) => numberOf[corners[corner]] >= 0);
  const cornerOf = new Int32Array(corners.length).fill(-1);
  keptCorners.forEach((corner, at) => { cornerOf[corner] = at; });

  const added = fittings.heldBy.length;
  const vertexCount = kept.length + added;
  const anchorVertices = new Uint16Array(vertexCount * 3);
  const anchorWeights = new Float32Array(vertexCount * 3);
  const anchorOffsets = new Float32Array(vertexCount * 3);
  const itsTooth = new Int8Array(vertexCount);
  const base = kit.basePositions;
  /** Hangs a vertex from what one of the kit's hangs from, at a place. */
  const hang = (vertex: number, tooth: number, as: number, place: Vector) => {
    itsTooth[vertex] = tooth;
    for (let axis = 0; axis < 3; axis += 1) {
      anchorVertices[vertex * 3 + axis] = item.anchorVertices[as * 3 + axis];
      anchorWeights[vertex * 3 + axis] = item.anchorWeights[as * 3 + axis];
      let from = 0;
      for (let anchor = 0; anchor < 3; anchor += 1) from += item.anchorWeights[as * 3 + anchor] * base[item.anchorVertices[as * 3 + anchor] * 3 + axis];
      anchorOffsets[vertex * 3 + axis] = (place[axis] - from) / scale[axis];
    }
  };
  kept.forEach((vertex, at) => hang(at, toothOf[vertex], hangsAs[vertex], readAt(places, vertex * 3)));
  for (let at = 0; at < added; at += 1) hang(kept.length + at, fittings.heldBy[at], hangsAs[teeth[fittings.heldBy[at]].vertices[0]], [fittings.places[at * 3], fittings.places[at * 3 + 1], fittings.places[at * 3 + 2]]);

  const cornerCount = keptCorners.length + added;
  const madeUvs = new Float32Array(cornerCount * 2);
  keptCorners.forEach((corner, at) => madeUvs.set(uvs.subarray(corner * 2, corner * 2 + 2), at * 2));
  madeUvs.set(fittings.uvs, keptCorners.length * 2);
  const drawn: number[] = [];
  for (let at = 0; at < triangles.length; at += 3) {
    const face = [cornerOf[triangles[at]], cornerOf[triangles[at + 1]], cornerOf[triangles[at + 2]]];
    if (face.every((corner) => corner >= 0)) drawn.push(...face);
  }
  for (const corner of fittings.triangles) drawn.push(keptCorners.length + corner);
  return {
    item: {
      ...item,
      // Its pictures are painted (skinPainter.ts).
      material: { ...item.material, texture: undefined },
      vertexCount,
      anchorVertices,
      anchorWeights,
      anchorOffsets,
      surface: {
        corners: Uint16Array.from({ length: cornerCount }, (_, at) => (at < keptCorners.length ? numberOf[corners[keptCorners[at]]] : kept.length + at - keptCorners.length)),
        uvs: madeUvs,
        leans: makeLeans(mouthful, numberOf),
        triangles: cornerCount > 65535 ? Uint32Array.from(drawn) : Uint16Array.from(drawn),
      },
    },
    toothOf: itsTooth,
  };
};

/**
 * How far the undersides of the upper teeth lean, for the light, towards the tooth's own side. Light comes into enamel
 * from the side and out again below, so an underside is never as dark as other things that face down.
 */
const UNDERSIDE_LEANS = 0.72;

const makeLeans = ({ teeth }: Mouthful, numberOf: Int32Array): [number, number, number][] => teeth.flatMap(({ vertices, round, sides }, tooth) => {
  if (!TEETH[tooth].upper) return [];
  return vertices.slice((sides - 1) * round).map((vertex, at): [number, number, number] => {
    const beside = vertices[Math.floor(sides / 2) * round + (at % round)];
    return [numberOf[vertex], numberOf[beside], at < round ? UNDERSIDE_LEANS / 2 : UNDERSIDE_LEANS];
  }).filter(([vertex]) => vertex >= 0);
});

/** What of the look moves or makes anything: the rest is only painted. */
const shapeKey = ({ seed, crooked, gaps, frontGap, worn, canines, braces, care }: TeethLook): string => JSON.stringify([
  seed, crooked, gaps, frontGap, worn, canines, Boolean(braces),
  TEETH.map(({ id }) => (care[id] ? `${care[id].work ?? ''}/${GEM_CUTS.findIndex((cut) => cut.id === care[id].gem?.cut)}` : '')),
]);

const dentures = new WeakMap<CharacterKit, Map<string, Denture>>();
/** So many of the last ones made are kept: the stage and the model writer ask for the same, and undoing goes back. */
const KEPT = 8;

/** The teeth of a character, made once for each way they can be. */
export const dentureOf = (kit: CharacterKit, look: TeethLook): Denture => {
  let known = dentures.get(kit);
  if (!known) {
    known = new Map();
    dentures.set(kit, known);
  }
  const key = shapeKey(look);
  let denture = known.get(key);
  if (!denture) {
    denture = makeDenture(kit, look);
    if (known.size >= KEPT) known.delete(known.keys().next().value!);
    known.set(key, denture);
  }
  return denture;
};

/** The add-ons a character wears, with teeth of its own. */
export const wornItems = (kit: CharacterKit, recipe: CharacterRecipe): KitItem[] => wornItemIds(recipe)
  .map((id) => kit.item(id))
  .filter((item): item is KitItem => Boolean(item))
  .map((item) => (item.kind === 'teeth' ? dentureOf(kit, recipe.teeth).item : item));

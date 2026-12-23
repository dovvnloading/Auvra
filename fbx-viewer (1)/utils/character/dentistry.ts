import { fitItem } from './fit';
import { GUM_COLUMNS, GUM_ROWS, GUM_ROW_DEPTHS, GUM_VERTICES, TOOTH_COLUMNS, gumTriangles, shapeGums, type StandingTooth } from './gums';
import type { CharacterKit, KitItem } from './kit';
import { isUpperJaw } from './mouth';
import { CUT_OUTLINES, Fittings, onSeat, setBox, setStone, setStud, type Seat } from './stones';
import { GEM_CUTS, PLAIN_TEETH, TEETH, TOOTH_STANDS, breakOf, toothChance, wornTo, type TeethLook, type ToothCare, type ToothStand, type ToothWork } from './teeth';
import { SLICE_HEIGHTS, shapeOfTooth, type Slice } from './toothShapes';
import { cross, dot, meets, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Dentistry: makes of the kit's teeth those a character has. Teeth are moved, turned, worn, broken and taken out, gums
 * are made round them as they stand (gums.ts), and stones and braces are made to sit on them. What comes of it is one
 * add-on like any other, all of it wearing the teeth's own pictures (painted by skinPainter.ts), so it is drawn at once
 * and moves with the jaw by itself.
 *
 * Lengths are the kit's decimetres.
 */

/** The strip at the foot of the teeth's pictures that plain colours are kept in: what stones, bands and metal are made of. */
export const SWATCHES = { columns: 32, rows: 2, top: 0.9375 } as const;
/** The first swatches: metals, then the bands. Each tooth's stone has the one its number is past them. */
export const SWATCH = { gold: 0, silver: 1, rose: 2, steel: 3, band: 4, black: 5, gems: 8 } as const;
type Metal = 'gold' | 'silver' | 'rose' | 'steel' | 'black';

/** A place in a swatch, from 0 to 1 across and down it, in the teeth's pictures. */
const swatchPlace = (swatch: number, across: number, down: number): [number, number] => [
  ((swatch % SWATCHES.columns) + across) / SWATCHES.columns,
  SWATCHES.top + ((Math.floor(swatch / SWATCHES.columns) + down) / SWATCHES.rows) * (1 - SWATCHES.top),
];

/** A tooth in the row, as grown. */
interface GrownTooth {
  vertices: readonly number[];
  /** How many of them go round it, in how many rings up its side, and the way each of a ring is (see ToothShape). */
  round: number;
  sides: number;
  ways: readonly number[];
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

/** A whole set of teeth in their gums, in shapes of our own (toothShapes.ts, gums.ts), and what the kit has of the mouth's roof and floor. */
interface Mouthful {
  item: KitItem;
  /** What a length along each axis is scaled by when it is fitted to the kit's own body. */
  scale: Vector;
  teeth: readonly GrownTooth[];
  vertexCount: number;
  places: Float32Array;
  /** The first vertex of the gums, and by vertex of theirs the place on the kit's jaw they run into, three numbers each. */
  gumsFrom: number;
  jaw: Float32Array;
  /** By corner: how deep below the edge of the gum it is, as GUM_CODES has it; 0 on teeth. */
  depths: Uint8Array;
  /** By vertex: its tooth, by place in TEETH, or -1 for the gums; where on its tooth it is, or on the gums its place in millimetres; and the three body vertices it hangs from and its share of each. */
  toothOf: Int8Array;
  on: Float32Array;
  hangsFrom: Uint16Array;
  hangsBy: Float32Array;
  corners: Uint16Array;
  uvs: Float32Array;
  triangles: Uint16Array;
  /** Each tooth's triangles, by vertex. */
  faces: readonly (readonly Vector[])[];
}

/** Where in the pictures the gums of each jaw go: across runs the row of teeth, and down it the way from the cheek over the ridge to the tongue. */
const GUM_PATCHES = [{ left: 0, top: 0.5, wide: 0.5, high: 0.115 }, { left: 0, top: 0.615, wide: 0.5, high: 0.115 }] as const;
/** Where the kit's own roof and floor of the mouth go: how the kit's places are scaled and moved. */
const PALATE_PATCH = { size: 0.235, left: 0, top: 0.6975 } as const;

/** The row at the edge of the other side of the gum, for the cheek's side and the tongue's. */
const OTHER_RIM: Readonly<Record<0 | 2, number>> = {
  0: GUM_ROW_DEPTHS.findIndex(({ side, depth }) => side === 2 && depth === 0),
  2: GUM_ROW_DEPTHS.findIndex(({ side, depth }) => side === 0 && depth === 0),
};

/** How the painter is told how deep below its edge a gum is: from the first number at the edge to the last this deep and more. */
export const GUM_CODES = { edge: 128, deep: 255, depth: 0.128 } as const;
/** The roof of the mouth is firm gum all over, as it is this far below the edge. */
const FIRM = 0.034;
/** Evenly by the root of the depth, so that what is by the edge is told finely. */
const gumCode = (depth: number): number => Math.round(GUM_CODES.edge + (GUM_CODES.deep - GUM_CODES.edge) * Math.sqrt(Math.min(1, depth / GUM_CODES.depth)));

/** Front teeth of the upper row show at least this many times as much as they are wide, from the middle of the mouth back. */
const LEAST_SHOWN = [1.24, 1.16, 1.24] as const;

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

/** The gum this near the teeth goes by them alone. */
const NEAR_TEETH = 0.012;
/** The kit's jaw is taken up from this deep below the gum's edge. */
const JAW_FROM = 0.02;
/** The way each cut through the jaw goes is evened out with this many beside it each way. */
const CUTS_EVENED = 14;
/** Past where ours ends, the kit's jaw is followed this much further. */
const JAW_PAST = 0.16;

/**
 * The kit's jaw cut through where it is seen from beside a tooth: places from near `from` outwards along `way` and away
 * from the teeth, joined one to the next.
 */
const profileOf = (from: Vector, way: Vector, deeper: Vector, faces: readonly Vector[], places: ArrayLike<number>): Vector[] => {
  const across: Vector = [way[2], 0, -way[0]];
  const at = new Map<string, Vector>();
  const beside = new Map<string, string[]>();
  const beyond = (vertex: number): boolean => ((places[vertex * 3] - from[0]) * across[0] + (places[vertex * 3 + 2] - from[2]) * across[2] || 1e-9) > 0;
  for (const face of faces) {
    // Nearly all of them are wholly to one side of the cut.
    const side = beyond(face[0]);
    if (side === beyond(face[1]) && side === beyond(face[2])) continue;
    const corners = face.map((vertex) => readAt(places, vertex * 3));
    if (Math.abs(corners[0][0] - from[0]) > 0.4 || Math.abs(corners[0][2] - from[2]) > 0.4) continue;
    const far = corners.map((corner) => dot(minus(corner, from), across) || 1e-9);
    const cut: string[] = [];
    for (let edge = 0; edge < 3; edge += 1) {
      const next = (edge + 1) % 3;
      if (far[edge] * far[next] > 0) continue;
      const key = face[edge] < face[next] ? `${face[edge]} ${face[next]}` : `${face[next]} ${face[edge]}`;
      at.set(key, plus(corners[edge], minus(corners[next], corners[edge]), far[edge] / (far[edge] - far[next])));
      cut.push(key);
    }
    if (cut.length !== 2) continue;
    for (const [key, other] of [cut, [cut[1], cut[0]]]) beside.set(key, [...(beside.get(key) ?? []), other]);
  }
  let [start, least] = ['', Infinity];
  for (const [key, place] of at) {
    const off = minus(place, from);
    if (dot(off, way) > -0.03 && dot(off, off) < least) [start, least] = [key, dot(off, off)];
  }
  if (!start || least > 0.06 ** 2) return [];
  const runs = (beside.get(start) ?? []).map((first) => {
    const seen = new Set([start]);
    const run = [at.get(start)!];
    let [key, long]: [string | undefined, number] = [first, 0];
    while (key && !seen.has(key) && long < 0.4) {
      seen.add(key);
      const place = at.get(key)!;
      long += Math.hypot(...minus(place, run[run.length - 1]));
      run.push(place);
      key = (beside.get(key) ?? []).find((other) => !seen.has(other));
    }
    return run;
  });
  // Of the two ways along it, the one that goes down from the teeth and away.
  const goes = (run: readonly Vector[]): number => {
    const place = alongRun(run, 0.03);
    return dot(minus(place, run[0]), deeper) + 0.5 * dot(minus(place, run[0]), way);
  };
  return runs.sort((a, b) => goes(b) - goes(a))[0] ?? [];
};

/** The four of some vertices nearest to a place, nearest first, and how far off each is. */
const nearestFour = (vertices: readonly number[], places: ArrayLike<number>, [x, y, z]: Vector): { vertex: number; far: number }[] => {
  const near: { vertex: number; far: number }[] = [];
  let most = Infinity;
  for (const vertex of vertices) {
    const off = (places[vertex * 3] - x) ** 2 + (places[vertex * 3 + 1] - y) ** 2 + (places[vertex * 3 + 2] - z) ** 2;
    if (off >= most) continue;
    let at = near.length;
    while (at > 0 && near[at - 1].far > off) at -= 1;
    near.splice(at, 0, { vertex, far: off });
    if (near.length > 4) near.pop();
    if (near.length === 4) most = near[3].far;
  }
  return near.map(({ vertex, far }) => ({ vertex, far: Math.sqrt(far) }));
};

/** The place so far along some places joined one to the next; past their end, a little straight on. */
const alongRun = (run: readonly Vector[], far: number): Vector => {
  let left = far;
  for (let at = 1; at < run.length; at += 1) {
    const step = minus(run[at], run[at - 1]);
    const long = Math.hypot(...step);
    if (long >= left && long) return plus(run[at - 1], step, left / long);
    left -= long;
  }
  const last = run[run.length - 1];
  return run.length > 1 ? plus(last, unit(minus(last, run[run.length - 2])), Math.min(left, 0.02)) : last;
};

const jawAt = (jaw: Float32Array, vertex: number): Vector | null => (Number.isNaN(jaw[vertex * 3]) ? null : readAt(jaw, vertex * 3));

/** A tooth as the gum round it has to know it, from the places of its vertices and where on it they are. */
const standingTooth = ({ vertices, round, sides, ways, bite, size, gumLine }: GrownTooth, places: ArrayLike<number>, on: ArrayLike<number>, gone: boolean): StandingTooth => {
  /** The place up one column of its vertices at a height on it. */
  const up = (step: number, height: number): Vector => {
    let ring = 1;
    while (ring < sides - 1 && on[vertices[ring * round + step] * 3 + 1] < height) ring += 1;
    const [below, above] = [vertices[(ring - 1) * round + step], vertices[ring * round + step]];
    const [from, to] = [on[below * 3 + 1], on[above * 3 + 1]];
    const place = readAt(places, below * 3);
    return plus(place, minus(readAt(places, above * 3), place), Math.min(1, Math.max(0, (height - from) / (to - from || 1))));
  };
  const at = (angle: number, height: number): Vector => {
    const wanted = ((angle % 360) + 360) % 360;
    let step = round - 1;
    while (step > 0 && ways[step] > wanted) step -= 1;
    const next = (step + 1) % round;
    const share = (wanted - ways[step]) / ((next ? ways[next] : 360) - ways[step] || 1);
    const [y, a] = [gumLine + height * (1 - gumLine), up(step, gumLine + height * (1 - gumLine))];
    return plus(a, minus(up(next, y), a), share);
  };
  const middle = [0, 90, 180, 270].reduce<Vector>((sum, angle) => plus(sum, at(angle, 0.1), 0.25), [0, 0, 0]);
  return {
    gone, at, shows: (1 - gumLine) * size[1],
    outward: (angle) => {
      const along = minus(at(angle + 9, 0.1), at(angle - 9, 0.1));
      const out = unit(cross([along[0], 0, along[2]], bite));
      return dot(out, minus(at(angle, 0.1), middle)) < 0 ? [-out[0], 0, -out[2]] : [out[0], 0, out[2]];
    },
  };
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
  const found = single.map((vertices) => ({ vertices, middle: middleOf(vertices), jaw: isUpperJaw(kit, item, vertices[0]) }));
  const rows = TEETH.map(({ upper, left, number }) => found
    .filter(({ middle, jaw }) => jaw === upper && (middle[0] > 0) === left)
    .sort((a, b) => b.middle[2] - a.middle[2])[number - 1]);
  if (rows.some((tooth) => !tooth)) throw new Error('The character kit does not have the teeth it should.');

  const pieceOf = new Int8Array(item.vertexCount).fill(-1);
  rows.forEach(({ vertices }, tooth) => { for (const vertex of vertices) pieceOf[vertex] = tooth; });
  const kitFaces = rows.map((): Vector[] => []);
  const gumFaces: Vector[] = [];
  for (const face of all) (pieceOf[face[0]] < 0 ? gumFaces : kitFaces[pieceOf[face[0]]]).push(face);

  const made = { places: [] as number[], on: [] as number[], toothOf: [] as number[], hangsFrom: [] as number[], hangsBy: [] as number[], corners: [] as number[], uvs: [] as number[], depths: [] as number[], triangles: [] as number[] };
  const sharesOf = (vertex: number): Vector => readAt(item.anchorWeights, vertex * 3);
  const hang = (as: number, shares: Vector = sharesOf(as)) => {
    made.hangsFrom.push(...readAt(item.anchorVertices, as * 3));
    made.hangsBy.push(...shares);
  };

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

    if (upper && number <= LEAST_SHOWN.length) gumLine = Math.min(gumLine, 1 - (LEAST_SHOWN[number - 1] * 2 * size[0]) / size[1]);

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
      hang(vertices[0]);
      made.on.push(x, y, z);
      made.places.push(...plus(plus(plus(root, along, x * size[0]), bite, y * size[1]), out, z * size[2]));
    }
    const patch = patchOf(tooth);
    shape.corners.forEach((vertex, corner) => {
      made.corners.push(firstVertex + vertex);
      made.depths.push(0);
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
    return { vertices: own, round: shape.round, sides: shape.sides, ways: shape.ways, middle: root, along, out, bite, size, gumLine };
  });
  // The gums round teeth as they grew, and the kit's jaw where they run into it.
  const grownPlaces = Float32Array.from(made.places);
  const grownOn = Float32Array.from(made.on);
  const standing = teeth.map((tooth) => standingTooth(tooth, grownPlaces, grownOn, false));
  const plain = shapeGums(standing, PLAIN_TEETH, () => null);
  const gumsFrom = made.toothOf.length;
  const jaw = new Float32Array(plain.length).fill(Number.NaN);
  const jawFaces = [true, false].map((upper) => gumFaces.filter(([vertex]) => isUpperJaw(kit, item, vertex) === upper));
  /** Places on the kit's jaw, with how far past where our gums end each is. */
  const reached = [[], []] as { place: Vector; past: number }[][];
  const plainAt = (column: number, row: number): Vector => readAt(plain, (column * GUM_ROWS + row) * 3);
  // Straight in from the cheek's side to the tongue's; evened out along the row, so that no two cuts through the jaw cross.
  const inwards = Array.from({ length: GUM_COLUMNS * 2 }, (_, column) => unit(minus(plainAt(column, OTHER_RIM[0]), plainAt(column, OTHER_RIM[2]))));
  const evenly = inwards.map((_, column) => {
    const first = column < GUM_COLUMNS ? 0 : GUM_COLUMNS;
    const sum = inwards.slice(Math.max(first, column - CUTS_EVENED), Math.min(first + GUM_COLUMNS, column + CUTS_EVENED + 1)).reduce<Vector>((total, way) => plus(total, way), [0, 0, 0]);
    return unit([sum[0], 0, sum[2]]);
  });
  for (let column = 0; column < GUM_COLUMNS * 2; column += 1) {
    const sheet = column < GUM_COLUMNS ? 0 : 1;
    const deeper: Vector = [0, sheet ? -1 : 1, 0];
    for (const side of [0, 2] as const) {
      const depths = GUM_ROW_DEPTHS.flatMap((entry, row) => (entry.side === side ? [{ ...entry, row }] : []));
      const deepest = Math.max(...depths.map(({ depth }) => depth));
      const start = depths.reduce((best, entry) => (Math.abs(entry.depth - JAW_FROM) < Math.abs(best.depth - JAW_FROM) ? entry : best));
      const [x, , z] = evenly[column];
      const run = profileOf(plainAt(column, start.row), side ? [x, 0, z] : [-x, 0, -z], deeper, jawFaces[sheet], places);
      if (run.length < 2) continue;
      for (const { depth, row } of depths) if (depth >= NEAR_TEETH) jaw.set(alongRun(run, Math.max(0, depth - start.depth)), (column * GUM_ROWS + row) * 3);
      for (let far = 0; far < deepest + JAW_PAST; far += 0.012) reached[sheet].push({ place: alongRun(run, far), past: far + start.depth - deepest });
    }
  }
  const laid = shapeGums(standing, PLAIN_TEETH, (vertex) => jawAt(jaw, vertex));
  // Its edge goes with the teeth it hugs, and what is deep with the jaw there.
  const jawVertices = [true, false].map((upper) => gums.filter((vertex) => isUpperJaw(kit, item, vertex) === upper));
  const rowOf = [true, false].map((upper) => rows.filter((_, tooth) => TEETH[tooth].upper === upper).map(({ vertices }) => sharesOf(vertices[0])));
  const sharesHere = (sheet: number, column: number, depth: number, place: Vector): Vector => {
    // The first column rounds off the row; then come those round each tooth, with one between it and the next.
    const at = Math.min(16 * (TOOTH_COLUMNS + 1) - 2, Math.max(0, column - 1));
    const tooth = Math.floor(at / (TOOTH_COLUMNS + 1));
    const own = rowOf[sheet][tooth];
    const edge = at % (TOOTH_COLUMNS + 1) === TOOTH_COLUMNS ? plus(own, minus(rowOf[sheet][tooth + 1], own), 0.5) : own;
    if (depth < NEAR_TEETH) return edge;
    const near = nearestFour(jawVertices[sheet], places, place);
    const pulls = near.map(({ far }) => 1 / (far + 0.004));
    const whole = pulls.reduce((sum, pull) => sum + pull, 0);
    const deep = near.reduce<Vector>((sum, { vertex }, index) => plus(sum, sharesOf(vertex), pulls[index] / whole), [0, 0, 0]);
    return plus(edge, minus(deep, edge), Math.min(1, (depth - NEAR_TEETH) / 0.05));
  };
  // Along the picture runs the row of teeth, as long as it is really; across it, the way over the ridge.
  const lengths = [0, 1].map((sheet) => {
    const along = [0];
    for (let column = 1; column < GUM_COLUMNS; column += 1) {
      const row = 6;
      const [a, b] = [column - 1, column].map((at) => readAt(laid, ((sheet * GUM_COLUMNS + at) * GUM_ROWS + row) * 3));
      along.push(along[column - 1] + Math.hypot(...minus(a, b)));
    }
    return along.map((length) => length / along[along.length - 1]);
  });
  const down = GUM_ROW_DEPTHS.reduce<number[]>((sum, { depth }, row) => {
    const step = row === 0 ? 0 : Math.max(0.007, Math.abs(depth - GUM_ROW_DEPTHS[row - 1].depth));
    return [...sum, (sum[row - 1] ?? 0) + step];
  }, []);
  for (let vertex = 0; vertex < laid.length / 3; vertex += 1) {
    const sheet = vertex < GUM_VERTICES ? 0 : 1;
    const [column, row] = [Math.floor(vertex / GUM_ROWS) % GUM_COLUMNS, vertex % GUM_ROWS];
    const { left, top, wide, high } = GUM_PATCHES[sheet];
    const { depth, side } = GUM_ROW_DEPTHS[row];
    const place = readAt(laid, vertex * 3);
    made.places.push(...place);
    made.on.push(...place.map((value) => value * 100));
    made.toothOf.push(-1);
    hang(jawVertices[sheet][0], sharesHere(sheet, column, depth, place));
    made.corners.push(gumsFrom + vertex);
    made.uvs.push(left + PATCH_EDGE + lengths[sheet][column] * (wide - 2 * PATCH_EDGE), top + PATCH_EDGE + (down[row] / down[down.length - 1]) * (high - 2 * PATCH_EDGE));
    made.depths.push(gumCode(sheet === 0 && side === 2 ? Math.min(depth, FIRM) : depth));
  }
  const firstOfGums = made.corners.length - laid.length / 3;
  for (const vertex of gumTriangles()) made.triangles.push(firstOfGums + vertex);

  // Of the kit's own gums, what lies past ours.
  const past = new Map<number, boolean>();
  const reachedAt = reached.map((all) => Float64Array.from(all.flatMap(({ place, past: far }) => [...place, far])));
  const isPast = (vertex: number): boolean => {
    let known = past.get(vertex);
    if (known === undefined) {
      const [x, y, z] = readAt(places, vertex * 3);
      let [nearest, by] = [Infinity, 0];
      const all = reachedAt[isUpperJaw(kit, item, vertex) ? 0 : 1];
      for (let at = 0; at < all.length; at += 4) {
        const off = (all[at] - x) ** 2 + (all[at + 1] - y) ** 2 + (all[at + 2] - z) ** 2;
        if (off < nearest) [nearest, by] = [off, all[at + 3]];
      }
      known = by > -0.008;
      past.set(vertex, known);
    }
    return known;
  };
  const kitVertex = new Map<number, number>();
  const kitCorner = new Map<number, number>();
  for (let at = 0; at < triangles.length; at += 3) {
    const face = [triangles[at], triangles[at + 1], triangles[at + 2]];
    if (pieceOf[corners[face[0]]] >= 0 || !face.some((corner) => isPast(corners[corner]))) continue;
    for (const corner of face) {
      const vertex = corners[corner];
      if (!kitVertex.has(vertex)) {
        kitVertex.set(vertex, made.toothOf.length);
        const place = readAt(places, vertex * 3);
        made.places.push(...place);
        made.on.push(...place.map((value) => value * 100));
        made.toothOf.push(-1);
        hang(vertex);
      }
      if (!kitCorner.has(corner)) {
        kitCorner.set(corner, made.corners.length);
        made.corners.push(kitVertex.get(vertex)!);
        made.uvs.push(PALATE_PATCH.left + item.surface.uvs[corner * 2] * PALATE_PATCH.size, PALATE_PATCH.top + item.surface.uvs[corner * 2 + 1] * PALATE_PATCH.size);
        made.depths.push(isUpperJaw(kit, item, vertex) ? gumCode(FIRM) : GUM_CODES.deep);
      }
      made.triangles.push(kitCorner.get(corner)!);
    }
  }
  const scale = [0, 1, 2].map((axis) => {
    const { from, to, length } = item.scales[axis] ?? { from: 0, to: 0, length: 0 };
    return length > 0 ? Math.abs(kit.basePositions[from * 3 + axis] - kit.basePositions[to * 3 + axis]) / length : 1;
  }) as Vector;
  return {
    item, scale, teeth, faces, gumsFrom, jaw, depths: Uint8Array.from(made.depths), vertexCount: made.toothOf.length, places: Float32Array.from(made.places), toothOf: Int8Array.from(made.toothOf), on: Float32Array.from(made.on),
    hangsFrom: Uint16Array.from(made.hangsFrom), hangsBy: Float32Array.from(made.hangsBy), corners: Uint16Array.from(made.corners), uvs: Float32Array.from(made.uvs), triangles: Uint16Array.from(made.triangles),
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
  /** The number of its tooth in TEETH, or on the gums how deep below their edge it is, as GUM_CODES has it. */
  tooth: Uint8Array;
  /** How far up each tooth the gum ends. */
  gumLines: readonly number[];
}

export const teethToPaint = (kit: CharacterKit): TeethToPaint => {
  const { on, toothOf, teeth, corners, uvs, triangles, depths } = mouthfulOf(kit);
  const places = new Float32Array(corners.length * 3);
  corners.forEach((vertex, corner) => places.set(on.subarray(vertex * 3, vertex * 3 + 3), corner * 3));
  return { uvs, triangles, on: places, tooth: Uint8Array.from(corners, (vertex, corner) => (toothOf[vertex] < 0 ? depths[corner] : toothOf[vertex])), gumLines: teeth.map(({ gumLine }) => gumLine) };
};

/** By how many degrees at most teeth turn about themselves and lean to a side, and how far they stand out of the row and up, from the middle of the mouth back. */
const TURNS = [30, 46, 34, 28, 23, 12, 9, 18] as const;
const LEANS = [9, 14, 14, 10, 8, 5, 5, 11] as const;
const STANDS_OUT = [0.011, 0.02, 0.02, 0.014, 0.012, 0.007, 0.006, 0.01] as const;
const STANDS_UP = [0.013, 0.019, 0.024, 0.012, 0.01, 0.006, 0.006, 0.012] as const;
/** How far a gap between the front teeth moves each tooth of its side along the row. */
const FRONT_GAP = [0.0135, 0.011, 0.007, 0.003, 0, 0, 0, 0] as const;

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

/** What one tooth's own settings do at their most: degrees it turns and leans, how far it stands out, and what share of its length and width it gains. */
const BY_HAND = { turn: 38, tilt: 20, forward: 0.024, longer: 0.24, wider: 0.24 } as const;

/** With the upper row in front at its most, how far its teeth stand out and the lower ones in; then with the lower row in front. By tooth from the middle back, a share of it. */
const OVERBITE = { upper: 0.026, lower: -0.012 } as const;
const UNDERBITE = { upper: -0.022, lower: 0.042 } as const;
const BITE_SHARES = [1, 1, 0.85, 0.5, 0.25, 0.08, 0, 0] as const;

/** What larger and smaller teeth gain and lose of their width and their length: there is less room to grow than to shrink. */
const SIZES = { larger: [0.06, 0.13], smaller: [0.15, 0.15] } as const;

/** What each kind of work makes of a tooth's width and depth. */
const CAP_SWELL = 1.045;
const ROTTEN_SHRINK = 0.93;

const metalOf = (care: ToothCare | undefined): Metal => (care?.work === 'gold' || care?.work === 'frame' || care?.work === 'goldFilled' ? 'gold' : care?.work === 'rose' || care?.work === 'black' ? care.work : 'silver');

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

const CAPS: ReadonlySet<ToothWork | null> = new Set(['gold', 'silver', 'rose', 'black', 'frame'] as const);

/** How far each tooth from the middle back comes to a point when all are pointed. */
const SHARPENED = [1, 1, 1, 0.85, 0.7, 0.4, 0.3, 0.2] as const;

/** Moves one tooth's vertices to where the look has them; `on` is where on the tooth they are, and is told what broke off. */
const shapeTooth = ({ teeth }: Mouthful, look: TeethLook, tooth: number, places: Float32Array, on: Float32Array): void => {
  const { vertices, round, middle, along, out, bite, size, gumLine } = teeth[tooth];
  const { number, upper, left } = TEETH[tooth];
  const care = look.care[TEETH[tooth].id];
  const own = Object.fromEntries(TOOTH_STANDS.map((way) => [way, (care?.stand?.[way] ?? 0) * BY_HAND[way]])) as Record<ToothStand, number>;
  // A tooth and its twin on the other side turn and lean towards one another.
  const mirrored = left === upper ? 1 : -1;
  const chance = (what: number) => toothChance(look, tooth, what);
  /** From -1 to 1, seldomer near either. */
  const stray = (what: number) => 1.4 * chance(what) + 0.6 * chance(what + 50) - 1;
  const { crooked } = look;
  const turn = ((stray(1) * TURNS[number - 1] * crooked + mirrored * own.turn) * Math.PI) / 180;
  const lean = ((stray(2) * LEANS[number - 1] * crooked + mirrored * own.tilt) * Math.PI) / 180;
  // Canines come in last and find no room: they stand out and up, never in.
  const bitten = (look.bite > 0 ? OVERBITE : UNDERBITE)[upper ? 'upper' : 'lower'] * Math.abs(look.bite) * BITE_SHARES[number - 1];
  const forward = (number === 3 ? Math.abs(stray(3)) : stray(3)) * STANDS_OUT[number - 1] * crooked + bitten + own.forward;
  const up = (number === 3 ? -Math.abs(stray(4)) : stray(4)) * STANDS_UP[number - 1] * crooked;
  const [growsWide, growsLong] = look.size > 0 ? SIZES.larger : SIZES.smaller;
  const narrow = (1 - look.gaps * (0.06 + 0.14 * chance(5)) - (care?.work === 'rotten' ? 1 - ROTTEN_SHRINK : 0)) * (1 + growsWide * look.size) * (1 + own.wider);
  const long = (1 + growsLong * look.size) * (1 + own.longer);
  const swell = care && (CAPS.has(care.work) || care.gem?.cut === 'studded') ? CAP_SWELL : 1;
  /** Only teeth that end in an edge have corners to round off. */
  const corners = number <= 3 ? look.corners : 0;
  const flat = wornTo(look, tooth);
  const broken = breakOf(look, tooth);
  const point = number === 3 ? look.canines : 0;
  const fang = number === 3 ? look.fangs * (upper ? 1 : 0.3) : 0;
  const sharp = look.sharp * SHARPENED[number - 1];
  const grown = vertices.map((vertex) => readAt(on, vertex * 3));
  if (broken) {
    breakOff(grown, round, broken, tooth);
    vertices.forEach((vertex, at) => on.set(grown[at], vertex * 3));
  }
  vertices.forEach((vertex, at) => {
    let [x, y, z] = grown[at];
    const free = Math.max(0, (y - gumLine) / (1 - gumLine));
    if (corners) {
      y -= (corners > 0 ? 0.17 : 0.1) * corners * Math.abs(x) ** 3 * free ** 3;
      x *= 1 - (corners > 0 ? 0.09 : 0.03) * corners * free * free;
    }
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
    if (sharp) {
      const taper = 1 - 0.88 * sharp * free ** 1.25;
      x *= taper;
      z *= mix(1, taper, 0.7);
      y += 0.16 * sharp * (1 - Math.min(1, Math.abs(x) * 1.4)) * free ** 3;
    }
    if (fang) {
      // Drawn out to a point that bends back.
      const taper = 1 - 0.6 * fang * free ** 1.6;
      x *= taper;
      z = z * taper - 0.3 * fang * free ** 3;
      y += 0.95 * fang * free ** 1.6;
    }
    let from: Vector = plus(plus([along[0] * x * size[0] * narrow * swell, 0, along[2] * x * size[0] * narrow * swell], out, z * size[2] * swell), bite, 0);
    // It leans and turns about where it comes out of the gum.
    from = turned(turned(plus(from, bite, (y - gumLine) * size[1] * (y > gumLine ? long : 1)), out, lean), bite, turn);
    const place = plus(plus(plus(middle, bite, gumLine * size[1] + up), out, forward), along, upper ? look.frontGap * FRONT_GAP[number - 1] : 0);
    places.set(plus(place, from), vertex * 3);
  });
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
const BRACKET_OUT = 0.0105;
const WIRE = { round: 0.0026, sides: 6, steps: 6 } as const;

/** Goes round a ring of points in the middle of a tube, closing it, with `sides` corners to the tube. */
const setRing = (into: Fittings, seat: Seat, wide: number, tall: number, high: number, thick: number, swatch: number, tooth: number): void => {
  const [steps, sides] = [16, 6];
  const rings = Array.from({ length: steps }, (_, step) => {
    const turn = (step / steps) * Math.PI * 2;
    // Squarer than an oval: it is stretched round four wings.
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [x, y] = [Math.sign(c) * Math.abs(c) ** 0.62, Math.sign(s) * Math.abs(s) ** 0.62];
    return into.points(Array.from({ length: sides }, (_unused, side) => {
      const round = (side / sides) * Math.PI * 2;
      const out = Math.cos(round) * thick;
      return onSeat(seat, x * wide + c * out, y * tall + s * out, high + Math.sin(round) * thick);
    }), swatch, tooth);
  });
  rings.forEach((from, step) => {
    const to = rings[(step + 1) % steps];
    for (let side = 0; side < sides; side += 1) {
      const next = (side + 1) % sides;
      into.triangles.push(from + side, to + side, to + next, from + side, to + next, from + next);
    }
  });
};

/** A bracket: a pad stuck to the tooth, four wings on it with a slot between them for the wire, and the band that ties the wire in. */
const setBracket = (into: Fittings, seat: Seat, wide: number, tooth: number): void => {
  const reach = Math.min(wide, 0.034);
  setBox(into, seat, reach * 0.56, reach * 0.62, -0.006, BRACKET_OUT * 0.3, SWATCH.steel, tooth);
  setBox(into, seat, reach * 0.4, reach * 0.42, 0, BRACKET_OUT * 0.55, SWATCH.steel, tooth);
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      const wing: Seat = { ...seat, at: onSeat(seat, x * reach * 0.27, y * reach * 0.36, 0) };
      setBox(into, wing, reach * 0.2, reach * 0.2, BRACKET_OUT * 0.5, BRACKET_OUT * 1.12, SWATCH.steel, tooth);
    }
  }
  setRing(into, seat, reach * 0.5, reach * 0.58, BRACKET_OUT * 0.72, reach * 0.085, SWATCH.band, tooth);
};

const fitBraces = (into: Fittings, mouthful: Mouthful, places: Float32Array, look: TeethLook): void => {
  if (!look.braces) return;
  for (const upper of [true, false]) {
    const held: { seat: Seat; tooth: number }[] = [];
    TEETH.forEach(({ upper: own, number, id }, tooth) => {
      if (own !== upper || number > BRACED_TO || look.care[id]?.work === 'missing') return;
      const seat = seatOn(mouthful, places, tooth, 0, look.care[id]?.work === 'broken' ? 0.25 : 0.46);
      if (!seat) return;
      setBracket(into, seat, mouthful.teeth[tooth].size[0], tooth);
      held.push({ seat, tooth });
    });
    // One wire runs through all of them, bending smoothly from each to the next.
    const through = held.map(({ seat }) => plus(seat.at, seat.out, BRACKET_OUT * 0.8));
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
  const { item, scale, teeth, toothOf, hangsFrom, hangsBy, corners, uvs, triangles, gumsFrom, jaw } = mouthful;
  const [places, on] = [mouthful.places.slice(), mouthful.on.slice()];
  teeth.forEach((_, tooth) => shapeTooth(mouthful, look, tooth, places, on));
  const standing = teeth.map((grown, tooth) => standingTooth(grown, places, on, look.care[TEETH[tooth].id]?.work === 'missing'));
  places.set(shapeGums(standing, look, (vertex) => jawAt(jaw, vertex)), gumsFrom * 3);
  const fittings = new Fittings(swatchPlace);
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
  /** Hangs a vertex from what one of the mouth's hangs from, at a place. */
  const hang = (vertex: number, tooth: number, as: number, place: Vector) => {
    itsTooth[vertex] = tooth;
    for (let axis = 0; axis < 3; axis += 1) {
      anchorVertices[vertex * 3 + axis] = hangsFrom[as * 3 + axis];
      anchorWeights[vertex * 3 + axis] = hangsBy[as * 3 + axis];
      let from = 0;
      for (let anchor = 0; anchor < 3; anchor += 1) from += hangsBy[as * 3 + anchor] * base[hangsFrom[as * 3 + anchor] * 3 + axis];
      anchorOffsets[vertex * 3 + axis] = (place[axis] - from) / scale[axis];
    }
  };
  kept.forEach((vertex, at) => hang(at, toothOf[vertex], vertex, readAt(places, vertex * 3)));
  for (let at = 0; at < added; at += 1) hang(kept.length + at, fittings.heldBy[at], teeth[fittings.heldBy[at]].vertices[0], [fittings.places[at * 3], fittings.places[at * 3 + 1], fittings.places[at * 3 + 2]]);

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
    // All of it towards the front: leaning the back of an edge the other way would leave a dark line along the middle.
    const step = at % round;
    const behind = step > round / 4 && step < (round * 3) / 4;
    const beside = vertices[Math.floor(sides / 2) * round + (behind ? (Math.round(round * 1.5) - step) % round : step)];
    return [numberOf[vertex], numberOf[beside], at < round ? (behind ? 0 : UNDERSIDE_LEANS / 2) : UNDERSIDE_LEANS];
  }).filter(([vertex]) => vertex >= 0);
});

/** What of the look moves or makes anything: the rest is only painted. */
const shapeKey = ({ colour: _colour, gums: _gums, stains: _stains, braces, care, ...shaping }: TeethLook): string => JSON.stringify([
  Object.entries(shaping).sort(([a], [b]) => (a < b ? -1 : 1)), Boolean(braces),
  TEETH.map(({ id }) => (care[id] ? [care[id].work, GEM_CUTS.findIndex((cut) => cut.id === care[id].gem?.cut), TOOTH_STANDS.map((way) => care[id].stand?.[way] ?? 0)] : 0)),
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

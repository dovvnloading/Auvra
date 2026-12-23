import { ClothMesh } from './clothMesh';
import type { CutCloth } from './cutting';
import { SurfaceFinder } from './finder';
import { chainOf } from './skirts';

/** Cloth sewn on along the neckline: collars, lapels and hoods. Lengths are decimetres. */

export type StripId = 'shirt collar' | 'jacket collar' | 'lapels' | 'shawl' | 'hood' | 'roll neck' | 'stand';

/** A strip seen from the side, from the seam to its free edge: how far out from the neck each place is, and how far above the seam; below it, along the cloth. */
type Profile = readonly (readonly [out: number, up: number])[];

interface Shape {
  /** At the middle of the back and at the front, and where one begins to turn into the other, 0 the back to 1 the front. */
  back: Profile;
  front: Profile;
  turns: readonly [number, number];
  /** How wide what is folded down is, by how far round it is. */
  wide?: (turn: number) => number;
  /** Where one strip ends and the next begins, as a lapel does under a collar. */
  parted?: number;
  /** It hangs by its own weight, straight up and out, and not along the cloth. */
  level?: boolean;
  /** It goes all the way round, joined behind. */
  joined?: boolean;
  /** How far its front corners stand apart, and how far it lies off the cloth under it. */
  apart: number;
  off: number;
}

const smooth = (value: number, from: number, to: number): number => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

const LAPELS_FROM = 0.36;
/** Where a neckline comes down to this height in front, one strip ends and the next begins. */
const PARTED_AT = 5.45;
const SHAPES: Readonly<Record<StripId, Shape>> = {
  'shirt collar': {
    back: [[0, 0], [-0.02, 0.13], [-0.01, 0.27], [0.015, 0.33], [0.05, 0.33], [0.085, 0.25], [0.11, 0.1], [0.12, -0.04], [0.12, -0.14]],
    front: [[0, 0], [0, 0.09], [0.015, 0.17], [0.04, 0.2], [0.07, 0.18], [0.09, 0.06], [0.09, -0.16], [0.08, -0.38], [0.07, -0.58]],
    turns: [0.25, 0.95], apart: 0.22, off: 0.035,
  },
  'jacket collar': {
    back: [[0, 0], [-0.02, 0.16], [0, 0.34], [0.04, 0.42], [0.1, 0.41], [0.15, 0.28], [0.18, 0.08], [0.19, -0.12], [0.19, -0.3]],
    front: [[0, 0], [0.01, 0.1], [0.03, 0.2], [0.07, 0.24], [0.12, 0.2], [0.14, 0.04], [0.14, -0.24], [0.13, -0.5], [0.12, -0.74]],
    turns: [0.25, 0.9], apart: 0.2, off: 0.05,
  },
  lapels: {
    back: [[0, 0], [-0.02, 0.14], [0, 0.3], [0.04, 0.37], [0.09, 0.36], [0.13, 0.22], [0.15, 0.02], [0.16, -0.16], [0.16, -0.34]],
    front: [[0, 0], [0.015, 0.03], [0.04, 0.045], [0.065, 0.03], [0.075, -0.03], [0.075, -0.18], [0.07, -0.42], [0.065, -0.66], [0.06, -0.9]],
    turns: [0.12, LAPELS_FROM],
    // The lapel comes to a point below the notch and narrows to nothing where the front closes.
    wide: (turn) => (turn < LAPELS_FROM ? 1 - 0.3 * smooth(turn, LAPELS_FROM - 0.14, LAPELS_FROM - 0.02) - 0.22 * smooth(turn, LAPELS_FROM - 0.02, LAPELS_FROM)
      : (0.48 + 0.62 * smooth(turn, LAPELS_FROM, LAPELS_FROM + 0.03)) * (1 - 0.96 * smooth(turn, LAPELS_FROM + 0.06, 1) ** 0.8)),
    parted: LAPELS_FROM, apart: 0, off: 0.045,
  },
  shawl: {
    back: [[0, 0], [-0.01, 0.16], [0.01, 0.32], [0.06, 0.39], [0.12, 0.37], [0.16, 0.22], [0.18, 0.02], [0.19, -0.2], [0.19, -0.4]],
    front: [[0, 0], [0.02, 0.04], [0.05, 0.06], [0.08, 0.04], [0.09, -0.03], [0.09, -0.16], [0.085, -0.34], [0.08, -0.52], [0.07, -0.7]],
    turns: [0.1, 0.45], wide: (turn) => 1 - 0.85 * smooth(turn, 0.55, 1), apart: 0, off: 0.05,
  },
  hood: {
    back: [[0, 0], [0.02, 0.22], [0.1, 0.42], [0.3, 0.54], [0.56, 0.5], [0.76, 0.28], [0.84, -0.08], [0.82, -0.5], [0.72, -0.86], [0.54, -1.06], [0.34, -1.02], [0.22, -0.76], [0.17, -0.4]],
    front: [[0, 0], [0, 0.1], [0.02, 0.21], [0.05, 0.3], [0.1, 0.35], [0.16, 0.34], [0.21, 0.26], [0.24, 0.15], [0.245, 0.04], [0.23, -0.05], [0.2, -0.11], [0.16, -0.14], [0.12, -0.13]],
    turns: [0.12, 0.72], level: true, apart: 0.04, off: 0.05,
  },
  'roll neck': {
    back: [[0, 0], [0, 0.18], [0.01, 0.36], [0.03, 0.46], [0.07, 0.49], [0.105, 0.44], [0.12, 0.28], [0.125, 0.08], [0.125, -0.08]],
    front: [[0, 0], [0, 0.14], [0.01, 0.28], [0.03, 0.36], [0.07, 0.39], [0.105, 0.34], [0.12, 0.2], [0.125, 0.02], [0.125, -0.12]],
    turns: [0.2, 0.9], joined: true, apart: 0, off: 0.05,
  },
  stand: {
    back: [[0, 0], [-0.01, 0.12], [-0.01, 0.25], [0, 0.34], [0.02, 0.37], [0.045, 0.34], [0.05, 0.22], [0.05, 0.1], [0.05, 0.02]],
    front: [[0, 0], [0, 0.1], [0, 0.21], [0.01, 0.28], [0.03, 0.31], [0.05, 0.28], [0.055, 0.18], [0.055, 0.08], [0.055, 0.02]],
    turns: [0.2, 0.9], apart: 0, off: 0.02,
  },
};
/** Its free edge is turned under by so much, over the last two rows. */
const TURNED_UNDER: Profile = [[-0.02, 0.005], [-0.022, 0.09]];

/** A strip as it is sewn to a cut garment: a grid of so many places along the neckline by so many across it. */
export interface Strip {
  id: StripId;
  /** Where on the neckline each column is sewn on, from the front round to the front: between two of its vertices, and how far from the first to the second. */
  columns: readonly { from: number; to: number; share: number }[];
  rows: number;
  /** How far along from the middle of the back it is parted, if it is. */
  parted: number;
  /** By column: how far round towards the front it is, 0 at the middle of the back and 1 at the front. */
  turns: Float32Array;
  /** The vertices beside the neckline's that tell which way the cloth runs there, by column. */
  inwards: readonly (readonly number[])[];
  /** Where each place is on its own flat cloth: along, then across. Rows run one after another. */
  cloth: Float32Array;
  wide: number;
  high: number;
  triangles: Uint32Array;
}

/** Where a strip's place is beside its seam: out from the neck, above the seam, and whether it is turned under. */
const profileAt = (id: StripId, turn: number, row: number): readonly [out: number, up: number, under: boolean] => {
  const { back, front, turns: [from, to], wide } = SHAPES[id];
  const share = smooth(turn, from, to);
  const width = wide?.(turn) ?? 1;
  const at = (one: number): [number, number] => {
    const [out, up] = [0, 1].map((axis) => back[one][axis] + (front[one][axis] - back[one][axis]) * share);
    return [out, up < 0 ? up * width : up];
  };
  const last = back.length - 1;
  if (row <= last) return [...at(row), false];
  const [out, up] = at(last);
  const under = TURNED_UNDER[row - last - 1];
  return [out + under[0], up + under[1] * Math.min(1, width + 0.1), true];
};

export const cutStrip = ({ mesh, rims }: Pick<CutCloth, 'mesh' | 'rims'>, id: StripId): Strip | null => {
  const chain = chainOf(mesh, rims, 'neck');
  if (chain.vertices.length < 8) return null;
  let { vertices } = chain;
  const { places } = mesh;
  const { parted, joined } = SHAPES[id];
  if (chain.closed) {
    // It opens at the middle of the front, or is joined at the back.
    const ahead = (vertex: number) => places[vertex * 3 + 2] * (joined ? -1 : 1) - Math.abs(places[vertex * 3]) * 3;
    const start = vertices.reduce((best, vertex, at) => (ahead(vertex) > ahead(vertices[best]) ? at : best), 0);
    vertices = [...vertices.slice(start), ...vertices.slice(0, start), vertices[start]];
  }
  const on = new Set(vertices);
  const beside = new Map<number, number[]>(vertices.map((vertex) => [vertex, []]));
  for (const edge of mesh.edges().keys()) {
    const [a, b] = ClothMesh.ends(edge);
    if (on.has(a) && !on.has(b)) beside.get(a)!.push(b);
    if (on.has(b) && !on.has(a)) beside.get(b)!.push(a);
  }
  const lengths = [0];
  for (let at = 1; at < vertices.length; at += 1) lengths.push(lengths[at - 1] + mesh.apart(vertices[at - 1], vertices[at]));
  const whole = lengths[lengths.length - 1];
  // However long the neckline, its notch is at the front of the shoulder: what is behind that and what is before it are each drawn out to fit.
  const inFront = vertices.map((vertex, at) => (places[vertex * 3 + 2] > 0.3 && places[vertex * 3 + 1] < PARTED_AT ? Math.abs(lengths[at] / whole - 0.5) * 2 : 1));
  const notch = parted === undefined ? 1 : Math.max(0.2, Math.min(0.8, Math.min(...inFront)));
  const turnAt = (far: number) => (parted === undefined ? far : far < notch ? (far / notch) * parted : parted + ((far - notch) / (1 - notch)) * (1 - parted));
  // Where its outline has a corner there must be columns to make it.
  const extra = parted === undefined ? [] : [1, -1].flatMap((side) => [-0.02, -0.004, 0.004, 0.018, 0.034].map((by) => (0.5 + side * (notch + by * (by < 0 ? notch / parted : (1 - notch) / (1 - parted))) * 0.5) * whole));
  const stops = [...lengths, ...extra].sort((a, b) => a - b);
  const columns = stops.map((stop) => {
    const next = Math.max(1, lengths.findIndex((length) => length >= stop));
    const span = lengths[next] - lengths[next - 1] || 1;
    return { from: vertices[next - 1], to: vertices[next], share: Math.max(0, Math.min(1, (stop - lengths[next - 1]) / span)) };
  });
  const turns = Float32Array.from(stops, (stop) => (joined ? 1 - Math.abs(stop / whole - 0.5) * 2 : turnAt(Math.abs(stop / whole - 0.5) * 2)));
  const rows = SHAPES[id].back.length + TURNED_UNDER.length;
  const cloth = new Float32Array(rows * columns.length * 2);
  const triangles: number[] = [];
  let high = 0;
  turns.forEach((turn, column) => {
    let across = 0;
    for (let row = 0; row < rows; row += 1) {
      if (row) {
        const [from, to] = [profileAt(id, turn, row - 1), profileAt(id, turn, row)];
        across += Math.hypot(to[0] - from[0], to[1] - from[1]);
      }
      cloth.set([stops[column], across], (row * columns.length + column) * 2);
      if (!row || !column) continue;
      const [a, b] = [(row - 1) * columns.length + column - 1, (row - 1) * columns.length + column];
      const [c, d] = [a + columns.length, b + columns.length];
      triangles.push(b, a, c, b, c, d);
    }
    high = Math.max(high, across);
  });
  const inwards = columns.map(({ from, to }) => [...beside.get(from)!, ...beside.get(to)!]);
  return { id, columns, rows, parted: (notch * whole) / 2, turns, inwards, cloth, wide: whole, high, triangles: Uint32Array.from(triangles) };
};

/** How far each place of a strip is from its free edge or its ends and how far along that is, then how far it is from where it is parted and how far along that. */
export const stripLines = ({ id, columns, rows, parted: notch, turns, cloth, wide }: Strip): Float32Array => {
  const out = new Float32Array(rows * columns.length * 4);
  const { parted } = SHAPES[id];
  const last = rows - 1 - TURNED_UNDER.length;
  turns.forEach((_, column) => {
    const edge = cloth[(last * columns.length + column) * 2 + 1];
    for (let row = 0; row < rows; row += 1) {
      const at = row * columns.length + column;
      const [along, across] = [cloth[at * 2], cloth[at * 2 + 1]];
      const [toEdge, toEnd] = [Math.abs(edge - across), Math.min(along, wide - along)];
      const line = parted === undefined ? [9, 0] : [Math.abs(Math.abs(along - wide / 2) - notch), across];
      out.set([...(toEdge <= toEnd ? [toEdge, along] : [toEnd, across]), ...line], at * 4);
    }
  });
  return out;
};

type Triple = [number, number, number];
const plus = (a: Triple, b: Triple, by = 1): Triple => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const dot = (a: Triple, b: Triple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Triple): Triple => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** So far along a strip, in decimetres, it is lifted off what is under it as one. */
const LIFTED = 0.2;

/** By column, a value no smaller than any within LIFTED of it, running smoothly from each to the next. */
const raised = (values: ArrayLike<number>, stops: ArrayLike<number>): number[] => {
  const within = (own: ArrayLike<number>, column: number, take: (value: number, share: number) => void) => {
    for (const step of [-1, 1]) {
      for (let at = step < 0 ? column : column + 1; at >= 0 && at < stops.length; at += step) {
        const far = Math.abs(stops[at] - stops[column]);
        if (far > LIFTED) break;
        // Columns stand closer together in some places than in others.
        const wide = (stops[Math.min(stops.length - 1, at + 1)] - stops[Math.max(0, at - 1)]) / 2;
        take(own[at], wide * (1 - far / LIFTED) + 1e-6);
      }
    }
  };
  const highest = Array.from(values, (_, column) => {
    let most = 0;
    within(values, column, (value) => { most = Math.max(most, value); });
    return most;
  });
  return highest.map((_, column) => {
    let [sum, whole] = [0, 0];
    within(highest, column, (value, share) => { [sum, whole] = [sum + value * share, whole + share]; });
    return sum / whole;
  });
};

/** Where a strip's places are on a garment that hangs on someone, whose vertices face `normals`. */
export const placeStrip = ({ id, columns, rows, turns, inwards, cloth: flat }: Strip, cloth: Float32Array, normals: Float32Array, triangles: ArrayLike<number>): Float32Array => {
  const count = columns.length;
  const out = new Float32Array(rows * count * 3);
  const { apart, off, level, joined } = SHAPES[id];
  const at = (from: Float32Array, vertex: number): Triple => [from[vertex * 3], from[vertex * 3 + 1], from[vertex * 3 + 2]];
  const seams = columns.map(({ from, to, share }) => plus(at(cloth, from), plus(at(cloth, to), at(cloth, from), -1), share));
  const evened = (values: Triple[]): Triple[] => {
    let own = values;
    const beside = (column: number): Triple => own[joined ? (column + count - 1) % (count - 1) : Math.max(0, Math.min(count - 1, column))];
    for (let round = 0; round < 6; round += 1) own = own.map((value, column) => unit(plus(plus(value, beside(column - 1)), beside(column + 1))));
    return own;
  };
  const seamAt = (column: number): Triple => seams[joined ? (column + count - 1) % (count - 1) : Math.max(0, Math.min(count - 1, column))];
  const alongs = evened(seams.map((_, column) => unit(plus(seamAt(column + 1), seamAt(column - 1), -1))));
  const facings = evened(columns.map(({ from, to }) => unit(plus(at(normals, from), at(normals, to)))));
  // Which way the cloth runs from the neckline.
  const intos = evened(seams.map((seam, column) => {
    const sum = inwards[column].reduce<Triple>((total, vertex) => plus(total, unit(plus(at(cloth, vertex), seam, -1))), [0, 0, 0]);
    return unit(plus(sum, alongs[column], -dot(sum, alongs[column])));
  }));
  const finder = new SurfaceFinder(cloth, triangles, 0.3);
  const lifts = Array.from({ length: rows }, () => new Float32Array(count));
  const ways = Array.from({ length: rows }, () => facings.slice());
  for (let column = 0; column < count; column += 1) {
    const [seam, along, facing, into] = [seams[column], alongs[column], facings[column], intos[column]];
    // Where the neckline runs up and down it is an edge folded back; elsewhere a collar stands up from it.
    const steep = level ? 0 : smooth(Math.abs(along[1]), 0.35, 0.8);
    const rise = unit([-into[0] * steep, 1 - steep - into[1] * steep, -into[2] * steep]);
    const both = plus(facing, into);
    const outward = unit(plus(both, rise, -dot(both, rise)));
    const down: Triple = level ? [0, -1, 0] : into;
    // Away from the front on either side.
    const aside = (column < count / 2 ? 1 : -1) * Math.max(0, (turns[column] - 0.7) / 0.3) ** 2;
    let highest = 0;
    for (let row = 0; row < rows; row += 1) {
      const [far, up, under] = profileAt(id, turns[column], row);
      highest = Math.max(highest, up);
      const depth = highest - up;
      let place = plus(plus(seam, outward, far), up > 0 ? rise : down, Math.abs(up));
      place = plus(place, along, aside * apart * Math.min(1, depth / 0.6));
      out.set(place, (row * count + column) * 3);
      if (depth > 0.02 && finder.find(place[0], place[1], place[2], 0.6)) {
        const { triangle, shares } = finder.found;
        const mean = (from: Float32Array): Triple => [0, 1, 2].reduce<Triple>((sum, corner) => plus(sum, at(from, triangles[triangle * 3 + corner]), shares[corner]), [0, 0, 0]);
        const way = unit(mean(normals));
        ways[row][column] = way;
        lifts[row][column] = Math.max(0, (under ? off * 0.35 : off) - dot(plus(place, mean(cloth), -1), way));
      }
    }
  }
  // What is folded down lies on the cloth under it, and runs straight over what is uneven there.
  const stops = flat.filter((_, at) => at % 2 === 0).subarray(0, count);
  lifts.forEach((lift, row) => {
    if (!lift.some((by) => by > 0)) return;
    const [by, way] = [raised(lift, stops), evened(ways[row])];
    for (let column = 0; column < count; column += 1) out.set(plus(at(out, row * count + column), way[column], by[column]), (row * count + column) * 3);
  });
  return out;
};

import { TEETH } from './teeth';

/**
 * The shapes teeth grow in. The kit's teeth say how wide and deep each one is at every height, but are too coarse to look
 * at closely: here each is made again to the same size, with the edge, point or chewing side its kind has. A place on a
 * tooth is across it (-1 towards the middle of the mouth, 1 away from it), up from its root (0 to 1) and out towards the
 * lips (-1 to 1).
 */

/** How far a tooth reaches at one height: across it from and to, then out from and to. */
export type Slice = readonly [number, number, number, number];

export interface ToothShape {
  /** Three numbers a vertex: where on the tooth it is. */
  on: Float32Array;
  /** The vertex each corner is on, and where the corner is in the tooth's own patch of the picture, 0 to 1. */
  corners: Uint16Array;
  uvs: Float32Array;
  triangles: Uint16Array;
  /** How many vertices go round it: they come ring by ring from the root up and over its top, and one last in the middle. */
  round: number;
  /** How many rings its side has: the rest are over its top. */
  sides: number;
  /** The way each vertex of a ring is from its middle, in degrees: 0 to the lips, 90 away from the middle of the mouth. They only grow. */
  ways: readonly number[];
}

type Kind = 'incisor' | 'canine' | 'premolar' | 'molar';
const kindOf = (number: number): Kind => (number < 3 ? 'incisor' : number === 3 ? 'canine' : number < 6 ? 'premolar' : 'molar');

/** By kind: vertices round it, rings up its side, and rings over its top but for the middle. */
const FINENESS: Readonly<Record<Kind, { round: number; sides: number; tops: readonly number[] }>> = {
  incisor: { round: 28, sides: 12, tops: [0.92, 0.5] },
  canine: { round: 26, sides: 12, tops: [0.88, 0.45] },
  premolar: { round: 22, sides: 9, tops: [0.88, 0.62, 0.3] },
  molar: { round: 24, sides: 8, tops: [0.9, 0.66, 0.34] },
};

/** How square each kind is seen from its edge: 2 is an oval. Towards the lips, then behind. */
const SQUARENESS: Readonly<Record<Kind, readonly [number, number]>> = { incisor: [2.45, 2.1], canine: [2.1, 2.05], premolar: [2.3, 2.3], molar: [3, 2.9] };

/** How much narrower and shallower the top is than the widest part. */
const TAPER: Readonly<Record<Kind, readonly [number, number]>> = { incisor: [0.97, 1], canine: [0.86, 1], premolar: [0.84, 0.8], molar: [0.9, 0.87] };

const hill = (x: number, z: number, atX: number, atZ: number, wide: number): number => Math.exp(-((x - atX) ** 2 + (z - atZ) ** 2) / wide);

/** How high a tooth stands at a place on its top, each way from its middle -1 to 1. */
const topAt = (number: number, upper: boolean, x: number, z: number): number => {
  if (number < 3) {
    // Three lobes grow together into an edge that is never quite straight.
    const waves = 0.007 * Math.cos(x * 8.4 + 0.5) * (1 - x * x);
    if (!upper) return 1 + waves - (x < 0 ? 0.05 : 0.085) * Math.abs(x) ** 4;
    const [inner, outer] = number === 1 ? [0.06 * x ** 6, 0.125 * Math.abs(x) ** 3.4] : [0.09 * x ** 4, 0.21 * Math.abs(x) ** 2.8];
    return 1 + waves - (x < 0 ? inner : outer);
  }
  if (number === 3) {
    const away = Math.sqrt((x + 0.06) ** 2 + 0.012) - 0.11;
    return 1 - (x > -0.06 ? 0.36 : 0.3) * away;
  }
  const ridge = 0.05 * Math.abs(x) ** 4;
  if (number < 6) {
    const lean = 1 - 0.3 * x * x;
    return 0.8 + 0.2 * lean * Math.exp(-(((z - 0.5) / 0.4) ** 2)) + (upper ? 0.16 : 0.1) * lean * Math.exp(-(((z + 0.52) / 0.38) ** 2)) + ridge;
  }
  const high = number === 8 ? 0.11 : 0.16;
  const front = upper || number !== 6 ? [-0.48, 0.46] : [-0.62, 0, 0.6];
  return 0.82 + ridge + front.reduce((sum, at) => sum + high * hill(x, z, at, 0.5, front.length > 2 ? 0.1 : 0.17), 0) + [-0.46, 0.46].reduce((sum, at) => sum + high * hill(x, z, at, -0.52, 0.17), 0);
};

const mixed = (a: number, b: number, share: number): number => a + (b - a) * share;

/** Slices are at these heights, evenly. */
export const SLICE_HEIGHTS: readonly number[] = Array.from({ length: 9 }, (_, at) => 0.1 + at * 0.1);

/** The reach at any height, from slices evened out along the tooth. */
const reachOf = (slices: readonly Slice[], kind: Kind) => {
  const even = slices.map((slice, at) => slice.map((value, side) => (slices[Math.max(0, at - 1)][side] + 2 * value + slices[Math.min(slices.length - 1, at + 1)][side]) / 4));
  const at = (height: number, side: number): number => {
    const place = Math.min(even.length - 1, Math.max(0, (height - SLICE_HEIGHTS[0]) / 0.1));
    const low = Math.min(even.length - 2, Math.floor(place));
    return mixed(even[low][side], even[low + 1][side], place - low);
  };
  const [narrow, shallow] = TAPER[kind];
  /** Above this the kit's teeth are only drawn in to an edge, which each kind here has of its own. */
  const own = kind === 'canine' ? 0.5 : kind === 'incisor' ? 0.68 : 0.6;
  return (height: number): { x: number; z: number; wide: number; deep: number } => {
    const [x0, x1] = [at(Math.min(height, own), 0), at(Math.min(height, own), 1)];
    const past = Math.max(0, (height - own) / (1 - own));
    const wide = ((x1 - x0) / 2) * mixed(1, narrow, past * past);
    if (kind === 'premolar' || kind === 'molar') {
      const [z0, z1] = [at(Math.min(height, own), 2), at(Math.min(height, own), 3)];
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, wide, deep: ((z1 - z0) / 2) * mixed(1, shallow, past * past) };
    }
    // The kit's run on to the edge and get no thinner than an edge is.
    const run = (side: number) => (height <= 0.8 ? at(height, side) : at(0.8, side) + (at(0.8, side) - at(0.6, side)) * ((height - 0.8) / 0.2) * 0.62);
    const [z0, z1] = [run(2), run(3)];
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, wide, deep: Math.max(0.17, (z1 - z0) / 2) };
  };
};

/** The outline of a tooth seen from its edge, in even steps from the middle of its front round: each way -1 to 1. */
const outlineOf = (kind: Kind, count: number, aspect: number): [number, number][] => {
  const [front, back] = SQUARENESS[kind];
  const fine = Array.from({ length: 361 }, (_, step): [number, number] => {
    const turn = (step / 360) * Math.PI * 2;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const power = 2 / (c > 0 ? front : back);
    return [Math.sign(s) * Math.abs(s) ** power, Math.sign(c) * Math.abs(c) ** power];
  });
  const along = [0];
  for (let step = 1; step < fine.length; step += 1) along.push(along[step - 1] + Math.hypot(fine[step][0] - fine[step - 1][0], (fine[step][1] - fine[step - 1][1]) * aspect));
  let step = 0;
  return Array.from({ length: count }, (_, at): [number, number] => {
    const wanted = (at / count) * along[360];
    while (along[step + 1] < wanted) step += 1;
    const share = (wanted - along[step]) / (along[step + 1] - along[step] || 1);
    return [mixed(fine[step][0], fine[step + 1][0], share), mixed(fine[step][1], fine[step + 1][1], share)];
  });
};

/** The front of a tooth is what is seen of it: it takes this many times the share of the picture its back does. */
const FRONT_FINER = 2.6;
/** How much of a tooth's root is made, below the gum: gums can draw back and lay some of it bare. */
const ROOT = 0.36;
/** Teeth are this much wider than the kit's, to meet the ones beside them. */
const TOUCHING = 1.03;
/** Its edge is rounded this much. */
const ROUNDED = 0.028;

/** A tooth of the size its slices say, in the shape its kind has. `aspect` is how deep the tooth is for its width. */
export const shapeOfTooth = (tooth: number, sizes: readonly Slice[], gumLine: number, aspect: number): ToothShape => {
  const { number, upper } = TEETH[tooth];
  const kind = kindOf(number);
  const { round, sides, tops } = FINENESS[kind];
  // Below the gum the root goes straight down.
  const last = SLICE_HEIGHTS.findIndex((height) => height >= gumLine);
  const reach = reachOf(sizes.map((slice, at) => (at < last ? sizes[last] : slice)), kind);
  const outline = outlineOf(kind, round, aspect);
  const start = gumLine - ROOT;
  const rings: [number, number, number][][] = [];
  for (let ring = 0; ring < sides; ring += 1) {
    const share = ring / (sides - 1);
    rings.push(outline.map(([a, b]) => {
      const y = mixed(start, topAt(number, upper, a, b) - ROUNDED, share);
      const { x, z, wide, deep } = reach(y);
      // Drawn in at the neck, and a root from there down.
      const under = Math.max(0, gumLine + 0.12 - y);
      return [x + a * wide * TOUCHING * Math.max(0.45, 1 - 1.35 * under), y, z - 1.7 * Math.max(0, gumLine - y) + b * deep * Math.max(0.6, 1 - 0.75 * under)];
    }));
  }
  for (const size of [...tops, 0]) {
    rings.push(outline.map(([a, b]) => {
      const y = topAt(number, upper, a * size, b * size);
      const { x, z, wide, deep } = reach(y);
      return [x + a * wide * TOUCHING * size, y, z + b * deep * size];
    }));
  }

  // The last ring is one vertex, whose corners are as many as the ring's: pictures come together there without a twist.
  const vertexCount = round * (rings.length - 1) + 1;
  const on = new Float32Array(vertexCount * 3);
  rings.slice(0, -1).forEach((ring, at) => ring.forEach((place, step) => on.set(place, (at * round + step) * 3)));
  on.set(rings[rings.length - 1][0], (vertexCount - 1) * 3);
  // Along the picture runs the way round the tooth, starting at the middle of its back; up it, the way from root to middle.
  const weights = Array.from({ length: round }, (_, step) => {
    const middle = outline[(step + round / 2) % round][1] + outline[(step + round / 2 + 1) % round][1];
    return mixed(1, FRONT_FINER, Math.min(1, Math.max(0, middle * 0.6 + 0.35)));
  });
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  const across = [0];
  for (const weight of weights) across.push(across[across.length - 1] + weight / whole);
  const up = [0];
  for (let ring = 1; ring < rings.length; ring += 1) {
    const far = rings[ring].reduce((sum, [x, y, z], step) => {
      const [bx, by, bz] = rings[ring - 1][step];
      return sum + Math.hypot(x - bx, (y - by) * 3, (z - bz) * aspect) / round;
    }, 0);
    up.push(up[ring - 1] + Math.max(0.06, far));
  }
  const corners = new Uint16Array(rings.length * (round + 1));
  const uvs = new Float32Array(corners.length * 2);
  rings.forEach((_, ring) => {
    for (let step = 0; step <= round; step += 1) {
      const corner = ring * (round + 1) + step;
      corners[corner] = ring === rings.length - 1 ? vertexCount - 1 : ring * round + ((step + round / 2) % round);
      uvs.set([across[step], up[ring] / up[up.length - 1]], corner * 2);
    }
  });
  const triangles: number[] = [];
  for (let ring = 0; ring + 1 < rings.length; ring += 1) {
    for (let step = 0; step < round; step += 1) {
      const [a, b] = [ring * (round + 1) + step, ring * (round + 1) + step + 1];
      const [c, d] = [a + round + 1, b + round + 1];
      triangles.push(a, b, d);
      if (ring + 2 < rings.length) triangles.push(a, d, c);
    }
  }
  const ways = outline.map(([a, b]) => ((Math.atan2(a, b) * 180) / Math.PI + 360) % 360);
  return { on, corners, uvs, triangles: Uint16Array.from(triangles), round, sides, ways };
};

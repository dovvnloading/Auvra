import type { FantasyHorns, HornKind } from './fantasy';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { mix, noiseAt, smooth } from './scalp';
import { Swept, courseOf, grownItem, nearestVertex, skullOf, turned, type Course } from './swept';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Horns and antlers, grown from the skull: each is a line that bends as it goes, with a skin over it that has the rings,
 * knobs, twists and grooves of its kind. Places are in the kit's decimetres, for the left horn; the right one mirrors it.
 */

/** One horn, or one branch of an antler. */
interface Stem {
  /** Where it starts on the kit's own head, or on the stem it branches from as a share of that one's length. */
  root: Vector | number;
  way: Vector;
  long: number;
  /** How far from its middle its skin is at the root. */
  thick: number;
  /** About which way it turns, for a share of its length and the way it goes there, and by how much over a whole length, in radians. */
  bend: (share: number, way: Vector) => Vector;
  /** How thick it is along its length, against its root. */
  taper: (share: number) => number;
  /** How deep it is, front to back, against how wide. */
  deep?: number;
  /** How far it winds about its own line, in decimetres, and how many times. */
  winds?: readonly [far: number, times: number];
  /** Rings along it, and places round one. */
  rows: number;
  sides: number;
}
interface HornStyle {
  id: HornKind;
  label: string;
  /** How it is drawn when it is chosen: the colour horns of its kind have. */
  colour: string;
  tip: string;
  stems: readonly Stem[];
  /** One in the middle of the forehead, not one on each side. */
  single?: boolean;
  /** How far its skin stands out at a place, as a share of how thick it is there: `round` is 0 at the front, in turns, `far` how far along it is in decimetres. */
  relief: (share: number, round: number, far: number) => number;
  /** How long its grain is drawn out and how strong it is, and how rough the whole is. */
  grain: number;
  rough: number;
}

const TURN = Math.PI * 2;
/** Turns a line that goes out from the head toward or away from it, until so much of its way is outward. */
const outward = (way: Vector, wanted: number, by: number): Vector => {
  const about = cross(way, [1, 0, 0]);
  return [0, 1, 2].map((axis) => about[axis] * by * (wanted - way[0])) as Vector;
};
/** Narrowing to a point: slowly at first with more of `full`. */
const pointed = (full: number, least = 0.05) => (share: number): number => mix(least, 1, Math.max(0, 1 - share ** full) ** 0.8);
/** How far a place round a horn is from its front, -0.5 to 0.5. */
const fromFront = (round: number): number => ((round + 1.5) % 1) - 0.5;
/** A wave with broad crests and narrow grooves, 0 to 1. */
const crests = (at: number): number => Math.abs(Math.sin(at * Math.PI)) ** 0.55;
/** Something uneven along and round a horn, about 0, which meets itself on its other side. */
const uneven = (round: number, far: number, size: number, seed: number): number => {
  const turn = round * TURN;
  return noiseAt([Math.cos(turn) * 0.16 * size, Math.sin(turn) * 0.16 * size, far * size], seed) - 0.5;
};

const HORNS: readonly HornStyle[] = [
  {
    id: 'nubs', label: 'Nubs', colour: '#6a5340', tip: '#a08a6c', grain: 0.5, rough: 0.6,
    stems: [{ root: [0.36, 8.12, 1.18], way: [0.22, 0.86, 0.42], long: 0.36, thick: 0.125, bend: () => [-0.5, 0, 0], taper: (share) => Math.sqrt(Math.max(0, 1 - share ** 3)) * mix(1, 0.72, share), rows: 18, sides: 20 }],
    relief: (share, round, far) => 0.045 * (crests(far * 9 + uneven(round, far, 3, 1) * 0.6) - 0.7) * smooth(0.75, 0.3, share),
  },
  {
    id: 'devil', label: 'Devil', colour: '#2b211e', tip: '#0f0c0c', grain: 0.6, rough: 0.42,
    stems: [{ root: [0.36, 8.1, 1.2], way: [0.42, 0.62, 0.66], long: 1.15, thick: 0.15, bend: (share) => [-1.5 - 0.6 * share, 0, 0.75], taper: pointed(1.5), rows: 44, sides: 24 }],
    relief: (share, round, far) => 0.055 * (crests(far * 11 + uneven(round, far, 2, 2) * 0.8) - 0.75) * smooth(0.62, 0.2, share),
  },
  {
    id: 'goat', label: 'Ibex', colour: '#6e573f', tip: '#2d231c', grain: 0.9, rough: 0.6,
    stems: [{ root: [0.27, 8.2, 1.12], way: [0.2, 0.93, 0.3], long: 3.4, thick: 0.19, bend: (share) => [-2.35 - 0.5 * share, 0, -0.12], taper: (share) => mix(0.06, 1, Math.max(0, 1 - share ** 1.35) ** 0.85), deep: 1.3, rows: 150, sides: 26 }],
    // Great knobs along the front, and finer rings all round between them.
    relief: (share, round, far) => {
      const front = Math.max(0, Math.cos(fromFront(round) * TURN));
      const knob = Math.max(0, Math.cos((far * 5.2 + 0.25) * TURN)) ** 1.6;
      return (0.24 * front ** 1.7 * knob + 0.03 * (crests(far * 17 + uneven(round, far, 2, 3)) - 0.7)) * smooth(0.95, 0.6, share) * smooth(0, 0.03, share);
    },
  },
  {
    id: 'ram', label: 'Ram', colour: '#8a7250', tip: '#4b3a2a', grain: 0.8, rough: 0.66,
    stems: [{ root: [0.42, 8.12, 1.0], way: [0.62, 0.62, -0.42], long: 4.9, thick: 0.27, bend: (share, way) => plus(outward(way, share < 0.3 ? 0.42 : share < 0.8 ? 0.05 : 0.4, 9), [-(5.6 + 3.2 * share), 0, 0]), taper: (share) => mix(0.07, 1, Math.max(0, 1 - share ** 1.25) ** 0.78), deep: 1.18, rows: 190, sides: 28 }],
    relief: (share, round, far) => {
      const wander = uneven(round, far, 1.4, 4) * 1.1 + uneven(round, far, 4, 5) * 0.35;
      const deepRings = crests(far * 5.6 + wander);
      const fine = crests(far * 19 + wander * 2.5);
      // Its outer edge is a ridge, so that it is three-sided.
      const edge = 0.1 * Math.cos(fromFront(round) * TURN * 3);
      return edge + (0.1 * (deepRings - 0.75) + 0.028 * (fine - 0.7)) * smooth(1, 0.7, share);
    },
  },
  {
    id: 'bull', label: 'Bull', colour: '#cdbb98', tip: '#241c18', grain: 0.45, rough: 0.4,
    stems: [{ root: [0.52, 8.05, 0.86], way: [0.96, 0.12, 0.1], long: 2.2, thick: 0.19, bend: (share) => [0.1, -0.75 * smooth(0, 0.6, share), 1.45 * smooth(0.1, 0.7, share)], taper: pointed(1.9), rows: 70, sides: 26 }],
    relief: (share, round, far) => 0.05 * (crests(far * 8 + uneven(round, far, 1.5, 6) * 0.9) - 0.75) * smooth(0.34, 0.08, share),
  },
  {
    id: 'kudu', label: 'Kudu', colour: '#5a4536', tip: '#d8ccb4', grain: 0.8, rough: 0.5,
    stems: [{ root: [0.27, 8.22, 1.05], way: [0.36, 0.9, -0.22], long: 3.7, thick: 0.17, bend: (share) => [0.3 * share, 0, 0.18], taper: pointed(1.35), winds: [0.19, 2], rows: 190, sides: 26 }],
    // A keel that goes round with the winding.
    relief: (share, round, far) => {
      const keel = Math.max(0, Math.cos((round - share * 2) * TURN)) ** 5;
      return 0.3 * keel * smooth(1, 0.8, share) + 0.05 * (crests(far * 12 + uneven(round, far, 2, 7) * 0.8) - 0.75) * smooth(0.5, 0.1, share);
    },
  },
  {
    id: 'antlers', label: 'Antlers', colour: '#6b4a30', tip: '#e2d6bf', grain: 1.7, rough: 0.72,
    stems: [
      { root: [0.3, 8.2, 0.98], way: [0.62, 0.62, -0.5], long: 4.2, thick: 0.135, bend: (share) => [1.35 * smooth(0.1, 0.6, share), 0, 1.15 * smooth(0.12, 0.65, share)], taper: (share) => mix(0.16, 1, Math.max(0, 1 - share ** 1.8)), rows: 120, sides: 20 },
      { root: 0.045, way: [0.18, 0.32, 0.93], long: 1.15, thick: 0.085, bend: () => [-1.15, 0, 0.1], taper: pointed(1.6), rows: 40, sides: 14 },
      { root: 0.17, way: [0.35, 0.3, 0.88], long: 0.95, thick: 0.075, bend: () => [-1.1, 0, 0.1], taper: pointed(1.6), rows: 36, sides: 14 },
      { root: 0.44, way: [0.3, 0.42, 0.85], long: 1.2, thick: 0.08, bend: () => [-1.0, 0, 0], taper: pointed(1.6), rows: 40, sides: 14 },
      { root: 0.7, way: [0.35, 0.55, -0.7], long: 0.95, thick: 0.072, bend: () => [0.9, 0, 0.35], taper: pointed(1.6), rows: 34, sides: 14 },
      { root: 0.82, way: [-0.05, 0.75, 0.66], long: 0.72, thick: 0.06, bend: () => [-0.5, 0, 0.4], taper: pointed(1.6), rows: 28, sides: 12 },
    ],
    // Pearls and furrows, and a crown of them where it leaves the head.
    relief: (share, round, far) => {
      const burr = smooth(0.11, 0.05, Math.abs(far - 0.1)) * (0.42 + 0.7 * uneven(round, 0, 9, 8));
      return burr + (0.2 * uneven(round, far * 0.35, 9, 9) + 0.16 * uneven(round, far, 7, 10)) * smooth(0.95, 0.5, share);
    },
  },
  {
    id: 'unicorn', label: 'Unicorn', colour: '#e9dfcb', tip: '#fbf6ea', grain: 0.25, rough: 0.28, single: true,
    stems: [{ root: [0, 8.03, 1.37], way: [0, 0.62, 0.78], long: 2.5, thick: 0.15, bend: () => [-0.18, 0, 0], taper: (share) => mix(0.04, 1, 1 - share), rows: 170, sides: 28 }],
    relief: (share, round, far) => 0.13 * (Math.abs(Math.sin((far * 3.4 - round) * Math.PI)) ** 0.35 - 0.86) * smooth(1, 0.9, share),
  },
  {
    id: 'dragon', label: 'Dragon', colour: '#4a3f3a', tip: '#15110f', grain: 0.7, rough: 0.5,
    stems: [
      { root: [0.42, 8.15, 0.98], way: [0.5, 0.5, -0.7], long: 2.5, thick: 0.19, bend: (share) => [0.75 * share, 0, 0.35 * share], taper: pointed(1.5), deep: 1.15, rows: 110, sides: 24 },
      { root: [0.62, 7.86, 0.82], way: [0.82, 0.1, -0.56], long: 1.35, thick: 0.125, bend: () => [0.35, 0.55, 0.3], taper: pointed(1.4), deep: 1.1, rows: 64, sides: 20 },
      { root: [0.67, 7.5, 0.72], way: [0.86, -0.18, -0.48], long: 0.8, thick: 0.09, bend: () => [0.2, 0.6, 0.35], taper: pointed(1.4), rows: 40, sides: 18 },
    ],
    // Each length of it stands over the next, as if one grew out of the other.
    relief: (share, round, far) => {
      const at = far * 4.4 + uneven(round, far, 1.6, 11) * 0.5;
      const step = at - Math.floor(at);
      return (0.13 * (step ** 1.4 - 0.45) * smooth(1, 0.93, step) - 0.05 * smooth(0.93, 1, step)) * smooth(1, 0.72, share) + 0.05 * Math.cos(fromFront(round) * TURN * 2);
    },
  },
];

export const HORN_CHOICES: readonly { id: HornKind; label: string }[] = HORNS;
export const hornNamed = (kind: HornKind | null): HornStyle | null => HORNS.find(({ id }) => id === kind) ?? null;

/** How much larger and thicker than usual, how far apart and how far back they lean, and how far they curl, for the sliders' ends. */
const sized = ({ size }: FantasyHorns): number => (size < 0.5 ? mix(0.6, 1, size * 2) : mix(1, 1.55, size * 2 - 1));
const thickOf = (thick: number, horns: FantasyHorns): number => thick * Math.sqrt(sized(horns)) * mix(0.6, 1.4, horns.thick);
const [SPREAD, LEAN] = [0.6, 0.75];

/** How far into the head a horn starts. */
const SUNK = 0.12;

const leaned = (way: Vector, horns: FantasyHorns, single: boolean): Vector => turned(single ? way : turned(way, [0, 0, 1], -horns.spread * SPREAD), [1, 0, 0], horns.lean * LEAN);

/** A stem's line and how thick it is, and the rings of places over it. */
const drawn = (style: HornStyle, stem: Stem, from: Vector, horns: FantasyHorns, size: number) => {
  const lean = (way: Vector) => leaned(way, horns, Boolean(style.single));
  const { rows, sides, winds, deep = 1 } = stem;
  const long = stem.long * sized(horns) * size;
  const thick = thickOf(stem.thick, horns) * size;
  const curl = mix(0.3, 1.7, horns.curl);
  const way = unit(stem.way);
  // It is bent as it stands on a head, and leaned as a whole.
  const course = courseOf(plus([0, 0, 0], way, -SUNK * size), way, [0, 0.25, 1], long + SUNK * size, rows, (share, now) => {
    const [x, y, z] = stem.bend(share, now);
    return [x * curl, y * curl, z * curl];
  }).map((one): Course => ({ at: plus(from, lean(one.at)), way: lean(one.way), front: lean(one.front), side: lean(one.side) }));
  if (winds) course.forEach((place, row) => {
    const share = row / rows;
    const turn = share * winds[1] * TURN;
    const far = winds[0] * size * curl * Math.sqrt(sized(horns)) * smooth(0, 0.3, share) * smooth(1.25, 0.55, share);
    place.at = plus(plus(place.at, place.front, Math.cos(turn) * far), place.side, Math.sin(turn) * far);
  });
  const ringAt = ({ at, front, side }: Course, share: number): Vector[] => Array.from({ length: sides }, (_, step) => {
    const round = step / sides;
    // Rings go by how long a horn is at its usual size, so that a larger one has no more of them.
    const reach = thick * stem.taper(share) * (1 + style.relief(share, round, share * stem.long));
    return plus(plus(at, front, Math.cos(round * TURN) * reach * deep), side, Math.sin(round * TURN) * reach);
  });
  return { course, rings: course.slice(0, -1).map((place, row) => ringAt(place, row / rows)), tip: course[rows].at };
};

const roots = new WeakMap<CharacterKit, Map<string, number>>();
/** The vertex of the head nearest to where a horn starts. */
const rootOf = (kit: CharacterKit, place: Vector): number => {
  let known = roots.get(kit);
  if (!known) roots.set(kit, known = new Map());
  const key = place.join();
  let vertex = known.get(key);
  if (vertex === undefined) known.set(key, vertex = nearestVertex(kit, place));
  return vertex;
};

/** Where a horn comes out of the skin of the kit's own head: the line it starts along, and how far from that its skin is. */
export interface HornRoot { at: Vector; way: Vector; thick: number }

/** Where each of a character's horns comes out: of a pair, the left one. */
export const hornRoots = (horns: FantasyHorns): HornRoot[] => {
  const style = hornNamed(horns.kind);
  return style ? style.stems.flatMap(({ root, way, thick }) => (typeof root === 'number' ? [] : [{ at: root, way: unit(leaned(way, horns, Boolean(style.single))), thick: thickOf(thick, horns) }])) : [];
};
export const hornRootsKey = (horns: FantasyHorns): string => (horns.kind ? [horns.kind, horns.size, horns.thick, horns.spread, horns.lean].join('/') : '');

/** How far up a horn the skin round it is drawn, and how far from the horn that begins, both against how thick it is. */
const [DRAWN_UP, DRAWN_FROM] = [0.62, 1.25];

/** How far a vertex of the head is drawn up by the horns beside it. */
const drawnUp = (kit: CharacterKit, starts: readonly HornRoot[], vertex: number): Vector => {
  const [x, y, z] = readAt(kit.basePositions, vertex * 3);
  let moved: Vector = [0, 0, 0];
  for (const { at, way, thick } of starts) {
    const from = minus([Math.abs(x), y, z], at);
    // Behind where it starts, from there: a horn that lies along the head does not go on under the skin.
    const along = Math.max(-0.25 * thick, dot(from, way));
    if (along > 3 * thick) continue;
    const beside = Math.hypot(...plus(from, way, -along));
    moved = plus(moved, [way[0] * (at[0] ? Math.sign(x) : 0), way[1], way[2]], DRAWN_UP * thick * smooth(thick * (1 + DRAWN_FROM), thick * 0.9, beside));
  }
  return moved;
};

/** Draws the skin up round the roots of horns, on a body whose kit vertices are at `positions`. */
export const raiseHornRoots = (kit: CharacterKit, horns: FantasyHorns, positions: Float32Array): void => {
  const starts = hornRoots(horns);
  if (!starts.length) return;
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    if (kit.basePositions[vertex * 3 + 1] < 7.2) continue;
    const up = drawnUp(kit, starts, vertex);
    for (let axis = 0; axis < 3; axis += 1) positions[vertex * 3 + axis] += up[axis];
  }
};

export const HORNS_ID = 'horns';
const made = new WeakMap<CharacterKit, { key: string; item: KitItem }>();

/** The horns a character has as an add-on, on a body whose kit vertices are at `positions`. The same is given again while nothing about it changes. */
export const hornsOn = (kit: CharacterKit, horns: FantasyHorns, positions: Float32Array): KitItem | null => {
  const style = hornNamed(horns.kind);
  if (!style) return null;
  const skull = skullOf(kit, positions);
  const comeOut = hornRoots(horns);
  const starts = style.stems.map(({ root }) => {
    if (typeof root === 'number') return null;
    // From the skull, not from the skin that is drawn up round it.
    const vertex = rootOf(kit, root);
    return minus(skull.place(root, vertex), drawnUp(kit, comeOut, vertex));
  });
  const key = JSON.stringify([horns.kind, horns.size, horns.thick, horns.spread, horns.lean, horns.curl, skull.size.toFixed(4), ...starts.map((at) => at?.map((value) => Math.round(value * 1e4)))]);
  const before = made.get(kit);
  if (before?.key === key) return before.item;
  const swept = new Swept();
  let beam: Course[] = [];
  style.stems.forEach((stem, index) => {
    const { root } = stem;
    const from = starts[index] ?? beam[Math.round((root as number) * (beam.length - 1))].at;
    const { course, rings, tip } = drawn(style, stem, from, horns, skull.size);
    if (!index) beam = course;
    swept.tube(rings, (round, ring) => [round, Math.max(0, ring) / stem.rows], tip);
  });
  if (!style.single) swept.mirror();
  const item = grownItem(HORNS_ID, 'part', style.stems.length > 5 ? 'Antlers' : 'Horns', swept, () => skull.crown, positions);
  made.set(kit, { key, item });
  return item;
};

const PICTURE = { width: 256, height: 1024 } as const;

/** What a kind's pictures have in common in any colour: how deep in a groove, how bright its grain and how far to its tip each place is, and its relief. */
interface Ground { grooves: Float32Array; grains: Float32Array; normal: Uint8Array }
const grounds = new Map<HornKind, Ground>();
const groundOf = (style: HornStyle): Ground => {
  const known = grounds.get(style.id);
  if (known) return known;
  const { width, height } = PICTURE;
  const [grooves, grains, high] = [0, 0, 0].map(() => new Float32Array(width * height));
  const { long } = style.stems[0];
  for (let y = 0; y < height; y += 1) {
    const share = (y + 0.5) / height;
    const far = share * long;
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      const turn = ((x + 0.5) / width) * TURN;
      const round = (x + 0.5) / width;
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      grooves[at] = style.relief(share, round, far);
      // Fibres that run along it, in strands and single.
      const strand = noiseAt([c * 2.2, s * 2.2, far * 0.9], 21);
      const fibre = noiseAt([c * 9, s * 9, far * 2.2], 22);
      const fine = noiseAt([c * 5, s * 5, far * 42], 23);
      const cloud = noiseAt([c * 0.7, s * 0.7, far * 1.6], 24);
      grains[at] = (0.34 * strand + 0.36 * fibre + 0.14 * fine + 0.3 * cloud) / 1.14;
      high[at] = style.grain * (0.6 * fibre + 0.35 * fine);
    }
  }
  const normal = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y += 1) {
    const [above, below] = [Math.max(0, y - 1), Math.min(height - 1, y + 1)];
    for (let x = 0; x < width; x += 1) {
      const across = high[y * width + ((x + 1) % width)] - high[y * width + ((x + width - 1) % width)];
      const along = high[below * width + x] - high[above * width + x];
      const [nx, ny, nz] = unit([-across * 1.6, along * 1.6, 1]);
      normal.set([128 + 127 * nx, 128 + 127 * ny, 128 + 127 * nz], (y * width + x) * 4);
    }
  }
  const ground = { grooves, grains, normal };
  grounds.set(style.id, ground);
  return ground;
};

export const channelsOf = (hex: string): Vector => [1, 3, 5].map((digit) => Number.parseInt(hex.slice(digit, digit + 2), 16)) as Vector;

export const hornPictureKey = ({ kind, colour, tip }: FantasyHorns): string => `${kind}/${colour ?? ''}/${tip ?? ''}`;

export const hornPictures = (horns: FantasyHorns): JewelleryPictures | null => {
  const style = hornNamed(horns.kind);
  if (!style) return null;
  const { width, height } = PICTURE;
  const { grooves, grains, normal } = groundOf(style);
  const [own, end] = [channelsOf(horns.colour ?? style.colour), channelsOf(horns.tip ?? (horns.colour ? horns.colour : style.tip))];
  const [colour, surface] = [new Uint8Array(width * height * 4).fill(255), new Uint8Array(width * height * 4).fill(255)];
  for (let at = 0; at < width * height; at += 1) {
    const share = Math.floor(at / width) / height;
    const toTip = smooth(0.35, 0.98, share + (grains[at] - 0.5) * 0.25);
    const deep = smooth(0.02, -0.09, grooves[at]);
    const worn = smooth(0.02, 0.16, grooves[at]);
    // Dark in its grooves, pale where it is worn, dusty at its root.
    const light = (0.62 + 0.76 * grains[at]) * (1 - 0.5 * deep) * (1 + 0.28 * worn) * mix(0.72, 1, smooth(0, 0.07, share));
    for (let channel = 0; channel < 3; channel += 1) colour[at * 4 + channel] = Math.min(255, mix(own[channel], end[channel], toTip) * light);
    surface[at * 4 + 1] = 255 * Math.min(1, Math.max(0.12, style.rough + 0.25 * deep - 0.12 * worn + (grains[at] - 0.5) * 0.3 - 0.14 * toTip));
    surface[at * 4 + 2] = 0;
  }
  return { width, height, colour, surface, normal };
};

import { SPEECH_SHAPES, TONGUE_UP, type FaceMix } from '../../runtime/face/faceNames';
import type { CharacterKit, SparseShape } from './kit';
import { jawTurn, liningOf, rightShape, tongueOf } from './mouth';
import { vertexNormals } from './surface';
import { readAt, type Vector } from './vectors';

/**
 * THE SHAPES A FACE IS DRIVEN BY
 *
 * A character's saved model carries every shape that faces are driven by (runtime/face/faceNames.ts), so whatever speaks
 * those names moves it. Here each is made out of the kit's own face movements, by themselves, mixed, or on one side of the face
 * only; and where the kit has none (a jaw pushed aside, a cheek blown up, lips rolled in, a tongue put out, eyes that turn)
 * out of how the places of the face lie.
 *
 * Left and right are the character's own. Lengths are the kit's decimetres, places the unshaped body's.
 */

const smooth = (from: number, to: number, value: number): number => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

const SPEECH: ReadonlyMap<string, FaceMix> = new Map(SPEECH_SHAPES.map(({ name, moves }) => [name, moves]));

/** Which of the kit's three versions of a face movement: one for each ancestry the body blends. */
export type Ancestry = 'african' | 'asian' | 'caucasian';

/** Which side of the face: 1 the character's left, -1 its right, 0 both. */
type Side = 1 | -1 | 0;

/** What is known of a face, to make its shapes with. */
interface Face {
  places: Float32Array;
  normals: Float32Array;
  /** How wholly a vertex goes with the jaw, 0 to 1. */
  jaw: Float32Array;
  /** Where the jaw turns about: how high and how far forward. */
  hinge: readonly [number, number];
  /** How far a dropped jaw parts the lips, up the middle and either side of it. */
  gapAt: (x: number) => Vector;
  lining: ReadonlySet<number>;
  tongue: ReadonlySet<number>;
  /** What the eyes hang from. */
  eyes: ReadonlySet<number>;
  /** How many vertices are the skin's, which come first. */
  skin: number;
}

/** Moves of whole vertices, for what the kit has no movement of. Null leaves one alone. */
type Moving = (face: Face, vertex: number, at: Vector) => Vector | null;

interface Making {
  /** The kit's own movements it is made of: which, how much, on which side, and on which lip only. */
  from?: readonly (readonly [id: string, amount: number, side?: Side, lip?: 'upper' | 'lower'])[];
  and?: Moving;
}

/** Between the lips, in the middle. */
const LIPS_Y = 6.6;
/** How far either side of the middle a movement of one side of the mouth comes in, and one of the nose. */
const SIDE_BLEND = 0.13;

const onSide = (x: number, side: Side): number => (side ? smooth(-SIDE_BLEND, SIDE_BLEND, x * side) : 1);
/** How much of the lower lip or the chin a place is, against the upper lip: 1 or 0, and between at the mouth's corners. */
const isLower = (face: Face, vertex: number): number => smooth(0.3, 0.7, face.jaw[vertex]);
/** 0 on the nose and what is right under it, which stay where they are, and 1 beside it. */
const offNose = (x: number, y: number): number => smooth(0.95, 1.5, Math.hypot(x / 0.2, (y - 6.92) / 0.15));
/** 1 on the lips, less and less round them, to nothing this many times as far out as they are. */
const roundLips = ([x, y, z]: Vector, wide: number, tall: number, out: number): number => (z > 0.9 ? offNose(x, y) * smooth(out, 0.9, Math.hypot(x / wide, (y - LIPS_Y) / tall)) : 0);

/** The jaw taken along by `by` at its front teeth. */
const jawBy = (by: Vector): Moving => (face, vertex, at) => {
  const share = face.jaw[vertex];
  if (share < 0.004) return null;
  // Aside it turns about its back; forward it goes as a whole.
  const front = Math.min(1.15, Math.max(0, (at[2] - face.hinge[1]) / (1.47 - face.hinge[1])));
  return [by[0] * share * front, by[1] * share, by[2] * share];
};

/** The lips shut again over a jaw that is all the way down, meeting some way below where they were. */
const LIPS_MEET = 0.36;
const shutOver: Moving = (face, vertex, at) => {
  if (at[2] < 0.9) return null;
  const [x, y] = at;
  const aside = smooth(0.52, 0.27, Math.abs(x));
  const lower = isLower(face, vertex);
  const share = aside * (lower * (LIPS_MEET - 1) * smooth(0.44, 0.06, LIPS_Y - y) + (1 - lower) * LIPS_MEET * smooth(0.25, 0.04, y - LIPS_Y));
  if (Math.abs(share) < 0.004) return null;
  return face.gapAt(x).map((value) => value * share) as Vector;
};

/** The whole mouth moved aside. */
const mouthTo = (side: Side): Moving => (_face, _vertex, at) => {
  const share = roundLips(at, 0.27, 0.13, 2.3);
  if (!share) return null;
  // Its corner on the side it goes to is drawn back round the face, and up a little.
  const near = smooth(-0.1, 0.28, at[0] * side);
  return [side * 0.105 * share * (1 - 0.15 * near), 0.022 * near * share, -0.05 * near * share];
};

/** Middles of what a blown up cheek and a raised one push out, on the left. */
const PUFFED: Vector = [0.42, 6.62, 1.2];
const RAISED: Vector = [0.37, 6.98, 1.28];
const near = (at: Vector, middle: Vector, reach: number): number => {
  const away = Math.hypot(Math.abs(at[0]) - middle[0], at[1] - middle[1], (at[2] - middle[2]) * 0.8) / reach;
  return away < 1 ? (1 - away * away) ** 2 : 0;
};

/** Which way is out of the face at a vertex: its skin says, and about what clothes hang on, the middle of the head does. */
const outOf = (face: Face, vertex: number, [x, , z]: Vector): Vector => {
  if (vertex < face.skin) return readAt(face.normals, vertex * 3);
  const far = Math.hypot(x, z - 0.6) || 1;
  return [x / far, 0, (z - 0.6) / far];
};

const puffed: Moving = (face, vertex, at) => {
  if (face.lining.has(vertex) || at[2] < 0.5) return null;
  // Air stands behind the lips too, but they are held shut.
  const share = offNose(at[0], at[1]) * (near(at, PUFFED, 0.52) + 0.32 * near(at, [0.1, 6.76, 1.5], 0.24) + 0.28 * near(at, [0.12, 6.46, 1.46], 0.24));
  if (share < 0.004) return null;
  const [nx, ny, nz] = outOf(face, vertex, at);
  return [nx * 0.155 * share, ny * 0.1 * share, nz * 0.12 * share];
};

const raisedCheek = (side: Side): Moving => (face, vertex, at) => {
  if (at[0] * side <= 0 || at[2] < 0.6 || face.eyes.has(vertex) || face.lining.has(vertex)) return null;
  // The lower lid is pushed up with it.
  const share = near(at, RAISED, 0.36) * smooth(7.33, 7.24, at[1]);
  if (share < 0.004) return null;
  const [nx, ny, nz] = outOf(face, vertex, at);
  return [nx * 0.035 * share, 0.062 * share + ny * 0.02 * share, nz * 0.04 * share];
};

/** The lips pushed up from below, the upper one by the lower. */
const shrugged = (upperUp: number, lowerUp: number, forward: number): Moving => (face, vertex, at) => {
  const lower = isLower(face, vertex);
  const share = lower * lowerUp * roundLips(at, 0.3, 0.2, 2.1) * smooth(-0.1, 0.12, LIPS_Y + 0.16 - at[1]) + (1 - lower) * upperUp * roundLips(at, 0.27, 0.12, 1.7);
  if (Math.abs(share) < 0.002) return null;
  return [0, share, share * forward];
};

/** A lip rolled in over the teeth: its red goes in and to the other lip, and what is round it is drawn after. */
const rolledIn = (lip: 'upper' | 'lower'): Moving => (face, vertex, at) => {
  const lower = isLower(face, vertex);
  const share = (lip === 'lower' ? lower : 1 - lower) * roundLips(at, 0.285, 0.085, 2);
  if (share < 0.004) return null;
  return [0, share * (lip === 'lower' ? 0.03 : -0.02), share * -0.075];
};

/** How far along a tongue a place is, 0 at its root and 1 at its tip. */
const alongTongue = (z: number): number => Math.min(1, Math.max(0, (z - 0.63) / 0.765));
const tongueOut: Moving = (face, vertex, at) => {
  if (!face.tongue.has(vertex)) return null;
  const along = alongTongue(at[2]);
  const front = along ** 1.3;
  // Its middle comes farthest, so it ends round. It is lifted over the teeth, and hangs down past the lip.
  const across = Math.min(1, Math.abs(at[0]) / 0.25);
  const out = 0.44 * front * (1 - 0.4 * across * across);
  const past = Math.max(0, at[2] + out - 1.5);
  return [at[0] * -0.22 * along ** 3, (6.55 - at[1]) * 0.12 * front + 0.075 * smooth(0.3, 0.8, along) - 1.5 * past * past, out - 0.35 * past * past];
};
const tongueRaised: Moving = (face, vertex, at) => {
  if (!face.tongue.has(vertex)) return null;
  const tip = smooth(0.45, 1, alongTongue(at[2]));
  return [0, 0.15 * tip, 0.015 * tip];
};

/** The middle of the left eye, and how far it turns for a look that is all the way: degrees. */
const EYE: Vector = [0.308, 7.284, 1.254];
const LOOKS = { up: 25, down: 28, in: 32, out: 34 } as const;

/** Within the eyeball: the lids' lining there would come before an iris that turns to it, which lies deeper than the white. */
const EYE_INSIDE = 0.145;
/** How much of an eye's turn the lining goes along with, off its way, and how far the lower lid goes with a look up or down: degrees. */
const LINING_GOES = 0.6;
const LOWER_LID = { up: 5, down: 9 } as const;

/** What of the lids goes with an eye that turns: their lining makes way for it, and the lower one follows it up and down. */
const lidsWith = ([x, y, z]: Vector, left: number, up: number): Vector | null => {
  const far = Math.hypot(x, y, z);
  if (z < 0.05 || far > 0.27) return null;
  const degree = Math.PI / 180;
  if (far < EYE_INSIDE) {
    const aside = Math.hypot(x, y) || 1;
    const [toX, toY] = [x / aside, y / aside];
    const by = LINING_GOES * Math.max(0, toX * left + toY * up);
    if (!by) return null;
    const angle = Math.atan2(aside, z) + by * degree;
    return [toX * Math.sin(angle) * EYE_INSIDE - x, toY * Math.sin(angle) * EYE_INSIDE - y, Math.cos(angle) * EYE_INSIDE - z];
  }
  const share = smooth(0.012, -0.034, y) * smooth(-0.17, -0.055, y) * smooth(0.15, 0.05, Math.abs(x)) * smooth(0.27, 0.19, far);
  if (!up || share < 0.004) return null;
  const angle = share * degree * (up > 0 ? LOWER_LID.up : -LOWER_LID.down);
  return [0, y * Math.cos(angle) + z * Math.sin(angle) - y, z * Math.cos(angle) - y * Math.sin(angle) - z];
};

const eyeTurned = (side: Side, left: number, up: number): Moving => (face, vertex, at) => {
  if (at[0] * side <= 0) return null;
  const [x, y, z] = [at[0] - EYE[0] * side, at[1] - EYE[1], at[2] - EYE[2]];
  if (!face.eyes.has(vertex)) return vertex < face.skin ? lidsWith([x, y, z], left, up) : null;
  const [sinUp, cosUp] = [Math.sin((up * Math.PI) / 180), Math.cos((up * Math.PI) / 180)];
  const [sinLeft, cosLeft] = [Math.sin((left * Math.PI) / 180), Math.cos((left * Math.PI) / 180)];
  const [raised, ahead] = [y * cosUp + z * sinUp, z * cosUp - y * sinUp];
  return [x * cosLeft + ahead * sinLeft - x, raised - y, ahead * cosLeft - x * sinLeft - z];
};

const sided = (name: string, make: (side: Side, word: 'left' | 'right') => Making): [string, Making][] => [
  [`${name}Left`, make(1, 'left')],
  [`${name}Right`, make(-1, 'right')],
];

const MAKING: ReadonlyMap<string, Making> = new Map<string, Making>([
  ...sided('eyeBlink', (_, word) => ({ from: [[`eye-${word}-closure`, 1]] })),
  ...sided('eyeWide', (_, word) => ({ from: [[`eye-${word}-opened-up`, 1]] })),
  ...sided('eyeSquint', (_, word) => ({ from: [[`eye-${word}-slit`, 0.62]] })),
  // The lids go with an eye that looks up or down.
  ...sided('eyeLookUp', (side, word) => ({ from: [[`eye-${word}-opened-up`, 1.5]], and: eyeTurned(side, 0, LOOKS.up) })),
  ...sided('eyeLookDown', (side, word) => ({ from: [[`eye-${word}-closure`, 0.36]], and: eyeTurned(side, 0, -LOOKS.down) })),
  ...sided('eyeLookIn', (side) => ({ and: eyeTurned(side, -side * LOOKS.in, 0) })),
  ...sided('eyeLookOut', (side) => ({ and: eyeTurned(side, side * LOOKS.out, 0) })),
  ['browInnerUp', { from: [['eyebrows-left-inner-up', 1], ['eyebrows-right-inner-up', 1], ['eyebrows-left-up', 0.15], ['eyebrows-right-up', 0.15]] }],
  ...sided('browOuterUp', (_, word) => ({ from: [[`eyebrows-${word}-extern-up`, 0.75], [`eyebrows-${word}-up`, 0.45]] })),
  ...sided('browDown', (_, word) => ({ from: [[`eyebrows-${word}-down`, 1]] })),
  ...sided('noseSneer', (side, word) => ({ from: [[`nose-${word}-elevation`, 1], ['nose-compression', 0.9, side], ['mouth-elevation', 0.35, side], [`nose-${word}-dilatation`, 0.5]] })),
  ...sided('cheekSquint', (side, word) => ({ from: [[`eye-${word}-slit`, 0.22]], and: raisedCheek(side) })),
  ['cheekPuff', { from: [['mouth-pursing', 0.12]], and: puffed }],
  ['jawOpen', { from: [['mouth-open', 1]] }],
  ['jawForward', { and: jawBy([0, -0.012, 0.085]) }],
  ['jawLeft', { and: jawBy([0.12, 0, 0]) }],
  ['jawRight', { and: jawBy([-0.12, 0, 0]) }],
  ['mouthClose', { and: shutOver }],
  ['mouthFunnel', { from: [['mouth-protusion', 0.8], ['mouth-eversion', 0.35], ['mouth-pursing', 0.2]] }],
  ['mouthPucker', { from: [['mouth-pursing', 1]] }],
  ['mouthLeft', { and: mouthTo(1) }],
  ['mouthRight', { and: mouthTo(-1) }],
  ...sided('mouthSmile', (side) => ({ from: [['mouth-corner-puller', 1, side]] })),
  ...sided('mouthFrown', (side) => ({ from: [['mouth-depression', 1.1, side]] })),
  ...sided('mouthDimple', (side) => ({ from: [['mouth-retraction', 0.7, side], ['mouth-compression', 0.3, side]] })),
  ...sided('mouthStretch', (side) => ({ from: [['mouth-retraction', 0.9, side], ['mouth-depression', 0.55, side], ['neck-platysma', 0.2, side]] })),
  ...sided('mouthPress', (side) => ({ from: [['mouth-compression', 0.75, side], ['mouth-depression', 0.3, side]] })),
  ...sided('mouthUpperUp', (side) => ({ from: [['mouth-elevation', 1, side]] })),
  ...sided('mouthLowerDown', (side) => ({ from: [['mouth-depression-retraction', 1, side]] })),
  ['mouthRollUpper', { from: [['mouth-eversion', -0.4, 0, 'upper']], and: rolledIn('upper') }],
  ['mouthRollLower', { from: [['mouth-eversion', -0.4, 0, 'lower']], and: rolledIn('lower') }],
  ['mouthShrugUpper', { and: shrugged(0.05, 0.045, 0.7) }],
  ['mouthShrugLower', { and: shrugged(0.025, 0.05, 0.55) }],
  ['tongueOut', { and: tongueOut }],
  [TONGUE_UP, { and: tongueRaised }],
]);

const readFace = (kit: CharacterKit, ancestry: Ancestry): Face => {
  const places = kit.basePositions;
  const count = places.length / 3;
  const numberOf = (id: string): number => kit.expressions.find((expression) => expression.id === id)![ancestry];
  const open = new Float32Array(places.length);
  const opened = rightShape(kit, kit.shape(numberOf('mouth-open')));
  opened.vertices.forEach((vertex, at) => open.set(opened.offsets.subarray(at * 3, at * 3 + 3), vertex * 3));
  const { turn, hinge } = jawTurn(kit, (vertex) => readAt(open, vertex * 3));
  // How much of what a jaw would do a vertex does.
  const jaw = Float32Array.from({ length: count }, (_, vertex) => {
    const [up, ahead] = [-turn * (places[vertex * 3 + 2] - hinge[1]), turn * (places[vertex * 3 + 1] - hinge[0])];
    const whole = up * up + ahead * ahead;
    return whole > 1e-8 ? Math.min(1, Math.max(0, (open[vertex * 3 + 1] * up + open[vertex * 3 + 2] * ahead) / whole)) : 0;
  });
  const tongue = new Set(tongueOf(kit));
  for (const vertex of tongue) jaw[vertex] = alongTongue(places[vertex * 3 + 2]);
  // How far the edges of the lips part, from those near each place across the mouth.
  const edges: Record<'upper' | 'lower', { x: number; move: Vector }[]> = { upper: [], lower: [] };
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    const [x, y, z] = readAt(places, vertex * 3);
    if (Math.abs(x) > 0.27 || Math.abs(y - LIPS_Y) > 0.035 || z < 1.36) continue;
    if (jaw[vertex] > 0.6) edges.lower.push({ x, move: readAt(open, vertex * 3) });
    else if (jaw[vertex] < 0.4) edges.upper.push({ x, move: readAt(open, vertex * 3) });
  }
  const meanAt = (edge: readonly { x: number; move: Vector }[], x: number): Vector => {
    const sum: Vector = [0, 0, 0];
    let all = 1e-9;
    for (const { x: from, move } of edge) {
      const weight = Math.exp(-(((x - from) / 0.03) ** 2));
      all += weight;
      move.forEach((value, axis) => { sum[axis] += value * weight; });
    }
    return sum.map((value) => value / all) as Vector;
  };
  const gapAt = (x: number): Vector => {
    const [upper, lower] = [meanAt(edges.upper, x), meanAt(edges.lower, x)];
    return lower.map((value, axis) => value - upper[axis]) as Vector;
  };
  const eyes = new Set(kit.items.filter(({ kind }) => kind === 'eyes').flatMap(({ anchorVertices }) => [...anchorVertices]));
  return { places, normals: vertexNormals(kit.body, places, kit.bodyVertexCount), jaw, hinge, gapAt, lining: liningOf(kit), tongue, eyes, skin: kit.bodyVertexCount };
};

const makeShape = (kit: CharacterKit, face: Face, ancestry: Ancestry, { from = [], and }: Making): SparseShape => {
  const moves = new Map<number, Vector>();
  const add = (vertex: number, by: Vector) => {
    const own = moves.get(vertex);
    if (own) by.forEach((value, axis) => { own[axis] += value; });
    else moves.set(vertex, by);
  };
  for (const [id, amount, side = 0, lip] of from) {
    const { vertices, offsets } = kit.shape(kit.expressions.find((expression) => expression.id === id)![ancestry]);
    vertices.forEach((vertex, at) => {
      const lower = lip ? isLower(face, vertex) : 0;
      const share = amount * onSide(face.places[vertex * 3], side) * (lip === 'lower' ? lower : lip === 'upper' ? 1 - lower : 1);
      if (share) add(vertex, readAt(offsets, at * 3).map((value) => value * share) as Vector);
    });
  }
  if (and) for (let vertex = 0; vertex < face.places.length / 3; vertex += 1) {
    const by = and(face, vertex, readAt(face.places, vertex * 3));
    if (by) add(vertex, by);
  }
  const vertices = Uint16Array.from(moves.keys()).sort();
  const offsets = new Float32Array(vertices.length * 3);
  vertices.forEach((vertex, at) => offsets.set(moves.get(vertex)!, at * 3));
  return { vertices, offsets };
};

const made = new WeakMap<CharacterKit, { faces: Map<Ancestry, Face>; shapes: Map<string, SparseShape> }>();

/** One of the shapes above as one ancestry has it, or null if there is none by that name. Worked out once and kept. */
export const madeShape = (kit: CharacterKit, name: string, ancestry: Ancestry): SparseShape | null => {
  const making = MAKING.get(name);
  if (!making) return null;
  let known = made.get(kit);
  if (!known) made.set(kit, known = { faces: new Map(), shapes: new Map() });
  const key = `${name} ${ancestry}`;
  let shape = known.shapes.get(key);
  if (!shape) {
    let face = known.faces.get(ancestry);
    if (!face) known.faces.set(ancestry, face = readFace(kit, ancestry));
    shape = rightShape(kit, makeShape(kit, face, ancestry, making));
    known.shapes.set(key, shape);
  }
  return shape;
};

/** What a shape of speech is a mix of, or null for any other. */
export const speechMix = (name: string): FaceMix | null => SPEECH.get(name) ?? null;

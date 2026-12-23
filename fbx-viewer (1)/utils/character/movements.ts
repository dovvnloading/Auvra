import type { BodyMacros } from './body';
import type { FaceMix } from './expressions';
import type { Pose } from './pose';
import { KIT_METRES, type CharacterSkeleton } from './skeleton';
import { dot, minus, type Vector } from './vectors';

/**
 * MOVEMENTS
 *
 * What a character does on the stage and in its saved model besides standing still: breathing and shifting its weight,
 * walking, running, talking. Each is worked out from the character itself, so long legs take long steps, the old take
 * short ones and heavy people walk wider. Feet are placed on the floor first and the legs follow from there, so that a
 * foot that is down stays where it is. Every movement comes round to where it began. Lengths are the kit's decimetres.
 */

/** What of a character its movements are fitted to. */
export interface Build {
  /** Where its joints are, standing as made: the hips' middle, and of the left side the hip, the ankle and the ball of the foot. */
  hips: Vector;
  hip: Vector;
  ankle: Vector;
  ball: Vector;
  thigh: number;
  shin: number;
  /** How high the floor is under it. */
  floor: number;
  /** 0 to 1 each. */
  old: number;
  heavy: number;
  female: number;
}

const share = (value: number): number => Math.min(1, Math.max(0, value));

/** `floor` is the height of the lowest place of the character or anything it wears, standing as made. */
export const buildOf = (macros: BodyMacros, { joints }: CharacterSkeleton, floor: number): Build => {
  const at = (name: string): Vector => joints.find((joint) => joint.name === name)!.position.map((value) => value / KIT_METRES) as Vector;
  const [hip, knee, ankle] = [at('LeftUpLeg'), at('LeftLeg'), at('LeftFoot')];
  return {
    hips: at('Hips'), hip, ankle, ball: at('LeftToeBase'), thigh: Math.hypot(...minus(knee, hip)), shin: Math.hypot(...minus(ankle, knee)), floor,
    old: share(macros.age * 2 - 1), heavy: share(macros.weight * 1.6 - 0.8), female: share(1 - macros.gender),
  };
};

/** What a character does at one moment. */
export interface Moment {
  pose: Pose;
  face?: FaceMix;
  /** Degrees its eyes are turned to its left and up, where the movement has them look somewhere. */
  gaze?: readonly [number, number];
}

export interface Movement {
  id: string;
  label: string;
  /** How long it takes to come round, in seconds. */
  seconds: (build: Build) => number;
  /** What it does so far into its round, 0 to 1. */
  at: (build: Build, phase: number) => Moment;
  /** How fast the floor goes by under it, in metres a second. */
  pace?: (build: Build) => number;
}

const TURN = Math.PI * 2;
const RADIANS = Math.PI / 180;
const wave = (phase: number, offset = 0): number => Math.cos(TURN * (phase - offset));
const wrapped = (phase: number): number => phase - Math.floor(phase);
const smooth = (value: number): number => { const at = share(value); return at * at * (3 - 2 * at); };

/** A smooth line through values at phases, going round: `keys` are in the order of their phases, from 0 up to 1. */
const round = (keys: readonly (readonly [phase: number, value: number])[]) => {
  const count = keys.length;
  const key = (at: number): readonly [number, number] => {
    const turns = Math.floor(at / count);
    const [phase, value] = keys[at - turns * count];
    return [phase + turns, value];
  };
  /** How steeply it goes through a key: as from the key before to the one after, and level at a peak or a dip. */
  const slope = (at: number): number => {
    const [[p0, v0], [p1, v1], [p2, v2]] = [key(at - 1), key(at), key(at + 1)];
    const [before, after] = [(v1 - v0) / (p1 - p0), (v2 - v1) / (p2 - p1)];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  return (phase: number): number => {
    const at = wrapped(phase);
    let next = keys.findIndex(([when]) => when > at);
    if (next < 0) next = count;
    const [[p0, v0], [p1, v1]] = [key(next - 1), key(next)];
    const span = p1 - p0;
    const t = (at - p0) / span;
    const [t2, t3] = [t * t, t * t * t];
    return v0 * (2 * t3 - 3 * t2 + 1) + slope(next - 1) * span * (t3 - 2 * t2 + t) + v1 * (3 * t2 - 2 * t3) + slope(next) * span * (t3 - t2);
  };
};

type Turn = readonly [number, number, number];

/** A direction turned as Pose's turns are: by its lean, then its nod, then its turn. */
const turnedBy = ([x, y, z]: Vector, [nod, turn, lean]: Turn): Vector => {
  const [sinL, cosL] = [Math.sin(-lean * RADIANS), Math.cos(-lean * RADIANS)];
  [x, y] = [x * cosL - y * sinL, x * sinL + y * cosL];
  const [sinN, cosN] = [Math.sin(nod * RADIANS), Math.cos(nod * RADIANS)];
  [y, z] = [y * cosN - z * sinN, y * sinN + z * cosN];
  const [sinT, cosT] = [Math.sin(turn * RADIANS), Math.cos(turn * RADIANS)];
  return [x * cosT + z * sinT, y, z * cosT - x * sinT];
};

/** Where one foot is: its ankle from the middle between the feet on the floor, to its own side, up and forward; how far its front is lifted, in degrees, and its toes; and how far they point outward. */
interface Foot { side: number; up: number; forward: number; pitch: number; toes: number; out: number }

type LegPose = Exclude<NonNullable<Pose['legs']>, { left: unknown }>;

/** The way a leg goes to have its foot there, for hips moved and turned as they are. The nearest it can reach, if that is too far. */
const legTo = (build: Build, foot: Foot, side: 1 | -1, shift: Vector, hips: Turn): LegPose => {
  const from = turnedBy([(build.hip[0] - build.hips[0]) * side, build.hip[1] - build.hips[1], build.hip[2] - build.hips[2]], hips);
  // Seen from its own side, so that both legs are worked out as the left.
  const hip: Vector = [(build.hips[0] + shift[0] + from[0]) * side, build.hips[1] + shift[1] + from[1], build.hips[2] + shift[2] + from[2]];
  const ankle: Vector = [foot.side, build.floor + foot.up, build.ankle[2] + foot.forward];
  const { thigh, shin } = build;
  const way = minus(ankle, hip);
  const whole = Math.hypot(...way);
  const reach = Math.min(whole, (thigh + shin) * 0.9985);
  const along = way.map((value) => value / whole) as Vector;
  const upTo = (thigh * thigh - shin * shin + reach * reach) / (2 * reach);
  const bend = Math.sqrt(Math.max(0, thigh * thigh - upTo * upTo));
  // The knee points where the toes do.
  const front: Vector = [Math.sin(foot.out * RADIANS), 0, Math.cos(foot.out * RADIANS)];
  const across = dot(front, along);
  const square = front.map((value, axis) => value - along[axis] * across) as Vector;
  const size = Math.hypot(...square) || 1;
  const knee = along.map((value, axis) => value * upTo + (square[axis] / size) * bend) as Vector;
  const end = along.map((value) => value * reach) as Vector;
  return { thigh: knee, shin: minus(end, knee), step: { out: foot.out, lift: foot.pitch, toes: foot.toes } };
};

/** Where an ankle is over a foot that is down, its toes lifted by `pitch` or its heel if that is below 0: how high, and how far ahead of where it is with the foot flat. */
const rolled = (build: Build, pitch: number): { up: number; forward: number } => {
  const high = build.ankle[1] - build.floor;
  // It rolls over the back of the heel, on the floor, and over the joint at the ball, whose toes stay down.
  const [ahead, over] = pitch > 0 ? [-HEEL * high, high] : [build.ball[2] - build.ankle[2], build.ankle[1] - build.ball[1]];
  const [sin, cos] = [Math.sin(pitch * RADIANS), Math.cos(pitch * RADIANS)];
  return { up: high - over + over * cos - ahead * sin, forward: ahead - ahead * cos - over * sin };
};

/** How far behind the ankle a heel meets the floor, against how high the ankle is. */
const HEEL = 0.48;

/** One step after another: how each foot goes, and how fast. */
interface Gait {
  /** The part of its round a foot is down for. */
  down: number;
  /** How far the toes are lifted, by phase from when the foot comes down. */
  pitch: (phase: number) => number;
  /** How far ahead of the hips a foot comes down. */
  ahead: number;
  /** How far the floor goes by in one round. */
  stride: number;
  /** How high an ankle is on its way forward, over how high it is when flat, and how far along that way it is, by the part of the way gone. */
  lifted: (gone: number) => number;
  /** How far from the middle a foot comes down, and how far its toes point out. */
  side: number;
  out: number;
}

/** Where a foot is in a gait, `phase` from when it came down. */
const footOf = (build: Build, gait: Gait, phase: number): Foot => {
  const at = wrapped(phase);
  const pitch = gait.pitch(at);
  const flatAt = (when: number) => gait.ahead - gait.stride * when;
  const place = (when: number) => {
    const roll = rolled(build, gait.pitch(when));
    return { up: roll.up, forward: flatAt(when) + roll.forward };
  };
  // Toes stay on the floor as the heel comes off it.
  if (at <= gait.down) return { side: gait.side, out: gait.out, pitch, toes: Math.max(0, pitch), ...place(at) };
  // Off the floor: from where it left it to where it comes down, taking its speed from both.
  const span = 1 - gait.down;
  const t = (at - gait.down) / span;
  const step = 0.004;
  const [left, leaves, comes, after] = [gait.down - step, gait.down, 0, step].map(place);
  const [t2, t3] = [t * t, t * t * t];
  const between = (a: number, va: number, b: number, vb: number) => a * (2 * t3 - 3 * t2 + 1) + va * span * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + vb * span * (t3 - t2);
  const forward = between(leaves.forward, (leaves.forward - left.forward) / step, comes.forward, (after.forward - comes.forward) / step);
  const up = between(leaves.up, 0, comes.up, 0) + gait.lifted(t);
  return { side: gait.side, out: gait.out, pitch, toes: pitch < 0 ? pitch * 0.45 * smooth(t * 2.5) : pitch, up, forward };
};

const LEG_FOR_PACE = 8.4;

/** How a character walks: steps as long as its legs make easy, shorter and wider with age and weight. */
const walkOf = (build: Build) => {
  const leg = build.thigh + build.shin;
  const seconds = 1.08 * Math.sqrt(leg / LEG_FOR_PACE) * (1 + 0.12 * build.old + 0.06 * build.heavy);
  const stride = leg * 1.56 * (1 - 0.3 * build.old - 0.12 * build.heavy);
  const lively = 1 - 0.35 * build.old;
  const gait: Gait = {
    down: 0.62, stride, ahead: stride * 0.292, side: 0.62 + 0.4 * build.heavy + 0.16 * build.old - 0.14 * build.female, out: 7 + 5 * build.old + 3 * build.heavy - 2 * build.female,
    pitch: round([[0, 20 * lively], [0.075, 1], [0.12, 0], [0.36, 0], [0.46, -9], [0.56, -34 * lively], [0.625, -55 * lively], [0.72, -40 * lively], [0.84, -4], [0.93, 17 * lively]]),
    lifted: (gone) => 0.34 * lively * Math.sin(Math.PI * gone) ** 2 - 0.1 * Math.sin(TURN * share(gone)) * share(gone),
  };
  return { gait, seconds, stride };
};

const armsOf = (left: { swing: number; elbow: number; out: number }, right: { swing: number; elbow: number; out: number }, curl: number): NonNullable<Pose['arms']> => {
  const arm = ({ swing, elbow, out }: { swing: number; elbow: number; out: number }) => {
    const way = (angle: number, side: number): Vector => [side, -Math.cos(angle * RADIANS), Math.sin(angle * RADIANS)];
    return { upper: way(swing, out), fore: way(swing + elbow, out * 0.42), hand: way(swing + elbow * 0.9 - 3, out * 0.12), curl };
  };
  return { left: arm(left), right: arm(right) };
};

const added = (a: Turn, b: Turn): Turn => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Legs that have both feet where they are to be. */
const legsTo = (build: Build, left: Foot, right: Foot, shift: Vector, hips: Turn): NonNullable<Pose['legs']> => ({ left: legTo(build, left, 1, shift, hips), right: legTo(build, right, -1, shift, hips) });

const walk: Movement = {
  id: 'walking', label: 'Walking',
  seconds: (build) => walkOf(build).seconds,
  pace: (build) => { const { stride, seconds } = walkOf(build); return (stride * KIT_METRES) / seconds; },
  at: (build, phase) => {
    const { gait } = walkOf(build);
    const lively = 1 - 0.4 * build.old;
    // The side that steps forward goes with its foot, and drops while that foot is off the floor.
    const sway = 3 + 2.2 * build.female;
    const hips: Turn = [2 + 2 * build.old, -5.5 * lively * wave(phase, 0.02), -sway * wave(phase, 0.2)];
    const chest = 4.5 * lively * wave(phase, 0.04);
    const back: Turn = [2 + 13 * build.old, chest - hips[1], -hips[2] * 0.92];
    const head: Turn = [-3 - 10 * build.old + 0.8 * wave(phase * 2, 0.1), -chest * 0.85, 0.3 * wave(phase, 0.25)];
    const shift: Vector = [(0.16 + 0.1 * build.heavy) * wave(phase, 0.3), -0.36 - 0.1 * build.old - 0.17 * wave(phase * 2, 0.02), 0.08];
    const swing = (at: number) => ({ swing: -4 + 20 * lively * wave(at), elbow: 21 + 12 * lively * wave(at, 0.08) + 14 * build.old, out: 0.2 + 0.16 * build.heavy });
    return {
      pose: {
        id: 'walking', label: 'Walking', floor: build.floor, hips, back, head, shift,
        arms: armsOf(swing(phase + 0.5), swing(phase), 0.3 + 0.04 * wave(phase)),
        legs: legsTo(build, footOf(build, gait, phase), footOf(build, gait, phase + 0.5), shift, hips),
      },
    };
  },
};

const runOf = (build: Build) => {
  const leg = build.thigh + build.shin;
  const seconds = 0.7 * Math.sqrt(leg / LEG_FOR_PACE) * (1 + 0.1 * build.old + 0.05 * build.heavy);
  const stride = leg * 2.6 * (1 - 0.35 * build.old - 0.18 * build.heavy);
  const lively = 1 - 0.4 * build.old - 0.15 * build.heavy;
  const gait: Gait = {
    down: 0.36, stride, ahead: stride * 0.145, side: 0.42 + 0.3 * build.heavy - 0.08 * build.female, out: 5,
    pitch: round([[0, 9], [0.05, 1], [0.09, 0], [0.17, 0], [0.27, -22], [0.36, -58 * lively], [0.5, -78 * lively], [0.64, -58 * lively], [0.8, -8], [0.92, 10]]),
    lifted: (gone) => 3.5 * lively * Math.sin(Math.PI * share(gone * 1.06)) ** 1.5 * (1 - 0.42 * gone),
  };
  return { gait, seconds, stride };
};

const run: Movement = {
  id: 'running', label: 'Running',
  seconds: (build) => runOf(build).seconds,
  pace: (build) => { const { stride, seconds } = runOf(build); return (stride * KIT_METRES) / seconds; },
  at: (build, phase) => {
    const { gait } = runOf(build);
    const lively = 1 - 0.35 * build.old;
    const hips: Turn = [9, -8 * lively * wave(phase, 0.02), -4 * wave(phase, 0.14)];
    const chest = 9 * lively * wave(phase, 0.03);
    const back: Turn = [9 + 6 * build.old, chest - hips[1], -hips[2] * 0.9];
    const head: Turn = [-14 - 5 * build.old + 1.2 * wave(phase * 2, 0.2), -chest * 0.9, 0];
    // Lowest over the foot that is down, highest between steps.
    const shift: Vector = [0.12 * wave(phase, 0.17), -0.5 - 0.38 * lively * wave(phase * 2, 0.34), 0.15];
    const swing = (at: number) => ({ swing: -14 + 36 * lively * wave(at), elbow: 97 + 13 * wave(at, 0.05), out: 0.26 + 0.14 * build.heavy });
    return {
      pose: {
        id: 'running', label: 'Running', floor: build.floor, hips, back, head, shift,
        arms: armsOf(swing(phase + 0.5), swing(phase), 0.62),
        legs: legsTo(build, footOf(build, gait, phase), footOf(build, gait, phase + 0.5), shift, hips),
      },
      face: { jawOpen: 0.12 },
    };
  },
};

/** Goes from one value to the next at given moments of a round, each time over `takes` of it, and stays there till the next. */
const stays = (stops: readonly (readonly [when: number, value: number])[], takes: number) => (phase: number): number => {
  const at = wrapped(phase);
  let value = stops[stops.length - 1][1];
  for (const [when, next] of stops) value += (next - value) * smooth((at - when) / takes);
  return value;
};

/** How many breaths it takes in one round of standing: four seconds each. */
const STANDING_SECONDS = 16;
const BREATHS = 4;
/** In takes less long than out, with a rest after. */
const breath = round([[0, 0], [0.38, 1], [0.48, 0.97], [0.88, 0.04]]);

/** A pose with its chest filled: 0 for breathed out, 1 for in. */
export const breathing = (pose: Pose, filled: number): Pose => {
  const lift = 1.7 * filled;
  const raised = <T extends { lift?: number }>(arm: T): T => ({ ...arm, lift: (arm.lift ?? 0) + lift });
  const { arms } = pose;
  return {
    ...pose,
    back: added(pose.back ?? [0, 0, 0], [-1.7 * filled, 0, 0]),
    head: added(pose.head ?? [0, 0, 0], [1.3 * filled, 0, 0]),
    arms: arms && ('left' in arms ? { left: raised(arms.left), right: raised(arms.right) } : raised(arms)),
  };
};

/** How full a chest is so many seconds in. */
export const breathAt = (seconds: number): number => breath((seconds * BREATHS) / STANDING_SECONDS);

/** Which leg it stands on: 1 the left, -1 the right. */
const leansOn = stays([[0.04, 1], [0.42, -0.85], [0.8, 0.12]], 0.09);

/** Standing at ease with the weight on one leg or the other, and the arms hanging. */
const standing = (build: Build, phase: number, weight = leansOn(phase)): Pose => {
  const drift = 0.5 * wave(phase * 3, 0.1) + 0.5 * wave(phase * 5, 0.37);
  const hips: Turn = [0.6 + 3 * build.old, -3.5 * weight + 0.5 * drift, -3.6 * weight];
  const back: Turn = [1 + 12 * build.old, 2.5 * weight, 4.4 * weight + 0.3 * drift];
  const head: Turn = [-1 - 10 * build.old, 1.5 * weight, -1.2 * weight];
  const shift: Vector = [0.62 * weight + 0.04 * drift, -0.13 - 0.1 * Math.abs(weight) - 0.08 * build.old, -0.05 + 0.05 * drift];
  const apart = 1.32 + 0.35 * build.heavy - 0.2 * build.female;
  /** A foot that carries less goes out and ahead a little, once and for all: it does not slide as the weight comes and goes. */
  const foot = (ahead: number, out: number): Foot => ({ side: apart, up: build.ankle[1] - build.floor, forward: ahead, pitch: 0, toes: 0, out });
  const hang = (side: number, offset: number) => ({ swing: -2 + 0.9 * wave(phase * 3, offset) + 2 * side * weight, elbow: 15 + 1.6 * wave(phase * 2, offset) + 12 * build.old, out: 0.22 + 0.15 * build.heavy - 0.03 * side * weight });
  const pose: Pose = {
    id: 'waiting', label: 'Waiting', floor: build.floor, hips, back, head, shift,
    arms: armsOf(hang(1, 0.2), hang(-1, 0.55), 0.3 + 0.05 * wave(phase * 2, 0.3)),
    legs: legsTo(build, foot(0.1, 9), foot(0.32, 14), shift, hips),
  };
  return breathing(pose, breath(phase * BREATHS));
};

const stand: Movement = { id: 'waiting', label: 'Waiting', seconds: () => STANDING_SECONDS, at: (build, phase) => ({ pose: standing(build, phase) }) };

/** Where it looks, in degrees to its left and up; the eyes go first and the head comes after. */
const lookSide = [[0.03, 38], [0.2, 10], [0.36, -42], [0.52, -24], [0.66, 0], [0.85, 0]] as const;
const lookUp = [[0.03, 4], [0.2, -14], [0.36, 2], [0.52, 12], [0.66, 0], [0.85, 0]] as const;

const look: Movement = {
  id: 'looking', label: 'Looking round',
  seconds: () => STANDING_SECONDS,
  at: (build, phase) => {
    const pose = standing(build, phase);
    const [side, up] = [stays(lookSide, 0.055)(phase), stays(lookUp, 0.055)(phase)];
    const [seen, seenUp] = [stays(lookSide, 0.018)(phase), stays(lookUp, 0.018)(phase)];
    const held = 0.72;
    const keep = (value: number, most: number) => Math.max(-most, Math.min(most, value));
    return {
      pose: { ...pose, back: added(pose.back!, [0, side * 0.2, 0]), head: added(pose.head!, [-up * held, side * held, side * 0.06]) },
      gaze: [keep(seen - side * (held + 0.2), 28), keep(seenUp - up * held, 16)],
    };
  },
};

/** Mouths of speech, by the shapes speech is made with (faceShapes.ts), none held as hard as it can be. */
const MOUTHS = {
  ah: { viseme_aa: 0.92 },
  eh: { viseme_E: 0.9 },
  ee: { viseme_I: 0.9 },
  oh: { viseme_O: 0.9 },
  oo: { viseme_U: 0.95 },
  mm: { viseme_PP: 0.8 },
  ff: { viseme_FF: 0.85 },
  ss: { viseme_SS: 0.75 },
  rest: {},
} as const satisfies Record<string, FaceMix>;

/** What is said: how long each sound takes, in hundredths of a second. It means nothing. */
const SPEECH: readonly (readonly [keyof typeof MOUTHS, number])[] = [
  ['rest', 26], ['ss', 9], ['oh', 17], ['mm', 8], ['eh', 11], ['ss', 7], ['ah', 19], ['ff', 9], ['ee', 13], ['mm', 9], ['oo', 16], ['ss', 8], ['eh', 12], ['rest', 34],
  ['ah', 21], ['mm', 9], ['ee', 12], ['ss', 8], ['oh', 18], ['eh', 9], ['ff', 9], ['ah', 15], ['mm', 9], ['eh', 11], ['ss', 7], ['oo', 14], ['ee', 12], ['ss', 8], ['ah', 24], ['rest', 48],
  ['mm', 11], ['ee', 14], ['ss', 8], ['eh', 11], ['oh', 17], ['ff', 8], ['eh', 10], ['ah', 17], ['ss', 8], ['oo', 14], ['mm', 9], ['ah', 13], ['ee', 16], ['rest', 40],
  ['oh', 19], ['ss', 8], ['ah', 15], ['mm', 9], ['eh', 11], ['ee', 13], ['ff', 9], ['oh', 20], ['rest', 52],
];
const SPEECH_LENGTH = SPEECH.reduce((sum, [, length]) => sum + length, 0);
const SPEECH_STARTS = SPEECH.map((_, at) => SPEECH.slice(0, at).reduce((sum, [, length]) => sum + length, 0));
/** Each sound runs into the next over this long, in hundredths of a second: nobody's mouth stops at each. */
const RUNS_INTO = 9;

const speechAt = (phase: number): { face: FaceMix; loud: number } => {
  const now = wrapped(phase) * SPEECH_LENGTH;
  const face: Record<string, number> = {};
  let loud = 0;
  SPEECH.forEach(([mouth, length], at) => {
    // The first follows the last.
    for (const turn of [-SPEECH_LENGTH, 0, SPEECH_LENGTH]) {
      const start = SPEECH_STARTS[at] + turn;
      const amount = smooth((now - start) / RUNS_INTO + 0.5) - smooth((now - start - length) / RUNS_INTO + 0.5);
      if (amount <= 0) continue;
      for (const [id, value] of Object.entries(MOUTHS[mouth])) face[id] = (face[id] ?? 0) + value * amount;
      if (mouth !== 'rest') loud += amount;
    }
  });
  return { face, loud };
};

/** How far a raised hand is turned, its palm half up, in degrees. */
const TWIST = -60;
/** How far each forearm is raised while it talks, 0 to 1, and how far open that hand is. */
const LEFT_SAYS = [[0.03, 0.75], [0.12, 0.4], [0.2, 0.9], [0.3, 0], [0.58, 0.55], [0.66, 0.85], [0.76, 0], [0.95, 0]] as const;
const RIGHT_SAYS = [[0.05, 0.3], [0.24, 0], [0.33, 0.95], [0.41, 0.6], [0.48, 1], [0.57, 0.25], [0.8, 0.8], [0.88, 0.5], [0.96, 0]] as const;

const talk: Movement = {
  id: 'talking', label: 'Talking',
  seconds: () => SPEECH_LENGTH / 100,
  at: (build, phase) => {
    const pose = standing(build, phase, stays([[0.1, 0.8], [0.55, -0.7], [0.92, 0.2]], 0.1)(phase));
    const { face, loud } = speechAt(phase);
    const [left, right] = [stays(LEFT_SAYS, 0.045)(phase), stays(RIGHT_SAYS, 0.045)(phase)];
    const beat = 0.5 + 0.5 * wave(phase * 23, 0.2);
    const arm = (raised: number, at: 'left' | 'right') => {
      const rest = (pose.arms as Record<'left' | 'right', { upper: Vector; fore: Vector; hand?: Vector; lift?: number }>)[at];
      const mix = (a: readonly number[], b: readonly number[]) => a.map((value, axis) => value / Math.hypot(...a) * (1 - raised) + (b[axis] / Math.hypot(...b)) * raised) as Vector;
      const bob = 0.1 * beat * loud * raised;
      return { ...rest, upper: mix(rest.upper, [0.3, -1, 0.1]), fore: mix(rest.fore, [0.02, 0.3 + bob, 1]), hand: mix(rest.hand ?? rest.fore, [0.16, 0.42 + 1.8 * bob, 1]), twist: TWIST * raised, curl: 0.3 - 0.1 * raised };
    };
    const nod = 2.6 * loud * wave(phase * 11, 0.3) + 1.4 * loud * wave(phase * 23, 0.1);
    const brows = 0.32 * smooth(1.4 * loud * wave(phase * 7, 0.15));
    return {
      pose: { ...pose, arms: { left: arm(left, 'left'), right: arm(right, 'right') }, back: added(pose.back!, [1.2 * (left + right), 3 * (left - right), 0]), head: added(pose.head!, [nod, 4 * wave(phase * 5, 0.22), 2.4 * wave(phase * 3, 0.4)]) },
      face: { ...face, browInnerUp: brows, browOuterUpLeft: brows, browOuterUpRight: brows },
    };
  },
};

export const MOVEMENTS: readonly Movement[] = [stand, look, talk, walk, run];

/** Someone standing who does with head and face what is given for each moment, in seconds. `looks` is whether that has its eyes look somewhere. */
export const performing = ({ id, label, seconds, looks, face, head }: {
  id: string; label: string; seconds: number; looks: boolean; face: (seconds: number) => FaceMix; head: (seconds: number) => Turn;
}): Movement => ({
  id, label,
  seconds: () => seconds,
  at: (build, phase) => {
    const now = phase * seconds;
    // Its breath goes as far as the middle and back again, so that it ends as it began.
    const pose = standing(build, (seconds / 2 - Math.abs(now - seconds / 2)) / STANDING_SECONDS);
    return { pose: { ...pose, head: added(pose.head!, head(now)) }, face: face(now), ...(looks ? { gaze: [0, 0] } : {}) };
  },
});

export const movementNamed = (id: string): Movement | undefined => MOVEMENTS.find((movement) => movement.id === id);

import { NO_FANTASY, type Fantasy, type FantasyEars, type FantasyHorns, type FantasyTusks } from './fantasy';
import type { CharacterKit, KitItem, KitSlider, SparseShape } from './kit';
import { madeShape, speechMix, type Ancestry } from './faceShapes';
import { faceShape, keepTongueIn } from './mouth';
import { NO_PIERCINGS, type Piercings } from './piercings';
import { partLips } from './claws';
import { hornRootsKey, raiseHornRoots } from './horns';
import { earsKey, pointEars } from './pointedEars';
import { addSculpt, unpackSculpt } from './sculpt';
import { stretchKey, stretchLobes } from './stretchedLobes';

/**
 * How a body is shaped: a few broad settings (the "macros": gender, age, build, height, ancestry)
 * that each blend between a handful of stored whole-body shapes, and detail sliders that each move
 * one part (nose width, jaw, shoulders). Every setting runs from 0 to 1 and a detail from -1 to 1,
 * with 0.5 and 0 the average.
 */
export interface BodyMacros {
  /** 0 female, 1 male. */
  gender: number;
  /** 0 a baby, 0.1875 eleven years old, 0.5 twenty-five, 1 ninety. */
  age: number;
  muscle: number;
  weight: number;
  height: number;
  /** Below 0.5 less usual proportions, above it more classically ideal ones. */
  proportions: number;
  cupSize: number;
  firmness: number;
  /** Shares of the three ancestries the body blends: only their sizes against each other count. */
  african: number;
  asian: number;
  caucasian: number;
}

export const DEFAULT_MACROS: Readonly<BodyMacros> = {
  gender: 0.5,
  age: 0.5,
  muscle: 0.5,
  weight: 0.5,
  height: 0.5,
  proportions: 0.5,
  cupSize: 0.5,
  firmness: 0.5,
  african: 1 / 3,
  asian: 1 / 3,
  caucasian: 1 / 3,
};

/** Detail slider values by slider id, -1 to 1; a one-way slider runs 0 to 1. Missing means 0. */
export type BodyDetails = Readonly<Record<string, number>>;

/** How far the two sides of a body are from alike, by slider id: so much is added to the slider's value on the character's left and taken off it on the right. */
export type Uneven = Readonly<Record<string, number>>;
export const NO_UNEVEN: Uneven = {};

/** What a character's shape is made of beyond its settings alike for both sides. */
export interface OwnShape {
  /** Ears drawn out to a point (pointedEars.ts), skin drawn up round horns (horns.ts) and lips parted round tusks (claws.ts). */
  fantasy?: Pick<Fantasy, 'ears' | 'horns' | 'tusks'>;
  uneven: Uneven;
  /** What has been sculpted by hand (sculpt.ts). */
  sculpt: string | null;
}
export const NO_OWN_SHAPE: OwnShape = { uneven: NO_UNEVEN, sculpt: null };

/** Ages at the four stored ages, in years: a baby, a child, a young adult and an old one. */
const AGE_STOPS = [0, 0.1875, 0.5, 1] as const;
const AGE_YEARS = [1, 11, 25, 90] as const;

/** The setting for an age in years, and back. */
export const ageSetting = (years: number): number => {
  if (years <= AGE_YEARS[0]) return 0;
  for (let at = 1; at < AGE_YEARS.length; at += 1) {
    if (years <= AGE_YEARS[at]) {
      const share = (years - AGE_YEARS[at - 1]) / (AGE_YEARS[at] - AGE_YEARS[at - 1]);
      return AGE_STOPS[at - 1] + share * (AGE_STOPS[at] - AGE_STOPS[at - 1]);
    }
  }
  return 1;
};

export const ageInYears = (setting: number): number => {
  const value = Math.min(1, Math.max(0, setting));
  for (let at = 1; at < AGE_STOPS.length; at += 1) {
    if (value <= AGE_STOPS[at]) {
      const share = (value - AGE_STOPS[at - 1]) / (AGE_STOPS[at] - AGE_STOPS[at - 1]);
      return AGE_YEARS[at - 1] + share * (AGE_YEARS[at] - AGE_YEARS[at - 1]);
    }
  }
  return AGE_YEARS[AGE_YEARS.length - 1];
};

type Blend = readonly (readonly [string, number])[];

/** How much of each stored stop a value between them takes: the two stops either side share it. */
const between = (value: number, names: readonly string[], stops: readonly number[]): Blend => {
  const clamped = Math.min(stops[stops.length - 1], Math.max(stops[0], value));
  for (let at = 1; at < stops.length; at += 1) {
    if (clamped <= stops[at]) {
      const share = (clamped - stops[at - 1]) / (stops[at] - stops[at - 1]);
      const pairs: [string, number][] = [[names[at - 1], 1 - share], [names[at], share]];
      return pairs.filter(([, weight]) => weight > 0);
    }
  }
  return [[names[names.length - 1], 1]];
};

/** A setting stored only at its ends, with nothing to add at its middle. */
const ends = (value: number, low: string, high: string): Blend => {
  const clamped = Math.min(1, Math.max(0, value));
  if (clamped < 0.5) return [[low, 1 - clamped * 2]];
  if (clamped > 0.5) return [[high, clamped * 2 - 1]];
  return [];
};

const THREE_STOPS = [0, 0.5, 1] as const;

/** Every combination of one entry from each blend, its name joined by "-" and its weight the product. */
const combine = (blends: readonly Blend[]): Blend => {
  let out: [string, number][] = [['', 1]];
  for (const blend of blends) {
    const next: [string, number][] = [];
    for (const [name, weight] of out) {
      for (const [part, share] of blend) next.push([name ? `${name}-${part}` : part, weight * share]);
    }
    out = next;
  }
  return out;
};

/** The stored shapes the macros call for, and how much of each. */
export const macroShapeWeights = (kit: CharacterKit, macros: BodyMacros): Map<number, number> => {
  const weights = new Map<number, number>();
  const add = (name: string, weight: number) => {
    if (!(weight > 1e-6)) return;
    // Not every combination is stored (no proportions for a baby, no breast shapes for a male body,
    // nothing at an average cup and firmness): those add nothing.
    const index = kit.shapeNamed(name);
    if (index !== undefined) weights.set(index, (weights.get(index) ?? 0) + weight);
  };
  const gender = between(macros.gender, ['female', 'male'], [0, 1]);
  const age = between(macros.age, ['baby', 'child', 'young', 'old'], AGE_STOPS);
  const muscle = between(macros.muscle, ['minmuscle', 'averagemuscle', 'maxmuscle'], THREE_STOPS);
  const weight = between(macros.weight, ['minweight', 'averageweight', 'maxweight'], THREE_STOPS);
  const build = combine([gender, age, muscle, weight]);

  const shares = [Math.max(0, macros.african), Math.max(0, macros.asian), Math.max(0, macros.caucasian)];
  const total = shares[0] + shares[1] + shares[2];
  const ancestry: Blend = total > 0
    ? ([['african', shares[0] / total], ['asian', shares[1] / total], ['caucasian', shares[2] / total]] as const).filter(([, share]) => share > 0)
    : [['african', 1 / 3], ['asian', 1 / 3], ['caucasian', 1 / 3]];
  for (const [name, share] of combine([ancestry, gender, age])) add(`macrodetails/${name}`, share);
  for (const [name, share] of build) add(`macrodetails/universal-${name}`, share);
  for (const [name, share] of combine([build, ends(macros.proportions, 'uncommonproportions', 'idealproportions')])) add(`macrodetails/proportions/${name}`, share);
  for (const [name, share] of combine([build, ends(macros.height, 'minheight', 'maxheight')])) add(`macrodetails/height/${name}`, share);
  const cup = between(macros.cupSize, ['mincup', 'averagecup', 'maxcup'], THREE_STOPS);
  const firmness = between(macros.firmness, ['minfirmness', 'averagefirmness', 'maxfirmness'], THREE_STOPS);
  for (const [name, share] of combine([build, cup, firmness])) add(`breast/${name}`, share);
  return weights;
};

/** Whether a slider runs only one way, from 0 to 1. */
export const isOneWay = (slider: KitSlider): boolean => slider.less === undefined && slider.left === undefined;

/** The stored shapes the detail sliders call for, and how much of each. Sided sliders move both sides alike. */
export const detailShapeWeights = (kit: CharacterKit, details: BodyDetails): Map<number, number> => {
  const weights = new Map<number, number>();
  const add = (index: number | undefined, weight: number) => {
    if (index === undefined || !(weight > 1e-6)) return;
    weights.set(index, (weights.get(index) ?? 0) + weight);
  };
  for (const slider of kit.sliders) {
    const raw = details[slider.id];
    if (!raw) continue;
    const value = Math.min(1, Math.max(isOneWay(slider) ? 0 : -1, raw));
    for (const ends of slider.left ? [slider.left, slider.right!] : [slider]) {
      if (value < 0) add(ends.less, -value);
      else add(ends.more, value);
    }
  }
  return weights;
};

/** A slider's values on the character's left and right. */
export const sidesOf = (slider: KitSlider, details: BodyDetails, uneven: Uneven): [left: number, right: number] => {
  const [value, by, least] = [details[slider.id] ?? 0, uneven[slider.id] ?? 0, isOneWay(slider) ? 0 : -1];
  return [value + by, value - by].map((side) => Math.min(1, Math.max(least, side))) as [number, number];
};

/** The setting of a slider, and how uneven it is, for a value on each side. */
export const fromSides = (left: number, right: number): { value: number; by: number } => {
  const tidy = (value: number) => Math.round(value * 1e4) / 1e4;
  return { value: tidy((left + right) / 2), by: tidy((left - right) / 2) };
};

/** Skin this near the middle of the body, in decimetres, is of both sides. */
const MIDDLE = 0.03;
/** A shape that moves the middle of the body farther than this cannot be of one side alone: it would tear the two apart. */
const MOST_AT_MIDDLE = 0.12;

/** For each slider, how far from the middle its two sides go over into each other; null for one whose sides are always alike. */
const seams = new WeakMap<CharacterKit, Map<string, number | null>>();
const seamOf = (kit: CharacterKit, slider: KitSlider): number | null => {
  if (slider.left) return 0;
  let known = seams.get(kit);
  if (!known) seams.set(kit, known = new Map());
  let seam = known.get(slider.id);
  if (seam === undefined) {
    let [across, along] = [0, 0];
    for (const index of [slider.more, slider.less]) {
      if (index === undefined) continue;
      const { vertices, offsets } = kit.shape(index);
      vertices.forEach((vertex, at) => {
        if (vertex >= kit.bodyVertexCount || Math.abs(kit.basePositions[vertex * 3]) > MIDDLE) return;
        across = Math.max(across, Math.abs(offsets[at * 3]));
        along = Math.max(along, Math.hypot(offsets[at * 3 + 1], offsets[at * 3 + 2]));
      });
    }
    // What moves the middle to one side is of neither.
    seam = slider.group === 'asym' || across > MIDDLE || along > MOST_AT_MIDDLE ? null : Math.max(0.08, along * 2.5);
    known.set(slider.id, seam);
  }
  return seam;
};

/** Whether a slider can be set differently on the left and the right. */
export const canDiffer = (kit: CharacterKit, slider: KitSlider): boolean => seamOf(kit, slider) !== null;

/** Adds what sliders do on one side more than on the other. */
export const addUneven = (kit: CharacterKit, details: BodyDetails, uneven: Uneven, out: Float32Array): void => {
  const places = kit.basePositions;
  for (const slider of kit.sliders) {
    if (!uneven[slider.id]) continue;
    const seam = seamOf(kit, slider);
    if (seam === null) continue;
    const sides = sidesOf(slider, details, uneven);
    const both = Math.min(1, Math.max(isOneWay(slider) ? 0 : -1, details[slider.id] ?? 0));
    const add = ({ vertices, offsets }: SparseShape, weight: number, side: 1 | -1) => {
      for (let at = 0; at < vertices.length; at += 1) {
        const vertex = vertices[at] * 3;
        const over = seam ? Math.min(1, Math.max(0, 0.5 + (places[vertex] * side) / (2 * seam))) : 1;
        const by = weight * over * over * (3 - 2 * over);
        for (let axis = 0; axis < 3; axis += 1) out[vertex + axis] += offsets[at * 3 + axis] * by;
      }
    };
    sides.forEach((value, at) => {
      const ends = slider.left ? [slider.left, slider.right!][at] : slider;
      // In place of what the setting for both sides has done there.
      for (const [setting, sign] of [[value, 1], [both, -1]]) {
        const index = setting < 0 ? ends.less : ends.more;
        if (setting && index !== undefined) add(kit.shape(index), Math.abs(setting) * sign, at ? -1 : 1);
      }
    });
  }
};

/** Adds `weights` of their shapes into `out` (three numbers per kit vertex). */
export const addShapes = (kit: CharacterKit, weights: ReadonlyMap<number, number>, out: Float32Array): Float32Array => {
  for (const [index, weight] of weights) {
    const { vertices, offsets } = kit.shape(index);
    for (let at = 0; at < vertices.length; at += 1) {
      const vertex = vertices[at] * 3;
      out[vertex] += offsets[at * 3] * weight;
      out[vertex + 1] += offsets[at * 3 + 1] * weight;
      out[vertex + 2] += offsets[at * 3 + 2] * weight;
    }
  }
  return out;
};

const sameMacros = (a: BodyMacros | null, b: BodyMacros): boolean => !!a && (Object.keys(b) as (keyof BodyMacros)[]).every((key) => a[key] === b[key]);

const sameDetails = (a: BodyDetails | null, b: BodyDetails): boolean => {
  if (!a) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  return true;
};

/** The kit's face has its lips a little apart. These face movements, by how much, rest them on each other. */
const RESTING_LIPS: readonly (readonly [string, number])[] = [['mouth-depression-retraction', -0.2], ['mouth-open', -0.02]];

/**
 * Shapes one body again and again as its settings change. The macros' and the details' offsets are
 * kept apart, so moving a detail slider adds up only the few shapes the details use.
 */
export class BodyShaper {
  /** Kit vertex places of the shaped body, in decimetres. */
  readonly positions: Float32Array;
  private readonly macroOffsets: Float32Array;
  private readonly detailOffsets: Float32Array;
  private macros: BodyMacros | null = null;
  private details: BodyDetails | null = null;
  private uneven: Uneven = NO_UNEVEN;
  private stretched = '';
  private ears: FantasyEars = NO_FANTASY.ears;
  private horns: FantasyHorns = NO_FANTASY.horns;
  private tusks: FantasyTusks = NO_FANTASY.tusks;
  /** What has been sculpted, as the recipe has it and as it is while it is being worked on. */
  private sculpt: string | null = null;
  private offsets: Float32Array | null = null;
  private live = false;
  private readonly kit: CharacterKit;

  constructor(kit: CharacterKit) {
    this.kit = kit;
    this.positions = new Float32Array(kit.basePositions);
    this.macroOffsets = new Float32Array(kit.basePositions.length);
    this.detailOffsets = new Float32Array(kit.basePositions.length);
  }

  /** Shapes the body for these settings, its lobes stretched round what is worn in them; returns whether anything moved. */
  shape(macros: BodyMacros, details: BodyDetails, worn: Piercings = NO_PIERCINGS, { uneven, sculpt, fantasy = NO_FANTASY }: OwnShape = NO_OWN_SHAPE): boolean {
    const macrosChanged = !sameMacros(this.macros, macros);
    const detailsChanged = !sameDetails(this.details, details) || !sameDetails(this.uneven, uneven);
    const stretched = stretchKey(worn);
    const grownChanged = earsKey(fantasy.ears) !== earsKey(this.ears) || hornRootsKey(fantasy.horns) !== hornRootsKey(this.horns) || fantasy.tusks.long !== this.tusks.long;
    if (!macrosChanged && !detailsChanged && !grownChanged && stretched === this.stretched && sculpt === this.sculpt && !this.live) return false;
    this.stretched = stretched;
    this.ears = fantasy.ears;
    this.horns = fantasy.horns;
    this.tusks = fantasy.tusks;
    if (sculpt !== this.sculpt || this.live) {
      this.offsets = sculpt ? unpackSculpt(sculpt, this.kit.bodyVertexCount) : null;
      this.sculpt = sculpt;
      this.live = false;
    }
    if (macrosChanged) {
      this.macroOffsets.fill(0);
      addShapes(this.kit, macroShapeWeights(this.kit, macros), this.macroOffsets);
      this.macros = { ...macros };
    }
    if (detailsChanged) {
      this.detailOffsets.fill(0);
      addShapes(this.kit, detailShapeWeights(this.kit, details), this.detailOffsets);
      addUneven(this.kit, details, uneven, this.detailOffsets);
      this.details = { ...details };
      this.uneven = { ...uneven };
    }
    this.put(macros, worn);
    return true;
  }

  /** Puts a sculpture being worked on in place of the one it was last shaped with. */
  sculptLive(offsets: Float32Array, worn: Piercings): void {
    if (!this.macros) return;
    this.offsets = offsets;
    this.live = true;
    this.put(this.macros, worn);
  }

  private put(macros: BodyMacros, worn: Piercings): void {
    const base = this.kit.basePositions;
    for (let at = 0; at < base.length; at += 1) this.positions[at] = base[at] + this.macroOffsets[at] + this.detailOffsets[at];
    pointEars(this.kit, this.ears, this.positions);
    raiseHornRoots(this.kit, this.horns, this.positions);
    if (this.offsets) addSculpt(this.kit, this.offsets, this.positions);
    for (const [id, amount] of RESTING_LIPS) addExpression(this.kit, macros, this.positions, id, amount, this.positions);
    partLips(this.kit, this.tusks, () => {
      const open = new Float32Array(this.positions);
      addExpression(this.kit, macros, this.positions, 'mouth-open', 1, open);
      return open;
    }, this.positions);
    keepTongueIn(this.kit, this.positions);
    stretchLobes(this.kit, worn, this.positions);
  }
}

/** How big this head is against the kit's own, for sizing face movements made on the kit's head. */
export const faceScale = (kit: CharacterKit, positions: Float32Array): number => {
  const head = kit.bones.find((bone) => bone.name === 'Head');
  if (!head) return 1;
  const span = (places: Float32Array) => {
    const middle = (vertices: Uint16Array) => {
      const point = [0, 0, 0];
      for (const vertex of vertices) for (let axis = 0; axis < 3; axis += 1) point[axis] += places[vertex * 3 + axis] / vertices.length;
      return point;
    };
    const from = middle(head.head);
    const to = middle(head.tail);
    return Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  };
  const base = span(kit.basePositions);
  return base > 0 ? span(positions) / base : 1;
};

const ANCESTRIES: readonly Ancestry[] = ['african', 'asian', 'caucasian'];

/** Every vertex of the body a face movement can move. */
const movedByFace = new WeakMap<CharacterKit, Uint8Array>();

/** Whether an add-on hangs, by any of its vertices, on skin that moves with the face. */
export const isOnFace = (kit: CharacterKit, { anchorVertices, anchorWeights }: Pick<KitItem, 'anchorVertices' | 'anchorWeights'>): boolean => {
  let moved = movedByFace.get(kit);
  if (!moved) {
    moved = new Uint8Array(kit.basePositions.length / 3);
    for (const { african, asian, caucasian } of kit.expressions) {
      for (const index of [african, asian, caucasian]) for (const vertex of faceShape(kit, index).vertices) moved[vertex] = 1;
    }
    // Eyes turn and a tongue comes out by shapes the kit has none of.
    for (const name of ['eyeLookOutLeft', 'eyeLookOutRight', 'tongueOut']) for (const vertex of madeShape(kit, name, 'caucasian')!.vertices) moved[vertex] = 1;
    movedByFace.set(kit, moved);
  }
  for (let anchor = 0; anchor < anchorVertices.length; anchor += 1) if (anchorWeights[anchor] && moved[anchorVertices[anchor]]) return true;
  return false;
};

/**
 * Adds the face movement `id` at `amount` to `out` (kit vertex places): one of the kit's, or one of the shapes made of them
 * (faceShapes.ts). The three ancestries' versions of it are mixed as the body mixes them, sized to the head of the body
 * shaped to `positions` (they are made on the kit's own head).
 */
export const addExpression = (kit: CharacterKit, macros: BodyMacros, positions: Float32Array, id: string, amount: number, out: Float32Array): void => {
  if (!amount) return;
  const said = speechMix(id);
  if (said) {
    for (const [part, share] of Object.entries(said)) addExpression(kit, macros, positions, part, share * amount, out);
    return;
  }
  const expression = kit.expressions.find((entry) => entry.id === id);
  const shares = [Math.max(0, macros.african), Math.max(0, macros.asian), Math.max(0, macros.caucasian)];
  const total = shares[0] + shares[1] + shares[2];
  const scale = faceScale(kit, positions) * amount;
  ANCESTRIES.forEach((ancestry, at) => {
    const share = total > 0 ? shares[at] / total : 1 / 3;
    if (!(share > 0)) return;
    const shape = expression ? faceShape(kit, expression[ancestry]) : madeShape(kit, id, ancestry);
    if (!shape) return;
    const { vertices, offsets } = shape;
    const weight = share * scale;
    for (let step = 0; step < vertices.length; step += 1) {
      const vertex = vertices[step] * 3;
      out[vertex] += offsets[step * 3] * weight;
      out[vertex + 1] += offsets[step * 3 + 1] * weight;
      out[vertex + 2] += offsets[step * 3 + 2] * weight;
    }
  });
};

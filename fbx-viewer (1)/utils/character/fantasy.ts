/**
 * What makes a character something other than a person: skin of any colour, with a pattern or scales, eyes no person has,
 * and ears that come to a point. Amounts are 0 to 1 unless said otherwise. fantasyShaders.ts and pointedEars.ts make it so.
 */

/** What skin can be patterned with, and the colour each starts in. */
export const SKIN_PATTERNS = [
  { id: 'stripes', label: 'Stripes', colour: '#2a1c14' },
  { id: 'spots', label: 'Spots', colour: '#2a1c14' },
  { id: 'rosettes', label: 'Rosettes', colour: '#2a1c14' },
  { id: 'patches', label: 'Patches', colour: '#e9e2d4' },
  { id: 'blotches', label: 'Blotches', colour: '#3f4a2c' },
  { id: 'cracks', label: 'Cracks', colour: '#1a1210' },
] as const;
export type SkinPattern = typeof SKIN_PATTERNS[number]['id'];

export const PUPILS = [
  { id: 'round', label: 'Round' },
  { id: 'slit', label: 'Slit' },
  { id: 'bar', label: 'Bar' },
  { id: 'cross', label: 'Cross' },
  { id: 'star', label: 'Star' },
  { id: 'heart', label: 'Heart' },
  { id: 'none', label: 'None' },
] as const;
export type Pupil = typeof PUPILS[number]['id'];

export interface FantasySkin {
  /** The colour skin has in place of its own, as #rrggbb, or null for its own. */
  colour: string | null;
  /** How much of it: with less, more of the skin's own comes through. */
  amount: number;
  /** How much paler the throat, belly and insides of arms and legs are than the rest. */
  under: number;
}
export interface FantasyPattern {
  kind: SkinPattern | null;
  colour: string;
  /** How large, and how strong it is. */
  size: number;
  amount: number;
}
export interface FantasyScales {
  /** How much of the body they cover: first the back and the outsides of arms and legs, last the face and belly. */
  amount: number;
  size: number;
  /** As #rrggbb, or null for the skin's. */
  colour: string | null;
  shine: number;
}
export interface FantasyEyes {
  pupil: Pupil;
  /** How wide it is open. */
  wide: number;
  /** How large the irises are: 0 as people's are, 1 filling the eye. */
  iris: number;
  /** The colour of the irises in place of the character's own: one of EYE_COLOURS or #rrggbb. */
  colour: string | null;
  /** The colour of the right eye if it is not the left one's: one of EYE_COLOURS or #rrggbb. */
  other: string | null;
  /** The colour of what is white in people, as #rrggbb, or null for white. */
  whites: string | null;
  /** How strongly the irises shine of themselves. */
  glow: number;
}
export interface FantasyEars {
  /** How far their tips are drawn out. */
  long: number;
  /** Which way they point: -1 hanging, 0 up and back, 1 straight up. */
  lift: number;
  /** How far they stand off the head. */
  out: number;
}
export interface Fantasy { skin: FantasySkin; pattern: FantasyPattern; scales: FantasyScales; eyes: FantasyEyes; ears: FantasyEars }

/** A person. */
export const NO_FANTASY: Readonly<Fantasy> = {
  skin: { colour: null, amount: 1, under: 0 },
  pattern: { kind: null, colour: '#2a1c14', size: 0.5, amount: 0.85 },
  scales: { amount: 0, size: 0.4, colour: null, shine: 0.5 },
  eyes: { pupil: 'round', wide: 0.35, iris: 0, colour: null, other: null, whites: null, glow: 0 },
  ears: { long: 0, lift: 0, out: 0.3 },
};

/** Skin colours no person has, to start from; the colour box takes any other. */
export const FANTASY_SKINS = [
  { hex: '#5f8a4a', label: 'Green' },
  { hex: '#3f6f8f', label: 'Blue' },
  { hex: '#a83428', label: 'Red' },
  { hex: '#7a5a9c', label: 'Purple' },
  { hex: '#7d8186', label: 'Grey' },
  { hex: '#c9cbd0', label: 'Ashen' },
  { hex: '#3a3346', label: 'Night' },
  { hex: '#c98a3c', label: 'Gold' },
] as const;

type Kept = Record<string, unknown>;
const recordOf = (value: unknown): Kept => (value && typeof value === 'object' ? value : {}) as Kept;
const HEX = /^#[0-9a-f]{6}$/i;
const hexOr = <T,>(value: unknown, usual: T): string | T => (typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : usual);
const share = (value: unknown, usual: number, least = 0): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(least, value)) : usual);

/** A character's fantasy parts from what was stored, perhaps by another version: anything unknown is as a person has it. `isEyeColour` says what colours eyes may be. */
export const readFantasy = (stored: unknown, isEyeColour: (value: string) => boolean): Fantasy => {
  if (!stored || typeof stored !== 'object') return NO_FANTASY;
  const source = stored as Kept;
  const [skin, pattern, scales, eyes, ears] = [source.skin, source.pattern, source.scales, source.eyes, source.ears].map(recordOf);
  const usual = NO_FANTASY;
  const eyeColour = (value: unknown): string | null => (typeof value === 'string' && isEyeColour(value) ? value.toLowerCase() : null);
  return {
    skin: { colour: hexOr(skin.colour, null), amount: share(skin.amount, usual.skin.amount), under: share(skin.under, usual.skin.under) },
    pattern: {
      kind: SKIN_PATTERNS.find(({ id }) => id === pattern.kind)?.id ?? null,
      colour: hexOr(pattern.colour, usual.pattern.colour), size: share(pattern.size, usual.pattern.size), amount: share(pattern.amount, usual.pattern.amount),
    },
    scales: { amount: share(scales.amount, 0), size: share(scales.size, usual.scales.size), colour: hexOr(scales.colour, null), shine: share(scales.shine, usual.scales.shine) },
    eyes: {
      pupil: PUPILS.find(({ id }) => id === eyes.pupil)?.id ?? 'round',
      wide: share(eyes.wide, usual.eyes.wide), iris: share(eyes.iris, 0),
      colour: eyeColour(eyes.colour), other: eyeColour(eyes.other),
      whites: hexOr(eyes.whites, null), glow: share(eyes.glow, 0),
    },
    ears: { long: share(ears.long, 0), lift: share(ears.lift, 0, -1), out: share(ears.out, usual.ears.out) },
  };
};

const PARTS = ['skin', 'pattern', 'scales', 'eyes', 'ears'] as const satisfies readonly (keyof Fantasy)[];

/** What of it shows, in a word: how something is that is not there does not count. */
const shownOf = (part: typeof PARTS[number], of: Fantasy): string => {
  if (part === 'skin' && !(of.skin.colour && of.skin.amount)) return JSON.stringify([of.skin.under]);
  if (part === 'pattern' && !(of.pattern.kind && of.pattern.amount)) return '';
  if (part === 'scales' && !of.scales.amount) return '';
  if (part === 'ears' && !of.ears.long) return '';
  return JSON.stringify(of[part]);
};

/** The parts two characters differ in. */
export const changedFantasy = (a: Fantasy, b: Fantasy): string[] => (a === b ? [] : PARTS.filter((part) => shownOf(part, a) !== shownOf(part, b)).map((part) => `fantasy ${part}`));
/** Whether there is anything about it no person has. */
export const isFantastic = (of: Fantasy): boolean => changedFantasy(of, NO_FANTASY).length > 0;

const mix = (a: number, b: number, by: number): number => Math.round((a + (b - a) * by) * 1000) / 1000;

/** One turned into another by a share, with colours mixed as `mixed` does; what cannot be halfway changes over halfway. */
export const blendFantasy = (from: Fantasy, to: Fantasy, by: number, mixed: (a: string, b: string, by: number) => string): Fantasy => {
  if (from === to) return from;
  const later = by >= 0.5 ? to : from;
  // What only one of the two has comes in from nothing, in its own colour.
  const colour = (a: string | null, b: string | null) => (a && b ? mixed(a, b, by) : a ?? b);
  const amount = (a: number, has: boolean) => (has ? a : 0);
  const [dyedFrom, dyedTo] = [from.skin.colour !== null, to.skin.colour !== null];
  const same = from.pattern.kind === to.pattern.kind;
  const patterned = from.pattern.kind && to.pattern.kind && !same ? later.pattern : from.pattern.kind ? from.pattern : to.pattern;
  return {
    skin: { colour: colour(from.skin.colour, to.skin.colour), amount: dyedFrom || dyedTo ? mix(amount(from.skin.amount, dyedFrom), amount(to.skin.amount, dyedTo), by) : 1, under: mix(from.skin.under, to.skin.under, by) },
    pattern: same
      ? { kind: from.pattern.kind, colour: mixed(from.pattern.colour, to.pattern.colour, by), size: mix(from.pattern.size, to.pattern.size, by), amount: mix(from.pattern.amount, to.pattern.amount, by) }
      : { ...patterned, amount: mix(amount(from.pattern.amount, patterned === from.pattern), amount(to.pattern.amount, patterned === to.pattern), by) },
    scales: { amount: mix(from.scales.amount, to.scales.amount, by), size: from.scales.amount && to.scales.amount ? mix(from.scales.size, to.scales.size, by) : (from.scales.amount ? from : to).scales.size, colour: colour(from.scales.colour, to.scales.colour), shine: mix(from.scales.shine, to.scales.shine, by) },
    eyes: { ...later.eyes, wide: mix(from.eyes.wide, to.eyes.wide, by), iris: mix(from.eyes.iris, to.eyes.iris, by), glow: mix(from.eyes.glow, to.eyes.glow, by) },
    ears: { long: mix(from.ears.long, to.ears.long, by), lift: mix(from.ears.lift, to.ears.lift, by), out: mix(from.ears.out, to.ears.out, by) },
  };
};

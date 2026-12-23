/**
 * What makes a character something other than a person: skin of any colour, with a pattern or scales, eyes no person has,
 * ears that come to a point, and what no person grows at all: horns, tusks, claws, an animal's ears and a tail. Amounts are
 * 0 to 1 unless said otherwise. fantasyShaders.ts, pointedEars.ts and what is in grownParts.ts make it so.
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

export const HORN_KINDS = ['nubs', 'devil', 'goat', 'ram', 'bull', 'kudu', 'antlers', 'unicorn', 'dragon'] as const;
export type HornKind = typeof HORN_KINDS[number];
export interface FantasyHorns {
  kind: HornKind | null;
  /** Half is as they usually are, for all three. */
  size: number;
  thick: number;
  curl: number;
  /** How far apart they lean, and how far forward: -1 to 1, 0 as they usually do. */
  spread: number;
  lean: number;
  /** Their colour and that of their tips, as #rrggbb, or null for what horns of the kind have. */
  colour: string | null;
  tip: string | null;
}
/** Lower canines that stand up out of the mouth. */
export interface FantasyTusks { long: number; /** How far apart their ends are. */ spread: number }
export interface FantasyClaws { long: number; /** As #rrggbb. */ colour: string }

export const BEAST_EARS = ['cat', 'fox', 'wolf', 'rabbit', 'hound', 'deer', 'bear', 'mouse'] as const;
export type BeastEar = typeof BEAST_EARS[number];
export interface FantasyBeastEars {
  kind: BeastEar | null;
  size: number;
  /** -1 laid back, 1 pricked up; and how far apart they sit. */
  lift: number;
  spread: number;
}
export const TAIL_KINDS = ['cat', 'fox', 'wolf', 'lion', 'horse', 'rabbit', 'lizard', 'imp'] as const;
export type TailKind = typeof TAIL_KINDS[number];
export interface FantasyTail {
  kind: TailKind | null;
  size: number;
  thick: number;
  /** -1 hanging, 1 held high; and how far it curls at its end. */
  lift: number;
  curl: number;
}
/** What grows on an animal's ears and tail. */
export interface FantasyFur {
  /** As #rrggbb, or null for the hair's own. */
  colour: string | null;
  /** The colour of the ends of the ears, and of the tail's, or null for none of their own. */
  earTips: string | null;
  tailTip: string | null;
}
export interface Fantasy {
  skin: FantasySkin; pattern: FantasyPattern; scales: FantasyScales; eyes: FantasyEyes; ears: FantasyEars;
  horns: FantasyHorns; tusks: FantasyTusks; claws: FantasyClaws; beastEars: FantasyBeastEars; tail: FantasyTail; fur: FantasyFur;
}

/** A person. */
export const NO_FANTASY: Readonly<Fantasy> = {
  skin: { colour: null, amount: 1, under: 0 },
  pattern: { kind: null, colour: '#2a1c14', size: 0.5, amount: 0.85 },
  scales: { amount: 0, size: 0.4, colour: null, shine: 0.5 },
  eyes: { pupil: 'round', wide: 0.35, iris: 0, colour: null, other: null, whites: null, glow: 0 },
  ears: { long: 0, lift: 0, out: 0.3 },
  horns: { kind: null, size: 0.5, thick: 0.5, curl: 0.5, spread: 0, lean: 0, colour: null, tip: null },
  tusks: { long: 0, spread: 0.4 },
  claws: { long: 0, colour: '#2b2320' },
  beastEars: { kind: null, size: 0.5, lift: 0, spread: 0.5 },
  tail: { kind: null, size: 0.5, thick: 0.5, lift: 0, curl: 0.5 },
  fur: { colour: null, earTips: null, tailTip: null },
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

const oneOf = <Kind extends string>(kinds: readonly Kind[], value: unknown): Kind | null => kinds.find((kind) => kind === value) ?? null;

/** A character's fantasy parts from what was stored, perhaps by another version: anything unknown is as a person has it. `isEyeColour` says what colours eyes may be. */
export const readFantasy = (stored: unknown, isEyeColour: (value: string) => boolean): Fantasy => {
  if (!stored || typeof stored !== 'object') return NO_FANTASY;
  const source = stored as Kept;
  const [skin, pattern, scales, eyes, ears] = [source.skin, source.pattern, source.scales, source.eyes, source.ears].map(recordOf);
  const [horns, tusks, claws, beastEars, tail, fur] = [source.horns, source.tusks, source.claws, source.beastEars, source.tail, source.fur].map(recordOf);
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
    horns: {
      kind: oneOf(HORN_KINDS, horns.kind), size: share(horns.size, usual.horns.size), thick: share(horns.thick, usual.horns.thick), curl: share(horns.curl, usual.horns.curl),
      spread: share(horns.spread, 0, -1), lean: share(horns.lean, 0, -1), colour: hexOr(horns.colour, null), tip: hexOr(horns.tip, null),
    },
    tusks: { long: share(tusks.long, 0), spread: share(tusks.spread, usual.tusks.spread) },
    claws: { long: share(claws.long, 0), colour: hexOr(claws.colour, usual.claws.colour) },
    beastEars: { kind: oneOf(BEAST_EARS, beastEars.kind), size: share(beastEars.size, usual.beastEars.size), lift: share(beastEars.lift, usual.beastEars.lift, -1), spread: share(beastEars.spread, usual.beastEars.spread) },
    tail: { kind: oneOf(TAIL_KINDS, tail.kind), size: share(tail.size, usual.tail.size), thick: share(tail.thick, usual.tail.thick), lift: share(tail.lift, usual.tail.lift, -1), curl: share(tail.curl, usual.tail.curl) },
    fur: { colour: hexOr(fur.colour, null), earTips: hexOr(fur.earTips, null), tailTip: hexOr(fur.tailTip, null) },
  };
};

const PARTS = ['skin', 'pattern', 'scales', 'eyes', 'ears', 'horns', 'tusks', 'claws', 'beastEars', 'tail', 'fur'] as const satisfies readonly (keyof Fantasy)[];
const PART_NAMES: Partial<Record<typeof PARTS[number], string>> = { beastEars: 'animal ears' };
/** Tails that have no fur. */
const BARE_TAILS: readonly (TailKind | null)[] = [null, 'lizard', 'imp'];
/** Whether there is any fur on a character. */
export const isFurred = ({ beastEars, tail }: Pick<Fantasy, 'beastEars' | 'tail'>): boolean => beastEars.kind !== null || !BARE_TAILS.includes(tail.kind);

/** What of it shows, in a word: how something is that is not there does not count. */
const shownOf = (part: typeof PARTS[number], of: Fantasy): string => {
  if (part === 'skin' && !(of.skin.colour && of.skin.amount)) return JSON.stringify([of.skin.under]);
  if (part === 'pattern' && !(of.pattern.kind && of.pattern.amount)) return '';
  if (part === 'scales' && !of.scales.amount) return '';
  if ((part === 'ears' || part === 'tusks' || part === 'claws') && !of[part].long) return '';
  if ((part === 'horns' || part === 'beastEars' || part === 'tail') && !of[part].kind) return '';
  if (part === 'fur' && !isFurred(of)) return '';
  return JSON.stringify(of[part]);
};

/** The parts two characters differ in. */
export const changedFantasy = (a: Fantasy, b: Fantasy): string[] => (a === b ? [] : PARTS.filter((part) => shownOf(part, a) !== shownOf(part, b)).map((part) => `fantasy ${PART_NAMES[part] ?? part}`));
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
  /** Every amount of two parts of a kind, mixed; what is no amount is the later one's. */
  const between = <Part extends object>(a: Part, b: Part): Part => Object.fromEntries(Object.entries(by >= 0.5 ? b : a).map(([key, value]) => {
    const [one, other] = [a[key as keyof Part], b[key as keyof Part]];
    return [key, typeof one === 'number' && typeof other === 'number' ? mix(one, other, by) : value];
  })) as Part;
  /** The same for a part only one of them may have. */
  const grown = <Part extends { long: number }>(a: Part, b: Part): Part => (a.long && b.long ? between(a, b) : a.long ? a : b);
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
    horns: from.horns.kind === to.horns.kind ? { ...between(from.horns, to.horns), colour: colour(from.horns.colour, to.horns.colour), tip: colour(from.horns.tip, to.horns.tip) } : later.horns,
    tusks: { ...grown(from.tusks, to.tusks), long: mix(from.tusks.long, to.tusks.long, by) },
    claws: { long: mix(from.claws.long, to.claws.long, by), colour: from.claws.long && to.claws.long ? mixed(from.claws.colour, to.claws.colour, by) : (from.claws.long ? from : to).claws.colour },
    beastEars: from.beastEars.kind === to.beastEars.kind ? between(from.beastEars, to.beastEars) : later.beastEars,
    tail: from.tail.kind === to.tail.kind ? between(from.tail, to.tail) : later.tail,
    fur: isFurred(from) && isFurred(to) ? { colour: colour(from.fur.colour, to.fur.colour), earTips: colour(from.fur.earTips, to.fur.earTips), tailTip: colour(from.fur.tailTip, to.fur.tailTip) } : (isFurred(from) ? from : to).fur,
  };
};

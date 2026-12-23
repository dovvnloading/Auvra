/**
 * What is done to a character's teeth: how they are coloured and stand as a row, and the work done on single ones.
 * dentistry.ts makes it so. Amounts are 0 to 1.
 */

/** A tooth: its jaw (upper or lower), its side (the character's own left or right), and its number from the middle out. */
export type ToothId = string;

export interface Tooth { id: ToothId; label: string; upper: boolean; left: boolean; number: number }

const TOOTH_NAMES = ['front tooth', 'side incisor', 'canine', 'first premolar', 'second premolar', 'first molar', 'second molar', 'wisdom tooth'] as const;

/** Every tooth, upper row then lower, each from the character's right to its left: as someone looking at it reads them. */
export const TEETH: readonly Tooth[] = [true, false].flatMap((upper) => [
  ...[8, 7, 6, 5, 4, 3, 2, 1].map((number) => ({ number, left: false })),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((number) => ({ number, left: true })),
].map(({ number, left }) => ({
  id: `${upper ? 'u' : 'l'}${left ? 'l' : 'r'}${number}`,
  label: `${upper ? 'Upper' : 'Lower'} ${left ? 'left' : 'right'} ${TOOTH_NAMES[number - 1]}`,
  upper, left, number,
})));

/** What a tooth can have had done to it, or happen to it. */
export const TOOTH_WORK = [
  { id: 'gold', label: 'Gold cap' },
  { id: 'silver', label: 'Silver cap' },
  { id: 'rose', label: 'Rose gold' },
  { id: 'black', label: 'Black cap' },
  { id: 'frame', label: 'Gold frame' },
  { id: 'filled', label: 'Silver filling' },
  { id: 'goldFilled', label: 'Gold filling' },
  { id: 'rotten', label: 'Rotted' },
  { id: 'chipped', label: 'Chipped' },
  { id: 'broken', label: 'Broken' },
  { id: 'missing', label: 'Missing' },
] as const;
export type ToothWork = typeof TOOTH_WORK[number]['id'];

/** How a stone is cut; a studded tooth is covered in small round ones. */
export const GEM_CUTS = [
  { id: 'round', label: 'Round' },
  { id: 'square', label: 'Square' },
  { id: 'drop', label: 'Teardrop' },
  { id: 'marquise', label: 'Marquise' },
  { id: 'heart', label: 'Heart' },
  { id: 'star', label: 'Star' },
  { id: 'studded', label: 'Studded' },
] as const;
export type GemCut = typeof GEM_CUTS[number]['id'];

export const GEM_COLOURS = [
  { hex: '#f4f8ff', label: 'Diamond' },
  { hex: '#ffb3d1', label: 'Pink diamond' },
  { hex: '#ffd23e', label: 'Yellow diamond' },
  { hex: '#d3122f', label: 'Ruby' },
  { hex: '#1b48d8', label: 'Sapphire' },
  { hex: '#0c9a52', label: 'Emerald' },
  { hex: '#8d37d0', label: 'Amethyst' },
  { hex: '#1b1b22', label: 'Black diamond' },
] as const;

export interface Gem { cut: GemCut; colour: string }

/** The ways one tooth can be moved and sized by hand, each from -1 to 1 with 0 as it stands in the row. A left tooth and its right twin mirror one another. */
export const TOOTH_STANDS = ['turn', 'tilt', 'forward', 'longer', 'wider'] as const;
export type ToothStand = typeof TOOTH_STANDS[number];

/** One tooth's own work: null for each that was not done. */
export interface ToothCare {
  work: ToothWork | null;
  gem: Gem | null;
  /** A colour of its own, as #rrggbb. */
  colour?: string;
  /** How it is moved from where it would stand; what is not named is not moved. */
  stand?: Readonly<Partial<Record<ToothStand, number>>>;
}

/** The amounts that hold for the whole mouth. */
export const TEETH_AMOUNTS = ['stains', 'crooked', 'gaps', 'frontGap', 'worn', 'canines', 'fangs', 'sharp', 'size', 'corners', 'bite', 'receding', 'sore'] as const;
export type TeethAmount = typeof TEETH_AMOUNTS[number];
/** Those that go either way from the middle: small or large, square or round, and the lower row or the upper one in front. */
const TWO_WAY: ReadonlySet<TeethAmount> = new Set(['size', 'corners', 'bite']);
/** The least an amount can be; the most is 1. */
export const leastOf = (amount: TeethAmount): -1 | 0 => (TWO_WAY.has(amount) ? -1 : 0);

export interface TeethLook extends Record<TeethAmount, number> {
  /** As #rrggbb. */
  colour: string;
  gums: string;
  /** Which of many ways they stand crooked, gapped, worn and broken: a whole number from 0 to MOST_SEED. */
  seed: number;
  /** The colour of the bands on its braces, or null for none. */
  braces: string | null;
  /** Teeth with work of their own. */
  care: Readonly<Record<ToothId, ToothCare>>;
}

export const MOST_SEED = 9999;

export const PLAIN_TEETH: Readonly<TeethLook> = {
  colour: '#f0e6d4', gums: '#c9777a', seed: 1, stains: 0, crooked: 0, gaps: 0, frontGap: 0, worn: 0, canines: 0, fangs: 0, sharp: 0, size: 0, corners: 0, bite: 0, receding: 0, sore: 0, braces: null, care: {},
};

/** Tooth colours to start from, lightest first; the colour box takes any other. */
export const TOOTH_COLOURS = [
  { hex: '#f7f6f2', label: 'Bleached' },
  { hex: '#f0e6d4', label: 'Natural' },
  { hex: '#ecd9b6', label: 'Ivory' },
  { hex: '#e5c48e', label: 'Yellowed' },
  { hex: '#b8965f', label: 'Tobacco' },
  { hex: '#5b4630', label: 'Brown' },
  { hex: '#2a2422', label: 'Blackened' },
] as const;

export const GUM_COLOURS = [
  { hex: '#dda09c', label: 'Pale' },
  { hex: '#c9777a', label: 'Pink' },
  { hex: '#b04a52', label: 'Red' },
  { hex: '#84504e', label: 'Brown' },
  { hex: '#553840', label: 'Dark' },
] as const;

/** Colours for the bands on braces. */
export const BAND_COLOURS = [
  { hex: '#9aa2ad', label: 'Steel' },
  { hex: '#2f7fe0', label: 'Blue' },
  { hex: '#d8344a', label: 'Red' },
  { hex: '#2fa866', label: 'Green' },
  { hex: '#e86aa8', label: 'Pink' },
  { hex: '#8a55d6', label: 'Purple' },
  { hex: '#1f2126', label: 'Black' },
] as const;

const IDS: ReadonlySet<string> = new Set(TEETH.map(({ id }) => id));

/** The look with some teeth's work changed. A tooth left with none is as it grew. */
export const withCare = (look: TeethLook, ids: Iterable<ToothId>, change: Partial<ToothCare>): TeethLook => {
  const care: Record<ToothId, ToothCare> = { ...look.care };
  for (const id of ids) {
    const next: ToothCare = { ...(care[id] ?? { work: null, gem: null }), ...change };
    // There is nothing left to set a stone in.
    if (next.work === 'missing') next.gem = null;
    const stand = Object.fromEntries(Object.entries(next.stand ?? {}).filter(([, amount]) => amount));
    if (Object.keys(stand).length) next.stand = stand;
    else delete next.stand;
    if (!next.colour) delete next.colour;
    if (next.work || next.gem || next.colour || next.stand) care[id] = next;
    else delete care[id];
  }
  return { ...look, care };
};

/** Some teeth of a row, by their numbers from the middle out. */
const teethOf = (upper: boolean | null, from: number, to: number): ToothId[] => (
  TEETH.filter((tooth) => (upper === null || tooth.upper === upper) && tooth.number >= from && tooth.number <= to).map(({ id }) => id)
);
const allWith = (ids: readonly ToothId[], care: Partial<ToothCare>): Record<ToothId, ToothCare> => Object.fromEntries(ids.map((id) => [id, { work: null, gem: null, ...care }]));
const DIAMOND = GEM_COLOURS[0].hex;

/** Whole mouths to start from. Each keeps the gums and the seed there were. */
const SETS: readonly { id: string; label: string; hint: string; look: Partial<TeethLook> }[] = [
  { id: 'perfect', label: 'Perfect', hint: 'Bleached and straight', look: { colour: TOOTH_COLOURS[0].hex } },
  { id: 'natural', label: 'Natural', hint: 'Not quite straight and not quite white', look: { crooked: 0.25, gaps: 0.06, stains: 0.1, worn: 0.08, corners: 0.2 } },
  { id: 'crooked', label: 'Crooked', hint: 'Turned, leaning and crowded', look: { colour: TOOTH_COLOURS[2].hex, crooked: 0.8, gaps: 0.12, stains: 0.2, worn: 0.1, bite: 0.3 } },
  { id: 'gap', label: 'Gap-toothed', hint: 'A wide gap at the front', look: { crooked: 0.2, gaps: 0.3, frontGap: 0.75 } },
  { id: 'braces', label: 'Braces', hint: 'Crooked teeth being put right', look: { crooked: 0.5, braces: BAND_COLOURS[1].hex } },
  { id: 'smoker', label: 'Smoker', hint: 'Yellowed, stained and worn', look: { colour: TOOTH_COLOURS[3].hex, crooked: 0.4, gaps: 0.1, stains: 0.7, worn: 0.35, receding: 0.45, sore: 0.35, care: allWith(['ur6', 'll6'], { work: 'filled' }) } },
  { id: 'buck', label: 'Buck teeth', hint: 'Large front teeth that stand forward', look: { crooked: 0.15, size: 0.35, bite: 0.8, care: allWith(['ur1', 'ul1'], { stand: { forward: 0.7, longer: 0.5, wider: 0.4 } }) } },
  { id: 'elder', label: 'Elderly', hint: 'Long in the tooth: worn, with the gums drawn back', look: { colour: TOOTH_COLOURS[3].hex, crooked: 0.35, gaps: 0.25, stains: 0.45, worn: 0.6, receding: 0.85, care: { ...allWith(['ul6', 'lr7'], { work: 'missing' }), ...allWith(['ur5'], { work: 'gold' }), ...allWith(['ll6'], { work: 'filled' }) } } },
  { id: 'fangs', label: 'Fangs', hint: 'Upper canines longer than any person has', look: { colour: TOOTH_COLOURS[0].hex, canines: 0.6, fangs: 0.55 } },
  { id: 'grill', label: 'Gold grill', hint: 'Gold on the front teeth, with diamond canines', look: { care: { ...allWith(teethOf(null, 1, 3), { work: 'gold' }), ...allWith(['ur3', 'ul3'], { work: 'gold', gem: { cut: 'round', colour: DIAMOND } }) } } },
  { id: 'iced', label: 'Iced out', hint: 'The front teeth covered in diamonds', look: { colour: TOOTH_COLOURS[0].hex, care: allWith(teethOf(null, 1, 3), { work: 'silver', gem: { cut: 'studded', colour: DIAMOND } }) } },
  { id: 'rough', label: 'Rough life', hint: 'Rotted, broken and missing teeth', look: { colour: TOOTH_COLOURS[3].hex, crooked: 0.6, gaps: 0.3, stains: 0.7, worn: 0.4, receding: 0.4, sore: 0.7, care: { ...allWith(['ur2', 'lr1', 'll4'], { work: 'missing' }), ...allWith(['ul3', 'll2', 'lr5'], { work: 'rotten' }), ...allWith(['ul1'], { work: 'chipped' }), ...allWith(['ur4', 'lr2'], { work: 'broken' }), ...allWith(['ul5'], { work: 'gold' }) } } },
];
export const TEETH_SETS: readonly { id: string; label: string; hint: string; of: (look: TeethLook) => TeethLook }[] = SETS.map(({ look: set, ...words }) => ({
  ...words, of: ({ gums, seed }) => ({ ...PLAIN_TEETH, ...set, gums, seed }),
}));

const HEX = /^#[0-9a-f]{6}$/i;
const recordOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
const hexOr = (value: unknown, fallback: string): string => (typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback);
const within = (value: unknown, least: number, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(least, value)) : fallback);

/** Teeth as they can be made, from what was stored: amounts clamped, unknown teeth and work dropped. */
export const readTeeth = (stored: unknown): TeethLook => {
  const source = recordOf(stored);
  const care: Record<ToothId, ToothCare> = {};
  for (const [id, value] of Object.entries(recordOf(source.care))) {
    if (!IDS.has(id)) continue;
    const { work, gem, colour, stand } = recordOf(value);
    const done = TOOTH_WORK.find((entry) => entry.id === work)?.id ?? null;
    const cut = GEM_CUTS.find((entry) => entry.id === recordOf(gem).cut)?.id;
    Object.assign(care, withCare({ ...PLAIN_TEETH, care: {} }, [id], {
      work: done,
      gem: cut ? { cut, colour: hexOr(recordOf(gem).colour, GEM_COLOURS[0].hex) } : null,
      colour: hexOr(colour, ''),
      stand: Object.fromEntries(TOOTH_STANDS.map((way) => [way, within(recordOf(stand)[way], -1, 0)])),
    }).care);
  }
  const amount = (key: TeethAmount): number => within(source[key], leastOf(key), PLAIN_TEETH[key]);
  const seed = typeof source.seed === 'number' && Number.isFinite(source.seed) ? Math.min(MOST_SEED, Math.max(0, Math.round(source.seed))) : PLAIN_TEETH.seed;
  return {
    colour: hexOr(source.colour, PLAIN_TEETH.colour),
    gums: hexOr(source.gums, PLAIN_TEETH.gums),
    seed,
    ...Object.fromEntries(TEETH_AMOUNTS.map((key) => [key, amount(key)])) as Record<TeethAmount, number>,
    braces: typeof source.braces === 'string' && HEX.test(source.braces) ? source.braces.toLowerCase() : null,
    care,
  };
};

const careKey = (care: ToothCare | undefined): string => [
  care?.work ?? '', care?.gem ? `${care.gem.cut} ${care.gem.colour}` : '', care?.colour ?? '', TOOTH_STANDS.map((way) => care?.stand?.[way] ?? 0).join(' '),
].join('/');

/** What two mouths differ in, by name. */
export const changedTeeth = (a: TeethLook, b: TeethLook): string[] => (a === b ? [] : [
  ...(['colour', 'gums', 'seed', 'braces', ...TEETH_AMOUNTS] as const).filter((key) => a[key] !== b[key]).map((key) => `teeth ${key}`),
  ...TEETH.filter(({ id }) => careKey(a.care[id]) !== careKey(b.care[id])).map(({ id }) => `tooth ${id}`),
]);

const chanceOf = (seed: number, tooth: number, what: number): number => {
  let mixed = Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(tooth + 11, 0x85ebca6b) ^ Math.imul(what + 101, 0xc2b2ae35);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  mixed = Math.imul(mixed ^ (mixed >>> 12), 0x297a2d39);
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 4294967296;
};

/** A number from 0 up to 1 that is a tooth's own under a seed; `what` tells the things it is used for apart. */
export const toothChance = (look: Pick<TeethLook, 'seed'>, tooth: number, what: number): number => chanceOf(look.seed, tooth, what);

/** How high a tooth still stands once it is worn, as a share of its height. */
export const wornTo = (look: TeethLook, tooth: number): number => 1 - look.worn * (0.16 + 0.16 * toothChance(look, tooth, 6));

/** Which of a tooth's corners breaks off, and along what line: what is above `from + slope × x` is gone, x from -1 to 1 across it and height from 0 to 1. */
export const breakOf = (look: TeethLook, tooth: number): { from: number; slope: number } | null => {
  const work = look.care[TEETH[tooth].id]?.work;
  if (work !== 'chipped' && work !== 'broken') return null;
  const side = toothChance(look, tooth, 20) < 0.5 ? -1 : 1;
  const much = toothChance(look, tooth, 21);
  return work === 'chipped' ? { from: 0.95 - 0.03 * much, slope: side * (0.2 + 0.08 * much) } : { from: 0.7 - 0.08 * much, slope: side * (0.06 + 0.08 * much) };
};

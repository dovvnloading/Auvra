import { FINISHES, type FinishId } from './piercings';

/** What can be worn in braids, twists and locs: beads threaded on their ends, metal cuffs along them, and shells. beadwork.ts makes them. */

/** The styles that hang in cords something can be threaded on. */
const CORDED: ReadonlySet<string> = new Set(['hair-twists', 'hair-short-locs', 'hair-long-locs', 'hair-box-braids', 'hair-cornrows']);
/** Whether beads can be worn in a hair style. */
export const takesBeads = (hair: string | null): boolean => hair !== null && CORDED.has(hair);

export const BEAD_SHAPES = [
  { id: 'round', label: 'Round' },
  { id: 'barrel', label: 'Barrel' },
  { id: 'long', label: 'Long' },
  { id: 'disc', label: 'Disc' },
] as const;
export type BeadShape = typeof BEAD_SHAPES[number]['id'];

/** How a bead takes light, whatever its colour. */
export const BEAD_FINISHES = [
  { id: 'glossy', label: 'Glossy', rough: 0.16, metal: 0 },
  { id: 'matt', label: 'Matt', rough: 0.55, metal: 0 },
  { id: 'wood', label: 'Wood', rough: 0.5, metal: 0 },
  { id: 'metal', label: 'Metal', rough: 0.22, metal: 0.86 },
] as const;
export type BeadFinish = typeof BEAD_FINISHES[number]['id'];

export const CUFF_KINDS = [
  { id: 'band', label: 'Bands' },
  { id: 'coil', label: 'Coils' },
  { id: 'ring', label: 'Rings' },
] as const;
export type CuffKind = typeof CUFF_KINDS[number]['id'];

/** The most beads one cord ends in, and the most colours they come in. */
export const MOST_BEADS = 6;
export const MOST_BEAD_COLOURS = 4;

export interface HairBeads {
  /** How many beads are on the end of each cord that has them, 0 for none anywhere. */
  beads: number;
  /** The share of the cords that have them. */
  share: number;
  shape: BeadShape;
  finish: BeadFinish;
  /** From small (0) to large (1). */
  size: number;
  /** As #rrggbb, one after another down each cord; or as they come. */
  colours: readonly string[];
  mixed: boolean;
  /** The share of the cords with something of metal on them, what that is and of which metal. */
  cuffs: number;
  cuff: CuffKind;
  metal: FinishId;
  /** The share of the cords with a cowrie shell on them. */
  shells: number;
}

export const NO_BEADS: HairBeads = {
  beads: 0, share: 1, shape: 'round', finish: 'glossy', size: 0.4, colours: ['#e9dfd0'], mixed: false,
  cuffs: 0, cuff: 'band', metal: 'gold', shells: 0,
};

/** Metals cuffs come in. */
export const CUFF_METALS = FINISHES.filter(({ id }) => id !== 'pearl');

/** Sets to start from. */
export const BEAD_SETS: readonly { id: string; label: string; of: Partial<HairBeads> }[] = [
  { id: 'none', label: 'None', of: {} },
  { id: 'gold-cuffs', label: 'Gold cuffs', of: { cuffs: 0.3 } },
  { id: 'silver-coils', label: 'Silver coils', of: { cuffs: 0.3, cuff: 'coil', metal: 'steel' } },
  { id: 'gold-rings', label: 'Gold rings', of: { cuffs: 0.25, cuff: 'ring' } },
  { id: 'wooden', label: 'Wooden', of: { beads: 2, share: 0.7, shape: 'barrel', finish: 'wood', colours: ['#8a5a34', '#4e2f1c', '#c08a55'], mixed: true } },
  { id: 'white', label: 'White', of: { beads: 3, colours: ['#f2ede6'] } },
  { id: 'bright', label: 'Bright', of: { beads: 4, shape: 'barrel', colours: ['#e23b3b', '#f4b62a', '#2f8fe0', '#3bb273'], mixed: true } },
  { id: 'shells', label: 'Shells', of: { beads: 1, share: 0.4, finish: 'wood', shape: 'barrel', colours: ['#5b3822'], shells: 0.25 } },
  { id: 'golden', label: 'Gold beads', of: { beads: 2, share: 0.6, finish: 'metal', colours: ['#f3c365'], cuffs: 0.2, cuff: 'coil' } },
];

/** Whether anything is worn at all. */
export const hasBeads = ({ beads, share, cuffs, shells }: HairBeads): boolean => (beads > 0 && share > 0) || cuffs > 0 || shells > 0;

/** Everything that shows of some beads, in a word: what does not show does not count. */
export const beadsKey = (of: HairBeads): string => JSON.stringify([
  of.beads > 0 && of.share > 0 ? [of.beads, of.share, of.shape, of.finish, of.size, of.colours, of.colours.length > 1 && of.mixed] : 0,
  of.cuffs > 0 ? [of.cuffs, of.cuff, of.metal] : 0,
  of.shells,
]);
export const sameBeads = (one: HairBeads, other: HairBeads): boolean => one === other || beadsKey(one) === beadsKey(other);

const HEX = /^#[0-9a-f]{6}$/i;

/** Beads as they can be made, from what was stored: anything unknown is as usual, and amounts are kept within bounds. */
export const readBeads = (stored: unknown): HairBeads => {
  if (!stored || typeof stored !== 'object') return NO_BEADS;
  const source = stored as Record<string, unknown>;
  const amount = (key: 'share' | 'size' | 'cuffs' | 'shells'): number => {
    const value = source[key];
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : NO_BEADS[key];
  };
  const one = <Id extends string>(list: readonly { id: Id }[], value: unknown, usual: Id): Id => list.find(({ id }) => id === value)?.id ?? usual;
  const colours = Array.isArray(source.colours) ? source.colours.filter((hex): hex is string => typeof hex === 'string' && HEX.test(hex)).slice(0, MOST_BEAD_COLOURS).map((hex) => hex.toLowerCase()) : [];
  const { beads } = source;
  return {
    beads: typeof beads === 'number' && Number.isFinite(beads) ? Math.min(MOST_BEADS, Math.max(0, Math.round(beads))) : 0,
    share: amount('share'),
    shape: one(BEAD_SHAPES, source.shape, NO_BEADS.shape),
    finish: one(BEAD_FINISHES, source.finish, NO_BEADS.finish),
    size: amount('size'),
    colours: colours.length ? colours : NO_BEADS.colours,
    mixed: source.mixed === true,
    cuffs: amount('cuffs'),
    cuff: one(CUFF_KINDS, source.cuff, NO_BEADS.cuff),
    metal: one(CUFF_METALS, source.metal, NO_BEADS.metal),
    shells: amount('shells'),
  };
};

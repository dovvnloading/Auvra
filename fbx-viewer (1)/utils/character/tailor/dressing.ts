import type { ClothPattern } from '../clothLook';
import type { FinishId } from '../piercings';
import type { FabricId } from './fabrics';
import { tailoredNamed, type GarmentShape, type ShapeKey, type TailoredSlot } from './garments';
import type { TailoredLook } from './tailored';
import { freshPiece, isTied, type TailoredPiece, type Wardrobe } from './wardrobe';

/** Picks clothes that go together, as people put them on: made to measure, and the shoes to them. */

type Common<T> = readonly (readonly [T, number])[];

/** The dice: a number from 0 up to 1, a new one each call, and one of several by how common each is. */
export interface Dice {
  random: () => number;
  pick: <T>(choices: Common<T>) => T;
}

interface Style {
  common: number;
  /** Mostly worn by women. */
  womens?: boolean;
  tops: Common<string>;
  /** None under a dress. */
  bottoms?: Common<string>;
  overs: Common<string>;
  /** How often something is worn over the top, and how often the top is tucked in. */
  layered: number;
  tucked?: number;
  /** How often a shirt has a tie or a bow tie with it. */
  tied?: number;
  /** How hard a life clothes like these have, 0 to 1. */
  rough: number;
  shoes: Common<string>;
}

const [TRAINERS, BLUE_TRAINERS, BOOTS, BROWN_SHOES, BLACK_SHOES] = ['white-trainers', 'blue-trainers', 'black-boots', 'brown-dress-shoes', 'black-dress-shoes'].map((name) => `clothes-${name}`);

const STYLES: readonly Style[] = [
  {
    common: 5, rough: 0.25, layered: 0.35, tucked: 0.1,
    tops: [['tee', 5], ['long-sleeve', 2], ['shirt', 3], ['polo', 1.5], ['sweatshirt', 2], ['hoodie', 2], ['jumper', 2]],
    bottoms: [['jeans', 6], ['chinos', 3], ['shorts', 1]],
    overs: [['denim-jacket', 3], ['bomber', 2], ['cardigan', 2]],
    shoes: [[TRAINERS, 4], [BLUE_TRAINERS, 2], [BOOTS, 1.5], [BROWN_SHOES, 1]],
  },
  {
    common: 2, rough: 0.1, layered: 0.25,
    tops: [['tee', 3], ['tank', 2], ['hoodie', 3], ['sweatshirt', 2]],
    bottoms: [['joggers', 4], ['shorts', 2]],
    overs: [['bomber', 1]],
    shoes: [[TRAINERS, 3], [BLUE_TRAINERS, 2]],
  },
  {
    common: 2.5, rough: 0, layered: 0.7, tucked: 0.75, tied: 0.45,
    tops: [['shirt', 6], ['roll-neck', 2.5], ['polo', 1]],
    bottoms: [['chinos', 1]],
    overs: [['blazer', 5], ['coat', 2.5], ['cardigan', 1]],
    shoes: [[BROWN_SHOES, 3], [BLACK_SHOES, 3], [BOOTS, 1]],
  },
  {
    common: 1.8, rough: 0.85, layered: 0.4, tucked: 0.2,
    tops: [['shirt', 4], ['tee', 3], ['long-sleeve', 2], ['tank', 1]],
    bottoms: [['cargo', 4], ['jeans', 3]],
    overs: [['denim-jacket', 3], ['leather-jacket', 1.5], ['coat', 0.5]],
    shoes: [[BOOTS, 1]],
  },
  {
    common: 1.4, rough: 0.5, layered: 0.85,
    tops: [['tee', 4], ['tank', 1.5], ['roll-neck', 1.5], ['hoodie', 1.5]],
    bottoms: [['jeans', 4], ['cargo', 1]],
    overs: [['leather-jacket', 1]],
    shoes: [[BOOTS, 4], [TRAINERS, 1]],
  },
  {
    common: 3, womens: true, rough: 0.05, layered: 0.45, tucked: 0.6,
    tops: [['shirt', 3], ['tee', 2.5], ['roll-neck', 2], ['jumper', 2], ['long-sleeve', 1.5]],
    bottoms: [['skirt', 4], ['pleated-skirt', 3], ['leggings', 2]],
    overs: [['cardigan', 3], ['denim-jacket', 2], ['blazer', 1.5], ['leather-jacket', 1], ['coat', 1.5]],
    shoes: [[TRAINERS, 2], [BOOTS, 2], [BLACK_SHOES, 2]],
  },
  {
    common: 2, womens: true, rough: 0.05, layered: 0.35,
    tops: [['dress', 1]],
    overs: [['denim-jacket', 2], ['cardigan', 2], ['leather-jacket', 1], ['coat', 1]],
    shoes: [[TRAINERS, 2], [BOOTS, 2], [BLACK_SHOES, 2]],
  },
];

/** What is worn round the neck and on the hands with a jacket, and how often. */
const COLD: Readonly<Record<string, { neck: number; hands: readonly [often: number, Common<string>] }>> = {
  coat: { neck: 0.5, hands: [0.3, [['gloves', 3], ['knit-gloves', 2]]] },
  'leather-jacket': { neck: 0.15, hands: [0.25, [['gloves', 1], ['fingerless-gloves', 2]]] },
  'denim-jacket': { neck: 0.2, hands: [0.08, [['knit-gloves', 1], ['fingerless-gloves', 1]]] },
  bomber: { neck: 0.2, hands: [0.1, [['knit-gloves', 1]]] },
  cardigan: { neck: 0.2, hands: [0, []] },
};
/** Trousers a belt shows on, once a top is tucked into them. */
const BELTED: readonly string[] = ['jeans', 'chinos', 'cargo'];

/** What else than its usual fabric a garment is made of. */
const FABRICS_OF: Readonly<Record<string, Common<FabricId>>> = {
  'long-sleeve': [['jersey', 3], ['rib', 1]],
  shirt: [['cotton', 5], ['linen', 2], ['denim', 1.2], ['twill', 1.5], ['corduroy', 0.6]],
  jumper: [['knit', 3], ['rib', 1]],
  dress: [['cotton', 3], ['linen', 1.5], ['satin', 1], ['velvet', 0.8], ['jersey', 1.5]],
  chinos: [['twill', 5], ['corduroy', 1.4], ['linen', 0.8], ['wool', 1.6]],
  skirt: [['cotton', 3], ['denim', 1.5], ['corduroy', 1], ['leather', 0.8], ['satin', 0.7], ['wool', 1]],
  'pleated-skirt': [['twill', 2], ['wool', 2]],
  bomber: [['nylon', 3], ['satin', 0.7], ['suede', 0.7], ['twill', 1]],
  'leather-jacket': [['leather', 4], ['suede', 1]],
  blazer: [['wool', 4], ['tweed', 1.5], ['corduroy', 1], ['velvet', 0.4], ['linen', 0.8]],
  coat: [['wool', 4], ['tweed', 1.2]],
  scarf: [['wool', 3], ['knit', 2]],
  tie: [['satin', 5], ['wool', 1], ['knit', 0.7]],
  'bow-tie': [['satin', 4], ['velvet', 1]],
};

const DENIMS = ['#33496b', '#26344f', '#1d1f24', '#6d84a3', '#8fa0b5'];
/** Colours a fabric comes in, whatever is made of it. */
const OWN_COLOURS: Partial<Record<FabricId, readonly string[]>> = {
  denim: DENIMS,
  leather: ['#1c1816', '#1c1816', '#3a2418', '#5a3a24', '#4a1f22'],
  suede: ['#8a6848', '#5c4632', '#6b5a48', '#3f3a36'],
  tweed: ['#7c7262', '#5d5a4c', '#6a5a48', '#565d63'],
  corduroy: ['#7a4f33', '#8a6a42', '#4d5238', '#2f3a4d', '#5a2f2c'],
};
const COLOURS: Readonly<Record<TailoredSlot, readonly string[]>> = {
  top: ['#e8e4da', '#f0efeb', '#23262b', '#6b2f35', '#2f4a3a', '#27406b', '#8a9aa8', '#c9b08a', '#7a3b2c', '#54606b', '#b5533c', '#d2b45e', '#5b3f5e', '#3f7a78', '#cfa0a0'],
  bottom: ['#23262b', '#3a3f46', '#5b4f3f', '#a68d68', '#2b3550', '#6d6a58', '#4a2f2a', '#565a42'],
  over: ['#2b3140', '#8a6f4f', '#3a3f46', '#5b4f3f', '#23262b', '#4b2530', '#6a6f78', '#3d4433'],
  hands: ['#23262b', '#4d5560', '#6b2f35', '#5b4f3f', '#2f4a3a'],
  neck: ['#7a3b34', '#6d6f72', '#c9bda6', '#2f4858', '#8c6d3a', '#3b4a3a'],
  waist: ['#3b2a1e', '#1d1a18', '#5a3a24'],
};
const TIE_COLOURS = ['#26324d', '#5c1f2a', '#1d1e22', '#2f4a3a', '#4a2f55', '#6e5a2c', '#3f6a78', '#8a8f98'];

/** How often a garment has a pattern, and which. */
const PATTERNS_OF: Readonly<Record<string, readonly [often: number, Common<ClothPattern>]>> = {
  shirt: [0.5, [['checks', 3], ['tartan', 3], ['stripes', 2], ['pinstripes', 2], ['dots', 0.6]]],
  tee: [0.25, [['stripes', 5], ['camouflage', 0.4], ['dots', 0.4]]],
  'long-sleeve': [0.35, [['stripes', 1]]],
  polo: [0.25, [['stripes', 1]]],
  jumper: [0.2, [['stripes', 1]]],
  dress: [0.4, [['dots', 3], ['checks', 1.5], ['stripes', 1.5]]],
  skirt: [0.2, [['checks', 1.5], ['dots', 1], ['tartan', 1.5]]],
  'pleated-skirt': [0.6, [['tartan', 4], ['checks', 1]]],
  cargo: [0.2, [['camouflage', 1]]],
  bomber: [0.06, [['camouflage', 1]]],
  blazer: [0.25, [['pinstripes', 2], ['checks', 2]]],
  coat: [0.15, [['checks', 1]]],
  scarf: [0.55, [['tartan', 3], ['stripes', 1.5], ['checks', 1]]],
  tie: [0.6, [['stripes', 3], ['dots', 1.5], ['checks', 0.7]]],
  'bow-tie': [0.3, [['dots', 3], ['stripes', 1], ['tartan', 1]]],
};
/** Fabrics whose own look a pattern would hide. */
const UNPRINTED: readonly FabricId[] = ['denim', 'leather', 'suede', 'tweed', 'corduroy', 'velvet'];

/** How far a cut strays from the usual one, in steps: what was cut before need not be cut again. */
const STRAYS: Partial<Record<ShapeKey, number>> = { fit: 0.14, length: 0.08, open: 0.2 };

const rounded = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;

/** A garment as someone might have it. */
const pieceOf = (garment: string, { random, pick }: Dice, rough: number): TailoredPiece => {
  const { slot, sliders, shape: usual, look: comes } = tailoredNamed(garment)!;
  const oneOf = (colours: readonly string[]) => colours[Math.floor(random() * colours.length)];
  const fabric = FABRICS_OF[garment] ? pick(FABRICS_OF[garment]) : comes.fabric;
  const colours = isTied({ neck: { garment } }) ? TIE_COLOURS : OWN_COLOURS[fabric] ?? COLOURS[slot];
  const colour = fabric === comes.fabric && random() < 0.3 ? comes.colour : oneOf(colours);
  const [often, patterns] = PATTERNS_OF[garment] ?? [0, []];
  const printed = !UNPRINTED.includes(fabric) && random() < often;
  const pattern = printed ? pick(patterns) : 'plain';
  const shape: Partial<Record<keyof GarmentShape, number>> = {};
  for (const key of sliders) {
    const stray = STRAYS[key];
    // What hangs to the shoes or is worn closed usually does and is.
    if (stray && usual[key] > 0 && usual[key] < 1) shape[key] = rounded(usual[key] + stray * (Math.floor(random() * 3) - 1));
  }
  const some = (chance: number, most: number) => (random() < chance ? rounded(most * (0.25 + 0.75 * random())) : 0);
  const look: Partial<TailoredLook> = {
    fabric, colour, pattern,
    ...(printed ? { second: oneOf(COLOURS.top.filter((other) => other !== colour)), size: Math.round((pattern === 'dots' ? 0.45 + 0.35 * random() : 0.7 + 0.7 * random()) * 20) / 20 } : {}),
    creased: rounded((comes.creased ?? 0.15) + 0.35 * rough * random()),
    washed: Math.max(comes.washed ?? 0, some(rough, 0.6)),
    worn: some(rough * 0.7, 0.55),
    dirt: some(rough * 0.45, 0.45),
  };
  return freshPiece(garment, shape, look);
};

/** A belt as someone might have it: through the loops of trousers, or round the waist of a dress. */
const beltOf = (dice: Dice, high: boolean): TailoredPiece => {
  const belt = pieceOf('belt', dice, 0);
  const metal = dice.pick<FinishId>([['steel', 5], ['gold', 3], ['black', 1]]);
  return { ...belt, shape: high ? { ...belt.shape, length: 0.55 } : belt.shape, look: { ...belt.look, metal } };
};

/** Clothes that go together and shoes to them, by the kit's names. */
export const dressedAtRandom = (dice: Dice, body: 'female' | 'male'): { clothes: Wardrobe; shoes: string } => {
  const { random, pick } = dice;
  const style = pick(STYLES.filter(({ womens }) => !womens || body === 'female').map((one) => [one, one.common] as const));
  const piece = (choices: Common<string>) => pieceOf(pick(choices), dice, style.rough);
  const top = piece(style.tops);
  const bottom = style.bottoms ? piece(style.bottoms) : null;
  // Two hoods, or a hood under lapels, are seldom worn.
  const overs = style.overs.filter(([garment]) => top.garment !== 'hoodie' || garment !== 'cardigan');
  const over = random() < style.layered && overs.length ? piece(overs) : null;
  const cold = over ? COLD[over.garment] : undefined;
  const tied = top.garment === 'shirt' && !(cold && random() < cold.neck) && random() < (style.tied ?? 0) * (body === 'female' ? 0.25 : 1);
  const tucked = bottom !== null && (tied || random() < (style.tucked ?? 0));
  // A scarf goes where no hood or high collar is already.
  const wrapped = !tied && cold && !['hoodie', 'roll-neck'].includes(top.garment) && random() < cold.neck;
  const neck = tied ? piece([['tie', 6], ['bow-tie', 1]]) : wrapped ? piece([['scarf', 4], ['snood', 1]]) : null;
  const hands = cold && random() < cold.hands[0] ? piece(cold.hands[1]) : null;
  const belted = top.garment === 'dress' ? random() < 0.3 : tucked && BELTED.includes(bottom?.garment ?? '') && random() < 0.75;
  const waist = belted ? beltOf(dice, top.garment === 'dress') : null;
  return { clothes: { top, bottom, over, hands, waist, neck, tucked }, shoes: pick(style.shoes) };
};

import { CLOTH_PATTERNS, GARMENTS, PATTERN_SIZES, PLAIN_CLOTH, type ClothLook, type ClothPart } from '../clothLook';
import { FINISHES } from '../piercings';
import { FABRICS } from './fabrics';
import { TAILORED_SLOTS, tailoredNamed, type GarmentShape, type ShapeKey, type TailoredSlot } from './garments';
import type { TailoredLook } from './tailored';

/** What a character wears that was made to measure. */

/** A garment, how it is cut and what it is made of. */
export interface TailoredPiece {
  /** One of TAILORED. */
  readonly garment: string;
  readonly shape: GarmentShape;
  readonly look: TailoredLook;
}

export type Wardrobe = Readonly<Record<TailoredSlot, TailoredPiece | null>> & {
  /** The top is worn inside the bottom. */
  readonly tucked: boolean;
};

export const NO_WARDROBE: Wardrobe = { top: null, bottom: null, over: null, hands: null, waist: null, neck: null, tucked: false };

const WHITE = '#f2efe8';
const EARTH = '#5a4632';

/** A garment as it comes, but for what is asked otherwise. */
export const freshPiece = (garment: string, shape: Partial<GarmentShape> = {}, look: Partial<TailoredLook> = {}): TailoredPiece => {
  const { shape: cut, look: comes } = tailoredNamed(garment)!;
  return {
    garment,
    shape: { ...cut, ...shape },
    look: { pattern: 'plain', second: WHITE, size: 1, thread: look.colour ?? comes.colour, worn: 0, dirt: 0, dirtColour: EARTH, washed: 0, creased: 0.15, ...comes, ...look },
  };
};

/** Belts higher than this go round the waist of what is worn on top, and those below it through the loops of trousers. */
const LOOPS_UP_TO = 0.4;
const LOOPED: readonly string[] = ['jeans', 'chinos', 'cargo'];

type Cut = Pick<TailoredPiece, 'garment' | 'shape'> | null | undefined;

/** Whether a belt is worn low, on what is worn below: a dress has nothing there to put it on. */
export const isLow = ({ waist, top }: { waist?: Cut; top?: Cut }): boolean => Boolean(waist && waist.shape.length < LOOPS_UP_TO && top?.garment !== 'dress');
/** Whether a belt goes through the loops of trousers. */
export const throughLoops = (clothes: { waist?: Cut; bottom?: Cut; top?: Cut }): boolean => isLow(clothes) && LOOPED.includes(clothes.bottom?.garment ?? '');

/** Whether what is worn round the neck is tied under a collar, and so goes on before a jacket. */
export const isTied = ({ neck }: { neck?: Pick<TailoredPiece, 'garment'> | null }): boolean => neck?.garment === 'tie' || neck?.garment === 'bow-tie';

export const wearsTailored = (clothes: Wardrobe): boolean => TAILORED_SLOTS.some((slot) => clothes[slot]);

const clamp = (value: unknown, low: number, high: number, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);
const colourOr = (value: unknown, fallback: string): string => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback);
const recordOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;

const readPiece = (stored: unknown, slot: TailoredSlot): TailoredPiece | null => {
  const { garment, shape: cut, look: made } = recordOf(stored);
  const known = typeof garment === 'string' ? tailoredNamed(garment) : undefined;
  if (known?.slot !== slot) return null;
  const { shape, look } = freshPiece(known.id);
  const [ownShape, own] = [recordOf(cut), recordOf(made)];
  const amount = (key: 'worn' | 'dirt' | 'washed' | 'creased') => clamp(own[key], 0, 1, look[key]);
  const colour = colourOr(own.colour, look.colour);
  return {
    garment: known.id,
    shape: Object.fromEntries((Object.keys(shape) as ShapeKey[]).map((key) => [key, clamp(ownShape[key], 0, 1, shape[key])])) as unknown as GarmentShape,
    look: {
      fabric: FABRICS.find(({ id }) => id === own.fabric)?.id ?? look.fabric,
      colour,
      pattern: CLOTH_PATTERNS.find(({ id }) => id === own.pattern)?.id ?? look.pattern,
      second: colourOr(own.second, look.second),
      size: clamp(own.size, PATTERN_SIZES.min, PATTERN_SIZES.max, look.size),
      thread: colourOr(own.thread, look.thread),
      worn: amount('worn'),
      dirt: amount('dirt'),
      dirtColour: colourOr(own.dirtColour, look.dirtColour),
      washed: amount('washed'),
      creased: amount('creased'),
      ...(look.metal ? { metal: FINISHES.find(({ id }) => id === own.metal)?.id ?? look.metal } : {}),
    },
  };
};

export const readWardrobe = (stored: unknown): Wardrobe => {
  const source = recordOf(stored);
  return { ...Object.fromEntries(TAILORED_SLOTS.map((slot) => [slot, readPiece(source[slot], slot)])) as Record<TailoredSlot, TailoredPiece | null>, tucked: source.tucked === true };
};

/** The shape settings a garment has, in the order they are shown. */
const shapeKeys = ({ garment }: TailoredPiece): readonly ShapeKey[] => tailoredNamed(garment)?.sliders ?? [];

const samePiece = (a: TailoredPiece | null, b: TailoredPiece | null): boolean => {
  if (a === b) return true;
  if (!a || !b || a.garment !== b.garment) return false;
  return shapeKeys(a).every((key) => a.shape[key] === b.shape[key]) && (Object.keys(a.look) as (keyof TailoredLook)[]).every((key) => a.look[key] === b.look[key]);
};

/** The places two wardrobes differ in, by name. */
export const changedWardrobe = (a: Wardrobe, b: Wardrobe): string[] => [
  ...TAILORED_SLOTS.filter((slot) => !samePiece(a[slot], b[slot])).map((slot) => `wearing ${slot}`),
  ...(a.tucked === b.tucked ? [] : ['wearing tucked']),
];

type Apart = readonly [garment: string, shape?: Partial<GarmentShape>, look?: Partial<TailoredLook>];
const JEANS: Apart = ['jeans'];
const TEE: Apart = ['tee'];
/** What each of the kit's whole outfits comes apart into. */
const SEPARATES: Readonly<Record<string, { top: Apart; bottom: Apart; over?: Apart; neck?: Apart; tucked?: boolean }>> = {
  'clothes-denim-shirt-jeans': { top: ['shirt', {}, { fabric: 'denim' }], bottom: JEANS },
  'clothes-check-shirt-jeans': { top: ['shirt', {}, { pattern: 'tartan' }], bottom: JEANS },
  'clothes-jacket-jeans': { top: TEE, bottom: JEANS, over: ['bomber'] },
  'clothes-white-tee-jeans': { top: TEE, bottom: JEANS },
  'clothes-blue-tee-jeans': { top: TEE, bottom: JEANS },
  'clothes-long-sleeve-jeans': { top: ['long-sleeve'], bottom: JEANS },
  'clothes-suit-tie': { top: ['shirt'], bottom: ['chinos', {}, { fabric: 'wool' }], over: ['blazer'], neck: ['tie', {}, { pattern: 'plain' }], tucked: true },
  'clothes-overalls': { top: TEE, bottom: JEANS },
  'clothes-fitted-tee-jeans': { top: ['tee', { fit: 0.1 }], bottom: ['jeans', { fit: 0.15 }] },
  'clothes-loose-tee-shorts': { top: ['tee', { fit: 0.6 }], bottom: ['shorts'] },
  'clothes-blouse-skirt': { top: ['shirt', { fit: 0.2 }], bottom: ['skirt'], tucked: true },
  'clothes-crop-top-leggings': { top: ['tee', { fit: 0.1, length: 0.1 }], bottom: ['leggings'] },
};

/** One of the kit's whole outfits as separate clothes, in the colours it was worn in. */
export const separatesOf = (outfit: string, cloth: Partial<Record<ClothPart, ClothLook>>): Wardrobe => {
  const apart = SEPARATES[outfit] ?? { top: TEE, bottom: JEANS };
  const inColour = ([garment, shape, look]: Apart, part: ClothPart): TailoredPiece => {
    const { colour, pattern, second, size } = cloth[part] ?? PLAIN_CLOTH;
    const ground = colour ?? GARMENTS[outfit]?.parts.find((own) => own.part === part)?.colour;
    return freshPiece(garment, shape, { ...look, ...(ground ? { colour: ground } : {}), ...(pattern === 'plain' ? {} : { pattern, second, size }) });
  };
  return {
    ...NO_WARDROBE,
    top: inColour(apart.top, apart.over ? 'under' : 'top'),
    bottom: inColour(apart.bottom, 'bottom'),
    over: apart.over ? inColour(apart.over, 'top') : null,
    neck: apart.neck ? inColour(apart.neck, 'tie') : null,
    tucked: apart.tucked ?? false,
  };
};

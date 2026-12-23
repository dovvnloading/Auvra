import type { KitItem } from './kit';

/** How a character's surfaces take the light: the same on the creator's stage and in the model it writes. */

/** How rough each kind of surface is, where the kit does not say. */
const ROUGHNESS: Readonly<Record<string, number>> = { hair: 0.4, eyebrows: 0.7, eyelashes: 0.6, clothes: 0.85, fur: 0.68 };

/** Hair on the face is coarser than on the head: it hardly shines. */
export const BEARD_ROUGHNESS = 0.62;
export const BEARD_SPECULAR = 0.5;
/** Fur is finer still, and lies every way: it shines softly, all over. */
export const FUR_SPECULAR = 0.45;

export const roughnessOf = (item: KitItem): number => (item.kind === 'eyes' ? EYES.roughness : item.material.roughness ?? ROUGHNESS[item.kind] ?? 0.6);

/** Eyes: a soft white and iris under a clear, wet coat. */
export const EYES = { roughness: 0.42, coat: 1, coatRoughness: 0.025 } as const;
/** How bright irises that shine of themselves are at their brightest, against their colour in plain light. */
export const EYES_BRIGHTEST = 2.2;

/** Teeth sit in the shade of the mouth, which nothing else tells the light. */
export const TEETH_SHADE = 0.92;

/** Jewellery and glasses mirror the light round them more than their pictures alone say: they are polished. */
export const isPolished = ({ kind, id }: Pick<KitItem, 'kind' | 'id'>): boolean => kind === 'jewellery' || id === 'glasses';
export const JEWELLERY_COAT = { coat: 0.35, coatRoughness: 0.04 } as const;

/** Glass is clear but for what its picture covers, and mirrors all it can. The cover is a little under 1, or it would be drawn as a card is: solid in the middle, see-through at its edge. */
export const LENSES = { cover: 0.99, bends: 2, coat: 1, coatRoughness: 0.02 } as const;

/** Teeth and gums are wet: a thin clear coat, which the lips keep from mirroring all it would in the open. */
export const SPIT = { coat: 0.55, coatRoughness: 0.07 } as const;

/** What is in the mouth has the lips round it, not the sky: it mirrors this much of what it would in the open. */
export const MOUTH_SPECULAR: Readonly<Record<string, number>> = { teeth: 0.45, tongue: 0.1 };

/** How strong hair's highlights are against another surface's: half its light is lost among the strands. */
export const HAIR_SPECULAR = 0.85;

/** The sheets of a hair style lie under its locks, where less light gets. */
export const HAIR_UNDER_SHADE = 0.72;

/** Coily hair shines in points, not in bands, and coils that stand every way scatter light: the less it shines, the rougher it is. */
export const coilsRoughness = (shine: number): number => 0.86 - 0.36 * shine;
export const COILS_RELIEF = 1.2;

/** How far highlights are drawn out across hair's strands (0 to 1). */
export const HAIR_DRAWN_OUT = 0.8;

/** Light passes into a strand and out again, so hair's highlights take on some of its colour: this much of it. */
const HAIR_TINT = 0.6;

/** The colour of hair's highlights, from its own (both in linear light). */
export const hairHighlight = (colour: readonly [number, number, number]): [number, number, number] => {
  const strongest = Math.max(...colour, 1e-3);
  return colour.map((value) => 1 - HAIR_TINT + HAIR_TINT * (value / strongest)) as [number, number, number];
};

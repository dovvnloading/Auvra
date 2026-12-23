import { DEFAULT_MACROS, canDiffer, fromSides, isOneWay, sidesOf, type BodyMacros } from './body';
import { CLOTH_PARTS, CLOTH_PATTERNS, GARMENTS, PATTERN_SIZES, PLAIN_CLOTH, SLOT_PARTS, isUndyed, type ClothLook, type ClothPart } from './clothLook';
import { BEARDS, MAKEUP_COLOURS, PLAIN_SKIN, SCARS, type MakeupColours, type SkinDetails } from './detail';
import { NO_FANTASY, changedFantasy, readFantasy, type Fantasy } from './fantasy';
import { readGlasses, sameGlasses, type Glasses } from './glasses';
import { NO_BEADS, readBeads, sameBeads, type HairBeads } from './hairBeads';
import { PLAIN_DYE, readDye, sameDye, type HairDye } from './hairDye';
import type { CharacterKit, KitItemKind, KitItemSlot, KitSlider } from './kit';
import { readSculpt } from './sculpt';
import { isEyeColour } from './skin';
import { NO_MARKS, readMarks, sameMarks, type MarkLayer } from './skinMarks';
import { NO_WARDROBE, changedWardrobe, freshPiece, isTied, readWardrobe, separatesOf, type Wardrobe } from './tailor/wardrobe';
import type { TailoredSlot } from './tailor/garments';
import { NO_PIERCINGS, changedPiercings, readPiercings, type Piercings } from './piercings';
import { NO_TAKES, readTakes, sameTakes, type Take } from './takes';
import { PLAIN_TEETH, changedTeeth, readTeeth, type TeethLook } from './teeth';

/**
 * Everything the creator knows about one character. A character's model carries its recipe, so the
 * creator can open the model again and carry on where it left off.
 */
export interface CharacterRecipe {
  version: 1;
  macros: BodyMacros;
  /** Detail slider values by slider id; a slider left out is at 0. */
  details: Record<string, number>;
  /** How far the left and the right are from alike, by slider id: so much more on the character's left, and less on the right. */
  uneven: Record<string, number>;
  /** What has been sculpted by hand over all that, or null (sculpt.ts). */
  sculpt: string | null;
  /** 0 the lightest skin, 1 the darkest. */
  skinTone: number;
  /** One of EYE_COLOURS, or any colour as #rrggbb. */
  eyeColour: string;
  /** As #rrggbb. Brows and lashes take it too. */
  hairColour: string;
  hair: string | null;
  /** Other colours at the hair's roots, ends or in streaks, and grey in it. */
  dye: HairDye;
  /** Beads, cuffs and shells in braids, twists and locs; other hair keeps them for when it is one of those. */
  hairBeads: HairBeads;
  /** How much the hair swings: 0 hardly, 0.5 as such hair does, 1 twice that. */
  sway: number;
  /** How long the hair is: 0 as its style is made, down to -1 the shortest and up to 1 the longest it can be. */
  hairLength: number;
  brows: string | null;
  lashes: string | null;
  outfit: string | null;
  shoes: string | null;
  hat: string | null;
  /** Freckles, stubble, make-up and the like: how much of each. */
  skin: SkinDetails;
  makeup: MakeupColours;
  /** Which of SCARS. */
  scars: string[];
  /** One of BEARDS, or none. */
  beard: string | null;
  /** As #rrggbb, or null for the hair's own. */
  beardColour: string | null;
  /** How much of it has gone grey, 0 to 1, or null for as much as the hair. */
  beardGrey: number | null;
  /** The colour of the brows and lashes, or null for the hair's own. */
  browColour: string | null;
  /** The parts of the clothes that are not as the kit has them. */
  cloth: Partial<Record<ClothPart, ClothLook>>;
  /** What it wears that was made to measure, in place of a whole outfit or over one. */
  clothes: Wardrobe;
  glasses: Glasses | null;
  /** How the teeth are coloured and stand, and the work done on them. */
  teeth: TeethLook;
  /** Where the skin is pierced, and what is worn there. */
  piercings: Piercings;
  /** Tattoos, scars, paint and the like put on the skin by hand, the lowest first. */
  marks: readonly MarkLayer[];
  /** What it has that no person has: skin, eyes and ears of another kind. */
  fantasy: Fantasy;
  /** Lines it says and performances of its face, saved with it as animations. */
  takes: readonly Take[];
}

export const RECIPE_VERSION = 1;

/** Hair that swings as such hair does. */
export const NATURAL_SWAY = 0.5;

/** The add-ons a recipe chooses, by what they are. */
export type RecipeItemKey = 'hair' | 'brows' | 'lashes' | 'outfit' | 'shoes' | 'hat';

export const RECIPE_ITEM_KINDS: Readonly<Record<RecipeItemKey, { kind: KitItemKind; slot?: KitItemSlot }>> = {
  hair: { kind: 'hair' },
  brows: { kind: 'eyebrows' },
  lashes: { kind: 'eyelashes' },
  outfit: { kind: 'clothes', slot: 'outfit' },
  shoes: { kind: 'clothes', slot: 'shoes' },
  hat: { kind: 'clothes', slot: 'hat' },
};

/** Whether one of the kit's outfits has a tie of its own. */
const hasTie = (outfit: string): boolean => Boolean(GARMENTS[outfit]?.parts.some(({ part }) => part === 'tie'));

/** The recipe with a shape setting at a value, on both sides or on one: `side` is of the character's own left and right. */
export const withShape = (kit: CharacterKit, recipe: CharacterRecipe, slider: KitSlider, value: number, side: 'both' | 'left' | 'right'): CharacterRecipe => {
  const { id } = slider;
  let set = { value, by: recipe.uneven[id] ?? 0 };
  if (side === 'both' || !canDiffer(kit, slider)) {
    // What sets the sides apart stays, so neither goes past its end.
    const room = Math.abs(set.by);
    set.value = Math.min(1 - room, Math.max((isOneWay(slider) ? 0 : -1) + room, value));
  } else {
    const [left, right] = sidesOf(slider, recipe.details, recipe.uneven);
    set = side === 'left' ? fromSides(value, right) : fromSides(left, value);
  }
  const next = { ...recipe, details: { ...recipe.details }, uneven: { ...recipe.uneven } };
  if (set.value) next.details[id] = set.value;
  else delete next.details[id];
  if (set.by) next.uneven[id] = set.by;
  else delete next.uneven[id];
  return next;
};

/** A character's shape settings as they are on one side. */
export const shapesOn = (kit: CharacterKit, { details, uneven }: CharacterRecipe, side: 'left' | 'right'): Record<string, number> => {
  const own = { ...details };
  for (const slider of kit.sliders) if (uneven[slider.id]) own[slider.id] = sidesOf(slider, details, uneven)[side === 'left' ? 0 : 1];
  return own;
};

/** The recipe with those of one side's shape settings that `details` changes. */
export const withShapesOn = (kit: CharacterKit, recipe: CharacterRecipe, details: Readonly<Record<string, number>>, side: 'left' | 'right'): CharacterRecipe => {
  const now = shapesOn(kit, recipe, side);
  return kit.sliders.reduce((next, slider) => {
    const value = details[slider.id] ?? 0;
    return value === (now[slider.id] ?? 0) ? next : withShape(kit, next, slider, value, side);
  }, recipe);
};

/** The recipe wearing something else, or nothing, there. New clothes come in their own colours. */
export const wearing = (recipe: CharacterRecipe, key: RecipeItemKey, id: string | null): CharacterRecipe => {
  const next = { ...recipe, [key]: id };
  if ((key === 'outfit' || key === 'shoes' || key === 'hat') && recipe[key] !== id) {
    next.cloth = { ...recipe.cloth };
    for (const part of SLOT_PARTS[key]) delete next.cloth[part];
  }
  // An outfit is a top and a bottom in one.
  if (key === 'outfit' && id) next.clothes = { ...recipe.clothes, top: null, bottom: null, ...(hasTie(id) && isTied(recipe.clothes) ? { neck: null } : {}) };
  // Another style comes as it is made.
  if (key === 'hair' && recipe.hair !== id) next.hairLength = 0;
  return next;
};

/** The recipe wearing a garment made to measure in a place, or nothing there. A whole outfit comes apart for it: the rest of it stays on. */
export const dressedIn = (recipe: CharacterRecipe, slot: TailoredSlot, garment: string | null): CharacterRecipe => {
  const tied = garment !== null && isTied({ neck: { garment } });
  const apart = recipe.outfit !== null && (slot === 'top' || slot === 'bottom' || (tied && hasTie(recipe.outfit)));
  if (!apart && (recipe.clothes[slot]?.garment ?? null) === garment) return recipe;
  const piece = garment ? freshPiece(garment) : null;
  if (!recipe.outfit || !apart) {
    const { top, bottom } = recipe.clothes;
    // A dress is worn on its own, and a top in place of one with something below it.
    const below = garment === 'dress' ? null : slot === 'top' && piece && top?.garment === 'dress' && !bottom ? freshPiece('jeans') : bottom;
    return { ...recipe, clothes: { ...recipe.clothes, bottom: below, [slot]: piece } };
  }
  const { over, ...rest } = separatesOf(recipe.outfit, recipe.cloth);
  const next = wearing(recipe, 'outfit', null);
  const { hands, waist, neck } = recipe.clothes;
  return { ...next, clothes: { ...rest, hands, waist, neck: neck ?? (slot === 'top' && garment !== 'shirt' ? null : rest.neck), over: recipe.clothes.over ?? over, [slot]: piece, ...(garment === 'dress' ? { bottom: null, over: recipe.clothes.over } : {}) } };
};

/** A starting character of each kind. */
export const startingRecipe = (body: 'female' | 'male'): CharacterRecipe => ({
  version: RECIPE_VERSION,
  macros: { ...DEFAULT_MACROS, gender: body === 'female' ? 0 : 1 },
  // A brow at rest, and lips that just begin to smile.
  details: body === 'female'
    ? { 'eyebrows-angle-down-up': 0.45, 'eyebrows-trans-down-up': 0.35, 'mouth-angles-down-up': 0.35 }
    : { 'eyebrows-angle-down-up': 0.3, 'eyebrows-trans-down-up': 0.3, 'mouth-angles-down-up': 0.2 },
  uneven: {},
  sculpt: null,
  skinTone: 0.15,
  eyeColour: 'brown',
  hairColour: body === 'female' ? '#4a3123' : '#2e2119',
  hair: body === 'female' ? 'hair-long-straight' : 'hair-short-tousled',
  dye: PLAIN_DYE,
  hairBeads: NO_BEADS,
  sway: NATURAL_SWAY,
  hairLength: 0,
  brows: body === 'female' ? 'brows-5' : 'brows-1',
  lashes: body === 'female' ? 'lashes-2' : 'lashes-1',
  outfit: body === 'female' ? 'clothes-fitted-tee-jeans' : 'clothes-white-tee-jeans',
  shoes: 'clothes-white-trainers',
  hat: null,
  skin: { ...PLAIN_SKIN },
  makeup: { ...MAKEUP_COLOURS },
  scars: [],
  beard: null,
  beardColour: null,
  beardGrey: null,
  browColour: null,
  cloth: {},
  clothes: NO_WARDROBE,
  glasses: null,
  teeth: PLAIN_TEETH,
  piercings: NO_PIERCINGS,
  marks: NO_MARKS,
  fantasy: NO_FANTASY,
  takes: NO_TAKES,
});

const clamp = (value: unknown, low: number, high: number, fallback: number): number => (
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback
);

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const colourOr = <T,>(value: unknown, fallback: T): string | T => (typeof value === 'string' && HEX_COLOUR.test(value) ? value.toLowerCase() : fallback);
const recordOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;

const readCloth = (stored: unknown): CharacterRecipe['cloth'] => {
  const cloth: CharacterRecipe['cloth'] = {};
  for (const part of CLOTH_PARTS) {
    const { colour, pattern, second, size } = recordOf(recordOf(stored)[part]);
    const look: ClothLook = {
      colour: colourOr(colour, null),
      pattern: CLOTH_PATTERNS.find(({ id }) => id === pattern)?.id ?? 'plain',
      second: colourOr(second, PLAIN_CLOTH.second),
      size: clamp(size, PATTERN_SIZES.min, PATTERN_SIZES.max, PLAIN_CLOTH.size),
    };
    if (!isUndyed(look)) cloth[part] = look;
  }
  return cloth;
};

/**
 * A recipe as this kit can make it, from what was stored (perhaps by another version): settings
 * clamped to their ranges, unknown sliders and add-ons dropped. Throws if it is not a recipe at all.
 */
export const readRecipe = (kit: CharacterKit, stored: unknown): CharacterRecipe => {
  if (!stored || typeof stored !== 'object') throw new Error('This model holds no character recipe.');
  const source = stored as Partial<Record<keyof CharacterRecipe, unknown>>;
  const fallback = startingRecipe('male');
  const storedMacros = (source.macros && typeof source.macros === 'object' ? source.macros : {}) as Partial<Record<keyof BodyMacros, unknown>>;
  const macros = Object.fromEntries((Object.keys(DEFAULT_MACROS) as (keyof BodyMacros)[]).map((key) => [key, clamp(storedMacros[key], 0, 1, DEFAULT_MACROS[key])])) as unknown as BodyMacros;
  const details: Record<string, number> = {};
  const storedDetails = (source.details && typeof source.details === 'object' ? source.details : {}) as Record<string, unknown>;
  const uneven: Record<string, number> = {};
  for (const slider of kit.sliders) {
    const least = isOneWay(slider) ? 0 : -1;
    const value = clamp(storedDetails[slider.id], least, 1, 0);
    if (value) details[slider.id] = value;
    // Neither side goes past the slider's ends.
    const room = Math.min(1 - value, value - least);
    const by = clamp(recordOf(source.uneven)[slider.id], -room, room, 0);
    if (by && canDiffer(kit, slider)) uneven[slider.id] = by;
  }
  const itemOf = (key: RecipeItemKey): string | null => {
    const id = source[key];
    if (id === null) return null;
    const item = typeof id === 'string' ? kit.item(id) : null;
    const { kind, slot } = RECIPE_ITEM_KINDS[key];
    return item && item.kind === kind && item.slot === slot ? item.id : fallback[key];
  };
  const eyeColour = typeof source.eyeColour === 'string' && isEyeColour(source.eyeColour) ? source.eyeColour.toLowerCase() : fallback.eyeColour;
  return {
    version: RECIPE_VERSION,
    macros,
    details,
    uneven,
    sculpt: readSculpt(kit, source.sculpt),
    skinTone: clamp(source.skinTone, 0, 1, fallback.skinTone),
    eyeColour,
    hairColour: colourOr(source.hairColour, fallback.hairColour),
    hair: itemOf('hair'),
    dye: readDye(source.dye),
    hairBeads: readBeads(source.hairBeads),
    sway: clamp(source.sway, 0, 1, NATURAL_SWAY),
    hairLength: clamp(source.hairLength, -1, 1, 0),
    brows: itemOf('brows'),
    lashes: itemOf('lashes'),
    outfit: itemOf('outfit'),
    shoes: itemOf('shoes'),
    hat: itemOf('hat'),
    skin: Object.fromEntries((Object.keys(PLAIN_SKIN) as (keyof SkinDetails)[]).map((key) => [key, clamp(recordOf(source.skin)[key], 0, 1, PLAIN_SKIN[key])])) as unknown as SkinDetails,
    makeup: Object.fromEntries((Object.keys(MAKEUP_COLOURS) as (keyof MakeupColours)[]).map((key) => [key, colourOr(recordOf(source.makeup)[key], MAKEUP_COLOURS[key])])) as unknown as MakeupColours,
    scars: Array.isArray(source.scars) ? SCARS.map(({ id }) => id).filter((id) => (source.scars as unknown[]).includes(id)) : [],
    beard: BEARDS.find(({ id }) => id === source.beard)?.id ?? null,
    beardColour: colourOr(source.beardColour, null),
    beardGrey: typeof source.beardGrey === 'number' ? clamp(source.beardGrey, 0, 1, 0) : null,
    browColour: colourOr(source.browColour, null),
    cloth: readCloth(source.cloth),
    clothes: readWardrobe(source.clothes),
    glasses: readGlasses(source.glasses),
    teeth: readTeeth(source.teeth),
    piercings: readPiercings(source.piercings),
    marks: readMarks(source.marks),
    fantasy: readFantasy(source.fantasy, isEyeColour),
    takes: readTakes(source.takes),
  };
};

/** The add-ons a recipe wears, eyes, teeth and tongue always among them. */
export const wornItemIds = (recipe: CharacterRecipe): string[] => [
  'eyes', 'teeth', 'tongue',
  ...[recipe.brows, recipe.lashes, recipe.hair, recipe.outfit, recipe.shoes, recipe.hat].filter((id): id is string => !!id),
];

const sameCloth = (a: ClothLook = PLAIN_CLOTH, b: ClothLook = PLAIN_CLOTH): boolean =>
  a.colour === b.colour && a.pattern === b.pattern && (a.pattern === 'plain' || (a.second === b.second && a.size === b.size));

/** The settings two recipes differ in, by name. */
export const changedSettings = (a: CharacterRecipe, b: CharacterRecipe): string[] => [
  ...(Object.keys(DEFAULT_MACROS) as (keyof BodyMacros)[]).filter((key) => a.macros[key] !== b.macros[key]),
  ...[...new Set([...Object.keys(a.details), ...Object.keys(b.details)])].filter((id) => (a.details[id] ?? 0) !== (b.details[id] ?? 0)).sort(),
  ...[...new Set([...Object.keys(a.uneven), ...Object.keys(b.uneven)])].filter((id) => (a.uneven[id] ?? 0) !== (b.uneven[id] ?? 0)).sort().map((id) => `${id} sides`),
  ...(a.sculpt === b.sculpt ? [] : ['sculpt']),
  ...(['skinTone', 'eyeColour', 'hairColour', 'hairLength', 'sway', 'beard', 'beardColour', 'beardGrey', 'browColour', ...Object.keys(RECIPE_ITEM_KINDS) as RecipeItemKey[]] as const).filter((key) => a[key] !== b[key]),
  ...(sameDye(a.dye, b.dye) ? [] : ['dye']),
  ...(sameBeads(a.hairBeads, b.hairBeads) ? [] : ['beads']),
  ...(Object.keys(PLAIN_SKIN) as (keyof SkinDetails)[]).filter((key) => a.skin[key] !== b.skin[key]).map((key) => `skin ${key}`),
  ...(Object.keys(MAKEUP_COLOURS) as (keyof MakeupColours)[]).filter((key) => a.makeup[key] !== b.makeup[key]).map((key) => `makeup ${key}`),
  ...(a.scars.join() === b.scars.join() ? [] : ['scars']),
  ...CLOTH_PARTS.filter((part) => !sameCloth(a.cloth[part], b.cloth[part])).map((part) => `cloth ${part}`),
  ...changedWardrobe(a.clothes, b.clothes),
  ...(sameGlasses(a.glasses, b.glasses) ? [] : ['glasses']),
  ...changedTeeth(a.teeth, b.teeth),
  ...changedPiercings(a.piercings, b.piercings),
  ...(sameMarks(a.marks, b.marks) ? [] : ['marks']),
  ...changedFantasy(a.fantasy, b.fantasy),
  ...(sameTakes(a.takes, b.takes) ? [] : ['takes']),
];

/** Whether two recipes make the same character. */
export const sameRecipe = (a: CharacterRecipe, b: CharacterRecipe): boolean => a === b || changedSettings(a, b).length === 0;

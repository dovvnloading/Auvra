import type { StrandPlaces } from './hairStrands';
import type { CharacterRecipe } from './recipe';
import { smooth } from './scalp';

/**
 * THE COLOURS OF HAIR
 *
 * Hair has a colour, and on it another at its roots, at its ends or in streaks. Its pictures are painted in one colour, the
 * brightest of them all channel by channel, and every strand is tinted from that to its own: so a colour can change anywhere
 * along a strand, on the stage and in the saved model alike, and costs nothing to draw. Grey comes in hair by hair, and so do
 * highlights, which is finer than strands are: those are in the pictures, and how much of them there is at a place in the tints.
 */

export const STREAK_PLACES = [
  { id: 'through', label: 'All over' },
  { id: 'front', label: 'Front pieces' },
  { id: 'left', label: 'Left half' },
  { id: 'right', label: 'Right half' },
] as const;
export type StreakPlace = typeof STREAK_PLACES[number]['id'];

export interface HairDye {
  /** The colours, as #rrggbb, or null for the hair's own; and how far each reaches, 0 to 1. */
  roots: string | null;
  rootsReach: number;
  tips: string | null;
  tipsReach: number;
  /** How softly those run into the hair's colour: 0 a sharp line, 1 over a long way. */
  melt: number;
  streaks: string | null;
  streaksWhere: StreakPlace;
  streaksAmount: number;
  /** How much of it has gone grey, the temples first. */
  grey: number;
}

export const PLAIN_DYE: HairDye = { roots: null, rootsReach: 0.25, tips: null, tipsReach: 0.45, melt: 0.6, streaks: null, streaksWhere: 'through', streaksAmount: 0.35, grey: 0 };

/** Hair gone grey, as it looks among the rest. */
export const GREY = '#cbc7c0';
/** How many hairs are grey, where hair greys as at the temples (1) or as at the crown (0). White shows long before half of it is. */
const greyHairs = (grey: number, temple: number): number => 1 - (1 - grey ** 2) ** (1 + 1.6 * temple);

type Colour = [number, number, number];
const toLinear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toSrgb = (value: number): number => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const hexOf = (linear: readonly number[]): string => `#${linear.map((value) => Math.round(255 * toSrgb(value)).toString(16).padStart(2, '0')).join('')}`;
const linearOf = (hex: string): Colour => [1, 3, 5].map((at) => toLinear(Number.parseInt(hex.slice(at, at + 2), 16) / 255)) as Colour;

/** What a head of hair or a beard is coloured by. */
export interface HairLook { colour: string; dye: HairDye }

/** What someone's hair is before it is dyed, which their brows and beard are too: the colour it grows out in. */
export const naturalHair = ({ hairColour, dye }: Pick<CharacterRecipe, 'hairColour' | 'dye'>): string => dye.roots ?? hairColour;
export const hairLook = ({ hairColour, dye }: Pick<CharacterRecipe, 'hairColour' | 'dye'>): HairLook => ({ colour: hairColour, dye });
export const beardLook = (recipe: Pick<CharacterRecipe, 'hairColour' | 'dye' | 'beardColour' | 'beardGrey'>): HairLook => (
  { colour: recipe.beardColour ?? naturalHair(recipe), dye: { ...PLAIN_DYE, grey: recipe.beardGrey ?? recipe.dye.grey } }
);

const coloursIn = ({ colour, dye }: HairLook): string[] => [colour, dye.roots, dye.tips, dye.streaks, dye.grey > 0 ? GREY : null].filter((hex): hex is string => hex !== null);

/** Whether it is of more than one colour. */
export const isDyed = (look: HairLook): boolean => coloursIn(look).some((hex) => hex !== look.colour);

/** How a head of hair's pictures are painted. */
export interface HairPainted {
  /** No strand is brighter than this in red, green or blue. As #rrggbb. */
  colour: string;
  /** How many of its hairs are of that, 0 to 1, as grey ones are or the lighter ones of two colours, and what the colour of the others is times. */
  grey: number;
  among: Colour;
}

/** Of the hairs of streaked hair how many are the lighter ones, and how far they are from the darker ones, for how far the colours are. */
const [LIGHTER, MIXED_BY] = [0.5, 0.42];

export const paintedFor = (look: HairLook): HairPainted => {
  const { colour, dye } = look;
  const all = coloursIn(look);
  const brightest = `#${[1, 3, 5].map((at) => all.map((hex) => hex.slice(at, at + 2)).reduce((most, one) => (Number.parseInt(one, 16) > Number.parseInt(most, 16) ? one : most))).join('')}`;
  if (dye.streaks && dye.streaksWhere === 'through') {
    // Lighter and darker hairs lie side by side in every lock, only not as far apart as the two colours are.
    const [one, other] = [linearOf(colour), linearOf(dye.streaks)];
    const among = one.map((value, axis) => (Math.min(value, other[axis]) / Math.max(value, other[axis], 1e-4)) ** MIXED_BY) as Colour;
    // Painted lighter by what the darker ones take away, so that a lock that is all streak is of its colour.
    const lighter = linearOf(brightest).map((value, axis) => Math.min(1, value / (LIGHTER + (1 - LIGHTER) * among[axis])));
    return { colour: hexOf(lighter), grey: LIGHTER, among };
  }
  // Dye covers grey: hairs that are dyed are not told apart.
  if (!dye.grey || dye.roots || dye.tips || dye.streaks) return { colour: brightest, grey: 0, among: [1, 1, 1] };
  const [own, most] = [linearOf(colour), linearOf(brightest)];
  return { colour: brightest, grey: greyHairs(dye.grey, 0.4), among: own.map((value, axis) => value / (most[axis] || 1)) as Colour };
};
/** What tells one way of painting from another. */
export const paintedKey = ({ colour, grey, among }: HairPainted): string => `${colour} ${[grey, ...among].map((value) => value.toFixed(3)).join(' ')}`;

/** The colour hair is as it leaves the skin. */
export const rootColour = ({ colour, dye }: HairLook): string => {
  if (dye.roots || !dye.grey) return dye.roots ?? colour;
  return `#${[1, 3, 5].map((at) => {
    const [from, to] = [colour, GREY].map((hex) => Number.parseInt(hex.slice(at, at + 2), 16) ** 2);
    return Math.round(Math.sqrt(from + (to - from) * greyHairs(dye.grey, 0))).toString(16).padStart(2, '0');
  }).join('')}`;
};

/** How gradually one lock has more of a streak than another. */
const UNEVENLY = 0.3;
/** How far back from the front of the hair front pieces reach, at the least and the most, in decimetres. */
const FRONT = [0.1, 1.5] as const;
/** How much of a place streaks take, on a strand growing there. */
const streaked = (places: StrandPlaces, point: number, { streaksWhere, streaksAmount }: HairDye): number => {
  const [x, y, z] = [places.home[point * 3], places.home[point * 3 + 1], places.home[point * 3 + 2]];
  const strand = places.strand[point];
  if (streaksWhere === 'front') {
    // The front is the hairline over the forehead, and below it what falls beside the face.
    const back = 0.82 + 0.38 * smooth(7.3, 8.1, y) - z;
    const reach = FRONT[0] + (FRONT[1] - FRONT[0]) * streaksAmount;
    return smooth(reach + 0.06, reach - 0.06, back + (strand < 0 ? 0 : (strand - 0.5) * 0.12));
  }
  const side = streaksWhere === 'left' ? smooth(-0.03, 0.03, x) : streaksWhere === 'right' ? smooth(0.03, -0.03, x) : 1;
  // They start a little out from the skin, but for where a whole half is dyed.
  const out = streaksWhere === 'through' || streaksAmount < 1 ? smooth(-0.03, 0.11, places.along[point] + (strand < 0 ? 0 : (strand - 0.5) * 0.05)) : 1;
  if (strand < 0) return side * out * streaksAmount;
  // Some locks take more of it than others, until all of them have it.
  const taking = streaksAmount * (1 + 2 * UNEVENLY) - UNEVENLY;
  return side * out * smooth(taking + UNEVENLY, taking - UNEVENLY, strand);
};

/** How far a strand growing at a place has gone grey: at the temples long before the crown. */
const greyed = (places: StrandPlaces, point: number, grey: number): number => {
  if (!grey) return 0;
  const [x, y, z] = [places.home[point * 3], places.home[point * 3 + 1], places.home[point * 3 + 2]];
  const temple = smooth(0.45, 0.75, Math.abs(x)) * smooth(8.1, 7.8, y) * smooth(6.6, 6.9, y) * smooth(0, 0.45, z);
  const share = greyHairs(grey, temple);
  const strand = places.strand[point];
  if (strand < 0) return share;
  // Another chance than the one streaks go by: here a little more, there a little less.
  return Math.min(1, Math.max(0, share + (((strand * 7.13 + 0.37) % 1) - 0.5) * 0.9 * share * (1 - share)));
};

/**
 * What each point's painted colour is times: its own light and shade (`tints`, 255 being 1), and the colour of its strand
 * there against the one its pictures are painted in.
 */
export const dyedTints = (places: StrandPlaces, tints: Uint8Array | null, look: HairLook, painted = paintedFor(look)): Float32Array => {
  const { dye } = look;
  const count = places.along.length;
  const out = new Float32Array(count * 3);
  // What its pictures have on the whole, grey hairs and others taken together.
  const whole = linearOf(painted.colour).map((value, axis) => value * (painted.grey + (1 - painted.grey) * painted.among[axis])) as Colour;
  // Painted as it is to be, nothing is brighter than its pictures.
  const most = paintedKey(painted) === paintedKey(paintedFor(look)) ? 1 : Infinity;
  const [own, roots, tips, streaks, grey] = [look.colour, dye.roots, dye.tips, dye.streaks, GREY].map((hex) => hex && linearOf(hex)) as [Colour, Colour | null, Colour | null, Colour | null, Colour];
  const rootsTo = 0.015 + 0.6 * dye.rootsReach ** 1.5;
  const rootsRun = rootsTo * (0.12 + 1.3 * dye.melt);
  const tipsFrom = 0.97 - 0.92 * dye.tipsReach;
  const tipsRun = 0.02 + 0.75 * dye.melt * Math.min(0.7, 1 - tipsFrom + 0.1);
  const colour: Colour = [0, 0, 0];
  const into = (other: Colour, share: number) => {
    if (share > 0) for (let axis = 0; axis < 3; axis += 1) colour[axis] += (other[axis] - colour[axis]) * share;
  };
  for (let point = 0; point < count; point += 1) {
    // No two strands change colour at quite the same place.
    const uneven = places.strand[point] < 0 ? 0 : places.strand[point] - 0.5;
    const along = places.along[point];
    colour[0] = own[0];
    colour[1] = own[1];
    colour[2] = own[2];
    into(grey, greyed(places, point, dye.grey));
    if (tips) into(tips, smooth(tipsFrom - tipsRun / 2, tipsFrom + tipsRun / 2, along + uneven * (0.03 + 0.16 * dye.melt)));
    if (streaks) into(streaks, streaked(places, point, dye));
    if (roots) into(roots, 1 - smooth(rootsTo - rootsRun / 2, rootsTo + rootsRun / 2, along + uneven * rootsTo * 0.6));
    for (let axis = 0; axis < 3; axis += 1) out[point * 3 + axis] = (tints ? tints[point * 3 + axis] / 255 : 1) * Math.min(most, colour[axis] / (whole[axis] || 1));
  }
  return out;
};

const channels = (hex: string): number[] => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const towards = (hex: string, to: readonly number[], share: number): string => `#${channels(hex).map((from, at) => Math.round(from + (to[at] - from) * share).toString(16).padStart(2, '0')).join('')}`;
const lightness = (hex: string): number => channels(hex).reduce((sum, value) => sum + value, 0) / 765;
const isFair = (hex: string): boolean => lightness(hex) > 0.43;
/** So dark that nothing darker shows on it. */
const isDark = (hex: string): boolean => lightness(hex) < 0.17;
/** Hair as it bleaches: towards gold, and gold towards the palest. */
const bleached = (hex: string, share: number): string => towards(hex, isFair(hex) ? [246, 234, 208] : [226, 192, 138], share);
const darkened = (hex: string, share: number): string => towards(hex, [36, 19, 12], share);

/** Colours to dye hair of one colour with, until others are chosen. */
export const suggestedDyes = (colour: string): Record<'roots' | 'tips' | 'streaks', string> => ({
  roots: isDark(colour) ? '#a5a09a' : darkened(colour, 0.7),
  tips: isFair(colour) ? darkened(colour, 0.6) : bleached(colour, 0.7),
  streaks: bleached(colour, 0.55),
});

/** Ways hair is often coloured, to start from: each goes with the hair's own colour. */
export const DYE_LOOKS: readonly { id: string; label: string; of: (colour: string) => Partial<HairDye> }[] = [
  { id: 'plain', label: 'One colour', of: () => ({}) },
  { id: 'highlights', label: 'Highlights', of: (colour) => ({ streaks: suggestedDyes(colour).streaks, streaksAmount: 0.35 }) },
  { id: 'lowlights', label: 'Lowlights', of: (colour) => ({ streaks: isDark(colour) ? '#5e2a1c' : darkened(colour, 0.55), streaksAmount: 0.35 }) },
  { id: 'melted', label: 'Ombré', of: (colour) => ({ tips: suggestedDyes(colour).tips, tipsReach: 0.5, melt: 0.8 }) },
  { id: 'dipped', label: 'Dip-dyed', of: () => ({ tips: '#c2417c', tipsReach: 0.3, melt: 0.12 }) },
  { id: 'grown', label: 'Grown-out roots', of: (colour) => ({ roots: suggestedDyes(colour).roots, rootsReach: 0.22, melt: 0.5 }) },
  { id: 'framed', label: 'Framed face', of: (colour) => ({ streaks: bleached(colour, 0.75), streaksWhere: 'front', streaksAmount: 0.15 }) },
  { id: 'split', label: 'Two halves', of: (colour) => ({ streaks: isFair(colour) ? '#1a1613' : '#e2d3b4', streaksWhere: 'left', streaksAmount: 1 }) },
  { id: 'grey', label: 'Salt and pepper', of: () => ({ grey: 0.45 }) },
];

const clamped = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback);
const DYE_AMOUNTS = ['rootsReach', 'tipsReach', 'melt', 'streaksAmount', 'grey'] as const;
const DYE_COLOURS = ['roots', 'tips', 'streaks'] as const;

/** A dye as stored, or what can be read of one. */
export const readDye = (stored: unknown): HairDye => {
  const source = (stored && typeof stored === 'object' ? stored : {}) as Partial<Record<keyof HairDye, unknown>>;
  const dye: HairDye = { ...PLAIN_DYE };
  for (const key of DYE_AMOUNTS) dye[key] = clamped(source[key], PLAIN_DYE[key]);
  for (const key of DYE_COLOURS) {
    const value = source[key];
    dye[key] = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
  }
  dye.streaksWhere = STREAK_PLACES.find(({ id }) => id === source.streaksWhere)?.id ?? PLAIN_DYE.streaksWhere;
  return dye;
};

/** What of a dye can be seen; what goes with a colour that is not there cannot. */
const seenOf = (dye: HairDye): readonly unknown[] => [
  dye.roots, dye.roots && dye.rootsReach, dye.tips, dye.tips && dye.tipsReach, (dye.roots ?? dye.tips) && dye.melt,
  dye.streaks, dye.streaks && dye.streaksWhere, dye.streaks && dye.streaksAmount, dye.grey,
];
export const sameDye = (a: HairDye, b: HairDye): boolean => a === b || seenOf(a).every((value, at) => value === seenOf(b)[at]);

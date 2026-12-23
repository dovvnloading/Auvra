import { ageInYears, ageSetting, isOneWay, type BodyMacros } from './body';
import type { CharacterKit, KitItemKind, KitItemSlot } from './kit';
import { GARMENTS, PLAIN_CLOTH, type ClothPattern } from './clothLook';
import { MAKEUP_COLOURS, PLAIN_SKIN, SCARS } from './detail';
import { NO_FANTASY } from './fantasy';
import { folkAtRandom } from './folk';
import { NO_PIERCINGS, spotOf, twinOf, withPiercing, type FinishId, type JewelId, type Piercing, type PiercingId, type Piercings } from './piercings';
import { randomTattoos } from './markSets';
import { BEAD_SETS, NO_BEADS, takesBeads } from './hairBeads';
import { DYE_LOOKS, PLAIN_DYE } from './hairDye';
import { FRAMES, FRAME_MADE, freshGlasses, isColoured, type Glasses } from './glasses';
import { hairLengths } from './hairLength';
import type { CharacterRecipe } from './recipe';
import { blendSculpts } from './sculpt';
import { MOST_LAYERS, NO_MARKS } from './skinMarks';
import { dressedAtRandom, type Dice } from './tailor/dressing';
import { NO_WARDROBE } from './tailor/wardrobe';
import { GEM_COLOURS, GUM_COLOURS, MOST_SEED, TEETH, TOOTH_COLOURS, withCare, type TeethLook, type ToothWork } from './teeth';

/**
 * RANDOM PEOPLE
 *
 * Rolls a character that could be someone: every feature strays from the average as far as features do, most a little and
 * a few a lot, both sides of a face differ slightly, and what goes together in people goes together here (skin, eyes and
 * hair with ancestry, grey hair with age).
 */

/** What a roll changes; the rest of the character stays as it is. */
export type RollPart = 'person' | 'face' | 'body' | 'hair' | 'clothes' | 'teeth' | 'piercings' | 'tattoos' | 'fantasy';

export interface RollOptions {
  part: RollPart;
  /** How far from the average: 0 hardly at all, 1 as far as striking people are. */
  range: number;
  /** A new person's body; either, if left out. */
  body?: 'female' | 'male';
  /** Any number from 0 up to 1, a new one each call. */
  random?: () => number;
}

/**
 * How far each slider strays, as the spread of a bell curve, and about what: the first pattern that fits an id says.
 * One that fits none stays at 0.
 */
const FACE_SPREADS: readonly (readonly [RegExp, number, number?])[] = [
  [/^head-(age|trans|angle|oval|round|square|rectangular|diamond|triangular|invertedtriangular)/, 0],
  [/^head-back/, 0.2],
  [/^head-fat/, 0.18],
  [/^head-scale/, 0.13],
  [/^forehead-/, 0.24],
  [/^eyebrows-angle/, 0.25, 0.35],
  [/^eyebrows-trans-down-up/, 0.22, 0.3],
  [/^eyebrows-/, 0.18],
  [/^eye-(bag|epicanthus)/, 0.12],
  [/^eye-(trans-down-up|push)/, 0.14],
  [/^eye-/, 0.24],
  [/^nose-(trans-in-out|septumangle)/, 0],
  [/^nose-(volume|scale|trans|greek|compression)/, 0.18],
  [/^nose-/, 0.28],
  [/^mouth-(trans-in-out|laugh)/, 0],
  [/^mouth-angles/, 0.14, 0.3],
  [/^mouth-(trans|scale-depth|dimples|philtrum)/, 0.14],
  [/^mouth-(upper|lower)lip-(middle|ext|width)/, 0.12],
  [/^mouth-/, 0.26],
  [/^ear-shape-pointed/, 0],
  [/^ear-/, 0.24],
  [/^cheek-volume/, 0.16],
  [/^cheek-/, 0.24],
  [/^chin-(cleft|triangle)/, 0.18],
  [/^chin-/, 0.24],
  [/^asymm-/, 0],
  [/^asym-/, 0.13],
];

/** Where a slider of the face usually is on someone, and how far from there it strays; null for one of another part of the body. */
export const usualFace = (id: string, kind: 'female' | 'male'): { middle: number; spread: number } | null => {
  const row = FACE_SPREADS.find(([pattern]) => pattern.test(id));
  return row ? { middle: (row[2] ?? 0) + (kind === 'female' ? WOMENS_AVERAGE[id] ?? 0 : 0), spread: row[1] } : null;
};

const BODY_SPREADS: readonly (readonly [RegExp, number, number?])[] = [
  [/-trans-|^leg-valgus|^stomach-(pregnant|navel)|^neck-double|^breast-point|^asymm?-/, 0],
  [/^measure-(shoulder|hips|waist)/, 0.24],
  [/^measure-/, 0.13],
  [/^torso-(vshape|muscle)/, 0.24],
  [/^(buttocks|breast|pelvis)-/, 0.22],
  [/^stomach-/, 0.22],
  [/^(torso|hip|neck|foot|hand|upperarm|lowerarm|upperlegs?|lowerlegs?)-/, 0.12],
];

/** What women's features average, where that is not what the woman's body starts at: a finer jaw and nose, larger eyes, fuller lips. */
const WOMENS_AVERAGE: Readonly<Record<string, number>> = {
  'chin-width-decr-incr': -0.35,
  'chin-bones-decr-incr': -0.3,
  'chin-jaw-drop-decr-incr': -0.2,
  'chin-prominent-decr-incr': -0.15,
  'chin-height-decr-incr': -0.15,
  'cheek-bones-decr-incr': 0.15,
  'eye-scale-decr-incr': 0.25,
  'eye-corner2-down-up': 0.15,
  'nose-scale-horiz-decr-incr': -0.25,
  'nose-width1-decr-incr': -0.15,
  'nose-point-width-decr-incr': -0.25,
  'nose-point-down-up': 0.2,
  'nose-hump-decr-incr': -0.15,
  'mouth-upperlip-volume-decr-incr': 0.2,
  'mouth-lowerlip-volume-decr-incr': 0.2,
  'forehead-nubian-decr-incr': 0.1,
};

/** Ready-made head shapes: most heads lean to one of them. */
const HEAD_SHAPES: Readonly<Record<'female' | 'male', readonly string[]>> = {
  female: ['head-oval', 'head-oval', 'head-round', 'head-diamond', 'head-invertedtriangular', 'head-invertedtriangular'],
  male: ['head-oval', 'head-round', 'head-square', 'head-rectangular', 'head-diamond', 'head-triangular', 'head-invertedtriangular'],
};

type Ancestry = 'african' | 'asian' | 'caucasian';
const ANCESTRIES: readonly Ancestry[] = ['african', 'asian', 'caucasian'];

/** By ancestry: how dark skin is, from and to, and the eye and hair colours there are, each with how common it is. */
const COLOURS: Readonly<Record<Ancestry, { tone: readonly [number, number]; eyes: Readonly<Record<string, number>>; hair: Readonly<Record<string, number>> }>> = {
  african: { tone: [0.6, 0.98], eyes: { brown: 6, black: 5, amber: 1 }, hair: { '#0f0d0c': 8, '#1d1512': 4, '#2e2119': 2 } },
  asian: { tone: [0.16, 0.52], eyes: { brown: 6, black: 5, brownlight: 1 }, hair: { '#0f0d0c': 8, '#1d1512': 5, '#2e2119': 3 } },
  caucasian: {
    tone: [0.02, 0.3],
    eyes: { brown: 5, brownlight: 2, hazel: 3, green: 2, bluegreen: 1, blue: 4, lightblue: 2, deepblue: 1, grey: 2 },
    hair: { '#2e2119': 5, '#4a3123': 5, '#6b3a22': 2, '#9a4a24': 1, '#8a6a40': 3, '#c9a66b': 2, '#1d1512': 2 },
  },
};
const GREY_HAIR: readonly string[] = ['#8d8a86', '#b9b5ae', '#dcd8d0'];

/** Straight and wavy hair styles, and brows, by who mostly wears them, with how common each is; null is none. */
const HAIR_STYLES: Readonly<Record<'female' | 'male', readonly (readonly [string | null, number])[]>> = {
  female: [['hair-long-straight', 4], ['hair-ponytail', 4], ['hair-long-braid', 3], ['hair-straight-bob', 1.2], ['hair-bob-fringe', 1.2], ['hair-side-swept', 1.2], ['hair-short-crop', 0.8]],
  male: [['hair-short-tousled', 4], ['hair-short-crop', 5], ['hair-short-spiky', 3], ['hair-side-swept', 0.4], ['hair-ponytail', 0.5], [null, 1]],
};
/** The same for hair that coils (coilyHair.ts), which grows and is worn in ways of its own. */
const COILY_WORN: typeof HAIR_STYLES = {
  female: [['hair-box-braids', 4], ['hair-curls', 4], ['hair-afro', 3], ['hair-short-afro', 2], ['hair-puff', 2.5], ['hair-cornrows', 2], ['hair-long-locs', 1.5], ['hair-big-afro', 1], ['hair-two-puffs', 1], ['hair-bantu-knots', 0.8], ['hair-close-crop', 1]],
  male: [['hair-fade', 5], ['hair-waves', 3], ['hair-close-crop', 3], ['hair-short-afro', 2], ['hair-twists', 2.5], ['hair-short-locs', 2], ['hair-long-locs', 1], ['hair-cornrows', 1.2], ['hair-high-top', 0.8], ['hair-afro', 0.8], [null, 1]],
};
const BROWS: Readonly<Record<'female' | 'male', readonly string[]>> = {
  female: ['brows-2', 'brows-3', 'brows-5', 'brows-7', 'brows-8', 'brows-9', 'brows-12'],
  male: ['brows-1', 'brows-4', 'brows-6', 'brows-9', 'brows-10', 'brows-11'],
};

/** The ways of DYE_LOOKS hair is worn in, and how often against each other. */
const DYES_WORN: readonly (readonly [string, number])[] = [['highlights', 4], ['lowlights', 2], ['melted', 3], ['grown', 3], ['framed', 1.5], ['dipped', 0.6], ['split', 0.2]];
/** Beards by how common they are on men who have one. */
const BEARDS_WORN: readonly (readonly [string, number])[] = [
  ['scruff', 5], ['short', 6], ['full', 3], ['goatee', 2], ['moustache', 1.2], ['long', 0.4], ['chinstrap', 0.3], ['chops', 0.2],
];
/** Lipstick, eyeshadow and blush that go together. */
const MAKEUP_SETS: readonly (readonly [string, string, string])[] = [
  ['#a02c3a', '#6e4638', '#c9605c'], ['#b3564f', '#8a6248', '#cf7a68'], ['#7c2434', '#4c3440', '#b0525c'], ['#c4686c', '#9a7462', '#d98880'], ['#8c3b34', '#5a4034', '#b8604c'],
];

const DEEP_MAKEUP_SETS: typeof MAKEUP_SETS = [
  ['#7c2434', '#4c3440', '#b0525c'], ['#8c3b34', '#5a4034', '#b8604c'], ['#a02c3a', '#6a3a26', '#c0564c'], ['#6a2c30', '#7a5230', '#a84c44'],
];

/** Colours clothes are worn in: tops of most colours, what is below them darker and quieter. */
const TOP_COLOURS = ['#e8e4da', '#23262b', '#6b2f35', '#2f4a3a', '#27406b', '#8a9aa8', '#c9b08a', '#7a3b2c', '#54606b', '#b5533c', '#d2b45e', '#5b3f5e', '#3f7a78', '#cfa0a0'];
const BOTTOM_COLOURS = ['#23262b', '#3a3f46', '#5b4f3f', '#8a7a5e', '#2b3550', '#6d6a58', '#4a2f2a'];
const SUIT_COLOURS = ['#23345c', '#3a3f46', '#4a3a2e', '#2f3d36', '#6a6f78', '#4b2530'];
const TIE_COLOURS = ['#a8232f', '#27406b', '#2f5a48', '#b98a2e', '#5b3f5e'];
const PATTERNS_WORN: readonly (readonly [ClothPattern, number])[] = [['stripes', 4], ['checks', 3], ['tartan', 2], ['dots', 1.5], ['pinstripes', 1.5], ['camouflage', 0.6]];

/** Where people are pierced besides their lobes, by how common it is among those who are, and what they wear there. */
const PIERCED: readonly (readonly [site: string, common: number, jewels: readonly JewelId[]])[] = [
  ['lobe2', 0.34, ['ball', 'gem', 'hoop']], ['lobe3', 0.12, ['ball', 'gem']], ['helix', 0.1, ['hoop', 'ball']], ['helix2', 0.2, ['hoop', 'bead', 'ball']], ['helix3', 0.1, ['hoop', 'gem']],
  ['forward', 0.05, ['ball', 'gem']], ['industrial', 0.05, ['ball']], ['rook', 0.04, ['ball', 'hoop']], ['daith', 0.06, ['hoop', 'bead']], ['tragus', 0.1, ['ball', 'gem']], ['conch', 0.07, ['gem', 'ball', 'hoop']],
  ['nostril', 0.2, ['gem', 'ball', 'hoop']], ['septum', 0.08, ['horseshoe', 'bead', 'hoop']], ['bridge', 0.015, ['ball']], ['brow', 0.06, ['ball', 'spike']], ['cheekbone', 0.01, ['gem']],
  ['philtrum', 0.02, ['gem', 'ball']], ['beauty', 0.03, ['ball', 'gem']], ['labret', 0.05, ['ball', 'spike']], ['labret2', 0.05, ['hoop', 'ball']], ['vertical', 0.02, ['ball']], ['cheek', 0.015, ['ball']],
  ['tongue', 0.04, ['ball']], ['navel', 0.1, ['gem', 'ball']],
];
const FINISHES_WORN: readonly (readonly [FinishId, number])[] = [['gold', 5], ['steel', 5], ['rose', 1.5], ['black', 1.2], ['blue', 0.2], ['violet', 0.2]];

/** Glasses as someone might have them: clear ones, or now and then dark. */
const glassesAtRandom = ({ random, pick }: Dice): Glasses => {
  const frame = pick(FRAMES.map(({ id }) => [id, id === 'aviator' || id === 'large' ? 0.6 : 1] as const));
  const fresh = freshGlasses(frame);
  const made = random() < 0.4 ? pick(FRAME_MADE.map(({ id }) => [id, isColoured(id) ? 3 : id === 'blue' || id === 'violet' || id === 'green' ? 0.2 : 1] as const)) : fresh.made;
  const dark = random() < 0.2 ? Math.round((0.5 + 0.45 * random()) * 100) / 100 : 0;
  return {
    ...fresh, made, dark,
    colour: random() < 0.5 ? fresh.colour : pick<string>([['#17171a', 4], ['#6e3a1b', 2], ['#8a4f22', 2], ['#5c1620', 1], ['#27406b', 1], ['#d9c7a3', 0.7], ['#2f4a3a', 0.7]]),
    size: Math.round((fresh.size + 0.15 * (random() - 0.5)) * 100) / 100,
    down: random() < 0.25 ? Math.round(35 * random()) / 100 : 0,
    fade: dark > 0 && random() < 0.4,
  };
};

/** Rolls a new character out of `recipe`. */
export const rollRecipe = (kit: CharacterKit, recipe: CharacterRecipe, { part, range, body, random = Math.random }: RollOptions): CharacterRecipe => {
  const strength = 0.35 + 1.15 * range;
  const between = (low: number, high: number): number => low + (high - low) * random();
  /** Off the middle as things in people are: seldom far, and never further than about twice the spread. */
  const about = (middle: number, spread: number): number => {
    const bell = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    return middle + spread * Math.max(-2.2, Math.min(2.2, bell));
  };
  const pick = <T,>(choices: readonly (readonly [T, number])[]): T => {
    let left = random() * choices.reduce((sum, [, share]) => sum + share, 0);
    for (const [choice, share] of choices) {
      left -= share;
      if (left < 0) return choice;
    }
    return choices[choices.length - 1][0];
  };
  const oneOf = <T,>(choices: readonly T[]): T => choices[Math.floor(random() * choices.length)];
  const share = (value: number, low = 0, high = 1): number => Math.round(Math.min(high, Math.max(low, value)) * 1000) / 1000;

  const next: CharacterRecipe = { ...recipe, macros: { ...recipe.macros }, details: { ...recipe.details }, uneven: { ...recipe.uneven }, skin: { ...recipe.skin } };
  const whole = part === 'person';

  if (whole) {
    next.macros.gender = (body ?? (random() < 0.5 ? 'female' : 'male')) === 'female' ? 0 : 1;
    // Most people made are young or in the middle of life, and some are old.
    next.macros.age = share(ageSetting(Math.round(18 + 60 * random() ** (2.6 - range * 0.8))));
    const main = oneOf(ANCESTRIES);
    const most = random() < 0.65 ? between(0.85, 1) : between(0.45, 0.8);
    const others = ANCESTRIES.filter((ancestry) => ancestry !== main);
    const split = random();
    next.macros[main] = share(most);
    next.macros[others[0]] = share((1 - most) * split);
    next.macros[others[1]] = share((1 - most) * (1 - split));
  }
  if (part === 'fantasy') return folkAtRandom(recipe, { random, pick }, strength);
  if (whole) next.fantasy = NO_FANTASY;
  const { macros } = next;
  const kind = macros.gender < 0.5 ? 'female' : 'male';

  if (whole || part === 'body') {
    const macro = (key: keyof BodyMacros, middle: number, spread: number) => { macros[key] = share(about(middle, spread * strength), 0.03, 0.97); };
    macro('muscle', kind === 'male' ? 0.56 : 0.5, 0.17);
    macro('weight', 0.5, 0.17);
    macro('height', 0.5, 0.16);
    macro('proportions', 0.62, 0.14);
    macro('cupSize', 0.5, 0.18);
    macro('firmness', 0.55, 0.14);
  }

  const spreads = whole ? [FACE_SPREADS, BODY_SPREADS] : part === 'face' ? [FACE_SPREADS] : part === 'body' ? [BODY_SPREADS] : [];
  for (const table of spreads) {
    for (const slider of kit.sliders) {
      const row = table.find(([pattern]) => pattern.test(slider.id));
      if (!row) continue;
      const [, spread, middle = 0] = row;
      const value = spread ? share(about(middle + (kind === 'female' ? WOMENS_AVERAGE[slider.id] ?? 0 : 0), spread * strength), isOneWay(slider) ? 0 : -1) : 0;
      if (Math.abs(value) < 0.01) delete next.details[slider.id];
      else next.details[slider.id] = value;
      // No face is quite the same on both sides.
      const by = table === FACE_SPREADS && slider.left && spread ? share(about(0, 0.05 * strength), -0.15, 0.15) : 0;
      if (Math.abs(by) < 0.01) delete next.uneven[slider.id];
      else next.uneven[slider.id] = by;
    }
  }
  // What was sculpted on the last one was made for that one.
  if (whole) next.sculpt = null;
  else if (part === 'face' || part === 'body') next.sculpt = blendSculpts(kit, recipe.sculpt, null, 1, part);
  if (whole || part === 'face') {
    next.details[oneOf(HEAD_SHAPES[kind])] = share(between(0, 0.7) * strength);
    // Folds beside the mouth and bags under the eyes come with the years.
    const years = Math.max(0, (ageInYears(macros.age) - 35) / 40);
    next.details['mouth-laugh-lines-in-out'] = share(about(0.35 * years, 0.1), -0.2);
    next.details['eye-bag-decr-incr'] = share(about(0.35 * years, 0.12), -0.3);
    if (macros.asian > 0.5) next.details['eye-epicanthus-in-out'] = share(about(-0.15, 0.2), -1);
    next.brows = oneOf(BROWS[kind]);
    next.lashes = kind === 'male' ? 'lashes-1' : oneOf(['lashes-1', 'lashes-2', 'lashes-3']);
  }
  const grown = ageInYears(macros.age) >= 18;

  if (whole || part === 'hair') {
    const total = ANCESTRIES.reduce((sum, ancestry) => sum + macros[ancestry], 0) || 1;
    // Hair and eye colours follow the main ancestry far more often than its share: dark ones win in families.
    const from = pick(ANCESTRIES.map((ancestry) => [ancestry, (macros[ancestry] / total) ** 4 * (ancestry === 'caucasian' ? 0.5 : 1)] as const));
    if (whole) {
      next.skinTone = share(ANCESTRIES.reduce((sum, ancestry) => sum + (macros[ancestry] / total) * between(...COLOURS[ancestry].tone), 0));
      next.eyeColour = pick(Object.entries(COLOURS[from].eyes));
    }
    const years = ageInYears(macros.age);
    next.hairColour = random() < (years - 42) / 28 ? GREY_HAIR[Math.min(2, Math.floor(random() * Math.max(1, (years - 45) / 11)))] : pick(Object.entries(COLOURS[from].hair));
    // With half of it African or more, hair coils; with less, in some.
    const coiled = random() < (macros.african / total - 0.2) / 0.3;
    next.browColour = null;
    next.beardColour = null;
    next.beardGrey = null;
    // Grey comes in from the late thirties; and some dye their hair, the young most of all.
    const dyed = grown && random() < 0.2 * (1 - years / 90) ? pick(DYES_WORN) : null;
    next.dye = {
      ...PLAIN_DYE,
      ...(dyed ? DYE_LOOKS.find(({ id }) => id === dyed)?.of(next.hairColour) : {}),
      grey: dyed || GREY_HAIR.includes(next.hairColour) ? 0 : share(about((years - 36) / 50, 0.1)) * (years > 36 ? 1 : 0),
    };
    const bearded = kind === 'male' && grown;
    next.beard = bearded && random() < 0.42 ? pick(BEARDS_WORN) : null;
    next.skin.stubble = bearded ? share(next.beard ? between(0.1, 0.5) : random() < 0.55 ? between(0.2, 0.8) : 0.12) : 0;
    next.hair = pick((coiled ? COILY_WORN : HAIR_STYLES)[kind]);
    // Most wear a style much as it is made; the steps are those of the slider.
    const [shortest, longest] = hairLengths(next.hair) ?? [0, 0];
    next.hairLength = Math.round(Math.min(longest, Math.max(shortest, about(0, 0.35))) * 10) / 10;
    // One in three or so has something in their braids.
    next.hairBeads = { ...NO_BEADS, ...(takesBeads(next.hair) && random() < 0.35 ? oneOf(BEAD_SETS.slice(1)).of : {}) };
  }

  if (whole || part === 'face') {
    // Freckles come with fair skin, and with red hair above all.
    const fair = Math.max(0, 1 - next.skinTone / 0.45);
    const freckled = random() < fair * (next.hairColour === '#9a4a24' || next.hairColour === '#6b3a22' ? 0.95 : 0.4);
    Object.assign(next.skin, {
      freckles: freckled ? share(between(0.2, 0.9)) : 0,
      moles: share(about(0.14, 0.1)),
      arrangement: share(random()),
      redness: share(about(PLAIN_SKIN.redness, 0.12)),
      lines: share(about(0, 0.08 * strength)),
    });
    next.scars = grown && random() < 0.05 + 0.08 * range ? [oneOf(SCARS).id] : [];
    const madeUp = kind === 'female' && grown && random() < 0.6;
    const some = (chance: number, low: number, high: number) => (madeUp && random() < chance ? share(between(low, high)) : 0);
    Object.assign(next.skin, { lipstick: some(0.8, 0.25, 0.8), gloss: some(0.4, 0.2, 0.7), blush: some(0.7, 0.15, 0.5), eyeshadow: some(0.65, 0.2, 0.6), eyeliner: some(0.6, 0.3, 0.8) });
    // Pale pinks look like chalk on dark skin.
    const [lipstick, eyeshadow, blush] = oneOf(next.skinTone > 0.55 ? DEEP_MAKEUP_SETS : MAKEUP_SETS);
    next.makeup = madeUp ? { lipstick, eyeshadow, blush, nails: lipstick } : { ...MAKEUP_COLOURS };
    // Hair on arms and legs comes with being a man and with dark hair; what the sun has done, with fair skin that has been out in it.
    Object.assign(next.skin, {
      nails: madeUp && random() < 0.5 ? 1 : 0,
      uneven: share(about(PLAIN_SKIN.uneven, 0.14)),
      veins: share(about(PLAIN_SKIN.veins + (kind === 'male' ? 0.1 : -0.12), 0.14)),
      joints: share(about(PLAIN_SKIN.joints, 0.12)),
      sun: random() < 0.35 ? share(between(0.15, 0.6)) : 0,
      bodyHair: kind === 'male' && grown ? share(about(next.macros.asian > 0.5 ? 0.15 : 0.45, 0.2)) : 0,
    });
  }

  if (whole || part === 'clothes') {
    const worn = (kindOf: KitItemKind, slot: KitItemSlot) => kit.items.filter((item) => item.kind === kindOf && item.slot === slot);
    if (random() < 0.8) {
      const { clothes, shoes } = dressedAtRandom({ random, pick }, kind);
      Object.assign(next, { clothes, outfit: null, shoes: kit.item(shoes)?.id ?? oneOf(worn('clothes', 'shoes'))?.id ?? null });
    } else {
      const outfits = worn('clothes', 'outfit');
      const theirs = outfits.filter((item) => !item.fits || item.fits === kind);
      next.clothes = NO_WARDROBE;
      next.outfit = oneOf(theirs.length ? theirs : outfits)?.id ?? null;
      next.shoes = oneOf(worn('clothes', 'shoes'))?.id ?? null;
    }
    next.glasses = random() < 0.18 + 0.2 * share((ageInYears(macros.age) - 35) / 40) ? glassesAtRandom({ random, pick }) : null;
    // Hair would come through a hat.
    next.hat = random() < 0.3 && !next.hair ? oneOf(worn('clothes', 'hat'))?.id ?? null : null;
    next.cloth = {};
    const parts = new Set([next.outfit, next.shoes, next.hat].flatMap((id) => (id ? GARMENTS[id]?.parts ?? [] : []).map((of) => of.part)));
    const dye = (colour: string, pattern: ClothPattern = 'plain') => ({
      colour,
      pattern,
      second: oneOf(TOP_COLOURS.filter((other) => other !== colour)),
      // Dots are worn small, other patterns anything from fine to bold.
      size: pattern === 'plain' ? PLAIN_CLOTH.size : Math.round((pattern === 'dots' ? 0.45 + 0.35 * random() : 0.7 + 0.7 * random()) * 20) / 20,
    });
    if (parts.has('tie')) {
      if (random() < 0.7) {
        const cloth = { ...PLAIN_CLOTH, colour: oneOf(SUIT_COLOURS), pattern: random() < 0.3 ? 'pinstripes' as const : 'plain' as const, second: '#9aa3b5' };
        Object.assign(next.cloth, { top: cloth, bottom: cloth });
      }
      next.cloth.tie = dye(oneOf(TIE_COLOURS), random() < 0.3 ? 'stripes' : 'plain');
    } else {
      if (random() < 0.85) next.cloth.top = dye(oneOf(TOP_COLOURS), random() < 0.3 ? pick(PATTERNS_WORN) : 'plain');
      if (parts.has('under')) next.cloth.under = dye(oneOf(TOP_COLOURS));
      if (random() < 0.6) next.cloth.bottom = dye(oneOf(BOTTOM_COLOURS));
    }
    if (random() < 0.3) next.cloth.socks = dye(oneOf(TOP_COLOURS));
    if (parts.has('hat') && random() < 0.6) next.cloth.hat = dye(oneOf(BOTTOM_COLOURS));
    for (const part of Object.keys(next.cloth) as (keyof typeof next.cloth)[]) if (!parts.has(part)) delete next.cloth[part];
  }

  if (whole || part === 'teeth') {
    const years = Math.max(0, ageInYears(macros.age) - 20) / 60;
    const amount = (middle: number, spread: number): number => {
      const value = share(about(middle, spread * strength));
      return value < 0.03 ? 0 : value;
    };
    const eitherWay = (spread: number): number => {
      const value = share(about(0, spread * strength), -1);
      return Math.abs(value) < 0.03 ? 0 : value;
    };
    const [bleached, natural, ivory, yellowed, tobacco] = TOOTH_COLOURS.map(({ hex }) => hex);
    const [pale, pink, red, brown, dark] = GUM_COLOURS.map(({ hex }) => hex);
    const teeth: TeethLook = {
      ...next.teeth,
      seed: Math.floor(random() * (MOST_SEED + 1)),
      colour: pick([[bleached, 2], [natural, 7], [ivory, 4 + 3 * years], [yellowed, 5 * years * strength], [tobacco, 1.5 * years * range]]),
      gums: pick(next.skinTone > 0.55 ? [[pink, 2], [brown, 4], [dark, 2]] : [[pale, 2], [pink, 6], [red, 1]]),
      crooked: amount(0.16, 0.2),
      gaps: amount(0.03, 0.12),
      frontGap: random() < 0.12 ? share(between(0.3, 0.9)) : 0,
      stains: amount(0.05 + 0.22 * years, 0.1),
      worn: amount(0.5 * years, 0.14),
      canines: amount(0, 0.16),
      size: eitherWay(0.22),
      corners: eitherWay(0.4),
      bite: eitherWay(0.2),
      receding: amount(0.35 * years - 0.04, 0.12),
      sore: random() < 0.2 ? amount(0.1, 0.16) : 0,
    };
    if (whole) {
      // What dentists and the years have done, to some.
      let mouth: TeethLook = { ...teeth, fangs: 0, sharp: 0, braces: null, care: {} };
      const back = TEETH.filter(({ number }) => number >= 4 && number <= 7);
      const done = (work: ToothWork, chance: number, among = back) => { if (random() < chance) mouth = withCare(mouth, [oneOf(among).id], { work }); };
      if (ageInYears(macros.age) >= 18) {
        done('filled', 0.2 + 0.4 * years);
        done('filled', 0.3 * years);
        done('gold', 0.05 + 0.12 * years);
        done('missing', 0.35 * years * strength);
        done('chipped', 0.07 * strength, TEETH.filter(({ number }) => number <= 2));
      }
      next.teeth = mouth;
    } else next.teeth = teeth;
  }

  if (whole || part === 'piercings') {
    const years = ageInYears(macros.age);
    // Asked for by themselves, there are some; among people at large most women have pierced ears and fewer men do.
    const lobes = whole ? (years < 12 ? 0.1 : kind === 'female' ? 0.72 : 0.16) : 0.9;
    const more = whole ? (years < 16 ? 0 : strength * (years < 45 ? 0.75 : 0.25) * (kind === 'female' ? 0.8 : 0.45)) : 1.1 * strength;
    const finish = pick(FINISHES_WORN);
    const stone = random() < 0.6 ? GEM_COLOURS[0].hex : oneOf(GEM_COLOURS).hex;
    let worn: Piercings = NO_PIERCINGS;
    const pierce = (ids: readonly PiercingId[], jewel: JewelId, change: Partial<Piercing> = {}) => {
      worn = withPiercing(worn, ids, { jewel, finish, stone, size: share(about(0.25, 0.1)), thick: share(about(0.35, 0.1)), ...change });
    };
    if (random() < lobes) {
      const jewel = pick<JewelId>([['ball', 3], ['gem', 3], ['hoop', 4], ['drop', kind === 'female' ? 1.5 : 0], ['tunnel', years < 45 ? 0.3 * strength : 0], ['empty', 0.8]]);
      const both = kind === 'female' || random() < 0.6;
      pierce(both ? ['lobe-l', 'lobe-r'] : ['lobe-l'], jewel, { size: share(about(jewel === 'hoop' ? 0.4 : 0.3, 0.16)), cut: random() < 0.75 ? 'round' : oneOf(['square', 'drop'] as const) });
    }
    for (const [site, common, jewels] of PIERCED) {
      if (random() >= common * more) continue;
      const side = random() < 0.5 ? `${site}-l` : `${site}-r`;
      const id = spotOf(side) ? side : site;
      const twin = twinOf(id);
      pierce(twin && (site.startsWith('lobe') || site === 'cheek' || random() < 0.2) ? [id, twin] : [id], oneOf(jewels), { fresh: random() < 0.06 ? share(between(0.4, 0.9)) : 0 });
    }
    next.piercings = worn;
  }

  if (part === 'tattoos') {
    // What was painted by hand stays.
    const painted = recipe.marks.filter(({ placed, kind: made }) => !placed || made !== 'ink');
    next.marks = [...painted, ...randomTattoos(2 + Math.floor(random() * 6 * strength), random)].slice(0, MOST_LAYERS);
  } else if (whole) {
    // Some people have tattoos, and few have many. Nobody new has the last one's.
    const years = ageInYears(macros.age);
    next.marks = years >= 18 && random() < 0.26 * strength ? randomTattoos(1 + Math.floor(4 * random() ** 2 * strength), random) : NO_MARKS;
  }
  return next;
};

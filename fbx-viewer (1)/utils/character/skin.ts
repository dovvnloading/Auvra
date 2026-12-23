import { coilyStyle } from './coilyHair';
import { scarStrokes } from './detail';
import { beardLook, hairLook, rootColour } from './hairDye';
import type { FantasyEyes } from './fantasy';
import type { FantasySkinLook } from './fantasyShaders';
import { hornRoots } from './horns';
import type { CharacterKit } from './kit';
import { holesInSkin } from './piercedSkin';
import type { CharacterRecipe } from './recipe';
import type { MarkLayer } from './skinMarks';

/**
 * What the painter (skinPainter.ts) is told about a character: the stored skins to mix, and what is
 * painted over them.
 */
export interface SkinLook {
  /** Stored skin pictures and how much of each. */
  layers: [string, number][];
  /** 0 the lightest skin, 1 the darkest. */
  tone: number;
  /** 0 for the young, 1 for the old. */
  old: number;
  /** As #rrggbb. */
  hairColour: string;
  /** How thickly hair roots show on the scalp. */
  roots: number;
  /** The style whose hairline and partings show on the scalp (one of COILY_STYLES), if it has its own. */
  scalp: string | null;
  /** How much blood shows in the cheeks, nose and ears. */
  flush: number;
  freckles: number;
  moles: number;
  arrangement: number;
  gloss: number;
  eyeliner: number;
  /** How much stubble there is, and the beard over it, if any (one of BEARDS). */
  stubble: number;
  beard: string | null;
  beardColour: string;
  /** Make-up's colours, as #rrggbb, and how much of each. */
  lipstick: [string, number];
  eyeshadow: [string, number];
  blush: [string, number];
  nails: [string, number];
  /** What naturalSkin.ts paints: veins, hair on arms and legs, hair on the chest, sinews; sun, sweat, dirt, unevenness; joints and stretch marks. */
  nature: readonly [number, number, number, number];
  weather: readonly [number, number, number, number];
  worn: readonly [number, number];
  /** Scars' strokes, as scarStrokes gives them. */
  scars: number[];
  /** Where the skin is pierced, as holesInSkin gives it. */
  holes: number[];
  /** What was put on it by hand. */
  marks: readonly MarkLayer[];
  /** Its colour, pattern and scales if it is no person's. */
  fantasy: FantasySkinLook;
}

export interface EyeLook extends Omit<FantasyEyes, 'glow' | 'colour'> {
  eyeColour: string;
  /** 0 for the young, 1 for the old: old eyes are yellower and more veined. */
  old: number;
}

const share = (value: number): number => Math.min(1, Math.max(0, value));

/** The old skins come in as the body goes from young (twenty-five) to old (ninety). */
const oldShare = (recipe: CharacterRecipe): number => share(recipe.macros.age * 2 - 1);

/**
 * The stored skins a character's skin mixes, and how much of each: light or dark by its skin tone,
 * young or old by its age, female or male by its gender.
 */
export const skinLayers = (kit: CharacterKit, recipe: CharacterRecipe): [string, number][] => {
  const dark = share(recipe.skinTone);
  const old = Math.max(oldShare(recipe), share(recipe.skin.lines));
  const male = share(recipe.macros.gender);
  const layers: [string, number][] = [];
  for (const [tone, toneShare] of [['light', 1 - dark], ['dark', dark]] as const) {
    for (const [age, ageShare] of [['young', 1 - old], ['old', old]] as const) {
      for (const [body, bodyShare] of [['female', 1 - male], ['male', male]] as const) {
        const weight = toneShare * ageShare * bodyShare;
        const name = kit.skins[`${tone}-${age}-${body}`];
        if (weight > 1 / 512 && name) layers.push([name, weight]);
      }
    }
  }
  return layers;
};

/** Roots show fully under a hair style, whose cards let some scalp through, and as a shaven head's stubble without one. */
const ROOTS_UNDER_HAIR = 1;
const ROOTS_SHAVEN = 0.45;

/** Veins and sinews show more on the old, the lean and the strong. */
const naturalLook = ({ macros, skin }: CharacterRecipe): Pick<SkinLook, 'nature' | 'weather' | 'worn'> => {
  const old = share(macros.age * 2 - 1);
  const grown = share((macros.age - 0.25) * 6);
  const lean = share(1.1 - 1.2 * macros.weight);
  const strong = share(macros.muscle * 1.6 - 0.6);
  const veins = share(skin.veins * (0.75 + 0.5 * lean + 0.5 * strong) + (skin.veins > 0 ? 0.35 * old : 0)) * (0.35 + 0.65 * grown);
  return {
    nature: [veins, skin.bodyHair, skin.bodyHair * share(macros.gender * 2 - 1) * grown, share(0.12 + 0.4 * old + 0.35 * lean + 0.25 * strong) * (0.5 + 0.5 * grown)],
    weather: [skin.sun, skin.sweat, skin.grime, skin.uneven],
    worn: [skin.joints, skin.stretchMarks],
  };
};

export const skinLook = (kit: CharacterKit, recipe: CharacterRecipe, positions: ArrayLike<number>): SkinLook => ({
  layers: skinLayers(kit, recipe),
  tone: share(recipe.skinTone),
  old: Math.max(oldShare(recipe), share(recipe.skin.lines)),
  hairColour: rootColour(hairLook(recipe)),
  roots: recipe.hair ? ROOTS_UNDER_HAIR : ROOTS_SHAVEN,
  scalp: coilyStyle(recipe.hair)?.id ?? null,
  flush: recipe.skin.redness,
  freckles: recipe.skin.freckles,
  moles: recipe.skin.moles,
  arrangement: recipe.skin.arrangement,
  gloss: recipe.skin.gloss,
  eyeliner: recipe.skin.eyeliner,
  stubble: recipe.skin.stubble,
  beard: recipe.beard,
  beardColour: rootColour(beardLook(recipe)),
  lipstick: [recipe.makeup.lipstick, recipe.skin.lipstick],
  eyeshadow: [recipe.makeup.eyeshadow, recipe.skin.eyeshadow],
  blush: [recipe.makeup.blush, recipe.skin.blush],
  nails: [recipe.makeup.nails, recipe.skin.nails],
  ...naturalLook(recipe),
  scars: scarStrokes(recipe.scars),
  holes: holesInSkin(kit, recipe.piercings, positions),
  marks: recipe.marks,
  fantasy: { ...recipe.fantasy, roots: hornRoots(recipe.fantasy.horns) },
});

export const eyeLook = (recipe: CharacterRecipe): EyeLook => {
  const { glow: _glow, colour, ...eyes } = recipe.fantasy.eyes;
  return { eyeColour: colour ?? recipe.eyeColour, old: oldShare(recipe), ...eyes };
};

/** An eye colour with a name: an iris's colour round the pupil, then out toward its rim. */
export interface EyeColour { id: string; label: string; inner: string; outer: string }

export const EYE_COLOURS: readonly EyeColour[] = [
  { id: 'brown', label: 'Brown', inner: '#8a5226', outer: '#4f2a14' },
  { id: 'brownlight', label: 'Light brown', inner: '#b07a34', outer: '#7d5226' },
  { id: 'amber', label: 'Amber', inner: '#c98a2e', outer: '#94601c' },
  { id: 'hazel', label: 'Hazel', inner: '#a5702c', outer: '#5f6a3a' },
  { id: 'green', label: 'Green', inner: '#9a8a3c', outer: '#4f7040' },
  { id: 'bluegreen', label: 'Blue-green', inner: '#8f9a5e', outer: '#4a8482' },
  { id: 'blue', label: 'Blue', inner: '#8fa6b0', outer: '#3f6f9c' },
  { id: 'lightblue', label: 'Light blue', inner: '#b4c6cc', outer: '#6f9dbd' },
  { id: 'deepblue', label: 'Deep blue', inner: '#5f7fa8', outer: '#23457a' },
  { id: 'grey', label: 'Grey', inner: '#a5a596', outer: '#74808a' },
  { id: 'ice', label: 'Ice', inner: '#cbd6d6', outer: '#93b0bf' },
  { id: 'black', label: 'Nearly black', inner: '#4a2c1a', outer: '#22130b' },
];

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/** Whether a stored eye colour is one that can be painted: one with a name, or any colour as #rrggbb. */
export const isEyeColour = (value: string): boolean => HEX_COLOUR.test(value) || EYE_COLOURS.some((colour) => colour.id === value);

const mixed = (hex: string, toward: number, by: number): string => `#${[1, 3, 5].map((at) => {
  const value = Number.parseInt(hex.slice(at, at + 2), 16);
  return Math.round(value + (toward - value) * by).toString(16).padStart(2, '0');
}).join('')}`;

/** The two colours an iris is painted with. A colour of one's own is lighter round the pupil and darker at the rim, as real ones are. */
export const irisColours = (eyeColour: string): readonly [string, string] => {
  if (HEX_COLOUR.test(eyeColour)) return [mixed(eyeColour, 255, 0.22), mixed(eyeColour, 0, 0.12)];
  const { inner, outer } = EYE_COLOURS.find((colour) => colour.id === eyeColour) ?? EYE_COLOURS[0];
  return [inner, outer];
};

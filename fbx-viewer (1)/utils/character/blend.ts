import type { BodyMacros } from './body';
import { blendFantasy } from './fantasy';
import type { CharacterKit, KitSlider } from './kit';
import type { MakeupColours, SkinDetails } from './detail';
import type { CharacterRecipe } from './recipe';
import { blendSculpts } from './sculpt';
import { TEETH_AMOUNTS } from './teeth';

/** What of a person is blended into another: everything, or the face or the body alone. */
export type BlendPart = 'person' | 'face' | 'body';

/** The kit slider groups that shape the head; the rest shape the body below it. */
const FACE_GROUPS: ReadonlySet<string> = new Set(['head', 'forehead', 'eyebrows', 'eyes', 'nose', 'mouth', 'ears', 'cheek', 'chin', 'asym']);

/** Whether a slider shapes the head. */
export const isFaceSlider = (slider: Pick<KitSlider, 'group'>): boolean => FACE_GROUPS.has(slider.group);

/** The broad settings that go with the face and with the body; gender and age are both, so only a whole person brings them. */
const BLENDED_MACROS: Readonly<Record<BlendPart, readonly (keyof BodyMacros)[]>> = {
  person: ['gender', 'age', 'african', 'asian', 'caucasian', 'muscle', 'weight', 'height', 'proportions', 'cupSize', 'firmness'],
  face: ['african', 'asian', 'caucasian'],
  body: ['muscle', 'weight', 'height', 'proportions', 'cupSize', 'firmness'],
};

const between = (a: number, b: number, share: number): number => a + (b - a) * share;

const channels = (hex: string): number[] => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const mixedColour = (a: string, b: string, share: number): string => {
  const to = channels(b);
  // Blended as light, so that halfway between a dark and a fair colour is not muddy.
  return `#${channels(a).map((from, at) => Math.round(Math.sqrt(between(from * from, to[at] * to[at], share))).toString(16).padStart(2, '0')).join('')}`;
};

/**
 * `from` with `share` (0 to 1) of `to` blended in. Shapes, skin tone and hair colour move smoothly; what cannot be
 * half one and half the other, as a hairstyle or an outfit, changes over halfway.
 */
export const blendRecipes = (kit: CharacterKit, from: CharacterRecipe, to: CharacterRecipe, share: number, part: BlendPart): CharacterRecipe => {
  if (share <= 0) return from;
  const next: CharacterRecipe = { ...from, macros: { ...from.macros }, details: { ...from.details }, uneven: { ...from.uneven } };
  // Ancestry counts by its shares of the whole, so both sides are brought to the same whole first.
  const whole = ({ macros }: CharacterRecipe) => macros.african + macros.asian + macros.caucasian || 1;
  const wholes = [whole(from), whole(to)];
  for (const key of BLENDED_MACROS[part]) {
    const ancestry = key === 'african' || key === 'asian' || key === 'caucasian';
    next.macros[key] = between(from.macros[key] / (ancestry ? wholes[0] : 1), to.macros[key] / (ancestry ? wholes[1] : 1), share);
  }
  for (const slider of kit.sliders) {
    if (part !== 'person' && isFaceSlider(slider) !== (part === 'face')) continue;
    for (const key of ['details', 'uneven'] as const) {
      const value = Math.round(between(from[key][slider.id] ?? 0, to[key][slider.id] ?? 0, share) * 1000) / 1000;
      if (value) next[key][slider.id] = value;
      else delete next[key][slider.id];
    }
  }
  next.sculpt = blendSculpts(kit, from.sculpt, to.sculpt, share, part);
  const fantasy = blendFantasy(from.fantasy, to.fantasy, share, mixedColour);
  // A face brings its eyes and ears; skin is all of one piece.
  if (part !== 'body') next.fantasy = part === 'person' ? fantasy : { ...from.fantasy, eyes: fantasy.eyes, ears: fantasy.ears };
  const over = share >= 0.5;
  // What is on the skin is on all of it, face and body alike.
  if (over && part === 'person') next.marks = to.marks;
  if (part !== 'body') {
    next.skinTone = between(from.skinTone, to.skinTone, share);
    next.sway = between(from.sway, to.sway, share);
    if (over) {
      next.eyeColour = to.eyeColour;
      next.brows = to.brows;
      next.lashes = to.lashes;
      next.browColour = to.browColour;
      next.scars = to.scars;
      next.beard = to.beard;
      next.beardColour = to.beardColour;
      next.beardGrey = to.beardGrey;
      next.piercings = to.piercings;
    }
    next.skin = { ...from.skin };
    for (const key of Object.keys(from.skin) as (keyof SkinDetails)[]) next.skin[key] = between(from.skin[key], to.skin[key], share);
    // An arrangement of moles is one person's or the other's.
    next.skin.arrangement = (over ? to : from).skin.arrangement;
    // Which way teeth stand and what was done to them is one person's or the other's.
    next.teeth = { ...(over ? to : from).teeth, colour: mixedColour(from.teeth.colour, to.teeth.colour, share), gums: mixedColour(from.teeth.gums, to.teeth.gums, share) };
    for (const key of TEETH_AMOUNTS) next.teeth[key] = between(from.teeth[key], to.teeth[key], share);
    next.makeup = { ...from.makeup };
    for (const key of Object.keys(from.makeup) as (keyof MakeupColours)[]) next.makeup[key] = mixedColour(from.makeup[key], to.makeup[key], share);
  }
  if (part === 'person') {
    next.hairColour = mixedColour(from.hairColour, to.hairColour, share);
    // A style cannot be halfway to another, but it can be halfway to another length.
    next.hairLength = from.hair === to.hair ? between(from.hairLength, to.hairLength, share) : (over ? to : from).hairLength;
    next.dye = { ...(over ? to : from).dye, grey: between(from.dye.grey, to.dye.grey, share) };
    if (over) {
      next.hair = to.hair;
      next.hairBeads = to.hairBeads;
      next.outfit = to.outfit;
      next.shoes = to.shoes;
      next.hat = to.hat;
      next.glasses = to.glasses;
      next.cloth = to.cloth;
      next.clothes = to.clothes;
    }
  }
  return next;
};

import { NO_FANTASY, changedFantasy, type Fantasy } from './fantasy';
import type { CharacterRecipe } from './recipe';
import type { Dice } from './tailor/dressing';

/** Ready-made folk of fantasy to start from: any character can be made one of them, and a person again. */
export interface Folk {
  id: string;
  label: string;
  hint: string;
  /** What each part is like; what is not said is as a person has it. */
  of: { readonly [Part in keyof Fantasy]?: Partial<Fantasy[Part]> };
  fangs?: number;
  sharp?: number;
}

export const FOLK: readonly Folk[] = [
  { id: 'person', label: 'Person', hint: 'Skin, eyes, ears and teeth as people have them', of: {} },
  { id: 'elf', label: 'Elf', hint: 'Long pointed ears and bright eyes', of: { ears: { long: 0.55, lift: 0, out: 0.3 }, eyes: { colour: '#5f9a6a', iris: 0.18 } } },
  {
    id: 'dark-elf', label: 'Dark elf', hint: 'Skin of the night, pale eyes that shine and long ears',
    of: { skin: { colour: '#47425c', amount: 1 }, ears: { long: 0.7, lift: 0.1, out: 0.35 }, eyes: { colour: '#b06cff', iris: 0.2, glow: 0.2 } },
  },
  {
    id: 'orc', label: 'Orc', hint: 'Green, blotched and fanged',
    of: { skin: { colour: '#5d7a3e', amount: 0.95, under: 0.2 }, pattern: { kind: 'blotches', colour: '#33451f', size: 0.5, amount: 0.45 }, ears: { long: 0.25, lift: -0.1, out: 0.55 }, eyes: { colour: '#c4581c' } },
    fangs: 0.35, sharp: 0.25,
  },
  {
    id: 'goblin', label: 'Goblin', hint: 'Yellow-green, with great ears and pointed teeth',
    of: { skin: { colour: '#8a9a3c', amount: 0.95, under: 0.35 }, pattern: { kind: 'spots', colour: '#4e5a1e', size: 0.2, amount: 0.5 }, ears: { long: 0.95, lift: -0.45, out: 0.95 }, eyes: { colour: '#e8c21c', whites: '#c9a84a', pupil: 'round', wide: 0.15, iris: 0.35 } },
    sharp: 0.85,
  },
  {
    id: 'vampire', label: 'Vampire', hint: 'Bloodless, red-eyed and fanged',
    of: { skin: { colour: '#cfc6c4', amount: 0.7 }, ears: { long: 0.12, lift: 0.1, out: 0.2 }, eyes: { colour: '#c01818', glow: 0.18 } },
    fangs: 0.55,
  },
  {
    id: 'demon', label: 'Demon', hint: 'Red skin that has cracked, and burning eyes in black',
    of: { skin: { colour: '#8f2a20', amount: 0.95 }, pattern: { kind: 'cracks', colour: '#1c0606', size: 0.6, amount: 0.8 }, ears: { long: 0.4, lift: 0, out: 0.4 }, eyes: { colour: '#ffae1c', whites: '#120606', pupil: 'slit', wide: 0.3, iris: 0.2, glow: 0.7 } },
    fangs: 0.45, sharp: 0.5,
  },
  {
    id: 'cat', label: 'Cat folk', hint: 'Striped, with slit eyes and small fangs',
    of: { skin: { colour: '#c08a4c', amount: 0.85, under: 0.8 }, pattern: { kind: 'stripes', colour: '#2a1a10', size: 0.5, amount: 0.9 }, ears: { long: 0.3, lift: 0.8, out: 0.35 }, eyes: { colour: '#a8b41e', pupil: 'slit', wide: 0.3, iris: 0.75 } },
    fangs: 0.3,
  },
  {
    id: 'leopard', label: 'Leopard folk', hint: 'Golden with dark rosettes',
    of: { skin: { colour: '#c99a55', amount: 0.85, under: 0.85 }, pattern: { kind: 'rosettes', colour: '#241509', size: 0.4, amount: 0.92 }, ears: { long: 0.22, lift: 0.8, out: 0.35 }, eyes: { colour: '#d69a1e', pupil: 'round', wide: 0.2, iris: 0.7 } },
    fangs: 0.35,
  },
  {
    id: 'lizard', label: 'Lizard folk', hint: 'Scaled all over, paler below',
    of: { skin: { colour: '#5c7a45', amount: 0.95, under: 0.7 }, pattern: { kind: 'blotches', colour: '#2c3d22', size: 0.6, amount: 0.5 }, scales: { amount: 0.95, size: 0.4, shine: 0.55 }, eyes: { colour: '#e0a21a', whites: '#3a3a1a', pupil: 'slit', wide: 0.2, iris: 0.9 } },
    sharp: 0.7,
  },
  {
    id: 'sea', label: 'Sea folk', hint: 'Blue, with shining scales down the back and limbs',
    of: { skin: { colour: '#4f8fa8', amount: 0.85, under: 0.6 }, scales: { amount: 0.55, size: 0.25, colour: '#1f5f8a', shine: 0.95 }, ears: { long: 0.6, lift: -0.15, out: 0.75 }, eyes: { colour: '#25d6c2', whites: '#0e2a38', wide: 0.55, iris: 0.6, glow: 0.12 } },
    sharp: 0.3,
  },
  {
    id: 'ghoul', label: 'Ghoul', hint: 'Grey, mottled and white-eyed',
    of: { skin: { colour: '#8d948a', amount: 0.9 }, pattern: { kind: 'blotches', colour: '#4a3f4a', size: 0.45, amount: 0.4 }, eyes: { colour: '#dfe4e2', whites: '#b9b49a', pupil: 'round', wide: 0.05 } },
    sharp: 0.2,
  },
  {
    id: 'stone', label: 'Stone folk', hint: 'Grey and cracked like dry ground, with eyes that glow',
    of: { skin: { colour: '#7b7670', amount: 1 }, pattern: { kind: 'cracks', colour: '#1f1b18', size: 0.75, amount: 0.95 }, eyes: { colour: '#5fd0ff', whites: '#1a1c20', pupil: 'none', iris: 0.4, glow: 0.8 } },
  },
];

const fantasyOf = ({ of }: Folk): Fantasy => ({
  skin: { ...NO_FANTASY.skin, ...of.skin }, pattern: { ...NO_FANTASY.pattern, ...of.pattern }, scales: { ...NO_FANTASY.scales, ...of.scales },
  eyes: { ...NO_FANTASY.eyes, ...of.eyes }, ears: { ...NO_FANTASY.ears, ...of.ears },
});

/** A character made one of these folk; whose face, build and clothes it has stays. */
export const asFolk = (recipe: CharacterRecipe, folk: Folk): CharacterRecipe => ({
  ...recipe, fantasy: fantasyOf(folk), teeth: { ...recipe.teeth, fangs: folk.fangs ?? 0, sharp: folk.sharp ?? 0 },
});

/** Which folk a character is just as they come, if any. */
export const folkOf = ({ fantasy, teeth }: CharacterRecipe): Folk | null => FOLK.find((folk) => (
  teeth.fangs === (folk.fangs ?? 0) && teeth.sharp === (folk.sharp ?? 0) && changedFantasy(fantasy, fantasyOf(folk)).length === 0
)) ?? null;

/** A colour a little off another: `turn` of the way round the colours, and so much lighter or darker. */
const nearby = (hex: string, turn: number, lighter: number): string => {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  // Turned about grey.
  const [c, s] = [Math.cos(turn * 2 * Math.PI), Math.sin(turn * 2 * Math.PI)];
  const middle = (r + g + b) / 3;
  const across = (g - b) / Math.sqrt(3);
  const made = [r, g, b].map((value, at) => middle + (value - middle) * c + [-across, (r - b) / Math.sqrt(3), (g - r) / Math.sqrt(3)][at] * -s);
  return `#${made.map((value) => Math.round(255 * Math.min(1, Math.max(0, value * (1 + lighter)))).toString(16).padStart(2, '0')).join('')}`;
};

/** Another folk than a character is, no two of them quite alike; `strength` is how far they stray. */
export const folkAtRandom = (recipe: CharacterRecipe, { random, pick }: Dice, strength: number): CharacterRecipe => {
  const now = folkOf(recipe);
  const next = asFolk(recipe, pick(FOLK.filter((folk) => folk !== now && folk.id !== 'person').map((folk) => [folk, 1] as const)));
  const off = (): number => (random() + random() - 1) * strength;
  const near = (value: number, by: number, least = 0): number => (value ? Math.round(Math.min(1, Math.max(least, value + off() * by)) * 100) / 100 : 0);
  const { skin, pattern, scales, eyes, ears } = next.fantasy;
  const [turn, lighter] = [off() * 0.12, off() * 0.18];
  const shifted = <T extends string | null>(hex: T): T => (hex && hex.startsWith('#') ? nearby(hex, turn, lighter) as T : hex);
  return {
    ...next,
    fantasy: {
      skin: { ...skin, colour: shifted(skin.colour), under: near(skin.under, 0.25) },
      pattern: { ...pattern, colour: shifted(pattern.colour), size: near(pattern.size, 0.25), amount: near(pattern.amount, 0.2) },
      scales: { ...scales, colour: shifted(scales.colour), amount: near(scales.amount, 0.3), size: near(scales.size, 0.25) },
      eyes: { ...eyes, colour: eyes.colour && nearby(eyes.colour, off() * 0.4, 0), iris: near(eyes.iris, 0.2), other: random() < 0.08 ? nearby(eyes.colour ?? '#4f7040', 0.4, 0) : null },
      ears: { long: near(ears.long, 0.3), lift: near(ears.lift, 0.3, -1), out: near(ears.out, 0.3) },
    },
  };
};

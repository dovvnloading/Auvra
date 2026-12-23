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
  { id: 'person', label: 'Person', hint: 'Everything as people have it', of: {} },
  { id: 'elf', label: 'Elf', hint: 'Long pointed ears and bright eyes', of: { ears: { long: 0.55, lift: 0, out: 0.3 }, eyes: { colour: '#5f9a6a', iris: 0.18 } } },
  {
    id: 'dark-elf', label: 'Dark elf', hint: 'Skin of the night, pale eyes that shine and long ears',
    of: { skin: { colour: '#47425c', amount: 1 }, ears: { long: 0.7, lift: 0.1, out: 0.35 }, eyes: { colour: '#b06cff', iris: 0.2, glow: 0.2 } },
  },
  {
    id: 'orc', label: 'Orc', hint: 'Green and blotched, with tusks',
    of: { skin: { colour: '#5d7a3e', amount: 0.95, under: 0.2 }, pattern: { kind: 'blotches', colour: '#33451f', size: 0.5, amount: 0.45 }, ears: { long: 0.25, lift: -0.1, out: 0.55 }, eyes: { colour: '#c4581c' }, tusks: { long: 0.4, spread: 0.35 }, claws: { long: 0.08, colour: '#2f2a1e' } },
    sharp: 0.25,
  },
  {
    id: 'goblin', label: 'Goblin', hint: 'Yellow-green, with great ears and pointed teeth',
    of: { skin: { colour: '#8a9a3c', amount: 0.95, under: 0.35 }, pattern: { kind: 'spots', colour: '#4e5a1e', size: 0.2, amount: 0.5 }, ears: { long: 0.95, lift: -0.45, out: 0.95 }, eyes: { colour: '#e8c21c', whites: '#c9a84a', pupil: 'round', wide: 0.15, iris: 0.35 }, claws: { long: 0.15, colour: '#3a3520' } },
    sharp: 0.85,
  },
  {
    id: 'vampire', label: 'Vampire', hint: 'Bloodless, red-eyed and fanged',
    of: { skin: { colour: '#cfc6c4', amount: 0.7 }, ears: { long: 0.12, lift: 0.1, out: 0.2 }, eyes: { colour: '#c01818', glow: 0.18 } },
    fangs: 0.55,
  },
  {
    id: 'demon', label: 'Demon', hint: 'Horned and clawed, with cracked red skin and burning eyes',
    of: { skin: { colour: '#8f2a20', amount: 0.95 }, pattern: { kind: 'cracks', colour: '#1c0606', size: 0.6, amount: 0.8 }, ears: { long: 0.4, lift: 0, out: 0.4 }, eyes: { colour: '#ffae1c', whites: '#120606', pupil: 'slit', wide: 0.3, iris: 0.2, glow: 0.7 }, horns: { kind: 'ram', size: 0.45 }, claws: { long: 0.4, colour: '#1a1010' }, tail: { kind: 'imp' } },
    fangs: 0.45, sharp: 0.5,
  },
  {
    id: 'imp', label: 'Imp', hint: 'Violet and mischievous, with small horns and a barbed tail',
    of: { skin: { colour: '#7a4a86', amount: 0.9, under: 0.3 }, ears: { long: 0.6, lift: 0.1, out: 0.6 }, eyes: { colour: '#f0c419', pupil: 'slit', wide: 0.4, iris: 0.35, glow: 0.25 }, horns: { kind: 'devil', size: 0.35 }, claws: { long: 0.15, colour: '#2a1530' }, tail: { kind: 'imp', size: 0.45, lift: 0.3, curl: 0.65 } },
    fangs: 0.25,
  },
  {
    id: 'cat', label: 'Cat folk', hint: 'Striped, with slit eyes, a long tail and small fangs',
    of: { skin: { colour: '#c08a4c', amount: 0.85, under: 0.8 }, pattern: { kind: 'stripes', colour: '#2a1a10', size: 0.5, amount: 0.9 }, eyes: { colour: '#a8b41e', pupil: 'slit', wide: 0.3, iris: 0.75 }, beastEars: { kind: 'cat' }, tail: { kind: 'cat' }, fur: { colour: '#b07c42' }, claws: { long: 0.12, colour: '#3a2a20' } },
    fangs: 0.3,
  },
  {
    id: 'leopard', label: 'Leopard folk', hint: 'Golden with dark rosettes',
    of: { skin: { colour: '#c99a55', amount: 0.85, under: 0.85 }, pattern: { kind: 'rosettes', colour: '#241509', size: 0.4, amount: 0.92 }, eyes: { colour: '#d69a1e', pupil: 'round', wide: 0.2, iris: 0.7 }, beastEars: { kind: 'bear', size: 0.42 }, tail: { kind: 'cat', thick: 0.7 }, fur: { colour: '#bd8f4c', earTips: '#241509', tailTip: '#241509' }, claws: { long: 0.15, colour: '#2a1c14' } },
    fangs: 0.35,
  },
  {
    id: 'fox', label: 'Fox folk', hint: 'Russet ears tipped with black, amber eyes and a full tail',
    of: { eyes: { colour: '#d9851c', pupil: 'slit', wide: 0.45, iris: 0.3 }, beastEars: { kind: 'fox' }, tail: { kind: 'fox' }, fur: { colour: '#b5602a', earTips: '#1d1512', tailTip: '#efe4d4' }, claws: { long: 0.08, colour: '#2b1d18' } },
    fangs: 0.25,
  },
  {
    id: 'wolf', label: 'Wolf folk', hint: 'Grey-furred, yellow-eyed and fanged',
    of: { eyes: { colour: '#e8c21c', wide: 0.2, iris: 0.25 }, beastEars: { kind: 'wolf' }, tail: { kind: 'wolf' }, fur: { colour: '#7d7a78', earTips: '#2c2a2b', tailTip: '#2c2a2b' }, claws: { long: 0.3, colour: '#26221f' } },
    fangs: 0.5,
  },
  {
    id: 'rabbit', label: 'Rabbit folk', hint: 'Long-eared, with a short white tail',
    of: { eyes: { colour: '#8a4a2a', wide: 0.6, iris: 0.45 }, beastEars: { kind: 'rabbit' }, tail: { kind: 'rabbit' }, fur: { colour: '#e6ddd0' } },
  },
  {
    id: 'bear', label: 'Bear folk', hint: 'Round-eared and heavy-clawed',
    of: { eyes: { iris: 0.2 }, beastEars: { kind: 'bear', size: 0.55 }, tail: { kind: 'rabbit', size: 0.4, thick: 0.4 }, claws: { long: 0.4, colour: '#1f1916' } },
    fangs: 0.3,
  },
  {
    id: 'deer', label: 'Deer folk', hint: 'Antlered, with dark eyes and pale spots',
    of: { skin: { under: 0.35 }, pattern: { kind: 'spots', colour: '#f1e6d2', size: 0.3, amount: 0.5 }, eyes: { colour: '#4a2c1a', wide: 0.6, iris: 0.85 }, horns: { kind: 'antlers' }, beastEars: { kind: 'deer' }, tail: { kind: 'rabbit', size: 0.45 }, fur: { colour: '#8a5c38' } },
  },
  {
    id: 'faun', label: 'Faun', hint: 'Horned like an ibex, with eyes like a goat\'s',
    of: { eyes: { colour: '#c79a3a', pupil: 'bar', wide: 0.5, iris: 0.4 }, horns: { kind: 'goat', size: 0.38 }, beastEars: { kind: 'deer', size: 0.4 }, tail: { kind: 'rabbit', size: 0.35, thick: 0.35 } },
  },
  {
    id: 'bull', label: 'Bull folk', hint: 'Broad-horned, with a tufted tail',
    of: { skin: { colour: '#6e4530', amount: 0.6, under: 0.2 }, eyes: { colour: '#5a3018', iris: 0.6 }, horns: { kind: 'bull', size: 0.6 }, beastEars: { kind: 'deer', size: 0.45, lift: -0.2 }, tail: { kind: 'lion' }, fur: { colour: '#4a2e20' } },
  },
  {
    id: 'unicorn', label: 'Unicorn folk', hint: 'One spiralled horn, a flowing tail and eyes of violet',
    of: { ears: { long: 0.35, lift: 0.3, out: 0.3 }, eyes: { colour: '#d3a5ff', iris: 0.35, glow: 0.12 }, horns: { kind: 'unicorn' }, tail: { kind: 'horse' }, fur: { colour: '#e9e2ee', tailTip: '#b79bd6' } },
  },
  {
    id: 'dragon', label: 'Dragon folk', hint: 'Horned, scaled and tailed, with embers for eyes',
    of: { skin: { colour: '#7a2c22', amount: 0.9, under: 0.55 }, scales: { amount: 0.7, size: 0.5, colour: '#5c1a16', shine: 0.75 }, ears: { long: 0.5, lift: 0, out: 0.5 }, eyes: { colour: '#ff9a2a', whites: '#2a1010', pupil: 'slit', wide: 0.25, iris: 0.6, glow: 0.45 }, horns: { kind: 'dragon' }, tail: { kind: 'lizard' }, claws: { long: 0.45, colour: '#1c1312' } },
    sharp: 0.6,
  },
  {
    id: 'lizard', label: 'Lizard folk', hint: 'Scaled all over and paler below, with a heavy tail',
    of: { skin: { colour: '#5c7a45', amount: 0.95, under: 0.7 }, pattern: { kind: 'blotches', colour: '#2c3d22', size: 0.6, amount: 0.5 }, scales: { amount: 0.95, size: 0.4, shine: 0.55 }, eyes: { colour: '#e0a21a', whites: '#3a3a1a', pupil: 'slit', wide: 0.2, iris: 0.9 }, tail: { kind: 'lizard' }, claws: { long: 0.3, colour: '#2c2a1c' } },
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

const PARTS = Object.keys(NO_FANTASY) as (keyof Fantasy)[];
const fantasyOf = ({ of }: Folk): Fantasy => Object.fromEntries(PARTS.map((part) => [part, { ...NO_FANTASY[part], ...of[part] }])) as unknown as Fantasy;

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
  const { skin, pattern, scales, eyes, ears, horns, tusks, claws, beastEars, tail, fur } = next.fantasy;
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
      horns: { ...horns, size: near(horns.size, 0.4), thick: near(horns.thick, 0.4), curl: near(horns.curl, 0.5), spread: Math.round(off() * 40) / 100, lean: Math.round(off() * 30) / 100 },
      tusks: { long: near(tusks.long, 0.4), spread: near(tusks.spread, 0.4) },
      claws: { ...claws, long: near(claws.long, 0.3) },
      beastEars: { ...beastEars, size: near(beastEars.size, 0.3), lift: near(beastEars.lift, 0.5, -1), spread: near(beastEars.spread, 0.3) },
      tail: { ...tail, size: near(tail.size, 0.35), thick: near(tail.thick, 0.4), lift: Math.round(off() * 50) / 100, curl: near(tail.curl, 0.4) },
      fur: { ...fur, colour: shifted(fur.colour) },
    },
  };
};

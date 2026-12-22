import type { Placed, SubstanceId } from './skinMarks';
import { wordsLaid } from './tattooLetters';

/**
 * WHAT THERE IS TO PUT ON SKIN
 *
 * Tattoos, bands that go round a limb, and wounds, paint and dirt. Each is a picture on white in data/character/marks, one
 * as another: skin shows where it is white. tattooLetters.ts lays out words, designPictures.ts makes them all ready to paint.
 */

export type DesignGroup = 'Classic' | 'Realistic' | 'Japanese' | 'Fine line' | 'Ornament' | 'Solid black' | 'Colour' | 'Chest and back' | 'Small' | 'Bands' | 'Wounds and dirt';

export interface Design {
  id: string;
  label: string;
  group: DesignGroup;
  /** What it is put on the skin as. */
  kind: SubstanceId;
  /** Its picture's width over its height; for a band, that of one repeat. */
  shape: number;
  /** How wide it is to start with, in millimetres; how high, for a band. */
  size: number;
  /** It goes round a limb. */
  band: boolean;
  /** It has colours of its own; the others are black. */
  coloured: boolean;
}

type Row = readonly [id: string, label: string, wide: number, high: number, size: number];
const group = (name: DesignGroup, rows: readonly Row[], { kind = 'ink', band = false, coloured = false }: Partial<Pick<Design, 'kind' | 'band' | 'coloured'>> = {}): Design[] => (
  rows.map(([id, label, wide, high, size]) => ({ id, label, group: name, kind, shape: wide / high, size, band, coloured }))
);

export const DESIGNS: readonly Design[] = [
  ...group('Classic', [
    ['rose', 'Rose', 471, 431, 80], ['swallow', 'Swallow', 474, 457, 80], ['dagger', 'Dagger', 239, 505, 50],
    ['heart', 'Heart and ribbon', 485, 376, 80], ['anchor', 'Anchor', 377, 486, 65], ['skull', 'Skull', 338, 448, 65],
  ], { coloured: true }),
  ...group('Realistic', [
    ['lion', 'Lion', 459, 510, 110], ['wolf', 'Wolf', 452, 509, 105], ['grey-rose', 'Rose', 462, 454, 90],
    ['grey-skull', 'Skull', 452, 440, 95], ['raven', 'Raven', 551, 503, 115], ['watch', 'Pocket watch', 474, 480, 90],
  ]),
  ...group('Japanese', [
    ['koi', 'Koi', 448, 519, 110], ['dragon', 'Dragon', 476, 504, 130], ['demon', 'Demon mask', 409, 483, 100],
    ['wave', 'Great wave', 469, 484, 110], ['blossom', 'Cherry blossom', 471, 496, 110], ['tiger', 'Tiger', 422, 507, 115],
  ], { coloured: true }),
  ...group('Fine line', [
    ['moth', 'Moth and moon', 461, 496, 90], ['lotus', 'Lotus', 407, 496, 75], ['butterfly', 'Butterfly', 475, 348, 60],
    ['bouquet', 'Wild flowers', 365, 507, 65], ['peony-snake', 'Snake and peony', 387, 511, 85], ['hummingbird', 'Hummingbird', 447, 463, 65],
  ]),
  ...group('Ornament', [
    ['mandala', 'Mandala', 431, 437, 95], ['half-mandala', 'Half mandala', 487, 454, 110], ['compass', 'Compass', 439, 456, 80],
    ['stag', 'Stag', 451, 543, 90], ['web', 'Spider\'s web', 464, 526, 100], ['eye', 'All-seeing eye', 438, 511, 75], ['lattice', 'Circle lattice', 560, 560, 70],
  ]),
  ...group('Solid black', [
    ['blades', 'Curved blades', 270, 565, 65], ['black-dragon', 'Dragon', 452, 494, 110], ['sun', 'Sun', 473, 482, 75],
    ['pines', 'Pine forest', 450, 401, 80], ['birds', 'Birds', 497, 339, 75], ['scorpion', 'Scorpion', 416, 474, 65],
  ]),
  ...group('Colour', [
    ['owl', 'Owl', 496, 491, 110], ['fox', 'Fox and flowers', 443, 479, 95], ['panther', 'Panther', 465, 479, 100],
    ['ram', 'Ram\'s skull', 495, 505, 110], ['candle', 'Candle and crystals', 406, 504, 85], ['octopus', 'Octopus', 518, 481, 115],
  ], { coloured: true }),
  ...group('Chest and back', [
    ['eagle', 'Eagle and rose', 885, 503, 300], ['winged-skull', 'Winged skull', 893, 509, 300], ['wings', 'Wings', 610, 507, 330], ['phoenix', 'Phoenix', 565, 527, 260],
  ]),
  ...group('Small', [
    ['star', 'Star', 326, 312, 28], ['crown', 'Crown', 330, 302, 32], ['bolt', 'Lightning', 181, 316, 16], ['small-heart', 'Heart', 266, 252, 14],
    ['spade', 'Spade', 219, 258, 18], ['dice', 'Dice', 310, 270, 32], ['drop', 'Teardrop', 147, 265, 6], ['arrow', 'Arrow', 349, 98, 70],
    ['clef', 'Treble clef', 152, 323, 14], ['paw', 'Paw', 257, 239, 22], ['cross', 'Cross', 221, 287, 24], ['eight-ball', 'Eight ball', 324, 330, 36],
    ['moon-phases', 'Moon phases', 1080, 200, 110],
  ]),
  ...group('Bands', [
    ['band-barbed', 'Barbed wire', 302, 132, 26], ['band-chain', 'Chain', 192, 126, 24], ['band-ivy', 'Ivy', 779, 140, 30], ['band-knot', 'Knotwork', 284, 124, 26],
    ['band-roses', 'Roses', 306, 130, 34], ['band-surf', 'Waves', 213, 111, 28], ['band-key', 'Key pattern', 261, 256, 20], ['band-peaks', 'Triangles', 205, 256, 26],
    ['band-dots', 'Dots', 128, 256, 18], ['band-lines', 'Three lines', 1, 1, 22], ['band-solid', 'Solid', 1, 1, 22],
  ], { band: true }),
  ...group('Wounds and dirt', [['claws', 'Claw marks', 438, 462, 90], ['stitches', 'Stitched', 495, 377, 65], ['star-scar', 'Star-shaped', 288, 310, 22], ['forked', 'Forked', 367, 492, 90]], { kind: 'scar' }),
  ...group('Wounds and dirt', [['webbed', 'Webbed burn', 464, 453, 100]], { kind: 'burn' }),
  ...group('Wounds and dirt', [['bite', 'Bite', 361, 386, 55]], { kind: 'cut' }),
  ...group('Wounds and dirt', [['spatter', 'Blood spatter', 452, 401, 110], ['drips', 'Blood running down', 444, 498, 80]], { kind: 'blood' }),
  ...group('Wounds and dirt', [['hand-print', 'Hand print', 419, 463, 150], ['stripes', 'War paint', 444, 309, 70], ['smear', 'Smear', 480, 405, 100]], { kind: 'paint' }),
  ...group('Wounds and dirt', [['mud', 'Mud', 452, 427, 160]], { kind: 'dirt' }),
];

const DESIGN_OF: ReadonlyMap<string, Design> = new Map(DESIGNS.map((design) => [design.id, design]));
export const designOf = (id: string): Design | null => DESIGN_OF.get(id) ?? null;

/** Words, and a picture of one's own, are no design of ours. */
export const WORDS = 'text';
export const OWN_PICTURE = 'own';
export const isDesign = (id: string): boolean => id === WORDS || id === OWN_PICTURE || DESIGN_OF.has(id);

/** How wide something is for its height. Pictures of one's own are kept square. */
export const designShape = ({ design, words, letters }: Pick<Placed, 'design' | 'words' | 'letters'>): number => {
  if (design !== WORDS) return DESIGN_OF.get(design)?.shape ?? 1;
  const { wide, high } = wordsLaid(words, letters);
  return wide / high;
};

/** Two that have the same key look the same, wherever and however large they are. */
export const designKey = ({ design, colours, words, letters, picture }: Placed): string => (
  [design, colours[0] ?? '', ...(design === WORDS ? [letters, words] : []), ...(design === OWN_PICTURE ? [picture ?? ''] : [])].join('|')
);

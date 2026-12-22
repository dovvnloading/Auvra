/** How a part of what a character wears is dyed and patterned, in place of how the kit has it. */
export interface ClothLook {
  /** As #rrggbb, or null as the kit has it. */
  colour: string | null;
  pattern: ClothPattern;
  /** The pattern's other colour. */
  second: string;
  /** How large the pattern is printed: 1 as it was drawn. */
  size: number;
}

/** The smallest and largest a pattern is printed. */
export const PATTERN_SIZES = { min: 0.4, max: 2.5 } as const;

export type ClothPattern = 'plain' | 'stripes' | 'pinstripes' | 'checks' | 'tartan' | 'dots' | 'camouflage';

/** In the order the painter numbers them. */
export const CLOTH_PATTERNS: readonly { id: ClothPattern; label: string }[] = [
  { id: 'plain', label: 'Plain' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'pinstripes', label: 'Pinstripes' },
  { id: 'checks', label: 'Checks' },
  { id: 'tartan', label: 'Tartan' },
  { id: 'dots', label: 'Dots' },
  { id: 'camouflage', label: 'Camouflage' },
];

export const PLAIN_CLOTH: Readonly<ClothLook> = { colour: null, pattern: 'plain', second: '#f2efe8', size: 1 };

/** Whether a part is just as the kit has it. */
export const isUndyed = (look: ClothLook | undefined): boolean => !look || (look.colour === null && look.pattern === 'plain');

/** The parts clothes are dyed in. */
export type ClothPart = 'top' | 'bottom' | 'under' | 'tie' | 'shoes' | 'socks' | 'hat';
export const CLOTH_PARTS: readonly ClothPart[] = ['top', 'bottom', 'under', 'tie', 'shoes', 'socks', 'hat'];
/** The parts that belong to what is worn in each place, and go with it when it is changed. */
export const SLOT_PARTS: Readonly<Record<'outfit' | 'shoes' | 'hat', readonly ClothPart[]>> = {
  outfit: ['top', 'bottom', 'under', 'tie'], shoes: ['shoes', 'socks'], hat: ['hat'],
};

/** A stretch of a garment's picture: its left, top, right and bottom, 0 to 1. */
export type PictureBox = readonly [number, number, number, number];

/** A part of a garment as the kit has it. */
export interface GarmentPart {
  part: ClothPart;
  label: string;
  /** The colour it has in its picture. */
  colour: string;
  /** Where its pieces lie in the picture. Without this, the pieces no other part claims: the lower ones for a bottom. */
  boxes?: readonly PictureBox[];
  /** An outline in the picture, for a part that is drawn on a piece of another. */
  outline?: readonly (readonly [number, number])[];
  /** Its picture has a pattern already, which a new colour covers. */
  printed?: boolean;
  /** Its pale details (stripes, soles) stay as they are. */
  keepsPale?: boolean;
  /** Takes a colour but no pattern. */
  plainOnly?: boolean;
}

export interface Garment {
  parts: readonly GarmentPart[];
  /** Pieces that are never dyed: buttons and soles. */
  fixed?: readonly PictureBox[];
}

const top = (label: string, colour: string, more?: Partial<GarmentPart>): GarmentPart => ({ part: 'top', label, colour, ...more });
const bottom = (label: string, colour: string, more?: Partial<GarmentPart>): GarmentPart => ({ part: 'bottom', label, colour, ...more });
const shoes = (colour: string, socks: string, sock: PictureBox, sole: readonly PictureBox[], more?: Partial<GarmentPart>): Garment => ({
  parts: [{ part: 'shoes', label: 'Shoes', colour, plainOnly: true, ...more }, { part: 'socks', label: 'Socks', colour: socks, boxes: [sock] }], fixed: sole,
});
const TRAINER_SOCK: PictureBox = [0.78, 0.86, 1, 1];
const TRAINER_SOLE: PictureBox = [0.25, 0, 1, 0.28];
const DRESS_SOCK: PictureBox = [0.83, 0, 1, 0.26];
const DRESS_SOLE: PictureBox = [0, 0, 0.83, 0.32];
const FELT: Garment = { parts: [{ part: 'hat', label: 'Hat', colour: '#746e6d', plainOnly: true }] };

/** The parts of every garment, by kit item. */
export const GARMENTS: Readonly<Record<string, Garment>> = {
  'clothes-denim-shirt-jeans': { parts: [top('Shirt', '#363f55'), bottom('Jeans', '#464c57')] },
  'clothes-check-shirt-jeans': { parts: [top('Shirt', '#4d3136', { printed: true }), bottom('Jeans', '#40586e')] },
  'clothes-jacket-jeans': {
    parts: [
      top('Jacket', '#353934'),
      { part: 'under', label: 'Shirt', colour: '#2a1a1d', printed: true, boxes: [[0.59, 0.02, 0.68, 0.29], [0.85, 0.26, 0.95, 0.54], [0.62, 0.57, 0.79, 0.62], [0.02, 0.19, 0.2, 0.21]] },
      bottom('Jeans', '#3d5368', { boxes: [[0, 0.55, 0.61, 1]] }),
    ],
  },
  'clothes-white-tee-jeans': { parts: [top('T-shirt', '#b9b9b9'), bottom('Jeans', '#40576d')] },
  'clothes-blue-tee-jeans': { parts: [top('T-shirt', '#2c5386'), bottom('Jeans', '#445d74')] },
  'clothes-long-sleeve-jeans': { parts: [top('Top', '#2c4f82'), bottom('Jeans', '#374b5d')] },
  'clothes-suit-tie': {
    parts: [
      top('Jacket', '#282828'),
      { part: 'under', label: 'Shirt', colour: '#979699', boxes: [[0.35, 0.02, 0.49, 0.18], [0.33, 0.11, 0.39, 0.46]] },
      {
        part: 'tie', label: 'Tie', colour: '#45435a', printed: true,
        outline: [[0.381, 0.086], [0.4084, 0.0831], [0.4103, 0.1029], [0.4027, 0.1133], [0.3952, 0.136], [0.3886, 0.1511], [0.3753, 0.17], [0.3602, 0.17], [0.3697, 0.1284], [0.3838, 0.1058], [0.381, 0.0982]],
      },
      bottom('Trousers', '#252525', { boxes: [[0, 0.47, 0.75, 1]] }),
    ],
    fixed: [[0.13, 0.02, 0.32, 0.11]],
  },
  'clothes-overalls': { parts: [top('T-shirt', '#dfdfdf', { boxes: [[0.33, 0.06, 0.67, 0.33]] }), bottom('Overalls', '#638cc9')], fixed: [[0.41, 0.83, 0.53, 0.96]] },
  'clothes-fitted-tee-jeans': { parts: [top('T-shirt', '#2c5083'), bottom('Jeans', '#425a70')] },
  'clothes-loose-tee-shorts': { parts: [top('T-shirt', '#2c5083'), bottom('Shorts', '#586584')], fixed: [[0.76, 0.41, 0.81, 0.46]] },
  'clothes-blouse-skirt': { parts: [top('Blouse', '#422a2e', { printed: true }), bottom('Skirt', '#363833', { boxes: [[0, 0.17, 0.79, 0.55]] })] },
  'clothes-crop-top-leggings': { parts: [top('Top', '#2c5083'), bottom('Leggings', '#3a3a3a', { keepsPale: true })] },
  'clothes-brown-dress-shoes': shoes('#854930', '#a8a5b9', DRESS_SOCK, [DRESS_SOLE]),
  'clothes-black-dress-shoes': shoes('#242322', '#a8a5b9', DRESS_SOCK, [DRESS_SOLE]),
  'clothes-black-boots': shoes('#0f0c0e', '#19181f', [0.24, 0.01, 0.53, 0.19], []),
  'clothes-white-trainers': shoes('#b5b0af', '#807e8c', TRAINER_SOCK, [TRAINER_SOLE]),
  'clothes-blue-trainers': shoes('#243456', '#a8a5b9', TRAINER_SOCK, [TRAINER_SOLE], { keepsPale: true }),
  'clothes-camouflage-trainers': shoes('#64615b', '#a8a5b9', TRAINER_SOCK, [TRAINER_SOLE]),
  'clothes-fedora': FELT,
  'clothes-fedora-tipped': FELT,
};

/** What a garment is painted from: empty where all of it is as the kit has it. */
export const clothKey = (itemId: string, cloth: Partial<Record<ClothPart, ClothLook>>): string =>
  (GARMENTS[itemId]?.parts ?? []).filter(({ part }) => !isUndyed(cloth[part])).map(({ part }) => {
    const { colour, pattern, second, size } = cloth[part]!;
    return [part, colour ?? '', pattern, ...(pattern === 'plain' ? [] : [second, size])].join(' ');
  }).join('|');

/** How a part of what a character wears is dyed and patterned, in place of how the kit has it. */
export interface ClothLook {
  /** As #rrggbb, or null as the kit has it. */
  colour: string | null;
  pattern: ClothPattern;
  /** The pattern's other colour. */
  second: string;
}

export type ClothPattern = 'plain' | 'stripes' | 'pinstripes' | 'checks' | 'tartan' | 'dots' | 'camouflage';

export const CLOTH_PATTERNS: readonly { id: ClothPattern; label: string }[] = [
  { id: 'plain', label: 'Plain' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'pinstripes', label: 'Pinstripes' },
  { id: 'checks', label: 'Checks' },
  { id: 'tartan', label: 'Tartan' },
  { id: 'dots', label: 'Dots' },
  { id: 'camouflage', label: 'Camouflage' },
];

export const PLAIN_CLOTH: Readonly<ClothLook> = { colour: null, pattern: 'plain', second: '#f2efe8' };

/** Whether a part is just as the kit has it. */
export const isUndyed = (look: ClothLook | undefined): boolean => !look || (look.colour === null && look.pattern === 'plain');

/** The parts clothes are dyed in, by the outfit's slot or, for an outfit's own, what they are. */
export type ClothPart = 'top' | 'bottom' | 'under' | 'shoes' | 'hat';
export const CLOTH_PARTS: readonly ClothPart[] = ['top', 'bottom', 'under', 'shoes', 'hat'];
/** The parts that belong to an outfit, and go with it when it is changed. */
export const OUTFIT_PARTS: readonly ClothPart[] = ['top', 'bottom', 'under'];

import type { ClothPattern } from '../clothLook';
import type { FinishId } from '../piercings';
import type { FabricId } from './fabrics';
import type { Sewn, Trim } from './sewing';

/** What the pictures of a tailored garment are drawn from. */
export interface TailoredCloth {
  sewn: Sewn;
  /** How much cloth its picture's side is as long as, in decimetres. */
  side: number;
  trims: readonly Trim[];
  /** How many pleats go round it. */
  pleats: number;
  /** How large its weave or grain is beside that of other clothes: 1 the same. */
  weave: number;
}

/** What a tailored garment is made of, and how it has been treated. Amounts are 0 to 1. */
export interface TailoredLook {
  fabric: FabricId;
  colour: string;
  pattern: ClothPattern;
  second: string;
  size: number;
  thread: string;
  worn: number;
  dirt: number;
  dirtColour: string;
  washed: number;
  creased: number;
  /** What its buckle is made of, if it has one. */
  metal?: FinishId;
}

/** What a picture of a garment made to measure is painted from: a change of colour leaves the others as they are. */
export const tailoredPictureKey = ({ fabric, colour, pattern, second, size, thread, worn, dirt, dirtColour, washed, creased }: TailoredLook, picture: 'colour' | 'normal' | 'surface'): string =>
  [fabric, worn, dirt, washed, creased, ...(picture === 'colour' ? [colour, thread, dirtColour, pattern, ...(pattern === 'plain' ? [] : [second, size])] : [])].join(' ');

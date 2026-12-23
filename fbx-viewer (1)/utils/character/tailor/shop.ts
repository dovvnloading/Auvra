import type { KitItem } from '../kit';
import { tailoredNamed, type GarmentShape } from './garments';
import type { FabricId } from './fabrics';
import { padded, solidOf, tucked, type TailorsKit } from './layers';
import { cutGarment, wear, type Cut } from './tailor';

/** What a tailor is asked for: a body, and what it is to wear. */
export interface TailorOrder {
  positions: Float32Array;
  /** What is to be made, in the order it is put on. */
  pieces: readonly { slot: 'top' | 'bottom' | 'over'; garment: string; shape: GarmentShape; fabric: FabricId }[];
  /** The kit's own clothes worn under them, the first put on first. */
  under: readonly KitItem[];
}

export interface TailorsWork {
  made: KitItem[];
  /** The kit's own clothes as they lie under what was made. */
  under: KitItem[];
}

/** So many of the garments cut last are kept, to be put on again at once. */
const CUTS_KEPT = 12;
const WORN_KEPT = 8;

/** Remembers the last few of what it is asked to make. */
const keeper = <T,>(most: number) => {
  const kept = new Map<string, T>();
  return (key: string, make: () => T): T => {
    const value = kept.get(key) ?? make();
    kept.delete(key);
    kept.set(key, value);
    if (kept.size > most) kept.delete(kept.keys().next().value!);
    return value;
  };
};

const numberOf = (positions: Float32Array): number => {
  const words = new Uint32Array(positions.buffer, positions.byteOffset, positions.length);
  let sum = 0x811c9dc5;
  for (const word of words) sum = Math.imul(sum ^ word, 0x01000193);
  return sum >>> 0;
};

/** A tailor for one kit's bodies. The same order is always made the same. */
export const openShop = (kit: TailorsKit): ((order: TailorOrder) => TailorsWork) => {
  const cuts = keeper<Cut>(CUTS_KEPT);
  const worn = keeper<KitItem>(WORN_KEPT);
  return ({ positions, pieces, under }) => {
    // Each is put on over all that is under it, so it is made again when any of that changes.
    let below = [numberOf(positions), ...under.map(({ id }) => id)].join(' ');
    const layers = [...under];
    const shoes = under.filter((item) => item.slot === 'shoes');
    for (const { slot, garment, shape, fabric } of pieces) {
      const known = tailoredNamed(garment);
      if (!known) continue;
      const cut = [garment, fabric, ...known.sliders.map((key) => shape[key])].join(' ');
      const making = cuts(cut, () => cutGarment(kit, known.making(shape, fabric)));
      below = `${below}|${cut}`;
      const inside = layers.slice();
      layers.push(worn(below, () => ({
        ...wear(kit, making, positions, { id: `tailored-${slot}`, label: known.label }, padded(kit, positions, inside), shoes.map((item) => solidOf(kit, positions, item))),
        tailored: { slot, garment, cut, cloth: making.cloth },
      })));
    }
    const first = under.length;
    const lying = layers.map((item, at) => tucked(kit, positions, item, layers.slice(Math.max(first, at + 1))));
    return { made: lying.slice(first), under: lying.slice(0, first) };
  };
};

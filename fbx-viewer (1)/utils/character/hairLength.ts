import { coilyItem, coilyStyle, lengthened } from './coilyHair';
import { cutHair, type HairCut } from './hairCut';
import type { CharacterKit, KitItem } from './kit';
import { headOf } from './scalp';

/**
 * HOW LONG HAIR IS
 *
 * A style is made at one length, 0 on the setting, and goes from there down to -1, the shortest it can be and still be that
 * style, and up to 1, the longest. Hair that coils is grown again at the length asked for (coilyHair.ts). The kit's own is
 * sheets: long ones are cut where they are to end, a tail is drawn out or in from where it is tied, and of short hair the
 * sheets lie closer to the head or stand farther off, with longer or shorter locks on them (hairLocks.ts).
 */

/** What becomes of a kit style: cut as high as this (decimetres), its tail so many times as long, or its locks so many times as long and all of it so many times as far off the head. */
type Change = { cut: number } | { tail: readonly [least: number, most: number]; from: number; below: number } | { locks: readonly [least: number, most: number]; stands: readonly [least: number, most: number] };
const CHANGES: Readonly<Record<string, Change>> = {
  'hair-long-straight': { cut: 5.7 },
  'hair-straight-bob': { cut: 6.85 },
  'hair-bob-fringe': { cut: 6.85 },
  'hair-ponytail': { tail: [0.56, 1.75], from: 7.7, below: 6.2 },
  'hair-long-braid': { tail: [0.7, 1.35], from: 6.6, below: 5.5 },
  'hair-side-swept': { cut: 7.2 },
  'hair-short-crop': { locks: [0.6, 2], stands: [0.35, 1.9] },
  'hair-short-spiky': { locks: [0.6, 2], stands: [0.4, 2] },
  'hair-short-tousled': { locks: [0.55, 1.8], stands: [0.4, 1.6] },
};

/** The shortest and the longest a style can be set, or null for one that has only its own length. */
export const hairLengths = (id: string | null): readonly [least: number, most: number] | null => {
  if (id === null) return null;
  // What has been cut off cannot be put back on.
  if (id in CHANGES) return [-1, 'cut' in CHANGES[id] ? 0 : 1];
  return coilyStyle(id)?.length ? [-1, 1] : null;
};

/** The setting in steps, so that not every slip of a slider has hair grown again. */
const STEPS = 10;
const stepped = (id: string, length: number): number => {
  const [least, most] = hairLengths(id) ?? [0, 0];
  return Math.round(Math.min(most, Math.max(least, length)) * STEPS) / STEPS;
};

const cutOf = (item: KitItem, length: number): HairCut | null => {
  const change = CHANGES[item.id];
  if (!change) return null;
  if ('cut' in change) return { kind: 'cut', at: change.cut, share: -length };
  if ('tail' in change) return { kind: 'tail', times: lengthened(length, change.tail), from: change.from, below: change.below };
  return { kind: 'short', locks: lengthened(length, change.locks), stands: lengthened(length, change.stands) };
};

/** Lately made ones, the last used at the end: a few, as each takes some megabytes. */
const KEPT = 6;
const made = new WeakMap<CharacterKit, Map<string, KitItem>>();

/** A hair style as long as it is set to be: the kit's own item where that is as it was made. */
export const hairOf = (kit: CharacterKit, item: KitItem, length: number): KitItem => {
  const set = item.kind === 'hair' ? stepped(item.id, length) : 0;
  if (!set) return item;
  let known = made.get(kit);
  if (!known) made.set(kit, known = new Map());
  const key = `${item.id} ${set}`;
  let longer = known.get(key);
  if (!longer) {
    const cut = cutOf(item, set);
    longer = cut ? cutHair(headOf(kit), item, cut) : coilyItem(kit, item, set);
  }
  known.delete(key);
  known.set(key, longer);
  if (known.size > KEPT) known.delete(known.keys().next().value!);
  return longer;
};

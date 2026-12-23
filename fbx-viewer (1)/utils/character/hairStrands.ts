import type { KitItem } from './kit';
import { insideHairline, mix, smooth } from './scalp';
import { dot, minus, readAt, unit, type Vector } from './vectors';

/**
 * Where each point of a head of hair is along its own strand, and which strand that is: what roots, tips and streaks are
 * told apart by (hairDye.ts), and where hair is cut. Hair grown here knows it as it grows (hairLocks.ts, coilyHair.ts);
 * the kit's own is sheets, whose strands start at a parting, or at the hairline where they are drawn back and tied.
 *
 * Places are on the kit's plain body, in decimetres.
 */
export interface StrandPlaces {
  /** How far along its strand each point is: 0 at the root, 1 at the end. */
  along: Float32Array;
  /** Which strand it is of, as a chance from 0 to 1, or less than 0 for many strands at once. */
  strand: Float32Array;
  /** Where that strand grows, three numbers a point: the first how far to the left of where the hair is parted. */
  home: Float32Array;
}

export const roomForStrands = (count: number): StrandPlaces => ({ along: new Float32Array(count), strand: new Float32Array(count).fill(-1), home: new Float32Array(count * 3) });

/** A chance for one of many strands, from its number: no two next to each other are alike, and all of them together are spread evenly. */
export const strandChance = (number: number): number => (number * 0.6180339887) % 1;

/** How the kit's own styles are worn: combed away from a parting beside the middle of the head, or back from the hairline to where they are tied. All others are short, and end where they are seen. */
type Combed = { parting: number } | { tie: Vector };
const COMBED: Readonly<Record<string, Combed>> = {
  'hair-long-straight': { parting: 0 },
  'hair-straight-bob': { parting: 0.24 },
  'hair-bob-fringe': { parting: 0.42 },
  'hair-side-swept': { parting: 0.36 },
  'hair-ponytail': { tie: [0, 7.8, -0.55] },
  'hair-long-braid': { tie: [0, 6.75, -0.42] },
};

/** How far to the left of the middle a style is parted. */
export const partedAt = (id: string): number => {
  const combed = COMBED[id];
  return combed && 'parting' in combed ? combed.parting : 0;
};

const MIDDLE: Vector = [0, 7.5, 0.45];
/** A parting's places, from over the forehead to the crown. */
const PARTING = Array.from({ length: 9 }, (_, at): Vector => {
  const round = mix(0.62, 1.75, at / 8);
  return [0, Math.sin(round), Math.cos(round)];
});
/** Where hair that is tied starts, seen in how far it is from the hairline: the middle of the head is this far in. */
const HEAD_ACROSS = 1.1;

/** How far a place is from the roots of the hair there, along the hair. */
const fromRoots = (place: Vector, combed: Combed): number => {
  if ('tie' in combed) {
    const { tie } = combed;
    const out = minus(place, MIDDLE);
    // What hangs from the tie, and what lies on the head on its way there.
    const loose = Math.max(smooth(1.3, 1.5, Math.hypot(...out)), smooth(tie[1] - 0.15, tie[1] - 0.5, place[1])) * smooth(0.1, -0.1, place[2]);
    const away = Math.hypot(...minus(place, tie));
    const lying = Math.min(HEAD_ACROSS, Math.max(0, insideHairline('soft', place), HEAD_ACROSS - away));
    return mix(lying, HEAD_ACROSS + away, loose);
  }
  const [x, y, z] = place;
  const way = unit([x - combed.parting, Math.max(0, y - MIDDLE[1]), z - MIDDLE[2]]);
  let nearest = -1;
  for (const start of PARTING) nearest = Math.max(nearest, dot(way, start));
  return Math.acos(Math.min(1, nearest)) * 1.05 + Math.max(0, MIDDLE[1] - y);
};

/** How far along a sheet of short hair is: what is seen of it is neither its roots nor its ends, which stand out of it. */
const SHORT = 0.45;

const known = new WeakMap<KitItem, StrandPlaces>();
/** Where each vertex of a style's sheets is along its strands, `placed` telling where they are on the kit's plain body. */
export const sheetStrands = (item: KitItem, placed: () => Float32Array): StrandPlaces => {
  const before = known.get(item);
  if (before) return before;
  const positions = placed();
  const places = roomForStrands(item.vertexCount);
  known.set(item, places);
  places.home.set(positions);
  const combed = COMBED[item.id];
  for (let at = 0; at < places.home.length; at += 3) places.home[at] -= partedAt(item.id);
  if (!combed) {
    places.along.fill(SHORT);
    return places;
  }
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) places.along[vertex] = fromRoots(readAt(positions, vertex * 3), combed);
  // The longest of it is at its end; a few stray points go further.
  const longest = Float32Array.from(places.along).sort()[Math.floor(item.vertexCount * 0.985)] || 1;
  places.along.forEach((far, vertex) => { places.along[vertex] = Math.min(1, far / longest); });
  return places;
};

/** Whether a style's sheets are long enough to have roots and ends of their own; the locks of short hair have them each. */
export const isCombed = (id: string): boolean => id in COMBED;

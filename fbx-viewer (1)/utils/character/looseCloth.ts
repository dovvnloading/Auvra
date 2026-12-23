import type { FabricFeel } from '../../runtime/fabric';
import { Rehang, middleOf, smooth, some, spotAt, type Manner, type PlannedChain } from './rehang';
import type { Held } from './stageBones';

/**
 * What of clothes hangs free of the body: skirts and the lower part of dresses and coats, which are simulated as cloth
 * (runtime/fabric.ts), and the ends of scarves and ties, which are narrow and swing on bones as hair does.
 *
 * Lengths are decimetres.
 */

/** A garment's cloth that hangs about the legs, as the even net it was made as: from the row it hangs from down. */
export interface FreeNet {
  columns: number;
  rows: number;
  /** Its last column is beside its first. */
  round: boolean;
  /** The garment's vertex at each point of it, row by row. */
  points: Uint32Array;
  /** Where on it each of the garment's vertices is: how many columns along and rows down, below 0 for those that do not hang free. */
  at: Float32Array;
  feel: FabricFeel;
}

/** What of a garment hangs free. */
export interface LooseCloth {
  /** For each vertex, the end it is of, from 1 on, or 0 for what does not hang free; and how far down that it is, on the kit's own body. */
  ends: Uint8Array;
  down: Float32Array;
  /** How softly it falls, from 0 to 1. */
  bends: number;
  /** What hangs about the legs; nothing for ends down the chest. */
  net: FreeNet | null;
}

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

/** Ends of a scarf or a tie, the most bones of each, and about how long those are. */
const MOST_ENDS = 2;
const MOST_DOWN = 4;
const END_BONE = 1.1;
export const MOST_END_BONES = MOST_ENDS * MOST_DOWN;
/** Less than this hanging free does not swing. */
const LEAST = 0.4;
const TRUNK = ['Spine2', 'Spine1', 'Spine', 'Hips'] as const;

/** Heavy, stiff cloth springs back and hardly flies; light, soft cloth trails and is slow to come to rest. */
const mannerOf = (bends: number): Manner => ({ firm: mix(1.1, 0.35, bends), damp: mix(4.2, 2.2, bends), air: mix(0.5, 1.9, bends) });

/** Those of some vertices nearest to a depth. */
const about = (vertices: readonly number[], down: Float32Array, depth: number, within: number): number[] => {
  const near = vertices.filter((vertex) => Math.abs(down[vertex] - depth) < within);
  return near.length > 3 ? near : [...vertices].sort((a, b) => Math.abs(down[a] - depth) - Math.abs(down[b] - depth)).slice(0, 12);
};

/** A chain down through some vertices, its joints at some depths. */
const chainDown = (vertices: readonly number[], positions: Float32Array, down: Float32Array, depths: readonly number[]): PlannedChain['spots'] => depths.map((depth) => {
  const near = some(about(vertices, down, depth, 0.3));
  const [x, y, z] = middleOf(near, positions);
  return spotAt(near, positions, [x, y + near.reduce((sum, vertex) => sum + down[vertex], 0) / near.length - depth, z]);
});

/** The bones of a garment's ends that hang down the chest, its vertices at `positions` on the kit's own body. */
export const planEnds = ({ ends, down, bends, net }: LooseCloth, positions: Float32Array, before: Held, first: number): { chains: PlannedChain[]; held: Held } => {
  const chains: PlannedChain[] = [];
  if (net) return { chains, held: before };
  const hang = new Rehang(before);
  let next = first;
  for (let end = 1; end <= MOST_ENDS; end += 1) {
    const vertices = [...ends.keys()].filter((vertex) => ends[vertex] === end);
    const low = vertices.reduce((most, vertex) => Math.max(most, down[vertex]), 0);
    if (low < LEAST) continue;
    const bones = Math.min(MOST_DOWN, Math.max(1, Math.round(low / END_BONE)));
    chains.push({
      name: `Loose end ${end}`, on: 'Spine2', ...mannerOf(bends), off: null, meets: TRUNK,
      spots: chainDown(vertices, positions, down, Array.from({ length: bones + 1 }, (_, joint) => (low * joint) / bones)),
    });
    for (const vertex of vertices) {
      // Each bone holds what is about its middle, and above that of the first what held it before does.
      const along = (down[vertex] / low) * bones;
      const bone = Math.floor(along - 0.5);
      const onward = smooth(0, 1, along - 0.5 - bone);
      const shares = ([[bone, 1 - onward], [Math.min(bones - 1, bone + 1), onward]] as const).filter(([on]) => on >= 0).map(([on, share]) => [next + on, share] as const);
      hang.put(vertex, shares, bone < 0 ? 1 - onward : 0);
    }
    next += bones;
  }
  return { chains, held: hang.held };
};

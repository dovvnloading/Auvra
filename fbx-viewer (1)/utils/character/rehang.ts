import type { SwingLife } from '../../runtime/swing';
import type { Held } from './stageBones';
import { minus, type Vector } from './vectors';

/** What is planned of a character's loose parts before it has a shape: which vertices hang on which bones, and where those are by the vertices they go with. */

export const smooth = (from: number, to: number, value: number): number => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** How a chain swings (runtime/swing.ts). */
export interface Manner { firm: number; damp: number; air: number }

/** A place that goes with some vertices: their middle, and how far from it. */
export interface Spot { vertices: readonly number[]; off: Vector }

export interface PlannedChain extends Manner {
  name: string;
  /** The kit bone it hangs from. */
  on: string;
  /** Where each of its bones begins, and where the last one ends. */
  spots: Spot[];
  /** Which solids it may meet, and how far off them it stays: null for as far as it is made, however far. */
  meets: readonly string[];
  off: number | null;
  /** What it does by itself. */
  life?: SwingLife;
}

/** What of an add-on is loose: its chains, the number of the first one's first bone, and what each vertex hangs on. */
export interface SoftPlan { chains: readonly PlannedChain[]; first: number; held: Held }

export const middleOf = (vertices: readonly number[], positions: Float32Array): Vector => {
  const sum: Vector = [0, 0, 0];
  for (const vertex of vertices) for (let axis = 0; axis < 3; axis += 1) sum[axis] += positions[vertex * 3 + axis];
  return sum.map((value) => value / Math.max(1, vertices.length)) as Vector;
};
export const spotAt = (vertices: readonly number[], positions: Float32Array, wanted: Vector): Spot => ({ vertices, off: minus(wanted, middleOf(vertices, positions)) });

/** A few of many, evenly picked: enough to say where they are. */
export const some = (vertices: readonly number[], count = 48): number[] => (
  vertices.length <= count ? [...vertices] : Array.from({ length: count }, (_, at) => vertices[Math.floor((at / count) * vertices.length)])
);

/** Hangs vertices on bones in place of what held them, by shares; what is left of each stays as it was. */
export class Rehang {
  private readonly sums = new Map<number, number>();
  readonly held: Held;

  constructor(held: Held) {
    this.held = { bones: Uint8Array.from(held.bones), weights: Float32Array.from(held.weights) };
  }

  put(vertex: number, shares: readonly (readonly [bone: number, share: number])[], left: number): void {
    const { bones, weights } = this.held;
    const { sums } = this;
    sums.clear();
    if (left > 0) {
      for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
        if (weights[slot]) sums.set(bones[slot], (sums.get(bones[slot]) ?? 0) + weights[slot] * left);
      }
    }
    for (const [bone, share] of shares) if (share > 0) sums.set(bone, (sums.get(bone) ?? 0) + share);
    const strongest = [...sums].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const total = strongest.reduce((sum, [, share]) => sum + share, 0) || 1;
    for (let slot = 0; slot < 4; slot += 1) {
      bones[vertex * 4 + slot] = strongest[slot]?.[0] ?? 0;
      weights[vertex * 4 + slot] = (strongest[slot]?.[1] ?? 0) / total;
    }
  }
}

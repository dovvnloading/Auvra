import { isOneWay, type BodyDetails } from './body';
import type { CharacterKit, KitSlider, SparseShape } from './kit';

/**
 * SHAPING BY HAND
 *
 * Taking hold of a place on the body and pulling it. The body can only change as its detail sliders change it, so a pull
 * is turned into sliders: of those that move the place, the ones that are most about it (it is near where they move
 * things most, and they move little else) are set so that the place comes as near as it can to where it is pulled. Both
 * sides of the body move alike, as they do for the sliders.
 *
 * Lengths are the kit's decimetres.
 */

/** A place on the body: a weighted mix of body vertices, their weights summing to 1. */
export interface BodyPoint { vertices: readonly number[]; weights: readonly number[] }

export type Vector = readonly [number, number, number];

/**
 * Sliders a pull leaves alone: differences between the sides, whole parts moved off where they belong, ages and
 * ready-made head shapes, and folds and lines too fine to take hold of.
 */
const NOT_BY_HAND = new RegExp(`^(${[
  'asymm?-', '(head|neck|torso|hip|hand|foot)-trans-', '(nose|mouth)-trans-in-out',
  'head-(age|angle|oval|round|square|rectangular|diamond|triangular|invertedtriangular)', 'neck-double',
  'eye-(bag|epicanthus|eyefold|push)', 'mouth-(dimples|laugh|philtrum)', 'nose-septumangle',
  'chin-(cleft|triangle)', 'stomach-(navel|pregnant)', 'breast-point', 'leg-valgus',
].join('|')})`);

/** A slider a pull may move. */
interface Pull {
  slider: KitSlider;
  /** What it adds at 1 and, as far the other way, at -1. */
  more: readonly SparseShape[];
  less: readonly SparseShape[];
  /** How far it moves what it moves most. */
  size: number;
  /** How far from the middle of what it moves that reaches. */
  spread: number;
}

/** A slider at a place held: where the place goes at 1 and at -1, and how unwilling the slider is to move for it. */
interface Way { pull: Pull; more: Vector; less: Vector; cost: number }

/** A place taken hold of, and the sliders that will answer to it. */
export interface Hold {
  ways: readonly Way[];
  /** The slider that answers most. */
  lead: KitSlider;
}

/** At a place this share of a slider's own farthest, or less, the slider is not about that place. */
const LEAST_SHARE = 0.2;
const MOST_WAYS = 8;
/** How much sliders resist against how much the place is off where it is wanted. */
const RESISTANCE = 0.02;
/** How strongly a slider that moves more of the body than the place held gives way to one that moves less. */
const SPREAD_MATTERS = 1.5;
/** How much it matters that the place moves toward or away from the eye, against across the view. */
const DEPTH_MATTERS = 0.2;
const SWEEPS = 60;
/** Sliders are set in this many steps to 1, and to 0 when they come nearer it than this. */
const STEPS = 1000;
const LEAST_VALUE = 0.005;

const length = (v: Vector): number => Math.hypot(v[0], v[1], v[2]);
const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const plus = (a: Vector, b: Vector, times = 1): Vector => [a[0] + b[0] * times, a[1] + b[1] * times, a[2] + b[2] * times];
const NOWHERE: Vector = [0, 0, 0];

/** How far a shape moves a vertex. Its vertices are in order. */
const offsetAt = (shape: SparseShape, vertex: number): Vector => {
  const { vertices, offsets } = shape;
  let low = 0;
  let high = vertices.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (vertices[middle] === vertex) return [offsets[middle * 3], offsets[middle * 3 + 1], offsets[middle * 3 + 2]];
    if (vertices[middle] < vertex) low = middle + 1;
    else high = middle - 1;
  }
  return [0, 0, 0];
};

const pointOffset = (shapes: readonly SparseShape[], point: BodyPoint): Vector => {
  const out: [number, number, number] = [0, 0, 0];
  for (const shape of shapes) {
    point.vertices.forEach((vertex, at) => {
      const offset = offsetAt(shape, vertex);
      for (let axis = 0; axis < 3; axis += 1) out[axis] += offset[axis] * point.weights[at];
    });
  }
  return out;
};

/** Where a pose takes what a slider does to a place: `own` is how far it moves the place on the standing body, `moved` how far the middle of other vertices. */
export type Carry = (own: Vector, moved: (vertices: ArrayLike<number>) => Vector) => Vector;

/** Everything a pull can move on a kit's body. */
export class BodyPulls {
  private readonly pulls: readonly Pull[];
  private readonly vertexCount: number;

  constructor(kit: CharacterKit) {
    this.vertexCount = kit.bodyVertexCount;
    this.pulls = kit.sliders.filter((slider) => !NOT_BY_HAND.test(slider.id)).map((slider) => {
      const shapesOf = (end: 'more' | 'less') => (slider.left ? [slider.left[end], slider.right![end]] : [slider[end]])
        .filter((index): index is number => index !== undefined).map((index) => kit.shape(index));
      const more = shapesOf('more');
      const less = shapesOf('less');
      return { slider, more, less, ...this.measure(kit, more.length ? more : less, [...more, ...less]) };
    });
  }

  /** How far shapes move what they move most, and how far apart what they move is, both sides of the body taken as one. */
  private measure(kit: CharacterKit, shapes: readonly SparseShape[], all: readonly SparseShape[]): { size: number; spread: number } {
    const places = kit.basePositions;
    let size = 0;
    for (const { offsets } of all) for (let at = 0; at < offsets.length; at += 3) size = Math.max(size, Math.hypot(offsets[at], offsets[at + 1], offsets[at + 2]));
    let whole = 0;
    const sums = [0, 0, 0];
    let squares = 0;
    for (const { vertices, offsets } of shapes) {
      for (let at = 0; at < vertices.length; at += 1) {
        const weight = Math.hypot(offsets[at * 3], offsets[at * 3 + 1], offsets[at * 3 + 2]);
        const place = vertices[at] * 3;
        const spot = [Math.abs(places[place]), places[place + 1], places[place + 2]];
        whole += weight;
        spot.forEach((value, axis) => {
          sums[axis] += value * weight;
          squares += value * value * weight;
        });
      }
    }
    if (!whole) return { size, spread: Infinity };
    const middle = sums.reduce((sum, value) => sum + (value / whole) ** 2, 0);
    return { size, spread: Math.sqrt(Math.max(1e-4, squares / whole - middle)) };
  }

  /** Takes hold of a place, or null where nothing would answer. With `carry`, on a body held in a pose. */
  hold(point: BodyPoint, carry?: Carry): Hold | null {
    const near = this.pulls.flatMap((pull) => {
      if (!pull.size) return [];
      const more = pointOffset(pull.more, point);
      const less = pointOffset(pull.less, point);
      const share = Math.max(length(more), length(less)) / pull.size;
      return share >= LEAST_SHARE ? [{ pull, more, less, share }] : [];
    });
    if (!near.length) return null;
    const tightest = Math.min(...near.map(({ pull }) => pull.spread));
    const ways = near.map(({ pull, more, less, share }) => ({
      pull, more, less, cost: RESISTANCE * (pull.size / share) ** 2 * (pull.spread / tightest) ** SPREAD_MATTERS,
    }));
    const reluctance = ({ pull, cost }: Way) => cost / pull.size ** 2;
    ways.sort((a, b) => reluctance(a) - reluctance(b));
    const answering = ways.slice(0, MOST_WAYS);
    if (!carry) return { ways: answering, lead: ways[0].pull.slider };
    const posed = (own: Vector, shapes: readonly SparseShape[]) => carry(own, (vertices) => (
      pointOffset(shapes, { vertices: Array.from(vertices), weights: Array.from(vertices, () => 1 / vertices.length) })
    ));
    return {
      ways: answering.map((way) => ({ ...way, more: posed(way.more, way.pull.more), less: posed(way.less, way.pull.less) })),
      lead: ways[0].pull.slider,
    };
  }

  /** How much of each body vertex would move with a hold, 0 to 1. */
  reach(hold: Hold, out: Float32Array = new Float32Array(this.vertexCount)): Float32Array {
    out.fill(0);
    let whole = 0;
    for (const { pull, cost } of hold.ways) {
      const say = pull.size ** 2 / cost;
      whole += say;
      for (const { vertices, offsets } of pull.more.length ? pull.more : pull.less) {
        for (let at = 0; at < vertices.length; at += 1) {
          if (vertices[at] < out.length) out[vertices[at]] += say * Math.hypot(offsets[at * 3], offsets[at * 3 + 1], offsets[at * 3 + 2]) / pull.size;
        }
      }
    }
    let most = 0;
    for (let vertex = 0; vertex < out.length; vertex += 1) most = Math.max(most, out[vertex]);
    if (whole && most) for (let vertex = 0; vertex < out.length; vertex += 1) out[vertex] /= most;
    return out;
  }
}

/** Which way the view looks, as unit vectors: to its right, up it, and into it. */
export interface ViewAxes { right: Vector; up: Vector; into: Vector }

/**
 * The details that bring a place held as near as they can to `by` from where it was with `start`, as the view sees it.
 * Worked out from the start each time, so a pull taken back leaves nothing behind.
 */
export const pullTo = (hold: Hold, start: BodyDetails, by: Vector, { right, up, into }: ViewAxes): BodyDetails => {
  const seen = (v: Vector): Vector => [dot(v, right), dot(v, up), dot(v, into) * DEPTH_MATTERS];
  const ways = hold.ways.map(({ pull: { slider }, more, less, cost }) => ({
    slider, more: seen(more), less: seen(less), cost, from: start[slider.id] ?? 0, low: isOneWay(slider) ? 0 : -1,
  }));
  type SeenWay = typeof ways[number];
  const moves = (way: SeenWay, value: number): Vector => plus(NOWHERE, value < 0 ? way.less : way.more, Math.abs(value));
  const values = ways.map(({ from }) => from);
  // What is still wanted: the pull, less how far the sliders have come from the start.
  let left = seen(by);
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    let most = 0;
    ways.forEach((way, at) => {
      const wanted = plus(left, moves(way, values[at]));
      // Best on each side of 0, as the two have shapes of their own; then the better of them.
      const bestOf = (offset: Vector, sign: 1 | -1, low: number, high: number) => {
        const value = Math.min(high, Math.max(low, (sign * dot(offset, wanted) + way.cost * way.from) / (dot(offset, offset) + way.cost)));
        const off = plus(wanted, moves(way, value), -1);
        return { value, off, miss: dot(off, off) + way.cost * (value - way.from) ** 2 };
      };
      const more = bestOf(way.more, 1, 0, 1);
      const less = bestOf(way.less, -1, way.low, 0);
      const best = less.miss < more.miss ? less : more;
      most = Math.max(most, Math.abs(best.value - values[at]));
      values[at] = best.value;
      left = best.off;
    });
    if (most < 0.1 / STEPS) break;
  }
  const details: Record<string, number> = { ...start };
  ways.forEach(({ slider }, at) => {
    const value = Math.round(values[at] * STEPS) / STEPS;
    if (Math.abs(value) < LEAST_VALUE) delete details[slider.id];
    else details[slider.id] = value;
  });
  return details;
};

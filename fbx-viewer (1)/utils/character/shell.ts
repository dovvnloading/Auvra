import type { Flat2 } from './stones';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/** Something solid drawn out along lines: frames of glasses, their arms and pads. */

/** Gives a place in a picture for a place on the thing and its number within its ring. */
export type PictureOf = (place: Vector, step: number, steps: number) => readonly [number, number];

/** A line's cross-section, as so far along its two ways: a rectangle with its corners rounded off, counterclockwise. */
export const rounded = (across: number, high: number, corner = Math.min(across, high) * 0.45): Flat2[] => (
  [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const
).flatMap(([x, y], quarter) => [0, 0.5, 1].map((step): Flat2 => {
  const turn = (quarter + step) * (Math.PI / 2);
  return [x * (across - corner) + Math.cos(turn) * corner, y * (high - corner) + Math.sin(turn) * corner];
}));

/** A line through some places, smooth, with so many steps between each two; closed, it comes back to the first. */
export const smoothLine = (places: readonly Vector[], steps: number, closed = false): Vector[] => {
  const count = places.length;
  const at = (index: number) => places[closed ? (index + count) % count : Math.min(count - 1, Math.max(0, index))];
  const out: Vector[] = [];
  for (let from = 0; from < (closed ? count : count - 1); from += 1) {
    const [a, b, c, d] = [at(from - 1), at(from), at(from + 1), at(from + 2)];
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      out.push([0, 1, 2].map((axis) => 0.5 * (
        2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t * t * t
      )) as Vector);
    }
  }
  if (!closed) out.push([...places[count - 1]]);
  return out;
};

export class Shell {
  readonly places: number[] = [];
  readonly uvs: number[] = [];
  readonly triangles: number[] = [];

  get count(): number {
    return this.places.length / 3;
  }

  private points(places: readonly Vector[], picture: PictureOf): number {
    const first = this.count;
    places.forEach((place, step) => {
      this.places.push(...place);
      this.uvs.push(...picture(place, step, places.length));
    });
    return first;
  }

  /** Joins rings of as many places each into a skin over them, its outside out, closed at its ends or coming back to its first. */
  tube(rings: readonly (readonly Vector[])[], picture: PictureOf, closed = false): void {
    const from = this.triangles.length;
    const sides = rings[0].length;
    const firsts = rings.map((ring) => this.points(ring, picture));
    for (let at = 0; at < rings.length - (closed ? 0 : 1); at += 1) {
      const [here, there] = [firsts[at], firsts[(at + 1) % rings.length]];
      for (let side = 0; side < sides; side += 1) {
        const next = (side + 1) % sides;
        this.triangles.push(here + side, here + next, there + next, here + side, there + next, there + side);
      }
    }
    if (!closed) {
      for (const [ring, last] of [[rings[0], false], [rings[rings.length - 1], true]] as const) {
        const first = this.points(ring, picture);
        const middle = this.points([ring.reduce<Vector>((sum, place) => plus(sum, place, 1 / sides), [0, 0, 0])], picture);
        for (let side = 0; side < sides; side += 1) {
          const next = (side + 1) % sides;
          this.triangles.push(...(last ? [first + side, first + next, middle] : [first + next, first + side, middle]));
        }
      }
    }
    this.outwards(from);
  }

  /** Something round: as far from its middle each way as told. */
  pebble(middle: Vector, ways: readonly [Vector, Vector, Vector], picture: PictureOf, sides = 12, steps = 8): void {
    this.tube(Array.from({ length: steps - 1 }, (_, step) => {
      const angle = ((step + 1) / steps - 0.5) * Math.PI;
      return Array.from({ length: sides }, (_side, side) => {
        const turn = (side / sides) * Math.PI * 2;
        return plus(plus(plus(middle, ways[0], Math.cos(turn) * Math.cos(angle)), ways[1], Math.sin(turn) * Math.cos(angle)), ways[2], Math.sin(angle));
      });
    }), picture);
  }

  /** A line of a cross-section that may change along it. `side` is about where its first way points. */
  bar(places: readonly Vector[], side: Vector, section: (at: number) => readonly Flat2[], picture: PictureOf, closed = false): void {
    const count = places.length;
    this.tube(places.map((place, at) => {
      const way = unit(minus(places[closed ? (at + 1) % count : Math.min(count - 1, at + 1)], places[closed ? (at + count - 1) % count : Math.max(0, at - 1)]));
      const across = unit(plus(side, way, -dot(side, way)));
      const high = cross(way, across);
      return section(at / (count - 1)).map(([x, y]) => plus(plus(place, across, x), high, y));
    }), picture, closed);
  }

  /** Turns the faces from a triangle on the right way round, if what they close in is inside out. */
  private outwards(from: number): void {
    const { triangles, places } = this;
    let room = 0;
    for (let at = from; at < triangles.length; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => readAt(places, triangles[at + corner] * 3));
      room += dot(a, cross(b, c));
    }
    if (room < 0) for (let at = from; at < triangles.length; at += 3) [triangles[at + 1], triangles[at + 2]] = [triangles[at + 2], triangles[at + 1]];
  }

  /** Adds all there is once more on the other side of the body. */
  mirror(): void {
    const { count } = this;
    const { length } = this.triangles;
    for (let vertex = 0; vertex < count; vertex += 1) {
      this.places.push(-this.places[vertex * 3], this.places[vertex * 3 + 1], this.places[vertex * 3 + 2]);
      this.uvs.push(this.uvs[vertex * 2], this.uvs[vertex * 2 + 1]);
    }
    for (let at = 0; at < length; at += 3) this.triangles.push(this.triangles[at] + count, this.triangles[at + 2] + count, this.triangles[at + 1] + count);
  }
}

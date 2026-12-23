import type { CharacterKit, KitItem, KitItemKind } from './kit';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/** Something that grew: a skin over rings drawn along a line, with a picture laid round it. Horns, claws, tusks and tails are made so. */

/** Where a ring's place is in the picture: how far round it is, 0 to 1, and which ring it is of. */
export type WrapOf = (round: number, ring: number) => readonly [number, number];

export class Swept {
  readonly places: number[] = [];
  readonly corners: number[] = [];
  readonly uvs: number[] = [];
  readonly triangles: number[] = [];

  get count(): number {
    return this.places.length / 3;
  }

  /** Joins rings of as many places each into a skin with its outside out. It ends in a point at `tip`, and begins in one at `start`, or open. */
  tube(rings: readonly (readonly Vector[])[], wrap: WrapOf, tip: Vector | null, start: Vector | null = null): void {
    const from = this.triangles.length;
    const sides = rings[0].length;
    // Each ring's first place has two corners, one at either edge of the picture.
    const firsts = rings.map((ring, at) => {
      const vertex = this.count;
      const corner = this.corners.length;
      for (const place of ring) this.places.push(...place);
      for (let side = 0; side <= sides; side += 1) {
        this.corners.push(vertex + (side % sides));
        this.uvs.push(...wrap(side / sides, at));
      }
      return corner;
    });
    for (let ring = 0; ring + 1 < rings.length; ring += 1) {
      const [here, there] = [firsts[ring], firsts[ring + 1]];
      for (let side = 0; side < sides; side += 1) this.triangles.push(here + side, here + side + 1, there + side + 1, here + side, there + side + 1, there + side);
    }
    for (const [point, ring, last] of [[start, 0, false], [tip, rings.length - 1, true]] as const) {
      if (!point) continue;
      const vertex = this.count;
      this.places.push(...point);
      for (let side = 0; side < sides; side += 1) {
        const corner = this.corners.length;
        this.corners.push(vertex);
        this.uvs.push(...wrap((side + 0.5) / sides, last ? rings.length : -1));
        this.triangles.push(...(last ? [firsts[ring] + side, firsts[ring] + side + 1, corner] : [firsts[ring] + side + 1, firsts[ring] + side, corner]));
      }
    }
    this.outwards(from);
  }

  /** Turns the faces from a triangle on the right way round, if what they close in is inside out. */
  private outwards(from: number): void {
    const { triangles, places, corners } = this;
    const middle = readAt(places, corners[triangles[from]] * 3);
    let room = 0;
    for (let at = from; at < triangles.length; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => minus(readAt(places, corners[triangles[at + corner]] * 3), middle));
      room += dot(a, cross(b, c));
    }
    if (room < 0) for (let at = from; at < triangles.length; at += 3) [triangles[at + 1], triangles[at + 2]] = [triangles[at + 2], triangles[at + 1]];
  }

  /** Adds all there is once more on the other side of the body. */
  mirror(): void {
    const { count } = this;
    const [corners, triangles] = [this.corners.length, this.triangles.length];
    for (let vertex = 0; vertex < count; vertex += 1) this.places.push(-this.places[vertex * 3], this.places[vertex * 3 + 1], this.places[vertex * 3 + 2]);
    for (let corner = 0; corner < corners; corner += 1) {
      this.corners.push(this.corners[corner] + count);
      this.uvs.push(this.uvs[corner * 2], this.uvs[corner * 2 + 1]);
    }
    for (let at = 0; at < triangles; at += 3) this.triangles.push(this.triangles[at] + corners, this.triangles[at + 2] + corners, this.triangles[at + 1] + corners);
  }
}

/** A line through space with the way across it at each place, carried along so that it does not spin. */
export interface Course { at: Vector; way: Vector; front: Vector; side: Vector }

/** Turns one way about another by an angle. */
export const turned = (way: Vector, about: Vector, by: number): Vector => {
  const [c, s] = [Math.cos(by), Math.sin(by)];
  return plus(plus([way[0] * c, way[1] * c, way[2] * c], cross(about, way), s), about, dot(about, way) * (1 - c));
};

/** The way a line runs that starts somewhere and bends as it goes: `bend` tells for each share of its length about which way it turns, and by how much over a whole length. */
export const courseOf = (from: Vector, way: Vector, front: Vector, long: number, steps: number, bend: (share: number, way: Vector) => Vector): Course[] => {
  let [at, now] = [from, unit(way)];
  let ahead = unit(plus(front, now, -dot(front, now)));
  const out: Course[] = [];
  for (let step = 0; step <= steps; step += 1) {
    out.push({ at, way: now, front: ahead, side: cross(now, ahead) });
    const turn = bend((step + 0.5) / steps, now);
    const angle = Math.hypot(...turn) / steps;
    const next = angle > 1e-9 ? unit(turned(now, unit(turn), angle)) : now;
    at = plus(at, unit(plus(now, next)), long / steps);
    if (angle > 1e-9) ahead = turned(ahead, unit(turn), angle);
    now = next;
    ahead = unit(plus(ahead, now, -dot(ahead, now)));
  }
  return out;
};

/** What was made as an add-on that goes with the skin: each of its vertices with the kit vertex `on` gives for it. */
export const grownItem = (id: string, kind: KitItemKind, label: string, { places, corners, uvs, triangles, count }: Pick<Swept, 'places' | 'corners' | 'uvs' | 'triangles' | 'count'>, on: (vertex: number) => number, positions: Float32Array): KitItem => {
  const [anchorVertices, anchorWeights, anchorOffsets] = [new Uint16Array(count * 3), new Float32Array(count * 3), new Float32Array(count * 3)];
  for (let vertex = 0; vertex < count; vertex += 1) {
    const anchor = on(vertex);
    anchorVertices.fill(anchor, vertex * 3, vertex * 3 + 3);
    anchorWeights[vertex * 3] = 1;
    for (let axis = 0; axis < 3; axis += 1) anchorOffsets[vertex * 3 + axis] = places[vertex * 3 + axis] - positions[anchor * 3 + axis];
  }
  return {
    id, kind, label, depth: 0, vertexCount: count, anchorVertices, anchorWeights, anchorOffsets, scales: [null, null, null],
    surface: { corners: Uint16Array.from(corners), uvs: Float32Array.from(uvs), triangles: Uint16Array.from(triangles) },
    hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null, material: { mode: 'opaque' },
  };
};

const heads = new WeakMap<CharacterKit, { vertices: readonly number[]; spread: Vector; crown: number }>();
const measured = (vertices: readonly number[], positions: Float32Array): { middle: Vector; spread: Vector } => {
  const [middle, spread]: [Vector, Vector] = [[0, 0, 0], [0, 0, 0]];
  for (const vertex of vertices) for (let axis = 0; axis < 3; axis += 1) middle[axis] += positions[vertex * 3 + axis] / vertices.length;
  for (const vertex of vertices) for (let axis = 0; axis < 3; axis += 1) spread[axis] += Math.abs(positions[vertex * 3 + axis] - middle[axis]) / vertices.length;
  return { middle, spread };
};

export const nearestVertex = (kit: CharacterKit, place: Vector): number => {
  const { basePositions } = kit;
  let [best, least] = [0, Infinity];
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    const away = (basePositions[vertex * 3] - place[0]) ** 2 + (basePositions[vertex * 3 + 1] - place[1]) ** 2 + (basePositions[vertex * 3 + 2] - place[2]) ** 2;
    if (away < least) [best, least] = [vertex, away];
  }
  return best;
};

/** The skull of a body whose kit vertices are at `positions`: where its middle is, how large it is against the kit's own, and where a place on that is on it. */
export const skullOf = (kit: CharacterKit, positions: Float32Array) => {
  let known = heads.get(kit);
  if (!known) {
    const vertices: number[] = [];
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) if (kit.basePositions[vertex * 3 + 1] > 7.6) vertices.push(vertex);
    known = { vertices, spread: measured(vertices, kit.basePositions).spread, crown: nearestVertex(kit, [0, 8.6, 0.2]) };
    heads.set(kit, known);
  }
  const { vertices, spread, crown } = known;
  const now = measured(vertices, positions);
  const scale = now.spread.map((value, axis) => value / spread[axis]) as Vector;
  return {
    /** A vertex at the top of it, which moves with nothing but the head. */
    crown,
    middle: now.middle,
    size: (scale[0] + scale[1] + scale[2]) / 3,
    /** A place near the skin of the kit's own head, by the vertex nearest to it. */
    place: (at: Vector, vertex: number): Vector => [0, 1, 2].map((axis) => positions[vertex * 3 + axis] + (at[axis] - kit.basePositions[vertex * 3 + axis]) * scale[axis]) as Vector,
  };
};

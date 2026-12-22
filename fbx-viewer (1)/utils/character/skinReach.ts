import type { CharacterKit } from './kit';
import { facesOf } from './piercedSkin';
import { SKIN_PARTS, SKIN_WINDOWS, isFaceTriangle, type SkinPart } from './skinParts';
import { vertexNormals } from './surface';
import { cross, dot, minus, nearestInTriangle, plus, readAt, unit, type Vector } from './vectors';

/**
 * WHICH SKIN SOMETHING PUT ON THE BODY LIES ON
 *
 * Marks are places on the body as the kit has it (skinMarks.ts). What of the skin one covers is found by going outward
 * over the skin from where it was put, so that it never comes out on the other side of an ear, on the next finger, or on
 * an arm that hangs beside the chest it was put on.
 */

/** The triangles of the body something covers, by number, those with pictures of the face apart from the rest. */
export type Covered = Readonly<Record<SkinPart, Uint32Array>>;

/** A limb cut across: what goes round it is laid along the cut. */
export interface Round {
  middle: Vector;
  /** Along the limb, towards its beginning (up an arm, up the body), and the two ways square to that, the first toward where it was put. */
  axis: Vector;
  ahead: Vector;
  aside: Vector;
  /** How far it is round it. */
  length: number;
  /** For each of a number of even turns from `ahead` toward `aside`, the share of the way round there. */
  shares: Float32Array;
}

/** Where on the skin something is put: the way the skin faces there, evened out, and which way is up along it. */
export interface Spot { at: Vector; out: Vector; up: Vector; right: Vector }

/** Turns of a limb are looked up at this many steps. */
export const ROUND_STEPS = 64;

const CELL = 0.3;
const cellOf = (x: number, y: number, z: number): number => ((Math.floor(x / CELL) + 64) * 128 + (Math.floor(y / CELL) + 64)) * 128 + Math.floor(z / CELL) + 64;

/** How often the skin's facing is evened out with that round it, so that a design is not bent by every muscle under it. */
const EVENINGS = 14;

export class SkinReach {
  readonly kit: CharacterKit;
  /** Which way the skin faces at each kit vertex, evened out. */
  readonly facing: Float32Array;
  /** Which way is up there: up the body, and up an arm or a leg toward the body. */
  private readonly upward: Float32Array;
  /** The kit vertices of each triangle. */
  readonly faces: readonly Vector[];
  /** For each triangle, whether its pictures are the face's. */
  readonly partOf: Uint8Array;
  /** For each edge of each triangle, the triangle over it, or -1. */
  private readonly beside: Int32Array;
  private readonly cells = new Map<number, number[]>();
  private readonly seen: Uint32Array;
  private look = 0;

  constructor(kit: CharacterKit) {
    this.kit = kit;
    this.faces = facesOf(kit);
    const { faces } = this;
    const base = kit.basePositions;
    this.seen = new Uint32Array(faces.length);
    this.partOf = Uint8Array.from(faces, (_, at) => SKIN_PARTS.indexOf(isFaceTriangle(kit.body.uvs, kit.body.triangles[at * 3], kit.body.triangles[at * 3 + 1], kit.body.triangles[at * 3 + 2]) ? 'face' : 'body'));

    this.beside = new Int32Array(faces.length * 3).fill(-1);
    const edges = new Map<number, number>();
    faces.forEach((face, at) => {
      for (let edge = 0; edge < 3; edge += 1) {
        const [a, b] = [face[edge], face[(edge + 1) % 3]];
        const key = Math.min(a, b) * 65536 + Math.max(a, b);
        const other = edges.get(key);
        if (other === undefined) edges.set(key, at * 3 + edge);
        else {
          this.beside[at * 3 + edge] = Math.floor(other / 3);
          this.beside[other] = at;
        }
      }
      const places = face.map((vertex) => readAt(base, vertex * 3));
      const [low, high] = [Math.min, Math.max].map((most) => [0, 1, 2].map((axis) => Math.floor(most(...places.map((place) => place[axis])) / CELL)));
      for (let x = low[0]; x <= high[0]; x += 1) {
        for (let y = low[1]; y <= high[1]; y += 1) {
          for (let z = low[2]; z <= high[2]; z += 1) {
            const cell = cellOf(x * CELL + CELL / 2, y * CELL + CELL / 2, z * CELL + CELL / 2);
            const held = this.cells.get(cell);
            if (held) held.push(at);
            else this.cells.set(cell, [at]);
          }
        }
      }
    });

    this.facing = this.evened(vertexNormals(kit.body, base, kit.bodyVertexCount));
    const ways = kit.bones.map((_, bone) => this.wayUp(bone));
    const upward = new Float32Array(kit.bodyVertexCount * 3);
    for (let slot = 0; slot < kit.bodyVertexCount * 4; slot += 1) {
      for (let axis = 0; axis < 3; axis += 1) upward[Math.floor(slot / 4) * 3 + axis] += ways[kit.weightBones[slot]][axis] * kit.weightValues[slot];
    }
    this.upward = this.evened(upward);
  }

  /** A way for each vertex, evened out with those round it. */
  private evened(ways: Float32Array): Float32Array {
    let now = ways;
    for (let turn = 0; turn < EVENINGS; turn += 1) {
      const next = Float32Array.from(now);
      for (const [a, b, c] of this.faces) {
        for (let axis = 0; axis < 3; axis += 1) {
          const sum = now[a * 3 + axis] + now[b * 3 + axis] + now[c * 3 + axis];
          for (const vertex of [a, b, c]) next[vertex * 3 + axis] += sum * 0.5;
        }
      }
      for (let at = 0; at < next.length; at += 3) {
        const length = Math.hypot(next[at], next[at + 1], next[at + 2]) || 1;
        for (let axis = 0; axis < 3; axis += 1) next[at + axis] /= length;
      }
      now = next;
    }
    return now;
  }

  /** Which way is up along a bone: toward the body along an arm or a leg, and toward the head along the body. */
  private wayUp(bone: number): Vector {
    const { bones, basePositions } = this.kit;
    const middleOf = (vertices: Uint16Array): Vector => {
      const sum: Vector = [0, 0, 0];
      for (const vertex of vertices) for (let axis = 0; axis < 3; axis += 1) sum[axis] += basePositions[vertex * 3 + axis] / vertices.length;
      return sum;
    };
    const { name, head, tail } = bones[bone];
    if (/Hips|Spine|Shoulder|Neck|Head/.test(name)) return [0, 1, 0];
    return unit(minus(middleOf(head), middleOf(tail)));
  }

  private cornersOf(triangle: number): [Vector, Vector, Vector] {
    const base = this.kit.basePositions;
    const [a, b, c] = this.faces[triangle];
    return [readAt(base, a * 3), readAt(base, b * 3), readAt(base, c * 3)];
  }

  /** The triangle a place is on, or the nearest to it, and the nearest place on that. */
  nearest(place: Vector): { triangle: number; at: Vector } {
    let best = { triangle: -1, at: place };
    let least = Infinity;
    const cell = place.map((value) => Math.floor(value / CELL));
    for (let ring = 0; ring < 40; ring += 1) {
      // What is nearer than the cells not looked in yet can only be what was found.
      if (least <= Math.max(0, ring - 1) * CELL) break;
      for (let x = -ring; x <= ring; x += 1) {
        for (let y = -ring; y <= ring; y += 1) {
          for (let z = -ring; z <= ring; z += 1) {
            if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== ring) continue;
            for (const triangle of this.cells.get(cellOf((cell[0] + x + 0.5) * CELL, (cell[1] + y + 0.5) * CELL, (cell[2] + z + 0.5) * CELL)) ?? []) {
              const at = nearestInTriangle(place, ...this.cornersOf(triangle));
              const off = Math.hypot(...minus(at, place));
              if (off < least) {
                least = off;
                best = { triangle, at };
              }
            }
          }
        }
      }
    }
    return best;
  }

  /** Goes outward over the skin from some triangles as far as `goes` lets it. */
  private spread(from: Iterable<number>, goes: (triangle: number) => boolean, into: Set<number>): void {
    this.look += 1;
    const waiting: number[] = [];
    for (const triangle of from) {
      if (triangle < 0 || this.seen[triangle] === this.look) continue;
      this.seen[triangle] = this.look;
      waiting.push(triangle);
      into.add(triangle);
    }
    while (waiting.length) {
      const triangle = waiting.pop()!;
      for (let edge = 0; edge < 3; edge += 1) {
        const next = this.beside[triangle * 3 + edge];
        if (next < 0 || this.seen[next] === this.look) continue;
        this.seen[next] = this.look;
        if (!goes(next)) continue;
        into.add(next);
        waiting.push(next);
      }
    }
  }

  /** Adds the triangles within `reach` (decimetres) of a place, over the skin, to some others. */
  addAround(place: Vector, reach: number, into: Set<number>): void {
    const { triangle } = this.nearest(place);
    this.spread([triangle], (next) => Math.hypot(...minus(nearestInTriangle(place, ...this.cornersOf(next)), place)) <= reach, into);
  }

  /** The triangles no farther than `reach` from a place going along the skin. */
  within(place: Vector, reach: number): Set<number> {
    const { triangle } = this.nearest(place);
    const base = this.kit.basePositions;
    const far = new Map<number, number>();
    const at = (vertex: number) => readAt(base, vertex * 3);
    for (const vertex of this.faces[triangle]) far.set(vertex, Math.hypot(...minus(at(vertex), place)));
    // How far each vertex is over the skin: gone over again wherever a shorter way is found.
    const found = new Set<number>([triangle]);
    let edge = [triangle];
    while (edge.length) {
      const next = new Set<number>();
      for (const from of edge) {
        const face = this.faces[from];
        for (let side = 0; side < 3; side += 1) {
          const over = this.beside[from * 3 + side];
          if (over < 0) continue;
          const apex = this.faces[over].find((vertex) => vertex !== face[side] && vertex !== face[(side + 1) % 3]);
          if (apex === undefined) continue;
          const way = Math.min(...[face[side], face[(side + 1) % 3]].map((vertex) => far.get(vertex)! + Math.hypot(...minus(at(vertex), at(apex)))));
          const known = far.get(apex) ?? Infinity;
          if (way < known - 1e-6) far.set(apex, way);
          else if (found.has(over)) continue;
          if (Math.min(...this.faces[over].map((vertex) => far.get(vertex)!)) > reach) continue;
          found.add(over);
          next.add(over);
        }
      }
      edge = [...next];
    }
    return found;
  }

  /** The place on the skin something was put at, and how it stands there. */
  spot(place: Vector): Spot {
    const { triangle, at } = this.nearest(place);
    const [a, b, c] = this.cornersOf(triangle);
    const across = cross(minus(b, a), minus(c, a));
    const whole = dot(across, across) || 1;
    const second = dot(cross(minus(at, a), minus(c, a)), across) / whole;
    const third = dot(cross(minus(b, a), minus(at, a)), across) / whole;
    const shares = [1 - second - third, second, third];
    const mixed = (ways: Float32Array) => unit([0, 1, 2].map((axis) => this.faces[triangle].reduce((sum, vertex, corner) => sum + ways[vertex * 3 + axis] * shares[corner], 0)) as Vector);
    const [out, upward] = [mixed(this.facing), mixed(this.upward)];
    // Where the skin itself faces that way, on top of a shoulder or under a foot, up is toward the back.
    const lies = dot(out, upward);
    const toward = plus(upward, [0, 0, -1], Math.sign(lies) * Math.abs(lies) ** 3);
    const up = unit(plus(toward, out, -dot(toward, out)));
    return { at, out, up, right: cross(up, out) };
  }

  /** The limb a place is on, cut across there, `turn` degrees off square; null where it cannot be gone round. */
  round(place: Vector, turn: number): Round | null {
    const { kit } = this;
    const { triangle } = this.nearest(place);
    const base = kit.basePositions;
    const pulls = new Map<number, number>();
    for (const vertex of this.faces[triangle]) {
      for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) pulls.set(kit.weightBones[slot], (pulls.get(kit.weightBones[slot]) ?? 0) + kit.weightValues[slot]);
    }
    const [bone] = [...pulls].sort((a, b) => b[1] - a[1])[0];
    const { out } = this.spot(place);
    let axis = this.wayUp(bone);
    if (turn) {
      // Tilted about the way the skin faces.
      const angle = (turn * Math.PI) / 180;
      const pole = unit(plus(out, axis, -dot(out, axis)));
      axis = unit(plus([axis[0] * Math.cos(angle), axis[1] * Math.cos(angle), axis[2] * Math.cos(angle)], cross(pole, axis), Math.sin(angle)));
    }
    const height = (at: Vector) => dot(minus(at, place), axis);
    // Round the skin from triangle to triangle over the edges the cut goes through.
    const loop: Vector[] = [];
    let now = triangle;
    let came = -1;
    for (let step = 0; step < 4000; step += 1) {
      const corners = this.cornersOf(now);
      const heights = corners.map(height);
      let over = -1;
      let through: Vector | null = null;
      for (let edge = 0; edge < 3; edge += 1) {
        const [from, to] = [edge, (edge + 1) % 3];
        if ((heights[from] < 0) === (heights[to] < 0) || this.beside[now * 3 + edge] === came) continue;
        // The first way out is taken always the same way round.
        if (step === 0 && heights[from] >= 0) continue;
        over = this.beside[now * 3 + edge];
        through = plus(corners[from], minus(corners[to], corners[from]), heights[from] / (heights[from] - heights[to]));
      }
      if (!through || over < 0) return null;
      loop.push(through);
      came = now;
      now = over;
      if (now === triangle) break;
      if (step === 3999) return null;
    }
    if (loop.length < 6) return null;
    const lengths = loop.map((at, index) => Math.hypot(...minus(loop[(index + 1) % loop.length], at)));
    const length = lengths.reduce((sum, value) => sum + value, 0);
    const middle: Vector = [0, 0, 0];
    loop.forEach((at, index) => {
      const share = (lengths[index] + lengths[(index + loop.length - 1) % loop.length]) / 2 / length;
      for (let way = 0; way < 3; way += 1) middle[way] += at[way] * share;
    });
    const off = minus(place, middle);
    const ahead = unit(plus(off, axis, -dot(off, axis)));
    const aside = cross(axis, ahead);
    // The share of the way round at each turn about the middle.
    const turns: { angle: number; gone: number }[] = [];
    let gone = 0;
    loop.forEach((at, index) => {
      const rel = minus(at, middle);
      turns.push({ angle: Math.atan2(dot(rel, aside), dot(rel, ahead)), gone });
      gone += lengths[index];
    });
    const onward = turns.reduce((sum, { angle }, index) => {
      const step = turns[(index + 1) % turns.length].angle - angle;
      return sum + (step > Math.PI ? step - 2 * Math.PI : step < -Math.PI ? step + 2 * Math.PI : step);
    }, 0) > 0;
    const sorted = turns.map(({ angle, gone: before }) => ({ angle: angle < 0 ? angle + 2 * Math.PI : angle, gone: onward ? before : length - before })).sort((a, b) => a.angle - b.angle);
    const start = this.goneAt(sorted, 0, length);
    const shares = Float32Array.from({ length: ROUND_STEPS + 1 }, (_, step) => {
      const share = (this.goneAt(sorted, (step / ROUND_STEPS) * 2 * Math.PI, length) - start) / length;
      return share < 0 ? share + 1 : share;
    });
    shares[0] = 0;
    shares[ROUND_STEPS] = 1;
    // A hollow in the limb can turn the cut back on itself: it only ever goes on.
    for (let step = 1; step < ROUND_STEPS; step += 1) shares[step] = Math.max(shares[step], shares[step - 1]);
    return { middle, axis, ahead, aside, length, shares };
  }

  private goneAt(turns: readonly { angle: number; gone: number }[], angle: number, whole: number): number {
    const after = turns.findIndex((one) => one.angle >= angle);
    const next = turns[after < 0 ? 0 : after];
    const before = turns[(after <= 0 ? turns.length : after) - 1];
    let span = next.angle - before.angle;
    if (span <= 0) span += 2 * Math.PI;
    let into = angle - before.angle;
    if (into < 0) into += 2 * Math.PI;
    let step = next.gone - before.gone;
    if (step < -whole / 2) step += whole;
    else if (step > whole / 2) step -= whole;
    return before.gone + step * (span ? Math.min(1, into / span) : 0);
  }

  /** The triangles of what goes round a limb there, `high` decimetres from one edge to the other. */
  aroundLimb({ middle, axis }: Round, place: Vector, high: number): Set<number> {
    const found = new Set<number>();
    const { triangle } = this.nearest(place);
    this.spread([triangle], (next) => {
      const heights = this.cornersOf(next).map((at) => dot(minus(at, middle), axis));
      return Math.min(...heights) <= high / 2 && Math.max(...heights) >= -high / 2;
    }, found);
    return found;
  }

  /** Some triangles by the part whose pictures they are in, as the body's corners to draw them by. */
  covered(triangles: Iterable<number>): Covered {
    const parts: Record<SkinPart, number[]> = { face: [], body: [] };
    for (const triangle of triangles) parts[SKIN_PARTS[this.partOf[triangle]]].push(triangle);
    return { face: Uint32Array.from(parts.face), body: Uint32Array.from(parts.body) };
  }

  /** The square tiles of a part's pictures that some of its triangles are in: `across` of them to a side, a number for each. */
  tiles(part: SkinPart, triangles: Uint32Array, across: number, margin: number): Set<number> {
    const [left, top, width, height] = SKIN_WINDOWS[part];
    const { triangles: corners, uvs } = this.kit.body;
    const out = new Set<number>();
    for (const triangle of triangles) {
      const at = [0, 1, 2].map((corner) => corners[triangle * 3 + corner]);
      const [us, vs] = [at.map((corner) => (uvs[corner * 2] - left) / width), at.map((corner) => (uvs[corner * 2 + 1] - top) / height)];
      const tile = (value: number) => Math.min(across - 1, Math.max(0, Math.floor(value * across)));
      for (let row = tile(Math.min(...vs) - margin); row <= tile(Math.max(...vs) + margin); row += 1) {
        for (let column = tile(Math.min(...us) - margin); column <= tile(Math.max(...us) + margin); column += 1) out.add(row * across + column);
      }
    }
    return out;
  }
}

const reaches = new WeakMap<CharacterKit, SkinReach>();
/** The one for a kit: it is worked out once. */
export const reachOf = (kit: CharacterKit): SkinReach => {
  let reach = reaches.get(kit);
  if (!reach) {
    reach = new SkinReach(kit);
    reaches.set(kit, reach);
  }
  return reach;
};

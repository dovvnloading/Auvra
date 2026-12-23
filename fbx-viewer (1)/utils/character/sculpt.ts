import { fitItem } from './fit';
import type { CharacterKit } from './kit';
import { liningOf } from './mouth';
import { mix, smooth } from './scalp';
import { vertexNormals } from './surface';
import { dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * SCULPTING
 *
 * What the shape settings of a body cannot do is done by hand: its skin is pulled, swelled, smoothed and creased with a
 * brush. What is kept is how far each vertex of the body has gone from where its settings put it, so the settings still
 * work under it. Eyes, teeth, hair, clothes and joints hang from places off the skin, which go with the skin about them;
 * so does the inside of the mouth, which no brush reaches.
 *
 * Lengths are the kit's decimetres. A sculpture is kept in a recipe as text: for each vertex that has moved, how many
 * vertices on from the last one it is, and how far it has gone each way in steps of 5 micrometres.
 */

const STEP = 0.0005;
/** No vertex goes farther than this. */
const MOST = 6;
/** Longer text than every vertex moved as far as it may be is not a sculpture. */
const MOST_TEXT = 400_000;

/** A sculpture as text, or null for none: `offsets` has three numbers for each vertex of the body. */
export const packSculpt = (offsets: Float32Array): string | null => {
  const bytes: number[] = [];
  const write = (value: number) => {
    let left = value;
    while (left > 127) {
      bytes.push((left & 127) | 128);
      left = Math.floor(left / 128);
    }
    bytes.push(left);
  };
  let last = -1;
  for (let vertex = 0; vertex * 3 < offsets.length; vertex += 1) {
    const steps = readAt(offsets, vertex * 3).map((value) => Math.round(value / STEP));
    if (!steps.some(Boolean)) continue;
    write(vertex - last - 1);
    last = vertex;
    for (const step of steps) write(step < 0 ? -step * 2 - 1 : step * 2);
  }
  if (!bytes.length) return null;
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.slice(at, at + 8192));
  return btoa(text);
};

/** How far each vertex of a body of `count` has gone. Throws if the text is not a sculpture of such a body. */
export const unpackSculpt = (packed: string | null, count: number): Float32Array => {
  const offsets = new Float32Array(count * 3);
  if (!packed) return offsets;
  const bytes = Uint8Array.from(atob(packed), (letter) => letter.charCodeAt(0));
  let at = 0;
  const read = (): number => {
    let [value, scale] = [0, 1];
    for (;;) {
      if (at >= bytes.length || scale > 2 ** 28) throw new Error('This sculpture cannot be read.');
      const byte = bytes[at];
      at += 1;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
  };
  let vertex = -1;
  while (at < bytes.length) {
    vertex += read() + 1;
    if (vertex >= count) throw new Error('This sculpture is of another body.');
    for (let axis = 0; axis < 3; axis += 1) {
      const step = read();
      offsets[vertex * 3 + axis] = Math.min(MOST, Math.max(-MOST, (step % 2 ? -(step + 1) / 2 : step / 2) * STEP));
    }
  }
  return offsets;
};

/** A sculpture from what was stored, or null for anything that is not one. */
export const readSculpt = (kit: CharacterKit, stored: unknown): string | null => {
  if (typeof stored !== 'string' || !stored || stored.length > MOST_TEXT) return null;
  try {
    return packSculpt(unpackSculpt(stored, kit.bodyVertexCount));
  } catch {
    return null;
  }
};

/** What each place (`who`) that is not sculpted goes with: vertices of the body and how much of each. The first of them are of the mouth's lining, each with which way is out of the mouth there. */
interface Ties { who: Uint16Array; out: Float32Array; starts: Uint32Array; vertices: Uint16Array; shares: Float32Array }

/** Places that go as one, as an eye does, and the skin about them: they go only as far as most of that does. */
interface Solid { places: readonly number[]; about: readonly number[] }

interface Followers { ties: Ties; solids: readonly Solid[] }

const followers = new WeakMap<CharacterKit, Followers>();

/** The points of an add-on's anchors that are off the skin, in two halves. */
const anchorsOf = (kit: CharacterKit, kind: 'eyes' | 'teeth' | 'tongue', half: (place: Vector) => boolean): [number[], number[]] => {
  const all = new Set<number>();
  for (const { anchorVertices, anchorWeights } of kit.items.filter((item) => item.kind === kind)) {
    anchorVertices.forEach((vertex, at) => { if (anchorWeights[at] && vertex >= kit.bodyVertexCount) all.add(vertex); });
  }
  const one: number[] = [];
  const other: number[] = [];
  for (const vertex of all) (half(readAt(kit.basePositions, vertex * 3)) ? one : other).push(vertex);
  return [one, other];
};

const boxOf = (places: ArrayLike<number>, vertices: readonly number[]): { low: Vector; high: Vector; middle: Vector } => {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]] as [Vector, Vector];
  for (const vertex of vertices) {
    for (let axis = 0; axis < 3; axis += 1) {
      low[axis] = Math.min(low[axis], places[vertex * 3 + axis]);
      high[axis] = Math.max(high[axis], places[vertex * 3 + axis]);
    }
  }
  return { low, high, middle: low.map((value, axis) => (value + high[axis]) / 2) as Vector };
};

const followersOf = (kit: CharacterKit): Followers => {
  const known = followers.get(kit);
  if (known) return known;
  const { basePositions: places, bodyVertexCount: body } = kit;
  const lining = liningOf(kit);
  const skin = (chosen: (place: Vector) => boolean): number[] => Array.from({ length: body }, (_, vertex) => vertex).filter((vertex) => !lining.has(vertex) && chosen(readAt(places, vertex * 3)));

  const solids: Solid[] = [];
  for (const eye of anchorsOf(kit, 'eyes', ([x]) => x > 0)) {
    if (!eye.length) continue;
    const { low, high, middle } = boxOf(places, eye);
    const reach = (high[0] - low[0]) / 2;
    solids.push({
      places: eye,
      about: skin((place) => {
        const far = Math.hypot(...minus(place, middle));
        return far > reach && far < reach * 2.3 && place[2] > middle[2] - reach * 0.3;
      }),
    });
  }
  const teeth = kit.items.find(({ kind }) => kind === 'teeth');
  if (teeth) {
    // Each row goes with the lip and the bone before it, and the tongue with the lower one.
    const stand = fitItem(teeth, places);
    const { low, high, middle } = boxOf(stand, Array.from({ length: teeth.vertexCount }, (_, vertex) => vertex));
    const [upper, lower] = anchorsOf(kit, 'teeth', ([, y]) => y > middle[1]);
    const front = (from: number, to: number) => skin(([x, y, z]) => Math.abs(x) < 0.4 && y > from && y < to && z > high[2]);
    solids.push({ places: upper, about: front(middle[1], high[1] + 0.12) });
    solids.push({ places: [...lower, ...anchorsOf(kit, 'tongue', () => true)[0]], about: front(low[1] - 0.25, middle[1]) });
  }

  const taken = new Set(solids.flatMap((solid) => solid.places));
  const who = [...lining, ...Array.from({ length: places.length / 3 - body }, (_, at) => body + at).filter((place) => !taken.has(place))];
  const starts = new Uint32Array(who.length + 1);
  const out = new Float32Array(lining.size * 3);
  const vertices: number[] = [];
  const shares: number[] = [];
  // The skin from the feet up, for each place to be looked for only about its own height.
  const rising = Uint16Array.from(skin(() => true).sort((a, b) => places[a * 3 + 1] - places[b * 3 + 1]));
  const heights = Float32Array.from(rising, (vertex) => places[vertex * 3 + 1]);
  who.forEach((place, one) => {
    const [x, y, z] = readAt(places, place * 3);
    let [from, to] = [0, heights.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (heights[middle] < y) from = middle + 1;
      else to = middle;
    }
    const farTo = (at: number): number => {
      const vertex = rising[at] * 3;
      return Math.sqrt((places[vertex] - x) ** 2 + (heights[at] - y) ** 2 + (places[vertex + 2] - z) ** 2);
    };
    let least = Infinity;
    for (let at = from; at < heights.length && heights[at] - y < least; at += 1) least = Math.min(least, farTo(at));
    for (let at = from - 1; at >= 0 && y - heights[at] < least; at -= 1) least = Math.min(least, farTo(at));
    // The lining is close behind the skin and goes with just that; what lies deeper goes with the skin all round it.
    const reach = place < body ? least * 1.35 + 0.04 : least * 1.5 + 0.12;
    let near: [number, number][] = [];
    const take = (at: number) => {
      const far = farTo(at);
      if (far < reach) near.push([rising[at], (1 - far / reach) ** 2]);
    };
    for (let at = from; at < heights.length && heights[at] - y < reach; at += 1) take(at);
    for (let at = from - 1; at >= 0 && y - heights[at] < reach; at -= 1) take(at);
    if (near.length > 40) near = near.sort((a, b) => b[1] - a[1]).slice(0, 40);
    const whole = near.reduce((sum, [, share]) => sum + share, 0);
    let way: Vector = [-x, -y, -z];
    for (const [vertex, share] of near) {
      vertices.push(vertex);
      shares.push(share / whole);
      way = plus(way, readAt(places, vertex * 3), share / whole);
    }
    if (place < body) out.set(unit(way), one * 3);
    starts[one + 1] = vertices.length;
  });
  const made = { ties: { who: Uint16Array.from(who), out, starts, vertices: Uint16Array.from(vertices), shares: Float32Array.from(shares) }, solids };
  followers.set(kit, made);
  return made;
};

const middleOf = (values: number[]): number => {
  values.sort((a, b) => a - b);
  return values.length ? values[values.length >> 1] : 0;
};

/** Adds a sculpture to a body's places, `out`, and has all that is off its skin, and the inside of its mouth, go with it. */
export const addSculpt = (kit: CharacterKit, offsets: Float32Array, out: Float32Array): void => {
  for (let at = 0; at < offsets.length; at += 1) out[at] += offsets[at];
  const { ties: { who, out: ways, starts, vertices, shares }, solids } = followersOf(kit);
  for (let one = 0; one < who.length; one += 1) {
    const at = who[one] * 3;
    let [x, y, z] = [0, 0, 0];
    for (let tie = starts[one]; tie < starts[one + 1]; tie += 1) {
      const from = vertices[tie] * 3;
      x += offsets[from] * shares[tie];
      y += offsets[from + 1] * shares[tie];
      z += offsets[from + 2] * shares[tie];
    }
    if (one * 3 < ways.length) {
      // The lining goes in as deep as any of the skin before it does, not to show in a crease.
      const [wx, wy, wz] = readAt(ways, one * 3);
      const along = x * wx + y * wy + z * wz;
      let deepest = along;
      for (let tie = starts[one]; tie < starts[one + 1]; tie += 1) {
        const from = vertices[tie] * 3;
        deepest = Math.min(deepest, offsets[from] * wx + offsets[from + 1] * wy + offsets[from + 2] * wz);
      }
      // What the lining itself is said to have moved counts for nothing: no brush moves it.
      x += wx * (deepest - along) - offsets[at];
      y += wy * (deepest - along) - offsets[at + 1];
      z += wz * (deepest - along) - offsets[at + 2];
    }
    out[at] += x;
    out[at + 1] += y;
    out[at + 2] += z;
  }
  for (const { places, about } of solids) {
    for (let axis = 0; axis < 3; axis += 1) {
      const by = middleOf(about.map((vertex) => offsets[vertex * 3 + axis]));
      if (by) for (const place of places) out[place * 3 + axis] += by;
    }
  }
};

/** Which vertices of the body are of the head (1) and which are not (0), and those between. */
const heads = new WeakMap<CharacterKit, Float32Array>();
export const headShares = (kit: CharacterKit): Float32Array => {
  let shares = heads.get(kit);
  if (!shares) {
    const head = kit.bones.findIndex(({ name }) => name === 'Head');
    shares = Float32Array.from({ length: kit.bodyVertexCount }, (_, vertex) => {
      let share = 0;
      for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) if (kit.weightBones[slot] === head) share += kit.weightValues[slot] / 255;
      return share;
    });
    heads.set(kit, shares);
  }
  return shares;
};

/** One sculpture with `share` of another blended in, or of the parts of it on the head or below that alone. */
export const blendSculpts = (kit: CharacterKit, from: string | null, to: string | null, share: number, part: 'person' | 'face' | 'body' = 'person'): string | null => {
  if (from === to) return from;
  const [a, b] = [from, to].map((packed) => unpackSculpt(packed, kit.bodyVertexCount));
  const head = headShares(kit);
  return packSculpt(a.map((value, at) => {
    const own = head[Math.floor(at / 3)];
    return mix(value, b[at], share * (part === 'person' ? 1 : part === 'face' ? own : 1 - own));
  }));
};

export type SculptBrushId = 'pull' | 'swell' | 'crease' | 'smooth' | 'flatten' | 'pinch' | 'restore';

export interface SculptBrush {
  kind: SculptBrushId;
  /** How far it reaches from its middle, in millimetres. */
  size: number;
  /** 0 to 1. */
  strength: number;
  /** It does the opposite: sinks in for swelling, stands out for a crease, spreads for pinching. */
  turned: boolean;
  /** It does the same to the other side of the body. */
  both: boolean;
}

export const SCULPT_SIZES = { min: 2, max: 200 } as const;

/** How far apart, as a share of the brush's size, it works on the skin along a stroke. */
export const DAB_EVERY = 0.22;

/** The body's skin as a brush goes over it. Everything it works on is three numbers for each vertex of the body. */
export class SculptSkin {
  readonly count: number;
  /** For each vertex, the one as far on the other side. */
  readonly twins: Uint16Array;
  /** For skin over the teeth, how far in it can go before they would come through it, and which way is out. */
  readonly room: ReadonlyMap<number, { out: Vector; most: number }>;
  private readonly starts: Uint32Array;
  private readonly beside: Uint16Array;
  private readonly shares: Float32Array;
  private readonly moves: Float32Array;
  private readonly far: Float32Array;
  private readonly lining: ReadonlySet<number>;

  constructor(kit: CharacterKit) {
    const { bodyVertexCount: count, basePositions: places, body: { corners, triangles } } = kit;
    this.count = count;
    this.lining = liningOf(kit);
    [this.shares, this.moves, this.far] = [new Float32Array(count), new Float32Array(count * 3), new Float32Array(count).fill(Infinity)];
    const beside = Array.from({ length: count }, () => new Set<number>());
    for (let at = 0; at < triangles.length; at += 3) {
      const [a, b, c] = [corners[triangles[at]], corners[triangles[at + 1]], corners[triangles[at + 2]]];
      beside[a].add(b).add(c);
      beside[b].add(a).add(c);
      beside[c].add(a).add(b);
    }
    this.starts = new Uint32Array(count + 1);
    beside.forEach(({ size }, vertex) => { this.starts[vertex + 1] = this.starts[vertex] + size; });
    this.beside = Uint16Array.from(beside.flatMap((others) => [...others]));

    // The kit's own body is the same on both sides.
    const cells = new Map<number, number[]>();
    const cell = (x: number, y: number, z: number) => (Math.round(x * 40) + 2048) * 2 ** 24 + (Math.round(y * 40) + 2048) * 2 ** 12 + Math.round(z * 40) + 2048;
    for (let vertex = 0; vertex < count; vertex += 1) {
      const key = cell(...readAt(places, vertex * 3));
      const there = cells.get(key);
      if (there) there.push(vertex);
      else cells.set(key, [vertex]);
    }
    this.twins = Uint16Array.from({ length: count }, (_, vertex) => {
      const [x, y, z] = readAt(places, vertex * 3);
      let [best, least] = [vertex, Infinity];
      for (let near = 0; near < 27; near += 1) {
        const [dx, dy, dz] = [(near % 3) - 1, (Math.floor(near / 3) % 3) - 1, Math.floor(near / 9) - 1];
        for (const other of cells.get(cell(-x + dx / 40, y + dy / 40, z + dz / 40)) ?? []) {
          const off = Math.hypot(...minus(readAt(places, other * 3), [-x, y, z]));
          if (off < least) [best, least] = [other, off];
        }
      }
      return best;
    });
    this.room = this.readRoom(kit);
  }

  /** How far the skin over the teeth can go in before they would come through it, along the way it faces on the kit's own body. */
  private readRoom(kit: CharacterKit): Map<number, { out: Vector; most: number }> {
    const room = new Map<number, { out: Vector; most: number }>();
    const teeth = kit.items.find(({ kind }) => kind === 'teeth');
    if (!teeth) return room;
    const places = kit.basePositions;
    const stand = fitItem(teeth, places);
    const { low, high } = boxOf(stand, Array.from({ length: teeth.vertexCount }, (_, vertex) => vertex));
    const normals = vertexNormals(kit.body, places, this.count);
    for (let vertex = 0; vertex < this.count; vertex += 1) {
      const place = readAt(places, vertex * 3);
      if (this.lining.has(vertex) || place.some((value, axis) => value < low[axis] - 0.35 || value > high[axis] + 0.35)) continue;
      const out = readAt(normals, vertex * 3);
      let most = Infinity;
      for (let at = 0; at < stand.length; at += 3) {
        const [x, y, z] = [place[0] - stand[at], place[1] - stand[at + 1], place[2] - stand[at + 2]];
        const deep = x * out[0] + y * out[1] + z * out[2];
        if (deep > 0 && deep < most && x * x + y * y + z * z - deep * deep < 0.05 ** 2) most = deep;
      }
      if (most < 0.6) room.set(vertex, { out, most: Math.max(0, most - 0.03) });
    }
    return room;
  }

  /** How far a brush of a size reaches about a vertex: no less than takes in those beside it, or it would find nothing to move between them. */
  reachAt(places: ArrayLike<number>, vertex: number, size: number): number {
    const { starts, beside } = this;
    let long = 0;
    for (let link = starts[vertex]; link < starts[vertex + 1]; link += 1) long += Math.hypot(...minus(readAt(places, vertex * 3), readAt(places, beside[link] * 3)));
    return Math.max(size / 100, (long / (starts[vertex + 1] - starts[vertex])) * 1.35);
  }

  /**
   * The vertices a brush reaches from a place, and how much of it each gets. It reaches as the crow flies, but only what
   * is not much farther off along the skin: not the next finger, nor the other lip unless it is over both.
   */
  private reach(places: Float32Array, from: number, middle: Vector, radius: number): number[] {
    const { far, starts, beside, shares } = this;
    const limit = radius * 1.7;
    const rings: number[][] = Array.from({ length: 33 }, () => []);
    const ringOf = (off: number) => Math.min(32, Math.floor((off / limit) * 32));
    const seen = [from];
    far[from] = Math.hypot(...minus(readAt(places, from * 3), middle));
    if (far[from] > radius) {
      far[from] = Infinity;
      return [];
    }
    rings[ringOf(far[from])].push(from);
    for (const ring of rings) {
      for (let next = 0; next < ring.length; next += 1) {
        const vertex = ring[next];
        const at = vertex * 3;
        for (let link = starts[vertex]; link < starts[vertex + 1]; link += 1) {
          const other = beside[link];
          const to = other * 3;
          const off = far[vertex] + Math.sqrt((places[at] - places[to]) ** 2 + (places[at + 1] - places[to + 1]) ** 2 + (places[at + 2] - places[to + 2]) ** 2);
          if (off >= limit || off >= far[other]) continue;
          if (far[other] === Infinity) seen.push(other);
          far[other] = off;
          rings[ringOf(off)].push(other);
        }
      }
    }
    const reached: number[] = [];
    for (const vertex of seen) {
      const off = Math.hypot(...minus(readAt(places, vertex * 3), middle)) / radius;
      const share = off < 1 ? (1 - off * off) ** 2 * (1 - smooth(1.3, 1.7, far[vertex] / radius)) : 0;
      far[vertex] = Infinity;
      if (share <= 0 || this.lining.has(vertex)) continue;
      shares[vertex] = share;
      reached.push(vertex);
    }
    return reached;
  }

  /** What has been worked out for one side, on both: where the two meet, each vertex goes between the two ways. */
  private onBoth(reached: readonly number[]): Map<number, Vector> {
    const { shares, moves, twins } = this;
    const all = new Map<number, Vector>();
    for (const vertex of new Set([...reached, ...reached.map((one) => twins[one])])) {
      const twin = twins[vertex];
      const [own, other] = [shares[vertex], shares[twin]];
      const [x, y, z] = readAt(moves, vertex * 3);
      const [tx, ty, tz] = readAt(moves, twin * 3);
      const by = Math.max(own, other) / (own + other);
      all.set(vertex, [(x - tx) * by, (y + ty) * by, (z + tz) * by]);
    }
    return all;
  }

  private taken(reached: readonly number[], both: boolean): Map<number, Vector> {
    const moved = both ? this.onBoth(reached) : new Map(reached.map((vertex): [number, Vector] => [vertex, readAt(this.moves, vertex * 3)]));
    for (const vertex of reached) {
      this.shares[vertex] = 0;
      this.moves.fill(0, vertex * 3, vertex * 3 + 3);
    }
    return moved;
  }

  /** Takes hold of the skin about a place, to be pulled: gives how each vertex goes for a pull. `seed` is the vertex nearest it. */
  hold(places: Float32Array, seed: number, middle: Vector, { size, both }: SculptBrush): (by: Vector) => Map<number, Vector> {
    const reached = this.reach(places, seed, middle, this.reachAt(places, seed, size));
    const held = reached.map((vertex) => this.shares[vertex]);
    this.taken(reached, false);
    return (by) => {
      reached.forEach((vertex, at) => {
        this.shares[vertex] = held[at];
        this.moves.set([by[0] * held[at], by[1] * held[at], by[2] * held[at]], vertex * 3);
      });
      return this.taken(reached, both);
    };
  }

  /** One touch of a brush at a place, `seed` being the vertex nearest it: how far each vertex goes. `offsets` is the sculpture so far. */
  dab(places: Float32Array, normals: Float32Array, offsets: Float32Array, seed: number, middle: Vector, { kind, size, strength, turned, both }: SculptBrush): Map<number, Vector> {
    const radius = this.reachAt(places, seed, size);
    const { shares, moves } = this;
    const reached = this.reach(places, seed, middle, radius);
    let facing: Vector = [0, 0, 0];
    let centre: Vector = [0, 0, 0];
    let whole = 0;
    // Which way the skin there faces is told by what of it faces about as the place touched does.
    const here = readAt(normals, seed * 3);
    for (const vertex of reached) {
      const normal = readAt(normals, vertex * 3);
      const share = shares[vertex] * Math.max(0, dot(normal, here));
      facing = plus(facing, normal, share);
      centre = plus(centre, readAt(places, vertex * 3), share);
      whole += share;
    }
    facing = unit(facing);
    centre = centre.map((value) => value / (whole || 1)) as Vector;
    const way = turned ? -1 : 1;
    // A fold gets no deeper than it is wide, nor an edge higher: how far it has got is told by the skin at the brush's rim.
    let room = 1;
    if (kind === 'crease') {
      const rim = reached.filter((vertex) => shares[vertex] < 0.25);
      const depth = rim.reduce((sum, vertex) => sum + dot(minus(readAt(places, vertex * 3), readAt(places, seed * 3)), facing), 0) / (rim.length || 1);
      room = Math.min(1, Math.max(0, 1 - (depth * way) / (radius * 0.6)));
    }
    if (kind === 'smooth') this.evened(places, normals, reached, radius, strength);
    else {
      for (const vertex of reached) {
        const place = readAt(places, vertex * 3);
        const normal = readAt(normals, vertex * 3);
        // Through a thin part, as an ear, its other face is left alone.
        const share = kind === 'restore' ? shares[vertex] : shares[vertex] * smooth(-0.1, 0.35, dot(normal, facing));
        shares[vertex] = Math.max(share, 1e-6);
        const across = plus(minus(middle, place), facing, -dot(minus(middle, place), facing));
        let by: Vector;
        if (kind === 'swell') by = unit(plus(normal, facing)).map((value) => value * share * radius * 0.07 * strength * way) as Vector;
        else if (kind === 'crease') by = plus(facing.map((value) => -value * share ** 1.5 * radius * 0.13 * strength * way * room) as Vector, across, share ** 1.5 * 0.16 * strength * room);
        else if (kind === 'flatten') by = facing.map((value) => -value * dot(minus(place, centre), facing) * share * 0.5 * strength) as Vector;
        else if (kind === 'pinch') by = across.map((value) => value * share * 0.2 * strength * way) as Vector;
        else by = readAt(offsets, vertex * 3).map((value) => -value * share * 0.6 * strength) as Vector;
        moves.set(by, vertex * 3);
      }
    }
    return this.taken(reached, both);
  }

  /** Draws each vertex reached in to the middle of those beside it, over and over: the finer the mesh is for the brush, the more often. */
  private evened(places: Float32Array, normals: Float32Array, reached: readonly number[], radius: number, strength: number): void {
    const { shares, moves, starts, beside } = this;
    if (!reached.length) return;
    let long = 0;
    let links = 0;
    for (const vertex of reached) {
      const other = beside[starts[vertex]];
      long += Math.hypot(...minus(readAt(places, vertex * 3), readAt(places, other * 3)));
      links += 1;
    }
    const times = Math.max(1, Math.min(12, Math.round(radius / (3 * (long / links || 1)))));
    for (let time = 0; time < times; time += 1) {
      const next = reached.map((vertex): Vector => {
        const at = vertex * 3;
        let sum: Vector = [0, 0, 0];
        for (let link = starts[vertex]; link < starts[vertex + 1]; link += 1) {
          const other = beside[link] * 3;
          sum = [sum[0] + places[other] + moves[other], sum[1] + places[other + 1] + moves[other + 1], sum[2] + places[other + 2] + moves[other + 2]];
        }
        const count = starts[vertex + 1] - starts[vertex];
        const to: Vector = [sum[0] / count - places[at] - moves[at], sum[1] / count - places[at + 1] - moves[at + 1], sum[2] / count - places[at + 2] - moves[at + 2]];
        const normal = readAt(normals, at);
        // Mostly in and out: along the skin its picture would be dragged about.
        const out = dot(to, normal);
        const by = plus(to.map((value) => value * 0.25) as Vector, normal, out * 0.75);
        return by.map((value) => value * shares[vertex] * strength * 0.7) as Vector;
      });
      reached.forEach((vertex, one) => { for (let axis = 0; axis < 3; axis += 1) moves[vertex * 3 + axis] += next[one][axis]; });
    }
  }
}

const skins = new WeakMap<CharacterKit, SculptSkin>();
export const sculptSkin = (kit: CharacterKit): SculptSkin => {
  let skin = skins.get(kit);
  if (!skin) skins.set(kit, skin = new SculptSkin(kit));
  return skin;
};

/** Moves vertices of a sculpture, and of the places it stands at if there are any. No vertex goes farther than it may. */
export const moveSculpt = ({ room }: SculptSkin, offsets: Float32Array, moves: ReadonlyMap<number, Vector>, places?: Float32Array): void => {
  for (const [vertex, by] of moves) {
    const at = vertex * 3;
    let next = plus(readAt(offsets, at), by);
    const stop = room.get(vertex);
    if (stop) next = plus(next, stop.out, Math.max(0, -dot(next, stop.out) - stop.most));
    for (let axis = 0; axis < 3; axis += 1) {
      const to = Math.min(MOST, Math.max(-MOST, next[axis]));
      if (places) places[at + axis] += to - offsets[at + axis];
      offsets[at + axis] = to;
    }
  }
};

/** A sculpture with one side of it made like the other, or both alike by going halfway: `from` is 1 for the character's left, -1 for the right and 0 for both. */
export const evenSculpt = (kit: CharacterKit, skin: SculptSkin, packed: string | null, from: -1 | 0 | 1): string | null => {
  const offsets = unpackSculpt(packed, skin.count);
  return packSculpt(offsets.map((value, at) => {
    const [vertex, axis] = [Math.floor(at / 3), at % 3];
    const over = offsets[skin.twins[vertex] * 3 + axis] * (axis ? 1 : -1);
    const x = kit.basePositions[vertex * 3];
    // How much of it is of the side that is copied; in the middle the two meet.
    const own = from ? smooth(-0.04, 0.04, x * from) : 0.5;
    return mix(over, value, own);
  }));
};

import type { CharacterKit } from './kit';
import { endAt, facesOf, placeNear, type SkinPlace } from './piercedSkin';
import { sizesOf, spotOf, type PiercingId, type Piercings } from './piercings';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * STRETCHED LOBES
 *
 * A plug or a tunnel sits in a lobe that is really open. The kit's lobe is one solid piece with the head, so two holes are
 * cut in its skin, one in front and one behind; each is drawn out to a circle round what is worn, one close behind the
 * other, and the skin between them and the rest of the ear goes along as stretched skin does: a band round the hole, with
 * room between it and the neck.
 */

/** The lobes that can be stretched, and where on the kit's body (the left; decimetres) the hole behind each is cut. */
const LOBES: Readonly<Record<string, Vector>> = { lobe: [0.69, 6.853, 0.505] };
/** The holes are cut this wide in the kit's skin, and drawn out from there (decimetres from the middle). */
const CUT = 0.016;
/** What goes along: skin this near the hole, but not as high as the hollow of the ear. */
const REACH = { all: 0.2, top: 7.0 } as const;
/** How thick a stretched lobe is, the least and the most stretched. */
const THICK = [0.05, 0.036] as const;
/** What is worn weighs on it: its hole sinks by this share of how wide it is. */
const SINKS = 0.42;
/** The band of skin round what is worn is this wide, the least and the most stretched. */
const BAND = [0.027, 0.02] as const;
/** Where the way over the lobe's edge from hole to hole is this long, it is all band; where it is longer by `fades` it is none. */
const OVER_EDGE = { all: 0.105, fades: 0.09, slim: 0.19 } as const;
/** The way round a hole is told apart in this many parts, to keep the lobe's own outline where that is wider than the band. */
const PARTS = 24;
const WIDEST = 0.11;
/** The neck keeps this far off the back of the lobe, from `within` of the hole on. */
const CLEAR = { by: 0.034, within: 0.035 } as const;
const ROUNDS = 80;
const PUSHED = 1.75;
const EVENED = 14;

/** A hole cut in the skin: the vertices round it in order, counterclockwise from outside, and those within. */
interface Cut { place: SkinPlace; round: readonly number[]; within: readonly number[] }
interface Opening {
  front: Cut;
  back: Cut;
  /** Vertices that go along, and for each from where in `beside` those next to it are listed; `shares` is how much it goes by each. */
  along: Int32Array;
  from: Int32Array;
  beside: Int32Array;
  shares: Float32Array;
  /** For each that goes along: how much it does (1 at a hole, 0 where the rest of the body begins), how far over the band from the hole in front to the one behind it is, and how much it is a part of that band. */
  near: Float32Array;
  over: Float32Array;
  band: Float32Array;
  /** The same where the lobe is narrower than what is worn and has to be all band. */
  slim: Float32Array;
  /** How far from the hole behind it is on the neck's side of it (decimetres), and -1 for the rest. */
  neck: Float32Array;
}

/** What a stretched lobe is open to: a round way through it. */
export interface Tunnel { at: Vector; out: Vector; reach: number; long: number }

const cutHole = (kit: CharacterKit, at: Vector, among: readonly Vector[]): Cut => {
  const places = kit.basePositions;
  const place = placeNear(kit, at, among);
  const middle = endAt(place, places).at;
  const within = new Set<number>();
  for (const face of place.near) for (const vertex of face) if (Math.hypot(...minus(readAt(places, vertex * 3), middle)) < CUT) within.add(vertex);
  const cut = new Set(place.near.filter((face) => face === place.vertices || face.some((vertex) => within.has(vertex))));
  // A triangle with all its corners on the edge goes too: what is not drawn is told by its corners alone.
  for (;;) {
    const touched = new Set([...cut].flat());
    const more = place.near.filter((face) => !cut.has(face) && face.every((vertex) => touched.has(vertex)));
    if (!more.length) break;
    for (const face of more) cut.add(face);
  }
  const edges = new Map<string, readonly [number, number]>();
  for (const face of cut) face.forEach((from, corner) => {
    const to = face[(corner + 1) % 3];
    if (!edges.delete(`${to} ${from}`)) edges.set(`${from} ${to}`, [from, to]);
  });
  const next = new Map(edges.values());
  const [first] = next.keys();
  const round = [first];
  for (let vertex = next.get(first)!; vertex !== first && round.length <= next.size; vertex = next.get(vertex)!) round.push(vertex);
  if (round.length !== next.size || round.length !== edges.size) throw new Error('The character kit has a lobe that cannot be opened.');
  const edge = new Set(round);
  return { place, round, within: [...new Set([...cut].flat())].filter((vertex) => !edge.has(vertex)) };
};

/** Skin goes as far as what is next to it does, on average: settles that for each number in `fields`, but for the `still` ones. */
const settle = ({ along, from, beside, shares }: Pick<Opening, 'along' | 'from' | 'beside' | 'shares'>, fields: readonly Float32Array[], still: Uint8Array | null): void => {
  for (const field of fields) {
    for (let round = 0; round < ROUNDS; round += 1) {
      for (let at = 0; at < along.length; at += 1) {
        if (still?.[at]) continue;
        let sum = 0;
        for (let next = from[at]; next < from[at + 1]; next += 1) sum += field[beside[next]] * shares[next];
        field[along[at]] += (sum - field[along[at]]) * PUSHED;
      }
    }
  }
};

/** Takes out what kinks are left where one of these meets the next. Each step in is followed by one out, so that nothing gets thinner. */
const evenOut = ({ along, from, beside, shares, near }: Opening, positions: Float32Array): void => {
  const steps = new Float32Array(along.length * 3);
  for (let round = 0; round < EVENED * 2; round += 1) {
    const by = round % 2 ? -0.53 : 0.5;
    for (let at = 0; at < along.length; at += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        let sum = 0;
        for (let next = from[at]; next < from[at + 1]; next += 1) sum += positions[beside[next] * 3 + axis] * shares[next];
        steps[at * 3 + axis] = (sum - positions[along[at] * 3 + axis]) * by * near[at];
      }
    }
    for (let at = 0; at < along.length; at += 1) for (let axis = 0; axis < 3; axis += 1) positions[along[at] * 3 + axis] += steps[at * 3 + axis];
  }
};

const openings = new WeakMap<CharacterKit, Map<PiercingId, Opening>>();
const openingOf = (kit: CharacterKit, id: PiercingId): Opening => {
  let known = openings.get(kit);
  if (!known) {
    known = new Map();
    openings.set(kit, known);
  }
  let opening = known.get(id);
  if (opening) return opening;
  const { site, side } = spotOf(id)!;
  const mine = ([x, y, z]: Vector): Vector => [x * side, y, z];
  const places = kit.basePositions;
  const front = cutHole(kit, mine(site.place), facesOf(kit));
  const back = cutHole(kit, mine(LOBES[site.id]), facesOf(kit));
  const middle = mine(site.place);
  const held = new Set([...front.round, ...front.within, ...back.round, ...back.within]);
  const nextTo = new Map<number, Set<number>>();
  for (const face of facesOf(kit)) {
    for (const vertex of face) {
      if (held.has(vertex) || places[vertex * 3 + 1] > REACH.top || Math.hypot(...minus(readAt(places, vertex * 3), middle)) > REACH.all) continue;
      const others = nextTo.get(vertex) ?? new Set<number>();
      for (const other of face) if (other !== vertex) others.add(other);
      nextTo.set(vertex, others);
    }
  }
  const apart = (a: number, b: number): number => Math.max(1e-4, Math.hypot(...minus(readAt(places, a * 3), readAt(places, b * 3))));
  const along = Int32Array.from(nextTo.keys());
  const from = new Int32Array(along.length + 1);
  const [beside, shares] = [[] as number[], [] as number[]];
  along.forEach((vertex, at) => {
    const others = [...nextTo.get(vertex)!];
    const parts = others.map((other) => 1 / apart(vertex, other));
    const whole = parts.reduce((sum, part) => sum + part, 0);
    beside.push(...others);
    shares.push(...parts.map((part) => part / whole));
    from[at + 1] = beside.length;
  });
  /** How far each is over the skin from a hole. */
  const farFrom = ({ round }: Cut): Map<number, number> => {
    const far = new Map(round.map((vertex) => [vertex, 0]));
    let edge = round as readonly number[];
    while (edge.length) {
      const reached = new Set<number>();
      for (const vertex of edge) for (const other of nextTo.get(vertex) ?? beyond.get(vertex) ?? []) {
        const length = far.get(vertex)! + apart(vertex, other);
        if (!nextTo.has(other) || length >= (far.get(other) ?? Infinity)) continue;
        far.set(other, length);
        reached.add(other);
      }
      edge = [...reached];
    }
    return far;
  };
  /** What goes along next to the vertices round the holes. */
  const beyond = new Map<number, number[]>();
  for (const [vertex, others] of nextTo) for (const other of others) if (held.has(other)) beyond.set(other, [...(beyond.get(other) ?? []), vertex]);
  const [toFront, toBack] = [farFrom(front), farFrom(back)];
  const way = { along, from, beside: Int32Array.from(beside), shares: Float32Array.from(shares) };
  const near = new Float32Array(kit.bodyVertexCount);
  for (const vertex of held) near[vertex] = 1;
  settle(way, [near], null);
  const [over, band, slim, neck] = [0, 1, 2, 3].map(() => new Float32Array(along.length));
  along.forEach((vertex, at) => {
    const [a, b] = [toFront.get(vertex) ?? 1, toBack.get(vertex) ?? 1];
    over[at] = a / (a + b);
    band[at] = Math.min(1, Math.max(0, 1 - (a + b - OVER_EDGE.all) / OVER_EDGE.fades));
    slim[at] = Math.min(1, Math.max(0, 1 - (a + b - OVER_EDGE.slim) / OVER_EDGE.fades));
    neck[at] = band[at] || b > a ? -1 : b;
  });
  opening = { front, back, ...way, near: Float32Array.from(along, (vertex) => Math.sqrt(Math.min(1, Math.max(0, near[vertex])))), over, band, slim, neck };
  known.set(id, opening);
  return opening;
};

/** The lobes something holds open, and how wide (decimetres). */
const stretchedIn = (worn: Piercings): { id: PiercingId; reach: number; share: number }[] => Object.keys(worn).flatMap((id) => {
  const spot = spotOf(id);
  const { jewel, size } = worn[id];
  return spot && LOBES[spot.site.id] && (jewel === 'plug' || jewel === 'tunnel') ? [{ id, reach: sizesOf(spot.site, worn[id]).end / 100, share: size }] : [];
});

/** The same for piercings that stretch the lobes alike. */
export const stretchKey = (worn: Piercings): string => stretchedIn(worn).map(({ id, reach }) => `${id} ${reach}`).join();

/** Where the vertices round a cut go: evenly round a circle, each as near as may be to the way it lies from the middle now. */
const roundOf = (cut: Cut, from: Vector, facing: Vector, to: Vector, out: Vector, reach: number, positions: Float32Array): Vector[] => {
  // Turned the shortest way from how the skin lies there to how the circle does.
  const axis = cross(facing, out);
  const lean = dot(facing, out);
  const turned = (way: Vector): Vector => plus(plus(plus([0, 0, 0], way, lean), cross(axis, way)), axis, dot(axis, way) / (1 + lean));
  const right = unit(Math.abs(out[1]) > 0.9 ? cross([1, 0, 0], out) : cross([0, 1, 0], out));
  const up = cross(out, right);
  const step = (Math.PI * 2) / cut.round.length;
  let [along, high] = [0, 0];
  cut.round.forEach((vertex, at) => {
    const way = turned(minus(readAt(positions, vertex * 3), from));
    const angle = Math.atan2(dot(way, up), dot(way, right)) - at * step;
    along += Math.cos(angle);
    high += Math.sin(angle);
  });
  const first = Math.atan2(high, along);
  return cut.round.map((_, at) => plus(plus(to, right, Math.cos(first + at * step) * reach), up, Math.sin(first + at * step) * reach));
};

/** How far the lobe reaches from the middle of what is worn, each way round it, before it is stretched; evened out. */
const outlineOf = (along: Int32Array, positions: Float32Array, middle: Vector, out: Vector, right: Vector, up: Vector): Float32Array => {
  const most = new Float32Array(PARTS);
  for (const vertex of along) {
    const off = minus(readAt(positions, vertex * 3), middle);
    const high = dot(off, out);
    if (high < -0.055 || high > 0.03) continue;
    const [x, y] = [dot(off, right), dot(off, up)];
    const part = Math.floor(((Math.atan2(y, x) / (Math.PI * 2) + 1) % 1) * PARTS) % PARTS;
    most[part] = Math.max(most[part], Math.min(WIDEST, Math.hypot(x, y)));
  }
  const next = (part: number, by: number): number => most[(part + by + PARTS) % PARTS];
  return most.map((own, part) => 0.4 * own + 0.2 * (next(part, 1) + next(part, -1)) + 0.1 * (next(part, 2) + next(part, -2)));
};

/** Opens the lobes of a body, whose kit vertices are at `positions`, round what is worn in them. */
export const stretchLobes = (kit: CharacterKit, worn: Piercings, positions: Float32Array): void => {
  for (const { id, reach, share } of stretchedIn(worn)) {
    const opening = openingOf(kit, id);
    const { front, back, along, near, over, band, slim, neck } = opening;
    const before = endAt(front.place, positions);
    const behind = endAt(back.place, positions);
    const { out } = before;
    const down = unit(plus([0, -1, 0], out, out[1]));
    const middle = plus(before.at, down, reach * SINKS);
    const thick = THICK[0] + (THICK[1] - THICK[0]) * share;
    const into: Vector = [-out[0], -out[1], -out[2]];
    const moves = new Map<number, Vector>();
    for (const [cut, from, facing, to, way] of [[front, before.at, out, middle, out], [back, behind.at, behind.out, plus(middle, into, thick), into]] as const) {
      roundOf(cut, from, facing, to, way, reach, positions).forEach((place, at) => moves.set(cut.round[at], minus(place, readAt(positions, cut.round[at] * 3))));
      // Those within lie across it, unseen.
      for (const vertex of cut.within) moves.set(vertex, minus(plus(to, minus(readAt(positions, vertex * 3), from), 0.1), readAt(positions, vertex * 3)));
    }
    const fields = [0, 1, 2].map(() => new Float32Array(kit.bodyVertexCount));
    for (const [vertex, move] of moves) fields.forEach((field, axis) => { field[vertex] = move[axis]; });
    settle(opening, fields, null);
    // The band is as thick as it should be all the way over the lobe's edge, and the neck keeps clear of it; the rest settles about those.
    const still = new Uint8Array(along.length);
    const wide = BAND[0] + (BAND[1] - BAND[0]) * share;
    const right = unit(cross([0, 1, 0], out));
    const up = cross(out, right);
    const outline = outlineOf(along, positions, middle, out, right, up);
    const outlineAt = (flat: Vector): number => {
      const at = ((Math.atan2(dot(flat, up), dot(flat, right)) / (Math.PI * 2) + 1) % 1) * PARTS - 0.5 + PARTS;
      return outline[Math.floor(at) % PARTS] * (1 - (at % 1)) + outline[Math.ceil(at) % PARTS] * (at % 1);
    };
    along.forEach((vertex, at) => {
      const now = readAt(positions, vertex * 3);
      const off = minus(plus(now, [fields[0][vertex], fields[1][vertex], fields[2][vertex]]), middle);
      const high = dot(off, out);
      const flat = plus(off, out, -high);
      // The outside of the ear stays as it is but for what the hole pushes aside: what is drawn forward behind it would pinch it in.
      const before = minus(now, middle);
      const kept = over[at] < 0.56 && Math.hypot(...plus(before, out, -dot(before, out))) > reach + wide;
      let to: Vector | null = kept ? now : null;
      const has = outlineAt(flat);
      const part = Math.max(band[at], slim[at] * Math.min(1, Math.max(0, (reach + wide + 0.006 - has) / 0.014)));
      if (part > 0) {
        const turn = Math.PI * over[at];
        const reaches = Math.max(wide, has - reach);
        const round = plus(plus(middle, unit(flat), reach + reaches * Math.sin(turn)), out, (thick / 2) * (Math.cos(turn) - 1));
        const loose = to ?? plus(middle, off);
        to = plus(loose, minus(round, loose), part);
      } else if (neck[at] >= 0 && Math.hypot(...flat) < reach + 0.01) {
        const clear = -thick - CLEAR.by * Math.min(1, neck[at] / CLEAR.within);
        if (high > clear) to = plus(plus(middle, flat), out, clear);
      }
      if (!to) return;
      still[at] = 1;
      minus(to, now).forEach((value, axis) => { fields[axis][vertex] = value; });
    });
    settle(opening, fields, still);
    for (const [vertex, move] of moves) for (let axis = 0; axis < 3; axis += 1) positions[vertex * 3 + axis] += move[axis];
    // Easing out where it ends, so that no crease shows there.
    along.forEach((vertex, at) => { for (let axis = 0; axis < 3; axis += 1) positions[vertex * 3 + axis] += fields[axis][vertex] * (still[at] ? 1 : near[at]); });
    evenOut(opening, positions);
  }
};

/** The way through a stretched lobe, on a body whose lobes are stretched; null for one that is not. */
export const tunnelOf = (kit: CharacterKit, id: PiercingId, worn: Piercings, positions: ArrayLike<number>): Tunnel | null => {
  const stretched = stretchedIn(worn).find((entry) => entry.id === id);
  if (!stretched) return null;
  const { front, back } = openingOf(kit, id);
  const middleOf = ({ round }: Cut): Vector => round.reduce<Vector>((sum, vertex) => plus(sum, readAt(positions, vertex * 3), 1 / round.length), [0, 0, 0]);
  const [at, end] = [middleOf(front), middleOf(back)];
  return { at, out: unit(minus(at, end)), reach: stretched.reach, long: Math.hypot(...minus(at, end)) };
};

/** Marks the skin that is cut away where lobes are open: a triangle with all its corners marked is not drawn. */
export const markOpened = (kit: CharacterKit, worn: Piercings, marks: Uint8Array): void => {
  for (const { id } of stretchedIn(worn)) {
    const { front, back } = openingOf(kit, id);
    for (const cut of [front, back]) for (const vertex of [...cut.round, ...cut.within]) marks[vertex] = 1;
  }
};

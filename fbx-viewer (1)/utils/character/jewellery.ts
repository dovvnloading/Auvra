import type { CharacterKit, KitItem } from './kit';
import { fitItem } from './fit';
import { FINISHES, hasStone, sizesOf, spotOf, type FinishId, type Piercing, type PiercingId, type PiercingSizes, type PiercingSpot, type Piercings } from './piercings';
import { piercedPlace, type PiercedEnd, type PiercedPlace } from './piercedSkin';
import { tunnelOf, type Tunnel } from './stretchedLobes';
import { CUT_OUTLINES, Fittings, onSeat, setStone, type Flat2, type Seat } from './stones';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Makes the jewellery a character is pierced with: every piece sits on the skin as that body has it and goes through
 * where it is pierced. What comes of it is one add-on like any other; each piece moves with the skin at its hole, whole.
 *
 * Lengths are the kit's decimetres, but for sizes in millimetres (`MM` of them make one).
 */
const MM = 0.01;

/** The picture jewellery wears: plain colours in squares, first what it is made of and then its stones. */
const SQUARES = { across: 8, down: 4, size: 16 } as const;
/** The square of the first stone, after the finishes. */
const FIRST_STONE = FINISHES.length;
/** The last square: the dark in a tunnel. */
const GAP = SQUARES.across * SQUARES.down - 1;
const MOST_STONES = GAP - FIRST_STONE;

const swatchPlace = (swatch: number, across: number, down: number): [number, number] => [
  ((swatch % SQUARES.across) + across) / SQUARES.across, (Math.floor(swatch / SQUARES.across) + down) / SQUARES.down,
];
const finishOf = (id: FinishId): number => Math.max(0, FINISHES.findIndex((finish) => finish.id === id));

/** The colours of the stones worn, each once. */
const stonesOf = (worn: Piercings): string[] => [...new Set(Object.values(worn).filter(({ jewel }) => hasStone(jewel)).map(({ stone }) => stone))].slice(0, MOST_STONES);

const outwards = (out: Vector): Seat['right'] => unit(Math.abs(out[1]) > 0.96 ? [1, 0, 0] : cross([0, 1, 0], out));
/** A seat facing `out`, standing upright. */
const seatFacing = (at: Vector, out: Vector): Seat => {
  const right = outwards(out);
  return { at, right, up: cross(out, right), out };
};
const flipped = ([x, y, z]: Vector): Vector => [-x, -y, -z];

/**
 * A part of a piece that hangs free, by its vertices: from the first to before the last. Where it hangs from, where it
 * bends if it does and where it ends are as far as those are from its first vertex.
 */
export interface LooseJewel { id: PiercingId; from: number; to: number; places: readonly Vector[] }

/** What one piece is made with: where its parts go, what of, what holds them, and what is told of its parts that hang free. */
interface Work { into: Fittings; metal: number; stone: number; heldBy: number; free: (from: number, places: readonly Vector[]) => void }

/** Turns outlines about the way out of a seat: each a run of places by how far from the middle and how high, smooth along itself and sharp where one ends. */
const turn = ({ into, metal, heldBy }: Work, seat: Seat, runs: readonly (readonly Flat2[])[], sides = 16): void => {
  for (const run of runs) {
    const rings = run.map(([reach, high]) => into.points(
      reach < 1e-6 ? [onSeat(seat, 0, 0, high)] : Array.from({ length: sides }, (_, side) => onSeat(seat, Math.cos((side / sides) * Math.PI * 2) * reach, Math.sin((side / sides) * Math.PI * 2) * reach, high)),
      metal, heldBy,
    ));
    for (let at = 1; at < run.length; at += 1) {
      const [low, high] = [rings[at - 1], rings[at]];
      const [lowPoint, highPoint] = [run[at - 1][0] < 1e-6, run[at][0] < 1e-6];
      for (let side = 0; side < sides; side += 1) {
        const next = (side + 1) % sides;
        if (!lowPoint) into.triangles.push(low + side, low + next, highPoint ? high : high + next);
        if (!highPoint) into.triangles.push(lowPoint ? low : low + side, high + next, high + side);
      }
    }
  }
};

const ball = (work: Work, at: Vector, radius: number): void => {
  const steps = 10;
  turn(work, seatFacing(at, [0, 1, 0]), [Array.from({ length: steps + 1 }, (_, step): Flat2 => {
    const angle = (step / steps - 0.5) * Math.PI;
    return [step === 0 || step === steps ? 0 : Math.cos(angle) * radius, Math.sin(angle) * radius];
  })]);
};

/** A round wire through some places. */
const wire = ({ into, metal }: Work, places: readonly Vector[], radius: number, heldBy: (at: number) => number, closed = false): void => {
  const sides = 10;
  const count = places.length;
  let side: Vector | null = null;
  const rings = places.map((place, at) => {
    const way = unit(minus(places[closed ? (at + 1) % count : Math.min(count - 1, at + 1)], places[closed ? (at + count - 1) % count : Math.max(0, at - 1)]));
    // Carried along from one ring to the next, so that the wire does not twist.
    const from: Vector = side ?? outwards(way);
    side = unit(plus(from, way, -dot(from, way)));
    const other = cross(way, side);
    const across = side;
    return into.points(Array.from({ length: sides }, (_, step) => {
      const angle = (step / sides) * Math.PI * 2;
      return plus(plus(place, across, Math.cos(angle) * radius), other, Math.sin(angle) * radius);
    }), metal, heldBy(at));
  });
  for (let at = 0; at + (closed ? 0 : 1) < count; at += 1) {
    const [here, there] = [rings[at], rings[(at + 1) % count]];
    for (let step = 0; step < sides; step += 1) {
      const next = (step + 1) % sides;
      into.triangles.push(here + step, here + next, there + next, here + step, there + next, there + step);
    }
  }
};

/** A stone in its setting, closed behind. */
const stone = (work: Work, seat: Seat, cut: Piercing['cut'], radius: number): void => {
  setStone(work.into, { ...seat, at: plus(seat.at, seat.out, radius * 0.42) }, CUT_OUTLINES[cut], radius, work.stone, work.metal, work.heldBy);
  const reach = cut === 'round' ? 1.32 : cut === 'square' ? 1 : 0.62;
  turn(work, seat, [[[0, -radius * 0.02], [radius * reach * 0.7, -radius * 0.02], [radius * reach, radius * 0.16]]]);
};

/** What is on the end of a stud or barbell, on the skin. */
const end = (work: Work, { at, out }: Pick<PiercedEnd, 'at' | 'out'>, { jewel, cut, size }: Piercing, sizes: PiercingSizes): void => {
  const reach = sizes.end * MM;
  // Its post shows a little between it and the skin.
  turn(work, seatFacing(at, out), [[[sizes.wire * MM, -0.012], [sizes.wire * MM, reach * 0.3]]], 10);
  if (jewel === 'gem') stone(work, seatFacing(plus(at, out, 0.0035), out), cut, reach / 1.2);
  else if (jewel === 'spike') {
    const long = reach * (2.1 + 2.6 * size);
    turn(work, seatFacing(plus(at, out, 0.002), out), [[[0, 0], [reach * 0.8, 0]], [[reach * 0.8, 0], [reach, reach * 0.16], [reach * 0.97, reach * 0.34]], [[reach * 0.9, reach * 0.34], [reach * 0.1, long * 0.96], [reach * 0.05, long * 0.99], [0, long]]]);
  } else ball(work, plus(at, out, reach * 0.86), reach);
};

/** The flat back of a stud. */
const flatBack = (work: Work, { at, out }: PiercedEnd, { behind }: PiercingSizes): void => {
  const reach = behind * MM;
  turn(work, seatFacing(at, out), [[[reach * 0.96, 0.0005], [reach, 0.0025], [reach * 0.9, 0.005], [0, 0.0058]]]);
};

/** The circle a ring makes through both ends of a hole and round the edge of the skin. */
interface Round { middle: Vector; edge: Vector; through: Vector; radius: number }

const roundThrough = ({ spot, front, back, edge, toEdge, rim }: PiercedPlace, { size }: Piercing, { wire: thick }: PiercingSizes, scale: number): Round => {
  const behind = back?.at ?? plus(front.at, front.out, -0.03);
  const half = Math.hypot(...minus(front.at, behind)) / 2;
  // From the hole past the edge, with room to spare, and as much further as it is large.
  let least = Math.max(toEdge + thick * MM + 0.004, half, 0.028 * scale);
  // And clear of all the skin it goes round, however that bulges, but for where it goes in.
  const through = unit(minus(front.at, behind));
  const middle = plus(behind, minus(front.at, behind), 0.5);
  const bulges = rim.map((place) => [dot(minus(place, middle), edge), dot(minus(place, middle), through)] as const)
    .filter(([out, along]) => Math.hypot(out, Math.abs(along) - half) > thick * MM * 1.6 + 0.007);
  let deepest = Infinity;
  const most = least * (spot.site.wide ? 3 : 1.45) + 0.01;
  for (let tried = least; bulges.length && deepest > 0 && tried < most; tried += 0.002) {
    const around = (tried * tried + half * half) / (2 * tried);
    const deep = Math.max(...bulges.map(([out, along]) => Math.hypot(out - (tried - around), along) - (around - thick * MM - 0.0015)));
    // No larger for next to nothing.
    if (deep < deepest - 0.0003) [deepest, least] = [deep, tried];
  }
  const reach = least + size * size * 0.34 * scale + size * 0.07 * scale;
  const radius = (reach * reach + half * half) / (2 * reach);
  return { middle: plus(middle, edge, reach - radius), edge, through, radius };
};

/** The place on a ring so far round it, in degrees from the point farthest from the hole. */
const onRound = ({ middle, edge, through, radius }: Round, degrees: number): Vector => {
  const angle = (degrees * Math.PI) / 180;
  return plus(plus(middle, edge, Math.cos(angle) * radius), through, Math.sin(angle) * radius);
};

const ringOf = (work: Work, round: Round, thick: number, gap = 0): void => {
  const steps = 56;
  const places = Array.from({ length: gap ? steps + 1 : steps }, (_, step) => onRound(round, gap + (step / steps) * (360 - 2 * gap)));
  wire(work, places, thick * MM, () => work.heldBy, !gap);
};

/** A chain hanging down from a place: links that lie each across the last. Returns where it ends. */
const chain = (work: Work, from: Vector, facing: Vector, links: number, size: number): Vector => {
  const right = outwards(facing);
  let top = from;
  for (let link = 0; link < links; link += 1) {
    const across = link % 2 ? facing : right;
    const middle: Vector = [top[0], top[1] - size, top[2]];
    wire(work, Array.from({ length: 14 }, (_, step) => {
      const angle = (step / 14) * Math.PI * 2;
      return plus(plus(middle, across, Math.sin(angle) * size * 0.62), [0, 1, 0], Math.cos(angle) * size);
    }), size * 0.2, () => work.heldBy, true);
    top = [top[0], top[1] - size * 1.64, top[2]];
  }
  return top;
};

/** What hangs from a lobe: a small ring through it, a chain, and a stone or a cross. */
const hanging = (work: Work, place: PiercedPlace, piercing: Piercing, sizes: PiercingSizes, scale: number): void => {
  const thin = Math.min(sizes.wire, 0.6);
  const round = roundThrough(place, { ...piercing, size: 0 }, { ...sizes, wire: thin }, scale);
  ringOf(work, round, thin);
  const { out } = place.front;
  const facing = unit([out[0], 0, out[2]]);
  const reach = sizes.end * MM * 1.35;
  const first = work.into.heldBy.length;
  const links = 2 + Math.round(piercing.size * 9);
  const top = plus(onRound(round, 0), [0, 1, 0], thin * MM);
  const foot = chain(work, top, facing, links, 0.0135 * scale);
  /** All below the ring hangs from it: its chain, which bends if it is long, and what is at the end. */
  const hang = (end: number) => work.free(first, [top, ...(links > 4 ? [plus(top, minus(foot, top), 0.5)] : []), foot, plus(foot, [0, -1, 0], end)]);
  if (piercing.jewel === 'drop') {
    const middle = plus(foot, [0, 1, 0], -reach * 1.35);
    stone(work, seatFacing(plus(middle, facing, -reach * 0.3), facing), piercing.cut, reach);
    ball(work, plus(foot, [0, 1, 0], -reach * 0.02), 0.009 * scale);
    hang(reach * 2.4);
    return;
  }
  // Of round bars with a bead on each end: something of the light runs along them however it hangs, where a flat one would mirror one thing.
  const [tall, wide, bar] = [reach * 1.7, reach * 1.02, reach * 0.2];
  const middle = plus(foot, [0, 1, 0], -tall - bar);
  const crossing = plus(middle, [0, 1, 0], tall * 0.32);
  const right = outwards(facing);
  for (const [from, to] of [[plus(middle, [0, 1, 0], tall), plus(middle, [0, 1, 0], -tall)], [plus(crossing, right, -wide), plus(crossing, right, wide)]] as const) {
    wire(work, [from, plus(from, minus(to, from), 0.5), to], bar, () => work.heldBy);
    for (const tip of [from, to]) ball(work, tip, bar * 1.45);
  }
  hang(tall * 2);
};

/** A plug or a tunnel in a stretched lobe: a rim over the skin's edge in front and one behind, and what joins them. */
const plug = (work: Work, { at, out, reach, long }: Tunnel, jewel: 'plug' | 'tunnel'): void => {
  const seat = seatFacing(at, out);
  const lip = reach + 0.0062;
  const inner = reach * 0.88;
  const front: Flat2[] = [[reach, -0.006], [lip - 0.001, 0.0008], [lip, 0.004], [lip - 0.0022, 0.0076], [reach - 0.001, 0.0088], [inner + 0.0015, 0.0074], [inner, 0.004]];
  const behind = front.map(([away, high]): Flat2 => [away, -long - high]).reverse();
  if (jewel === 'tunnel') {
    turn(work, seat, [[...front, ...behind]], 40);
    // From in front it is dark in there, the neck being in the shade of the ear; from behind, where this has no face, light comes through.
    const { into, heldBy } = work;
    const sides = 32;
    const rings = [1, 0.6, 0.2].map((far) => Array.from({ length: sides }, (_, side) => {
      const [x, y] = [Math.cos((side / sides) * Math.PI * 2) * far, Math.sin((side / sides) * Math.PI * 2) * far];
      return into.points([onSeat(seat, x * inner, y * inner, -long - 0.004)], GAP, heldBy, [0.5, 0.5 + 0.5 * y]);
    }));
    const middle = into.points([onSeat(seat, 0, 0, -long - 0.004)], GAP, heldBy);
    for (let side = 0; side < sides; side += 1) {
      const next = (side + 1) % sides;
      for (const [outer, within] of [[rings[0], rings[1]], [rings[1], rings[2]]]) into.triangles.push(outer[side], outer[next], within[next], outer[side], within[next], within[side]);
      into.triangles.push(rings[2][side], rings[2][next], middle);
    }
  } else {
    // Closed by a dome on both sides, set in its rim: a flat face would mirror one thing all over.
    const face = [1, 0.985, 0.94, 0.86, 0.74, 0.58, 0.4, 0.2, 0].map((far): Flat2 => [inner * far, 0.0025 + reach * 0.24 * Math.sqrt(1 - far * far)]);
    turn(work, seat, [front, face, face.map(([away, high]): Flat2 => [away, -long - high]).reverse(), behind], 40);
  }
};

const pierce = (work: Work, place: PiercedPlace, piercing: Piercing, tunnel: Tunnel | null, farEnd: number): void => {
  const { site } = place.spot;
  const { front, back } = place;
  const { jewel } = piercing;
  const sizes = sizesOf(site, piercing);
  if (jewel === 'empty') return;
  if (jewel === 'plug' || jewel === 'tunnel') {
    if (tunnel) plug(work, tunnel, jewel);
  } else if (jewel === 'drop' || jewel === 'cross') hanging(work, place, piercing, sizes, site.scale);
  else if (jewel === 'hoop' || jewel === 'bead' || jewel === 'horseshoe') {
    const round = roundThrough(place, piercing, sizes, site.scale);
    const bead = sizes.wire * MM * 2.1 + 0.002;
    const first = work.into.heldBy.length;
    ringOf(work, round, sizes.wire, jewel === 'horseshoe' ? Math.min(60, 24 + (bead / round.radius) * 40) : 0);
    if (jewel === 'bead') ball(work, onRound(round, 0), bead);
    if (jewel === 'horseshoe') for (const side of [-1, 1]) ball(work, onRound(round, side * Math.min(60, 24 + (bead / round.radius) * 40)), bead * 1.05);
    // A ring in a lobe hangs from its hole; elsewhere the skin is too stiff, or too close all round, for one to swing.
    if (place.spot.site.id.startsWith('lobe')) work.free(first, [onRound(round, 180), onRound(round, 0)]);
  } else if (site.other && back) {
    const far = { ...work, heldBy: farEnd };
    if (site.bare) {
      // One straight bar through the skin at both ends, with what is on each end resting on the skin outside: it goes in
      // at a slant, so that sits further out along the bar than it would standing upright.
      const way = unit(minus(front.at, back.at));
      const reach = sizes.end * MM;
      const lift = (leans: number): number => {
        const upright = Math.min(1, Math.max(0.7, leans));
        return reach * (jewel === 'ball' ? 0.82 / upright - 0.86 : (0.85 * Math.sqrt(1 - upright * upright)) / upright);
      };
      const [from, to] = [plus(front.at, way, lift(dot(front.out, way))), plus(back.at, way, -lift(-dot(back.out, way)))];
      wire(work, [from, plus(from, minus(to, from), 0.5), to], sizes.wire * MM, (at) => (at === 2 ? farEnd : work.heldBy));
      end(work, { at: from, out: way }, piercing, sizes);
      end(far, { at: to, out: flipped(way) }, piercing, sizes);
    } else {
      end(work, front, site.region === 'navel' ? { ...piercing, jewel: 'ball' } : piercing, site.region === 'navel' ? sizesOf(site, { ...piercing, jewel: 'ball', size: 0.15 }) : sizes);
      end(far, back, piercing, sizes);
    }
  } else {
    end(work, front, piercing, sizes);
    if (back) flatBack(work, back, sizes);
  }
};

/** What a piece hangs from: three kit vertices, its share of each, and where that is on the body now. */
interface Hold { vertices: Vector; shares: Vector; at: Vector }

/** Where a barbell goes through the tongue, as far back from its tip as a share of its length. */
export const TONGUE_AT = 0.3;

/** The ends of a barbell through the tongue: where it is highest and lowest there. */
const tongueEnds = (kit: CharacterKit, positions: Float32Array): (PiercedEnd & { hold: Hold })[] => {
  const tongue = kit.items.find(({ kind }) => kind === 'tongue');
  if (!tongue) return [];
  const places = fitItem(tongue, positions);
  const middle = Array.from({ length: tongue.vertexCount }, (_, vertex) => vertex).filter((vertex) => Math.abs(places[vertex * 3]) < 0.02);
  if (!middle.length) return [];
  const [back, tip] = [Math.min(...middle.map((vertex) => places[vertex * 3 + 2])), Math.max(...middle.map((vertex) => places[vertex * 3 + 2]))];
  const wanted = tip - (tip - back) * TONGUE_AT;
  const by = [...middle].sort((a, b) => Math.abs(places[a * 3 + 2] - wanted) - Math.abs(places[b * 3 + 2] - wanted)).slice(0, 4).sort((a, b) => places[b * 3 + 1] - places[a * 3 + 1]);
  return [[by[0], 1], [by[by.length - 1], -1]].map(([vertex, up]) => {
    const [vertices, shares] = [readAt(tongue.anchorVertices, vertex * 3), readAt(tongue.anchorWeights, vertex * 3)];
    const hold = { vertices, shares, at: vertices.reduce<Vector>((sum, anchor, corner) => plus(sum, readAt(positions, anchor * 3), shares[corner]), [0, 0, 0]) };
    return { at: readAt(places, vertex * 3), out: [0, up, 0] as Vector, on: { vertices, shares, near: [] }, hold };
  });
};

/** Which piercing each vertex of the jewellery made is a part of. */
const pieces = new WeakMap<KitItem, { ids: readonly PiercingId[]; of: Uint16Array; loose: readonly LooseJewel[] }>();
/** The parts of some jewellery that hang free. */
export const looseJewels = (item: KitItem): readonly LooseJewel[] => pieces.get(item)?.loose ?? [];
/** The piercing a vertex of some jewellery is a part of. */
export const pieceAt = (item: KitItem, vertex: number): PiercingId | null => {
  const known = pieces.get(item);
  return known ? known.ids[known.of[vertex]] ?? null : null;
};

const made = new WeakMap<CharacterKit, { key: string; item: KitItem | null }>();

/** Something worn: where in the skin it is, or on a tongue where its two ends are. */
interface Worked { spot: PiercingSpot; piercing: Piercing; place: PiercedPlace | null; ends: readonly (PiercedEnd & { hold: Hold })[] | null }

/**
 * What a character is pierced with as an add-on, on a body whose kit vertices are at `positions`; null for nothing.
 * Pieces whose skin `covered` marks as under clothes are left out. The same one is given again while nothing about it changes.
 */
export const jewelleryOf = (kit: CharacterKit, worn: Piercings, positions: Float32Array, covered: Uint8Array | null): KitItem | null => {
  const worked = Object.keys(worn).flatMap((id): Worked[] => {
    const spot = spotOf(id);
    if (!spot || worn[id].jewel === 'empty') return [];
    if (spot.site.region === 'tongue') {
      const [top, under] = tongueEnds(kit, positions);
      return top ? [{ spot, piercing: worn[id], place: null, ends: [top, under] }] : [];
    }
    const place = piercedPlace(kit, id, positions);
    if (!place || (covered && place.front.on.vertices.every((vertex) => covered[vertex]))) return [];
    return [{ spot, piercing: worn[id], place, ends: null }];
  });
  // The body moves on every shaping, but what it is pierced with only has to be made again if the skin there did.
  const key = JSON.stringify(worked.map(({ spot, piercing, place, ends }) => [
    spot.id, piercing, ...(place ? [place.front.at, place.front.out, place.back?.at, place.back?.out, place.edge, place.toEdge] : ends!.flatMap(({ at, hold }) => [at, hold.at])).flat().map((value) => Math.round((value ?? 0) * 1e5)),
  ]));
  const before = made.get(kit);
  if (before?.key === key) return before.item;

  const into = new Fittings(swatchPlace);
  const colours = stonesOf(worn);
  const holds: Hold[] = [];
  const hold = ({ on, at }: PiercedEnd): number => holds.push({ vertices: on.vertices, shares: on.shares, at }) - 1;
  const pieceOf: number[] = [];
  const loose: LooseJewel[] = [];
  for (const [at, { piercing, place, ends, spot }] of worked.entries()) {
    const free: Work['free'] = (from, places) => {
      const first = readAt(into.places, from * 3);
      loose.push({ id: spot.id, from, to: into.heldBy.length, places: places.map((place) => minus(place, first)) });
    };
    const work = { into, metal: finishOf(piercing.finish), stone: FIRST_STONE + Math.max(0, colours.indexOf(piercing.stone)), free };
    if (ends) {
      const sizes = sizesOf(spot.site, piercing);
      ends.forEach((one, at) => end({ ...work, heldBy: holds.push(one.hold) - 1 }, one, at ? { ...piercing, jewel: 'ball' } : piercing, sizes));
    } else if (place) {
      const heldBy = hold(place.front);
      pierce({ ...work, heldBy }, place, piercing, tunnelOf(kit, spot.id, worn, positions), place.spot.site.other && place.back ? hold(place.back) : heldBy);
    }
    while (pieceOf.length < into.heldBy.length) pieceOf.push(at);
  }

  const count = into.heldBy.length;
  let item: KitItem | null = null;
  if (count) {
    const anchorVertices = new Uint16Array(count * 3);
    const anchorWeights = new Float32Array(count * 3);
    const anchorOffsets = new Float32Array(count * 3);
    into.heldBy.forEach((by, vertex) => {
      const { vertices, shares, at } = holds[by];
      anchorVertices.set(vertices, vertex * 3);
      anchorWeights.set(shares, vertex * 3);
      anchorOffsets.set(minus(readAt(into.places, vertex * 3), at), vertex * 3);
    });
    item = {
      id: 'piercings', kind: 'jewellery', label: 'Piercings', depth: 0,
      vertexCount: count, anchorVertices, anchorWeights, anchorOffsets, scales: [null, null, null],
      surface: { corners: Uint16Array.from({ length: count }, (_, at) => at), uvs: Float32Array.from(into.uvs), triangles: Uint16Array.from(into.triangles) },
      hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null, material: { mode: 'opaque' },
    };
    pieces.set(item, { ids: worked.map(({ spot }) => spot.id), of: Uint16Array.from(pieceOf), loose });
  }
  made.set(kit, { key, item });
  return item;
};

export interface JewelleryPictures { width: number; height: number; colour: Uint8Array; surface: Uint8Array }

/** What jewellery's pictures are made from: they are the same while this is. */
export const jewelleryPictureKey = (worn: Piercings): string => stonesOf(worn).join();

const toLinear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toSrgb = (value: number): number => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/** The pictures of what jewellery is made of, as RGBA bytes: its colours, and as glTF packs it how rough it is (green) and how much of it is metal (blue). */
export const jewelleryPictures = (worn: Piercings): JewelleryPictures => {
  const { across, down, size } = SQUARES;
  const [width, height] = [across * size, down * size];
  const colour = new Uint8Array(width * height * 4).fill(255);
  const surface = new Uint8Array(width * height * 4).fill(255);
  const stones = stonesOf(worn).map((hex) => [1, 3, 5].map((at) => toLinear(Number.parseInt(hex.slice(at, at + 2), 16) / 255)));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const swatch = Math.floor(x / size) + Math.floor(y / size) * across;
      const at = (y * width + x) * 4;
      const finish = FINISHES[swatch];
      const gem = stones[swatch - FIRST_STONE];
      let [rough, metal] = [0.9, 0];
      if (swatch === GAP) {
        // A little light falls on what is low in it.
        const low = 1 - ((y % size) + 0.5) / size;
        colour.set([10 + 34 * low * low, 5 + 17 * low * low, 4 + 11 * low * low].map(Math.round), at);
        rough = 1;
      } else if (finish) {
        colour.set([1, 3, 5].map((digit) => Number.parseInt(finish.hex.slice(digit, digit + 2), 16)), at);
        [rough, metal] = [finish.rough, finish.metal];
      } else if (gem) {
        // A facet is dark or bright by what it throws back, and splits the light a little: each takes its own place in here.
        const [along, up] = [((x % size) + 0.5) / size, ((y % size) + 0.5) / size];
        const bright = 0.14 + 1.11 * along * along;
        const glint = 0.2 * Math.min(1, Math.max(0, (along - 0.7) / 0.1));
        colour.set(gem.map((value, channel) => {
          const fire = 0.5 + 0.5 * Math.cos(2 * Math.PI * (up + channel / 3));
          return Math.round(255 * Math.min(1, toSrgb((value + 0.03) * bright * (0.6 + 0.4 * (0.6 + 0.8 * fire)) + glint)));
        }), at);
        [rough, metal] = [0.08, 0.15];
      }
      surface.set([255, Math.round(rough * 255), Math.round(metal * 255)], at);
    }
  }
  return { width, height, colour, surface };
};

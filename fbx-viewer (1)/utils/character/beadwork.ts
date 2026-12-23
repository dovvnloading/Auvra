import type { CharacterKit, HairCord, KitItem } from './kit';
import { BEAD_FINISHES, beadsKey, hasBeads, type BeadShape, type HairBeads } from './hairBeads';
import { FINISHES } from './piercings';
import { HEAD_MIDDLE } from './scalp';
import type { JewelleryPictures } from './jewellery';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Makes what is worn in braids, twists and locs. Each piece is threaded on one cord of the hair as that hangs: it is held
 * by what holds the cord there, whole, so it goes wherever that swings. What comes of it is one add-on like any other.
 *
 * Lengths are the kit's decimetres.
 */

/** The picture beads wear: a square each for metal, shell, the dark in a shell, and then the beads' own colours. */
const SQUARES = { across: 4, down: 2, size: 32 } as const;
const [METAL, SHELL, DARK, FIRST_COLOUR] = [0, 1, 2, 4];

/** A place in a square, well inside it, so that what is beside it is never seen. */
const inSquare = (square: number, x: number, y: number): [number, number] => [
  ((square % SQUARES.across) + 0.16 + 0.68 * x) / SQUARES.across, (Math.floor(square / SQUARES.across) + 0.16 + 0.68 * y) / SQUARES.down,
];

/** A share of the vertices of one add-on, held by a place on a cord: between two of its rings. */
export interface Threaded { from: number; to: number; cord: HairCord; ring: number; share: number }

/** A place on a cord: which way that runs there, what is up from its broad side, and how thick it is. */
interface Spot { place: Vector; way: Vector; over: Vector; across: Vector; ring: number; share: number; reach: number }

const chance = (number: number, salt: number): number => {
  const value = Math.sin(number * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

/** A cord by how far along it is. */
class Thread {
  readonly cord: HairCord;
  readonly long: number;
  /** How far along it hangs free of the head. */
  readonly loose: number;
  private readonly gone: number[] = [0];

  constructor(cord: HairCord) {
    this.cord = cord;
    const { places, free } = cord;
    for (let at = 1; at < places.length; at += 1) this.gone.push(this.gone[at - 1] + Math.hypot(...minus(places[at], places[at - 1])));
    this.long = this.gone[places.length - 1];
    this.loose = this.gone[free];
  }

  at(far: number): Spot {
    const { places, ups, reach } = this.cord;
    let ring = 0;
    while (ring < places.length - 2 && this.gone[ring + 1] < far) ring += 1;
    const share = Math.min(1, Math.max(0, (far - this.gone[ring]) / (this.gone[ring + 1] - this.gone[ring] || 1)));
    // Its run over a little of it, as a bead lies, and not between two points only.
    const way = unit(minus(places[Math.min(places.length - 1, ring + 2)], places[Math.max(0, ring - 1)]));
    const over = unit(plus(ups[ring], way, -dot(ups[ring], way)));
    return {
      place: plus(places[ring], minus(places[ring + 1], places[ring]), share), way, over, across: cross(over, way), ring, share,
      reach: reach[ring] + (reach[ring + 1] - reach[ring]) * share,
    };
  }
}

/** What a bead's outline is: how far out and how far along, from one end to the other, for a cord as thick as 1. */
const OUTLINES: Readonly<Record<BeadShape, (reach: number, size: number) => (readonly [out: number, along: number])[]>> = {
  round: (reach, size) => {
    const radius = Math.max(reach * 1.28, 0.052 * size);
    const hole = Math.min(0.8, (reach * 0.95) / radius);
    const end = Math.acos(hole);
    return Array.from({ length: 8 }, (_, step) => {
      const angle = -end + (2 * end * step) / 7;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
    });
  },
  barrel: (reach, size) => {
    const [out, half] = [Math.max(reach * 1.32, 0.055 * size), 0.043 * size];
    return [[reach * 0.9, -half], [out * 0.88, -half], [out * 0.98, -half * 0.72], [out * 1.02, -half * 0.2], [out * 1.02, half * 0.2], [out * 0.98, half * 0.72], [out * 0.88, half], [reach * 0.9, half]];
  },
  long: (reach, size) => {
    const [out, half] = [Math.max(reach * 1.16, 0.042 * size), 0.1 * size];
    return [[reach * 0.9, -half], [out * 0.86, -half], [out, -half * 0.86], [out * 1.05, -half * 0.3], [out * 1.05, half * 0.3], [out, half * 0.86], [out * 0.86, half], [reach * 0.9, half]];
  },
  disc: (reach, size) => {
    const [out, half] = [Math.max(reach * 1.5, 0.066 * size), 0.02 * size];
    return [[reach * 0.9, -half * 0.8], [out * 0.9, -half], [out, -half * 0.45], [out, half * 0.45], [out * 0.9, half], [reach * 0.9, half * 0.8]];
  },
};
const POINTS = 8;
/** Between one bead and the next, and what hair is left to see below the last. */
const [GAP, TAIL] = [0.004, 0.035];
/** Indices are sixteen bits, and a little is left. */
const MOST_POINTS = 64000;

/** How many points pieces are made with: fewer where there are very many of them, each of which is then seen from farther off. */
const DETAILS = [
  { bead: 12, band: 14, turn: 11, wire: 6, hoop: 22, along: 14, about: 13 },
  { bead: 9, band: 11, turn: 9, wire: 5, hoop: 18, along: 10, about: 11 },
  { bead: 7, band: 9, turn: 7, wire: 4, hoop: 14, along: 8, about: 9 },
  { bead: 5, band: 7, turn: 6, wire: 3, hoop: 11, along: 6, about: 7 },
] as const;
type Detail = typeof DETAILS[number];

class Beadwork {
  readonly places: number[] = [];
  readonly uvs: number[] = [];
  readonly triangles: number[] = [];
  readonly threaded: Threaded[] = [];

  get count(): number { return this.places.length / 3; }

  /** Has all that `make` adds held by a place on a cord. */
  piece(cord: HairCord, { ring, share }: Spot, make: () => void): void {
    const from = this.count;
    make();
    this.threaded.push({ from, to: this.count, cord, ring, share });
  }

  point(place: Vector, square: number, x = 0.5, y = 0.5): number {
    this.places.push(...place);
    this.uvs.push(...inSquare(square, x, y));
    return this.count - 1;
  }

  /** Joins rings of points, each as many as `sides`: all the way round, or up to a slit. */
  rings(firsts: readonly number[], sides: number, open = false): void {
    for (let at = 1; at < firsts.length; at += 1) {
      const [low, high] = [firsts[at - 1], firsts[at]];
      for (let side = 0; side < (open ? sides - 1 : sides); side += 1) {
        const next = (side + 1) % sides;
        this.triangles.push(low + side, low + next, high + next, low + side, high + next, high + side);
      }
    }
  }

  /** An outline turned about a cord, as flat as that lies. */
  turned(spot: Spot, outline: readonly (readonly [number, number])[], square: number, sides: number, deep: number, slit = 0, from = 0): void {
    const { place, way, over, across } = spot;
    const ends = [outline[0][1], outline[outline.length - 1][1]];
    const firsts = outline.map(([out, along]) => {
      const first = this.count;
      for (let side = 0; side < sides; side += 1) {
        const round = slit ? slit / 2 + ((1 - slit) * side) / (sides - 1) : side / sides;
        const angle = from + round * 2 * Math.PI;
        const off = plus(across.map((value) => value * Math.cos(angle) * out) as Vector, over, Math.sin(angle) * out * deep);
        // There and back again round it, so that its picture has no seam.
        this.point(plus(plus(place, off), way, along), square, 1 - Math.abs(1 - 2 * round), (along - ends[0]) / (ends[1] - ends[0] || 1));
      }
      return first;
    });
    this.rings(firsts, sides, slit > 0);
  }

  /** A round wire through some places. */
  wire(places: readonly Vector[], radius: number, square: number, sides: number, closed: boolean): void {
    const count = places.length;
    let side: Vector | null = null;
    const firsts = places.map((place, at) => {
      const way = unit(minus(places[closed ? (at + 1) % count : Math.min(count - 1, at + 1)], places[closed ? (at + count - 1) % count : Math.max(0, at - 1)]));
      const from: Vector = side ?? cross(way, Math.abs(way[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
      side = unit(plus(from, way, -dot(from, way)));
      const [one, other] = [side, cross(way, side)];
      const first = this.count;
      for (let step = 0; step < sides; step += 1) {
        const angle = (step / sides) * 2 * Math.PI;
        this.point(plus(plus(place, one, Math.cos(angle) * radius), other, Math.sin(angle) * radius), square, 0.5 + 0.1 * Math.cos(angle), 0.5 + 0.1 * Math.sin(angle));
      }
      return first;
    });
    this.rings(closed ? [...firsts, firsts[0]] : firsts, sides);
  }
}

/** Away from the head and neck, across a cord: where something on it is seen. */
const outOf = ({ place, way }: Spot): Vector => {
  const middle: Vector = place[1] > HEAD_MIDDLE[1] ? HEAD_MIDDLE : [0, place[1], 0.35];
  const out = minus(place, middle);
  return unit(plus(out, way, -dot(out, way)));
};

/** A band of metal bent round a cord, open behind. */
const band = (into: Beadwork, { band: sides }: Detail, spot: Spot, deep: number, high: number): void => {
  const [inner, outer, rim, half] = [spot.reach * 1.02, spot.reach * 1.12 + 0.005, spot.reach * 1.12 + 0.0095, high / 2];
  const out = outOf(spot);
  // Its slit is on the side away from where it is seen.
  const behind = Math.atan2(dot(out, spot.over), dot(out, spot.across)) + Math.PI;
  into.turned(spot, [
    [inner, -half], [rim, -half], [rim, -half * 0.76], [outer, -half * 0.68], [outer, -half * 0.12], [rim, -half * 0.05], [rim, half * 0.05], [outer, half * 0.12], [outer, half * 0.68], [rim, half * 0.76], [rim, half], [inner, half],
  ], METAL, sides, deep, 0.09, behind);
};

/** Wire wound round a cord. */
const coil = (into: Beadwork, { turn, wire }: Detail, thread: Thread, far: number, spot: Spot, deep: number, high: number, turns: number, start: number): void => {
  const steps = Math.round(turns * turn);
  into.wire(Array.from({ length: steps + 1 }, (_, step) => {
    const here = thread.at(far + (step / steps - 0.5) * high);
    const angle = start + (step / steps) * turns * 2 * Math.PI;
    const reach = here.reach * 1.06 + 0.006;
    return plus(plus(here.place, spot.across, Math.cos(angle) * reach), spot.over, Math.sin(angle) * reach * deep);
  }), 0.0075, METAL, wire, false);
};

/** A ring put through a cord, hanging down the front of it. */
const hoop = (into: Beadwork, { hoop: steps, wire }: Detail, spot: Spot, radius: number): void => {
  const out = outOf(spot);
  const aside = unit(cross(out, spot.way));
  // In through the cord at its top; and it leans out over what is below.
  const middle = plus(plus(spot.place, spot.way, radius * 0.86), out, spot.reach * 0.55);
  into.wire(Array.from({ length: steps }, (_, step) => {
    const angle = (step / steps) * 2 * Math.PI;
    return plus(plus(plus(middle, aside, Math.cos(angle) * radius), spot.way, Math.sin(angle) * radius), out, spot.reach * 0.75 * Math.sin(angle));
  }), 0.0075, METAL, wire, true);
};

/** A cowrie shell tied to a cord, with its toothed opening outward. */
const shell = (into: Beadwork, { along: steps, about: sides }: Detail, spot: Spot): void => {
  const out = outOf(spot);
  const aside = unit(cross(spot.way, out));
  const [long, wide, high] = [0.092, 0.062, 0.044];
  const middle = plus(spot.place, out, spot.reach * 0.7 + high * 0.55);
  /** Its half width at a place along it: broader above the middle. */
  const girth = (along: number) => Math.sqrt(Math.max(0, 1 - along * along)) * (1 - 0.14 * along);
  const at = (along: number, across: number, up: number): Vector => plus(plus(plus(middle, spot.way, along * long), aside, across * wide), out, up * high);
  const rows = Array.from({ length: steps + 1 }, (_, step) => -Math.cos((step / steps) * Math.PI) * 0.995);
  // The lips of the opening are toothed, and it is widest near its middle.
  const slit = (along: number, step: number, side: number) => (0.075 + 0.05 * (1 - along * along)) * (Math.abs(along) > 0.9 ? 0.4 : 1) + (Math.abs(along) < 0.86 && (step + (side > 0 ? 1 : 0)) % 2 ? 0.055 : 0);
  const body = rows.map((along, step) => {
    const first = into.count;
    for (let side = 0; side < sides; side += 1) {
      // From one lip round the back to the other.
      const share = side / (sides - 1);
      const lip = (hand: number) => Math.asin(Math.min(0.9, slit(along, step, hand)));
      const angle = lip(1) + (2 * Math.PI - lip(1) - lip(-1)) * share;
      const round = girth(along);
      into.point(at(along, Math.sin(angle) * round, Math.cos(angle) * round * (Math.cos(angle) > 0 ? 1 : 0.62)), SHELL, 1 - Math.abs(1 - 2 * share), 0.5 + 0.5 * along);
    }
    return first;
  });
  into.rings(body, sides, true);
  // The dark inside.
  const inside = rows.map((along, step) => {
    const first = into.count;
    for (const side of [1, 0, -1]) {
      const over = side * slit(along, step, side);
      into.point(at(along, over * girth(along), girth(along) * (side ? 0.985 : 0.6)), DARK);
    }
    return first;
  });
  for (let step = 1; step < inside.length; step += 1) {
    for (const side of [0, 1]) {
      const [low, high] = [inside[step - 1] + side, inside[step] + side];
      into.triangles.push(low, high, high + 1, low, high + 1, low + 1);
    }
  }
};

const cache = new WeakMap<KitItem, { key: string; item: KitItem | null }>();
const threads = new WeakMap<KitItem, { hair: KitItem; threaded: readonly Threaded[] }>();
/** The hair some beads are worn in, and which of its cords holds each of them. */
export const threadedOn = (item: KitItem): { hair: KitItem; threaded: readonly Threaded[] } | null => threads.get(item) ?? null;

/** What is worn in a character's hair as an add-on, or null for nothing. The same one is given again while neither changes. */
export const beadsIn = (kit: CharacterKit, hair: KitItem, worn: HairBeads): KitItem | null => {
  if (!hasBeads(worn)) return null;
  const key = beadsKey(worn);
  const before = cache.get(hair);
  if (before?.key === key) return before.item;
  const item = makeBeads(kit, hair, worn);
  cache.set(hair, { key, item });
  return item;
};

const makeBeads = (kit: CharacterKit, hair: KitItem, worn: HairBeads): KitItem | null => {
  const cords = hair.grown?.cords.map((cord) => new Thread(cord)) ?? [];
  /** Everything that is not on an end, and how to make it. */
  const along: { cord: HairCord; spot: Spot; make: (into: Beadwork, detail: Detail) => void; points: (detail: Detail) => number }[] = [];
  const size = 0.82 + 0.72 * worn.size;
  // What is on the end of each cord first, by how much of it that takes up.
  const ends = cords.map(({ cord, long, loose }) => {
    if (!worn.beads || chance(cord.number, 1) >= worn.share) return null;
    const outline = OUTLINES[worn.shape](cord.reach[Math.max(0, cord.reach.length - 3)], size);
    const high = outline[outline.length - 1][1] - outline[0][1] + GAP;
    // Not all of them hang at one height; and a short cord has room for fewer.
    const tail = TAIL + 0.08 * chance(cord.number, 2);
    const count = Math.min(worn.beads, Math.floor(((long - loose) * 0.8 - tail) / high));
    return count > 0 ? { outline, high, tail, count } : null;
  });
  cords.forEach((thread, one) => {
    const { cord, long, loose } = thread;
    const { deep, number } = cord;
    // Along what is left above the beads: braids along the head have them there too.
    const last = long - 0.1 - (ends[one] ? ends[one].tail + ends[one].count * ends[one].high : 0);
    const first = loose > 0.3 ? 0.25 : Math.min(0.55, long * 0.3);
    const room = last - first;
    if (room < 0.12) return;
    const taken: number[] = [];
    /** A place for something so high that nothing is at yet. */
    const free = (salt: number, high: number): number | null => {
      for (let turn = 0; turn < 6; turn += 1) {
        const far = first + room * chance(number, salt + turn * 7);
        if (taken.every((other) => Math.abs(other - far) > high)) {
          taken.push(far);
          return far;
        }
      }
      return null;
    };
    if (chance(number, 3) < worn.shells) {
      const far = free(4, 0.2);
      if (far !== null) {
        const spot = thread.at(far);
        along.push({ cord, spot, make: (into, detail) => shell(into, detail, spot), points: (detail) => (detail.along + 1) * (detail.about + 3) });
      }
    }
    if (chance(number, 5) < worn.cuffs) {
      // Now and then a longer one has two or three.
      const many = 1 + (room > 0.9 && chance(number, 6) < 0.4 ? 1 : 0) + (room > 1.6 && chance(number, 8) < 0.3 ? 1 : 0);
      for (let cuff = 0; cuff < many; cuff += 1) {
        const far = free(10 + cuff, 0.22);
        if (far === null) continue;
        const spot = thread.at(far);
        const [uneven, turns] = [chance(number, 20 + cuff), 3.4 + 1.2 * chance(number, 30 + cuff)];
        along.push(worn.cuff === 'band'
          ? { cord, spot, make: (into, detail) => band(into, detail, spot, deep, 0.075 + 0.04 * uneven), points: (detail) => detail.band * 12 }
          : worn.cuff === 'coil'
            ? { cord, spot, make: (into, detail) => coil(into, detail, thread, far, spot, deep, 0.075 + 0.03 * uneven, turns, chance(number, 40) * 6.28), points: (detail) => (turns * detail.turn + 1.5) * detail.wire }
            : { cord, spot, make: (into, detail) => hoop(into, detail, spot, 0.062 + 0.02 * uneven), points: (detail) => detail.hoop * detail.wire });
      }
    }
  });
  const total = ends.reduce((sum, end) => sum + (end?.count ?? 0), 0);
  const pointsAt = (detail: Detail) => total * POINTS * detail.bead + along.reduce((sum, piece) => sum + piece.points(detail), 0);
  const detail = DETAILS.find((one) => pointsAt(one) <= MOST_POINTS) ?? DETAILS[DETAILS.length - 1];
  const into = new Beadwork();
  // Beads on the ends come first: should there still be too many, some of the rest are left out.
  cords.forEach((thread, one) => {
    const end = ends[one];
    if (!end) return;
    for (let bead = 0; bead < end.count; bead += 1) {
      const spot = thread.at(thread.long - end.tail - (bead + 0.5) * end.high);
      const { number, deep } = thread.cord;
      const colour = worn.mixed ? Math.floor(chance(number * 9 + bead, 9) * worn.colours.length) : bead % worn.colours.length;
      into.piece(thread.cord, spot, () => into.turned(spot, end.outline, FIRST_COLOUR + colour, detail.bead, (1 + deep) / 2));
    }
  });
  for (const { cord, spot, make, points } of along) if (into.count + points(detail) <= MOST_POINTS) into.piece(cord, spot, () => make(into, detail));

  const { count } = into;
  if (!count || count > 65535) return null;
  const anchorVertices = new Uint16Array(count * 3);
  const anchorWeights = new Float32Array(count * 3);
  const anchorOffsets = new Float32Array(count * 3);
  for (const { from, to, cord, ring, share } of into.threaded) {
    // Every ring of a cord hangs from one hold. Between two that hang from the same skin, it is between those.
    const [one, other] = [ring, ring + 1].map((at) => cord.first + at * cord.sides);
    const vertices = readAt(hair.anchorVertices, one * 3);
    const [near, far] = [readAt(hair.anchorWeights, one * 3), readAt(hair.anchorWeights, other * 3)];
    const same = readAt(hair.anchorVertices, other * 3).every((vertex, at) => vertex === vertices[at]);
    const shares = same ? near.map((value, at) => value + (far[at] - value) * share) as Vector : near;
    const at = vertices.reduce<Vector>((sum, vertex, corner) => plus(sum, readAt(kit.basePositions, vertex * 3), shares[corner]), [0, 0, 0]);
    for (let vertex = from; vertex < to; vertex += 1) {
      anchorVertices.set(vertices, vertex * 3);
      anchorWeights.set(shares, vertex * 3);
      anchorOffsets.set(minus(readAt(into.places, vertex * 3), at), vertex * 3);
    }
  }
  const item: KitItem = {
    id: 'hair-beads', kind: 'beads', label: 'Beads', depth: 0,
    vertexCount: count, anchorVertices, anchorWeights, anchorOffsets, scales: hair.scales,
    surface: { corners: Uint16Array.from({ length: count }, (_, at) => at), uvs: Float32Array.from(into.uvs), triangles: Uint16Array.from(into.triangles) },
    hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null, material: { mode: 'opaque' },
  };
  threads.set(item, { hair, threaded: into.threaded });
  return item;
};

/** What beads' pictures are made from: they are the same while this is. */
export const beadPictureKey = ({ metal, colours, finish }: HairBeads): string => [metal, finish, ...colours].join();

const bytesOf = (hex: string): number[] => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** The pictures of what beads are made of, as jewelleryPictures gives them. */
export const beadPictures = (worn: HairBeads): JewelleryPictures => {
  const { across, down, size } = SQUARES;
  const [width, height] = [across * size, down * size];
  const colour = new Uint8Array(width * height * 4).fill(255);
  const surface = new Uint8Array(width * height * 4).fill(255);
  const metal = FINISHES.find(({ id }) => id === worn.metal) ?? FINISHES[0];
  const finish = BEAD_FINISHES.find(({ id }) => id === worn.finish) ?? BEAD_FINISHES[0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const square = Math.floor(x / size) + Math.floor(y / size) * across;
      // As inSquare has it, so that 0 to 1 is what is seen.
      const [u, v] = [(((x % size) + 0.5) / size - 0.16) / 0.68, (((y % size) + 0.5) / size - 0.16) / 0.68];
      let [shown, rough, metallic] = [[128, 128, 128], 0.5, 0];
      if (square === METAL) [shown, rough, metallic] = [bytesOf(metal.hex), metal.rough, metal.metal];
      else if (square === SHELL) {
        // Pale round its opening and warmer down its sides.
        const side = Math.min(1, Math.max(0, u));
        shown = [238 - 44 * side ** 2, 227 - 66 * side ** 2, 206 - 88 * side ** 2];
        rough = 0.24;
      } else if (square === DARK) [shown, rough] = [[74, 48, 34], 0.7];
      else if (square >= FIRST_COLOUR) {
        shown = bytesOf(worn.colours[(square - FIRST_COLOUR) % worn.colours.length]);
        [rough, metallic] = [finish.rough, finish.metal];
        if (worn.finish === 'wood') {
          // Grain along the hole, wavering as it goes.
          const line = Math.sin((u * 13 + 0.5 * Math.sin(v * 5 + square)) * 2.2) * 0.5 + Math.sin((u * 31 + 0.7 * Math.sin(v * 3 + 2)) * 1.9) * 0.5;
          const grain = 0.88 + 0.17 * line;
          shown = shown.map((value) => Math.min(255, value * grain));
          rough += 0.12 * line;
        }
      }
      const at = (y * width + x) * 4;
      colour.set(shown.map(Math.round), at);
      surface.set([255, Math.round(rough * 255), Math.round(metallic * 255)], at);
    }
  }
  return { width, height, colour, surface };
};

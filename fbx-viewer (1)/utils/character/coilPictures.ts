import { GREY_AMONG } from './skinShaders';
import { steadyRandom } from './vectors';

/**
 * WHAT COILY HAIR IS MADE OF
 *
 * One picture that every style of coilyHair.ts wears, drawn strand by strand (`paintCoils` in skinPainter.ts). At its left
 * are narrow columns that repeat from top to bottom: a braid, a twist, a loc and so on, seen from the front. Beside them
 * is a column of square tiles of hair as it lies on the scalp, combed tight into what is braided. Its right half is two
 * columns of four more: mats of coils, and tufts of coils with their roots at the top.
 */

export const COILS_SIZE = 2048;
const COLUMN = COILS_SIZE / 16;
const TILE = COILS_SIZE / 4;

export type CoilColumn = 'braid' | 'twist' | 'loc' | 'laid';
const COLUMNS: readonly CoilColumn[] = ['braid', 'twist', 'loc', 'laid'];

/** A part of the picture: its left and right edge, and its top and bottom. Columns repeat, so a strip of them may run past the bottom. */
export type PicturePart = readonly [left: number, right: number, top: number, bottom: number];
export const columnPart = (column: CoilColumn): PicturePart => {
  const at = COLUMNS.indexOf(column) / 16;
  return [at, at + 1 / 16, 0, 1];
};
const tilePart = (tile: number): PicturePart => {
  const [left, top] = [0.5 + (tile % 2) / 4, Math.floor(tile / 2) / 4];
  return [left, left + 0.25, top, top + 0.25];
};
const scalpPart = (tile: number): PicturePart => [0.25, 0.5, tile / 4, (tile + 1) / 4];
/** Hair rooted all over a box of the scalp and drawn to its middle, seen from above. */
export const DRAWN_TO_MIDDLE: readonly PicturePart[] = [0, 1].map(scalpPart);
/** Hair combed from both sides back into a braid that runs down the middle, on and on. */
export const DRAWN_TO_ROW: PicturePart = scalpPart(2);
/** The fine short hairs along a hairline, with their roots at the top. */
export const FINE_HAIRS: PicturePart = scalpPart(3);
/** Mats of coils with ragged edges, one of coils from edge to edge, and tufts. */
export const MATS: readonly PicturePart[] = [0, 1, 2, 3, 4].map(tilePart);
export const FULL_MAT: PicturePart = tilePart(5);
export const TUFTS_OF_COILS: readonly PicturePart[] = [6, 7].map(tilePart);

/**
 * What is wound out of thick strands: how many, how often each comes back to where it was in the length of the column, how
 * far it goes to each side, how thick it is and how far it goes in and out, all in dots; in a braid it does so `twice` for
 * each time it goes from side to side. The picture is drawn from this, and the cords that wear it are shaped by it.
 */
export const WOUND = {
  braid: { turns: 7, strands: 3, across: 34, thick: 25, deep: 20, twice: true },
  twist: { turns: 12, strands: 2, across: 29, thick: 29, deep: 24, twice: false },
} as const;
/** From the middle of a column to the edge of what is drawn in it, in dots. */
export const COLUMN_HALF = 59;
export const COLUMN_DOTS = COLUMN;

/** How much longer than wide a column is before it repeats. */
export const COLUMN_LENGTH = COILS_SIZE / COLUMN;

/** A point of a strand; if it is one hair of something thicker, also which way that leans there, right and down, and how much light reaches it. */
/** From 0 to 1, slow at both ends. */
const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const smoothly = (share: number): number => {
  const held = Math.min(1, Math.max(0, share));
  return held * held * (3 - 2 * held);
};
type Point = readonly [x: number, y: number, height: number, right?: number, down?: number, open?: number];

/** Numbers to a corner: its place, how far across its strand it is, which way across is, how light it is, the edges it is cut off at, and which way what it is part of leans. */
export const STRAND_CORNER = 10;

/** Strands, as ribbons with their lowest pieces first. */
export interface StrandDrawing { corners: Float32Array; order: Uint32Array }

class Drawing {
  private readonly corners: number[] = [];
  private readonly heights: number[] = [];
  /** The left and right edge of the part drawn in. */
  private readonly edges: [number, number];

  constructor(edges: [number, number], corners: number[], heights: number[]) {
    this.edges = edges;
    this.corners = corners;
    this.heights = heights;
  }

  /** Draws a strand along some points, `half` as wide, thinning out to its ends if they are `loose`. */
  strand(points: readonly Point[], half: number, light: number, loose: boolean | 'rooted' = true): void {
    const { corners, heights, edges } = this;
    const last = points.length - 1;
    for (let at = 0; at <= last; at += 1) {
      const [x, y, height, right = 0, down = 0, open = 1] = points[at];
      const [before, after] = [points[Math.max(0, at - 1)], points[Math.min(last, at + 1)]];
      const [wx, wy] = [after[0] - before[0], after[1] - before[1]];
      const length = Math.hypot(wx, wy) || 1;
      const thin = loose === 'rooted' ? Math.min(1, 0.7 + (3 * at) / last) : loose ? Math.min(1, 0.25 + 4 * Math.min(at, last - at) / last) : 1;
      const [ax, ay] = [-wy / length, wx / length];
      // What lies lower gets less light.
      const lit = light * open * (0.32 + 0.68 * Math.min(1, Math.max(0, height)));
      for (const side of [-1, 1]) corners.push(x + ax * side * half * thin, y + ay * side * half * thin, side, ax, ay, lit, ...edges, right, down);
      if (at < last) heights.push((height + points[at + 1][2]) / 2, corners.length / STRAND_CORNER - 2);
    }
  }

  /** Fills a part with shade, for strands to lie on: as wide at each row as `halfAt` says. */
  ground(middle: number, top: number, bottom: number, halfAt: (y: number) => number, light: number): void {
    const rows = 40;
    for (let row = 0; row <= rows; row += 1) {
      const y = top + ((bottom - top) * row) / rows;
      const half = halfAt(y);
      for (const side of [-1, 1]) this.corners.push(middle + side * half, y, 0, 1, 0, light, ...this.edges, 0, 0);
      if (row < rows) this.heights.push(-1, this.corners.length / STRAND_CORNER - 2);
    }
  }
}

let drawn: StrandDrawing | null = null;

/** Every strand of the picture, drawn out once. Places are in dots from its top left. */
export const strandDrawing = (): StrandDrawing => {
  if (drawn) return drawn;
  const corners: number[] = [];
  const heights: number[] = [];
  const random = steadyRandom(90210);
  const spread = (by: number): number => (random() + random() - 1) * by;
  const round = 2 * Math.PI;

  /** A column that repeats: whatever crosses its top or bottom is drawn at the other end too. */
  const column = (name: CoilColumn, draw: (add: (points: Point[], half: number, light: number, loose?: boolean) => void, middle: number, into: Drawing) => void): void => {
    const left = COLUMNS.indexOf(name) * COLUMN;
    const into = new Drawing([left, left + COLUMN], corners, heights);
    draw((points, half, light, loose) => {
      let [low, high] = [Infinity, -Infinity];
      for (const [, y] of points) [low, high] = [Math.min(low, y), Math.max(high, y)];
      for (const by of [-COILS_SIZE, 0, COILS_SIZE]) {
        if (low + by < COILS_SIZE && high + by > 0) into.strand(points.map(([x, y, ...rest]) => [x, y + by, ...rest]), half, light, loose);
      }
    }, left + COLUMN / 2, into);
  };
  /** Hairs of thick strands that wind round each other: `turns` times down the column, the middle of each where `path` says. They are combed smooth, and round. */
  const wound = (turns: number, strands: number, hairs: number, thick: number, loose: number, path: (angle: number) => [x: number, height: number]) =>
    (add: (points: Point[], half: number, light: number, loose?: boolean) => void, middle: number, into: Drawing): void => {
      into.ground(middle, 0, COILS_SIZE, () => COLUMN / 2, 0.05);
      const steps = turns * 18;
      for (let strand = 0; strand < strands; strand += 1) {
        const at = (down: number) => path((down * turns + strand / strands) * round);
        for (let hair = 0; hair < hairs; hair += 1) {
          // Evenly from one side of the strand to the other, over the top of it.
          const about = (0.02 + 0.96 * ((hair + random()) / hairs)) * Math.PI;
          const light = 0.8 + 0.4 * random();
          const [wave, reach] = [random() * round, 0.06 + 0.06 * random()];
          const points = Array.from({ length: steps + 1 }, (_, step): Point => {
            const down = step / steps;
            const [[x, height], [x0, h0], [x1, h1]] = [at(down), at(down - 0.25 / steps), at(down + 0.25 / steps)];
            const run = (0.5 * COILS_SIZE) / steps;
            const long = Math.hypot(x1 - x0, run);
            // Along the strand, and across it.
            const [tx, ty] = [(x1 - x0) / long, run / long];
            const own = Math.min(Math.PI - 0.05, Math.max(0.05, about + reach * Math.sin(down * turns * round + wave)));
            const [aside, over] = [-Math.cos(own), Math.sin(own)];
            const rise = ((h1 - h0) * thick * 2.2) / long;
            const lean = (aside * 1.05) / Math.max(0.42, over);
            return [
              middle + x + ty * aside * thick, down * COILS_SIZE - tx * aside * thick, height + 0.3 * over,
              ty * lean - tx * rise, -tx * lean - ty * rise, (0.3 + 0.7 * over) * (0.35 + 0.65 * Math.min(1, Math.max(0, height * 1.35))),
            ];
          });
          add(points, 1.5 + 0.9 * random(), light, false);
        }
        // Short hairs that stand out of it.
        for (let hair = 0; hair < hairs * loose; hair += 1) {
          const from = random();
          const [x, height] = path((from * turns + strand / strands) * round);
          const [way, bend] = [random() * round, spread(1.6)];
          add(Array.from({ length: 7 }, (_, at): Point => [
            middle + x * 1.05 + Math.cos(way + bend * at / 6) * at * 4.5, from * COILS_SIZE + Math.sin(way + bend * at / 6) * at * 4.5, height + 0.2,
          ]), 1.1, 0.95);
        }
      }
    };
  for (const [name, { turns, strands, across, thick, deep, twice }] of Object.entries(WOUND)) {
    column(name as CoilColumn, wound(turns, strands, 46, thick, name === 'twist' ? 0.7 : 0.25, (angle) => [Math.sin(angle) * across, 0.5 + (0.5 * deep * (twice ? Math.sin(2 * angle) : Math.cos(angle))) / 24]));
  }
  column('loc', (add, middle, into) => {
    into.ground(middle, 0, COILS_SIZE, () => COLUMN / 2, 0.16);
    // Matted into lumps, that come round again at the end of the column.
    const lumps = Array.from({ length: 26 }, () => [2 + Math.floor(20 * random()), spread(0.13), random() * round] as const);
    const lump = (x: number, y: number): [height: number, right: number, down: number] => {
      let [height, right, down] = [0, 0, 0];
      for (const [turns, over, start] of lumps) {
        const along = (turns * round) / COILS_SIZE;
        const at = along * y + over * x + start;
        height += Math.sin(at);
        right -= over * Math.cos(at);
        down -= along * Math.cos(at);
      }
      return [0.5 + height * 0.075, right * 1.7, down * 1.7];
    };
    // Hairs that wander round it, and loops caught in it.
    const matted = (x: number, y: number, over: number): Point => {
      const [height, right, down] = lump(x, y);
      return [middle + x, y, 0.45 * over + 0.55 * height, right, down, 0.68 + 0.5 * height];
    };
    for (let hair = 0; hair < 620; hair += 1) {
      const [from, length, about, turn] = [random() * COILS_SIZE, 80 + 200 * random(), random() * round, 1.6 + spread(3)];
      const [wave, reach] = [random() * round, 2 + 6 * random()];
      add(Array.from({ length: 15 }, (_, at): Point => {
        const down = at / 14;
        const angle = about + (turn * down * length) / 150;
        return matted(Math.sin(angle) * 57 + Math.sin(down * 14 + wave) * reach, from + down * length, 0.5 + 0.42 * Math.cos(angle));
      }), 1.8 + 1.6 * random(), 0.7 + 0.7 * random());
    }
    for (let loop = 0; loop < 420; loop += 1) {
      const [x, y, size, start, height] = [spread(56), random() * COILS_SIZE, 4 + 9 * random(), random() * round, 0.7 + 0.3 * random()];
      add(Array.from({ length: 10 }, (_, at): Point => matted(x + Math.cos(start + at * 0.55) * size, y + Math.sin(start + at * 0.55) * size * 1.3, height)), 1.7, 0.85 + 0.6 * random());
    }
  });
  column('laid', (add, middle, into) => {
    into.ground(middle, 0, COILS_SIZE, () => COLUMN * 0.36, 0.42);
    for (let hair = 0; hair < 150; hair += 1) {
      const [x, wave, reach, height] = [spread(58), random() * round, 1 + 3 * random(), random()];
      const waves = 5 + Math.floor(random() * 9);
      add(Array.from({ length: 121 }, (_, at): Point => [middle + x + Math.sin((at / 120) * round * waves + wave) * reach, (at / 120) * COILS_SIZE, 0.4 + 0.6 * height]), 1.3 + 1.2 * random(), 0.65 + 0.55 * random(), false);
    }
  });
  // Hair on the scalp. Each hair is one of its own: some lighter, some lying over others, with skin between them where they are few.
  /** Draws a hair no farther than the top and bottom of its tile. */
  const within = (into: Drawing, top: number, points: readonly Point[], half: number, light: number, loose: boolean | 'rooted' = true): void => {
    let run: Point[] = [];
    const cut = (a: Point, b: Point, y: number): Point => a.map((value, axis) => (value ?? 0) + ((b[axis] ?? 0) - (value ?? 0)) * ((y - a[1]) / (b[1] - a[1]))) as unknown as Point;
    points.forEach((point, at) => {
      const inside = point[1] >= top && point[1] <= top + TILE;
      const before = points[at - 1];
      if (before && inside !== (before[1] >= top && before[1] <= top + TILE)) run.push(cut(before, point, Math.min(before[1], point[1]) < top ? top : top + TILE));
      if (inside) run.push(point);
      else if (run.length) {
        if (run.length > 1) into.strand(run, half, light, loose);
        run = [];
      }
    });
    if (run.length > 1) into.strand(run, half, light, loose);
  };
  /** So many places from 0 to 1, no two as far apart. */
  const unevenly = (count: number, by: number): number[] => Array.from({ length: count }, (_, at) => (at + 0.5 + spread(by * 0.6)) / count).sort((a, b) => a - b);
  /** The lock a place is in, of some whose edges are given and go round: which, its middle, and how far to a side of it the place is, -1 to 1. */
  const lockAt = (edges: readonly number[], place: number, whole: number): { own: number; middle: number; beside: number } => {
    const next = edges.findIndex((edge) => edge > place);
    const own = next < 0 ? 0 : next;
    const to = next < 0 ? edges[0] + whole : edges[own];
    const from = own ? edges[own - 1] : edges[edges.length - 1] - (next < 0 ? 0 : whole);
    const middle = (from + to) / 2;
    return { own, middle, beside: ((place - middle) * 2) / (to - from || 1) };
  };
  /** How round a lock is: some hardly stand out from those beside them. */
  const depth = (own: number): number => 0.3 + 0.6 * ((own * 0.7548) % 1);
  /** How light hairs are: most are dark, and a few catch the light. */
  const hairLight = (): number => 0.42 + 0.5 * random() + 0.7 * random() ** 6;
  for (const [left, , top] of DRAWN_TO_MIDDLE) {
    const [x0, y0] = [left * COILS_SIZE, top * COILS_SIZE];
    const into = new Drawing([x0, x0 + TILE], corners, heights);
    const [mx, my, reach] = [x0 + TILE / 2, y0 + TILE / 2, TILE / 2 - 3];
    into.ground(mx, my - reach * 0.3, my + reach * 0.3, (y) => Math.sqrt(Math.max(0, (reach * 0.3) ** 2 - (y - my) ** 2)), 0.12);
    // They are drawn together into locks before they get there, round and with shade between them.
    const locks = unevenly(30, 0.75).map((share) => share * round);
    for (let hair = 0; hair < 2300; hair += 1) {
      // From all over the box, but most from where it is seen: near its edges.
      const [x, y] = [2 * random() - 1, 2 * random() - 1].map((value) => Math.sign(value) * Math.abs(value) ** 0.62);
      const far = Math.hypot(x, y);
      if (far < 0.2) continue;
      const about = Math.atan2(y, x);
      // Some keep to no lock, and lie over the others.
      const stray = random() < 0.16;
      const { own, middle, beside: aside1 } = lockAt(locks, (about + round) % round, round);
      const beside = stray ? spread(0.6) : aside1;
      const off = stray ? spread(0.16) : (((middle - about + 3 * Math.PI) % round) - Math.PI);
      const [bend, wave, height, close] = [spread(stray ? 0.09 : 0.03), random() * round, random() + (stray ? 1 : 0), 0.3 + 0.35 * random()];
      const [tone, lift] = [0.8 + 0.4 * ((own * 0.618) % 1), 0.25 * ((own * 0.382) % 1)];
      const count = 14;
      const points = Array.from({ length: count + 1 }, (_, at): Point => {
        const gone = at / count;
        const out = far * (1 - gone) + 0.075 * gone;
        const gathered = smoothly((1 - out) * 1.5 + 0.12);
        const turn = about + off * close * gathered;
        const aside = Math.sin(gone * Math.PI) * bend + 0.005 * Math.sin(gone * 9 + wave);
        const over = Math.sqrt(1 - 0.9 * beside * beside);
        const lean = (depth(own) * beside * gathered) / Math.max(0.55, over);
        return [
          mx + (Math.cos(turn) * out - Math.sin(turn) * aside) * reach, my + (Math.sin(turn) * out + Math.cos(turn) * aside) * reach,
          0.25 + 0.2 * height + 0.25 * gone + (0.3 * over + lift) * gathered, -Math.sin(turn) * lean, Math.cos(turn) * lean, tone * mix(1, 0.45 + 0.55 * over, gathered),
        ];
      });
      within(into, y0, points, 0.9 + 0.9 * random(), hairLight(), 'rooted');
    }
  }
  {
    const [left, , top] = DRAWN_TO_ROW;
    const [x0, y0] = [left * COILS_SIZE, top * COILS_SIZE];
    const into = new Drawing([x0, x0 + TILE], corners, heights);
    const [mx, reach] = [x0 + TILE / 2, TILE / 2 - 3];
    into.ground(mx, y0, y0 + TILE, () => reach * 0.3, 0.12);
    const sides = [unevenly(11, 0.75), unevenly(11, 0.75)];
    for (let hair = 0; hair < 2600; hair += 1) {
      const [side, far, from] = [random() < 0.5 ? -1 : 1, 0.16 + 0.84 * random() ** 0.62, random() * TILE];
      const stray = random() < 0.16;
      const [slant, bend, height, wave] = [0.95 + (stray ? spread(0.35) : 0), spread(stray ? 0.07 : 0.025), random() + (stray ? 1 : 0), random() * round];
      // Locks, that go on from the bottom at the top again.
      const place = ((from + slant * far * reach) / TILE) % 1;
      const { own, middle, beside: aside } = lockAt(sides[side > 0 ? 0 : 1], place, 1);
      const beside = stray ? spread(0.6) : aside;
      const off = stray ? 0 : ((middle - place + 1.5) % 1) - 0.5;
      const number = own + (side > 0 ? 0 : 20);
      const [tone, lift] = [0.8 + 0.4 * ((number * 0.618) % 1), 0.25 * ((number * 0.382) % 1)];
      const points = Array.from({ length: 15 }, (_, at): Point => {
        const gone = at / 14;
        const out = far * (1 - gone) + 0.05 * gone;
        const gathered = smoothly((1 - out) * 1.5 + 0.12);
        const over = Math.sqrt(1 - 0.9 * beside * beside);
        const lean = (depth(number) * beside * gathered) / Math.max(0.55, over);
        const down = from + slant * (far - out) * reach + off * TILE * 0.5 * gathered + 0.005 * reach * Math.sin(gone * 9 + wave);
        return [mx + side * (out + Math.sin(gone * Math.PI) * bend) * reach, down, 0.25 + 0.2 * height + 0.25 * gone + (0.3 * over + lift) * gathered, side * lean * 0.7, lean * 0.7, tone * mix(1, 0.45 + 0.55 * over, gathered)];
      });
      const [half, light] = [0.9 + 0.9 * random(), hairLight()];
      // It repeats from top to bottom.
      for (const by of [TILE, 0, -TILE]) within(into, y0, points.map(([x, y, ...rest]) => [x, y0 + y + by, ...rest]), half, light, 'rooted');
    }
  }
  {
    const [left, , top] = FINE_HAIRS;
    const [x0, y0] = [left * COILS_SIZE, top * COILS_SIZE];
    const into = new Drawing([x0, x0 + TILE], corners, heights);
    for (let hair = 0; hair < 44; hair += 1) {
      const [x, start, length, lean, curl] = [spread(0.36) - 0.1, 0.03 + 0.6 * random(), 0.25 + 0.4 * random(), 0.25 + spread(0.3), 0.5 + spread(0.7)];
      const points = Array.from({ length: 13 }, (_, at): Point => {
        const gone = at / 12;
        return [x0 + (0.5 + x + (lean * gone + curl * 0.3 * gone * gone) * length) * TILE, y0 + (start + length * gone * (1 - 0.25 * gone)) * TILE, 0.7];
      });
      within(into, y0, points, 0.8 + 0.5 * random(), 0.8 + 0.3 * random());
    }
  }
  /** One coil: a spring of so many turns whose axis runs along some points, seen partly from its end, so that it loops. */
  const coil = (axis: readonly Point[], turns: number, wide: number, tipped: number, start = random() * round, deep = 0.14): Point[] => {
    const count = Math.max(6, Math.round(turns * 10));
    return Array.from({ length: count + 1 }, (_, at): Point => {
      const down = (at / count) * (axis.length - 1);
      const before = Math.min(axis.length - 2, Math.floor(down));
      const [a, b] = [axis[before], axis[before + 1]];
      const by = down - before;
      const [wx, wy] = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(wx, wy) || 1;
      const angle = start + (at / count) * turns * round;
      const grown = Math.min(1, 0.3 + (3 * at) / count) * wide;
      const [across, along] = [Math.cos(angle) * grown, Math.sin(angle) * grown * tipped];
      return [
        a[0] + wx * by - (wy / length) * across + (wx / length) * along,
        a[1] + wy * by + (wx / length) * across + (wy / length) * along,
        a[2] + (b[2] - a[2]) * by + Math.sin(angle) * deep,
      ];
    });
  };
  /** A lock of hairs that wind together into one spring. */
  const springs = (into: Drawing, held: (points: Point[]) => Point[], axis: readonly Point[], length: number, wide: number, tipped: number): void => {
    const [start, light] = [random() * round, 0.62 + 0.6 * random()];
    const turns = length / (wide * (0.75 + 0.4 * random()));
    for (let hair = 0; hair < 5; hair += 1) {
      into.strand(held(coil(axis, turns, wide * (0.84 + 0.32 * random()), tipped, start + spread(0.55), 0.34)), 2.2 + 1.5 * random(), light * (0.8 + 0.4 * random()));
    }
  };
  for (const [tile, [left, , top]] of [...MATS, FULL_MAT, ...TUFTS_OF_COILS].entries()) {
    const [x0, y0] = [left * COILS_SIZE, top * COILS_SIZE];
    const into = new Drawing([x0, x0 + TILE], corners, heights);
    const [mx, my] = [x0 + TILE / 2, y0 + TILE / 2];
    const tuft = tile > MATS.length;
    const full = tile === MATS.length;
    // Coils stay clear of the tile's top and bottom, or they would show in the next.
    const held = (points: Point[]): Point[] => points.map(([x, y, height]) => [x, Math.min(y0 + TILE - 5, Math.max(y0 + 5, y)), height]);
    if (tuft) {
      into.ground(mx, y0 + 4, y0 + TILE * 0.42, (y) => TILE * 0.15 * Math.max(0, 1 - ((y - y0) / (TILE * 0.42)) ** 2), 0.3);
      for (let lock = 0; lock < 17; lock += 1) {
        const [lean, length, bend, height] = [spread(0.62), TILE * (0.45 + 0.45 * random()), spread(0.5), 0.3 + 0.6 * random()];
        const axis = Array.from({ length: 5 }, (_, at): Point => {
          const down = (at / 4) * length;
          return [mx + lean * 60 + Math.sin(lean + bend * (at / 4)) * down * 0.62, y0 + 12 + down, height];
        });
        springs(into, held, axis, length, 17 + 15 * random(), 0.75);
      }
      continue;
    }
    const ragged = [spread(0.05), spread(0.05), random() * round, random() * round];
    const edge = (angle: number): number => 0.33 + ragged[0] * Math.sin(3 * angle + ragged[2]) + ragged[1] * Math.sin(5 * angle + ragged[3]);
    if (full) into.ground(mx, y0, y0 + TILE, () => TILE / 2, 0.13);
    else into.ground(mx, my - TILE * 0.27, my + TILE * 0.27, (y) => TILE * 0.6 * edge(y * 0.02) * Math.sqrt(Math.max(0, 1 - ((y - my) / (TILE * 0.27)) ** 2)), 0.13);
    // Fine coils in the shade, and locks of them winding together over those.
    const [fine, locks] = full ? [150, 74] : [90, 46];
    for (let one = 0; one < fine + locks; one += 1) {
      const about = random() * round;
      const far = Math.sqrt(random()) * (full ? 0.72 : edge(about)) * TILE;
      const [x, y] = [mx + Math.cos(about) * far, my + Math.sin(about) * far];
      if (full && (Math.abs(x - mx) > TILE / 2 || Math.abs(y - my) > TILE / 2)) continue;
      const lock = one >= fine;
      const [way, length, bend, height] = [random() * round, (lock ? 80 : 40) + 80 * random(), spread(1.4), lock ? 0.38 + 0.5 * random() : 0.1 + 0.3 * random()];
      const axis = [-0.5, -0.17, 0.17, 0.5].map((at): Point => [x + Math.cos(way + bend * at) * length * at, y + Math.sin(way + bend * at) * length * at, height]);
      if (lock) springs(into, held, axis, length, 18 + 20 * random(), 0.55 + 0.45 * random());
      else into.strand(held(coil(axis, length / (17 + 12 * random()), 11 + 14 * random(), 0.5 + 0.6 * random())), 2.4 + 1.6 * random(), 0.6 + 0.65 * random());
    }
  }

  // The lowest pieces first, so that the higher ones are drawn over them.
  const pieces = heights.length / 2;
  const order = Uint32Array.from({ length: pieces }, (_, at) => at).sort((a, b) => heights[a * 2] - heights[b * 2]);
  const triangles = new Uint32Array(pieces * 6);
  order.forEach((piece, at) => {
    const first = heights[piece * 2 + 1];
    triangles.set([first, first + 1, first + 2, first + 1, first + 3, first + 2], at * 6);
  });
  drawn = { corners: Float32Array.from(corners), order: triangles };
  return drawn;
};

export const STRANDS_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec2 uv;
in vec4 strand;
in vec2 edges;
in vec2 leaning;
uniform float size;
out vec2 vAcross;
out vec2 vLeaning;
out float vLean;
out float vLight;
flat out vec2 vEdges;
void main() {
  gl_Position = vec4(uv.x / size * 2.0 - 1.0, 1.0 - uv.y / size * 2.0, 0.0, 1.0);
  vLean = strand.x;
  vAcross = strand.yz;
  vLight = strand.w;
  vEdges = edges;
  vLeaning = leaning;
}`;

export const STRANDS_DRAWN_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vAcross;
in float vLean;
in float vLight;
in vec2 vLeaning;
flat in vec2 vEdges;
uniform vec3 colour;
${GREY_AMONG}/** 0 its colour, 1 which way it faces, 2 how much is there. */
uniform float kind;
out vec4 result;
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  if (gl_FragCoord.x < vEdges.x || gl_FragCoord.x > vEdges.y) discard;
  float edge = 1.0 - smoothstep(0.6, 1.0, abs(vLean));
  // Each strand has a light of its own, which tells it from the others.
  if (kind < 0.5) result = vec4(toSrgb(colour * greyOr(fract(vLight * 41.0)) * vLight * (1.12 - 0.3 * abs(vLean))), edge);
  else if (kind < 1.5) result = vec4(normalize(vec3(vec2(vAcross.x, -vAcross.y) * vLean * (dot(vLeaning, vLeaning) > 0.0 ? 0.62 : 0.85) + vec2(vLeaning.x, -vLeaning.y), 1.0)) * 0.5 + 0.5, edge);
  else result = vec4(1.0, 1.0, 1.0, edge);
}`;

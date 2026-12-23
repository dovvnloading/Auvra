import { vertexNormals } from '../surface';
import type { Vector } from '../vectors';
import { bodyMapOf } from './bodyMap';
import type { OwnCloth } from './cutting';
import { SurfaceFinder } from './finder';
import { cutSheets, type Sheet } from './grids';
import type { TailorsKit } from './layers';

/**
 * What is worn round the neck: scarves, snoods, ties and bow ties. Each is drawn on the kit's own body as it lies there,
 * folds and all, goes along with the skin under it to any other body, and is then laid on what is worn there. Lengths
 * are decimetres.
 */

/** A sheet, and how it finds its place on a body: round the neck, hanging down the front, tight round the collar, or as stiff as it is. */
interface Laid extends Sheet {
  way: 'round' | 'hung' | 'tight' | 'stiff';
  /** Its upper end is inside the ring the first sheet is. */
  inRing?: boolean;
}

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const smooth = (value: number, from: number, to: number): number => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};
const power = (value: number, by: number): number => Math.sign(value) * Math.abs(value) ** by;
/** Cloth folded over and over: round on top, sharp between; one fold for each whole number. */
const fold = (at: number): number => Math.abs(Math.sin(Math.PI * at)) ** 0.75;

/** The middle of the neck, from front to back. */
const MIDDLE = 0.17;

/** A value in front, at the sides and behind. */
type Round = readonly [front: number, side: number, back: number];
const roundAt = ([front, side, back]: Round, way: number): number => {
  const ahead = Math.cos(way);
  return side + ((front - back) / 2) * ahead + ((front + back) / 2 - side) * ahead * ahead;
};

interface Wrap {
  /** How far from the middle of the neck its inside is, how thick it is there, and from which height to which it goes. */
  inner: Round;
  thick: Round;
  low: Round;
  high: Round;
  /** How much farther out it lies below than above. */
  spread: Round;
  /** How many folds it has across it, and how deep they are. */
  folds: number;
  deep: number;
}

const WRAP_COLUMNS = 104;
const WRAP_ROWS = 64;
/** The vertices of a scarf or a snood that are its ring: its first. */
export const WRAP_VERTICES = WRAP_COLUMNS * WRAP_ROWS;

/** Cloth gathered into a thick ring round the neck: up the outside, over the top and down the inside. */
const wrapped = ({ inner, thick, low, high, spread, folds, deep }: Wrap): Laid => {
  const places = new Float32Array(WRAP_COLUMNS * WRAP_ROWS * 3);
  const hangsFrom = new Float32Array(places.length);
  let across = 0;
  let round = 0;
  for (let column = 0; column < WRAP_COLUMNS; column += 1) {
    const way = (column / WRAP_COLUMNS) * Math.PI * 2;
    const [half, from, to] = [roundAt(thick, way) / 2, roundAt(low, way), roundAt(high, way)];
    const [middle, height] = [roundAt(inner, way) + half, (from + to) / 2];
    // Its outline, and places on that as far apart as each other.
    const line = Array.from({ length: 221 }, (_, at): [number, number] => {
      const turn = ((-72 + (at / 220) * 322) * Math.PI) / 180;
      const up = power(Math.sin(turn), 0.78);
      return [middle + half * power(Math.cos(turn), 0.78) + roundAt(spread, way) * (0.5 - up / 2) ** 1.4 * (0.6 + 0.4 * Math.cos(turn)), height + ((to - from) / 2) * up];
    });
    const along = [0];
    for (let at = 1; at < line.length; at += 1) along.push(along[at - 1] + Math.hypot(line[at][0] - line[at - 1][0], line[at][1] - line[at - 1][1]));
    const whole = along[along.length - 1];
    across = Math.max(across, whole);
    if (column) round += middle * ((Math.PI * 2) / WRAP_COLUMNS);
    let one = 1;
    for (let row = 0; row < WRAP_ROWS; row += 1) {
      const share = row / (WRAP_ROWS - 1);
      while (one < line.length - 1 && along[one] < share * whole) one += 1;
      const part = (share * whole - along[one - 1]) / (along[one] - along[one - 1] || 1);
      const [a, b] = [line[one - 1], line[one]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(dx, dy) || 1;
      // Its folds run round it, slipping up on one side and down on the other as cloth does that was wound on.
      const main = folds * share + (way / (Math.PI * 2)) * 2 + 0.34 * Math.sin(way * 2 + 0.7) + 0.2 * Math.sin(way * 3 + share * 5);
      const small = folds * 2.1 * share - (way / (Math.PI * 2)) * 3 + 0.4 * Math.sin(way + 2.1) + 0.3 * Math.sin(way * 4 + share * 7);
      const shown = 1 - smooth(share, 0.62, 0.8) * 0.75;
      const out = deep * shown * ((fold(main) - 0.55) * (0.8 + 0.2 * Math.sin(way * 2 + share * 4)) + (fold(small) - 0.55) * 0.3 * (0.5 + 0.5 * Math.sin(way * 3 + 1 + share * 9)));
      const [far, up] = [a[0] + dx * part + (dy / length) * out, a[1] + dy * part - (dx / length) * out];
      const place: Vector = [Math.sin(way) * far, up, MIDDLE + Math.cos(way) * far];
      const at = (row * WRAP_COLUMNS + column) * 3;
      places.set(place, at);
      // It lies on the shoulders, and does not go with the jaw.
      hangsFrom.set([place[0], Math.min(place[1], 5.75), place[2]], at);
    }
  }
  const back = WRAP_COLUMNS / 2;
  return {
    way: 'round', columns: WRAP_COLUMNS, rows: WRAP_ROWS, round: true, apart: [back], piece: () => 'back', places, hangsFrom,
    // A scarf's length runs down its flat cloth, so its two ends and what goes round are woven alike.
    flat: (column, row) => [(row / (WRAP_ROWS - 1)) * across, ((column < back ? column + WRAP_COLUMNS : column) / WRAP_COLUMNS) * round],
    rim: () => 'neck',
  };
};

interface End {
  /** 1 on the left, -1 on the right; where its middle is above and below. */
  from: number;
  to: number;
  high: number;
  low: number;
  /** How wide it is gathered above and lying flat below. */
  tight: number;
  wide: number;
  /** How long its fringe is. */
  fringe: number;
  /** How far it lies off what is under it. */
  off: number;
  seed: number;
}

/** So far down its ring lets go of an end. */
const OUT_OF_RING = 0.7;
const TASSELS = 19;
const TASSEL_COLUMNS = 3;
const FRINGE_ROWS = 5;
const END_ROWS = 34;

/** An end of a scarf hanging down the front, with its fringe. */
const hanging = ({ from, to, high, low, tight, wide, fringe, off, seed }: End): Laid => {
  const fringed = fringe > 0.02 ? FRINGE_ROWS : 0;
  const columns = TASSELS * TASSEL_COLUMNS;
  const rows = END_ROWS + fringed;
  const gap = fringed ? 0.16 / TASSELS : 0;
  const own = (1 - gap * (TASSELS - 1)) / TASSELS;
  const shares = Array.from({ length: columns }, (_, column) => {
    const [tassel, part] = [Math.floor(column / TASSEL_COLUMNS), column % TASSEL_COLUMNS];
    return fringed ? tassel * (own + gap) + (part / (TASSEL_COLUMNS - 1)) * own : column / (columns - 1);
  });
  const places = new Float32Array(columns * rows * 3);
  const long = high - low;
  for (let row = 0; row < rows; row += 1) {
    const down = row >= fringed ? 1 - (row - fringed) / (END_ROWS - 1) : 1 + ((fringed - row) / fringed) * (fringe / long);
    const width = mix(tight, wide, smooth(down, 0, 0.55));
    const middle = mix(from, to, Math.min(1, down) ** 0.8);
    shares.forEach((share, column) => {
      const at = (row * columns + column) * 3;
      let x = middle + (share - 0.5) * width;
      let z = 0;
      if (down > 1) {
        // Each tassel is bound together where it begins, spreads a little at its end, and hangs as it likes.
        const [tassel, part] = [Math.floor(column / TASSEL_COLUMNS), (column % TASSEL_COLUMNS) / (TASSEL_COLUMNS - 1) - 0.5];
        const far = ((down - 1) * long) / fringe;
        const centre = middle + (tassel * (own + gap) + own / 2 - 0.5) * width;
        x = centre + part * own * width * mix(0.42, 0.8, far) + Math.sin(tassel * 5.1 + seed) * 0.02 * far;
        z = (0.25 - part * part) * 0.11 + Math.sin(tassel * 3.7 + seed * 2) * 0.02 * far;
      } else {
        const folds = fold(share * 2.6 + 0.3 * Math.sin(down * 3 + seed) + seed * 0.37) + 0.35 * fold(share * 6.1 - down * 0.8 + seed);
        z = folds * mix(0.1, 0.03, smooth(down, 0.1, 0.8));
      }
      // Within the ring there is no room for folds.
      places.set([x, high - down * long - 0.03 * Math.sin(share * 5 + seed) * down, (z + off) * smooth(down * long, 0.32, 0.75)], at);
    });
  }
  return {
    way: 'hung', inRing: true, columns, rows, places, piece: () => (from > 0 ? 'left front' : 'right front'),
    free: (column, row) => high - places[(row * columns + column) * 3 + 1] - OUT_OF_RING,
    flat: (column, row) => [shares[column] * wide, row >= fringed ? (1 - (row - fringed) / (END_ROWS - 1)) * long : long + ((fringed - row) / fringed) * fringe],
    gone: (column, row) => fringed > 0 && row < fringed && column % TASSEL_COLUMNS === TASSEL_COLUMNS - 1,
    rim: (_, row, up) => (fringed && row < fringed ? 'cuff' : fringed && row === fringed && !up ? 'cuff' : up ? 'front' : row ? 'neck' : 'hem'),
  };
};

/** How far a body reaches from the middle of the neck, a way round and at a height. */
const reachOf = (kit: TailorsKit, positions: Float32Array): ((way: number, height: number) => number) => {
  const { triangles } = bodyMapOf(kit);
  const base = kit.basePositions;
  const near: number[] = [];
  for (let at = 0; at < triangles.length; at += 3) if (base[triangles[at] * 3 + 1] > 4.2) near.push(triangles[at] * 3, triangles[at + 1] * 3, triangles[at + 2] * 3);
  return (way, height) => {
    const [sin, cos] = [Math.sin(way), Math.cos(way)];
    let far = 0;
    for (let at = 0; at < near.length; at += 3) {
      const [a, b, c] = [near[at], near[at + 1], near[at + 2]];
      const [ay, by, cy] = [positions[a + 1] - height, positions[b + 1] - height, positions[c + 1] - height];
      if ((ay > 0 && by > 0 && cy > 0) || (ay < 0 && by < 0 && cy < 0)) continue;
      // Where the level through it crosses its sides, and that line the way that is asked for.
      const ends: [number, number][] = [];
      for (const [p, q, py, qy] of [[a, b, ay, by], [b, c, by, cy], [c, a, cy, ay]]) {
        if (py * qy >= 0) continue;
        const share = py / (py - qy);
        const [x, z] = [positions[p] + (positions[q] - positions[p]) * share, positions[p + 2] + (positions[q + 2] - positions[p + 2]) * share - MIDDLE];
        ends.push([x * sin + z * cos, x * cos - z * sin]);
      }
      if (ends.length < 2 || ends[0][1] * ends[1][1] > 0) continue;
      const share = ends[0][1] / (ends[0][1] - ends[1][1] || 1);
      far = Math.max(far, ends[0][0] + (ends[1][0] - ends[0][0]) * share);
    }
    return far;
  };
};

const CELL = 0.06;
const [WIDE_CELLS, HIGH_CELLS] = [70, 140];

/** How far forward a body comes, by how far across and how high. */
const frontOf = (kit: TailorsKit, positions: Float32Array): ((x: number, y: number) => number) => {
  const { triangles, arm } = bodyMapOf(kit);
  // What is under the chin is no part of its front.
  const held: number[][] = [];
  let high = -Infinity;
  for (let at = 0; at < triangles.length; at += 3) {
    const on = [triangles[at], triangles[at + 1], triangles[at + 2]];
    if (on.some((vertex) => Math.abs(arm[vertex]) > 0.6 || kit.basePositions[vertex * 3 + 1] > 5.7)) continue;
    held.push(on);
    for (const vertex of on) high = Math.max(high, positions[vertex * 3 + 1]);
  }
  const [left, low] = [(-WIDE_CELLS / 2) * CELL, high - (HIGH_CELLS - 2) * CELL];
  const depth = new Float32Array(WIDE_CELLS * HIGH_CELLS).fill(-9);
  for (const on of held) {
    const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = on.map((vertex) => [(positions[vertex * 3] - left) / CELL, (positions[vertex * 3 + 1] - low) / CELL, positions[vertex * 3 + 2]]);
    const whole = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (whole <= 1e-9) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(HIGH_CELLS - 1, Math.max(ay, by, cy)); y += 1) {
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(WIDE_CELLS - 1, Math.max(ax, bx, cx)); x += 1) {
        const ofB = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / whole;
        const ofC = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / whole;
        if (ofB < -0.01 || ofC < -0.01 || ofB + ofC > 1.01) continue;
        const cell = y * WIDE_CELLS + x;
        depth[cell] = Math.max(depth[cell], az + (bz - az) * ofB + (cz - az) * ofC);
      }
    }
  }
  return (x, y) => {
    const [over, up] = [Math.max(0, Math.min(WIDE_CELLS - 1.001, (x - left) / CELL)), Math.max(0, Math.min(HIGH_CELLS - 1.001, (y - low) / CELL))];
    const [column, row] = [Math.floor(over), Math.floor(up)];
    let [sum, share] = [0, 0];
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const value = depth[(row + dy) * WIDE_CELLS + column + dx];
      const part = (dx ? over - column : 1 - over + column) * (dy ? up - row : 1 - up + row);
      if (value < -8) continue;
      sum += value * part;
      share += part;
    }
    return share > 1e-6 ? sum / share : 0;
  };
};

/** Evens out what each vertex of a sheet has of something, three numbers each, with those beside it. */
const evened = (values: Float32Array, { columns, rows, round }: Sheet, times: number): Float32Array => {
  let now = values;
  for (let time = 0; time < times; time += 1) {
    const next = new Float32Array(now.length);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const at = (row * columns + column) * 3;
        const before = column ? at - 3 : round ? at + (columns - 1) * 3 : at;
        const after = column < columns - 1 ? at + 3 : round ? at - (columns - 1) * 3 : at;
        const [below, above] = [row ? at - columns * 3 : at, row < rows - 1 ? at + columns * 3 : at];
        for (let axis = 0; axis < 3; axis += 1) next[at + axis] = (now[at + axis] + now[before + axis] + now[after + axis] + now[below + axis] + now[above + axis]) / 5;
      }
    }
    now = next;
  }
  return now;
};

/** Cloth that leaves what it hangs from comes back to it by so much for each decimetre down. */
const LEANS = 0.1;

/** Sheets drawn on the kit's own body as one piece of clothing, so far off what it is worn on. */
const laidOn = (sheets: readonly Laid[], off: number): OwnCloth => (kit) => {
  const base = kit.basePositions;
  const { triangles } = bodyMapOf(kit);
  const near = triangles.filter((_, at) => base[triangles[at - (at % 3)] * 3 + 1] > 3);

  /** Puts sheets where they belong on a body, from where they are when they have only gone along with its skin. */
  const settle = (places: readonly Float32Array[], positions: Float32Array): Float32Array[] => {
    const front = frontOf(kit, positions);
    const reach = reachOf(kit, positions);
    const normals = vertexNormals(kit.body, positions, kit.bodyVertexCount);
    const finder = new SurfaceFinder(positions, near, 0.3);
    /** The middle of the ring in front, once that lies where it does. */
    let [ringUp, ringOut] = [0, -9];
    return places.map((from, index) => {
      const sheet = sheets[index];
      const { columns, rows, way } = sheet;
      const out = from.slice();
      if (way === 'tight') {
        const far = Float32Array.from({ length: columns }, (_, column) => Math.max(...[0, rows - 1].map((row) => {
          const at = (row * columns + column) * 3;
          return reach(Math.atan2(out[at], out[at + 2] - MIDDLE), out[at + 1]);
        })));
        for (let round = 0; round < 4; round += 1) {
          const before = far.slice();
          for (let column = 0; column < columns; column += 1) far[column] = Math.max(far[column], (before[(column + 1) % columns] + before[(column + columns - 1) % columns]) / 2);
        }
        for (let vertex = 0; vertex < columns * rows; vertex += 1) {
          const at = vertex * 3;
          const turn = Math.atan2(out[at], out[at + 2] - MIDDLE);
          const own = far[vertex % columns] + 0.006;
          [out[at], out[at + 2]] = [Math.sin(turn) * own, MIDDLE + Math.cos(turn) * own];
        }
        return out;
      }
      if (way === 'hung') {
        // Down from its upper end it lies on what is under it, and where that falls away it hangs.
        const own = sheet.places;
        for (let column = 0; column < columns; column += 1) {
          let last = -9;
          let above = 0;
          const lift = sheet.inRing ? ringUp - out[((rows - 1) * columns + column) * 3 + 1] : 0;
          for (let row = rows - 1; row >= 0; row -= 1) {
            const at = (row * columns + column) * 3;
            out[at + 1] += lift * (row / (rows - 1)) ** 2;
            const rests = front(out[at], out[at + 1]) + off;
            last = Math.max(rests, row === rows - 1 ? (sheet.inRing ? ringOut : -9) : last - LEANS * (above - out[at + 1]));
            above = out[at + 1];
            out[at + 2] = last;
          }
        }
        const level = evened(out, sheet, 3);
        for (let vertex = 0; vertex < columns * rows; vertex += 1) out[vertex * 3 + 2] = Math.max(out[vertex * 3 + 2], level[vertex * 3 + 2]) + own[vertex * 3 + 2];
        return out;
      }
      if (way === 'stiff') {
        const middle = out.reduce((sum, value, at) => (at % 3 === 1 ? sum + value : sum), 0) / (columns * rows);
        const rests = Math.max(...[[0, 0], [0.1, 0], [-0.1, 0], [0, -0.2]].map(([x, y]) => front(x, middle + y)));
        for (let vertex = 0; vertex < columns * rows; vertex += 1) out[vertex * 3 + 2] = rests + off + sheet.places[vertex * 3 + 2];
        return out;
      }
      for (let round = 0; round < 3; round += 1) {
        const pushed = new Float32Array(out.length);
        let most = 0;
        for (let vertex = 0; vertex < columns * rows; vertex += 1) {
          const at = vertex * 3;
          if (!finder.find(out[at], out[at + 1], out[at + 2], 0.5)) continue;
          const { triangle, shares } = finder.found;
          const way3 = [0, 0, 0];
          const place = [0, 0, 0];
          for (let corner = 0; corner < 3; corner += 1) {
            const on = near[triangle * 3 + corner] * 3;
            for (let axis = 0; axis < 3; axis += 1) {
              way3[axis] += shares[corner] * normals[on + axis];
              place[axis] += shares[corner] * positions[on + axis];
            }
          }
          const length = Math.hypot(...way3) || 1;
          const gap = way3.reduce((sum, value, axis) => sum + (value / length) * (out[at + axis] - place[axis]), 0);
          if (gap >= off) continue;
          most = Math.max(most, off - gap);
          for (let axis = 0; axis < 3; axis += 1) pushed[at + axis] = (way3[axis] / length) * (off - gap);
        }
        if (most < 0.004) break;
        // What is pushed out takes the cloth round it along.
        const along = evened(pushed, sheet, 10);
        for (let at = 0; at < out.length; at += 1) out[at] += Math.abs(along[at]) > Math.abs(pushed[at]) ? along[at] : pushed[at];
      }
      const ahead = Array.from({ length: rows }, (_, row) => row * columns * 3);
      [ringUp, ringOut] = [1, 2].map((axis) => ahead.reduce((sum, at) => sum + out[at + axis], 0) / rows);
      return out;
    });
  };

  /** What is stiff hangs from one place, so it stays as it is however the neck turns. */
  const collarbone = ({ columns, rows }: Sheet): Float32Array => Float32Array.from({ length: columns * rows * 3 }, (_, at) => [0, 5.25, 0.95][at % 3]);
  const own = settle(sheets.map(({ places }) => Float32Array.from(places)), base);
  const cut = cutSheets(kit, sheets.map((sheet, index) => ({ ...sheet, places: own[index], hangsFrom: sheet.hangsFrom ?? (sheet.way === 'stiff' ? collarbone(sheet) : own[index]) })));
  return {
    cut,
    hides: [],
    puts: (positions) => {
      const { on, shares } = cut.mesh;
      let first = 0;
      const places = sheets.map((sheet) => {
        const count = sheet.columns * sheet.rows;
        // As far as the skin under each part of it has gone, evened out.
        const gone = new Float32Array(count * 3);
        for (let vertex = 0; vertex < count; vertex += 1) {
          for (let one = 0; one < 3; one += 1) {
            const at = (first + vertex) * 3 + one;
            for (let axis = 0; axis < 3; axis += 1) gone[vertex * 3 + axis] += shares[at] * (positions[on[at] * 3 + axis] - base[on[at] * 3 + axis]);
          }
        }
        first += count;
        if (sheet.way === 'stiff') {
          const mean = [0, 1, 2].map((axis) => gone.reduce((sum, value, at) => (at % 3 === axis ? sum + value : sum), 0) / count);
          for (let at = 0; at < gone.length; at += 1) gone[at] = mean[at % 3];
        }
        const evenly = sheet.way === 'stiff' ? gone : evened(gone, sheet, 40);
        return Float32Array.from(sheet.places, (value, at) => value + evenly[at]);
      });
      return Float32Array.from(settle(places, positions).flatMap((each) => [...each]));
    },
  };
};

/** How a scarf is worn, each 0 to 1. */
export interface ScarfShape { loose: number; high: number; long: number; fringe: number }

const ringOf = (loose: number, high: number, folds: number): Wrap => {
  const low: Round = [mix(5.42, 5.0, loose), mix(5.86, 5.8, loose), mix(5.66, 5.52, loose)];
  const top: Round = [mix(5.85, 6.12, high) - 0.12 * loose, mix(6.2, 6.6, high) - 0.08 * loose, mix(6.25, 6.75, high) - 0.08 * loose];
  return {
    inner: [mix(0.54, 0.68, loose), mix(0.48, 0.58, loose), mix(0.42, 0.48, loose)],
    thick: [mix(0.4, 0.5, loose), mix(0.26, 0.4, loose), mix(0.26, 0.38, loose)],
    low, high: top, spread: [mix(0.18, 0.4, loose), mix(0.16, 0.3, loose), 0.1],
    folds, deep: mix(0.11, 0.17, loose),
  };
};

/** A scarf wound once round the neck with both ends down in front. */
export const scarf = ({ loose, high, long, fringe }: ScarfShape, off: number): OwnCloth => {
  const ring = ringOf(loose, high, 7);
  const end = { high: roundAt(ring.low, 0) + 0.12, tight: 0.46, wide: 0.86, fringe: fringe * 0.7, off: 0 };
  const low = mix(4.3, 0.2, long);
  return laidOn([
    wrapped(ring),
    hanging({ ...end, from: -0.12, to: -0.34, low: low + 0.6 * (0.3 + long), seed: 2.3 }),
    hanging({ ...end, from: 0.14, to: 0.36, low, off: 0.07, seed: 0.6 }),
  ], off);
};

/** A ring of knitted cloth. */
export const snood = ({ loose, high }: Pick<ScarfShape, 'loose' | 'high'>, off: number): OwnCloth => laidOn([wrapped(ringOf(mix(0.25, 1, loose), high, 4.4))], off);

const BAND_COLUMNS = 72;
const BAND_ROWS = 4;
/** The band is the first of a tie's sheets. */
export const BAND_VERTICES = BAND_COLUMNS * BAND_ROWS;

/** The band a tie is tied in, round under the collar and down to the knot. */
const band = (knot: number): Laid => {
  const rows = BAND_ROWS;
  const places = new Float32Array(BAND_VERTICES * 3);
  const heights: Round = [knot + 0.1, 6.06, 6.02];
  for (let column = 0; column < BAND_COLUMNS; column += 1) {
    const way = (column / BAND_COLUMNS) * Math.PI * 2;
    const middle = roundAt(heights, way);
    for (let row = 0; row < rows; row += 1) places.set([Math.sin(way) * 0.6, middle + (row / (rows - 1) - 0.5) * 0.12, MIDDLE + Math.cos(way) * 0.6], (row * BAND_COLUMNS + column) * 3);
  }
  const back = BAND_COLUMNS / 2;
  return {
    way: 'tight', columns: BAND_COLUMNS, rows, round: true, apart: [back], places, piece: () => 'back',
    flat: (column, row) => [((column < back ? column + BAND_COLUMNS : column) / BAND_COLUMNS) * 4, -(row / (rows - 1)) * 0.12],
    rim: () => 'neck',
  };
};

/** A sheet given by where each of its places is, from 0 to 1 across to the left and from its lower edge up. */
const sheetOf = (columns: number, rows: number, at: (across: number, up: number) => Vector, more: Pick<Laid, 'way' | 'piece' | 'free'> & { flat: (across: number, up: number) => readonly [number, number] }): Laid => {
  const places = new Float32Array(columns * rows * 3);
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) places.set(at(column / (columns - 1), row / (rows - 1)), (row * columns + column) * 3);
  return { ...more, columns, rows, places, rim: () => (more.way === 'stiff' ? 'cuff' : 'hem'), flat: (column, row) => more.flat(column / (columns - 1), row / (rows - 1)) };
};

/** A tie is cut slantwise from its cloth, so stripes run down across it. */
const slanted = (x: number, y: number): readonly [number, number] => [(x + y) * Math.SQRT1_2, (y - x) * Math.SQRT1_2];

/** A tie: how wide it is below, how high its knot is and how low its point. */
export const tie = (wide: number, knot: number, point: number, off: number): OwnCloth => {
  const top = knot - 0.08;
  const size = 0.13 + wide * 0.13;
  const half = (up: number) => mix(mix(wide / 2, wide * 0.3, smooth(up, 0.12, 0.94)), size * 0.62, smooth(up, 0.9, 1));
  const heightAt = (across: number, up: number) => {
    // Its lower end comes to a point.
    const from = point + Math.abs(across * 2 - 1) * (wide / 2) * 0.95;
    return mix(from, top, up);
  };
  return laidOn([
    band(knot),
    sheetOf(13, 54, (across, up) => {
      const side = across * 2 - 1;
      const dent = 0.05 * Math.exp(-((side / 0.35) ** 2)) * smooth(up, 0.86, 1);
      return [side * half(up), heightAt(across, up), (0.045 + 0.035 * (1 - side * side)) * (1 - 0.7 * smooth(up, 0.88, 0.97)) - dent];
    }, { way: 'hung', piece: () => 'front', free: (column, row) => top - heightAt(column / 12, row / 53) - 0.3, flat: (across, up) => slanted((across * 2 - 1) * half(up), top - heightAt(across, up)) }),
    // The knot: wider above than below, round in front, with a crease across it.
    sheetOf(17, 13, (across, up) => {
      const side = across * 2 - 1;
      // Above it rolls back over the band.
      const roll = mix(-0.95, 2.3, up);
      const width = mix(size * 0.7, size * 1.12, smooth(up, 0, 0.75)) * (1 - 0.3 * smooth(up, 0.8, 1));
      const crease = 0.018 * Math.exp(-(((up - 0.62 + side * 0.2) / 0.05) ** 2));
      return [power(side, 0.8) * width, knot + (roll < 0 ? Math.sin(roll) * 0.22 : Math.sin(roll) * 0.18), 0.17 * (1 - Math.abs(side) ** 3.2) * (roll < 0 ? Math.cos(roll) ** 0.35 : Math.cos(roll)) - crease];
    }, { way: 'stiff', piece: () => 'other', flat: (across, up) => slanted((across - 0.5) * size * 2.6, (0.5 - up) * -0.4) }),
  ], off);
};

/** A bow tie: how wide and how high its wings are. */
export const bowTie = (wide: number, high: number, knot: number, off: number): OwnCloth => {
  const wing = (side: 1 | -1, behind: boolean): Laid => sheetOf(21, 15, (across, up) => {
    const far = side > 0 ? across : 1 - across;
    const edge = up * 2 - 1;
    const reach = wide / 2 + (behind ? 0.07 : 0);
    const half = (high / 2) * mix(0.42, 1, smooth(far, 0, 0.75)) * (1 + 0.1 * Math.sin(far * 3));
    const puff = behind ? 0.02 : 0.1 * Math.sin(Math.PI * Math.min(1, far * 0.95 + 0.05)) ** 0.6 * (1 - 0.55 * edge * edge);
    const pleats = 0.035 * (fold(edge * 1.5 + 0.5) - 0.5) * (1 - smooth(far, 0.1, 0.7));
    return [side * (0.05 + far * (reach - 0.05) + 0.03 * edge * edge * far * (behind ? -1 : 1)), knot + edge * half - 0.03 * far * far, (behind ? 0.12 : 0.17) + puff + pleats - 0.12 * far * far];
  }, { way: 'stiff', piece: () => (side > 0 ? 'left front' : 'right front'), flat: (across, up) => [(across - 0.5) * wide * 0.56, -(up - 0.5) * high] });
  return laidOn([
    band(knot),
    wing(1, true), wing(-1, true), wing(1, false), wing(-1, false),
    sheetOf(15, 11, (across, up) => {
      const side = across * 2 - 1;
      return [power(side, 0.75) * 0.1, knot + (up - 0.5) * high * 0.56, 0.12 + 0.2 * (1 - Math.abs(side) ** 3) * (1 - 0.5 * Math.abs(up * 2 - 1) ** 5)];
    }, { way: 'stiff', piece: () => 'other', flat: (across, up) => [(across - 0.5) * 0.34, -(up - 0.5) * high * 0.6] }),
  ], off);
};

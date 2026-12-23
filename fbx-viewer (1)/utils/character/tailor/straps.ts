import { bodyMapOf } from './bodyMap';
import type { OwnCloth } from './cutting';
import { cutSheets } from './grids';
import type { TailorsKit } from './layers';

/** A belt: a straight strap pulled tight round the waist, over whatever is worn there. */

const COLUMNS = 120;
const ROWS = 5;
/** How much lower it lies in front than behind, for each decimetre between. */
const SLOPE = 0.14;

type Flat = readonly [number, number];

/** The line round some places in a plane that a string pulled tight round them takes, counterclockwise. */
const pulledRound = (places: Flat[]): Flat[] => {
  const sorted = [...places].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (from: readonly Flat[]): Flat[] => {
    const line: Flat[] = [];
    for (const place of from) {
      while (line.length > 1) {
        const [a, b] = [line[line.length - 2], line[line.length - 1]];
        if ((b[0] - a[0]) * (place[1] - a[1]) - (b[1] - a[1]) * (place[0] - a[0]) > 0) break;
        line.pop();
      }
      line.push(place);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
};

/** How far the trunk reaches at some heights, each way from a place in its middle: round from the front to the left. */
const reachesAt = (kit: TailorsKit, positions: Float32Array, heights: readonly number[], slope: number, middle: number, ways: readonly number[]): Float32Array[] => {
  const { triangles, arm } = bodyMapOf(kit);
  const cuts: Flat[][] = heights.map(() => []);
  const [low, high] = [Math.min(...heights), Math.max(...heights)];
  for (let at = 0; at < triangles.length; at += 3) {
    const on = [triangles[at], triangles[at + 1], triangles[at + 2]];
    if (on.some((vertex) => Math.abs(arm[vertex]) > 0.5)) continue;
    const level = on.map((vertex) => positions[vertex * 3 + 1] + slope * positions[vertex * 3 + 2]);
    if (Math.max(...level) < low || Math.min(...level) > high) continue;
    heights.forEach((height, cut) => {
      for (let side = 0; side < 3; side += 1) {
        const [a, b] = [side, (side + 1) % 3];
        if ((level[a] - height) * (level[b] - height) >= 0) continue;
        const share = (height - level[a]) / (level[b] - level[a]);
        cuts[cut].push([0, 2].map((axis) => positions[on[a] * 3 + axis] + (positions[on[b] * 3 + axis] - positions[on[a] * 3 + axis]) * share) as [number, number]);
      }
    });
  }
  return cuts.map((places) => {
    const line = pulledRound(places);
    return Float32Array.from(ways, (way) => {
      const [x, z] = [Math.sin(way), Math.cos(way)];
      let far = 0;
      for (let at = 0; at < line.length; at += 1) {
        const [a, b] = [line[at], line[(at + 1) % line.length]];
        const [ax, az, dx, dz] = [a[0], a[1] - middle, b[0] - a[0], b[1] - a[1]];
        const whole = x * dz - z * dx;
        if (Math.abs(whole) < 1e-9) continue;
        const along = (ax * dz - az * dx) / whole;
        const share = (ax * z - az * x) / whole;
        if (share >= -1e-6 && share <= 1 + 1e-6) far = Math.max(far, along);
      }
      return far;
    });
  });
};

/** A strap whose middle is at a height of the kit's own body, half so wide, and so far off what it goes round. */
export const strap = (height: number, half: number, off: number): OwnCloth => (kit) => {
  const base = kit.basePositions;
  const { triangles, arm } = bodyMapOf(kit);
  const rows = Array.from({ length: ROWS }, (_, row) => (row / (ROWS - 1)) * 2 - 1);
  /** The middle of the body from front to back, at a height. */
  const middleOf = (positions: Float32Array, at: number, slope: number): number => {
    let [front, back] = [-Infinity, Infinity];
    for (const vertex of triangles) {
      if (Math.abs(arm[vertex]) > 0.5 || Math.abs(positions[vertex * 3 + 1] + slope * positions[vertex * 3 + 2] - at) > 0.25) continue;
      front = Math.max(front, positions[vertex * 3 + 2]);
      back = Math.min(back, positions[vertex * 3 + 2]);
    }
    return front > back ? (front + back) / 2 : 0.3;
  };
  // Its columns are as far apart as each other on the kit's own body.
  const fine = Array.from({ length: 720 }, (_, at) => (at / 720) * Math.PI * 2);
  const around = reachesAt(kit, base, [height], SLOPE, middleOf(base, height, SLOPE), fine)[0];
  const far = [0];
  fine.forEach((way, at) => {
    const next = (at + 1) % fine.length;
    far.push(far[at] + Math.hypot(Math.sin(way) * around[at] - Math.sin(fine[next]) * around[next], Math.cos(way) * around[at] - Math.cos(fine[next]) * around[next]));
  });
  const long = far[fine.length];
  let from = 0;
  const ways = Array.from({ length: COLUMNS }, (_, column) => {
    while (far[from + 1] < (column / COLUMNS) * long) from += 1;
    return ((from + ((column / COLUMNS) * long - far[from]) / (far[from + 1] - far[from])) / fine.length) * Math.PI * 2;
  });

  const place = (positions: Float32Array, at: number, slope: number): Float32Array => {
    const middle = middleOf(positions, at, slope);
    const wide = half * Math.hypot(1, slope);
    const reaches = reachesAt(kit, positions, rows.map((row) => at + row * wide), slope, middle, ways);
    // It is stiff across: straight from its lower edge to its upper, and nowhere inside what it goes round.
    const lines = ways.map((_, column) => {
      const mean = reaches.reduce((sum, reach) => sum + reach[column], 0) / ROWS;
      const lean = reaches.reduce((sum, reach, row) => sum + reach[column] * rows[row], 0) / rows.reduce((sum, row) => sum + row * row, 0);
      return [Math.max(...reaches.map((reach, row) => reach[column] - lean * rows[row])), lean, mean];
    });
    for (let round = 0; round < 3; round += 1) {
      const before = lines.map((line) => [...line]);
      lines.forEach((line, column) => {
        const [last, next] = [before[(column + COLUMNS - 1) % COLUMNS], before[(column + 1) % COLUMNS]];
        line[0] = Math.max(line[0], (last[0] + next[0]) / 2);
        line[1] = (last[1] + 2 * line[1] + next[1]) / 4;
      });
    }
    const out = new Float32Array(COLUMNS * ROWS * 3);
    ways.forEach((way, column) => {
      const [reach, lean] = lines[column];
      rows.forEach((row, index) => {
        const at3 = (index * COLUMNS + column) * 3;
        const along = reach + lean * row + off;
        const z = middle + Math.cos(way) * along;
        out.set([Math.sin(way) * along, at + row * wide - slope * z, z], at3);
      });
    });
    return out;
  };

  const own = place(base, height, SLOPE);
  /** How far along the strap a column is: from the middle of the front, both ways. */
  const along = (column: number): number => (column / COLUMNS) * long;
  const quarter = COLUMNS / 4;
  const cut = cutSheets(kit, [{
    columns: COLUMNS, rows: ROWS, round: true, apart: [0, quarter, quarter * 2, quarter * 3],
    piece: (column) => (['left front', 'left back', 'right back', 'right front'] as const)[Math.floor(column / quarter)],
    flat: (column, row) => [along(column), -rows[row] * half],
    // What is on it is put there by how far round the strap it is, and how far up from its middle.
    spot: (column, row, spot) => ({ ...spot, x: Math.min(along(column), long - along(column)), y: rows[row] * half, right: column > COLUMNS / 2 }),
    places: own,
  }]);
  const middle = Array.from({ length: COLUMNS }, (_, column) => ((ROWS - 1) / 2) * COLUMNS + column);
  return {
    cut,
    hides: [],
    puts: (positions) => {
      // As high on this body as on the kit's own: a level through where the skin under it has gone.
      const { on, shares } = cut.mesh;
      const now = middle.map((vertex) => [1, 2].map((axis) => [0, 1, 2].reduce((sum, one) => sum + shares[vertex * 3 + one] * positions[on[vertex * 3 + one] * 3 + axis], 0)));
      const was = middle.map((vertex) => [1, 2].map((axis) => [0, 1, 2].reduce((sum, one) => sum + shares[vertex * 3 + one] * base[on[vertex * 3 + one] * 3 + axis], 0)));
      const line = (places: number[][]) => {
        const [y, z] = [0, 1].map((axis) => places.reduce((sum, one) => sum + one[axis], 0) / places.length);
        const slope = -places.reduce((sum, one) => sum + (one[0] - y) * (one[1] - z), 0) / (places.reduce((sum, one) => sum + (one[1] - z) ** 2, 0) || 1);
        return { slope, at: y + slope * z };
      };
      const [here, there] = [line(now), line(was)];
      return place(positions, height + here.at - there.at, SLOPE + here.slope - there.slope);
    },
  };
};

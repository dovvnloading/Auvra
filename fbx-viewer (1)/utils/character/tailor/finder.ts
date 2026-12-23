/** Finds the place on a surface nearest to another, fast enough to be asked thousands of times over. */

/** The place last found: its triangle, that triangle's corners and how much of each, and how far away it is. */
export interface Found { triangle: number; shares: [number, number, number]; apart: number }

export class SurfaceFinder {
  readonly found: Found = { triangle: -1, shares: [1, 0, 0], apart: Infinity };
  private readonly places: ArrayLike<number>;
  private readonly triangles: ArrayLike<number>;
  private readonly cell: number;
  private readonly low: readonly [number, number, number];
  private readonly counts: readonly [number, number, number];
  /** Where each cell's triangles start in `held`. */
  private readonly starts: Uint32Array;
  private readonly held: Uint32Array;
  private readonly asked: Uint32Array;
  private asking = 0;

  /** `within` is about as far as places will be looked for, in decimetres. */
  constructor(places: ArrayLike<number>, triangles: ArrayLike<number>, within: number) {
    this.places = places;
    this.triangles = triangles;
    this.cell = within;
    const low: [number, number, number] = [Infinity, Infinity, Infinity];
    const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let at = 0; at < triangles.length; at += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = places[triangles[at] * 3 + axis];
        if (value < low[axis]) low[axis] = value;
        if (value > high[axis]) high[axis] = value;
      }
    }
    this.low = low;
    const counts = [0, 1, 2].map((axis) => Math.max(1, Math.floor((high[axis] - low[axis]) / within) + 1)) as [number, number, number];
    this.counts = counts;
    const cells = counts[0] * counts[1] * counts[2];
    const starts = new Uint32Array(cells + 1);
    const each = (visit: (cell: number, triangle: number) => void) => {
      for (let triangle = 0; triangle * 3 < triangles.length; triangle += 1) {
        const [a, b, c] = [triangles[triangle * 3] * 3, triangles[triangle * 3 + 1] * 3, triangles[triangle * 3 + 2] * 3];
        const from = [0, 1, 2].map((axis) => this.cellAt(Math.min(places[a + axis], places[b + axis], places[c + axis]), axis));
        const to = [0, 1, 2].map((axis) => this.cellAt(Math.max(places[a + axis], places[b + axis], places[c + axis]), axis));
        for (let x = from[0]; x <= to[0]; x += 1) for (let y = from[1]; y <= to[1]; y += 1) for (let z = from[2]; z <= to[2]; z += 1) visit((x * counts[1] + y) * counts[2] + z, triangle);
      }
    };
    each((cell) => { starts[cell + 1] += 1; });
    for (let cell = 0; cell < cells; cell += 1) starts[cell + 1] += starts[cell];
    const held = new Uint32Array(starts[cells]);
    const next = starts.slice();
    each((cell, triangle) => { held[next[cell]] = triangle; next[cell] += 1; });
    this.starts = starts;
    this.held = held;
    this.asked = new Uint32Array(triangles.length / 3);
  }

  private cellAt(value: number, axis: number): number {
    return Math.max(0, Math.min(this.counts[axis] - 1, Math.floor((value - this.low[axis]) / this.cell)));
  }

  /** How far, squared, a place is outside a cell along one axis. */
  private beyond(value: number, cell: number, axis: number): number {
    const from = this.low[axis] + cell * this.cell;
    // The outermost cells hold all that is farther out.
    const short = cell > 0 && value < from ? from - value : cell < this.counts[axis] - 1 && value > from + this.cell ? value - from - this.cell : 0;
    return short * short;
  }

  /** Keeps a triangle's nearest place if it is nearer than the best so far, and tells how far, squared, the best is. */
  private nearer(triangle: number, x: number, y: number, z: number, best: number): number {
    const { places: p, triangles, found } = this;
    const a = triangles[triangle * 3] * 3;
    const b = triangles[triangle * 3 + 1] * 3;
    const c = triangles[triangle * 3 + 2] * 3;
    const abX = p[b] - p[a]; const abY = p[b + 1] - p[a + 1]; const abZ = p[b + 2] - p[a + 2];
    const acX = p[c] - p[a]; const acY = p[c + 1] - p[a + 1]; const acZ = p[c + 2] - p[a + 2];
    const apX = x - p[a]; const apY = y - p[a + 1]; const apZ = z - p[a + 2];
    const d1 = abX * apX + abY * apY + abZ * apZ;
    const d2 = acX * apX + acY * apY + acZ * apZ;
    const abac = abX * acX + abY * acY + abZ * acZ;
    const d3 = d1 - (abX * abX + abY * abY + abZ * abZ);
    const d4 = d2 - abac;
    const d5 = d1 - abac;
    const d6 = d2 - (acX * acX + acY * acY + acZ * acZ);
    const vc = d1 * d4 - d3 * d2;
    const vb = d5 * d2 - d1 * d6;
    const va = d3 * d6 - d5 * d4;
    // How much of the second and third corner the nearest place is.
    let ofB = 0;
    let ofC = 0;
    if (d1 > 0 || d2 > 0) {
      if (d3 >= 0 && d4 <= d3) ofB = 1;
      else if (vc <= 0 && d1 >= 0 && d3 <= 0) ofB = d1 / (d1 - d3 || 1);
      else if (d6 >= 0 && d5 <= d6) ofC = 1;
      else if (vb <= 0 && d2 >= 0 && d6 <= 0) ofC = d2 / (d2 - d6 || 1);
      else if (va <= 0 && d4 >= d3 && d5 >= d6) {
        ofC = (d4 - d3) / (d4 - d3 + d5 - d6 || 1);
        ofB = 1 - ofC;
      } else {
        const whole = va + vb + vc || 1;
        ofB = vb / whole;
        ofC = vc / whole;
      }
    }
    const offX = apX - ofB * abX - ofC * acX;
    const offY = apY - ofB * abY - ofC * acY;
    const offZ = apZ - ofB * abZ - ofC * acZ;
    const apart = offX * offX + offY * offY + offZ * offZ;
    if (apart >= best) return best;
    found.triangle = triangle;
    found.shares[0] = 1 - ofB - ofC;
    found.shares[1] = ofB;
    found.shares[2] = ofC;
    return apart;
  }

  /** Looks for the nearest place no farther than `within`; `found` says where it is. `first` is a triangle it may well be on. */
  find(x: number, y: number, z: number, within: number, first = -1): boolean {
    const { counts, starts, held, asked, found } = this;
    this.asking += 1;
    const { asking } = this;
    let best = within * within;
    found.triangle = -1;
    if (first >= 0) {
      asked[first] = asking;
      best = this.nearer(first, x, y, z, best);
    }
    // Outward from the cell it is in: what is there rules most of the others out.
    const inX = this.cellAt(x, 0);
    const inY = this.cellAt(y, 1);
    const inZ = this.cellAt(z, 2);
    const reach = Math.ceil(within / this.cell);
    for (let stepX = 0; stepX <= reach * 2; stepX += 1) {
      const cellX = inX + (stepX % 2 ? (stepX + 1) / 2 : -stepX / 2);
      if (cellX < 0 || cellX >= counts[0]) continue;
      const beyondX = this.beyond(x, cellX, 0);
      if (beyondX >= best) continue;
      for (let stepY = 0; stepY <= reach * 2; stepY += 1) {
        const cellY = inY + (stepY % 2 ? (stepY + 1) / 2 : -stepY / 2);
        if (cellY < 0 || cellY >= counts[1]) continue;
        const beyondY = beyondX + this.beyond(y, cellY, 1);
        if (beyondY >= best) continue;
        for (let stepZ = 0; stepZ <= reach * 2; stepZ += 1) {
          const cellZ = inZ + (stepZ % 2 ? (stepZ + 1) / 2 : -stepZ / 2);
          if (cellZ < 0 || cellZ >= counts[2] || beyondY + this.beyond(z, cellZ, 2) >= best) continue;
          const cell = (cellX * counts[1] + cellY) * counts[2] + cellZ;
          for (let entry = starts[cell]; entry < starts[cell + 1]; entry += 1) {
            const triangle = held[entry];
            if (asked[triangle] === asking) continue;
            asked[triangle] = asking;
            best = this.nearer(triangle, x, y, z, best);
          }
        }
      }
    }
    found.apart = Math.sqrt(best);
    return found.triangle >= 0;
  }
}

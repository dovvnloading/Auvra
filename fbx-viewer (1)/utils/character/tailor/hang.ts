import type { Vector } from '../vectors';

/** A limb's own directions at a place along it: its middle there, and two ways out from it at right angles. */
export interface Frame { middle: Vector; across: Vector; out: Vector }

const TURN = 2 * Math.PI;

/**
 * How far out from the middle of the trunk, an arm or a leg cloth stands, all round it and all along it. Cloth spans
 * hollows, and hangs from what stands out furthest above it as much as it is told to.
 */
export class Hang {
  private readonly reach: Float32Array;
  private readonly rows: number;
  private readonly from: number;
  private readonly step: number;
  private readonly turns: number;
  private readonly frameAt: (along: number) => Frame;

  constructor(from: number, to: number, step: number, turns: number, frameAt: (along: number) => Frame) {
    this.from = from;
    this.step = step;
    this.turns = turns;
    this.frameAt = frameAt;
    this.rows = Math.max(2, Math.ceil((to - from) / step) + 1);
    this.reach = new Float32Array(this.rows * turns);
  }

  /** Which way out from the limb's middle a place is, how far, and the limb's directions there. */
  private polar(place: Vector, along: number): { turn: number; far: number; frame: Frame } {
    const frame = this.frameAt(along);
    const [x, y, z] = [place[0] - frame.middle[0], place[1] - frame.middle[1], place[2] - frame.middle[2]];
    const across = x * frame.across[0] + y * frame.across[1] + z * frame.across[2];
    const out = x * frame.out[0] + y * frame.out[1] + z * frame.out[2];
    return { turn: ((Math.atan2(out, across) / TURN) * this.turns + this.turns) % this.turns, far: Math.hypot(across, out), frame };
  }

  /** Takes in a place on the skin. */
  add(place: Vector, along: number): void {
    const row = Math.round((along - this.from) / this.step);
    if (row < 0 || row >= this.rows) return;
    const { turn, far } = this.polar(place, along);
    const at = row * this.turns + (Math.round(turn) % this.turns);
    if (far > this.reach[at]) this.reach[at] = far;
  }

  /** Works out the cloth from the skin taken in. `ease` is how far off it stands and `falls` how much of what is above it hangs on a decimetre further, 0 to 1. */
  settle(ease: (along: number) => number, falls: (along: number) => number): void {
    const { reach, rows, turns } = this;
    // Places no skin was seen at are filled in from those beside them.
    for (let round = 0; round < 24; round += 1) {
      const before = reach.slice();
      let empty = 0;
      for (let row = 0; row < rows; row += 1) {
        for (let turn = 0; turn < turns; turn += 1) {
          if (before[row * turns + turn]) continue;
          let [sum, number] = [0, 0];
          for (const [other, way] of [[row, turn + 1], [row, turn + turns - 1], [row - 1, turn], [row + 1, turn]]) {
            const value = other >= 0 && other < rows ? before[other * turns + (way % turns)] : 0;
            if (value) [sum, number] = [sum + value, number + 1];
          }
          if (number) reach[row * turns + turn] = sum / number;
          else empty += 1;
        }
      }
      if (!empty) break;
    }
    let spanned = new Float32Array(rows * turns);
    for (let row = 0; row < rows; row += 1) this.span(reach.subarray(row * turns, (row + 1) * turns), spanned.subarray(row * turns, (row + 1) * turns));
    // From one row to the next the skin is met at other places: that is no fold.
    for (let round = 0; round < 5; round += 1) spanned = spanned.map((far, at, from) => 0.5 * far + 0.25 * ((from[at - turns] ?? far) + (from[at + turns] ?? far)));
    for (let row = 0; row < rows; row += 1) {
      const along = this.from + row * this.step;
      const own = reach.subarray(row * turns, (row + 1) * turns);
      const held = spanned.subarray(row * turns, (row + 1) * turns);
      // Told by the decimetre, whatever the rows are apart.
      const [off, fall] = [ease(along), falls(along) ** this.step];
      for (let turn = 0; turn < turns; turn += 1) {
        const near = held[turn] + off;
        own[turn] = row ? Math.max(near, fall * reach[(row - 1) * turns + turn] + (1 - fall) * near) : near;
      }
    }
    // Evened out a little both ways.
    for (let round = 0; round < 2; round += 1) {
      const before = reach.slice();
      for (let row = 0; row < rows; row += 1) {
        for (let turn = 0; turn < turns; turn += 1) {
          const at = (other: number, way: number) => before[Math.max(0, Math.min(rows - 1, other)) * turns + ((way + turns) % turns)];
          reach[row * turns + turn] = 0.4 * at(row, turn) + 0.15 * (at(row, turn + 1) + at(row, turn - 1) + at(row + 1, turn) + at(row - 1, turn));
        }
      }
    }
  }

  /** The reach of a cord drawn tight round one row. */
  private span(own: Float32Array, out: Float32Array): void {
    const { turns } = this;
    const points = Array.from(own, (far, turn) => [far * Math.cos((turn / turns) * TURN), far * Math.sin((turn / turns) * TURN)] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const side = (all: (readonly [number, number])[]) => {
      const kept: (readonly [number, number])[] = [];
      for (const point of all) {
        while (kept.length > 1) {
          const [a, b] = [kept[kept.length - 2], kept[kept.length - 1]];
          if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
          kept.pop();
        }
        kept.push(point);
      }
      return kept.slice(0, -1);
    };
    const hull = [...side(points), ...side(points.slice().reverse())];
    for (let turn = 0; turn < turns; turn += 1) {
      const [x, y] = [Math.cos((turn / turns) * TURN), Math.sin((turn / turns) * TURN)];
      let far = own[turn];
      hull.forEach((a, at) => {
        const b = hull[(at + 1) % hull.length];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const cross = x * dy - y * dx;
        if (Math.abs(cross) < 1e-9) return;
        const along = (a[0] * dy - a[1] * dx) / cross;
        const share = (a[0] * y - a[1] * x) / cross;
        if (along > 0 && share >= -1e-6 && share <= 1 + 1e-6) far = Math.max(far, along);
      });
      out[turn] = far;
    }
  }

  private sample(turn: number, along: number): number {
    const { reach, rows, turns } = this;
    const row = Math.max(0, Math.min(rows - 1.001, (along - this.from) / this.step));
    const [upper, left] = [Math.floor(row), Math.floor(turn) % turns];
    const [down, on] = [row - upper, turn - Math.floor(turn)];
    const lower = Math.min(rows - 1, upper + 1);
    const right = (left + 1) % turns;
    return (1 - down) * ((1 - on) * reach[upper * turns + left] + on * reach[upper * turns + right]) + down * ((1 - on) * reach[lower * turns + left] + on * reach[lower * turns + right]);
  }

  /** Where cloth stands on the way out from the limb's middle through a place, wherever along the limb that is. */
  toward(place: Vector, along: number, at: number): Vector {
    const { turn, far, frame } = this.polar(place, along);
    const to = this.frameAt(at);
    const [x, y, z] = [place[0] - frame.middle[0], place[1] - frame.middle[1], place[2] - frame.middle[2]];
    const by = this.sample(turn, at) / (far || 1);
    const across = (x * frame.across[0] + y * frame.across[1] + z * frame.across[2]) * by;
    const out = (x * frame.out[0] + y * frame.out[1] + z * frame.out[2]) * by;
    return [0, 1, 2].map((axis) => to.middle[axis] + across * to.across[axis] + out * to.out[axis]) as Vector;
  }

  /** A place moved straight out from the limb's middle to where cloth stands. */
  place(place: Vector, along: number): Vector {
    const { turn, far, frame } = this.polar(place, along);
    const by = far > 1e-6 ? this.sample(turn, along) / far - 1 : 0;
    const [x, y, z] = [place[0] - frame.middle[0], place[1] - frame.middle[1], place[2] - frame.middle[2]];
    const across = x * frame.across[0] + y * frame.across[1] + z * frame.across[2];
    const out = x * frame.out[0] + y * frame.out[1] + z * frame.out[2];
    return [0, 1, 2].map((axis) => place[axis] + by * (across * frame.across[axis] + out * frame.out[axis])) as Vector;
  }
}

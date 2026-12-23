import type { Flat2 } from './stones';
import type { Vector } from './vectors';

/** How far surfaces reach one way, over a grid across the two others: a face seen from in front, or a chest something lies on. */
export class Relief {
  private readonly low: Flat2;
  private readonly cell: number;
  private readonly across: number;
  private readonly up: number;
  private readonly heights: Float32Array;

  constructor(low: Flat2, high: Flat2, cell: number) {
    this.low = low;
    this.cell = cell;
    this.across = Math.max(2, Math.ceil((high[0] - low[0]) / cell) + 1);
    this.up = Math.max(2, Math.ceil((high[1] - low[1]) / cell) + 1);
    this.heights = new Float32Array(this.across * this.up).fill(-Infinity);
  }

  /** Lays a triangle down: each corner by where it is on the grid and how far it reaches. */
  add(a: Vector, b: Vector, c: Vector): void {
    const { low, cell, across, up, heights } = this;
    const [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap((corner) => [(corner[0] - low[0]) / cell, (corner[1] - low[1]) / cell]);
    const whole = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const [left, right] = [Math.max(0, Math.ceil(Math.min(ax, bx, cx))), Math.min(across - 1, Math.floor(Math.max(ax, bx, cx)))];
    const [bottom, top] = [Math.max(0, Math.ceil(Math.min(ay, by, cy))), Math.min(up - 1, Math.floor(Math.max(ay, by, cy)))];
    if (Math.abs(whole) < 1e-9) return;
    for (let y = bottom; y <= top; y += 1) {
      for (let x = left; x <= right; x += 1) {
        const toB = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / whole;
        const toC = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / whole;
        if (toB < -1e-6 || toC < -1e-6 || toB + toC > 1 + 1e-6) continue;
        const height = a[2] + (b[2] - a[2]) * toB + (c[2] - a[2]) * toC;
        const at = y * across + x;
        if (height > heights[at]) heights[at] = height;
      }
    }
  }

  /** How far it reaches at a place; -Infinity where there is nothing. */
  at(x: number, y: number): number {
    const { low, cell, across, up, heights } = this;
    const [gx, gy] = [(x - low[0]) / cell, (y - low[1]) / cell];
    const [left, bottom] = [Math.floor(gx), Math.floor(gy)];
    if (left < 0 || bottom < 0 || left >= across - 1 || bottom >= up - 1) return -Infinity;
    const [fx, fy] = [gx - left, gy - bottom];
    let [sum, share] = [0, 0];
    for (const [dx, dy, by] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
      const height = heights[(bottom + dy) * across + left + dx];
      if (height === -Infinity) continue;
      sum += height * by;
      share += by;
    }
    return share > 1e-6 ? sum / share : -Infinity;
  }

  /** Which way it faces at a place, over so wide a stretch of it. */
  facing(x: number, y: number, wide = this.cell * 1.5): Vector {
    const [left, right, below, above] = [this.at(x - wide, y), this.at(x + wide, y), this.at(x, y - wide), this.at(x, y + wide)];
    const slope = (from: number, to: number) => (from === -Infinity || to === -Infinity ? 0 : (to - from) / (2 * wide));
    const [across, up] = [-slope(left, right), -slope(below, above)];
    const length = Math.hypot(across, up, 1);
    return [across / length, up / length, 1 / length];
  }
}

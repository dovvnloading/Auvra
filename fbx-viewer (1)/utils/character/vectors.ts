/** Places and directions as three numbers, for growing hair on surfaces and cutting cloth. */
export type Vector = [number, number, number];

/** The three numbers from `at` on. */
export const readAt = (values: ArrayLike<number>, at: number): Vector => [values[at], values[at + 1], values[at + 2]];

export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const minus = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** `a`, and `by` times `b` further. */
export const plus = (a: Vector, b: Vector, by = 1): Vector => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
export const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: Vector): Vector => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** The place in the triangle a b c that is nearest to another. */
export const nearestInTriangle = (from: Vector, a: Vector, b: Vector, c: Vector): Vector => {
  const [ab, ac] = [minus(b, a), minus(c, a)];
  const ap = minus(from, a);
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)];
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = minus(from, b);
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)];
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return plus(a, ab, d1 / (d1 - d3 || 1));
  const cp = minus(from, c);
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)];
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return plus(a, ac, d2 / (d2 - d6 || 1));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 >= d3 && d5 >= d6) return plus(b, minus(c, b), (d4 - d3) / (d4 - d3 + d5 - d6 || 1));
  const whole = va + vb + vc || 1;
  return plus(plus(a, ab, vb / whole), ac, vc / whole);
};

/** Where a line first meets some triangles: how far along it, and which way the triangle faces. */
export const meets = (from: Vector, way: Vector, triangles: Iterable<Vector>, places: ArrayLike<number>): { far: number; facing: Vector } | null => {
  let nearest: { far: number; facing: Vector } | null = null;
  for (const triangle of triangles) {
    const a = readAt(places, triangle[0] * 3);
    const ab = minus(readAt(places, triangle[1] * 3), a);
    const ac = minus(readAt(places, triangle[2] * 3), a);
    const p = cross(way, ac);
    const size = dot(ab, p);
    if (Math.abs(size) < 1e-12) continue;
    const s = minus(from, a);
    const u = dot(s, p) / size;
    if (u < 0 || u > 1) continue;
    const q = cross(s, ab);
    const v = dot(way, q) / size;
    if (v < 0 || u + v > 1) continue;
    const far = dot(ac, q) / size;
    if (far > 0 && (!nearest || far < nearest.far)) nearest = { far, facing: unit(cross(ab, ac)) };
  }
  return nearest;
};

/** Numbers from 0 to 1, the same ones each time for a seed. */
export const steadyRandom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
};

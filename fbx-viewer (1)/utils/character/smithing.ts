import { onSeat, type Fittings, type Flat2, type Seat } from './stones';
import { cross, dot, minus, plus, unit, type Vector } from './vectors';

/** Turned, round and drawn metal, for jewellery (jewellery.ts) and buckles (buckles.ts). */

/** What something is made with: where its parts go, what of, and what holds them. */
export interface Smith { into: Fittings; metal: number; heldBy: number }

export const outwards = (out: Vector): Seat['right'] => unit(Math.abs(out[1]) > 0.96 ? [1, 0, 0] : cross([0, 1, 0], out));
/** A seat facing `out`, standing upright. */
export const seatFacing = (at: Vector, out: Vector): Seat => {
  const right = outwards(out);
  return { at, right, up: cross(out, right), out };
};

/** Turns outlines about the way out of a seat: each a run of places by how far from the middle and how high, smooth along itself and sharp where one ends. */
export const turn = ({ into, metal, heldBy }: Smith, seat: Seat, runs: readonly (readonly Flat2[])[], sides = 16): void => {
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

export const ball = (work: Smith, at: Vector, radius: number): void => {
  const steps = 10;
  turn(work, seatFacing(at, [0, 1, 0]), [Array.from({ length: steps + 1 }, (_, step): Flat2 => {
    const angle = (step / steps - 0.5) * Math.PI;
    return [step === 0 || step === steps ? 0 : Math.cos(angle) * radius, Math.sin(angle) * radius];
  })]);
};

/** A round wire through some places. */
export const wire = ({ into, metal }: Smith, places: readonly Vector[], radius: number, heldBy: (at: number) => number, closed = false): void => {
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

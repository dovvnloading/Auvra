import type { SurfaceFinder } from './finder';

/** How a cloth behaves: how much it gives when pulled and when bent, 0 not at all, and how much it holds on to skin. */
export interface ClothFeel { gives: number; bends: number; grips: number }

export interface Draped {
  /** Where the cloth is, three numbers a vertex; it is moved. */
  places: Float32Array;
  /** How long each of its edges is at rest: the vertices of each, then its length. */
  edges: { ends: Uint32Array; rest: Float32Array };
  /** Pairs of vertices across an edge, and how far apart they are where the cloth lies as it was cut. */
  folds: { ends: Uint32Array; rest: Float32Array };
  /** Pairs farther apart, which keep cloth from folding sharper than it can. */
  bows: { ends: Uint32Array; rest: Float32Array };
  feel: ClothFeel;
  /** The body, and which way its skin faces at each vertex. */
  skin: { finder: SurfaceFinder; places: ArrayLike<number>; normals: ArrayLike<number>; triangles: ArrayLike<number> };
  /** How far off the skin each vertex keeps, in decimetres. */
  off: Float32Array;
  /** How firmly each vertex is held where it was cut to be, 0 not at all to 1. */
  held: Float32Array;
  /** How far each vertex may sag, in decimetres. */
  sags: Float32Array;
  steps: number;
}

const FALL = 0.006;
const KEEPS = 0.965;
const ROUNDS = 7;
/** Over the last of its steps cloth comes to rest: it hardly falls, and is drawn back to its true size. */
const RESTS = 24;
const LOOK_EVERY = 4;

/** Lets cloth fall on a body until it hangs. */
export const drape = ({ places, edges, folds, bows, feel, skin, off, held, sags, steps }: Draped): void => {
  const count = places.length / 3;
  const before = places.slice();
  const home = places.slice();
  /** The skin nearest each vertex: a place on it and which way it faces there. */
  const near = new Float32Array(count * 6);
  const touches = new Uint8Array(count);
  const last = new Int32Array(count).fill(-1);
  const { finder, places: body, normals, triangles } = skin;
  const look = () => {
    for (let vertex = 0; vertex < count; vertex += 1) {
      const at = vertex * 3;
      touches[vertex] = finder.find(places[at], places[at + 1], places[at + 2], off[vertex] + 0.35, last[vertex]) ? 1 : 0;
      const { triangle, shares } = finder.found;
      last[vertex] = triangle;
      if (!touches[vertex]) continue;
      for (let axis = 0; axis < 3; axis += 1) {
        let [place, facing] = [0, 0];
        for (let corner = 0; corner < 3; corner += 1) {
          const on = triangles[triangle * 3 + corner] * 3 + axis;
          place += shares[corner] * body[on];
          facing += shares[corner] * normals[on];
        }
        near[vertex * 6 + axis] = place;
        near[vertex * 6 + 3 + axis] = facing;
      }
      const length = Math.hypot(near[vertex * 6 + 3], near[vertex * 6 + 4], near[vertex * 6 + 5]) || 1;
      for (let axis = 3; axis < 6; axis += 1) near[vertex * 6 + axis] /= length;
    }
  };
  const pull = ({ ends, rest }: { ends: Uint32Array; rest: Float32Array }, share: number, onlyApart = 0) => {
    for (let at = 0; at < rest.length; at += 1) {
      const a = ends[at * 2] * 3;
      const b = ends[at * 2 + 1] * 3;
      const x = places[b] - places[a];
      const y = places[b + 1] - places[a + 1];
      const z = places[b + 2] - places[a + 2];
      const length = Math.sqrt(x * x + y * y + z * z) || 1e-6;
      const wants = onlyApart ? rest[at] * onlyApart : rest[at];
      if (onlyApart && length >= wants) continue;
      const by = (0.5 * share * (length - wants)) / length;
      places[a] += x * by;
      places[a + 1] += y * by;
      places[a + 2] += z * by;
      places[b] -= x * by;
      places[b + 1] -= y * by;
      places[b + 2] -= z * by;
    }
  };
  for (let step = 0; step < steps; step += 1) {
    const settling = step >= steps - RESTS;
    for (let vertex = 0; vertex < count; vertex += 1) {
      const at = vertex * 3;
      for (let axis = 0; axis < 3; axis += 1) {
        const now = places[at + axis];
        places[at + axis] = now + (now - before[at + axis]) * (settling ? 0.5 : KEEPS) - (axis === 1 ? FALL * (settling ? 0.3 : 1) : 0);
        before[at + axis] = now;
      }
    }
    if (step % LOOK_EVERY === 0) look();
    for (let round = 0; round < ROUNDS * (settling ? 2 : 1); round += 1) {
      pull(edges, 1 - feel.gives);
      pull(folds, 1 - feel.bends, 1);
      if (round % 2) pull(bows, 0.5, 0.97 - 0.2 * feel.bends);
      for (let vertex = 0; vertex < count; vertex += 1) {
        const at = vertex * 3;
        const lowest = home[at + 1] - sags[vertex];
        if (places[at + 1] < lowest) places[at + 1] += (lowest - places[at + 1]) * 0.5;
        const hold = held[vertex];
        if (hold) for (let axis = 0; axis < 3; axis += 1) places[at + axis] += (home[at + axis] - places[at + axis]) * hold;
        if (!touches[vertex]) continue;
        const skinAt = vertex * 6;
        const [nx, ny, nz] = [near[skinAt + 3], near[skinAt + 4], near[skinAt + 5]];
        const gap = (places[at] - near[skinAt]) * nx + (places[at + 1] - near[skinAt + 1]) * ny + (places[at + 2] - near[skinAt + 2]) * nz;
        const push = off[vertex] - gap;
        if (push <= 0) continue;
        places[at] += push * nx;
        places[at + 1] += push * ny;
        places[at + 2] += push * nz;
        // What touches the skin slides less along it.
        const [x, y, z] = [places[at] - before[at], places[at + 1] - before[at + 1], places[at + 2] - before[at + 2]];
        const through = x * nx + y * ny + z * nz;
        const { grips } = feel;
        places[at] -= (x - through * nx) * grips;
        places[at + 1] -= (y - through * ny) * grips;
        places[at + 2] -= (z - through * nz) * grips;
      }
    }
  }
};

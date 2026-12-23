import type { Vector } from './vectors';

/**
 * WHAT SKIN IS UNDER THE POINTER
 *
 * The body as it is seen, sorted by where on the picture each of its triangles is, so that a brush can ask for hundreds of
 * places a second. Made anew for each view of the character.
 */

/** A place on the skin. */
export interface SkinPoint {
  /** On the unshaped body, where marks are kept. */
  place: Vector;
  /** On the body as it is shown, in the kit's decimetres. */
  at: Vector;
  /** The vertices it is between, and how much of each. */
  face: readonly [number, number, number];
  shares: Vector;
}

export interface SeenSkin {
  /** The body's vertices as the kit has them, and as shown. */
  base: ArrayLike<number>;
  shown: ArrayLike<number>;
  /** The vertices of each of its triangles. */
  faces: readonly (readonly [number, number, number])[];
  /** Vertices of what is not drawn: triangles all of whose are, are left out. */
  hidden: Uint8Array | null;
  /** What is over it: the places of its vertices, and those of each triangle. */
  over: readonly { positions: ArrayLike<number>; triangles: ArrayLike<number> }[];
  /** Takes a shown place to the picture: sixteen numbers, column by column. */
  view: ArrayLike<number>;
  width: number;
  height: number;
}

/** The picture is sorted into squares of this many pixels. */
const SQUARE = 20;

/** Where some places come on the picture: x and y in pixels from the top left, then 1 over how far off they are. */
const onPicture = (positions: ArrayLike<number>, m: ArrayLike<number>, width: number, height: number): Float32Array => {
  const out = new Float32Array(positions.length);
  for (let at = 0; at < positions.length; at += 3) {
    const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]];
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    // Behind the eye it is nowhere on the picture.
    const near = w > 1e-6 ? 1 / w : -1;
    out[at] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) * near * 0.5 + 0.5) * width;
    out[at + 1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) * near * 0.5) * height;
    out[at + 2] = near;
  }
  return out;
};

export class SkinUnder {
  private readonly seen: SeenSkin;
  private readonly columns: number;
  private readonly rows: number;
  /** By square, what is in it: triangles of the body by number, then those of what is over it. */
  private readonly squares: (number[] | undefined)[];
  private readonly corners: { places: Float32Array; of: ArrayLike<number> }[] = [];
  /** Where in the numbering the triangles of each of `corners` begin. */
  private readonly starts: number[] = [];

  constructor(seen: SeenSkin) {
    this.seen = seen;
    const { base, shown, faces, hidden, over, view, width, height } = seen;
    this.columns = Math.max(1, Math.ceil(width / SQUARE));
    this.rows = Math.max(1, Math.ceil(height / SQUARE));
    this.squares = new Array<number[] | undefined>(this.columns * this.rows);
    if (base.length !== shown.length) throw new Error('The body is not shown as the kit has it.');
    let count = 0;
    const sort = (positions: ArrayLike<number>, of: ArrayLike<number>, skip: (at: number) => boolean, bothSides: boolean) => {
      const places = onPicture(positions, view, width, height);
      this.corners.push({ places, of });
      this.starts.push(count);
      for (let at = 0; at < of.length; at += 3) {
        const [a, b, c] = [of[at] * 3, of[at + 1] * 3, of[at + 2] * 3];
        if (places[a + 2] < 0 || places[b + 2] < 0 || places[c + 2] < 0 || skip(at)) continue;
        // Rows go down, so what faces the eye goes round the other way.
        const round = (places[b] - places[a]) * (places[c + 1] - places[a + 1]) - (places[c] - places[a]) * (places[b + 1] - places[a + 1]);
        if (round === 0 || (!bothSides && round > 0)) continue;
        const left = Math.max(0, Math.floor(Math.min(places[a], places[b], places[c]) / SQUARE));
        const right = Math.min(this.columns - 1, Math.floor(Math.max(places[a], places[b], places[c]) / SQUARE));
        const top = Math.max(0, Math.floor(Math.min(places[a + 1], places[b + 1], places[c + 1]) / SQUARE));
        const bottom = Math.min(this.rows - 1, Math.floor(Math.max(places[a + 1], places[b + 1], places[c + 1]) / SQUARE));
        for (let row = top; row <= bottom; row += 1) for (let column = left; column <= right; column += 1) (this.squares[row * this.columns + column] ??= []).push(count + at / 3);
      }
      count += of.length / 3;
    };
    const body = new Uint32Array(faces.length * 3);
    faces.forEach((face, at) => body.set(face, at * 3));
    sort(shown, body, (at) => Boolean(hidden && hidden[body[at]] && hidden[body[at + 1]] && hidden[body[at + 2]]), false);
    for (const { positions, triangles } of over) sort(positions, triangles, () => false, true);
  }

  /** The skin at a pixel, `covered` where something is over it, null where there is none. */
  at(x: number, y: number): SkinPoint | 'covered' | null {
    if (x < 0 || y < 0 || x >= this.seen.width || y >= this.seen.height) return null;
    let nearest = 0;
    let found: { triangle: number; shares: Vector } | 'covered' | null = null;
    for (const number of this.squares[Math.floor(y / SQUARE) * this.columns + Math.floor(x / SQUARE)] ?? []) {
      let thing = this.starts.length - 1;
      while (this.starts[thing] > number) thing -= 1;
      const { places, of } = this.corners[thing];
      const triangle = number - this.starts[thing];
      const [a, b, c] = [of[triangle * 3] * 3, of[triangle * 3 + 1] * 3, of[triangle * 3 + 2] * 3];
      const whole = (places[b] - places[a]) * (places[c + 1] - places[a + 1]) - (places[c] - places[a]) * (places[b + 1] - places[a + 1]);
      const second = ((x - places[a]) * (places[c + 1] - places[a + 1]) - (places[c] - places[a]) * (y - places[a + 1])) / whole;
      const third = ((places[b] - places[a]) * (y - places[a + 1]) - (x - places[a]) * (places[b + 1] - places[a + 1])) / whole;
      const first = 1 - second - third;
      if (first < -1e-4 || second < -1e-4 || third < -1e-4) continue;
      // Across the picture 1 over the distance is even, the distance itself is not.
      const near = first * places[a + 2] + second * places[b + 2] + third * places[c + 2];
      if (near <= nearest) continue;
      nearest = near;
      found = thing ? 'covered' : { triangle, shares: [(first * places[a + 2]) / near, (second * places[b + 2]) / near, (third * places[c + 2]) / near] };
    }
    if (!found || found === 'covered') return found;
    const { base, shown, faces } = this.seen;
    const { shares } = found;
    const face = faces[found.triangle];
    const mixed = (places: ArrayLike<number>): Vector => [0, 1, 2].map((axis) => face.reduce((sum, vertex, corner) => sum + places[vertex * 3 + axis] * shares[corner], 0)) as Vector;
    return { place: mixed(base), at: mixed(shown), face, shares };
  }
}

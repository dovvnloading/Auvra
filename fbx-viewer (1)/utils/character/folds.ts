import type { CharacterKit, SparseShape } from './kit';
import { vertexNormals } from './surface';

/**
 * How the skin folds beside the nose and the mouth. The kit's face movements move single points of it far more than
 * those next to them, which shows as dents and cuts in the cheek. Here each movement is evened out over the skin there,
 * so a cheek bunches up softly. The lips, the nostrils and the lids keep every point as made. Where a movement draws the
 * mouth's corner out and up, one fold comes from the nose down past the mouth, and the cheek swells beside it.
 *
 * Lengths are the kit's decimetres; places are the unshaped body's own.
 */

/** How many times a movement is evened out with what is beside it, and how far each time. */
const ROUNDS = 14;
const GIVE = 0.55;

const smooth = (from: number, to: number, value: number): number => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** How freely the skin at a place is evened out: 1 on the cheeks, 0 on the lips, the nose, the lids and the rest of the body. */
const freedom = (x: number, y: number, z: number): number => {
  const side = Math.abs(x);
  const cheek = smooth(5.95, 6.2, y) * (1 - smooth(7.02, 7.16, y)) * smooth(0.55, 0.85, z);
  // The lips, and a rim round them that keeps their edge.
  const lips = smooth(1, 1.22, Math.hypot(side / 0.262, (y - 6.6) / 0.125));
  // The nose: its ball, its wings and what is under it.
  const nose = smooth(1, 1.25, Math.hypot(side / 0.185, (y - 6.9) / 0.13));
  return cheek * lips * nose;
};

/** The line a smile folds along, on the character's left: x, y, and how deep the fold is there. */
const FOLD: readonly (readonly [number, number, number])[] = [
  [0.215, 7.0, 0], [0.24, 6.94, 0.6], [0.268, 6.85, 1], [0.308, 6.75, 1], [0.35, 6.66, 0.8], [0.372, 6.57, 0.35], [0.372, 6.48, 0],
];
/** How wide the fold is, and how deep it and how high the cheek beside it get for how far the mouth's corner is drawn. */
const FOLD_WIDTH = 0.042;
const FOLD_DEPTH = 0.26;
const CHEEK_SWELL = 0.2;
/** The mouth's left corner, and which way a smile draws it. */
const CORNER = [0.267, 6.609, 1.415] as const;
const SMILE_WAY = [0.75, 0.66] as const;

/** How far in (below 0) or out the skin at a place on the left goes in a fold, for a mouth's corner drawn by 1. */
const foldAt = (x: number, y: number): number => {
  let nearest = Infinity;
  let side = 0;
  let depth = 0;
  for (let at = 1; at < FOLD.length; at += 1) {
    const [ax, ay, aDepth] = FOLD[at - 1];
    const [bx, by, bDepth] = FOLD[at];
    const [dx, dy] = [bx - ax, by - ay];
    const along = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    const [ox, oy] = [x - ax - dx * along, y - ay - dy * along];
    const away = Math.hypot(ox, oy);
    if (away >= nearest) continue;
    nearest = away;
    side = Math.sign(ox * -dy + oy * dx);
    depth = aDepth + (bDepth - aDepth) * along;
  }
  const off = nearest * side / FOLD_WIDTH;
  return depth * (CHEEK_SWELL * Math.exp(-(((off - 2.3) / 1.7) ** 2)) - FOLD_DEPTH * Math.exp(-(off * off)));
};

/** A vertex of the skin that gives, how freely, and what it is joined to. */
interface Giving { vertex: number; free: number; beside: readonly number[] }

/** A vertex that a fold moves: on which side of the face (0 left, 1 right), and how far for a mouth's corner drawn by 1. */
interface Folding { vertex: number; side: 0 | 1; by: readonly number[] }

interface Skin {
  giving: readonly Giving[];
  folding: readonly Folding[];
  /** The mouth's corners, left and right. */
  corners: readonly [number, number];
}

const skins = new WeakMap<CharacterKit, Skin>();

const readSkin = (kit: CharacterKit): Skin => {
  const known = skins.get(kit);
  if (known) return known;
  const { body, basePositions: places } = kit;
  const free = new Map<number, number>();
  const joined = new Map<number, Set<number>>();
  for (let at = 0; at < body.triangles.length; at += 3) {
    const vertices = [0, 1, 2].map((corner) => body.corners[body.triangles[at + corner]]);
    vertices.forEach((vertex, corner) => {
      if (!free.has(vertex)) free.set(vertex, freedom(places[vertex * 3], places[vertex * 3 + 1], places[vertex * 3 + 2]));
      if (!free.get(vertex)) return;
      const beside = joined.get(vertex) ?? new Set();
      beside.add(vertices[(corner + 1) % 3]).add(vertices[(corner + 2) % 3]);
      joined.set(vertex, beside);
    });
  }
  const normals = vertexNormals(body, places, kit.bodyVertexCount);
  const folding: Folding[] = [];
  for (const [vertex, share] of free) {
    if (!share) continue;
    const x = places[vertex * 3];
    const deep = foldAt(Math.abs(x), places[vertex * 3 + 1]) * share;
    if (Math.abs(deep) > 1e-4) folding.push({ vertex, side: x > 0 ? 0 : 1, by: [0, 1, 2].map((axis) => normals[vertex * 3 + axis] * deep) });
  }
  const cornerAt = (sign: number): number => {
    let [nearest, apart] = [0, Infinity];
    for (const vertex of free.keys()) {
      const away = Math.hypot(places[vertex * 3] - sign * CORNER[0], places[vertex * 3 + 1] - CORNER[1], places[vertex * 3 + 2] - CORNER[2]);
      if (away < apart) [nearest, apart] = [vertex, away];
    }
    return nearest;
  };
  const read: Skin = {
    giving: [...joined].map(([vertex, beside]) => ({ vertex, free: free.get(vertex)!, beside: [...beside] })),
    folding,
    corners: [cornerAt(1), cornerAt(-1)],
  };
  skins.set(kit, read);
  return read;
};

/** A face movement's shape with the skin beside the nose and mouth evened out, and folded where it smiles. */
export const evenFolds = (kit: CharacterKit, shape: SparseShape): SparseShape => {
  const { giving: skin, folding, corners } = readSkin(kit);
  const moves = new Float32Array(kit.basePositions.length);
  shape.vertices.forEach((vertex, at) => { for (let axis = 0; axis < 3; axis += 1) moves[vertex * 3 + axis] = shape.offsets[at * 3 + axis]; });
  const next = new Float32Array(skin.length * 3);
  for (let round = 0; round < ROUNDS; round += 1) {
    skin.forEach(({ vertex, free, beside }, at) => {
      for (let axis = 0; axis < 3; axis += 1) {
        let mean = 0;
        for (const other of beside) mean += moves[other * 3 + axis];
        const own = moves[vertex * 3 + axis];
        next[at * 3 + axis] = own + (mean / beside.length - own) * GIVE * free;
      }
    });
    skin.forEach(({ vertex }, at) => moves.set(next.subarray(at * 3, at * 3 + 3), vertex * 3));
  }
  const drawn = corners.map((vertex, side) => Math.max(0, moves[vertex * 3] * (side ? -1 : 1) * SMILE_WAY[0] + moves[vertex * 3 + 1] * SMILE_WAY[1]));
  for (const { vertex, side, by } of folding) for (let axis = 0; axis < 3; axis += 1) moves[vertex * 3 + axis] += by[axis] * drawn[side];
  const moved = new Set(shape.vertices);
  for (const { vertex } of skin) if (Math.hypot(moves[vertex * 3], moves[vertex * 3 + 1], moves[vertex * 3 + 2]) > 1e-5) moved.add(vertex);
  const vertices = Uint16Array.from(moved).sort();
  const offsets = new Float32Array(vertices.length * 3);
  vertices.forEach((vertex, at) => offsets.set(moves.subarray(vertex * 3, vertex * 3 + 3), at * 3));
  return { vertices, offsets };
};

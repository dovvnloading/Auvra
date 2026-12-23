import { fitItem } from './fit';
import { evenFolds } from './folds';
import type { CharacterKit, KitItem, SparseShape } from './kit';
import { vertexNormals } from './surface';
import { cross, dot, minus, readAt, type Vector } from './vectors';

/**
 * What a face movement does inside the mouth. The kit's movements are made for the face as seen from outside: as a jaw
 * drops, the lining of the cheeks slides out through them, and the tongue stays up at the roof of the mouth. Here each
 * movement is put right before it is used: the lining goes with the cheek over it, and the tongue with the jaw.
 *
 * Every movement is put right by itself and keeps the lining where it lies under the cheek, so any mix of them does.
 * Lengths are the kit's decimetres.
 */

/** Where the lining of the mouth lies in the body's pictures, and where on the body it is. */
const LINING_PICTURE = { left: 0.755, top: 0.855 } as const;
const onLining = (u: number, v: number, z: number): boolean => u > LINING_PICTURE.left && v > LINING_PICTURE.top && z < 1.6;

/** The kit vertices the lower teeth hang from, a back one and the front one: helpers, numbered from the end of the body. */
const JAW_BACK = 1038;
const JAW_FRONT = 1039;
/** What the upper teeth hang from. The upper lip just covers them; as the jaw drops they come out from under it, this far for each radian. */
const UPPER_TEETH = [1041, 1042, 1043, 1044, 1045] as const;
const UPPER_TEETH_SHOW = 0.13;
/** A jaw that turns less than this, in radians, has not moved. */
const JAW_MOVES = 0.01;

/** A tongue fills a shut mouth; as the jaw drops it settles onto the jaw's floor, losing this much of its height for each radian. */
const TONGUE_FLOOR = 6.3;
const TONGUE_SETTLES = 1.45;

/** The tip of a tongue keeps this far behind what the front of the lower gum hangs from, or it comes out through the gum. */
const TONGUE_BEHIND = 0.064;

/** The farthest the skin over the lining is looked for. */
const CHEEK_REACH = 0.6;
/** How much nearer the skin a movement may bring the lining, as a share of how far under it lies. */
const NEARER = 0.12;
/** How many times what the lining does is evened out with what is beside it. */
const EVENED = 6;

/** A vertex of the lining, and the place on the skin outside that covers it. */
interface Covered {
  vertex: number;
  /** Out from the mouth, to the skin over it. */
  out: Vector;
  /** How far under the skin it lies. */
  depth: number;
  corners: Vector;
  weights: Vector;
  /** How wholly it goes with the skin: 1 for the cheeks' sides, 0 for the roof and the throat. */
  follows: number;
}

interface Mouth {
  covered: readonly Covered[];
  /** The lining's vertices, but for those at the lips' edge, and what each is joined to. */
  lining: ReadonlyMap<number, readonly number[]>;
  tongue: readonly number[];
}

const readMouth = (kit: CharacterKit): Mouth => {
  const { body, basePositions: places } = kit;
  const inside = new Set<number>();
  const outside = new Set<number>();
  const skin: number[] = [];
  const joined = new Map<number, Set<number>>();
  for (let at = 0; at < body.triangles.length; at += 3) {
    const corners = [body.triangles[at], body.triangles[at + 1], body.triangles[at + 2]];
    const vertices = corners.map((corner) => body.corners[corner]);
    if (corners.every((corner, index) => onLining(body.uvs[corner * 2], body.uvs[corner * 2 + 1], places[vertices[index] * 3 + 2]))) {
      vertices.forEach((vertex, index) => {
        inside.add(vertex);
        const beside = joined.get(vertex) ?? new Set();
        beside.add(vertices[(index + 1) % 3]).add(vertices[(index + 2) % 3]);
        joined.set(vertex, beside);
      });
    } else {
      for (const vertex of vertices) outside.add(vertex);
      const [x, y, z] = readAt(places, vertices[0] * 3);
      if (Math.abs(x) < 1 && y > 5.7 && y < 7.4 && z > 0.2) skin.push(...vertices);
    }
  }
  const lining = new Map([...joined].filter(([vertex]) => !outside.has(vertex)).map(([vertex, beside]) => [vertex, [...beside]]));

  // The skin over each vertex: where a line out from it, away from the mouth, comes through.
  const normals = vertexNormals(body, places, kit.bodyVertexCount);
  const covered: Covered[] = [];
  for (const vertex of lining.keys()) {
    const from = readAt(places, vertex * 3);
    const [nx, ny, nz] = readAt(normals, vertex * 3);
    const out: Vector = [-nx, -ny, -nz];
    let nearest: Covered | null = null;
    for (let at = 0; at < skin.length; at += 3) {
      const a = readAt(places, skin[at] * 3);
      const ab = minus(readAt(places, skin[at + 1] * 3), a);
      const ac = minus(readAt(places, skin[at + 2] * 3), a);
      const p = cross(out, ac);
      const size = dot(ab, p);
      if (Math.abs(size) < 1e-9) continue;
      const s = minus(from, a);
      const u = dot(s, p) / size;
      const q = cross(s, ab);
      const v = dot(out, q) / size;
      const depth = dot(ac, q) / size;
      if (u < 0 || v < 0 || u + v > 1 || depth <= 0 || depth > (nearest?.depth ?? CHEEK_REACH)) continue;
      const side = Math.min(1, Math.max(0, (Math.abs(out[0]) - 0.25) / 0.4));
      nearest = { vertex, out, depth, corners: [skin[at], skin[at + 1], skin[at + 2]], weights: [1 - u - v, u, v], follows: side };
    }
    if (nearest) covered.push(nearest);
  }
  const tongue = new Set<number>();
  for (const item of kit.items) if (item.kind === 'tongue') for (const vertex of item.anchorVertices) tongue.add(vertex);
  return { covered, lining, tongue: [...tongue] };
};

const mouths = new WeakMap<CharacterKit, { mouth: Mouth; shapes: Map<number, SparseShape> }>();

/** How far a movement turns the jaw, in radians, and where about, up and forward: from how much more its front teeth drop than its back ones. */
export const jawTurn = (kit: CharacterKit, moveOf: (vertex: number) => Vector): { turn: number; hinge: readonly [number, number] } => {
  const [front, back] = [JAW_FRONT, JAW_BACK].map((helper) => kit.bodyVertexCount + helper).map((vertex) => ({ place: readAt(kit.basePositions, vertex * 3), move: moveOf(vertex) }));
  const turn = (back.move[1] - front.move[1]) / (front.place[2] - back.place[2]);
  return { turn, hinge: turn ? [front.place[1] - front.move[2] / turn, front.place[2] + front.move[1] / turn] : [front.place[1], back.place[2]] };
};

const putRight = (kit: CharacterKit, { covered, lining, tongue }: Mouth, shape: SparseShape): SparseShape => {
  const moves = new Map<number, Vector>();
  shape.vertices.forEach((vertex, at) => moves.set(vertex, readAt(shape.offsets, at * 3)));
  const moveOf = (vertex: number): Vector => moves.get(vertex) ?? [0, 0, 0];
  const places = kit.basePositions;

  const { turn, hinge } = jawTurn(kit, moveOf);
  if (Math.abs(turn) > JAW_MOVES) {
    for (const vertex of tongue) {
      const [, y, z] = readAt(places, vertex * 3);
      // The root of the tongue, behind the hinge, stays where it is.
      const free = Math.min(1, Math.max(0, (z - hinge[1]) / 0.25));
      moves.set(vertex, [0, -turn * (z - hinge[1]) * free - turn * TONGUE_SETTLES * Math.max(0, y - TONGUE_FLOOR), turn * (y - hinge[0]) * free]);
    }
    for (const helper of UPPER_TEETH) {
      const vertex = kit.bodyVertexCount + helper;
      const own = moveOf(vertex);
      moves.set(vertex, [own[0], own[1] - turn * UPPER_TEETH_SHOW, own[2]]);
    }
  }

  const skinMove = ({ corners, weights }: Covered): Vector => {
    const sum: Vector = [0, 0, 0];
    corners.forEach((corner, at) => moveOf(corner).forEach((value, axis) => { sum[axis] += value * weights[at]; }));
    return sum;
  };
  const skinMoves = covered.map(skinMove);
  if (skinMoves.some((move) => Math.hypot(...move) > 1e-4) || [...lining.keys()].some((vertex) => moves.has(vertex))) {
    const held = new Map<number, number>();
    covered.forEach(({ vertex, follows }, at) => {
      if (!follows) return;
      held.set(vertex, follows);
      const own = moveOf(vertex);
      moves.set(vertex, own.map((value, axis) => value + (skinMoves[at][axis] - value) * follows) as Vector);
    });
    // Evened out from the lips' edge in, so the lining neither folds where one rule gives way to the next.
    for (let round = 0; round < EVENED; round += 1) {
      const next = new Map<number, Vector>();
      for (const [vertex, beside] of lining) {
        const mean: Vector = [0, 0, 0];
        for (const other of beside) moveOf(other).forEach((value, axis) => { mean[axis] += value / beside.length; });
        const give = 0.5 * (1 - 0.7 * (held.get(vertex) ?? 0));
        next.set(vertex, moveOf(vertex).map((value, axis) => value + (mean[axis] - value) * give) as Vector);
      }
      for (const [vertex, move] of next) moves.set(vertex, move);
    }
    // Last, none comes nearer the skin over it than it may.
    covered.forEach(({ vertex, out, depth }, at) => {
      const move = moveOf(vertex);
      const over = dot(minus(move, skinMoves[at]), out) - depth * NEARER;
      if (over > 0) moves.set(vertex, [move[0] - out[0] * over, move[1] - out[1] * over, move[2] - out[2] * over]);
    });
  }
  const vertices = Uint16Array.from(moves.keys()).sort();
  const offsets = new Float32Array(vertices.length * 3);
  vertices.forEach((vertex, at) => offsets.set(moveOf(vertex), at * 3));
  return { vertices, offsets };
};

/** How deep in the mouth no light reaches, and how near the lips it all does. */
const MOUTH_DARK: Readonly<Record<string, number>> = { teeth: 0.72, tongue: 0.86 };
const MOUTH_LIGHT = 1.42;
const DARKEST = 0.12;
/** The lower teeth lie in the shade of the lip and the teeth above them. */
const LOWER_TEETH_SHADE = 0.68;

/** Whether a vertex of the teeth is of the upper jaw's: it hangs from the head and not from the jaw. */
export const isUpperJaw = (kit: CharacterKit, teeth: KitItem, vertex: number): boolean => UPPER_TEETH.some((helper) => kit.bodyVertexCount + helper === teeth.anchorVertices[vertex * 3]);

/** How much light reaches each vertex of what is in the mouth, 0 to 1: it darkens towards the throat. Null for what is not. */
export const mouthLight = (kit: CharacterKit, item: KitItem): Float32Array | null => {
  if (item.kind !== 'teeth' && item.kind !== 'tongue') return null;
  const places = fitItem(item, kit.basePositions);
  const dark = MOUTH_DARK[item.kind];
  return Float32Array.from({ length: item.vertexCount }, (_, vertex) => {
    const share = Math.min(1, Math.max(0, (places[vertex * 3 + 2] - dark) / (MOUTH_LIGHT - dark)));
    const light = DARKEST + (1 - DARKEST) * share * share * (3 - 2 * share);
    const lower = item.kind === 'teeth' && !isUpperJaw(kit, item, vertex);
    return lower ? light * LOWER_TEETH_SHADE : light;
  });
};

const mouthOf = (kit: CharacterKit) => {
  let known = mouths.get(kit);
  if (!known) {
    known = { mouth: readMouth(kit), shapes: new Map() };
    mouths.set(kit, known);
  }
  return known;
};

/** The vertices of the mouth's lining, but for those at the lips' edge, and those a tongue hangs from. */
export const liningOf = (kit: CharacterKit): ReadonlySet<number> => new Set(mouthOf(kit).mouth.lining.keys());
export const tongueOf = (kit: CharacterKit): readonly number[] => mouthOf(kit).mouth.tongue;

/** A movement of the face with the skin beside the mouth evened out and the inside of the mouth put right. */
export const rightShape = (kit: CharacterKit, shape: SparseShape): SparseShape => putRight(kit, mouthOf(kit).mouth, evenFolds(kit, shape));

/** Draws back the tongue of a body whose jaw has come too short for it: its tip the whole way, and less and less towards its root. */
export const keepTongueIn = (kit: CharacterKit, positions: Float32Array): void => {
  const { tongue } = mouthOf(kit).mouth;
  const reach = tongue.map((vertex) => positions[vertex * 3 + 2]);
  const [back, front] = [Math.min(...reach), Math.max(...reach)];
  const over = front - (positions[(kit.bodyVertexCount + JAW_FRONT) * 3 + 2] - TONGUE_BEHIND);
  if (over <= 0 || front <= back) return;
  tongue.forEach((vertex, at) => { positions[vertex * 3 + 2] -= (over * (reach[at] - back)) / (front - back); });
};

/** A face movement's shape, by its number in the kit, put right. Worked out once and kept. */
export const faceShape = (kit: CharacterKit, index: number): SparseShape => {
  const known = mouthOf(kit);
  let shape = known.shapes.get(index);
  if (!shape) {
    shape = rightShape(kit, kit.shape(index));
    known.shapes.set(index, shape);
  }
  return shape;
};

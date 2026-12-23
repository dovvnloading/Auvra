import type { TailorsKit } from './layers';
import type { Vector } from '../vectors';
import { bodyMapOf, downArm, type Joints } from './bodyMap';
import { ClothMesh } from './clothMesh';
import { hangFree, type Hanging } from './skirts';

/** A place on the kit's own body, for saying where cloth ends and where its seams run: on the left half, `right` or not. */
export interface OnBody {
  x: number;
  y: number;
  z: number;
  right: boolean;
  /** How much of it moves with the arm, 0 to 1, and how far down the arm it is; off the arm, before its start. */
  arm: number;
  down: number;
  /** How far out from the armhole it is: above 0 on the sleeve's side. */
  sleeve: number;
  /** In front of the seam down the side, over the shoulder and under the arm, or behind it. */
  front: number;
  /** On an arm: how far under the middle of the arm it is. */
  under: number;
  /** On a leg: how far towards the other leg from its middle it is. */
  inside: number;
}

/** The edges cloth can have. */
export type EdgeName = 'neck' | 'hem' | 'cuff' | 'armhole' | 'waist' | 'front' | 'collar';
/** The seams it is sewn together at; at a join the cloth runs on, and is only cut apart to lie flat. */
export type SeamName = 'armhole' | 'side' | 'shoulder' | 'under' | 'inside' | 'middle' | 'notch' | 'join';

/** A value that is above 0 where there is cloth and 0 along its edge, about as large as that is far away. */
export type Edge = (at: OnBody) => number;

/** The pieces a garment is cut in, in the order the painter numbers them. */
export const PIECES = ['front', 'back', 'left sleeve', 'right sleeve', 'left front', 'right front', 'left back', 'right back', 'collar', 'cord', 'other'] as const;
export type PieceName = (typeof PIECES)[number];

/** What a garment is cut as on the kit's own body. */
export interface Pattern {
  edges: readonly { name: EdgeName; at: Edge }[];
  /** It is cut in two halves, sewn together down the middle, as trousers are; or only its front is, as a jacket's. */
  halves?: 'all' | 'front';
  /** How far to the right of the middle its front is parted. */
  aside?: number;
  /** Its hem is cut at FREE_FROM and goes on down to this height, hanging free. */
  freeTo?: number;
  /** About how long a side of its triangles is. */
  fine: number;
  /** It hangs round both legs as one, as a shirt does and trousers do not. */
  whole?: boolean;
  /** It is not cut from cloth laid over the body, and has no other edges. */
  own?: OwnCloth;
}

const ARMHOLE: readonly [number, number] = [1.75, 5.65];

const smooth = (value: number, from: number, to: number): number => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** Where the seam down the side of the leg and the trunk and over the shoulder runs, from the middle of the body forwards. */
const sideSeam = (y: number): number => (y > 0 ? 0.3 - 0.27 * smooth(y, 3.4, 5.4) : 0.3 - 0.35 * smooth(-y, 3.6, 7.4));

export const onBody = (joints: Joints, [x, y, z]: Vector, armShare: number): OnBody => {
  const right = x < 0;
  const side = right ? -1 : 1;
  const arm = Math.max(0, armShare * side);
  const down = arm > 0.02 ? downArm(joints, [x, y, z], side) : -1;
  const across = Math.abs(x);
  const beside = arm > 0.3 || y > 4.25;
  const sleeve = beside ? 0.995 * (across - ARMHOLE[0]) - 0.103 * (y - ARMHOLE[1]) : -1;
  let front = z - sideSeam(y);
  let under = 0;
  if (sleeve > 0) {
    // Round the arm: which side of the upright sheet through the middle of the arm it is on.
    const { shoulder, elbow, wrist } = joints;
    const upper = Math.hypot(...[0, 1, 2].map((axis) => elbow[axis] - shoulder[axis]));
    const lower = smooth(down, upper - 0.7, upper + 0.7);
    const way = [0, 1, 2].map((axis) => (elbow[axis] - shoulder[axis]) * (1 - lower) + (wrist[axis] - elbow[axis]) * lower);
    const length = Math.hypot(...way);
    const share = Math.max(-0.2, Math.min(1.2, down < upper ? down / upper : (down - upper) / Math.hypot(...[0, 1, 2].map((axis) => wrist[axis] - elbow[axis]))));
    const [from, to] = down < upper ? [shoulder, elbow] : [elbow, wrist];
    const middle = [0, 1, 2].map((axis) => from[axis] + (to[axis] - from[axis]) * share);
    const flat = Math.hypot(way[0], way[2]) || 1;
    const [offX, offY, offZ] = [across - middle[0], y - middle[1], z - middle[2]];
    front = (-way[2] * offX + way[0] * offZ) / flat;
    const up = [-way[0] * way[1], flat * flat, -way[2] * way[1]].map((value) => value / (flat * length));
    under = -(up[0] * offX + up[1] * offY + up[2] * offZ);
  }
  return { x: across, y, z, right, arm, down, sleeve, front, under, inside: joints.hip[0] + (joints.knee[0] - joints.hip[0]) * smooth(-y, 0.5, 3.7) - across };
};

/** Vertices in even rows and columns, row by row from the top. */
export interface Net {
  columns: number;
  rows: number;
  /** Its last column is beside its first. */
  round: boolean;
  points: readonly number[];
}

/** Cloth as it is cut out: laid on the kit's own body, its triangles even. */
export interface CutCloth {
  mesh: ClothMesh;
  /** Each vertex on the body. */
  spots: OnBody[];
  /** The piece each triangle is of. */
  pieces: PieceName[];
  /** The edges cloth is cut apart along and sewn together again, and those it ends at. */
  sewn: Map<number, SeamName>;
  rims: Map<number, EdgeName>;
  /** How far each vertex is from each kind of edge and seam the cloth has. */
  away: ReadonlyMap<EdgeName | SeamName, Float32Array>;
  /** The vertices that hang free of the body. */
  hanging: ReadonlyMap<number, Hanging>;
  /** The net those make with the edge they hang from, if they go about the legs. */
  net?: Net;
  /** Those of ends that hang down the chest: which end, from 1 on, and how far below where that comes free. */
  ends?: ReadonlyMap<number, { end: number; down: number }>;
  /** About where a vertex of a triangle goes on its flat piece, if that is known: across and down. */
  laid?: (vertex: number, triangle: number) => readonly [number, number];
  /** That is just where it goes. */
  exact?: boolean;
}

/** Cloth with a shape of its own: gloves, belts, scarves. How it is cut, where it lies on a body as large as that is with what is under it, and the body vertices no one sees. */
export type OwnCloth = (kit: TailorsKit) => { cut: CutCloth; puts: (positions: Float32Array) => Float32Array; hides: number[] };

/** How far places are from the nearest of some edges of a mesh. */
export const farFrom = (mesh: ClothMesh, lines: readonly number[], places: ArrayLike<number>, count: number): Float32Array => {
  const from = mesh.places;
  const ends = lines.map((line) => ClothMesh.ends(line).map((vertex) => vertex * 3));
  return Float32Array.from({ length: count }, (_, at) => {
    const [x, y, z] = [places[at * 3], places[at * 3 + 1], places[at * 3 + 2]];
    let least = Infinity;
    for (const [a, b] of ends) {
      const [dx, dy, dz] = [from[b] - from[a], from[b + 1] - from[a + 1], from[b + 2] - from[a + 2]];
      const [px, py, pz] = [x - from[a], y - from[a + 1], z - from[a + 2]];
      const share = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1)));
      least = Math.min(least, (px - dx * share) ** 2 + (py - dy * share) ** 2 + (pz - dz * share) ** 2);
    }
    return Math.sqrt(least);
  });
};

/** Which piece each triangle is of, and the seams between them, from the lines cloth was cut along. */
const sewnOf = (mesh: ClothMesh, spots: readonly OnBody[], halves: boolean): Pick<CutCloth, 'pieces' | 'sewn'> => {
  const { triangles, seams } = mesh;
  const parents = Int32Array.from({ length: triangles.length / 3 }, (_, triangle) => triangle);
  const lead = (triangle: number): number => {
    let at = triangle;
    while (parents[at] !== at) {
      parents[at] = parents[parents[at]];
      at = parents[at];
    }
    return at;
  };
  const uses = mesh.edges();
  for (const [edge, [one, two]] of uses) if (two !== undefined && !seams.has(edge)) parents[lead(one / 3)] = lead(two / 3);
  const sums = new Map<number, { sleeve: number; front: number; right: number; count: number }>();
  triangles.forEach((vertex, at) => {
    const of = lead(Math.floor(at / 3));
    if (!sums.has(of)) sums.set(of, { sleeve: 0, front: 0, right: 0, count: 0 });
    const sum = sums.get(of)!;
    sum.sleeve += spots[vertex].sleeve;
    sum.front += spots[vertex].front;
    sum.right += spots[vertex].right ? 1 : 0;
    sum.count += 1;
  });
  const names = new Map([...sums].map(([of, { sleeve, front, right, count }]) => {
    const share = right / count;
    const face = front > 0 ? 'front' : 'back';
    const name: PieceName = sleeve > 0 ? (share > 0.5 ? 'right sleeve' : 'left sleeve') : share > 0.2 && share < 0.8 ? face : `${share > 0.5 ? 'right' : 'left'} ${face}`;
    return [of, { name, sleeve: sleeve > 0, front: front > 0 }] as const;
  }));
  const sewn = new Map<number, SeamName>();
  for (const edge of seams) {
    const [one, two] = uses.get(edge) ?? [];
    if (two === undefined) continue;
    const [a, b] = [names.get(lead(one / 3))!, names.get(lead(two / 3))!];
    const [from, to] = ClothMesh.ends(edge).map((vertex) => spots[vertex]);
    if (a.sleeve !== b.sleeve) sewn.set(edge, 'armhole');
    else if (a.sleeve) {
      if (a.front !== b.front && from.under + to.under > 0) sewn.set(edge, 'under');
    } else if (a.front !== b.front) sewn.set(edge, from.y > 5 ? 'shoulder' : from.y < 0 && from.inside + to.inside > 0 ? 'inside' : 'side');
    else if (halves && a.name !== b.name) sewn.set(edge, 'middle');
  }
  return { pieces: Array.from(parents, (_, triangle) => names.get(lead(triangle))!.name), sewn };
};

export const cutOut = (kit: TailorsKit, { edges, fine, halves, aside = 0, freeTo, whole }: Pattern): CutCloth => {
  const map = bodyMapOf(kit);
  const { triangles, arm, joints } = map;
  const { even, skin } = whole ? map.whole : map;
  const mesh = new ClothMesh(even);
  const spot = (vertex: number): OnBody => onBody(joints, [mesh.places[vertex * 3], mesh.places[vertex * 3 + 1], mesh.places[vertex * 3 + 2]], mesh.mix(arm, vertex));
  // Only the skin that is anywhere near cloth is taken up.
  const numbers = new Map<number, number>();
  for (const body of triangles) {
    if (!numbers.has(body)) numbers.set(body, mesh.add([body, body, body], [1, 0, 0]));
    mesh.triangles.push(numbers.get(body)!);
  }
  const reaches = Array.from({ length: mesh.count }, (_, vertex) => {
    const at = spot(vertex);
    return Math.min(...edges.map((edge) => edge.at(at)));
  });
  mesh.keep((a, b, c) => Math.max(reaches[a], reaches[b], reaches[c]) > -0.5);
  mesh.refine(fine * 1.7);
  for (const { at } of edges) {
    mesh.cut((vertex) => at(spot(vertex)));
    const values = Array.from({ length: mesh.count }, (_, vertex) => at(spot(vertex)));
    mesh.keep((a, b, c) => values[a] + values[b] + values[c] > 1e-6);
  }
  const lines: ((at: OnBody) => number)[] = [({ sleeve }) => sleeve, ({ front }) => front];
  for (const line of lines) for (const edge of mesh.cut((vertex) => line(spot(vertex)))) mesh.seams.add(edge);
  if (halves) {
    for (const edge of mesh.cut((vertex) => mesh.places[vertex * 3] + aside)) {
      if (halves === 'all' || ClothMesh.ends(edge).every((vertex) => mesh.places[vertex * 3 + 2] > 0)) mesh.seams.add(edge);
    }
  }
  mesh.even(fine, skin, triangles);
  const spots = Array.from({ length: mesh.count }, (_, vertex) => spot(vertex));
  const rims = new Map<number, EdgeName>();
  for (const [edge, on] of mesh.edges()) {
    if (on.length !== 1) continue;
    const ends = ClothMesh.ends(edge).map((vertex) => spots[vertex]);
    const off = edges.map(({ at }) => Math.abs(at(ends[0])) + Math.abs(at(ends[1])));
    rims.set(edge, edges[off.indexOf(Math.min(...off))].name);
  }
  const { pieces, sewn } = sewnOf(mesh, spots, Boolean(halves));
  const free = freeTo === undefined ? null : hangFree(kit, { mesh, spots, pieces, sewn, rims }, freeTo, fine);
  const named = new Map<EdgeName | SeamName, number[]>();
  for (const [edge, name] of [...rims, ...sewn]) named.set(name, [...(named.get(name) ?? []), edge]);
  return { mesh, spots, rims, sewn, pieces, hanging: free?.hanging ?? new Map(), ...(free ? { net: free.net } : {}), away: new Map([...named].map(([name, held]) => [name, farFrom(mesh, held, mesh.places, mesh.count)] as const)) };
};

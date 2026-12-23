import type { KitItem } from '../kit';
import type { FreeNet, LooseCloth } from '../looseCloth';
import { bodyMapOf } from './bodyMap';
import { ClothMesh } from './clothMesh';
import { cutOut, farFrom, onBody, type CutCloth, type EdgeName, type Pattern, type PieceName, type SeamName } from './cutting';
import { putOn, type Sits } from './fitting';
import type { Solid, TailorsKit } from './layers';
import { layFlat, type FlatCloth } from './pieces';
import { sew, trimsOn, type Finish, type Trim } from './sewing';
import { FREE_FROM } from './skirts';
import { cutStrip, placeStrip, type Strip, type StripId } from './strips';
import type { TailoredCloth } from './tailored';

/** Everything a tailor needs to know to make a garment. */
export interface Making {
  pattern: Pattern;
  /** How it sits, once it is known how far each vertex is from its edges. */
  sits?: (cut: CutCloth) => Sits;
  finish: (name: EdgeName | SeamName, piece: PieceName, rim: boolean) => Finish;
  trims: readonly Trim[];
  /** What is sewn on along its neckline. */
  strip?: StripId;
  /** How many pleats go round it from its waistband down. */
  pleats?: number;
  /** How large its weave or grain is beside that of other clothes: small things are made of finer stuff. */
  weave?: number;
  /** An edge its cloth is not folded in at: the threads of a fringe. */
  raw?: EdgeName;
  /** It goes round the neck: under a collar, or over it. What goes under is a band there, so many of its first vertices. */
  round?: 'under' | 'over';
  band?: number;
  /** How thick its cloth is, in decimetres. */
  thick: number;
  /** How far inside each edge skin can still be seen under it. */
  shows: Partial<Record<EdgeName, number>>;
}

/** A garment cut, sewn and laid flat, before it is put on anyone. */
export interface Cut {
  making: Making;
  cut: CutCloth;
  /** Where it is on a body, and over the shoes that wears. */
  puts: (positions: Float32Array, shoes: readonly Solid[]) => Float32Array;
  flat: FlatCloth;
  cloth: TailoredCloth;
  strip: Strip | null;
  /** The body vertices no one sees while it is worn, in order. */
  hides: number[];
}

/** How far the cloth is folded in at an edge, in decimetres: less where it hangs free, or it would come through its own folds. */
const TURNED_IN = 0.12;
const TURNED_IN_FREE = 0.05;

export const cutGarment = (kit: TailorsKit, making: Making): Cut => {
  const own = making.pattern.own?.(kit);
  const cut = own?.cut ?? cutOut(kit, making.pattern);
  const { mesh, rims } = cut;
  const sits = making.sits?.(cut);
  const puts: Cut['puts'] = (positions, shoes) => (sits ? putOn(kit, cut, positions, sits, shoes) : own!.puts(positions));
  const hung = sits ? putOn(kit, cut, kit.basePositions, { ...sits, steps: 0 }) : puts(kit.basePositions, []);
  const strip = making.strip ? cutStrip(cut, making.strip) : null;
  const flat = layFlat(cut, (a, b) => Math.hypot(hung[a * 3] - hung[b * 3], hung[a * 3 + 1] - hung[b * 3 + 1], hung[a * 3 + 2] - hung[b * 3 + 2]), strip ? [strip] : []);
  const sewn: TailoredCloth = { sewn: sew(cut, flat, making.finish, strip), side: flat.side, trims: trimsOn(cut, flat, making.trims), pleats: making.pleats ?? 0, weave: making.weave ?? 1 };
  if (own) return { making, cut, puts, flat, strip, cloth: sewn, hides: own.hides };
  const { triangles, arm, joints } = bodyMapOf(kit);
  const base = kit.basePositions;
  const under = [...new Set(triangles)].filter((vertex) => {
    const at = onBody(joints, [base[vertex * 3], base[vertex * 3 + 1], base[vertex * 3 + 2]], arm[vertex]);
    return making.pattern.edges.every((edge) => edge.at(at) > 0);
  }).sort((a, b) => a - b);
  const places = Float32Array.from(under.flatMap((vertex) => [base[vertex * 3], base[vertex * 3 + 1], base[vertex * 3 + 2]]));
  const names = [...new Set(rims.values())];
  const off = names.map((name) => farFrom(mesh, [...rims].filter(([, own]) => own === name).map(([edge]) => edge), places, under.length));
  const hides = under.filter((_, at) => names.every((name, index) => off[index][at] > (making.shows[name] ?? 0.5)));
  return { making, cut, puts, flat, strip, cloth: sewn, hides };
};

/** Whether a garment is over a place on the body: given three body vertices round it and their shares. */
export const isOver = (kit: TailorsKit, { pattern: { edges, own } }: Making, vertices: readonly number[], weights: readonly number[]): boolean => {
  if (own) return false;
  const { arm, joints } = bodyMapOf(kit);
  const base = kit.basePositions;
  const mean = (of: (vertex: number) => number) => vertices.reduce((sum, vertex, at) => sum + weights[at] * of(vertex), 0);
  if (vertices.some((vertex) => vertex >= kit.bodyVertexCount)) return false;
  const at = onBody(joints, [mean((vertex) => base[vertex * 3]), mean((vertex) => base[vertex * 3 + 1]), mean((vertex) => base[vertex * 3 + 2])], mean((vertex) => arm[vertex]));
  return edges.every((edge) => edge.at(at) > 0);
};

/** The runs of numbers in a list that is in order: the first and last of each. */
const runsOf = (numbers: readonly number[]): Uint16Array => {
  const runs: number[] = [];
  for (const number of numbers) {
    if (runs.length && runs[runs.length - 1] === number - 1) runs[runs.length - 1] = number;
    else runs.push(number, number);
  }
  return Uint16Array.from(runs);
};

type Triple = [number, number, number];
const unitOf = ([x, y, z]: Triple): Triple => {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
};

/** Cloth that hangs free no farther down than this, as below the hem of a shirt, goes with the body as it is. */
const LEAST_FREE = 1;

/** How a garment's cloth falls. */
export type Falls = Pick<LooseCloth, 'bends'> & Pick<FreeNet, 'feel'>;

/** What of a garment hangs free, for add-on vertices that go with vertices of its mesh. */
const freeOf = ({ mesh, hanging, net, ends }: CutCloth, on: readonly number[], { bends, feel }: Falls): LooseCloth | null => {
  if (!hanging.size && !ends?.size) return null;
  const free = {
    ends: Uint8Array.from(on, (vertex) => (hanging.has(vertex) ? 1 : ends?.get(vertex)?.end ?? 0)),
    down: Float32Array.from(on, (vertex) => (hanging.has(vertex) ? FREE_FROM - hanging.get(vertex)!.y : ends?.get(vertex)?.down ?? 0)),
    bends,
  };
  if (!net || Math.max(...free.down) < LEAST_FREE) return { ...free, net: null };
  const { columns, rows, round, points } = net;
  const place = new Int32Array(mesh.count).fill(-1);
  points.forEach((vertex, point) => { if (point >= columns) place[vertex] = point; });
  const at = Float32Array.from(on.flatMap((vertex) => (place[vertex] < 0 ? [-1, -1] : [place[vertex] % columns, Math.floor(place[vertex] / columns)])));
  return { ...free, net: { columns, rows, round, points: Uint32Array.from(points), at, feel } };
};

/** Puts a cut garment on a body, as an add-on that hangs from that body's skin. `over` is the body as large as it is with what is worn under the garment, and `shoes` those it wears. */
export const wear = ({ making, cut, puts, flat, strip, hides }: Cut, positions: Float32Array, name: Pick<KitItem, 'id' | 'label' | 'slot'>, over: Float32Array = positions, shoes: readonly Solid[] = [], falls: Falls | null = null): KitItem => {
  const { mesh, rims } = cut;
  const at = puts(over, shoes);
  const { count, triangles } = mesh;
  const placeOf = (vertex: number): Triple => [at[vertex * 3], at[vertex * 3 + 1], at[vertex * 3 + 2]];
  const normals = new Float32Array(count * 3);
  for (let triangle = 0; triangle < triangles.length; triangle += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => placeOf(triangles[triangle + corner]));
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const way = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (let corner = 0; corner < 3; corner += 1) for (let axis = 0; axis < 3; axis += 1) normals[triangles[triangle + corner] * 3 + axis] += way[axis];
  }

  // The cloth is folded in all along its edges, which is what shows how thick it is.
  const places: number[] = [...at];
  const on = Array.from({ length: count }, (_, vertex) => vertex);
  const corners = [...flat.corners];
  const uvs = [...flat.uvs];
  const faces = [...flat.triangles];
  const inwards = new Map<number, [number, number]>();
  const edges: [number, number][] = [];
  for (let corner = 0; corner < flat.triangles.length; corner += 1) {
    const [a, b, tip] = [corner, corner % 3 === 2 ? corner - 2 : corner + 1, corner % 3 ? corner - 1 : corner + 2].map((other) => flat.triangles[other]);
    const [one, two] = [a, b].map((other) => flat.corners[other]);
    const rim = rims.get(ClothMesh.edge(one, two));
    if (!rim || rim === making.raw) continue;
    edges.push([a, b]);
    const square = (from: readonly number[], to: readonly number[], far: readonly number[]): number[] => {
      const along = to.map((value, axis) => value - from[axis]);
      const out = far.map((value, axis) => value - from[axis]);
      const share = along.reduce((sum, value, axis) => sum + value * out[axis], 0) / (along.reduce((sum, value) => sum + value * value, 0) || 1);
      const way = out.map((value, axis) => value - along[axis] * share);
      const length = Math.hypot(...way) || 1;
      return way.map((value) => value / length);
    };
    const level = square(...([a, b, tip].map((other) => [flat.uvs[other * 2], flat.uvs[other * 2 + 1]]) as [number[], number[], number[]]));
    for (const end of [a, b]) {
      const known = inwards.get(end) ?? [0, 0];
      inwards.set(end, [known[0] + level[0], known[1] + level[1]]);
    }
  }
  // It lies along the cloth it is folded against: towards the vertices beside each that are not on the edge.
  const byVertex = new Map<number, Triple>([...inwards.keys()].map((corner) => [flat.corners[corner], [0, 0, 0]]));
  for (const edge of mesh.edges().keys()) {
    const [a, b] = ClothMesh.ends(edge);
    for (const [vertex, other] of [[a, b], [b, a]]) {
      const way = byVertex.get(vertex);
      if (!way || byVertex.has(other)) continue;
      const toward = unitOf([0, 1, 2].map((axis) => at[other * 3 + axis] - at[vertex * 3 + axis]) as Triple);
      for (let axis = 0; axis < 3; axis += 1) way[axis] += toward[axis];
    }
  }
  const turnedIn = (vertex: number): number => (cut.hanging.has(vertex) ? TURNED_IN_FREE : TURNED_IN);
  const folded = new Map<number, [number, number]>();
  for (const [vertex, way] of byVertex) {
    const inward = unitOf(way);
    const facing = unitOf([normals[vertex * 3], normals[vertex * 3 + 1], normals[vertex * 3 + 2]]);
    const thick = Math.max(0.012, making.thick);
    const rows = [0.15, 1].map((share, row) => {
      for (let axis = 0; axis < 3; axis += 1) places.push(at[vertex * 3 + axis] - facing[axis] * thick * (row ? 1.5 : 1) + inward[axis] * turnedIn(vertex) * share);
      on.push(vertex);
      return on.length - 1;
    });
    folded.set(vertex, rows as [number, number]);
  }
  const inner = new Map<number, [number, number]>();
  for (const [corner, way] of inwards) {
    const length = Math.hypot(...way) || 1;
    const rows = folded.get(flat.corners[corner])!.map((vertex, row) => {
      corners.push(vertex);
      const by = ((row ? turnedIn(on[vertex]) : 0.01) / flat.side) / length;
      uvs.push(flat.uvs[corner * 2] + way[0] * by, flat.uvs[corner * 2 + 1] + way[1] * by);
      return corners.length - 1;
    });
    inner.set(corner, rows as [number, number]);
  }
  for (const [a, b] of edges) {
    const [[a1, a2], [b1, b2]] = [inner.get(a)!, inner.get(b)!];
    faces.push(b, a, a1, b, a1, b1, b1, a1, a2, b1, a2, b2);
  }

  const outside = flat.triangles.length / 3;
  const collar = faces.length / 3;
  const seamed = on.length;
  if (strip) {
    const placed = placeStrip(strip, at, normals, triangles);
    const first = on.length;
    for (const value of placed) places.push(value);
    const [left, top] = flat.others[0];
    const start = corners.length;
    for (let own = 0; own < placed.length / 3; own += 1) {
      const { from, to, share } = strip.columns[own % strip.columns.length];
      on.push(share > 0.5 ? to : from);
      corners.push(first + own);
      uvs.push(left + strip.cloth[own * 2] / flat.side, top + strip.cloth[own * 2 + 1] / flat.side);
    }
    for (const corner of strip.triangles) faces.push(start + corner);
  }

  const vertexCount = on.length;
  const anchorVertices = new Uint16Array(vertexCount * 3);
  const anchorWeights = new Float32Array(vertexCount * 3);
  const anchorOffsets = new Float32Array(vertexCount * 3);
  on.forEach((vertex, own) => {
    for (let one = 0; one < 3; one += 1) {
      anchorVertices[own * 3 + one] = mesh.on[vertex * 3 + one];
      anchorWeights[own * 3 + one] = mesh.shares[vertex * 3 + one];
    }
    for (let axis = 0; axis < 3; axis += 1) {
      let skin = 0;
      for (let one = vertex * 3; one < vertex * 3 + 3; one += 1) skin += mesh.shares[one] * positions[mesh.on[one] * 3 + axis];
      anchorOffsets[own * 3 + axis] = places[own * 3 + axis] - skin;
    }
  });
  const free = falls && freeOf(cut, on, falls);
  const standsOff: KitItem['standsOff'] = making.round === 'over' ? [0, making.band ?? 0] : strip ? [seamed, vertexCount] : undefined;
  return {
    ...name, kind: 'clothes', depth: 0, vertexCount, anchorVertices, anchorWeights, anchorOffsets, scales: [null, null, null],
    surface: { corners: Uint16Array.from(corners), uvs: Float32Array.from(uvs), triangles: Uint16Array.from(faces) },
    covers: { outside, collar, hooded: making.strip === 'hood', round: making.round ?? null, band: making.band ?? 0 }, ...(standsOff ? { standsOff } : {}), ...(free ? { loosely: free } : {}), hiddenRuns: hides.length ? runsOf(hides) : null, offSkin: null, underCloth: null, thumbUrl: null, material: { mode: 'opaque', doubleSided: true } as KitItem['material'],
  };
};

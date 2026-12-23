import { fitItem } from '../fit';
import type { CharacterKit, KitItem } from '../kit';
import { vertexNormals } from '../surface';
import { jointsOf } from './bodyMap';
import { SurfaceFinder } from './finder';

/** How clothes lie over one another. Lengths are decimetres. */

/** What the tailor and the layers need to know of a body. */
export type TailorsKit = Pick<CharacterKit, 'body' | 'bodyVertexCount' | 'basePositions' | 'bones' | 'weightBones' | 'weightValues'>;

/** Cloth lies at least so far under what is over it, and is looked for so far round. */
const UNDER = 0.035;
const LOOK = 0.7;
/** A hood stands farther out than other cloth. */
const LOOK_FOR_HOODS = 1.4;
/** A hand comes out of a sleeve: of a glove, what is farther through one than this is past its end, not under it. */
const OUT_OF_SLEEVE = 0.26;
/** So far inside the edge of what is over it, cloth is not drawn. */
const UNSEEN = 1.1;
/** The most clothes under it hold a garment off the skin. */
const PADDED = 0.5;

/** Something worn that cloth lies on as it lies on the body: shoes. */
export interface Solid {
  places: Float32Array;
  /** How high each of its vertices is on the kit's own body. */
  heights: Float32Array;
  triangles: Uint32Array;
}

export const solidOf = (kit: TailorsKit, positions: Float32Array, item: KitItem): Solid => {
  const own = fitItem(item, kit.basePositions);
  const { corners, triangles } = item.surface;
  return {
    places: fitItem(item, positions),
    heights: Float32Array.from({ length: item.vertexCount }, (_, vertex) => own[vertex * 3 + 1]),
    triangles: Uint32Array.from(triangles, (corner) => corners[corner]),
  };
};

/** The triangles of a garment's outside, by its vertices, and how many of them there are before those of its collar. */
const facesOf = ({ covers, surface: { corners, triangles } }: KitItem): { faces: Uint32Array; cloth: number } => {
  const cloth = covers ? covers.outside * 3 : triangles.length;
  const faces = Uint32Array.from([...triangles.subarray(0, cloth), ...(covers ? triangles.subarray(covers.collar * 3) : [])], (corner) => corners[corner]);
  return { faces, cloth };
};

/** Makes a value of each body vertex run smoothly into those beside it. */
const evenOut = ({ body: { corners, triangles } }: TailorsKit, values: Float32Array): void => {
  const sums = new Float32Array(values.length);
  const counts = new Uint16Array(values.length);
  for (let round = 0; round < 6; round += 1) {
    sums.fill(0);
    counts.fill(0);
    for (let at = 0; at < triangles.length; at += 3) {
      const [a, b, c] = [corners[triangles[at]] >>> 0, corners[triangles[at + 1]] >>> 0, corners[triangles[at + 2]] >>> 0];
      const sum = values[a] + values[b] + values[c];
      for (const vertex of [a, b, c]) {
        sums[vertex] += sum;
        counts[vertex] += 3;
      }
    }
    for (let vertex = 0; vertex < values.length; vertex += 1) if (counts[vertex]) values[vertex] = sums[vertex] / counts[vertex];
  }
};

/** A body as large as it is with some clothes on: what the next garment is put on. `collars` says whether that goes over collars too. */
export const padded = (kit: TailorsKit, positions: Float32Array, clothes: readonly KitItem[], collars = true): Float32Array => {
  if (!clothes.length) return positions;
  const { bodyVertexCount, body } = kit;
  const normals = vertexNormals(body, positions, bodyVertexCount);
  const off = new Float32Array(bodyVertexCount);
  for (const item of clothes) {
    const cloth = fitItem(item, positions);
    const own = new Float32Array(bodyVertexCount);
    const collar = new Set(collars || !item.covers ? [] : Array.from(item.surface.triangles.subarray(item.covers.collar * 3), (corner) => item.surface.corners[corner] >>> 0));
    for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
      if (collar.has(vertex)) continue;
      for (let one = vertex * 3; one < vertex * 3 + 3; one += 1) {
        const on = item.anchorVertices[one] >>> 0;
        if (on >= bodyVertexCount || item.anchorWeights[one] < 0.15) continue;
        let gap = 0;
        for (let axis = 0; axis < 3; axis += 1) gap += (cloth[vertex * 3 + axis] - positions[on * 3 + axis]) * normals[on * 3 + axis];
        own[on] = Math.max(own[on], Math.min(PADDED, gap));
      }
    }
    // Where cloth is coarser than the skin, the skin between is under it too; and past its edges the body narrows bit by bit.
    for (let round = 0; round < 6; round += 1) {
      const before = own.slice();
      for (let at = 0; at < body.triangles.length; at += 3) {
        const on = [body.corners[body.triangles[at]] >>> 0, body.corners[body.triangles[at + 1]] >>> 0, body.corners[body.triangles[at + 2]] >>> 0];
        const most = Math.max(before[on[0]], before[on[1]], before[on[2]]) * 0.9;
        for (const vertex of on) if (own[vertex] < most) own[vertex] = most;
      }
    }
    const direct = own.slice();
    evenOut(kit, own);
    // Smoothed, but never thinner than the cloth itself.
    for (let vertex = 0; vertex < bodyVertexCount; vertex += 1) own[vertex] = Math.max(own[vertex], direct[vertex] * 0.97);
    for (let vertex = 0; vertex < bodyVertexCount; vertex += 1) off[vertex] = Math.max(off[vertex], own[vertex]);
  }
  // Between the legs there is no room to be larger.
  for (let vertex = 0; vertex < bodyVertexCount; vertex += 1) if (kit.basePositions[vertex * 3 + 1] < 0) off[vertex] *= Math.min(1, Math.abs(kit.basePositions[vertex * 3]) / 0.6);
  return positions.map((value, at) => (at < bodyVertexCount * 3 ? value + normals[at] * off[Math.floor(at / 3)] : value));
};

/** How far each vertex of a garment is from its edges. */
const insideOf = (faces: Uint32Array, places: Float32Array): Float32Array => {
  const count = places.length / 3;
  // Vertices in one place are one.
  const first = new Map<string, number>();
  const one = Uint32Array.from({ length: count }, (_, vertex) => {
    const key = [0, 1, 2].map((axis) => Math.round(places[vertex * 3 + axis] * 500)).join(' ');
    if (!first.has(key)) first.set(key, vertex);
    return first.get(key)!;
  });
  const uses = new Map<number, number>();
  for (let at = 0; at < faces.length; at += 1) {
    const [a, b] = [one[faces[at]], one[faces[at % 3 === 2 ? at - 2 : at + 1]]];
    const edge = Math.min(a, b) * count + Math.max(a, b);
    uses.set(edge, (uses.get(edge) ?? 0) + 1);
  }
  const rim = new Set<number>();
  for (const [edge, times] of uses) if (times === 1) rim.add(Math.floor(edge / count)).add(edge % count);
  const edges = [...rim];
  return Float32Array.from({ length: count }, (_, vertex) => {
    let least = Infinity;
    for (const edge of edges) least = Math.min(least, (places[vertex * 3] - places[edge * 3]) ** 2 + (places[vertex * 3 + 1] - places[edge * 3 + 1]) ** 2 + (places[vertex * 3 + 2] - places[edge * 3 + 2]) ** 2);
    return Math.sqrt(least);
  });
};

/** Presses a collar against the neck wherever something wound round that is in its way. */
const pressIn = (places: Float32Array, { covers, surface: { corners, triangles } }: KitItem, wound: Float32Array, middle: number): void => {
  const wayOf = (at: number, from: Float32Array) => [Math.atan2(from[at], from[at + 2] - middle), Math.hypot(from[at], from[at + 2] - middle)];
  // How near the neck it comes, by way round and height.
  const nearest = new Float32Array(WAYS * LEVELS).fill(Infinity);
  const [low, high] = [wound.reduce((least, value, at) => (at % 3 === 1 ? Math.min(least, value) : least), Infinity), wound.reduce((most, value, at) => (at % 3 === 1 ? Math.max(most, value) : most), -Infinity)];
  const from = Math.max(low, high - 1.4);
  const cellOf = (way: number, height: number) => Math.floor(((way / (Math.PI * 2) + 1.5) % 1) * WAYS) * LEVELS + Math.max(0, Math.min(LEVELS - 1, Math.floor(((height - from) / (high - from)) * LEVELS)));
  for (let at = 0; at < wound.length; at += 3) {
    if (wound[at + 1] < from) continue;
    const [way, far] = wayOf(at, wound);
    const cell = cellOf(way, wound[at + 1]);
    nearest[cell] = Math.min(nearest[cell], far);
  }
  for (const vertex of new Set(Array.from(triangles.subarray(covers!.collar * 3), (corner) => corners[corner] >>> 0))) {
    const at = vertex * 3;
    if (places[at + 1] < from || places[at + 1] > high) continue;
    const [way, far] = wayOf(at, places);
    const most = nearest[cellOf(way, places[at + 1])] - UNDER;
    if (far <= most || most < 0.2) continue;
    [places[at], places[at + 2]] = [Math.sin(way) * most, middle + Math.cos(way) * most];
  }
};
const WAYS = 48;
const LEVELS = 14;

/** Lifts a collar over the band of a tie. */
const liftOver = (places: Float32Array, { covers, surface: { corners, triangles } }: KitItem, band: Float32Array, middle: number): void => {
  const turns = 2 * WAYS;
  // How far out the band is and how high, by way round.
  const [far, height, count] = [new Float32Array(turns), new Float32Array(turns), new Float32Array(turns)];
  const cellOf = (x: number, z: number) => Math.floor(((Math.atan2(x, z) / (Math.PI * 2) + 1.5) % 1) * turns) >>> 0;
  for (let at = 0; at < band.length; at += 3) {
    const cell = cellOf(band[at], band[at + 2] - middle);
    far[cell] = Math.max(far[cell], Math.hypot(band[at], band[at + 2] - middle));
    height[cell] += band[at + 1];
    count[cell] += 1;
  }
  const collar = Array.from(triangles.subarray(covers!.collar * 3), (corner) => corners[corner] >>> 0);
  const lifted = new Map(collar.map((vertex) => [vertex, 0]));
  for (const vertex of lifted.keys()) {
    const at = vertex * 3;
    const [x, z] = [places[at], places[at + 2] - middle];
    const cell = cellOf(x, z);
    if (!count[cell]) continue;
    const near = Math.max(0, 1 - Math.abs(places[at + 1] - height[cell] / count[cell]) / 0.42);
    const out = Math.hypot(x, z);
    // What stands up on the inside of it stays there.
    if (out < far[cell] - 0.16) continue;
    lifted.set(vertex, Math.max(0, far[cell] + 0.06 - out) * near * near * (3 - 2 * near));
  }
  for (let round = 0; round < 3; round += 1) {
    const sums = new Map<number, [number, number]>();
    collar.forEach((vertex, corner) => {
      const to = collar[corner % 3 === 2 ? corner - 2 : corner + 1];
      for (const [one, other] of [[vertex, to], [to, vertex]]) {
        const sum = sums.get(one) ?? [0, 0];
        sums.set(one, [sum[0] + lifted.get(other)!, sum[1] + 1]);
      }
    });
    for (const [vertex, [sum, times]] of sums) lifted.set(vertex, Math.max(lifted.get(vertex)!, sum / times));
  }
  for (const [vertex, by] of lifted) {
    if (!by) continue;
    const at = vertex * 3;
    const out = Math.hypot(places[at], places[at + 2] - middle) || 1;
    [places[at], places[at + 2]] = [places[at] * (1 + by / out), middle + (places[at + 2] - middle) * (1 + by / out)];
  }
};

/** A garment drawn in wherever it comes through one worn over it, without what no one sees. Null if nothing of it does. */
export const tucked = (kit: TailorsKit, positions: Float32Array, item: KitItem, over: readonly KitItem[]): KitItem => {
  if (!over.length) return item;
  const places = fitItem(item, positions);
  const unseen = new Uint8Array(item.vertexCount);
  const onHood = new Uint8Array(item.vertexCount);
  if (item.covers?.hooded) for (const corner of item.surface.triangles.subarray(item.covers.collar * 3)) onHood[item.surface.corners[corner] >>> 0] = 1;
  const middle = jointsOf(kit, positions).neck[2];
  const isGlove = item.tailored?.slot === 'hands';
  const skin = vertexNormals(kit.body, positions, kit.bodyVertexCount);
  for (const outer of over) {
    const cloth = fitItem(outer, positions);
    if (outer.covers?.round) {
      if (item.covers && !item.covers.hooded) {
        if (outer.covers.round === 'over') pressIn(places, item, cloth, middle);
        else liftOver(places, item, cloth.subarray(0, outer.covers.band * 3), middle);
      }
      continue;
    }
    const own = facesOf(outer);
    const normals = vertexNormals({ corners: Uint16Array.from({ length: outer.vertexCount }, (_, vertex) => vertex), triangles: own.faces, uvs: new Float32Array(0) }, cloth, outer.vertexCount);
    const inside = insideOf(own.faces.subarray(0, own.cloth), cloth);
    const finder = new SurfaceFinder(cloth, own.faces.subarray(0, own.cloth), LOOK / 2);
    // A collar stands up on the inside and comes down on the outside: only that covers anything.
    const faces = own.faces.filter((_, corner) => {
      if (corner < own.cloth) return true;
      const [a, b, c] = [0, 1, 2].map((one) => own.faces[corner - (corner % 3) + one] * 3);
      return [a, b, c].reduce((sum, on) => sum + normals[on] * cloth[on] + normals[on + 1] * 0.5 + normals[on + 2] * (cloth[on + 2] - middle), 0) > 0;
    });
    const overHoods = item.covers?.hooded ? new SurfaceFinder(cloth, faces, LOOK / 2) : null;
    /** Draws a vertex in to just under the surface it is nearest to, and tells how far inside the edges of that it is. */
    const drawIn = (vertex: number, surface: SurfaceFinder, of: Uint32Array, hood: boolean): number => {
      const at = vertex * 3;
      if (!surface.find(places[at], places[at + 1], places[at + 2], hood ? LOOK_FOR_HOODS : LOOK)) return 0;
      const { triangle, shares } = surface.found;
      const near = [0, 0, 0];
      const way = [0, 0, 0];
      let depth = 0;
      for (let corner = 0; corner < 3; corner += 1) {
        const on = of[triangle * 3 + corner];
        depth += shares[corner] * inside[on];
        for (let axis = 0; axis < 3; axis += 1) {
          near[axis] += shares[corner] * cloth[on * 3 + axis];
          way[axis] += shares[corner] * normals[on * 3 + axis];
        }
      }
      if (depth < 0.02 && !hood) return 0;
      const length = Math.hypot(...way) || 1;
      // Cloth that has slipped to the inside of the body's other side is none of this one's business.
      const anchor = item.anchorVertices[at];
      if (!hood && anchor < kit.bodyVertexCount && skin[anchor * 3] * way[0] + skin[anchor * 3 + 1] * way[1] + skin[anchor * 3 + 2] * way[2] < 0) return 0;
      const gap = near.reduce((sum, value, axis) => sum + (value - places[at + axis]) * way[axis], 0) / length;
      // Cloth that swings hides nothing: it may be blown aside.
      const hides = !outer.loosely?.ends[of[triangle * 3]];
      if (gap >= UNDER) return hides ? depth : 0;
      const through = isGlove ? Math.min(1, Math.max(0, 2 + (2 * gap) / OUT_OF_SLEEVE)) : 1;
      const share = (hood ? 1 : Math.min(1, depth / 0.12)) * through;
      for (let axis = 0; axis < 3; axis += 1) places[at + axis] -= (way[axis] / length) * (UNDER - gap) * share;
      return through < 1 || !hides ? 0 : depth;
    };
    for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
      const hood = onHood[vertex] === 1;
      if (hood && overHoods) drawIn(vertex, overHoods, faces, true);
      if (drawIn(vertex, finder, own.faces, hood) > UNSEEN) unseen[vertex] = 1;
    }
  }
  const { corners, triangles } = item.surface;
  const kept: number[] = [];
  for (let at = 0; at < triangles.length; at += 3) {
    if (unseen[corners[triangles[at]]] && unseen[corners[triangles[at + 1]]] && unseen[corners[triangles[at + 2]]]) continue;
    kept.push(triangles[at], triangles[at + 1], triangles[at + 2]);
  }
  const anchorOffsets = places.map((value, at) => {
    const [vertex, axis] = [Math.floor(at / 3), at % 3];
    let on = 0;
    for (let one = vertex * 3; one < vertex * 3 + 3; one += 1) on += item.anchorWeights[one] * positions[item.anchorVertices[one] * 3 + axis];
    return value - on;
  });
  return { ...item, covers: undefined, anchorOffsets, scales: [null, null, null], offSkin: null, underCloth: null, surface: { ...item.surface, triangles: triangles instanceof Uint32Array ? Uint32Array.from(kept) : Uint16Array.from(kept) } };
};

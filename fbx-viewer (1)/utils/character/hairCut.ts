import { fitItem } from './fit';
import type { KitClearance, KitFollowers, KitItem, KitSurface } from './kit';
import { noiseAt, smooth, type Head } from './scalp';
import { minus, plus, readAt, type Vector } from './vectors';

/** Cuts the kit's sheets of hair, and draws tails out or in, on the kit's plain body: what comes of it fits any body as the sheets do. */
export type HairCut =
  /** Cut off across at a height: `share` of the way from its own ends (0) up to `at` (1). */
  | { kind: 'cut'; at: number; share: number }
  /** What hangs below `from`, of the pieces that reach below `below`, `times` as long. */
  | { kind: 'tail'; times: number; from: number; below: number }
  /** All of it `stands` times as far off the head, with locks so many times as long. */
  | { kind: 'short'; locks: number; stands: number };

/** How far above where the hair is to end its sheets do: locks go on from there, each as far as it likes. */
const SHEET_ABOVE = 0.1;
/** Nobody cuts quite level. */
const UNEVEN = 0.07;

/** For each vertex of a surface, the lowest any of the piece it is joined in reaches. */
export const lowestOf = ({ corners, triangles }: KitSurface, positions: Float32Array, count: number): Float32Array => {
  const joined = Int32Array.from({ length: count }, (_, vertex) => vertex);
  const first = (vertex: number): number => {
    let at = vertex;
    while (joined[at] !== at) at = joined[at] = joined[joined[at]];
    return at;
  };
  for (let at = 0; at < triangles.length; at += 3) {
    const a = first(corners[triangles[at]]);
    joined[first(corners[triangles[at + 1]])] = a;
    joined[first(corners[triangles[at + 2]])] = first(a);
  }
  const lowest = new Float32Array(count).fill(Infinity);
  for (let vertex = 0; vertex < count; vertex += 1) lowest[first(vertex)] = Math.min(lowest[first(vertex)], positions[vertex * 3 + 1]);
  return lowest.map((_, vertex) => lowest[first(vertex)]);
};

/** Which entries of a list of vertices are about ones that are kept, and those vertices' new numbers. */
const stillThere = (vertices: Uint32Array, sources: readonly number[]): { entries: number[]; vertices: Uint32Array } => {
  const about = new Map<number, number[]>();
  vertices.forEach((vertex, entry) => about.set(vertex, [...(about.get(vertex) ?? []), entry]));
  const pairs = sources.flatMap((source, vertex) => (about.get(source) ?? []).map((entry) => [vertex, entry]));
  return { entries: pairs.map(([, entry]) => entry), vertices: Uint32Array.from(pairs, ([vertex]) => vertex) };
};
const picked = <T extends Float32Array | Uint32Array>(from: T, entries: readonly number[], wide: number): T => {
  const into = from.slice(0, entries.length * wide) as T;
  entries.forEach((entry, at) => into.set(from.subarray(entry * wide, entry * wide + wide), at * wide));
  return into;
};
/** What keeps vertices off the skin, for those of them there still are: `sources` are their numbers as they were, less than 0 for those that nothing is to keep off it. */
export const clearOf = (pairs: KitClearance | null, sources: readonly number[]): KitClearance | null => {
  if (!pairs) return null;
  const { entries, vertices } = stillThere(pairs.vertices, sources);
  return { vertices, corners: picked(pairs.corners, entries, 3), weights: picked(pairs.weights, entries, 3), gaps: picked(pairs.gaps, entries, 1) };
};
/** What goes along with the ears, `moved` saying how far each vertex is from the one it was. */
const followersOf = (followers: KitFollowers, sources: readonly number[], moved: readonly Vector[]): KitFollowers => {
  const { entries, vertices } = stillThere(followers.vertices, sources);
  const gaps = picked(followers.gaps, entries, 2).map((gap, at) => gap + moved[vertices[at >> 1]][1 + (at % 2)]);
  return { vertices, points: picked(followers.points, entries, 1), shares: picked(followers.shares, entries, 1), gaps };
};

const cutAcross = (item: KitItem, positions: Float32Array, at: number, share: number): KitItem => {
  const heights = Float32Array.from({ length: item.vertexCount }, (_, vertex) => positions[vertex * 3 + 1]).sort();
  const ends = heights[Math.floor(heights.length * 0.01)];
  const level = ends + (at - ends) * share + SHEET_ABOVE;
  /** How far above the cut a place is. */
  const above = ([x, y, z]: Vector): number => y - level - UNEVEN * 2 * (noiseAt([x * 3.1, 4.2, z * 3.1], 31) - 0.5);
  return cutWhere(item, positions, Float32Array.from({ length: item.vertexCount }, (_, vertex) => above(readAt(positions, vertex * 3))), true);
};

/** The part of some sheets of hair at `positions` that is `over` 0, cut exactly where that is 0. Locks go on past such a cut if it `ends` the hair. */
export const cutWhere = (item: KitItem, positions: Float32Array, over: Float32Array, ends: boolean): KitItem => {
  const { surface } = item;
  // The vertices there are to be: each a stored one, or one moved up from a stored one to where the cut goes through.
  const sources: number[] = [];
  const places: (Vector | null)[] = [];
  const asBefore = new Map<number, number>();
  const cutAt = new Map<string, number>();
  const corners: number[] = [];
  const uvs: number[] = [];
  const triangles: number[] = [];
  const cornerAt = new Map<string, number>();
  const cornerOf = (key: string, vertex: () => number, u: number, v: number): number => {
    let corner = cornerAt.get(key);
    if (corner === undefined) {
      corners.push(vertex());
      uvs.push(u, v);
      cornerAt.set(key, corner = corners.length - 1);
    }
    return corner;
  };
  const stay = (corner: number): number => cornerOf(`${corner}`, () => {
    const vertex = surface.corners[corner];
    let next = asBefore.get(vertex);
    if (next === undefined) {
      sources.push(vertex);
      places.push(null);
      asBefore.set(vertex, next = sources.length - 1);
    }
    return next;
  }, surface.uvs[corner * 2], surface.uvs[corner * 2 + 1]);
  const between = (inside: number, outside: number): number => {
    const [a, b] = [surface.corners[inside], surface.corners[outside]];
    const down = over[a] / (over[a] - over[b]);
    return cornerOf(`${inside} ${outside}`, () => {
      const key = `${a} ${b}`;
      let next = cutAt.get(key);
      if (next === undefined) {
        const [from, to] = [readAt(positions, a * 3), readAt(positions, b * 3)];
        sources.push(a);
        places.push(plus(from, minus(to, from), down));
        cutAt.set(key, next = sources.length - 1);
      }
      return next;
    }, surface.uvs[inside * 2] + (surface.uvs[outside * 2] - surface.uvs[inside * 2]) * down, surface.uvs[inside * 2 + 1] + (surface.uvs[outside * 2 + 1] - surface.uvs[inside * 2 + 1]) * down);
  };
  for (let first = 0; first < surface.triangles.length; first += 3) {
    const three = [0, 1, 2].map((corner) => surface.triangles[first + corner]);
    const outline: number[] = [];
    three.forEach((corner, one) => {
      const next = three[(one + 1) % 3];
      const [here, there] = [over[surface.corners[corner]] > 0, over[surface.corners[next]] > 0];
      if (here) outline.push(stay(corner));
      if (here !== there) outline.push(here ? between(corner, next) : between(next, corner));
    });
    for (let one = 2; one < outline.length; one += 1) triangles.push(outline[0], outline[one - 1], outline[one]);
  }

  const vertexCount = sources.length;
  const anchorVertices = new Uint16Array(vertexCount * 3);
  const anchorWeights = new Float32Array(vertexCount * 3);
  const anchorOffsets = new Float32Array(vertexCount * 3);
  const cut = new Uint8Array(vertexCount);
  const moved = sources.map((source, vertex): Vector => {
    const place = places[vertex];
    return place ? minus(place, readAt(positions, source * 3)) : [0, 0, 0];
  });
  sources.forEach((source, vertex) => {
    anchorVertices.set(item.anchorVertices.subarray(source * 3, source * 3 + 3), vertex * 3);
    anchorWeights.set(item.anchorWeights.subarray(source * 3, source * 3 + 3), vertex * 3);
    for (let axis = 0; axis < 3; axis += 1) anchorOffsets[vertex * 3 + axis] = item.anchorOffsets[source * 3 + axis] + moved[vertex][axis];
    cut[vertex] = places[vertex] ? Number(ends) : item.cut?.[source] ?? 0;
  });
  return {
    ...item, vertexCount, anchorVertices, anchorWeights, anchorOffsets, ...(ends || item.cut ? { cut } : {}),
    surface: { corners: Uint16Array.from(corners), uvs: Float32Array.from(uvs), triangles: Uint16Array.from(triangles) },
    // Skin that is near where a vertex was may be far from where it is now.
    offSkin: clearOf(item.offSkin, ends ? sources : sources.map((source, vertex) => (places[vertex] ? -1 : source))),
    ...(item.besideEars ? { besideEars: followersOf(item.besideEars, sources, moved) } : {}),
  };
};

const drawnOut = (head: Head, item: KitItem, positions: Float32Array, times: number, from: number, below: number): KitItem => {
  const lowest = lowestOf(item.surface, positions, item.vertexCount);
  const anchorOffsets = Float32Array.from(item.anchorOffsets);
  const moved = new Uint8Array(item.vertexCount);
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    const place = readAt(positions, vertex * 3);
    if (lowest[vertex] > below || place[1] >= from) continue;
    // Little by little from where it is tied, or it would have a corner there.
    const down = from - place[1];
    let to: Vector = [place[0], from - down * (1 + (times - 1) * smooth(0, 0.8, down)), place[2]];
    // As far off the back as it was, wherever that is now.
    const [was, is] = [head.offSkin(place), head.offSkin(to)];
    if (is && is.above < Math.min(0.12, was?.above ?? 0.12)) to = plus(to, is.out, Math.min(0.12, was?.above ?? 0.12) - is.above);
    for (let axis = 0; axis < 3; axis += 1) anchorOffsets[vertex * 3 + axis] += to[axis] - place[axis];
    moved[vertex] = 1;
  }
  // What has moved is no longer over the skin it was kept off.
  const sources = Array.from({ length: item.vertexCount }, (_, vertex) => (moved[vertex] ? -1 : vertex));
  return { ...item, anchorOffsets, offSkin: clearOf(item.offSkin, sources) };
};

/** The same sheets nearer the head or farther off it. */
const standing = (head: Head, item: KitItem, positions: Float32Array, times: number): KitItem => {
  const { corners, triangles } = item.surface;
  let moves = new Float32Array(item.vertexCount * 3);
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    const skin = head.offSkin(readAt(positions, vertex * 3));
    // Off the face and past the edge of the hair there is none under it: such a place goes with those beside it.
    if (skin) for (let axis = 0; axis < 3; axis += 1) moves[vertex * 3 + axis] = skin.out[axis] * Math.max(0, skin.above - 0.02) * (times - 1);
  }
  // Which skin is nearest changes from place to place, which the sheets are not to show.
  for (let pass = 0; pass < 10; pass += 1) {
    const sums = Float32Array.from(moves);
    const counts = new Float32Array(item.vertexCount).fill(1);
    for (let at = 0; at < triangles.length; at += 1) {
      const [one, other] = [corners[triangles[at]], corners[triangles[at % 3 === 2 ? at - 2 : at + 1]]];
      for (const [into, from] of [[one, other], [other, one]]) {
        for (let axis = 0; axis < 3; axis += 1) sums[into * 3 + axis] += moves[from * 3 + axis];
        counts[into] += 1;
      }
    }
    moves = sums.map((value, at) => value / counts[Math.floor(at / 3)]);
  }
  return { ...item, anchorOffsets: item.anchorOffsets.map((value, at) => value + moves[at]) };
};

/** A kit style with its hair cut, its tail drawn out or its locks another length. */
export const cutHair = (head: Head, item: KitItem, cut: HairCut): KitItem => {
  const positions = fitItem(item, head.kit.basePositions);
  if (cut.kind === 'short') return { ...standing(head, item, positions, cut.stands), locksLong: cut.locks };
  return cut.kind === 'cut' ? cutAcross(item, positions, cut.at, cut.share) : drawnOut(head, item, positions, cut.times, cut.from, cut.below);
};

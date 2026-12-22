import { fitItem, offsetScales } from './fit';
import type { KitFollowers, KitItem, KitSurface, SparseShape } from './kit';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * ROUNDER EARS
 *
 * The kit's ears are a few hundred flat patches: seen close, a lobe comes to a corner and the rim is a run of straight
 * edges. As the kit is read, every patch of the ears is parted into four, and those that still meet at an angle again,
 * with all their vertices laid on the smooth surface the coarse one stands for (Catmull and Clark's rule).
 *
 * Each vertex made or moved is a sum of shares of the kit's own, so whatever moves those (a shape, a face movement, a
 * bone) moves these the same way: nothing else has to know the ears were made finer.
 */

/** Shares of the kit's vertices that make one. */
type Shares = ReadonlyMap<number, number>;

interface RoundedEars {
  body: KitSurface;
  /** How many vertices were added; they are numbered on from the last of the body's. */
  added: number;
  /** What every vertex added, and every one of the body's that moved, is made of. */
  made: ReadonlyMap<number, Shares>;
}

/** Where the ears are on the kit's body, in its decimetres; the left one, as the right is its mirror. */
const EAR = { side: 0.6, low: 6.78, high: 7.4, back: 0.27, front: 0.72 } as const;

/** Rounding draws a shape in on itself: before each it is pushed out by this share of what it is about to lose. */
const KEPT = 0.45;
/** Not so where a corner has to go, which is drawn in as much as this instead: the lobe, wholly below `all` and not above `none`, and the notch before the ear's hollow. */
const DRAWN_IN = 1.5;
const LOBE = { all: 6.93, none: 7.03 } as const;
const NOTCH = { at: [0.705, 7.005, 0.58], reach: 0.07 } as const;

/** Patches that meet another at more than this, as the cosine of the angle between them, are parted again. */
const SHARP = Math.cos((34 * Math.PI) / 180);

/** Lobes can be stretched open (stretchedLobes.ts): the skin this near the middle of one is parted once more, down to sides of `fine`. */
const OPENED = { at: [0.715, 6.885, 0.53], reach: 0.085, fine: 0.0085 } as const;

/** Shares smaller than this are left out. */
const LEAST_SHARE = 1e-4;

interface Face {
  /** Numbers of corners, counterclockwise. */
  corners: readonly number[];
  /** The triangles of the kit it was, while it is as it was. */
  was: readonly number[];
}

interface Mesh { vertexOf: number[]; uvs: number[]; faces: Face[]; made: Map<number, Shares>; vertexCount: number }

const sum = (...parts: readonly (readonly [Shares, number])[]): Map<number, number> => {
  const out = new Map<number, number>();
  for (const [shares, by] of parts) for (const [vertex, share] of shares) out.set(vertex, (out.get(vertex) ?? 0) + share * by);
  return out;
};

const average = (parts: readonly Shares[]): Map<number, number> => sum(...parts.map((part) => [part, 1 / parts.length] as const));

/** The faces the kit's triangles were cut from: four-sided ones where two in a row share an edge as a cut one's do. */
const facesOf = (triangles: ArrayLike<number>): Face[] => {
  const faces: Face[] = [];
  const count = triangles.length / 3;
  for (let at = 0; at < count; at += 1) {
    const [a, b, c] = [triangles[at * 3], triangles[at * 3 + 1], triangles[at * 3 + 2]];
    const [d, e, f] = at + 1 < count ? [triangles[at * 3 + 3], triangles[at * 3 + 4], triangles[at * 3 + 5]] : [-1, -1, -1];
    const cut = d === a && e === c ? [a, b, c, f] : d === b && f === c ? [a, b, e, c] : null;
    faces.push(cut ? { corners: cut, was: [at, at + 1] } : { corners: [a, b, c], was: [at] });
    if (cut) at += 1;
  }
  return faces;
};

const edgeKey = (a: number, b: number): string => (a < b ? `${a} ${b}` : `${b} ${a}`);

/** Parts the chosen faces into four each. What they share with the rest stays where it is, so no gap opens. */
const partFaces = (mesh: Mesh, chosen: ReadonlySet<Face>, kept: (vertex: number) => number): void => {
  const { vertexOf, uvs, made } = mesh;
  const now = (vertex: number): Shares => made.get(vertex) ?? new Map([[vertex, 1]]);
  const edgesOf = (face: Face): [number, number][] => face.corners.map((corner, at) => [corner, face.corners[(at + 1) % face.corners.length]]);

  const beside = new Map<string, { faces: Face[]; ends: [number, number]; whole: boolean }>();
  const round = new Map<number, { faces: Set<Face>; whole: boolean }>();
  for (const face of chosen) {
    for (const [from, to] of edgesOf(face)) {
      const ends: [number, number] = [vertexOf[from], vertexOf[to]];
      const key = edgeKey(...ends);
      const edge = beside.get(key) ?? { faces: [], ends, whole: false };
      edge.faces.push(face);
      beside.set(key, edge);
      const point = round.get(ends[0]) ?? { faces: new Set<Face>(), whole: true };
      point.faces.add(face);
      round.set(ends[0], point);
    }
  }
  for (const edge of beside.values()) {
    edge.whole = edge.faces.length === 2;
    if (!edge.whole) for (const end of edge.ends) round.get(end)!.whole = false;
  }
  // A vertex may touch a face that is not chosen without sharing an edge with it.
  for (const face of mesh.faces) if (!chosen.has(face)) for (const corner of face.corners) {
    const point = round.get(vertexOf[corner]);
    if (point) point.whole = false;
  }

  const edgesAt = new Map<number, [number, number][]>();
  for (const { ends } of beside.values()) for (const end of ends) edgesAt.set(end, [...(edgesAt.get(end) ?? []), ends]);
  /** Where each vertex goes when the ones about it are at `from`. */
  const settled = (vertex: number, from: (vertex: number) => Shares): Shares => {
    const point = round.get(vertex)!;
    if (!point.whole) return from(vertex);
    const count = point.faces.size;
    const middles = average([...point.faces].map((face) => average(face.corners.map((corner) => from(vertexOf[corner])))));
    const halves = average(edgesAt.get(vertex)!.map((ends) => average(ends.map(from))));
    return sum([middles, 1 / count], [halves, 2 / count], [from(vertex), (count - 3) / count]);
  };
  const pushed = new Map<number, Shares>();
  for (const vertex of round.keys()) pushed.set(vertex, sum([now(vertex), 1 + kept(vertex)], [settled(vertex, now), -kept(vertex)]));
  const out = (vertex: number): Shares => pushed.get(vertex)!;

  const addVertex = (shares: Shares): number => {
    made.set(mesh.vertexCount, shares);
    mesh.vertexCount += 1;
    return mesh.vertexCount - 1;
  };
  const addCorner = (vertex: number, of: readonly number[]): number => {
    vertexOf.push(vertex);
    for (const axis of [0, 1]) uvs.push(of.reduce((total, corner) => total + uvs[corner * 2 + axis], 0) / of.length);
    return vertexOf.length - 1;
  };

  const middleOf = new Map<Face, Shares>();
  for (const face of chosen) middleOf.set(face, average(face.corners.map((corner) => out(vertexOf[corner]))));
  const halfway = new Map<string, number>();
  for (const [key, { ends, faces, whole }] of beside) {
    halfway.set(key, addVertex(whole ? average([out(ends[0]), out(ends[1]), ...faces.map((face) => middleOf.get(face)!)]) : average(ends.map(now))));
  }
  const moved = [...round.keys()].filter((vertex) => round.get(vertex)!.whole).map((vertex) => [vertex, settled(vertex, out)] as const);
  for (const [vertex, shares] of moved) made.set(vertex, shares);

  // The corner halfway along an edge, one on each side of a seam in the pictures.
  const halfCorners = new Map<string, number>();
  const halfCorner = (from: number, to: number): number | null => {
    const vertex = halfway.get(edgeKey(vertexOf[from], vertexOf[to]));
    if (vertex === undefined) return null;
    const key = edgeKey(from, to);
    let corner = halfCorners.get(key);
    if (corner === undefined) {
      corner = addCorner(vertex, [from, to]);
      halfCorners.set(key, corner);
    }
    return corner;
  };
  mesh.faces = mesh.faces.flatMap((face): Face[] => {
    const { corners } = face;
    if (chosen.has(face)) {
      const middle = addCorner(addVertex(middleOf.get(face)!), corners);
      const halves = edgesOf(face).map(([from, to]) => halfCorner(from, to)!);
      return corners.map((corner, at) => ({ corners: [corner, halves[at], middle, halves[(at + corners.length - 1) % corners.length]], was: at ? [] : face.was }));
    }
    const halves = edgesOf(face).map(([from, to]) => halfCorner(from, to));
    const first = halves.findIndex((half) => half !== null);
    if (first < 0) return [face];
    // Beside parted ones: cut across from the first edge that has a new vertex on it.
    const outline = corners.flatMap((_, step) => {
      const at = (first + 1 + step) % corners.length;
      const half = halves[at];
      return half === null || at === first ? [corners[at]] : [corners[at], half];
    });
    return outline.slice(1).map((corner, at) => ({ corners: [halves[first]!, outline[at], corner], was: face.was.slice(at, at + 1) }));
  });
};

/** The kit's body with its ears made rounder. `places` are the kit's vertices, of which the first `bodyVertexCount` are the body's. */
const roundEars = (body: KitSurface, places: Float32Array, bodyVertexCount: number): RoundedEars => {
  const mesh: Mesh = { vertexOf: Array.from(body.corners), uvs: Array.from(body.uvs), faces: facesOf(body.triangles), made: new Map(), vertexCount: bodyVertexCount };
  const placeOf = (vertex: number): Vector => {
    const shares = mesh.made.get(vertex);
    if (!shares) return readAt(places, vertex * 3);
    const at: Vector = [0, 0, 0];
    for (const [from, share] of shares) for (let axis = 0; axis < 3; axis += 1) at[axis] += places[from * 3 + axis] * share;
    return at;
  };
  const inEar = (corner: number): boolean => {
    const [x, y, z] = readAt(places, mesh.vertexOf[corner] * 3);
    return Math.abs(x) > EAR.side && y > EAR.low && y < EAR.high && z > EAR.back && z < EAR.front;
  };
  const ears = new Set(mesh.faces.filter(({ corners }) => corners.every(inEar)));
  const before = new Set(mesh.faces.filter((face) => !ears.has(face)));
  partFaces(mesh, ears, (vertex) => {
    const [x, y, z] = placeOf(vertex);
    const lobe = (LOBE.none - y) / (LOBE.none - LOBE.all);
    const notch = 1.5 * (1 - Math.hypot(Math.abs(x) - NOTCH.at[0], y - NOTCH.at[1], z - NOTCH.at[2]) / NOTCH.reach);
    const share = Math.min(1, Math.max(0, lobe, notch));
    return KEPT * (1 - share) - DRAWN_IN * share;
  });

  // What still meets at an angle: the rim, the lobe's edge and the folds.
  const parted = mesh.faces.filter((face) => face.corners.length === 4 && !before.has(face));
  const facing = new Map(parted.map((face) => {
    const [a, b, c, d] = face.corners.map((corner) => placeOf(mesh.vertexOf[corner]));
    return [face, unit(cross(minus(c, a), minus(d, b)))] as const;
  }));
  const across = new Map<string, Face[]>();
  for (const face of parted) {
    face.corners.forEach((corner, at) => {
      const key = edgeKey(mesh.vertexOf[corner], mesh.vertexOf[face.corners[(at + 1) % 4]]);
      across.set(key, [...(across.get(key) ?? []), face]);
    });
  }
  const sharp = new Set<Face>();
  for (const faces of across.values()) {
    if (faces.length === 2 && dot(facing.get(faces[0])!, facing.get(faces[1])!) < SHARP) for (const face of faces) sharp.add(face);
  }
  if (sharp.size) partFaces(mesh, sharp, () => KEPT);
  const opened = mesh.faces.filter(({ corners }) => {
    const round = corners.map((corner) => placeOf(mesh.vertexOf[corner]));
    return round.every(([x, y, z]) => Math.hypot(Math.abs(x) - OPENED.at[0], y - OPENED.at[1], z - OPENED.at[2]) < OPENED.reach)
      && round.some((place, at) => Math.hypot(...minus(place, round[(at + 1) % round.length])) > OPENED.fine);
  });
  if (opened.length) partFaces(mesh, new Set(opened), () => KEPT);

  for (const [vertex, shares] of mesh.made) {
    const kept = [...shares].filter(([, share]) => Math.abs(share) > LEAST_SHARE);
    const whole = kept.reduce((total, [, share]) => total + share, 0);
    mesh.made.set(vertex, new Map(kept.map(([from, share]) => [from, share / whole])));
  }

  // The kit's triangles keep their places in the list, so that what goes through them in order meets them as before.
  const triangles: number[] = Array.from(body.triangles);
  const put = (triangle: readonly number[], slot: number | undefined) => {
    if (slot === undefined) triangles.push(...triangle);
    else triangle.forEach((corner, at) => { triangles[slot * 3 + at] = corner; });
  };
  for (const face of mesh.faces) {
    if (before.has(face)) continue;
    const { corners, was } = face;
    if (corners.length === 3) {
      put(corners, was[0]);
      continue;
    }
    const [a, b, c, d] = corners.map((corner) => placeOf(mesh.vertexOf[corner]));
    const short = Math.hypot(...minus(c, a)) <= Math.hypot(...minus(d, b));
    const [first, second] = short ? [[corners[0], corners[1], corners[2]], [corners[0], corners[2], corners[3]]] : [[corners[0], corners[1], corners[3]], [corners[1], corners[2], corners[3]]];
    put(first, was[0]);
    put(second, was[1]);
  }
  return {
    body: { ...body, corners: Uint16Array.from(mesh.vertexOf), uvs: Float32Array.from(mesh.uvs), triangles: Uint16Array.from(triangles) },
    added: mesh.vertexCount - bodyVertexCount,
    made: mesh.made,
  };
};

/** What the kit says of its body, vertex by vertex. */
interface BodyData {
  vertexCount: number;
  bodyVertexCount: number;
  basePositions: Float32Array;
  body: KitSurface;
  openness: Uint8Array;
  weightBones: Uint8Array;
  weightValues: Uint8Array;
}

/** A kit's body with finer ears, and what turns everything else the kit says by the number of a vertex into what holds for it. */
export interface FinerKit extends Pick<BodyData, 'basePositions' | 'body' | 'openness' | 'weightBones' | 'weightValues'> {
  added: number;
  /** A kit vertex's number now: those added come after the body's own, before the helpers. */
  numbered: (vertex: number) => number;
  /** Runs of covered body vertices, with those added that lie among them. */
  hidden: (runs: Uint16Array) => Uint16Array;
  /** A shape the kit has, for every vertex it moves now. */
  shape: (vertices: ArrayLike<number>, offsets: Float32Array) => SparseShape;
}

export const withRoundEars = (read: BodyData): FinerKit => {
  const { vertexCount, bodyVertexCount } = read;
  const { body, added, made } = roundEars(read.body, read.basePositions, bodyVertexCount);
  const numbered = (vertex: number): number => (vertex < bodyVertexCount ? vertex : vertex + added);
  /** The same numbers for each vertex, with room among them for the ones added. */
  const spread = <T extends Float32Array | Uint8Array>(values: T, out: T, each: number): T => {
    out.set(values.subarray(0, bodyVertexCount * each));
    out.set(values.subarray(bodyVertexCount * each), (bodyVertexCount + added) * each);
    return out;
  };
  const total = vertexCount + added;
  const basePositions = spread(read.basePositions, new Float32Array(total * 3), 3);
  const openness = spread(read.openness, new Uint8Array(bodyVertexCount + added), 1);
  const weightBones = spread(read.weightBones, new Uint8Array(total * 4), 4);
  const weightValues = spread(read.weightValues, new Uint8Array(total * 4), 4);
  /** What each of the kit's vertices is a part of. */
  const partOf = new Map<number, [number, number][]>();
  for (const [vertex, shares] of made) {
    let open = 0;
    const place: Vector = [0, 0, 0];
    const pulls = new Map<number, number>();
    for (const [from, share] of shares) {
      partOf.set(from, [...(partOf.get(from) ?? []), [vertex, share]]);
      open += read.openness[from] * share;
      for (let axis = 0; axis < 3; axis += 1) place[axis] += read.basePositions[from * 3 + axis] * share;
      for (let slot = from * 4; slot < from * 4 + 4; slot += 1) {
        const bone = read.weightBones[slot];
        if (read.weightValues[slot]) pulls.set(bone, (pulls.get(bone) ?? 0) + read.weightValues[slot] * share);
      }
    }
    basePositions.set(place, vertex * 3);
    openness[vertex] = Math.min(255, Math.max(0, Math.round(open)));
    const strongest = [...pulls].filter(([, pull]) => pull > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const whole = strongest.reduce((all, [, pull]) => all + pull, 0);
    const values = strongest.map(([, pull]) => Math.floor((pull / whole) * 255));
    values[0] += 255 - values.reduce((all, value) => all + value, 0);
    for (let slot = 0; slot < 4; slot += 1) {
      weightBones[vertex * 4 + slot] = strongest[slot]?.[0] ?? 0;
      weightValues[vertex * 4 + slot] = values[slot] ?? 0;
    }
  }

  const hidden = (runs: Uint16Array): Uint16Array => {
    const covered = new Uint8Array(bodyVertexCount);
    for (let at = 0; at + 1 < runs.length; at += 2) covered.fill(1, runs[at], runs[at + 1] + 1);
    const more: number[] = [];
    for (const [vertex, shares] of made) {
      if (vertex < bodyVertexCount) continue;
      let under = 0;
      for (const [from, share] of shares) under += covered[from] * share;
      if (under < 0.5) continue;
      if (more[more.length - 1] === vertex - 1) more[more.length - 1] = vertex;
      else more.push(vertex, vertex);
    }
    return more.length ? Uint16Array.from([...runs, ...more]) : runs;
  };

  /** 1 for the kit's own vertices that a finer ear is made of. */
  const inEars = new Uint8Array(total);
  for (const vertex of [...made.keys(), ...partOf.keys()]) inEars[vertex] = 1;

  const shape = (vertices: ArrayLike<number>, offsets: Float32Array): SparseShape => {
    // Most shapes leave the ears alone.
    let near = false;
    for (let at = 0; at < vertices.length && !near; at += 1) near = vertices[at] < bodyVertexCount && inEars[vertices[at]] === 1;
    if (!near) return { vertices: Uint16Array.from(vertices, numbered), offsets };
    const by = new Float32Array(total * 3);
    const moves = new Uint8Array(total);
    let count = 0;
    const move = (vertex: number, at: number, share: number) => {
      if (!moves[vertex]) count += 1;
      moves[vertex] = 1;
      for (let axis = 0; axis < 3; axis += 1) by[vertex * 3 + axis] += offsets[at * 3 + axis] * share;
    };
    for (let at = 0; at < vertices.length; at += 1) {
      const vertex = vertices[at];
      if (!made.has(vertex) || vertex >= bodyVertexCount) move(numbered(vertex), at, 1);
      for (const [whole, share] of partOf.get(vertex) ?? []) move(whole, at, share);
    }
    const moved: SparseShape = { vertices: new Uint16Array(count), offsets: new Float32Array(count * 3) };
    for (let vertex = 0, at = 0; vertex < total; vertex += 1) {
      if (!moves[vertex]) continue;
      moved.vertices[at] = vertex;
      for (let axis = 0; axis < 3; axis += 1) moved.offsets[at * 3 + axis] = by[vertex * 3 + axis];
      at += 1;
    }
    return moved;
  };
  return { body, added, basePositions, openness, weightBones, weightValues, numbered, hidden, shape };
};

/** Hair whose sheets were laid right through the ears, and on over the cheeks. */
const HAIR_OVER_EARS: ReadonlySet<string> = new Set(['hair-short-spiky']);
/** The bare skin such hair leaves round an ear, seen from the side: its middle, and how far it goes up and across from there. */
const BARE = { y: 7.08, z: 0.475, up: 0.34, across: 0.19 } as const;
/** How low its sideburns end. */
const SIDEBURN = 7.14;

/** How far out from the middle of the bare skin a place is: 1 at its edge. Behind the ear, where flat ears lie on the hair, it has fuller corners. */
const outOfBare = (y: number, z: number): number => {
  const [up, forward] = [Math.abs(y - BARE.y) / BARE.up, (z - BARE.z) / BARE.across];
  return forward > 0 ? Math.hypot(up, forward) : Math.cbrt(up ** 3 - forward ** 3);
};

/** Whether a place beside the head is bare: round the ear, and all below that and below the sideburn. */
const isBare = (y: number, z: number): boolean =>
  (y < SIDEBURN && z > BARE.z - BARE.across) || outOfBare(y, z) < 1;

/** What of a hair's sheets follows the ears, so that it is cut round ears of any size and turn: each vertex near one, the point of the ear's rim it is beside, and how far it goes with that. */
const besideEars = (places: Float32Array, positions: Float32Array): KitFollowers => {
  const rims = [-1, 1].map((side) => {
    const rim: number[] = [];
    for (let vertex = 0; vertex * 3 < positions.length; vertex += 1) {
      const [x, y, z] = readAt(positions, vertex * 3);
      if (x * side > 0.7 && x * side < 0.95 && y > 6.84 && y < 7.36 && z > 0.3 && z < 0.66) rim.push(vertex);
    }
    return rim;
  });
  const follow: { vertex: number; point: number; share: number; gap: [number, number] }[] = [];
  for (let vertex = 0; vertex * 3 < places.length; vertex += 1) {
    const [x, y, z] = readAt(places, vertex * 3);
    const [up, forward] = [(y - BARE.y) / BARE.up, (z - BARE.z) / BARE.across];
    // All of it close by, and nothing below the ear, where hair hangs free.
    const near = Math.min(1, 2.3 - outOfBare(y, z), (y - 6.88) / 0.22);
    if (near <= 0 || Math.abs(x) < 0.4) continue;
    const reach = (point: number) => positions[point * 3 + 1] * up + positions[point * 3 + 2] * forward;
    const point = rims[x < 0 ? 0 : 1].reduce((most, other) => (reach(other) > reach(most) ? other : most));
    follow.push({ vertex, point, share: near * near * (3 - 2 * near), gap: [y - positions[point * 3 + 1], z - positions[point * 3 + 2]] });
  }
  return {
    vertices: Uint32Array.from(follow, ({ vertex }) => vertex),
    points: Uint32Array.from(follow, ({ point }) => point),
    shares: Float32Array.from(follow, ({ share }) => share),
    gaps: Float32Array.from(follow.flatMap(({ gap }) => gap)),
  };
};

/** An add-on whose sheets keep off the ears: hair is cut round them, and in a sideburn before them. `positions` are the kit's own body's. */
export const withEarsClear = (item: KitItem, positions: Float32Array): KitItem => {
  if (!HAIR_OVER_EARS.has(item.id)) return item;
  const { surface, anchorVertices, anchorWeights, anchorOffsets } = item;
  const places = fitItem(item, positions);
  const vertices = Array.from(anchorVertices);
  const weights = Array.from(anchorWeights);
  const offsets = Array.from(anchorOffsets);
  const corners = Array.from(surface.corners);
  const uvs = Array.from(surface.uvs);
  const triangles: number[] = [];
  const bare = corners.map((vertex) => isBare(places[vertex * 3 + 1], places[vertex * 3 + 2]));

  const scale = offsetScales(item, positions);
  const newVertices = new Map<number, number>();
  const newCorners = new Map<number, number>();
  /** The corner made where the edge from one that stays to one that goes is cut. */
  const cutBetween = (stays: number, goes: number): number => {
    const known = newCorners.get(stays * 65536 + goes);
    if (known !== undefined) return known;
    const [from, to] = [corners[stays], corners[goes]];
    const [first, last] = [readAt(places, from * 3), readAt(places, to * 3)];
    let share = 0;
    for (let step = 0.5; step > 0.001; step /= 2) {
      const [, y, z] = plus(first, minus(last, first), share + step);
      if (!isBare(y, z)) share += step;
    }
    const key = from * 65536 + to;
    let vertex = newVertices.get(key);
    if (vertex === undefined) {
      vertex = vertices.length / 3;
      newVertices.set(key, vertex);
      // It hangs from the same points of the body as the end that stays.
      for (let axis = 0; axis < 3; axis += 1) {
        vertices.push(anchorVertices[from * 3 + axis]);
        weights.push(anchorWeights[from * 3 + axis]);
        offsets.push(anchorOffsets[from * 3 + axis] + ((last[axis] - first[axis]) * share) / scale[axis]);
      }
    }
    const corner = corners.length;
    newCorners.set(stays * 65536 + goes, corner);
    corners.push(vertex);
    for (let axis = 0; axis < 2; axis += 1) uvs.push(uvs[stays * 2 + axis] + (uvs[goes * 2 + axis] - uvs[stays * 2 + axis]) * share);
    return corner;
  };
  for (let at = 0; at < surface.triangles.length; at += 3) {
    const around = [surface.triangles[at], surface.triangles[at + 1], surface.triangles[at + 2]];
    const outline = around.flatMap((corner, side) => {
      const next = around[(side + 1) % 3];
      if (bare[corner] === bare[next]) return bare[corner] ? [] : [corner];
      return bare[corner] ? [cutBetween(next, corner)] : [corner, cutBetween(corner, next)];
    });
    for (let corner = 2; corner < outline.length; corner += 1) triangles.push(outline[0], outline[corner - 1], outline[corner]);
  }
  const cut: KitItem = {
    ...item,
    vertexCount: vertices.length / 3,
    anchorVertices: Uint16Array.from(vertices),
    anchorWeights: Float32Array.from(weights),
    anchorOffsets: Float32Array.from(offsets),
    surface: { ...surface, corners: Uint16Array.from(corners), uvs: Float32Array.from(uvs), triangles: Uint16Array.from(triangles) },
  };
  return { ...cut, besideEars: besideEars(fitItem(cut, positions), positions) };
};

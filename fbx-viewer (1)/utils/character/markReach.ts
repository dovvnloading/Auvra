import { designOf, designShape } from './designs';
import type { CharacterKit } from './kit';
import { NO_MARKS, otherSide, type MarkLayer, type Placed, type Stroke, type SubstanceId } from './skinMarks';
import { SKIN_PARTS, type SkinPart, type SkinPicture } from './skinParts';
import { reachOf, type Round, type SkinReach, type Spot } from './skinReach';
import { cross, dot, minus, plus, readAt, type Vector } from './vectors';

/**
 * Where each mark on the skin is in the body's pictures: the triangles it is drawn by, and the squares of the pictures
 * that have to be painted again when it changes.
 */

/** A mark on one side of the body, or its twin on the other. */
export interface MarkSide {
  /** -1 for the twin: its places are the mark's own with left and right changed about. */
  side: 1 | -1;
  /** The body's corners to draw it by, three for each triangle. */
  corners: Readonly<Record<SkinPart, Uint16Array>>;
  tiles: Readonly<Record<SkinPart, ReadonlySet<number>>>;
}

export interface MarkPlace {
  sides: readonly MarkSide[];
  /** Where a design is put, turned as it is; `round` for one that goes round a limb. */
  spot: Spot | null;
  round: Round | null;
}

/** The body's pictures are painted again by squares, this many to a side. */
export const TILES = 32;
/** How far beyond a mark's triangles its edge may be spread, as a share of a picture. */
const MARGIN = 10 / 2048;

const sideOf = (reach: SkinReach, triangles: Iterable<number>, side: 1 | -1): MarkSide => {
  const covered = reach.covered(triangles);
  const { triangles: corners } = reach.kit.body;
  const both = <T,>(make: (part: SkinPart) => T) => Object.fromEntries(SKIN_PARTS.map((part) => [part, make(part)])) as Record<SkinPart, T>;
  return {
    side,
    corners: both((part) => {
      const out = new Uint16Array(covered[part].length * 3);
      covered[part].forEach((triangle, at) => { for (let corner = 0; corner < 3; corner += 1) out[at * 3 + corner] = corners[triangle * 3 + corner]; });
      return out;
    }),
    tiles: both((part) => reach.tiles(part, covered[part], TILES, MARGIN)),
  };
};

/** The stroke last looked at: while it is being drawn only its new places are looked at. */
const growing = new WeakMap<SkinReach, { stroke: Stroke; sets: Set<number>[] }>();

/** Adds the triangles a stroke covers from one of its places on, on its own side and, for one on both, the other. */
const addPoints = (reach: SkinReach, { points, size, both }: Stroke, start: number, sets: readonly Set<number>[]): void => {
  for (let from = start; from < points.length; from += 1) {
    const [x, y, z] = points[from];
    // Between two places it goes straight: far enough to take in the way from the last one.
    const gap = from ? Math.hypot(x - points[from - 1][0], y - points[from - 1][1], z - points[from - 1][2]) : 0;
    const steps = Math.max(1, Math.ceil(gap / Math.max(0.05, size / 100)));
    for (let step = 1; step <= steps; step += 1) {
      const place: Vector = from ? plus(points[from - 1].slice(0, 3) as Vector, [x - points[from - 1][0], y - points[from - 1][1], z - points[from - 1][2]], step / steps) : [x, y, z];
      const wide = (size / 100) * 1.35 + 0.02 + gap / steps / 2;
      reach.addAround(place, wide, sets[0]);
      if (both) reach.addAround(otherSide(place), wide, sets[1]);
    }
  }
};

/** Whether a stroke is another one gone on with. */
const goesOnFrom = (last: Stroke, stroke: Stroke): boolean => (
  last.size === stroke.size && last.both === stroke.both && last.soft === stroke.soft && last.flow === stroke.flow && last.colour === stroke.colour && last.rub === stroke.rub
  && last.points.length <= stroke.points.length && last.points.every((point, at) => point === stroke.points[at])
);

const placeStroke = (reach: SkinReach, stroke: Stroke): MarkPlace => {
  const { both } = stroke;
  const before = growing.get(reach);
  const last = before?.stroke;
  const goesOn = last && goesOnFrom(last, stroke);
  const sets = goesOn ? before.sets : [new Set<number>(), ...(both ? [new Set<number>()] : [])];
  addPoints(reach, stroke, goesOn ? last.points.length : 0, sets);
  growing.set(reach, { stroke, sets });
  return { sides: sets.map((set, at) => sideOf(reach, set, at ? -1 : 1)), spot: null, round: null };
};

const placeDesign = (reach: SkinReach, placed: Placed): MarkPlace => {
  const shape = designShape(placed);
  const at = placed.at as Vector;
  if (designOf(placed.design)?.band) {
    const round = reach.round(at, placed.turn);
    if (round) {
      const high = placed.size / 100;
      const own = reach.aroundLimb(round, at, high * 1.1);
      const sides = [sideOf(reach, own, 1)];
      if (placed.both) {
        const twin = reach.round(otherSide(at), -placed.turn);
        if (twin) sides.push(sideOf(reach, reach.aroundLimb(twin, otherSide(at), high * 1.1), -1));
      }
      return { sides, spot: null, round };
    }
  }
  const flat = reach.spot(at);
  const angle = (-placed.turn * Math.PI) / 180;
  const right = plus(flat.right.map((value) => value * Math.cos(angle)) as Vector, flat.up, Math.sin(angle));
  const spot: Spot = { ...flat, right, up: cross(flat.out, right) };
  const far = (placed.size / 200) * Math.hypot(1, 1 / shape) * 1.12 + 0.12;
  const sides = [sideOf(reach, reach.within(at, far), 1)];
  if (placed.both) sides.push(sideOf(reach, reach.within(otherSide(at), far), -1));
  return { sides, spot, round: null };
};

const places = new WeakMap<Stroke | Placed, MarkPlace>();
/** Where a mark is on the body. Marks never change once made, so it is found once for each. */
export const placeOf = (reach: SkinReach, mark: Stroke | Placed): MarkPlace => {
  let place = places.get(mark);
  if (!place) {
    place = 'points' in mark ? placeStroke(reach, mark) : placeDesign(reach, mark);
    places.set(mark, place);
  }
  return place;
};

const marksOf = ({ strokes, placed }: MarkLayer): readonly (Stroke | Placed)[] => (placed ? [placed] : strokes);

/** What changes how far the skin stands out, and how it shines; everything changes its colour. */
const RAISES: ReadonlySet<SubstanceId> = new Set(['scar', 'cut', 'burn', 'vein', 'wet']);
const SHINES: ReadonlySet<SubstanceId> = new Set([...RAISES, 'paint', 'blood', 'dirt']);

/** The layers that show in one of a part's pictures. */
export const layersIn = (kit: CharacterKit, layers: readonly MarkLayer[], part: SkinPart, picture: SkinPicture): readonly MarkLayer[] => (layers.length ? layers.filter((layer) => (
  !layer.hidden && layer.strength > 0
  && (picture === 'colour' || (picture === 'normal' ? RAISES : SHINES).has(layer.kind))
  && marksOf(layer).some((mark) => placeOf(reachOf(kit), mark).sides.some(({ corners }) => corners[part].length > 0))
)) : NO_MARKS);

/**
 * Where on a design a place is: -1 at its left and lower edges, 1 at its right and upper ones, and beyond those beside it.
 * One that goes round a limb has no left or right. Reckoned as the shaders do (DESIGN_FRAGMENT, BAND_FRAGMENT).
 */
const onDesign = ({ spot, round }: MarkPlace, placed: Placed, place: Vector, facing: Vector): readonly [number, number] => {
  const half = placed.size / 200;
  if (round) return [0, dot(minus(place, round.middle), round.axis) / half];
  let off = minus(place, spot!.at);
  const toward = Math.max(-1, Math.min(1, dot(facing, spot!.out)));
  const bend = plus(facing, spot!.out, -toward);
  const away = Math.hypot(...bend);
  if (away > 1e-3) {
    const angle = Math.atan2(away, toward);
    const gone = dot(off, bend) / away;
    const far = Math.min(1, Math.max(0, angle - 1.2));
    const behind = far * far * (3 - 2 * far);
    const round = (gone / away) * (1 - behind) - (behind ? (dot(off, spot!.out) / (1 - toward)) * behind : 0);
    off = plus(off, bend, (round * angle - gone) / away);
  }
  return [dot(off, spot!.right) / half, dot(off, spot!.up) / (half / designShape(placed))];
};

/** A place on one of the body's triangles, by the shares of its corners, and where on a design it is. */
export interface EdgePlace { triangle: number; shares: Vector; on: readonly [number, number] }

/** The edge of a design as it lies on the skin, `room` times as far out as it is: lines, two places each, one in each triangle it crosses. */
export const designEdge = (kit: CharacterKit, placed: Placed, room: number): readonly EdgePlace[] => {
  const reach = reachOf(kit);
  const place = placeOf(reach, placed);
  const out: EdgePlace[] = [];
  const covered = place.spot ? reach.within(place.spot.at, (placed.size / 200) * room * Math.hypot(1, 1 / designShape(placed)) * 1.12 + 0.12) : reach.aroundLimb(place.round!, placed.at as Vector, (placed.size / 100) * room * 1.2);
  for (const triangle of covered) {
    const face = reach.faces[triangle];
    const facings = face.map((vertex) => readAt(reach.facing, vertex * 3));
    if (place.spot) {
      const { out: ahead, right, up } = place.spot;
      // On the far side of a limb its two ends come together: that is no edge.
      const back = facings.some((facing) => dot(facing, ahead) < 0);
      const splits = (way: Vector) => facings.some((facing) => dot(facing, way) < 0) && facings.some((facing) => dot(facing, way) > 0);
      if (back && (splits(right) || splits(up))) continue;
    }
    const on = face.map((vertex, corner) => onDesign(place, placed, readAt(kit.basePositions, vertex * 3), facings[corner]));
    for (const axis of place.round ? [1] as const : [0, 1] as const) {
      for (const side of [-room, room]) {
        const crossed: EdgePlace[] = [];
        for (let corner = 0; corner < 3; corner += 1) {
          const next = (corner + 1) % 3;
          const [from, to] = [on[corner][axis] - side, on[next][axis] - side];
          if (from < 0 === to < 0) continue;
          const share = from / (from - to);
          const shares: [number, number, number] = [0, 0, 0];
          shares[corner] = 1 - share;
          shares[next] = share;
          crossed.push({ triangle, shares, on: [0, 1].map((way) => on[corner][way] + (on[next][way] - on[corner][way]) * share) as [number, number] });
        }
        if (crossed.length !== 2) continue;
        // Only as far as the corners, where the next side goes on.
        const other = 1 - axis;
        const [a, b] = crossed;
        const cut = (one: EdgePlace, two: EdgePlace): EdgePlace | null => {
          if (place.round || Math.abs(one.on[other]) <= room) return one;
          const limit = Math.sign(one.on[other]) * room;
          const share = (one.on[other] - limit) / (one.on[other] - two.on[other]);
          if (!(share >= 0 && share <= 1)) return null;
          const between = <T extends readonly number[]>(from: T, to: T) => from.map((value, at) => value + (to[at] - value) * share) as unknown as T;
          return { triangle, shares: between(one.shares, two.shares), on: between(one.on, two.on) };
        };
        const [first, last] = [cut(a, b), cut(b, a)];
        if (first && last) out.push(first, last);
      }
    }
  }
  return out;
};

/** The topmost design a place on the skin is on, by number, or null. */
export const designUnder = (kit: CharacterKit, marks: readonly MarkLayer[], place: Vector): number | null => {
  const reach = reachOf(kit);
  for (let at = marks.length - 1; at >= 0; at -= 1) {
    const { placed, hidden } = marks[at];
    if (!placed || hidden) continue;
    const found = placeOf(reach, placed);
    for (const own of placed.both ? [place, otherSide(place)] : [place]) {
      if (Math.hypot(...minus(own, placed.at as Vector)) > (placed.size / 100) * Math.hypot(1, 1 / designShape(placed)) + (found.round ? found.round.length / 3 : 0)) continue;
      const { at: near, out } = reach.spot(own);
      const [x, y] = onDesign(found, placed, near, out);
      if (Math.abs(x) <= 1 && Math.abs(y) <= 1) return at;
    }
  }
  return null;
};

export const sameLayers = (a: readonly MarkLayer[], b: readonly MarkLayer[]): boolean => a.length === b.length && a.every((layer, at) => layer === b[at]);

/** A rectangle of a picture, in its texels from the top left. */
export interface Area { x: number; y: number; width: number; height: number }

/** The squares of a part's pictures that differ between two lists of layers. */
const changedTiles = (reach: SkinReach, before: readonly MarkLayer[], after: readonly MarkLayer[], part: SkinPart): Set<number> => {
  let start = 0;
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < Math.min(before.length, after.length) - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  const [old, now] = [before.slice(start, before.length - end), after.slice(start, after.length - end)];
  let marks = [...old, ...now].flatMap(marksOf);
  if (old.length === 1 && now.length === 1 && old[0].kind === now[0].kind && old[0].strength === now[0].strength && !old[0].placed && !now[0].placed) {
    // One layer painted on, or a stroke of it undone: what both have is as it was.
    const [a, b] = [old[0].strokes, now[0].strokes];
    let same = 0;
    while (same < Math.min(a.length, b.length) && a[same] === b[same]) same += 1;
    const [last, grown] = [a[same], b[same]];
    if (a.length === same + 1 && b.length === same + 1 && goesOnFrom(last, grown) && last.points.length > 1) {
      // The one being painted: only where it has gone since.
      const sets = [new Set<number>(), ...(grown.both ? [new Set<number>()] : [])];
      addPoints(reach, grown, last.points.length - 1, sets);
      return new Set(sets.flatMap((set) => [...sideOf(reach, set, 1).tiles[part]]));
    }
    marks = [...a.slice(same), ...b.slice(same)];
  }
  const tiles = new Set<number>();
  for (const mark of marks) for (const { tiles: own } of placeOf(reach, mark).sides) for (const tile of own[part]) tiles.add(tile);
  return tiles;
};

/** The rectangles of a part's picture to paint again to go from one list of layers to another; null for the whole of it. */
export const changedAreas = (reach: SkinReach, before: readonly MarkLayer[], after: readonly MarkLayer[], part: SkinPart, size: number): Area[] | null => {
  const tiles = changedTiles(reach, before, after, part);
  if (!tiles.size) return [];
  const boxes: [number, number, number, number][] = [];
  const left = new Set(tiles);
  // Squares that touch are one rectangle.
  while (left.size) {
    const [first] = left;
    left.delete(first);
    const box: [number, number, number, number] = [first % TILES, Math.floor(first / TILES), first % TILES, Math.floor(first / TILES)];
    const waiting = [first];
    while (waiting.length) {
      const tile = waiting.pop()!;
      const [column, row] = [tile % TILES, Math.floor(tile / TILES)];
      for (let y = row - 1; y <= row + 1; y += 1) {
        for (let x = column - 1; x <= column + 1; x += 1) {
          if (x < 0 || y < 0 || x >= TILES || y >= TILES || !left.delete(y * TILES + x)) continue;
          waiting.push(y * TILES + x);
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
        }
      }
    }
    boxes.push(box);
  }
  const spread = boxes.reduce((sum, [x0, y0, x1, y1]) => sum + (x1 - x0 + 1) * (y1 - y0 + 1), 0);
  if (boxes.length > 6 || spread > TILES * TILES * 0.55) return null;
  const tile = size / TILES;
  return boxes.map(([x0, y0, x1, y1]) => ({ x: x0 * tile, y: y0 * tile, width: (x1 - x0 + 1) * tile, height: (y1 - y0 + 1) * tile }));
};

import { beardCover, earFront, type BeardStyle } from './detail';
import type { GrownLocks, PlacedLocks } from './hairLocks';
import { roomForStrands, strandChance } from './hairStrands';
import type { CharacterKit, KitSurface } from './kit';
import { vertexNormals } from './surface';
import { cross, dot, minus, plus, readAt, steadyRandom, unit, type Vector } from './vectors';

/**
 * BEARDS
 *
 * Narrow cards of a few hairs each, with gaps between them, many layers deep: what is seen is hairs, not cards. Each card is
 * rooted at one place on the face and free from there on: it stands off the skin, then falls. A beard is grown once on the
 * kit's plain body and kept as seen from its roots, so a face that is shaped or moves carries it along.
 *
 * All cards wear one picture of two rows of WHISKERS tiles, straight hairs above coiled ones: thick tiles first, then one
 * with a few long hairs, then one with many short ones here and there (`paintWhiskers` in skinPainter.ts).
 */

export const WHISKERS = 5;
const SPARSE = WHISKERS - 2;
const SCATTERED = WHISKERS - 1;
/** Beards shorter than this are only scattered hairs (decimetres). */
const CROPPED = 0.06;
/** Places looked at in each triangle for whether hair grows there. */
const LOOKED_AT = [0.05, 0.35, 0.65, 0.95].flatMap((s) => [0.05, 0.35, 0.65, 0.95].filter((t) => s + t <= 1).map((t) => [s, t] as const));

/** A beard's locks: each point's place, normal and way across, as seen from its root (along the skin, across that, and out from it). */
export interface Beard extends GrownLocks {
  /** The body triangle each point's root is on, by its first corner, and where in it. */
  on: Uint32Array;
  at: Float32Array;
  places: Float32Array;
  normals: Float32Array;
  acrosses: Float32Array;
  /** Rows of points along a lock, less one: more for longer ones. */
  rows: number;
}

const MOST_LOCKS = 4200;
/** How near a lock may come to the skin (decimetres). */
const CLEAR = 0.006;
/** How far off skin is looked for (decimetres). */
const CELL = 0.2;
/** The middle a beard is round, seen from above. */
const MIDDLE: Vector = [0, 0, 0.75];
/** The longest hairs over the lips get, whatever the rest does: they would hide the mouth. */
const LONGEST_MOUSTACHE = 0.14;

const smooth = (from: number, to: number, at: number): number => {
  const share = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

const cornersOf = ({ corners, triangles }: KitSurface, triangle: number): [number, number, number] =>
  [corners[triangles[triangle]] * 3, corners[triangles[triangle + 1]] * 3, corners[triangles[triangle + 2]] * 3];


/** Where a root is and how it is turned: along the skin, across that, and out from it. */
const rootFrame = (surface: KitSurface, positions: Float32Array, normals: Float32Array, triangle: number, s: number, t: number): { from: Vector; axes: [Vector, Vector, Vector] } => {
  const [a, b, c] = cornersOf(surface, triangle);
  const first = readAt(positions, a);
  const e1 = minus(readAt(positions, b), first);
  const e2 = minus(readAt(positions, c), first);
  const out = unit(plus(plus(plus([0, 0, 0], readAt(normals, a), 1 - s - t), readAt(normals, b), s), readAt(normals, c), t));
  const along = unit(plus(e1, out, -dot(e1, out)));
  return { from: plus(plus(first, e1, s), e2, t), axes: [along, cross(out, along), out] };
};

const overLips = ([x, y, z]: Vector): boolean => z > 1.2 && y > 6.62 && Math.abs(x) < 0.34;

/** Whether a place on the body faces out from the head, not into the mouth. */
const facesOut = (place: Vector, out: Vector): boolean => dot(unit([place[0], 0, place[2] - MIDDLE[2]]), out) > -0.15;

/** Which way hair grows at a place on the face, before it is laid along the skin. */
const growsTo = ([x, y, z]: Vector, out: Vector, random: () => number): Vector => {
  if (overLips([x, y, z])) {
    // Parted under the nose, and swept out the more the further from there.
    const side = Math.sign(x + (random() - 0.5) * 0.03) || 1;
    const turned = 0.3 + 2.7 * Math.abs(x);
    return [side * Math.sin(turned), -Math.cos(turned), 0];
  }
  // Under the jaw it comes forward to the chin.
  if (out[1] < -0.35) return [-x * 0.5, -0.6, 0.55];
  return [-x * 0.35, -1, 0.3];
};

/** Grows a beard on the kit's plain body, in coils or straight. */
export const growBeard = (kit: CharacterKit, style: BeardStyle, coiled: boolean): Beard => {
  const surface = kit.body;
  const positions = kit.basePositions;
  const normals = vertexNormals(surface, positions, kit.bodyVertexCount);
  const longest = style.length * style.chinLength;
  const rows = longest < 0.15 ? 3 : longest < 0.5 ? 4 : 7;
  const random = steadyRandom(style.id.length * 104729 + Math.round(style.length * 1000));

  // The triangles it grows on, by their size.
  const ground: number[] = [];
  const upTo: number[] = [];
  let whole = 0;
  for (let triangle = 0; triangle < surface.triangles.length; triangle += 3) {
    const corners = cornersOf(surface, triangle);
    const [a, b, c] = corners.map((at) => readAt(positions, at));
    if (a[1] < 5.6 || a[1] > 7.5 || a[2] < 0.3) continue;
    if (!LOOKED_AT.some(([s, t]) => beardCover(style.parts, ...plus(plus(a, minus(b, a), s), minus(c, a), t)) > 0.04)) continue;
    // Over the lips there is little room, and all of it shows.
    const thick = overLips(a) ? 3.2 : 1;
    whole += (Math.hypot(...cross(minus(b, a), minus(c, a))) / 2) * thick;
    ground.push(triangle);
    upTo.push(whole);
  }
  // The skin locks are kept off: that of the lower face and what hangs below it.
  const skin = new Map<number, number[]>();
  const cellOf = (x: number, y: number, z: number) => Math.floor(x / CELL) * 1e6 + Math.floor(y / CELL) * 1e3 + Math.floor(z / CELL);
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    const place = readAt(positions, vertex * 3);
    const [x, y, z] = place;
    if (y > 4.6 && y < 7.4 && z > 0.4 && Math.abs(x) < 0.95 && facesOut(place, readAt(normals, vertex * 3))) {
      const cell = cellOf(x, y, z);
      if (!skin.has(cell)) skin.set(cell, []);
      skin.get(cell)!.push(vertex * 3);
    }
  }
  /** A place, moved out of the skin if it is in it. */
  const keptOut = (place: Vector, clear: number): Vector => {
    // Above the three points of the skin nearest it, each counting the more the nearer it is.
    const found = [-1, -1, -1];
    const nearest = [Infinity, Infinity, Infinity];
    for (let cell = 0; cell < 27; cell += 1) {
      const [cx, cy, cz] = [(cell % 3) - 1, (((cell / 3) | 0) % 3) - 1, ((cell / 9) | 0) - 1];
      for (const at of skin.get(cellOf(place[0] + cx * CELL, place[1] + cy * CELL, place[2] + cz * CELL)) ?? []) {
        const away = (positions[at] - place[0]) ** 2 + (positions[at + 1] - place[1]) ** 2 + (positions[at + 2] - place[2]) ** 2;
        if (away >= nearest[2]) continue;
        const slot = away < nearest[0] ? 0 : away < nearest[1] ? 1 : 2;
        nearest.splice(slot, 0, away);
        found.splice(slot, 0, at);
        nearest.length = 3;
        found.length = 3;
      }
    }
    if (nearest[0] > CELL * CELL) return place;
    let above = 0;
    let total = 0;
    let out: Vector = [0, 0, 0];
    found.forEach((at, slot) => {
      if (at < 0) return;
      const share = 1 / (nearest[slot] + 1e-4);
      const facing = readAt(normals, at);
      above += dot(minus(place, readAt(positions, at)), facing) * share;
      out = plus(out, facing, share);
      total += share;
    });
    above /= total;
    return above < clear ? plus(place, unit(out), Math.min(0.08, clear - above)) : place;
  };

  interface Lock { triangle: number; s: number; t: number; points: Vector[]; height: number; width: number; tile: number; roll: number; scattered: boolean }
  const locks: Lock[] = [];
  const cropped = style.length < CROPPED;
  const typicalWidth = cropped ? 0.09 : 0.065 + 0.12 * style.length;
  const wanted = Math.min(MOST_LOCKS * 2, Math.round((whole * style.layers) / (typicalWidth * (cropped ? 0.13 : style.length))));
  // Picked at even steps through the ground, not anywhere at all, so no patch is left thin by chance.
  const order = Array.from({ length: wanted }, (_, made) => ((made + random()) / wanted) * whole);
  let low = 0;
  // Scattered cards have fewer hairs, so there are two for one of the others, each going its own way.
  let again = false;
  for (let at = 0; at < order.length; at += again ? 0 : 1) {
    const pick = order[at] + (again ? (random() - 0.5) * whole * 0.002 : 0);
    const second: boolean = again;
    again = false;
    low = Math.max(0, low - 3);
    while (low < upTo.length - 1 && upTo[low] < pick) low += 1;
    const triangle = ground[low];
    let s = random();
    let t = random();
    if (s + t > 1) [s, t] = [1 - s, 1 - t];
    const { from, axes: [, , out] } = rootFrame(surface, positions, normals, triangle, s, t);
    const [x, y, z] = from;
    const fullness = beardCover(style.parts, x, y, z);
    if (fullness < 0.04 || random() > fullness ** 0.8 || locks.length >= MOST_LOCKS || !facesOut(from, out)) continue;
    const lip = overLips(from);
    // Longest at the point of the chin, and shorter up toward the lip, where it hangs over nothing.
    const chin = lip ? 0 : smooth(0.5, 0.08, Math.abs(x)) * smooth(0.85, 1.2, z) * smooth(6.5, 6.28, y);
    const height = random();
    // It thins out at its edges, into fewer and shorter hairs.
    const edge = 1 - smooth(0.2, 0.9, fullness);
    const scattered: boolean = cropped || second || random() < edge * 1.15;
    again = scattered && !cropped && !second;
    const full = style.length * (1 + (style.chinLength - 1) * chin) * (1 - 0.5 * edge);
    // Scattered hairs are a third as long as their card.
    const length = scattered
      ? Math.min(lip ? 0.07 : 0.17, Math.max(0.08, full * 2)) * (0.8 + 0.4 * random())
      : Math.min(lip ? LONGEST_MOUSTACHE * (0.75 + Math.abs(x)) : Infinity, full * (coiled ? 0.8 : 1)) * (0.7 + 0.3 * random());

    const wish = growsTo(from, out, random);
    const lying = unit(plus(wish, out, -dot(wish, out)));
    const aside = cross(out, lying);
    const astray = (random() - 0.5) * (lip || scattered ? 0.3 : 0.45);
    const combed = unit(plus(lying, aside, astray));
    const stands = style.stands * (scattered ? 0.12 + 0.2 * height : 0.25 + 0.75 * height);
    let way = unit(plus(combed.map((value) => value * Math.cos(stands)) as Vector, out, Math.sin(stands)));
    const bend = aside.map((value) => value * (random() - 0.5) * 0.5) as Vector;
    // It starts under the skin, so where it comes out is no cut edge.
    let here = plus(from, out, scattered ? 0.002 : -0.012);
    // Scattered hairs grow all along their card, so it lies about its place rather than below it.
    if (scattered) here = keptOut(plus(here, way, -length / 2), 0.004);
    const points: Vector[] = [here];
    const clear = scattered ? 0.004 + 0.012 * height : CLEAR + 0.03 * height * Math.min(1, length / 0.12);
    // The longer, the more it falls; the ends of a long beard draw together below the chin.
    const falls = scattered ? 0 : Math.min(0.9, (length / rows) * 6);
    for (let row = 1; row <= rows; row += 1) {
      here = plus(here, way, length / rows);
      // The first of it is where it leaves the skin; after that it keeps above.
      here = keptOut(here, scattered ? clear : CLEAR + (clear - CLEAR) * Math.min(1, row / 2));
      points.push(here);
      way = unit(plus(plus(way, [-x * 0.4 * Math.min(1, length * 1.5), -falls, 0]), bend, 2 / rows));
    }
    const sparse = height > 0.88 && random() < 0.6;
    const width = typicalWidth * (0.8 + 0.4 * random()) * (lip ? 0.75 : 1);
    // None lies back over the ear: it is moved forward whole, some further than others, so that their edge is no line.
    const over = Math.max(...points.map((place) => (Math.abs(place[0]) > 0.5 ? earFront(place[1]) - place[2] : -1))) + width * 0.45;
    const forward: Vector = [0, 0, over > 0 ? over + 0.06 * random() ** 2 : 0];
    locks.push({
      triangle, s, t, height, width,
      points: points.map((place) => plus(place, forward)),
      tile: scattered ? SCATTERED : sparse ? SPARSE : (random() * SPARSE) | 0,
      // Turned a little about itself, so there is hair to see from the side too.
      roll: (random() - 0.5) * (scattered ? 0.3 : 1.3),
      scattered,
    });
  }
  // The outer ones are drawn over the inner ones.
  locks.sort((a, b) => a.height - b.height);

  const count = locks.length * (rows + 1) * 2;
  const beard: Beard = {
    count,
    rows,
    on: new Uint32Array(count),
    at: new Float32Array(count * 2),
    places: new Float32Array(count * 3),
    normals: new Float32Array(count * 3),
    acrosses: new Float32Array(count * 3),
    uvs: new Float32Array(count * 2),
    tints: new Uint8Array(count * 3),
    strands: roomForStrands(count),
    triangles: new Uint16Array(locks.length * rows * 6),
  };
  let point = 0;
  let corner = 0;
  for (const [number, { triangle, s, t, points, height, width, tile, roll, scattered }] of locks.entries()) {
    const { from, axes } = rootFrame(surface, positions, normals, triangle, s, t);
    const seen = (way: Vector): Vector => [dot(way, axes[0]), dot(way, axes[1]), dot(way, axes[2])];
    const mirrored = random() < 0.5 ? -1 : 1;
    const own = 0.86 + 0.28 * random();
    const warm = (random() - 0.4) * 0.05;
    const first = point;
    points.forEach((place, row) => {
      const down = row / rows;
      const way = unit(minus(points[Math.min(rows, row + 1)], points[Math.max(0, row - 1)]));
      // A beard takes light as one round thing, not card by card: no card shows by its own shade.
      const round = unit([place[0] - MIDDLE[0], 0.15, place[2] - MIDDLE[2]]);
      // What grows under the jaw hangs with the rest.
      const skinward = (1 - 0.5 * down) * (1 - 0.8 * smooth(0.2, 0.7, -axes[2][1]));
      const facing = unit(plus(axes[2].map((value) => value * skinward) as Vector, round, 0.5 + 0.5 * down));
      // Hair that points straight out still faces out: it is only turned partly across its way.
      const outward = unit(plus(facing, way, -0.6 * dot(facing, way)));
      const sideways = unit(cross(plus(outward, [0, 1, 0], 0.3), way));
      const flat = unit(plus(sideways.map((value) => value * Math.cos(roll)) as Vector, outward, Math.sin(roll)));
      // Long hair draws together toward its end.
      const wide = width * (1 - 0.45 * down * Math.min(1, longest));
      // Little light gets down to the skin, or in under the outer hairs.
      const light = own * (scattered ? 0.75 : (0.5 + 0.5 * Math.min(1, down * 1.4)) * (0.64 + 0.36 * height));
      const tint = [light * (1 + warm), light, light * (1 - warm)].map((value) => Math.round(Math.min(1, value) * 255));
      for (const side of [-1, 1]) {
        beard.on[point] = triangle;
        beard.at.set([s, t], point * 2);
        beard.places.set(seen(minus(plus(place, flat, (side * wide) / 2), from)), point * 3);
        beard.normals.set(seen(outward), point * 3);
        beard.acrosses.set(seen(sideways.map((value) => value * mirrored) as Vector), point * 3);
        beard.uvs.set([(tile + 0.5 + side * mirrored * 0.49) / WHISKERS, (coiled ? 0.5 : 0) + (0.01 + down * 0.98) / 2], point * 2);
        beard.tints.set(tint, point * 3);
        beard.strands.along[point] = down;
        beard.strands.strand[point] = strandChance(number + 1);
        beard.strands.home.set(from, point * 3);
        point += 1;
      }
      if (row === rows) return;
      const here = first + row * 2;
      beard.triangles.set([here, here + 2, here + 1, here + 1, here + 2, here + 3], corner);
      corner += 6;
    });
  }
  return beard;
};

/** Puts a beard on a face as it is now: `positions` and `normals` are the body's, three numbers per vertex. */
export const placeBeard = (beard: Beard, surface: KitSurface, positions: Float32Array, normals: Float32Array, out: PlacedLocks): void => {
  const perLock = (beard.rows + 1) * 2;
  for (let first = 0; first < beard.count; first += perLock) {
    const { from, axes } = rootFrame(surface, positions, normals, beard.on[first], beard.at[first * 2], beard.at[first * 2 + 1]);
    for (let point = first; point < first + perLock; point += 1) {
      const at = point * 3;
      for (let axis = 0; axis < 3; axis += 1) {
        const turned = (values: Float32Array) => values[at] * axes[0][axis] + values[at + 1] * axes[1][axis] + values[at + 2] * axes[2][axis];
        out.positions[at + axis] = from[axis] + turned(beard.places);
        out.normals[at + axis] = turned(beard.normals);
        out.tangents[point * 4 + axis] = turned(beard.acrosses);
      }
      out.tangents[point * 4 + 3] = 1;
    }
  }
};

import { isCombed, partedAt, roomForStrands, sheetStrands, strandChance, type StrandPlaces } from './hairStrands';
import type { KitItem, KitSurface } from './kit';
import { mix } from './scalp';
import { cross, dot, minus, plus, steadyRandom, unit, type Vector } from './vectors';

/**
 * LOCKS OF HAIR
 *
 * A kit hair style is a few sheets laid over the head: right in shape, but as flat as cloth. Locks grow on the sheets,
 * hundreds of narrow ribbons that follow the way the style's strands run (its strands picture), each at a height of its
 * own, so hair has depth, an uneven outline and ends that thin out. They hold on to the sheets, so whatever fits or
 * shapes a sheet moves its locks along, and a style's locks are grown once.
 *
 * All locks wear one picture of tufts, TUFTS side by side, roots at the top (`paintTufts` in skinPainter.ts). Hair that
 * coils is grown another way (coilyHair.ts).
 */

/** The tufts in the picture locks wear: thick ones first, then thin ones, and stray hairs last. */
export const TUFTS = 8;
export const THIN_TUFT = 5;
export const STRAY_TUFT = 7;

/** How a style's hair lies. Lengths are decimetres. */
interface LockStyle {
  /** The longest a lock gets, along the sheet. */
  length: number;
  /** How far its end stands away from the sheet, at the most. */
  rise: number;
  /** Which way hair grows: down from the crown, or back from the face. */
  flow: 'down' | 'back';
  /** How many layers of locks lie over one another. */
  layers: number;
  /** How wide its locks are, against others of its length. */
  wide: number;
  /** Whether the hair its picture has only as thin single strands is a tail, as full as the rest, running down the picture. */
  tail: boolean;
  /** Whether it is parted down the middle, so no lock crosses from one side to the other. */
  parted: boolean;
}

const PLAIN: LockStyle = { length: 1.7, rise: 0.05, flow: 'down', layers: 3.2, wide: 1, tail: false, parted: false };
const STYLES: Readonly<Record<string, Partial<LockStyle>>> = {
  'hair-long-straight': { length: 2.6, parted: true },
  'hair-long-braid': { length: 1.3, flow: 'back' },
  'hair-ponytail': { length: 1.5, flow: 'back', rise: 0.05, tail: true, layers: 4 },
  'hair-short-crop': { length: 0.5, rise: 0.05 },
  'hair-short-spiky': { length: 0.55, flow: 'back', rise: 0.05 },
  'hair-short-tousled': { length: 0.7, rise: 0.09 },
  'hair-side-swept': { length: 1.1 },
};

/** Rows of points along a lock, less one: one for each stretch this long, so that it bends with the head and dips under no other. */
const ROW = 0.2;
const rowsOf = (length: number): number => Math.min(12, Math.max(5, Math.round(length / ROW)));
/** How far a lock is walked at a time. */
const STEP = 0.04;
const MOST_LOCKS = 1500;
/** Where there is less hair than this, none grows: in a tail, only beside it. */
const LEAST_COVER = 0.12;
const LEAST_TAIL_COVER = 0.015;
/** Where there is less than this it counts as thin. */
const THIN_COVER = 0.4;
/** How wide a parting is. */
const PARTING = 0.02;
/** No lock starts this near a parting: the strands picture has its two sides mixed there. */
const BESIDE_PARTING = 0.05;
/** How far locks go on past where the sheet they grow on was cut, at the least and the most. */
const PAST_CUT = [0.05, 0.42] as const;
/** How far down the tufts' picture most of their strands have started. */
const ROOTED = 0.22;

/** Locks, however they are held: how many points they have and what those look like. */
export interface GrownLocks {
  count: number;
  uvs: Float32Array;
  /** Red, green and blue its colour is times, 255 being 1. */
  tints: Uint8Array;
  /** Where each point is along its lock, and which lock that is. */
  strands: StrandPlaces;
  triangles: Uint16Array;
}

/** A style's locks: where each of their points holds on to the style's sheets. */
export interface HairLocks extends GrownLocks {
  /** The sheet triangle each point is on, by its first corner. */
  on: Uint32Array;
  /** Where in it: how far along its first two edges. */
  at: Float32Array;
  /** From the lock's middle to the point, along the same two edges. */
  side: Float32Array;
  /** Which way across the lock that is (-1 or 1), as the picture has it. */
  across: Int8Array;
  /** How far off the sheet. */
  lift: Float32Array;
}

/** The pictures locks are grown by, four bytes to a texel: which way strands run, and how much hair there is thereabouts. */
export interface StrandField { strands: Uint8ClampedArray; cover: Uint8ClampedArray }

const FIELD_SIZE = 1024;
/** Few enough that a sheet drawn as thin single strands reads as thin hair, not as strands and gaps. */
const COVER_SIZE = 64;

/** Reads a style's pictures for growing its locks. */
export const readStrandField = async (item: KitItem, urlOf: (name: string) => string): Promise<StrandField> => {
  const { strands, alpha } = item.material;
  if (!strands || !alpha) throw new Error(`${item.label} has no strands.`);
  const [first, second] = await Promise.all([strands, alpha].map(async (name) => {
    const response = await fetch(urlOf(name));
    if (!response.ok) throw new Error(`The picture ${name} of the character kit could not be loaded.`);
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const size = name === strands ? FIELD_SIZE : COVER_SIZE;
    const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('This computer offers no canvas to read pictures with.');
    // Directions are never mixed: opposite ones, which mean the same, would cancel out.
    context.imageSmoothingEnabled = name !== strands;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size, size);
    bitmap.close();
    return context.getImageData(0, 0, size, size).data;
  }));
  return { strands: first, cover: second };
};

/** A place on the sheets: a triangle, how far along its first two edges, and the way hair runs there. */
interface Place { triangle: number; s: number; t: number; way: Vector }

/** The sheets of a style as ground to walk on. */
class Ground {
  readonly areas: Float32Array;
  private readonly surface: KitSurface;
  private readonly positions: Float32Array;
  private readonly field: StrandField;
  /** For each side of each triangle, the triangle over it, or -1. */
  private readonly over: Int32Array;

  private readonly tail: boolean;
  /** Where there is less hair than this, none grows. */
  readonly least: number;

  /** 1 for each vertex on a cut. */
  private readonly cut: Uint8Array | null;

  constructor(surface: KitSurface, positions: Float32Array, field: StrandField, tail: boolean, cut: Uint8Array | null) {
    this.cut = cut;
    this.tail = tail;
    this.least = tail ? LEAST_TAIL_COVER : LEAST_COVER;
    this.surface = surface;
    this.positions = positions;
    this.field = field;
    const count = surface.triangles.length / 3;
    this.over = new Int32Array(count * 3).fill(-1);
    this.areas = new Float32Array(count);
    const open = new Map<number, number>();
    for (let triangle = 0; triangle < count; triangle += 1) {
      const corners = [0, 1, 2].map((corner) => surface.corners[surface.triangles[triangle * 3 + corner]]);
      const [, e1, e2] = this.frame(triangle);
      this.areas[triangle] = Math.hypot(...cross(e1, e2)) / 2;
      for (let edge = 0; edge < 3; edge += 1) {
        const a = corners[edge];
        const b = corners[(edge + 1) % 3];
        const key = Math.min(a, b) * 65536 + Math.max(a, b);
        const there = open.get(key);
        if (there === undefined) open.set(key, triangle * 3 + edge);
        else {
          this.over[triangle * 3 + edge] = (there / 3) | 0;
          this.over[there] = triangle;
          open.delete(key);
        }
      }
    }
  }

  private point(corner: number): Vector {
    const vertex = this.surface.corners[corner] * 3;
    return [this.positions[vertex], this.positions[vertex + 1], this.positions[vertex + 2]];
  }

  /** A triangle's first corner and the two edges from it. */
  frame(triangle: number): [Vector, Vector, Vector] {
    const { triangles } = this.surface;
    const from = this.point(triangles[triangle * 3]);
    return [from, minus(this.point(triangles[triangle * 3 + 1]), from), minus(this.point(triangles[triangle * 3 + 2]), from)];
  }

  place(at: Pick<Place, 'triangle' | 's' | 't'>): Vector {
    const [from, e1, e2] = this.frame(at.triangle);
    return [0, 1, 2].map((axis) => from[axis] + e1[axis] * at.s + e2[axis] * at.t) as Vector;
  }

  /** A step, as how far along a triangle's two edges it goes: the part of it that lies in the triangle. */
  along(triangle: number, step: Vector): [number, number] | null {
    const [, e1, e2] = this.frame(triangle);
    const aa = dot(e1, e1);
    const ab = dot(e1, e2);
    const bb = dot(e2, e2);
    const whole = aa * bb - ab * ab;
    if (!(whole > 1e-14)) return null;
    const a = dot(step, e1);
    const b = dot(step, e2);
    return [(a * bb - b * ab) / whole, (b * aa - a * ab) / whole];
  }

  private texel(triangle: number, s: number, t: number, size: number): number {
    const { uvs, triangles } = this.surface;
    const [a, b, c] = [triangles[triangle * 3] * 2, triangles[triangle * 3 + 1] * 2, triangles[triangle * 3 + 2] * 2];
    const column = (uvs[a] * (1 - s - t) + uvs[b] * s + uvs[c] * t) * size;
    const row = (uvs[a + 1] * (1 - s - t) + uvs[b + 1] * s + uvs[c + 1] * t) * size;
    return (Math.min(size - 1, Math.max(0, row | 0)) * size + Math.min(size - 1, Math.max(0, column | 0))) * 4;
  }

  /** How much hair there is about a place, 0 to 1. */
  covered(triangle: number, s: number, t: number): number {
    return this.field.cover[this.texel(triangle, s, t, COVER_SIZE)] / 255;
  }

  /** Which way strands run at a place, or null where the picture does not say. */
  way(triangle: number, s: number, t: number): Vector | null {
    const { uvs, triangles } = this.surface;
    const texel = this.texel(triangle, s, t, FIELD_SIZE);
    // The picture has the way across strands, right and up; along them is a quarter turn from it. v runs down.
    const downPicture = this.tail && this.covered(triangle, s, t) < THIN_COVER;
    const right = downPicture ? 1 : this.field.strands[texel] / 127.5 - 1;
    const up = downPicture ? 0 : this.field.strands[texel + 1] / 127.5 - 1;
    if (Math.hypot(right, up) < 0.3) return null;
    const [u, v] = [-up, -right];
    const [a, b, c] = [triangles[triangle * 3] * 2, triangles[triangle * 3 + 1] * 2, triangles[triangle * 3 + 2] * 2];
    const u1 = uvs[b] - uvs[a];
    const v1 = uvs[b + 1] - uvs[a + 1];
    const u2 = uvs[c] - uvs[a];
    const v2 = uvs[c + 1] - uvs[a + 1];
    const whole = u1 * v2 - u2 * v1;
    if (Math.abs(whole) < 1e-12) return null;
    const alongFirst = (u * v2 - v * u2) / whole;
    const alongSecond = (u1 * v - v1 * u) / whole;
    const [, e1, e2] = this.frame(triangle);
    const way = [0, 1, 2].map((axis) => e1[axis] * alongFirst + e2[axis] * alongSecond) as Vector;
    return Math.hypot(...way) > 1e-9 ? unit(way) : null;
  }

  private isCut(triangle: number, side: number): boolean {
    const { corners, triangles } = this.surface;
    return [side, (side + 1) % 3].every((corner) => this.cut?.[corners[triangles[triangle * 3 + corner]]]);
  }

  /** Walks with the strands from a place, `way` saying which of the two ways, until the hair or the sheet ends, or its `half` of the head (-1 or 1, 0 for either). It goes `past` a cut. */
  walk(from: Place, farthest: number, half: number, past = 0): Place[] {
    const out: Place[] = [];
    let { triangle, s, t } = from;
    let way = from.way;
    for (let gone = 0; gone < farthest; gone += STEP) {
      let left = STEP;
      for (let crossings = 0; left > 1e-5; crossings += 1) {
        if (crossings > 12) return out;
        const step = this.along(triangle, way);
        if (!step) return out;
        // How far to the nearest side being walked toward: 0 is t = 0, 1 is s + t = 1, 2 is s = 0.
        let side = -1;
        let until = left;
        const reaches = [step[1] < 0 ? t / -step[1] : Infinity, step[0] + step[1] > 0 ? (1 - s - t) / (step[0] + step[1]) : Infinity, step[0] < 0 ? s / -step[0] : Infinity];
        reaches.forEach((reach, edge) => {
          if (reach < until) {
            until = Math.max(0, reach);
            side = edge;
          }
        });
        s += step[0] * until;
        t += step[1] * until;
        left -= until;
        if (side < 0) break;
        const next = this.over[triangle * 3 + side];
        if (next < 0) {
          if (!past || !this.isCut(triangle, side)) return out;
          // Where the sheet was cut hair hangs on from it, each lock as far as it likes.
          for (let on = left; on < past && gone + on < farthest + past; on += STEP) out.push({ triangle, s: s + step[0] * on, t: t + step[1] * on, way });
          return out;
        }
        const here = this.place({ triangle, s, t });
        const there = this.along(next, minus(here, this.frame(next)[0]));
        if (!there) return out;
        triangle = next;
        // A little in from the side, so rounding does not put it back over it.
        s = Math.max(1e-4, there[0]);
        t = Math.max(1e-4, there[1]);
        const over = s + t;
        if (over > 0.9999) {
          s *= 0.9999 / over;
          t *= 0.9999 / over;
        }
      }
      if (this.covered(triangle, s, t) < this.least) return out;
      if (half && this.place({ triangle, s, t })[0] * half < PARTING / 2) return out;
      const runs = this.way(triangle, s, t);
      if (runs) {
        const same = dot(runs, way) < 0 ? -1 : 1;
        // Eased, so a stray texel does not turn it.
        way = unit([0, 1, 2].map((axis) => way[axis] * 0.6 + runs[axis] * same * 0.4) as Vector);
      }
      out.push({ triangle, s, t, way });
    }
    return out;
  }
}

/** Grows a style's locks on its sheets, `positions` being the sheets' vertices on the kit's plain body. */
export const growHairLocks = (item: KitItem, positions: Float32Array, field: StrandField): HairLocks => {
  const plain = { ...PLAIN, ...STYLES[item.id] };
  const long = item.locksLong ?? 1;
  // Longer ones stand farther off, and are as many as cover the head.
  const style = { ...plain, length: plain.length * long, rise: plain.rise * long };
  const { surface } = item;
  const ground = new Ground(surface, positions, field, style.tail, item.cut ?? null);
  const random = steadyRandom(item.id.length * 7919 + surface.triangles.length);

  // Triangles are picked by their size.
  const upTo = new Float32Array(ground.areas.length);
  let whole = 0;
  ground.areas.forEach((area, at) => {
    whole += area;
    upTo[at] = whole;
  });
  const pick = (): number => {
    const wanted = random() * whole;
    let low = 0;
    let high = upTo.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (upTo[middle] < wanted) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  // The crown: what hair that grows down grows away from.
  let crown: Vector = [0, -Infinity, 0];
  for (let at = 0; at < positions.length; at += 3) if (positions[at + 1] > crown[1]) crown = [0, positions[at + 1], positions[at + 2]];

  const shareOf = (values: Float32Array, { triangle, s, t }: Place): number => [1 - s - t, s, t].reduce((sum, share, at) => sum + share * values[surface.corners[surface.triangles[triangle * 3 + at]]], 0);
  /** As far along some places as there is room for a lock. */
  const free = (places: Place[]): Place[] => {
    const end = item.lidded ? places.findIndex((place) => shareOf(item.lidded!, place) <= 0) : -1;
    return end < 0 ? places : places.slice(0, end);
  };

  interface Lock { places: Place[]; height: number; width: number; tuft: number; length: number; rooted: boolean }
  const locks: Lock[] = [];
  const typicalWidth = Math.min(0.1, 0.045 + style.length * 0.03) * style.wide;
  const wanted = Math.min(MOST_LOCKS, Math.round((whole * style.layers) / (typicalWidth * style.length * 0.6)));
  for (let tries = 0; tries < wanted * 3 && locks.length < wanted; tries += 1) {
    const triangle = pick();
    let s = random();
    let t = random();
    if (s + t > 1) [s, t] = [1 - s, 1 - t];
    // Thin hair has fewer locks.
    const cover = ground.covered(triangle, s, t);
    if (cover < ground.least || (!style.tail && random() > cover * 2.2)) continue;
    let way = ground.way(triangle, s, t);
    if (!way) continue;
    const here = ground.place({ triangle, s, t });
    if (style.parted && Math.abs(here[0]) < BESIDE_PARTING) continue;
    const half = style.parted ? Math.sign(here[0]) : 0;
    const grows: Vector = style.tail && cover < THIN_COVER ? [0, -1, 0] : style.flow === 'back' ? [0, -0.35, -1] : minus(here, crown);
    if (dot(way, grows) < 0) way = [-way[0], -way[1], -way[2]];
    const stray = random() < 0.07;
    const longest = style.length * (0.45 + 0.55 * random());
    const share = 0.25 + 0.5 * random();
    const start: Place = { triangle, s, t, way };
    if (!free([start]).length) continue;
    const back = free(ground.walk({ ...start, way: [-way[0], -way[1], -way[2]] }, longest * share, half));
    const toRoot = back.reverse().map((place) => ({ ...place, way: [-place.way[0], -place.way[1], -place.way[2]] as Vector }));
    const places = [...toRoot, start, ...free(ground.walk(start, longest * (1 - share), half, item.cut ? mix(...PAST_CUT, random()) : 0))];
    // What is left of a lock cut short in thin hair would look like a splinter.
    if (places.length < 4 || (cover < THIN_COVER && places.length * STEP < style.length * 0.35)) continue;
    const height = stray ? 1 : random();
    const thin = !stray && height > 0.72;
    locks.push({
      places,
      height,
      width: typicalWidth * (0.7 + 0.6 * random()) * (stray ? 1.2 : 1),
      tuft: stray ? STRAY_TUFT : thin ? THIN_TUFT + ((random() * (STRAY_TUFT - THIN_TUFT)) | 0) : (random() * THIN_TUFT) | 0,
      length: places.length * STEP,
      rooted: half !== 0 && Math.abs(ground.place(places[0])[0]) < PARTING / 2 + STEP * 1.5,
    });
  }
  // The outer ones are drawn over the inner ones.
  locks.sort((a, b) => a.height - b.height);

  const rows = locks.reduce((sum, { length }) => sum + rowsOf(length), 0);
  const count = (rows + locks.length) * 2;
  const out: HairLocks = {
    count,
    on: new Uint32Array(count),
    at: new Float32Array(count * 2),
    side: new Float32Array(count * 2),
    across: new Int8Array(count),
    lift: new Float32Array(count),
    uvs: new Float32Array(count * 2),
    tints: new Uint8Array(count * 3),
    strands: roomForStrands(count),
    triangles: new Uint16Array(rows * 6),
  };
  // Locks of long hair are pieces of longer strands, which the sheets know; short ones are whole.
  const along = isCombed(item.id) ? sheetStrands(item, () => positions).along : null;
  let point = 0;
  let corner = 0;
  for (const [number, { places, height, width, tuft, length, rooted }] of locks.entries()) {
    const home = plus(ground.place(places[places.length >> 1]), [-1, 0, 0], partedAt(item.id));
    const mirrored = random() < 0.5 ? -1 : 1;
    // Lighter and darker, warmer and cooler, and darker below, where less light gets.
    const light = (0.72 + 0.34 * height) * (0.86 + 0.28 * random());
    const warm = (random() - 0.5) * 0.08;
    const tint = [light * (1 + warm), light, light * (1 - warm)].map((value) => Math.round(Math.min(1, value) * 255));
    const rise = style.rise * (0.25 + 0.75 * random()) * (tuft === STRAY_TUFT ? 2.2 : 1);
    const lie = 0.012 + 0.05 * height;
    // At a parting all of a tuft's strands start together; elsewhere the picture has them start one after another.
    const top = rooted ? ROOTED : 0.006;
    const first = point;
    const last = rowsOf(length);
    for (let row = 0; row <= last; row += 1) {
      const down = row / last;
      const place = places[Math.round(down * (places.length - 1))];
      const [, e1, e2] = ground.frame(place.triangle);
      const sideways = unit(cross(unit(cross(e1, e2)), place.way));
      const half = ground.along(place.triangle, sideways.map((value) => (value * width) / 2) as Vector) ?? [0, 0];
      // Up from the scalp within the first of it, then along at its height, and its end a little away.
      const lift = Math.min(lie * Math.min(1, (down * length) / 0.12 + 0.25) + rise * down * down, item.lidded ? shareOf(item.lidded, place) : Infinity);
      for (const side of [-1, 1]) {
        out.on[point] = place.triangle * 3;
        out.at.set([place.s, place.t], point * 2);
        out.side.set([half[0] * side, half[1] * side], point * 2);
        out.across[point] = side * mirrored;
        out.lift[point] = lift;
        out.uvs.set([(tuft + 0.5 + side * mirrored * 0.48) / TUFTS, top + down * (0.994 - top)], point * 2);
        out.tints.set(tint, point * 3);
        out.strands.along[point] = along ? shareOf(along, place) : down;
        // Its two sides are two strands, so that no colour ends at its edge.
        out.strands.strand[point] = strandChance(number * 2 + (side > 0 ? 2 : 1));
        out.strands.home.set(home, point * 3);
        point += 1;
      }
      if (row === last) break;
      const here = first + row * 2;
      out.triangles.set([here, here + 2, here + 1, here + 1, here + 2, here + 3], corner);
      corner += 6;
    }
  }
  return out;
};

/** How far a lock's normals lean out to its sides, so light rounds it. */
const ROUNDED = 0.5;

export interface PlacedLocks { positions: Float32Array; normals: Float32Array; tangents: Float32Array }

export const roomForLocks = ({ count }: GrownLocks): PlacedLocks => ({
  positions: new Float32Array(count * 3), normals: new Float32Array(count * 3), tangents: new Float32Array(count * 4),
});

/** Puts locks where the sheets they grew on are now: `positions` and `normals` are the sheets' own, three numbers per vertex. */
export const placeHairLocks = (locks: HairLocks, surface: KitSurface, positions: Float32Array, normals: Float32Array, out: PlacedLocks): void => {
  const { corners, triangles } = surface;
  const edgeA = [0, 0, 0];
  const edgeB = [0, 0, 0];
  const normal = [0, 0, 0];
  const across = [0, 0, 0];
  for (let point = 0; point < locks.count; point += 1) {
    const triangle = locks.on[point];
    const a = corners[triangles[triangle]] * 3;
    const b = corners[triangles[triangle + 1]] * 3;
    const c = corners[triangles[triangle + 2]] * 3;
    const s = locks.at[point * 2];
    const t = locks.at[point * 2 + 1];
    let normalLength = 0;
    let acrossLength = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      edgeA[axis] = positions[b + axis] - positions[a + axis];
      edgeB[axis] = positions[c + axis] - positions[a + axis];
      normal[axis] = normals[a + axis] * (1 - s - t) + normals[b + axis] * s + normals[c + axis] * t;
      across[axis] = edgeA[axis] * locks.side[point * 2] + edgeB[axis] * locks.side[point * 2 + 1];
      normalLength += normal[axis] * normal[axis];
      acrossLength += across[axis] * across[axis];
    }
    normalLength = Math.sqrt(normalLength) || 1;
    acrossLength = Math.sqrt(acrossLength) || 1;
    // A normal leaning out by a fixed share, made 1 long again.
    const upright = 1 / Math.sqrt(1 + ROUNDED * ROUNDED);
    for (let axis = 0; axis < 3; axis += 1) {
      const outward = normal[axis] / normalLength;
      const sideways = across[axis] / acrossLength;
      out.positions[point * 3 + axis] = positions[a + axis] + edgeA[axis] * s + edgeB[axis] * t + across[axis] + outward * locks.lift[point];
      out.normals[point * 3 + axis] = (outward + sideways * ROUNDED) * upright;
      out.tangents[point * 4 + axis] = (sideways - outward * ROUNDED) * upright * locks.across[point];
    }
    out.tangents[point * 4 + 3] = 1;
  }
};

/** How strongly each bone moves each point of locks, from how it moves what they grow on: the strongest four of those of the triangle a point is on. */
export const lockSkinWeights = (locks: Pick<HairLocks, 'count' | 'on' | 'at'>, surface: KitSurface, bones: Uint8Array, weights: Float32Array): { bones: Uint8Array; weights: Float32Array } => {
  const out = { bones: new Uint8Array(locks.count * 4), weights: new Float32Array(locks.count * 4) };
  const sums = new Map<number, number>();
  for (let point = 0; point < locks.count; point += 1) {
    // Most hair hangs on the head alone.
    const [a, b, c] = [0, 1, 2].map((corner) => surface.corners[surface.triangles[locks.on[point] + corner]] * 4);
    if (weights[a] === 1 && weights[b] === 1 && weights[c] === 1 && bones[a] === bones[b] && bones[a] === bones[c]) {
      out.bones[point * 4] = bones[a];
      out.weights[point * 4] = 1;
      continue;
    }
    sums.clear();
    const s = locks.at[point * 2];
    const t = locks.at[point * 2 + 1];
    [1 - s - t, s, t].forEach((share, corner) => {
      const vertex = surface.corners[surface.triangles[locks.on[point] + corner]] * 4;
      for (let slot = 0; slot < 4; slot += 1) {
        const weight = weights[vertex + slot] * share;
        if (weight > 0) sums.set(bones[vertex + slot], (sums.get(bones[vertex + slot]) ?? 0) + weight);
      }
    });
    const strongest = [...sums].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const total = strongest.reduce((sum, [, weight]) => sum + weight, 0) || 1;
    strongest.forEach(([bone, weight], slot) => {
      out.bones[point * 4 + slot] = bone;
      out.weights[point * 4 + slot] = weight / total;
    });
  }
  return out;
};

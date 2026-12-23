import type { FaceMix } from '../../runtime/face/faceNames';
import { BodyShaper, addExpression, isOneWay } from './body';
import type { CharacterKit, KitSlider } from './kit';
import { photoPoints, type PhotoPoint, type PhotoView } from './photoPoints';
import { usualFace } from './random';
import type { CharacterRecipe } from './recipe';

/**
 * MATCHING A FACE TO A PHOTO
 *
 * Places of a face are marked on a photo of someone (photoPoints.ts). What is looked for is the face whose same places,
 * seen by a camera, lie where they were marked: how its sliders are set, how the head is turned, where the camera was,
 * and what the face is doing, for a smile on the photo is not the shape of the face. Many faces would do, so of those it
 * is the likeliest: every slider pulls back to where it usually is on people, the harder the less it strays from there.
 *
 * All of it moves the places nearly in straight lines, so it is found by going to where the lines say, looking again
 * from there, and so on (Gauss and Newton's way). A side photo of the same person is fitted together with the front one:
 * it knows how far the nose and chin stand out, which one from the front hardly does.
 *
 * Lengths are the kit's decimetres; places on a photo are its pixels, down from the top left.
 */

export type Spot = readonly [x: number, y: number];
type Spot3 = readonly [x: number, y: number, z: number];
/** Where places were marked, by the ids of photoPoints. */
export type Marked = Readonly<Record<string, Spot>>;

export interface MarkedPhoto { view: PhotoView; marked: Marked }

/** How a photo was taken, so that a place of the head can be found on it. */
export interface PhotoCamera {
  /** The head's own axes as the photo has them: three rows, across to the right, up, and toward the camera. */
  turn: readonly number[];
  /** Pixels to a decimetre at the middle of the head. */
  size: number;
  /** Where that middle is on the photo. */
  middle: Spot;
  /** One over how far off the camera was, in decimetres. */
  near: number;
  /** The place of the unmoved body it looks straight at, which is about the middle of the head. */
  about: Spot3;
}

export type Smile = 'calm' | 'smiling';

export interface FaceMatch {
  /** All the face's sliders this sets, by id. */
  details: Record<string, number>;
  uneven: Record<string, number>;
  /** What the face does on the photo. */
  mix: FaceMix;
  cameras: PhotoCamera[];
  /** How far places are from where they were marked on average, in millimetres on the face. */
  off: number;
}

/** How far behind the middle of its marked places the middle of a head is, in decimetres. */
const MIDDLE_BEHIND = 0.45;

/** Sliders that turn or move a whole head, make it another age, or do to one side what others do evenly. */
const NOT_MATCHED = /^(asym|head-(trans|angle|age)|(nose|mouth)-trans-in-out|neck-)/;
const GROUPS: ReadonlySet<string> = new Set(['head', 'forehead', 'eyebrows', 'eyes', 'nose', 'mouth', 'cheek', 'chin']);

/** The sliders a match sets. */
export const matchedSliders = (kit: CharacterKit): KitSlider[] => kit.sliders.filter(({ id, group }) => GROUPS.has(group) && !NOT_MATCHED.test(id));

/** How far off a place may well be, in decimetres on the face. */
const OFF = 0.02;
/** How far a slider is likely to be from where it usually is, against how far they stray when people are made at random, and at least; and one side of the face from the other. */
const LIKELY = 1.2;
const LIKELY_LEAST = 0.12;
const LIKELY_UNEVEN = 0.1;
/** Whole shapes of head, of which most lean to one. */
const LIKELY_SHAPE = 0.3;
/** The most a slider is set to. */
const MOST = 1;
/** How far a place has to be off, against how far it may well be, before it counts for less, as one marked wrongly. */
const WRONG = 3;

/** What a face may be doing on a photo, the movements it is made of, and how much of it is likely. */
const DOING: readonly { mix: FaceMix; likely: Record<Smile, number> }[] = [
  { mix: { mouthSmileLeft: 1, mouthSmileRight: 1 }, likely: { calm: 0.08, smiling: 0.6 } },
  { mix: { mouthUpperUpLeft: 1, mouthUpperUpRight: 1 }, likely: { calm: 0.04, smiling: 0.35 } },
  { mix: { mouthLowerDownLeft: 1, mouthLowerDownRight: 1 }, likely: { calm: 0.06, smiling: 0.3 } },
  { mix: { jawOpen: 1 }, likely: { calm: 0.12, smiling: 0.25 } },
  { mix: { eyeBlinkLeft: 1, eyeBlinkRight: 1 }, likely: { calm: 0.12, smiling: 0.2 } },
];

/** One over how far a camera is likely to have been, in decimetres, how far from that it may well have been, and the nearest. */
const NEAR = { likely: 1 / 12, off: 0.04, most: 0.25 } as const;
/** How far a head is likely to be turned from facing the camera, or from being seen from the side, in radians: aside, up or down. */
const TURNED = { front: [0.5, 0.16], side: [0.35, 0.16] } as const;

/** Solves `size` equations with as many unknowns, whose table is the same on both sides of its middle, in place. `held` unknowns stay as they are. */
const solved = (table: Float64Array, right: Float64Array, size: number, held: Uint8Array): Float64Array => {
  const free = Array.from({ length: size }, (_, at) => at).filter((at) => !held[at]);
  const many = free.length;
  const low = new Float64Array(many * many);
  const out = new Float64Array(many);
  for (let row = 0; row < many; row += 1) {
    for (let column = 0; column <= row; column += 1) {
      let sum = table[free[row] * size + free[column]];
      for (let at = 0; at < column; at += 1) sum -= low[row * many + at] * low[column * many + at];
      low[row * many + column] = row === column ? Math.sqrt(Math.max(1e-12, sum)) : sum / low[column * many + column];
    }
    let sum = right[free[row]];
    for (let at = 0; at < row; at += 1) sum -= low[row * many + at] * out[at];
    out[row] = sum / low[row * many + row];
  }
  for (let row = many - 1; row >= 0; row -= 1) {
    let sum = out[row];
    for (let at = row + 1; at < many; at += 1) sum -= low[at * many + row] * out[at];
    out[row] = sum / low[row * many + row];
  }
  const all = new Float64Array(size);
  free.forEach((at, index) => { all[at] = out[index]; });
  return all;
};

type Turn = number[];
const IDENTITY: Turn = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const times = (a: Turn, b: Turn): Turn => Array.from({ length: 9 }, (_, at) => [0, 1, 2].reduce((sum, step) => sum + a[Math.floor(at / 3) * 3 + step] * b[step * 3 + (at % 3)], 0));
/** A turn about an axis as long as it is far, in radians. */
const turnBy = (x: number, y: number, z: number): Turn => {
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-9) return [...IDENTITY];
  const [a, b, c] = [x / angle, y / angle, z / angle];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const rest = 1 - cos;
  return [cos + a * a * rest, a * b * rest - c * sin, a * c * rest + b * sin, b * a * rest + c * sin, cos + b * b * rest, b * c * rest - a * sin, c * a * rest - b * sin, c * b * rest + a * sin, cos + c * c * rest];
};

/** Where a place of the head is on a photo. */
export const onPhoto = ({ turn, size, middle, near, about }: PhotoCamera, x: number, y: number, z: number): [number, number] => {
  const [a, b, c] = [x - about[0], y - about[1], z - about[2]];
  const closer = size / (1 - near * (turn[6] * a + turn[7] * b + turn[8] * c));
  return [middle[0] + closer * (turn[0] * a + turn[1] * b + turn[2] * c), middle[1] - closer * (turn[3] * a + turn[4] * b + turn[5] * c)];
};

/** What brings points nearest to where they should be by growing, turning and moving them all together. */
const nearestTurn = (pairs: readonly { from: Spot; to: Spot }[]): ((spot: Spot) => [number, number]) => {
  const mean = (list: readonly Spot[]): Spot => [list.reduce((sum, [x]) => sum + x, 0) / list.length, list.reduce((sum, [, y]) => sum + y, 0) / list.length];
  const [a, b] = [mean(pairs.map(({ from }) => from)), mean(pairs.map(({ to }) => to))];
  let [along, across, all] = [0, 0, 0];
  for (const { from, to } of pairs) {
    const [x, y, u, v] = [from[0] - a[0], from[1] - a[1], to[0] - b[0], to[1] - b[1]];
    along += x * u + y * v;
    across += x * v - y * u;
    all += x * x + y * y;
  }
  const [c, s] = [along / (all || 1), across / (all || 1)];
  return ([x, y]) => [b[0] + c * (x - a[0]) - s * (y - a[1]), b[1] + s * (x - a[0]) + c * (y - a[1])];
};

/** A photo being fitted: its camera, and for each place marked, what stands for it. */
interface Fitted {
  view: PhotoView;
  camera: { turn: Turn; size: number; middle: [number, number]; near: number; about: Spot3 };
  /** The turn it is likely to be near. */
  usual: Turn;
  points: { point: PhotoPoint; spot: Spot; /** Rows of the places of `Rows`. */ rows: Int32Array; /** For an edge: which way is out, on the photo. */ out: Spot | null }[];
}

/** The least of a face that a match needs: places by row, and how each slider and movement moves them. */
interface Rows {
  base: Float32Array;
  more: Float32Array[];
  less: Float32Array[];
}

const MIN_POINTS = 8;
/** Nothing that changes less than this in a step is going anywhere. */
const THERE = 2e-3;

/** Matches one kind of person to photos again and again, as marks are moved. */
export class PhotoMatcher {
  readonly sliders: readonly KitSlider[];
  private readonly kit: CharacterKit;
  private readonly rowOf = new Map<number, number>();
  private readonly rows: Rows;
  private readonly unevenRows: { slider: KitSlider; more: Float32Array; less: Float32Array }[] = [];
  private readonly doing: Float32Array[];
  private readonly count: number;
  private readonly about: Spot3;
  private readonly usual: { middle: number; likely: number }[];

  /** For a character as it is, but for what a match sets. */
  constructor(kit: CharacterKit, recipe: CharacterRecipe) {
    this.kit = kit;
    this.sliders = matchedSliders(kit);
    for (const view of ['front', 'side'] as const) for (const { vertices } of photoPoints(kit, view)) for (const vertex of vertices) if (!this.rowOf.has(vertex)) this.rowOf.set(vertex, this.rowOf.size);
    this.count = this.rowOf.size;
    const mine = new Set(this.sliders.map(({ id }) => id));
    const rest = (values: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(values).filter(([id]) => !mine.has(id)));
    const shaper = new BodyShaper(kit);
    shaper.shape(recipe.macros, rest(recipe.details), undefined, { uneven: rest(recipe.uneven), sculpt: recipe.sculpt, fantasy: recipe.fantasy });
    const pick = (positions: Float32Array): Float32Array => {
      const out = new Float32Array(this.count * 3);
      for (const [vertex, row] of this.rowOf) out.set(positions.subarray(vertex * 3, vertex * 3 + 3), row * 3);
      return out;
    };
    const sum = (...shapes: (number | undefined)[]): Float32Array => {
      const out = new Float32Array(this.count * 3);
      for (const index of shapes) {
        if (index === undefined) continue;
        const { vertices, offsets } = kit.shape(index);
        vertices.forEach((vertex, at) => {
          const row = this.rowOf.get(vertex);
          if (row !== undefined) for (let axis = 0; axis < 3; axis += 1) out[row * 3 + axis] += offsets[at * 3 + axis];
        });
      }
      return out;
    };
    this.rows = {
      base: pick(shaper.positions),
      more: this.sliders.map((slider) => (slider.left ? sum(slider.left.more, slider.right!.more) : sum(slider.more))),
      less: this.sliders.map((slider) => (slider.left ? sum(slider.left.less, slider.right!.less) : sum(slider.less))),
    };
    for (const slider of this.sliders) {
      if (!slider.left) continue;
      const [left, right] = [slider.left, slider.right!];
      const apart = (a: number | undefined, b: number | undefined): Float32Array => {
        const [one, other] = [sum(a), sum(b)];
        return one.map((value, at) => value - other[at]);
      };
      this.unevenRows.push({ slider, more: apart(left.more, right.more), less: apart(left.less, right.less) });
    }
    this.usual = this.sliders.map((slider) => {
      const known = usualFace(slider.id, recipe.macros.gender < 0.5 ? 'female' : 'male');
      return { middle: known?.middle ?? 0, likely: slider.group === 'head' && isOneWay(slider) ? LIKELY_SHAPE : Math.max(LIKELY_LEAST, (known?.spread ?? 0) * LIKELY) };
    });
    const middle = [0, 0, 0];
    const firm = photoPoints(kit, 'front').filter(({ weights }) => weights);
    for (const { vertices, weights } of firm) vertices.forEach((vertex, at) => { for (let axis = 0; axis < 3; axis += 1) middle[axis] += (shaper.positions[vertex * 3 + axis] * weights![at]) / firm.length; });
    this.about = [middle[0], middle[1], middle[2] - MIDDLE_BEHIND];
    this.doing = DOING.map(({ mix }) => {
      const moved = new Float32Array(kit.basePositions.length);
      for (const [name, amount] of Object.entries(mix)) addExpression(kit, recipe.macros, shaper.positions, name, amount, moved);
      return pick(moved);
    });
  }

  /** Places by row with sliders, unevenness and movements at these amounts. */
  private placed(values: Float64Array): Float64Array {
    const out = Float64Array.from(this.rows.base);
    const add = (by: Float32Array, amount: number): void => { if (amount) for (let at = 0; at < out.length; at += 1) out[at] += by[at] * amount; };
    const { length } = this.sliders;
    this.sliders.forEach((_, at) => add(values[at] < 0 ? this.rows.less[at] : this.rows.more[at], Math.abs(values[at])));
    this.unevenRows.forEach((_, at) => add(this.unevenWay(values, at), values[length + at]));
    this.doing.forEach((by, at) => add(by, values[length + this.unevenRows.length + at]));
    return out;
  }

  /** How a slider being more on the left and less on the right moves places. */
  private unevenWay(values: Float64Array, at: number): Float32Array {
    const { slider, more, less } = this.unevenRows[at];
    return values[this.sliders.indexOf(slider)] < 0 ? less.map((value) => -value) : more;
  }

  /**
   * The face that is on the photos, or null with too few places marked. `from` is what was found for nearly the same marks,
   * to go on from: as a mark is dragged that takes a tenth of the time.
   */
  match(photos: readonly MarkedPhoto[], smile: Smile, uneven: boolean, from: FaceMatch | null = null): FaceMatch | null {
    const fitted = photos.map((photo) => this.begun(photo)).filter((photo) => photo !== null);
    if (!fitted.some(({ view }) => view === 'front')) return null;
    const goesOn = from !== null && from.cameras.length === fitted.length;
    const values = goesOn ? this.valuesOf(from) : new Float64Array(this.sliders.length + this.unevenRows.length + this.doing.length);
    if (goesOn) {
      if (!uneven) values.fill(0, this.sliders.length, this.sliders.length + this.unevenRows.length);
      fitted.forEach(({ camera }, at) => Object.assign(camera, from.cameras[at], { turn: [...from.cameras[at].turn], middle: [...from.cameras[at].middle] }));
    } else {
      // First only where each camera was, then all of it together.
      this.usual.forEach(({ middle }, at) => { values[at] = middle; });
      for (let round = 0; round < 8; round += 1) this.step(fitted, values, smile, uneven, true);
    }
    for (let round = 0; round < (goesOn ? 3 : 24); round += 1) if (this.step(fitted, values, smile, uneven, false) < THERE) break;
    const tidy = (value: number): number => Math.round(value * 1000) / 1000;
    const { length } = this.sliders;
    const mix: Record<string, number> = {};
    DOING.forEach(({ mix: moves }, at) => {
      const amount = tidy(values[length + this.unevenRows.length + at]);
      if (amount > 0.01) for (const name of Object.keys(moves)) mix[name] = amount;
    });
    return {
      details: Object.fromEntries(this.sliders.map(({ id }, at): [string, number] => [id, tidy(values[at])]).filter(([, value]) => value)),
      uneven: Object.fromEntries(this.unevenRows.map(({ slider }, at): [string, number] => [slider.id, tidy(values[length + at])]).filter(([, value]) => value)),
      mix,
      cameras: fitted.map(({ camera }) => camera),
      off: this.off(fitted, values) * 100,
    };
  }

  /** Where the places of a face matched to a photo are on it: for an edge, where it is seen. */
  shown(match: FaceMatch, view: PhotoView, camera: PhotoCamera): Record<string, [number, number]> {
    return this.allOn(this.placed(this.valuesOf(match)), view, camera);
  }

  private allOn(places: Float64Array, view: PhotoView, camera: PhotoCamera): Record<string, [number, number]> {
    return Object.fromEntries(photoPoints(this.kit, view).map((point) => {
      const rows = this.rowsOf(point);
      if (point.weights) return [point.id, this.seen(point.weights, rows, places, camera)];
      const out = outward(point, camera);
      return [point.id, this.spotAt(this.farthest(rows, places, camera, out), places, camera)];
    }));
  }

  /** Where all the places of a photo would be with a few spots of it known, each a place or the middle of some, on the face there is so far. */
  laidBy(view: PhotoView, known: readonly { of: readonly string[]; spot: Spot }[], match: FaceMatch | null): Marked {
    const places = this.placed(match ? this.valuesOf({ ...match, mix: {} }) : Float64Array.from([...this.usual.map(({ middle }) => middle), ...this.unevenRows.map(() => 0), ...this.doing.map(() => 0)]));
    const turns = view === 'front' ? [0] : [Math.PI / 2, -Math.PI / 2];
    const laid = turns.map((turn) => {
      const camera: PhotoCamera = { turn: turnBy(0, turn, 0), size: 1, middle: [0, 0], near: NEAR.likely, about: this.about };
      const at = this.allOn(places, view, camera);
      const pairs = known.map(({ of, spot }) => ({ from: [0, 1].map((axis) => of.reduce((sum, id) => sum + at[id][axis], 0) / of.length) as [number, number], to: spot }));
      const fit = nearestTurn(pairs);
      return { off: pairs.reduce((sum, { from, to }) => sum + Math.hypot(...fit(from).map((value, axis) => value - to[axis])), 0), marked: Object.fromEntries(Object.entries(at).map(([id, spot]) => [id, fit(spot)])) };
    });
    return { ...laid.reduce((a, b) => (b.off < a.off ? b : a)).marked, ...Object.fromEntries(known.flatMap(({ of, spot }) => (of.length === 1 ? [[of[0], spot]] : []))) };
  }

  private valuesOf({ details, uneven, mix }: FaceMatch): Float64Array {
    return Float64Array.from([
      ...this.sliders.map(({ id }) => details[id] ?? 0),
      ...this.unevenRows.map(({ slider }) => uneven[slider.id] ?? 0),
      ...DOING.map(({ mix: moves }) => mix[Object.keys(moves)[0]] ?? 0),
    ]);
  }

  private rowsOf({ vertices }: PhotoPoint): Int32Array {
    return Int32Array.from(vertices, (vertex) => this.rowOf.get(vertex)!);
  }

  private spotAt(row: number, places: Float64Array, camera: PhotoCamera): [number, number] {
    return onPhoto(camera, places[row * 3], places[row * 3 + 1], places[row * 3 + 2]);
  }

  private seen(weights: Float32Array, rows: Int32Array, places: Float64Array, camera: PhotoCamera): [number, number] {
    const at = [0, 0, 0];
    rows.forEach((row, index) => { for (let axis = 0; axis < 3; axis += 1) at[axis] += places[row * 3 + axis] * weights[index]; });
    return onPhoto(camera, at[0], at[1], at[2]);
  }

  /** Which of some places is seen farthest out. */
  private farthest(rows: Int32Array, places: Float64Array, camera: PhotoCamera, out: Spot): number {
    let [best, most] = [rows[0], -Infinity];
    for (const row of rows) {
      const [x, y] = this.spotAt(row, places, camera);
      const far = x * out[0] + y * out[1];
      if (far > most) [best, most] = [row, far];
    }
    return best;
  }

  /** A photo with a first guess at its camera, from where the marks lie as a whole. */
  private begun({ view, marked }: MarkedPhoto): Fitted | null {
    const points = photoPoints(this.kit, view).flatMap((point) => (marked[point.id] ? [{ point, spot: marked[point.id], rows: this.rowsOf(point), out: null as Spot | null }] : []));
    const firm = points.filter(({ point }) => point.weights);
    if (firm.length < MIN_POINTS) return null;
    const { base } = this.rows;
    const places = Float64Array.from(base);
    const { about } = this;
    const plain = { size: 1, middle: [0, 0] as [number, number], near: 0, about };
    const guess = (turn: Turn): { camera: Fitted['camera']; off: number } => {
      // As if from very far off: one size, and a roll.
      const from = firm.map(({ point, rows }) => this.seen(point.weights!, rows, places, { ...plain, turn }));
      const mean = (list: readonly Spot[]): Spot => [list.reduce((sum, [x]) => sum + x, 0) / list.length, list.reduce((sum, [, y]) => sum + y, 0) / list.length];
      const [a, b] = [mean(from), mean(firm.map(({ spot }) => spot))];
      let [along, across, all] = [0, 0, 0];
      firm.forEach(({ spot }, at) => {
        const [x, y] = [from[at][0] - a[0], from[at][1] - a[1]];
        const [u, v] = [spot[0] - b[0], spot[1] - b[1]];
        along += x * u + y * v;
        across += x * v - y * u;
        all += x * x + y * y;
      });
      const size = Math.hypot(along, across) / Math.max(1e-9, all);
      // Photos run down from the top, so what turns there to the right turns here to the left.
      const rolled = times(turnBy(0, 0, -Math.atan2(across, along)), turn);
      const camera = { turn: rolled, size, middle: [0, 0] as [number, number], near: NEAR.likely, about };
      const placed = mean(firm.map(({ point, rows }) => this.seen(point.weights!, rows, places, camera)));
      camera.middle = [b[0] - placed[0], b[1] - placed[1]];
      const off = firm.reduce((sum, { point, spot, rows }) => {
        const [x, y] = this.seen(point.weights!, rows, places, camera);
        return sum + (x - spot[0]) ** 2 + (y - spot[1]) ** 2;
      }, 0) / (size * size);
      return { camera, off };
    };
    // From the side it may be either of the two.
    const turns = view === 'front' ? [turnBy(0, 0, 0)] : [turnBy(0, Math.PI / 2, 0), turnBy(0, -Math.PI / 2, 0)];
    const best = turns.map((turn) => ({ ...guess(turn), usual: turn })).reduce((a, b) => (b.off < a.off ? b : a));
    return { view, camera: best.camera, usual: best.usual, points };
  }

  /** One step nearer: by how much what changed most did. */
  private step(photos: readonly Fitted[], values: Float64Array, smile: Smile, uneven: boolean, camerasOnly: boolean): number {
    const [sliders, sides] = [this.sliders.length, this.unevenRows.length];
    const shapes = values.length;
    const size = shapes + photos.length * 7;
    const table = new Float64Array(size * size);
    const right = new Float64Array(size);
    const held = new Uint8Array(size);
    const places = this.placed(values);
    const ways: Float32Array[] = [
      ...this.sliders.map((slider, at) => {
        const [more, less] = [this.rows.more[at], this.rows.less[at]];
        if (values[at] > 1e-6 || isOneWay(slider)) return more;
        if (values[at] < -1e-6) return less.map((value) => -value);
        return more.map((value, index) => (value - less[index]) / 2);
      }),
      ...this.unevenRows.map((_, at) => this.unevenWay(values, at)),
      ...this.doing,
    ];
    const line = new Float64Array(size);
    /** Counts one number that should be 0, how it changes with each unknown being in `line`. */
    const count = (off: number, share: number): void => {
      const touched: number[] = [];
      for (let at = 0; at < size; at += 1) if (line[at]) touched.push(at);
      for (const a of touched) {
        right[a] -= line[a] * off * share;
        for (const b of touched) if (b <= a) table[a * size + b] += line[a] * line[b] * share;
      }
      line.fill(0);
    };
    photos.forEach(({ camera, points, view, usual }, photo) => {
      const own = shapes + photo * 7;
      const { turn, near } = camera;
      for (const entry of points) {
        const { point, spot, rows } = entry;
        if (camerasOnly && !point.weights) continue;
        if (!point.weights) entry.out = outward(point, camera);
        const used = point.weights ? rows : Int32Array.of(this.farthest(rows, places, camera, entry.out!));
        const weights = point.weights ?? [1];
        const at = [0, 0, 0];
        used.forEach((row, index) => { for (let axis = 0; axis < 3; axis += 1) at[axis] += places[row * 3 + axis] * weights[index]; });
        const [a, b, c] = [at[0] - camera.about[0], at[1] - camera.about[1], at[2] - camera.about[2]];
        const [x, y, z] = [0, 3, 6].map((row) => turn[row] * a + turn[row + 1] * b + turn[row + 2] * c);
        const closer = 1 / (1 - near * z);
        const pixels = camera.size * closer;
        const may = OFF * point.loose * camera.size;
        const offX = (camera.middle[0] + pixels * x - spot[0]) / may;
        const offY = (camera.middle[1] - pixels * y - spot[1]) / may;
        // An edge is only somewhere along a line: only how far out it is counts.
        const axes: Spot[] = entry.out ? [entry.out] : [[1, 0], [0, 1]];
        const far = Math.hypot(...axes.map(([ax, ay]) => offX * ax + offY * ay));
        const share = far > WRONG ? WRONG / far : 1;
        for (const [ax, ay] of axes) {
          /** What a move of the place across, up and toward the camera does. */
          const go = (dx: number, dy: number, dz: number): number => (pixels / may) * (ax * (dx + x * closer * near * dz) - ay * (dy + y * closer * near * dz));
          if (!camerasOnly) {
            for (let shape = 0; shape < shapes; shape += 1) {
              const way = ways[shape];
              let [p, q, r] = [0, 0, 0];
              used.forEach((row, index) => {
                p += way[row * 3] * weights[index];
                q += way[row * 3 + 1] * weights[index];
                r += way[row * 3 + 2] * weights[index];
              });
              if (p || q || r) line[shape] = go(turn[0] * p + turn[1] * q + turn[2] * r, turn[3] * p + turn[4] * q + turn[5] * r, turn[6] * p + turn[7] * q + turn[8] * r);
            }
          }
          line[own] = go(0, -z, y);
          line[own + 1] = go(z, 0, -x);
          line[own + 2] = go(-y, x, 0);
          line[own + 3] = (pixels / may) * (ax * x - ay * y);
          line[own + 4] = ax * camera.size / may;
          line[own + 5] = ay * camera.size / may;
          line[own + 6] = (pixels / may) * closer * z * (ax * x - ay * y);
          count(offX * ax + offY * ay, share);
        }
      }
      // How it is turned from how it usually is: aside, and up or down.
      const from = times(turn, [usual[0], usual[3], usual[6], usual[1], usual[4], usual[7], usual[2], usual[5], usual[8]]);
      const [aside, up] = TURNED[view];
      line[own + 1] = 1 / aside;
      count(Math.atan2(from[2], from[8]) / aside, 1);
      line[own] = 1 / up;
      count(Math.asin(Math.max(-1, Math.min(1, from[7]))) / up, 1);
      line[own + 6] = 1 / NEAR.off;
      count((near - NEAR.likely) / NEAR.off, 1);
      for (let at = own; at < own + 7; at += 1) table[at * size + at] += 1e-6;
    });
    for (let at = 0; at < shapes; at += 1) {
      const { middle, likely } = at < sliders ? this.usual[at] : { middle: 0, likely: at < sliders + sides ? LIKELY_UNEVEN : DOING[at - sliders - sides].likely[smile] };
      table[at * size + at] += 1 / (likely * likely);
      right[at] -= (values[at] - middle) / (likely * likely);
      if (camerasOnly || (!uneven && at >= sliders && at < sliders + sides)) held[at] = 1;
    }
    for (let a = 0; a < size; a += 1) for (let b = 0; b < a; b += 1) table[b * size + a] = table[a * size + b];
    const least = (at: number): number => (at < sliders ? (isOneWay(this.sliders[at]) ? 0 : -MOST) : at < sliders + sides ? -0.5 : 0);
    let by = solved(table, right, size, held);
    // What would go past its end stays at it, and the rest is found anew with it there.
    for (let turn = 0; turn < 4; turn += 1) {
      let past = false;
      for (let at = 0; at < shapes; at += 1) {
        if (held[at]) continue;
        const to = values[at] + by[at];
        const end = to < least(at) ? least(at) : to > MOST ? MOST : null;
        if (end === null) continue;
        past = true;
        held[at] = 1;
        const move = end - values[at];
        values[at] = end;
        for (let other = 0; other < size; other += 1) right[other] -= table[other * size + at] * move;
      }
      if (!past) break;
      by = solved(table, right, size, held);
    }
    let most = 0;
    for (let at = 0; at < shapes; at += 1) {
      if (held[at]) continue;
      const to = Math.min(MOST, Math.max(least(at), values[at] + by[at]));
      most = Math.max(most, Math.abs(to - values[at]));
      values[at] = to;
    }
    photos.forEach(({ camera }, photo) => {
      const own = shapes + photo * 7;
      const [rx, ry, rz, grow, right_, down, near] = by.subarray(own, own + 7);
      const slow = Math.min(1, 0.5 / Math.max(1e-9, Math.hypot(rx, ry, rz)));
      camera.turn = times(turnBy(rx * slow, ry * slow, rz * slow), camera.turn);
      camera.middle = [camera.middle[0] + right_ * camera.size, camera.middle[1] + down * camera.size];
      camera.size *= Math.exp(Math.max(-0.5, Math.min(0.5, grow)));
      camera.near = Math.min(NEAR.most, Math.max(0, camera.near + near));
      most = Math.max(most, Math.hypot(rx, ry, rz));
    });
    return most;
  }

  /** How far places are from their marks on average, in decimetres on the face. */
  private off(photos: readonly Fitted[], values: Float64Array): number {
    const places = this.placed(values);
    let [sum, many] = [0, 0];
    for (const { camera, points } of photos) for (const { point, spot, rows } of points) {
      const out = point.weights ? null : outward(point, camera);
      const [x, y] = point.weights ? this.seen(point.weights, rows, places, camera) : this.spotAt(this.farthest(rows, places, camera, out!), places, camera);
      sum += (out ? Math.abs((x - spot[0]) * out[0] + (y - spot[1]) * out[1]) : Math.hypot(x - spot[0], y - spot[1])) / camera.size;
      many += 1;
    }
    return many ? sum / many : 0;
  }
}

/** Which way the edge of the face is from its middle, for each: aside, and lower down more and more down. */
const EDGE_WAYS: Readonly<Record<string, readonly [number, number]>> = { temple: [1, 0], cheek: [1, 0], jaw: [0.97, -0.25], 'jaw-low': [0.8, -0.6], 'chin-side': [0.5, -0.87], chin: [0, -1] };

const outward = ({ id, side }: PhotoPoint, { turn }: PhotoCamera): Spot => {
  const [across, up] = EDGE_WAYS[id.replace(/-[lr]$/, '')];
  // The head's roll turns it: its own up, as the photo has it.
  const roll = Math.hypot(turn[1], turn[4]) || 1;
  const [ux, uy] = [turn[1] / roll, turn[4] / roll];
  const x = across * (side || 1);
  return [x * uy + up * ux, x * ux - up * uy];
};

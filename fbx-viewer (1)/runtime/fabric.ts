/**
 * FABRIC
 *
 * Simulates the cloth of clothes that hangs free of the body: skirts, dresses, the skirts of coats. Each is a net of
 * points with the weight of its cloth, held along its top by the body it is worn on. Its threads do not stretch, it
 * gives across them, resists being bent as its cloth does, is slowed and carried by the air, slides over the body and
 * what is worn under it with some friction, and lies on the floor.
 *
 * The body is a few hundred places on its skin that go with its bones, so cloth lies on the thigh and the knee that are
 * there, however they bend. Sheets are worn one over another: each keeps out of those inside it.
 *
 * It takes many small steps, each solving every thread once from the top down, which hangs cloth up better than a few
 * steps solved many times. Lengths are metres. Nothing here draws: `FabricSurface` lays a mesh on a net.
 */

/** How a cloth behaves. */
export interface FabricFeel {
  /** Kilograms a square metre. */
  weight: number;
  /** How stiff it is: about how long a strip of it stands out over an edge before it hangs down. */
  stiff: number;
  /** How strongly it springs back from being pulled askew, in radians a second squared. */
  shears: number;
  /** Its friction on what it lies on, and how thick it is. */
  grips: number;
  thick: number;
  /** How strongly it is drawn to the shape it was cut to, as a stiff coat is, in radians a second squared. */
  shaped: number;
  /** How much it keeps of what is finer on it than its net, from 0 for folds, which come and go, to 1 for pleats, which are pressed in. */
  keeps: number;
}

/** A net of cloth as made: places row by row from where it comes free, the first row held by the body. */
export interface FabricSheet {
  columns: number;
  rows: number;
  /** Its last column is beside its first. */
  round: boolean;
  /** So many rows from its first on lie on the body. */
  fitted: number;
  /** For each point of so many of its first rows, how far it may get from where it was cut to be, in metres: hardly under another garment, farther below that. */
  fits: Float32Array;
  places: Float32Array;
  /** Four bones a point and how strongly each pulls, for where it would be if it did not swing. */
  bones: Uint8Array;
  shares: Float32Array;
  /** How far off each place of the body it keeps: below 0 where the outermost that lies there is worn over it. */
  under: Float32Array;
  feel: FabricFeel;
}

/** Places all over what cloth can lie on, the skin and the clothes that go with it, as made, with which way they face. Cloth is kept off each `side` by itself: the legs. */
export interface FabricBody {
  places: Float32Array;
  normals: Float32Array;
  bones: Uint8Array;
  shares: Float32Array;
  side: Uint8Array;
}

/** The cloth of a model: the names of the bones its numbers mean, the body, and the sheets, the innermost first. */
export interface Fabrics {
  bones: readonly string[];
  body: FabricBody;
  sheets: readonly FabricSheet[];
}

/** The air round a model: which way it goes, in metres a second. */
export type Air = readonly [number, number, number];

const GRAVITY = 9.81;
/** The longest step, in seconds, and the longest time gone through for one picture. */
const LONGEST_STEP = 1 / 340;
const LONGEST_FRAME = 1 / 15;
/** What it hangs from going farther than this at once, in metres, was put there: the cloth is put there with it. */
const PUT_ELSEWHERE = 0.6;
/** Nothing goes faster, in metres a second. */
const FASTEST = 25;
/** The air's hold on a square metre that meets it flat, for each metre a second squared, and the share of that of cloth it goes along. */
const DRAG = 0.5 * 1.2 * 1.15;
const ALONG = 0.04;
/** The farthest a step takes cloth against the body, in metres: less than would take it through a shin. */
const LONGEST_WAY = 0.02;
/** What of the wind there is at cloth on the side of the body that faces it, where air is held up between the two, and on the side away from it. */
const HELD_UP = 0.4;
const SHELTERED = 0.2;
/** How fast it loses its speed against the body's, and points theirs against those beside them: the share a second, as a rate. */
const DAMPING = 0.9;
const EVENED = 14;
/** How far off what it lies on cloth keeps besides its own thickness: about as far as a net's straight threads cut its corners. */
const GAP = 0.009;
const BETWEEN = 0.007;
/** Each place of the body speaks for the skin this far round it, and farther off than the second it is not met. */
const SPEAKS_FOR = 0.066;
const MET_FROM = 0.14;
/** Nothing comes nearer than by this much a step, in metres: what is farther off than the last is left be for so long. */
const NEARS = 0.04;
/** So many places beside each are known. */
const BESIDE = 8;
/** No thread is let grow longer than this many times as made, from where it is held. */
const LONGEST = 1.015;
/** Where a thread stays longer than this many times as made for so many seconds, something came between its ends: they are let through the body until it is as good as whole. */
const TORN = 1.3;
const TORN_FOR = 0.12;
const WHOLE = 1.06;
/** Cloth cut to hang in front of the body is not kept off the backs of the legs, and so on: where the skin faces the other way by more than this, it is on the wrong side of a leg and goes back through it. */
const WRONG_SIDE = -0.3;
/** What may get no farther than this from where it was cut to be, in metres, lies under another garment. */
const COVERED = 0.005;
/** Cloth pressed from both sides, as between the thighs, comes out the way it was cut to be, by at most this much a step, in metres. */
const PRESSED_OUT = 0.004;
const PRESSED = -0.25;
/** How much of the bend it is made with cloth comes back to of itself: 0 for lying flat. */
const CURLS = 0.7;
/** The hem is turned up: it is heavier. */
const HEM = 0.65;

const besideIn = new WeakMap<FabricBody, Int32Array>();
/** The nearest places round each on its own side that face about the same way, by their numbers, the nearest first; -1 for none. */
const besideOf = (body: FabricBody): Int32Array => {
  const known = besideIn.get(body);
  if (known) return known;
  const { places, normals, side } = body;
  const count = side.length;
  const out = new Int32Array(count * BESIDE).fill(-1);
  const far = new Float64Array(BESIDE);
  for (let one = 0; one < count; one += 1) {
    let found = 0;
    for (let other = 0; other < count; other += 1) {
      if (other === one || side[other] !== side[one]) continue;
      const x = places[other * 3] - places[one * 3];
      const y = places[other * 3 + 1] - places[one * 3 + 1];
      const z = places[other * 3 + 2] - places[one * 3 + 2];
      let apart = x * x + y * y + z * z;
      if (apart > 0.02) continue;
      if (normals[one * 3] * normals[other * 3] + normals[one * 3 + 1] * normals[other * 3 + 1] + normals[one * 3 + 2] * normals[other * 3 + 2] < 0) apart *= 4;
      if (found === BESIDE && apart >= far[BESIDE - 1]) continue;
      let at = found < BESIDE ? found : BESIDE - 1;
      for (; at > 0 && far[at - 1] > apart; at -= 1) {
        far[at] = far[at - 1];
        out[one * BESIDE + at] = out[one * BESIDE + at - 1];
      }
      far[at] = apart;
      out[one * BESIDE + at] = other;
      if (found < BESIDE) found += 1;
    }
  }
  besideIn.set(body, out);
  return out;
};

/** Takes places, or ways, as made to where the bones have them. `moves` are twelve numbers a bone: the top three rows of its matrix. */
const carried = (moves: Float32Array, from: Float32Array, bones: Uint8Array, shares: Float32Array, out: Float64Array, isWay = false, count = from.length / 3): void => {
  for (let point = 0; point < count; point += 1) {
    const at = point * 3;
    const [x, y, z] = [from[at], from[at + 1], from[at + 2]];
    let [a, b, c] = [0, 0, 0];
    for (let slot = point * 4; slot < point * 4 + 4; slot += 1) {
      const share = shares[slot];
      if (!share) continue;
      const row = bones[slot] * 12;
      a += share * (moves[row] * x + moves[row + 1] * y + moves[row + 2] * z + (isWay ? 0 : moves[row + 3]));
      b += share * (moves[row + 4] * x + moves[row + 5] * y + moves[row + 6] * z + (isWay ? 0 : moves[row + 7]));
      c += share * (moves[row + 8] * x + moves[row + 9] * y + moves[row + 10] * z + (isWay ? 0 : moves[row + 11]));
    }
    if (isWay) {
      const length = Math.sqrt(a * a + b * b + c * c) || 1;
      [a, b, c] = [a / length, b / length, c / length];
    }
    out[at] = a;
    out[at + 1] = b;
    out[at + 2] = c;
  }
};

/** Which way each point of a net faces, and which way its rows and columns run there. */
const facings = ({ columns, rows, round }: Pick<FabricSheet, 'columns' | 'rows' | 'round'>, places: ArrayLike<number>, side: number, out: Float64Array, across: Float64Array | null = null): void => {
  for (let row = 0; row < rows; row += 1) {
    const above = Math.max(0, row - 1) * columns;
    const below = Math.min(rows - 1, row + 1) * columns;
    for (let column = 0; column < columns; column += 1) {
      const before = (row * columns + (column ? column - 1 : round ? columns - 1 : 0)) * 3;
      const after = (row * columns + (column + 1 < columns ? column + 1 : round ? 0 : column)) * 3;
      const up = (above + column) * 3;
      const down = (below + column) * 3;
      const ux = places[after] - places[before];
      const uy = places[after + 1] - places[before + 1];
      const uz = places[after + 2] - places[before + 2];
      const vx = places[down] - places[up];
      const vy = places[down + 1] - places[up + 1];
      const vz = places[down + 2] - places[up + 2];
      const x = (uy * vz - uz * vy) * side;
      const y = (uz * vx - ux * vz) * side;
      const z = (ux * vy - uy * vx) * side;
      const length = Math.sqrt(x * x + y * y + z * z) || 1;
      const at = (row * columns + column) * 3;
      out[at] = x / length;
      out[at + 1] = y / length;
      out[at + 2] = z / length;
      if (!across) continue;
      const wide = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
      across[at] = ux / wide;
      across[at + 1] = uy / wide;
      across[at + 2] = uz / wide;
    }
  }
};

/** A sheet as it hangs. */
class Net {
  readonly sheet: FabricSheet;
  readonly count: number;
  /** Where its points are, where they were a step ago, and how fast they go. */
  readonly places: Float64Array;
  readonly speeds: Float64Array;
  /** Which way they face: out. */
  readonly facings: Float64Array;
  /** 1 or -1: whether a net's columns run to the left of where they face, or to the right. */
  readonly side: number;
  /** Which way they face as made. */
  readonly made: Float32Array;
  readonly before: Float64Array;
  private readonly evened: Float64Array;
  /** Where it would be if it did not swing. */
  private readonly cut: Float64Array;
  private readonly cutBefore: Float64Array;
  /** How far on in this picture the step is that it takes. */
  private share = 1;
  /** Where its first row was and is to be, for this picture. */
  private readonly heldFrom: Float64Array;
  private readonly heldTo: Float64Array;
  /** How easily each point is moved: not at all where it is held. */
  private readonly light: Float64Array;
  /** Threads: the two points of each, how long it is, and how it gives, as one over its spring's square. */
  private readonly ends: Uint32Array;
  private readonly lengths: Float64Array;
  private readonly gives: Float64Array;
  /** Where it may bend: three points in a line each, how much the outer ones count, and how it gives, as above. */
  private readonly bows: Uint32Array;
  private readonly sways: Float64Array;
  private readonly yields: Float64Array;
  /** How far the outer ones are out from the middle one of themselves, by the way it faces: the folds it is cut to hang in. */
  private readonly curls: Float64Array;
  /** What the cloth above its first row goes on from, as far over that as its second is below, as made, then and now. */
  private readonly over: Float32Array;
  private readonly overFrom: Float64Array;
  private readonly overTo: Float64Array;
  private readonly overNow: Float64Array;
  /** Which way each point was cut to be from the middle of the body, level; and which way that is now. */
  private readonly home: Float32Array;
  private readonly homeNow: Float64Array;
  /** Which way what a point was just kept out of faces, how far it was moved for that, and how far off the nearest of it was, squared. */
  private readonly met = new Float64Array(5);
  /** How far each point can be from the one that holds it. */
  private readonly reach: Float64Array;
  /** The place of each side of the body each point is nearest to, and of each sheet inside this. */
  private readonly near: Int32Array;
  private readonly nearIn: Int32Array[];
  private readonly beside: Int32Array;
  /** For how many steps yet each point is out of reach of each side of the body. */
  private readonly clear: Uint8Array;
  /** How far from a point those beside the place it is nearest to are, squared. */
  private readonly apart = new Float64Array(BESIDE);
  /** For how many steps each point has been torn, and those let through the body. */
  private readonly torn: Uint8Array;
  private readonly loose: Uint8Array;
  private readonly long: Uint8Array;
  /** How many of the threads are those down and across, which come first. */
  private readonly straight: Uint32Array;
  private scale = 1;
  /** Which of those beside each point it asks next what they are nearest to. */
  private turn = 0;

  constructor(sheet: FabricSheet, private readonly sides: number, private readonly inner: readonly Net[]) {
    this.sheet = sheet;
    const { columns, rows, round, places, feel } = sheet;
    this.count = columns * rows;
    const { count } = this;
    this.places = new Float64Array(count * 3);
    this.before = new Float64Array(count * 3);
    this.speeds = new Float64Array(count * 3);
    this.evened = new Float64Array(count * 3);
    this.facings = new Float64Array(count * 3);
    this.cut = new Float64Array(count * 3);
    this.cutBefore = new Float64Array(count * 3);
    this.heldFrom = new Float64Array(columns * 3);
    this.heldTo = new Float64Array(columns * 3);
    this.near = new Int32Array(count * sides);
    this.clear = new Uint8Array(count * sides);
    this.home = new Float32Array(count * 2);
    this.homeNow = new Float64Array(count * 3);
    this.nearIn = inner.map(() => new Int32Array(count));
    this.light = Float64Array.from({ length: count }, (_, point) => (point < columns ? 0 : point >= count - columns ? HEM : 1));

    // Out is away from the middle of its row.
    const faces = new Float64Array(count * 3);
    facings(sheet, places, 1, faces);
    let outwards = 0;
    for (let row = 0; row < rows; row += 1) {
      let [x, z] = [0, 0];
      for (let column = 0; column < columns; column += 1) {
        x += places[(row * columns + column) * 3] / columns;
        z += places[(row * columns + column) * 3 + 2] / columns;
      }
      for (let column = 0; column < columns; column += 1) {
        const at = (row * columns + column) * 3;
        outwards += (places[at] - x) * faces[at] + (places[at + 2] - z) * faces[at + 2];
      }
    }
    this.side = outwards < 0 ? -1 : 1;
    // By the row it is held by: farther down, folds go in and out.
    const [low, high] = [[0, 2].map((axis) => Math.min(...Array.from({ length: columns }, (_, column) => places[column * 3 + axis]))), [0, 2].map((axis) => Math.max(...Array.from({ length: columns }, (_, column) => places[column * 3 + axis])))];
    for (let point = 0; point < count; point += 1) {
      const held = (point % columns) * 3;
      const [x, z] = [places[held] - (low[0] + high[0]) / 2, places[held + 2] - (low[1] + high[1]) / 2];
      const far = Math.hypot(x, z) || 1;
      this.home.set([x / far, z / far], point * 2);
    }
    this.made = Float32Array.from(faces, (value) => value * this.side);

    const threads: [one: number, other: number, gives: number][] = [];
    const shears = 1 / feel.shears;
    const bows: [one: number, middle: number, other: number][] = [];
    const beside = (column: number, by: number): number => (round ? (column + by + columns) % columns : column + by);
    const inNet = (column: number): boolean => column >= 0 && column < columns;
    this.beside = new Int32Array(count * BESIDE).fill(-1);
    // From the top down, so that what each row pulls has already found its place.
    for (let row = 0; row < rows; row += 1) {
      const at = row * columns;
      for (let column = 0; column < columns; column += 1) if (row) threads.push([at - columns + column, at + column, 0]);
      for (const parity of [0, 1]) for (let column = parity; column < columns; column += 2) {
        const next = beside(column, 1);
        if (row && inNet(next)) threads.push([at + column, at + next, 1e-7]);
      }
      for (let column = 0; column < columns; column += 1) {
        for (const by of [-1, 1]) {
          const next = beside(column, by);
          if (row && inNet(next)) threads.push([at - columns + next, at + column, shears]);
        }
        if (row > 1) bows.push([at - columns * 2 + column, at - columns + column, at + column]);
        if (row && inNet(beside(column, 2))) bows.push([at + column, at + beside(column, 1), at + beside(column, 2)]);
        let slot = (at + column) * BESIDE;
        for (const [across, down] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const [other, line] = [beside(column, across), row + down];
          if (inNet(other) && line >= 0 && line < rows) this.beside[slot] = line * columns + other;
          slot += 1;
        }
      }
    }
    const apart = (one: number, other: number): number => Math.hypot(places[one * 3] - places[other * 3], places[one * 3 + 1] - places[other * 3 + 1], places[one * 3 + 2] - places[other * 3 + 2]);
    this.torn = new Uint8Array(count);
    this.loose = new Uint8Array(count);
    this.long = new Uint8Array(count);
    this.straight = Uint32Array.from(threads.flatMap(([, , gives], thread) => (gives < 1e-6 ? [thread] : [])));
    this.ends = Uint32Array.from(threads.flatMap(([one, other]) => [one * 3, other * 3]));
    this.lengths = Float64Array.from(threads, ([one, other]) => apart(one, other));
    this.gives = Float64Array.from(threads, ([, , gives]) => gives);
    this.bows = Uint32Array.from(bows.flat(), (point) => point * 3);
    this.sways = new Float64Array(bows.length * 2);
    this.yields = new Float64Array(bows.length + columns);
    this.curls = new Float64Array(bows.length);
    // A strip that bends as far as its own weight has it.
    const yieldsAt = (spaced: number): number => spaced ** 4 / (GRAVITY * feel.stiff ** 3);
    bows.forEach(([one, middle, other], bow) => {
      const [before, after] = [apart(one, middle), apart(middle, other)];
      const [first, last] = [(2 * after) / (before + after), (2 * before) / (before + after)];
      this.sways.set([first, last], bow * 2);
      this.curls[bow] = CURLS * [0, 1, 2].reduce((sum, axis) => sum + (places[one * 3 + axis] * first + places[other * 3 + axis] * last - places[middle * 3 + axis] * 2) * this.made[middle * 3 + axis], 0);
      this.yields[bow] = yieldsAt((before + after) / 2);
    });
    for (let column = 0; column < columns; column += 1) this.yields[bows.length + column] = yieldsAt(apart(column, column + columns));
    this.over = Float32Array.from({ length: columns * 3 }, (_, at) => 2 * places[at] - places[at + columns * 3]);
    [this.overFrom, this.overTo, this.overNow] = [0, 1, 2].map(() => new Float64Array(columns * 3));
    this.reach = new Float64Array(count);
    for (let point = columns; point < count; point += 1) this.reach[point] = this.reach[point - columns] + apart(point, point - columns) * LONGEST;
  }

  /** Puts it where its bones have it, as if it did not swing. */
  put(moves: Float32Array, scale: number): void {
    const { sheet, places, before, speeds, heldFrom, heldTo } = this;
    if (scale !== this.scale) {
      const by = scale / this.scale;
      for (let at = 0; at < this.lengths.length; at += 1) this.lengths[at] *= by;
      for (let at = 0; at < this.reach.length; at += 1) this.reach[at] *= by;
      for (let at = 0; at < this.yields.length; at += 1) this.yields[at] *= by ** 4;
      for (let at = 0; at < this.curls.length; at += 1) this.curls[at] *= by;
      this.scale = scale;
    }
    carried(moves, sheet.places, sheet.bones, sheet.shares, places);
    this.loose.fill(0);
    this.torn.fill(0);
    before.set(places);
    this.cut.set(places);
    this.cutBefore.set(places);
    speeds.fill(0);
    heldFrom.set(places.subarray(0, heldFrom.length));
    heldTo.set(heldFrom);
    carried(moves, this.over, sheet.bones, sheet.shares, this.overTo, false, sheet.columns);
    facings(sheet, places, this.side, this.facings);
  }

  /** Hangs as another does, but for the row it is held by. */
  takeOver({ sheet: { columns, rows }, places, speeds, facings: faces }: Net): void {
    if (columns !== this.sheet.columns || rows !== this.sheet.rows) return;
    this.places.set(places.subarray(columns * 3), columns * 3);
    this.speeds.set(speeds.subarray(columns * 3), columns * 3);
    this.facings.set(faces);
  }

  /** Takes it along with a move of everything, without its noticing. */
  carry(move: Float64Array): void {
    const turn = (values: Float64Array, isWay: boolean): void => {
      for (let at = 0; at < values.length; at += 3) {
        const [x, y, z] = [values[at], values[at + 1], values[at + 2]];
        for (let row = 0; row < 3; row += 1) values[at + row] = move[row * 4] * x + move[row * 4 + 1] * y + move[row * 4 + 2] * z + (isWay ? 0 : move[row * 4 + 3]);
      }
    };
    turn(this.places, false);
    turn(this.heldTo, false);
    turn(this.cut, false);
    turn(this.overTo, false);
    turn(this.speeds, true);
  }

  /** Where its first row is to go for this picture. */
  hold(moves: Float32Array): void {
    const { sheet: { places, bones, shares, columns }, heldFrom, heldTo } = this;
    heldFrom.set(heldTo);
    this.cutBefore.set(this.cut);
    carried(moves, places, bones, shares, this.cut);
    heldTo.set(this.cut.subarray(0, heldTo.length));
    // By the first bone, the hips.
    const { home, homeNow } = this;
    const size = scaleOf(moves);
    for (let point = 0; point < this.count; point += 1) {
      for (let row = 0; row < 3; row += 1) homeNow[point * 3 + row] = (moves[row * 4] * home[point * 2] + moves[row * 4 + 2] * home[point * 2 + 1]) / size;
    }
    this.overFrom.set(this.overTo);
    carried(moves, this.over, bones, shares, this.overTo, false, columns);
  }

  /** Finds the places of the body, and of the sheets inside it, each point is nearest to, among all of them. */
  look(body: Float64Array, side: Uint8Array): void {
    this.clear.fill(0);
    const { places, near, nearIn, sides, inner, count } = this;
    /** The nearest to a point among all, or those of a side. */
    const nearest = (point: number, among: Float64Array, of: Uint8Array | null, one: number): number => {
      const x = places[point * 3];
      const y = places[point * 3 + 1];
      const z = places[point * 3 + 2];
      let best = -1;
      let least = Infinity;
      for (let other = 0, at = 0; at < among.length; other += 1, at += 3) {
        if (of && of[other] !== one) continue;
        const dx = among[at] - x;
        const dy = among[at + 1] - y;
        const dz = among[at + 2] - z;
        const apart = dx * dx + dy * dy + dz * dz;
        if (!(apart < least)) continue;
        best = other;
        least = apart;
      }
      return best;
    };
    for (let point = 0; point < count; point += 1) {
      for (let one = 0; one < sides; one += 1) near[point * sides + one] = nearest(point, body, side, one);
      for (let index = 0; index < inner.length; index += 1) nearIn[index][point] = nearest(point, inner[index].places, null, 0);
    }
  }

  /** How fast it goes on: with its weight and the air, over a step of `time`; `share` is how far on in this picture it is then. */
  fall(time: number, share: number, air: Air, bodySpeed: Air): void {
    const { sheet: { columns, feel }, count, places, before, speeds, facings: faces, heldFrom, heldTo, evened, beside, cut } = this;
    before.set(places);
    this.share = share;
    for (let at = 0; at < columns * 3; at += 1) {
      places[at] = heldFrom[at] + (heldTo[at] - heldFrom[at]) * share;
      this.overNow[at] = this.overFrom[at] + (this.overTo[at] - this.overFrom[at]) * share;
    }
    // Cloth rubs on itself as it bends: neighbours come to go alike.
    const even = 1 - Math.exp(-EVENED * time);
    for (let point = columns; point < count; point += 1) {
      let x = 0;
      let y = 0;
      let z = 0;
      let sum = 0;
      for (let slot = point * BESIDE; slot < point * BESIDE + 4; slot += 1) {
        const other = beside[slot] * 3;
        if (other < 0) continue;
        x += speeds[other];
        y += speeds[other + 1];
        z += speeds[other + 2];
        sum += 1;
      }
      const at = point * 3;
      evened[at] = speeds[at] + (x / sum - speeds[at]) * even;
      evened[at + 1] = speeds[at + 1] + (y / sum - speeds[at + 1]) * even;
      evened[at + 2] = speeds[at + 2] + (z / sum - speeds[at + 2]) * even;
    }
    const slows = 1 - Math.exp(-DAMPING * time);
    const drag = (DRAG / feel.weight) * time;
    const shapes = feel.shaped * time;
    const [wx, wy, wz] = [air[0] - bodySpeed[0], air[1] - bodySpeed[1], air[2] - bodySpeed[2]];
    for (let at = columns * 3; at < count * 3; at += 3) {
      let vx = evened[at] - (evened[at] - bodySpeed[0]) * slows;
      let vy = evened[at + 1] - (evened[at + 1] - bodySpeed[1]) * slows - GRAVITY * time;
      let vz = evened[at + 2] - (evened[at + 2] - bodySpeed[2]) * slows;
      const nx = faces[at];
      const ny = faces[at + 1];
      const nz = faces[at + 2];
      // Air that would come at it from inside is held up by the body and the cloth before it.
      const reaches = wx * nx + wy * ny + wz * nz > 0 ? SHELTERED : HELD_UP;
      const rx = bodySpeed[0] + wx * reaches - vx;
      const ry = bodySpeed[1] + wy * reaches - vy;
      const rz = bodySpeed[2] + wz * reaches - vz;
      const flat = rx * nx + ry * ny + rz * nz;
      const push = flat * (1 - 1 / (1 + drag * Math.abs(flat)));
      const along = 1 - 1 / (1 + drag * ALONG * Math.sqrt(rx * rx + ry * ry + rz * rz));
      vx += nx * push + rx * along + (cut[at] - places[at]) * shapes;
      vy += ny * push + ry * along + (cut[at + 1] - places[at + 1]) * shapes;
      vz += nz * push + rz * along + (cut[at + 2] - places[at + 2]) * shapes;
      places[at] += vx * time;
      places[at + 1] += vy * time;
      places[at + 2] += vz * time;
    }
  }

  /** Has it spring back from being bent, to the folds it is cut to hang in. */
  private unbend(time: number): void {
    const { bows, sways, yields, curls, light, places, facings: faces, overNow, sheet: { columns } } = this;
    const step = 1 / (time * time);
    const count = sways.length / 2;
    for (let bow = 0; bow < count; bow += 1) {
      const a = bows[bow * 3];
      const b = bows[bow * 3 + 1];
      const c = bows[bow * 3 + 2];
      const before = sways[bow * 2];
      const after = sways[bow * 2 + 1];
      const one = light[a / 3] * before;
      const middle = light[b / 3] * 2;
      const other = light[c / 3] * after;
      const by = 1 / (one * before + middle * 2 + other * after + yields[bow] * step);
      for (let axis = 0; axis < 3; axis += 1) {
        const off = (places[a + axis] * before + places[c + axis] * after - places[b + axis] * 2 - curls[bow] * faces[b + axis]) * by;
        places[a + axis] -= off * one;
        places[b + axis] += off * middle;
        places[c + axis] -= off * other;
      }
    }
    // It leaves what holds it the way it was cut.
    for (let at = 0; at < columns * 3; at += 1) {
      const below = at + columns * 3;
      places[below] -= (overNow[at] + places[below] - places[at] * 2) / (1 + yields[count + Math.floor(at / 3)] * step);
    }
  }

  /** Keeps what lies on the body near where it was cut to be. */
  private keepFitted(): void {
    const { places, cut, cutBefore, scale, share, sheet: { columns, fits } } = this;
    for (let point = columns; point < fits.length; point += 1) {
      const at = point * 3;
      const most = fits[point] * scale;
      const cx = cutBefore[at] + (cut[at] - cutBefore[at]) * share;
      const cy = cutBefore[at + 1] + (cut[at + 1] - cutBefore[at + 1]) * share;
      const cz = cutBefore[at + 2] + (cut[at + 2] - cutBefore[at + 2]) * share;
      const x = places[at] - cx;
      const y = places[at + 1] - cy;
      const z = places[at + 2] - cz;
      const length = Math.sqrt(x * x + y * y + z * z);
      if (length <= most) continue;
      const by = most / length;
      places[at] = cx + x * by;
      places[at + 1] = cy + y * by;
      places[at + 2] = cz + z * by;
    }
  }

  /** Brings its threads back to their lengths. */
  pull(time: number): void {
    this.unbend(time);
    const { ends, lengths, gives, light, places, reach, sheet: { columns }, count } = this;
    const step = 1 / (time * time);
    for (let thread = 0; thread < lengths.length; thread += 1) {
      const a = ends[thread * 2];
      const b = ends[thread * 2 + 1];
      const one = light[a / 3];
      const other = light[b / 3];
      const x = places[b] - places[a];
      const y = places[b + 1] - places[a + 1];
      const z = places[b + 2] - places[a + 2];
      const length = Math.sqrt(x * x + y * y + z * z);
      if (length < 1e-9) continue;
      const by = (length - lengths[thread]) / (length * (one + other + gives[thread] * step));
      places[a] += x * by * one;
      places[a + 1] += y * by * one;
      places[a + 2] += z * by * one;
      places[b] -= x * by * other;
      places[b + 1] -= y * by * other;
      places[b + 2] -= z * by * other;
    }
    for (let point = columns; point < count; point += 1) {
      const at = point * 3;
      const top = (point % columns) * 3;
      const x = places[at] - places[top];
      const y = places[at + 1] - places[top + 1];
      const z = places[at + 2] - places[top + 2];
      const length = Math.sqrt(x * x + y * y + z * z);
      if (length <= reach[point]) continue;
      const by = reach[point] / length;
      places[at] = places[top] + x * by;
      places[at + 1] = places[top + 1] + y * by;
      places[at + 2] = places[top + 2] + z * by;
    }
  }

  /** Lets go what the body is caught between, and has it meet the body again once it is whole. */
  private letThrough(time: number): void {
    const { straight, ends, lengths, places, loose, torn, light } = this;
    // 1 for torn now, 2 for not yet whole.
    const longest = this.long;
    longest.fill(0);
    for (let one = 0; one < straight.length; one += 1) {
      const thread = straight[one];
      const a = ends[thread * 2];
      const b = ends[thread * 2 + 1];
      const x = places[b] - places[a];
      const y = places[b + 1] - places[a + 1];
      const z = places[b + 2] - places[a + 2];
      const long = (x * x + y * y + z * z) / (lengths[thread] * lengths[thread]);
      if (long < WHOLE * WHOLE) continue;
      const is = long > TORN * TORN ? 3 : 2;
      longest[a / 3] |= is;
      longest[b / 3] |= is;
    }
    const most = Math.ceil(TORN_FOR / time);
    for (let point = 0; point < loose.length; point += 1) {
      torn[point] = longest[point] & 1 && light[point] ? Math.min(255, torn[point] + 1) : 0;
      if (torn[point] > most) loose[point] = 1;
      else if (!longest[point]) loose[point] = 0;
    }
  }

  /** Keeps a point out of what is made of places that face out: `near` is the one it was nearest to, `nearBeside` one that a point beside it is, or -1, and what is returned the one it is. */
  private keepOut(point: number, near: number, nearBeside: number, among: Float64Array, faces: Float64Array, beside: Int32Array, gone: Float64Array | null, made: Float32Array | null, share: number, under: Float32Array | null, gap: number, most: number): number {
    const { places, before, scale, sheet: { feel } } = this;
    const at = point * 3;
    const { met, apart: aparts } = this;
    met[3] = 0;
    const x = places[at];
    const y = places[at + 1];
    const z = places[at + 2];
    let best = near;
    let least = (among[best * 3] - x) ** 2 + (among[best * 3 + 1] - y) ** 2 + (among[best * 3 + 2] - z) ** 2;
    // Going from one to the next can end short of the nearest: what those round it have found helps it on.
    if (nearBeside >= 0) {
      const apart = (among[nearBeside * 3] - x) ** 2 + (among[nearBeside * 3 + 1] - y) ** 2 + (among[nearBeside * 3 + 2] - z) ** 2;
      if (apart < least) {
        best = nearBeside;
        least = apart;
      }
    }
    for (let from = -1; from !== best;) {
      from = best;
      for (let slot = from * BESIDE; slot < from * BESIDE + BESIDE; slot += 1) {
        const other = beside[slot];
        if (other < 0) continue;
        const dx = among[other * 3] - x;
        const dy = among[other * 3 + 1] - y;
        const dz = among[other * 3 + 2] - z;
        const apart = dx * dx + dy * dy + dz * dz;
        aparts[slot - from * BESIDE] = apart;
        // Written so that it ends whatever the numbers are.
        if (!(apart < least)) continue;
        best = other;
        least = apart;
      }
    }
    met[4] = least;
    if (least > (MET_FROM * scale) ** 2) return best;
    const spoken = SPEAKS_FOR * scale;
    // Well out before all of them.
    if (least > spoken * spoken) {
      const out = (x - among[best * 3]) * faces[best * 3] + (y - among[best * 3 + 1]) * faces[best * 3 + 1] + (z - among[best * 3 + 2]) * faces[best * 3 + 2];
      if (out > 0 && out * out > least * 0.5) return best;
    }
    if (made && made[best * 3] * this.home[point * 2] + made[best * 3 + 2] * this.home[point * 2 + 1] < WRONG_SIDE) return best;
    // The skin there is what the places round it say together.
    const speaks = Math.max(spoken * spoken, least * 1.6);
    let sum = 0;
    let off = 0;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let mx = 0;
    let my = 0;
    let mz = 0;
    for (let slot = best * BESIDE - 1; slot < best * BESIDE + BESIDE; slot += 1) {
      const other = slot < best * BESIDE ? best : beside[slot];
      if (other < 0) continue;
      // The last it looked round was this one.
      const nearly = 1 - (other === best ? least : aparts[slot - best * BESIDE]) / speaks;
      if (nearly <= 0) continue;
      const weight = nearly * nearly;
      const to = other * 3;
      const dx = x - among[to];
      const dy = y - among[to + 1];
      const dz = z - among[to + 2];
      const fx = faces[to];
      const fy = faces[to + 1];
      const fz = faces[to + 2];
      sum += weight;
      off += weight * (dx * fx + dy * fy + dz * fz - (under ? under[other] * scale : 0));
      nx += weight * fx;
      ny += weight * fy;
      nz += weight * fz;
      if (gone) {
        mx += weight * gone[to];
        my += weight * gone[to + 1];
        mz += weight * gone[to + 2];
      }
    }
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(length > 0)) return best;
    nx /= length;
    ny /= length;
    nz /= length;
    const short = Math.min(most, gap * scale - off / sum);
    if (!(short > 0)) return best;
    met[0] = nx;
    met[1] = ny;
    met[2] = nz;
    met[3] = short;
    // It goes with what it lies on as far as it is pressed to it.
    let tx = x - before[at] - (mx / sum) * share;
    let ty = y - before[at + 1] - (my / sum) * share;
    let tz = z - before[at + 2] - (mz / sum) * share;
    const into = tx * nx + ty * ny + tz * nz;
    tx -= nx * into;
    ty -= ny * into;
    tz -= nz * into;
    const slid = Math.sqrt(tx * tx + ty * ty + tz * tz);
    const held = slid > 1e-9 ? Math.min(1, (feel.grips * short) / slid) : 0;
    places[at] = x + nx * short - tx * held;
    places[at + 1] = y + ny * short - ty * held;
    places[at + 2] = z + nz * short - tz * held;
    return best;
  }

  /** Keeps a step from taking it through what it should come up against; the body goes `goes` in one. */
  private keepClose(goes: Air): void {
    const { places, before, scale } = this;
    const most = LONGEST_WAY * scale;
    for (let at = this.sheet.columns * 3; at < places.length; at += 3) {
      const x = places[at] - before[at] - goes[0];
      const y = places[at + 1] - before[at + 1] - goes[1];
      const z = places[at + 2] - before[at + 2] - goes[2];
      const length = Math.sqrt(x * x + y * y + z * z);
      if (length <= most) continue;
      const by = 1 - most / length;
      places[at] -= x * by;
      places[at + 1] -= y * by;
      places[at + 2] -= z * by;
    }
  }

  /** Keeps it off the body, the sheets inside it and the floor; `share` is a step's part of the picture, in which the body goes `goes`. */
  meet(body: BodyNow, share: number, floor: number, goes: Air, time: number): void {
    this.keepClose(goes);
    this.keepFitted();
    this.letThrough(time);
    const { sheet: { columns, under, feel, fits }, count, places, near, clear, nearIn, sides, inner, loose, met, homeNow } = this;
    const gap = GAP + feel.thick / 2;
    const reached = MET_FROM * this.scale;
    this.turn = (this.turn + 1) % BESIDE;
    for (let point = columns; point < count; point += 1) {
      // What lies under another garment keeps to its place there.
      if (point < fits.length && fits[point] < COVERED) continue;
      const next = this.beside[point * BESIDE + this.turn];
      let px = 0;
      let py = 0;
      let pz = 0;
      let pressed = 0;
      for (let one = 0; one < sides && !loose[point]; one += 1) {
        const at = point * sides + one;
        if (near[at] < 0) continue;
        if (clear[at]) {
          clear[at] -= 1;
          continue;
        }
        near[at] = this.keepOut(point, near[at], next < 0 ? -1 : near[next * sides + one], body.places, body.facings, body.beside, body.gone, body.made, share, under, gap, 0.05);
        if (met[4] > reached * reached) clear[at] = Math.min(255, (Math.sqrt(met[4]) - reached) / (NEARS * this.scale));
        if (!met[3]) continue;
        if (pressed && px * met[0] + py * met[1] + pz * met[2] < PRESSED) {
          const out = Math.min(PRESSED_OUT * this.scale, pressed + met[3]);
          for (let axis = 0; axis < 3; axis += 1) places[point * 3 + axis] += homeNow[point * 3 + axis] * out;
        }
        px = met[0];
        py = met[1];
        pz = met[2];
        pressed = met[3];
      }
      for (let index = 0; index < inner.length; index += 1) {
        const net = inner[index];
        nearIn[index][point] = this.keepOut(point, nearIn[index][point], next < 0 ? -1 : nearIn[index][next], net.places, net.facings, net.beside, null, null, 0, null, BETWEEN + feel.thick / 2, 0.006);
      }
      if (places[point * 3 + 1] < floor + feel.thick) places[point * 3 + 1] = floor + feel.thick;
    }
  }

  /** Takes its speeds from where a step has brought it. */
  settle(time: number): void {
    const { places, before, speeds } = this;
    const most = FASTEST * time;
    for (let at = 0; at < places.length; at += 3) {
      const x = places[at] - before[at];
      const y = places[at + 1] - before[at + 1];
      const z = places[at + 2] - before[at + 2];
      const length = Math.sqrt(x * x + y * y + z * z);
      const by = (length > most ? most / length : 1) / time;
      speeds[at] = x * by;
      speeds[at + 1] = y * by;
      speeds[at + 2] = z * by;
    }
    facings(this.sheet, places, this.side, this.facings);
  }

  /** Whether all of it is somewhere. */
  get isSound(): boolean {
    let sum = 0;
    for (let at = 0; at < this.places.length; at += 1) sum += this.places[at];
    return Number.isFinite(sum);
  }

  /** The most any of it moves, in metres a second. */
  get speed(): number {
    let most = 0;
    for (let at = this.sheet.columns * 3; at < this.speeds.length; at += 3) most = Math.max(most, this.speeds[at] ** 2 + this.speeds[at + 1] ** 2 + this.speeds[at + 2] ** 2);
    return Math.sqrt(most);
  }
}

/** The body as it is at a step: its places, which way they face, how far they go in this picture, those beside each, and which way they face as made. */
interface BodyNow { made: Float32Array; places: Float64Array; facings: Float64Array; gone: Float64Array; beside: Int32Array }

/** How large a bone's move makes things. */
const scaleOf = (moves: Float32Array): number => Math.hypot(moves[0], moves[4], moves[8]) || 1;

export type { Net };

/** The cloth of a model, simulated in the world. */
export class FabricSimulation {
  readonly fabrics: Fabrics;
  readonly nets: readonly Net[];
  private readonly now: BodyNow;
  private readonly from: Float64Array;
  private readonly to: Float64Array;
  private readonly facesFrom: Float64Array;
  private readonly facesTo: Float64Array;
  /** The first bone's move for the picture before, by which it is known where all of it is. */
  private readonly last = new Float32Array(12);
  private readonly bodySpeed: [number, number, number] = [0, 0, 0];
  private isPut = false;

  constructor(fabrics: Fabrics) {
    this.fabrics = fabrics;
    const { body, sheets } = fabrics;
    const { length } = body.places;
    [this.from, this.to, this.facesFrom, this.facesTo] = [0, 1, 2, 3].map(() => new Float64Array(length)) as [Float64Array, Float64Array, Float64Array, Float64Array];
    this.now = { places: new Float64Array(length), facings: new Float64Array(length), gone: new Float64Array(length), beside: besideOf(body), made: body.normals };
    const sides = body.side.reduce((most, side) => Math.max(most, side + 1), 0);
    const nets: Net[] = [];
    for (const sheet of sheets) nets.push(new Net(sheet, sides, [...nets]));
    this.nets = nets;
  }

  /** Puts it all where the bones have it, as made. `moves` are twelve numbers for each of its bones: the top three rows of what takes a place as made to where it is in the world. */
  put(moves: Float32Array): void {
    const { body } = this.fabrics;
    carried(moves, body.places, body.bones, body.shares, this.to);
    carried(moves, body.normals, body.bones, body.shares, this.facesTo, true);
    const scale = scaleOf(moves);
    for (const net of this.nets) net.put(moves, scale);
    for (const net of this.nets) net.look(this.to, body.side);
    this.bodySpeed.fill(0);
    this.last.set(moves.subarray(0, 12));
    this.isPut = true;
  }

  /** Has its sheets hang as those of another do that are cut into as many points: `which` of its own each is in place of, -1 for none. */
  takeOver(other: FabricSimulation, which: readonly number[]): void {
    this.nets.forEach((net, index) => {
      const from = other.nets[which[index]];
      if (from) net.takeOver(from);
    });
    for (const net of this.nets) net.look(this.to, this.fabrics.body.side);
  }

  /** Goes on by some seconds, to where the bones have the body now. */
  go(seconds: number, moves: Float32Array, air: Air, floor: number): void {
    if (!this.isPut) this.put(moves);
    if (!(seconds > 0)) return;
    const { nets, now, from, to, facesFrom, facesTo, bodySpeed, last } = this;
    const { body } = this.fabrics;
    const time = Math.min(seconds, LONGEST_FRAME);
    const scale = scaleOf(moves);
    if (Math.abs(scale / scaleOf(last) - 1) > 1e-3) {
      this.put(moves);
      return;
    }
    // How far the middle of the body goes: a place of it as made, taken by its first bone then and now.
    const middle = [0, 1, 2].map((axis) => body.places[axis]);
    const goes = [0, 1, 2].map((row) => [moves, last].map((by) => by[row * 4] * middle[0] + by[row * 4 + 1] * middle[1] + by[row * 4 + 2] * middle[2] + by[row * 4 + 3])).map(([is, was]) => is - was);
    if (Math.hypot(...goes) > Math.max(PUT_ELSEWHERE * scale, FASTEST * time * 0.6) || seconds > LONGEST_FRAME * 3) {
      this.jump(moves, scale);
      goes.fill(0);
    }
    const follows = 1 - Math.exp(-time * 12);
    for (let axis = 0; axis < 3; axis += 1) bodySpeed[axis] += (goes[axis] / time - bodySpeed[axis]) * follows;
    last.set(moves.subarray(0, 12));

    from.set(to);
    facesFrom.set(facesTo);
    carried(moves, body.places, body.bones, body.shares, to);
    carried(moves, body.normals, body.bones, body.shares, facesTo, true);
    for (let at = 0; at < to.length; at += 1) now.gone[at] = to[at] - from[at];
    for (const net of nets) net.hold(moves);
    const steps = Math.max(1, Math.ceil(time / LONGEST_STEP));
    const step = time / steps;
    for (let at = 1; at <= steps; at += 1) {
      const share = at / steps;
      for (let place = 0; place < to.length; place += 1) {
        now.places[place] = from[place] + (to[place] - from[place]) * share;
        now.facings[place] = facesFrom[place] + (facesTo[place] - facesFrom[place]) * share;
      }
      for (const net of nets) {
        net.fall(step, share, air, bodySpeed);
        net.pull(step);
        net.meet(now, 1 / steps, floor, [bodySpeed[0] * step, bodySpeed[1] * step, bodySpeed[2] * step], step);
        net.settle(step);
      }
    }
    // What was given numbers that are none would hang by them ever after.
    if (!nets.every((net) => net.isSound)) this.put(moves);
  }

  /** Takes all of it along to where the body was put. */
  private jump(moves: Float32Array, scale: number): void {
    const { last, to, facesTo } = this;
    // What takes the first bone's move before to that now: now times before turned back.
    const move = new Float64Array(12);
    const size = scale * scale;
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        for (let one = 0; one < 3; one += 1) move[row * 4 + column] += (moves[row * 4 + one] * last[column * 4 + one]) / size;
      }
      move[row * 4 + 3] = moves[row * 4 + 3] - [0, 1, 2].reduce((sum, one) => sum + move[row * 4 + one] * last[one * 4 + 3], 0);
    }
    for (const net of this.nets) net.carry(move);
    const { body } = this.fabrics;
    carried(moves, body.places, body.bones, body.shares, to);
    carried(moves, body.normals, body.bones, body.shares, facesTo, true);
  }

  /** The most any of it moves, in metres a second. */
  get speed(): number {
    return Math.max(0, ...this.nets.map((net) => net.speed));
  }
}

/** Mesh vertices that lie on a net: which net, and for each the vertex, how many columns along and rows down it is, and whether it is of two layers there, as where a coat is buttoned: 1 or 0. */
export interface LaidOn { net: number; vertices: Uint32Array; at: Float32Array; layered: Uint8Array }

/** What a vertex's own place is beside the net's: how far across, down and out, and which way it faces by the same. */
const OWN = 6;

/** Draws a mesh over a net as smoothly as cloth runs, with everything finer on it (pleats, a turned-up hem) kept as it was made. */
export class FabricSurface {
  readonly laid: LaidOn;
  private readonly net: Net;
  /** The net with a row and columns more round it, so that every vertex has what is about it: places, across, and out. */
  private readonly wide: number;
  private readonly places: Float64Array;
  private readonly across: Float64Array;
  private readonly out: Float64Array;
  private readonly faces: Float64Array;
  private readonly runs: Float64Array;
  /** By vertex: the first of the sixteen points about it, four shares across and four down, and two for between the middle ones. */
  private readonly first: Uint32Array;
  private readonly shares: Float32Array;
  private readonly own: Float32Array;
  /** How many columns along and rows down each vertex is, by where it is made. */
  private readonly at: Float32Array;

  /** `places` and `normals` are the mesh's own as made, where the net is as made. What is laid just as `like`, on another simulation of the same fabrics, takes from it how. */
  constructor(simulation: FabricSimulation, laid: LaidOn, places: ArrayLike<number>, normals: ArrayLike<number>, like: FabricSurface | null = null) {
    const net = simulation.nets[laid.net];
    this.net = net;
    this.laid = laid;
    const { sheet } = net;
    const { columns, rows, round } = sheet;
    this.wide = columns + 3;
    const size = this.wide * (rows + 2) * 3;
    this.places = new Float64Array(size);
    this.across = new Float64Array(size);
    this.out = new Float64Array(size);
    this.faces = new Float64Array(net.count * 3);
    this.runs = new Float64Array(net.count * 3);
    const count = laid.vertices.length;
    if (like) {
      ({ first: this.first, shares: this.shares, own: this.own, at: this.at } = like);
      return;
    }
    this.first = new Uint32Array(count);
    this.shares = new Float32Array(count * 10);
    this.own = new Float32Array(count * OWN);
    this.at = Float32Array.from(laid.at);
    this.widen(sheet.places, net.made);
    const [frame, place] = [new Float64Array(9), new Float64Array(3)];
    for (let one = 0; one < count; one += 1) {
      const at = laid.vertices[one] * 3;
      // What is turned up lies higher on the net than the edge it is turned at: each is found its nearest place.
      for (let pass = 0; ; pass += 1) {
        this.findShares(one);
        this.frameAt(one, frame, place);
        const off = [0, 1, 2].map((way) => [0, 1, 2].reduce((sum, axis) => sum + (places[at + axis] - place[axis]) * frame[way * 3 + axis], 0));
        this.own.set(off, one * OWN);
        if (pass === 3) break;
        const [column, row] = [this.first[one] % this.wide, Math.floor(this.first[one] / this.wide)];
        const spaced = (over: number, by: number): number => {
          const [a, b] = [(row * columns + column) * 3, ((row + over) * columns + ((column + by) % columns)) * 3];
          return Math.hypot(sheet.places[b] - sheet.places[a], sheet.places[b + 1] - sheet.places[a + 1], sheet.places[b + 2] - sheet.places[a + 2]) || 1;
        };
        this.at[one * 2] += off[0] / spaced(0, 1);
        this.at[one * 2 + 1] = Math.min(rows - 1, Math.max(0, this.at[one * 2 + 1] + (off[1] * net.side) / spaced(1, 0)));
        if (!round) this.at[one * 2] = Math.min(columns - 1, Math.max(0, this.at[one * 2]));
      }
      for (let way = 0; way < 3; way += 1) for (let axis = 0; axis < 3; axis += 1) this.own[one * OWN + 3 + way] += normals[at + axis] * frame[way * 3 + axis];
    }
    this.letFoldsGo();
  }

  /** Which points of the net a vertex is between, by where on it that is, and how much of each it takes: smooth curves by the four about it both ways, which even out what goes to and fro from one point to the next. */
  private findShares(one: number): void {
    const { at, wide, first, shares, net: { sheet: { columns, rows, round } } } = this;
    const along = round ? ((at[one * 2] % columns) + columns) % columns : at[one * 2];
    const column = Math.min(round ? columns - 1 : columns - 2, Math.max(0, Math.floor(along)));
    const row = Math.min(rows - 2, Math.max(0, Math.floor(at[one * 2 + 1])));
    const [beside, down] = [along - column, at[one * 2 + 1] - row];
    const curve = (share: number): number[] => [
      (1 - share) ** 3 / 6, ((3 * share - 6) * share * share + 4) / 6, (((3 - 3 * share) * share + 3) * share + 1) / 6, share ** 3 / 6,
    ];
    first[one] = row * wide + column;
    shares.set([...curve(beside), ...curve(down), beside, down], one * 10);
  }

  /**
   * Folds it was made with come and go as it hangs: what is left of them is what it keeps, and what holds on to the edge
   * above. What is turned up or in goes with what faces out where it lies, and where it lies on the body in two layers,
   * as where it is buttoned, each stays where it is. Folds that are kept stand out from the net: their depths would go
   * into what the net lies on.
   */
  private letFoldsGo(): void {
    const { laid: { at, layered }, own, net: { sheet: { feel: { keeps }, columns, rows, fitted } } } = this;
    const outer = new Map<number, number>();
    const made = own.slice();
    const count = layered.length;
    const isOut = (one: number): boolean => made[one * OWN + 5] >= 0;
    // On the body no two lie at the same place of the net, but where it was found only roughly.
    const whereOf = (one: number): number => (at[one * 2 + 1] <= fitted ? -1 - one : Math.round(at[one * 2 + 1] * 256) * (columns + 1) * 256 + Math.round(at[one * 2] * 256));
    // How far in the deepest folds go, by row.
    const deep = new Float32Array(rows + 1);
    for (let one = 0; one < count; one += 1) {
      if (!isOut(one) || layered[one]) continue;
      if (!outer.has(whereOf(one))) outer.set(whereOf(one), one);
      const row = Math.floor(this.at[one * 2 + 1]);
      for (const by of [row, row + 1]) if (by > fitted + 1) deep[by] = Math.max(deep[by], -made[one * OWN + 2]);
    }
    for (let one = 0; one < count; one += 1) {
      const first = outer.get(whereOf(one));
      if (layered[one] || first === undefined) continue;
      const lets = (1 - keeps) * Math.min(1, this.at[one * 2 + 1] / Math.max(1, fitted));
      const turned = isOut(one) ? 1 : -1;
      // Only how far out it is: what is past the net's edges stays so.
      const row = Math.floor(this.at[one * 2 + 1]);
      const stands = deep[row] + (deep[row + 1] - deep[row]) * (this.at[one * 2 + 1] - row);
      own[one * OWN + 2] += stands * keeps - made[first * OWN + 2] * lets;
      for (let way = 0; way < 3; way += 1) own[one * OWN + 3 + way] += ((way === 2 ? 1 : 0) - made[first * OWN + 3 + way]) * lets * turned;
    }
  }

  /** Copies the net out with what is past its edges. The row it is held by faces as the garment above it does. */
  private widen(places: ArrayLike<number>, held: ArrayLike<number>): void {
    const { net: { sheet, side }, faces, runs, wide } = this;
    const { columns, rows, round } = sheet;
    facings(sheet, places, side, faces, runs);
    for (let at = 0; at < columns * 3; at += 1) faces[at] = held[at];
    const copy = (from: ArrayLike<number>, into: Float64Array, goesOn: boolean): void => {
      for (let row = 0; row < rows; row += 1) {
        const start = ((row + 1) * wide + 1) * 3;
        for (let at = 0; at < columns * 3; at += 1) into[start + at] = from[row * columns * 3 + at];
        for (let axis = 0; axis < 3; axis += 1) {
          const [first, last] = [start + axis, start + (columns - 1) * 3 + axis];
          into[first - 3] = round ? into[last] : goesOn ? 2 * into[first] - into[first + 3] : into[first];
          into[last + 3] = round ? into[first] : goesOn ? 2 * into[last] - into[last - 3] : into[last];
          into[last + 6] = round ? into[first + 3] : into[last + 3];
        }
      }
      const line = wide * 3;
      for (let at = 0; at < line; at += 1) {
        into[at] = goesOn ? 2 * into[line + at] - into[line * 2 + at] : into[line + at];
        into[(rows + 1) * line + at] = goesOn ? 2 * into[rows * line + at] - into[(rows - 1) * line + at] : into[rows * line + at];
      }
    };
    copy(places, this.places, true);
    copy(faces, this.out, false);
    copy(runs, this.across, false);
  }

  /** The net under a vertex: where it is, and which way is across, down and out there. */
  private frameAt(one: number, frame: Float64Array, place: Float64Array): void {
    const { first, shares, wide, places, across, out } = this;
    const own = one * 10;
    let at = first[one] * 3;
    let x = 0;
    let y = 0;
    let z = 0;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let row = 0; row < 4; row += 1) {
      const down = shares[own + 4 + row];
      for (let from = at, column = 0; column < 4; from += 3, column += 1) {
        const share = down * shares[own + column];
        x += places[from] * share;
        y += places[from + 1] * share;
        z += places[from + 2] * share;
        nx += out[from] * share;
        ny += out[from + 1] * share;
        nz += out[from + 2] * share;
      }
      at += wide * 3;
    }
    place[0] = x;
    place[1] = y;
    place[2] = z;
    const beside = shares[own + 8];
    const below = shares[own + 9];
    const a = (first[one] + wide + 1) * 3;
    const b = (first[one] + wide * 2 + 1) * 3;
    const ga = (1 - beside) * (1 - below);
    const gb = beside * (1 - below);
    const gc = (1 - beside) * below;
    const gd = beside * below;
    let ux = across[a] * ga + across[a + 3] * gb + across[b] * gc + across[b + 3] * gd;
    let uy = across[a + 1] * ga + across[a + 4] * gb + across[b + 1] * gc + across[b + 4] * gd;
    let uz = across[a + 2] * ga + across[a + 5] * gb + across[b + 2] * gc + across[b + 5] * gd;
    let length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const lean = ux * nx + uy * ny + uz * nz;
    ux -= nx * lean;
    uy -= ny * lean;
    uz -= nz * lean;
    length = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
    ux /= length;
    uy /= length;
    uz /= length;
    frame[0] = ux;
    frame[1] = uy;
    frame[2] = uz;
    frame[3] = ny * uz - nz * uy;
    frame[4] = nz * ux - nx * uz;
    frame[5] = nx * uy - ny * ux;
    frame[6] = nx;
    frame[7] = ny;
    frame[8] = nz;
  }

  /**
   * Writes where the mesh's vertices are and face as the net hangs. `moves` are the bones' as the simulation was last
   * given them, and `into` the top three rows of what takes a place in the world to one of the mesh's own.
   */
  write(places: Float32Array, normals: Float32Array, moves: Float32Array, into: ArrayLike<number>): void {
    const { net, laid: { vertices }, own } = this;
    const { sheet, made } = net;
    const held = new Float64Array(sheet.columns * 3);
    carried(moves, made, sheet.bones, sheet.shares, held, true, sheet.columns);
    this.widen(net.places, held);
    const size = scaleOf(moves);
    const [frame, place] = [new Float64Array(9), new Float64Array(3)];
    for (let one = 0; one < vertices.length; one += 1) {
      this.frameAt(one, frame, place);
      const at = one * OWN;
      let x = place[0];
      let y = place[1];
      let z = place[2];
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (let way = 0; way < 3; way += 1) {
        const by = own[at + way] * size;
        const faces = own[at + 3 + way];
        x += frame[way * 3] * by;
        y += frame[way * 3 + 1] * by;
        z += frame[way * 3 + 2] * by;
        nx += frame[way * 3] * faces;
        ny += frame[way * 3 + 1] * faces;
        nz += frame[way * 3 + 2] * faces;
      }
      const to = vertices[one] * 3;
      let length = 0;
      for (let row = 0; row < 3; row += 1) {
        places[to + row] = into[row * 4] * x + into[row * 4 + 1] * y + into[row * 4 + 2] * z + into[row * 4 + 3];
        normals[to + row] = into[row * 4] * nx + into[row * 4 + 1] * ny + into[row * 4 + 2] * nz;
        length += normals[to + row] ** 2;
      }
      length = Math.sqrt(length) || 1;
      for (let row = 0; row < 3; row += 1) normals[to + row] /= length;
    }
  }
}

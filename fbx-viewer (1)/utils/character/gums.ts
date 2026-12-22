import { TEETH } from './teeth';
import { dot, minus, plus, unit, type Vector } from './vectors';

/**
 * The gums round the teeth. The kit's have holes its own teeth just fill; these are made round the teeth a character
 * has, however they stand: a rounded edge hugs each neck, a point of gum fills the room between two teeth, and where a
 * tooth is gone the gum has healed over. Each jaw's is one sheet, laid out in columns that run along the row from the
 * character's right to its left, and rows that run from deep in the cheek's side up to the teeth, over the ridge they
 * stand in, and down again on the tongue's side.
 *
 * Lengths are the kit's decimetres.
 */

/** Each tooth has this many columns, with one between it and the next, and one more past each end of the row. */
export const TOOTH_COLUMNS = 11;
export const GUM_COLUMNS = 16 * TOOTH_COLUMNS + 15 + 2;

/** How deep below the gum's edge each row is on the cheek's side, then on the tongue's. */
const OUTER_DEPTHS = [0.128, 0.098, 0.072, 0.05, 0.032, 0.019, 0.0095, 0.0035, 0] as const;
const INNER_DEPTHS = [0, 0.0035, 0.011, 0.024, 0.043, 0.068, 0.096] as const;
/** Between the two edges: inside the tooth, or over the ridge between teeth. */
const RIDGE_ROWS = 3;
export const GUM_ROWS = OUTER_DEPTHS.length + RIDGE_ROWS + INNER_DEPTHS.length;
export const GUM_VERTICES = GUM_COLUMNS * GUM_ROWS;
/** By row, how far down from the gum's edge it is, and which side it is on: 0 the cheek's, 1 the ridge, 2 the tongue's. */
export const GUM_ROW_DEPTHS: readonly { depth: number; side: 0 | 1 | 2 }[] = [
  ...OUTER_DEPTHS.map((depth) => ({ depth, side: 0 as const })),
  ...Array.from({ length: RIDGE_ROWS }, () => ({ depth: 0, side: 1 as const })),
  ...INNER_DEPTHS.map((depth) => ({ depth, side: 2 as const })),
];

/** How far the gum stands out from the tooth it hugs, at the depths above. */
const outAt = (depth: number): number => 0.0011 + 0.0078 * (1 - Math.exp(-depth / 0.0042)) - 0.0016 * Math.exp(-(((depth - 0.026) / 0.009) ** 2));

/** How much further the gum between two teeth stands out than round them, so that it is level with theirs but for a shallow furrow. */
const FILLED = 0.012;

/** Which way the gum stands out round a tooth: this share of the way round it is itself. */
const FACES_FRONT = 0.55;

/** The farthest round a tooth its columns go, each way from the middle of its front, in degrees. */
const ROUND_TO = 78;

/** How high the gum rises between two teeth, by the numbers from the middle of the mouth of the one nearer it, as a share of how much of a tooth shows. */
const POINT_HEIGHTS = [0.4, 0.38, 0.36, 0.32, 0.28, 0.24, 0.2, 0.16] as const;
/** A gap this wide has no point of gum in it. */
const NO_POINT_ACROSS = 0.03;

/** How far a healed gum lies below the edge it had round the tooth. */
const HEALED_DOWN = 0.016;

const smooth = (from: number, to: number, value: number): number => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};
const between = (a: Vector, b: Vector, share: number): Vector => plus(a, minus(b, a), share);

/** What the gums need to know of a tooth as it stands. */
export interface StandingTooth {
  gone: boolean;
  /** The place on it at an angle round it (degrees from the middle of its front towards the back of the mouth) and a height up it, 0 at the natural edge of the gum and 1 where it bites. */
  at: (angle: number, height: number) => Vector;
  /** Straight out of it at an angle. */
  outward: (angle: number) => Vector;
  /** How much of it shows. */
  shows: number;
}

export interface GumLook {
  /** How far the gum has drawn back from the teeth, and how sore and swollen its edge is: 0 to 1. */
  receding: number;
  sore: number;
}

/** How far down a tooth a fully receded gum lies, as a share of what shows. */
export const RECEDES = 0.26;
/** How the edge climbs to a point: it stays low across the front of a tooth and goes up steeply by its corners. */
export const EDGE_CLIMBS = 3.6;

/** How high up a tooth the gum's edge is at an angle, as `at` measures it. */
export const edgeAt = (point: number, angle: number, { receding }: Pick<GumLook, 'receding'>): number => {
  const side = Math.abs(Math.sin((angle * Math.PI) / 180));
  // The front of the neck is laid bare first: the points between teeth follow later.
  return point * (1 - 0.55 * receding) * side ** EDGE_CLIMBS - RECEDES * receding * (1 - 0.35 * side ** 2);
};

export const pointHeight = (number: number): number => POINT_HEIGHTS[number - 1];

/** The gum at one place along the row: its edge on each side and which way it stands out there, and the top of the ridge between. */
interface Column {
  outer: Vector;
  inner: Vector;
  ways: readonly [Vector, Vector];
  middle: Vector;
  /** Whether the ridge is seen, or has a tooth standing on it. */
  open: boolean;
  /** How much of any swelling it takes. */
  swells: number;
  /** How far the gum fills the room between two teeth below their point. */
  fills: number;
  /** Whether it has healed over where a tooth was. */
  healed: boolean;
}

/** A tooth in its row, seen from the character's right to its left: angles run that way whichever side it is on. */
class RowTooth {
  readonly gone: boolean;
  readonly shows: number;
  readonly point: number;
  private readonly tooth: StandingTooth;
  private readonly turns: 1 | -1;

  constructor(tooth: StandingTooth, left: boolean, number: number) {
    this.tooth = tooth;
    this.turns = left ? 1 : -1;
    this.gone = tooth.gone;
    this.shows = tooth.shows;
    this.point = pointHeight(number);
  }

  at(angle: number, height: number): Vector { return this.tooth.at(this.turns * angle, height); }
  outward(angle: number): Vector { return this.tooth.outward(this.turns * angle); }
}

/** The columns of one jaw, from the character's right to its left. */
const columnsOf = (teeth: readonly StandingTooth[], upper: boolean, look: GumLook): Column[] => {
  const row = TEETH.flatMap((tooth, at) => (tooth.upper === upper ? [new RowTooth(teeth[at], tooth.left, tooth.number)] : []));
  const up: Vector = [0, upper ? -1 : 1, 0];

  /** How much of a point of gum there is between each two teeth: less over a gap, and hardly any beside a tooth that is gone. */
  const points = row.slice(1).map((b, at) => {
    const a = row[at];
    const height = Math.min(a.point, b.point) * 0.8;
    const [near, far] = [a.at(90, height), b.at(-90, height)];
    return [1, 0.25, 0][Number(a.gone) + Number(b.gone)] * (1 - 0.75 * smooth(0.006, NO_POINT_ACROSS, Math.hypot(far[0] - near[0], far[2] - near[2])));
  });

  const round = (tooth: RowTooth, before: number, after: number): Column[] => Array.from({ length: TOOTH_COLUMNS }, (_, step): Column => {
    const angle = -ROUND_TO + (2 * ROUND_TO * step) / (TOOTH_COLUMNS - 1);
    const back = 180 - angle;
    // Beside the next tooth there is no room to stand out into: the gum there faces more to the front.
    const ways = [tooth.outward(angle * FACES_FRONT), tooth.outward(180 - angle * FACES_FRONT)] as const;
    const aside = Math.abs(Math.sin((angle * Math.PI) / 180));
    if (tooth.gone) {
      // Healed over: a low, rounded ridge, as wide all along.
      const turn = angle * 0.5;
      const [front, behind] = [tooth.at(turn, 0), tooth.at(180 - turn, 0)];
      const middle = plus(between(front, behind, 0.5), up, -HEALED_DOWN);
      const beside = ([x, , z]: Vector): Vector => plus(between([x, middle[1], z], middle, 0.3), up, -0.011);
      return { outer: beside(front), inner: beside(behind), ways: [tooth.outward(turn * 0.4), tooth.outward(180 - turn * 0.4)], middle, open: true, swells: 0, fills: 0, healed: true };
    }
    const height = edgeAt(tooth.point * (angle < 0 ? before : after), angle, look);
    const [outer, inner] = [tooth.at(angle, height), tooth.at(back, height)];
    return { outer, inner, ways, middle: plus(between(outer, inner, 0.5), up, -0.03), open: false, swells: 0.5 + 0.5 * aside, fills: 0.35 * aside ** 6, healed: false };
  });

  /** The ridge that fills the room under where two teeth touch. */
  const joining = (a: RowTooth, b: RowTooth, full: number): Column => {
    const shows = Math.min(a.shows, b.shows);
    const height = Math.min(a.point, b.point) * 0.8 * full;
    const gone = Number(a.gone) + Number(b.gone);
    const foot = plus(between(a.at(90, 0), b.at(-90, 0), 0.5), up, -0.65 * RECEDES * look.receding * shows - (gone === 2 ? HEALED_DOWN : 0));
    const middle = plus(foot, up, Math.max(a.point, b.point) * 1.06 * shows * full * (1 - 0.6 * look.receding));
    const beside = (angle: number): Vector => {
      const edge = between(a.at(angle, height), b.at(-angle, height), 0.5);
      return plus(between([edge[0], middle[1], edge[2]], middle, gone ? 0.3 : 0.08), up, gone ? -0.011 : -0.0035);
    };
    const way = (angle: number) => unit(plus(a.outward(angle), b.outward(-angle)));
    const turn = gone ? 40 : 62;
    return { outer: beside(turn), inner: beside(180 - turn), ways: [way(0), way(180)], middle, open: true, swells: gone ? 0 : 1, fills: gone ? 0 : 1, healed: gone === 2 };
  };

  /** Past the last tooth the gum rounds off and goes down. */
  const ending = (tooth: RowTooth, side: 1 | -1): Column => {
    const middle = plus(plus(tooth.at(side * 90, 0), tooth.outward(side * 90), 0.022), up, -0.01);
    const beside = (angle: number): Vector => plus(plus(middle, tooth.outward(angle), 0.018), up, -0.004);
    return { outer: beside(0), inner: beside(180), ways: [tooth.outward(side * 45), tooth.outward(side * 135)], middle, open: true, swells: 0, fills: 0, healed: false };
  };

  return [
    ending(row[0], -1),
    ...row.flatMap((tooth, at) => [...round(tooth, points[at - 1] ?? 0.4, points[at] ?? 0.4), ...(at + 1 < row.length ? [joining(tooth, row[at + 1], points[at])] : [])]),
    ending(row[row.length - 1], 1),
  ];
};

/** So many columns each side of the one between two teeth keep to their own side of it, each this much further than the one before. */
const KEPT_ASIDE = 5;
const ASIDE_STEP = 0.0011;
/** How many times what lies deep is evened out along the row, so that the lobes over the roots run softly into one another. */
const EVENED = 5;

/** Keeps the sheet of one jaw from folding over itself where teeth stand crowded, and evens out its lobes. */
const smoothSheet = (places: Float32Array, first: number, healed: readonly boolean[]): void => {
  const read = (column: number, row: number): Vector => {
    const at = (first + column * GUM_ROWS + row) * 3;
    return [places[at], places[at + 1], places[at + 2]];
  };
  const write = (column: number, row: number, place: Vector) => places.set(place, (first + column * GUM_ROWS + row) * 3);
  for (let tooth = 0; tooth + 1 < 16; tooth += 1) {
    const joint = (tooth + 1) * (TOOTH_COLUMNS + 1);
    const half = Math.ceil(TOOTH_COLUMNS / 2);
    for (let row = 0; row < GUM_ROWS; row += 1) {
      const [from, to] = [read(joint - half, row), read(joint + half, row)];
      const along = unit([to[0] - from[0], 0, to[2] - from[2]]);
      const line = dot(read(joint, row), along);
      for (let step = 1; step <= KEPT_ASIDE; step += 1) {
        for (const side of [-1, 1]) {
          const place = read(joint + side * step, row);
          const short = step * ASIDE_STEP - side * (dot(place, along) - line);
          if (short > 0) write(joint + side * step, row, plus(place, along, side * short));
        }
      }
    }
  }
  GUM_ROW_DEPTHS.forEach(({ depth, side }, row) => {
    const share = side === 1 ? 0 : 0.5 * smooth(0.004, side === 2 ? 0.024 : 0.034, depth);
    if (!share && !healed.includes(true)) return;
    for (let time = 0; time < (side === 2 ? 2 : 1) * EVENED; time += 1) {
      const line = Array.from({ length: GUM_COLUMNS }, (_, column) => read(column, row));
      for (let column = 1; column + 1 < GUM_COLUMNS; column += 1) {
        write(column, row, between(line[column], between(line[column - 1], line[column + 1], 0.5), healed[column] ? 0.5 : share));
      }
    }
  });
};

/** Where the rest of the jaw is, deep below the teeth, by vertex of the sheets; null where nothing says. */
export type JawSurface = (vertex: number) => Vector | null;

/** The places of both jaws' sheets, upper then lower, column by column. */
export const shapeGums = (teeth: readonly StandingTooth[], look: GumLook, jaw: JawSurface): Float32Array => {
  const places = new Float32Array(GUM_VERTICES * 2 * 3);
  [true, false].forEach((upper, sheet) => {
    const up = upper ? -1 : 1;
    const columns = columnsOf(teeth, upper, look);
    columns.forEach(({ outer, inner, ways, open, middle, swells, fills }, column) => {
      const swell = 1 + 0.75 * look.sore * swells;
      const first = (sheet * GUM_COLUMNS + column) * GUM_ROWS;
      const put = (row: number, place: Vector) => places.set(place, (first + row) * 3);
      const hug = (edge: Vector, way: Vector, depth: number): Vector => {
        const place = plus(edge, way, outAt(depth) * swell + FILLED * fills * (1 - Math.exp(-depth / 0.018)));
        // The edge itself is rounded over, and higher where it is swollen.
        return [place[0], place[1] - up * (depth - 0.0016 * (swell - 1)), place[2]];
      };
      OUTER_DEPTHS.forEach((depth, row) => {
        const near = hug(outer, ways[0], depth);
        const deep = jaw(first + row);
        put(row, deep ? between(near, deep, smooth(0.012, 0.07, depth)) : near);
      });
      INNER_DEPTHS.forEach((depth, at) => {
        const row = OUTER_DEPTHS.length + RIDGE_ROWS + at;
        const near = hug(inner, ways[1], depth);
        const deep = jaw(first + row);
        put(row, deep ? between(near, deep, smooth(0.01, 0.043, depth)) : near);
      });
      for (let step = 0; step < RIDGE_ROWS; step += 1) {
        const share = (step + 1) / (RIDGE_ROWS + 1);
        if (open) {
          // Rounded over, as it is seen.
          const [x, , z] = between(outer, inner, (1 - Math.cos(Math.PI * share)) / 2);
          const edge = outer[1] + (inner[1] - outer[1]) * share;
          put(OUTER_DEPTHS.length + step, [x, edge + (middle[1] - edge) * Math.sin(Math.PI * share), z]);
        } else put(OUTER_DEPTHS.length + step, share < 0.5 ? between(outer, middle, share * 2) : between(middle, inner, share * 2 - 1));
      }
    });
    smoothSheet(places, sheet * GUM_VERTICES, columns.map(({ healed }) => healed));
  });
  return places;
};

/** The sheets' triangles, by vertex, each facing out of the jaw. */
export const gumTriangles = (): number[] => {
  const triangles: number[] = [];
  for (let sheet = 0; sheet < 2; sheet += 1) {
    for (let column = 0; column + 1 < GUM_COLUMNS; column += 1) {
      for (let row = 0; row + 1 < GUM_ROWS; row += 1) {
        const a = (sheet * GUM_COLUMNS + column) * GUM_ROWS + row;
        const [b, c, d] = [a + 1, a + GUM_ROWS, a + GUM_ROWS + 1];
        if (sheet === 0) triangles.push(a, b, d, a, d, c);
        else triangles.push(a, d, b, a, c, d);
      }
    }
  }
  return triangles;
};

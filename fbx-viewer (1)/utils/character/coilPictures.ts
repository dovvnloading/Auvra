import { steadyRandom } from './vectors';

/**
 * WHAT COILY HAIR IS MADE OF
 *
 * One picture that every style of coilyHair.ts wears, drawn strand by strand (`paintCoils` in skinPainter.ts). Its left
 * half is narrow columns that repeat from top to bottom: a braid, a twist, a loc and so on, seen from the front.
 * Its right half is two columns of four square tiles: mats of coils, and tufts of coils with their roots at the top.
 */

export const COILS_SIZE = 2048;
const COLUMN = COILS_SIZE / 16;
const TILE = COILS_SIZE / 4;

export type CoilColumn = 'braid' | 'twist' | 'loc' | 'laid' | 'frizz';
const COLUMNS: readonly CoilColumn[] = ['braid', 'twist', 'loc', 'laid', 'frizz'];

/** A part of the picture: its left and right edge, and its top and bottom. Columns repeat, so a strip of them may run past the bottom. */
export type PicturePart = readonly [left: number, right: number, top: number, bottom: number];
export const columnPart = (column: CoilColumn): PicturePart => {
  const at = COLUMNS.indexOf(column) / 16;
  return [at, at + 1 / 16, 0, 1];
};
const tilePart = (tile: number): PicturePart => {
  const [left, top] = [0.5 + (tile % 2) / 4, Math.floor(tile / 2) / 4];
  return [left, left + 0.25, top, top + 0.25];
};
/** Mats of coils with ragged edges, one of coils from edge to edge, and tufts. */
export const MATS: readonly PicturePart[] = [0, 1, 2, 3, 4].map(tilePart);
export const FULL_MAT: PicturePart = tilePart(5);
export const TUFTS_OF_COILS: readonly PicturePart[] = [6, 7].map(tilePart);

/** How much longer than wide a column is before it repeats. */
export const COLUMN_LENGTH = COILS_SIZE / COLUMN;

type Point = readonly [x: number, y: number, height: number];

/** Numbers to a corner: its place, how far across its strand it is, which way across is, how light it is, and the edges it is cut off at. */
export const STRAND_CORNER = 8;

/** Strands, as ribbons with their lowest pieces first. */
export interface StrandDrawing { corners: Float32Array; order: Uint32Array }

class Drawing {
  private readonly corners: number[] = [];
  private readonly heights: number[] = [];
  /** The left and right edge of the part drawn in. */
  private readonly edges: [number, number];

  constructor(edges: [number, number], corners: number[], heights: number[]) {
    this.edges = edges;
    this.corners = corners;
    this.heights = heights;
  }

  /** Draws a strand along some points, `half` as wide, thinning out to its ends if they are `loose`. */
  strand(points: readonly Point[], half: number, light: number, loose = true): void {
    const { corners, heights, edges } = this;
    const last = points.length - 1;
    for (let at = 0; at <= last; at += 1) {
      const [x, y, height] = points[at];
      const [before, after] = [points[Math.max(0, at - 1)], points[Math.min(last, at + 1)]];
      const [wx, wy] = [after[0] - before[0], after[1] - before[1]];
      const length = Math.hypot(wx, wy) || 1;
      const thin = loose ? Math.min(1, 0.25 + 4 * Math.min(at, last - at) / last) : 1;
      const [ax, ay] = [-wy / length, wx / length];
      // What lies lower gets less light.
      const lit = light * (0.32 + 0.68 * Math.min(1, Math.max(0, height)));
      for (const side of [-1, 1]) corners.push(x + ax * side * half * thin, y + ay * side * half * thin, side, ax, ay, lit, ...edges);
      if (at < last) heights.push((height + points[at + 1][2]) / 2, corners.length / STRAND_CORNER - 2);
    }
  }

  /** Fills a part with shade, for strands to lie on: as wide at each row as `halfAt` says. */
  ground(middle: number, top: number, bottom: number, halfAt: (y: number) => number, light: number): void {
    const rows = 40;
    for (let row = 0; row <= rows; row += 1) {
      const y = top + ((bottom - top) * row) / rows;
      const half = halfAt(y);
      for (const side of [-1, 1]) this.corners.push(middle + side * half, y, 0, 1, 0, light, ...this.edges);
      if (row < rows) this.heights.push(-1, this.corners.length / STRAND_CORNER - 2);
    }
  }
}

let drawn: StrandDrawing | null = null;

/** Every strand of the picture, drawn out once. Places are in dots from its top left. */
export const strandDrawing = (): StrandDrawing => {
  if (drawn) return drawn;
  const corners: number[] = [];
  const heights: number[] = [];
  const random = steadyRandom(90210);
  const spread = (by: number): number => (random() + random() - 1) * by;
  const round = 2 * Math.PI;

  /** A column that repeats: whatever crosses its top or bottom is drawn at the other end too. */
  const column = (name: CoilColumn, draw: (add: (points: Point[], half: number, light: number, loose?: boolean) => void, middle: number, into: Drawing) => void): void => {
    const left = COLUMNS.indexOf(name) * COLUMN;
    const into = new Drawing([left, left + COLUMN], corners, heights);
    draw((points, half, light, loose) => {
      let [low, high] = [Infinity, -Infinity];
      for (const [, y] of points) [low, high] = [Math.min(low, y), Math.max(high, y)];
      for (const by of [-COILS_SIZE, 0, COILS_SIZE]) {
        if (low + by < COILS_SIZE && high + by > 0) into.strand(points.map(([x, y, height]) => [x, y + by, height]), half, light, loose);
      }
    }, left + COLUMN / 2, into);
  };
  /** Hairs of a thick strand that winds: `turns` times down the column, its middle where `path` says. */
  const wound = (turns: number, strands: number, hairs: number, thick: number, path: (angle: number) => [x: number, height: number]) =>
    (add: (points: Point[], half: number, light: number, loose?: boolean) => void, middle: number, into: Drawing): void => {
      into.ground(middle, 0, COILS_SIZE, () => COLUMN / 2, 0.16);
      for (let strand = 0; strand < strands; strand += 1) {
        for (let hair = 0; hair < hairs; hair += 1) {
          const [far, about] = [Math.sqrt(random()), random() * round];
          const light = 0.72 + 0.5 * random();
          const steps = turns * 12;
          // The hairs of a strand turn a little about it.
          const slow = Math.round(spread(turns * 0.6));
          const points = Array.from({ length: steps + 1 }, (_, at): Point => {
            const down = at / steps;
            const [x, height] = path((down * turns + strand / strands) * round);
            const own = about + down * slow * round;
            return [middle + x + Math.cos(own) * far * thick, down * COILS_SIZE + Math.sin(own) * 3, height + Math.sin(own) * far * 0.16];
          });
          add(points, 1.7 + random(), light, false);
        }
        // Short hairs that stand out of it.
        for (let hair = 0; hair < hairs * 0.8; hair += 1) {
          const from = random();
          const [x, height] = path((from * turns + strand / strands) * round);
          const [way, bend] = [random() * round, spread(1.6)];
          add(Array.from({ length: 7 }, (_, at): Point => [
            middle + x * 1.05 + Math.cos(way + bend * at / 6) * at * 4.5, from * COILS_SIZE + Math.sin(way + bend * at / 6) * at * 4.5, height + 0.2,
          ]), 1.1, 0.95);
        }
      }
    };
  column('braid', wound(7, 3, 30, 21, (angle) => [Math.sin(angle) * 32, 0.55 + 0.3 * Math.sin(2 * angle)]));
  column('twist', wound(12, 2, 36, 25, (angle) => [Math.sin(angle) * 28, 0.55 + 0.33 * Math.cos(angle)]));
  column('loc', (add, middle, into) => {
    into.ground(middle, 0, COILS_SIZE, () => COLUMN / 2, 0.3);
    // Matted together: hairs that wander round it, loops caught in it, and no two lengths of it as thick.
    for (let hair = 0; hair < 460; hair += 1) {
      const [from, length, about, turn] = [random() * COILS_SIZE, 90 + 260 * random(), random() * round, 1.5 + spread(3)];
      const [wave, reach] = [random() * round, 2 + 5 * random()];
      add(Array.from({ length: 13 }, (_, at): Point => {
        const down = at / 12;
        const angle = about + (turn * down * length) / 150;
        const y = from + down * length;
        const thick = 52 + 5 * Math.sin((y / COILS_SIZE) * round * 9) + 4 * Math.sin((y / COILS_SIZE) * round * 23 + 2);
        return [middle + Math.sin(angle) * thick + Math.sin(down * 14 + wave) * reach, y, 0.5 + 0.42 * Math.cos(angle)];
      }), 1.4 + 1.3 * random(), 0.6 + 0.6 * random());
    }
    for (let loop = 0; loop < 300; loop += 1) {
      const [x, y, size, start, height] = [spread(56), random() * COILS_SIZE, 4 + 8 * random(), random() * round, 0.7 + 0.3 * random()];
      add(Array.from({ length: 10 }, (_, at): Point => [middle + x + Math.cos(start + at * 0.55) * size, y + Math.sin(start + at * 0.55) * size * 1.3, height]), 1.3, 0.7 + 0.5 * random());
    }
  });
  column('laid', (add, middle, into) => {
    into.ground(middle, 0, COILS_SIZE, () => COLUMN * 0.36, 0.42);
    for (let hair = 0; hair < 150; hair += 1) {
      const [x, wave, reach, height] = [spread(58), random() * round, 1 + 3 * random(), random()];
      const waves = 5 + Math.floor(random() * 9);
      add(Array.from({ length: 121 }, (_, at): Point => [middle + x + Math.sin((at / 120) * round * waves + wave) * reach, (at / 120) * COILS_SIZE, 0.4 + 0.6 * height]), 1.3 + 1.2 * random(), 0.65 + 0.55 * random(), false);
    }
  });
  /** One coil: a spring of so many turns whose axis runs along some points, seen partly from its end, so that it loops. */
  const coil = (axis: readonly Point[], turns: number, wide: number, tipped: number, start = random() * round, deep = 0.14): Point[] => {
    const count = Math.max(6, Math.round(turns * 10));
    return Array.from({ length: count + 1 }, (_, at): Point => {
      const down = (at / count) * (axis.length - 1);
      const before = Math.min(axis.length - 2, Math.floor(down));
      const [a, b] = [axis[before], axis[before + 1]];
      const by = down - before;
      const [wx, wy] = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(wx, wy) || 1;
      const angle = start + (at / count) * turns * round;
      const grown = Math.min(1, 0.3 + (3 * at) / count) * wide;
      const [across, along] = [Math.cos(angle) * grown, Math.sin(angle) * grown * tipped];
      return [
        a[0] + wx * by - (wy / length) * across + (wx / length) * along,
        a[1] + wy * by + (wx / length) * across + (wy / length) * along,
        a[2] + (b[2] - a[2]) * by + Math.sin(angle) * deep,
      ];
    });
  };
  column('frizz', (add, middle) => {
    for (let hair = 0; hair < 210; hair += 1) {
      const [from, side] = [random() * COILS_SIZE, random() < 0.5 ? -1 : 1];
      const reach = 18 + 34 * random();
      add(coil([[middle + side * 12, from, 0.6], [middle + side * (12 + reach * 0.6), from + spread(30), 0.8], [middle + side * (12 + reach), from + spread(60), 0.9]], 1 + 2 * random(), 3 + 6 * random(), 0.6), 1.25, 0.95);
    }
  });
  /** A lock of hairs that wind together into one spring. */
  const springs = (into: Drawing, held: (points: Point[]) => Point[], axis: readonly Point[], length: number, wide: number, tipped: number): void => {
    const [start, light] = [random() * round, 0.62 + 0.6 * random()];
    const turns = length / (wide * (0.75 + 0.4 * random()));
    for (let hair = 0; hair < 5; hair += 1) {
      into.strand(held(coil(axis, turns, wide * (0.84 + 0.32 * random()), tipped, start + spread(0.55), 0.34)), 2.2 + 1.5 * random(), light * (0.8 + 0.4 * random()));
    }
  };
  for (const [tile, [left, , top]] of [...MATS, FULL_MAT, ...TUFTS_OF_COILS].entries()) {
    const [x0, y0] = [left * COILS_SIZE, top * COILS_SIZE];
    const into = new Drawing([x0, x0 + TILE], corners, heights);
    const [mx, my] = [x0 + TILE / 2, y0 + TILE / 2];
    const tuft = tile > MATS.length;
    const full = tile === MATS.length;
    // Coils stay clear of the tile's top and bottom, or they would show in the next.
    const held = (points: Point[]): Point[] => points.map(([x, y, height]) => [x, Math.min(y0 + TILE - 5, Math.max(y0 + 5, y)), height]);
    if (tuft) {
      into.ground(mx, y0 + 4, y0 + TILE * 0.42, (y) => TILE * 0.15 * Math.max(0, 1 - ((y - y0) / (TILE * 0.42)) ** 2), 0.3);
      for (let lock = 0; lock < 17; lock += 1) {
        const [lean, length, bend, height] = [spread(0.62), TILE * (0.45 + 0.45 * random()), spread(0.5), 0.3 + 0.6 * random()];
        const axis = Array.from({ length: 5 }, (_, at): Point => {
          const down = (at / 4) * length;
          return [mx + lean * 60 + Math.sin(lean + bend * (at / 4)) * down * 0.62, y0 + 12 + down, height];
        });
        springs(into, held, axis, length, 17 + 15 * random(), 0.75);
      }
      continue;
    }
    const ragged = [spread(0.05), spread(0.05), random() * round, random() * round];
    const edge = (angle: number): number => 0.33 + ragged[0] * Math.sin(3 * angle + ragged[2]) + ragged[1] * Math.sin(5 * angle + ragged[3]);
    if (full) into.ground(mx, y0, y0 + TILE, () => TILE / 2, 0.13);
    else into.ground(mx, my - TILE * 0.27, my + TILE * 0.27, (y) => TILE * 0.6 * edge(y * 0.02) * Math.sqrt(Math.max(0, 1 - ((y - my) / (TILE * 0.27)) ** 2)), 0.13);
    // Fine coils in the shade, and locks of them winding together over those.
    const [fine, locks] = full ? [150, 74] : [90, 46];
    for (let one = 0; one < fine + locks; one += 1) {
      const about = random() * round;
      const far = Math.sqrt(random()) * (full ? 0.72 : edge(about)) * TILE;
      const [x, y] = [mx + Math.cos(about) * far, my + Math.sin(about) * far];
      if (full && (Math.abs(x - mx) > TILE / 2 || Math.abs(y - my) > TILE / 2)) continue;
      const lock = one >= fine;
      const [way, length, bend, height] = [random() * round, (lock ? 80 : 40) + 80 * random(), spread(1.4), lock ? 0.38 + 0.5 * random() : 0.1 + 0.3 * random()];
      const axis = [-0.5, -0.17, 0.17, 0.5].map((at): Point => [x + Math.cos(way + bend * at) * length * at, y + Math.sin(way + bend * at) * length * at, height]);
      if (lock) springs(into, held, axis, length, 18 + 20 * random(), 0.55 + 0.45 * random());
      else into.strand(held(coil(axis, length / (17 + 12 * random()), 11 + 14 * random(), 0.5 + 0.6 * random())), 2.4 + 1.6 * random(), 0.6 + 0.65 * random());
    }
  }

  // The lowest pieces first, so that the higher ones are drawn over them.
  const pieces = heights.length / 2;
  const order = Uint32Array.from({ length: pieces }, (_, at) => at).sort((a, b) => heights[a * 2] - heights[b * 2]);
  const triangles = new Uint32Array(pieces * 6);
  order.forEach((piece, at) => {
    const first = heights[piece * 2 + 1];
    triangles.set([first, first + 1, first + 2, first + 1, first + 3, first + 2], at * 6);
  });
  drawn = { corners: Float32Array.from(corners), order: triangles };
  return drawn;
};

export const STRANDS_VERTEX = /* glsl */ `#version 300 es
precision highp float;
in vec2 uv;
in vec4 strand;
in vec2 edges;
uniform float size;
out vec2 vAcross;
out float vLean;
out float vLight;
flat out vec2 vEdges;
void main() {
  gl_Position = vec4(uv.x / size * 2.0 - 1.0, 1.0 - uv.y / size * 2.0, 0.0, 1.0);
  vLean = strand.x;
  vAcross = strand.yz;
  vLight = strand.w;
  vEdges = edges;
}`;

export const STRANDS_DRAWN_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vAcross;
in float vLean;
in float vLight;
flat in vec2 vEdges;
uniform vec3 colour;
/** 0 its colour, 1 which way it faces, 2 how much is there. */
uniform float kind;
out vec4 result;
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  if (gl_FragCoord.x < vEdges.x || gl_FragCoord.x > vEdges.y) discard;
  float edge = 1.0 - smoothstep(0.6, 1.0, abs(vLean));
  if (kind < 0.5) result = vec4(toSrgb(colour * vLight * (1.12 - 0.3 * abs(vLean))), edge);
  else if (kind < 1.5) result = vec4(normalize(vec3(vec2(vAcross.x, -vAcross.y) * vLean * 0.85, 1.0)) * 0.5 + 0.5, edge);
  else result = vec4(1.0, 1.0, 1.0, edge);
}`;

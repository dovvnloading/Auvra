import type { Marked, Spot } from './photoMatch';

/**
 * FINDING A FACE'S PLACES ON A PHOTO
 *
 * A first guess at the marks a match goes by (photoMatch.ts), which are then put right by hand where they are off. It
 * learnt from pictures of the creator's own characters, made at random and in every light, for which where the places
 * are is known.
 *
 * First a window goes over the photo at every place and size, and how edges run in each part of it says how like a face
 * it is. In the likeliest, the places of an average face are laid down, and in five rounds, each looking closer, the
 * edges round every one of them say which way all of them should move.
 *
 * It sees brightness only. Nothing leaves this computer.
 */

/** A picture's brightness, from 0 to 255, row by row. */
export interface Greys { width: number; height: number; data: Float32Array }

/** Directions edges are told apart by. */
const WAYS = 8;
/** Places round a point that edges are looked at in, across and down. */
const ROUND = 3;
/** The frame a face is brought into to look at its places. */
const FRAME = 128;
/** The window a face is looked for in, the size of its cells, and how far apart two windows are. */
const [WINDOW, CELL, STEP] = [64, 8, 4] as const;
const CELLS = WINDOW / CELL;
/** Each size looked for is this much larger than the one before. */
const GROW = 1.15;
/** The least of a photo's shorter side that a face takes up, as the window has it. */
const LEAST_FACE = 0.14;
/** Heads this far on their side are looked for too, in radians. */
const TILTS = [0, -0.24, 0.24] as const;
/** How many of the likeliest places are looked at closer, and how unlike a face the best may be. */
const LOOKED_AT = 6;
const LEAST_LIKE = 0;

/** What was learnt. */
export interface FinderModel {
  /** The places it finds, by the ids of photoPoints. */
  ids: readonly string[];
  /** How they lie on an average face in the frame: x and y of each. */
  mean: Float32Array;
  /** What makes a window like a face: a weight for each way in each cell, and one to add. */
  like: Float32Array;
  rounds: readonly {
    /** How large the parts looked at round a point are, in the frame's pixels. */
    cell: number;
    /** What each number seen adds to each of `many` ways the places can move, row by row; and those ways. */
    seen: Float32Array;
    added: Float32Array;
    many: number;
    moves: Float32Array;
  }[];
}

const MAGIC = 0x31444e46;

/** Reads what was learnt from its file: a header of numbers, the ids, then for every table its size of a step and its steps. */
export const readFinder = (file: ArrayBuffer): FinderModel => {
  const view = new DataView(file);
  if (file.byteLength < 16 || view.getUint32(0, true) !== MAGIC) throw new Error('The face finder could not be read.');
  let at = 4;
  const next = (): number => { at += 4; return view.getUint32(at - 4, true); };
  const [idBytes, rounds] = [next(), next()];
  const ids = new TextDecoder().decode(new Uint8Array(file, at, idBytes)).split(' ');
  at += idBytes;
  /** Whole numbers from -127 to 127, a row at a time, each row with how much one of its steps is. */
  const table = (rows: number, columns: number): Float32Array => {
    const out = new Float32Array(rows * columns);
    for (let row = 0; row < rows; row += 1) {
      const step = view.getFloat32(at, true);
      at += 4;
      for (let column = 0; column < columns; column += 1) out[row * columns + column] = view.getInt8(at + column) * step;
      at += columns;
    }
    return out;
  };
  const plain = (many: number): Float32Array => {
    const out = new Float32Array(many);
    for (let index = 0; index < many; index += 1) out[index] = view.getFloat32(at + index * 4, true);
    at += many * 4;
    return out;
  };
  const mean = plain(ids.length * 2);
  const like = plain(CELLS * CELLS * WAYS + 1);
  const numbers = ids.length * ROUND * ROUND * WAYS;
  return {
    ids,
    mean,
    like,
    rounds: Array.from({ length: rounds }, () => {
      const [cell, many] = [next(), next()];
      return { cell, many, added: plain(many), seen: table(many, numbers), moves: plain(many * ids.length * 2) };
    }),
  };
};

/** Takes points to others: bigger or smaller, turned and moved. */
interface Carry { a: number; b: number; x: number; y: number }
const carried = ({ a, b, x, y }: Carry, px: number, py: number): [number, number] => [a * px - b * py + x, b * px + a * py + y];
const back = ({ a, b, x, y }: Carry): Carry => {
  const all = a * a + b * b;
  const [c, d] = [a / all, -b / all];
  return { a: c, b: d, x: -(c * x - d * y), y: -(d * x + c * y) };
};

/** What takes one set of points nearest to another. */
const carryOf = (from: Float32Array, to: Float32Array): Carry => {
  const many = from.length / 2;
  const middle = (points: Float32Array): [number, number] => {
    let [x, y] = [0, 0];
    for (let at = 0; at < many; at += 1) { x += points[at * 2] / many; y += points[at * 2 + 1] / many; }
    return [x, y];
  };
  const [[fx, fy], [tx, ty]] = [middle(from), middle(to)];
  let [along, across, all] = [0, 0, 0];
  for (let at = 0; at < many; at += 1) {
    const [x, y, u, v] = [from[at * 2] - fx, from[at * 2 + 1] - fy, to[at * 2] - tx, to[at * 2 + 1] - ty];
    along += x * u + y * v;
    across += x * v - y * u;
    all += x * x + y * y;
  }
  const [a, b] = [along / (all || 1), across / (all || 1)];
  return { a, b, x: tx - (a * fx - b * fy), y: ty - (b * fx + a * fy) };
};

const allCarried = (carry: Carry, points: Float32Array): Float32Array => {
  const out = new Float32Array(points.length);
  for (let at = 0; at < points.length; at += 2) out.set(carried(carry, points[at], points[at + 1]), at);
  return out;
};

const clamped = (value: number, most: number): number => (value < 0 ? 0 : value > most ? most : value);

/** A picture between its pixels; past its edges it goes on as they are. */
const between = ({ width, height, data }: Greys, x: number, y: number): number => {
  const [cx, cy] = [clamped(x, width - 1), clamped(y, height - 1)];
  const [left, top] = [Math.floor(cx), Math.floor(cy)];
  const [right, low] = [Math.min(width - 1, left + 1), Math.min(height - 1, top + 1)];
  const [u, v] = [cx - left, cy - top];
  return (data[top * width + left] * (1 - u) + data[top * width + right] * u) * (1 - v) + (data[low * width + left] * (1 - u) + data[low * width + right] * u) * v;
};

/** A picture made smaller, each pixel the mean of those it covers, or larger. */
export const resized = (grey: Greys, width: number, height: number): Greys => {
  const along = (from: Float32Array, length: number, lines: number, to: number, take: number, next: number): Float32Array => {
    const out = new Float32Array(to * lines);
    const each = length / to;
    for (let at = 0; at < to; at += 1) {
      const [start, end] = each >= 1 ? [at * each, (at + 1) * each] : [(at + 0.5) * each - 0.5, 0];
      for (let line = 0; line < lines; line += 1) {
        let sum = 0;
        if (each >= 1) {
          for (let one = Math.floor(start); one < Math.min(length, Math.ceil(end - 1e-6)); one += 1) sum += from[one * take + line * next] * (Math.min(end, one + 1) - Math.max(start, one));
          sum /= each;
        } else {
          const low = Math.floor(start);
          sum = from[clamped(low, length - 1) * take + line * next] * (1 - start + low) + from[clamped(low + 1, length - 1) * take + line * next] * (start - low);
        }
        // Lines and places change over each time, so that after both it is as it was.
        out[line * to + at] = sum;
      }
    }
    return out;
  };
  const across = along(grey.data, grey.width, grey.height, width, 1, grey.width);
  const down = along(across, grey.height, width, height, width, 1);
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data[y * width + x] = down[x * height + y];
  return { width, height, data };
};

/** How strong edges are at every pixel and which way they run, in a layer for each way. */
const edgesOf = ({ width, height, data }: Greys): Float32Array => {
  const size = width * height;
  const out = new Float32Array(size * WAYS);
  for (let y = 0; y < height; y += 1) {
    const [over, under] = [Math.max(0, y - 1) * width, Math.min(height - 1, y + 1) * width];
    for (let x = 0; x < width; x += 1) {
      const row = y * width;
      const dx = (data[row + Math.min(width - 1, x + 1)] - data[row + Math.max(0, x - 1)]) / 2;
      const dy = (data[under + x] - data[over + x]) / 2;
      const strong = Math.sqrt(dx * dx + dy * dy);
      if (!strong) continue;
      let way = Math.atan2(dy, dx);
      if (way < 0) way += Math.PI;
      if (way >= Math.PI) way -= Math.PI;
      way *= WAYS / Math.PI;
      const low = Math.floor(way);
      const part = way - low;
      out[(low % WAYS) * size + row + x] = strong * (1 - part);
      out[((low + 1) % WAYS) * size + row + x] += strong * part;
    }
  }
  return out;
};

/** Every pixel the mean of a square round it; one of an even size reaches a pixel further up and left. */
const blurred = (layer: Float32Array, width: number, height: number, square: number): Float32Array => {
  const before = Math.floor(square / 2);
  const run = (from: Float32Array, length: number, lines: number, take: number, next: number): Float32Array => {
    const out = new Float32Array(from.length);
    for (let line = 0; line < lines; line += 1) {
      const begin = line * next;
      let sum = 0;
      for (let at = -before; at < square - before; at += 1) sum += from[begin + clamped(at, length - 1) * take];
      for (let at = 0; at < length; at += 1) {
        out[begin + at * take] = sum / square;
        sum += from[begin + clamped(at + square - before, length - 1) * take] - from[begin + clamped(at - before, length - 1) * take];
      }
    }
    return out;
  };
  return run(run(layer, width, height, 1, width), height, width, width, 1);
};

/** The face in the frame as a carry has it, made smaller first so that no pixel is passed over. */
const framed = (picture: Greys, smaller: Map<number, Greys>, carry: Carry): Greys => {
  const size = Math.hypot(carry.a, carry.b);
  let [from, way] = [picture, carry];
  if (size < 0.8) {
    // Whole steps, so that one made for one round does for the next.
    const share = Math.min(1, 2 ** (Math.ceil(Math.log2(size * 1.2) * 4) / 4));
    let small = smaller.get(share);
    if (!small) {
      small = resized(picture, Math.max(8, Math.round(picture.width * share)), Math.max(8, Math.round(picture.height * share)));
      smaller.set(share, small);
    }
    const by = picture.width / small.width;
    from = small;
    way = { a: carry.a * by, b: carry.b * by, x: carry.x, y: carry.y };
  }
  const home = back(way);
  const data = new Float32Array(FRAME * FRAME);
  for (let y = 0; y < FRAME; y += 1) for (let x = 0; x < FRAME; x += 1) {
    const [px, py] = carried(home, x, y);
    data[y * FRAME + x] = between(from, px, py);
  }
  return { width: FRAME, height: FRAME, data };
};

/** How edges run round every point: the numbers a round goes by. */
const seenRound = (face: Greys, points: Float32Array, cell: number): Float32Array => {
  const [size, edges] = [FRAME * FRAME, edgesOf(face)];
  const layers = Array.from({ length: WAYS }, (_, way): Greys => ({ width: FRAME, height: FRAME, data: blurred(edges.subarray(way * size, (way + 1) * size), FRAME, FRAME, cell) }));
  const each = ROUND * ROUND * WAYS;
  const out = new Float32Array((points.length / 2) * each);
  for (let point = 0; point * 2 < points.length; point += 1) {
    let all = 2;
    for (let part = 0; part < ROUND * ROUND; part += 1) {
      const [x, y] = [points[point * 2] + ((part % ROUND) - 1) * cell, points[point * 2 + 1] + (Math.floor(part / ROUND) - 1) * cell];
      for (let way = 0; way < WAYS; way += 1) {
        const value = between(layers[way], x, y);
        out[point * each + part * WAYS + way] = value;
        all += value * value;
      }
    }
    const by = 1 / Math.sqrt(all);
    for (let at = point * each; at < (point + 1) * each; at += 1) out[at] *= by;
  }
  return out;
};

/** Where a face may be: the middle of the window on it, how large that is, how far it is tilted, and how like a face it is. */
interface Likely { x: number; y: number; size: number; tilt: number; like: number }

const likelyPlaces = (picture: Greys, model: FinderModel): Likely[] => {
  const found: Likely[] = [];
  const { width, height } = picture;
  const [mx, my] = [width / 2, height / 2];
  for (const tilt of TILTS) {
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
    // The photo turned the other way, so that a tilted head is upright in it.
    const upright: Carry = { a: cos, b: sin, x: mx - (cos * mx - sin * my), y: my - (sin * mx + cos * my) };
    let turned = picture;
    if (tilt) {
      const data = new Float32Array(width * height);
      for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data[y * width + x] = between(picture, ...carried(upright, x, y));
      turned = { width, height, data };
    }
    for (let share = WINDOW / (Math.min(width, height) * LEAST_FACE); Math.min(width, height) * share >= WINDOW; share /= GROW) {
      if (share > 1.2) continue;
      const small = resized(turned, Math.round(width * share), Math.round(height * share));
      const [size, edges] = [small.width * small.height, edgesOf(small)];
      const [columns, rows] = [Math.ceil(small.width / STEP), Math.ceil(small.height / STEP)];
      const cells = new Float32Array(columns * rows * WAYS);
      const strength = new Float32Array(columns * rows);
      for (let way = 0; way < WAYS; way += 1) {
        const layer = blurred(edges.subarray(way * size, (way + 1) * size), small.width, small.height, CELL);
        for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
          const value = layer[row * STEP * small.width + column * STEP];
          cells[(row * columns + column) * WAYS + way] = value;
          strength[row * columns + column] += value * value;
        }
      }
      const near = blurred(strength, columns, rows, 5);
      for (let cell = 0; cell < near.length; cell += 1) for (let way = 0; way < WAYS; way += 1) cells[cell * WAYS + way] /= Math.sqrt(near[cell] + 1);
      const reach = (CELLS * CELL) / STEP;
      for (let row = 0; row + reach <= rows; row += 1) for (let column = 0; column + reach <= columns; column += 1) {
        let like = model.like[model.like.length - 1];
        for (let down = 0; down < CELLS; down += 1) for (let along = 0; along < CELLS; along += 1) {
          const [cell, weight] = [((row + down * (CELL / STEP)) * columns + column + along * (CELL / STEP)) * WAYS, (down * CELLS + along) * WAYS];
          for (let way = 0; way < WAYS; way += 1) like += cells[cell + way] * model.like[weight + way];
        }
        if (like < LEAST_LIKE) continue;
        const [x, y] = carried(upright, (column * STEP + WINDOW / 2) / share, (row * STEP + WINDOW / 2) / share);
        found.push({ x, y, size: WINDOW / share, tilt, like });
      }
    }
  }
  // Of windows on the same thing the likeliest stands for them all, and the more there are the surer.
  found.sort((a, b) => b.like - a.like);
  const kept: Likely[] = [];
  for (const one of found) {
    const same = kept.find((other) => Math.hypot(other.x - one.x, other.y - one.y) < other.size * 0.3 && Math.abs(Math.log(other.size / one.size)) < 0.5);
    if (same) same.like += one.like * 0.05;
    else if (kept.length < LOOKED_AT * 2) kept.push({ ...one });
  }
  return kept.sort((a, b) => b.like - a.like).slice(0, LOOKED_AT);
};

/** Lays an average face down where a guess has it and lets every round move it. */
const settled = (picture: Greys, smaller: Map<number, Greys>, model: FinderModel, guess: Float32Array): Float32Array => {
  let points = guess;
  for (const { cell, seen, added, many, moves } of model.rounds) {
    const carry = carryOf(points, model.mean);
    const inFrame = allCarried(carry, points);
    const numbers = seenRound(framed(picture, smaller, carry), inFrame, cell);
    for (let way = 0; way < many; way += 1) {
      let amount = added[way];
      for (let at = 0; at < numbers.length; at += 1) amount += numbers[at] * seen[way * numbers.length + at];
      for (let at = 0; at < inFrame.length; at += 1) inFrame[at] += amount * moves[way * inFrame.length + at];
    }
    points = allCarried(back(carry), inFrame);
  }
  return points;
};

/** Where an average face lies with the window it is found in at a place. */
const laidDown = ({ mean }: FinderModel, { x, y, size, tilt }: Pick<Likely, 'x' | 'y' | 'size' | 'tilt'>): Float32Array => {
  // The window is half the frame, as wide.
  const by = size / FRAME;
  const [a, b] = [Math.cos(tilt) * by, Math.sin(tilt) * by];
  return allCarried({ a, b, x: x - (a - b) * (FRAME / 2), y: y - (b + a) * (FRAME / 2) }, mean);
};

const markedBy = ({ ids }: FinderModel, points: Float32Array): Marked => Object.fromEntries(ids.map((id, at): [string, Spot] => [id, [points[at * 2], points[at * 2 + 1]]]));

/** Begun a little to all sides, a face comes out the same each time; what is none does not. */
const NUDGES = [[0, 0, 1], [0.07, 0.03, 1.08], [-0.07, 0.04, 0.93], [0.02, -0.08, 1.02]] as const;
/** How much coming out apart, as a share of the window, takes from how like a face it is, and how much of that must be left. */
const [APART, LEAST_SURE] = [300, 1];

/** Lets the page go on between two pieces of work. */
const pause = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/** The places of the likeliest face on a photo, or null if there is none to be found. */
export const findFace = async (picture: Greys, model: FinderModel): Promise<Marked | null> => {
  const smaller = new Map<number, Greys>();
  let best: { points: Float32Array; good: number } | null = null;
  for (const likely of likelyPlaces(picture, model)) {
    await pause();
    const tries = NUDGES.map(([x, y, by]) => settled(picture, smaller, model, laidDown(model, { ...likely, x: likely.x + x * likely.size, y: likely.y + y * likely.size, size: likely.size * by })));
    const points = tries[0].map((_, at) => tries.reduce((sum, one) => sum + one[at], 0) / tries.length);
    const apart = tries.reduce((sum, one) => sum + one.reduce((far, value, at) => far + Math.abs(value - points[at]), 0) / points.length, 0) / tries.length / likely.size;
    const good = likely.like - apart * APART;
    if (good > (best?.good ?? LEAST_SURE)) best = { points, good };
  }
  return best && markedBy(model, best.points);
};

/** The places of a face whose eyes and mouth are known: the middle of the eye on the photo's left, of the other, and of the mouth. */
export const findFrom = (picture: Greys, model: FinderModel, [left, right, mouth]: readonly [Spot, Spot, Spot]): Marked => {
  const middleOf = (points: Float32Array, ids: readonly string[]): Spot => {
    const at = ids.map((id) => model.ids.indexOf(id));
    return [at.reduce((sum, one) => sum + points[one * 2], 0) / at.length, at.reduce((sum, one) => sum + points[one * 2 + 1], 0) / at.length];
  };
  // The person's right eye is on the left of a photo of them.
  const known = [
    { middle: ['eye-in-r', 'eye-out-r'], of: /^(eye|lid).*-r$/, spot: left },
    { middle: ['eye-in-l', 'eye-out-l'], of: /^(eye|lid).*-l$/, spot: right },
    { middle: ['lip-over', 'lip-under'], of: /^(lip|mouth)/, spot: mouth },
  ];
  const carry = carryOf(Float32Array.from(known.flatMap(({ middle }) => middleOf(model.mean, middle))), Float32Array.from([...left, ...right, ...mouth]));
  const points = settled(picture, new Map(), model, allCarried(carry, model.mean));
  // What was said to be there is there, whatever glasses or a beard looked like.
  for (const { middle, of, spot } of known) {
    const now = middleOf(points, middle);
    model.ids.forEach((id, at) => {
      if (!of.test(id)) return;
      points[at * 2] += spot[0] - now[0];
      points[at * 2 + 1] += spot[1] - now[1];
    });
  }
  return markedBy(model, points);
};

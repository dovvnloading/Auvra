import { fitItem, offsetScales } from './fit';
import { clearOf, cutWhere, lowestOf } from './hairCut';
import { movedHair } from './hairOver';
import type { CharacterKit, KitClearance, KitItem } from './kit';
import { mix } from './scalp';
import { cross, dot, minus, readAt, unit, type Vector } from './vectors';

/**
 * Puts hair under the hat worn on it. A hat sits closer on the head than any hair, so what is in its crown is left out,
 * as nobody sees it. What comes out from under it lies on the scalp there, and widens again below that bit by bit.
 * Places are measured from the middle of the head: which way round, how far up, and how far out. Lengths are decimetres.
 */

const WAYS = 72;
/** How many heights there are, from this far below level to right overhead. */
const HEIGHTS = 50;
const LOWEST = -Math.PI / 3;
/** A hat is so much wider all round over hair. */
const HAIR_UNDER = 0.05;
/** Hair stays so far under a hat's brim, or at the least where it is close, and so far off the scalp. */
const UNDER_BRIM = 0.11;
const LEAST = 0.03;
const OFF_SCALP = 0.05;
/** Where there is no room for that, sheets of hair lie this far off the scalp up to so many heights below the edge. */
const FLAT = 0.03;
const CUT_BELOW = 0.8;
/** The side of a hat's crown is at this height for sure. From there it goes on down for as long as it is not this much farther out one height lower, where the brim begins. */
const CROWN = 24;
const BRIM = 0.05;
/** An edge is the middle one of those of so many ways to each side. */
const BESIDE = 4;
/** How much farther out than one height above it hair may be, below a hat's edge. */
const WIDENS = 0.07;
/** Hair stands off the scalp from the first height below the edge where it has room under the brim, or this many below it. Its locks stand so far off its sheets there, and for each height below that. */
const LOWEST_CUT = 4;
const STANDS = [0.003, 0.012] as const;

const heightOf = (up: number, far: number): number => ((Math.atan2(up, far) - LOWEST) / (Math.PI / 2 - LOWEST)) * (HEIGHTS - 1);
const wayOf = (x: number, z: number): number => ((Math.atan2(x, z) / (Math.PI * 2) + 1) % 1) * WAYS;

/** How far from a middle some triangles are every way, at the nearest, Infinity where none are; and which triangle that is. */
const farEveryWay = (middle: Vector, places: ArrayLike<number>, corners: ArrayLike<number>, triangles: ArrayLike<number>): { far: Float32Array; nearest: Int32Array } => {
  const out = new Float32Array(WAYS * HEIGHTS).fill(Infinity);
  const nearest = new Int32Array(WAYS * HEIGHTS).fill(-1);
  for (let at = 0; at < triangles.length; at += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => minus(readAt(places, corners[triangles[at + corner]] * 3), middle));
    const along = [a, b, c].map(([x, , z]) => wayOf(x, z));
    const up = [a, b, c].map(([x, y, z]) => heightOf(y, Math.hypot(x, z)));
    // Over the pole, or once round, any way may meet it.
    const round = Math.max(...along) - Math.min(...along) > WAYS / 2;
    const above = Math.max(...up) > HEIGHTS - 4;
    const [first, last] = above ? [0, WAYS - 1] : round
      ? [Math.floor(Math.min(...along.map((way) => (way < WAYS / 2 ? way + WAYS : way)))), Math.ceil(Math.max(...along.map((way) => (way < WAYS / 2 ? way + WAYS : way))))]
      : [Math.floor(Math.min(...along)), Math.ceil(Math.max(...along))];
    const [low, high] = [Math.max(0, Math.floor(Math.min(...up)) - 1), Math.min(HEIGHTS - 1, Math.ceil(Math.max(...up)) + 1)];
    const [ux, uy, uz] = minus(b, a);
    const [vx, vy, vz] = minus(c, a);
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const plane = nx * a[0] + ny * a[1] + nz * a[2];
    for (let step = first; step <= last; step += 1) {
      const angle = (step / WAYS) * Math.PI * 2;
      for (let height = low; height <= high; height += 1) {
        const rise = LOWEST + (height / (HEIGHTS - 1)) * (Math.PI / 2 - LOWEST);
        const way: Vector = [Math.sin(angle) * Math.cos(rise), Math.sin(rise), Math.cos(angle) * Math.cos(rise)];
        const leaning = nx * way[0] + ny * way[1] + nz * way[2];
        if (Math.abs(leaning) < 1e-9) continue;
        const far = plane / leaning;
        if (far <= 0.05) continue;
        const [px, py, pz] = [way[0] * far - a[0], way[1] * far - a[1], way[2] * far - a[2]];
        const square = nx * nx + ny * ny + nz * nz;
        const v = ((uy * pz - uz * py) * nx + (uz * px - ux * pz) * ny + (ux * py - uy * px) * nz) / square;
        const u = ((py * vz - pz * vy) * nx + (pz * vx - px * vz) * ny + (px * vy - py * vx) * nz) / square;
        if (u < -0.02 || v < -0.02 || u + v > 1.02) continue;
        const cell = (step % WAYS) * HEIGHTS + height;
        if (far >= out[cell]) continue;
        out[cell] = far;
        nearest[cell] = at;
      }
    }
  }
  return { far: out, nearest };
};

const read = (values: Float32Array, way: number, height: number): number => {
  const [column, row] = [Math.floor(way), Math.max(0, Math.min(HEIGHTS - 2, Math.floor(height)))];
  const [across, up] = [way - column, Math.max(0, Math.min(1, height - row))];
  const at = (side: number, step: number) => values[((column + side) % WAYS) * HEIGHTS + row + step];
  return mix(mix(at(0, 0), at(0, 1), up), mix(at(1, 0), at(1, 1), up), across);
};

/** Hair grown from its roots, without the whole tufts that are over the line where there is room for them, and with braids and locs from there on. */
const outOfCrown = (hair: KitItem, below: Float32Array): KitItem => {
  const { corners, triangles } = hair.surface;
  const under = lowestOf(hair.surface, Float32Array.from({ length: below.length * 3 }, (_, at) => below[Math.floor(at / 3)]), hair.vertexCount);
  for (const { first, sides, places } of hair.grown?.cords ?? []) under.set(below.subarray(first, first + sides * places.length), first);
  const seen = triangles.filter((_, at) => [0, 1, 2].every((corner) => under[corners[triangles[at - (at % 3) + corner]]] > 0));
  return { ...hair, surface: { ...hair.surface, triangles: seen } };
};

/** Sheets of hair cut along the edge of the crown, with locks that stay under the brim; `below` is how far places are under the line where there is room, `underEdge` how far under the edge. */
const cutSheets = (hair: KitItem, positions: Float32Array, below: (places: Float32Array) => Float32Array, underEdge: (places: Float32Array) => Float32Array): KitItem => {
  const places = fitItem(hair, positions);
  const under = underEdge(places).map((heights) => heights - CUT_BELOW);
  const sheets = cutWhere(hair, places, under, false);
  const lidded = below(fitItem(sheets, positions)).map((heights) => (heights > 0 ? STANDS[0] + STANDS[1] * heights : Math.min(heights, -STANDS[0]) * STANDS[1]));
  const from = hair.laidFrom;
  return { ...sheets, laidFrom: { ...(from ? cutWhere(from, fitItem(from, positions), under, false) : sheets), lidded } };
};

/** Pairs each place that has the hat over or round it with the parts of the hat there, to stay as far on its side of those as it is, or as far as all hair does. A hat is round, so that holds beside each part too. */
const keptUnder = ({ surface: { corners, triangles } }: KitItem, places: Float32Array, nearest: Int32Array, middle: Vector, strands: Float32Array): KitClearance => {
  const [vertices, round, gaps]: [number[], number[], number[]] = [[], [], []];
  for (let vertex = 0; vertex < strands.length / 3; vertex += 1) {
    const place = readAt(strands, vertex * 3);
    const [x, y, z] = minus(place, middle);
    const [way, height] = [Math.round(wayOf(x, z)), Math.round(heightOf(y, Math.hypot(x, z)))];
    const near = new Set<number>();
    for (let up = Math.max(0, height - 1); up <= Math.min(HEIGHTS - 1, height + 1); up += 1) {
      for (const beside of [WAYS - 1, 0, 1]) near.add(nearest[((way + beside) % WAYS) * HEIGHTS + up]);
    }
    for (const triangle of near) {
      if (triangle < 0) continue;
      const three = [0, 1, 2].map((corner) => corners[triangles[triangle + corner]]);
      const [a, b, c] = three.map((corner) => readAt(places, corner * 3));
      let facing = unit(cross(minus(b, a), minus(c, a)));
      if (dot(facing, minus(middle, a)) < 0) {
        three.reverse();
        facing = [-facing[0], -facing[1], -facing[2]];
      }
      const gap = dot(minus(place, a), facing);
      vertices.push(vertex);
      round.push(...three);
      gaps.push(Math.abs(gap) < LEAST ? LEAST : Math.min(UNDER_BRIM, gap));
    }
  }
  return {
    vertices: Uint32Array.from(vertices), corners: Uint32Array.from(round),
    weights: Float32Array.from(round, (_, at) => Number(at % 3 === 0)), gaps: Float32Array.from(gaps),
  };
};

/** The middle of the head at about the height of a hat's band. */
const middleOf = (places: Float32Array): Vector => {
  const box = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (let at = 0; at < places.length; at += 1) {
    const axis = at % 3;
    box[axis * 2] = Math.min(box[axis * 2], places[at]);
    box[axis * 2 + 1] = Math.max(box[axis * 2 + 1], places[at]);
  }
  return [(box[0] + box[1]) / 2, mix(box[2], box[3], 0.42), (box[4] + box[5]) / 2];
};

const widened = new WeakMap<KitItem, KitItem>();
/** A hat as it is worn over hair: a little wider, as it does not sit on the skin then. */
export const overHair = (kit: CharacterKit, hat: KitItem): KitItem => {
  const before = widened.get(hat);
  if (before) return before;
  const places = fitItem(hat, kit.basePositions);
  const scales = offsetScales(hat, kit.basePositions);
  const middle = middleOf(places);
  const anchorOffsets = Float32Array.from(hat.anchorOffsets);
  for (let vertex = 0; vertex < hat.vertexCount; vertex += 1) {
    const [x, , z] = minus(readAt(places, vertex * 3), middle);
    const by = HAIR_UNDER / Math.max(HAIR_UNDER, Math.hypot(x, z));
    anchorOffsets[vertex * 3] += (x * by) / (scales[0] || 1);
    anchorOffsets[vertex * 3 + 2] += (z * by) / (scales[2] || 1);
  }
  const item = { ...hat, anchorOffsets };
  widened.set(hat, item);
  return item;
};

const pressed = new WeakMap<KitItem, { hat: KitItem; item: KitItem }>();

/** Hair as it is under a hat; both go with the head, whatever its shape, as they do on the kit's own. */
export const underHat = (kit: CharacterKit, hair: KitItem, hat: KitItem): KitItem => {
  const before = pressed.get(hair);
  if (before?.hat === hat) return before.item;
  const positions = kit.basePositions;
  const places = fitItem(hat, positions);
  const middle = middleOf(places);
  const { far: room, nearest } = farEveryWay(middle, places, hat.surface.corners, hat.surface.triangles);
  const { far: scalp } = farEveryWay(middle, positions, kit.body.corners, kit.body.triangles);
  const found = new Float32Array(WAYS);
  for (let way = 0; way < WAYS; way += 1) {
    let edge = CROWN;
    while (edge < HEIGHTS - 1 && !Number.isFinite(room[way * HEIGHTS + edge])) edge += 1;
    while (edge > 0 && room[way * HEIGHTS + edge - 1] < room[way * HEIGHTS + edge] + BRIM) edge -= 1;
    found[way] = edge;
  }
  // The brim is seen edge on here and there, where the crown seems to go on; those on both sides know better.
  const edges = found.map((_, way) => Array.from({ length: BESIDE * 2 + 1 }, (_, step) => found[(way + step - BESIDE + WAYS) % WAYS]).sort((a, b) => a - b)[BESIDE]);
  const starts = edges.map((edge, way) => {
    let height = edge - 1;
    while (height > Math.max(0, edge - LOWEST_CUT) && room[way * HEIGHTS + height] < scalp[way * HEIGHTS + height] + OFF_SCALP + UNDER_BRIM) height -= 1;
    return height;
  });
  for (let way = 0; way < WAYS; way += 1) {
    for (let height = HEIGHTS - 1; height >= 0; height -= 1) {
      const cell = way * HEIGHTS + height;
      const most = height > starts[way] ? scalp[cell] + FLAT + UNDER_BRIM : height === starts[way] ? scalp[cell] + OFF_SCALP + UNDER_BRIM : room[cell + 1] + WIDENS;
      room[cell] = Math.min(room[cell], most);
    }
  }
  /** How many heights a place is below a line round the head. */
  const under = (line: Float32Array, [x, y, z]: Vector): number => {
    const way = wayOf(x, z);
    const [left, right] = [Math.floor(way) % WAYS, Math.ceil(way) % WAYS];
    return mix(line[left], line[right], way - Math.floor(way)) - heightOf(y, Math.hypot(x, z));
  };
  const allUnder = (line: Float32Array) => (of: Float32Array): Float32Array => Float32Array.from({ length: of.length / 3 }, (_, vertex) => under(line, minus(readAt(of, vertex * 3), middle)));
  const left = hair.grown ? outOfCrown(hair, allUnder(starts)(fitItem(hair, positions))) : cutSheets(hair, positions, allUnder(starts), allUnder(edges));
  const loose = Array.from({ length: left.vertexCount }, (_, vertex) => vertex);
  const moved = movedHair(left, positions, fitItem(left, positions), (place, vertex, thick) => {
    const [x, y, z] = minus(place, middle);
    const far = Math.hypot(x, y, z);
    if (far < 0.05) return place;
    const [way, height] = [wayOf(x, z), heightOf(y, Math.hypot(x, z))];
    if (height < 0) return place;
    const most = Math.min(far, read(room, way, height) - UNDER_BRIM - thick);
    const least = read(scalp, way, height) + (under(starts, [x, y, z]) > 0 ? OFF_SCALP : FLAT);
    // Tufts that reach over the line may as well go into the head there.
    const to = hair.grown && under(starts, [x, y, z]) < 0 ? most : Math.max(most, Math.min(far, least));
    if (!(to < far)) return place;
    loose[vertex] = -1;
    return [middle[0] + (x / far) * to, middle[1] + (y / far) * to, middle[2] + (z / far) * to];
  });
  // Nor is what is pressed kept as far off the skin as it was.
  const item: KitItem = { ...moved, offSkin: clearOf(moved.offSkin, loose), underHat: { hat, pairs: keptUnder(hat, places, nearest, middle, fitItem(moved, positions)) } };
  pressed.set(hair, { hat, item });
  return item;
};

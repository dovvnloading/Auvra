import { fitItem, offsetScales } from './fit';
import { lowestOf } from './hairCut';
import type { CharacterKit, GrownHair, HairCord, KitItem } from './kit';
import { mix, smooth } from './scalp';
import { jointsOf } from './tailor/bodyMap';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Lays hair over what stands off the neck: a scarf, a hood down the back, a collar. What reaches past the lower edge of
 * that falls over it, and what ends higher stays inside it. Places are measured about the neck: which way, how far out
 * and how high. Lengths are decimetres.
 *
 * Hair all round the head is spread by what is under it, a plait or a tail goes off it as one, and braids and locs bend
 * over it, as long and as round as they were.
 */

const WAYS = 72;
const LEVEL = 0.1;
/** Hair lies so far off what it falls over: sheets of it farther, as they are to stay off it while the head turns. */
const [CLEAR, SHEETS_CLEAR] = [0.07, 0.18];
/** It begins to rise so far above that, and is back where it was so far below. */
const ABOVE = 0.6;
const BELOW = 1.7;
/** Hair is straight for so many ways round and levels at a time: over a bulge it goes as far out as that is anywhere near. */
const STRAIGHT = [4, 4] as const;
/** How much of its thickness hair keeps where it lies on something. */
const PRESSED = 0.6;

const wayOf = (x: number, z: number): number => ((Math.atan2(x, z) / (Math.PI * 2) + 1) % 1) * WAYS;

/** Evens out a value for each way round, and each level where there are several. */
const evenRound = (values: Float32Array, levels: number, times: number): void => {
  for (let time = 0; time < times; time += 1) {
    const before = values.slice();
    for (let at = 0; at < values.length; at += 1) {
      const [left, right] = [(at + levels) % values.length, (at - levels + values.length) % values.length];
      values[at] = (before[left] + before[at] * 2 + before[right]) / 4;
    }
  }
};
/** Gives ways round, or cells, that have no value the one of their neighbours. */
const filled = (values: Float32Array, levels: number): Float32Array => {
  for (let round = 0, gaps = true; gaps && round < WAYS; round += 1) {
    gaps = false;
    const before = values.slice();
    for (let at = 0; at < values.length; at += 1) {
      if (Number.isFinite(before[at])) continue;
      const level = at % levels;
      const beside = [before[(at + levels) % values.length], before[(at - levels + values.length) % values.length], ...(level ? [before[at - 1]] : []), ...(level < levels - 1 ? [before[at + 1]] : [])].filter(Number.isFinite);
      if (beside.length) values[at] = beside.reduce((sum, value) => sum + value, 0) / beside.length;
      else gaps = true;
    }
  }
  return values;
};
/** A value between those of the ways and levels round a place. */
const read = (values: Float32Array, levels: number, way: number, level: number): number => {
  const [column, row] = [Math.floor(way - 0.5), Math.max(0, Math.min(levels - 1, level))];
  const [across, low] = [way - 0.5 - column, Math.min(levels - 1, Math.floor(row))];
  const [here, beside] = [((column + WAYS) % WAYS) * levels, ((column + 1) % WAYS) * levels];
  const high = Math.min(levels - 1, low + 1);
  const up = row - low;
  return (values[here + low] * (1 - up) + values[here + high] * up) * (1 - across) + (values[beside + low] * (1 - up) + values[beside + high] * up) * across;
};

/** A place turned as one direction is turned to another. */
const turned = (place: Vector, from: Vector, to: Vector): Vector => {
  const [axis, along] = [cross(from, to), dot(from, to)];
  if (along < -0.999) return place;
  return plus(plus(place, cross(axis, place)), cross(axis, cross(axis, place)), 1 / (1 + along));
};
const wayAt = (path: readonly Vector[], at: number): Vector => unit(minus(path[Math.min(path.length - 1, at + 1)], path[Math.max(0, at - 1)]));

/** A cord's points when they have moved, each as far down it as it was. */
const asLong = (before: readonly Vector[], moved: readonly Vector[]): Vector[] => {
  let [step, start, far] = [1, 0, 0];
  return moved.map((_, at) => {
    if (!at) return moved[0];
    far += Math.hypot(...minus(before[at], before[at - 1]));
    let long = Math.hypot(...minus(moved[step], moved[step - 1]));
    while (step < moved.length - 1 && start + long < far) {
      start += long;
      step += 1;
      long = Math.hypot(...minus(moved[step], moved[step - 1]));
    }
    return plus(moved[step - 1], minus(moved[step], moved[step - 1]), long ? (far - start) / long : 0);
  });
};

const laid = new WeakMap<KitItem, { over: readonly KitItem[]; item: KitItem }>();

/** Hair as it lies over the clothes worn with it, on a body whose kit vertices are at `positions`. */
export const laidOver = (kit: CharacterKit, hair: KitItem, clothes: readonly KitItem[], positions: Float32Array): KitItem => {
  const over = clothes.filter(({ standsOff }) => standsOff);
  if (!over.length) return hair;
  const before = laid.get(hair);
  if (before && before.over.length === over.length && before.over.every((item, at) => item === over[at])) return before.item;
  const item = layOver(kit, hair, over, positions);
  laid.set(hair, { over, item });
  return item;
};

const layOver = (kit: CharacterKit, hair: KitItem, over: readonly KitItem[], positions: Float32Array): KitItem => {
  const middle = jointsOf(kit, positions).neck[2];
  const strands = fitItem(hair, positions);
  const [top, bottom] = [new Float32Array(WAYS).fill(-Infinity), new Float32Array(WAYS).fill(Infinity)];
  const cloth = over.map((item) => fitItem(item, positions).subarray(item.standsOff![0] * 3, item.standsOff![1] * 3));
  let [low, high] = [Infinity, -Infinity];
  for (const places of cloth) {
    for (let at = 0; at < places.length; at += 3) {
      const way = Math.floor(wayOf(places[at], places[at + 2] - middle)) % WAYS;
      top[way] = Math.max(top[way], places[at + 1]);
      bottom[way] = Math.min(bottom[way], places[at + 1]);
      low = Math.min(low, places[at + 1]);
      high = Math.max(high, places[at + 1]);
    }
  }
  const from = low - BELOW;
  const levels = Math.ceil((high + ABOVE - from) / LEVEL) + 1;
  const levelOf = (y: number) => (y - from) / LEVEL;
  for (const edge of [top, bottom]) evenRound(filled(edge, 1), 1, 3);

  // How far out what it lies on is, at each height or anywhere above it: hair hangs down from there.
  const out = new Float32Array(WAYS * levels).fill(-Infinity);
  const inner = new Float32Array(WAYS * levels).fill(Infinity);
  for (const places of cloth) {
    for (let at = 0; at < places.length; at += 3) {
      const [x, z] = [places[at], places[at + 2] - middle];
      const cell = (Math.floor(wayOf(x, z)) % WAYS) * levels + Math.round(levelOf(places[at + 1]));
      out[cell] = Math.max(out[cell], Math.hypot(x, z));
      inner[cell] = Math.min(inner[cell], Math.hypot(x, z));
    }
  }
  for (let way = 0; way < WAYS; way += 1) {
    let most = -Infinity;
    for (let level = levels - 1; level >= 0; level -= 1) out[way * levels + level] = most = Math.max(most, out[way * levels + level]);
    // Above it, as far out as its upper edge.
    let edge = levels - 1;
    while (edge > 0 && !Number.isFinite(out[way * levels + edge])) edge -= 1;
    for (let level = edge + 1; level < levels; level += 1) out[way * levels + level] = out[way * levels + edge];
  }
  const farthest = filled(out, levels).slice();
  for (let cell = 0; cell < out.length; cell += 1) {
    const [way, level] = [Math.floor(cell / levels), cell % levels];
    for (let across = -STRAIGHT[0]; across <= STRAIGHT[0]; across += 1) {
      for (let up = -STRAIGHT[1]; up <= STRAIGHT[1]; up += 1) {
        const other = Math.max(0, Math.min(levels - 1, level + up));
        out[cell] = Math.max(out[cell], farthest[((way + across + WAYS) % WAYS) * levels + other]);
      }
    }
  }
  evenRound(out, levels, 4);
  filled(inner, levels);

  /** How much of a piece of hair that reaches down to `lowest` falls over what is there. */
  const falls = (way: number, lowest: number): number => {
    const [high, low] = [read(top, 1, way, 0), read(bottom, 1, way, 0)];
    return 1 - smooth(low - 0.1, low + 0.45 * (high - low), lowest);
  };
  const lowest = lowestOf(hair.surface, strands, hair.vertexCount);
  /** Whether a vertex is hair that falls over it, at a height where there is something to fall over. */
  const falling = (vertex: number): boolean => {
    const level = Math.round(levelOf(strands[vertex * 3 + 1]));
    return level >= 0 && level < levels && falls(wayOf(strands[vertex * 3], strands[vertex * 3 + 2] - middle), lowest[vertex]) >= 0.5;
  };
  // How far in the innermost of what falls over it is; and which way from the neck all of that is, if it is any one way.
  const near = new Float32Array(WAYS * levels).fill(Infinity);
  const all = [0, 0, 0];
  for (let vertex = 0; vertex < hair.vertexCount; vertex += 1) {
    if (!falling(vertex)) continue;
    const [x, y, z] = [strands[vertex * 3], strands[vertex * 3 + 1], strands[vertex * 3 + 2] - middle];
    const far = Math.hypot(x, z);
    const cell = (Math.floor(wayOf(x, z)) % WAYS) * levels + Math.round(levelOf(y));
    near[cell] = Math.min(near[cell], far);
    [x / (far || 1), z / (far || 1), 1].forEach((value, at) => { all[at] += value; });
  }
  if (all[2]) evenRound(filled(near, levels), levels, 3);
  const together = Math.hypot(all[0], all[1]);
  const asOne = all[2] ? smooth(0.8, 0.93, together / all[2]) : 0;
  const [towardX, towardZ] = [all[0] / (together || 1), all[1] / (together || 1)];
  // The same for hair that goes off it as one: how far in and out that way it is at each level, and what it lies on.
  const [nearest, under] = [new Float32Array(levels).fill(Infinity), new Float32Array(levels).fill(-Infinity)];
  if (asOne) {
    for (let vertex = 0; vertex < hair.vertexCount; vertex += 1) {
      if (!falling(vertex)) continue;
      const [x, y, z] = [strands[vertex * 3], strands[vertex * 3 + 1], strands[vertex * 3 + 2] - middle];
      const level = Math.round(levelOf(y));
      nearest[level] = Math.min(nearest[level], x * towardX + z * towardZ);
    }
    for (let level = 0; level < levels; level += 1) {
      for (let way = 0; way < WAYS; way += 1) {
        const angle = ((way + 0.5) / WAYS) * Math.PI * 2;
        const along = Math.sin(angle) * towardX + Math.cos(angle) * towardZ;
        if (along > 0.7) under[level] = Math.max(under[level], out[way * levels + level] * along);
      }
    }
    for (let level = levels - 2; level >= 0; level -= 1) if (!Number.isFinite(nearest[level])) nearest[level] = nearest[level + 1];
    for (let level = 1; level < levels; level += 1) if (!Number.isFinite(nearest[level])) nearest[level] = nearest[level - 1];
  }
  const line = (values: Float32Array, level: number): number => {
    const low = Math.max(0, Math.min(levels - 1, Math.floor(level)));
    const high = Math.min(levels - 1, low + 1);
    return mix(values[low], values[high], Math.max(0, Math.min(1, level - low)));
  };

  const [pressed, clear] = hair.grown ? [1, CLEAR] : [PRESSED, SHEETS_CLEAR];
  const inside = over.some(({ covers }) => covers?.round);
  /** Where a place in the hair goes, of a piece that reaches down to `ends`. */
  const goes = (place: Vector, ends: number): Vector => {
    const [x, y, z] = [place[0], place[1], place[2] - middle];
    if (y < from || y > high + ABOVE) return place;
    const [way, level, far] = [wayOf(x, z), levelOf(y), Math.hypot(x, z)];
    const [upper, lower] = [read(top, 1, way, 0), read(bottom, 1, way, 0)];
    const share = (1 - smooth(0.1, ABOVE, y - upper)) * (1 - smooth(0, BELOW, lower - y));
    if (share <= 0 || far < 0.05) return place;
    const own = falls(way, ends);
    const rises = Math.max(0, read(out, levels, way, level) + clear + pressed * Math.max(0, far - read(near, levels, way, level)) - far);
    const stays = inside && y > lower ? Math.min(0, read(inner, levels, way, level) - 0.02 - far) * (1 - smooth(0, 0.15, y - upper)) : 0;
    const by = own * share * rises * (1 - asOne) + (1 - own) * stays;
    const as = asOne && own * share * asOne * Math.max(0, line(under, level) + clear - line(nearest, level));
    return [place[0] + (x / far) * by + towardX * as, y, place[2] + (z / far) * by + towardZ * as];
  };

  return movedHair(hair, positions, strands, (place, vertex) => goes(place, lowest[vertex]));
};

/**
 * Hair whose places, `strands` on a body at `positions`, go where they are told to: braids, locs and plaits as cords, as
 * long and as round as they were. `goes` gives back the same place for what stays; of a cord it is asked with its first
 * vertex, and how thick it is there.
 */
export const movedHair = (hair: KitItem, positions: Float32Array, strands: Float32Array, goes: (place: Vector, vertex: number, thick: number) => Vector): KitItem => {
  const scales = offsetScales(hair, positions);
  const anchorOffsets = Float32Array.from(hair.anchorOffsets);
  const normals = hair.grown && Float32Array.from(hair.grown.normals);
  let moved = false;
  const put = (vertex: number, to: Vector): void => {
    for (let axis = 0; axis < 3; axis += 1) {
      const by = to[axis] - strands[vertex * 3 + axis];
      if (by) moved = true;
      anchorOffsets[vertex * 3 + axis] += by / (scales[axis] || 1);
    }
  };
  const inCords = new Uint8Array(hair.vertexCount);
  const cords = hair.grown?.cords.map((cord): HairCord => {
    const { first, sides, places } = cord;
    const centres = places.map((_, ring) => {
      let sum: Vector = [0, 0, 0];
      for (let side = 0; side < sides; side += 1) sum = plus(sum, readAt(strands, (first + ring * sides + side) * 3), 1 / sides);
      return sum;
    });
    inCords.fill(1, first, first + places.length * sides);
    const path = centres.map((centre, ring) => goes(centre, first, Math.hypot(...minus(readAt(strands, (first + ring * sides) * 3), centre))));
    if (path.every((place, ring) => place === centres[ring])) return cord;
    const to = asLong(centres, path);
    const ups = cord.ups.map((up, ring) => {
      const [was, is] = [wayAt(centres, ring), wayAt(to, ring)];
      for (let vertex = first + ring * sides; vertex < first + (ring + 1) * sides; vertex += 1) {
        put(vertex, plus(to[ring], turned(minus(readAt(strands, vertex * 3), centres[ring]), was, is)));
        normals!.set(turned(readAt(normals!, vertex * 3), was, is), vertex * 3);
      }
      return turned(up, was, is);
    });
    return { ...cord, ups, places: places.map((place, ring) => plus(place, minus(to[ring], centres[ring]).map((by, axis) => by / (scales[axis] || 1)) as Vector)) };
  });
  for (let vertex = 0; vertex < hair.vertexCount; vertex += 1) {
    if (inCords[vertex]) continue;
    const place = readAt(strands, vertex * 3);
    const to = goes(place, vertex, 0);
    if (to !== place) put(vertex, to);
  }
  if (!moved) return hair;
  const grown: GrownHair | undefined = hair.grown && { ...hair.grown, normals: normals!, cords: cords! };
  return { ...hair, anchorOffsets, laidFrom: hair.laidFrom ?? hair, ...(grown ? { grown } : {}) };
};

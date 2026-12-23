import { fitItem } from './fit';
import type { CharacterKit, KitItem } from './kit';
import { vertexNormals } from './surface';
import { minus, readAt, type Vector } from './vectors';

/** Skin shows under a garment from its edge inward. From so far in, it is drawn in more and more, until so far, and by so much at most, in decimetres. */
const DRAWN_IN_FROM = 0;
const DRAWN_IN_BY = 0.2;
const DRAWN_IN = 0.13;
/** Gloves bend just as the skin they are cut from, and fingers are thin. */
const DRAWN_IN_GLOVES = 0.015;
/** How many edges of the body on, at most, skin that no cloth hangs from is found to be under some. */
const SPREADS = 6;

/** Cloth farther off than this has no skin under it, in decimetres. */
const CELL = 0.5;
const cellOf = (x: number, y: number, z: number): number => ((Math.floor(x / CELL) + 64) * 128 + Math.floor(y / CELL) + 64) * 128 + Math.floor(z / CELL) + 64;

type Finder = (place: Vector) => number;
const finders = new WeakMap<CharacterKit, Finder>();

/** Finds the body vertex nearest a place, on the kit's own body, or -1 where none is near. */
const skinNear = (kit: CharacterKit): Finder => {
  const known = finders.get(kit);
  if (known) return known;
  const cells = new Map<number, number[]>();
  const base = kit.basePositions;
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    const cell = cellOf(...readAt(base, vertex * 3));
    const held = cells.get(cell);
    if (held) held.push(vertex);
    else cells.set(cell, [vertex]);
  }
  const find: Finder = ([x, y, z]) => {
    let nearest = -1;
    let least = CELL * CELL;
    for (let cell = 0; cell < 27; cell += 1) {
      const beside = cellOf(x + ((cell % 3) - 1) * CELL, y + ((Math.floor(cell / 3) % 3) - 1) * CELL, z + (Math.floor(cell / 9) - 1) * CELL);
      for (const vertex of cells.get(beside) ?? []) {
        const far = (base[vertex * 3] - x) ** 2 + (base[vertex * 3 + 1] - y) ** 2 + (base[vertex * 3 + 2] - z) ** 2;
        if (far < least) [least, nearest] = [far, vertex];
      }
    }
    return nearest;
  };
  finders.set(kit, find);
  return find;
};

const depths = new WeakMap<KitItem, Float32Array>();

/** How far inside the edge of a garment each body vertex is that is under it, at the least and on the kit's own body; below 0 for one that is not. */
const depthUnder = (kit: CharacterKit, item: KitItem): Float32Array => {
  const known = depths.get(item);
  if (known) return known;
  const { corners, triangles } = item.surface;
  const cloth = fitItem(item, kit.basePositions);
  const count = item.vertexCount;
  const uses = new Map<number, number>();
  for (let at = 0; at < triangles.length; at += 1) {
    const [a, b] = [corners[triangles[at]], corners[triangles[at % 3 === 2 ? at - 2 : at + 1]]];
    const edge = Math.min(a, b) * count + Math.max(a, b);
    uses.set(edge, (uses.get(edge) ?? 0) + 1);
  }
  const rim = new Set<number>();
  for (const [edge, times] of uses) if (times === 1) rim.add(Math.floor(edge / count)).add(edge % count);
  const between = (a: Float32Array, from: number, b: Float32Array, to: number) => Math.hypot(a[from * 3] - b[to * 3], a[from * 3 + 1] - b[to * 3 + 1], a[from * 3 + 2] - b[to * 3 + 2]);

  const depth = new Float32Array(kit.bodyVertexCount).fill(-1);
  const near = skinNear(kit);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const under = near(readAt(cloth, vertex * 3));
    if (under < 0) continue;
    let inside = DRAWN_IN_BY * 3;
    for (const edge of rim) inside = Math.min(inside, between(cloth, vertex, cloth, edge));
    depth[under] = Math.max(depth[under], inside);
  }
  const { corners: skin, triangles: faces } = kit.body;
  for (let spread = 0, more = true; more && spread < SPREADS; spread += 1) {
    more = false;
    for (let at = 0; at < faces.length; at += 1) {
      const [a, b] = [skin[faces[at]], skin[faces[at % 3 === 2 ? at - 2 : at + 1]]];
      const apart = between(kit.basePositions, a, kit.basePositions, b);
      if (depth[a] < depth[b] - apart) [depth[a], more] = [depth[b] - apart, true];
      else if (depth[b] < depth[a] - apart) [depth[b], more] = [depth[a] - apart, true];
    }
  }
  depths.set(item, depth);
  return depth;
};

/**
 * How far the skin under `items` is moved, three numbers a body vertex, to be out of the way of cloth: when limbs swing,
 * cloth and the skin under it do not bend quite alike, and skin would show through. A head does not bend under a hat, whose
 * brim is over the face besides. Null where nothing covers any.
 */
export const drawnIn = (kit: CharacterKit, items: readonly KitItem[], positions: Float32Array): Float32Array | null => {
  const over = items.filter((item) => item.hiddenRuns && item.slot !== 'hat');
  if (!over.length) return null;
  const normals = vertexNormals(kit.body, positions, kit.bodyVertexCount);
  const under = over.map((item) => ({ depth: depthUnder(kit, item), most: item.tailored?.slot === 'hands' ? DRAWN_IN_GLOVES : DRAWN_IN }));
  const out = new Float32Array(positions.length);
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    let by = 0;
    for (const { depth, most } of under) {
      const share = Math.min(1, (depth[vertex] - DRAWN_IN_FROM) / (DRAWN_IN_BY - DRAWN_IN_FROM));
      if (share > 0) by = Math.max(by, most * share * share * (3 - 2 * share));
    }
    if (by) for (let axis = 0; axis < 3; axis += 1) out[vertex * 3 + axis] = normals[vertex * 3 + axis] * -by;
  }
  return out;
};

/** So far up inside a trouser leg nothing of a shoe is seen, in decimetres. */
const OUT_OF_SIGHT = 0.25;

/** The vertices of a shoe, or of the sock in it, that are up inside a trouser leg; null where none are, or the shoe goes over the leg. */
export const insideLegs = (kit: CharacterKit, shoe: KitItem, outfit: KitItem): Uint8Array | null => {
  const depth = depthUnder(kit, outfit);
  const near = skinNear(kit);
  const [worn, cloth] = [fitItem(shoe, kit.basePositions), fitItem(outfit, kit.basePositions)];
  const out = new Uint8Array(shoe.vertexCount);
  const offSkin = (place: Vector, skin: number) => Math.hypot(...minus(place, readAt(kit.basePositions, skin * 3)));
  let [count, off, low, high] = [0, 0, Infinity, -Infinity];
  for (let vertex = 0; vertex < shoe.vertexCount; vertex += 1) {
    const place = readAt(worn, vertex * 3);
    const skin = near(place);
    if (skin < 0 || depth[skin] < OUT_OF_SIGHT) continue;
    out[vertex] = 1;
    count += 1;
    off += offSkin(place, skin);
    low = Math.min(low, place[1]);
    high = Math.max(high, place[1]);
  }
  if (!count) return null;
  let [clothCount, clothOff] = [0, 0];
  for (let vertex = 0; vertex < outfit.vertexCount; vertex += 1) {
    const place = readAt(cloth, vertex * 3);
    if (place[1] < low || place[1] > high) continue;
    const skin = near(place);
    clothCount += 1;
    clothOff += skin < 0 ? CELL : offSkin(place, skin);
  }
  return clothCount && clothOff / clothCount > off / count ? out : null;
};

/** Places moved as `drawnIn` says. */
export const movedBy = (positions: Float32Array, by: Float32Array | null): Float32Array => (by ? positions.map((value, at) => value + by[at]) : positions);

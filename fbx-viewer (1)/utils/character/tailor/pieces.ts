import { ClothMesh } from './clothMesh';
import type { CutCloth, OnBody } from './cutting';

/** Cloth cut apart along its seams and laid flat, at its true size, and where its pieces lie on a picture. */
export interface FlatCloth {
  /** The cloth's vertex at each corner; a vertex on a seam has one for each piece it is on. */
  corners: Uint32Array;
  /** Triangles of corners, in the order of the mesh's. */
  triangles: Uint32Array;
  /** Where each corner is on its flat piece, in decimetres across and down, level with the body and with 0 in its middle. */
  cloth: Float32Array;
  /** Where each corner is on the picture, 0 to 1 from its upper left. */
  uvs: Float32Array;
  /** How much cloth the picture's side is as long as, in decimetres. */
  side: number;
  /** The piece each triangle is of. */
  pieceOf: Uint16Array;
  /** Where the upper left of each of the other pieces it was given room for is on the picture, 0 to 1. */
  others: (readonly [number, number])[];
}

const ROUNDS = 36;
const SWEEPS = 7;
/** Room left round each piece on the picture, as a share of its side. */
const MARGIN = 0.006;

const root = (parents: Int32Array, from: number): number => {
  let at = from;
  while (parents[at] !== at) {
    parents[at] = parents[parents[at]];
    at = parents[at];
  }
  return at;
};

/** The longest way round a piece, as corners and how far along it each is, 0 to 1. `next` says which corner follows each on an edge. */
const outline = (next: Map<number, number>, lengthOf: (a: number, b: number) => number, corners: readonly number[]): { corner: number; along: number }[] => {
  let longest: { corner: number; along: number }[] = [];
  let most = 0;
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: { corner: number; along: number }[] = [];
    let length = 0;
    for (let corner = start; !seen.has(corner); corner = next.get(corner)!) {
      seen.add(corner);
      loop.push({ corner, along: length });
      const after = next.get(corner);
      if (after === undefined) break;
      length += lengthOf(corners[corner], corners[after]);
    }
    if (length > most) [most, longest] = [length, loop];
  }
  return longest.map(({ corner, along }) => ({ corner, along: along / most }));
};

/** A piece drawn out over a disc, larger than it is, with none of its triangles turned over. */
const spread = (mine: readonly number[], ends: Uint32Array, lengths: Float32Array, rim: readonly { corner: number; along: number }[]): Map<number, [number, number]> => {
  const at = new Map<number, [number, number]>(mine.map((corner) => [corner, [0, 0]]));
  const around = new Map<number, number[]>(mine.map((corner) => [corner, []]));
  let whole = 0;
  for (let line = 0; line < lengths.length; line += 1) {
    around.get(ends[line * 2])!.push(ends[line * 2 + 1]);
    around.get(ends[line * 2 + 1])!.push(ends[line * 2]);
    whole += lengths[line] / lengths.length;
  }
  const size = whole * Math.sqrt(mine.length) * 1.1;
  for (const { corner, along } of rim) at.set(corner, [Math.cos(-2 * Math.PI * along) * size, Math.sin(-2 * Math.PI * along) * size]);
  const held = new Set(rim.map(({ corner }) => corner));
  const free = mine.filter((corner) => !held.has(corner));
  const beside = free.map((corner) => around.get(corner)!.map((other) => at.get(other)!));
  for (let round = 0; round < 260; round += 1) {
    free.forEach((corner, index) => {
      const place = at.get(corner)!;
      let [x, y] = [0, 0];
      for (const other of beside[index]) [x, y] = [x + other[0], y + other[1]];
      place[0] += 1.8 * (x / beside[index].length - place[0]);
      place[1] += 1.8 * (y / beside[index].length - place[1]);
    });
  }
  return at;
};

/** A piece as it is said to lie, about, turned over if that shows the wrong side of it. */
const startAt = (held: readonly number[], own: Uint32Array, laid: (corner: number, triangle: number) => readonly [number, number]): Map<number, [number, number]> => {
  const at = new Map<number, [number, number]>();
  let turned = 0;
  for (const triangle of held) {
    const [a, b, c] = [0, 1, 2].map((one) => {
      const corner = own[triangle * 3 + one];
      const known = at.get(corner) ?? [...laid(corner, triangle)] as [number, number];
      at.set(corner, known);
      return known;
    });
    turned += (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  }
  if (turned > 0) for (const place of at.values()) place[0] = -place[0];
  return at;
};

/**
 * Lets a piece shrink until each of its triangles is as nearly as can be the shape and size it is on the body: by turns,
 * each is turned to where it fits best, and every corner is put where its triangles together want it.
 */
const shrink = (flat: Map<number, [number, number]>, held: readonly number[], own: Uint32Array, lengthOf: (a: number, b: number) => number): void => {
  const number = new Map([...flat.keys()].map((corner, index) => [corner, index]));
  const at = Float64Array.from([...flat.values()].flat());
  const count = number.size;
  const corners = Uint32Array.from(held.flatMap((triangle) => [0, 1, 2].map((corner) => number.get(own[triangle * 3 + corner])!)));
  // Each triangle as it is, laid down with its first side along x; and for each side, how strongly it pulls.
  const shapes = new Float64Array(corners.length * 2);
  const pulls = new Float64Array(corners.length);
  let [area, drawn] = [0, 0];
  held.forEach((triangle, index) => {
    const [a, b, c] = [0, 1, 2].map((corner) => own[triangle * 3 + corner]);
    const [ab, bc, ca] = [lengthOf(a, b), lengthOf(b, c), lengthOf(c, a)];
    const along = (ab * ab + ca * ca - bc * bc) / (2 * ab || 1);
    const off = -Math.sqrt(Math.max(1e-8, ca * ca - along * along));
    shapes.set([0, 0, ab, 0, along, off], index * 6);
    const twice = Math.max(1e-6, -ab * off);
    area += twice;
    const cot = (one: number, two: number, far: number) => Math.max(0.03, Math.min(4, (one * one + two * two - far * far) / (2 * twice)));
    pulls.set([cot(bc, ca, ab), cot(ab, ca, bc), cot(ab, bc, ca)], index * 3);
    const [p, q, r] = [0, 1, 2].map((corner) => corners[index * 3 + corner] * 2);
    drawn += Math.abs((at[q] - at[p]) * (at[r + 1] - at[p + 1]) - (at[q + 1] - at[p + 1]) * (at[r] - at[p]));
  });
  const size = Math.sqrt(area / (drawn || 1));
  for (let value = 0; value < at.length; value += 1) at[value] *= size;
  // For each corner, its neighbours one after another, each with its pull.
  const lists: number[][] = Array.from({ length: count }, () => []);
  corners.forEach((corner, side) => {
    const to = corners[side % 3 === 2 ? side - 2 : side + 1];
    lists[corner].push(to, side);
    lists[to].push(corner, side);
  });
  const starts = new Uint32Array(count + 1);
  lists.forEach((list, corner) => { starts[corner + 1] = starts[corner] + list.length / 2; });
  const others = Uint32Array.from(lists.flatMap((list) => list.filter((_, index) => index % 2 === 0)));
  const strong = Float64Array.from(lists.flatMap((list) => list.filter((_, index) => index % 2 === 1).map((side) => pulls[side])));
  const whole = Float64Array.from(lists, (_, corner) => strong.subarray(starts[corner], starts[corner + 1]).reduce((sum, pull) => sum + pull, 0) || 1);
  const wants = new Float64Array(count * 2);
  for (let round = 0; round < ROUNDS; round += 1) {
    wants.fill(0);
    for (let triangle = 0; triangle < corners.length; triangle += 3) {
      let [cos, sin] = [0, 0];
      for (let side = 0; side < 3; side += 1) {
        const [one, two] = [triangle + side, triangle + ((side + 1) % 3)];
        const [px, py] = [shapes[two * 2] - shapes[one * 2], shapes[two * 2 + 1] - shapes[one * 2 + 1]];
        const [ux, uy] = [at[corners[two] * 2] - at[corners[one] * 2], at[corners[two] * 2 + 1] - at[corners[one] * 2 + 1]];
        cos += pulls[one] * (px * ux + py * uy);
        sin += pulls[one] * (px * uy - py * ux);
      }
      const length = Math.hypot(cos, sin) || 1;
      [cos, sin] = [cos / length, sin / length];
      for (let side = 0; side < 3; side += 1) {
        const [one, two] = [triangle + side, triangle + ((side + 1) % 3)];
        const [px, py] = [shapes[two * 2] - shapes[one * 2], shapes[two * 2 + 1] - shapes[one * 2 + 1]];
        const [x, y] = [pulls[one] * (cos * px - sin * py), pulls[one] * (sin * px + cos * py)];
        wants[corners[one] * 2] -= x;
        wants[corners[one] * 2 + 1] -= y;
        wants[corners[two] * 2] += x;
        wants[corners[two] * 2 + 1] += y;
      }
    }
    for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
      for (let corner = 0; corner < count; corner += 1) {
        let [x, y] = [wants[corner * 2], wants[corner * 2 + 1]];
        for (let beside = starts[corner]; beside < starts[corner + 1]; beside += 1) {
          x += strong[beside] * at[others[beside] * 2];
          y += strong[beside] * at[others[beside] * 2 + 1];
        }
        at[corner * 2] += 1.75 * (x / whole[corner] - at[corner * 2]);
        at[corner * 2 + 1] += 1.75 * (y / whole[corner] - at[corner * 2 + 1]);
      }
    }
  }
  for (const [corner, index] of number) flat.set(corner, [at[index * 2], at[index * 2 + 1]]);
};

/** Turns and moves a flat piece to lie as nearly as it can as `cloth` has it, and writes it there. */
const settle = (flat: Map<number, [number, number]>, cloth: Float32Array, mine: readonly number[]): void => {
  const middle = [0, 0, 0, 0];
  for (const corner of mine) {
    const [x, y] = flat.get(corner)!;
    [x, y, cloth[corner * 2], cloth[corner * 2 + 1]].forEach((value, at) => { middle[at] += value / mine.length; });
  }
  let [along, aside] = [0, 0];
  for (const corner of mine) {
    const [x, y] = flat.get(corner)!;
    const [toX, toY] = [cloth[corner * 2] - middle[2], cloth[corner * 2 + 1] - middle[3]];
    along += (x - middle[0]) * toX + (y - middle[1]) * toY;
    aside += (x - middle[0]) * toY - (y - middle[1]) * toX;
  }
  const size = Math.hypot(along, aside) || 1;
  const [cos, sin] = [along / size, aside / size];
  for (const corner of mine) {
    const [x, y] = flat.get(corner)!;
    cloth[corner * 2] = middle[2] + cos * (x - middle[0]) - sin * (y - middle[1]);
    cloth[corner * 2 + 1] = middle[3] + sin * (x - middle[0]) + cos * (y - middle[1]);
  }
};

/** Lays cloth flat. `lengthOf` says how long each edge is; `others` are more pieces to leave room for on its picture. */
export const layFlat = ({ mesh, spots, sewn, laid, exact }: Pick<CutCloth, 'mesh' | 'spots' | 'sewn' | 'laid' | 'exact'>, lengthOf: (a: number, b: number) => number, others: readonly { wide: number; high: number }[] = []): FlatCloth => {
  const { triangles } = mesh;
  const parents = Int32Array.from(triangles, (_, at) => at);
  const pieces = Int32Array.from({ length: triangles.length / 3 }, (_, triangle) => triangle);
  const at = (triangle: number, vertex: number) => [0, 1, 2].map((corner) => triangle + corner).find((corner) => triangles[corner] === vertex)!;
  for (const [edge, on] of mesh.edges()) {
    if (on.length !== 2 || sewn.has(edge)) continue;
    for (const vertex of ClothMesh.ends(edge)) parents[root(parents, at(on[0], vertex))] = root(parents, at(on[1], vertex));
    pieces[root(pieces, on[0] / 3)] = root(pieces, on[1] / 3);
  }
  const numbers = new Map<number, number>();
  const corners: number[] = [];
  const own = Uint32Array.from(triangles, (vertex, corner) => {
    const one = root(parents, corner);
    const known = numbers.get(one);
    if (known !== undefined) return known;
    numbers.set(one, corners.length);
    corners.push(vertex);
    return corners.length - 1;
  });
  const names = new Map<number, number>();
  const pieceOf = Uint16Array.from(pieces, (_, triangle) => {
    const piece = root(pieces, triangle);
    if (!names.has(piece)) names.set(piece, names.size);
    return names.get(piece)!;
  });

  // Roughly as it goes round the limb it is on, to lay the flat piece the same way up and level with the body.
  const cloth = new Float32Array(corners.length * 2);
  const boxes: { piece: number; left: number; top: number; wide: number; high: number }[] = [];
  const byPiece: number[][] = Array.from({ length: names.size }, () => []);
  pieceOf.forEach((piece, triangle) => byPiece[piece].push(triangle));
  byPiece.forEach((held, piece) => {
    const mine = [...new Set(held.flatMap((triangle) => [own[triangle * 3], own[triangle * 3 + 1], own[triangle * 3 + 2]]))];
    const spotOf = (corner: number) => spots[corners[corner]];
    const mean = (value: (spot: OnBody) => number) => mine.reduce((sum, corner) => sum + value(spotOf(corner)), 0) / mine.length;
    const onSleeve = mean(({ sleeve }) => sleeve) > 0;
    const back = !onSleeve && mean(({ front }) => front) < 0;
    // On a sleeve the cut is under the arm: a corner on it goes to the side its triangles are on.
    const lean = new Float32Array(corners.length);
    if (onSleeve) for (const triangle of held) for (let corner = 0; corner < 3; corner += 1) for (let other = 0; other < 3; other += 1) lean[own[triangle * 3 + corner]] += spotOf(own[triangle * 3 + other]).front;
    for (const corner of mine) {
      const spot = spotOf(corner);
      const x = spot.right ? -spot.x : spot.x;
      if (onSleeve) {
        const turn = Math.atan2(spot.front, -spot.under);
        const settled = spot.under > 0 && Math.abs(spot.front) < 0.02 ? Math.abs(turn) * Math.sign(lean[corner]) : turn;
        cloth[corner * 2] = settled * 0.55 * (spot.right ? 1 : -1);
        cloth[corner * 2 + 1] = spot.down;
      } else {
        cloth[corner * 2] = (back ? -x : x) * (1 + 0.25 * Math.max(0, 1 - Math.abs(spot.front)));
        cloth[corner * 2 + 1] = -spot.y;
      }
    }
    const lines = new Map<number, number>();
    const uses = new Map<number, number>();
    const next = new Map<number, number>();
    for (const triangle of held) {
      for (let side = 0; side < 3; side += 1) {
        const [a, b] = [own[triangle * 3 + side], own[triangle * 3 + (side + 1) % 3]];
        const line = ClothMesh.edge(a, b);
        lines.set(line, lengthOf(corners[a], corners[b]));
        uses.set(line, (uses.get(line) ?? 0) + 1);
      }
    }
    for (const triangle of held) {
      for (let side = 0; side < 3; side += 1) {
        const [a, b] = [own[triangle * 3 + side], own[triangle * 3 + (side + 1) % 3]];
        if (uses.get(ClothMesh.edge(a, b)) === 1) next.set(a, b);
      }
    }
    const ends = Uint32Array.from([...lines.keys()].flatMap((line) => ClothMesh.ends(line)));
    const lengths = Float32Array.from(lines.values());
    const flat = laid ? startAt(held, own, (corner, triangle) => laid(corners[corner], triangle)) : spread(mine, ends, lengths, outline(next, lengthOf, corners));
    if (laid) for (const [corner, place] of flat) cloth.set(place, corner * 2);
    if (!exact) {
      shrink(flat, held, own, (a, b) => lengthOf(corners[a], corners[b]));
      settle(flat, cloth, mine);
    }
    let [left, right, top, low] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const corner of mine) {
      left = Math.min(left, cloth[corner * 2]);
      right = Math.max(right, cloth[corner * 2]);
      top = Math.min(top, cloth[corner * 2 + 1]);
      low = Math.max(low, cloth[corner * 2 + 1]);
    }
    boxes.push({ piece, left, top, wide: right - left, high: low - top });
  });

  others.forEach(({ wide, high }, other) => boxes.push({ piece: names.size + other, left: 0, top: 0, wide, high }));

  // The pieces in rows, the tallest first, on the smallest square they go on.
  const sorted = boxes.slice().sort((a, b) => b.high - a.high || a.piece - b.piece);
  const placed = new Map<number, readonly [number, number]>();
  const fits = (side: number): boolean => {
    const room = side * MARGIN;
    let [x, y, row] = [room, room, 0];
    for (const { piece, wide, high } of sorted) {
      if (x + wide + room > side) [x, y, row] = [room, y + row + room, 0];
      if (x + wide + room > side || y + high + room > side) return false;
      placed.set(piece, [x, y]);
      x += wide + room;
      row = Math.max(row, high);
    }
    return true;
  };
  let [low, high] = [0.1, 60];
  for (let round = 0; round < 24; round += 1) {
    const side = (low + high) / 2;
    if (fits(side)) high = side;
    else low = side;
  }
  fits(high);
  const uvs = new Float32Array(corners.length * 2);
  boxes.slice(0, names.size).forEach(({ piece, left, top }) => {
    const [x, y] = placed.get(piece)!;
    for (const triangle of byPiece[piece]) {
      for (let corner = triangle * 3; corner < triangle * 3 + 3; corner += 1) {
        uvs[own[corner] * 2] = (cloth[own[corner] * 2] - left + x) / high;
        uvs[own[corner] * 2 + 1] = (cloth[own[corner] * 2 + 1] - top + y) / high;
      }
    }
  });
  return { corners: Uint32Array.from(corners), triangles: own, cloth, uvs, side: high, pieceOf, others: others.map((_, other) => placed.get(names.size + other)!.map((value) => value / high) as [number, number]) };
};

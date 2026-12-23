import type { FabricBody, FabricSheet, Fabrics, LaidOn } from '../../runtime/fabric';
import { fitItem } from './fit';
import type { CharacterKit, KitItem } from './kit';
import { KIT_METRES } from './skeleton';
import type { Held } from './stageBones';
import { vertexNormals } from './surface';
import { bodyMapOf } from './tailor/bodyMap';

/**
 * Makes ready what of a character's clothes hangs free to be simulated as cloth (runtime/fabric.ts): the net of each
 * garment as large as it is on this body, and places on the body's skin for it to lie on. The stage simulates it as it
 * is here, and a saved model carries it.
 */

/** A garment of a character standing as made: where its vertices are, and the bones that hold them. */
export interface WornCloth { item: KitItem; positions: Float32Array; held: Held }

export interface WornFabrics {
  /** In metres, the body as it is made: not yet stood on the floor. */
  fabrics: Fabrics;
  /** The kit's number for each bone of theirs. */
  bones: readonly number[];
  /** Which vertices of what garment lie on which net. */
  laid: readonly { item: KitItem; on: LaidOn }[];
}

/** What is worn over what, from the inside out. */
const ORDER = ['bottom', 'top', 'waist', 'over'];
/** About how far apart a net's points are, in decimetres, and the least and most of them each way. */
const SPACED = 0.42;
const COLUMNS = [16, 84] as const;
const ROWS = [4, 34] as const;
/** The body is met from its waist down, at places no nearer each other than this. */
const MET_UNDER = 2.25;
const APART = 0.27;

/** Cloth that hangs free loosens from here down, on the kit's own body, as far as the garment goes up; what is farther aside from the edge it hangs from is a sleeve. */
const LOOSE_FROM = 1.8;
const ASIDE = 0.9;
/** So many of the garment's nearest vertices say where a point of the net is that lies on the body. */
const NEAREST = 5;

/** How far cloth may get from where it was cut to be, in metres: under another garment, and in the first row that lies on the body or comes out from under that; the next ones by a power of how many rows down they are, for so many. */
const COVERED = 0.003;
const FITTED = 0.012;
const FREER = 1.5;
const FREE_AFTER = 5;
/** Another garment covers what it has something beside and no higher than, this near, in decimetres. */
const COVERS = 0.5;
/** Of two layers are vertices this near each other on the net, by columns and rows, this far apart in truth, in decimetres, and not joined by so many edges. */
const LAYERED_WITHIN = 0.4;
const LAYERED = 0.02;
const JOINED = 4;

const metAt = new WeakMap<CharacterKit, readonly number[]>();
/** The body vertices cloth about the legs can lie on, evenly spread. */
const metOf = (kit: CharacterKit): readonly number[] => {
  const known = metAt.get(kit);
  if (known) return known;
  const { footed, arm, dense } = bodyMapOf(kit);
  const base = kit.basePositions;
  const out: number[] = [];
  for (const vertex of new Set(footed)) {
    const [x, y, z] = [base[vertex * 3], base[vertex * 3 + 1], base[vertex * 3 + 2]];
    if (y > MET_UNDER || (y > -0.5 && dense[vertex]) || Math.abs(arm[vertex]) > 0.05) continue;
    if (out.every((other) => (base[other * 3] - x) ** 2 + (base[other * 3 + 1] - y) ** 2 + (base[other * 3 + 2] - z) ** 2 > APART ** 2)) out.push(vertex);
  }
  metAt.set(kit, out);
  return out;
};

/** What is worn stands off the skin no farther than this, and is looked for this far round where the skin faces. */
const STANDS_OFF = 1.3;
const ROUND = 0.3;

/** What cloth lies on over each of some places of the skin: the outermost of the clothes that do not hang free, or the skin itself. */
interface LiesOn {
  places: Float32Array;
  normals: Float32Array;
  /** The kit's bones that hold each, four a place, and how strongly. */
  bones: Uint8Array;
  shares: Float32Array;
  /** How far each stands off what is worn only so far out, by how far out that is in `ORDER`. */
  over: readonly Float32Array[];
}

const lainOver = new WeakMap<KitItem, Int32Array>();
/** The outermost vertex of a garment over each place of the skin, or -1. It is found once, however the body is then shaped: a garment of the kit's own on the kit's own body, one made to fit on whom it is made for. */
const vertexOver = (kit: CharacterKit, met: readonly number[], { item, positions, held }: WornCloth, body: Float32Array, normals: Float32Array): Int32Array => {
  const known = lainOver.get(item);
  if (known) return known;
  const [skin, places, ways] = item.tailored ? [body, positions, normals] : [kit.basePositions, fitItem(item, kit.basePositions), vertexNormals(kit.body, kit.basePositions, kit.bodyVertexCount)];
  const out = vertexNormals(item.surface, places, item.vertexCount);
  const over = new Int32Array(met.length).fill(-1);
  for (let one = 0; one < met.length; one += 1) {
    const at = met[one] * 3;
    const x = skin[at];
    const y = skin[at + 1];
    const z = skin[at + 2];
    const nx = ways[at];
    const ny = ways[at + 1];
    const nz = ways[at + 2];
    let far = 0;
    for (let to = 0; to < item.vertexCount * 3; to += 3) {
      const dy = places[to + 1] - y;
      if (dy > STANDS_OFF || dy < -STANDS_OFF) continue;
      const dx = places[to] - x;
      const dz = places[to + 2] - z;
      const up = dx * nx + dy * ny + dz * nz;
      if (up <= far || up > STANDS_OFF || dx * dx + dy * dy + dz * dz - up * up > ROUND * ROUND) continue;
      // What swings on bones of its own is nothing to lie on.
      if (held.bones[(to / 3) * 4] >= kit.bones.length) continue;
      // The other leg's faces this one.
      if (out[to] * nx + out[to + 1] * ny + out[to + 2] * nz < 0.3) continue;
      over[one] = to / 3;
      far = up;
    }
  }
  lainOver.set(item, over);
  return over;
};

/** Clothes that go with the body carry what lies on them along with their own bones: trousers bag at a bent knee as the skin does not. */
const liesOn = (kit: CharacterKit, met: readonly number[], solids: readonly WornCloth[], body: Float32Array, normals: Float32Array): LiesOn => {
  const places = Float32Array.from(met.flatMap((vertex) => [body[vertex * 3], body[vertex * 3 + 1], body[vertex * 3 + 2]]));
  const faces = Float32Array.from(met.flatMap((vertex) => [normals[vertex * 3], normals[vertex * 3 + 1], normals[vertex * 3 + 2]]));
  const bones = Uint8Array.from(met.flatMap((vertex) => [0, 1, 2, 3].map((slot) => kit.weightBones[vertex * 4 + slot])));
  const shares = Float32Array.from(met.flatMap((vertex) => [0, 1, 2, 3].map((slot) => kit.weightValues[vertex * 4 + slot] / 255)));
  // How far off the skin the clothes up to each layer are.
  const off = ORDER.map(() => new Float32Array(met.length));
  const most = new Float32Array(met.length);
  for (const cloth of solids) {
    const { item, positions, held } = cloth;
    const layer = Math.max(0, ORDER.indexOf(item.tailored?.slot ?? ''));
    const vertices = vertexOver(kit, met, cloth, body, normals);
    const out = vertexNormals(item.surface, positions, item.vertexCount);
    for (let one = 0; one < met.length; one += 1) {
      const best = vertices[one];
      if (best < 0) continue;
      const at = met[one] * 3;
      const far = Math.max(0, [0, 1, 2].reduce((sum, axis) => sum + (positions[best * 3 + axis] - body[at + axis]) * normals[at + axis], 0));
      for (let line = layer; line < off.length; line += 1) off[line][one] = Math.max(off[line][one], far);
      if (far <= most[one]) continue;
      most[one] = far;
      for (let axis = 0; axis < 3; axis += 1) places[one * 3 + axis] = positions[best * 3 + axis];
      const way = [0, 1, 2].map((axis) => normals[at + axis] + out[best * 3 + axis]);
      const length = Math.hypot(...way);
      for (let axis = 0; axis < 3; axis += 1) faces[one * 3 + axis] = way[axis] / length;
      for (let slot = 0; slot < 4; slot += 1) {
        bones[one * 4 + slot] = held.bones[best * 4 + slot];
        shares[one * 4 + slot] = held.weights[best * 4 + slot];
      }
    }
  }
  return { places, normals: faces, bones, shares, over: off.map((own) => own.map((far, one) => most[one] - far)) };
};

const within = (value: number, [least, most]: readonly [number, number]): number => Math.min(most, Math.max(least, Math.round(value)));

const meanOf = ({ near, shares }: { near: readonly number[]; shares: readonly number[] }, positions: Float32Array, axis: number): number => near.reduce((sum, vertex, one) => sum + positions[vertex * 3 + axis] * shares[one], 0);

/** How a net goes on up over the hips from the row it hangs from: so many rows of points on the garment, the highest first, each as the garment's vertices nearest it are, and where on the net the garment's vertices there are. */
interface GoesUp { rows: number; points: readonly { near: readonly number[]; shares: readonly number[] }[]; at: ReadonlyMap<number, readonly [number, number]> }

const goUp = (kit: CharacterKit, item: KitItem, { places, columns, positions, spaced }: { places: readonly number[]; columns: number; positions: Float32Array; spaced: number }): GoesUp => {
  const { at: own } = item.loosely!.net!;
  const base = fitItem(item, kit.basePositions);
  const there: number[] = [];
  let [low, high] = [0, 0];
  for (let column = 0; column < columns; column += 1) low += places[column * 3 + 1] / columns;
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    if (own[vertex * 2 + 1] > 0 || base[vertex * 3 + 1] > LOOSE_FROM) continue;
    const [x, z] = [positions[vertex * 3], positions[vertex * 3 + 2]];
    let aside = Infinity;
    for (let column = 0; column < columns; column += 1) aside = Math.min(aside, (places[column * 3] - x) ** 2 + (places[column * 3 + 2] - z) ** 2);
    if (aside > ASIDE ** 2) continue;
    there.push(vertex);
    high = Math.max(high, positions[vertex * 3 + 1]);
  }
  const rows = Math.max(0, Math.floor((high - low) / spaced));
  if (!rows) return { rows: 0, points: [], at: new Map() };
  const lines: number[][] = [places.slice(0, columns * 3)];
  const points: { near: number[]; shares: number[] }[][] = [];
  for (let row = 1; row <= rows; row += 1) {
    const line: number[] = [];
    const over: { near: number[]; shares: number[] }[] = [];
    for (let column = 0; column < columns; column += 1) {
      const [x, y, z] = [lines[row - 1][column * 3], lines[row - 1][column * 3 + 1] + spaced, lines[row - 1][column * 3 + 2]];
      const found = there.map((vertex) => [vertex, (positions[vertex * 3] - x) ** 2 + (positions[vertex * 3 + 1] - y) ** 2 + (positions[vertex * 3 + 2] - z) ** 2] as const).sort((a, b) => a[1] - b[1]).slice(0, NEAREST);
      const weigh = found.map(([, apart]) => 1 / (apart + 0.004));
      const sum = weigh.reduce((all, one) => all + one, 0);
      const point = { near: found.map(([vertex]) => vertex), shares: weigh.map((one) => one / sum) };
      line.push(meanOf(point, positions, 0), y, meanOf(point, positions, 2));
      over.push(point);
    }
    lines.push(line);
    points.push(over);
  }
  lines.reverse();
  const all = lines.flat();
  const at = new Map<number, [number, number]>();
  for (const vertex of there) {
    const [x, y, z] = [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
    let [best, least] = [0, Infinity];
    for (let point = 0; point * 3 < all.length; point += 1) {
      const apart = (all[point * 3] - x) ** 2 + (all[point * 3 + 1] - y) ** 2 + (all[point * 3 + 2] - z) ** 2;
      if (apart < least) [best, least] = [point, apart];
    }
    if (y < all[(best % columns) * 3 + 1]) at.set(vertex, [best % columns, Math.floor(best / columns)]);
  }
  return { rows, points: points.reverse().flat(), at };
};

/** How many rows of each column of a net lie under `outer` garments. */
const coveredOf = (places: readonly number[], columns: number, outer: readonly WornCloth[]): number[] => {
  const rows = places.length / 3 / columns;
  return Array.from({ length: columns }, (_, column) => {
    for (let row = rows - 1; row > 0; row -= 1) {
      const at = (row * columns + column) * 3;
      const [x, y, z] = [places[at], places[at + 1], places[at + 2]];
      const isUnder = outer.some(({ positions }) => {
        for (let to = 0; to < positions.length; to += 3) {
          const up = positions[to + 1] - y;
          if (up <= 0 && up > -COVERS && (positions[to] - x) ** 2 + (positions[to + 2] - z) ** 2 + up * up < COVERS * COVERS) return true;
        }
        return false;
      });
      if (isUnder) return row;
    }
    return 0;
  });
};

/** How far each point of a net's first rows may get from where it was cut to be: those that lie on the body, or are covered, and some below them. */
const fitsOf = (rows: number, columns: number, fitted: number, covered: readonly number[]): Float32Array => {
  const most = Math.max(...covered);
  const out = new Float32Array(columns * Math.min(rows, Math.max(fitted, most ? most + FREE_AFTER : 0) + 1));
  for (let point = 0; point < out.length; point += 1) {
    const down = Math.floor(point / columns) - covered[point % columns];
    out[point] = down > 0 ? FITTED * down ** FREER : COVERED;
  }
  return out;
};

/** Which of a garment's vertices on a net's first rows lie over or under others that are no part of the same piece there, as where a coat is buttoned. */
const layeredOf = (item: KitItem, positions: Float32Array, vertices: readonly number[], at: readonly number[], rows: number): Uint8Array => {
  const out = new Uint8Array(vertices.length);
  const there = vertices.flatMap((_, one) => (at[one * 2 + 1] < rows + 1 ? [one] : []));
  if (!there.length) return out;
  const beside = new Map<number, Set<number>>();
  const { corners, triangles } = item.surface;
  for (let triangle = 0; triangle < triangles.length; triangle += 3) {
    const three = [0, 1, 2].map((corner) => corners[triangles[triangle + corner]]);
    for (const vertex of three) {
      const known = beside.get(vertex) ?? new Set<number>();
      three.forEach((other) => known.add(other));
      beside.set(vertex, known);
    }
  }
  const apart = (one: number, other: number): number => Math.hypot(...[0, 1, 2].map((axis) => positions[one * 3 + axis] - positions[other * 3 + axis]));
  for (const one of there) {
    const others = there.filter((other) => other !== one && Math.hypot(at[one * 2] - at[other * 2], at[one * 2 + 1] - at[other * 2 + 1]) < LAYERED_WITHIN && apart(vertices[one], vertices[other]) > LAYERED);
    if (!others.length) continue;
    const joined = new Set([vertices[one]]);
    for (let step = 0; step < JOINED; step += 1) for (const vertex of [...joined]) beside.get(vertex)?.forEach((other) => joined.add(other));
    if (others.some((other) => !joined.has(vertices[other]))) out[one] = 1;
  }
  return out;
};

/** What a character wears as its model has it: stood on the floor, so far up in metres, and its bones named as those of the model are. */
export const stoodOn = ({ fabrics: { body, sheets }, bones }: WornFabrics, lift: number, nameOf: (bone: number) => string): Fabrics => {
  const up = (places: Float32Array): Float32Array => places.map((value, at) => (at % 3 === 1 ? value + lift : value));
  return { bones: bones.map(nameOf), body: { ...body, places: up(body.places) }, sheets: sheets.map((sheet) => ({ ...sheet, places: up(sheet.places) })) };
};

/** What is found once of a garment that hangs free, on whom it is made for: how many points its net has, how that goes on up, which of its vertices lie there in two layers, and what is covered by what is worn over it. */
interface Cut { columns: number; rows: number; up: GoesUp; layered: Uint8Array | null; covered: { by: readonly KitItem[]; rows: readonly number[] } | null }
const cuts = new WeakMap<KitItem, Cut>();

/** The cloth that hangs free of what a character standing as made wears, or null for none. `body` is its skin, in the kit's places. */
export const wornFabrics = (kit: CharacterKit, worn: readonly WornCloth[], body: Float32Array): WornFabrics | null => {
  const hung = worn.flatMap((cloth) => (cloth.item.loosely?.net ? [{ ...cloth, net: cloth.item.loosely.net }] : []))
    .sort((a, b) => ORDER.indexOf(a.item.tailored?.slot ?? '') - ORDER.indexOf(b.item.tailored?.slot ?? ''));
  if (!hung.length) return null;
  const met = metOf(kit);
  // The hips are the first bone: by them it is known where all of it is.
  const bones = [kit.bones.findIndex(({ name }) => name === 'Hips')];
  const boneOf = (bone: number): number => {
    const known = bones.indexOf(bone);
    return known < 0 ? bones.push(bone) - 1 : known;
  };
  const normals = vertexNormals(kit.body, body, kit.bodyVertexCount);
  const solids = worn.filter(({ item }) => !item.loosely?.net && item.tailored?.slot !== 'neck' && (item.tailored || item.slot === 'outfit' || item.slot === 'shoes'));
  const on = liesOn(kit, met, solids, body, normals);
  const lain: FabricBody = {
    places: on.places.map((value) => value * KIT_METRES),
    normals: on.normals,
    bones: on.bones.map((bone, slot) => (on.shares[slot] ? boneOf(bone) : 0)),
    shares: on.shares,
    side: Uint8Array.from(met, (vertex) => (kit.basePositions[vertex * 3] < 0 ? 1 : 0)),
  };
  const laid: { item: KitItem; on: LaidOn }[] = [];
  const sheets = hung.map(({ item, positions, held, net }, index): FabricSheet => {
    const { round, points } = net;
    const placeOf = (column: number, row: number): number => points[row * net.columns + (round ? (column + net.columns) % net.columns : Math.min(net.columns - 1, Math.max(0, column)))];
    const apart = (one: number, other: number): number => Math.hypot(positions[one * 3] - positions[other * 3], positions[one * 3 + 1] - positions[other * 3 + 1], positions[one * 3 + 2] - positions[other * 3 + 2]);
    let [hem, long] = [0, 0];
    for (let column = 0; column < net.columns - (round ? 0 : 1); column += 1) hem += apart(placeOf(column, net.rows - 1), placeOf(column + 1, net.rows - 1));
    for (let row = 1; row < net.rows; row += 1) long += apart(placeOf(0, row - 1), placeOf(0, row));
    const known = cuts.get(item);
    const columns = known?.columns ?? Math.min(net.columns, within(hem / SPACED, COLUMNS));
    const rows = known?.rows ?? Math.max(2, Math.min(net.rows, within(long / SPACED, ROWS) + 1));
    // How many of the garment's columns and rows go into one of these.
    const [across, down] = [round ? net.columns / columns : (net.columns - 1) / (columns - 1), (net.rows - 1) / (rows - 1)];
    const places: number[] = [];
    const hangs = { bones: [] as number[], shares: [] as number[] };
    const holdAs = (vertex: number): void => {
      for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
        hangs.shares.push(held.weights[slot]);
        hangs.bones.push(held.weights[slot] ? boneOf(held.bones[slot]) : 0);
      }
    };
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const place = [0, 0, 0];
        // Folds finer than its own columns are evened out: the garment keeps those by itself.
        for (const aside of [-1, 0, 1]) {
          const edge = !round && (column === 0 || column === columns - 1);
          const [along, below] = [column * across + (edge ? 0 : (aside / 3) * across), row * down];
          const [left, above] = [Math.floor(along + 1e-6), Math.min(net.rows - 1, Math.floor(below + 1e-6))];
          for (const [to, under, share] of [[left, above, (1 - along + left) * (1 - below + above)], [left + 1, above, (along - left) * (1 - below + above)], [left, above + 1, (1 - along + left) * (below - above)], [left + 1, above + 1, (along - left) * (below - above)]]) {
            if (share < 1e-6) continue;
            const vertex = placeOf(to, Math.min(net.rows - 1, under)) * 3;
            for (let axis = 0; axis < 3; axis += 1) place[axis] += (positions[vertex + axis] * share) / 3;
          }
        }
        places.push(...place);
        holdAs(placeOf(Math.round(column * across), Math.round(row * down)));
      }
    }
    const spaced = long / (rows - 1);
    const cut: Cut = known ?? { columns, rows, up: goUp(kit, item, { places, columns, positions, spaced }), layered: null, covered: null };
    cuts.set(item, cut);
    const fitted = cut.up;
    const tops = fitted.points.flatMap((point, at) => [meanOf(point, positions, 0), places[(at % columns) * 3 + 1] + spaced * (fitted.rows - Math.floor(at / columns)), meanOf(point, positions, 2)]);
    places.unshift(...tops);
    const own = { bones: hangs.bones.splice(0), shares: hangs.shares.splice(0) };
    fitted.points.forEach(({ near }) => holdAs(near[0]));
    hangs.bones.push(...own.bones);
    hangs.shares.push(...own.shares);
    const vertices: number[] = [];
    const at: number[] = [];
    for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
      const above = fitted.at.get(vertex);
      if (net.at[vertex * 2 + 1] <= 0 && !above) continue;
      vertices.push(vertex);
      at.push(...(above ?? [net.at[vertex * 2] / across, net.at[vertex * 2 + 1] / down + fitted.rows]));
    }
    cut.layered ??= layeredOf(item, positions, vertices, at, fitted.rows);
    laid.push({ item, on: { net: index, vertices: Uint32Array.from(vertices), at: Float32Array.from(at), layered: cut.layered } });
    const layer = ORDER.indexOf(item.tailored?.slot ?? '');
    const outer = solids.filter((cloth) => ORDER.indexOf(cloth.item.tailored?.slot ?? '') > layer);
    if (!cut.covered || cut.covered.by.length !== outer.length || outer.some((cloth, one) => cloth.item !== cut.covered!.by[one])) {
      cut.covered = { by: outer.map((cloth) => cloth.item), rows: coveredOf(places, columns, outer) };
    }
    return {
      columns, rows: rows + fitted.rows, round, fitted: fitted.rows, fits: fitsOf(rows + fitted.rows, columns, fitted.rows, cut.covered.rows), places: Float32Array.from(places, (value) => value * KIT_METRES), bones: Uint8Array.from(hangs.bones), shares: Float32Array.from(hangs.shares),
      under: on.over[Math.max(0, layer - 1)].map((far) => -far * KIT_METRES), feel: net.feel,
    };
  });
  return { fabrics: { bones: bones.map((bone) => kit.bones[bone].name), body: lain, sheets }, bones, laid };
};

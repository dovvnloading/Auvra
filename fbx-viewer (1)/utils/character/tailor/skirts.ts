import { bodyMapOf } from './bodyMap';
import { ClothMesh } from './clothMesh';
import type { CutCloth, EdgeName, Net, OnBody, PieceName } from './cutting';
import type { TailorsKit } from './layers';

/** Cloth that hangs free below the hips: a skirt, and the lower part of a dress or a coat. */

/** Cloth lies on the body down to here; what goes on below hangs from its edge. */
export const FREE_FROM = 0.15;
/** Cloth hanging free moves with the thighs, whatever is below the knees. */
const THIGH = -2.9;

/** A vertex hanging free: straight below one on the edge of the cloth on the body, and how high, as the kit's own body has it. */
export interface Hanging { from: number; y: number }

const smooth = (value: number, from: number, to: number): number => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** The edges of one name one after another, as triangles go round them; `closed` if the last runs into the first. */
export const chainOf = (mesh: ClothMesh, rims: ReadonlyMap<number, EdgeName>, name: EdgeName): { vertices: number[]; triangles: number[]; closed: boolean } => {
  const next = new Map<number, { to: number; triangle: number }>();
  const { triangles } = mesh;
  for (let at = 0; at < triangles.length; at += 1) {
    const [a, b] = [triangles[at], triangles[at % 3 === 2 ? at - 2 : at + 1]];
    if (rims.get(ClothMesh.edge(a, b)) === name) next.set(a, { to: b, triangle: Math.floor(at / 3) });
  }
  const ends = new Set([...next.values()].map(({ to }) => to));
  const start = [...next.keys()].find((vertex) => !ends.has(vertex)) ?? next.keys().next().value;
  const out = { vertices: [] as number[], triangles: [] as number[], closed: false };
  for (let at = start; at !== undefined;) {
    out.vertices.push(at);
    const step = next.get(at);
    if (!step) break;
    out.triangles.push(step.triangle);
    if (step.to === start) {
      out.closed = true;
      break;
    }
    at = step.to;
  }
  return out;
};

/** Lets cloth cut to FREE_FROM go on down to a height: its vertices, and the net those make with the edge they hang from. */
export const hangFree = (kit: TailorsKit, { mesh, spots, pieces, sewn, rims }: Pick<CutCloth, 'mesh' | 'spots' | 'pieces' | 'sewn' | 'rims'>, to: number, fine: number): { hanging: Map<number, Hanging>; net: Net } => {
  const { vertices, triangles: over, closed } = chainOf(mesh, rims, 'hem');
  const hanging = new Map<number, Hanging>();
  const rows = Math.max(1, Math.round((FREE_FROM - to) / (fine * 1.1)));
  const { triangles: skin, arm } = bodyMapOf(kit);
  const base = kit.basePositions;
  const legs = [...new Set(skin)].filter((vertex) => Math.abs(arm[vertex]) < 0.1 && base[vertex * 3 + 1] < 0.6 && base[vertex * 3 + 1] > THIGH - 0.3);
  const nearest = (x: number, y: number, z: number): number => {
    let [best, least] = [legs[0], Infinity];
    for (const vertex of legs) {
      const apart = (base[vertex * 3] - x) ** 2 + (base[vertex * 3 + 1] - y) ** 2 + (base[vertex * 3 + 2] - z) ** 2;
      if (apart < least) [best, least] = [vertex, apart];
    }
    return best;
  };
  let row = vertices;
  const points = [...vertices];
  const pieceOver = (column: number): PieceName => pieces[over[(column + over.length) % over.length]];
  for (let down = 1; down <= rows; down += 1) {
    const y = FREE_FROM + ((to - FREE_FROM) * down) / rows;
    const below = vertices.map((from) => {
      const spot = spots[from];
      const x = spot.right ? -spot.x : spot.x;
      const held = Math.max(y, THIGH);
      const left = smooth(x, -0.9, 0.9);
      const vertex = mesh.count;
      mesh.on.push(nearest(Math.max(0.3, x), held, spot.z), nearest(Math.min(-0.3, x), held, spot.z), nearest(x, held, spot.z));
      mesh.shares.push(left, 1 - left, 0);
      mesh.places.push(x, y, spot.z);
      spots.push({ ...spot, y } satisfies OnBody);
      hanging.set(vertex, { from, y });
      return vertex;
    });
    for (let column = 0; column < over.length; column += 1) {
      const after = (column + 1) % vertices.length;
      const [a, b, c, d] = [row[column], row[after], below[column], below[after]];
      // Cut across by turns, so that it bends as easily either way.
      if ((column + down) % 2) mesh.triangles.push(b, a, c, b, c, d);
      else mesh.triangles.push(b, a, d, a, c, d);
      pieces.push(pieceOver(column), pieceOver(column));
      if (down === rows) rims.set(ClothMesh.edge(c, d), 'hem');
      if (down === 1) rims.delete(ClothMesh.edge(a, b));
    }
    points.push(...below);
    vertices.forEach((_, column) => {
      const edge = ClothMesh.edge(row[column], below[column]);
      if (!closed && (column === 0 || column === vertices.length - 1)) rims.set(edge, 'front');
      else if (pieceOver(column) !== pieceOver(column - 1)) sewn.set(edge, pieceOver(column).endsWith('front') && pieceOver(column - 1).endsWith('front') ? 'middle' : 'side');
    });
    row = below;
  }
  return { hanging, net: { columns: vertices.length, rows: rows + 1, round: closed, points } };
};

import { ClothMesh } from './clothMesh';
import { PIECES, type CutCloth, type EdgeName, type PieceName, type SeamName } from './cutting';
import type { FlatCloth } from './pieces';
import type { TrimKind } from './clothShader';
import { stripLines, type Strip } from './strips';

/** How an edge or a seam is finished, in decimetres but for heights, which are millimetres. */
export interface Finish {
  /** How wide the cloth folded over or the ribbing at it is. */
  band?: number;
  ribbed?: boolean;
  /** How far in its rows of stitches run. */
  rows?: readonly number[];
  /** How deep a groove it leaves. */
  deep?: number;
  /** How much thicker the folded cloth is. */
  fold?: number;
  /** How much the cloth puckers along it, 0 to 1. */
  pucker?: number;
  /** What it is closed with, `off` its line and between two heights on the kit's own body. */
  closed?: Closing;
}

/** A zip, or buttons so far apart. `size` is half how wide they are. */
export interface Closing { kind: 'zip' | 'buttons'; from: number; to: number; every?: number; off?: number; size: number; colour: string; metal?: boolean }
const CLOSINGS = ['', 'zip', 'buttons'];

/** Something on a piece of cloth: a pocket, a button, a line of stitches. */
export interface Trim {
  kind: TrimKind;
  on: PieceName;
  /** It lies across this seam at its height, half on either piece, however far that is from the middle. */
  over?: SeamName;
  /** Its middle, by where on the kit's own body that is: across, the left side's above 0, and up. */
  at: readonly [number, number];
  /** So much further on the cloth, across and down. */
  by?: readonly [number, number];
  /** Half its size on the cloth, in decimetres. */
  half: readonly [number, number];
  round?: number;
  turn?: number;
  colour?: string;
  /** It is metal; a patch is stitched round twice; a band keeps its own colour. */
  strong?: boolean;
  /** It is a loop for a belt: with one through it, it is made and not drawn (buckles.ts). */
  loop?: boolean;
}

/** Trims with their middles found on the flat cloth. */
export const trimsOn = ({ spots, pieces, sewn }: CutCloth, { corners, triangles, cloth }: FlatCloth, trims: readonly Trim[]): Trim[] => trims.flatMap((trim) => {
  if (trim.over) {
    // The seam near there as a straight line, down the cloth.
    const on: [height: number, x: number, y: number][] = [];
    triangles.forEach((corner, at) => {
      const to = triangles[at % 3 === 2 ? at - 2 : at + 1];
      if (pieces[Math.floor(at / 3)] !== trim.on || sewn.get(ClothMesh.edge(corners[corner], corners[to])) !== trim.over) return;
      const height = (spots[corners[corner]].y + spots[corners[to]].y) / 2 - trim.at[1];
      if (Math.abs(height) < 0.8) on.push([height, (cloth[corner * 2] + cloth[to * 2]) / 2, (cloth[corner * 2 + 1] + cloth[to * 2 + 1]) / 2]);
    });
    if (on.length < 2) return [];
    const mean = [0, 1, 2].map((axis) => on.reduce((sum, one) => sum + one[axis], 0) / on.length);
    const spread = on.reduce((sum, [height]) => sum + (height - mean[0]) ** 2, 0) || 1;
    const [slopeX, slopeY] = [1, 2].map((axis) => on.reduce((sum, one) => sum + (one[0] - mean[0]) * (one[axis] - mean[axis]), 0) / spread);
    return [{ ...trim, at: [mean[1] - slopeX * mean[0], mean[2] - slopeY * mean[0]] as const, turn: Math.atan2(slopeX, -slopeY) }];
  }
  let least = Infinity;
  let middle: [number, number] | null = null;
  const sleeve = trim.on.endsWith('sleeve');
  triangles.forEach((corner, at) => {
    if (pieces[Math.floor(at / 3)] !== trim.on) return;
    const spot = spots[corners[corner]];
    const [x, y] = sleeve ? [spot.front, spot.down] : [spot.right ? -spot.x : spot.x, spot.y];
    const apart = (x - trim.at[0]) ** 2 + (y - trim.at[1]) ** 2;
    if (apart >= least) return;
    least = apart;
    middle = [cloth[corner * 2] + (sleeve ? 0 : (trim.at[0] - x) * (trim.on.endsWith('back') ? -1 : 1)), cloth[corner * 2 + 1] + (sleeve ? 1 : -1) * (trim.at[1] - y)];
  });
  if (!middle) return [];
  const [x, y] = middle as [number, number];
  return [{ ...trim, at: [x + (trim.by?.[0] ?? 0), y + (trim.by?.[1] ?? 0)] as const }];
});

/** Numbers a corner of the picture is drawn from: where it is on the picture, on the body, how far from its edge and its seam and how far along them, where it is on the cloth, how those two are finished, and its piece. */
export const SOUP = 14;

export interface Sewn {
  soup: Float32Array;
  finishes: Float32Array;
  folds: Float32Array;
  /** What each is closed with: what that is, how far apart, how far off and how large; then from which height to which, and its colour. */
  closings: Float32Array;
  heights: Float32Array;
  colours: Float32Array;
}

const FAR = 9;
/** So near an edge, in decimetres, how far along it places are is evened out. */
const EVENED = 0.9;

interface Line { from: number; to: number; start: number; length: number; name: EdgeName | SeamName; rim: boolean }

const linearOf = (hex: string): number[] => [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255) ** 2.2);

/** Works out what the pictures of cut cloth are drawn from. `finishOf` says how each edge or seam of a piece is finished; `strip` is sewn on along the neckline. */
export const sew = ({ mesh, spots, rims, sewn, pieces, away }: CutCloth, flat: FlatCloth, finishOf: (name: EdgeName | SeamName, piece: PieceName, rim: boolean) => Finish, strip: Strip | null): Sewn => {
  const { corners, triangles, cloth, uvs, pieceOf } = flat;
  const uses = mesh.edges();
  // Every piece's outline, each edge of it with how far along it is.
  const next = new Map<number, number>();
  for (let at = 0; at < triangles.length; at += 1) {
    const [a, b] = [triangles[at], triangles[at % 3 === 2 ? at - 2 : at + 1]];
    const edge = ClothMesh.edge(corners[a], corners[b]);
    if (uses.get(edge)!.length === 1 || sewn.has(edge)) next.set(a, b);
  }
  const lines = new Map<number, Line[]>();
  const pieceAt = new Map<number, number>();
  triangles.forEach((corner, at) => pieceAt.set(corner, pieceOf[Math.floor(at / 3)]));
  const nameOf = (a: number, b: number): Pick<Line, 'name' | 'rim'> => {
    const edge = ClothMesh.edge(corners[a], corners[b]);
    const rim = rims.get(edge);
    return rim ? { name: rim, rim: true } : { name: sewn.get(edge)!, rim: false };
  };
  const walked = new Set<number>();
  for (const first of next.keys()) {
    if (walked.has(first)) continue;
    let along = 0;
    const piece = pieceAt.get(first)!;
    if (!lines.has(piece)) lines.set(piece, []);
    for (let corner = first; !walked.has(corner);) {
      walked.add(corner);
      const to = next.get(corner);
      if (to === undefined) break;
      const length = Math.hypot(cloth[to * 2] - cloth[corner * 2], cloth[to * 2 + 1] - cloth[corner * 2 + 1]);
      lines.get(piece)!.push({ from: corner, to, start: along, length, ...nameOf(corner, to) });
      along += length;
      corner = to;
    }
  }
  /** How far a place is from the nearest of some lines, how far along it is there, and which it is. */
  const nearest = (x: number, y: number, from: readonly Line[]): { apart: number; along: number; line: Line | null } => {
    let best = Infinity;
    let along = 0;
    let line: Line | null = null;
    for (const one of from) {
      const [ax, ay] = [cloth[one.from * 2], cloth[one.from * 2 + 1]];
      const [dx, dy] = [cloth[one.to * 2] - ax, cloth[one.to * 2 + 1] - ay];
      const share = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const apart = (ax + dx * share - x) ** 2 + (ay + dy * share - y) ** 2;
      if (apart < best) [best, along, line] = [apart, one.start + one.length * share, one];
    }
    return { apart: Math.sqrt(best), along, line };
  };
  const finishes: number[] = [];
  const folds: number[] = [];
  const closings: number[] = [];
  const heights: number[] = [];
  const colours: number[] = [];
  const numbers = new Map<string, number>();
  const kinds: string[] = [];
  const numberOf = (line: Pick<Line, 'rim' | 'name'> | null, piece: PieceName): number => {
    const key = line ? `${line.rim} ${line.name} ${piece}` : '';
    const known = numbers.get(key);
    if (known !== undefined) return known;
    const finish = line ? finishOf(line.name, piece, line.rim) : {};
    // Edges finished alike share one number: the shader has room for only so many.
    const own = JSON.stringify(finish);
    const alike = kinds.indexOf(own);
    numbers.set(key, alike < 0 ? kinds.length : alike);
    if (alike >= 0) return alike;
    kinds.push(own);
    const { band = 0, ribbed = false, rows = [], deep = 0, fold = 0, pucker = 0, closed } = finish;
    finishes.push(band, ribbed ? 1 : 0, rows[0] ?? 0, rows[1] ?? 0);
    folds.push(deep, fold, pucker, 0);
    closings.push(closed ? CLOSINGS.indexOf(closed.kind) : 0, closed?.every ?? 1, closed?.off ?? 0, closed?.size ?? 0);
    heights.push(closed?.from ?? 0, closed?.to ?? 0);
    colours.push(...linearOf(closed?.colour ?? '#000000'), closed?.metal ? 1 : 0);
    return kinds.length - 1;
  };
  numberOf(null, 'other');
  const groups = new Map([...lines].map(([piece, held]) => {
    const byName = new Map<string, Line[]>();
    for (const line of held) {
      const key = `${line.rim} ${line.name}`;
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key)!.push(line);
    }
    return [piece, byName];
  }));
  const known = new Map<string, { apart: number; along: number }>();
  const beside = new Map<number, Set<number>>();
  triangles.forEach((corner, at) => {
    if (!beside.has(corner)) beside.set(corner, new Set());
    for (const other of [triangles[at % 3 === 2 ? at - 2 : at + 1], triangles[at % 3 ? at - 1 : at + 2]]) beside.get(corner)!.add(other);
  });
  /** How far each corner of a piece is from an edge of it and how far along: evened out near the edge, so that ribs and stitches run straight across. */
  const measure = (piece: number, key: string, held: readonly Line[]) => {
    const near: number[] = [];
    const off = away.get(held[0].name)!;
    for (const [corner, own] of pieceAt) {
      if (own !== piece) continue;
      const { along } = nearest(cloth[corner * 2], cloth[corner * 2 + 1], held);
      const apart = off[corners[corner]];
      known.set(`${corner} ${key}`, { apart, along });
      if (apart > 1e-4 && apart < EVENED) near.push(corner);
    }
    for (let round = 0; round < 16; round += 1) {
      for (const corner of near) {
        const mine = known.get(`${corner} ${key}`)!;
        const others = [...beside.get(corner)!].map((other) => known.get(`${other} ${key}`)!).filter(({ along }) => Math.abs(along - mine.along) < 1);
        if (others.length) mine.along += (others.reduce((sum, { along }) => sum + along, 0) / others.length - mine.along) * 0.6;
      }
    }
  };
  for (const [piece, byName] of groups) for (const [key, held] of byName) measure(piece, key, held);
  /** The edge and the seam that show at a place of a piece. Where two edges meet, ribbing runs through to the end and the other edge is drawn over it. */
  const bothNear = (x: number, y: number, byName: ReadonlyMap<string, Line[]>, piece: PieceName): (Line | null)[] => {
    // Nothing shows at a join, so what is near it is the next line.
    const found = [...byName.values()].filter((held) => held[0].name !== 'join').map((held) => ({ ...nearest(x, y, held), rim: held[0].rim })).sort((a, b) => a.apart - b.apart);
    const edges = found.filter(({ rim }) => rim);
    const edge = edges.find(({ line, apart }) => {
      const { ribbed, band = 0 } = finishOf(line!.name, piece, true);
      return ribbed && apart < band + 0.15;
    }) ?? edges[0];
    return [edge?.line ?? null, found.find((one) => one !== edge)?.line ?? null];
  };
  const soup = new Float32Array((triangles.length + (strip?.triangles.length ?? 0)) * SOUP);
  for (let triangle = 0; triangle * 3 < triangles.length; triangle += 1) {
    const on = [triangles[triangle * 3], triangles[triangle * 3 + 1], triangles[triangle * 3 + 2]];
    const [x, y] = [0, 1].map((axis) => (cloth[on[0] * 2 + axis] + cloth[on[1] * 2 + axis] + cloth[on[2] * 2 + axis]) / 3);
    const near = bothNear(x, y, groups.get(pieceOf[triangle])!, pieces[triangle]);
    const own = near.map((line) => numberOf(line, pieces[triangle]));
    on.forEach((corner, at) => {
      const measured = near.flatMap((line) => {
        if (!line) return [FAR, 0];
        const found = known.get(`${corner} ${line.rim} ${line.name}`)!;
        return [found.apart, found.along];
      });
      const spot = spots[corners[corner]];
      soup.set([
        uvs[corner * 2], uvs[corner * 2 + 1], spot.right ? -spot.x : spot.x, spot.y, spot.z, ...measured,
        cloth[corner * 2], cloth[corner * 2 + 1], ...own, PIECES.indexOf(pieces[triangle]),
      ], (triangle * 3 + at) * SOUP);
    });
  }
  if (strip) {
    const lined = stripLines(strip);
    const own = [numberOf({ name: 'collar', rim: true }, 'collar'), numberOf({ name: 'notch', rim: false }, 'collar'), PIECES.indexOf('collar')];
    const [left, top] = flat.others[0];
    strip.triangles.forEach((on, corner) => {
      const [along, across] = [strip.cloth[on * 2], strip.cloth[on * 2 + 1]];
      const { from } = strip.columns[on % strip.columns.length];
      const spot = spots[from];
      soup.set([left + along / flat.side, top + across / flat.side, spot.right ? -spot.x : spot.x, spot.y, spot.z, ...lined.subarray(on * 4, on * 4 + 4), along - strip.wide / 2, across, ...own], (triangles.length + corner) * SOUP);
    });
  }
  return { soup, finishes: Float32Array.from(finishes), folds: Float32Array.from(folds), closings: Float32Array.from(closings), heights: Float32Array.from(heights), colours: Float32Array.from(colours) };
};

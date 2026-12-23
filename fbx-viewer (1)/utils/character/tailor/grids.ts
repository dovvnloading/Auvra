import { bodyMapOf } from './bodyMap';
import { ClothMesh } from './clothMesh';
import { farFrom, onBody, type CutCloth, type EdgeName, type OnBody, type PieceName, type SeamName } from './cutting';
import type { TailorsKit } from './layers';

/** Cloth that is a strip to begin with, not cut to a body's shape: belts, scarves and ties. */

export interface Sheet {
  /** Its vertices along it, and across it from its lower edge up; the first runs to the left of where they face. */
  columns: number;
  rows: number;
  /** Its last column is beside its first. */
  round?: boolean;
  /** The columns it is cut apart at to lie flat. */
  apart?: readonly number[];
  piece: (column: number) => PieceName;
  /** Where each vertex is on the flat strip, in decimetres: along it and down. */
  flat: (column: number, row: number) => readonly [number, number];
  /** What of a vertex's place on the body the painter is told otherwise. */
  spot?: (column: number, row: number, spot: OnBody) => OnBody;
  /** There is no cloth between a column and the next, from a row to the one above. */
  gone?: (column: number, row: number) => boolean;
  /** What an edge between two of its vertices is called; `up` if it runs from row to row. */
  rim?: (column: number, row: number, up: boolean) => EdgeName;
  /** It hangs free: how far below where it comes free a vertex is, or less than 0 above that. */
  free?: (column: number, row: number) => number;
  /** Each vertex on the kit's own body, and where to look for the skin it hangs from if not there. */
  places: ArrayLike<number>;
  hangsFrom?: ArrayLike<number>;
}

/** Strips as cut cloth: each vertex hangs from the skin nearest to it. */
export const cutSheets = (kit: TailorsKit, sheets: readonly Sheet[]): CutCloth => {
  const { triangles: skin, arm, joints, skin: finder } = bodyMapOf(kit);
  const mesh = new ClothMesh(kit.basePositions);
  const pieces: PieceName[] = [];
  /** By vertex and by triangle: the sheet it is of; by triangle, its column too. */
  const sheetOf: number[] = [];
  const held: { sheet: number; column: number }[] = [];
  const sewn = new Map<number, SeamName>();
  const starts: number[] = [];
  sheets.forEach(({ columns, rows, round, apart = [], piece, gone, places, hangsFrom = places }, sheet) => {
    const start = mesh.count;
    starts.push(start);
    for (let vertex = 0; vertex < columns * rows; vertex += 1) {
      finder.find(hangsFrom[vertex * 3], hangsFrom[vertex * 3 + 1], hangsFrom[vertex * 3 + 2], 4);
      const { triangle, shares } = finder.found;
      mesh.add([skin[triangle * 3], skin[triangle * 3 + 1], skin[triangle * 3 + 2]], shares);
      // It is as large as it is, and not as the skin under it.
      for (let axis = 0; axis < 3; axis += 1) mesh.places[(start + vertex) * 3 + axis] = places[vertex * 3 + axis];
      sheetOf.push(sheet);
    }
    const at = (column: number, row: number) => start + row * columns + (column % columns);
    for (let column = 0; column < columns - (round ? 0 : 1); column += 1) {
      for (let row = 0; row < rows - 1; row += 1) {
        if (gone?.(column, row)) continue;
        mesh.triangles.push(at(column, row), at(column + 1, row), at(column + 1, row + 1), at(column, row), at(column + 1, row + 1), at(column, row + 1));
        pieces.push(piece(column), piece(column));
        held.push({ sheet, column }, { sheet, column });
      }
    }
    for (const column of apart) for (let row = 0; row < rows - 1; row += 1) sewn.set(ClothMesh.edge(at(column, row), at(column, row + 1)), 'join');
  });
  for (const edge of sewn.keys()) mesh.seams.add(edge);
  const placeIn = (vertex: number): { sheet: Sheet; column: number; row: number } => {
    const sheet = sheets[sheetOf[vertex]];
    const own = vertex - starts[sheetOf[vertex]];
    return { sheet, column: own % sheet.columns, row: Math.floor(own / sheet.columns) };
  };
  const rims = new Map<number, EdgeName>();
  for (const [edge, on] of mesh.edges()) {
    if (on.length !== 1) continue;
    const [one, two] = ClothMesh.ends(edge).map(placeIn);
    const up = one.row !== two.row;
    rims.set(edge, one.sheet.rim?.(Math.min(one.column, two.column), Math.min(one.row, two.row), up) ?? (up ? 'cuff' : one.row ? 'waist' : 'hem'));
  }
  const named = new Map<EdgeName | SeamName, number[]>();
  for (const [edge, name] of [...rims, ...sewn]) named.set(name, [...(named.get(name) ?? []), edge]);
  const ends = new Map<number, { end: number; down: number }>();
  const loose = sheets.filter(({ free }) => free);
  for (let vertex = 0; vertex < mesh.count; vertex += 1) {
    const { sheet, column, row } = placeIn(vertex);
    const down = sheet.free?.(column, row) ?? 0;
    if (down > 0) ends.set(vertex, { end: loose.indexOf(sheet) + 1, down });
  }
  return {
    mesh, rims, sewn, pieces, hanging: new Map(), ends, exact: true,
    spots: Array.from({ length: mesh.count }, (_, vertex) => {
      const own = onBody(joints, [mesh.places[vertex * 3], mesh.places[vertex * 3 + 1], mesh.places[vertex * 3 + 2]], mesh.mix(arm, vertex));
      const { sheet, column, row } = placeIn(vertex);
      return sheet.spot ? sheet.spot(column, row, own) : own;
    }),
    away: new Map([...named].map(([name, lines]) => [name, farFrom(mesh, lines, mesh.places, mesh.count)] as const)),
    laid: (vertex, triangle) => {
      // Where it comes back round, the last column's far side is a column further on.
      const { sheet, column, row } = placeIn(vertex);
      return sheet.flat(column < held[triangle].column ? column + sheet.columns : column, row);
    },
  };
};

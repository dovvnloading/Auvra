import { CLOTH_ATTRIBUTE } from '../../runtime/fabricData';
import type { KitSurface } from './kit';
import { simplified } from './lighter';
import { SHEETS_LIFTED, trianglesLeft, type MeshDetail, type MeshUse } from './modelBuild';
import { bendPoints } from './pose';
import { KIT_METRES } from './skeleton';
import { cornerTangents, domeEyeNormals, vertexNormals } from './surface';

/** The meshes of a character's model: made of the kit's surfaces, as light as they are to be, and written as glTF. */

export const FLOAT = 5126;
const UNSIGNED_BYTE = 5121;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
export const LINEAR = 9729;
export const LINEAR_MIPMAP_LINEAR = 9987;
export const REPEAT = 10497;

export type AccessorType = 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
const SIZES: Record<AccessorType, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** The binary chunk and the views and accessors into it. */
export class Chunk {
  readonly views: Record<string, unknown>[] = [];
  readonly accessors: Record<string, unknown>[] = [];
  private readonly parts: Uint8Array[] = [];
  private length = 0;

  view(bytes: Uint8Array, target?: number): number {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) {
      this.parts.push(new Uint8Array(pad));
      this.length += pad;
    }
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    this.parts.push(bytes);
    this.length += bytes.byteLength;
    return this.views.length - 1;
  }

  accessor(array: Float32Array | Uint8Array | Uint16Array | Uint32Array, componentType: number, type: AccessorType, target?: number, extra: Record<string, unknown> = {}): number {
    const view = this.view(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), target);
    this.accessors.push({ bufferView: view, componentType, count: array.length / SIZES[type], type, ...extra });
    return this.accessors.length - 1;
  }

  /** A VEC3 accessor of `count` items, zero except at `indices`, which take `values` in turn. */
  sparse(count: number, at: readonly number[], values: Float32Array, bounds: boolean): number {
    const wide = count > 65535;
    const indices = wide ? Uint32Array.from(at) : Uint16Array.from(at);
    const extra: Record<string, unknown> = {};
    if (bounds) {
      const min = [0, 0, 0];
      const max = [0, 0, 0];
      for (let at = 0; at < values.length; at += 3) {
        for (let axis = 0; axis < 3; axis += 1) {
          min[axis] = Math.min(min[axis], values[at + axis]);
          max[axis] = Math.max(max[axis], values[at + axis]);
        }
      }
      Object.assign(extra, { min, max });
    }
    this.accessors.push({
      componentType: FLOAT,
      count,
      type: 'VEC3',
      ...extra,
      sparse: {
        count: indices.length,
        indices: { bufferView: this.view(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength)), componentType: wide ? UNSIGNED_INT : UNSIGNED_SHORT },
        values: { bufferView: this.view(new Uint8Array(values.buffer, values.byteOffset, values.byteLength)) },
      },
    });
    return this.accessors.length - 1;
  }

  bytes(): Uint8Array {
    const out = new Uint8Array((this.length + 3) & ~3);
    let at = 0;
    for (const part of this.parts) {
      out.set(part, at);
      at += part.byteLength;
    }
    return out;
  }
}

const boundsOf = (positions: Float32Array): { min: number[]; max: number[] } => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let at = 0; at < positions.length; at += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], positions[at + axis]);
      max[axis] = Math.max(max[axis], positions[at + axis]);
    }
  }
  return { min, max };
};

/** The kit's points with a shape of the face made, and what that is called. */
export interface FaceMoved { name: string; body: Float32Array }

/** A mesh to write: a kit surface, its vertices' places (kit decimetres) and skinning, and its face movements. */
export interface MeshSource {
  name: string;
  /** What it is of, for how far it can be brought down. */
  use: MeshUse;
  surface: KitSurface;
  vertexCount: number;
  positions: Float32Array;
  /** Four joints and four weights per vertex. */
  joints: Uint16Array;
  weights: Float32Array;
  /** Where each vertex lies on what is simulated of its clothes, four numbers (runtime/fabricData.ts). */
  cloth?: Uint16Array;
  /** Triangles all of whose vertices are among these are left out. */
  hidden: Uint8Array | null;
  /** Vertices that stay where they are however light the mesh is made, as another goes on from them. */
  fixed?: Uint8Array;
  /** Only these triangles, by the index of their first corner, of a surface shared by several meshes. */
  only?: (at: number) => boolean;
  /** The part of its pictures the mesh's own pictures show: left, top, width and height. */
  window?: readonly [number, number, number, number];
  /** Its normals are bent into the clear domes over the eyes' irises. */
  eyes?: boolean;
  /** Written with tangents, which a picture of directions is read against. */
  tangents?: boolean;
  /** Each vertex's normal, for a mesh whose own triangles do not say. */
  normals?: Float32Array;
  /** Each vertex's tint, four bytes, or finer where one hair colour is many times as dark as another. */
  tints?: Uint8Array | Uint16Array;
  /** The vertices' places on the kit's points moved by a shape of the face, for what goes with the face; and whether that is seen only from a little way off, as teeth are, so that the least of it is left out. */
  moved?: (body: Float32Array) => Float32Array;
  coarse?: boolean;
  /** Its pictures have the shade it stands in. */
  shaded?: boolean;
  /** Light goes through it: it casts no shadow. */
  clear?: boolean;
  material: number;
}

/** Below these a vertex is not moved by a shape of the face (metres, and normal length): on skin, and on what is coarse. */
const STILL = 2e-5;
const UNTURNED = 0.004;
const COARSE = [1.5e-4, 0.06] as const;

/** What a shape of the face does to a mesh: which of its points it moves and how far, and which it turns. */
export interface MeshMove { name: string; placeAt: number[]; placeBy: number[]; turnAt: number[]; turnBy: number[] }

/** A mesh as a model has it, in metres, a place, normal and all else for each of its points. */
export interface BuiltMesh {
  name: string;
  use: MeshUse;
  count: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  joints: Uint16Array;
  weights: Float32Array;
  cloth: Uint16Array | null;
  tangents: Float32Array | null;
  tints: Uint8Array | Uint16Array | null;
  triangles: Uint32Array;
  moves: MeshMove[];
  material: number;
  shaded: boolean;
  clear: boolean;
}

/** The shapes a face has to keep its points for: those that open and shut what is cut into it. */
const OPENING: ReadonlySet<string> = new Set(['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthFunnel', 'mouthSmileLeft']);

/** What bends with the body, and is brought down as it does. */
const BENDS: ReadonlySet<MeshUse> = new Set(['body', 'cloth', 'shoes', 'hard']);

/** How far each pose, twelve numbers a joint, takes some points (decimetres) with four joints and weights each. */
const takenBy = (poses: readonly Float32Array[], points: Float32Array, joints: Uint16Array, weights: Float32Array): Float32Array[] => poses.map((pose) => {
  const out = new Float32Array(points.length);
  bendPoints(pose, points, joints, weights, out);
  for (let at = 0; at < out.length; at += 1) out[at] -= points[at];
  return out;
});

/** Which of a surface's corners some triangles use, and those triangles by their place among these. */
const numbered = (corners: ArrayLike<number>, among: number): { used: number[]; triangles: Uint32Array } => {
  const cornerOf = new Int32Array(among).fill(-1);
  const used: number[] = [];
  const triangles = new Uint32Array(corners.length);
  for (let at = 0; at < corners.length; at += 1) {
    const corner = corners[at];
    if (cornerOf[corner] < 0) {
      cornerOf[corner] = used.length;
      used.push(corner);
    }
    triangles[at] = cornerOf[corner];
  }
  return { used, triangles };
};

/** A mesh of the kit's as the model has it, with the shapes of the face that move it. */
export const buildMesh = (source: MeshSource, lift: number, shapes: readonly FaceMoved[], detail: MeshDetail = 'full', poses: readonly Float32Array[] = []): BuiltMesh => {
  const { surface, vertexCount, use } = source;
  // The triangles drawn, and the corners they use, numbered afresh.
  const drawn: number[] = [];
  for (let at = 0; at < surface.triangles.length; at += 3) {
    if (source.only && !source.only(at)) continue;
    const triangle = [surface.triangles[at], surface.triangles[at + 1], surface.triangles[at + 2]];
    if (source.hidden && triangle.every((corner) => source.hidden![surface.corners[corner]])) continue;
    drawn.push(...triangle);
  }
  const normals = source.normals ?? vertexNormals(surface, source.positions, vertexCount);
  if (source.eyes) domeEyeNormals(surface, source.positions, normals);

  /** Three numbers for each of some corners, from those of their vertices. */
  const atCorners = (corners: readonly number[], values: Float32Array): Float32Array => {
    const out = new Float32Array(corners.length * 3);
    corners.forEach((corner, at) => {
      const vertex = surface.corners[corner] * 3;
      out[at * 3] = values[vertex];
      out[at * 3 + 1] = values[vertex + 1];
      out[at * 3 + 2] = values[vertex + 2];
    });
    return out;
  };

  /** The joints that hold some corners, and by how much. */
  const hungAt = (corners: readonly number[]): [joints: Uint16Array, weights: Float32Array] => {
    const joints = new Uint16Array(corners.length * 4);
    const weights = new Float32Array(corners.length * 4);
    corners.forEach((corner, at) => {
      const vertex = surface.corners[corner];
      joints.set(source.joints.subarray(vertex * 4, vertex * 4 + 4), at * 4);
      weights.set(source.weights.subarray(vertex * 4, vertex * 4 + 4), at * 4);
    });
    return [joints, weights];
  };

  let { used, triangles } = numbered(drawn, surface.corners.length);
  // Locks are brought down whole, before they are laid.
  const wanted = use === 'locks' || use === 'fur' ? triangles.length / 3 : trianglesLeft(detail, use, triangles.length / 3);
  if (wanted < triangles.length / 3) {
    const positions = atCorners(used, source.positions);
    const uvs = new Float32Array(used.length * 2);
    used.forEach((corner, at) => uvs.set(surface.uvs.subarray(corner * 2, corner * 2 + 2), at * 2));
    const opening = use === 'face' && source.moved ? shapes.filter(({ name }) => OPENING.has(name)) : [];
    const fewer = simplified(triangles, {
      positions,
      normals: atCorners(used, normals),
      uvs,
      moves: opening.map(({ body }) => atCorners(used, source.moved!(body)).map((value, at) => value - positions[at])),
      bends: BENDS.has(use) ? takenBy(poses, positions, ...hungAt(used)) : [],
      ...(source.fixed ? { fixed: Uint8Array.from(used, (corner) => source.fixed![surface.corners[corner]]) } : {}),
    }, wanted);
    const of = used;
    ({ used, triangles } = numbered(Uint32Array.from(fewer, (point) => of[point]), surface.corners.length));
  }

  const count = used.length;
  const [left, top, width, height] = source.window ?? [0, 0, 1, 1];
  const cornerNormals = atCorners(used, normals);
  const out = use === 'sheets' ? SHEETS_LIFTED[detail] : 0;
  const positions = atCorners(used, source.positions).map((value, at) => (value + cornerNormals[at] * out) * KIT_METRES + (at % 3 === 1 ? lift : 0));
  const uvs = new Float32Array(count * 2);
  const [joints, weights] = hungAt(used);
  used.forEach((corner, at) => {
    uvs[at * 2] = (surface.uvs[corner * 2] - left) / width;
    uvs[at * 2 + 1] = (surface.uvs[corner * 2 + 1] - top) / height;
  });
  let tangents: Float32Array | null = null;
  if (source.tangents) {
    const all = cornerTangents(surface, source.positions, normals);
    tangents = new Float32Array(count * 4);
    for (const [at, corner] of used.entries()) tangents.set(all.subarray(corner * 4, corner * 4 + 4), at * 4);
  }
  let tints: Uint8Array | Uint16Array | null = null;
  if (source.tints) {
    tints = source.tints instanceof Uint16Array ? new Uint16Array(count * 4) : new Uint8Array(count * 4);
    for (const [at, corner] of used.entries()) tints.set(source.tints.subarray(surface.corners[corner] * 4, surface.corners[corner] * 4 + 4), at * 4);
  }

  let cloth: Uint16Array | null = null;
  if (source.cloth) {
    cloth = new Uint16Array(count * 4);
    for (const [at, corner] of used.entries()) cloth.set(source.cloth.subarray(surface.corners[corner] * 4, surface.corners[corner] * 4 + 4), at * 4);
  }

  // The face's shapes: only the points each moves are kept.
  const moves: MeshMove[] = [];
  const [still, unturned] = source.coarse || detail === 'low' ? COARSE : [STILL, UNTURNED];
  // How a jaw turns the teeth's light is not worth as much again as the teeth, but from right in front.
  const turned = !source.normals && (detail === 'full' || use !== 'mouth');
  if (source.moved) for (const { name, body } of shapes) {
    const moved = source.moved(body);
    // Normals given with a mesh stay as they are: how a face turns a beard's hairs is not worth its size.
    const movedNormals = turned ? vertexNormals(surface, moved, vertexCount) : normals;
    if (turned && source.eyes) domeEyeNormals(surface, moved, movedNormals);
    const move: MeshMove = { name, placeAt: [], placeBy: [], turnAt: [], turnBy: [] };
    used.forEach((corner, at) => {
      const vertex = surface.corners[corner] * 3;
      const dx = (moved[vertex] - source.positions[vertex]) * KIT_METRES;
      const dy = (moved[vertex + 1] - source.positions[vertex + 1]) * KIT_METRES;
      const dz = (moved[vertex + 2] - source.positions[vertex + 2]) * KIT_METRES;
      if (Math.abs(dx) > still || Math.abs(dy) > still || Math.abs(dz) > still) {
        move.placeAt.push(at);
        move.placeBy.push(dx, dy, dz);
      }
      if (!turned) return;
      const nx = movedNormals[vertex] - normals[vertex];
      const ny = movedNormals[vertex + 1] - normals[vertex + 1];
      const nz = movedNormals[vertex + 2] - normals[vertex + 2];
      if (Math.abs(nx) > unturned || Math.abs(ny) > unturned || Math.abs(nz) > unturned) {
        move.turnAt.push(at);
        move.turnBy.push(nx, ny, nz);
      }
    });
    if (move.placeAt.length) moves.push(move);
  }
  return {
    name: source.name, use, count, positions, normals: cornerNormals, uvs, joints, weights, cloth, tangents, tints, triangles, moves,
    material: source.material, shaded: Boolean(source.shaded), clear: Boolean(source.clear),
  };
};

/** A mesh as glTF has it. */
export interface WrittenMesh {
  name: string;
  primitives: Record<string, unknown>[];
  weights?: number[];
  extras?: { targetNames: string[] };
}

const writeTriangles = (chunk: Chunk, triangles: Uint32Array, count: number): number => {
  const wide = count > 65535;
  return chunk.accessor(wide ? triangles : Uint16Array.from(triangles), wide ? UNSIGNED_INT : UNSIGNED_SHORT, 'SCALAR', ELEMENT_ARRAY_BUFFER);
};

export const writeMesh = (chunk: Chunk, mesh: BuiltMesh): WrittenMesh => {
  const { count, tints } = mesh;
  const attributes: Record<string, number> = {
    POSITION: chunk.accessor(mesh.positions, FLOAT, 'VEC3', ARRAY_BUFFER, boundsOf(mesh.positions)),
    NORMAL: chunk.accessor(mesh.normals, FLOAT, 'VEC3', ARRAY_BUFFER),
    TEXCOORD_0: chunk.accessor(mesh.uvs, FLOAT, 'VEC2', ARRAY_BUFFER),
    JOINTS_0: chunk.accessor(mesh.joints, UNSIGNED_SHORT, 'VEC4', ARRAY_BUFFER),
    WEIGHTS_0: chunk.accessor(mesh.weights, FLOAT, 'VEC4', ARRAY_BUFFER),
  };
  if (mesh.cloth) attributes[CLOTH_ATTRIBUTE] = chunk.accessor(mesh.cloth, UNSIGNED_SHORT, 'VEC4', ARRAY_BUFFER);
  if (mesh.tangents) attributes.TANGENT = chunk.accessor(mesh.tangents, FLOAT, 'VEC4', ARRAY_BUFFER);
  if (tints) attributes.COLOR_0 = chunk.accessor(tints, tints instanceof Uint16Array ? UNSIGNED_SHORT : UNSIGNED_BYTE, 'VEC4', ARRAY_BUFFER, { normalized: true });
  const primitive: Record<string, unknown> = { attributes, indices: writeTriangles(chunk, mesh.triangles, count), material: mesh.material };
  if (mesh.moves.length) {
    primitive.targets = mesh.moves.map(({ placeAt, placeBy, turnAt, turnBy }) => ({
      POSITION: chunk.sparse(count, placeAt, Float32Array.from(placeBy), true),
      ...(turnAt.length ? { NORMAL: chunk.sparse(count, turnAt, Float32Array.from(turnBy), false) } : {}),
    }));
  }
  return {
    name: mesh.name,
    primitives: [primitive],
    ...(mesh.moves.length ? { weights: mesh.moves.map(() => 0), extras: { targetNames: mesh.moves.map(({ name }) => name) } } : {}),
  };
};

/** The share of its triangles each lighter version of a mesh for seeing it from farther off has. */
const DISTANCE_SHARES = [0.5, 0.25, 0.1] as const;
/** A mesh of fewer triangles has none, and no version has fewer than the last of these. */
const LEAST_FOR_DISTANCE = [300, 40] as const;

/** Lighter versions of a written mesh for seeing it from farther off, named as other tools know them, each with only triangles of its own. */
export const writeForDistance = (chunk: Chunk, mesh: BuiltMesh, written: WrittenMesh, lift: number, poses: readonly Float32Array[]): WrittenMesh[] => {
  const all = mesh.triangles.length / 3;
  if (all < LEAST_FOR_DISTANCE[0]) return [];
  const { positions, normals, uvs } = mesh;
  // Lips and eyelids keep the points they open with.
  const moves = mesh.moves.filter(({ name }) => OPENING.has(name)).map(({ placeAt, placeBy }) => {
    const move = new Float32Array(mesh.count * 3);
    placeAt.forEach((point, at) => move.set(placeBy.slice(at * 3, at * 3 + 3), point * 3));
    return move;
  });
  const standing = positions.map((value, at) => (at % 3 === 1 ? value - lift : value) / KIT_METRES);
  const bends = takenBy(poses, standing, mesh.joints, mesh.weights).map((taken) => taken.map((value) => value * KIT_METRES));
  const out: WrittenMesh[] = [];
  let last = all;
  for (const share of DISTANCE_SHARES) {
    const triangles = simplified(mesh.triangles, { positions, normals, uvs, moves, bends }, Math.max(LEAST_FOR_DISTANCE[1], Math.round(all * share)));
    if (triangles.length / 3 > last * 0.85) break;
    last = triangles.length / 3;
    out.push({ ...written, name: `${mesh.name}_LOD${out.length + 1}`, primitives: [{ ...written.primitives[0], indices: writeTriangles(chunk, triangles, mesh.count) }] });
  }
  return out;
};

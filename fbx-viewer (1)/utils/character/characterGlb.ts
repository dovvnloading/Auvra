import * as THREE from 'three';
import { encodePng } from '../../texturing/png';
import { writeGlb } from '../gltfContainer';
import { BodyShaper, addExpression, isOnFace } from './body';
import { SHADING_KEY, type ShadingModel } from '../../runtime/materials/shadingModel';
import { CLEAR_KEY, OWN_SHADE_KEY } from '../processing/ModelMaterials';
import { SWING_KEY } from '../../runtime/swing';
import { coveredBodyVertices, fitItem } from './fit';
import { growBeard, placeBeard } from './beard';
import { clothKey } from './clothLook';
import { BEARDS } from './detail';
import { beardCoils } from './coilyHair';
import { beardLook, dyedTints, hairLook, isDyed, naturalHair, paintedFor, paintedKey, type HairLook } from './hairDye';
import { sheetStrands, type StrandPlaces } from './hairStrands';
import { growHairLocks, lockSkinWeights, placeHairLocks, readStrandField, roomForLocks, type GrownLocks, type PlacedLocks } from './hairLocks';
import { beadPictures } from './beadwork';
import { gearPictures } from './gear';
import { jewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem, KitSurface } from './kit';
import { BEARD_ROUGHNESS, BEARD_SPECULAR, COILS_RELIEF, EYES, EYES_BRIGHTEST, FUR_SPECULAR, HAIR_DRAWN_OUT, HAIR_SPECULAR, HAIR_UNDER_SHADE, JEWELLERY_COAT, LENSES, MOUTH_SPECULAR, SPIT, TEETH_SHADE, coilsRoughness, hairHighlight, isPolished, roughnessOf } from './looks';
import { mouthLight } from './mouth';
import { furLook, furPaint } from './pelt';
import { movementClips, type MovementClip } from './movementClips';
import { buildOf } from './movements';
import { readRecipe, type CharacterRecipe } from './recipe';
import { KIT_METRES, characterSkeleton } from './skeleton';
import { FACE_SHAPES, SPEECH_SHAPES } from '../../runtime/face/faceNames';
import { eyeLook, skinLook } from './skin';
import { SkinPainter, type HairPicture } from './skinPainter';
import { heldOf, softParts, swingRig } from './softParts';
import { SKIN_PARTS, SKIN_PICTURES, SKIN_WINDOWS, isFaceTriangle, type SkinPart, type SkinPicture } from './skinParts';
import { cornerTangents, domeEyeNormals, vertexNormals } from './surface';
import { markOpened } from './stretchedLobes';
import type { Vector } from './vectors';
import { wornItems } from './worn';
import { tailoredFor } from './tailor/tailorRoom';
import { drawnIn, insideLegs, movedBy } from './underClothes';

/**
 * Writes a character as one rigged GLB: its body and everything it wears skinned to a 65-joint
 * humanoid skeleton named as most rigs name theirs, the shapes faces are driven by (runtime/face/faceNames.ts) as morph
 * targets named alike on every mesh they move, and its pictures baked (its painted skin and eyes, hair in its colour). The
 * face is a mesh of its own, so it can have pictures as large as the rest of the body's, and so are the
 * locks grown on its hair. The model is in metres, standing on y = 0 and facing +Z, and carries its
 * recipe so the creator can open it again.
 */

/** Where the recipe is kept: in the scene's extras, which the model loader puts on the model's root. */
export const RECIPE_KEY = 'auvraCharacter';

const FLOAT = 5126;
const UNSIGNED_BYTE = 5121;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const LINEAR = 9729;
const LINEAR_MIPMAP_LINEAR = 9987;
const REPEAT = 10497;

type AccessorType = 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
const SIZES: Record<AccessorType, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** The binary chunk and the views and accessors into it. */
class Chunk {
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

/** The colours of hair as a model holds them: finer numbers where there are several, as a dark one may be a hundredth of a fair one. */
const hairTints = (places: StrandPlaces, tints: Uint8Array | null, look: HairLook, painted = paintedFor(look)): Uint8Array | Uint16Array => {
  const count = places.along.length;
  const dyed = isDyed(look) || paintedKey(painted) !== paintedKey(paintedFor(look));
  const [out, most] = dyed ? [new Uint16Array(count * 4), 65535] : [new Uint8Array(count * 4), 255];
  const values = dyed ? dyedTints(places, tints, look, painted) : null;
  for (let at = 0; at < count * 4; at += 1) out[at] = at % 4 === 3 ? most : values ? Math.round(Math.min(1, values[(at >> 2) * 3 + (at % 4)]) * most) : tints ? tints[(at >> 2) * 3 + (at % 4)] : most;
  return out;
};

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
interface FaceMoved { name: string; body: Float32Array }

/** A mesh to write: a kit surface, its vertices' places (kit decimetres) and skinning, and its face movements. */
interface MeshSource {
  name: string;
  surface: KitSurface;
  vertexCount: number;
  positions: Float32Array;
  /** Four joints and four weights per vertex. */
  joints: Uint16Array;
  weights: Float32Array;
  /** Triangles all of whose vertices are among these are left out. */
  hidden: Uint8Array | null;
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

const writeMesh = (chunk: Chunk, source: MeshSource, lift: number, shapes: readonly FaceMoved[]): Record<string, unknown> => {
  const { surface, vertexCount } = source;
  // The triangles drawn, and the corners they use, numbered afresh.
  const cornerOf = new Int32Array(surface.corners.length).fill(-1);
  const used: number[] = [];
  const triangles: number[] = [];
  for (let at = 0; at < surface.triangles.length; at += 3) {
    if (source.only && !source.only(at)) continue;
    const triangle = [surface.triangles[at], surface.triangles[at + 1], surface.triangles[at + 2]];
    if (source.hidden && triangle.every((corner) => source.hidden![surface.corners[corner]])) continue;
    for (const corner of triangle) {
      if (cornerOf[corner] < 0) {
        cornerOf[corner] = used.length;
        used.push(corner);
      }
      triangles.push(cornerOf[corner]);
    }
  }
  const count = used.length;
  const normals = source.normals ?? vertexNormals(surface, source.positions, vertexCount);
  if (source.eyes) domeEyeNormals(surface, source.positions, normals);
  const [left, top, width, height] = source.window ?? [0, 0, 1, 1];
  const positions = new Float32Array(count * 3);
  const cornerNormals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const joints = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  used.forEach((corner, at) => {
    const vertex = surface.corners[corner];
    positions[at * 3] = source.positions[vertex * 3] * KIT_METRES;
    positions[at * 3 + 1] = source.positions[vertex * 3 + 1] * KIT_METRES + lift;
    positions[at * 3 + 2] = source.positions[vertex * 3 + 2] * KIT_METRES;
    cornerNormals.set(normals.subarray(vertex * 3, vertex * 3 + 3), at * 3);
    uvs[at * 2] = (surface.uvs[corner * 2] - left) / width;
    uvs[at * 2 + 1] = (surface.uvs[corner * 2 + 1] - top) / height;
    joints.set(source.joints.subarray(vertex * 4, vertex * 4 + 4), at * 4);
    weights.set(source.weights.subarray(vertex * 4, vertex * 4 + 4), at * 4);
  });
  const attributes: Record<string, number> = {
    POSITION: chunk.accessor(positions, FLOAT, 'VEC3', ARRAY_BUFFER, boundsOf(positions)),
    NORMAL: chunk.accessor(cornerNormals, FLOAT, 'VEC3', ARRAY_BUFFER),
    TEXCOORD_0: chunk.accessor(uvs, FLOAT, 'VEC2', ARRAY_BUFFER),
    JOINTS_0: chunk.accessor(joints, UNSIGNED_SHORT, 'VEC4', ARRAY_BUFFER),
    WEIGHTS_0: chunk.accessor(weights, FLOAT, 'VEC4', ARRAY_BUFFER),
  };
  if (source.tangents) {
    const all = cornerTangents(surface, source.positions, normals);
    const tangents = new Float32Array(count * 4);
    used.forEach((corner, at) => tangents.set(all.subarray(corner * 4, corner * 4 + 4), at * 4));
    attributes.TANGENT = chunk.accessor(tangents, FLOAT, 'VEC4', ARRAY_BUFFER);
  }
  if (source.tints) {
    const fine = source.tints instanceof Uint16Array;
    const tints = fine ? new Uint16Array(count * 4) : new Uint8Array(count * 4);
    used.forEach((corner, at) => tints.set(source.tints!.subarray(surface.corners[corner] * 4, surface.corners[corner] * 4 + 4), at * 4));
    attributes.COLOR_0 = chunk.accessor(tints, fine ? UNSIGNED_SHORT : UNSIGNED_BYTE, 'VEC4', ARRAY_BUFFER, { normalized: true });
  }
  const primitive: Record<string, unknown> = {
    attributes,
    indices: chunk.accessor(count > 65535 ? Uint32Array.from(triangles) : new Uint16Array(triangles), count > 65535 ? UNSIGNED_INT : UNSIGNED_SHORT, 'SCALAR', ELEMENT_ARRAY_BUFFER),
    material: source.material,
  };
  // The face's shapes: only the corners each moves are written.
  const targets: Record<string, number>[] = [];
  const targetNames: string[] = [];
  const [still, unturned] = source.coarse ? COARSE : [STILL, UNTURNED];
  if (source.moved) for (const { name, body } of shapes) {
    const moved = source.moved(body);
    // Normals given with a mesh stay as they are: how a face turns a beard's hairs is not worth its size.
    const movedNormals = source.normals ?? vertexNormals(surface, moved, vertexCount);
    if (source.eyes) domeEyeNormals(surface, moved, movedNormals);
    const placeAt: number[] = [];
    const placeBy: number[] = [];
    const turnAt: number[] = [];
    const turnBy: number[] = [];
    used.forEach((corner, at) => {
      const vertex = surface.corners[corner] * 3;
      const dx = (moved[vertex] - source.positions[vertex]) * KIT_METRES;
      const dy = (moved[vertex + 1] - source.positions[vertex + 1]) * KIT_METRES;
      const dz = (moved[vertex + 2] - source.positions[vertex + 2]) * KIT_METRES;
      if (Math.abs(dx) > still || Math.abs(dy) > still || Math.abs(dz) > still) {
        placeAt.push(at);
        placeBy.push(dx, dy, dz);
      }
      const nx = movedNormals[vertex] - normals[vertex];
      const ny = movedNormals[vertex + 1] - normals[vertex + 1];
      const nz = movedNormals[vertex + 2] - normals[vertex + 2];
      if (Math.abs(nx) > unturned || Math.abs(ny) > unturned || Math.abs(nz) > unturned) {
        turnAt.push(at);
        turnBy.push(nx, ny, nz);
      }
    });
    if (!placeAt.length) continue;
    targets.push({
      POSITION: chunk.sparse(count, placeAt, Float32Array.from(placeBy), true),
      ...(turnAt.length ? { NORMAL: chunk.sparse(count, turnAt, Float32Array.from(turnBy), false) } : {}),
    });
    targetNames.push(name);
  }
  if (targets.length) primitive.targets = targets;
  return {
    name: source.name,
    primitives: [primitive],
    ...(targets.length ? { weights: targets.map(() => 0), extras: { targetNames } } : {}),
  };
};

/** A movement as an animation of the model: its joints' turns, where its hips go, and what its face does on every mesh that has the movements for it. */
const writeClip = (chunk: Chunk, { name, times, turns, hips: moved, face }: MovementClip, { meshes, jointStart, hips, hipsAt }: {
  meshes: readonly Record<string, unknown>[]; jointStart: number; hips: number; hipsAt: readonly number[];
}): Record<string, unknown> => {
  const samplers: Record<string, unknown>[] = [];
  const channels: Record<string, unknown>[] = [];
  const whole = chunk.accessor(times, FLOAT, 'SCALAR', undefined, { min: [0], max: [times[times.length - 1]] });
  const start = chunk.accessor(times.slice(0, 1), FLOAT, 'SCALAR', undefined, { min: [0], max: [0] });
  const move = (node: number, path: 'rotation' | 'translation' | 'weights', keys: Float32Array, type: AccessorType, still = false) => {
    samplers.push({ input: still ? start : whole, output: chunk.accessor(keys, FLOAT, type), interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node, path } });
  };
  turns.forEach((keys, joint) => move(jointStart + joint, 'rotation', keys, 'VEC4', keys.length === 4));
  move(jointStart + hips, 'translation', moved.map((value, at) => value + hipsAt[at % 3]), 'VEC3');
  meshes.forEach((mesh, node) => {
    const names = (mesh.extras as { targetNames?: string[] } | undefined)?.targetNames ?? [];
    if (!names.some((target) => face.has(target))) return;
    const keys = new Float32Array(times.length * names.length);
    names.forEach((target, at) => face.get(target)?.forEach((amount, key) => { keys[key * names.length + at] = amount; }));
    move(node, 'weights', keys, 'SCALAR');
  });
  return { name, samplers, channels };
};

/** What a loose bone is called: loaders put up with letters, numbers, lines and dashes. */
const softBoneName = (chain: string, bone: number): string => `${chain.replaceAll(' ', '_')}_${bone + 1}`;

interface GltfNode {
  name: string;
  mesh?: number;
  skin?: number;
  translation?: number[];
  rotation?: number[];
  children?: number[];
  extras?: Record<string, unknown>;
}

const toLinear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

const hexColour = (hex: string): [number, number, number] => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];

/** A picture's pixels, as RGBA bytes. */
const pixelsOf = async (blob: Blob): Promise<{ width: number; height: number; data: Uint8ClampedArray }> => {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('This computer offers no canvas to read pictures with.');
    context.drawImage(bitmap, 0, 0);
    return { width: bitmap.width, height: bitmap.height, data: context.getImageData(0, 0, bitmap.width, bitmap.height).data };
  } finally {
    bitmap.close();
  }
};

interface Picture { bytes: Uint8Array; mimeType: string }

const fetchBlob = async (url: string): Promise<Blob> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('A picture of the character kit could not be loaded.');
  return response.blob();
};

/** A kit picture as it is stored. */
const storedPicture = async (urlOf: (name: string) => string, name: string): Promise<Picture> => ({
  bytes: new Uint8Array(await (await fetchBlob(urlOf(name))).arrayBuffer()),
  mimeType: name.endsWith('.png') ? 'image/png' : 'image/jpeg',
});

const pngOf = async (pixels: Uint8Array, width: number, height: number): Promise<Picture> => ({
  bytes: new Uint8Array(await (await encodePng(pixels, width, height, 4)).arrayBuffer()), mimeType: 'image/png',
});

/** Brows or lashes in the character's hair colour, with how much of them there is as alpha. */
const colouredPicture = async (urlOf: (name: string) => string, item: KitItem, hex: string): Promise<Picture> => {
  if (!item.material.alpha) throw new Error(`${item.label} has no picture to colour.`);
  const { width, height, data } = await pixelsOf(await fetchBlob(urlOf(item.material.alpha)));
  const flat = hexColour(hex).map((value) => Math.round(value * 255));
  const out = new Uint8Array(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    out.set(flat, pixel * 4);
    out[pixel * 4 + 3] = data[pixel * 4];
  }
  return pngOf(out, width, height);
};

/** Colour one step in this many: far finer than hair shows, and packs to a third less. */
const HAIR_COLOUR_STEP = 4;

/** Painted hair as one picture: its colour, and how much of it there is as alpha. */
const hairPicture = (colour: Uint8Array, cover: Uint8Array, size: number): Promise<Picture> => {
  // What is not hair takes the hair's own average, which filtering then blends into, and which packs to nothing.
  const sums = [0, 0, 0, 0];
  for (let at = 0; at < colour.length; at += 4) {
    if (cover[at] < 128) continue;
    for (let channel = 0; channel < 3; channel += 1) sums[channel] += colour[at + channel];
    sums[3] += 1;
  }
  const average = sums.slice(0, 3).map((sum) => Math.round(sum / Math.max(1, sums[3])));
  const out = new Uint8Array(colour.length);
  for (let at = 0; at < colour.length; at += 4) {
    const there = cover[at];
    for (let channel = 0; channel < 3; channel += 1) {
      out[at + channel] = there > 0 ? Math.min(255, Math.round(colour[at + channel] / HAIR_COLOUR_STEP) * HAIR_COLOUR_STEP) : average[channel];
    }
    out[at + 3] = there;
  }
  return pngOf(out, size, size);
};

/** The name of each kind of add-on's mesh in the model. */
const MESH_NAMES: Record<string, string> = {
  eyes: 'Eyes', teeth: 'Teeth', tongue: 'Tongue', eyebrows: 'Brows', eyelashes: 'Lashes', hair: 'Hair', jewellery: 'Piercings', beads: 'Hair beads',
  outfit: 'Outfit', shoes: 'Shoes', hat: 'Hat', top: 'Top', bottom: 'Bottom', over: 'Outerwear', hands: 'Gloves', waist: 'Belt', neck: 'Neckwear',
};

const SKIN_NAMES: Readonly<Record<SkinPart, string>> = { face: 'Face', body: 'Body' };

/**
 * Brows and lashes lie on the skin and are finer than a solid middle can show, so they are only blended:
 * a hair short of opaque, which the model loader takes as such.
 */
const FINE_HAIR_COVER = 0.99;

/** What says to this engine how a material takes light. Others leave it be. */
const shadedAs = (model: ShadingModel) => ({ extras: { [SHADING_KEY]: model } });

/** How hard each skin picture is packed: normals least, as packing them shows as blotches in the light. */
const SKIN_QUALITY: Readonly<Record<SkinPicture, number>> = { colour: 0.92, normal: 0.95, surface: 0.9 };

const jpegOf = async (canvas: OffscreenCanvas, quality: number): Promise<Picture> => {
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: 'image/jpeg' };
};

export interface CharacterGlbOptions {
  /** Where the kit's pictures are served from. */
  urlOf: (name: string) => string;
}

/** The rigged GLB of a character. */
export const buildCharacterGlb = async (kit: CharacterKit, recipe: CharacterRecipe, options: CharacterGlbOptions): Promise<ArrayBuffer> => {
  const { urlOf } = options;
  const shaper = new BodyShaper(kit);
  shaper.shape(recipe.macros, recipe.details, recipe.piercings, recipe);
  const positions = new Float32Array(shaper.positions);
  const items = wornItems(kit, recipe, positions, await tailoredFor(kit, recipe, positions));
  const fitted = items.map((item) => fitItem(item, positions));

  // Stand the lowest point of the body or anything worn on the floor.
  let lowest = Infinity;
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) lowest = Math.min(lowest, positions[vertex * 3 + 1]);
  for (const places of fitted) for (let at = 1; at < places.length; at += 3) lowest = Math.min(lowest, places[at]);
  const lift = -lowest * KIT_METRES;

  const skeleton = characterSkeleton(kit, positions);
  const soft = softParts(kit, items.map((item, index) => ({ item, positions: fitted[index] })), positions, skeleton, recipe.sway);
  const clips = movementClips(kit, positions, skeleton, buildOf(recipe.macros, skeleton, lowest), soft, recipe.takes);
  const { joints } = skeleton;
  // The bones of what is loose come after the joints.
  const jointOfBone = [...skeleton.jointOfBone];
  const softBones: { name: string; at: readonly number[]; turn: readonly number[]; parent: number; place: Vector }[] = [];
  soft?.chains.forEach(({ name, on, first, places }, chain) => soft.loose[chain].bones.forEach(({ at, turn }, bone) => {
    const index = joints.length + softBones.length;
    jointOfBone[first + bone] = index;
    const [x, y, z] = places[bone];
    softBones.push({
      name: softBoneName(name, bone), at, turn, parent: bone ? index - 1 : joints.findIndex((joint) => joint.name === on),
      place: [x * KIT_METRES, y * KIT_METRES + lift, z * KIT_METRES],
    });
  }));
  for (const joint of joints) joint.position = [joint.position[0], joint.position[1] + lift, joint.position[2]];

  // Each shape of the face, made on the body, which takes along what is on it (lashes, brows, eyes, teeth, tongue).
  const shapes = [...FACE_SHAPES, ...SPEECH_SHAPES].map(({ name }): FaceMoved => {
    const body = new Float32Array(positions);
    addExpression(kit, recipe.macros, positions, name, 1, body);
    return { name, body };
  });

  const chunk = new Chunk();
  const images: Record<string, unknown>[] = [];
  const textures: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [];
  const addTexture = (picture: Picture): number => {
    images.push({ bufferView: chunk.view(picture.bytes), mimeType: picture.mimeType });
    textures.push({ source: images.length - 1, sampler: 0 });
    return textures.length - 1;
  };

  // The painted pictures: from a painter of its own, so the stage painting its next skin meanwhile cannot change them.
  const painter = new SkinPainter(kit, urlOf);
  let eyesTexture = 0;
  let eyesGlow: number | null = null;
  const teethTextures = {} as Record<SkinPicture, number>;
  // Hair's sheets and the tufts its locks wear: colour and alpha in one, and which way strands face.
  const hairTextures = new Map<KitItem, Record<'sheets' | 'locks', { colour: number; normal: number }>>();
  const dyedTextures = new Map<KitItem, number>();
  const tailoredTextures = new Map<KitItem, Record<SkinPicture, number>>();
  const { hairColour } = recipe;
  const hair = hairLook(recipe);
  const hairPaint = paintedFor(hair);
  const beard = beardLook(recipe);
  const beardStyle = BEARDS.find(({ id }) => id === recipe.beard);
  let whiskers = { colour: 0, normal: 0 };
  let coils = { colour: 0, normal: 0 };
  let fur = { colour: 0, normal: 0 };
  try {
    const look = skinLook(kit, recipe, positions);
    if (!(await painter.prepare(look))) throw new Error('The skin could not be painted.');
    for (const part of SKIN_PARTS) {
      const texture = async (picture: SkinPicture) => ({ index: addTexture(await jpegOf(painter.paint(look, part, picture), SKIN_QUALITY[picture])) });
      const colour = await texture('colour');
      const surface = await texture('surface');
      materials.push({
        name: part === 'face' ? 'Face skin' : 'Skin',
        pbrMetallicRoughness: { baseColorTexture: colour, metallicRoughnessTexture: surface, metallicFactor: 0, roughnessFactor: 1 },
        normalTexture: await texture('normal'),
        occlusionTexture: surface,
        ...shadedAs('skin'),
      });
    }
    eyesTexture = addTexture(await jpegOf(painter.paintEyes(eyeLook(recipe)), 0.92));
    if (recipe.fantasy.eyes.glow > 0) eyesGlow = addTexture(await jpegOf(painter.paintEyes(eyeLook(recipe), true), 0.92));
    for (const picture of SKIN_PICTURES) teethTextures[picture] = addTexture(await jpegOf(painter.paintTeeth(recipe.teeth, picture), SKIN_QUALITY[picture]));
    const written = async (paint: (picture: HairPicture) => OffscreenCanvas) => {
      const size = paint('colour').width;
      const colour = painter.pixels();
      paint('cover');
      const picture = addTexture(await hairPicture(colour, painter.pixels(), size));
      return { colour: picture, normal: addTexture(await jpegOf(paint('normal'), 0.9)) };
    };
    for (const item of items) {
      if (!item.material.strands) continue;
      if (!(await painter.prepareHair(item))) throw new Error('The hair could not be painted.');
      hairTextures.set(item, { sheets: await written((picture) => painter.paintHair(picture, hairPaint)), locks: await written((picture) => painter.paintTufts(picture, hairPaint)) });
    }
    for (const item of items) {
      if (item.kind !== 'clothes' || !clothKey(item.id, recipe.cloth)) continue;
      await painter.prepareCloth(item);
      dyedTextures.set(item, addTexture(await jpegOf(painter.paintCloth(item, recipe.cloth), 0.9)));
    }
    for (const item of items) {
      const made = item.tailored && recipe.clothes[item.tailored.slot];
      if (!item.tailored || !made) continue;
      const pictures = {} as Record<SkinPicture, number>;
      for (const picture of SKIN_PICTURES) pictures[picture] = addTexture(await jpegOf(painter.paintTailored(item.tailored.cloth, made.look, picture), SKIN_QUALITY[picture]));
      tailoredTextures.set(item, pictures);
    }
    if (items.some((item) => item.material.coils)) coils = await written((picture) => painter.paintCoils(picture, hairPaint));
    if (items.some((item) => item.material.fur)) fur = await written((picture) => painter.paintTufts(picture, furPaint(recipe)));
    if (beardStyle) whiskers = await written((picture) => painter.paintWhiskers(picture, paintedFor(beard)));
  } finally {
    painter.dispose();
  }
  const skinJoints = (bones: Uint8Array, count: number): Uint16Array => {
    const out = new Uint16Array(count * 4);
    for (let at = 0; at < count * 4; at += 1) out[at] = jointOfBone[bones[at]];
    return out;
  };
  const bodyWeights = new Float32Array(kit.bodyVertexCount * 4);
  for (let at = 0; at < bodyWeights.length; at += 1) bodyWeights[at] = kit.weightValues[at] / 255;
  const bodyJoints = skinJoints(kit.weightBones, kit.bodyVertexCount);
  const hidden = coveredBodyVertices(kit, items);
  markOpened(kit, recipe.piercings, hidden);
  const { triangles: bodyTriangles, uvs: bodyUvs } = kit.body;
  const outfit = items.find(({ slot }) => slot === 'outfit');
  const drawn = drawnIn(kit, items, positions);
  const drawnBody = movedBy(positions, drawn);
  const meshSources: MeshSource[] = SKIN_PARTS.map((part, material) => ({
    name: SKIN_NAMES[part],
    surface: kit.body,
    vertexCount: kit.bodyVertexCount,
    positions: drawnBody,
    joints: bodyJoints,
    weights: bodyWeights,
    hidden,
    only: (at) => isFaceTriangle(bodyUvs, bodyTriangles[at], bodyTriangles[at + 1], bodyTriangles[at + 2]) === (part === 'face'),
    window: SKIN_WINDOWS[part],
    // A jaw takes the top of the neck along, which is the body's.
    moved: (body) => movedBy(body, drawn),
    material,
  }));

  const highlightOf = (hex: string, shine = HAIR_SPECULAR) => ({ specularFactor: shine, specularColorFactor: hairHighlight(hexColour(hex).map(toLinear) as [number, number, number]) });
  /** Adds a mesh of locks and what it is made of. */
  const addLocks = (
    { name, label, roughness, shine, dyed, pictures }: { name: string; label: string; roughness: number; shine?: number; dyed: HairLook; pictures: { colour: number; normal: number } },
    locks: GrownLocks, placed: PlacedLocks, held: { bones: Uint8Array; weights: Float32Array }, moved?: MeshSource['moved'],
  ): void => {
    materials.push({
      name: label,
      pbrMetallicRoughness: { baseColorTexture: { index: pictures.colour }, metallicFactor: 0, roughnessFactor: roughness },
      normalTexture: { index: pictures.normal },
      alphaMode: 'BLEND',
      doubleSided: true,
      extensions: { KHR_materials_anisotropy: { anisotropyStrength: HAIR_DRAWN_OUT }, KHR_materials_specular: highlightOf(dyed.colour, shine) },
      ...shadedAs('hair'),
    });
    meshSources.push({
      name,
      surface: { corners: Uint16Array.from({ length: locks.count }, (_, point) => point), uvs: locks.uvs, triangles: locks.triangles },
      vertexCount: locks.count,
      positions: placed.positions,
      normals: placed.normals,
      joints: skinJoints(held.bones, locks.count),
      weights: held.weights,
      hidden: null,
      tangents: true,
      tints: hairTints(locks.strands, locks.tints, dyed),
      ...(moved ? { moved } : {}),
      material: materials.length - 1,
    });
  };

  if (beardStyle) {
    const grown = growBeard(kit, beardStyle, beardCoils(recipe));
    const placedOn = (body: Float32Array): PlacedLocks => {
      const placed = roomForLocks(grown);
      placeBeard(grown, kit.body, body, vertexNormals(kit.body, body, kit.bodyVertexCount), placed);
      return placed;
    };
    addLocks(
      { name: 'Beard', label: beardStyle.label, roughness: BEARD_ROUGHNESS, dyed: beard, shine: BEARD_SPECULAR, pictures: whiskers },
      grown, placedOn(positions), lockSkinWeights(grown, kit.body, kit.weightBones, bodyWeights),
      (body) => placedOn(body).positions,
    );
    meshSources[meshSources.length - 1].coarse = true;
  }

  for (const [index, item] of items.entries()) {
    const look = item.material;
    let texture: number | undefined;
    /** A picture of how rough it is and what of it is metal. */
    let surface: number | undefined;
    /** The relief of something grown. */
    let grownRelief: number | undefined;
    const extensions: Record<string, unknown> = {};
    if (item.kind === 'eyes') {
      texture = eyesTexture;
      extensions.KHR_materials_clearcoat = { clearcoatFactor: EYES.coat, clearcoatRoughnessFactor: EYES.coatRoughness };
      if (eyesGlow !== null) extensions.KHR_materials_emissive_strength = { emissiveStrength: recipe.fantasy.eyes.glow * EYES_BRIGHTEST };
    } else if (item.kind === 'teeth') {
      texture = teethTextures.colour;
      surface = teethTextures.surface;
      extensions.KHR_materials_clearcoat = { clearcoatFactor: SPIT.coat, clearcoatRoughnessFactor: SPIT.coatRoughness };
    } else if (item.kind === 'jewellery' || item.kind === 'beads' || item.kind === 'gear' || item.kind === 'lenses' || item.kind === 'part') {
      const { width, height, colour, surface: made, normal: relief } = item.kind === 'beads' ? beadPictures(recipe.hairBeads) : item.kind === 'jewellery' ? jewelleryPictures(recipe.piercings) : gearPictures(item.id, recipe)!;
      texture = addTexture(await pngOf(colour, width, height));
      surface = addTexture(await pngOf(made, width, height));
      if (relief) grownRelief = addTexture(await pngOf(relief, width, height));
      if (isPolished(item)) extensions.KHR_materials_clearcoat = { clearcoatFactor: JEWELLERY_COAT.coat, clearcoatRoughnessFactor: JEWELLERY_COAT.coatRoughness };
      if (item.kind === 'lenses') {
        extensions.KHR_materials_clearcoat = { clearcoatFactor: LENSES.coat, clearcoatRoughnessFactor: LENSES.coatRoughness };
        extensions.KHR_materials_ior = { ior: LENSES.bends };
      }
    } else if (item.kind === 'eyebrows' || item.kind === 'eyelashes') {
      texture = addTexture(await colouredPicture(urlOf, item, recipe.browColour ?? naturalHair(recipe)));
    } else if (look.coils) {
      texture = coils.colour;
      extensions.KHR_materials_specular = highlightOf(hairColour, look.coils);
    } else if (look.fur) {
      texture = fur.colour;
      extensions.KHR_materials_specular = highlightOf(furLook(recipe, item.id).colour, FUR_SPECULAR);
    } else if (hairTextures.has(item)) {
      texture = hairTextures.get(item)!.sheets.colour;
    } else if (tailoredTextures.has(item)) {
      ({ colour: texture, surface } = tailoredTextures.get(item)!);
    } else if (dyedTextures.has(item)) {
      texture = dyedTextures.get(item);
    } else if (look.texture) {
      texture = addTexture(await storedPicture(urlOf, look.texture));
    }
    if (look.strands) {
      extensions.KHR_materials_anisotropy = { anisotropyStrength: HAIR_DRAWN_OUT, anisotropyTexture: { index: addTexture(await storedPicture(urlOf, look.strands)) } };
      extensions.KHR_materials_specular = highlightOf(hairColour);
    }
    if (item.kind in MOUTH_SPECULAR) extensions.KHR_materials_specular = { specularFactor: MOUTH_SPECULAR[item.kind] };
    const normal = grownRelief ?? (item.kind === 'teeth' ? teethTextures.normal : tailoredTextures.has(item) ? tailoredTextures.get(item)!.normal : look.coils ? coils.normal : look.fur ? fur.normal : hairTextures.get(item)?.sheets.normal ?? (look.normal ? addTexture(await storedPicture(urlOf, look.normal)) : undefined));
    const shade = item.kind === 'teeth' ? TEETH_SHADE : look.strands ? HAIR_UNDER_SHADE : 1;
    const fine = item.kind === 'eyebrows' || item.kind === 'eyelashes';
    const seeThrough = look.mode !== 'opaque' && (item.kind === 'hair' || item.kind === 'fur' || fine);
    materials.push({
      name: item.label,
      pbrMetallicRoughness: {
        ...(texture !== undefined ? { baseColorTexture: { index: texture } } : {}),
        ...(shade !== 1 || fine || item.kind === 'lenses' ? { baseColorFactor: [shade, shade, shade, fine ? FINE_HAIR_COVER : item.kind === 'lenses' ? LENSES.cover : 1] } : {}),
        ...(surface !== undefined ? { metallicRoughnessTexture: { index: surface }, metallicFactor: 1, roughnessFactor: 1 } : { metallicFactor: 0, roughnessFactor: look.coils ? coilsRoughness(look.coils) : roughnessOf(item) }),
      },
      ...(item.kind === 'teeth' || tailoredTextures.has(item) ? { occlusionTexture: { index: surface } } : {}),
      ...(item.kind === 'eyes' && eyesGlow !== null ? { emissiveTexture: { index: eyesGlow }, emissiveFactor: [1, 1, 1] } : {}),
      ...(normal !== undefined ? { normalTexture: { index: normal, ...(look.coils ? { scale: COILS_RELIEF } : {}) } } : {}),
      // Hair is cards: blended, which the model loader draws as a solid middle and a soft edge.
      ...(seeThrough || item.kind === 'lenses' ? { alphaMode: 'BLEND' } : {}),
      ...(look.doubleSided ? { doubleSided: true } : {}),
      ...(Object.keys(extensions).length ? { extensions } : {}),
      ...(item.kind === 'hair' || item.kind === 'fur' ? shadedAs('hair') : {}),
    });
    const { bones, weights } = heldOf(kit, item);
    const light = mouthLight(kit, item);
    const tints = light ? Uint8Array.from({ length: item.vertexCount * 4 }, (_, at) => (at % 4 === 3 ? 255 : Math.round(light[at >> 2] * 255)))
      : item.grown ? (look.fur ? hairTints(item.grown.strands, item.grown.tints, furLook(recipe, item.id), furPaint(recipe)) : hairTints(item.grown.strands, item.grown.tints, hair))
        : look.strands && isDyed(hair) ? hairTints(sheetStrands(item, () => fitItem(item, kit.basePositions)), null, hair) : null;
    meshSources.push({
      name: MESH_NAMES[item.tailored?.slot ?? item.slot ?? item.kind] ?? item.label,
      surface: item.surface,
      vertexCount: item.vertexCount,
      positions: fitted[index],
      joints: skinJoints(bones, item.vertexCount),
      weights,
      hidden: item.slot === 'shoes' && outfit ? insideLegs(kit, item, outfit) : null,
      eyes: item.kind === 'eyes',
      ...(item.grown ? { normals: item.grown.normals } : {}),
      ...(tints ? { tints } : {}),
      tangents: Boolean(look.strands),
      ...(isOnFace(kit, item) ? { moved: (body: Float32Array) => fitItem(item, body, undefined, positions), coarse: item.kind === 'teeth' } : {}),
      shaded: item.kind === 'teeth',
      clear: item.kind === 'lenses',
      material: materials.length - 1,
    });

    const tufts = hairTextures.get(item)?.locks;
    if (!tufts) continue;
    const asGrown = item.laidFrom ?? item;
    const locks = growHairLocks(asGrown, fitItem(asGrown, kit.basePositions), await readStrandField(item, urlOf));
    const placed = roomForLocks(locks);
    placeHairLocks(locks, item.surface, fitted[index], vertexNormals(item.surface, fitted[index], item.vertexCount), placed);
    addLocks(
      { name: 'Hair locks', label: `${item.label} locks`, roughness: roughnessOf(item), dyed: hair, pictures: tufts },
      locks, placed, lockSkinWeights(locks, item.surface, bones, weights),
    );
  }

  const meshes = meshSources.map((source) => writeMesh(chunk, source, lift, shapes));
  const nodes: GltfNode[] = meshSources.map((source, index) => ({ name: source.name, mesh: index, skin: 0, ...(source.shaded ? { extras: { [OWN_SHADE_KEY]: true } } : source.clear ? { extras: { [CLEAR_KEY]: true } } : {}) }));
  const jointStart = nodes.length;
  const worldTurns = joints.map((joint) => new THREE.Quaternion(...joint.rotation));
  const worldPlaces = joints.map((joint) => new THREE.Vector3(...joint.position));
  joints.forEach((joint, index) => {
    if (joint.parent >= 0) {
      const parentTurn = worldTurns[joint.parent].clone().invert();
      const local = parentTurn.clone().multiply(worldTurns[index]);
      nodes.push({
        name: joint.name,
        translation: worldPlaces[index].clone().sub(worldPlaces[joint.parent]).applyQuaternion(parentTurn).toArray(),
        rotation: [local.x, local.y, local.z, local.w],
      });
    } else {
      nodes.push({ name: joint.name, translation: worldPlaces[index].toArray(), rotation: worldTurns[index].toArray() });
    }
  });
  for (const { name, at, turn } of softBones) nodes.push({ name, translation: [...at], rotation: [...turn] });
  const sceneNodes = meshes.map((_, index) => index);
  [...joints, ...softBones].forEach((joint, index) => {
    if (joint.parent >= 0) (nodes[jointStart + joint.parent].children ??= []).push(jointStart + index);
    else sceneNodes.push(jointStart + index);
  });
  const inverseBinds = new Float32Array((joints.length + softBones.length) * 16);
  const bind = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  joints.forEach((_, index) => bind.compose(worldPlaces[index], worldTurns[index], one).invert().toArray(inverseBinds, index * 16));
  // Loose bones are made upright.
  softBones.forEach(({ place: [x, y, z] }, index) => bind.makeTranslation(-x, -y, -z).toArray(inverseBinds, (joints.length + index) * 16));
  const hips = joints.findIndex((joint) => joint.parent < 0);
  const animations = clips.map((clip) => writeClip(chunk, clip, { meshes, jointStart, hips, hipsAt: worldPlaces[hips].toArray() }));

  const json = {
    asset: { version: '2.0', generator: 'Auvra character creator' },
    scene: 0,
    scenes: [{ name: 'Character', nodes: sceneNodes, extras: { [RECIPE_KEY]: recipe, ...(soft && { [SWING_KEY]: swingRig(soft, (chain, bone) => softBoneName(soft.chains[chain].name, bone)) }) } }],
    nodes,
    meshes,
    skins: [{ name: 'Armature', joints: [...joints, ...softBones].map((_, index) => jointStart + index), inverseBindMatrices: chunk.accessor(inverseBinds, FLOAT, 'MAT4'), skeleton: jointStart + Math.max(0, hips) }],
    animations,
    materials,
    extensionsUsed: [...new Set(materials.flatMap((material) => Object.keys((material.extensions as object | undefined) ?? {})))],
    textures,
    images,
    samplers: [{ magFilter: LINEAR, minFilter: LINEAR_MIPMAP_LINEAR, wrapS: REPEAT, wrapT: REPEAT }],
    accessors: chunk.accessors,
    bufferViews: chunk.views,
    buffers: [{ byteLength: 0 }],
  };
  const binary = chunk.bytes();
  json.buffers[0].byteLength = binary.byteLength;
  return writeGlb(json, binary);
};

/** The recipe a loaded character model carries, as this kit can make it; null for a model the creator did not make. */
export const recipeOfModel = (kit: CharacterKit, root: THREE.Object3D): CharacterRecipe | null => {
  const stored: unknown = root.userData?.[RECIPE_KEY];
  if (!stored) return null;
  try {
    return readRecipe(kit, stored);
  } catch {
    return null;
  }
};

/** Whether a loaded model was made in the character creator. */
export const isCharacterModel = (root: THREE.Object3D): boolean => Boolean(root.userData?.[RECIPE_KEY]);

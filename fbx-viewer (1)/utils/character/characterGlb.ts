import * as THREE from 'three';
import { writeGlb } from '../gltfContainer';
import { BodyShaper, addExpression, isOnFace } from './body';
import { SHADING_KEY, type ShadingModel } from '../../runtime/materials/shadingModel';
import { CLEAR_KEY, OWN_SHADE_KEY } from '../processing/ModelMaterials';
import { CLOTH_PARTS, FABRIC_KEY, writeFabrics } from '../../runtime/fabricData';
import { SWING_KEY } from '../../runtime/swing';
import { coveredBodyVertices, fitItem } from './fit';
import { Chunk, FLOAT, LINEAR, LINEAR_MIPMAP_LINEAR, REPEAT, buildMesh, writeForDistance, writeMesh, type AccessorType, type BuiltMesh, type FaceMoved, type MeshSource, type WrittenMesh } from './glbMeshes';
import { fitted, jpegOf, pngOf, type Picture } from './glbPictures';
import { growBeard, placeBeard } from './beard';
import { buriedUnder } from './buried';
import { clothKey } from './clothLook';
import { BEARDS } from './detail';
import { beardCoils } from './coilyHair';
import { beardLook, dyedTints, hairLook, isDyed, naturalHair, paintedFor, paintedKey, type HairLook } from './hairDye';
import { sheetStrands, type StrandPlaces } from './hairStrands';
import { growHairLocks, lockSkinWeights, placeHairLocks, readStrandField, roomForLocks, type GrownLocks, type PlacedLocks } from './hairLocks';
import { beadPictures } from './beadwork';
import { gearPictures } from './gear';
import { joinPieces, type GlbMaterial, type Pieces } from './joined';
import { jewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { BEARD_ROUGHNESS, BEARD_SPECULAR, COILS_RELIEF, EYES, EYES_BRIGHTEST, FUR_SPECULAR, HAIR_DRAWN_OUT, HAIR_SPECULAR, HAIR_UNDER_SHADE, JEWELLERY_COAT, LENSES, MOUTH_SPECULAR, SPIT, TEETH_SHADE, coilsRoughness, hairHighlight, isPolished, roughnessOf } from './looks';
import { fewerLocks, simplifierReady, type FewerLocks } from './lighter';
import { BUILD_KEY, UNDER_DRAWN_IN, USUAL_BUILD, pictureLimit, readBuild, shapesOf, trianglesLeft, type MeshUse, type ModelBuild, type ModelFacts } from './modelBuild';
import { mouthLight } from './mouth';
import { furLook, furPaint } from './pelt';
import { movementClips, type MovementClip } from './movementClips';
import { MOVEMENTS, buildOf } from './movements';
import { bendBones } from './pose';
import { readRecipe, type CharacterRecipe } from './recipe';
import { KIT_METRES, characterSkeleton } from './skeleton';
import { eyeLook, skinLook } from './skin';
import { SkinPainter, type HairPicture } from './skinPainter';
import { heldOf, softParts, swingRig } from './softParts';
import { SKIN_PARTS, SKIN_PICTURES, SKIN_WINDOWS, isFaceTriangle, type SkinPart, type SkinPicture } from './skinParts';
import { vertexNormals } from './surface';
import { markOpened } from './stretchedLobes';
import type { Vector } from './vectors';
import { wornItems } from './worn';
import { stoodOn, wornFabrics } from './wornFabric';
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

/** The colours of hair as a model holds them: finer numbers where there are several, as a dark one may be a hundredth of a fair one. */
const hairTints = (places: StrandPlaces, tints: Uint8Array | null, look: HairLook, painted = paintedFor(look)): Uint8Array | Uint16Array => {
  const count = places.along.length;
  const dyed = isDyed(look) || paintedKey(painted) !== paintedKey(paintedFor(look));
  const [out, most] = dyed ? [new Uint16Array(count * 4), 65535] : [new Uint8Array(count * 4), 255];
  const values = dyed ? dyedTints(places, tints, look, painted) : null;
  for (let at = 0; at < count * 4; at += 1) out[at] = at % 4 === 3 ? most : values ? Math.round(Math.min(1, values[(at >> 2) * 3 + (at % 4)]) * most) : tints ? tints[(at >> 2) * 3 + (at % 4)] : most;
  return out;
};

/** A movement as an animation of the model: its joints' turns, where its hips go, and what its face does on every mesh that has the movements for it. */
const writeClip = (chunk: Chunk, { name, times, turns, hips: moved, face }: MovementClip, { meshes, jointStart, hips, hipsAt }: {
  meshes: readonly WrittenMesh[]; jointStart: number; hips: number; hipsAt: readonly number[];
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
    const names = mesh.extras?.targetNames ?? [];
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

const fetchBlob = async (url: string): Promise<Blob> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('A picture of the character kit could not be loaded.');
  return response.blob();
};

/** A kit picture as it is stored. */
const storedPicture = async (urlOf: (name: string) => string, name: string): Promise<Pick<Picture, 'bytes' | 'mimeType'>> => ({
  bytes: new Uint8Array(await (await fetchBlob(urlOf(name))).arrayBuffer()),
  mimeType: name.endsWith('.png') ? 'image/png' : 'image/jpeg',
});

/** Brows or lashes in the character's hair colour, with how much of them there is as alpha. */
const colouredPicture = async (urlOf: (name: string) => string, item: KitItem, hex: string, most: number): Promise<Picture> => {
  if (!item.material.alpha) throw new Error(`${item.label} has no picture to colour.`);
  const { width, height, data } = await pixelsOf(await fetchBlob(urlOf(item.material.alpha)));
  const flat = hexColour(hex).map((value) => Math.round(value * 255));
  const out = new Uint8Array(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    out.set(flat, pixel * 4);
    out[pixel * 4 + 3] = data[pixel * 4];
  }
  return pngOf(out, width, height, most);
};

/** Colour one step in this many: far finer than hair shows, and packs to a third less. */
const HAIR_COLOUR_STEP = 4;

/** Painted hair as one picture: its colour, and how much of it there is as alpha. */
const hairPicture = (colour: Uint8Array, cover: Uint8Array, size: number, most: number): Promise<Picture> => {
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
  return pngOf(out, size, size, most);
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

/** Tints of hair that differ less from each other, and are more like the lightest: with fewer over them, those deep in it would be holes. */
const evened = (tints: Uint8Array): Uint8Array => {
  const light = Uint8Array.from(tints).sort()[Math.floor(tints.length * 0.8)];
  return tints.map((value) => Math.round(light + (value - light) * 0.35));
};

/** What an add-on is, for how far its mesh can be brought down. */
const USE_OF: Partial<Record<KitItem['kind'], MeshUse>> = { eyes: 'eyes', teeth: 'mouth', tongue: 'mouth', eyebrows: 'fine', eyelashes: 'fine', hair: 'sheets', fur: 'fur', clothes: 'cloth' };

export interface CharacterGlbOptions {
  /** Where the kit's pictures are served from. */
  urlOf: (name: string) => string;
  /** How light it is made; as fine as can be if left out. */
  build?: ModelBuild;
  /** Whether it has lighter versions of its meshes for seeing it from farther off, for tools that do not make their own as this engine does. */
  distance?: boolean;
}

/** What of a character is worn one over another, or has something worn over it. */
const LAYERED: ReadonlySet<MeshUse> = new Set(['face', 'body', 'cloth', 'shoes']);

/** Where in a run, 0 to 1 once round, each leg is bent the most. */
const STRIDES = [0.35, 0.85] as const;
const running = MOVEMENTS.find(({ id }) => id === 'running')!;

/** The rigged GLB of a character, and what it came to. */
export const buildCharacterModel = async (kit: CharacterKit, recipe: CharacterRecipe, { urlOf, build = USUAL_BUILD, distance = false }: CharacterGlbOptions): Promise<{ glb: ArrayBuffer; facts: ModelFacts }> => {
  if (build.detail !== 'full' || distance) await simplifierReady;
  const shaper = new BodyShaper(kit);
  shaper.shape(recipe.macros, recipe.details, recipe.piercings, recipe);
  const positions = new Float32Array(shaper.positions);
  const items = wornItems(kit, recipe, positions, await tailoredFor(kit, recipe, positions));
  const places = items.map((item) => fitItem(item, positions));

  // Stand the lowest point of the body or anything worn on the floor.
  let lowest = Infinity;
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) lowest = Math.min(lowest, positions[vertex * 3 + 1]);
  for (const place of places) for (let at = 1; at < place.length; at += 3) lowest = Math.min(lowest, place[at]);
  const lift = -lowest * KIT_METRES;

  const skeleton = characterSkeleton(kit, positions);
  const soft = softParts(kit, items.map((item, index) => ({ item, positions: places[index] })), positions, skeleton, recipe.sway);
  const fabric = wornFabrics(kit, items.map((item, index) => ({ item, positions: places[index], held: heldOf(kit, item) })), positions);
  const clothOf = new Map(fabric?.laid.map(({ item, on: { net, vertices, at, layered } }) => {
    const cloth = new Uint16Array(item.vertexCount * 4);
    vertices.forEach((vertex, one) => cloth.set([net + 1, Math.round(at[one * 2] * CLOTH_PARTS), Math.round(at[one * 2 + 1] * CLOTH_PARTS), layered[one]], vertex * 4));
    return [item, cloth] as const;
  }));
  const clips = build.movements ? movementClips(kit, positions, skeleton, buildOf(recipe.macros, skeleton, lowest), soft, recipe.takes) : [];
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
  // Meshes are brought down seen running, at one step and at the other, so that they keep what they bend with.
  const strides = build.detail === 'full' && !distance ? [] : STRIDES.map((at) => {
    const { moves } = bendBones(kit, positions, [[running.at(buildOf(recipe.macros, skeleton, lowest), at).pose, 1]], skeleton)!;
    const byJoint = new Float32Array((joints.length + softBones.length) * 12);
    skeleton.jointOfBone.forEach((joint, bone) => byJoint.set(moves.subarray(bone * 12, bone * 12 + 12), joint * 12));
    softBones.forEach(({ parent }, index) => byJoint.copyWithin((joints.length + index) * 12, parent * 12, parent * 12 + 12));
    return byJoint;
  });
  for (const joint of joints) joint.position = [joint.position[0], joint.position[1] + lift, joint.position[2]];

  // Each shape of the face, made on the body, which takes along what is on it (lashes, brows, eyes, teeth, tongue).
  const shapes = shapesOf(build).map((name): FaceMoved => {
    const body = new Float32Array(positions);
    addExpression(kit, recipe.macros, positions, name, 1, body);
    return { name, body };
  });

  const materials: GlbMaterial[] = [];
  const album: Picture[] = [];
  const addTexture = (picture: Picture): number => album.push(picture) - 1;
  const [clothMost, hairMost, smallMost] = (['cloth', 'hair', 'small'] as const).map((use) => pictureLimit(build, use));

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
      const texture = async (picture: SkinPicture) => ({ index: addTexture(await jpegOf(painter.paint(look, part, picture), SKIN_QUALITY[picture], pictureLimit(build, 'skin', picture === 'surface'))) });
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
    eyesTexture = addTexture(await jpegOf(painter.paintEyes(eyeLook(recipe)), 0.92, smallMost));
    if (recipe.fantasy.eyes.glow > 0) eyesGlow = addTexture(await jpegOf(painter.paintEyes(eyeLook(recipe), true), 0.92, smallMost));
    for (const picture of SKIN_PICTURES) teethTextures[picture] = addTexture(await jpegOf(painter.paintTeeth(recipe.teeth, picture), SKIN_QUALITY[picture], pictureLimit(build, 'small', picture === 'surface')));
    const written = async (paint: (picture: HairPicture) => OffscreenCanvas) => {
      const size = paint('colour').width;
      const colour = painter.pixels();
      paint('cover');
      const picture = addTexture(await hairPicture(colour, painter.pixels(), size, hairMost));
      return { colour: picture, normal: addTexture(await jpegOf(paint('normal'), 0.9, hairMost)) };
    };
    for (const item of items) {
      if (!item.material.strands) continue;
      if (!(await painter.prepareHair(item))) throw new Error('The hair could not be painted.');
      hairTextures.set(item, { sheets: await written((picture) => painter.paintHair(picture, hairPaint)), locks: await written((picture) => painter.paintTufts(picture, hairPaint)) });
    }
    for (const item of items) {
      if (item.kind !== 'clothes' || !clothKey(item.id, recipe.cloth)) continue;
      await painter.prepareCloth(item);
      dyedTextures.set(item, addTexture(await jpegOf(painter.paintCloth(item, recipe.cloth), 0.9, clothMost)));
    }
    for (const item of items) {
      const made = item.tailored && recipe.clothes[item.tailored.slot];
      if (!item.tailored || !made) continue;
      const pictures = {} as Record<SkinPicture, number>;
      for (const picture of SKIN_PICTURES) pictures[picture] = addTexture(await jpegOf(painter.paintTailored(item.tailored.cloth, made.look, picture), SKIN_QUALITY[picture], pictureLimit(build, 'cloth', picture === 'surface')));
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
  const inFace = (at: number): boolean => isFaceTriangle(bodyUvs, bodyTriangles[at], bodyTriangles[at + 1], bodyTriangles[at + 2]);
  // Where the face's mesh meets the body's, both keep every point, or the two would come apart.
  const seam = new Uint8Array(kit.bodyVertexCount);
  for (let at = 0; at < bodyTriangles.length; at += 1) seam[kit.body.corners[bodyTriangles[at]]] |= inFace(at - (at % 3)) ? 1 : 2;
  seam.forEach((sides, vertex) => { seam[vertex] = Number(sides === 3); });
  const meshSources: MeshSource[] = SKIN_PARTS.map((part, material) => ({
    name: SKIN_NAMES[part],
    use: part,
    surface: kit.body,
    vertexCount: kit.bodyVertexCount,
    positions: drawnBody,
    joints: bodyJoints,
    weights: bodyWeights,
    hidden,
    fixed: seam,
    only: (at) => inFace(at) === (part === 'face'),
    window: SKIN_WINDOWS[part],
    // A jaw takes the top of the neck along, which is the body's.
    moved: (body) => movedBy(body, drawn),
    material,
  }));

  const highlightOf = (hex: string, shine = HAIR_SPECULAR) => ({ specularFactor: shine, specularColorFactor: hairHighlight(hexColour(hex).map(toLinear) as [number, number, number]) });
  /** Locks brought down to what the model's detail leaves of them. */
  const lighterLocks = (triangles: Uint16Array | Uint32Array, use: 'locks' | 'fur'): FewerLocks => {
    const share = trianglesLeft(build.detail, use, triangles.length / 3) / (triangles.length / 3);
    return share < 1 ? fewerLocks(triangles, share) : { triangles, wider: (places) => places };
  };
  /** Adds a mesh of locks and what it is made of. */
  const addLocks = (
    { name, use, label, roughness, shine, dyed, pictures }: { name: string; use: 'locks' | 'fur'; label: string; roughness: number; shine?: number; dyed: HairLook; pictures: { colour: number; normal: number } },
    locks: GrownLocks, placed: PlacedLocks, held: { bones: Uint8Array; weights: Float32Array }, moved?: (body: Float32Array) => Float32Array,
  ): void => {
    const fewer = lighterLocks(locks.triangles, use);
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
      use,
      surface: { corners: Uint16Array.from({ length: locks.count }, (_, point) => point), uvs: locks.uvs, triangles: fewer.triangles },
      vertexCount: locks.count,
      positions: fewer.wider(placed.positions),
      normals: placed.normals,
      joints: skinJoints(held.bones, locks.count),
      weights: held.weights,
      hidden: null,
      tangents: true,
      tints: hairTints(locks.strands, build.detail === 'low' ? evened(locks.tints) : locks.tints, dyed),
      ...(moved ? { moved: (body: Float32Array) => fewer.wider(moved(body)) } : {}),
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
      { name: 'Beard', use: 'fur', label: beardStyle.label, roughness: BEARD_ROUGHNESS, dyed: beard, shine: BEARD_SPECULAR, pictures: whiskers },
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
      const most = item.kind === 'part' ? clothMost : smallMost;
      texture = addTexture(await pngOf(colour, width, height, most));
      surface = addTexture(await pngOf(made, width, height, most));
      if (relief) grownRelief = addTexture(await pngOf(relief, width, height, most));
      if (isPolished(item)) extensions.KHR_materials_clearcoat = { clearcoatFactor: JEWELLERY_COAT.coat, clearcoatRoughnessFactor: JEWELLERY_COAT.coatRoughness };
      if (item.kind === 'lenses') {
        extensions.KHR_materials_clearcoat = { clearcoatFactor: LENSES.coat, clearcoatRoughnessFactor: LENSES.coatRoughness };
        extensions.KHR_materials_ior = { ior: LENSES.bends };
      }
    } else if (item.kind === 'eyebrows' || item.kind === 'eyelashes') {
      texture = addTexture(await colouredPicture(urlOf, item, recipe.browColour ?? naturalHair(recipe), smallMost));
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
      texture = addTexture(await fitted(await storedPicture(urlOf, look.texture), clothMost));
    }
    if (look.strands) {
      extensions.KHR_materials_anisotropy = { anisotropyStrength: HAIR_DRAWN_OUT, anisotropyTexture: { index: addTexture(await fitted(await storedPicture(urlOf, look.strands), hairMost)) } };
      extensions.KHR_materials_specular = highlightOf(hairColour);
    }
    if (item.kind in MOUTH_SPECULAR) extensions.KHR_materials_specular = { specularFactor: MOUTH_SPECULAR[item.kind] };
    const normal = grownRelief ?? (item.kind === 'teeth' ? teethTextures.normal : tailoredTextures.has(item) ? tailoredTextures.get(item)!.normal : look.coils ? coils.normal : look.fur ? fur.normal : hairTextures.get(item)?.sheets.normal ?? (look.normal ? addTexture(await fitted(await storedPicture(urlOf, look.normal), clothMost)) : undefined));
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
      ...(surface !== undefined && (item.kind === 'teeth' || tailoredTextures.has(item)) ? { occlusionTexture: { index: surface } } : {}),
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
      : item.grown ? (look.fur ? hairTints(item.grown.strands, item.grown.tints, furLook(recipe, item.id), furPaint(recipe)) : hairTints(item.grown.strands, build.detail === 'low' && item.grown.tints ? evened(item.grown.tints) : item.grown.tints, hair))
        : look.strands && isDyed(hair) ? hairTints(sheetStrands(item, () => fitItem(item, kit.basePositions)), null, hair) : null;
    const fewer = item.kind === 'fur' ? lighterLocks(item.surface.triangles, 'fur') : null;
    meshSources.push({
      name: MESH_NAMES[item.tailored?.slot ?? item.slot ?? item.kind] ?? item.label,
      use: look.coils ? 'coils' : item.slot === 'shoes' ? 'shoes' : USE_OF[item.kind] ?? 'hard',
      surface: fewer ? { ...item.surface, triangles: fewer.triangles } : item.surface,
      vertexCount: item.vertexCount,
      positions: fewer ? fewer.wider(places[index]) : places[index],
      joints: skinJoints(bones, item.vertexCount),
      weights,
      hidden: item.slot === 'shoes' && outfit ? insideLegs(kit, item, outfit) : null,
      eyes: item.kind === 'eyes',
      ...(item.grown ? { normals: item.grown.normals } : {}),
      ...(tints ? { tints } : {}),
      ...(clothOf.has(item) ? { cloth: clothOf.get(item) } : {}),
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
    placeHairLocks(locks, item.surface, places[index], vertexNormals(item.surface, places[index], item.vertexCount), placed);
    addLocks(
      { name: 'Hair locks', use: 'locks', label: `${item.label} locks`, roughness: roughnessOf(item), dyed: hair, pictures: tufts },
      locks, placed, lockSkinWeights(locks, item.surface, bones, weights),
    );
  }

  // What is under cloth would come through it with so few points left.
  if (build.detail === 'medium' || build.detail === 'low') {
    // The face and the body are parts of one surface.
    const [skin, ...rest] = meshSources.filter(({ use }) => LAYERED.has(use) && use !== 'face');
    buriedUnder([skin, ...rest].map(({ surface, vertexCount, positions, use }) => ({ surface, vertexCount, positions, covers: use !== 'body' }))).forEach(({ hidden: under, inward }, index) => {
      const by = inward(UNDER_DRAWN_IN[build.detail]);
      for (const layer of index ? [rest[index - 1]] : meshSources.filter(({ use }) => use === 'face' || use === 'body')) {
        const { moved } = layer;
        layer.hidden = layer.hidden ? under.map((covered, vertex) => covered | layer.hidden![vertex]) : under;
        layer.positions = movedBy(layer.positions, by);
        if (moved) layer.moved = (body) => movedBy(moved(body), by);
      }
    });
  }

  const separate: Pieces = { meshes: meshSources.map((source) => buildMesh(source, lift, shapes, build.detail, strides)).filter(({ triangles }) => triangles.length > 0), materials, pictures: album };
  const made = build.joined ? await joinPieces(separate, build.pictures) : separate;
  const chunk = new Chunk();
  const images = made.pictures.map(({ bytes, mimeType }) => ({ bufferView: chunk.view(bytes), mimeType }));
  const meshes: WrittenMesh[] = [];
  const nodes: GltfNode[] = [];
  const addMesh = (written: WrittenMesh, { shaded, clear }: BuiltMesh): void => {
    nodes.push({ name: written.name, mesh: meshes.push(written) - 1, skin: 0, ...(shaded ? { extras: { [OWN_SHADE_KEY]: true } } : clear ? { extras: { [CLEAR_KEY]: true } } : {}) });
  };
  for (const mesh of made.meshes) {
    const written = writeMesh(chunk, mesh);
    const lighter = distance ? writeForDistance(chunk, mesh, written, lift, strides) : [];
    // As other tools know them: the finest is the one numbered 0.
    addMesh(lighter.length ? { ...written, name: `${mesh.name}_LOD0` } : written, mesh);
    for (const version of lighter) addMesh(version, mesh);
  }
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
    scenes: [{ name: 'Character', nodes: sceneNodes, extras: { [RECIPE_KEY]: recipe, [BUILD_KEY]: build, ...(soft && { [SWING_KEY]: swingRig(soft, (chain, bone) => softBoneName(soft.chains[chain].name, bone)) }), ...(fabric && { [FABRIC_KEY]: writeFabrics(stoodOn(fabric, lift, (bone) => joints[skeleton.jointOfBone[bone]].name)) }) } }],
    nodes,
    meshes,
    skins: [{ name: 'Armature', joints: [...joints, ...softBones].map((_, index) => jointStart + index), inverseBindMatrices: chunk.accessor(inverseBinds, FLOAT, 'MAT4'), skeleton: jointStart + Math.max(0, hips) }],
    ...(animations.length ? { animations } : {}),
    materials: made.materials,
    extensionsUsed: [...new Set(made.materials.flatMap(({ extensions }) => Object.keys(extensions ?? {})))],
    textures: images.map((_, source) => ({ source, sampler: 0 })),
    images,
    samplers: [{ magFilter: LINEAR, minFilter: LINEAR_MIPMAP_LINEAR, wrapS: REPEAT, wrapT: REPEAT }],
    accessors: chunk.accessors,
    bufferViews: chunk.views,
    buffers: [{ byteLength: 0 }],
  };
  const binary = chunk.bytes();
  json.buffers[0].byteLength = binary.byteLength;
  const glb = writeGlb(json, binary);
  return {
    glb,
    facts: {
      triangles: made.meshes.reduce((sum, { triangles }) => sum + triangles.length / 3, 0),
      pieces: made.meshes.length,
      pictures: images.length,
      widest: Math.max(0, ...made.pictures.map(({ width, height }) => Math.max(width, height))),
      shapes: new Set(made.meshes.flatMap(({ moves }) => moves.map(({ name }) => name))).size,
      movements: clips.length,
      bytes: glb.byteLength,
    },
  };
};

export const buildCharacterGlb = async (kit: CharacterKit, recipe: CharacterRecipe, options: CharacterGlbOptions): Promise<ArrayBuffer> => (await buildCharacterModel(kit, recipe, options)).glb;

/** How a loaded character model was made. */
export const buildOfModel = (root: THREE.Object3D): ModelBuild => readBuild(root.userData?.[BUILD_KEY]);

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

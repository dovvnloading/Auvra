import * as THREE from 'three';
import { setShadingModel } from '../../runtime/materials/shadingModel';
import { BodyShaper, addExpression, isOnFace } from './body';
import { coveredBodyVertices, fitItem } from './fit';
import { growBeard, placeBeard, type Beard } from './beard';
import { clothKey } from './clothLook';
import { dentureOf } from './dentistry';
import { BEARDS } from './detail';
import { beardCoils } from './coilyHair';
import { growHairLocks, lockSkinWeights, placeHairLocks, readStrandField, roomForLocks, type GrownLocks, type HairLocks, type PlacedLocks, type StrandField } from './hairLocks';
import type { FaceMix } from './expressions';
import type { CharacterKit, GrownHair, KitItem, KitSurface } from './kit';
import { grownSettingOf, type GrownSetting } from './grownParts';
import { furLook, furPaint } from './pelt';
import { beadPictureKey, beadPictures } from './beadwork';
import { gearPictureKey, gearPictures } from './gear';
import { TONGUE_AT, jewelleryPictureKey, jewelleryPictures, pieceAt, type JewelleryPictures } from './jewellery';
import { isUpperJaw, mouthLight } from './mouth';
import { buildOf, type Build } from './movements';
import { bendBones, bendPoints, floorUnder, type BentBones, type PoseMix } from './pose';
import { beardLook, dyedTints, hairLook, isDyed, naturalHair, paintedFor, paintedKey, type HairLook, type HairPainted } from './hairDye';
import { sheetStrands } from './hairStrands';
import type { CharacterRecipe } from './recipe';
import type { BodyPoint, Carry } from './shaping';
import { spotOnBody } from './piercedSkin';
import { PIERCING_SPOTS, areaOf, spotOf, type PiercingId, type PiercingSpot } from './piercings';
import { BEARD_ROUGHNESS, BEARD_SPECULAR, COILS_RELIEF, EYES, EYES_BRIGHTEST, FUR_SPECULAR, HAIR_DRAWN_OUT, HAIR_SPECULAR, HAIR_UNDER_SHADE, JEWELLERY_COAT, LENSES, MOUTH_SPECULAR, SPIT, TEETH_SHADE, coilsRoughness, hairHighlight, isPolished, roughnessOf } from './looks';
import { eyeLook, skinLook, type SkinLook } from './skin';
import { changedAreas, designEdge, designUnder, layersIn, sameLayers, type EdgePlace } from './markReach';
import type { MarkLayer, Placed } from './skinMarks';
import { MOST_SOFT_BONES, SoftSwing, heldOf, softParts, softPlan } from './softParts';
import { StageFabric, hangsFree, type LaidCloth } from './stageFabric';
import { HAIR_PICTURES, SkinPainter, skinPictureKey, skinPictureSize, type HairPicture } from './skinPainter';
import { SkinUnder } from './skinUnder';
import { SKIN_PARTS, SKIN_PICTURES, SKIN_WINDOWS, isFaceTriangle, type SkinPart, type SkinPicture } from './skinParts';
import { reachOf } from './skinReach';
import { KIT_METRES, characterSkeleton, type CharacterSkeleton } from './skeleton';
import { StageBones, bentMesh, hang, type Held } from './stageBones';
import { cornerTangents, domeEyeNormals, vertexNormals } from './surface';
import { TEETH, type ToothId } from './teeth';
import { plus, type Vector } from './vectors';
import { teethPictureKey } from './teethShaders';
import { markOpened, stretchKey } from './stretchedLobes';
import { clothesOver, wornItems } from './worn';
import type { TailorsWork } from './tailor/shop';
import { tailoredPictureKey, type TailoredCloth, type TailoredLook } from './tailor/tailored';
import { clothesKey, orderKey, tailoredFor } from './tailor/tailorRoom';
import { wearsTailored } from './tailor/wardrobe';
import { drawnIn, insideLegs, movedBy } from './underClothes';

/**
 * The character the creator shows: its body and the add-ons it wears as meshes that take each new
 * recipe in place, so sliders move it as they are dragged. Lengths inside are the kit's decimetres;
 * the root scales them to metres and stands the lowest point on the floor.
 */

interface SurfaceOptions {
  /** Which way its pictures lie along the surface is worked out too, for pictures of directions. */
  tangents?: boolean;
  /** Its normals are bent into the clear domes over the eyes' irises. */
  eyes?: boolean;
  /** How much light reaches each of its vertices, 0 to 1. */
  light?: Float32Array | null;
  /** It is hair, whose every vertex is given a colour. */
  hair?: boolean;
  /** It is given its normals rather than having them worked out. */
  grown?: GrownHair;
  /** Draws its triangles in this many groups, each with a material of its own; the group a triangle's corners are in. */
  groups?: { count: number; of: (a: number, b: number, c: number) => number };
}

/**
 * A kit surface as a three.js geometry. Corners on the same vertex share its place and normal, so
 * the seams between texture islands never show as creases.
 */
class SurfaceGeometry {
  readonly geometry = new THREE.BufferGeometry();
  /** Each vertex's normal, as last placed. */
  readonly normals: Float32Array;
  /** Hair's colours, three numbers a corner. */
  private readonly colour: THREE.BufferAttribute | null = null;
  private readonly surface: KitSurface;
  private readonly vertexCount: number;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly index: THREE.BufferAttribute;
  private readonly tangent: THREE.BufferAttribute | null = null;
  private readonly eyes: boolean;
  private readonly grown: boolean;
  /** What rays land on, as it was last bent. */
  private solid: { mesh: THREE.Mesh; stamp: number } | null = null;
  /** The group each triangle is drawn in, where there are several. */
  private readonly groupOf: Uint8Array | null = null;
  private readonly groupCount: number;

  constructor(surface: KitSurface, vertexCount: number, { tangents = false, eyes = false, light, hair = false, grown, groups }: SurfaceOptions = {}) {
    this.surface = surface;
    this.vertexCount = vertexCount;
    this.eyes = eyes;
    this.grown = Boolean(grown);
    this.groupCount = groups?.count ?? 1;
    this.normals = new Float32Array(vertexCount * 3);
    const corners = surface.corners.length;
    this.position = new THREE.BufferAttribute(new Float32Array(corners * 3), 3);
    this.normal = new THREE.BufferAttribute(new Float32Array(corners * 3), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.normal.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('normal', this.normal);
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(surface.uvs, 2));
    if (hair) {
      this.colour = new THREE.BufferAttribute(new Float32Array(corners * 3).fill(1), 3);
      this.geometry.setAttribute('color', this.colour);
    }
    if (light) {
      const shades = new Float32Array(corners * 3);
      surface.corners.forEach((vertex, corner) => shades.fill(light[vertex], corner * 3, corner * 3 + 3));
      this.geometry.setAttribute('color', new THREE.BufferAttribute(shades, 3));
    }
    // A copy, as hiding triangles rewrites it.
    this.index = new THREE.BufferAttribute(surface.triangles.slice(), 1);
    this.index.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setIndex(this.index);
    if (tangents) {
      this.tangent = new THREE.BufferAttribute(new Float32Array(corners * 4), 4);
      this.tangent.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute('tangent', this.tangent);
    }
    if (groups) {
      const { triangles } = surface;
      this.groupOf = Uint8Array.from({ length: triangles.length / 3 }, (_, at) => groups.of(triangles[at * 3], triangles[at * 3 + 1], triangles[at * 3 + 2]));
      this.hide(null);
    }
  }

  /** Colours hair, three numbers per vertex. */
  tint(tints: Float32Array): void {
    if (!this.colour) return;
    const { corners } = this.surface;
    const into = this.colour.array as Float32Array;
    for (let corner = 0; corner < corners.length; corner += 1) for (let axis = 0; axis < 3; axis += 1) into[corner * 3 + axis] = tints[corners[corner] * 3 + axis];
    this.colour.needsUpdate = true;
  }

  /** Places the corners from `positions`, three numbers per vertex of the surface. Grown hair's normals are to be in `normals` already. */
  update(positions: Float32Array): void {
    if (!this.grown) vertexNormals(this.surface, positions, this.vertexCount, this.normals);
    if (this.eyes) domeEyeNormals(this.surface, positions, this.normals);
    if (this.tangent) {
      cornerTangents(this.surface, positions, this.normals, this.tangent.array as Float32Array);
      this.tangent.needsUpdate = true;
    }
    const placed = this.position.array as Float32Array;
    const facing = this.normal.array as Float32Array;
    const { corners } = this.surface;
    for (let corner = 0; corner < corners.length; corner += 1) {
      const vertex = corners[corner] * 3;
      placed[corner * 3] = positions[vertex];
      placed[corner * 3 + 1] = positions[vertex + 1];
      placed[corner * 3 + 2] = positions[vertex + 2];
      facing[corner * 3] = this.normals[vertex];
      facing[corner * 3 + 1] = this.normals[vertex + 1];
      facing[corner * 3 + 2] = this.normals[vertex + 2];
    }
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }

  /** Has it hang on bones, four a vertex of the surface; but for some `corners`, which are drawn where they are laid: on a bone that is never moved. */
  hang(held: Held, laid?: { corners: Uint32Array; still: number }): void {
    hang(this.geometry, held, this.surface.corners);
    if (!laid) return;
    const [bones, shares] = ['skinIndex', 'skinWeight'].map((name) => this.geometry.getAttribute(name).array);
    for (const corner of laid.corners) {
      for (let slot = corner * 4; slot < corner * 4 + 4; slot += 1) {
        bones[slot] = laid.still;
        shares[slot] = slot % 4 ? 0 : 1;
      }
    }
  }

  /** Draws some corners at places of their own, and facing as those do; there is one of each for every vertex. */
  lay(laid: Uint32Array, places: Float32Array, facings: Float32Array): void {
    const placed = this.position.array as Float32Array;
    const facing = this.normal.array as Float32Array;
    const { corners } = this.surface;
    for (const corner of laid) {
      for (let axis = 0; axis < 3; axis += 1) {
        placed[corner * 3 + axis] = places[corners[corner] * 3 + axis];
        facing[corner * 3 + axis] = facings[corners[corner] * 3 + axis];
      }
    }
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }

  /** What a ray meets of it where it is seen: `positions` are its vertices as bent, and `stamp` a number of its own for each time they were. `shown` is the mesh that draws it. */
  solidAt(positions: Float32Array, stamp: number, shown: THREE.Mesh): THREE.Mesh {
    const { corners } = this.surface;
    if (!this.solid) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners.length * 3), 3));
      geometry.setIndex(this.index);
      this.solid = { mesh: new THREE.Mesh(geometry), stamp: -1 };
    }
    const { mesh } = this.solid;
    const { geometry } = mesh;
    if (this.solid.stamp !== stamp) {
      const placed = geometry.getAttribute('position').array as Float32Array;
      for (let corner = 0; corner < corners.length; corner += 1) {
        for (let axis = 0; axis < 3; axis += 1) placed[corner * 3 + axis] = positions[corners[corner] * 3 + axis];
      }
      geometry.boundingSphere = null;
      geometry.boundingBox = null;
      this.solid.stamp = stamp;
    }
    geometry.groups = this.geometry.groups;
    geometry.drawRange = this.geometry.drawRange;
    mesh.material = shown.material;
    mesh.matrixWorld.copy(shown.matrixWorld);
    return mesh;
  }

  /** Draws only the triangles with a vertex `hidden` does not mark (all of them without it). */
  hide(hidden: Uint8Array | null): void {
    const { corners, triangles } = this.surface;
    const out = this.index.array as Uint16Array | Uint32Array;
    let count = 0;
    this.geometry.clearGroups();
    for (let group = 0; group < this.groupCount; group += 1) {
      const start = count;
      for (let at = 0; at < triangles.length; at += 3) {
        if (this.groupOf && this.groupOf[at / 3] !== group) continue;
        const a = triangles[at];
        const b = triangles[at + 1];
        const c = triangles[at + 2];
        if (hidden && hidden[corners[a]] && hidden[corners[b]] && hidden[corners[c]]) continue;
        out[count] = a;
        out[count + 1] = b;
        out[count + 2] = c;
        count += 3;
      }
      if (this.groupOf) this.geometry.addGroup(start, count - start, group);
    }
    this.index.needsUpdate = true;
    this.geometry.setDrawRange(0, count);
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

/** A picture the painter makes, as a texture. Its texture positions run down from the top, as the kit's do. */
const paintedTexture = (colour: boolean): THREE.Texture => {
  const texture = new THREE.Texture();
  texture.flipY = false;
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 8;
  return texture;
};

/** A picture of plain colours in squares, as RGBA bytes. */
const squaresTexture = (colour: boolean, fine: boolean): THREE.DataTexture => {
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
  texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = fine ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = fine;
  if (fine) texture.anisotropy = 8;
  return texture;
};

/** Plain colours in squares, with how rough and how much of a metal each is, and what they were made from. */
interface Squares { colour: THREE.DataTexture; surface: THREE.DataTexture; normal: THREE.DataTexture; key: string | null }
/** What will be made; `fine` for pictures with more in them than squares. */
const newSquares = (fine = false): Squares => ({ colour: squaresTexture(true, fine), surface: squaresTexture(false, fine), normal: squaresTexture(false, fine), key: null });

/** Has squares show what is `made` for a key, unless they do. */
const takeSquares = (squares: Squares, key: string, made: () => JewelleryPictures): void => {
  if (key === squares.key) return;
  const { width, height, colour, surface, normal } = made();
  for (const [texture, data] of [[squares.colour, colour], [squares.surface, surface], [squares.normal, normal]] as const) {
    if (!data) continue;
    const sized = texture.image.width === width && texture.image.height === height;
    texture.image = { data, width, height };
    // A picture of another size needs a new place on the graphics card.
    if (!sized) texture.dispose();
    texture.needsUpdate = true;
  }
  squares.key = key;
};

/** Puts what the painter just painted into a texture. */
const takePicture = (texture: THREE.Texture, canvas: OffscreenCanvas): void => {
  const before = texture.image as ImageBitmap | null;
  texture.image = canvas.transferToImageBitmap();
  // A picture of another size needs a new place on the graphics card.
  if (before && before.width !== canvas.width) texture.dispose();
  texture.needsUpdate = true;
  before?.close();
};

/** Of what a character wears, what is not shown for now. */
export interface Aside { hair: boolean; clothes: boolean }

/** Writes a picture over part of a texture that is on the graphics card already, from `x`, `y` down and to the right. False where it is not there. */
export type Patcher = (texture: THREE.Texture, picture: ImageBitmap, x: number, y: number) => boolean;

/** The skin of one part of the body, which has pictures of its own. */
class PartSkin {
  readonly pictures: Readonly<Record<SkinPicture, THREE.Texture>>;
  readonly material: THREE.MeshStandardMaterial;

  constructor(part: SkinPart) {
    this.pictures = { colour: paintedTexture(true), normal: paintedTexture(false), surface: paintedTexture(false) };
    const [left, top, width, height] = SKIN_WINDOWS[part];
    for (const texture of Object.values(this.pictures)) {
      texture.repeat.set(1 / width, 1 / height);
      texture.offset.set(-left / width, -top / height);
    }
    const { colour, normal, surface } = this.pictures;
    this.material = new THREE.MeshStandardMaterial({ map: colour, normalMap: normal, roughnessMap: surface, aoMap: surface, roughness: 1, metalness: 0 });
    // As the model loader does for a mesh with no tangents, whose texture positions run down from the top.
    this.material.normalScale.set(1, -1);
    setShadingModel(this.material, 'skin');
  }

  dispose(): void {
    this.material.dispose();
    for (const texture of Object.values(this.pictures)) {
      texture.dispose();
      (texture.image as ImageBitmap | null)?.close();
    }
  }
}

/** A colour from #rrggbb, in the working (linear) space. */
const linearColour = (hex: string): THREE.Color => new THREE.Color(hex);

/** Kit pictures as textures, loaded once each. */
class FigureTextures {
  private readonly loader = new THREE.TextureLoader();
  private readonly textures = new Map<string, THREE.Texture>();
  /** Pictures that have arrived, or failed to: either way nothing more will come of them. */
  private readonly settledNames = new Set<string>();
  private readonly urlOf: (name: string) => string;
  private readonly onLoad: () => void;

  constructor(urlOf: (name: string) => string, onLoad: () => void) {
    this.urlOf = urlOf;
    this.onLoad = onLoad;
  }

  /** Whether a picture asked for has arrived (or failed to). */
  settled(name: string): boolean {
    return this.settledNames.has(name);
  }

  /** The texture of a kit picture: colour pictures in sRGB, coverage and normal pictures as they are. */
  get(name: string, colour: boolean): THREE.Texture {
    let texture = this.textures.get(name);
    if (!texture) {
      const settle = () => {
        if (!this.textures.has(name)) return;
        this.settledNames.add(name);
        this.onLoad();
      };
      texture = this.loader.load(this.urlOf(name), settle, undefined, settle);
      // Kit texture positions run down from the top of a picture, as glTF's do.
      texture.flipY = false;
      texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = 8;
      this.textures.set(name, texture);
    }
    return texture;
  }

  dispose(): void {
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.settledNames.clear();
  }
}

/** The kit's pictures an add-on wears. Those of eyes and hair are painted, but for the way hair's strands run. */
const partPictures = (item: KitItem): string[] => {
  const { texture, strands, alpha, normal } = item.material;
  return (strands ? [strands] : [texture, alpha, normal]).filter((name): name is string => Boolean(name));
};

/** The pictures of clothes made to measure, for the way they were cut, and what each was last painted from. */
interface TailoredPaint { cut: string; textures: Readonly<Record<SkinPicture, THREE.Texture>>; painted: Map<SkinPicture, string> }

const disposeTailoredPaint = ({ textures }: TailoredPaint): void => {
  for (const texture of Object.values(textures)) {
    texture.dispose();
    (texture.image as ImageBitmap | null)?.close();
  }
};
/** So long after the last change, in milliseconds, clothes are made again: a slider is let go of first. */
const TAILOR_WAITS = 180;

const nextFrame = (): Promise<unknown> => new Promise((resolve) => { requestAnimationFrame(resolve); });

/** Hair's painted pictures, and the colour each was last painted in. */
interface HairPaint {
  textures: Readonly<Record<HairPicture, THREE.Texture>>;
  painted: Map<HairPicture, string>;
  /** What its colour was last painted by. */
  colour: HairPainted | null;
}

/** Pictures of hair yet to be painted; the ones of cords `repeat` along them. */
const newHairPaint = (repeat = false): HairPaint => {
  const textures = { colour: paintedTexture(true), normal: paintedTexture(false), cover: paintedTexture(false) };
  if (repeat) for (const texture of Object.values(textures)) texture.wrapT = THREE.RepeatWrapping;
  return { textures, painted: new Map(), colour: null };
};

const disposeHairPaint = (paint: HairPaint): void => {
  for (const texture of Object.values(paint.textures)) {
    texture.dispose();
    (texture.image as ImageBitmap | null)?.close();
  }
};

/** The picture of hair that is yet to be painted, or was in another colour. */
const unpainted = (paint: HairPaint, look: HairPainted): HairPicture | undefined =>
  HAIR_PICTURES.find((picture) => (picture === 'colour' ? paint.painted.get(picture) !== paintedKey(look) : !paint.painted.has(picture)));
/** Takes one of them as it has been painted. */
const takeHair = (paint: HairPaint, picture: HairPicture, look: HairPainted, canvas: OffscreenCanvas): void => {
  takePicture(paint.textures[picture], canvas);
  paint.painted.set(picture, paintedKey(look));
  if (picture === 'colour') paint.colour = look;
};

/** What hair's sheets, its locks and beards are all made of, but for their pictures. */
const hairMaterial = (roughness: number, paint: HairPaint): THREE.MeshPhysicalMaterial => {
  const material = new THREE.MeshPhysicalMaterial({
    metalness: 0, roughness, anisotropy: HAIR_DRAWN_OUT, specularIntensity: HAIR_SPECULAR,
    map: paint.textures.colour, normalMap: paint.textures.normal, alphaMap: paint.textures.cover, side: THREE.DoubleSide,
  });
  setShadingModel(material, 'hair');
  return material;
};

/** Has a mesh of cards drawn as a solid middle, and in a second pass over it its soft edge, which is returned. */
const softEdge = (mesh: THREE.Mesh, material: THREE.Material, order: number, bones: StageBones): THREE.Mesh => {
  material.alphaTest = 0.5;
  const edge = material.clone();
  edge.alphaTest = 0;
  edge.transparent = true;
  edge.depthWrite = false;
  edge.forceSinglePass = true;
  const fringe = bentMesh(mesh.geometry, edge, bones);
  fringe.renderOrder = order;
  fringe.castShadow = false;
  mesh.add(fringe);
  return fringe;
};

/** Has hair shine as hair of its colour does. */
const tintHighlight = (materials: readonly THREE.Material[], hex: string): void => {
  const colour = linearColour(hex);
  for (const material of materials) {
    if (material instanceof THREE.MeshPhysicalMaterial) material.specularColor.setRGB(...hairHighlight([colour.r, colour.g, colour.b]));
  }
};

/** The locks of a hair style or a beard, grown once and placed again whenever what they grow on is. */
class LocksMesh {
  readonly mesh: THREE.Mesh;
  readonly materials: readonly THREE.MeshPhysicalMaterial[];
  private readonly placed: PlacedLocks;
  private readonly colour: THREE.BufferAttribute;
  private readonly geometry = new THREE.BufferGeometry();

  constructor(name: string, locks: GrownLocks, held: Held, tufts: HairPaint, roughness: number, order: number, bones: StageBones) {
    this.placed = roomForLocks(locks);
    const { positions, normals, tangents } = this.placed;
    for (const [name, data, size] of [['position', positions, 3], ['normal', normals, 3], ['tangent', tangents, 4]] as const) {
      this.geometry.setAttribute(name, new THREE.BufferAttribute(data, size).setUsage(THREE.DynamicDrawUsage));
    }
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(locks.uvs, 2));
    this.colour = new THREE.BufferAttribute(Float32Array.from(locks.tints, (tint) => tint / 255), 3);
    this.geometry.setAttribute('color', this.colour);
    this.geometry.setIndex(new THREE.BufferAttribute(locks.triangles, 1));
    hang(this.geometry, held);
    const material = hairMaterial(roughness, tufts);
    material.vertexColors = true;
    this.mesh = bentMesh(this.geometry, material, bones);
    this.mesh.name = name;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    const fringe = softEdge(this.mesh, material, order, bones);
    this.materials = [material, fringe.material as THREE.MeshPhysicalMaterial];
  }

  tint(tints: Float32Array): void {
    (this.colour.array as Float32Array).set(tints);
    this.colour.needsUpdate = true;
  }

  place(put: (into: PlacedLocks) => void): void {
    put(this.placed);
    for (const name of ['position', 'normal', 'tangent']) this.geometry.attributes[name].needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}

/** An add-on as shown: its surface, the mesh drawing it and, for hair cards, the mesh drawing their soft edge. */
interface FigurePart {
  item: KitItem;
  surface: SurfaceGeometry;
  /** Where its vertices are on the character standing as made. */
  standing: Float32Array;
  /** Where they are as it is bent, and when that was worked out (CharacterFigure.stance). */
  bent: { positions: Float32Array; stance: number };
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  mesh: THREE.Mesh;
  fringe: THREE.Mesh | null;
  hair: HairPaint | null;
  /** The bones it hangs on, four a vertex. */
  held: Held;
  /** What of it hangs free, as that hangs now. */
  laid: LaidCloth | null;
  /** It hangs on skin that moves with the face. */
  onFace: boolean;
  /** The locks grown on hair, once they are. */
  locks: LocksMesh | null;
  grown: HairLocks | null;
  /** What its colours were last worked out from. */
  tinted: string;
  /** The picture of clothes in the colours they were given, and what it was last painted from: empty for the kit's own. */
  dyed: { texture: THREE.Texture | null; key: string | null };
}

/** Room for an add-on's vertices, standing and bent. */
const roomFor = ({ vertexCount }: KitItem): Pick<FigurePart, 'standing' | 'bent'> => ({
  standing: new Float32Array(vertexCount * 3), bent: { positions: new Float32Array(vertexCount * 3), stance: -1 },
});

const placeLocks = ({ locks, grown, item, standing, surface }: FigurePart): void => {
  if (grown) locks?.place((into) => placeHairLocks(grown, item.surface, standing, surface.normals, into));
};

/** A beard as shown. */
interface FigureBeard { key: string; grown: Beard; locks: LocksMesh; paint: HairPaint; tinted: string }

const disposePart = (part: FigurePart): void => {
  part.surface.dispose();
  part.material.dispose();
  (part.fringe?.material as THREE.Material | undefined)?.dispose();
  if (part.hair) disposeHairPaint(part.hair);
  part.locks?.dispose();
  part.dyed.texture?.dispose();
  (part.dyed.texture?.image as ImageBitmap | null | undefined)?.close();
};

/** Light laid over a surface, as strong at each vertex as it is told. */
class SurfaceGlow {
  readonly mesh: THREE.Mesh;
  private readonly over: THREE.BufferGeometry;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly strength: THREE.BufferAttribute;

  constructor(over: THREE.BufferGeometry, material: THREE.Material, bones: StageBones) {
    this.over = over;
    const position = over.getAttribute('position');
    this.strength = new THREE.BufferAttribute(new Float32Array(position.count * 4).fill(1), 4).setUsage(THREE.DynamicDrawUsage);
    for (const name of ['position', 'skinIndex', 'skinWeight']) this.geometry.setAttribute(name, over.getAttribute(name));
    this.geometry.setAttribute('color', this.strength);
    this.geometry.setIndex(over.getIndex());
    this.mesh = bentMesh(this.geometry, material, bones);
    this.mesh.renderOrder = 1;
  }

  light(strengthOf: (corner: number) => number): void {
    const values = this.strength.array as Float32Array;
    for (let corner = 0; corner < this.strength.count; corner += 1) values[corner * 4 + 3] = strengthOf(corner);
    this.strength.needsUpdate = true;
    this.geometry.setDrawRange(0, this.over.drawRange.count);
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

/** What the character is doing: how it is held, its face's movements by kit expression id, and where its eyes look. */
export interface Acting {
  pose: PoseMix;
  /** How it would be held if it were not moving, for a view to be set by; as `pose` if left out. */
  still?: PoseMix;
  face: FaceMix;
  /** Degrees the eyes are turned to its left and up. */
  gaze: readonly [number, number];
  /** How long, in seconds, since it was last told what to do, and how fast it goes ahead, in metres a second: what is loose on it swings on. Left out, that hangs at rest. */
  passed?: { seconds: number; pace: number };
}

/** How far above the lowest place of a character standing as made its feet are looked over, in decimetres, and how many of its other vertices are passed by for each looked at. */
const SOLE_REACH = 1.2;
const SOLE_SAMPLES = 29;

const STANDING: Acting = { pose: [], face: {}, gaze: [0, 0] };
/** The move of a bone that is where it was made. */
const UNMOVED = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

const sameFace = (a: FaceMix, b: FaceMix): boolean => a === b || [...new Set([...Object.keys(a), ...Object.keys(b)])].every((id) => (a[id] ?? 0) === (b[id] ?? 0));

const samePose = (a: PoseMix, b: PoseMix): boolean => a === b || (a.length === b.length && a.every(([pose, share], at) => pose === b[at][0] && share === b[at][1]));

/** Turns each eye about its middle. The left eye is the one with x above 0. */
const turnEyes = (positions: Float32Array, [left, up]: readonly [number, number]): void => {
  if (!left && !up) return;
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(-THREE.MathUtils.degToRad(up), THREE.MathUtils.degToRad(left), 0, 'YXZ'));
  const point = new THREE.Vector3();
  for (const side of [1, -1]) {
    const box = new THREE.Box3();
    for (let at = 0; at < positions.length; at += 3) if (positions[at] * side > 0) box.expandByPoint(point.fromArray(positions, at));
    const middle = box.getCenter(new THREE.Vector3());
    for (let at = 0; at < positions.length; at += 3) {
      if (box.containsPoint(point.fromArray(positions, at))) point.sub(middle).applyQuaternion(turn).add(middle).toArray(positions, at);
    }
  }
};

/** The editor's accent, laid thinly over the part of the body under the pointer. */
const GLOW_COLOUR = '#f08a3c';
const GLOW_STRENGTH = 0.34;
/** How deep the front of a jaw's gum is, in the kit's decimetres: as far back as the canines. */
const GUM_FRONT = 0.17;

/** The top of a tongue, a third of the way back from its tip: where it is pierced. */
const topOfTongue = (positions: Float32Array): [number, number, number] => {
  let [tip, back] = [-Infinity, Infinity];
  for (let at = 2; at < positions.length; at += 3) {
    tip = Math.max(tip, positions[at]);
    back = Math.min(back, positions[at]);
  }
  const wanted = tip - (tip - back) * TONGUE_AT;
  let best = 0;
  let least = Infinity;
  for (let at = 0; at < positions.length; at += 3) {
    // As near as there is, and of those the highest.
    const off = Math.abs(positions[at + 2] - wanted) + Math.abs(positions[at]) - 0.5 * positions[at + 1];
    if (off < least) [least, best] = [off, at];
  }
  return [positions[best], positions[best + 1], positions[best + 2]];
};

export class CharacterFigure {
  /** Holds everything, in metres, standing on y = 0. */
  readonly root = new THREE.Group();
  /** Called when a picture finishes loading, for a renderer that draws on demand. */
  onChange: () => void = () => undefined;
  /** Called when clothes begin to be made to measure, and when they are done. */
  onTailoring: (busy: boolean) => void = () => undefined;
  /** Called when the character cannot be painted, with why. */
  onProblem: (why: string) => void = () => undefined;
  /** Counts the times the character was placed again: a view that follows it checks this. */
  revision = 0;
  readonly kit: CharacterKit;
  private readonly shaper: BodyShaper;
  private readonly body: SurfaceGeometry;
  private readonly painter: SkinPainter;
  private readonly skins: Readonly<Record<SkinPart, PartSkin>> = { face: new PartSkin('face'), body: new PartSkin('body') };
  private readonly eyes = paintedTexture(true);
  /** What shines of itself in them, and the eyes it was last painted for. */
  private readonly eyesGlow = paintedTexture(true);
  private glowOf: string | null = null;
  /** What each painted picture was last painted from. */
  private readonly painted = new Map<SkinPicture | 'eyes', string>();
  /** The marks each of the skin's pictures was last painted with, by part and picture, and those since painted on in places. */
  private readonly marked = new Map<string, readonly MarkLayer[]>();
  private readonly patched = new Set<string>();
  private patcher: Patcher | null = null;
  /** Marks being made, shown in place of the recipe's. */
  private sketch: readonly MarkLayer[] | null = null;
  /** A sculpture being made, in place of the recipe's. */
  private sculpting: Float32Array | null = null;
  /** The skin is about to be marked: its pictures are made as large as that needs beforehand. */
  private fine = false;
  private readonly teeth: Readonly<Record<SkinPicture, THREE.Texture>> = { colour: paintedTexture(true), normal: paintedTexture(false), surface: paintedTexture(false) };
  private readonly paintedTeeth = new Map<SkinPicture, string>();
  private painting = false;
  /** What jewellery is made of: its colours, and how rough and how much of a metal each is. */
  private readonly jewels = newSquares();
  /** What is worn in hair is made of, in the same way. */
  private readonly beads = newSquares();
  /** What each piece of gear worn is made of, by its id. */
  private readonly gear = new Map<string, Squares>();
  /** What was made to measure for it last, the recipe that was for, and its pictures by item id. */
  private made: { recipe: CharacterRecipe; work: TailorsWork } | null = null;
  private readonly tailored = new Map<string, TailoredPaint>();
  private tailoring = false;
  /** What it was last seen to wear: it keeps that on until what it is to wear is made. */
  private dressed: CharacterRecipe | null = null;
  /** What is put aside while something under it is worked on: hair and hats, and clothes. */
  private aside: Aside = { hair: false, clothes: false };
  /** The picture every lock of hair wears, whatever the style. */
  private readonly tufts = newHairPaint();
  /** The same tufts in the colour of its fur. */
  private readonly fur = newHairPaint();
  /** What coily hair is made of. */
  private readonly coils = newHairPaint(true);
  /** The locks of each hair style worn so far. */
  private readonly grown = new WeakMap<KitItem, HairLocks>();
  /** What locks are grown by, for the styles that have been put on. */
  private readonly fields = new Map<string, StrandField>();
  private beard: FigureBeard | null = null;
  private readonly grownBeards = new Map<string, Beard>();
  private readonly urlOf: (name: string) => string;
  private readonly textures: FigureTextures;
  private readonly parts = new Map<string, FigurePart>();
  private readonly lifted = new THREE.Group();
  /** Kit vertex places on the shaped body with its face moved, standing as made. */
  private standing: Float32Array;
  private acting: Acting = STANDING;
  private readonly bones: StageBones;
  /** The last of them, which is never moved. */
  private readonly stillBone: number;
  /** The skeleton of the body as it is shaped. */
  private skeleton: CharacterSkeleton;
  private bent: BentBones | null = null;
  /** The move of every bone there is, those of the kit, those of what is loose, and one that is never moved. */
  private readonly moves: Float32Array;
  /** What is loose on it, as it swings. */
  private soft: SoftSwing | null = null;
  /** What hangs free of its clothes, and what hung there before it was last found. */
  private fabric: StageFabric | null = null;
  private hungBefore: StageFabric | null = null;
  /** What its movements are fitted to, worked out when it is asked for. */
  private built: Build | null = null;
  /** The height of the lowest place of it and what it wears, standing as made. */
  private lowest = 0;
  /** Counts the times anything was bent or placed again: what is worked out from that is worked out once each. */
  private stance = 0;
  /** The body as it is bent, worked out when it is asked for. */
  private readonly bentBody: { positions: Float32Array; stance: number };
  /** The body and what is worn near the floor, and a few places all over, for finding the lowest. */
  private soles: { points: Float32Array; held: Held } = { points: new Float32Array(0), held: { bones: new Uint8Array(0), weights: new Float32Array(0) } };
  private readonly bodyHeld: Held;
  private recipe: CharacterRecipe | null = null;
  private stretched = '';
  private hidden: Uint8Array | null = null;
  /** What lies over skin, and how far that skin is moved out of its way. */
  private covering: readonly KitItem[] = [];
  private drawn: Float32Array | null = null;
  private readonly bodyMesh: THREE.Mesh;
  /** What shows a part of the body is under the pointer: on the body, and on each add-on it has been under, by item id. */
  private readonly glows = new Map<string, SurfaceGlow>();
  private readonly glowMaterial = new THREE.MeshBasicMaterial({
    color: GLOW_COLOUR, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  private disposed = false;
  private problem: string | null = null;

  constructor(kit: CharacterKit, urlOf: (name: string) => string) {
    this.kit = kit;
    this.urlOf = urlOf;
    this.shaper = new BodyShaper(kit);
    this.standing = this.shaper.positions;
    this.stillBone = kit.bones.length + MOST_SOFT_BONES;
    this.bones = new StageBones(this.stillBone + 1);
    this.moves = new Float32Array((this.stillBone + 1) * 12);
    this.moves.set(UNMOVED, this.stillBone * 12);
    this.skeleton = characterSkeleton(kit, this.shaper.positions);
    this.bentBody = { positions: new Float32Array(this.standing.length), stance: -1 };
    this.bodyHeld = { bones: kit.weightBones, weights: Float32Array.from(kit.weightValues, (value) => value / 255) };
    this.textures = new FigureTextures(urlOf, () => this.changed());
    this.painter = new SkinPainter(kit, urlOf);
    this.body = new SurfaceGeometry(kit.body, kit.bodyVertexCount, {
      groups: { count: SKIN_PARTS.length, of: (a, b, c) => SKIN_PARTS.indexOf(isFaceTriangle(kit.body.uvs, a, b, c) ? 'face' : 'body') },
    });
    this.body.hang(this.bodyHeld);
    const bodyMesh = bentMesh(this.body.geometry, SKIN_PARTS.map((part) => this.skins[part].material), this.bones);
    bodyMesh.name = 'Body';
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.bodyMesh = bodyMesh;
    this.lifted.add(bodyMesh);
    this.lifted.scale.setScalar(KIT_METRES);
    this.root.add(this.lifted);
  }

  /**
   * Where on the body a ray lands, through whatever is worn there but not through hair, or null where it misses.
   * `carry` says where the pose takes what a change of shape does there, if it is posed.
   */
  touch(ray: THREE.Raycaster): { point: BodyPoint; place: THREE.Vector3; carry?: Carry } | null {
    if (!this.lifted.visible) return null;
    const clothes = [...this.parts.values()].filter(({ item, mesh }) => mesh.visible && (item.kind === 'clothes' || item.kind === 'eyes'));
    const solids = clothes.map((part) => this.solidOf(part));
    const [hit] = ray.intersectObjects([this.solidBody(), ...solids], false);
    if (!hit?.face) return null;
    const corners = [hit.face.a, hit.face.b, hit.face.c];
    const mesh = hit.object as THREE.Mesh;
    const position = mesh.geometry.getAttribute('position');
    const [a, b, c] = corners.map((corner) => new THREE.Vector3().fromBufferAttribute(position, corner));
    const shares = THREE.Triangle.getBarycoord(mesh.worldToLocal(hit.point.clone()), a, b, c, new THREE.Vector3());
    if (!shares) return null;
    const worn = clothes[solids.indexOf(mesh)];
    const total = new Map<number, number>();
    const add = (vertex: number, share: number) => { if (share > 0) total.set(vertex, (total.get(vertex) ?? 0) + share); };
    corners.forEach((corner, at) => {
      const share = shares.getComponent(at);
      if (!worn) {
        add(this.kit.body.corners[corner], share);
        return;
      }
      const vertex = worn.item.surface.corners[corner] * 3;
      for (let anchor = 0; anchor < 3; anchor += 1) add(worn.item.anchorVertices[vertex + anchor], share * worn.item.anchorWeights[vertex + anchor]);
    });
    const whole = [...total.values()].reduce((sum, share) => sum + share, 0);
    if (!whole) return null;
    const point = { vertices: [...total.keys()], weights: [...total.values()].map((share) => share / whole) };
    return { point, place: hit.point, carry: this.carryAt(point) };
  }

  private carryAt({ vertices, weights }: BodyPoint): Carry | undefined {
    const { bent } = this;
    if (!bent) return undefined;
    const pulls = new Map<number, number>();
    vertices.forEach((vertex, at) => {
      for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
        const bone = this.kit.weightBones[slot];
        pulls.set(bone, (pulls.get(bone) ?? 0) + weights[at] * this.bodyHeld.weights[slot]);
      }
    });
    return (own, moved) => bent.carry([...pulls], own, moved);
  }

  /** Lights up the body, and what is worn over it, by each body vertex's share (0 to 1), or not at all. */
  glow(shares: Float32Array | null): void {
    for (const glow of this.glows.values()) glow.mesh.visible = false;
    if (shares) {
      const shine = (id: string, mesh: THREE.Mesh, strengthOf: (corner: number) => number) => {
        let glow = this.glows.get(id);
        if (!glow) {
          glow = new SurfaceGlow(mesh.geometry, this.glowMaterial, this.bones);
          this.glows.set(id, glow);
          mesh.add(glow.mesh);
        }
        glow.light(strengthOf);
        glow.mesh.visible = true;
      };
      const strengthAt = (vertex: number) => GLOW_STRENGTH * THREE.MathUtils.smoothstep(shares[vertex] ?? 0, 0.08, 1);
      const { corners } = this.kit.body;
      shine('body', this.bodyMesh, (corner) => strengthAt(corners[corner]));
      for (const { item, mesh } of this.parts.values()) {
        if (item.kind !== 'clothes') continue;
        shine(item.id, mesh, (corner) => {
          const vertex = item.surface.corners[corner] * 3;
          let sum = 0;
          for (let anchor = 0; anchor < 3; anchor += 1) sum += strengthAt(item.anchorVertices[vertex + anchor]) * item.anchorWeights[vertex + anchor];
          return Math.min(GLOW_STRENGTH, Math.max(0, sum));
        });
      }
    }
    this.onChange();
  }

  /** Has the character do something else, changing only what that changes. Whoever has it act draws it: this asks for no picture. */
  act(acting: Acting): void {
    const before = this.acting;
    this.acting = acting;
    if (!this.recipe || this.disposed) return;
    if (!sameFace(before.face, acting.face)) this.placeFace();
    else if (before.gaze[0] !== acting.gaze[0] || before.gaze[1] !== acting.gaze[1]) {
      for (const part of this.parts.values()) if (part.item.kind === 'eyes') this.placePart(part);
      this.stance += 1;
    }
    if (!samePose(before.still ?? before.pose, acting.still ?? acting.pose)) this.revision += 1;
    if (!samePose(before.pose, acting.pose)) this.bend();
    else if ((this.soft || this.fabric) && acting.passed) this.swingOn();
  }

  /** Whether something loose on it is still swinging. */
  get swings(): boolean {
    return Boolean(this.soft?.swing.swings || this.fabric?.swings);
  }

  /** Bends everything as it is held now, and stands its lowest point on the floor, or as far off it as it is to be. */
  private bend(): void {
    this.bent = bendBones(this.kit, this.shaper.positions, this.acting.pose, this.skeleton);
    if (this.bent) this.moves.set(this.bent.moves);
    else for (let bone = 0; bone < this.kit.bones.length; bone += 1) this.moves.set(UNMOVED, bone * 12);
    const { points, held: { bones, weights } } = this.soles;
    const moves = this.bent?.moves;
    let lowest = Infinity;
    for (let point = 0; point * 3 < points.length; point += 1) {
      const at = point * 3;
      let height = moves ? 0 : points[at + 1];
      if (moves) {
        for (let slot = point * 4; slot < point * 4 + 4; slot += 1) {
          if (!weights[slot]) continue;
          const row = bones[slot] * 12 + 4;
          height += weights[slot] * (moves[row] * points[at] + moves[row + 1] * points[at + 1] + moves[row + 2] * points[at + 2] + moves[row + 3]);
        }
      }
      if (height < lowest) lowest = height;
    }
    this.lifted.position.y = points.length ? -floorUnder(this.acting.pose, lowest) * KIT_METRES : 0;
    this.swingOn();
  }

  /** Finds what is loose of what it wears now, as it is shaped. */
  private loosen(): void {
    const parts = softParts(this.kit, [...this.parts.values()].map(({ item, standing }) => ({ item, positions: standing })), this.shaper.positions, this.skeleton, this.recipe?.sway);
    this.soft = parts && new SoftSwing(this.kit, this.skeleton, parts);
    this.hungBefore = this.fabric;
    this.fabric = StageFabric.of(this.kit, [...this.parts.values()].map(({ item, standing, held }) => ({ item, positions: standing, held })), this.shaper.positions);
    for (const part of this.parts.values()) {
      const laid = this.fabric?.laid.get(part.item.id);
      if (laid && !part.laid) {
        part.surface.hang(part.held, { corners: laid.corners, still: this.stillBone });
        this.dropGlow(part);
      }
      part.laid = laid ?? null;
    }
  }

  /** Swings what is loose on by the time that has passed, or lets it hang if none has, and hands every bone's move over. */
  private swingOn(): void {
    this.stance += 1;
    this.soft?.go(this.moves, this.bent?.jointTurns ?? null, this.lifted.position.y, this.acting.passed);
    if (this.fabric) {
      this.fabric.go(this.moves, this.lifted.position.y, this.acting.passed, this.hungBefore);
      this.hungBefore = null;
      for (const { laid, surface } of this.parts.values()) if (laid) surface.lay(laid.corners, laid.places, laid.facings);
    }
    this.bones.hold(this.bent || this.soft ? this.moves : null);
  }

  /** The body's vertices as they are seen. */
  private get shown(): Float32Array {
    if (!this.bent) return this.standing;
    if (this.bentBody.stance !== this.stance) {
      bendPoints(this.bent.moves, this.standing, this.bodyHeld.bones, this.bodyHeld.weights, this.bentBody.positions);
      this.bentBody.stance = this.stance;
    }
    return this.bentBody.positions;
  }

  /** An add-on's vertices as they are seen. */
  private seen({ standing, bent, held, laid }: FigurePart): Float32Array {
    if (!this.bent && !this.soft && !laid) return standing;
    if (bent.stance !== this.stance) {
      bendPoints(this.moves, standing, held.bones, held.weights, bent.positions);
      for (const vertex of laid?.vertices ?? []) for (let at = vertex * 3; at < vertex * 3 + 3; at += 1) bent.positions[at] = laid!.places[at];
      bent.stance = this.stance;
    }
    return bent.positions;
  }

  /** The body as it stands or would if it were not moving, and how far it is lifted. */
  private still(): { positions: Float32Array; lift: number } {
    const { still } = this.acting;
    if (!still) return { positions: this.shown, lift: this.lifted.position.y };
    const bent = bendBones(this.kit, this.shaper.positions, still, this.skeleton);
    const positions = new Float32Array(this.standing);
    if (bent) bendPoints(bent.moves, this.standing, this.bodyHeld.bones, this.bodyHeld.weights, positions);
    let lowest = Infinity;
    for (let vertex = 0; vertex < this.kit.bodyVertexCount; vertex += 1) lowest = Math.min(lowest, positions[vertex * 3 + 1]);
    return { positions, lift: -lowest * KIT_METRES };
  }

  /** What its movements are fitted to; null before it has been given a shape. */
  get build(): Build | null {
    if (!this.recipe) return null;
    this.built ??= buildOf(this.recipe.macros, this.skeleton, this.lowest);
    return this.built;
  }

  private solidBody(): THREE.Mesh {
    return this.body.solidAt(this.shown, this.stance, this.bodyMesh);
  }

  private solidOf(part: FigurePart): THREE.Mesh {
    return part.surface.solidAt(this.seen(part), this.stance, part.mesh);
  }

  /** Which way a place in the root's space is from between the eyes, in degrees to the character's left and up, for eyes looking ahead at 0 and 0. */
  wayTo(place: THREE.Vector3): [number, number] | null {
    const eyes = [...this.parts.values()].find((part) => part.item.kind === 'eyes');
    if (!eyes) return null;
    const way = place.clone();
    way.y -= this.lifted.position.y;
    way.divideScalar(KIT_METRES).sub(new THREE.Box3().setFromArray(this.seen(eyes)).getCenter(new THREE.Vector3()));
    if (this.bent) way.applyQuaternion(this.bent.turns[this.bent.boneNamed('Head')].clone().invert());
    return [THREE.MathUtils.radToDeg(Math.atan2(way.x, way.z)), THREE.MathUtils.radToDeg(Math.atan2(way.y, Math.hypot(way.x, way.z)))];
  }

  /** Where a place of the body at rest is while it stands still, in the root's space. */
  restAt([x, y, z]: Readonly<Vector>): THREE.Vector3 {
    return new THREE.Vector3(x * KIT_METRES, y * KIT_METRES + this.lifted.position.y, z * KIT_METRES);
  }

  /** The body at rest, as it is shaped now: what a sculpting brush works on. */
  get rest(): Float32Array {
    return this.shaper.positions;
  }

  /** Which way the skin at a place of the body at rest is turned as it stands now: what takes a move there to one on the stage. */
  turnedAt(face: readonly number[], shares: readonly number[]): THREE.Matrix3 {
    const carry = this.carryAt({ vertices: [...face], weights: [...shares] });
    if (!carry) return new THREE.Matrix3();
    return new THREE.Matrix3().fromArray([[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((way) => carry(way as Vector, () => [0, 0, 0])));
  }

  /** Shows a sculpture being worked on in place of the recipe's, or with null the recipe's again. Clothes made to measure go with it, and are made anew only for the recipe's. */
  sketchSculpt(offsets: Float32Array | null): void {
    if (this.disposed || !this.recipe || (!offsets && !this.sculpting)) return;
    this.sculpting = offsets;
    if (!offsets) {
      this.update(this.recipe);
      return;
    }
    this.shaper.sculptLive(offsets, this.recipe.piercings);
    this.skeleton = characterSkeleton(this.kit, this.shaper.positions);
    this.place(true, true);
  }

  /** Shows `recipe`, changing only what it changes. */
  update(recipe: CharacterRecipe): void {
    if (this.disposed) return;
    const previous = this.recipe;
    this.recipe = recipe;
    if (recipe.sculpt !== previous?.sculpt) this.sculpting = null;
    const reshaped = this.shaper.shape(recipe.macros, recipe.details, recipe.piercings, recipe);
    if (this.sculpting) this.shaper.sculptLive(this.sculpting, recipe.piercings);
    if (reshaped || !previous) this.skeleton = characterSkeleton(this.kit, this.shaper.positions);

    // Add-ons put on and taken off.
    // What was made last may be for clothes asked for in between: those it wears until these are made.
    const before = this.made?.recipe ?? this.dressed;
    const seen = this.isMade(recipe) || !before ? recipe : { ...recipe, outfit: before.outfit, shoes: before.shoes, cloth: before.cloth, clothes: before.clothes };
    this.dressed = seen;
    if (!wearsTailored(seen.clothes)) this.made = null;
    const worn = wornItems(this.kit, seen, this.shaper.positions, this.made?.work);
    this.colourJewels(seen, worn);
    let changed = reshaped || !previous;
    for (const [id, part] of this.parts) {
      if (worn.some((item) => item.id === id)) continue;
      changed = true;
      this.lifted.remove(part.mesh);
      disposePart(part);
      this.parts.delete(id);
      this.glows.get(id)?.dispose();
      this.glows.delete(id);
      if (this.tailored.has(id)) disposeTailoredPaint(this.tailored.get(id)!);
      this.tailored.delete(id);
    }
    let added = false;
    const remade: FigurePart[] = [];
    for (const item of worn) {
      const part = this.parts.get(item.id);
      if (!part) {
        this.parts.set(item.id, this.makePart(item));
        added = true;
      } else if (part.item !== item) {
        this.remakePart(part, item);
        remade.push(part);
      }
    }
    const bearded = this.wearBeard(recipe);
    const refit = reshaped || added || bearded || !previous;
    if (!refit) for (const part of remade) this.placePart(part);
    if (changed || added || bearded) this.place(refit);
    else if (recipe.sway !== previous?.sway || remade.some(({ item }) => hangsFree(item) || softPlan(this.kit, item))) {
      this.loosen();
      this.bend();
    }

    this.coverBody(recipe);
    // What was being made is in the recipe now.
    if (recipe.marks !== previous?.marks) this.sketch = null;
    this.paintMaterials(recipe);
    if (!this.tailoring && !this.isFitted(recipe)) this.attempt(this.tailor());
  }

  /** Whether what a recipe wears is there to be seen, if perhaps for another build. */
  private isMade(recipe: CharacterRecipe): boolean {
    return !wearsTailored(recipe.clothes) || (this.made !== null && clothesKey(this.made.recipe) === clothesKey(recipe));
  }

  private isFitted(recipe: CharacterRecipe): boolean {
    return !wearsTailored(recipe.clothes) || (this.made !== null && orderKey(this.made.recipe) === orderKey(recipe));
  }

  /** Has clothes made to measure until those the recipe asks for are, and puts them on once they are painted too. */
  private async tailor(): Promise<void> {
    this.tailoring = true;
    this.onTailoring(true);
    try {
      while (!this.disposed && this.recipe && !this.isFitted(this.recipe)) {
        const { recipe } = this;
        if (this.made) await new Promise((resolve) => { setTimeout(resolve, TAILOR_WAITS); });
        if (recipe !== this.recipe) continue;
        const work = await tailoredFor(this.kit, recipe, this.shaper.positions);
        if (this.disposed) return;
        if (!work) continue;
        const paints: [string, TailoredPaint][] = [];
        for (const { id, tailored } of work.made) {
          if (!tailored || this.tailored.get(id)?.cut === tailored.cut) continue;
          const paint: TailoredPaint = { cut: tailored.cut, textures: { colour: paintedTexture(true), normal: paintedTexture(false), surface: paintedTexture(false) }, painted: new Map() };
          paints.push([id, paint]);
          for (const picture of SKIN_PICTURES) {
            const { look } = recipe.clothes[tailored.slot]!;
            takePicture(paint.textures[picture], this.painter.paintTailored(tailored.cloth, look, picture));
            paint.painted.set(picture, tailoredPictureKey(look, picture));
            await nextFrame();
            if (this.disposed) break;
          }
        }
        if (this.disposed) {
          for (const [, paint] of paints) disposeTailoredPaint(paint);
          return;
        }
        for (const [id, paint] of paints) {
          const before = this.tailored.get(id);
          this.tailored.set(id, paint);
          const part = this.parts.get(id);
          if (part) this.dressPart(part);
          if (before) disposeTailoredPaint(before);
        }
        this.made = { recipe, work };
        this.update(this.recipe);
      }
    } catch (error) {
      // Better seen without them than never.
      if (!this.disposed && this.recipe) {
        this.made = { recipe: this.recipe, work: { made: [], under: [] } };
        this.update(this.recipe);
      }
      throw error;
    } finally {
      this.tailoring = false;
      if (!this.disposed) this.onTailoring(false);
    }
  }

  /** Has a part made to measure wear its pictures. */
  private dressPart({ item, material }: FigurePart): void {
    const { colour, normal, surface } = this.tailored.get(item.id)!.textures;
    material.map = colour;
    material.normalMap = normal;
    material.normalScale.set(1, -1);
    material.roughnessMap = surface;
    material.metalnessMap = surface;
    material.aoMap = surface;
    material.roughness = 1;
    material.metalness = 1;
  }

  /** Puts on the recipe's beard or takes the last one off, saying whether either was done. */
  private wearBeard(recipe: CharacterRecipe): boolean {
    const style = BEARDS.find(({ id }) => id === recipe.beard);
    const coiled = beardCoils(recipe);
    const key = style ? `${style.id}${coiled ? ' coiled' : ''}` : '';
    if ((this.beard?.key ?? '') === key) return false;
    if (this.beard) {
      this.lifted.remove(this.beard.locks.mesh);
      this.beard.locks.dispose();
    }
    if (!style) {
      if (this.beard) disposeHairPaint(this.beard.paint);
      this.beard = null;
      return true;
    }
    const grown = this.grownBeards.get(key) ?? growBeard(this.kit, style, coiled);
    this.grownBeards.set(key, grown);
    const paint = this.beard?.paint ?? newHairPaint();
    const held = lockSkinWeights(grown, this.kit.body, this.kit.weightBones, this.bodyHeld.weights);
    this.beard = { key, grown, paint, locks: new LocksMesh('Beard', grown, held, paint, BEARD_ROUGHNESS, 3.2, this.bones), tinted: '' };
    for (const material of this.beard.locks.materials) material.specularIntensity = BEARD_SPECULAR;
    this.lifted.add(this.beard.locks.mesh);
    return true;
  }

  /** Finds what may be lowest and bends everything; `refit` first places the body and fits every add-on again. While it is being sculpted (`live`), what is loose and what it stands on are left for when that is done. */
  private place(refit: boolean, live = false): void {
    if (refit) {
      this.standing = this.withFace(this.acting.face);
      this.showBody(true);
      for (const part of this.parts.values()) this.placePart(part);
      this.placeWhiskers();
    }
    if (!live) {
      this.findSoles();
      this.loosen();
    }
    this.bend();
    this.revision += 1;
    this.changed();
  }

  /** Places the body with its face as it is now, and what is on the face. */
  private placeFace(): void {
    this.standing = this.withFace(this.acting.face);
    this.showBody(false);
    for (const part of this.parts.values()) if (part.onFace) this.placePart(part);
    this.placeWhiskers();
    this.stance += 1;
  }

  /** Places the body as it is drawn; `reshaped` where it, or what it wears, is not what it was. */
  private showBody(reshaped: boolean): void {
    if (reshaped) this.drawn = drawnIn(this.kit, this.covering, this.standing);
    this.body.update(movedBy(this.standing, this.drawn));
  }

  private placeWhiskers(): void {
    const { beard } = this;
    beard?.locks.place((into) => placeBeard(beard.grown, this.kit.body, this.standing, this.body.normals, into));
  }

  /** Whatever is on the floor is of the feet or what is on them, but for poses that sit or lie: a place here and there of the rest will do for those. */
  private findSoles(): void {
    const things = [
      { points: this.standing, held: this.bodyHeld, count: this.kit.bodyVertexCount, net: null },
      ...[...this.parts.values()].map(({ item, standing, held }) => ({ points: standing, held, count: standing.length / 3, net: item.loosely?.net ?? null })),
    ];
    this.built = null;
    let lowest = Infinity;
    for (const { points, count, net } of things) for (let vertex = 0; vertex < count; vertex += 1) if (!net || net.at[vertex * 2] < 0) lowest = Math.min(lowest, points[vertex * 3 + 1]);
    this.lowest = lowest;
    // What is loose is not stood on.
    const chosen = things.map(({ points, held: { bones }, count, net }) => Array.from({ length: count }, (_, vertex) => vertex)
      .filter((vertex) => (!net || net.at[vertex * 2] < 0) && (vertex % SOLE_SAMPLES === 0 || points[vertex * 3 + 1] < lowest + SOLE_REACH) && Math.max(...bones.subarray(vertex * 4, vertex * 4 + 4)) < this.kit.bones.length));
    const total = chosen.reduce((sum, { length }) => sum + length, 0);
    this.soles = { points: new Float32Array(total * 3), held: { bones: new Uint8Array(total * 4), weights: new Float32Array(total * 4) } };
    let next = 0;
    things.forEach(({ points, held }, thing) => {
      for (const vertex of chosen[thing]) {
        this.soles.points.set(points.subarray(vertex * 3, vertex * 3 + 3), next * 3);
        this.soles.held.bones.set(held.bones.subarray(vertex * 4, vertex * 4 + 4), next * 4);
        this.soles.held.weights.set(held.weights.subarray(vertex * 4, vertex * 4 + 4), next * 4);
        next += 1;
      }
    });
  }

  /** Fits an add-on over the body standing as made. */
  private placePart(part: FigurePart): void {
    fitItem(part.item, this.standing, part.standing, this.shaper.positions);
    if (part.item.kind === 'eyes') turnEyes(part.standing, this.acting.gaze);
    if (part.item.grown) part.surface.normals.set(part.item.grown.normals);
    part.surface.update(part.standing);
    placeLocks(part);
  }

  /** Shows what is ready to be seen, then tells the view. Each add-on appears once its pictures have arrived, so none is ever seen blank. */
  private changed(): void {
    // Until its skin and eyes are painted the character is not shown at all, rather than shown black.
    this.lifted.visible = this.painted.size === SKIN_PICTURES.length + 1 && (this.recipe === null || this.dressed === null || !wearsTailored(this.dressed.clothes) || this.made !== null);
    for (const part of this.parts.values()) {
      part.mesh.visible = !this.isAside(part.item)
        && partPictures(part.item).every((name) => this.textures.settled(name))
        && (part.item.kind !== 'teeth' || this.paintedTeeth.size === SKIN_PICTURES.length)
        && (part.dyed.key !== null || !this.recipe || !clothKey(part.item.id, (this.dressed ?? this.recipe).cloth))
        && (!part.item.material.coils || this.coils.painted.size === HAIR_PICTURES.length)
        && (!part.item.material.fur || this.fur.painted.size === HAIR_PICTURES.length)
        && (!part.hair || (part.locks !== null && [part.hair, this.tufts].every(({ painted }) => painted.size === HAIR_PICTURES.length)));
    }
    if (this.beard) this.beard.locks.mesh.visible = this.beard.paint.painted.size === HAIR_PICTURES.length;
    this.onChange();
  }

  /**
   * Paints whatever the recipe has made out of date, one kind of picture a frame with the newest recipe each time, so a
   * slider can be dragged while the skin follows it. Colour comes first: it is what a change shows most.
   */
  private async paint(): Promise<void> {
    if (this.painting) return;
    this.painting = true;
    try {
      while (!this.disposed && this.recipe) {
        const eyes = eyeLook(this.recipe);
        const eyesKey = JSON.stringify(eyes);
        const look = this.look(this.recipe);
        const { teeth } = this.recipe;
        const hairColour = paintedFor(hairLook(this.recipe));
        const teethPicture = SKIN_PICTURES.find((candidate) => this.paintedTeeth.get(candidate) !== teethPictureKey(teeth, candidate));
        const hair = this.hairToPaint(hairColour);
        const dyeing = this.clothToDye(this.dressed ?? this.recipe);
        const sewn = this.tailoredToPaint(this.recipe);
        // What the hair's locks and the beard are made of, each in its own colour.
        const tufts = [
          ...([...this.parts.values()].some((part) => part.hair) ? [{ paint: this.tufts, colour: hairColour, kind: 'paintTufts' as const }] : []),
          ...([...this.parts.values()].some((part) => part.item.material.coils) ? [{ paint: this.coils, colour: hairColour, kind: 'paintCoils' as const }] : []),
          ...([...this.parts.values()].some((part) => part.item.material.fur) ? [{ paint: this.fur, colour: furPaint(this.recipe), kind: 'paintTufts' as const }] : []),
          ...(this.beard ? [{ paint: this.beard.paint, colour: paintedFor(beardLook(this.recipe)), kind: 'paintWhiskers' as const }] : []),
        ];
        const tuft = tufts.find(({ paint, colour }) => unpainted(paint, colour));
        const picture = SKIN_PICTURES.find((candidate) => this.painted.get(candidate) !== skinPictureKey(look, candidate));
        if (this.painted.get('eyes') !== eyesKey) {
          takePicture(this.eyes, this.painter.paintEyes(eyes));
          this.painted.set('eyes', eyesKey);
        } else if (this.recipe.fantasy.eyes.glow > 0 && this.glowOf !== eyesKey) {
          takePicture(this.eyesGlow, this.painter.paintEyes(eyes, true));
          this.glowOf = eyesKey;
          this.lightEyes(this.recipe.fantasy.eyes.glow);
        } else if (teethPicture) {
          takePicture(this.teeth[teethPicture], this.painter.paintTeeth(teeth, teethPicture));
          this.paintedTeeth.set(teethPicture, teethPictureKey(teeth, teethPicture));
        } else if (dyeing) {
          const { part, key } = dyeing;
          const { cloth } = this.recipe;
          if (key) {
            await this.painter.prepareCloth(part.item);
            if (this.disposed) return;
            // Taken off while its picture loaded.
            if (this.parts.get(part.item.id) !== part) continue;
            part.dyed.texture ??= paintedTexture(true);
            takePicture(part.dyed.texture, this.painter.paintCloth(part.item, cloth));
          }
          part.material.map = key ? part.dyed.texture : this.textures.get(part.item.material.texture!, true);
          part.dyed.key = key;
        } else if (sewn) {
          const { paint, picture: next, cloth, look: made } = sewn;
          takePicture(paint.textures[next], this.painter.paintTailored(cloth, made, next));
          paint.painted.set(next, tailoredPictureKey(made, next));
        } else if (hair) {
          const ready = await this.painter.prepareHair(hair.part.item);
          if (this.disposed) return;
          // Taken off while its pictures loaded: there is nothing left to paint.
          if (ready && this.parts.get(hair.part.item.id) === hair.part) {
            takeHair(hair.paint, hair.picture, hairColour, this.painter.paintHair(hair.picture, hairColour));
            this.tintHair(this.recipe);
          }
        } else if (tuft) {
          const next = unpainted(tuft.paint, tuft.colour)!;
          takeHair(tuft.paint, next, tuft.colour, this.painter[tuft.kind](next, tuft.colour));
          this.tintHair(this.recipe);
        } else if (picture) {
          await this.painter.prepare(look);
          if (this.disposed) return;
          for (const part of SKIN_PARTS) this.paintSkin(look, part, picture);
          this.painted.set(picture, skinPictureKey(look, picture));
        } else if (this.staleMarks(look).length) {
          await this.painter.prepare(look);
          if (this.disposed) return;
          // All at once, so that what is painted by hand is seen as it will be.
          for (const { part, picture: stale } of this.staleMarks(look)) this.paintMarks(look, part, stale);
        } else break;
        this.changed();
        await nextFrame();
      }
    } finally {
      this.painting = false;
    }
  }

  /** What the skin is painted from now. */
  private look(recipe: CharacterRecipe): SkinLook {
    const look = skinLook(this.kit, recipe, this.shaper.positions);
    if (this.sketch) look.marks = this.sketch;
    return look;
  }

  private paintSkin(look: SkinLook, part: SkinPart, picture: SkinPicture): void {
    takePicture(this.skins[part].pictures[picture], this.painter.paint(look, part, picture, { fine: this.fine }));
    this.marked.set(`${part} ${picture}`, layersIn(this.kit, look.marks, part, picture));
    this.patched.delete(`${part} ${picture}`);
  }

  /** The skin's pictures that show other marks than they should, or are not yet as large as marks need. */
  private staleMarks(look: SkinLook): { part: SkinPart; picture: SkinPicture }[] {
    return SKIN_PARTS.flatMap((part) => SKIN_PICTURES.flatMap((picture) => {
      const shown = this.marked.get(`${part} ${picture}`);
      const small = this.fine && (this.skins[part].pictures[picture].image as ImageBitmap).width < skinPictureSize(part, picture, true);
      return small || !shown || !sameLayers(shown, layersIn(this.kit, look.marks, part, picture)) ? [{ part, picture }] : [];
    }));
  }

  /** Paints the places where one of the skin's pictures shows other marks than before, or all of it. */
  private paintMarks(look: SkinLook, part: SkinPart, picture: SkinPicture): void {
    const name = `${part} ${picture}`;
    const texture = this.skins[part].pictures[picture];
    const layers = layersIn(this.kit, look.marks, part, picture);
    const { width } = texture.image as ImageBitmap;
    const fine = width === skinPictureSize(part, picture, true);
    const areas = this.patcher && fine ? changedAreas(reachOf(this.kit), this.marked.get(name) ?? [], layers, part, width) : null;
    const done = areas?.every((area) => {
      const piece = this.painter.paint(look, part, picture, { fine: true, area }).transferToImageBitmap();
      const taken = this.patcher!(texture, piece, area.x, area.y);
      piece.close();
      return taken;
    });
    if (!done) {
      this.paintSkin(look, part, picture);
      return;
    }
    if (areas!.length) this.patched.add(name);
    this.marked.set(name, layers);
  }

  /** What writes over part of a picture on the graphics card, given by the view the character is on; null when that goes. */
  setPatcher(patcher: Patcher | null): void {
    this.patcher = patcher;
    // A new view makes its pictures from those kept here, which lack what was only written on the card.
    if (!patcher || !this.patched.size) return;
    for (const name of this.patched) this.marked.delete(name);
    this.patched.clear();
    this.attempt(this.paint());
  }

  /** Shows marks being made in place of the recipe's, or with null the recipe's again. */
  sketchMarks(marks: readonly MarkLayer[] | null): void {
    if (marks === this.sketch) return;
    this.sketch = marks;
    this.attempt(this.paint());
  }

  /** Makes the skin ready to be marked by hand. */
  setFine(fine: boolean): void {
    if (fine === this.fine) return;
    this.fine = fine;
    this.attempt(this.paint());
  }

  /** A picture of the hair worn that is yet to be painted, or was in another colour. */
  private hairToPaint(colour: HairPainted): { part: FigurePart; paint: HairPaint; picture: HairPicture } | null {
    for (const part of this.parts.values()) {
      const paint = part.hair;
      const picture = paint && unpainted(paint, colour);
      if (paint && picture) return { part, paint, picture };
    }
    return null;
  }

  /** Something worn whose colours are not the recipe's yet. */
  private clothToDye({ cloth }: CharacterRecipe): { part: FigurePart; key: string } | null {
    for (const part of this.parts.values()) {
      if (part.item.kind !== 'clothes' || !part.item.material.texture) continue;
      const key = clothKey(part.item.id, cloth);
      if ((part.dyed.key ?? '') !== key) return { part, key };
    }
    return null;
  }

  /** A picture of clothes made to measure that is not in the recipe's colours yet. */
  private tailoredToPaint({ clothes }: CharacterRecipe): { paint: TailoredPaint; picture: SkinPicture; cloth: TailoredCloth; look: TailoredLook } | null {
    for (const { item: { id, tailored } } of this.parts.values()) {
      const [piece, paint] = [tailored && clothes[tailored.slot], this.tailored.get(id)];
      // Until what it is to wear instead is made, what it has on stays as it is.
      if (!tailored || !paint || piece?.garment !== tailored.garment) continue;
      const { look } = piece;
      const picture = SKIN_PICTURES.find((candidate) => paint.painted.get(candidate) !== tailoredPictureKey(look, candidate));
      if (picture) return { paint, picture, cloth: tailored.cloth, look };
    }
    return null;
  }

  /** Grows the locks of a hair style just put on, or of the same one at another length: at once, where its pictures have been read before. */
  private async growLocks(part: FigurePart): Promise<void> {
    const { item } = part;
    const asGrown = item.laidFrom ?? item;
    let locks = this.grown.get(asGrown);
    if (!locks) {
      let field = this.fields.get(item.id);
      if (!field) {
        field = await readStrandField(item, this.urlOf);
        this.fields.set(item.id, field);
        if (this.disposed || this.parts.get(item.id) !== part || part.item !== item) return;
      }
      locks = growHairLocks(asGrown, fitItem(asGrown, this.kit.basePositions), field);
      this.grown.set(asGrown, locks);
    }
    part.grown = locks;
    const held = lockSkinWeights(locks, item.surface, part.held.bones, part.held.weights);
    part.locks = new LocksMesh(`${item.label} locks`, locks, held, this.tufts, roughnessOf(item), 3.5 + item.depth / 1000, this.bones);
    placeLocks(part);
    part.mesh.add(part.locks.mesh);
    part.tinted = '';
    if (this.recipe) this.paintMaterials(this.recipe);
  }

  /** The shaped body with its face moved. */
  private withFace(face: FaceMix): Float32Array {
    const moves = Object.entries(face).filter(([, amount]) => amount);
    if (!moves.length || !this.recipe) return this.shaper.positions;
    const out = new Float32Array(this.shaper.positions);
    for (const [id, amount] of moves) addExpression(this.kit, this.recipe.macros, this.shaper.positions, id, amount, out);
    return out;
  }

  /** Has the irises shine of themselves, once there is a picture of what shines. */
  private lightEyes(glow: number): void {
    const map = glow > 0 && this.glowOf !== null ? this.eyesGlow : null;
    for (const { item, material } of this.parts.values()) {
      if (item.kind !== 'eyes') continue;
      material.emissive.setScalar(map ? 1 : 0);
      material.emissiveIntensity = glow * EYES_BRIGHTEST;
      if (material.emissiveMap === map) continue;
      material.emissiveMap = map;
      material.needsUpdate = true;
    }
  }

  private surfaceOf(item: KitItem): SurfaceGeometry {
    const { strands, coils, fur } = item.material;
    return new SurfaceGeometry(item.surface, item.vertexCount, { tangents: Boolean(strands), eyes: item.kind === 'eyes', light: mouthLight(this.kit, item), hair: Boolean(strands ?? coils ?? fur), grown: item.grown });
  }

  private makePart(item: KitItem): FigurePart {
    const { material: look } = item;
    const light = mouthLight(this.kit, item);
    const surface = this.surfaceOf(item);
    const base = { metalness: 0, roughness: roughnessOf(item) };
    const hair = look.strands ? newHairPaint() : null;
    const material = hair || look.coils || look.fur
      ? hairMaterial(look.coils ? coilsRoughness(look.coils) : roughnessOf(item), hair ?? (look.fur ? this.fur : this.coils))
      : item.kind === 'eyes'
        ? new THREE.MeshPhysicalMaterial({ ...base, map: this.eyes, clearcoat: EYES.coat, clearcoatRoughness: EYES.coatRoughness })
        : light || item.kind === 'jewellery' || item.kind === 'gear' || item.kind === 'lenses' || item.kind === 'part'
          ? new THREE.MeshPhysicalMaterial({ ...base, specularIntensity: MOUTH_SPECULAR[item.kind], ...(item.kind === 'teeth' ? { clearcoat: SPIT.coat, clearcoatRoughness: SPIT.coatRoughness } : {}) })
          : new THREE.MeshStandardMaterial(base);
    if (look.strands && material instanceof THREE.MeshPhysicalMaterial) {
      material.anisotropyMap = this.textures.get(look.strands, false);
      material.color.setScalar(HAIR_UNDER_SHADE);
    }
    if (look.coils && material instanceof THREE.MeshPhysicalMaterial) {
      // Coils run every way, so light on them is not drawn out in one.
      material.anisotropy = 0;
      material.specularIntensity = look.coils;
      material.normalScale.set(COILS_RELIEF, -COILS_RELIEF);
    }
    if (look.fur && material instanceof THREE.MeshPhysicalMaterial) {
      material.anisotropy = 0;
      material.specularIntensity = FUR_SPECULAR;
    }
    material.vertexColors = Boolean(light) || Boolean(look.strands) || Boolean(look.coils) || Boolean(look.fur);
    material.side = look.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    if (look.texture && !look.strands) material.map = this.textures.get(look.texture, true);
    if (item.kind === 'teeth') {
      material.color.setScalar(TEETH_SHADE);
      material.map = this.teeth.colour;
      material.normalMap = this.teeth.normal;
      material.normalScale.set(1, -1);
      material.roughnessMap = this.teeth.surface;
      material.metalnessMap = this.teeth.surface;
      material.aoMap = this.teeth.surface;
      material.roughness = 1;
      material.metalness = 1;
    }
    const squares = item.kind === 'jewellery' ? this.jewels : item.kind === 'beads' ? this.beads : item.kind === 'gear' || item.kind === 'lenses' || item.kind === 'part' ? this.gearSquares(item) : null;
    if (squares) {
      if (item.kind === 'part') {
        material.normalMap = squares.normal;
        material.normalScale.set(1, -1);
      }
      material.map = squares.colour;
      material.roughnessMap = squares.surface;
      material.metalnessMap = squares.surface;
      material.roughness = 1;
      material.metalness = 1;
    }
    if (item.kind === 'lenses' && material instanceof THREE.MeshPhysicalMaterial) {
      material.transparent = true;
      material.depthWrite = false;
      material.opacity = LENSES.cover;
      material.ior = LENSES.bends;
      material.clearcoat = LENSES.coat;
      material.clearcoatRoughness = LENSES.coatRoughness;
    }
    if (isPolished(item) && material instanceof THREE.MeshPhysicalMaterial) {
      material.clearcoat = JEWELLERY_COAT.coat;
      material.clearcoatRoughness = JEWELLERY_COAT.coatRoughness;
    }
    if (look.alpha && !hair) material.alphaMap = this.textures.get(look.alpha, false);
    if (look.normal) {
      material.normalMap = this.textures.get(look.normal, false);
      // As the model loader does for a mesh with no tangents, whose texture positions run down from the top.
      material.normalScale.set(1, -1);
    }
    const held = heldOf(this.kit, item);
    surface.hang(held);
    const mesh = bentMesh(surface.geometry, material, this.bones);
    mesh.name = item.label;
    mesh.castShadow = item.kind !== 'eyelashes' && item.kind !== 'eyebrows' && item.kind !== 'lenses';
    // Over brows and lashes, and under hair that falls over it.
    if (item.kind === 'lenses') mesh.renderOrder = 2.9;
    // How far teeth are in the shade of the lips is in their own tint: a cast shadow would be a second one.
    mesh.receiveShadow = item.kind !== 'teeth';
    let fringe: THREE.Mesh | null = null;
    if (look.mode === 'blend') {
      material.transparent = true;
      material.depthWrite = false;
      mesh.renderOrder = 2 + item.depth / 1000;
    } else if (look.mode === 'mask') {
      fringe = softEdge(mesh, material, 3 + item.depth / 1000, this.bones);
    }
    this.lifted.add(mesh);
    const part: FigurePart = { item, surface, ...roomFor(item), onFace: isOnFace(this.kit, item), material, mesh, fringe, hair, held, laid: null, locks: null, grown: null, tinted: '', dyed: { texture: null, key: null } };
    if (item.tailored) this.dressPart(part);
    if (hair) this.attempt(this.growLocks(part));
    return part;
  }

  /** Has the glow over an add-on made anew when it next glows. */
  private dropGlow(part: FigurePart): void {
    const glow = this.glows.get(part.item.id);
    if (!glow) return;
    part.mesh.remove(glow.mesh);
    glow.dispose();
    this.glows.delete(part.item.id);
  }

  /** Gives an add-on another surface, still made of the same. */
  private remakePart(part: FigurePart, item: KitItem): void {
    this.dropGlow(part);
    part.surface.dispose();
    part.item = item;
    part.surface = this.surfaceOf(item);
    Object.assign(part, roomFor(item));
    part.onFace = isOnFace(this.kit, item);
    part.held = heldOf(this.kit, item);
    part.surface.hang(part.held);
    part.laid = null;
    part.mesh.geometry = part.surface.geometry;
    if (part.fringe) part.fringe.geometry = part.surface.geometry;
    part.tinted = '';
    if (!part.hair) return;
    // Its locks hold on to the surface it had.
    if (part.locks) {
      part.mesh.remove(part.locks.mesh);
      part.locks.dispose();
    }
    part.locks = null;
    part.grown = null;
    this.attempt(this.growLocks(part));
  }

  private gearSquares({ id, kind }: Pick<KitItem, 'id' | 'kind'>): Squares {
    let squares = this.gear.get(id);
    if (!squares) {
      squares = newSquares(kind === 'part');
      this.gear.set(id, squares);
    }
    return squares;
  }

  /** Has what jewellery, beads and gear are made of in the colours a recipe asks for. */
  private colourJewels(recipe: CharacterRecipe, worn: readonly KitItem[]): void {
    const { piercings, hairBeads } = recipe;
    for (const { id, kind } of worn) {
      const pictures = () => gearPictures(id, recipe)!;
      if (kind === 'gear' || kind === 'lenses' || kind === 'part') takeSquares(this.gearSquares({ id, kind }), gearPictureKey(id, recipe), pictures);
    }
    takeSquares(this.jewels, jewelleryPictureKey(piercings), () => jewelleryPictures(piercings));
    takeSquares(this.beads, beadPictureKey(hairBeads), () => beadPictures(hairBeads));
  }

  /** The topmost of some marks that is a design and has a place on it, by number, or null. */
  designAt(marks: readonly MarkLayer[], place: Vector): number | null {
    return designUnder(this.kit, marks, place);
  }

  /** The place on the unshaped body's skin nearest to another, and which way is to the right and up along it there. */
  spotNear(place: Vector): { at: Vector; right: Vector; up: Vector } {
    return reachOf(this.kit).spot(place);
  }

  /** Puts hair and hats, or clothes, aside or back without the character's recipe changing. */
  setAside(aside: Aside): void {
    if (aside.hair === this.aside.hair && aside.clothes === this.aside.clothes) return;
    this.aside = aside;
    if (this.recipe) this.coverBody(this.recipe);
    this.revision += 1;
    this.changed();
    this.attempt(this.paint());
  }

  private isAside({ kind, slot }: KitItem): boolean {
    return (this.aside.hair && (kind === 'hair' || kind === 'beads' || slot === 'hat')) || (this.aside.clothes && slot !== 'hat' && (kind === 'clothes' || kind === 'gear' || kind === 'lenses'));
  }

  /** Leaves out the body under clothes, and what a stretched lobe is open to. */
  private coverBody(recipe: CharacterRecipe): void {
    const covering = [...this.parts.values()].map(({ item }) => item).filter((item) => item.hiddenRuns && !this.isAside(item));
    const stretched = stretchKey(recipe.piercings);
    if (this.hidden && stretched === this.stretched && covering.length === this.covering.length && covering.every((item, at) => item === this.covering[at])) return;
    this.stretched = stretched;
    const hidden = coveredBodyVertices(this.kit, covering);
    markOpened(this.kit, recipe.piercings, hidden);
    this.hidden = hidden;
    this.covering = covering;
    const outfit = covering.find(({ slot }) => slot === 'outfit');
    for (const { item, surface } of this.parts.values()) if (item.slot === 'shoes') surface.hide(outfit ? insideLegs(this.kit, item, outfit) : null);
    this.body.hide(hidden);
    this.showBody(true);
  }

  /** The skin as a camera sees it on a picture of a size, under whatever is worn over it; `through` finds it under clothes too. */
  skinUnder(camera: THREE.Camera, width: number, height: number, through = false): SkinUnder {
    this.lifted.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.lifted.matrixWorld);
    const over = [...this.parts.values()].filter(({ item, mesh }) => mesh.visible && (item.kind === 'eyes' || (!through && (item.kind === 'clothes' || item.kind === 'jewellery'))));
    return new SkinUnder({
      base: this.kit.basePositions,
      shown: this.shown,
      faces: reachOf(this.kit).faces,
      hidden: through ? null : this.hidden,
      over: over.map((part) => ({ positions: this.seen(part), triangles: Uint32Array.from(part.item.surface.triangles, (corner) => part.item.surface.corners[corner]) })),
      view: view.elements,
      width,
      height,
    });
  }

  /** A design as it lies on the character, in the root's space: its middle, and its edge as lines, each with which way the skin faces there and how far to the right and up on the design it ends. */
  designFrame(placed: Placed): { middle: THREE.Vector3; lines: { from: THREE.Vector3; to: THREE.Vector3; out: THREE.Vector3; on: readonly [number, number] }[] } {
    const { faces } = reachOf(this.kit);
    const { shown } = this;
    const corner = (triangle: number, at: number) => new THREE.Vector3().fromArray(shown, faces[triangle][at] * 3);
    const inRoot = ({ triangle, shares }: EdgePlace) => {
      const place = new THREE.Vector3();
      shares.forEach((share, at) => place.addScaledVector(corner(triangle, at), share));
      return place.multiplyScalar(KIT_METRES).setY(place.y + this.lifted.position.y);
    };
    const edge = designEdge(this.kit, placed, 1.04);
    const lines = Array.from({ length: edge.length / 2 }, (_, at) => {
      const [from, to] = [edge[at * 2], edge[at * 2 + 1]];
      const [a, b, c] = [0, 1, 2].map((one) => corner(from.triangle, one));
      return { from: inRoot(from), to: inRoot(to), out: b.sub(a).cross(c.sub(a)), on: to.on };
    });
    return { middle: this.whereShown(placed.at as Vector), lines };
  }

  /** What to look at, from which way and how much of it to see, for a place on the skin, in the root's space. */
  placeFrame(place: Vector, span: number): { middle: THREE.Vector3; way: THREE.Vector3; span: number } {
    const { middle, right, up } = this.skinFrame(place);
    const way = right.cross(up).normalize();
    // From straight above or below there is no telling which way is up.
    way.y = Math.max(-0.6, Math.min(0.6, way.y));
    return { middle, way: way.normalize(), span };
  }

  /** Round a place on the skin, in the root's space: that place, and from there a decimetre to the right and up along the skin. */
  skinFrame(place: Vector): { middle: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 } {
    const { right, up } = reachOf(this.kit).spot(place);
    const middle = this.whereShown(place);
    const way = (toward: Vector) => this.whereShown(plus(place, toward, 0.06)).sub(this.whereShown(plus(place, toward, -0.06))).divideScalar(0.12);
    return { middle, right: way(right), up: way(up) };
  }

  /** Where a place on the unshaped body's skin is on the character as it stands, in the root's space. */
  whereShown(place: Vector): THREE.Vector3 {
    const reach = reachOf(this.kit);
    const { triangle, at } = reach.nearest(place);
    const [a, b, c] = reach.faces[triangle].map((vertex) => new THREE.Vector3().fromArray(this.kit.basePositions, vertex * 3));
    const shares = THREE.Triangle.getBarycoord(new THREE.Vector3(...at), a, b, c, new THREE.Vector3()) ?? new THREE.Vector3(1, 0, 0);
    const out = new THREE.Vector3();
    reach.faces[triangle].forEach((vertex, corner) => out.addScaledVector(new THREE.Vector3().fromArray(this.shown, vertex * 3), shares.getComponent(corner)));
    out.multiplyScalar(KIT_METRES);
    out.y += this.lifted.position.y;
    return out;
  }

  /** Every place that can be pierced as the character stands, but for those under clothes: where it is and which way the skin faces, in the root's space. */
  piercingPlaces(): { spot: PiercingSpot; at: THREE.Vector3; out: THREE.Vector3 }[] {
    const tongue = [...this.parts.values()].find((part) => part.item.kind === 'tongue');
    return PIERCING_SPOTS.flatMap((spot) => {
      if (!this.recipe || clothesOver(this.kit, this.recipe, spot.id)) return [];
      const end = spotOnBody(this.kit, spot, this.shown) ?? (tongue ? { at: topOfTongue(this.seen(tongue)), out: [0, 1, 0] as const } : null);
      if (!end) return [];
      const at = new THREE.Vector3(...end.at).multiplyScalar(KIT_METRES);
      at.y += this.lifted.position.y;
      return [{ spot, at, out: new THREE.Vector3(...end.out) }];
    });
  }

  /** What to look at, from where and how much of it to see to work on a place that can be pierced: all of the ear it is on, the face, or the skin about it. */
  piercingFrame(id: PiercingId): { middle: THREE.Vector3; way: THREE.Vector3; span: number } {
    const { site: { region }, side } = spotOf(id)!;
    const about = {
      ear: { by: ['lobe', 'lobe3', 'helix2', 'helix3', 'forward', 'tragus'].map((name) => `${name}-${side > 0 ? 'l' : 'r'}`), turn: side * 74, up: 2, span: 0.088 },
      face: { by: ['nostril-l', 'nostril-r', 'bridge', 'labret'], turn: 12, up: 2, span: 0.165 },
      tongue: { by: ['tongue', 'labret'], turn: 0, up: 14, span: 0.09 },
      collar: { by: ['collar-l', 'collar-r'], turn: 8, up: 6, span: 0.36 },
      navel: { by: ['navel'], turn: 10, up: 4, span: 0.2 },
    }[region === 'nose' || region === 'brow' || region === 'mouth' ? 'face' : region];
    const middle = new THREE.Vector3();
    for (const name of about.by) {
      const spot = spotOf(name)!;
      const end = spotOnBody(this.kit, spot, this.shown);
      const tongue = end ? null : [...this.parts.values()].find((part) => part.item.kind === 'tongue');
      middle.add(new THREE.Vector3(...(end?.at ?? (tongue ? topOfTongue(this.seen(tongue)) : [0, 0, 0]))));
    }
    middle.multiplyScalar(KIT_METRES / about.by.length);
    middle.y += this.lifted.position.y;
    const way = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(THREE.MathUtils.degToRad(-about.up), THREE.MathUtils.degToRad(about.turn), 0, 'YXZ'));
    if (areaOf(region) !== 'body') way.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.headFacing()));
    return { middle, way, span: about.span };
  }

  /** What a ray lands on among the body and what is worn: how far off it is, and the piercing there if it is one's jewellery. */
  jewelAt(ray: THREE.Raycaster): { distance: number; piercing: PiercingId | null } | null {
    if (!this.lifted.visible) return null;
    const jewellery = [...this.parts.values()].find((part) => part.item.kind === 'jewellery');
    const solid = [...this.parts.values()].filter(({ item, mesh }) => mesh.visible && (item.kind === 'clothes' || item.kind === 'jewellery'));
    const [hit] = ray.intersectObjects([this.solidBody(), ...solid.map((part) => this.solidOf(part))], false);
    if (!hit) return null;
    const vertex = jewellery?.mesh.visible && hit.object === this.solidOf(jewellery) && hit.face ? jewellery.item.surface.corners[hit.face.a] : null;
    return { distance: hit.distance, piercing: vertex === null ? null : pieceAt(jewellery!.item, vertex) };
  }

  /** The horns, claws, tail or other thing no person has that a ray lands on, or null where there is none or anything else is before it. */
  grownAt(ray: THREE.Raycaster): GrownSetting | null {
    const shown = [...this.parts.values()].filter(({ mesh }) => mesh.visible);
    const grown = shown.filter(({ item }) => item.kind === 'part' || item.kind === 'fur');
    if (!grown.length || !this.lifted.visible) return null;
    const solids = grown.map((part) => this.solidOf(part));
    const [hit] = ray.intersectObjects([this.solidBody(), ...shown.filter(({ item }) => item.kind === 'clothes').map((part) => this.solidOf(part)), ...solids], false);
    const part = hit && grown[solids.indexOf(hit.object as THREE.Mesh)];
    return part ? grownSettingOf(part.item.id) : null;
  }

  /** The tooth a ray lands on, or null where the lips or anything else is before it. */
  toothAt(ray: THREE.Raycaster): ToothId | null {
    const teeth = [...this.parts.values()].find((part) => part.item.kind === 'teeth');
    if (!teeth || !this.recipe || !this.lifted.visible) return null;
    const solid = this.solidOf(teeth);
    const [hit] = ray.intersectObjects([this.solidBody(), solid], false);
    if (!hit?.face || hit.object !== solid) return null;
    const tooth = dentureOf(this.kit, this.recipe.teeth).toothOf[teeth.item.surface.corners[hit.face.a]];
    return tooth < 0 ? null : TEETH[tooth].id;
  }

  /** Lights up one tooth, or none. */
  glowTooth(id: ToothId | null): void {
    const teeth = [...this.parts.values()].find((part) => part.item.kind === 'teeth');
    if (!teeth || !this.recipe) return;
    let glow = this.glows.get(teeth.item.id);
    if (!id) {
      if (glow) glow.mesh.visible = false;
    } else {
      if (!glow) {
        glow = new SurfaceGlow(teeth.mesh.geometry, this.glowMaterial, this.bones);
        this.glows.set(teeth.item.id, glow);
        teeth.mesh.add(glow.mesh);
      }
      const { toothOf } = dentureOf(this.kit, this.recipe.teeth);
      const wanted = TEETH.findIndex((tooth) => tooth.id === id);
      glow.light((corner) => (toothOf[teeth.item.surface.corners[corner]] === wanted ? GLOW_STRENGTH : 0));
      glow.mesh.visible = true;
    }
    this.onChange();
  }

  /**
   * Gives every strand of hair its own colour. What its pictures were painted in counts, not what they are to be: so a new
   * colour is there at once, and does not change as they are painted again.
   */
  private tintHair(recipe: CharacterRecipe): void {
    const paintedIn = (paint: HairPaint, look: HairLook): HairPainted => paint.colour ?? paintedFor(look);
    const keyOf = (painted: HairPainted, look: HairLook): string => paintedKey(painted) + (isDyed(look) ? JSON.stringify(look) : look.colour);
    for (const part of this.parts.values()) {
      const { item, hair, locks, grown } = part;
      const { coils, fur } = item.material;
      if (!hair && !coils && !fur) continue;
      const look = fur ? furLook(recipe, item.id) : hairLook(recipe);
      const [painted, tufts] = [paintedIn(hair ?? (fur ? this.fur : this.coils), look), paintedIn(this.tufts, look)];
      const key = `${keyOf(painted, look)} ${locks ? keyOf(tufts, look) : ''}`;
      if (key === part.tinted) continue;
      part.tinted = key;
      part.surface.tint(dyedTints(item.grown?.strands ?? sheetStrands(item, () => fitItem(item, this.kit.basePositions)), item.grown?.tints ?? null, look, painted));
      if (locks && grown) locks.tint(dyedTints(grown.strands, grown.tints, look, tufts));
    }
    if (!this.beard) return;
    const beard = beardLook(recipe);
    const { grown, paint, locks } = this.beard;
    const key = keyOf(paintedIn(paint, beard), beard);
    if (key === this.beard.tinted) return;
    this.beard.tinted = key;
    locks.tint(dyedTints(grown.strands, grown.tints, beard, paintedIn(paint, beard)));
  }

  private paintMaterials(recipe: CharacterRecipe): void {
    this.tintHair(recipe);
    this.lightEyes(recipe.fantasy.eyes.glow);
    for (const part of this.parts.values()) {
      const { kind } = part.item;
      const materials = [part.material, ...(part.fringe ? [part.fringe.material as THREE.MeshStandardMaterial] : []), ...(part.locks?.materials ?? [])];
      if (kind === 'hair') tintHighlight(materials, recipe.hairColour);
      else if (kind === 'fur') tintHighlight(materials, furLook(recipe, part.item.id).colour);
      else if (kind === 'eyebrows' || kind === 'eyelashes') {
        for (const material of materials) material.color.copy(linearColour(recipe.browColour ?? naturalHair(recipe)));
      }
    }
    if (this.beard) tintHighlight(this.beard.locks.materials, beardLook(recipe).colour);
    this.changed();
    this.attempt(this.paint());
  }

  /** Tells of work that could not be done, once, rather than leaving the stage waiting for it. */
  private attempt(work: Promise<void>): void {
    work.catch((error: unknown) => {
      if (this.disposed || this.problem) return;
      this.problem = error instanceof Error ? error.message : String(error);
      this.onProblem(this.problem);
    });
  }

  /** The middle between the front teeth of both rows, how wide the front of a row is, and the way the face looks, in the root's space, for framing the camera. */
  mouthFrame(): { middle: THREE.Vector3; width: number; facing: THREE.Vector3 } | null {
    const teeth = [...this.parts.values()].find((part) => part.item.kind === 'teeth');
    if (!teeth || !this.recipe) return null;
    // By the gums, which are there whatever teeth are gone: the front of each jaw's.
    const { toothOf } = dentureOf(this.kit, this.recipe.teeth);
    const jaws: THREE.Vector3[][] = [[], []];
    const placed = this.seen(teeth);
    toothOf.forEach((tooth, vertex) => {
      if (tooth < 0) jaws[isUpperJaw(this.kit, teeth.item, vertex) ? 0 : 1].push(new THREE.Vector3().fromArray(placed, vertex * 3));
    });
    if (jaws.some((gum) => !gum.length)) return null;
    const [box, lower] = jaws.map((gum) => {
      const front = Math.max(...gum.map(({ z }) => z));
      return new THREE.Box3().setFromPoints(gum.filter(({ z }) => z > front - GUM_FRONT));
    });
    const middle = box.getCenter(new THREE.Vector3()).lerp(lower.getCenter(new THREE.Vector3()), 0.5).multiplyScalar(KIT_METRES);
    middle.y += this.lifted.position.y;
    const facing = new THREE.Vector3(0, 0, 1);
    if (this.bent) facing.applyQuaternion(this.bent.turns[this.bent.boneNamed('Head')]);
    return { middle, width: Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) * KIT_METRES, facing };
  }

  /** Where the head faces, in the root's space. */
  headFacing(): THREE.Vector3 {
    const facing = new THREE.Vector3(0, 0, 1);
    return this.bent ? facing.applyQuaternion(this.bent.turns[this.bent.boneNamed('Head')]) : facing;
  }

  /** The middle of the head and the body's bounds, in the root's space, for framing the camera. */
  frame(): { head: THREE.Vector3; headSize: number; box: THREE.Box3 } {
    const { positions, lift } = this.still();
    const head = this.kit.bones.find((bone) => bone.name === 'Head');
    const centre = new THREE.Vector3();
    const top = new THREE.Vector3();
    if (head) {
      for (const vertex of head.head) centre.add(new THREE.Vector3().fromArray(positions, vertex * 3));
      centre.divideScalar(Math.max(1, head.head.length));
      for (const vertex of head.tail) top.add(new THREE.Vector3().fromArray(positions, vertex * 3));
      top.divideScalar(Math.max(1, head.tail.length));
    }
    const middle = centre.clone().lerp(top, 0.45).multiplyScalar(KIT_METRES);
    middle.y += lift;
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let vertex = 0; vertex < this.kit.bodyVertexCount; vertex += 1) {
      box.expandByPoint(point.fromArray(positions, vertex * 3).multiplyScalar(KIT_METRES).setY(positions[vertex * 3 + 1] * KIT_METRES + lift));
    }
    return { head: middle, headSize: centre.distanceTo(top) * KIT_METRES, box };
  }

  /** How far horns and an animal's ears stand over the top of its head, in metres. */
  grownOver(): number {
    let [head, over] = [-Infinity, -Infinity];
    for (let vertex = 0; vertex < this.kit.bodyVertexCount; vertex += 1) head = Math.max(head, this.standing[vertex * 3 + 1]);
    for (const { item, standing } of this.parts.values()) {
      if (item.kind === 'part') for (let at = 1; at < standing.length; at += 3) over = Math.max(over, standing[at]);
    }
    return Math.max(0, over - head) * KIT_METRES;
  }

  /** The body's height from its lowest point to the top of its head, in metres. */
  height(): number {
    let low = Infinity;
    let high = -Infinity;
    for (let vertex = 0; vertex < this.kit.bodyVertexCount; vertex += 1) {
      const y = this.shaper.positions[vertex * 3 + 1];
      if (y < low) low = y;
      if (y > high) high = y;
    }
    return (high - low) * KIT_METRES;
  }

  dispose(): void {
    this.disposed = true;
    for (const part of this.parts.values()) disposePart(part);
    this.parts.clear();
    for (const glow of this.glows.values()) glow.dispose();
    this.glowMaterial.dispose();
    this.body.dispose();
    for (const part of SKIN_PARTS) this.skins[part].dispose();
    disposeHairPaint(this.tufts);
    disposeHairPaint(this.coils);
    disposeHairPaint(this.fur);
    if (this.beard) {
      this.beard.locks.dispose();
      disposeHairPaint(this.beard.paint);
    }
    for (const { colour, surface, normal } of [this.jewels, this.beads, ...this.gear.values()]) {
      colour.dispose();
      surface.dispose();
      normal.dispose();
    }
    for (const texture of [this.eyes, this.eyesGlow, ...Object.values(this.teeth)]) {
      texture.dispose();
      (texture.image as ImageBitmap | null)?.close();
    }
    for (const paint of this.tailored.values()) disposeTailoredPaint(paint);
    this.tailored.clear();
    this.textures.dispose();
    this.painter.dispose();
  }
}

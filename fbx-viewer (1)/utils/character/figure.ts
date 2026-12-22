import * as THREE from 'three';
import { setShadingModel } from '../../runtime/materials/shadingModel';
import { BodyShaper, addExpression } from './body';
import { coveredBodyVertices, fitItem } from './fit';
import type { CharacterKit, KitItem, KitSurface } from './kit';
import { wornItemIds, type CharacterRecipe } from './recipe';
import { KIT_METRES } from './skeleton';
import { EYES, HAIR_DRAWN_OUT, HAIR_SPECULAR, TEETH_SHADE, hairHighlight, roughnessOf } from './looks';
import { eyeLook, skinLook } from './skin';
import { HAIR_PICTURES, SKIN_PARTS, SKIN_PICTURES, SKIN_WINDOWS, SkinPainter, isFaceTriangle, skinPictureKey, type HairPicture, type SkinPart, type SkinPicture } from './skinPainter';
import { cornerTangents, domeEyeNormals, vertexNormals } from './surface';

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
  /** Draws its triangles in this many groups, each with a material of its own; the group a triangle's corners are in. */
  groups?: { count: number; of: (a: number, b: number, c: number) => number };
}

/**
 * A kit surface as a three.js geometry. Corners on the same vertex share its place and normal, so
 * the seams between texture islands never show as creases.
 */
class SurfaceGeometry {
  readonly geometry = new THREE.BufferGeometry();
  private readonly surface: KitSurface;
  private readonly vertexCount: number;
  private readonly normals: Float32Array;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly index: THREE.BufferAttribute;
  private readonly tangent: THREE.BufferAttribute | null = null;
  private readonly eyes: boolean;
  /** The group each triangle is drawn in, where there are several. */
  private readonly groupOf: Uint8Array | null = null;
  private readonly groupCount: number;

  constructor(surface: KitSurface, vertexCount: number, { tangents = false, eyes = false, groups }: SurfaceOptions = {}) {
    this.surface = surface;
    this.vertexCount = vertexCount;
    this.eyes = eyes;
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

  /** Places the corners from `positions`, three numbers per vertex of the surface. */
  update(positions: Float32Array): void {
    vertexNormals(this.surface, positions, this.vertexCount, this.normals);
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
    this.geometry.computeBoundingSphere();
    this.geometry.computeBoundingBox();
  }

  /** Draws only the triangles none of whose vertices `hidden` marks (all of them without it). */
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
        if (hidden && (hidden[corners[a]] || hidden[corners[b]] || hidden[corners[c]])) continue;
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

/** Puts what the painter just painted into a texture. */
const takePicture = (texture: THREE.Texture, canvas: OffscreenCanvas): void => {
  const before = texture.image as ImageBitmap | null;
  texture.image = canvas.transferToImageBitmap();
  texture.needsUpdate = true;
  before?.close();
};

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

/** A hair style's painted pictures, and the colour each was last painted in. */
interface HairPaint {
  textures: Readonly<Record<HairPicture, THREE.Texture>>;
  painted: Map<HairPicture, string>;
}

/** An add-on as shown: its surface, the mesh drawing it and, for hair cards, the mesh drawing their soft edge. */
interface FigurePart {
  item: KitItem;
  surface: SurfaceGeometry;
  positions: Float32Array;
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  mesh: THREE.Mesh;
  fringe: THREE.Mesh | null;
  hair: HairPaint | null;
}

const disposePart = (part: FigurePart): void => {
  part.surface.dispose();
  part.material.dispose();
  (part.fringe?.material as THREE.Material | undefined)?.dispose();
  for (const texture of Object.values(part.hair?.textures ?? {})) {
    texture.dispose();
    (texture.image as ImageBitmap | null)?.close();
  }
};

/** A colour from #rrggbb, in the working (linear) space. */
const linearColour = (hex: string): THREE.Color => new THREE.Color(hex);

export class CharacterFigure {
  /** Holds everything, in metres, standing on y = 0. */
  readonly root = new THREE.Group();
  /** Called when a picture finishes loading, for a renderer that draws on demand. */
  onChange: () => void = () => undefined;
  /** Counts the times the character was placed again: a view that follows it checks this. */
  revision = 0;
  private readonly kit: CharacterKit;
  private readonly shaper: BodyShaper;
  private readonly body: SurfaceGeometry;
  private readonly painter: SkinPainter;
  private readonly skins: Readonly<Record<SkinPart, PartSkin>> = { face: new PartSkin('face'), body: new PartSkin('body') };
  private readonly eyes = paintedTexture(true);
  /** What each painted picture was last painted from. */
  private readonly painted = new Map<SkinPicture | 'eyes', string>();
  private painting = false;
  private readonly textures: FigureTextures;
  private readonly parts = new Map<string, FigurePart>();
  private readonly lifted = new THREE.Group();
  /** Kit vertex places as shown: the shaped body, plus any face being tried. */
  private shown: Float32Array;
  private expression: { id: string; amount: number } | null = null;
  private recipe: CharacterRecipe | null = null;
  private hiddenKey = '';
  private disposed = false;

  constructor(kit: CharacterKit, urlOf: (name: string) => string) {
    this.kit = kit;
    this.shaper = new BodyShaper(kit);
    this.shown = this.shaper.positions;
    this.textures = new FigureTextures(urlOf, () => this.changed());
    this.painter = new SkinPainter(kit, urlOf);
    this.body = new SurfaceGeometry(kit.body, kit.bodyVertexCount, {
      groups: { count: SKIN_PARTS.length, of: (a, b, c) => SKIN_PARTS.indexOf(isFaceTriangle(kit.body.uvs, a, b, c) ? 'face' : 'body') },
    });
    const bodyMesh = new THREE.Mesh(this.body.geometry, SKIN_PARTS.map((part) => this.skins[part].material));
    bodyMesh.name = 'Body';
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.lifted.add(bodyMesh);
    this.lifted.scale.setScalar(KIT_METRES);
    this.root.add(this.lifted);
  }

  /** Shows a face movement (by kit expression id) at `amount`, or none. */
  setExpression(id: string | null, amount = 1): void {
    this.expression = id ? { id, amount } : null;
    if (this.recipe) this.place(true);
  }

  /** Shows `recipe`, changing only what it changes. */
  update(recipe: CharacterRecipe): void {
    if (this.disposed) return;
    const previous = this.recipe;
    this.recipe = recipe;
    const reshaped = this.shaper.shape(recipe.macros, recipe.details);

    // Add-ons put on and taken off.
    const worn = wornItemIds(recipe);
    let changed = reshaped || !previous;
    for (const [id, part] of this.parts) {
      if (worn.includes(id)) continue;
      changed = true;
      this.lifted.remove(part.mesh);
      disposePart(part);
      this.parts.delete(id);
    }
    let added = false;
    for (const id of worn) {
      if (this.parts.has(id)) continue;
      const item = this.kit.item(id);
      if (!item) continue;
      this.parts.set(id, this.makePart(item));
      added = true;
    }
    if (changed || added) this.place(reshaped || added || !previous);

    // The body under clothes is not drawn.
    const hiddenKey = worn.join('|');
    if (hiddenKey !== this.hiddenKey) {
      this.hiddenKey = hiddenKey;
      const covering = worn.map((id) => this.kit.item(id)).filter((item): item is KitItem => !!item?.hiddenRuns);
      this.body.hide(covering.length ? coveredBodyVertices(this.kit, covering) : null);
    }
    this.paintMaterials(recipe);
  }

  /** Stands the character on the floor; `refit` first places the body and fits every add-on again. */
  private place(refit: boolean): void {
    if (refit) {
      this.shown = this.expression ? this.withExpression(this.expression.id, this.expression.amount) : this.shaper.positions;
      this.body.update(this.shown);
      for (const part of this.parts.values()) {
        fitItem(part.item, this.shown, part.positions, this.shaper.positions);
        part.surface.update(part.positions);
      }
    }
    // Stand the lowest point of the body or anything worn on the floor.
    let lowest = Infinity;
    for (let vertex = 0; vertex < this.kit.bodyVertexCount; vertex += 1) lowest = Math.min(lowest, this.shown[vertex * 3 + 1]);
    for (const part of this.parts.values()) {
      for (let at = 1; at < part.positions.length; at += 3) lowest = Math.min(lowest, part.positions[at]);
    }
    this.lifted.position.y = -lowest * KIT_METRES;
    this.revision += 1;
    this.changed();
  }

  /** Shows what is ready to be seen, then tells the view. Each add-on appears once its pictures have arrived, so none is ever seen blank. */
  private changed(): void {
    // Until its skin and eyes are painted the character is not shown at all, rather than shown black.
    this.lifted.visible = this.painted.size === SKIN_PICTURES.length + 1;
    for (const part of this.parts.values()) {
      part.mesh.visible = partPictures(part.item).every((name) => this.textures.settled(name)) && (!part.hair || part.hair.painted.size === HAIR_PICTURES.length);
    }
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
        const look = skinLook(this.kit, this.recipe);
        const { hairColour } = this.recipe;
        const hair = this.hairToPaint(hairColour);
        const picture = SKIN_PICTURES.find((candidate) => this.painted.get(candidate) !== skinPictureKey(look, candidate));
        if (this.painted.get('eyes') !== eyesKey) {
          takePicture(this.eyes, this.painter.paintEyes(eyes));
          this.painted.set('eyes', eyesKey);
        } else if (hair) {
          const ready = await this.painter.prepareHair(hair.part.item);
          if (this.disposed) return;
          // Taken off while its pictures loaded: there is nothing left to paint.
          if (ready && this.parts.get(hair.part.item.id) === hair.part) {
            takePicture(hair.paint.textures[hair.picture], this.painter.paintHair(hair.picture, hairColour));
            hair.paint.painted.set(hair.picture, hairColour);
          }
        } else if (picture) {
          await this.painter.prepare(look);
          if (this.disposed) return;
          for (const part of SKIN_PARTS) takePicture(this.skins[part].pictures[picture], this.painter.paint(look, part, picture));
          this.painted.set(picture, skinPictureKey(look, picture));
        } else break;
        this.changed();
        await new Promise((resolve) => { requestAnimationFrame(resolve); });
      }
    } finally {
      this.painting = false;
    }
  }

  /** A picture of the hair worn that is yet to be painted, or was in another colour. */
  private hairToPaint(colour: string): { part: FigurePart; paint: HairPaint; picture: HairPicture } | null {
    for (const part of this.parts.values()) {
      const paint = part.hair;
      const picture = paint && HAIR_PICTURES.find((candidate) => (candidate === 'colour' ? paint.painted.get(candidate) !== colour : !paint.painted.has(candidate)));
      if (paint && picture) return { part, paint, picture };
    }
    return null;
  }

  /** The shaped body with a face movement added. */
  private withExpression(id: string, amount: number): Float32Array {
    const out = new Float32Array(this.shaper.positions);
    if (this.recipe) addExpression(this.kit, this.recipe.macros, this.shaper.positions, id, amount, out);
    return out;
  }

  private makePart(item: KitItem): FigurePart {
    const { material: look } = item;
    const surface = new SurfaceGeometry(item.surface, item.vertexCount, { tangents: Boolean(look.strands), eyes: item.kind === 'eyes' });
    const base = { metalness: 0, roughness: roughnessOf(item) };
    const material = item.kind === 'eyes'
      ? new THREE.MeshPhysicalMaterial({ ...base, map: this.eyes, clearcoat: EYES.coat, clearcoatRoughness: EYES.coatRoughness })
      : look.strands
        ? new THREE.MeshPhysicalMaterial({ ...base, anisotropy: HAIR_DRAWN_OUT, anisotropyMap: this.textures.get(look.strands, false), specularIntensity: HAIR_SPECULAR })
        : new THREE.MeshStandardMaterial(base);
    if (item.kind === 'hair') setShadingModel(material, 'hair');
    material.side = look.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    if (look.texture && !look.strands) material.map = this.textures.get(look.texture, true);
    if (item.kind === 'teeth') material.color.setScalar(TEETH_SHADE);
    let hair: HairPaint | null = null;
    if (look.strands) {
      hair = { textures: { colour: paintedTexture(true), normal: paintedTexture(false), cover: paintedTexture(false) }, painted: new Map() };
      material.map = hair.textures.colour;
      material.normalMap = hair.textures.normal;
      material.alphaMap = hair.textures.cover;
    } else if (look.alpha) material.alphaMap = this.textures.get(look.alpha, false);
    if (look.normal) {
      material.normalMap = this.textures.get(look.normal, false);
      // As the model loader does for a mesh with no tangents, whose texture positions run down from the top.
      material.normalScale.set(1, -1);
    }
    const mesh = new THREE.Mesh(surface.geometry, material);
    mesh.name = item.label;
    mesh.castShadow = item.kind !== 'eyelashes' && item.kind !== 'eyebrows';
    mesh.receiveShadow = true;
    let fringe: THREE.Mesh | null = null;
    if (look.mode === 'blend') {
      material.transparent = true;
      material.depthWrite = false;
      mesh.renderOrder = 2 + item.depth / 1000;
    } else if (look.mode === 'mask') {
      // A card's solid middle draws as a solid surface; a second pass blends its soft edge over it.
      material.alphaTest = 0.5;
      const edge = material.clone();
      edge.alphaTest = 0;
      edge.transparent = true;
      edge.depthWrite = false;
      edge.forceSinglePass = true;
      fringe = new THREE.Mesh(surface.geometry, edge);
      fringe.renderOrder = 3 + item.depth / 1000;
      fringe.castShadow = false;
      mesh.add(fringe);
    }
    this.lifted.add(mesh);
    return { item, surface, positions: new Float32Array(item.vertexCount * 3), material, mesh, fringe, hair };
  }

  private paintMaterials(recipe: CharacterRecipe): void {
    for (const part of this.parts.values()) {
      const { kind } = part.item;
      const materials = [part.material, ...(part.fringe ? [part.fringe.material as THREE.MeshStandardMaterial] : [])];
      if (kind === 'hair') {
        const colour = linearColour(recipe.hairColour);
        for (const material of materials) {
          if (material instanceof THREE.MeshPhysicalMaterial) material.specularColor.setRGB(...hairHighlight([colour.r, colour.g, colour.b]));
        }
      } else if (kind === 'eyebrows' || kind === 'eyelashes') {
        for (const material of materials) material.color.copy(linearColour(recipe.hairColour));
      }
    }
    this.changed();
    void this.paint();
  }

  /** The middle of the head and the body's bounds, in the root's space, for framing the camera. */
  frame(): { head: THREE.Vector3; headSize: number; box: THREE.Box3 } {
    const head = this.kit.bones.find((bone) => bone.name === 'Head');
    const centre = new THREE.Vector3();
    const top = new THREE.Vector3();
    if (head) {
      for (const vertex of head.head) centre.add(new THREE.Vector3().fromArray(this.shown, vertex * 3));
      centre.divideScalar(Math.max(1, head.head.length));
      for (const vertex of head.tail) top.add(new THREE.Vector3().fromArray(this.shown, vertex * 3));
      top.divideScalar(Math.max(1, head.tail.length));
    }
    const lift = this.lifted.position.y;
    const middle = centre.clone().lerp(top, 0.45).multiplyScalar(KIT_METRES);
    middle.y += lift;
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let vertex = 0; vertex < this.kit.bodyVertexCount; vertex += 1) {
      box.expandByPoint(point.fromArray(this.shown, vertex * 3).multiplyScalar(KIT_METRES).setY(this.shown[vertex * 3 + 1] * KIT_METRES + lift));
    }
    return { head: middle, headSize: centre.distanceTo(top) * KIT_METRES, box };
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
    this.body.dispose();
    for (const part of SKIN_PARTS) this.skins[part].dispose();
    this.eyes.dispose();
    (this.eyes.image as ImageBitmap | null)?.close();
    this.textures.dispose();
    this.painter.dispose();
  }
}

import * as THREE from 'three';
import { BodyShaper, addExpression } from './body';
import { coveredBodyVertices, fitItem } from './fit';
import type { CharacterKit, KitItem, KitSurface } from './kit';
import { wornItemIds, type CharacterRecipe } from './recipe';
import { KIT_METRES } from './skeleton';
import { SkinPicture, skinLayers } from './skin';
import { vertexNormals } from './surface';

/**
 * The character the creator shows: its body and the add-ons it wears as meshes that take each new
 * recipe in place, so sliders move it as they are dragged. Lengths inside are the kit's decimetres;
 * the root scales them to metres and stands the lowest point on the floor.
 */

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

  constructor(surface: KitSurface, vertexCount: number) {
    this.surface = surface;
    this.vertexCount = vertexCount;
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
  }

  /** Places the corners from `positions`, three numbers per vertex of the surface. */
  update(positions: Float32Array): void {
    vertexNormals(this.surface, positions, this.vertexCount, this.normals);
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
    for (let at = 0; at < triangles.length; at += 3) {
      const a = triangles[at];
      const b = triangles[at + 1];
      const c = triangles[at + 2];
      if (hidden && (hidden[corners[a]] || hidden[corners[b]] || hidden[corners[c]])) continue;
      out[count] = a;
      out[count + 1] = b;
      out[count + 2] = c;
      count += 3;
    }
    this.index.needsUpdate = true;
    this.geometry.setDrawRange(0, count);
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

/** How rough each kind of surface is, where the kit does not say. */
const ROUGHNESS = { skin: 0.55, hair: 0.5, eyebrows: 0.8, eyelashes: 0.8, clothes: 0.85 } as const;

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

/** The pictures an add-on always wears (an eye's colour picture comes from the recipe). */
const partPictures = (item: KitItem): string[] => [item.material.texture, item.material.alpha, item.material.normal].filter((name): name is string => Boolean(name));

/** An add-on as shown: its surface, the mesh drawing it and, for hair cards, the mesh drawing their soft edge. */
interface FigurePart {
  item: KitItem;
  surface: SurfaceGeometry;
  positions: Float32Array;
  material: THREE.MeshStandardMaterial;
  mesh: THREE.Mesh;
  fringe: THREE.Mesh | null;
}

/** A colour from #rrggbb, in the working (linear) space, times `scale`. */
const linearColour = (hex: string, scale = 1): THREE.Color => new THREE.Color(hex).multiplyScalar(scale);

export class CharacterFigure {
  /** Holds everything, in metres, standing on y = 0. */
  readonly root = new THREE.Group();
  readonly skin: SkinPicture;
  /** Called when a picture finishes loading, for a renderer that draws on demand. */
  onChange: () => void = () => undefined;
  /** Counts the times the character was placed again: a view that follows it checks this. */
  revision = 0;
  private readonly kit: CharacterKit;
  private readonly shaper: BodyShaper;
  private readonly body: SurfaceGeometry;
  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private readonly skinTexture: THREE.CanvasTexture;
  private readonly textures: FigureTextures;
  private readonly parts = new Map<string, FigurePart>();
  private readonly lifted = new THREE.Group();
  /** Kit vertex places as shown: the shaped body, plus any face being tried. */
  private shown: Float32Array;
  private expression: { id: string; amount: number } | null = null;
  private recipe: CharacterRecipe | null = null;
  private hiddenKey = '';
  private disposed = false;
  /** Whether the skin has been painted: until then the character is not shown at all, rather than shown black. */
  private skinPainted = false;

  constructor(kit: CharacterKit, urlOf: (name: string) => string) {
    this.kit = kit;
    this.shaper = new BodyShaper(kit);
    this.shown = this.shaper.positions;
    this.textures = new FigureTextures(urlOf, () => this.changed());
    this.skin = new SkinPicture(urlOf);
    this.skinTexture = new THREE.CanvasTexture(this.skin.canvas as unknown as HTMLCanvasElement);
    this.skinTexture.flipY = false;
    this.skinTexture.colorSpace = THREE.SRGBColorSpace;
    this.skinTexture.anisotropy = 8;
    this.bodyMaterial = new THREE.MeshStandardMaterial({ map: this.skinTexture, roughness: ROUGHNESS.skin, metalness: 0 });
    this.body = new SurfaceGeometry(kit.body, kit.bodyVertexCount);
    const bodyMesh = new THREE.Mesh(this.body.geometry, this.bodyMaterial);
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
      part.surface.dispose();
      part.material.dispose();
      (part.fringe?.material as THREE.Material | undefined)?.dispose();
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
    this.paintMaterials(recipe, previous);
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
    this.lifted.visible = this.skinPainted;
    for (const part of this.parts.values()) part.mesh.visible = partPictures(part.item).every((name) => this.textures.settled(name));
    const eyes = [...this.parts.values()].find((part) => part.item.kind === 'eyes');
    if (eyes && this.recipe) {
      // A newly chosen eye colour takes over once its picture is here; until then the eyes keep the one before.
      const colour = this.kit.eyeColours.find((entry) => entry.id === this.recipe?.eyeColour) ?? this.kit.eyeColours[0];
      const texture = this.textures.get(colour.texture, true);
      if (this.textures.settled(colour.texture) && eyes.material.map !== texture) {
        eyes.material.map = texture;
        eyes.material.needsUpdate = true;
      }
      eyes.mesh.visible = eyes.material.map !== null;
    }
    this.onChange();
  }

  /** The shaped body with a face movement added. */
  private withExpression(id: string, amount: number): Float32Array {
    const out = new Float32Array(this.shaper.positions);
    if (this.recipe) addExpression(this.kit, this.recipe.macros, this.shaper.positions, id, amount, out);
    return out;
  }

  private makePart(item: KitItem): FigurePart {
    const surface = new SurfaceGeometry(item.surface, item.vertexCount);
    const { material: look } = item;
    const material = new THREE.MeshStandardMaterial({ metalness: 0, roughness: look.roughness ?? ROUGHNESS[item.kind as keyof typeof ROUGHNESS] ?? 0.6 });
    material.side = look.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    if (look.texture) material.map = this.textures.get(look.texture, true);
    if (look.alpha) material.alphaMap = this.textures.get(look.alpha, false);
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
    return { item, surface, positions: new Float32Array(item.vertexCount * 3), material, mesh, fringe };
  }

  private paintMaterials(recipe: CharacterRecipe, previous: CharacterRecipe | null): void {
    // Skin: mixed again only when what it mixes by changes.
    if (!previous || previous.skinTone !== recipe.skinTone || previous.macros.age !== recipe.macros.age || previous.macros.gender !== recipe.macros.gender) {
      void this.skin.paint(skinLayers(this.kit, recipe)).then((painted) => {
        if (!painted || this.disposed) return;
        this.skinPainted = true;
        this.skinTexture.needsUpdate = true;
        this.changed();
      });
    }
    for (const part of this.parts.values()) {
      const { kind } = part.item;
      const materials = [part.material, ...(part.fringe ? [part.fringe.material as THREE.MeshStandardMaterial] : [])];
      if (kind === 'hair') {
        // A hair picture holds only light and shade, averaging hairShadeMean: the colour scales it.
        for (const material of materials) material.color.copy(linearColour(recipe.hairColour, 1 / this.kit.hairShadeMean));
      } else if (kind === 'eyebrows' || kind === 'eyelashes') {
        for (const material of materials) material.color.copy(linearColour(recipe.hairColour));
      }
    }
    this.changed();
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
    for (const part of this.parts.values()) {
      part.surface.dispose();
      part.material.dispose();
      (part.fringe?.material as THREE.Material | undefined)?.dispose();
    }
    this.parts.clear();
    this.body.dispose();
    this.bodyMaterial.dispose();
    this.skinTexture.dispose();
    this.textures.dispose();
    this.skin.dispose();
  }
}

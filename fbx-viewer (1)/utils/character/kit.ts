/**
 * The character creator's body kit, data/character/body.kit (made by scripts/character/buildKit.mjs):
 * the points of one body and its surface, a skeleton placed by those points and how strongly each
 * bone moves each point, the shapes that change the body, and the add-ons (eyes, teeth, brows, hair,
 * clothes) fitted over it. A shape is unpacked the first time it is used. loadKit.ts fetches the kit.
 *
 * Lengths in the kit are decimetres, Y up, with the body facing +Z and its left at +X.
 */

import type { TailoredSlot } from './tailor/garments';
import type { TailoredCloth } from './tailor/tailored';
import { coilyItems } from './coilyHair';
import { withEarsClear, withRoundEars, type FinerKit } from './ears';
import type { StrandPlaces } from './hairStrands';
import type { LooseCloth } from './looseCloth';
import type { SoftPlan } from './rehang';
import type { Vector } from './vectors';

const KIT_MAGIC = 'AVCK';
const KIT_VERSION = 1;

interface Section { at: number; bytes: number }

interface SurfaceManifest {
  corners: Section;
  uvs: Section;
  triangles: Section;
  cornerCount: number;
  triangleCount: number;
  wideIndices: boolean;
}

interface BoneManifest { name: string; parent: number; head: number[]; tail: number[] }
interface ShapeManifest { name: string; at: number; bytes: number; relative?: number }

/** The two ends of a slider, as shapes; a one-way slider has only `more`. */
export interface SliderEnds { less?: number; more?: number }

/** A detail slider: one pair of shapes, or a pair for each side of the body. */
export interface KitSlider extends SliderEnds {
  id: string;
  group: string;
  left?: SliderEnds;
  right?: SliderEnds;
}

/** A movement of the face, as one shape for each of the three ancestries the body blends. */
export interface KitExpression { id: string; african: number; asian: number; caucasian: number }

/** What an add-on is. Jewellery (jewellery.ts), what is worn in hair (beadwork.ts), glasses, their lenses and buckles (gear.ts), and parts no person has with the fur on them (grownParts.ts) are made for each character, not kept in the kit. */
export type KitItemKind = 'eyes' | 'teeth' | 'tongue' | 'eyebrows' | 'eyelashes' | 'hair' | 'clothes' | 'jewellery' | 'beads' | 'gear' | 'lenses' | 'part' | 'fur';
export type KitItemSlot = 'outfit' | 'shoes' | 'hat';

export interface KitMaterial {
  /** Picture names (see `textureUrl`). A hair picture holds only its strands' light; brows and lashes have only coverage. */
  texture?: string;
  /** Which way a hair picture's strands run, as glTF gives the direction highlights are drawn out in: across them. */
  strands?: string;
  alpha?: string;
  normal?: string;
  mode: 'opaque' | 'mask' | 'blend';
  doubleSided?: boolean;
  roughness?: number;
  /** It is grown, not stored, and wears the picture of coils and braids (coilPictures.ts); and how strongly it shines. */
  coils?: number;
  /** It is fur (pelt.ts), and wears the picture of tufts in its own colour. */
  fur?: true;
}

interface ItemManifest extends SurfaceManifest {
  id: string;
  kind: KitItemKind;
  label: string;
  slot?: KitItemSlot;
  fits?: 'male' | 'female';
  depth: number;
  vertexCount: number;
  anchors: Section;
  scales: Record<'x' | 'y' | 'z', [number, number, number] | null>;
  hidden?: Section;
  offSkin?: Section;
  offSkinCount?: number;
  underCloth?: Section;
  underClothCount?: number;
  thumb?: Section;
  material: KitMaterial;
}

interface KitManifest {
  version: number;
  shapeStep: number;
  fitStep: number;
  uvStep: number;
  clearStep: number;
  hairShadeMean: number;
  vertexCount: number;
  bodyVertexCount: number;
  basePositions: Section;
  body: SurfaceManifest;
  openness: Section;
  bones: BoneManifest[];
  weights: { bones: Section; values: Section };
  shapes: ShapeManifest[];
  shapeData: Section;
  sliders: KitSlider[];
  expressions: KitExpression[];
  skins: Record<string, string>;
  items: ItemManifest[];
  textures: Record<string, number>;
}

/** A surface: its corners (each on one vertex, with a place on its pictures) and its triangles. */
export interface KitSurface {
  /** The vertex each corner sits on: a kit vertex for the body, an add-on vertex for an add-on. */
  corners: Uint16Array;
  /** Two per corner, with v = 0 at the top of a picture. */
  uvs: Float32Array;
  triangles: Uint16Array | Uint32Array;
  /** Vertices whose normals lean towards another's: a vertex, the one it leans to, and how far of the way, 0 to 1. */
  leans?: readonly (readonly [vertex: number, to: number, share: number])[];
}

export interface KitBone {
  /** As the rig names it ("Hips", "LeftForeArm"). */
  name: string;
  parent: number;
  /** The kit vertices whose middle is the bone's start, and its end. */
  head: Uint16Array;
  tail: Uint16Array;
}

/** How far apart two kit vertices are along one axis now, against `length` when the add-on was made. */
export interface KitScale { from: number; to: number; length: number }

/**
 * Pairs that keep cloth outside the skin. Each entry is a vertex, a triangle of three vertices on the other surface
 * (wound to face the way the skin does), the weights of the place on that triangle the vertex is measured against,
 * and the least gap between them along the triangle's facing, in decimetres: the gap they had on the body the add-on
 * was made for, or less.
 */
export interface KitClearance {
  vertices: Uint32Array;
  corners: Uint32Array;
  weights: Float32Array;
  gaps: Float32Array;
}

/**
 * Skin kept under the cloth: pairs as KitClearance, from body vertices to add-on triangles, with each gap measured along
 * the skin's own facing. `skin` holds two body vertices per entry that make with its vertex a triangle of the skin
 * round it, wound outward.
 */
export interface KitSkinClearance extends KitClearance {
  skin: Uint32Array;
}

/** Add-on vertices that go up and down, forward and back with a point of the body beside them, each by its share. */
export interface KitFollowers {
  vertices: Uint32Array;
  points: Uint32Array;
  shares: Float32Array;
  /** How far above and before its point each lies (decimetres). */
  gaps: Float32Array;
}

/**
 * A braid, twist or loc of some hair, on a head as made: its vertices are rings of `sides` from the vertex `first` on, each
 * about a place. How wide each is, which way its broad side faces, and how deep it is for that.
 */
export interface HairCord {
  number: number;
  first: number;
  sides: number;
  places: readonly Vector[];
  reach: readonly number[];
  ups: readonly Vector[];
  deep: number;
  /** The first ring that hangs free of the head. */
  free: number;
}

/** What hair grown on the scalp has that stored hair does not: each vertex's own normal, as light falls on hair as a whole and not card by card, its tint, where it is along which strand, and the cords it hangs in. */
export interface GrownHair { normals: Float32Array; tints: Uint8Array; strands: StrandPlaces; cords: readonly HairCord[] }

export interface KitItem {
  id: string;
  kind: KitItemKind;
  /** The name people see. */
  label: string;
  slot?: KitItemSlot;
  /** The body an outfit was made for; it fits any. */
  fits?: 'male' | 'female';
  /** Draw order among see-through add-ons: higher draws later. */
  depth: number;
  vertexCount: number;
  /** For each add-on vertex, three kit vertices, their weights and an offset in decimetres. */
  anchorVertices: Uint16Array;
  anchorWeights: Float32Array;
  anchorOffsets: Float32Array;
  /** Per axis, what an offset along it is scaled by. */
  scales: readonly [KitScale | null, KitScale | null, KitScale | null];
  surface: KitSurface;
  /** First and last body vertex of each run the add-on covers, so the body under it is not drawn. */
  hiddenRuns: Uint16Array | null;
  /** Of its triangles, how many from the first are its outside, and from which on they are what is sewn on along its neckline, which may be a hood. All of them are its outside if this is left out. */
  covers?: { outside: number; collar: number; hooded: boolean; round: 'under' | 'over' | null; band: number };
  /** The first of its vertices that stand off the neck, as a hood, a collar or a scarf does, and the one after their last: hair falls over those. */
  standsOff?: readonly [first: number, end: number];
  /** It was made to measure: where it is worn, what it is, how it was cut, and what its pictures are drawn from. */
  tailored?: { slot: TailoredSlot; garment: string; cut: string; cloth: TailoredCloth };
  /** Add-on vertices, each kept out from the skin triangle nearest it (kit vertices). */
  offSkin: KitClearance | null;
  /** Skin vertices (kit vertices), each kept in under the add-on triangle over it (add-on vertices). */
  underCloth: KitSkinClearance | null;
  /** The part of hair that is cut round the ears. */
  besideEars?: KitFollowers;
  /** For hair rooted in the scalp (coilyHair.ts). */
  grown?: GrownHair;
  /** What of it is loose, where it was made with its bones: tails, and an animal's ears. */
  loose?: SoftPlan;
  /** For clothes some of which hangs free of the body: that. */
  loosely?: LooseCloth;
  /** For hair that has been cut (hairCut.ts): 1 for each vertex on the cut, past which its locks go on. */
  cut?: Uint8Array;
  /** For hair that lies over clothes (hairOver.ts): the same hair before it did, on which its locks are grown. */
  laidFrom?: KitItem;
  /** For hair under a hat (underHat.ts): what keeps vertices on their side of it, each from a triangle of the hat's own vertices. */
  underHat?: { hat: KitItem; pairs: KitClearance };
  /** For hair under a hat: how far off each vertex its locks may stand, in decimetres; none grow where that is not more than 0. */
  lidded?: Float32Array;
  /** How many times as long as its style's the locks grown on it are. */
  locksLong?: number;
  /** A small preview picture, if it has one. */
  thumbUrl: string | null;
  material: KitMaterial;
}


/** A shape: the kit vertices it moves (in order) and how far, three numbers each, in decimetres. */
export interface SparseShape {
  vertices: Uint16Array;
  offsets: Float32Array;
}

/** Reads unsigned LEB128 numbers, and signed ones written as their zigzag form. */
class VarintReader {
  at = 0;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  next(): number {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      byte = this.bytes[this.at];
      this.at += 1;
      value += (byte & 0x7f) * scale;
      scale *= 128;
    } while (byte & 0x80);
    return value;
  }

  signed(): number {
    const zigzag = this.next();
    return zigzag % 2 ? -(zigzag + 1) / 2 : zigzag / 2;
  }
}

/** Columns of `count` whole numbers each; a column marked in `deltas` holds changes from the number before. */
const readColumns = (bytes: Uint8Array, count: number, deltas: readonly boolean[]): Int32Array[] => {
  const reader = new VarintReader(bytes);
  return deltas.map((delta) => {
    const column = new Int32Array(count);
    let previous = 0;
    for (let at = 0; at < count; at += 1) {
      const value = delta ? previous + reader.signed() : reader.signed();
      column[at] = value;
      previous = value;
    }
    return column;
  });
};

/** A shape as written: the vertices it moves and its whole steps along x, y and z for each. */
const readShapeSteps = (bytes: Uint8Array): { vertices: Uint32Array; steps: Int32Array } => {
  const reader = new VarintReader(bytes);
  const count = reader.next();
  const vertices = new Uint32Array(count);
  let previous = -1;
  for (let at = 0; at < count; at += 1) {
    previous += reader.next() + 1;
    vertices[at] = previous;
  }
  const steps = new Int32Array(count * 3);
  for (let axis = 0; axis < 3; axis += 1) {
    for (let at = 0; at < count; at += 1) steps[at * 3 + axis] = reader.signed();
  }
  return { vertices, steps };
};

/** The sum of two shapes' steps; each lists its vertices in order. */
const addShapeSteps = (a: { vertices: Uint32Array; steps: Int32Array }, b: { vertices: Uint32Array; steps: Int32Array }): { vertices: Uint32Array; steps: Int32Array } => {
  const vertices: number[] = [];
  const steps: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.vertices.length || j < b.vertices.length) {
    const fromA = j >= b.vertices.length || (i < a.vertices.length && a.vertices[i] <= b.vertices[j]);
    const fromB = i >= a.vertices.length || (j < b.vertices.length && b.vertices[j] <= a.vertices[i]);
    const vertex = fromA ? a.vertices[i] : b.vertices[j];
    let x = 0;
    let y = 0;
    let z = 0;
    if (fromA) {
      x += a.steps[i * 3];
      y += a.steps[i * 3 + 1];
      z += a.steps[i * 3 + 2];
      i += 1;
    }
    if (fromB) {
      x += b.steps[j * 3];
      y += b.steps[j * 3 + 1];
      z += b.steps[j * 3 + 2];
      j += 1;
    }
    if (x || y || z) {
      vertices.push(vertex);
      steps.push(x, y, z);
    }
  }
  return { vertices: Uint32Array.from(vertices), steps: Int32Array.from(steps) };
};

export class CharacterKit {
  readonly vertexCount: number;
  /** Kit vertices below this are the body's own; the rest are helpers add-ons and bones are placed by. */
  readonly bodyVertexCount: number;
  /** Three per kit vertex, in decimetres. */
  readonly basePositions: Float32Array;
  readonly body: KitSurface;
  /** Per body vertex, how much open space it sees: 255 in the open, 0 shut in (deep in an ear or the mouth). */
  readonly openness: Uint8Array;
  readonly bones: readonly KitBone[];
  /** Four bones and four weights (out of 255) per kit vertex. */
  readonly weightBones: Uint8Array;
  readonly weightValues: Uint8Array;
  readonly sliders: readonly KitSlider[];
  readonly expressions: readonly KitExpression[];
  /** Skin picture names by "{light|dark}-{young|old}-{female|male}". */
  readonly skins: Readonly<Record<string, string>>;
  readonly items: readonly KitItem[];
  /** The average light of a hair picture's strands, which a hair colour is scaled against. */
  readonly hairShadeMean: number;
  private readonly shapeIndex: Map<string, number>;
  private readonly shapeSteps: number;
  private readonly shapeManifests: readonly ShapeManifest[];
  private readonly shapeBytes: Uint8Array;
  private readonly ears: FinerKit;
  private readonly shapes = new Map<number, SparseShape>();
  private readonly itemsById: Map<string, KitItem>;

  constructor(buffer: ArrayBuffer) {
    const head = new DataView(buffer, 0, 12);
    const magic = String.fromCharCode(head.getUint8(0), head.getUint8(1), head.getUint8(2), head.getUint8(3));
    if (magic !== KIT_MAGIC) throw new Error('The character kit is damaged.');
    if (head.getUint32(4, true) !== KIT_VERSION) throw new Error('The character kit is from another version of Auvra.');
    const jsonLength = head.getUint32(8, true);
    const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 12, jsonLength))) as KitManifest;
    const base = 12 + jsonLength + ((8 - ((12 + jsonLength) % 8)) % 8);
    const bytes = (section: Section) => new Uint8Array(buffer, base + section.at, section.bytes);
    const floats = (section: Section) => new Float32Array(buffer, base + section.at, section.bytes / 4);
    const shorts = (section: Section) => new Uint16Array(buffer, base + section.at, section.bytes / 2);
    const surface = (part: SurfaceManifest): KitSurface => {
      const [u, v] = readColumns(bytes(part.uvs), part.cornerCount, [true, true]);
      const uvs = new Float32Array(part.cornerCount * 2);
      for (let corner = 0; corner < part.cornerCount; corner += 1) {
        uvs[corner * 2] = u[corner] * manifest.uvStep;
        uvs[corner * 2 + 1] = v[corner] * manifest.uvStep;
      }
      return {
        corners: shorts(part.corners),
        uvs,
        triangles: part.wideIndices ? new Uint32Array(buffer, base + part.triangles.at, part.triangles.bytes / 4) : shorts(part.triangles),
      };
    };
    const ears = withRoundEars({
      vertexCount: manifest.vertexCount,
      bodyVertexCount: manifest.bodyVertexCount,
      basePositions: floats(manifest.basePositions),
      body: surface(manifest.body),
      openness: bytes(manifest.openness),
      weightBones: bytes(manifest.weights.bones),
      weightValues: bytes(manifest.weights.values),
    });
    const { numbered } = ears;
    const pictureUrl = (section: Section) => URL.createObjectURL(new Blob([bytes(section)], { type: 'image/jpeg' }));

    this.ears = ears;
    this.vertexCount = manifest.vertexCount + ears.added;
    this.bodyVertexCount = manifest.bodyVertexCount + ears.added;
    this.basePositions = ears.basePositions;
    this.body = ears.body;
    this.openness = ears.openness;
    this.bones = manifest.bones.map((bone) => ({
      name: bone.name.replace(/^mixamorig:/, ''),
      parent: bone.parent,
      head: Uint16Array.from(bone.head, numbered),
      tail: Uint16Array.from(bone.tail, numbered),
    }));
    this.weightBones = ears.weightBones;
    this.weightValues = ears.weightValues;
    this.sliders = manifest.sliders;
    this.expressions = manifest.expressions;
    this.skins = manifest.skins;
    this.hairShadeMean = manifest.hairShadeMean;
    this.shapeSteps = manifest.shapeStep;
    this.shapeManifests = manifest.shapes;
    this.shapeBytes = bytes(manifest.shapeData);
    this.shapeIndex = new Map(manifest.shapes.map((shape, index) => [shape.name, index]));
    const stored = manifest.items.map((item): KitItem => {
      const [v0, v1, v2, w0, w1, w2, x, y, z] = readColumns(bytes(item.anchors), item.vertexCount, [true, true, true, false, false, false, false, false, false]);
      const anchorVertices = new Uint16Array(item.vertexCount * 3);
      const anchorWeights = new Float32Array(item.vertexCount * 3);
      const anchorOffsets = new Float32Array(item.vertexCount * 3);
      for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
        anchorVertices.set([numbered(v0[vertex]), numbered(v1[vertex]), numbered(v2[vertex])], vertex * 3);
        anchorWeights.set([w0[vertex] * manifest.fitStep, w1[vertex] * manifest.fitStep, w2[vertex] * manifest.fitStep], vertex * 3);
        anchorOffsets.set([x[vertex] * manifest.fitStep, y[vertex] * manifest.fitStep, z[vertex] * manifest.fitStep], vertex * 3);
      }
      const scale = (value: [number, number, number] | null): KitScale | null => (value ? { from: numbered(value[0]), to: numbered(value[1]), length: value[2] } : null);
      /** Pairs as the kit writes them: the vertex, its two skin vertices if `withSkin`, the triangle, the weights and the gap. */
      const clearance = (section: Section | undefined, count: number | undefined, withSkin: boolean): KitSkinClearance | null => {
        if (!section || !count) return null;
        const ids = withSkin ? 6 : 4;
        const columns = readColumns(bytes(section), count, Array.from({ length: ids + 4 }, (_, at) => at < ids));
        const [vertex, a, b, c, wa, wb, wc, gap] = [columns[0], ...columns.slice(ids - 3)];
        const pairs: KitSkinClearance = {
          // With skin vertices the pair's own is one too, and its triangle the add-on's; without, the other way about.
          vertices: withSkin ? Uint32Array.from(vertex, numbered) : Uint32Array.from(vertex),
          skin: new Uint32Array(withSkin ? count * 2 : 0),
          corners: new Uint32Array(count * 3),
          weights: new Float32Array(count * 3),
          gaps: new Float32Array(count),
        };
        for (let entry = 0; entry < count; entry += 1) {
          if (withSkin) pairs.skin.set([numbered(columns[1][entry]), numbered(columns[2][entry])], entry * 2);
          pairs.corners.set(withSkin ? [a[entry], b[entry], c[entry]] : [numbered(a[entry]), numbered(b[entry]), numbered(c[entry])], entry * 3);
          pairs.weights.set([wa[entry] * manifest.clearStep, wb[entry] * manifest.clearStep, wc[entry] * manifest.clearStep], entry * 3);
          pairs.gaps[entry] = gap[entry] * manifest.clearStep;
        }
        return pairs;
      };
      return withEarsClear({
        id: item.id,
        kind: item.kind,
        label: item.label,
        ...(item.slot ? { slot: item.slot } : {}),
        ...(item.fits ? { fits: item.fits } : {}),
        depth: item.depth,
        vertexCount: item.vertexCount,
        anchorVertices,
        anchorWeights,
        anchorOffsets,
        scales: [scale(item.scales.x), scale(item.scales.y), scale(item.scales.z)],
        surface: surface(item),
        hiddenRuns: item.hidden ? ears.hidden(shorts(item.hidden)) : null,
        offSkin: clearance(item.offSkin, item.offSkinCount, false),
        underCloth: clearance(item.underCloth, item.underClothCount, true),
        thumbUrl: item.thumb ? pictureUrl(item.thumb) : null,
        material: item.material,
      }, this.basePositions);
    });
    // Hair that coils is grown rather than stored, and a style of it takes the place of a stored one of the same name.
    const hairEnd = stored.reduce((end, { kind }, at) => (kind === 'hair' ? at + 1 : end), 0);
    const coily = hairEnd ? coilyItems(this, stored[hairEnd - 1]) : [];
    this.items = [...stored.slice(0, hairEnd).filter(({ id }) => !coily.some((item) => item.id === id)), ...coily, ...stored.slice(hairEnd)];
    this.itemsById = new Map(this.items.map((item) => [item.id, item]));
  }

  /** The shape with this name ("macrodetails/universal-female-young-averagemuscle-averageweight"), if the kit has it. */
  shapeNamed(name: string): number | undefined {
    return this.shapeIndex.get(name);
  }

  item(id: string | null | undefined): KitItem | null {
    return id ? this.itemsById.get(id) ?? null : null;
  }

  /** A shape, unpacked on first use and kept. */
  shape(index: number): SparseShape {
    const known = this.shapes.get(index);
    if (known) return known;
    const manifest = this.shapeManifests[index];
    const own = readShapeSteps(this.shapeBytes.subarray(manifest.at, manifest.at + manifest.bytes));
    // Some shapes are stored as their difference from a close relative, which is stored whole.
    let whole = own;
    if (manifest.relative !== undefined) {
      const relative = this.shapeManifests[manifest.relative];
      whole = addShapeSteps(own, readShapeSteps(this.shapeBytes.subarray(relative.at, relative.at + relative.bytes)));
    }
    const offsets = Float32Array.from(whole.steps, (steps) => steps * this.shapeSteps);
    const shape = this.ears.shape(whole.vertices, offsets);
    this.shapes.set(index, shape);
    return shape;
  }
}

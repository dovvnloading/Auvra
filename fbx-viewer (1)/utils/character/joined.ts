import { SHADING_KEY } from '../../runtime/materials/shadingModel';
import type { BuiltMesh, MeshMove } from './glbMeshes';
import { canvasOf, drawable, jpegOf, pngOf, type Picture } from './glbPictures';
import type { MeshUse } from './modelBuild';

/**
 * Makes one set of pictures of all that a character is, with one mesh of its skin, which light soaks into, and one of
 * the rest; and another of its hair, which light goes round and past. What was a dozen things to draw is three, for
 * characters that there are many of.
 */

interface PictureOf { index: number; scale?: number }

/** A material as glTF has it, as far as characters use it. */
export interface GlbMaterial {
  name: string;
  pbrMetallicRoughness: { baseColorTexture?: PictureOf; baseColorFactor?: readonly number[]; metallicRoughnessTexture?: PictureOf; metallicFactor: number; roughnessFactor: number };
  normalTexture?: PictureOf;
  occlusionTexture?: PictureOf;
  emissiveTexture?: PictureOf;
  emissiveFactor?: readonly number[];
  alphaMode?: 'BLEND';
  doubleSided?: boolean;
  extensions?: Record<string, unknown>;
  extras?: Record<string, unknown>;
}

export interface Pieces { meshes: BuiltMesh[]; materials: GlbMaterial[]; pictures: Picture[] }

/** A place on the shared picture, in texels. */
export interface Cell { x: number; y: number; width: number; height: number }

/** How many times as finely as the rest something is to be seen. */
const SEEN: Partial<Record<MeshUse, number>> = { face: 4, eyes: 4, body: 1.5 };
/** No cell is narrower or lower than this share of the picture, nor wider or higher than that. */
const CELL_SIDES = [1 / 32, 0.75] as const;

/** Lays cells out in rows on a square: each as wide for its height as its `aspect`, their areas as their `weights`, all as large as they can be. */
export const laidOut = (wanted: readonly { aspect: number; weight: number }[], side: number): Cell[] => {
  const at = (scale: number): Cell[] | null => {
    const sizes = wanted.map(({ aspect, weight }) => [Math.sqrt(weight * aspect), Math.sqrt(weight / aspect)]
      .map((length) => Math.round(Math.min(CELL_SIDES[1], Math.max(CELL_SIDES[0], length * scale)) * side)));
    const cells: Cell[] = new Array(wanted.length);
    let [x, y, row] = [0, 0, 0];
    for (const index of wanted.map((_, own) => own).sort((a, b) => sizes[b][1] - sizes[a][1])) {
      const [width, height] = sizes[index];
      if (x + width > side) [x, y, row] = [0, y + row, 0];
      if (y + height > side) return null;
      cells[index] = { x, y, width, height };
      x += width;
      row = Math.max(row, height);
    }
    return cells;
  };
  let [low, high] = [0, 64 / Math.sqrt(Math.max(1e-9, wanted.reduce((sum, { weight }) => sum + weight, 0)))];
  let best = at(low);
  if (!best) throw new Error('There are too many pieces to join.');
  for (let turn = 0; turn < 24; turn += 1) {
    const middle = (low + high) / 2;
    const cells = at(middle);
    if (cells) [best, low] = [cells, middle];
    else high = middle;
  }
  return best;
};

/** A mesh's cell on the shared picture, and the part of the mesh's own pictures that is on it, with a little of what is beside that. */
interface Patch { mesh: BuiltMesh; material: GlbMaterial; cell: Cell; from: readonly [number, number]; over: readonly [number, number] }

/** How much of a cell is margin on each side, in texels, so that nothing of the next is seen from a little way off. */
const marginOf = (side: number): number => Math.max(2, side / 256);

/** How far a mesh's places in its pictures reach, and how large it is for how much of them it shows. */
const measured = ({ positions, uvs, triangles, use }: BuiltMesh): { from: [number, number]; over: [number, number]; aspect: number; weight: number } => {
  const least = [Infinity, Infinity];
  const most = [-Infinity, -Infinity];
  let area = 0;
  let shown = 0;
  for (let at = 0; at < triangles.length; at += 3) {
    const [a, b, c] = [triangles[at], triangles[at + 1], triangles[at + 2]];
    for (const point of [a, b, c]) for (const axis of [0, 1]) {
      least[axis] = Math.min(least[axis], uvs[point * 2 + axis]);
      most[axis] = Math.max(most[axis], uvs[point * 2 + axis]);
    }
    const [e, f] = [b, c].map((point) => [0, 1, 2].map((axis) => positions[point * 3 + axis] - positions[a * 3 + axis]));
    area += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
    shown += Math.abs((uvs[b * 2] - uvs[a * 2]) * (uvs[c * 2 + 1] - uvs[a * 2 + 1]) - (uvs[c * 2] - uvs[a * 2]) * (uvs[b * 2 + 1] - uvs[a * 2 + 1])) / 2;
  }
  const over: [number, number] = [Math.max(1e-3, most[0] - least[0]), Math.max(1e-3, most[1] - least[1])];
  return {
    from: [least[0], least[1]], over,
    aspect: Math.min(4, Math.max(0.25, over[0] / over[1])),
    weight: Math.max(1e-6, area * (SEEN[use] ?? 1) * Math.min(6, (over[0] * over[1]) / Math.max(1e-6, shown))),
  };
};

const patchesOf = (meshes: readonly BuiltMesh[], materials: readonly GlbMaterial[], side: number): Patch[] => {
  const sizes = meshes.map(measured);
  const margin = marginOf(side);
  return laidOut(sizes, side).map((cell, index) => {
    const { from, over } = sizes[index];
    const [beside, above] = [over[0] * margin / (cell.width - margin * 2), over[1] * margin / (cell.height - margin * 2)];
    return { mesh: meshes[index], material: materials[meshes[index].material], cell, from: [from[0] - beside, from[1] - above], over: [over[0] + beside * 2, over[1] + above * 2] };
  });
};

type Draws = (context: OffscreenCanvasRenderingContext2D, patch: Patch, picture: (of: PictureOf, cover?: number) => void) => void;

/** Draws the part of a picture a patch shows into its cell, which is at `x`, `y`. Pictures go on past their edges from their other side. */
const drawPatch = (context: OffscreenCanvasRenderingContext2D, bitmap: ImageBitmap, { cell, from, over }: Patch, x: number, y: number): void => {
  const width = cell.width / over[0];
  const height = cell.height / over[1];
  for (let down = Math.floor(from[1]); down < from[1] + over[1]; down += 1) {
    for (let across = Math.floor(from[0]); across < from[0] + over[0]; across += 1) {
      context.drawImage(bitmap, x + (across - from[0]) * width, y + (down - from[1]) * height, width, height);
    }
  }
};

/** Pictures by their number, each unpacked once. */
class Unpacked {
  private readonly bitmaps = new Map<number, Promise<ImageBitmap>>();

  constructor(private readonly pictures: readonly Picture[]) {}

  of(index: number): Promise<ImageBitmap> {
    const bitmap = this.bitmaps.get(index) ?? drawable(this.pictures[index]);
    this.bitmaps.set(index, bitmap);
    return bitmap;
  }

  async close(): Promise<void> {
    for (const bitmap of this.bitmaps.values()) (await bitmap).close();
  }
}

/** A shared picture that lets nothing through: each patch's cell drawn by `draws`, from pictures unpacked for it. */
const sharedPicture = async (patches: readonly Patch[], side: number, pictures: Unpacked, uses: (material: GlbMaterial) => PictureOf | undefined, draws: Draws): Promise<OffscreenCanvas> => {
  const { canvas, context } = canvasOf(side, side);
  for (const patch of patches) {
    const of = uses(patch.material);
    const bitmap = of ? await pictures.of(of.index) : null;
    const { x, y, width, height } = patch.cell;
    context.save();
    context.beginPath();
    context.rect(x, y, width, height);
    context.clip();
    draws(context, patch, (_, cover = 1) => {
      if (!bitmap) return;
      context.globalAlpha = cover;
      drawPatch(context, bitmap, patch, x, y);
      context.globalAlpha = 1;
    });
    context.restore();
  }
  return canvas;
};

const fill = (context: OffscreenCanvasRenderingContext2D, { cell }: Patch, colour: readonly number[], mode: GlobalCompositeOperation = 'source-over'): void => {
  context.globalCompositeOperation = mode;
  context.fillStyle = `rgb(${colour.map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255)).join(' ')})`;
  context.fillRect(cell.x, cell.y, cell.width, cell.height);
  context.globalCompositeOperation = 'source-over';
};

/** What light of so much is as a picture's colour. */
const asPicture = (value: number): number => value ** (1 / 2.2);

/** Hair is drawn as a solid middle and a soft edge, by how much there is of it. Brows and lashes are too fine for the first, so there is less of them than that anywhere: this much where they are thickest. */
const FINE_MOST = 0.44;
/** Thin hairs of theirs keep more. */
const FINE_THIN = 0.6;

/** Hair's shared picture: its colour, with what there is of it as alpha. Where there is none it has the hair's own colour, not black, which would show at every edge. */
const sharedHair = async (patches: readonly Patch[], side: number, pictures: Unpacked): Promise<Picture> => {
  const out = new Uint8Array(side * side * 4);
  for (const patch of patches) {
    const { cell, material: { pbrMetallicRoughness: { baseColorTexture, baseColorFactor = [1, 1, 1, 1] } } } = patch;
    const { context } = canvasOf(cell.width, cell.height);
    if (baseColorTexture) drawPatch(context, await pictures.of(baseColorTexture.index), patch, 0, 0);
    else context.fillRect(0, 0, cell.width, cell.height);
    const { data } = context.getImageData(0, 0, cell.width, cell.height);
    const sums = [0, 0, 0, 0];
    for (let at = 0; at < data.length; at += 4) {
      for (let channel = 0; channel < 3; channel += 1) sums[channel] += data[at + channel] * data[at + 3];
      sums[3] += data[at + 3];
    }
    for (let at = 0; at < data.length; at += 4) {
      const to = (((cell.y + Math.floor(at / 4 / cell.width)) * side) + cell.x + ((at / 4) % cell.width)) * 4;
      for (let channel = 0; channel < 3; channel += 1) out[to + channel] = Math.round((data[at + 3] ? data[at + channel] : sums[channel] / Math.max(1, sums[3])) * asPicture(baseColorFactor[channel]));
      out[to + 3] = patch.mesh.use === 'fine' ? Math.round((data[at + 3] / 255) ** FINE_THIN * FINE_MOST * 255) : data[at + 3];
    }
  }
  return pngOf(out, side, side);
};

/** Several meshes as one, their places in pictures moved to their cells. */
export const mergedMesh = (name: string, patches: readonly { mesh: BuiltMesh; cell: Cell; from: readonly [number, number]; over: readonly [number, number] }[], side: number, material: number): BuiltMesh => {
  const meshes = patches.map(({ mesh }) => mesh);
  const count = meshes.reduce((sum, mesh) => sum + mesh.count, 0);
  const starts: number[] = [];
  meshes.reduce((sum, mesh, index) => {
    starts[index] = sum;
    return sum + mesh.count;
  }, 0);
  const together = <Values extends Float32Array | Uint16Array>(out: Values, each: number, of: (mesh: BuiltMesh) => Values): Values => {
    meshes.forEach((mesh, index) => out.set(of(mesh), starts[index] * each));
    return out;
  };
  const uvs = new Float32Array(count * 2);
  patches.forEach(({ mesh, cell, from, over }, index) => {
    for (let point = 0; point < mesh.count; point += 1) {
      uvs[(starts[index] + point) * 2] = (cell.x + ((mesh.uvs[point * 2] - from[0]) / over[0]) * cell.width) / side;
      uvs[(starts[index] + point) * 2 + 1] = (cell.y + ((mesh.uvs[point * 2 + 1] - from[1]) / over[1]) * cell.height) / side;
    }
  });
  let tints: Uint16Array | null = null;
  if (meshes.some((mesh) => mesh.tints)) {
    tints = new Uint16Array(count * 4).fill(65535);
    for (const [index, mesh] of meshes.entries()) {
      // A byte's 255 is 65535.
      const finer = mesh.tints instanceof Uint8Array ? 257 : 1;
      mesh.tints?.forEach((value, at) => { tints![starts[index] * 4 + at] = value * finer; });
    }
  }
  const triangles = new Uint32Array(meshes.reduce((sum, mesh) => sum + mesh.triangles.length, 0));
  let filled = 0;
  meshes.forEach((mesh, index) => mesh.triangles.forEach((point) => {
    triangles[filled] = point + starts[index];
    filled += 1;
  }));
  const moves = new Map<string, MeshMove>();
  meshes.forEach((mesh, index) => mesh.moves.forEach(({ name: shape, placeAt, placeBy, turnAt, turnBy }) => {
    const move = moves.get(shape) ?? { name: shape, placeAt: [], placeBy: [], turnAt: [], turnBy: [] };
    moves.set(shape, move);
    for (const at of placeAt) move.placeAt.push(at + starts[index]);
    for (const at of turnAt) move.turnAt.push(at + starts[index]);
    for (const by of placeBy) move.placeBy.push(by);
    for (const by of turnBy) move.turnBy.push(by);
  }));
  return {
    name, use: 'body', count, uvs, tints, triangles, material,
    positions: together(new Float32Array(count * 3), 3, (mesh) => mesh.positions),
    normals: together(new Float32Array(count * 3), 3, (mesh) => mesh.normals),
    joints: together(new Uint16Array(count * 4), 4, (mesh) => mesh.joints),
    weights: together(new Float32Array(count * 4), 4, (mesh) => mesh.weights),
    cloth: meshes.some((mesh) => mesh.cloth) ? together(new Uint16Array(count * 4), 4, (mesh) => mesh.cloth ?? new Uint16Array(mesh.count * 4)) : null,
    tangents: null,
    moves: [...moves.values()],
    shaded: false,
    clear: false,
  };
};

const SKIN_NAME = 'Skin';
const HAIR_NAME = 'Hair';

/** A character's pieces joined: `side` is how many texels their shared pictures are across. What light goes through stays apart. */
export const joinPieces = async ({ meshes, materials, pictures }: Pieces, side: number): Promise<Pieces> => {
  const out: Pieces = { meshes: [], materials: [], pictures: [] };
  const add = (picture: Picture): PictureOf => ({ index: out.pictures.push(picture) - 1 });
  const unpacked = new Unpacked(pictures);
  const lacy = (mesh: BuiltMesh): boolean => materials[mesh.material].alphaMode === 'BLEND';
  try {
    const solid = patchesOf(meshes.filter((mesh) => !lacy(mesh)), materials, side);
    const colour = await sharedPicture(solid, side, unpacked, ({ pbrMetallicRoughness }) => pbrMetallicRoughness.baseColorTexture, (context, patch, draw) => {
      const { baseColorTexture, baseColorFactor = [1, 1, 1] } = patch.material.pbrMetallicRoughness;
      fill(context, patch, [1, 1, 1]);
      if (baseColorTexture) draw(baseColorTexture);
      fill(context, patch, baseColorFactor.slice(0, 3).map(asPicture), 'multiply');
    });
    const relief: Draws = (context, patch, draw) => {
      fill(context, patch, [0.5, 0.5, 1]);
      const { normalTexture } = patch.material;
      if (normalTexture) draw(normalTexture, Math.min(1, normalTexture.scale ?? 1));
    };
    const normal = await sharedPicture(solid, side, unpacked, ({ normalTexture }) => normalTexture, relief);
    const rough = await sharedPicture(solid, side, unpacked, ({ pbrMetallicRoughness }) => pbrMetallicRoughness.metallicRoughnessTexture, (context, patch, draw) => {
      const { metallicRoughnessTexture, metallicFactor, roughnessFactor } = patch.material.pbrMetallicRoughness;
      fill(context, patch, [1, 1, 1]);
      if (metallicRoughnessTexture) draw(metallicRoughnessTexture);
      fill(context, patch, [1, roughnessFactor, metallicFactor], 'multiply');
      // Its red is the shade it stands in, for what has that.
      if (!patch.material.occlusionTexture) fill(context, patch, [1, 0, 0], 'lighter');
    });
    const glowing = solid.find(({ material }) => material.emissiveTexture)?.material;
    const glow = glowing && await sharedPicture(solid, side, unpacked, ({ emissiveTexture }) => emissiveTexture, (context, patch, draw) => {
      fill(context, patch, [0, 0, 0]);
      if (patch.material.emissiveTexture) draw(patch.material.emissiveTexture);
    });
    const made = add(await jpegOf(rough, 0.9, side / 2));
    const whole: GlbMaterial = {
      name: 'Character',
      pbrMetallicRoughness: { baseColorTexture: add(await jpegOf(colour, 0.92)), metallicRoughnessTexture: made, metallicFactor: 1, roughnessFactor: 1 },
      normalTexture: add(await jpegOf(normal, 0.93)),
      occlusionTexture: made,
      ...(solid.some(({ material }) => material.doubleSided) ? { doubleSided: true } : {}),
      ...(glow && glowing ? {
        emissiveTexture: add(await jpegOf(glow, 0.9, side / 2)), emissiveFactor: glowing.emissiveFactor ?? [1, 1, 1],
        extensions: { KHR_materials_emissive_strength: glowing.extensions?.KHR_materials_emissive_strength },
      } : {}),
    };
    // Lit as the rest is, skin would be black where it turns from the light, and the rest red there lit as skin.
    const isSkin = ({ material }: Patch): boolean => material.extras?.[SHADING_KEY] === 'skin';
    for (const [name, patches, extras] of [[SKIN_NAME, solid.filter(isSkin), { [SHADING_KEY]: 'skin' }], [whole.name, solid.filter((patch) => !isSkin(patch)), null]] as const) {
      if (!patches.length) continue;
      out.materials.push({ ...whole, name, ...(extras ? { extras } : {}) });
      out.meshes.push(mergedMesh(name, patches, side, out.materials.length - 1));
    }

    const hairy = meshes.filter((mesh) => lacy(mesh) && !mesh.clear);
    if (hairy.length) {
      const half = side / 2;
      const patches = patchesOf(hairy, materials, half);
      // What there is most of says how all of it takes light.
      const { material: most } = patches.reduce((best, patch) => (patch.mesh.triangles.length > best.mesh.triangles.length ? patch : best));
      const specular = most.extensions?.KHR_materials_specular;
      out.materials.push({
        name: HAIR_NAME,
        pbrMetallicRoughness: { baseColorTexture: add(await sharedHair(patches, half, unpacked)), metallicFactor: 0, roughnessFactor: most.pbrMetallicRoughness.roughnessFactor },
        normalTexture: add(await jpegOf(await sharedPicture(patches, half, unpacked, ({ normalTexture }) => normalTexture, relief), 0.9)),
        alphaMode: 'BLEND',
        doubleSided: true,
        ...(specular ? { extensions: { KHR_materials_specular: specular } } : {}),
        extras: { [SHADING_KEY]: 'hair' },
      });
      out.meshes.push(mergedMesh(HAIR_NAME, patches, half, out.materials.length - 1));
    }

    for (const mesh of meshes.filter(({ clear }) => clear)) {
      const { pbrMetallicRoughness, ...rest } = materials[mesh.material];
      const { baseColorTexture, metallicRoughnessTexture } = pbrMetallicRoughness;
      out.materials.push({
        ...rest,
        pbrMetallicRoughness: {
          ...pbrMetallicRoughness,
          ...(baseColorTexture ? { baseColorTexture: add(pictures[baseColorTexture.index]) } : {}),
          ...(metallicRoughnessTexture ? { metallicRoughnessTexture: add(pictures[metallicRoughnessTexture.index]) } : {}),
        },
      });
      out.meshes.push({ ...mesh, material: out.materials.length - 1 });
    }
    return out;
  } finally {
    await unpacked.close();
  }
};

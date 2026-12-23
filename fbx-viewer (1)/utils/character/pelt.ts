import { PLAIN_DYE, paintedFor, type HairLook, type HairPainted } from './hairDye';
import { TUFTS } from './hairLocks';
import { strandChance } from './hairStrands';
import type { JewelleryPictures } from './jewellery';
import type { KitItem } from './kit';
import type { CharacterRecipe } from './recipe';
import { mix, noiseAt, smooth } from './scalp';
import type { SoftPlan } from './softParts';
import type { Held } from './stageBones';
import { cross, dot, minus, plus, unit, type Vector } from './vectors';

/**
 * Fur: locks of hair laid over an animal's ear or tail, each on a card of its own that wears the picture of tufts
 * (hairLocks.ts), and the short under-fur painted on what they grow from. Places are in the kit's decimetres.
 */

/** Which of the tufts in the picture are thick, thin, and a few stray hairs. */
const THICK = 5;
const THIN = 2;

export interface Tuft {
  /** Where it goes, from its root to its end, and which way is out of the fur at each of those places. */
  line: readonly Vector[];
  out: readonly Vector[];
  wide: number;
  /** How far it is turned about its own line, in radians. */
  roll: number;
  /** How light it is at each place, 0 to 1: under the others it is dark. As one number, or for red, green and blue. */
  light: readonly (number | Vector)[];
  /** How far along what it grows on each place is, for the colour of its end. */
  along: readonly number[];
  sparse?: boolean;
  /** How far along it hangs on the bones, where that is something else. */
  hangs?: number;
}

/** Chances for one of many things, by its number: always the same ones. */
export const chances = (number: number, seed: number): [number, number, number, number] => {
  let state = (Math.imul(number + 1, 0x9e3779b1) ^ Math.imul(seed + 7, 0x85ebca6b)) >>> 0;
  const next = () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    state = (state ^ (state >>> 13)) >>> 0;
    return state / 2 ** 32;
  };
  next();
  return [next(), next(), next(), next()];
};

/** Fur as it is laid, tuft by tuft. */
export class Pelt {
  private readonly places: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly tints: number[] = [];
  private readonly along: number[] = [];
  private readonly strand: number[] = [];
  private readonly triangles: number[] = [];
  /** How far along what it grows on each of its places hangs, for the bones. */
  readonly shares: number[] = [];
  private tufts = 0;

  add({ line, out, wide, roll, light, along, sparse, hangs }: Tuft): void {
    const first = this.places.length / 3;
    const [pick, , , flip] = chances(this.tufts, 3);
    const tile = sparse ? THICK + Math.floor(pick * THIN) : Math.floor(pick * THICK);
    const mirrored = flip < 0.5 ? -1 : 1;
    const strand = strandChance(this.tufts + 1);
    const last = line.length - 1;
    line.forEach((place, row) => {
      const way = unit(minus(line[Math.min(last, row + 1)], line[Math.max(0, row - 1)]));
      const facing = unit(plus(out[row], way, -0.75 * dot(out[row], way)));
      const beside = unit(cross(facing, way));
      const flat = plus(beside.map((value) => value * Math.cos(roll)) as Vector, facing, Math.sin(roll));
      const shade = light[row];
      for (const side of [-1, 1]) {
        this.places.push(...plus(place, flat, (side * wide) / 2));
        this.normals.push(...facing);
        this.uvs.push((tile + 0.5 + side * mirrored * 0.48) / TUFTS, 0.03 + 0.96 * (row / last));
        this.tints.push(...(typeof shade === 'number' ? [shade, shade, shade] : shade).map((value) => Math.round(255 * Math.min(1, Math.max(0, value)))));
        this.along.push(along[row]);
        this.shares.push(hangs ?? along[row]);
        this.strand.push(strand);
      }
      if (row === last) return;
      const here = first + row * 2;
      this.triangles.push(here, here + 1, here + 2, here + 1, here + 3, here + 2);
    });
    this.tufts += 1;
  }

  /** All of it as an add-on that goes with one kit vertex, on a body whose kit vertices are at `positions`. */
  item(id: string, label: string, on: number, positions: Float32Array, loose: SoftPlan): KitItem {
    const count = this.places.length / 3;
    const [anchorVertices, anchorWeights, anchorOffsets] = [new Uint16Array(count * 3).fill(on), new Float32Array(count * 3), new Float32Array(count * 3)];
    for (let vertex = 0; vertex < count; vertex += 1) {
      anchorWeights[vertex * 3] = 1;
      for (let axis = 0; axis < 3; axis += 1) anchorOffsets[vertex * 3 + axis] = this.places[vertex * 3 + axis] - positions[on * 3 + axis];
    }
    return {
      id, kind: 'fur', label, depth: 40, vertexCount: count, anchorVertices, anchorWeights, anchorOffsets, scales: [null, null, null],
      surface: { corners: Uint16Array.from({ length: count }, (_, vertex) => vertex), uvs: Float32Array.from(this.uvs), triangles: Uint16Array.from(this.triangles) },
      hiddenRuns: null, offSkin: null, underCloth: null, thumbUrl: null, loose,
      grown: { normals: Float32Array.from(this.normals), tints: Uint8Array.from(this.tints), strands: { along: Float32Array.from(this.along), strand: Float32Array.from(this.strand), home: new Float32Array(count * 3) }, cords: [] },
      material: { mode: 'mask', doubleSided: true, fur: true },
    };
  }
}

const channels = (hex: string): Vector => [1, 3, 5].map((digit) => Number.parseInt(hex.slice(digit, digit + 2), 16)) as Vector;
/** How much of an ear or a tail is its end, and how pale the hairs inside an ear are. */
const TIPS_REACH = 0.3;
const PALER = 0.6;
/** Where a tuft is said to be along what it grows on to be one of the pale ones. */
export const PALE = -1;

const hexOf = (colour: readonly number[]): string => `#${colour.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

type Furred = Pick<CharacterRecipe, 'fantasy' | 'hairColour'>;
export const EARS_FUR_ID = 'beast-ears-fur';
export const TAIL_FUR_ID = 'tail-fur';
/** What the fur of the ears or the tail is coloured by: its own colour or the hair's, that of its end, and as its roots the pale hairs inside an ear. */
export const furLook = ({ fantasy: { fur }, hairColour }: Furred, id: string): HairLook => {
  const colour = fur.colour ?? hairColour;
  const pale = hexOf(channels(colour).map((value, channel) => mix(value, [240, 228, 212][channel], PALER)));
  return { colour, dye: { ...PLAIN_DYE, roots: pale, rootsReach: 0, tips: id === EARS_FUR_ID ? fur.earTips : fur.tailTip, tipsReach: TIPS_REACH, melt: 0.25 } };
};
/** What the picture both wear is painted in: no hair of either is brighter. */
export const furPaint = (recipe: Furred): HairPainted => {
  const [ears, tail] = [EARS_FUR_ID, TAIL_FUR_ID].map((id) => furLook(recipe, id));
  const [one, other] = [ears.dye.tips, tail.dye.tips];
  const tips = one && other ? hexOf(channels(one).map((value, channel) => Math.max(value, channels(other)[channel]))) : one ?? other;
  return paintedFor({ ...ears, dye: { ...ears.dye, tips } });
};

/** The colour skin has on the whole: its own, or the one it was given. */
export const skinOnTheWhole = ({ skinTone, fantasy: { skin } }: Pick<CharacterRecipe, 'skinTone' | 'fantasy'>): Vector => {
  const own = [0, 1, 2].map((channel) => mix([205, 156, 130][channel], [78, 50, 38][channel], skinTone ** 0.8)) as Vector;
  const { colour, amount } = skin;
  return colour ? own.map((value, channel) => mix(value, channels(colour)[channel], amount)) as Vector : own;
};

/** Short fur as it is painted under the locks: `at` gives the colour, 0 to 255, for how far round and along it is, and how much fur there is (0 bare skin). */
export const underFur = (width: number, height: number, at: (round: number, share: number) => { colour: Vector; furred: number }): JewelleryPictures => {
  const [colour, surface, normal] = [0, 0, 0].map(() => new Uint8Array(width * height * 4).fill(255));
  const high = new Float32Array(width * height);
  const grain = (x: number, y: number): number => {
    const turn = ((x + 0.5) / width) * Math.PI * 2;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return 0.55 * noiseAt([c * 13, s * 13, (y / height) * 26], 61) + 0.45 * noiseAt([c * 26, s * 26, (y / height) * 44], 62);
  };
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) high[y * width + x] = grain(x, y);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const here = y * width + x;
    const { colour: own, furred } = at((x + 0.5) / width, (y + 0.5) / height);
    const light = mix(1, 0.42 + 0.75 * high[here], furred);
    colour.set(own.map((value) => Math.min(255, value * light)), here * 4);
    surface.set([255, 255 * mix(0.52, 0.86, furred), 0], here * 4);
    const across = high[y * width + ((x + 1) % width)] - high[y * width + ((x + width - 1) % width)];
    const [nx, ny, nz] = unit([-across * 2.2 * furred, 0, 1]);
    normal.set([128 + 127 * nx, 128 + 127 * ny, 128 + 127 * nz], here * 4);
  }
  return { width, height, colour, surface, normal };
};

/** The colour of fur, 0 to 255, for how far along an ear or a tail it is. */
export const furAlong = (look: HairLook): ((share: number) => Vector) => {
  const [own, tips] = [channels(look.colour), look.dye.tips ? channels(look.dye.tips) : null];
  return (share) => (tips ? own.map((value, channel) => mix(value, tips[channel], smooth(0.62, 0.8, share))) as Vector : own);
};

/** Hangs places on a chain's bones by how far along it they are: each between the two bones whose middles it is between, and the first of them on what holds the chain. `first` is the number of the chain's first bone. */
export const hungAlong = (shares: ArrayLike<number>, first: number | ((place: number) => number), count: number, holder: number, holds: number): Held => {
  const held: Held = { bones: new Uint8Array(shares.length * 4), weights: new Float32Array(shares.length * 4) };
  for (let place = 0; place < shares.length; place += 1) {
    const from = typeof first === 'number' ? first : first(place);
    const at = Math.min(count - 1, Math.max(0, shares[place] * count - 0.5));
    const bone = Math.min(count - 1, Math.floor(at));
    const next = bone + 1 < count ? smooth(0, 1, at - bone) : 0;
    const kept = smooth(holds, 0, shares[place]);
    held.bones.set([from + bone, from + Math.min(count - 1, bone + 1), holder, 0], place * 4);
    held.weights.set([(1 - next) * (1 - kept), next * (1 - kept), kept, 0], place * 4);
  }
  return held;
};

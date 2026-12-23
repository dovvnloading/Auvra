import { Matrix4, Quaternion, Vector3 } from 'three';
import { Swing, newHolder, type Holder } from '../../runtime/swing';
import type { Four, LooseBone, LooseChain, LooseSolid, SwingChain, SwingLife, SwingRig, Triple } from '../../runtime/swing';
import { fitItem, itemSkinWeights } from './fit';
import { threadedOn } from './beadwork';
import { looseJewels } from './jewellery';
import type { CharacterKit, KitItem, KitSurface } from './kit';
import { KIT_METRES, type CharacterSkeleton } from './skeleton';
import type { Held } from './stageBones';
import { dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * Finds what hangs loose on a character, long hair, coils that stand out and earrings, and hangs it on bones of its own,
 * which swing as runtime/swing.ts has them: here on the stage, and in the saved model wherever it is shown. Which bones
 * hold what is worked out once for each add-on, on the kit's plain body; where they are follows from the vertices they
 * hold, on any body.
 *
 * Lengths are the kit's decimetres. Angles go round an upright line, from behind (0) over its left.
 */

/** Hair that hangs down all round, or part of the way: chains side by side, each as long as what it holds. */
interface Curtain {
  kind: 'curtain';
  /** From how high up it hangs loose, behind and at the sides, and in front. */
  top: number;
  front?: number;
  chains: number;
  /** How far apart a chain's joints are, and the most bones it has. */
  spacing: number;
  most: number;
  /** Only pieces that reach below this are a part of it: a tail, not the hair it is tied from. */
  reaching?: number;
}

/** Hair that stands out from the head: a bone for each way it does. */
interface Puff { kind: 'puff'; ways: readonly Vector[]; /** How far from the scalp hair is wholly held by them. */ deep: number }

interface Manner { firm: number; damp: number; air: number }
type Loose = (Curtain | Puff) & Manner;

const ROUND: readonly Vector[] = [[0, 1, 0], [0.92, 0.35, 0], [-0.92, 0.35, 0], [0, 0.4, -0.92], [0.45, 0.7, 0.62], [-0.45, 0.7, 0.62], [0.6, -0.25, -0.75], [-0.6, -0.25, -0.75]];

/** How the kit's hair hangs, but for what is too short to. */
const HAIR: Readonly<Record<string, Loose>> = {
  'hair-long-straight': { kind: 'curtain', top: 7.05, chains: 9, spacing: 0.95, most: 6, firm: 0.5, damp: 2.2, air: 2.6 },
  'hair-ponytail': { kind: 'curtain', top: 7.85, chains: 1, spacing: 0.62, most: 5, reaching: 6.2, firm: 0.7, damp: 1.4, air: 1.6 },
  'hair-long-braid': { kind: 'curtain', top: 6.7, chains: 1, spacing: 0.85, most: 5, reaching: 5.5, firm: 0.35, damp: 1.4, air: 0.7 },
  'hair-straight-bob': { kind: 'curtain', top: 7.2, front: 7.7, chains: 10, spacing: 0.6, most: 2, firm: 1.7, damp: 3, air: 0.6 },
  'hair-bob-fringe': { kind: 'curtain', top: 7.2, front: 7.7, chains: 10, spacing: 0.6, most: 2, firm: 1.7, damp: 3, air: 0.6 },
  'hair-side-swept': { kind: 'curtain', top: 7.1, front: 7.7, chains: 8, spacing: 0.6, most: 1, firm: 2.2, damp: 4, air: 0.6 },
  'hair-curls': { kind: 'curtain', top: 7.5, front: 7.9, chains: 12, spacing: 0.75, most: 3, firm: 1.5, damp: 2.2, air: 0.7 },
  'hair-twists': { kind: 'curtain', top: 7.2, front: 7.9, chains: 12, spacing: 0.6, most: 3, firm: 1.9, damp: 2.4, air: 0.3 },
  'hair-short-locs': { kind: 'curtain', top: 7.4, front: 7.9, chains: 12, spacing: 0.6, most: 3, firm: 1.5, damp: 2, air: 0.3 },
  'hair-long-locs': { kind: 'curtain', top: 7.15, front: 7.7, chains: 12, spacing: 0.65, most: 4, firm: 1.3, damp: 4, air: 0.6 },
  'hair-box-braids': { kind: 'curtain', top: 7.15, front: 7.7, chains: 12, spacing: 0.65, most: 4, firm: 1.05, damp: 3.6, air: 0.6 },
  'hair-cornrows': { kind: 'curtain', top: 6.75, chains: 3, spacing: 0.6, most: 5, reaching: 6.3, firm: 0.6, damp: 1.4, air: 0.3 },
  'hair-short-afro': { kind: 'puff', ways: ROUND, deep: 0.5, firm: 4.6, damp: 6, air: 0.4 },
  'hair-afro': { kind: 'puff', ways: ROUND, deep: 0.75, firm: 3.4, damp: 5, air: 0.5 },
  'hair-big-afro': { kind: 'puff', ways: ROUND, deep: 1.1, firm: 2.6, damp: 4, air: 0.6 },
  'hair-high-top': { kind: 'puff', ways: [[0, 1, 0]], deep: 0.7, firm: 4.6, damp: 6, air: 0.3 },
  'hair-puff': { kind: 'puff', ways: [[0, 1, -0.12]], deep: 0.7, firm: 2.6, damp: 3.6, air: 0.5 },
  'hair-two-puffs': { kind: 'puff', ways: [[0.8, 0.75, -0.05], [-0.8, 0.75, -0.05]], deep: 0.5, firm: 2.8, damp: 3.6, air: 0.5 },
};

/** Hoops and drops: only their weight brings them back, and they rub in their holes. */
const JEWELS: Manner = { firm: 0, damp: 5.5, air: 0.15 };

/** Whether a style of hair swings. */
export const swingingHair = (id: string | null): boolean => id !== null && id in HAIR;

/** Where the bones of each kind of thing begin, after the kit's own, and how many there may be in all. */
const FIRST: Readonly<Partial<Record<KitItem['kind'], number>>> = { hair: 0, jewellery: 84 };
export const FIRST_EAR_BONE = 132;
export const FIRST_TAIL_BONE = 138;
export const MOST_SOFT_BONES = 145;

/** The middle of the head: hair hangs round an upright line through it, and stands out from it. */
const HEAD_MIDDLE: Vector = [0, 7.6, 0.35];
/** Less than this hanging down is not loose. */
const LEAST_HANGING = 0.3;
/** A piece of hair that hangs within so wide an angle is held as one, so it swings without going flat. */
const ONE_PIECE = 0.4;
/** The radius of the ball whose side an earring keeps to. */
const CHEEK_BALL = 6;
/** Hair keeps this far off the body. */
const OFF_BODY = 0.07;

const smooth = (from: number, to: number, value: number): number => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** A place that goes with some vertices: their middle, and how far from it. */
interface Spot { vertices: readonly number[]; off: Vector }

interface PlannedChain extends Manner {
  name: string;
  /** The kit bone it hangs from. */
  on: string;
  /** Where each of its bones begins, and where the last one ends. */
  spots: Spot[];
  /** Which solids it may meet, and how far off them it stays: null for as far as it is made, however far. */
  meets: readonly string[];
  off: number | null;
  /** What it does by itself. */
  life?: SwingLife;
}

/** What of an add-on is loose: its chains, the number of the first one's first bone, and what each vertex hangs on. */
export interface SoftPlan { chains: readonly PlannedChain[]; first: number; held: Held }

const middleOf = (vertices: readonly number[], positions: Float32Array): Vector => {
  const sum: Vector = [0, 0, 0];
  for (const vertex of vertices) for (let axis = 0; axis < 3; axis += 1) sum[axis] += positions[vertex * 3 + axis];
  return sum.map((value) => value / Math.max(1, vertices.length)) as Vector;
};
const spotAt = (vertices: readonly number[], positions: Float32Array, wanted: Vector): Spot => ({ vertices, off: minus(wanted, middleOf(vertices, positions)) });

/** A few of many, evenly picked: enough to say where they are. */
const some = (vertices: readonly number[], count = 48): number[] => (
  vertices.length <= count ? [...vertices] : Array.from({ length: count }, (_, at) => vertices[Math.floor((at / count) * vertices.length)])
);

/** For each vertex, the number of the piece it is joined to others in. */
const piecesOf = ({ corners, triangles }: KitSurface, count: number): Int32Array => {
  const joined = Int32Array.from({ length: count }, (_, vertex) => vertex);
  const first = (vertex: number): number => {
    let at = vertex;
    while (joined[at] !== at) {
      joined[at] = joined[joined[at]];
      at = joined[at];
    }
    return at;
  };
  for (let at = 0; at < triangles.length; at += 3) {
    const a = first(corners[triangles[at]]);
    joined[first(corners[triangles[at + 1]])] = a;
    joined[first(corners[triangles[at + 2]])] = first(a);
  }
  return joined.map((_, vertex) => first(vertex));
};

/** Hangs vertices on bones in place of what held them, by shares; what is left of each stays as it was. */
class Rehang {
  private readonly sums = new Map<number, number>();
  readonly held: Held;

  constructor(held: Held) {
    this.held = { bones: Uint8Array.from(held.bones), weights: Float32Array.from(held.weights) };
  }

  put(vertex: number, shares: readonly (readonly [bone: number, share: number])[], left: number): void {
    const { bones, weights } = this.held;
    const { sums } = this;
    sums.clear();
    if (left > 0) {
      for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
        if (weights[slot]) sums.set(bones[slot], (sums.get(bones[slot]) ?? 0) + weights[slot] * left);
      }
    }
    for (const [bone, share] of shares) if (share > 0) sums.set(bone, (sums.get(bone) ?? 0) + share);
    const strongest = [...sums].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const total = strongest.reduce((sum, [, share]) => sum + share, 0) || 1;
    for (let slot = 0; slot < 4; slot += 1) {
      bones[vertex * 4 + slot] = strongest[slot]?.[0] ?? 0;
      weights[vertex * 4 + slot] = (strongest[slot]?.[1] ?? 0) / total;
    }
  }
}

const TURN = Math.PI * 2;

const planCurtain = (item: KitItem, positions: Float32Array, plan: Curtain & Manner, before: Held, firstBone: number): { chains: PlannedChain[]; held: Held } => {
  const count = item.vertexCount;
  const angle = new Float32Array(count);
  const topAt = (at: number): number => plan.top + ((plan.front ?? plan.top) - plan.top) * smooth(1.9, 2.7, Math.abs(at));
  for (let vertex = 0; vertex < count; vertex += 1) angle[vertex] = Math.atan2(positions[vertex * 3] - HEAD_MIDDLE[0], HEAD_MIDDLE[2] - positions[vertex * 3 + 2]);
  const hanging = (vertex: number) => positions[vertex * 3 + 1] < topAt(angle[vertex]);

  // Each piece that is narrow where it hangs goes one way as a whole.
  const piece = piecesOf(item.surface, count);
  interface Piece { across: number; along: number; count: number; low: number; least: number; most: number; at: number }
  const pieces = new Map<number, Piece>();
  for (let vertex = 0; vertex < count; vertex += 1) {
    let whole = pieces.get(piece[vertex]);
    if (!whole) pieces.set(piece[vertex], whole = { across: 0, along: 0, count: 0, low: Infinity, least: Infinity, most: -Infinity, at: 0 });
    whole.low = Math.min(whole.low, positions[vertex * 3 + 1]);
    if (!hanging(vertex)) continue;
    whole.across += Math.sin(angle[vertex]);
    whole.along += Math.cos(angle[vertex]);
    whole.count += 1;
  }
  for (const whole of pieces.values()) whole.at = Math.atan2(whole.across, whole.along);
  const apart = (a: number, b: number): number => Math.abs(((a - b + Math.PI * 3) % TURN) - Math.PI);
  for (let vertex = 0; vertex < count; vertex += 1) if (hanging(vertex)) {
    const whole = pieces.get(piece[vertex])!;
    whole.most = Math.max(whole.most, apart(angle[vertex], whole.at));
  }
  const loose: number[] = [];
  const within = new Uint8Array(count);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const whole = pieces.get(piece[vertex])!;
    if (whole.low > (plan.reaching ?? Infinity)) continue;
    if (whole.count && whole.most < ONE_PIECE) angle[vertex] = whole.at;
    within[vertex] = 1;
    if (hanging(vertex)) loose.push(vertex);
  }
  if (!loose.length) return { chains: [], held: before };

  // Where round the body any of it hangs: all round, or all but its widest gap.
  const bins = new Uint32Array(48);
  for (const vertex of loose) bins[Math.min(47, Math.floor(((angle[vertex] + Math.PI) / TURN) * 48))] += 1;
  let gap = { from: 0, length: 0 };
  for (let from = 0; from < 48; from += 1) {
    let length = 0;
    while (length < 48 && !bins[(from + length) % 48]) length += 1;
    if (length > gap.length) gap = { from, length };
  }
  const round = plan.chains > 1 && gap.length < 6;
  const start = round ? -Math.PI : ((gap.from + gap.length) / 48) * TURN - Math.PI;
  const span = round ? TURN : ((48 - gap.length) / 48) * TURN;
  const placeOf = (vertex: number): number => ((((angle[vertex] - start) % TURN) + TURN) % TURN) / (span / plan.chains) - 0.5;

  const own = Array.from({ length: plan.chains }, (): number[] => []);
  for (const vertex of loose) own[((Math.round(placeOf(vertex)) % plan.chains) + plan.chains) % plan.chains].push(vertex);
  interface Hung { top: number; long: number; bones: number; first: number }
  const chains: PlannedChain[] = [];
  let next = firstBone;
  const hung = own.map((vertices, index): Hung | null => {
    const heights = vertices.map((vertex) => positions[vertex * 3 + 1]).sort((a, b) => a - b);
    if (vertices.length < 4) return null;
    const at = start + ((index + 0.5) * span) / plan.chains;
    const top = topAt(at > Math.PI ? at - TURN : at);
    const long = top - heights[Math.floor(heights.length * 0.03)];
    if (long < LEAST_HANGING) return null;
    const bones = Math.min(plan.most, Math.max(1, Math.round(long / plan.spacing)));
    const step = long / bones;
    const spots = Array.from({ length: bones + 1 }, (_, joint): Spot => {
      const height = top - step * joint;
      // Nearby ones, or if there are none the nearest.
      let near = vertices.filter((vertex) => Math.abs(positions[vertex * 3 + 1] - height) < step * 0.35);
      if (near.length < 3) near = [...vertices].sort((a, b) => Math.abs(positions[a * 3 + 1] - height) - Math.abs(positions[b * 3 + 1] - height)).slice(0, 12);
      const [x, , z] = middleOf(near, positions);
      return spotAt(some(near), positions, [x, height, z]);
    });
    const { firm, damp, air } = plan;
    chains.push({ name: '', on: 'Head', spots, firm, damp, air, meets: HAIR_MEETS, off: OFF_BODY });
    next += bones;
    return { top, long, bones, first: next - bones };
  });

  const hang = new Rehang(before);
  for (let vertex = 0; vertex < count; vertex += 1) {
    if (!within[vertex]) continue;
    const place = placeOf(vertex);
    const low = Math.floor(place);
    const beside = smooth(0, 1, place - low);
    const shares: [number, number][] = [];
    let left = 0;
    const sides = ([[low, 1 - beside], [low + 1, beside]] as const).map(([at, share]) => [round ? (at + plan.chains) % plan.chains : Math.min(plan.chains - 1, Math.max(0, at)), share] as const);
    const there = sides.reduce((sum, [at, share]) => sum + (hung[at] ? share : 0), 0);
    if (!there) continue;
    for (const [at, share] of sides) {
      const chain = hung[at];
      if (!chain) continue;
      // Each bone holds what is about its middle, and shares what is about its ends with the next.
      const along = ((chain.top - positions[vertex * 3 + 1]) / chain.long) * chain.bones - 0.5;
      const bone = Math.floor(along);
      const onward = smooth(0, 1, along - bone);
      for (const [which, part] of [[bone, 1 - onward], [bone + 1, onward]] as const) {
        const amount = (part * share) / there;
        if (which < 0) left += amount;
        else shares.push([chain.first + Math.min(chain.bones - 1, which), amount]);
      }
    }
    if (shares.length) hang.put(vertex, shares, left);
  }
  return { chains, held: hang.held };
};

/** How far the head's skin is from its middle, every way. */
class Skull {
  private readonly reach = new Float32Array(24 * 48);

  constructor(kit: CharacterKit) {
    const positions = kit.basePositions;
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
      const from = minus(readAt(positions, vertex * 3), HEAD_MIDDLE);
      const away = Math.hypot(...from);
      if (away > 1.6) continue;
      const bin = this.bin(unit(from));
      this.reach[bin] = Math.max(this.reach[bin], away);
    }
    // Where no vertex lies, as far as beside it.
    for (let pass = 0; pass < 6; pass += 1) {
      const known = Float32Array.from(this.reach);
      known.forEach((away, bin) => {
        if (away) return;
        const [row, column] = [Math.floor(bin / 48), bin % 48];
        const beside = [[row, (column + 1) % 48], [row, (column + 47) % 48], [Math.min(23, row + 1), column], [Math.max(0, row - 1), column]].map(([r, c]) => known[r * 48 + c]).filter(Boolean);
        if (beside.length) this.reach[bin] = beside.reduce((sum, value) => sum + value, 0) / beside.length;
      });
    }
  }

  private bin([x, y, z]: Vector): number {
    const row = Math.min(23, Math.floor((Math.acos(Math.min(1, Math.max(-1, y))) / Math.PI) * 24));
    return row * 48 + (Math.floor(((Math.atan2(x, z) + Math.PI) / TURN) * 48) % 48);
  }

  at(way: Vector): number {
    return this.reach[this.bin(way)];
  }
}

const planPuff = (kit: CharacterKit, item: KitItem, positions: Float32Array, plan: Puff & Manner, before: Held, firstBone: number): { chains: PlannedChain[]; held: Held } => {
  const skull = new Skull(kit);
  const ways = plan.ways.map(unit);
  const out = new Float32Array(item.vertexCount);
  const farthest = ways.map(() => 0);
  const near = ways.map((): number[] => []);
  const hang = new Rehang(before);
  for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
    const from = minus(readAt(positions, vertex * 3), HEAD_MIDDLE);
    const away = Math.hypot(...from);
    const way = unit(from);
    out[vertex] = Math.max(0, away - skull.at(way));
    const facing = ways.map((other) => Math.max(0, dot(way, other)));
    facing.forEach((same, index) => {
      if (same < 0.94) return;
      near[index].push(vertex);
      farthest[index] = Math.max(farthest[index], out[vertex]);
    });
    const held = smooth(0.08, plan.deep, out[vertex]) * 0.9;
    // With one or two puffs all that stands out is of the nearest; hair all round is shared by the ways it lies between.
    const powers = facing.map((same) => (ways.length < 3 ? Number(same === Math.max(...facing)) : same ** 8));
    const total = powers.reduce((sum, value) => sum + value, 0);
    if (held > 0.004 && total > 0) hang.put(vertex, powers.map((power, index) => [firstBone + index, (power / total) * held]), 1 - held);
  }
  const { firm, damp, air } = plan;
  const chains = ways.map((way, index): PlannedChain => {
    const from = skull.at(way);
    const vertices = near[index].length ? some(near[index]) : [0];
    return {
      name: '', on: 'Head', firm, damp, air, meets: [], off: null,
      spots: [from, from + Math.max(0.3, farthest[index] * 0.8)].map((away) => spotAt(vertices, positions, plus(HEAD_MIDDLE, way, away))),
    };
  });
  return { chains, held: hang.held };
};

const HAIR_MEETS = ['Head', 'Neck', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'Spine2', 'Spine1', 'Spine', 'Hips'] as const;

const makePlan = (kit: CharacterKit, item: KitItem): SoftPlan | null => {
  const first = kit.bones.length + (FIRST[item.kind] ?? 0);
  const before = () => itemSkinWeights(kit, item);
  if (item.kind === 'jewellery') {
    const pieces = looseJewels(item);
    if (!pieces.length) return null;
    const positions = fitItem(item, kit.basePositions);
    const hang = new Rehang(before());
    let next = first;
    const chains = pieces.flatMap(({ id, from, to, places }): PlannedChain[] => {
      const bones = places.length - 1;
      if (next + bones > kit.bones.length + MOST_SOFT_BONES) return [];
      for (let vertex = from; vertex < to; vertex += 1) {
        const height = positions[vertex * 3 + 1] - positions[from * 3 + 1];
        let bone = 0;
        while (bone < bones - 1 && height < places[bone + 1][1]) bone += 1;
        hang.put(vertex, [[next + bone, 1]], 0);
      }
      next += bones;
      return [{ name: `Earring ${id}`, on: 'Head', ...JEWELS, meets: ['Neck', 'LeftShoulder', 'RightShoulder', positions[from * 3] > 0 ? 'LeftCheek' : 'RightCheek'], off: 0.02, spots: places.map((off) => ({ vertices: [from], off: [...off] })) }];
    });
    return chains.length ? { chains, first, held: hang.held } : null;
  }
  const loose = item.kind === 'hair' ? HAIR[item.id] : undefined;
  if (!loose) return null;
  const positions = fitItem(item, kit.basePositions);
  const { chains, held } = loose.kind === 'puff'
    ? planPuff(kit, item, positions, loose, before(), first)
    : planCurtain(item, positions, loose, before(), first);
  if (!chains.length) return null;
  chains.forEach((chain, index) => { chain.name = `Hair ${index + 1}`; });
  return { chains, first, held };
};

const plans = new WeakMap<KitItem, SoftPlan | null>();

/** What of an add-on is loose, or null for nothing. */
export const softPlan = (kit: CharacterKit, item: KitItem): SoftPlan | null => {
  let plan = item.loose ?? plans.get(item);
  if (plan === undefined) plans.set(item, plan = makePlan(kit, item));
  return plan;
};

/** What is worn in hair goes where the cord it is on does, each piece of it whole. */
const heldInHair = (kit: CharacterKit, item: KitItem, { hair, threaded }: NonNullable<ReturnType<typeof threadedOn>>): Held => {
  const by = heldOf(kit, hair);
  const held: Held = { bones: new Uint8Array(item.vertexCount * 4), weights: new Float32Array(item.vertexCount * 4) };
  for (const { from, to, cord, ring, share } of threaded) {
    const sums = new Map<number, number>();
    for (const [at, part] of [[ring, 1 - share], [ring + 1, share]]) {
      const first = (cord.first + at * cord.sides) * 4;
      for (let slot = first; slot < first + cord.sides * 4; slot += 1) if (by.weights[slot]) sums.set(by.bones[slot], (sums.get(by.bones[slot]) ?? 0) + by.weights[slot] * part);
    }
    const strongest = [...sums].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const total = strongest.reduce((sum, [, weight]) => sum + weight, 0) || 1;
    for (let vertex = from; vertex < to; vertex += 1) strongest.forEach(([bone, weight], slot) => {
      held.bones[vertex * 4 + slot] = bone;
      held.weights[vertex * 4 + slot] = weight / total;
    });
  }
  return held;
};

/** What each vertex of an add-on hangs on: the kit's bones, and its own where it is loose. */
export const heldOf = (kit: CharacterKit, item: KitItem): Held => {
  const threaded = threadedOn(item);
  return threaded ? heldInHair(kit, item, threaded) : softPlan(kit, item)?.held ?? itemSkinWeights(kit, item);
};

/** A part of the body nothing goes into, on a body standing as made: everything nearer than `radius` to a line. It goes by the name of its bone, but for the cheeks. */
interface Solid { bone: string; from: Vector; to: Vector; radius: number }

/** The body's solids, from its skin: rounds about the neck, shoulders and limbs, and the head and trunk as wide and as deep as they are. */
const solidsOf = (kit: CharacterKit, positions: Float32Array, { joints }: CharacterSkeleton): Map<string, Solid> => {
  const place = (name: string): Vector => joints.find((joint) => joint.name === name)!.position.map((value) => value / KIT_METRES) as Vector;
  const own = new Map<string, number[]>();
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
    for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
      if (kit.weightValues[slot] < 140) continue;
      const { name } = kit.bones[kit.weightBones[slot]];
      const list = own.get(name);
      if (list) list.push(vertex);
      else own.set(name, [vertex]);
    }
  }
  const out = new Map<string, Solid>();
  const about = (bone: string, from: Vector, to: Vector) => {
    const line = minus(to, from);
    const long = dot(line, line);
    const reaches = (own.get(bone) ?? []).flatMap((vertex) => {
      const at = minus(readAt(positions, vertex * 3), from);
      const along = dot(at, line) / long;
      return along < 0 || along > 1 ? [] : [Math.hypot(...plus(at, line, -along))];
    }).sort((a, b) => a - b);
    if (reaches.length) out.set(bone, { bone, from, to, radius: reaches[Math.floor(reaches.length * 0.6)] });
  };
  /** As wide and as deep as the skin is within a height. */
  const slab = (bone: string, low: number, high: number, along: 0 | 2) => {
    const across = along === 0 ? 2 : 0;
    const span = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
    for (const vertex of own.get(bone) ?? []) {
      const height = positions[vertex * 3 + 1];
      if (height < low || height > high) continue;
      for (let axis = 0; axis < 3; axis += 1) {
        span[axis][0] = Math.min(span[axis][0], positions[vertex * 3 + axis]);
        span[axis][1] = Math.max(span[axis][1], positions[vertex * 3 + axis]);
      }
    }
    if (!Number.isFinite(span[0][0])) return;
    const radius = ((span[across][1] - span[across][0]) / 2) * 0.94;
    const middle = span.map(([from, to]) => (from + to) / 2) as Vector;
    const half = Math.max(0, (span[along][1] - span[along][0]) / 2 - radius);
    const reach: Vector = [0, 0, 0];
    reach[along] = half;
    out.set(bone, { bone, from: minus(middle, reach), to: plus(middle, reach, 1), radius });
  };
  const [neck, head] = [place('Neck'), place('Head')];
  // An earring swings along the cheek, not into it: past a wall, which is the side of a very large ball.
  for (const [cheek, side] of [['LeftCheek', 1], ['RightCheek', -1]] as const) {
    const middle: Vector = [head[0] - side * CHEEK_BALL, head[1], head[2]];
    out.set(cheek, { bone: 'Head', from: middle, to: middle, radius: CHEEK_BALL + 1 });
  }
  slab('Head', head[1] + 0.5, head[1] + 1.7, 2);
  about('Neck', neck, plus(neck, minus(head, neck), 1.25));
  for (const [bone, over] of [['Spine2', 0.75], ['Spine1', 0.7], ['Spine', 0.6], ['Hips', 0.6]] as const) {
    // Between a bone's joint and the next: the trunk about its middle.
    const next = { Spine2: 'Neck', Spine1: 'Spine2', Spine: 'Spine1', Hips: 'Spine' }[bone];
    const middle = (place(bone)[1] + place(next)[1]) / 2;
    slab(bone, middle - over, middle + over, 0);
  }
  for (const side of ['Left', 'Right']) {
    about(`${side}Shoulder`, place(`${side}Shoulder`), place(`${side}Arm`));
    about(`${side}Arm`, place(`${side}Arm`), place(`${side}ForeArm`));
    about(`${side}UpLeg`, place(`${side}UpLeg`), place(`${side}Leg`));
  }
  return out;
};

/** How far a place is from a solid's line. */
const farFrom = ({ from, to }: Solid, place: Vector): number => {
  const line = minus(to, from);
  const long = dot(line, line);
  const at = minus(place, from);
  return Math.hypot(...plus(at, line, long > 0 ? -Math.min(1, Math.max(0, dot(at, line) / long)) : 0));
};

/** Everything loose on a character as it is shaped: its chains as they stand, and all that swinging them takes, in metres. */
export interface SoftParts {
  chains: readonly { name: string; on: string; /** The number of its first bone, after the kit's. */ first: number; /** Where its bones begin, and the last ends. */ places: readonly Vector[] }[];
  /** What holds them or is in their way, by joint name: the holders the chains and solids below name by number. */
  holders: readonly string[];
  loose: readonly LooseChain[];
  solids: readonly LooseSolid[];
}

/** What is loose of what a character wears, each add-on with its vertices as it stands, or null for nothing. `sway` is how much its hair swings: 0 hardly, 0.5 as it would, 1 twice that. */
export const softParts = (kit: CharacterKit, worn: readonly { item: KitItem; positions: Float32Array }[], body: Float32Array, skeleton: CharacterSkeleton, sway = 0.5): SoftParts | null => {
  const calm = Math.max(0, 1 - sway * 2);
  const lively = Math.max(1, sway * 2);
  const planned = worn.flatMap(({ item, positions }) => {
    const plan = softPlan(kit, item);
    let next = plan?.first ?? 0;
    return (plan?.chains ?? []).map((chain) => {
      const first = next;
      next += chain.spots.length - 1;
      const own = item.kind === 'hair' ? { firm: chain.firm / lively + 8 * calm ** 2, damp: chain.damp / lively + 14 * calm } : {};
      return { ...chain, ...own, first, places: chain.spots.map(({ vertices, off }) => plus(middleOf(vertices, positions), off, 1)) };
    });
  });
  if (!planned.length) return null;
  const met = [...solidsOf(kit, body, skeleton)].filter(([name]) => planned.some(({ meets }) => meets.includes(name)));
  const solids = met.map(([, solid]) => solid);
  const holders = [...new Set([...planned.map(({ on }) => on), ...solids.map(({ bone }) => bone)])];
  const standing = holders.map((name) => skeleton.joints.find((joint) => joint.name === name)!);
  /** A place, or a way, in the space of a joint that stands as made. */
  const inside = (holder: number, place: Vector, isWay = false): Triple => {
    const { position, rotation } = standing[holder];
    const at = new Vector3(...place);
    if (!isWay) at.multiplyScalar(KIT_METRES).sub(new Vector3(...position));
    return at.applyQuaternion(new Quaternion(...rotation).invert()).toArray();
  };
  return {
    holders,
    chains: planned.map(({ name, on, first, places }) => ({ name, on, first, places })),
    solids: solids.map(({ bone, from, to, radius }): LooseSolid => {
      const holder = holders.indexOf(bone);
      return { holder, from: inside(holder, from), to: inside(holder, to), radius: radius * KIT_METRES };
    }),
    loose: planned.map(({ on, places, firm, damp, air, meets, off, life }): LooseChain => {
      const holder = holders.indexOf(on);
      const upright = new Quaternion(...standing[holder].rotation).invert();
      return {
        holder,
        firm,
        damp,
        air,
        ...(life ? { life: { ...life, side: inside(holder, [...life.side], true) } } : {}),
        down: inside(holder, [0, -1, 0], true),
        end: minus(places[places.length - 1], places[places.length - 2]).map((value) => value * KIT_METRES) as Vector,
        bones: places.slice(0, -1).map((place, index): LooseBone => (index
          ? { at: minus(place, places[index - 1]).map((value) => value * KIT_METRES) as Vector, turn: [0, 0, 0, 1] }
          : { at: inside(holder, place), turn: upright.toArray() as unknown as Four })),
        solids: met.flatMap(([name, solid], index) => {
          if (!meets.includes(name)) return [];
          const reach = places.slice(1).map((place) => {
            const away = farFrom(solid, place);
            return (off === null ? (away < solid.radius + 1 ? away * 0.995 : solid.radius) : Math.min(solid.radius + off, away * 0.995)) * KIT_METRES;
          });
          return [{ solid: index, reach }];
        }),
      };
    }),
  };
};

/** Held still in its time, a character can still be moved: what is loose goes with it, by as good as no time, in seconds. */
const LEAST_PASSED = 1 / 240;

/** Swings what is loose on a character as its bones are moved: moves are twelve numbers a bone, as BentBones has them. */
export class SoftSwing {
  readonly swing: Swing;
  private readonly holders: readonly Holder[];
  /** What holds them, among the character's joints and the kit's bones. */
  private readonly joints: readonly number[];
  private readonly bones: readonly number[];
  private readonly skeleton: CharacterSkeleton;
  readonly parts: SoftParts;
  private settled = false;

  constructor(kit: CharacterKit, skeleton: CharacterSkeleton, parts: SoftParts) {
    this.skeleton = skeleton;
    this.parts = parts;
    this.swing = new Swing(parts.loose, parts.solids, parts.holders.length);
    this.holders = parts.holders.map(newHolder);
    this.joints = parts.holders.map((name) => skeleton.joints.findIndex((joint) => joint.name === name));
    this.bones = parts.holders.map((name) => kit.bones.findIndex((bone) => bone.name === name));
  }

  /**
   * Goes on by the seconds that have passed while the character went ahead at a pace, in metres a second, or if none have
   * lets everything hang at rest; then writes the loose bones' moves after the others in `moves`. `turns` is how far each
   * joint is turned from how it was made, and `lift` how far up all of it is, in metres.
   */
  go(moves: Float32Array, turns: readonly Quaternion[] | null, lift: number, passed?: { seconds: number; pace: number }): void {
    const { parts, swing } = this;
    this.holders.forEach(({ at, turn }, index) => {
      const { position: [x, y, z], rotation } = this.skeleton.joints[this.joints[index]];
      const [a, b, c, d, e, f, g, h, i, j, k, l] = moves.subarray(this.bones[index] * 12, this.bones[index] * 12 + 12);
      at.set(a * x + b * y + c * z + d * KIT_METRES, e * x + f * y + g * z + h * KIT_METRES + lift, i * x + j * y + k * z + l * KIT_METRES);
      turn.set(...rotation);
      if (turns) turn.premultiply(turns[this.joints[index]]);
    });
    // It goes ahead where it stands: the air comes to meet it instead.
    if (passed && this.settled) swing.update(Math.max(passed.seconds, LEAST_PASSED), this.holders, (_x, _y, _z, out) => Object.assign(out, { x: 0, y: 0, z: -passed.pace }), passed.seconds > 0);
    else swing.settle(this.holders);
    this.settled = true;
    const matrix = new Matrix4();
    const from = new Vector3();
    parts.chains.forEach(({ first, places }, chain) => {
      for (let bone = 0; bone + 1 < places.length; bone += 1) {
        const { at, turn } = swing.boneAt(chain, bone);
        const { elements } = matrix.makeRotationFromQuaternion(turn);
        from.set(...places[bone]).applyQuaternion(turn);
        const row = (first + bone) * 12;
        for (let axis = 0; axis < 3; axis += 1) {
          for (let column = 0; column < 3; column += 1) moves[row + axis * 4 + column] = elements[column * 4 + axis];
          moves[row + axis * 4 + 3] = (at.getComponent(axis) - (axis === 1 ? lift : 0)) / KIT_METRES - from.getComponent(axis);
        }
      }
    });
  }
}

/** The swing as a model carries it, its loose bones named as `nameOf` has them. */
export const swingRig = ({ holders, loose, solids }: SoftParts, nameOf: (chain: number, bone: number) => string): SwingRig => {
  const short = (value: number): number => Number(value.toPrecision(5));
  const triple = (value: Triple): Triple => [short(value[0]), short(value[1]), short(value[2])];
  return {
    version: 1,
    solids: solids.map(({ holder, from, to, radius }) => ({ bone: holders[holder], from: triple(from), to: triple(to), radius: short(radius) })),
    chains: loose.map(({ bones, end, down, firm, damp, air, solids: met, life }, index): SwingChain => ({
      bones: bones.map(({ at, turn: [x, y, z, w] }, bone) => ({ name: nameOf(index, bone), at: triple(at), turn: [short(x), short(y), short(z), short(w)] })),
      end: triple(end), down: triple(down), firm: short(firm), damp: short(damp), air: short(air),
      solids: met.map(({ solid, reach }) => ({ solid, reach: reach.map(short) })),
      ...(life ? { life: { ...life, side: triple(life.side) } } : {}),
    })),
  };
};

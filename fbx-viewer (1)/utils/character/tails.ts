import type { FantasyPattern, FantasyTail, TailKind } from './fantasy';
import { channelsOf } from './horns';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { Pelt, TAIL_FUR_ID, chances, furAlong, furLook, hungAlong, skinOnTheWhole, underFur } from './pelt';
import type { CharacterRecipe } from './recipe';
import { mix, noiseAt, smooth } from './scalp';
import { FIRST_TAIL_BONE, type SoftPlan } from './softParts';
import { Swept, grownItem, nearestVertex } from './swept';
import { plus, readAt, unit, type Vector } from './vectors';

/**
 * Tails: a line that leaves the back over the hips and bends up and down as its kind does, a skin round it, and on most of
 * them fur. Its bones swing with the body and sway by themselves (runtime/swing.ts). Lengths are the kit's decimetres.
 */

/** A value along a tail, from its values at some shares of its length, going smoothly from each to the next. */
const along = (...at: readonly (readonly [share: number, value: number])[]) => (share: number): number => {
  const next = at.findIndex(([place]) => place >= share);
  if (next <= 0) return at[next < 0 ? at.length - 1 : 0][1];
  const [[from, one], [to, other]] = [at[next - 1], at[next]];
  return mix(one, other, smooth(from, to, share));
};

interface TailStyle {
  id: TailKind;
  label: string;
  long: number;
  /** Which way it goes, in degrees: 0 straight back, -90 down, 90 up. */
  pitch: (share: number) => number;
  /** How far from its middle its skin is, and how far of its length there is any. */
  core: (share: number) => number;
  coreTo?: number;
  /** How far its fur stands from its middle, past its end too: its outline. */
  outer?: (share: number) => number;
  fur?: { long: number; wide: number; count: number; /** Where along the tail it grows: from 0 to 1 for a chance from 0 to 1. */ grows?: (chance: number) => number; rows: number; /** How far round it a lock wanders on its way, in turns. */ loose?: number };
  /** Of its skin at a place: how much wider and higher it is, `top` being 1 at its upper side. */
  shaped?: (share: number, top: number) => readonly [wide: number, high: number];
  scaly?: boolean;
  swing: { firm: number; damp: number; air: number };
  /** How far each of its bones sways, in radians, in how many seconds there and back, and how much later each is than the one before. */
  sway: readonly [by: number, every: number, lag: number];
}

const TAILS: readonly TailStyle[] = [
  {
    id: 'cat', label: 'Cat', long: 8.4, pitch: along([0, -20], [0.14, -72], [0.5, -80], [0.78, -8], [1, 62]),
    core: along([0, 0.2], [0.1, 0.17], [0.9, 0.12], [1, 0.05]), outer: along([0, 0.22], [0.1, 0.24], [0.85, 0.2], [0.98, 0.13], [1.03, 0]),
    fur: { long: 0.42, wide: 0.12, count: 1500, rows: 3 }, swing: { firm: 1.5, damp: 3.2, air: 0.4 }, sway: [0.13, 3.6, 0.13],
  },
  {
    id: 'fox', label: 'Fox', long: 7.2, pitch: along([0, -22], [0.25, -60], [0.6, -46], [1, 2]),
    core: along([0, 0.2], [0.3, 0.24], [0.9, 0.12], [1, 0.05]), outer: along([0, 0.24], [0.16, 0.46], [0.48, 0.82], [0.74, 0.9], [0.95, 0.62], [1.08, 0.3], [1.16, 0]),
    fur: { long: 1.25, wide: 0.26, count: 1700, rows: 5 }, swing: { firm: 1.2, damp: 3, air: 0.7 }, sway: [0.075, 4.4, 0.1],
  },
  {
    id: 'wolf', label: 'Wolf', long: 6, pitch: along([0, -26], [0.22, -72], [0.7, -70], [1, -48]),
    core: along([0, 0.2], [0.3, 0.2], [0.9, 0.12], [1, 0.05]), outer: along([0, 0.24], [0.2, 0.42], [0.6, 0.56], [0.88, 0.38], [1.1, 0]),
    fur: { long: 1.05, wide: 0.24, count: 1300, rows: 4 }, swing: { firm: 1.4, damp: 3.2, air: 0.6 }, sway: [0.07, 2.9, 0.09],
  },
  {
    id: 'lion', label: 'Lion', long: 8.6, pitch: along([0, -22], [0.16, -80], [0.62, -78], [0.86, -10], [1, 28]),
    core: along([0, 0.2], [0.12, 0.13], [0.9, 0.085], [1, 0.05]), outer: along([0, 0.22], [0.12, 0.17], [0.82, 0.125], [0.93, 0.4], [1, 0.34], [1.12, 0]),
    // A third of it makes the tassel.
    fur: { long: 0.4, wide: 0.12, count: 1500, rows: 3, grows: (chance) => (chance < 0.62 ? (chance / 0.62) * 0.84 : mix(0.84, 0.985, (chance - 0.62) / 0.38)) },
    swing: { firm: 1.4, damp: 3, air: 0.4 }, sway: [0.11, 4, 0.12],
  },
  {
    id: 'horse', label: 'Horse', long: 7.6, pitch: along([0, 6], [0.1, -52], [0.22, -84], [1, -89]),
    core: along([0, 0.24], [0.16, 0.16], [0.26, 0.04]), coreTo: 0.26, outer: along([0, 0.28], [0.12, 0.36], [0.4, 0.52], [0.8, 0.46], [1.05, 0.12]),
    fur: { long: 6.2, wide: 0.24, count: 760, rows: 11, loose: 0.16, grows: (chance) => 0.24 * chance }, swing: { firm: 0.7, damp: 1.9, air: 1 }, sway: [0.03, 3.8, 0.08],
  },
  {
    id: 'rabbit', label: 'Rabbit', long: 0.95, pitch: along([0, -14], [1, 34]),
    core: along([0, 0.2], [0.5, 0.24], [1, 0.08]), outer: along([0, 0.34], [0.35, 0.62], [0.7, 0.6], [1.1, 0.34], [1.35, 0]),
    fur: { long: 0.5, wide: 0.22, count: 460, rows: 3 }, swing: { firm: 3.4, damp: 6, air: 0.4 }, sway: [0.12, 5.2, 0],
  },
  {
    id: 'lizard', label: 'Lizard', long: 10.4, pitch: along([0, -34], [0.24, -62], [0.52, -52], [0.8, -10], [1, 16]),
    core: (share) => 0.54 * (1 - share) ** 0.86 + 0.02, scaly: true,
    // Plates stand up along its back, smaller and smaller.
    shaped: (share, top) => {
      const at = share * 30 * (1 + 0.6 * share);
      const plate = (at - Math.floor(at)) ** 1.6 * smooth(1, 0.9, at - Math.floor(at));
      return [1, 1 + 0.42 * Math.max(0, top) ** 10 * plate * smooth(0.96, 0.8, share) * smooth(0.01, 0.06, share)];
    },
    swing: { firm: 1.7, damp: 4, air: 0.2 }, sway: [0.045, 5.4, 0.11],
  },
  {
    id: 'imp', label: 'Imp', long: 8.8, pitch: along([0, -18], [0.14, -76], [0.5, -84], [0.78, 4], [0.93, 72], [1, 84]),
    core: along([0, 0.24], [0.08, 0.15], [0.86, 0.07], [0.895, 0.065], [1, 0.065]),
    // A flat head like a spade's, with a barb to either side.
    shaped: (share) => {
      const at = (share - 0.9) / 0.1;
      return at <= 0 ? [1, 1] : [mix(1, 6.4, smooth(0, 0.16, at)) * (1 - at) ** 0.72 + 0.1, mix(1, 0.2, smooth(0.2, 1, at))];
    },
    swing: { firm: 1.4, damp: 2.8, air: 0.2 }, sway: [0.14, 3.1, 0.14],
  },
];

export const TAIL_CHOICES: readonly { id: TailKind; label: string }[] = TAILS;
export const tailNamed = (kind: TailKind | null): TailStyle | null => TAILS.find(({ id }) => id === kind) ?? null;

export const TAIL_ID = 'tail';
/** Where it leaves the kit's own body, and how far in it starts. */
const ROOT: Vector = [0, 0.66, -0.78];
const SUNK = 0.24;
/** How high that is over the soles of the kit's own body. */
const HIGH = 8.83;
export const TAIL_BONES = 7;
const [ROWS, SIDES] = [150, 20];
const TURN = Math.PI * 2;

/** Where a tail's middle is at a share of its length, and which ways are up and to the left there. */
interface TailPlace { at: Vector; way: Vector; up: Vector }

const lineOf = (style: TailStyle, { lift, curl }: FantasyTail, long: number): ((share: number) => TailPlace) => {
  const steps = 200;
  const places: TailPlace[] = [];
  let at: Vector = [0, 0, SUNK];
  for (let step = 0; step <= steps; step += 1) {
    const share = step / steps;
    const usual = style.pitch(share);
    const degrees = usual + lift * mix(74, 34, share) * smooth(-0.02, 0.1, share) + (curl - 0.5) * 300 * Math.max(0, share - 0.15) ** 1.5;
    // However low it is held, it leaves the body and hangs behind it.
    const pitch = (Math.max(degrees, Math.min(usual, mix(-28, -87, smooth(0.02, 0.2, share)))) * Math.PI) / 180;
    const way: Vector = [0, Math.sin(pitch), -Math.cos(pitch)];
    places.push({ at, way, up: [0, Math.cos(pitch), Math.sin(pitch)] });
    at = plus(at, way, long / steps);
  }
  return (share) => {
    if (share >= 1) return { ...places[steps], at: plus(places[steps].at, places[steps].way, (share - 1) * long) };
    const place = Math.max(0, share) * steps;
    const [one, other] = [places[Math.floor(place)], places[Math.min(steps, Math.floor(place) + 1)]];
    const by = place - Math.floor(place);
    const between = (a: Vector, b: Vector): Vector => a.map((value, axis) => mix(value, b[axis], by)) as Vector;
    return { at: between(one.at, other.at), way: unit(between(one.way, other.way)), up: unit(between(one.up, other.up)) };
  };
};

/** Patterns of the skin that a furred tail has as rings. */
const RINGED: readonly (FantasyPattern['kind'])[] = ['stripes', 'spots', 'rosettes'];
/** How much of a ring there is at a share of a tail's length: narrow near the body, broad at its end. */
const ringed = (share: number, uneven: number): number => {
  const at = share ** 1.15 * 9 + uneven * 0.35;
  return smooth(0.42, 0.6, 0.5 + 0.5 * Math.cos(at * TURN) - 0.1) * smooth(0.1, 0.25, share);
};
const ringsOf = ({ pattern }: CharacterRecipe['fantasy']): Vector | null => (RINGED.includes(pattern.kind) && pattern.amount ? channelsOf(pattern.colour) : null);

const made = new WeakMap<CharacterKit, { key: string; items: readonly KitItem[] }>();

/** The tail a character has as add-ons, its fur last, on a body whose kit vertices are at `positions`. The same are given again while nothing about them changes. */
export const tailOn = (kit: CharacterKit, recipe: CharacterRecipe, positions: Float32Array): readonly KitItem[] => {
  const { tail } = recipe.fantasy;
  const style = tailNamed(tail.kind);
  if (!style) return [];
  const root = nearestVertex(kit, ROOT);
  const from = plus(readAt(positions, root * 3), [ROOT[0] - kit.basePositions[root * 3], ROOT[1] - kit.basePositions[root * 3 + 1], ROOT[2] - kit.basePositions[root * 3 + 2]], 1);
  let lowest = Infinity;
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) lowest = Math.min(lowest, positions[vertex * 3 + 1]);
  const tall = (from[1] - lowest) / HIGH;
  const rings = ringsOf(recipe.fantasy);
  const look = furLook(recipe, TAIL_FUR_ID);
  const key = JSON.stringify([tail, from.map((value) => Math.round(value * 1e4)), tall.toFixed(4), style.fur && rings ? [rings, look.colour] : null]);
  const before = made.get(kit);
  if (before?.key === key) return before.items;

  const size = mix(0.45, 1.55, tail.size) * tall;
  const thick = mix(0.55, 1.45, tail.thick) * tall * Math.sqrt(mix(0.45, 1.55, tail.size));
  const long = style.long * size + SUNK;
  const line = lineOf(style, tail, long);
  const placed = (share: number, round: number, reach: number, [wide, high]: readonly [number, number] = [1, 1]): Vector => {
    const { at, up } = line(share);
    const turn = round * TURN;
    return plus(plus(plus(from, at), up, Math.cos(turn) * reach * high), [1, 0, 0], Math.sin(turn) * reach * wide);
  };
  const swept = new Swept();
  const to = style.coreTo ?? 1;
  swept.tube(Array.from({ length: ROWS }, (_, row) => Array.from({ length: SIDES }, (_side, step) => {
    const share = (row / ROWS) * to;
    const top = Math.cos((step / SIDES) * TURN);
    return placed(share, step / SIDES, style.core(share) * thick * (style.fur ? 0.9 : 1), style.shaped?.(share, top));
  })), (round, ring) => [round, Math.max(0, ring) / ROWS], plus(from, line(to).at));
  const shares = Array.from({ length: swept.count }, (_, vertex) => Math.min(1, Math.floor(vertex / SIDES) / ROWS) * to);
  const first = kit.bones.length + FIRST_TAIL_BONE;
  const hips = kit.bones.findIndex(({ name }) => name === 'Hips');
  const held = (list: ArrayLike<number>) => hungAlong(list, first, TAIL_BONES, hips, 0.09);
  const core = grownItem(TAIL_ID, 'part', 'Tail', swept, () => root, positions);
  const [by, every, lag] = style.sway;
  const loose: SoftPlan = {
    first, held: held(shares),
    chains: [{
      name: 'Tail', on: 'Hips', ...style.swing, meets: ['Hips', 'LeftUpLeg', 'RightUpLeg'], off: null,
      spots: Array.from({ length: TAIL_BONES + 1 }, (_, bone) => ({ vertices: [0], off: plus(plus(from, line(bone / TAIL_BONES).at), readAt(swept.places, 0), -1) })),
      life: { side: [1, 0, 0], by, every, lag },
    }],
  };
  const items: KitItem[] = [{ ...core, loose }];

  const { fur, outer } = style;
  if (fur && outer) {
    const pelt = new Pelt();
    const own = channelsOf(look.colour);
    const ring: Vector | null = rings && own.map((value, channel) => Math.min(1, ((rings[channel] + 2) / (value + 2)) ** 2.2)) as Vector;
    const length = fur.long * Math.sqrt(size * thick);
    for (let tuft = 0; tuft < fur.count; tuft += 1) {
      const [one, two, three, four] = chances(tuft, 71);
      const [five, six] = chances(tuft, 72);
      const start = 0.012 + (fur.grows ?? ((chance: number) => chance))((tuft + one) / fur.count) * 0.985;
      const round = strandRound(tuft) + 0.03 * (two - 0.5);
      const reach = mix(0.7, 1.15, three) * (length / long);
      const stands = mix(0.5, 1.06, four ** 0.6);
      const rows = Array.from({ length: fur.rows }, (_, row) => row / (fur.rows - 1));
      const shareAt = rows.map((down) => start + reach * down);
      const wander = (fur.loose ?? 0.05) * (five - 0.5);
      pelt.add({
        line: rows.map((down, row) => {
          const share = shareAt[row];
          const skin = share < to ? style.core(share) : 0;
          return placed(share, round + wander * down, mix(skin * 0.86, Math.max(skin * 0.9, outer(share) * stands), 1 - (1 - down) ** 1.7) * thick);
        }),
        out: rows.map((down, row) => {
          const { up, way } = line(shareAt[row]);
          const turn = (round + wander * down) * TURN;
          return unit(plus(plus([Math.sin(turn), 0, 0], up, Math.cos(turn)), way, 0.25));
        }),
        wide: fur.wide * thick * mix(0.75, 1.25, six),
        roll: (five - 0.5) * 0.7,
        light: rows.map((down, row) => {
          const light = mix(0.42, 1, smooth(0, 0.7, down)) * mix(0.78, 1, two) * mix(0.72, 1, (stands - 0.5) / 0.56);
          const dark = ring ? ringed(shareAt[row], noiseAt([round * 9, start * 30, 0], 73) - 0.5) : 0;
          return ring ? ring.map((value) => light * mix(1, value, dark)) as Vector : light;
        }),
        along: shareAt,
        sparse: stands > (fur.loose ? 0.9 : 0.98),
      });
    }
    items.push(pelt.item(TAIL_FUR_ID, 'Tail fur', root, positions, { first, chains: [], held: held(pelt.shares) }));
  }
  made.set(kit, { key, items });
  return items;
};
/** Where round a tail one of many tufts grows: evenly spread, and never in rows. */
const strandRound = (tuft: number): number => (tuft * 0.6180339887) % 1;

export const tailPictureKey = (recipe: CharacterRecipe): string => {
  const { tail, pattern, scales } = recipe.fantasy;
  return JSON.stringify([tail.kind, tailNamed(tail.kind)?.fur ? [furLook(recipe, TAIL_FUR_ID), ringsOf(recipe.fantasy)] : [skinOnTheWhole(recipe), pattern, scales.amount ? scales.colour : null]]);
};

export const tailPictures = (recipe: CharacterRecipe): JewelleryPictures | null => {
  const { fantasy } = recipe;
  const style = tailNamed(fantasy.tail.kind);
  if (!style) return null;
  if (style.fur) {
    const colourAt = furAlong(furLook(recipe, TAIL_FUR_ID));
    const rings = ringsOf(fantasy);
    const to = style.coreTo ?? 1;
    return underFur(128, 512, (round, share) => {
      const own = colourAt(share * to);
      const dark = rings ? ringed(share * to, noiseAt([round * 9, share * 30, 0], 73) - 0.5) : 0;
      return { furred: 1, colour: rings ? own.map((value, channel) => mix(value, rings[channel], dark)) as Vector : own };
    });
  }
  return skinPictures(style, recipe);
};

/** Bare skin, with scales where it has any: paler under it, and in the skin's pattern. */
const skinPictures = ({ scaly, long, core }: TailStyle, recipe: CharacterRecipe): JewelleryPictures => {
  const { pattern, scales } = recipe.fantasy;
  const [width, height] = [256, 1024];
  const skin = skinOnTheWhole(recipe);
  const own = scaly && scales.amount && scales.colour ? channelsOf(scales.colour) : skin;
  const [colour, surface, normal] = [0, 0, 0].map(() => new Uint8Array(width * height * 4).fill(255));
  const high = new Float32Array(width * height);
  const edge = new Float32Array(width * height);
  // Scales in rows, each row half a scale on, as many round it as go round at its root.
  const [around, down] = [26, Math.round((26 * long) / (TURN * core(0.3)) / 1.15)];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = y * width + x;
    const [round, share] = [(x + 0.5) / width, (y + 0.5) / height];
    if (scaly) {
      const row = Math.floor(share * down);
      let [near, tall] = [9, 0];
      for (const step of [0, -1]) {
        const v = share * down - (row + step);
        const u = (round * around + ((row + step) % 2 ? 0.5 : 0)) % 1 - 0.5;
        const inside = 1 - Math.hypot(u / 0.52, Math.max(0, v - 0.35) / 1.02);
        if (inside > 0) {
          [near, tall] = [inside, 0.35 + 0.65 * v];
          break;
        }
      }
      edge[at] = near > 1 ? 0 : smooth(0, 0.22, near);
      high[at] = (near > 1 ? 0 : tall * 0.6 + 0.4 * edge[at]) * 1.4;
    } else {
      const turn = round * TURN;
      const fold = noiseAt([Math.cos(turn) * 1.4, Math.sin(turn) * 1.4, share * 60], 81);
      const pore = noiseAt([Math.cos(turn) * 9, Math.sin(turn) * 9, share * 300], 82);
      high[at] = 0.5 * fold + 0.35 * pore;
      edge[at] = 1;
    }
  }
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = y * width + x;
    const [round, share] = [(x + 0.5) / width, (y + 0.5) / height];
    const top = Math.cos(round * TURN);
    const turn = round * TURN;
    const cloud = noiseAt([Math.cos(turn) * 1.6, Math.sin(turn) * 1.6, share * 24], 83);
    let shade = own.map((value) => value * (0.78 + 0.44 * cloud));
    if (pattern.kind && pattern.amount) {
      const marks = pattern.kind === 'stripes' ? smooth(0.1, 0.45, Math.sin(share * 95 + 3 * (cloud - 0.5)) - 0.5 * (1 - top)) : smooth(0.56, 0.66, noiseAt([Math.cos(turn) * 2.4, Math.sin(turn) * 2.4, share * 34], 84) + 0.1 * top);
      const by = channelsOf(pattern.colour);
      shade = shade.map((value, channel) => mix(value, by[channel], marks * pattern.amount));
    }
    // Under it is paler, and it darkens toward its end.
    const pale = smooth(-0.35, -0.85, top) * 0.35;
    const dark = mix(1, 0.72, smooth(0.6, 1, share)) * (scaly ? mix(0.42, 1, edge[at]) : 1);
    colour.set(shade.map((value) => Math.min(255, mix(value, 226, pale) * dark)), at * 4);
    surface.set([255, 255 * (scaly ? mix(0.75, 0.36, edge[at]) : 0.48 + 0.1 * cloud), 0], at * 4);
    const across = high[y * width + ((x + 1) % width)] - high[y * width + ((x + width - 1) % width)];
    const lengthways = high[Math.min(height - 1, y + 1) * width + x] - high[Math.max(0, y - 1) * width + x];
    const [nx, ny, nz] = unit([-across * 1.5, lengthways * 1.5, 1]);
    normal.set([128 + 127 * nx, 128 + 127 * ny, 128 + 127 * nz], at * 4);
  }
  return { width, height, colour, surface, normal };
};

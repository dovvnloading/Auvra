import type { BeastEar, FantasyBeastEars } from './fantasy';
import { fitItem } from './fit';
import type { JewelleryPictures } from './jewellery';
import type { CharacterKit, KitItem } from './kit';
import { EARS_FUR_ID, PALE, Pelt, chances, furAlong, furLook, hungAlong, skinOnTheWhole, underFur } from './pelt';
import type { CharacterRecipe } from './recipe';
import { mix, smooth } from './scalp';
import { FIRST_EAR_BONE, type SoftPlan } from './softParts';
import { Swept, courseOf, grownItem, skullOf, type Course } from './swept';
import { cross, dot, minus, plus, readAt, unit, type Vector } from './vectors';

/**
 * An animal's ears on top of a person's head: each a shell that opens to the front, furred outside and along its edges,
 * bare and flushed inside, with long hairs across its opening. They stand on the hair, whatever its style, and flick by
 * themselves. Places are in the kit's decimetres; ways are for the left ear.
 */

interface EarStyle {
  id: BeastEar;
  label: string;
  /** Where on the head it grows: how far over to the side from the top and how far forward, in degrees. */
  over: number;
  front: number;
  /** How far up through the hair its root is: 1 wholly on top of it. */
  lies?: number;
  way: Vector;
  /** Which way it opens. */
  opens: Vector;
  long: number;
  /** Half as wide as it is, at the widest, and how wide it is along its length against that. */
  wide: number;
  shape: (share: number) => number;
  /** How far round it closes, in half turns, at its root and from there on. */
  closed: readonly [number, number];
  /** About which way it turns, for a share of its length, and by how much over a whole length, in radians. */
  bend?: (share: number) => Vector;
  /** How long its fur is outside, along its edges, and across its opening. */
  fur: number;
  fringe: number;
  tufts: number;
}

/** From a narrow root to its widest at `at`, and from there to a point with 1 of `sharp`, or a round end with none. */
const leaf = (root: number, at: number, sharp: number) => (share: number): number => (
  share < at ? mix(root, 1, Math.sin((share / at) * Math.PI * 0.5) ** 0.9) : Math.max(0, 1 - ((share - at) / (1 - at)) ** mix(2.1, 1.55, sharp)) ** mix(0.5, 1, sharp)
);

const EARS: readonly EarStyle[] = [
  { id: 'cat', label: 'Cat', over: 47, front: 7, way: [0.36, 0.92, 0.04], opens: [0.3, -0.05, 0.95], long: 0.94, wide: 0.34, shape: leaf(0.86, 0.2, 1), closed: [0.7, 0.36], bend: () => [-0.12, 0, 0.2], fur: 0.13, fringe: 0.13, tufts: 0.55 },
  { id: 'fox', label: 'Fox', over: 47, front: 6, way: [0.33, 0.94, 0.02], opens: [0.34, -0.05, 0.94], long: 1.34, wide: 0.365, shape: leaf(0.78, 0.26, 0.95), closed: [0.74, 0.38], bend: () => [-0.18, 0, 0.2], fur: 0.16, fringe: 0.17, tufts: 0.8 },
  { id: 'wolf', label: 'Wolf', over: 48, front: 4, way: [0.34, 0.93, 0.05], opens: [0.28, -0.05, 0.96], long: 1.04, wide: 0.36, shape: leaf(0.84, 0.3, 0.75), closed: [0.72, 0.4], bend: () => [-0.15, 0, 0.16], fur: 0.2, fringe: 0.22, tufts: 0.75 },
  { id: 'rabbit', label: 'Rabbit', over: 29, front: 5, way: [0.2, 0.97, -0.1], opens: [0.24, 0, 0.97], long: 2.9, wide: 0.36, shape: leaf(0.56, 0.5, 0.45), closed: [0.84, 0.46], bend: (share) => [-0.5 * share, 0, -0.4 * share], fur: 0.14, fringe: 0.11, tufts: 0.4 },
  { id: 'hound', label: 'Hound', over: 57, front: -2, lies: 1, way: [0.8, 0.6, 0.05], opens: [0.58, -0.8, 0.12], long: 2.0, wide: 0.46, shape: leaf(0.66, 0.6, 0.3), closed: [0.58, 0.2], bend: (share) => [0, -0.3, -8.4 * smooth(0.44, 0.1, share)], fur: 0.18, fringe: 0.15, tufts: 0 },
  { id: 'deer', label: 'Deer', over: 60, front: 2, way: [0.92, 0.34, -0.2], opens: [0.14, -0.12, 0.98], long: 1.4, wide: 0.36, shape: leaf(0.5, 0.46, 0.8), closed: [0.84, 0.42], bend: () => [0, 0.1, 0.3], fur: 0.13, fringe: 0.13, tufts: 0.5 },
  { id: 'bear', label: 'Bear', over: 48, front: 7, way: [0.55, 0.83, 0.02], opens: [0.26, 0, 0.96], long: 0.66, wide: 0.36, shape: leaf(0.88, 0.34, 0), closed: [0.6, 0.36], fur: 0.2, fringe: 0.2, tufts: 0.42 },
  { id: 'mouse', label: 'Mouse', over: 50, front: 3, way: [0.62, 0.78, -0.05], opens: [0.26, 0, 0.96], long: 1.15, wide: 0.56, shape: leaf(0.6, 0.42, 0), closed: [0.66, 0.26], fur: 0.1, fringe: 0.07, tufts: 0.2 },
];

export const EAR_CHOICES: readonly { id: BeastEar; label: string }[] = EARS;
export const beastEarNamed = (kind: BeastEar | null): EarStyle | null => EARS.find(({ id }) => id === kind) ?? null;

export const EARS_ID = 'beast-ears';
export const EAR_BONES = 3;
const [ROWS, STEPS] = [26, 11];
/** How far into the head it starts, and how thick it is. */
const [SUNK, THICK] = [0.34, 0.05];
/** How round the top of a head of the usual size is, and as far up an ear as its root follows that. */
const [ROUND, FOLLOWS] = [0.85, 0.5];
const DEGREES = Math.PI / 180;

/** Which way from the middle of the head an ear grows, on the left. */
const growsAt = ({ over, front }: EarStyle, { spread }: FantasyBeastEars): Vector => {
  const aside = over * mix(0.55, 1.45, spread) * DEGREES;
  return unit([Math.sin(aside), Math.cos(aside), Math.sin(front * DEGREES)]);
};

/** The vertices of the kit's own head above the ears, and the triangles between them. */
const crowns = new WeakMap<CharacterKit, readonly (readonly [number, number, number])[]>();
const crownOf = (kit: CharacterKit) => {
  let known = crowns.get(kit);
  if (!known) {
    const { corners, triangles } = kit.body;
    const list: [number, number, number][] = [];
    for (let at = 0; at < triangles.length; at += 3) {
      const face = [0, 1, 2].map((corner) => corners[triangles[at + corner]]) as [number, number, number];
      if (face.every((vertex) => kit.basePositions[vertex * 3 + 1] > 7.3)) list.push(face);
    }
    crowns.set(kit, known = list);
  }
  return known;
};

/** How far from `from` the skin of the head is, that way. */
const skinThatWay = (kit: CharacterKit, positions: Float32Array, from: Vector, way: Vector): number => {
  let far = 0;
  for (const face of crownOf(kit)) {
    const [a, b, c] = face.map((vertex) => minus(readAt(positions, vertex * 3), from));
    const [ab, ac] = [minus(b, a), minus(c, a)];
    const p = cross(way, ac);
    const room = dot(ab, p);
    if (Math.abs(room) < 1e-9) continue;
    const u = -dot(a, p) / room;
    const q = cross([-a[0], -a[1], -a[2]], ab);
    const v = dot(way, q) / room;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    far = Math.max(far, dot(ac, q) / room);
  }
  return far;
};

/** How far off the skin a style of hair, or a hat, stands on the kit's own head, that way. */
const thicknesses = new WeakMap<KitItem, Map<string, number>>();
const thickThatWay = (kit: CharacterKit, item: KitItem, way: Vector): number => {
  let known = thicknesses.get(item);
  if (!known) thicknesses.set(item, known = new Map());
  const key = way.map((value) => value.toFixed(2)).join();
  let thick = known.get(key);
  if (thick === undefined) {
    const { middle } = skullOf(kit, kit.basePositions);
    const skin = skinThatWay(kit, kit.basePositions, middle, way);
    const places = fitItem(item, kit.basePositions);
    const over: number[] = [];
    for (let vertex = 0; vertex < item.vertexCount; vertex += 1) {
      const from = minus(readAt(places, vertex * 3), middle);
      const away = Math.hypot(...from);
      if (dot(from, way) > 0.975 * away) over.push(away - skin);
    }
    over.sort((a, b) => a - b);
    known.set(key, thick = Math.max(0, over[Math.floor(over.length * 0.8)] ?? 0));
  }
  return thick;
};

/** A place on an ear's shell: how far along it is, how far across from its inner edge (-1) to its outer one (1), and how far off its skin; and which way is out of it there. */
type OnEar = (share: number, across: number, off: number, inside?: boolean) => { at: Vector; out: Vector; edge: Vector };

const earOf = (style: EarStyle, course: readonly Course[], size: number, grows: Vector, round: number): OnEar => (share, across, off, inside = false) => {
  const place = Math.min(1, Math.max(0, share)) * ROWS;
  const [one, other] = [course[Math.floor(place)], course[Math.min(ROWS, Math.floor(place) + 1)]];
  const by = place - Math.floor(place);
  const between = (a: Vector, b: Vector): Vector => a.map((value, axis) => mix(value, b[axis], by)) as Vector;
  const [way, front] = [unit(between(one.way, other.way)), unit(between(one.front, other.front))];
  // Across it, away from the middle of the head.
  const side = cross(way, front);
  const past = Math.max(0, share - 1);
  const wide = Math.max(0.004, style.shape(Math.min(1, share))) * style.wide * size;
  const closed = mix(...style.closed, smooth(0, 0.6, share)) * Math.PI;
  const reach = closed < Math.PI / 2 ? wide / Math.sin(closed) : wide;
  const angle = across * closed;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const middle = plus(between(one.at, other.at), front, (reach * (1 + Math.cos(closed))) / 2);
  const out = plus(side.map((value) => value * s) as Vector, front, -c);
  const thick = inside ? THICK * size * Math.sqrt(Math.max(0, 1 - across * across)) * Math.min(1, wide / (0.25 * size)) : 0;
  const flat = plus(plus(middle, out, reach - thick + (inside ? -off : off)), way, past * style.long * size);
  // The head falls away from under it to its sides, and its root goes down with it.
  const from = minus(flat, between(one.at, other.at));
  const at = plus(flat, grows, -Math.max(0, dot(from, grows) + dot(from, from) / (2 * round)) * (1 - smooth(0, FOLLOWS, share)));
  return { at, out: inside ? [-out[0], -out[1], -out[2]] : out, edge: unit(plus(side.map((value) => value * c) as Vector, front, s)) };
};

const made = new WeakMap<CharacterKit, { key: string; items: readonly KitItem[] }>();

/** An animal's ears as add-ons, their fur last, on a body whose kit vertices are at `positions`, standing on the hair and the hat among `items`. The same are given again while nothing about them changes. */
export const beastEarsOn = (kit: CharacterKit, recipe: CharacterRecipe, positions: Float32Array, items: readonly KitItem[]): readonly KitItem[] => {
  const { beastEars } = recipe.fantasy;
  const style = beastEarNamed(beastEars.kind);
  if (!style) return [];
  const skull = skullOf(kit, positions);
  const grows = growsAt(style, beastEars);
  const over = items.filter(({ kind, slot }) => kind === 'hair' || slot === 'hat');
  // Small ones that hang would be lost in the hair.
  const least = style.id === 'hound' ? 0.75 : 0.5;
  const size = (beastEars.size < 0.5 ? mix(least, 1, beastEars.size * 2) : beastEars.size + 0.5) * skull.size;
  const starts = [1, -1].map((side) => {
    const way: Vector = [grows[0] * side, grows[1], grows[2]];
    const thick = Math.max(0, ...over.map((item) => thickThatWay(kit, item, way)));
    // Its root is hidden in the hair, and in the head where there is none.
    return plus(skull.middle, way, skinThatWay(kit, positions, skull.middle, way) + Math.max(0, thick * (style.lies ?? 0.72) - 0.04) * skull.size - SUNK * size);
  });
  const key = JSON.stringify([beastEars, skull.size.toFixed(4), starts.map((at) => at.map((value) => Math.round(value * 1e4)))]);
  const before = made.get(kit);
  if (before?.key === key) return before.items;

  const swept = new Swept();
  const pelt = new Pelt();
  const shares: number[] = [];
  const sides: number[] = [];
  const furSides: number[] = [];
  const spots: Vector[][] = [];
  const long = style.long * size;
  const floppy = style.id === 'hound';
  // Ears that hang are not swung before the face.
  const back = -beastEars.lift * (floppy ? 0.22 : 0.9);
  starts.forEach((from, index) => {
    const mirror = index ? -1 : 1;
    const own = ([x, y, z]: Vector): Vector => [x * mirror, y, z];
    // Laid back or pricked up, from how it usually stands.
    const [c, s] = [Math.cos(-back), Math.sin(-back)];
    const leaned = ([x, y, z]: Vector): Vector => [x, y * c - z * s, y * s + z * c];
    const course = courseOf([0, 0, 0], unit(leaned(style.way)), leaned(style.opens), long + SUNK * size, ROWS, style.bend ?? (() => [0, 0, 0]));
    const on = earOf(style, course, size, grows, ROUND * skull.size);
    const place = (at: Vector): Vector => plus(from, own(at));
    const count = swept.count;
    swept.tube(Array.from({ length: ROWS }, (_, row) => Array.from({ length: STEPS * 2 }, (_step, step) => (
      place(step <= STEPS ? on(row / ROWS, (step / STEPS) * 2 - 1, 0).at : on(row / ROWS, 3 - (step / STEPS) * 2, 0, true).at)
    ))), (round, ring) => [round, Math.max(0, ring) / ROWS], place(course[ROWS].at));
    for (let vertex = count; vertex < swept.count; vertex += 1) {
      shares.push(Math.min(1, Math.floor((vertex - count) / (STEPS * 2)) / ROWS));
      sides.push(index);
    }
    spots.push(Array.from({ length: EAR_BONES + 1 }, (_, bone) => place(course[Math.round((bone / EAR_BONES) * ROWS)].at)));

    const lay = (line: readonly { at: Vector; out: Vector }[], along: readonly number[], options: { wide: number; roll: number; light: readonly number[]; sparse?: boolean; hangs?: number }) => {
      const were = pelt.shares.length;
      pelt.add({ line: line.map(({ at }) => place(at)), out: line.map(({ out }) => own(out)), along, ...options });
      for (let point = were; point < pelt.shares.length; point += 1) furSides.push(index);
    };
    // Short fur outside, lying toward its end.
    const rows = Math.round((style.long * 30) / Math.sqrt(style.fur / 0.13));
    let number = index * 5000;
    for (let row = 0; row < rows; row += 1) {
      const share = (row / rows) * 0.985;
      const tufts = Math.max(3, Math.round((style.shape(share) * style.wide * mix(...style.closed, smooth(0, 0.6, share)) * Math.PI * 2) / (0.062 * Math.sqrt(style.fur / 0.13))));
      for (let step = 0; step < tufts; step += 1) {
        const [one, two, three, four] = chances(number += 1, 91);
        const across = Math.min(1, Math.max(-1, ((step + 0.2 + 0.6 * one) / tufts) * 2 - 1));
        const start = share + (two * 0.9) / rows;
        const far = (style.fur * mix(0.75, 1.25, three)) / style.long;
        const downs = [0, 0.5, 1];
        lay(downs.map((down) => on(start + far * down, across, style.fur * size * 0.34 * down ** 0.8 + 0.004)), downs.map((down) => start + far * down), {
          wide: 0.1 * size * Math.sqrt(style.fur / 0.13) * mix(0.8, 1.2, four), roll: (one - 0.5) * 0.6, light: downs.map((down) => mix(0.7, 1, down) * mix(0.82, 1, four)),
        });
      }
    }
    // Along its edges, out past them.
    const fringes = Math.round(style.long * 62);
    for (const side of [-1, 1]) for (let step = 0; step < fringes; step += 1) {
      const [one, two, three, four] = chances(number += 1, 92);
      const start = 0.02 + ((step + one) / fringes) * 0.98;
      const { at, out, edge } = on(start, side * 0.97, 0);
      const { way } = course[Math.min(ROWS, Math.round(start * ROWS))];
      const goes = unit(plus(plus(edge.map((value) => value * side * mix(0.4, 0.75, two)) as Vector, way, 0.8), out, mix(-0.05, 0.3, three)));
      const far = style.fringe * size * mix(0.7, 1.25, four) * mix(1, 0.7, start);
      const downs = [0, 0.5, 1];
      lay(downs.map((down) => ({ at: plus(plus(at, goes, far * down), way, far * 0.25 * down * down), out })), downs.map((down) => start + (far / long) * 0.7 * down), {
        wide: 0.075 * size, roll: (two - 0.5) * 1.2, sparse: three > 0.6, light: downs.map((down) => mix(0.7, 1, down) * mix(0.8, 1, one)),
      });
    }
    // Long hairs from its inner edge and its root, across its opening.
    if (style.tufts) for (let step = 0; step < 48; step += 1) {
      const [one, two, three, four] = chances(number += 1, 93);
      const inner = step % 4 !== 0;
      const start = inner ? 0.2 + 0.4 * one : 0.18 + 0.16 * one;
      const across = inner ? -mix(0.8, 0.97, two) : mix(0.35, 0.95, two);
      const { at, out } = on(start, across, 0, true);
      const { at: middle, way, front } = course[Math.min(ROWS, Math.round(start * ROWS))];
      const side = cross(way, front);
      const goes = unit(plus(plus(plus(side.map((value) => value * (inner ? 0.55 : -0.4) * mix(0.5, 1.4, three)) as Vector, way, 0.9), front, 0.18), out, 0.1));
      let far = style.tufts * size * mix(0.4, 1.05, four) * (inner ? 1 : 0.75);
      // None reaches out past the ear's far edge.
      const past = (): boolean => Math.abs(dot(minus(plus(at, goes, far), middle), side)) > 0.72 * style.wide * size * style.shape(Math.min(1, start + (far * dot(goes, way)) / long));
      while (far > 0.08 * size && past()) far *= 0.9;
      const downs = [0, 0.33, 0.67, 1];
      lay(downs.map((down) => ({ at: plus(plus(at, goes, far * down), front, 0.12 * far * down * (1 - down)), out: front })), downs.map(() => PALE), {
        wide: 0.1 * size, roll: (three - 0.5) * 0.7, light: downs.map((down) => mix(0.72, 1, down) * mix(0.86, 1, two)), sparse: step % 3 !== 0, hangs: start,
      });
    }
  });

  const first = kit.bones.length + FIRST_EAR_BONE;
  const head = kit.bones.findIndex(({ name }) => name === 'Head');
  const held = (list: readonly number[], of: readonly number[]) => hungAlong(list, (place) => first + of[place] * EAR_BONES, EAR_BONES, head, 0.2);
  const shell = grownItem(EARS_ID, 'part', 'Animal ears', swept, () => skull.crown, positions);
  const loose: SoftPlan = {
    first, held: held(shares, sides),
    chains: spots.map((places, index) => ({
      name: `${index ? 'Right' : 'Left'} ear`, on: 'Head', ...(floppy ? { firm: 1.6, damp: 3.4, air: 0.5 } : { firm: 4.2, damp: 7, air: 0.3 }), meets: floppy ? ['Head'] : [], off: null,
      spots: places.map((at) => ({ vertices: [0], off: plus(at, readAt(swept.places, 0), -1) })),
      life: { side: [index ? -0.75 : 0.75, 0, -0.66], by: (floppy ? 0.07 : 0.11) / Math.sqrt(style.long), every: 5.5, lag: 0.004, flicks: true },
    })),
  };
  const out = [{ ...shell, loose }, pelt.item(EARS_FUR_ID, 'Ear fur', skull.crown, positions, { first, chains: [], held: held(pelt.shares, furSides) })];
  made.set(kit, { key, items: out });
  return out;
};

export const earPictureKey = (recipe: CharacterRecipe): string => JSON.stringify([recipe.fantasy.beastEars.kind, furLook(recipe, EARS_FUR_ID), skinOnTheWhole(recipe)]);

export const earPictures = (recipe: CharacterRecipe): JewelleryPictures | null => {
  const style = beastEarNamed(recipe.fantasy.beastEars.kind);
  if (!style) return null;
  const colourAt = furAlong(furLook(recipe, EARS_FUR_ID));
  const skin = skinOnTheWhole(recipe);
  // Blood shows through where it is thin.
  const flushed = skin.map((value, channel) => value * [1.04, 0.84, 0.82][channel]) as Vector;
  return underFur(256, 256, (round, share) => {
    const fur = colourAt(share);
    if (round < 0.5) return { colour: fur, furred: 1 };
    // From one edge (0) across to the other (1).
    const across = Math.abs((round - 0.75) * 4);
    const rim = Math.max(smooth(0.8, 1, across), smooth(0.86, 1, share));
    const deep = mix(0.3, 1, smooth(0.14, 0.55, share)) * mix(0.8, 1, smooth(0, 0.8, across));
    return { colour: flushed.map((value, channel) => mix(value * deep, fur[channel], rim)) as Vector, furred: mix(0.1, 0.8, rim) };
  });
};

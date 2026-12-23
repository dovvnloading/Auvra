import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { BodyShaper } from '../../utils/character/body';
import { buckleOn } from '../../utils/character/buckles';
import { glassesOn } from '../../utils/character/eyewear';
import { fitItem } from '../../utils/character/fit';
import { FRAMES, freshGlasses, readGlasses, sameGlasses } from '../../utils/character/glasses';
import { laidOver } from '../../utils/character/hairOver';
import { CharacterKit } from '../../utils/character/kit';
import { startingRecipe } from '../../utils/character/recipe';
import { MOST_SOFT_BONES, softPlan } from '../../utils/character/softParts';
import type { TailoredSlot } from '../../utils/character/tailor/garments';
import { openShop } from '../../utils/character/tailor/shop';
import { NO_WARDROBE, freshPiece } from '../../utils/character/tailor/wardrobe';

const dataFile = (name: string) => readFileSync(resolve(__dirname, '../../data/character', name));

let kit: CharacterKit;
let body: Float32Array;
beforeAll(() => {
  const unpacked = gunzipSync(dataFile('body.kit'));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
  const shaper = new BodyShaper(kit);
  shaper.shape(startingRecipe('male').macros, {});
  body = shaper.positions.slice();
});

const piece = (slot: TailoredSlot, garment: string) => {
  const { shape, look } = freshPiece(garment);
  return { slot, garment, shape, fabric: look.fabric };
};
/** The farthest any vertex went between two sets of places. */
const farthest = (a: Float32Array, b: Float32Array): number => {
  let most = 0;
  for (let at = 0; at < a.length; at += 3) most = Math.max(most, Math.hypot(a[at] - b[at], a[at + 1] - b[at + 1], a[at + 2] - b[at + 2]));
  return most;
};

describe('glasses', () => {
  it('reads stored ones, dropping what makes no sense', () => {
    expect(readGlasses(null)).toBeNull();
    expect(readGlasses({ frame: 'monocle' })).toBeNull();
    expect(readGlasses({ frame: 'round', made: 'wood', colour: 'red', size: 4, down: -1, lens: '#ABCDEF', dark: 0.5, fade: 'yes', mirror: true }))
      .toEqual({ ...freshGlasses('round'), size: 1, down: 0, lens: '#abcdef', dark: 0.5, mirror: true });
    for (const { id } of FRAMES) expect(sameGlasses(readGlasses(JSON.parse(JSON.stringify(freshGlasses(id)))), freshGlasses(id))).toBe(true);
  });

  it('keep the lenses that were chosen when the frame is changed, and no others', () => {
    expect(freshGlasses('round', freshGlasses('aviator')).dark).toBe(0);
    expect(freshGlasses('round', { ...freshGlasses('aviator'), dark: 0.3, lens: '#a83a55' })).toMatchObject({ dark: 0.3, lens: '#a83a55' });
  });

  it('sit before the eyes, as far to one side as to the other', () => {
    const eyes = fitItem(kit.items.find(({ kind }) => kind === 'eyes')!, body);
    let [front, top, bottom] = [-Infinity, -Infinity, Infinity];
    for (let at = 0; at < eyes.length; at += 3) {
      front = Math.max(front, eyes[at + 2]);
      top = Math.max(top, eyes[at + 1]);
      bottom = Math.min(bottom, eyes[at + 1]);
    }
    for (const { id } of FRAMES) {
      const [frame, lenses] = glassesOn(kit, freshGlasses(id), body);
      const [worn, glass] = [fitItem(frame, body), fitItem(lenses, body)];
      let [left, right, high, low, back] = [0, 0, -Infinity, Infinity, Infinity];
      expect(worn.every(Number.isFinite), id).toBe(true);
      for (let at = 0; at < glass.length; at += 3) {
        left = Math.max(left, glass[at]);
        right = Math.min(right, glass[at]);
        high = Math.max(high, glass[at + 1]);
        low = Math.min(low, glass[at + 1]);
        if (Math.abs(glass[at]) < 0.35) back = Math.min(back, glass[at + 2]);
      }
      expect(Math.abs(left + right), id).toBeLessThan(0.05);
      expect(high, id).toBeGreaterThan((top + bottom) / 2);
      expect(low, id).toBeLessThan((top + bottom) / 2);
      expect(back, id).toBeGreaterThan(front);
    }
  });
});

describe('what is worn with clothes', () => {
  it('goes under sleeves and round the neck without tearing', () => {
    const shop = openShop(kit);
    const pieces = [piece('hands', 'knit-gloves'), piece('bottom', 'jeans'), piece('top', 'shirt'), piece('waist', 'belt'), piece('neck', 'tie')];
    const { made } = shop({ positions: body, pieces: [...pieces, piece('over', 'coat')], under: [] });
    const alone = shop({ positions: body, pieces: [piece('hands', 'knit-gloves')], under: [] }).made[0];
    const [gloves, jeans, , hidden, tie] = made;
    for (const item of made) expect(fitItem(item, body).every(Number.isFinite), item.label).toBe(true);
    // A hand comes out of its sleeve as it is.
    expect(farthest(fitItem(alone, body), fitItem(gloves, body))).toBeLessThan(0.3);
    expect(gloves.hiddenRuns).not.toBeNull();
    expect(tie.hiddenRuns).toBeNull();

    const clothes = { ...NO_WARDROBE, bottom: freshPiece('jeans'), waist: freshPiece('belt') };
    const belt = shop({ positions: body, pieces, under: [] }).made[3];
    const buckle = buckleOn(belt, { clothes }, body)!;
    expect(buckle).toMatchObject({ kind: 'gear' });
    expect(fitItem(buckle, body).every(Number.isFinite)).toBe(true);
    expect(buckleOn(belt, { clothes: { ...clothes, waist: null } }, body)).toBeNull();
    // Nothing is made for a belt that a closed coat hides.
    expect(buckleOn(hidden, { clothes }, body)).toBeNull();
    // The loops a belt goes through are made, not painted.
    expect(jeans.tailored!.cloth.trims.some(({ loop }) => loop)).toBe(false);
  }, 120_000);
});

describe('hair', () => {
  /** The farthest out anything is behind the neck, for each of a few directions, between two heights. */
  const behind = (places: Float32Array, low: number, high: number): number[] => {
    const out = Array.from({ length: 5 }, () => 0);
    for (let at = 0; at < places.length; at += 3) {
      const [x, y, z] = [places[at], places[at + 1], places[at + 2]];
      const way = Math.round(Math.atan2(x, -z) / 0.2) + 2;
      if (y > low && y < high && way >= 0 && way < out.length) out[way] = Math.max(out[way], Math.hypot(x, z));
    }
    return out;
  };

  it('falls over a scarf if it is long, and is left alone if it is not', () => {
    const [scarf] = openShop(kit)({ positions: body, pieces: [piece('neck', 'scarf')], under: [] }).made;
    const hair = kit.item('hair-long-straight')!;
    const over = laidOver(kit, hair, [scarf], body);
    expect(over.laidFrom).toBe(hair);
    expect(laidOver(kit, hair, [scarf], body)).toBe(over);
    expect(laidOver(kit, hair, [], body)).toBe(hair);

    const ring = fitItem(scarf, body).subarray(scarf.standsOff![0] * 3, scarf.standsOff![1] * 3);
    const heights = ring.filter((_, at) => at % 3 === 1);
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    const [worn, lies] = [behind(ring, low, high), behind(fitItem(over, body), low, high)];
    worn.forEach((far, way) => expect(lies[way]).toBeGreaterThan(far));

    const short = kit.item('hair-short-crop')!;
    expect(farthest(fitItem(laidOver(kit, short, [scarf], body), body), fitItem(short, body))).toBeLessThan(0.1);
  }, 60_000);

  it('has the ends of a scarf swing, held whole by bones it has room for, and nothing of a bow tie', () => {
    const [scarf] = openShop(kit)({ positions: body, pieces: [piece('neck', 'scarf')], under: [] }).made;
    const { chains, first, held } = softPlan(kit, scarf)!;
    expect(chains).toHaveLength(2);
    const last = first + chains.reduce((sum, { spots }) => sum + spots.length - 1, 0);
    expect(last).toBeLessThan(kit.bones.length + MOST_SOFT_BONES + 1);
    expect(held.bones.some((bone, slot) => held.weights[slot] > 0 && bone >= first)).toBe(true);
    expect(held.bones.every((bone, slot) => !held.weights[slot] || bone < last)).toBe(true);
    const [bow] = openShop(kit)({ positions: body, pieces: [piece('neck', 'bow-tie')], under: [] }).made;
    expect(softPlan(kit, bow)).toBeNull();
  }, 60_000);

  it('in braids bends over a hood as long and as round as it was', () => {
    const [hoodie] = openShop(kit)({ positions: body, pieces: [piece('top', 'hoodie')], under: [] }).made;
    const hair = kit.item('hair-box-braids')!;
    const over = laidOver(kit, hair, [hoodie], body);
    const [was, is] = [fitItem(hair, body), fitItem(over, body)];
    expect(farthest(was, is)).toBeGreaterThan(0.3);
    const { cords } = hair.grown!;
    expect(over.grown!.cords).toHaveLength(cords.length);
    const middle = (places: Float32Array, first: number, sides: number) => [0, 1, 2].map((axis) => {
      let sum = 0;
      for (let side = 0; side < sides; side += 1) sum += places[(first + side) * 3 + axis] / sides;
      return sum;
    });
    const apart = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    let [longer, rounder] = [0, 0];
    for (const { first, sides, places } of cords) {
      const long = [0, 0];
      for (let ring = 0; ring < places.length; ring += 1) {
        const from = first + ring * sides;
        const [before, after] = [middle(was, from, sides), middle(is, from, sides)];
        if (ring) [was, is].forEach((all, at) => { long[at] += apart(middle(all, from, sides), middle(all, from - sides, sides)); });
        rounder = Math.max(rounder, Math.abs(apart(was.subarray(from * 3), before) - apart(is.subarray(from * 3), after)));
      }
      longer = Math.max(longer, long[1] - long[0]);
    }
    expect(rounder).toBeLessThan(0.002);
    expect(longer).toBeLessThan(0.02);
  }, 60_000);
});

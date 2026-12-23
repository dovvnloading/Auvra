import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { EARS_ID } from '../../utils/character/beastEars';
import { BodyShaper } from '../../utils/character/body';
import { CLAWS_ID, TUSKS_ID } from '../../utils/character/claws';
import { BEAST_EARS, HORN_KINDS, NO_FANTASY, TAIL_KINDS, changedFantasy, isFurred, readFantasy, type Fantasy } from '../../utils/character/fantasy';
import { fitItem } from '../../utils/character/fit';
import { FOLK, asFolk } from '../../utils/character/folk';
import { grownOn, grownPart } from '../../utils/character/grownParts';
import { HORNS_ID } from '../../utils/character/horns';
import { CharacterKit, type KitItem } from '../../utils/character/kit';
import { EARS_FUR_ID, TAIL_FUR_ID, furLook, furPaint } from '../../utils/character/pelt';
import { startingRecipe, type CharacterRecipe } from '../../utils/character/recipe';
import { characterSkeleton } from '../../utils/character/skeleton';
import { MOST_SOFT_BONES, softParts, swingRig } from '../../utils/character/softParts';
import { TAIL_ID } from '../../utils/character/tails';

const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
const kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
const PLAIN = startingRecipe('male');
const HAIR = kit.item('hair-short-afro')!;
type Change = { [Part in keyof Fantasy]?: Partial<Fantasy[Part]> };
const recipeOf = (change: Change): CharacterRecipe => ({
  ...PLAIN,
  fantasy: Object.fromEntries((Object.keys(NO_FANTASY) as (keyof Fantasy)[]).map((part) => [part, { ...NO_FANTASY[part], ...change[part] }])) as unknown as Fantasy,
});
const grown = (change: Change, items: readonly KitItem[] = []): KitItem[] => grownOn(kit, recipeOf(change), kit.basePositions, items);
const partOf = (items: readonly KitItem[], id: string): KitItem => items.find((item) => item.id === id)!;
/** How far a part reaches along an axis. */
const reach = (item: KitItem, axis: number): [least: number, most: number] => {
  const places = fitItem(item, kit.basePositions);
  let [least, most] = [Infinity, -Infinity];
  for (let at = axis; at < places.length; at += 3) [least, most] = [Math.min(least, places[at]), Math.max(most, places[at])];
  return [least, most];
};
const CROWN = Math.max(...Array.from({ length: kit.bodyVertexCount }, (_, vertex) => kit.basePositions[vertex * 3 + 1]));

describe('what grows on no person', () => {
  it('is whole in every kind, however it is set', () => {
    const ends = [{ size: 0, thick: 0, curl: 0, lift: -1, spread: 0 }, { size: 1, thick: 1, curl: 1, lift: 1, spread: 1 }];
    const all: Change[] = ends.flatMap(({ size, thick, curl, lift, spread }) => [
      ...HORN_KINDS.map((kind) => ({ horns: { kind, size, thick, curl, spread: lift, lean: lift } })),
      ...BEAST_EARS.map((kind) => ({ beastEars: { kind, size, lift, spread } })),
      ...TAIL_KINDS.map((kind) => ({ tail: { kind, size, thick, lift, curl } })),
      { claws: { long: Math.max(0.05, size) }, tusks: { long: Math.max(0.05, size), spread } },
    ]);
    for (const change of all) {
      const items = grown(change);
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        const name = `${item.id} of ${JSON.stringify(change)}`;
        expect(item.vertexCount < 65536, name).toBe(true);
        expect(fitItem(item, kit.basePositions).every(Number.isFinite), name).toBe(true);
        expect(item.surface.triangles.every((corner) => corner < item.surface.corners.length) && item.surface.corners.every((vertex) => vertex < item.vertexCount), name).toBe(true);
        if (!item.loose) continue;
        const { held } = item.loose;
        expect(held.bones).toHaveLength(item.vertexCount * 4);
        for (let vertex = 0; vertex < item.vertexCount; vertex += 97) {
          expect(held.weights.slice(vertex * 4, vertex * 4 + 4).reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 4);
          expect(Math.max(...held.bones.slice(vertex * 4, vertex * 4 + 4))).toBeLessThan(kit.bones.length + MOST_SOFT_BONES);
        }
      }
    }
  }, 60_000);

  it('is not there on a person, and the same again while nothing about it changes', () => {
    expect(grown({})).toEqual([]);
    const change: Change = { horns: { kind: 'ram' }, tusks: { long: 0.4 }, claws: { long: 0.4 }, beastEars: { kind: 'cat' }, tail: { kind: 'fox' } };
    const [once, again] = [grown(change), grown(change)];
    expect(once.map(({ id }) => id)).toEqual([HORNS_ID, TUSKS_ID, CLAWS_ID, EARS_ID, EARS_FUR_ID, TAIL_ID, TAIL_FUR_ID]);
    once.forEach((item, at) => expect(again[at]).toBe(item));
  });

  it('is alike on both sides of the head', () => {
    for (const change of [{ horns: { kind: 'dragon' as const } }, { beastEars: { kind: 'rabbit' as const } }, { tusks: { long: 0.6 } }]) {
      const [left, right] = reach(grown(change)[0], 0);
      expect(left).toBeCloseTo(-right, 1);
    }
  });

  it('stands out over the head, higher the larger it is', () => {
    const heights = [0, 0.5, 1].map((size) => reach(partOf(grown({ horns: { kind: 'devil', size } }), HORNS_ID), 1)[1]);
    expect(heights[0]).toBeGreaterThan(CROWN - 0.3);
    expect(heights[1]).toBeGreaterThan(heights[0]);
    expect(heights[2]).toBeGreaterThan(heights[1]);
  });

  it('has an animal\'s ears stand on the hair', () => {
    const [bare, haired] = [[], [HAIR]].map((items) => reach(partOf(grown({ beastEars: { kind: 'cat' } }, items), EARS_ID), 1)[1]);
    expect(haired).toBeGreaterThan(bare + 0.05);
  });

  it('has no claws where gloves or shoes are', () => {
    const claws: Change = { claws: { long: 0.5 } };
    const shoes = kit.items.find(({ slot }) => slot === 'shoes')!;
    const [bare, shod] = [grown(claws)[0], grown(claws, [shoes])[0]];
    expect(shod.vertexCount).toBe(bare.vertexCount / 2);
    // Those of the hands are left.
    expect(reach(shod, 1)[0]).toBeGreaterThan(-3);
  });

  it('has a tail behind the body however low it is held', () => {
    for (const kind of TAIL_KINDS) {
      const tail = partOf(grown({ tail: { kind, lift: -1, curl: 0 } }), TAIL_ID);
      const [back, front] = reach(tail, 2);
      // Its root is in the body, behind the middle of it.
      expect(front).toBeLessThan(-0.1);
      expect(back).toBeLessThan(-0.85);
      const held = partOf(grown({ tail: { kind, lift: 1 } }), TAIL_ID);
      expect(reach(held, 1)[1]).toBeGreaterThanOrEqual(reach(tail, 1)[1]);
    }
  });

  it('parts the lips round tusks, and only those', () => {
    const shaped = (change: Change): Float32Array => {
      const shaper = new BodyShaper(kit);
      shaper.shape(PLAIN.macros, {}, undefined, { uneven: {}, sculpt: null, fantasy: recipeOf(change).fantasy });
      return shaper.positions.slice();
    };
    const [closed, parted] = [shaped({}), shaped({ tusks: { long: 0.5 } })];
    let [moved, far] = [0, 0];
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
      const by = Math.hypot(...[0, 1, 2].map((axis) => parted[vertex * 3 + axis] - closed[vertex * 3 + axis]));
      if (by < 1e-5) continue;
      moved += 1;
      far = Math.max(far, by);
      expect(closed[vertex * 3 + 1]).toBeGreaterThan(5.5);
    }
    expect(moved).toBeGreaterThan(20);
    expect(far).toBeLessThan(0.3);
  });
});

describe('how it is coloured', () => {
  it('has fur in its own colour or the hair\'s, and ends of the ears and the tail each in theirs', () => {
    const own = recipeOf({ tail: { kind: 'fox' }, beastEars: { kind: 'fox' }, fur: { colour: '#b5602a', earTips: '#1d1512', tailTip: '#efe4d4' } });
    expect(furLook(own, EARS_FUR_ID)).toMatchObject({ colour: '#b5602a', dye: { tips: '#1d1512' } });
    expect(furLook(own, TAIL_FUR_ID)).toMatchObject({ colour: '#b5602a', dye: { tips: '#efe4d4' } });
    expect(furLook(recipeOf({}), TAIL_FUR_ID).colour).toBe(PLAIN.hairColour);
    // Both are painted from one picture, which is as light as the lightest of them.
    expect(furPaint(own)).toEqual(furPaint({ ...own, fantasy: { ...own.fantasy, fur: { ...own.fantasy.fur, earTips: '#efe4d4', tailTip: '#1d1512' } } }));
  });

  it('makes pictures anew only for what shows in them', () => {
    const key = (change: Change, id: string): string => grownPart(id)!.key(recipeOf(change));
    expect(key({ horns: { kind: 'ram', size: 1 } }, HORNS_ID)).toBe(key({ horns: { kind: 'ram', size: 0.2 } }, HORNS_ID));
    expect(key({ horns: { kind: 'ram', colour: '#ff0000' } }, HORNS_ID)).not.toBe(key({ horns: { kind: 'ram' } }, HORNS_ID));
    expect(key({ tail: { kind: 'cat' }, pattern: { kind: 'stripes' } }, TAIL_ID)).not.toBe(key({ tail: { kind: 'cat' } }, TAIL_ID));
    expect(grownPart('hair')).toBeNull();
    expect(grownPart('toString')).toBeNull();
  });

  it('has pictures for each part of all the folk', () => {
    for (const folk of FOLK.filter(({ of }) => of.horns || of.tail || of.beastEars || of.claws)) {
      const recipe = asFolk(PLAIN, folk);
      for (const { id, kind } of grownOn(kit, recipe, kit.basePositions, [])) if (kind === 'part') expect(Boolean(grownPart(id)?.pictures(recipe)), `${id} of ${folk.id}`).toBe(true);
    }
  }, 60_000);
});

describe('as it is kept', () => {
  it('is never what cannot be', () => {
    const read = readFantasy({ horns: { kind: 'hat', size: 9, spread: -4, colour: 'red' }, tail: { kind: 'cat', lift: 'up' }, beastEars: { kind: 7 }, fur: { colour: '#12', earTips: '#102030' }, claws: { long: -2 } }, (value) => value.startsWith('#'));
    expect(read.horns).toMatchObject({ kind: null, size: 1, spread: -1, colour: null });
    expect(read.tail).toMatchObject({ kind: 'cat', lift: 0 });
    expect(read.beastEars.kind).toBeNull();
    expect(read.fur).toMatchObject({ colour: null, earTips: '#102030' });
    expect(read.claws.long).toBe(0);
  });

  it('counts fur only where there is any', () => {
    expect(isFurred(recipeOf({ tail: { kind: 'lizard' } }).fantasy)).toBe(false);
    expect(isFurred(recipeOf({ tail: { kind: 'lion' } }).fantasy)).toBe(true);
    expect(changedFantasy(NO_FANTASY, recipeOf({ fur: { colour: '#ff0000' } }).fantasy)).toEqual([]);
    expect(changedFantasy(NO_FANTASY, recipeOf({ horns: { size: 1 } }).fantasy)).toEqual([]);
  });
});

describe('how it moves by itself', () => {
  it('has bones of its own in what the model carries, a life to each tail and ear', () => {
    const items = grown({ beastEars: { kind: 'wolf' }, tail: { kind: 'wolf' } });
    const skeleton = characterSkeleton(kit, kit.basePositions);
    const parts = softParts(kit, items.map((item) => ({ item, positions: fitItem(item, kit.basePositions) })), kit.basePositions, skeleton)!;
    const { chains } = swingRig(parts, (chain, bone) => `${chain}_${bone}`);
    expect(chains).toHaveLength(3);
    expect(chains.every(({ life }) => life)).toBe(true);
    expect(chains.map(({ bones }) => bones.length).sort()).toEqual([3, 3, 7]);
  });
});

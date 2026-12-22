import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { PLAIN_SKIN, type SkinDetails } from '../../utils/character/detail';
import { CharacterKit } from '../../utils/character/kit';
import { rollRecipe } from '../../utils/character/random';
import { changedSettings, readRecipe, startingRecipe, type CharacterRecipe } from '../../utils/character/recipe';
import { skinLook } from '../../utils/character/skin';
import { skinPictureKey } from '../../utils/character/skinPainter';
import { COLOUR_FRAGMENT, RELIEF_FRAGMENT } from '../../utils/character/skinShaders';

let kit: CharacterKit;
beforeAll(() => {
  const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
});

/** Numbers in no pattern, the same each time. */
const dice = (state: number) => () => {
  state = (state * 16807) % 2147483647;
  return state / 2147483647;
};

const someone = (skin: Partial<SkinDetails> = {}, macros: Partial<CharacterRecipe['macros']> = {}, kind: 'male' | 'female' = 'male'): CharacterRecipe => {
  const plain = startingRecipe(kind);
  return { ...plain, skin: { ...plain.skin, ...skin }, macros: { ...plain.macros, ...macros } };
};
const lookOf = (recipe: CharacterRecipe) => skinLook(kit, recipe, kit.basePositions);

describe('what skin has of its own', () => {
  it('is plain in characters saved before there was any, and comes back as it was set', () => {
    const later = new Set(['uneven', 'veins', 'joints', 'bodyHair']);
    const earlier = Object.fromEntries(Object.entries(someone().skin).filter(([key]) => !later.has(key)));
    const read = readRecipe(kit, JSON.parse(JSON.stringify({ ...someone(), skin: earlier })));
    expect(read.skin).toMatchObject({ uneven: PLAIN_SKIN.uneven, veins: PLAIN_SKIN.veins, joints: PLAIN_SKIN.joints, bodyHair: 0 });
    const set = someone({ bodyHair: 0.6, sun: 0.4, grime: 0.2, nails: 1 });
    expect(changedSettings(set, readRecipe(kit, JSON.parse(JSON.stringify(set))))).toEqual([]);
  });

  it('shows veins and sinews more on the old and the lean, and none where none are wanted', () => {
    const [young, old, lean, none] = [someone({}, { age: 0.5 }), someone({}, { age: 0.95 }), someone({}, { age: 0.5, weight: 0.1 }), someone({ veins: 0 }, { age: 0.95 })].map((recipe) => lookOf(recipe).nature);
    expect(old[0]).toBeGreaterThan(young[0]);
    expect(old[3]).toBeGreaterThan(young[3]);
    expect(lean[0]).toBeGreaterThan(young[0]);
    expect(none[0]).toBe(0);
  });

  it('grows hair on the chest of men only', () => {
    expect(lookOf(someone({ bodyHair: 1 }, { gender: 1, age: 0.6 })).nature[2]).toBe(1);
    expect(lookOf(someone({ bodyHair: 1 }, { gender: 0, age: 0.6 }, 'female')).nature.slice(1, 3)).toEqual([1, 0]);
  });

  it('has only the pictures painted again that a setting shows in', () => {
    const plain = lookOf(someone());
    const again = (skin: Partial<SkinDetails>) => (['colour', 'normal', 'surface'] as const).filter((picture) => skinPictureKey(lookOf(someone(skin)), picture) !== skinPictureKey(plain, picture));
    for (const key of ['sun', 'uneven', 'bodyHair', 'joints'] as const) expect(again({ [key]: 0.9 }), key).toEqual(['colour']);
    for (const key of ['sweat', 'grime', 'veins', 'stretchMarks', 'nails'] as const) expect(again({ [key]: 0.9 }), key).toEqual(['colour', 'normal', 'surface']);
  });

  it('rolls amounts within reach, and no body hair for women', () => {
    const random = dice(7);
    const rolled = Array.from({ length: 60 }, () => rollRecipe(kit, startingRecipe('female'), { part: 'person', range: 0.6, random }));
    const [men, women] = [rolled.filter(({ macros }) => macros.gender > 0.5), rolled.filter(({ macros }) => macros.gender < 0.5)];
    expect(men.some(({ skin }) => skin.bodyHair > 0.2)).toBe(true);
    expect(women.every(({ skin }) => skin.bodyHair === 0)).toBe(true);
    for (const { skin } of rolled) for (const value of Object.values(skin)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('is prepared without loops that would be written out over and over', () => {
    for (const shader of [RELIEF_FRAGMENT, COLOUR_FRAGMENT]) expect(shader).not.toMatch(/int z = -1; z <= 1/);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { blendRecipes } from '../../utils/character/blend';
import { BodyShaper } from '../../utils/character/body';
import { NO_FANTASY, SKIN_PATTERNS, changedFantasy, isFantastic, readFantasy, type Fantasy } from '../../utils/character/fantasy';
import { dyedTone, fantasyColourKey, fantasyReliefKey, fantasyValues } from '../../utils/character/fantasyShaders';
import { fitItem } from '../../utils/character/fit';
import { FOLK, asFolk, folkAtRandom, folkOf } from '../../utils/character/folk';
import { CharacterKit } from '../../utils/character/kit';
import { hairOffEars } from '../../utils/character/pointedEars';
import { changedSettings, readRecipe, startingRecipe, type CharacterRecipe } from '../../utils/character/recipe';
import { readAt } from '../../utils/character/vectors';

const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
const kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
const PLAIN = startingRecipe('male');
const folk = (id: string) => FOLK.find((one) => one.id === id)!;
const recipeOf = (fantasy: Partial<Fantasy>): CharacterRecipe => ({ ...PLAIN, fantasy: { ...NO_FANTASY, ...fantasy } });

describe('what no person has, as it is kept', () => {
  it('comes back as it was', () => {
    for (const one of FOLK) {
      const recipe = asFolk(PLAIN, one);
      expect(readRecipe(kit, JSON.parse(JSON.stringify(recipe))).fantasy).toEqual(recipe.fantasy);
    }
  });

  it('is a person\'s where there is none, and never what cannot be', () => {
    const colours = (value: string) => value.startsWith('#');
    expect(readFantasy(undefined, colours)).toEqual(NO_FANTASY);
    expect(readFantasy('scales', colours)).toEqual(NO_FANTASY);
    const read = readFantasy({ skin: { colour: 'green', amount: 7 }, pattern: { kind: 'tartan', size: -3 }, scales: { amount: Number.NaN }, eyes: { pupil: 'square', glow: 40, colour: 5 }, ears: { long: 2, lift: -9 } }, colours);
    expect(read.skin).toEqual({ colour: null, amount: 1, under: 0 });
    expect(read.pattern.kind).toBeNull();
    expect(read.pattern.size).toBe(0);
    expect(read.scales.amount).toBe(0);
    expect(read.eyes).toMatchObject({ pupil: 'round', glow: 1, colour: null });
    expect(read.ears).toMatchObject({ long: 1, lift: -1 });
  });

  it('counts only what shows as a change', () => {
    expect(isFantastic({ ...NO_FANTASY, pattern: { ...NO_FANTASY.pattern, colour: '#ff0000' }, ears: { long: 0, lift: 1, out: 1 }, scales: { ...NO_FANTASY.scales, shine: 0 } })).toBe(false);
    expect(changedFantasy(NO_FANTASY, { ...NO_FANTASY, ears: { long: 0.5, lift: 0, out: 0.3 } })).toEqual(['fantasy ears']);
    expect(changedSettings(PLAIN, recipeOf({ skin: { colour: '#5f8a4a', amount: 1, under: 0 } })).join()).toContain('fantasy skin');
  });
});

describe('ready-made folk', () => {
  it('are known again, and leave the person as they were', () => {
    for (const one of FOLK) {
      const recipe = asFolk(PLAIN, one);
      expect(folkOf(recipe)?.id).toBe(one.id);
      expect({ ...recipe, fantasy: null, teeth: null }).toEqual({ ...PLAIN, fantasy: null, teeth: null });
      expect(folkOf(asFolk(recipe, folk('person')))?.id).toBe('person');
    }
  });

  it('come from the dice as other folk each time, within what can be set', () => {
    let seed = 7;
    const random = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const pick = <T,>(from: readonly (readonly [T, number])[]): T => from[Math.floor(random() * from.length)][0];
    let last = asFolk(PLAIN, folk('elf'));
    for (let time = 0; time < 40; time += 1) {
      const next = folkAtRandom(last, { random, pick } as Parameters<typeof folkAtRandom>[1], 1);
      expect(isFantastic(next.fantasy) || next.teeth.fangs > 0).toBe(true);
      expect(readRecipe(kit, next).fantasy).toEqual(next.fantasy);
      last = next;
    }
  });
});

describe('blending with folk', () => {
  const person = PLAIN;
  const lizard = asFolk(PLAIN, folk('lizard'));
  it('goes from one to the other', () => {
    expect(blendRecipes(kit, person, lizard, 0, 'person').fantasy.scales.amount).toBe(0);
    const half = blendRecipes(kit, person, lizard, 0.5, 'person').fantasy;
    expect(half.scales.amount).toBeCloseTo(lizard.fantasy.scales.amount / 2, 2);
    expect(half.skin.colour).toBe(lizard.fantasy.skin.colour);
    expect(half.skin.amount).toBeCloseTo(lizard.fantasy.skin.amount / 2, 2);
    expect(changedFantasy(blendRecipes(kit, person, lizard, 1, 'person').fantasy, lizard.fantasy)).toEqual([]);
  });
});

describe('ears drawn out', () => {
  const shaped = (ears: Fantasy['ears']): Float32Array => {
    const shaper = new BodyShaper(kit);
    shaper.shape(PLAIN.macros, {}, undefined, { uneven: {}, sculpt: null, fantasy: { ...NO_FANTASY, ears } });
    return shaper.positions.slice();
  };
  const plain = shaped(NO_FANTASY.ears);
  const WAYS = [[1, 0, 0.3], [1, -1, 1], [1, 1, 0], [0.4, 0.5, 0.5], [1, -0.5, 0]] as const;

  it.each(WAYS)('grow on both sides alike and nowhere else (%d, %d, %d)', (long, lift, out) => {
    const drawn = shaped({ long, lift, out });
    const tips = [0, 0];
    let least = Infinity;
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
      const [before, after] = [readAt(plain, vertex * 3), readAt(drawn, vertex * 3)];
      expect(after.every(Number.isFinite)).toBe(true);
      const far = Math.hypot(...after.map((value, axis) => value - before[axis]));
      if (far < 1e-6) continue;
      const side = before[0] > 0 ? 0 : 1;
      tips[side] = Math.max(tips[side], far);
      least = Math.min(least, Math.abs(before[0]));
      // It stays on its own side, and off the head.
      expect(Math.sign(after[0])).toBe(Math.sign(before[0]));
    }
    expect(least).toBeGreaterThan(0.55);
    expect(tips[0]).toBeGreaterThan(0.35 * long);
    expect(Math.abs(tips[0] - tips[1])).toBeLessThan(0.01);
  });

  it('leave the body alone when they are not', () => {
    expect(shaped({ long: 0, lift: 1, out: 1 })).toEqual(plain);
  });

  it('do not pull the hair beside them along', () => {
    const drawn = shaped({ long: 1, lift: -0.5, out: 1 });
    for (const hair of kit.items.filter(({ kind }) => kind === 'hair').filter((_, at) => at % 5 === 0)) {
      const off = hairOffEars(kit, hair);
      expect(hairOffEars(kit, hair)).toBe(off);
      const [rest, still, now] = [fitItem(hair, kit.basePositions), fitItem(off, kit.basePositions), fitItem(off, drawn)];
      const usual = fitItem(off, plain);
      let [moved, pulled] = [0, 0];
      for (let at = 0; at < rest.length; at += 1) {
        moved = Math.max(moved, Math.abs(still[at] - rest[at]));
        pulled = Math.max(pulled, Math.abs(now[at] - usual[at]));
      }
      expect(moved, hair.id).toBeLessThan(0.12);
      expect(pulled, hair.id).toBeLessThan(0.02);
    }
  });
});

describe('what the painter is told', () => {
  /** A person's skin, with no horns out of it. */
  const PERSON = { ...NO_FANTASY, roots: [] };

  it('numbers the patterns as the shader knows them', () => {
    SKIN_PATTERNS.forEach(({ id }, at) => {
      expect(fantasyValues({ ...PERSON, pattern: { ...PERSON.pattern, kind: id } }).patternForm).toEqual([at + 1, 0.45 * 2]);
    });
    expect(fantasyValues(PERSON)).toMatchObject({ dyed: [0, 0, 0, 0], patterned: [0, 0, 0, 0], paler: 0 });
  });

  it('paints again only what a change shows on', () => {
    const striped = { ...PERSON, pattern: { ...PERSON.pattern, kind: 'stripes' as const } };
    const cracked = { ...PERSON, pattern: { ...PERSON.pattern, kind: 'cracks' as const } };
    expect(fantasyReliefKey(striped)).toBe(fantasyReliefKey(PERSON));
    expect(fantasyReliefKey(cracked)).not.toBe(fantasyReliefKey(PERSON));
    expect(fantasyReliefKey({ ...PERSON, roots: [{ at: [0.4, 8, 1], way: [0, 1, 0], thick: 0.2 }] })).not.toBe(fantasyReliefKey(PERSON));
    expect(fantasyColourKey(striped)).not.toBe(fantasyColourKey(PERSON));
    expect(fantasyColourKey({ ...PERSON, pattern: { ...PERSON.pattern, colour: '#ffffff' } })).toBe(fantasyColourKey(PERSON));
  });

  it('knows how dark dyed skin is', () => {
    expect(dyedTone(0.3, PERSON)).toBe(0.3);
    expect(dyedTone(0.1, { ...PERSON, skin: { colour: '#0a0a12', amount: 1, under: 0 } })).toBeGreaterThan(0.8);
    expect(dyedTone(0.9, { ...PERSON, skin: { colour: '#f2f2f2', amount: 1, under: 0 } })).toBeLessThan(0.1);
  });
});

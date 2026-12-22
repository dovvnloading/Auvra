import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { BodyShaper } from '../../utils/character/body';
import { dentureOf } from '../../utils/character/dentistry';
import { fitItem } from '../../utils/character/fit';
import { CharacterKit, type KitItem } from '../../utils/character/kit';
import { rollRecipe } from '../../utils/character/random';
import { readRecipe, startingRecipe } from '../../utils/character/recipe';
import { PLAIN_TEETH, TEETH, TEETH_SETS, changedTeeth, readTeeth, withCare, type TeethLook } from '../../utils/character/teeth';

const dataFile = (name: string) => readFileSync(resolve(__dirname, '../../data/character', name));

let kit: CharacterKit;
beforeAll(() => {
  const unpacked = gunzipSync(dataFile('body.kit'));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
});

const crooked = (seed: number): TeethLook => ({ ...PLAIN_TEETH, crooked: 0.6, seed });
const placesOf = (look: TeethLook) => {
  const { item, toothOf } = dentureOf(kit, look);
  return { item, toothOf, places: fitItem(item, kit.basePositions) };
};
/** The middle of one tooth. */
const middleOf = ({ toothOf, places }: ReturnType<typeof placesOf>, id: string): number[] => {
  const wanted = TEETH.findIndex((tooth) => tooth.id === id);
  const own = [...toothOf.keys()].filter((vertex) => toothOf[vertex] === wanted);
  return [0, 1, 2].map((axis) => own.reduce((sum, vertex) => sum + places[vertex * 3 + axis], 0) / own.length);
};

describe('what is done to teeth', () => {
  it('reads stored teeth, dropping what is not a tooth or a kind of work', () => {
    const read = readTeeth({ colour: '#ABCDEF', crooked: 4, gaps: 'wide', seed: 12.4, braces: 'blue', care: {
      ul1: { work: 'gold', gem: { cut: 'star', colour: '#D3122F' } }, ur2: { work: 'melted' }, zz9: { work: 'gold' }, ll3: { work: 'missing', gem: { cut: 'round' } },
    } });
    expect(read).toMatchObject({ colour: '#abcdef', crooked: 1, gaps: 0, seed: 12, braces: null });
    expect(read.care).toEqual({ ul1: { work: 'gold', gem: { cut: 'star', colour: '#d3122f' } }, ll3: { work: 'missing', gem: null } });
    expect(readTeeth(undefined)).toEqual(PLAIN_TEETH);
    expect(readTeeth(JSON.parse(JSON.stringify(read)))).toEqual(read);
  });

  it('changes the work of picked teeth alone, and takes the stone with the tooth', () => {
    const stone = { cut: 'heart', colour: '#ffb3d1' } as const;
    const set = withCare(withCare(PLAIN_TEETH, ['ul1', 'ur1'], { work: 'silver' }), ['ul1'], { gem: stone });
    expect(set.care).toEqual({ ul1: { work: 'silver', gem: stone }, ur1: { work: 'silver', gem: null } });
    expect(withCare(set, ['ul1'], { work: 'missing' }).care.ul1).toEqual({ work: 'missing', gem: null });
    expect(withCare(set, ['ul1', 'ur1'], { work: null, gem: null }).care).toEqual({});
    expect(changedTeeth(PLAIN_TEETH, set)).toEqual(['tooth ur1', 'tooth ul1']);
  });

  it('moves, sizes and colours single teeth, within bounds', () => {
    const read = readTeeth({ size: -4, corners: 0.5, bite: -0.3, receding: -1, sore: 2, care: { ul3: { colour: '#C9B07A', stand: { forward: 3, turn: -0.4, tilt: 0, sideways: 1 } }, ur3: { stand: { wider: 0 } } } });
    expect(read).toMatchObject({ size: -1, corners: 0.5, bite: -0.3, receding: 0, sore: 1 });
    expect(read.care).toEqual({ ul3: { work: null, gem: null, colour: '#c9b07a', stand: { forward: 1, turn: -0.4 } } });
    expect(readTeeth(JSON.parse(JSON.stringify(read)))).toEqual(read);
    expect(withCare(read, ['ul3'], { colour: undefined, stand: {} }).care).toEqual({});
  });

  it('has ready-made mouths that read back as they are and keep the gums and the seed', () => {
    const before = { ...PLAIN_TEETH, gums: '#553840', seed: 321 };
    for (const { of } of TEETH_SETS) {
      const made = of(before);
      expect(readTeeth(JSON.parse(JSON.stringify(made)))).toEqual(made);
      expect(made).toMatchObject({ gums: '#553840', seed: 321 });
    }
  });
});

describe('the teeth as made', () => {
  it('stand the same way under the same seed and another way under another', () => {
    const [one, again, other] = [placesOf(crooked(5)), placesOf(crooked(5)), placesOf(crooked(6))];
    expect(again.places).toEqual(one.places);
    const moved = TEETH.filter(({ id }) => Math.hypot(...middleOf(one, id).map((value, axis) => value - middleOf(other, id)[axis])) > 1e-4);
    expect(moved.length).toBeGreaterThan(24);
  });

  it('never stray far from where they grew', () => {
    const straight = placesOf(PLAIN_TEETH);
    for (const seed of [1, 77, 4096]) {
      const bent = placesOf({ ...crooked(seed), crooked: 1 });
      expect(bent.places.every(Number.isFinite)).toBe(true);
      // In decimetres: under 5 mm.
      for (const { id } of TEETH) expect(Math.hypot(...middleOf(bent, id).map((value, axis) => value - middleOf(straight, id)[axis]))).toBeLessThan(0.05);
    }
  });

  it('stand where they are put by hand, a left one and its twin alike', () => {
    const [before, after] = [placesOf(PLAIN_TEETH), placesOf(withCare(PLAIN_TEETH, ['ul1', 'ur1'], { stand: { forward: 1 } }))];
    const moved = (id: string) => middleOf(after, id).map((value, axis) => value - middleOf(before, id)[axis]);
    expect(moved('ul1')[2]).toBeGreaterThan(0.005);
    expect(moved('ur1')[2]).toBeCloseTo(moved('ul1')[2], 2);
    expect(Math.hypot(...moved('ll1'))).toBeLessThan(1e-4);
  });

  it('show more of themselves where the gums have drawn back', () => {
    const plain = placesOf(PLAIN_TEETH);
    const lowest = (look: TeethLook) => {
      const { toothOf, places } = placesOf(look);
      // The upper gum's edge in front.
      const own = [...toothOf.keys()].filter((vertex) => toothOf[vertex] < 0 && Math.abs(places[vertex * 3]) < 0.04 && places[vertex * 3 + 1] > middleOf(plain, 'ul1')[1]);
      return Math.min(...own.map((vertex) => places[vertex * 3 + 1]));
    };
    expect(lowest({ ...PLAIN_TEETH, receding: 1 })).toBeGreaterThan(lowest(PLAIN_TEETH));
  });

  it('leave out a missing tooth and nothing else', () => {
    const { toothOf } = dentureOf(kit, withCare(PLAIN_TEETH, ['ul2'], { work: 'missing' }));
    const there = new Set(toothOf);
    expect(TEETH.filter((_, tooth) => !there.has(tooth)).map(({ id }) => id)).toEqual(['ul2']);
  });

  it('open a gap between the upper front teeth alone', () => {
    const [shut, open] = [placesOf(PLAIN_TEETH), placesOf({ ...PLAIN_TEETH, frontGap: 1 })];
    const apart = (made: typeof shut, a: string, b: string) => Math.abs(middleOf(made, a)[0] - middleOf(made, b)[0]);
    expect(apart(open, 'ur1', 'ul1')).toBeGreaterThan(apart(shut, 'ur1', 'ul1') + 0.015);
    expect(apart(open, 'lr1', 'll1')).toBeCloseTo(apart(shut, 'lr1', 'll1'), 5);
  });

  it('break off lower than they stood, and wear a stone that adds to them', () => {
    const height = (look: TeethLook) => {
      const { toothOf, places } = placesOf(look);
      const own = [...toothOf.keys()].filter((vertex) => TEETH[toothOf[vertex]]?.id === 'll1').map((vertex) => places[vertex * 3 + 1]);
      return Math.max(...own) - Math.min(...own);
    };
    expect(height(withCare(PLAIN_TEETH, ['ll1'], { work: 'broken' }))).toBeLessThan(height(PLAIN_TEETH) * 0.9);
    const set = dentureOf(kit, withCare(PLAIN_TEETH, ['ul1'], { gem: { cut: 'round', colour: '#ffffff' } }));
    expect(set.item.vertexCount).toBeGreaterThan(dentureOf(kit, PLAIN_TEETH).item.vertexCount + 50);
  });

  it('can all be studded and braced at once', () => {
    const { item } = dentureOf(kit, { ...withCare(PLAIN_TEETH, TEETH.map(({ id }) => id), { gem: { cut: 'studded', colour: '#ffffff' } }), braces: '#2f7fe0' });
    expect(item.vertexCount).toBeLessThan(65536);
    expect(Math.max(...item.surface.corners)).toBe(item.vertexCount - 1);
  });
});

describe('teeth in a character', () => {
  it('are plain in characters made before they could be changed, and kept in a recipe', () => {
    const { teeth: _, ...older } = startingRecipe('male');
    expect(readRecipe(kit, older).teeth).toEqual(PLAIN_TEETH);
    const made = { ...startingRecipe('female'), teeth: { ...crooked(9), care: { ur3: { work: 'gold', gem: null } } } } as const;
    expect(readRecipe(kit, JSON.parse(JSON.stringify(made))).teeth).toEqual(made.teeth);
  });

  it('are made anew by their own dice, which leave their work and the person as they were', () => {
    const before = { ...startingRecipe('female'), teeth: withCare(PLAIN_TEETH, ['ul1'], { work: 'gold' }) };
    let state = 5;
    const random = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    const rolled = rollRecipe(kit, before, { part: 'teeth', range: 0.5, random });
    expect(rolled.teeth.seed).not.toBe(before.teeth.seed);
    expect(rolled.teeth.care).toEqual(before.teeth.care);
    expect({ ...rolled, teeth: before.teeth }).toEqual(before);
  });

  it('keep the tongue behind them on every ready-made person', () => {
    const people = JSON.parse(dataFile('people/people.json').toString()) as { name: string; recipe: unknown }[];
    const shaper = new BodyShaper(kit);
    const kitItem = (kind: KitItem['kind']) => kit.items.find((item) => item.kind === kind)!;
    for (const { name, recipe } of people) {
      const { macros, details, teeth } = readRecipe(kit, recipe);
      shaper.shape(macros, details);
      const { item, toothOf } = dentureOf(kit, teeth);
      const gums = fitItem(item, shaper.positions);
      const tongue = fitItem(kitItem('tongue'), shaper.positions);
      const front = (places: Float32Array, only: (vertex: number) => boolean) => {
        let most = -Infinity;
        for (let vertex = 0; vertex < places.length / 3; vertex += 1) if (only(vertex)) most = Math.max(most, places[vertex * 3 + 2]);
        return most;
      };
      expect(front(gums, (vertex) => toothOf[vertex] < 0) - front(tongue, () => true), name).toBeGreaterThan(0.08);
    }
  }, 30000);
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { beadPictures, threadedOn } from '../../utils/character/beadwork';
import { fitItem } from '../../utils/character/fit';
import { BEAD_SETS, MOST_BEADS, NO_BEADS, readBeads, sameBeads, takesBeads } from '../../utils/character/hairBeads';
import { DYE_LOOKS, PLAIN_DYE, dyedTints, isDyed, naturalHair, paintedFor, readDye, sameDye, type HairDye } from '../../utils/character/hairDye';
import { hairLengths, hairOf } from '../../utils/character/hairLength';
import { sheetStrands, type StrandPlaces } from '../../utils/character/hairStrands';
import { CharacterKit, type KitItem } from '../../utils/character/kit';
import { readRecipe, startingRecipe, type CharacterRecipe } from '../../utils/character/recipe';
import { heldOf } from '../../utils/character/softParts';
import { wornItems } from '../../utils/character/worn';

let kit: CharacterKit;
let styles: KitItem[];
beforeAll(() => {
  const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
  styles = kit.items.filter(({ kind }) => kind === 'hair');
});

const strandsOf = (item: KitItem): StrandPlaces => item.grown?.strands ?? sheetStrands(item, () => fitItem(item, kit.basePositions));
const lowest = (item: KitItem): number => fitItem(item, kit.basePositions).reduce((least, value, at) => (at % 3 === 1 ? Math.min(least, value) : least), Infinity);
const highest = (values: ArrayLike<number>): number => Array.prototype.reduce.call(values, (most, value) => Math.max(most as number, value as number), -Infinity) as number;
const linear = (hex: string): number[] => [1, 3, 5].map((at) => (Number.parseInt(hex.slice(at, at + 2), 16) / 255) ** 2.2);

/** Whether an add-on can be drawn: every corner a vertex it has, every vertex held by three points of the body in full. */
const expectWhole = (item: KitItem, name: string): void => {
  expect(item.vertexCount, name).toBeGreaterThan(0);
  expect(item.vertexCount, name).toBeLessThan(65536);
  expect(highest(item.surface.corners), name).toBeLessThan(item.vertexCount);
  expect(highest(item.surface.triangles), name).toBeLessThan(item.surface.corners.length);
  expect(item.surface.uvs, name).toHaveLength(item.surface.corners.length * 2);
  expect(item.anchorOffsets.every(Number.isFinite), name).toBe(true);
  let off = 0;
  for (let at = 0; at < item.anchorWeights.length; at += 3) off = Math.max(off, Math.abs(item.anchorWeights[at] + item.anchorWeights[at + 1] + item.anchorWeights[at + 2] - 1));
  expect(off, name).toBeLessThan(1e-3);
};

describe('the colours of hair', () => {
  it('knows where along which strand every point of every style is', () => {
    for (const item of styles) {
      const { along, strand, home } = strandsOf(item);
      expect(along, item.id).toHaveLength(item.vertexCount);
      expect(home, item.id).toHaveLength(item.vertexCount * 3);
      expect(along.every((value) => value >= 0 && value <= 1), item.id).toBe(true);
      expect(strand.every((value) => value === -1 || (value >= 0 && value <= 1)), item.id).toBe(true);
    }
  }, 60000);

  it('leaves hair of one colour just as it is painted', () => {
    const look = { colour: '#6b4a2c', dye: PLAIN_DYE };
    expect(isDyed(look)).toBe(false);
    expect(paintedFor(look)).toEqual({ colour: '#6b4a2c', grey: 0, among: [1, 1, 1] });
    expect([...dyedTints(strandsOf(kit.item('hair-ponytail')!), null, look)].every((value) => Math.abs(value - 1) < 1e-6)).toBe(true);
  });

  it('paints no look darker than its brightest colour needs, so that a saved model can hold it', () => {
    const places = strandsOf(kit.item('hair-straight-bob')!);
    for (const colour of ['#0f0d0c', '#6b4a2c', '#c9a66b', '#dcd8d0']) for (const { id, of } of DYE_LOOKS) {
      const look = { colour, dye: { ...PLAIN_DYE, ...of(colour) } };
      const tints = dyedTints(places, null, look);
      expect(tints.every((value) => value >= 0 && value <= 1), `${id} on ${colour}`).toBe(true);
      if (id !== 'plain') expect(isDyed(look), `${id} on ${colour}`).toBe(true);
    }
  });

  it('has roots at the roots, ends at the ends, and halves on their sides', () => {
    const item = kit.item('hair-long-straight')!;
    const places = strandsOf(item);
    const shown = (dye: Partial<HairDye>) => {
      const look = { colour: '#2e2119', dye: { ...PLAIN_DYE, ...dye } };
      const painted = linear(paintedFor(look).colour);
      const tints = dyedTints(places, null, look);
      return (which: (point: number) => boolean): number[] => {
        const points = Array.from({ length: item.vertexCount }, (_, point) => point).filter(which);
        return [0, 1, 2].map((axis) => points.reduce((sum, point) => sum + tints[point * 3 + axis] * painted[axis], 0) / points.length);
      };
    };
    const red = shown({ roots: '#d01818', rootsReach: 0.3, melt: 0.2 });
    expect(red((point) => places.along[point] < 0.03)[0]).toBeGreaterThan(0.45);
    expect(red((point) => places.along[point] > 0.6)[0]).toBeLessThan(0.05);
    const blue = shown({ tips: '#1818d0', tipsReach: 0.3, melt: 0.2 });
    expect(blue((point) => places.along[point] < 0.4)[2]).toBeLessThan(0.05);
    expect(blue((point) => places.along[point] > 0.95)[2]).toBeGreaterThan(0.45);
    const half = shown({ streaks: '#e2d3b4', streaksWhere: 'left', streaksAmount: 1 });
    expect(half((point) => places.home[point * 3] > 0.1)[0]).toBeGreaterThan(5 * half((point) => places.home[point * 3] < -0.1)[0]);
  });

  it('gives brows and beards the colour that grows out', () => {
    expect(naturalHair({ hairColour: '#c9a66b', dye: PLAIN_DYE })).toBe('#c9a66b');
    expect(naturalHair({ hairColour: '#c9a66b', dye: { ...PLAIN_DYE, roots: '#4a3123' } })).toBe('#4a3123');
  });

  it('reads what was stored, and nothing else', () => {
    expect(readDye(undefined)).toEqual(PLAIN_DYE);
    expect(readDye({ roots: 'red', tips: '#C2417C', tipsReach: 7, streaksWhere: 'inside', grey: Number.NaN })).toEqual({ ...PLAIN_DYE, tips: '#c2417c', tipsReach: 1 });
    // How far a colour reaches says nothing while there is no such colour.
    expect(sameDye(PLAIN_DYE, { ...PLAIN_DYE, rootsReach: 0.9 })).toBe(true);
    expect(sameDye(PLAIN_DYE, { ...PLAIN_DYE, grey: 0.1 })).toBe(false);
  });
});

describe('how long hair is', () => {
  it('makes every style whole at its shortest and its longest, and as it was in between', () => {
    for (const item of styles) {
      const range = hairLengths(item.id);
      expect(hairOf(kit, item, 0), item.id).toBe(item);
      if (!range) {
        expect(hairOf(kit, item, -1), item.id).toBe(item);
        continue;
      }
      for (const length of range) {
        const made = hairOf(kit, item, length);
        expect(made.id).toBe(item.id);
        expectWhole(made, `${item.id} at ${length}`);
        // The same one again, or it would be put on anew on every change of anything.
        expect(hairOf(kit, item, length), item.id).toBe(made);
      }
    }
  }, 120000);

  it('hangs higher when it is cut and lower when it is let grow', () => {
    const drop = (id: string, length: number): number => lowest(hairOf(kit, kit.item(id)!, length));
    for (const id of ['hair-long-straight', 'hair-straight-bob', 'hair-ponytail', 'hair-long-braid', 'hair-box-braids']) expect(drop(id, -1), id).toBeGreaterThan(drop(id, 0) + 0.3);
    for (const id of ['hair-ponytail', 'hair-long-braid', 'hair-box-braids']) expect(drop(id, 1), id).toBeLessThan(drop(id, 0) - 0.3);
    // A kit style that is as long as it goes cannot be longer.
    expect(hairLengths('hair-long-straight')).toEqual([-1, 0]);
  }, 60000);

  it('is kept in a recipe within bounds, and is as made for older ones', () => {
    expect(readRecipe(kit, {}).hairLength).toBe(0);
    expect(readRecipe(kit, { hairLength: -9 }).hairLength).toBe(-1);
    expect(readRecipe(kit, { hairLength: 0.4 }).hairLength).toBe(0.4);
  });
});

describe('beads, cuffs and shells', () => {
  const wearing = (changes: Partial<CharacterRecipe>) => wornItems(kit, { ...startingRecipe('female'), ...changes }, kit.basePositions).find(({ kind }) => kind === 'beads');

  it('are worn in every style that hangs in cords, and in no other', () => {
    for (const item of styles) {
      expect(Boolean(item.grown?.cords.length), item.id).toBe(takesBeads(item.id));
      if (!takesBeads(item.id)) expect(wearing({ hair: item.id, hairBeads: { ...NO_BEADS, beads: 2 } }), item.id).toBeUndefined();
    }
    expect(wearing({ hair: null, hairBeads: { ...NO_BEADS, beads: 2 } })).toBeUndefined();
    expect(wearing({ hair: 'hair-box-braids', hairBeads: NO_BEADS })).toBeUndefined();
  });

  it('are whole, each held in one piece by the hair it is on, even with everything at its most', () => {
    const most = { ...NO_BEADS, beads: MOST_BEADS, size: 1, cuffs: 1, shells: 1 };
    for (const { id } of styles.filter((item) => takesBeads(item.id))) for (const cuff of ['band', 'coil', 'ring'] as const) {
      const name = `${cuff}s in ${id}`;
      const item = wearing({ hair: id, hairLength: 1, hairBeads: { ...most, cuff } })!;
      expectWhole(item, name);
      const held = heldOf(kit, item);
      const { hair, threaded } = threadedOn(item)!;
      expect(hair.id).toBe(id);
      expect(threaded[threaded.length - 1].to, name).toBe(item.vertexCount);
      let [apart, off] = [0, 0];
      for (const { from, to } of threaded) for (let vertex = from; vertex < to; vertex += 1) {
        let total = 0;
        for (let slot = 0; slot < 4; slot += 1) {
          total += held.weights[vertex * 4 + slot];
          if (held.weights[vertex * 4 + slot] !== held.weights[from * 4 + slot] || held.bones[vertex * 4 + slot] !== held.bones[from * 4 + slot]) apart += 1;
        }
        off = Math.max(off, Math.abs(total - 1));
      }
      expect(apart, name).toBe(0);
      expect(off, name).toBeLessThan(1e-4);
    }
  }, 120000);

  it('are made again only when something that shows is changed', () => {
    const worn = { ...NO_BEADS, beads: 2 };
    expect(wearing({ hair: 'hair-cornrows', hairBeads: worn })).toBe(wearing({ hair: 'hair-cornrows', hairBeads: { ...worn, metal: 'steel' } }));
    expect(wearing({ hair: 'hair-cornrows', hairBeads: worn })).not.toBe(wearing({ hair: 'hair-cornrows', hairBeads: { ...worn, beads: 3 } }));
    expect(sameBeads(worn, { ...worn, cuff: 'ring' })).toBe(true);
    expect(sameBeads(worn, { ...worn, colours: ['#112233'] })).toBe(false);
  });

  it('come in sets that read back as they are, and in nothing that cannot be made', () => {
    for (const { id, of } of BEAD_SETS) {
      const set = { ...NO_BEADS, ...of };
      expect(readBeads(JSON.parse(JSON.stringify(set))), id).toEqual(set);
      const { width, height, colour, surface } = beadPictures(set);
      expect([colour.length, surface.length], id).toEqual([width * height * 4, width * height * 4]);
    }
    expect(readBeads(null)).toEqual(NO_BEADS);
    expect(readBeads({ beads: 99, share: -1, shape: 'cube', colours: ['nope', '#ABCDEF', '#1', 4], metal: 'pearl', mixed: 'yes' }))
      .toEqual({ ...NO_BEADS, beads: MOST_BEADS, share: 0, colours: ['#abcdef'] });
  });
});

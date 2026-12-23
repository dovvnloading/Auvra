import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { BodyShaper } from '../../utils/character/body';
import { fitItem } from '../../utils/character/fit';
import { CharacterKit } from '../../utils/character/kit';
import { rollRecipe } from '../../utils/character/random';
import { dressedIn, readRecipe, startingRecipe, wearing } from '../../utils/character/recipe';
import { MOST_FINISHES, MOST_TRIMS } from '../../utils/character/tailor/clothShader';
import { TAILORED, tailoredNamed } from '../../utils/character/tailor/garments';
import { tucked } from '../../utils/character/tailor/layers';
import { openShop, type TailorOrder } from '../../utils/character/tailor/shop';
import { cutGarment } from '../../utils/character/tailor/tailor';
import { NO_WARDROBE, changedWardrobe, freshPiece, isTied, readWardrobe, separatesOf, wearsTailored } from '../../utils/character/tailor/wardrobe';
import { clothesOver } from '../../utils/character/worn';

const dataFile = (name: string) => readFileSync(resolve(__dirname, '../../data/character', name));

let kit: CharacterKit;
beforeAll(() => {
  const unpacked = gunzipSync(dataFile('body.kit'));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
});

/** Dice that always fall the same way. */
const dice = (seed: number) => {
  let now = seed >>> 0;
  return () => {
    now = (Math.imul(now, 1664525) + 1013904223) >>> 0;
    return now / 4294967296;
  };
};

describe('separate clothes', () => {
  it('reads stored clothes, dropping what is no garment or in the wrong place', () => {
    const read = readWardrobe({
      top: { garment: 'shirt', shape: { fit: 3, length: 'long' }, look: { fabric: 'linen', colour: '#ABCDEF', pattern: 'plaid', worn: -1, dirt: 0.4 } },
      bottom: { garment: 'coat' }, over: { garment: 'cape' }, tucked: 'yes',
    });
    const shirt = freshPiece('shirt');
    expect(read.top).toMatchObject({ garment: 'shirt', shape: { fit: 1, length: shirt.shape.length }, look: { fabric: 'linen', colour: '#abcdef', pattern: 'plain', worn: 0, dirt: 0.4 } });
    expect(read).toMatchObject({ bottom: null, over: null, tucked: false });
    expect(readWardrobe(JSON.parse(JSON.stringify(read)))).toEqual(read);
    expect(readWardrobe(undefined)).toEqual(NO_WARDROBE);
    expect(changedWardrobe(read, { ...read, top: { ...read.top!, look: { ...read.top!.look, dirt: 0 } }, tucked: true })).toEqual(['wearing top', 'wearing tucked']);
  });

  it('is sewn in its own colour unless its thread has one', () => {
    expect(freshPiece('tee', {}, { colour: '#27406b' }).look.thread).toBe('#27406b');
    expect(freshPiece('jeans', {}, { colour: '#1d1f24' }).look.thread).toBe(freshPiece('jeans').look.thread);
  });

  it('tells which of them is over a piercing', () => {
    const bare = { ...startingRecipe('male'), outfit: null };
    const dressed = { ...bare, clothes: { ...NO_WARDROBE, top: freshPiece('hoodie') } };
    expect(clothesOver(kit, dressed, 'navel')).toBe('Hoodie');
    expect(clothesOver(kit, dressed, 'lobe-l')).toBeNull();
    expect(clothesOver(kit, { ...bare, clothes: { ...NO_WARDROBE, top: freshPiece('tee', { length: 0, fit: 0 }) } }, 'navel')).toBeNull();
  });

  it('takes a whole outfit apart when one part of it is changed', () => {
    const suited = wearing(startingRecipe('male'), 'outfit', 'clothes-suit-tie');
    const changed = dressedIn(suited, 'top', 'roll-neck');
    expect(changed.outfit).toBeNull();
    expect(changed.clothes).toMatchObject({ top: { garment: 'roll-neck' }, bottom: { garment: 'chinos' }, over: { garment: 'blazer' }, neck: null, tucked: true });
    expect(dressedIn(suited, 'bottom', 'jeans').clothes).toMatchObject({ top: { garment: 'shirt' }, neck: { garment: 'tie' } });
    // Another tie takes the place of its own, and a scarf goes over it.
    expect(dressedIn(suited, 'neck', 'bow-tie')).toMatchObject({ outfit: null, clothes: { top: { garment: 'shirt' }, neck: { garment: 'bow-tie' } } });
    expect(dressedIn(suited, 'neck', 'scarf')).toMatchObject({ outfit: 'clothes-suit-tie', clothes: { top: null, neck: { garment: 'scarf' } } });
    expect(dressedIn(suited, 'top', null)).toMatchObject({ outfit: null, clothes: { top: null, bottom: { garment: 'chinos' } } });
    expect(dressedIn(suited, 'over', 'coat')).toMatchObject({ outfit: 'clothes-suit-tie', clothes: { top: null, over: { garment: 'coat' } } });
    const outfits = kit.items.filter(({ kind, slot }) => kind === 'clothes' && slot === 'outfit');
    expect(outfits.length).toBeGreaterThan(0);
    for (const { id } of outfits) expect(readWardrobe(separatesOf(id, {}))).toEqual(separatesOf(id, {}));
  });

  it('wears a dress on its own, and an outfit instead of a top and a bottom', () => {
    const dressed = dressedIn(dressedIn(startingRecipe('female'), 'bottom', 'skirt'), 'top', 'dress');
    expect(dressed.clothes).toMatchObject({ top: { garment: 'dress' }, bottom: null });
    expect(dressedIn(dressed, 'top', 'tee').clothes.bottom?.garment).toBe('jeans');
    expect(wearsTailored(wearing(dressed, 'outfit', 'clothes-blouse-skirt').clothes)).toBe(false);
  });

  it('dresses people at random in clothes that go together', () => {
    const womens = new Set(['dress', 'skirt', 'pleated-skirt', 'leggings']);
    const seen = new Set<string>();
    const extras = new Set<string>();
    for (const body of ['male', 'female'] as const) {
      const random = dice(body === 'male' ? 7 : 8);
      for (let roll = 0; roll < 120; roll += 1) {
        const recipe = rollRecipe(kit, startingRecipe(body), { part: 'clothes', range: 0.5, random });
        const { top, bottom, over, neck, hands, waist, tucked: isTucked } = recipe.clothes;
        for (const piece of [neck, hands, waist]) if (piece) extras.add(piece.garment);
        if (recipe.glasses) extras.add('glasses');
        if (isTied({ neck })) expect([top?.garment, isTucked]).toEqual(['shirt', true]);
        expect(Boolean(recipe.outfit)).toBe(!top);
        expect(kit.item(recipe.shoes!)?.slot).toBe('shoes');
        if (top) expect(Boolean(bottom)).toBe(top.garment !== 'dress');
        for (const piece of [top, bottom, over]) {
          if (!piece) continue;
          seen.add(piece.garment);
          if (body === 'male') expect(womens.has(piece.garment)).toBe(false);
        }
        const read = readRecipe(kit, JSON.parse(JSON.stringify(recipe)));
        expect([read.clothes, read.glasses]).toEqual([recipe.clothes, recipe.glasses]);
      }
    }
    expect([...seen].sort()).toEqual(TAILORED.filter(({ slot }) => ['top', 'bottom', 'over'].includes(slot)).map(({ id }) => id).sort());
    for (const extra of ['belt', 'scarf', 'tie', 'glasses']) expect([...extras]).toContain(extra);
  });
});

describe('the tailor', () => {
  it('cuts every garment within what its pictures can show', () => {
    for (const { id, making } of TAILORED) {
      const { shape, look } = freshPiece(id, { open: 0.4 });
      const { cloth, flat } = cutGarment(kit, making(shape, look.fabric));
      expect(cloth.sewn.finishes.length / 4, id).toBeLessThanOrEqual(MOST_FINISHES);
      expect(cloth.trims.length, id).toBeLessThanOrEqual(MOST_TRIMS);
      expect(cloth.sewn.soup.every(Number.isFinite), id).toBe(true);
      expect(flat.uvs.every((value) => value >= 0 && value <= 1), id).toBe(true);
    }
  }, 180_000);

  it('makes clothes in layers that lie over one another and over the shoes', () => {
    const shaper = new BodyShaper(kit);
    shaper.shape({ ...startingRecipe('male').macros, weight: 0.7 }, {});
    const positions = shaper.positions.slice();
    const pieceOf = (slot: 'top' | 'bottom' | 'over', garment: string) => {
      const { shape, look } = freshPiece(garment);
      return { slot, garment, shape, fabric: look.fabric };
    };
    const order: TailorOrder = { positions, pieces: [pieceOf('bottom', 'jeans'), pieceOf('top', 'tee'), pieceOf('over', 'denim-jacket')], under: [kit.item('clothes-white-trainers')!] };
    const shop = openShop(kit);
    const { made, under } = shop(order);
    expect(made.map(({ tailored }) => tailored?.garment)).toEqual(['jeans', 'tee', 'denim-jacket']);
    expect(under.map(({ id }) => id)).toEqual(['clothes-white-trainers']);
    for (const item of made) {
      expect(fitItem(item, positions).every(Number.isFinite)).toBe(true);
      expect(item.vertexCount).toBeLessThan(65_536);
      expect(tailoredNamed(item.tailored!.garment)?.label).toBe(item.label);
    }
    // What lies under the jacket already has nothing left to be drawn in.
    const [, tee, jacket] = made;
    const again = tucked(kit, positions, tee, [jacket]);
    const moved = again.anchorOffsets.reduce((most, value, at) => Math.max(most, Math.abs(value - tee.anchorOffsets[at])), 0);
    expect(moved).toBeLessThan(0.05);
    // The same order is made the same, at once.
    expect(shop(order).made.map(({ anchorOffsets }) => anchorOffsets)).toEqual(made.map(({ anchorOffsets }) => anchorOffsets));
  }, 120_000);
});

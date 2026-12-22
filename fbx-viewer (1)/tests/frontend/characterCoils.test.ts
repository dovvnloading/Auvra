import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { BodyShaper } from '../../utils/character/body';
import { COILY_STYLES, beardCoils, coilyStyle } from '../../utils/character/coilyHair';
import { fitItem } from '../../utils/character/fit';
import { CharacterKit } from '../../utils/character/kit';
import { rollRecipe } from '../../utils/character/random';
import { readRecipe, startingRecipe, type CharacterRecipe } from '../../utils/character/recipe';
import { SCALP_SIZE, scalpPicture, scalpPlace } from '../../utils/character/scalp';
import { steadyRandom, type Vector } from '../../utils/character/vectors';

let kit: CharacterKit;
let people: { name: string; recipe: CharacterRecipe }[];
beforeAll(() => {
  const read = (file: string) => readFileSync(resolve(__dirname, '../../data/character', file));
  const unpacked = gunzipSync(read('body.kit'));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
  people = (JSON.parse(read('people/people.json').toString()) as { name: string; recipe: unknown }[]).map(({ name, recipe }) => ({ name, recipe: readRecipe(kit, recipe) }));
});

const african = ({ macros }: CharacterRecipe): number => macros.african / (macros.african + macros.asian + macros.caucasian);

describe('coily hair', () => {
  it('grows every style whole, off the face, and to fit everyone', () => {
    const shaper = new BodyShaper(kit);
    const bodies = people.map(({ name, recipe }) => {
      shaper.shape(recipe.macros, recipe.details);
      return { name, positions: Float32Array.from(shaper.positions) };
    });
    for (const { id, label } of COILY_STYLES) {
      const item = kit.item(id)!;
      expect(item.label).toBe(label);
      const { vertexCount, surface, grown } = item;
      expect(vertexCount, id).toBeGreaterThan(3000);
      expect(vertexCount, id).toBeLessThan(65536);
      expect(surface.uvs, id).toHaveLength(vertexCount * 2);
      expect(surface.triangles.every((corner) => corner < vertexCount), id).toBe(true);
      expect(grown!.tints, id).toHaveLength(vertexCount * 3);
      let bent = 0;
      for (let at = 0; at < vertexCount * 3; at += 3) bent = Math.max(bent, Math.abs(Math.hypot(...grown!.normals.subarray(at, at + 3)) - 1));
      expect(bent, id).toBeLessThan(1e-3);

      const plain = fitItem(item, kit.basePositions);
      let onFace = 0;
      for (let at = 0; at < plain.length; at += 3) {
        if (Math.abs(plain[at]) < 0.4 && plain[at + 1] > 6.4 && plain[at + 1] < 7.5 && plain[at + 2] > 1.2) onFace += 1;
      }
      expect(onFace, id).toBe(0);
      // On another body it moves with the head, but is not torn: no edge grows many times longer.
      for (const { name, positions } of bodies) {
        const places = fitItem(item, positions);
        expect(places.every(Number.isFinite), `${id} on ${name}`).toBe(true);
        let torn = 0;
        for (let at = 0; at < surface.triangles.length; at += 3) {
          const [a, b] = [surface.triangles[at] * 3, surface.triangles[at + 1] * 3];
          const long = (from: ArrayLike<number>) => Math.hypot(from[a] - from[b], from[a + 1] - from[b + 1], from[a + 2] - from[b + 2]);
          torn = Math.max(torn, long(places) - long(plain) * 1.6);
        }
        expect(torn, `${id} on ${name}`).toBeLessThan(0.09);
      }
    }
  }, 120000);

  it('shows roots on the scalp and nowhere else', () => {
    const [crown, forehead, nose, nape, behindEar]: Vector[] = [[0, 8.45, 0.5], [0, 7.7, 1.5], [0, 7.1, 1.7], [0, 6.55, -0.1], [0.7, 7.0, 0.1]];
    for (const { id, cover } of COILY_STYLES) {
      for (const bare of [forehead, nose, nape]) expect(cover(bare), `${id} at ${bare.join()}`).toBeLessThan(0.02);
      const picture = scalpPicture(kit, cover);
      expect(picture.some((share) => share > 200), id).toBe(true);
      // What lies past the picture's edge is drawn as its edge is, so that has to be bare: hair would run down the neck.
      let edge = 0;
      for (let at = 0; at < SCALP_SIZE; at += 1) {
        edge = Math.max(edge, picture[at], picture[(SCALP_SIZE - 1) * SCALP_SIZE + at], picture[at * SCALP_SIZE], picture[at * SCALP_SIZE + SCALP_SIZE - 1]);
      }
      expect(edge, id).toBe(0);
      expect(scalpPlace(nape).every((value) => value > 0 && value < 1)).toBe(true);
    }
    const { cover } = coilyStyle('hair-fade')!;
    expect(cover(crown)).toBeGreaterThan(0.95);
    expect(cover(behindEar)).toBeLessThan(0.15);
  }, 120000);

  it('is what Black people wear, ready-made or by chance', () => {
    for (const { name, recipe } of people) expect(Boolean(coilyStyle(recipe.hair)), name).toBe(african(recipe) >= 0.5);

    const random = steadyRandom(77);
    const worn = new Set<string | null>();
    for (let one = 0; one < 160; one += 1) {
      const rolled = rollRecipe(kit, startingRecipe('female'), { part: 'person', range: 0.6, random });
      const share = african(rolled);
      if (share >= 0.5) {
        expect(rolled.hair === null || Boolean(coilyStyle(rolled.hair)), String(rolled.hair)).toBe(true);
        worn.add(rolled.hair);
        expect(beardCoils(rolled)).toBe(true);
      } else if (share <= 0.2) expect(coilyStyle(rolled.hair)).toBeUndefined();
    }
    expect(worn.size).toBeGreaterThan(8);
  });

  it('opens characters saved with the first short afro', () => {
    const recipe = readRecipe(kit, { ...startingRecipe('female'), hair: 'hair-short-afro' });
    expect(recipe.hair).toBe('hair-short-afro');
    expect(kit.items.filter(({ id }) => id === 'hair-short-afro')).toHaveLength(1);
    expect(kit.item('hair-short-afro')!.material.coils).toBeGreaterThan(0);
  });
});

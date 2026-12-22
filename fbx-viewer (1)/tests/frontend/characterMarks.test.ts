import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { inkOf } from '../../utils/character/designPictures';
import { DESIGNS, isDesign } from '../../utils/character/designs';
import { CharacterKit } from '../../utils/character/kit';
import { changedAreas, designEdge, designUnder } from '../../utils/character/markReach';
import { MARK_SETS, randomTattoos } from '../../utils/character/markSets';
import { blendRecipes } from '../../utils/character/blend';
import { changedSettings, readRecipe, startingRecipe } from '../../utils/character/recipe';
import {
  MOST_LAYERS, NO_MARKS, SUBSTANCES, movedLayer, otherSide, readMarks, sameMarks, thinnedPoints, withLayer, withStrokes,
  type MarkLayer, type Placed, type Stroke, type StrokePoint,
} from '../../utils/character/skinMarks';
import { SKIN_PARTS } from '../../utils/character/skinParts';
import { reachOf } from '../../utils/character/skinReach';
import { LETTER_STYLES, wordsLaid } from '../../utils/character/tattooLetters';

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

const FOREARM: readonly [number, number, number] = [3.93, 3.06, 1.24];
const stroke = (points: readonly StrokePoint[] = [[...FOREARM, 1], [4.1, 2.8, 1.5, 0.5]], more: Partial<Stroke> = {}): Stroke => ({ points, size: 8, soft: 0.3, flow: 1, colour: '#c22f2f', rub: false, both: false, ...more });
const painted = (more: Partial<MarkLayer> = {}): MarkLayer => ({ kind: 'paint', name: null, strength: 1, hidden: false, strokes: [stroke()], placed: null, ...more });
const placed = (more: Partial<Placed> = {}): MarkLayer => painted({
  kind: 'ink', strokes: [], placed: { design: DESIGNS[0].id, at: FOREARM, size: 80, turn: 0, colours: [], flip: false, both: false, words: '', letters: '', picture: null, ...more },
});
const far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('marks on the skin', () => {
  it('come back from a saved character as they were', () => {
    const marks = [painted({ name: 'War paint', strength: 0.5 }), placed({ both: true, turn: -30, colours: ['#223355'] }), placed({ design: 'text', words: 'Stay gold', letters: LETTER_STYLES[0].id })];
    expect(sameMarks(readMarks(JSON.parse(JSON.stringify(marks))), marks)).toBe(true);
    const recipe = { ...startingRecipe('male'), marks };
    const read = readRecipe(kit, JSON.parse(JSON.stringify(recipe)));
    expect(sameMarks(read.marks, marks)).toBe(true);
    expect(changedSettings(recipe, read)).toEqual([]);
    expect(changedSettings(recipe, { ...recipe, marks: [] })).toEqual(['marks']);
  });

  it('leave out what is not a mark, and keep numbers within reach', () => {
    expect(readMarks(undefined)).toBe(NO_MARKS);
    expect(readMarks([null, 4, {}, { kind: 'lava', strokes: [stroke()] }, painted({ strokes: [] }), painted({ strokes: [stroke([[99, 0, 0, 1]])] })])).toBe(NO_MARKS);
    const [layer] = readMarks([painted({ strength: 7, strokes: [stroke(undefined, { size: 1e9, colour: 'url(x)' })] })]);
    expect(layer.strength).toBe(1);
    expect(layer.strokes[0].size).toBeLessThanOrEqual(60);
    expect(layer.strokes[0].colour).toMatch(/^#[0-9a-f]{6}$/);
    // A picture of one's own is a picture kept inside the character, never an address to go and ask.
    expect(readMarks([placed({ design: 'own', picture: 'https://example.com/a.png' })])).toBe(NO_MARKS);
    expect(readMarks([placed({ design: 'own', picture: 'data:image/webp;base64,AAAA' })])).toHaveLength(1);
    expect(readMarks(Array.from({ length: MOST_LAYERS + 9 }, () => painted()))).toHaveLength(MOST_LAYERS);
  });

  it('go on the layer that is painted on, or on a new one over the rest', () => {
    const first = withStrokes(NO_MARKS, null, 'paint', [stroke()])!;
    const second = withStrokes(first.marks, first.at, 'paint', [stroke()])!;
    expect(second.marks).toHaveLength(1);
    expect(second.marks[0].strokes).toHaveLength(2);
    const other = withStrokes(second.marks, second.at, 'blood', [stroke()])!;
    expect(other.marks.map(({ kind }) => kind)).toEqual(['paint', 'blood']);
    expect(other.at).toBe(1);
    // There is nothing to rub out on a new layer, and no room past the last.
    expect(withStrokes(NO_MARKS, null, 'paint', [stroke(undefined, { rub: true })])).toBeNull();
    expect(withStrokes(Array.from({ length: MOST_LAYERS }, () => painted()), null, 'blood', [stroke()])).toBeNull();
    expect(movedLayer(other.marks, 1, 0).map(({ kind }) => kind)).toEqual(['blood', 'paint']);
    expect(withLayer(other.marks, 0, null).map(({ kind }) => kind)).toEqual(['blood']);
  });

  it('keep the shape of a stroke with fewer places', () => {
    const wave = Array.from({ length: 200 }, (_, at): StrokePoint => [at / 100, Math.sin(at / 20) / 5, 0, 1]);
    const thin = thinnedPoints(wave, 0.004);
    expect(thin.length).toBeLessThan(60);
    expect([thin[0], thin.at(-1)]).toEqual([wave[0], wave.at(-1)]);
    const straight = Array.from({ length: 50 }, (_, at): StrokePoint => [at / 50, 0, 0, 1]);
    expect(thinnedPoints(straight, 0.004)).toHaveLength(2);
  });

  it('go over with the person when two people are blended', () => {
    const a = startingRecipe('female');
    const b = { ...a, marks: [painted()] };
    expect(blendRecipes(kit, a, b, 1, 'person').marks).toBe(b.marks);
    expect(blendRecipes(kit, a, b, 0, 'person').marks).toBe(a.marks);
  });
});

describe('where marks are', () => {
  it('paints again only the part of the skin a new stroke is on', () => {
    const reach = reachOf(kit);
    const before = [painted()];
    const after = [painted({ strokes: [...before[0].strokes, stroke([[4.0, 2.9, 1.4, 1]])] })];
    const areas = changedAreas(reach, before, after, 'body', 4096)!;
    expect(areas.length).toBeGreaterThan(0);
    const share = areas.reduce((sum, { width, height }) => sum + width * height, 0) / 4096 ** 2;
    expect(share).toBeLessThan(0.1);
    // None of it is on the face.
    expect(changedAreas(reach, before, after, 'face', 2048)).toEqual([]);
    for (const part of SKIN_PARTS) expect(changedAreas(reach, before, before, part, 2048)).toEqual([]);
  });

  it('finds the design under a place, the one on top first and none that is hidden', () => {
    const marks = [placed(), placed({ size: 40 })];
    expect(designUnder(kit, marks, FOREARM)).toBe(1);
    expect(designUnder(kit, withLayer(marks, 1, { hidden: true }), FOREARM)).toBe(0);
    expect(designUnder(kit, marks, [0, 7, 1.6])).toBeNull();
    expect(designUnder(kit, [placed({ both: true })], otherSide(FOREARM))).toBe(0);
    expect(designUnder(kit, [placed()], otherSide(FOREARM))).toBeNull();
  });

  it('draws a frame round a design along the skin', () => {
    const { basePositions } = kit;
    const edge = designEdge(kit, placed({ size: 60 }).placed!, 1);
    expect(edge.length).toBeGreaterThan(8);
    const { faces } = reachOf(kit);
    for (const { triangle, shares } of edge) {
      const place = [0, 1, 2].map((axis) => faces[triangle].reduce((sum, vertex, corner) => sum + basePositions[vertex * 3 + axis] * shares[corner], 0));
      expect(far(place, FOREARM)).toBeLessThan(0.9);
    }
  });
});

describe('what comes ready made', () => {
  it('has a picture for every design and for everything there is to paint with', () => {
    expect(new Set(DESIGNS.map(({ id }) => id)).size).toBe(DESIGNS.length);
    for (const { id } of DESIGNS) expect(existsSync(resolve(__dirname, `../../data/character/marks/${id}.webp`)), id).toBe(true);
    for (const { id } of SUBSTANCES) expect(existsSync(resolve(__dirname, `../../data/character/paints/${id}.jpg`)), id).toBe(true);
  });

  it('puts every set on the skin, with designs there are', () => {
    const reach = reachOf(kit);
    for (const set of MARK_SETS) {
      const marks = set.make(kit);
      expect(marks.length, set.id).toBeGreaterThan(0);
      expect(sameMarks(readMarks(JSON.parse(JSON.stringify(marks))), marks), set.id).toBe(true);
      for (const { placed: design, strokes } of marks) {
        if (design) {
          expect(isDesign(design.design), `${set.id} ${design.design}`).toBe(true);
          expect(far(reach.nearest(design.at).at, design.at), `${set.id} ${design.design}`).toBeLessThan(0.12);
        }
        for (const { points } of strokes) for (const point of points) expect(far(reach.nearest([point[0], point[1], point[2]]).at, point), set.id).toBeLessThan(0.02);
      }
    }
  });

  it('throws tattoos that are the same for the same dice, and no more than asked for', () => {
    expect(sameMarks(randomTattoos(5, dice(11)), randomTattoos(5, dice(11)))).toBe(true);
    for (let seed = 1; seed < 40; seed += 1) {
      const marks = randomTattoos(1 + (seed % 6), dice(seed));
      expect(marks.length).toBeGreaterThan(0);
      expect(marks.length).toBeLessThanOrEqual(1 + (seed % 6));
      expect(marks.every(({ kind, placed: design }) => kind === 'ink' && design && isDesign(design.design))).toBe(true);
    }
  });

  it('writes words in every alphabet', () => {
    for (const { id } of LETTER_STYLES) {
      const { laid, wide, high } = wordsLaid('Stay gold', id);
      expect(laid.length, id).toBeGreaterThanOrEqual(8);
      expect(wide, id).toBeGreaterThan(high);
      expect(wordsLaid('Stay gold forever', id).wide, id).toBeGreaterThan(wide);
    }
  });
});

describe('ink', () => {
  const pixels = (...colours: readonly (readonly [number, number, number, number])[]) => ({ data: Uint8ClampedArray.from(colours.flat()), width: colours.length, height: 1 });

  it('is what a picture on white has on it', () => {
    const ink = inkOf(pixels([255, 255, 255, 255], [0, 0, 0, 255], [255, 0, 0, 255]), null);
    expect(ink[3]).toBe(0);
    expect(ink[7]).toBe(255);
    expect([...ink.slice(8, 12)]).toEqual([255, 0, 0, 255]);
  });

  it('keeps the white of a picture with a clear background', () => {
    const ink = inkOf(pixels([0, 0, 0, 0], [255, 255, 255, 255]), null);
    expect(ink[3]).toBe(0);
    expect([...ink.slice(4, 8)]).toEqual([255, 255, 255, 255]);
  });

  it('can all be of one colour', () => {
    const ink = inkOf(pixels([0, 0, 0, 255], [255, 255, 255, 255]), '#0000ff');
    expect([...ink.slice(0, 4)]).toEqual([0, 0, 255, 255]);
    expect(ink[7]).toBe(0);
  });
});

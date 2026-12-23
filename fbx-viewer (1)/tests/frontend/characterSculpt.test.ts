import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { BodyShaper, canDiffer, type OwnShape } from '../../utils/character/body';
import { blendRecipes } from '../../utils/character/blend';
import { CharacterKit } from '../../utils/character/kit';
import { liningOf } from '../../utils/character/mouth';
import { readRecipe, startingRecipe, withShape, withShapesOn, shapesOn } from '../../utils/character/recipe';
import { evenSculpt, headShares, moveSculpt, packSculpt, sculptSkin, unpackSculpt, type SculptBrush } from '../../utils/character/sculpt';
import { vertexNormals } from '../../utils/character/surface';
import { readAt, type Vector } from '../../utils/character/vectors';

const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
const kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
const COUNT = kit.bodyVertexCount;
const PLAIN = startingRecipe('male');
const skin = sculptSkin(kit);
const BRUSH: SculptBrush = { kind: 'swell', size: 20, strength: 1, turned: false, both: false };

const shaped = (own: Partial<OwnShape> = {}, details = {}): Float32Array => {
  const shaper = new BodyShaper(kit);
  shaper.shape(PLAIN.macros, details, undefined, { uneven: {}, sculpt: null, ...own });
  return shaper.positions.slice();
};
const plain = shaped();
const nearest = (x: number, y: number, z: number, places: Float32Array = plain): number => {
  let [best, least] = [0, Infinity];
  for (let vertex = 0; vertex < COUNT; vertex += 1) {
    const off = Math.hypot(places[vertex * 3] - x, places[vertex * 3 + 1] - y, places[vertex * 3 + 2] - z);
    if (off < least) [best, least] = [vertex, off];
  }
  return best;
};
/** Goes over a vertex with a brush, `times` over. */
const brushed = (vertex: number, change: Partial<SculptBrush>, times = 1, from: string | null = null): Float32Array => {
  const offsets = unpackSculpt(from, COUNT);
  const places = plain.slice(0, COUNT * 3);
  for (let at = 0; at < offsets.length; at += 1) places[at] += offsets[at];
  for (let time = 0; time < times; time += 1) {
    const normals = vertexNormals(kit.body, places, COUNT);
    moveSculpt(skin, offsets, skin.dab(places, normals, offsets, vertex, readAt(places, vertex * 3), { ...BRUSH, ...change }), places);
  }
  return offsets;
};
const moved = (offsets: Float32Array): number[] => Array.from({ length: COUNT }, (_, vertex) => vertex).filter((vertex) => Math.hypot(...readAt(offsets, vertex * 3)) > 1e-5);
const farthest = (a: Float32Array, b: Float32Array): number => a.reduce((most, value, at) => Math.max(most, Math.abs(value - b[at])), 0);

const top = Math.max(...Array.from({ length: COUNT }, (_, vertex) => plain[vertex * 3 + 1]));
/** On the character's left cheek. */
const CHEEK = nearest(0.5, top - 1.6, 1.1);

describe('a sculpture as it is kept', () => {
  it('comes back as it was, to within its steps', () => {
    const offsets = brushed(CHEEK, {}, 3);
    const packed = packSculpt(offsets)!;
    expect(farthest(unpackSculpt(packed, COUNT), offsets)).toBeLessThan(0.00026);
    expect(packSculpt(unpackSculpt(packed, COUNT))).toBe(packed);
    expect(packSculpt(new Float32Array(COUNT * 3))).toBeNull();
  });

  it('is kept by a recipe, and what is none is left out', () => {
    const sculpt = packSculpt(brushed(CHEEK, {}));
    expect(readRecipe(kit, JSON.parse(JSON.stringify({ ...PLAIN, sculpt }))).sculpt).toBe(sculpt);
    for (const wrong of ['not one', 'gICAgICAgICA', '////', 12, {}, '']) expect(readRecipe(kit, { ...PLAIN, sculpt: wrong }).sculpt, String(wrong)).toBeNull();
    const { sculpt: _, uneven: __, ...older } = PLAIN;
    expect(readRecipe(kit, older)).toMatchObject({ sculpt: null, uneven: {} });
  });

  it('is blended by parts', () => {
    const offsets = new Float32Array(COUNT * 3).fill(0.1);
    const other = { ...PLAIN, sculpt: packSculpt(offsets) };
    const face = unpackSculpt(blendRecipes(kit, PLAIN, other, 1, 'face').sculpt, COUNT);
    const head = headShares(kit);
    const [cheek, foot] = [CHEEK, nearest(1, 0, 0.5)];
    expect(head[cheek]).toBe(1);
    expect(face[cheek * 3]).toBeCloseTo(0.1, 3);
    expect(face[foot * 3]).toBe(0);
    expect(unpackSculpt(blendRecipes(kit, PLAIN, other, 0.5, 'person').sculpt, COUNT)[foot * 3]).toBeCloseTo(0.05, 3);
  });
});

describe('what goes with sculpted skin', () => {
  it('goes along whole where all of it is moved', () => {
    const by: Vector = [0.2, -0.3, 0.4];
    const offsets = new Float32Array(COUNT * 3).map((_, at) => by[at % 3]);
    const out = new Float32Array(shaped({ sculpt: packSculpt(offsets) }));
    // Hair, eyes, teeth and joints hang from these.
    for (let vertex = 0; vertex * 3 < out.length; vertex += 7) {
      for (let axis = 0; axis < 3; axis += 1) expect(out[vertex * 3 + axis] - plain[vertex * 3 + axis]).toBeCloseTo(by[axis], 2);
    }
  });

  it('is only what is near', () => {
    const sculpt = packSculpt(brushed(CHEEK, {}, 6));
    const out = shaped({ sculpt });
    const foot = nearest(1, 0, 0.5);
    expect(readAt(out, foot * 3)).toEqual(readAt(plain, foot * 3));
    expect(Math.hypot(...readAt(out, CHEEK * 3).map((value, axis) => value - plain[CHEEK * 3 + axis]))).toBeGreaterThan(0.03);
    const eyes = kit.items.find(({ kind }) => kind === 'eyes')!;
    const anchors = [...new Set(eyes.anchorVertices)].filter((vertex) => vertex >= COUNT);
    expect(anchors.length).toBeGreaterThan(20);
    // An eye keeps its shape whatever is done beside it.
    const off = anchors.map((vertex) => readAt(out, vertex * 3).map((value, axis) => value - plain[vertex * 3 + axis]));
    for (const side of [1, -1]) {
      const own = off.filter((_, at) => Math.sign(plain[anchors[at] * 3]) === side);
      expect(Math.max(...own.map((one) => Math.hypot(...one.map((value, axis) => value - own[0][axis]))))).toBeLessThan(1e-5);
    }
  });
});

describe('sculpting brushes', () => {
  it('do the same on both sides, or only where they are', () => {
    const one = brushed(CHEEK, {});
    expect(moved(one).every((vertex) => plain[vertex * 3] > 0)).toBe(true);
    const both = brushed(CHEEK, { both: true });
    for (const vertex of moved(one)) {
      const twin = skin.twins[vertex];
      expect(both[twin * 3]).toBeCloseTo(-both[vertex * 3], 5);
      expect(both[twin * 3 + 1]).toBeCloseTo(both[vertex * 3 + 1], 5);
    }
    expect(moved(both)).toHaveLength(moved(one).length * 2);
  });

  it('swell outwards and sink in, crease, flatten and put back', () => {
    const normal = readAt(vertexNormals(kit.body, plain, COUNT), CHEEK * 3);
    const out = (offsets: Float32Array) => readAt(offsets, CHEEK * 3).reduce((sum, value, axis) => sum + value * normal[axis], 0);
    expect(out(brushed(CHEEK, {}))).toBeGreaterThan(0.005);
    expect(out(brushed(CHEEK, { turned: true }))).toBeLessThan(-0.005);
    expect(out(brushed(CHEEK, { kind: 'crease' }))).toBeLessThan(-0.005);
    const bump = packSculpt(brushed(CHEEK, {}, 5));
    const high = out(unpackSculpt(bump, COUNT));
    for (const kind of ['smooth', 'flatten', 'restore'] as const) expect(out(brushed(CHEEK, { kind }, 3, bump)), kind).toBeLessThan(high * 0.9);
  });

  it('leave the next finger and the other lip alone', () => {
    const fingers = Array.from({ length: COUNT }, (_, vertex) => vertex).filter((vertex) => plain[vertex * 3] > 0);
    // The tip of the longest finger, held from a place on it: a brush as wide as the hand's gaps finds no other finger.
    const tip = fingers.reduce((best, vertex) => (plain[vertex * 3] > plain[best * 3] ? vertex : best));
    const bones = (vertex: number) => [0, 1, 2, 3].filter((slot) => kit.weightValues[vertex * 4 + slot] > 60).map((slot) => kit.bones[kit.weightBones[vertex * 4 + slot]].name.replace(/\d+$/, ''));
    const [finger] = bones(tip);
    expect(moved(brushed(tip, { size: 24 })).every((vertex) => bones(vertex).includes(finger))).toBe(true);
    // Nor the inside of the mouth, which goes with the skin before it.
    const lining = liningOf(kit);
    expect(moved(brushed(CHEEK, { size: 40 }, 2)).some((vertex) => lining.has(vertex))).toBe(false);
  });

  it('never push skin through the teeth', () => {
    const offsets = brushed(CHEEK, { turned: true, size: 25 }, 60);
    let held = 0;
    for (const [vertex, { out, most }] of skin.room) {
      const depth = -readAt(offsets, vertex * 3).reduce((sum, value, axis) => sum + value * out[axis], 0);
      expect(depth).toBeLessThanOrEqual(most + 1e-4);
      if (depth > most * 0.9) held += 1;
    }
    expect(held).toBeGreaterThan(0);
  });

  it('can have one side made like the other', () => {
    const one = packSculpt(brushed(CHEEK, {}, 3));
    const copied = unpackSculpt(evenSculpt(kit, skin, one, 1), COUNT);
    const own = unpackSculpt(one, COUNT);
    expect(copied[CHEEK * 3 + 2]).toBeCloseTo(own[CHEEK * 3 + 2], 3);
    expect(copied[skin.twins[CHEEK] * 3 + 2]).toBeCloseTo(own[CHEEK * 3 + 2], 3);
    expect(evenSculpt(kit, skin, one, -1)).toBeNull();
    expect(unpackSculpt(evenSculpt(kit, skin, one, 0), COUNT)[CHEEK * 3 + 2]).toBeCloseTo(own[CHEEK * 3 + 2] / 2, 3);
  });
});

describe('shapes of one side', () => {
  const slider = (id: string) => kit.sliders.find((one) => one.id === id)!;

  it('leave the other side as it is', () => {
    // One with shapes of its own for each side, and one the kit has only for both.
    for (const id of ['ear-scale-decr-incr', 'mouth-angles-down-up', 'measure-calf-circ-decr-incr']) {
      const { details, uneven } = withShape(kit, { ...PLAIN, details: {} }, slider(id), 0.8, 'left');
      const [one, both] = [shaped({ uneven }, details), shaped({}, { [id]: 0.8 })];
      let most = 0;
      for (let vertex = 0; vertex < COUNT; vertex += 1) {
        const x = kit.basePositions[vertex * 3];
        if (Math.abs(x) < 0.2) continue;
        const wanted = readAt(x > 0 ? both : plain, vertex * 3);
        most = Math.max(most, Math.hypot(...readAt(one, vertex * 3).map((value, axis) => value - wanted[axis])));
      }
      expect(most, id).toBeLessThan(2e-4);
      expect(farthest(one, plain), id).toBeGreaterThan(0.02);
    }
  });

  it('are none for what shapes the middle, or moves it to a side', () => {
    for (const id of ['chin-height-decr-incr', 'head-trans-in-out', 'asym-nose-1-l-r']) expect(canDiffer(kit, slider(id)), id).toBe(false);
    expect(withShape(kit, { ...PLAIN, details: {} }, slider('chin-height-decr-incr'), 0.5, 'left')).toMatchObject({ details: { 'chin-height-decr-incr': 0.5 }, uneven: {} });
  });

  it('are set side by side and read back', () => {
    const ear = slider('ear-scale-decr-incr');
    const uneven = withShape(kit, withShape(kit, { ...PLAIN, details: {} }, ear, 1, 'left'), ear, -0.4, 'right');
    expect(shapesOn(kit, uneven, 'left')[ear.id]).toBeCloseTo(1, 4);
    expect(shapesOn(kit, uneven, 'right')[ear.id]).toBeCloseTo(-0.4, 4);
    expect(readRecipe(kit, uneven).uneven).toEqual(uneven.uneven);
    // Set for both, the difference stays as far as there is room for it.
    const both = withShape(kit, uneven, ear, 0.9, 'both');
    expect(shapesOn(kit, both, 'left')[ear.id]).toBeCloseTo(1, 4);
    expect(both.uneven).toEqual(uneven.uneven);
    const pulled = withShapesOn(kit, uneven, { ...shapesOn(kit, uneven, 'left'), 'cheek-bones-decr-incr': 0.5 }, 'left');
    expect(shapesOn(kit, pulled, 'right')['cheek-bones-decr-incr'] ?? 0).toBe(0);
    expect(shapesOn(kit, pulled, 'left')['cheek-bones-decr-incr']).toBe(0.5);
  });
});

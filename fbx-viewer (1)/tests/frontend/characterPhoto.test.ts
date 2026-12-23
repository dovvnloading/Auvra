import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FaceMix } from '../../runtime/face/faceNames';
import { BodyShaper, addExpression } from '../../utils/character/body';
import { CharacterKit } from '../../utils/character/kit';
import { colourAt, ownColour, photoColours, toneOf, type PhotoPixels } from '../../utils/character/photoColours';
import { findFace, findFrom, readFinder, resized, type FinderModel, type Greys } from '../../utils/character/photoFinder';
import { PhotoMatcher, matchedSliders, onPhoto, type MarkedPhoto, type Marked, type PhotoCamera, type Spot } from '../../utils/character/photoMatch';
import { photoPoints, type PhotoView } from '../../utils/character/photoPoints';
import { startingRecipe, type CharacterRecipe } from '../../utils/character/recipe';

let kit: CharacterKit;
let finder: FinderModel;
beforeAll(() => {
  const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
  const learnt = readFileSync(resolve(__dirname, '../../data/character/face-finder.bin'));
  finder = readFinder(learnt.buffer.slice(learnt.byteOffset, learnt.byteOffset + learnt.byteLength) as ArrayBuffer);
});

/** Someone with a face of their own. */
const someone = (): CharacterRecipe => ({
  ...startingRecipe('male'),
  details: { 'nose-scale-horiz-decr-incr': 0.6, 'chin-width-decr-incr': 0.55, 'mouth-scale-horiz-decr-incr': 0.5, 'eye-scale-decr-incr': -0.4, 'head-square': 0.5 },
});

const turned = (aside: number): number[] => [Math.cos(aside), 0, Math.sin(aside), 0, 1, 0, -Math.sin(aside), 0, Math.cos(aside)];
const FRONT: PhotoCamera = { turn: turned(0.2), size: 200, middle: [600, 700], near: 1 / 14, about: [0, 7, 1] };
const SIDE: PhotoCamera = { turn: turned(Math.PI / 2), size: 180, middle: [400, 500], near: 1 / 20, about: [0, 7, 1] };

const shapeOf = ({ macros, details, uneven }: Pick<CharacterRecipe, 'macros' | 'details' | 'uneven'>): Float32Array => {
  const shaper = new BodyShaper(kit);
  shaper.shape(macros, details, undefined, { uneven, sculpt: null });
  return Float32Array.from(shaper.positions);
};

const EDGES: Record<string, Spot> = { temple: [1, 0], cheek: [1, 0], jaw: [0.97, 0.25], 'jaw-low': [0.8, 0.6], 'chin-side': [0.5, 0.87], chin: [0, 1] };
/** Where the places of a body are on a photo of it. */
const marksOn = (positions: Float32Array, view: PhotoView, camera: PhotoCamera): Marked => Object.fromEntries(photoPoints(kit, view).map(({ id, side, vertices, weights }): [string, Spot] => {
  const spots = [...vertices].map((vertex) => onPhoto(camera, positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]));
  if (weights) return [id, [spots.reduce((sum, [x], at) => sum + x * weights[at], 0), spots.reduce((sum, [, y], at) => sum + y * weights[at], 0)]];
  const [ax, ay] = EDGES[id.replace(/-[lr]$/, '')];
  return [id, spots.reduce((best, spot) => (spot[0] * ax * (side || 1) + spot[1] * ay > best[0] * ax * (side || 1) + best[1] * ay ? spot : best))];
}));

/** How unlike two faces are, in millimetres, whatever their size and place. */
const unlike = (a: Float32Array, b: Float32Array): number => {
  const { basePositions: at } = kit;
  const face = [...new Set(kit.body.corners)].filter((vertex) => vertex < kit.bodyVertexCount && at[vertex * 3 + 1] > 6.2 && at[vertex * 3 + 1] < 7.7 && at[vertex * 3 + 2] > 0.8);
  const middle = (of: Float32Array): number[] => [0, 1, 2].map((axis) => face.reduce((sum, vertex) => sum + of[vertex * 3 + axis], 0) / face.length);
  const [ma, mb] = [middle(a), middle(b)];
  let [both, one] = [0, 0];
  for (const vertex of face) for (let axis = 0; axis < 3; axis += 1) {
    const from = a[vertex * 3 + axis] - ma[axis];
    both += from * (b[vertex * 3 + axis] - mb[axis]);
    one += from * from;
  }
  const size = both / one;
  return Math.sqrt(face.reduce((sum, vertex) => sum + [0, 1, 2].reduce((all, axis) => all + ((a[vertex * 3 + axis] - ma[axis]) * size - b[vertex * 3 + axis] + mb[axis]) ** 2, 0), 0) / face.length) * 100;
};

describe('places of a face on a photo', () => {
  it('has each of a pair on its own side, and the edge of the face as many places', () => {
    const front = photoPoints(kit, 'front');
    expect(new Set(front.map(({ id }) => id)).size).toBe(front.length);
    for (const point of front) {
      const twin = front.find(({ id }) => id === point.twin)!;
      expect(twin.twin).toBe(point.id);
      expect(twin.side).toBe(point.side ? -point.side : 0);
      for (const vertex of point.vertices) if (point.side) expect(Math.sign(kit.basePositions[vertex * 3])).toBe(point.side);
      if (!point.weights) expect(point.vertices.length).toBeGreaterThan(5);
    }
    expect(photoPoints(kit, 'front')).toBe(front);
  });
});

describe('matching a face to photos', () => {
  it('finds the face from where its places are seen, however the head is turned', () => {
    const whom = someone();
    const truth = shapeOf(whom);
    const before = unlike(shapeOf({ ...whom, details: {} }), truth);
    const matcher = new PhotoMatcher(kit, { ...whom, details: {} });
    const front: MarkedPhoto = { view: 'front', marked: marksOn(truth, 'front', FRONT) };
    const match = matcher.match([front], 'calm', false)!;
    expect(match.off).toBeLessThan(1);
    expect(match.uneven).toEqual({});
    const after = unlike(shapeOf({ ...whom, ...match }), truth);
    expect(after).toBeLessThan(before * 0.7);
    // Turned as the head was, near enough.
    expect(Math.atan2(match.cameras[0].turn[2], match.cameras[0].turn[8])).toBeCloseTo(0.2, 1);
    // With a side photo it knows more.
    const both = matcher.match([front, { view: 'side', marked: marksOn(truth, 'side', SIDE) }], 'calm', false)!;
    expect(both.cameras).toHaveLength(2);
    expect(unlike(shapeOf({ ...whom, ...both }), truth)).toBeLessThan(after);
  });

  it('keeps a smile out of the shape of the face', () => {
    const whom = { ...someone(), details: {} };
    const truth = shapeOf(whom);
    const smiling = Float32Array.from(truth);
    for (const [name, amount] of Object.entries({ mouthSmileLeft: 0.7, mouthSmileRight: 0.7 } satisfies FaceMix)) addExpression(kit, whom.macros, truth, name, amount, smiling);
    const photo: MarkedPhoto = { view: 'front', marked: marksOn(smiling, 'front', FRONT) };
    const matcher = new PhotoMatcher(kit, whom);
    const [calm, told] = (['calm', 'smiling'] as const).map((smile) => matcher.match([photo], smile, false)!);
    expect(told.mix.mouthSmileLeft).toBeGreaterThan(0.3);
    expect(unlike(shapeOf({ ...whom, ...told }), truth)).toBeLessThan(unlike(shapeOf({ ...whom, ...calm }), truth));
  });

  it('goes on from what it found as a mark is dragged, and does without marks that were left out', () => {
    const whom = someone();
    const marked = marksOn(shapeOf(whom), 'front', FRONT);
    const matcher = new PhotoMatcher(kit, { ...whom, details: {} });
    const first = matcher.match([{ view: 'front', marked }], 'calm', false)!;
    const moved = { ...marked, 'mouth-l': [marked['mouth-l'][0] + 6, marked['mouth-l'][1]] as Spot };
    const on = matcher.match([{ view: 'front', marked: moved }], 'calm', false, first)!;
    const anew = matcher.match([{ view: 'front', marked: moved }], 'calm', false)!;
    expect(unlike(shapeOf({ ...whom, ...on }), shapeOf({ ...whom, ...anew }))).toBeLessThan(0.5);
    const { 'eye-out-l': _eye, 'brow-out-l': _brow, 'temple-l': _temple, ...rest } = marked;
    const without = matcher.match([{ view: 'front', marked: rest }], 'calm', false)!;
    expect(without.off).toBeLessThan(1);
    // Where the ones left out would be is known from the face.
    const shown = matcher.shown(without, 'front', without.cameras[0]);
    expect(Math.hypot(shown['eye-out-l'][0] - marked['eye-out-l'][0], shown['eye-out-l'][1] - marked['eye-out-l'][1])).toBeLessThan(200 * 0.05);
  });

  it('sets no slider past its end, nor any that is not of the face, and needs enough marks', () => {
    const whom = someone();
    const marked = marksOn(shapeOf(whom), 'front', FRONT);
    // A mouth twice as wide as any.
    const wild = { ...marked, 'mouth-l': [marked['mouth-l'][0] + 120, marked['mouth-l'][1]] as Spot, 'mouth-r': [marked['mouth-r'][0] - 120, marked['mouth-r'][1]] as Spot };
    const matcher = new PhotoMatcher(kit, whom);
    const { details, uneven } = matcher.match([{ view: 'front', marked: wild }], 'calm', true)!;
    const mine = new Set(matchedSliders(kit).map(({ id }) => id));
    for (const [id, value] of [...Object.entries(details), ...Object.entries(uneven)]) {
      expect(mine.has(id)).toBe(true);
      expect(Math.abs(value)).toBeLessThanOrEqual(1);
    }
    expect(matcher.match([{ view: 'front', marked: { 'eye-in-l': [10, 10], 'eye-in-r': [0, 10] } }], 'calm', false)).toBeNull();
    expect(matcher.match([{ view: 'side', marked: marksOn(shapeOf(whom), 'side', SIDE) }], 'calm', false)).toBeNull();
  });

  it('lays all marks of a side photo by three of them, whichever way it looks', () => {
    const truth = shapeOf(startingRecipe('male'));
    const matcher = new PhotoMatcher(kit, startingRecipe('male'));
    for (const way of [1, -1]) {
      const marked = marksOn(truth, 'side', { ...SIDE, turn: turned((Math.PI / 2) * way) });
      const laid = matcher.laidBy('side', ['eye-out', 'nose-tip', 'chin'].map((id) => ({ of: [id], spot: marked[id] })), null);
      expect(Object.keys(laid).sort()).toEqual(Object.keys(marked).sort());
      for (const [id, [x, y]] of Object.entries(laid)) expect(Math.hypot(x - marked[id][0], y - marked[id][1])).toBeLessThan(180 * 0.25);
    }
  });
});

describe('finding a face on a photo', () => {
  /** A made-up person's head, small and grey, and where its places are. */
  const sample = (): { picture: Greys; places: Record<string, Spot>; eye: number } => {
    const file = gunzipSync(readFileSync(resolve(__dirname, 'fixtures/made-head.bin')));
    const [width, height] = [file.readUInt16LE(0), file.readUInt16LE(2)];
    const places = Object.fromEntries(finder.ids.map((id, at): [string, Spot] => [id, [0, 2].map((next) => file.readInt16LE(4 + width * height + at * 4 + next) / 10) as unknown as Spot]));
    return { picture: { width, height, data: Float32Array.from(file.subarray(4, 4 + width * height)) }, places, eye: Math.hypot(places['eye-out-l'][0] - places['eye-out-r'][0], places['eye-out-l'][1] - places['eye-out-r'][1]) };
  };
  const off = (found: Marked, places: Record<string, Spot>): number => finder.ids.reduce((sum, id) => sum + Math.hypot(found[id][0] - places[id][0], found[id][1] - places[id][1]), 0) / finder.ids.length;
  const halfway = (a: Spot, b: Spot): Spot => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  it('knows every place a photo from the front is marked with', () => {
    expect([...finder.ids].sort()).toEqual(photoPoints(kit, 'front').map(({ id }) => id).sort());
    expect(() => readFinder(new ArrayBuffer(8))).toThrow();
  });

  it('finds a face by itself, larger or smaller too', async () => {
    const { picture, places, eye } = sample();
    expect(off((await findFace(picture, finder))!, places)).toBeLessThan(eye * 0.08);
    const large = resized(picture, 360, 360);
    expect(large.data.reduce((sum, value) => sum + value, 0) / large.data.length).toBeCloseTo(picture.data.reduce((sum, value) => sum + value, 0) / picture.data.length, 0);
    const seen = (await findFace(large, finder))!;
    expect(off(Object.fromEntries(Object.entries(seen).map(([id, [x, y]]) => [id, [x / 2.5, y / 2.5] as const])), places)).toBeLessThan(eye * 0.08);
  });

  it('finds none where there is none', async () => {
    const weave = Float32Array.from({ length: 160 * 160 }, (_, at) => 128 + 60 * Math.sin((at % 160) / 5) * Math.cos(Math.floor(at / 160) / 7));
    expect(await findFace({ width: 160, height: 160, data: weave }, finder)).toBeNull();
    expect(await findFace({ width: 120, height: 120, data: new Float32Array(120 * 120).fill(90) }, finder)).toBeNull();
  });

  it('puts eyes and mouth exactly where they were said to be', () => {
    const { picture, places, eye } = sample();
    const said = [halfway(places['eye-in-r'], places['eye-out-r']), halfway(places['eye-in-l'], places['eye-out-l']), halfway(places['lip-over'], places['lip-under'])] as const;
    const found = findFrom(picture, finder, said);
    expect(off(found, places)).toBeLessThan(eye * 0.08);
    const [x, y] = halfway(found['eye-in-r'], found['eye-out-r']);
    expect(x).toBeCloseTo(said[0][0], 2);
    expect(y).toBeCloseTo(said[0][1], 2);
  });
});

describe('colours from a photo', () => {
  it('takes what is seen back to the settings that look like it', () => {
    // As faces, eyes and hair of known settings were seen on pictures of the stage.
    for (const [skinTone, seen] of [[0, '#debb9b'], [0.35, '#c49673'], [0.6, '#a57354'], [0.8, '#84553d'], [1, '#5a372a']] as const) expect(toneOf(seen)).toBeCloseTo(skinTone, 1);
    // Fair skin in warm light, and in shade.
    expect(toneOf('#e8a07c')).toBeLessThan(0.35);
    expect(toneOf('#b89a86')).toBeLessThan(0.5);
    const apart = (a: string, b: string): number => Math.max(...[1, 3, 5].map((at) => Math.abs(Number.parseInt(a.slice(at, at + 2), 16) - Number.parseInt(b.slice(at, at + 2), 16))));
    for (const [own, seen] of [['#4a7fb5', '#3b5779'], ['#6b4423', '#4b3322'], ['#3b2313', '#2d221a']] as const) expect(apart(ownColour('eyes', seen, null), own)).toBeLessThan(14);
    for (const [own, seen] of [['#2b1a10', '#3a271e'], ['#8b5a2b', '#a16431'], ['#8f8b86', '#ada39d'], ['#dedad4', '#dbd7d4']] as const) expect(apart(ownColour('hair', seen, null), own)).toBeLessThan(14);
    // Dark brows are dark brown, whatever the skin round them.
    for (const [seen, skin] of [['#41291d', '#c99c79'], ['#23130d', '#84553d']] as const) {
      const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(ownColour('brows', seen, skin).slice(at, at + 2), 16));
      expect(r).toBeLessThan(40);
      expect(r).toBeGreaterThanOrEqual(g);
      expect(g).toBeGreaterThanOrEqual(b);
    }
  });

  it('takes skin, eyes, brows and hair from where they are, and says so when they cannot be made out', () => {
    const [width, height] = [400, 500];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const paint = ([r, g, b]: readonly number[], inside: (x: number, y: number) => boolean) => {
      for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (inside(x, y)) data.set([r, g, b], (y * width + x) * 4);
    };
    const near = (cx: number, cy: number, rx: number, ry: number) => (x: number, y: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
    paint([120, 160, 200], () => true);
    paint([90, 50, 25], near(200, 180, 125, 150));
    paint([210, 160, 130], near(200, 250, 95, 140));
    for (const eye of [150, 250]) {
      paint([240, 236, 230], near(eye, 220, 24, 11));
      paint([70, 110, 150], near(eye, 220, 10, 10));
      paint([10, 10, 10], near(eye, 220, 4, 4));
      paint([80, 45, 25], near(eye, 190, 28, 6));
    }
    const photo: PhotoPixels = { width, height, data, per: 2 };
    const at = (x: number, y: number): Spot => [x * 2, y * 2];
    // The person's left is on the right of the photo.
    const marked: Marked = Object.fromEntries((['l', 'r'] as const).flatMap((side) => {
      const way = side === 'l' ? 1 : -1;
      const eye = 200 + 50 * way;
      return Object.entries({
        'eye-out': at(eye + 24 * way, 220), 'eye-in': at(eye - 24 * way, 220), 'lid-top': at(eye, 209), 'lid-bottom': at(eye, 231),
        'brow-in': at(eye - 26 * way, 190), 'brow-top': at(eye, 190), 'brow-out': at(eye + 26 * way, 190), wing: at(200 + 15 * way, 280), mouth: at(200 + 28 * way, 320),
      }).map(([id, spot]) => [`${id}-${side}`, spot]);
    }));
    const found = photoColours(photo, marked);
    expect(found).toEqual({ skin: '#d2a082', eyes: '#466e96', brows: '#502d19', hair: '#5a3219' });
    expect(colourAt(photo, at(20, 20), 6)).toBe('#78a0c8');
    // Eyes that are shut, and no eyes at all.
    expect(photoColours(photo, { ...marked, 'lid-top-l': at(250, 219), 'lid-bottom-l': at(250, 221), 'lid-top-r': at(150, 219), 'lid-bottom-r': at(150, 221) }).eyes).toBeNull();
    expect(photoColours(photo, {})).toEqual({ skin: null, eyes: null, brows: null, hair: null });
  });
});

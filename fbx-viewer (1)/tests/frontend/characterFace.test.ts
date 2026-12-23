import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { FACE_SHAPES, SPEECH_SHAPES } from '../../runtime/face/faceNames';
import { DEFAULT_MACROS, addExpression } from '../../utils/character/body';
import { madeShape, type Ancestry } from '../../utils/character/faceShapes';
import { CharacterKit } from '../../utils/character/kit';
import { movementClips } from '../../utils/character/movementClips';
import { changedSettings, readRecipe, startingRecipe } from '../../utils/character/recipe';
import { characterSkeleton } from '../../utils/character/skeleton';
import { buildOf } from '../../utils/character/movements';
import { TAKE_RATE, faceOfTake, headOfTake, movementOfTake, takeOfLine, takeOfRecording } from '../../utils/character/takes';

/** The shapes a character's face is moved by, checked on the kit's own body, and the performances kept with one. */
let kit: CharacterKit;
beforeAll(() => {
  const bytes = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
});

type Point = [number, number, number];
const at = (places: ArrayLike<number>, vertex: number): Point => [places[vertex * 3], places[vertex * 3 + 1], places[vertex * 3 + 2]];
const apart = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The body's points with some shapes on it. */
const faceWith = (mix: Readonly<Record<string, number>>): Float32Array => {
  const places = kit.basePositions.slice();
  for (const [name, amount] of Object.entries(mix)) addExpression(kit, DEFAULT_MACROS, kit.basePositions, name, amount, places);
  return places;
};
/** How far each vertex went. */
const movedBy = (mix: Readonly<Record<string, number>>): Map<number, number> => {
  const places = faceWith(mix);
  const moved = new Map<number, number>();
  for (let vertex = 0; vertex < places.length / 3; vertex += 1) {
    const far = apart(at(places, vertex), at(kit.basePositions, vertex));
    if (far > 1e-4) moved.set(vertex, far);
  }
  return moved;
};
const eyeVertices = (side: 1 | -1): number[] => [...new Set(kit.items.filter(({ kind }) => kind === 'eyes').flatMap(({ anchorVertices }) => [...anchorVertices]))].filter((vertex) => kit.basePositions[vertex * 3] * side > 0);

describe('the shapes of a face', () => {
  it('are all made, for every ancestry, and each moves something and nothing far', () => {
    expect(FACE_SHAPES).toHaveLength(52);
    expect(SPEECH_SHAPES).toHaveLength(15);
    for (const { name } of FACE_SHAPES) for (const ancestry of ['african', 'asian', 'caucasian'] satisfies Ancestry[]) {
      const shape = madeShape(kit, name, ancestry);
      expect(shape?.vertices.length ?? 0, `${name}, ${ancestry}`).toBeGreaterThan(20);
      expect(shape!.offsets.every(Number.isFinite), `${name}, ${ancestry}`).toBe(true);
      const most = Array.from(shape!.vertices, (_, index) => Math.hypot(...shape!.offsets.subarray(index * 3, index * 3 + 3))).reduce((a, b) => Math.max(a, b), 0);
      expect(most, `${name}, ${ancestry}`).toBeGreaterThan(0.015);
      expect(most, `${name}, ${ancestry}`).toBeLessThan(0.8);
    }
    for (const { name, moves } of SPEECH_SHAPES) for (const part of Object.keys(moves)) expect(madeShape(kit, part, 'caucasian'), `${name}: ${part}`).not.toBeNull();
    expect(madeShape(kit, 'earWiggle', 'asian')).toBeNull();
  });

  it('move the left of the face by the left ones and the right by the right, as far', () => {
    for (const { name } of FACE_SHAPES.filter((shape) => /(Blink|Squint|Wide|LookUp|LookDown|Smile|Frown|Down|OuterUp|Sneer)Left$/.test(shape.name))) {
      const sideOf = (mix: Readonly<Record<string, number>>): [left: number, right: number] => {
        let [left, right] = [0, 0];
        for (const [vertex, far] of movedBy(mix)) if (kit.basePositions[vertex * 3] > 0) left += far; else right += far;
        return [left, right];
      };
      const [left, spilled] = sideOf({ [name]: 1 });
      const [other, right] = sideOf({ [name.replace(/Left$/, 'Right')]: 1 });
      expect(spilled / left, name).toBeLessThan(0.3);
      expect(other / right, name).toBeLessThan(0.3);
      expect(right / left, name).toBeGreaterThan(0.6);
      expect(right / left, name).toBeLessThan(1.6);
    }
  });

  it('turn an eye about its middle, and take its lids along up and down', () => {
    const eye = eyeVertices(1);
    // The middle of the ball it is part of.
    const middle: Point = [0.308, 7.284, 1.254];
    for (const name of ['eyeLookUpLeft', 'eyeLookDownLeft', 'eyeLookInLeft', 'eyeLookOutLeft']) {
      const places = faceWith({ [name]: 1 });
      for (const vertex of eye) expect(Math.abs(apart(at(places, vertex), middle) - apart(at(kit.basePositions, vertex), middle)), name).toBeLessThan(0.04);
      const other = movedBy({ [name]: 1 });
      for (const vertex of eyeVertices(-1)) expect(other.has(vertex), name).toBe(false);
    }
    // The edge of the upper lid, over the pupil, and of the lower one, under it.
    const edge = (upper: boolean): number => {
      let [best, nearest] = [-1, Infinity];
      for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
        const [x, y, z] = at(kit.basePositions, vertex);
        const far = apart([x, y, z], middle);
        if (Math.abs(x - middle[0]) > 0.04 || z < middle[2] + 0.08 || far < 0.15 || far > 0.2 || (y > middle[1]) !== upper) continue;
        if (Math.abs(y - middle[1]) < nearest) [best, nearest] = [vertex, Math.abs(y - middle[1])];
      }
      return best;
    };
    const rise = (name: string, vertex: number): number => faceWith({ [name]: 1 })[vertex * 3 + 1] - kit.basePositions[vertex * 3 + 1];
    expect(rise('eyeLookUpLeft', edge(true))).toBeGreaterThan(0.02);
    expect(rise('eyeLookDownLeft', edge(true))).toBeLessThan(-0.02);
    expect(rise('eyeLookUpLeft', edge(false))).toBeGreaterThan(0.004);
    expect(rise('eyeLookDownLeft', edge(false))).toBeLessThan(-0.008);
  });

  it('shut the lips again over an open jaw', () => {
    // The two edges of the lips, in the middle.
    const lips = { upper: [] as number[], lower: [] as number[] };
    const open = faceWith({ jawOpen: 1 });
    for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
      const [x, y, z] = at(kit.basePositions, vertex);
      if (Math.abs(x) > 0.06 || Math.abs(y - 6.6) > 0.03 || z < 1.4) continue;
      (open[vertex * 3 + 1] - y < -0.1 ? lips.lower : lips.upper).push(vertex);
    }
    const gap = (places: Float32Array): number => {
      const mean = (vertices: number[]) => vertices.reduce((sum, vertex) => sum + places[vertex * 3 + 1], 0) / vertices.length;
      return mean(lips.upper) - mean(lips.lower);
    };
    expect(gap(open)).toBeGreaterThan(0.25);
    expect(gap(faceWith({ jawOpen: 1, mouthClose: 1 }))).toBeLessThan(gap(kit.basePositions as Float32Array) + 0.06);
  });
});

const NAMES = ['EyeBlinkLeft', 'EyeBlinkRight', 'JawOpen', 'MouthSmileLeft', 'MouthSmileRight', 'BrowInnerUp'];
/** Two seconds of a recording, as face tracking writes it. */
const recording = (row: (seconds: number) => readonly number[], { rate = 60, clock = true, heads = [] as readonly string[], names = NAMES } = {}): string => [
  [...(clock ? ['Timecode', 'BlendShapeCount'] : []), ...names, ...heads].join(','),
  ...Array.from({ length: rate * 2 + 1 }, (_, frame) => {
    const stamp = `11:59:${String(58 + Math.floor(frame / rate)).padStart(2, '0')}:${String(frame % rate).padStart(2, '0')}.000`;
    return [...(clock ? [stamp, '52'] : []), ...row(frame / rate)].join(',');
  }),
].join('\r\n');

describe('performances', () => {
  it('are read from a face tracking table, by its names, its clock and how the head turns', () => {
    const take = takeOfRecording(' My  day ', recording((now) => [0, 0, now / 4, 0.5, 0.5, 0, 0.2, -0.1, 0], { heads: ['HeadYaw', 'HeadPitch', 'HeadRoll'] }));
    expect(take.name).toBe('My day');
    expect(take.seconds).toBeCloseTo(2, 1);
    expect(take.shapes).toEqual(['jawOpen', 'mouthSmileLeft', 'mouthSmileRight']);
    expect(faceOfTake(take, 1).jawOpen).toBeCloseTo(0.25, 1);
    expect(faceOfTake(take, 99).jawOpen).toBeCloseTo(0.5, 1);
    const [down, left, tilt] = headOfTake(take, 1);
    expect(Math.abs(left)).toBeCloseTo(11.5, 0);
    expect(Math.abs(down)).toBeCloseTo(5.5, 0);
    expect(tilt).toBeCloseTo(0, 5);
  });

  it('are read without a clock, in hundredths, and with other separators', () => {
    const text = recording((now) => [100, 100, now * 25, 0, 0, 0], { clock: false });
    const take = takeOfRecording('a', text);
    expect(take.seconds).toBeCloseTo(2, 1);
    expect(faceOfTake(take, 1)).toMatchObject({ eyeBlinkLeft: 1 });
    expect(faceOfTake(take, 1).jawOpen).toBeCloseTo(0.25, 1);
    expect(takeOfRecording('a', text.replaceAll(',', ';')).frames).toBe(take.frames);
    expect(headOfTake(take, 1)).toEqual([0, 0, 0]);
  });

  it('say why a table is not one', () => {
    expect(() => takeOfRecording('a', 'name,price\nbread,3')).toThrow(/no columns/);
    expect(() => takeOfRecording('a', '')).toThrow(/no columns/);
    expect(() => takeOfRecording('a', NAMES.join(','))).toThrow(/no moments/);
  });

  it('are kept with a character, read back whole, and left out when they are not', () => {
    const take = takeOfLine('Good morning, my friend.')!;
    expect(take.shapes).toContain('viseme_PP');
    expect(take.seconds).toBeGreaterThan(1);
    expect(takeOfLine(' ... ')).toBeNull();
    const plain = readRecipe(kit, startingRecipe('male'));
    const kept = { ...plain, takes: [take] };
    const read = readRecipe(kit, JSON.parse(JSON.stringify(kept)));
    expect(read.takes).toEqual([take]);
    expect(changedSettings(plain, kept)).toEqual(['takes']);
    expect(changedSettings(kept, read)).toEqual([]);
    const broken = [{ ...take, frames: take.frames.slice(8) }, { ...take, shapes: ['nose'] }, { ...take, seconds: 1e6 }, { ...take, frames: '%' }, null, 7];
    expect(readRecipe(kit, { ...kept, takes: broken }).takes).toEqual([]);
  });

  it('become animations of the model under names of their own', () => {
    const take = takeOfLine('Hello there')!;
    const skeleton = characterSkeleton(kit, kit.basePositions);
    const build = buildOf(DEFAULT_MACROS, skeleton, 0);
    const clips = movementClips(kit, kit.basePositions as Float32Array, skeleton, build, null, [take, { ...take, id: 'b' }, { ...take, id: 'c', name: 'Walk' }]);
    const names = clips.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Hello there');
    // Done once: it ends as it was recorded, not as it began.
    const smiling = takeOfRecording('Smile', recording((now) => [0, 0, 0, now / 2, now / 2, 0]));
    const smile = movementClips(kit, kit.basePositions as Float32Array, skeleton, build, null, [smiling]).at(-1)!.face.get('mouthSmileLeft')!;
    expect(smile[0]).toBeCloseTo(0, 1);
    expect(smile[smile.length - 1]).toBeCloseTo(1, 1);
    const movement = movementOfTake(take);
    expect(movement.seconds(build)).toBeCloseTo(take.seconds, 5);
    const half = movement.at(build, 0.5);
    for (const [shape, amount] of Object.entries(faceOfTake(take, take.seconds / 2))) expect(half.face?.[shape] ?? 0, shape).toBeCloseTo(amount, 1);
    expect(TAKE_RATE).toBe(30);
  });
});

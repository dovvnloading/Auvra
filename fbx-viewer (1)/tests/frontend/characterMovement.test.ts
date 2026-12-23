import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { findClipForRole } from '../../components/AnimationGraph/utils/clipMatching';
import { FACE_SHAPES, SPEECH_SHAPES } from '../../runtime/face/faceNames';
import { BodyShaper, DEFAULT_MACROS, type BodyMacros } from '../../utils/character/body';
import { CharacterKit } from '../../utils/character/kit';
import { movementClips } from '../../utils/character/movementClips';
import { MOVEMENTS, breathAt, breathing, buildOf, movementNamed, type Build } from '../../utils/character/movements';
import { bendBones, floorUnder, poseNamed, type Pose } from '../../utils/character/pose';
import { characterSkeleton, type CharacterSkeleton } from '../../utils/character/skeleton';
import { StageBones } from '../../utils/character/stageBones';
import { drawnIn, insideLegs, movedBy } from '../../utils/character/underClothes';

/** What a character does besides standing still, checked on the kit's own body and on bodies unlike it. */
let kit: CharacterKit;
beforeAll(() => {
  const bytes = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
});

interface Body { positions: Float32Array; skeleton: CharacterSkeleton; build: Build }

const bodyOf = (macros: Partial<BodyMacros> = {}): Body => {
  const whole = { ...DEFAULT_MACROS, ...macros };
  const shaper = new BodyShaper(kit);
  shaper.shape(whole, {}, {});
  const { positions } = shaper;
  const skeleton = characterSkeleton(kit, positions);
  let floor = Infinity;
  for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) floor = Math.min(floor, positions[vertex * 3 + 1]);
  return { positions, skeleton, build: buildOf(whole, skeleton, floor) };
};

/** Where joints are in a pose, in decimetres. */
const placesIn = ({ positions, skeleton }: Body, pose: Pose) => {
  const { moves } = bendBones(kit, positions, [[pose, 1]], skeleton)!;
  return (name: string): number[] => {
    const bone = kit.bones.findIndex((entry) => entry.name === name) * 12;
    const [x, y, z] = skeleton.joints.find((joint) => joint.name === name)!.position.map((value) => value * 10);
    return [0, 4, 8].map((row) => moves[bone + row] * x + moves[bone + row + 1] * y + moves[bone + row + 2] * z + moves[bone + row + 3]);
  };
};

describe('movements', () => {
  it('come round to where they began, using only shapes a face is known to have', () => {
    const { build } = bodyOf();
    const known = new Set([...FACE_SHAPES, ...SPEECH_SHAPES].map(({ name }) => name));
    for (const movement of MOVEMENTS) {
      const [first, last] = [movement.at(build, 0), movement.at(build, 1)];
      const numbers = (value: unknown): number[] => (typeof value === 'number' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(numbers) : []);
      const [begins, ends] = [numbers(first.pose), numbers(last.pose)];
      expect(ends).toHaveLength(begins.length);
      ends.forEach((value, at) => expect(value).toBeCloseTo(begins[at], 6));
      for (let step = 0; step < 40; step += 1) {
        const moment = movement.at(build, step / 40);
        expect(numbers(moment.pose).every(Number.isFinite)).toBe(true);
        for (const id of Object.keys(moment.face ?? {})) expect(known).toContain(id);
      }
    }
  });

  it('keep a foot that is down where it is on the floor, whoever walks or runs', () => {
    for (const macros of [{}, { age: 1 }, { weight: 1 }, { gender: 0 }, { height: 0 }]) {
      const body = bodyOf(macros);
      for (const [id, down] of [['walking', [0.14, 0.34]], ['running', [0.11, 0.16]]] as const) {
        const movement = movementNamed(id)!;
        const paceOver = movement.pace!(body.build) * 10 * movement.seconds(body.build);
        const from = placesIn(body, movement.at(body.build, down[0]).pose)('LeftToeBase');
        const to = placesIn(body, movement.at(body.build, down[1]).pose)('LeftToeBase');
        // The floor goes by under it, and the foot with the floor.
        expect(from[2] - to[2]).toBeCloseTo(paceOver * (down[1] - down[0]), 1);
        expect(to[1]).toBeCloseTo(from[1], 1);
        expect(to[1]).toBeCloseTo(body.build.ball[1], 1);
        expect(to[0]).toBeCloseTo(from[0], 1);
      }
    }
  });

  it('have the old and the heavy walk slower than others, and everyone run faster than they walk', () => {
    const paceOf = (id: string, macros: Partial<BodyMacros>) => movementNamed(id)!.pace!(bodyOf(macros).build);
    expect(paceOf('walking', {})).toBeGreaterThan(0.9);
    expect(paceOf('walking', {})).toBeLessThan(1.7);
    expect(paceOf('walking', { age: 1 })).toBeLessThan(paceOf('walking', {}));
    expect(paceOf('walking', { weight: 1 })).toBeLessThan(paceOf('walking', {}));
    for (const macros of [{}, { age: 1 }]) expect(paceOf('running', macros)).toBeGreaterThan(paceOf('walking', macros) * 1.5);
  });

  it('are off the floor between the steps of a run, which stays where it is', () => {
    const body = bodyOf();
    const { build } = body;
    const lowestToes = (id: string, phase: number) => {
      const place = placesIn(body, movementNamed(id)!.at(build, phase).pose);
      return Math.min(place('LeftToeBase')[1], place('RightToeBase')[1]) - build.ball[1];
    };
    expect(lowestToes('running', 0.44)).toBeGreaterThan(0.2);
    expect(lowestToes('walking', 0.55)).toBeLessThan(0.1);
    expect(floorUnder([[movementNamed('running')!.at(build, 0.44).pose, 1]], 5)).toBe(build.floor);
    expect(floorUnder([[poseNamed('crouch'), 1]], 5)).toBe(5);
  });

  it('breathe in and out over a pose, and leave it alone when breathed out', () => {
    const pose = poseNamed('wave');
    const filled = breathing(pose, 1);
    expect(filled.back![0]).toBeLessThan(pose.back![0]);
    expect((filled.arms as { right: { lift: number } }).right.lift).toBeGreaterThan(6);
    expect(breathing(pose, 0).back).toEqual(pose.back);
    const breaths = Array.from({ length: 160 }, (_, at) => breathAt(at / 20));
    expect(Math.min(...breaths)).toBeCloseTo(0, 1);
    expect(Math.max(...breaths)).toBeCloseTo(1, 1);
  });
});

describe('clips of movements', () => {
  it('are found by what they are for, and end as they begin', () => {
    const { positions, skeleton, build } = bodyOf();
    const clips = movementClips(kit, positions, skeleton, build);
    const names = clips.map(({ name }) => name);
    expect(['idle', 'walk', 'run'].map((role) => findClipForRole(role as 'idle' | 'walk' | 'run', names, false))).toEqual(['Idle', 'Walk', 'Run']);
    for (const { times, turns, hips, face } of clips) {
      expect(turns).toHaveLength(skeleton.joints.length);
      expect(hips).toHaveLength(times.length * 3);
      for (const keys of turns) {
        expect([4, times.length * 4]).toContain(keys.length);
        for (let part = 0; part < 4; part += 1) expect(Math.abs(keys[keys.length - 4 + part])).toBeCloseTo(Math.abs(keys[part]), 5);
        for (let key = 4; key < keys.length; key += 4) expect(keys[key] * keys[key - 4] + keys[key + 1] * keys[key - 3] + keys[key + 2] * keys[key - 2] + keys[key + 3] * keys[key - 1]).toBeGreaterThan(0.9);
      }
      for (const amounts of face.values()) expect(amounts).toHaveLength(times.length);
    }
    expect(clips.find(({ name }) => name === 'Talk')!.face.has('viseme_aa')).toBe(true);
  });
});

describe('the stage bending a character', () => {
  it('hands each bone its move, and none for standing as made', () => {
    const bones = new StageBones(2);
    const moves = Float32Array.from({ length: 24 }, (_, at) => at + 1);
    bones.hold(moves);
    // Written column by column, with a last row of 0 0 0 1.
    expect([...bones.boneMatrices!.slice(16, 32)]).toEqual([13, 17, 21, 0, 14, 18, 22, 0, 15, 19, 23, 0, 16, 20, 24, 1]);
    bones.update();
    expect(bones.boneMatrices![16]).toBe(13);
    bones.hold(null);
    expect([...bones.boneMatrices!.slice(0, 16)]).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });
});

describe('what is under clothes', () => {
  const item = (id: string) => kit.items.find((entry) => entry.id === id)!;

  it('is drawn in under cloth, and stays where it shows', () => {
    const drawn = drawnIn(kit, [item('clothes-white-tee-jeans')], kit.basePositions)!;
    const farthest = (from: number, to: number, side: number) => {
      let most = 0;
      for (let vertex = 0; vertex < kit.bodyVertexCount; vertex += 1) {
        const [x, y] = [kit.basePositions[vertex * 3], kit.basePositions[vertex * 3 + 1]];
        if (y > from && y < to && Math.abs(x) >= side) most = Math.max(most, Math.hypot(drawn[vertex * 3], drawn[vertex * 3 + 1], drawn[vertex * 3 + 2]));
      }
      return most;
    };
    expect(farthest(6.4, 9, 0)).toBe(0);
    expect(farthest(1, 3.2, 3)).toBe(0);
    expect(farthest(-3, 0, 0)).toBeGreaterThan(0.1);
    expect(farthest(-9, 9, 0)).toBeLessThan(0.2);
    expect(drawnIn(kit, [], kit.basePositions)).toBeNull();
    expect(movedBy(kit.basePositions, null)).toBe(kit.basePositions);
  });

  it('is left out of shoes where it is up a trouser leg, not where a leg is bare', () => {
    const shoe = item('clothes-brown-dress-shoes');
    const inside = insideLegs(kit, shoe, item('clothes-denim-shirt-jeans'))!;
    const count = inside.reduce((sum, value) => sum + value, 0);
    expect(count).toBeGreaterThan(50);
    expect(count).toBeLessThan(shoe.vertexCount / 3);
    expect(insideLegs(kit, shoe, item('clothes-loose-tee-shorts'))).toBeNull();
  });
});

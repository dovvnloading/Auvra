import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_MACROS, addExpression } from '../../utils/character/body';
import { EXPRESSIONS } from '../../utils/character/expressions';
import { CharacterKit } from '../../utils/character/kit';
import { POSES, bendBones, bendPoints, poseNamed } from '../../utils/character/pose';
import { readRecipe } from '../../utils/character/recipe';
import { vertexNormals } from '../../utils/character/surface';

/** What a character does on the stage, checked on the kit's own body. */
let kit: CharacterKit;
beforeAll(() => {
  const bytes = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
});

/** Vertices lining the cheeks from inside, each with the nearest vertex of the skin outside. */
const cheeks = (): { inside: number; outside: number }[] => {
  const { body, basePositions: places } = kit;
  const inside = new Set<number>();
  const outside = new Set<number>();
  body.corners.forEach((vertex, corner) => {
    const lining = body.uvs[corner * 2] > 0.755 && body.uvs[corner * 2 + 1] > 0.855 && places[vertex * 3 + 2] < 1.6;
    (lining ? inside : outside).add(vertex);
  });
  const skin = [...outside].filter((vertex) => !inside.has(vertex) && places[vertex * 3 + 1] > 5.7 && places[vertex * 3 + 1] < 7.4 && places[vertex * 3 + 2] > 0.3);
  const apart = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((axis) => places[a * 3 + axis] - places[b * 3 + axis]));
  return [...inside].filter((vertex) => !outside.has(vertex) && Math.abs(places[vertex * 3]) > 0.3 && places[vertex * 3 + 2] > 0.8).map((vertex) => (
    { inside: vertex, outside: skin.reduce((best, other) => (apart(vertex, other) < apart(vertex, best) ? other : best)) }
  ));
};

describe('expressions', () => {
  it('names only face movements the kit has', () => {
    const known = new Set(kit.expressions.map(({ id }) => id));
    for (const { moves } of EXPRESSIONS) for (const id of Object.keys(moves)) expect(known).toContain(id);
  });

  it('keep the inside of the cheeks inside them, however wide the mouth opens', () => {
    const pairs = cheeks();
    expect(pairs.length).toBeGreaterThan(20);
    const gaps = (moves: Readonly<Record<string, number>>) => {
      const places = kit.basePositions.slice();
      for (const [id, amount] of Object.entries(moves)) addExpression(kit, DEFAULT_MACROS, kit.basePositions, id, amount, places);
      const normals = vertexNormals(kit.body, places, kit.bodyVertexCount);
      return pairs.map(({ inside, outside }) => [0, 1, 2].reduce((sum, axis) => sum + (places[outside * 3 + axis] - places[inside * 3 + axis]) * normals[outside * 3 + axis], 0));
    };
    for (const moves of [{ 'mouth-open': 1 }, { 'mouth-open': 1, 'neck-platysma': 0.8 }, ...EXPRESSIONS.map((expression) => expression.moves)]) {
      expect(Math.min(...gaps(moves))).toBeGreaterThan(0);
    }
  });

  it('take the tongue down with the jaw', () => {
    const tongue = kit.items.find(({ kind }) => kind === 'tongue')!;
    const places = kit.basePositions.slice();
    addExpression(kit, DEFAULT_MACROS, kit.basePositions, 'mouth-open', 1, places);
    const drop = Math.max(...[...tongue.anchorVertices].map((vertex) => kit.basePositions[vertex * 3 + 1] - places[vertex * 3 + 1]));
    expect(drop).toBeGreaterThan(0.15);
  });
});

describe('poses', () => {
  const headOf = (name: string) => kit.bones.find((bone) => bone.name === name)!.head;
  const middle = (places: Float32Array, vertices: ArrayLike<number>): [number, number, number] => {
    const sum: [number, number, number] = [0, 0, 0];
    for (const vertex of Array.from(vertices)) for (let axis = 0; axis < 3; axis += 1) sum[axis] += places[vertex * 3 + axis] / vertices.length;
    return sum;
  };

  it('leave a body standing as made alone', () => {
    expect(bendBones(kit, kit.basePositions, [[poseNamed('made'), 1]])).toBeNull();
  });

  it('move every bone without stretching or bending what it holds', () => {
    for (const pose of POSES) {
      const bent = bendBones(kit, kit.basePositions, [[pose, 1]]);
      if (!bent) continue;
      expect(bent.moves.every(Number.isFinite)).toBe(true);
      for (let bone = 0; bone < kit.bones.length; bone += 1) {
        const [a, b, c, , d, e, f, , g, h, i] = bent.moves.subarray(bone * 12, bone * 12 + 12);
        expect(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)).toBeCloseTo(1, 4);
      }
    }
  });

  it('lower the hands to rest and raise them to cheer', () => {
    const hand = kit.bones.findIndex((bone) => bone.name === 'LeftHand');
    const heightIn = (id: string) => {
      const point = Float32Array.from(middle(kit.basePositions, headOf('LeftHand')));
      const bent = bendBones(kit, kit.basePositions, [[poseNamed(id), 1]])!;
      bendPoints(bent.moves, point, [hand, 0, 0, 0], Float32Array.from([1, 0, 0, 0]), point);
      return point[1];
    };
    const made = middle(kit.basePositions, headOf('LeftHand'))[1];
    expect(heightIn('relaxed')).toBeLessThan(made);
    expect(heightIn('cheer')).toBeGreaterThan(middle(kit.basePositions, headOf('Head'))[1]);
  });

  it('say where a change of shape takes a point of a posed body', () => {
    const bent = bendBones(kit, kit.basePositions, [[poseNamed('cheer'), 1]])!;
    const bone = kit.bones.findIndex(({ name }) => name === 'LeftForeArm');
    const point = middle(kit.basePositions, headOf('LeftHand'));
    // A body made a tenth larger all over is a tenth larger in any pose.
    const larger = (place: readonly number[]) => place.map((value) => value * 0.1) as [number, number, number];
    const posed = Float32Array.from(point);
    bendPoints(bent.moves, posed, [bone, 0, 0, 0], Float32Array.from([1, 0, 0, 0]), posed);
    const moved = bent.carry([[bone, 1]], larger(point), (vertices) => larger(middle(kit.basePositions, vertices)));
    moved.forEach((value, axis) => expect(value).toBeCloseTo(posed[axis] * 0.1, 3));
  });
});

describe('patterns on clothes', () => {
  it('are read with their size, kept to what can be printed', () => {
    const sizeOf = (size: unknown) => readRecipe(kit, { version: 1, cloth: { top: { colour: '#ffffff', pattern: 'dots', second: '#000000', size } } }).cloth.top?.size;
    expect([sizeOf(0.5), sizeOf(undefined), sizeOf(40)]).toEqual([0.5, 1, 2.5]);
  });
});

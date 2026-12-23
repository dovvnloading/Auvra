import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { FACE_SHAPES } from '../../runtime/face/faceNames';
import { AGE_ENDS, AGE_FORMS, AGE_PIECES } from '../../utils/character/ageLines';
import { DEFAULT_MACROS, addExpression } from '../../utils/character/body';
import { EXPRESSIONS } from '../../utils/character/expressions';
import { evenFolds } from '../../utils/character/folds';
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
    const known = new Set([...kit.expressions.map(({ id }) => id), ...FACE_SHAPES.map(({ name }) => name)]);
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

  it('move the skin beside the mouth without pinching it, and the lips as made', () => {
    const { body, basePositions: places } = kit;
    const sides: (readonly [number, number])[] = [];
    for (let at = 0; at < body.triangles.length; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => body.corners[body.triangles[at + corner]]);
      for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
        const [x, y, z] = [Math.abs(places[from * 3]), places[from * 3 + 1], places[from * 3 + 2]];
        if (x > 0.36 && x < 0.6 && y > 6.4 && y < 6.95 && z > 0.95) sides.push([from, to]);
      }
    }
    expect(sides.length).toBeGreaterThan(100);
    const lip = Array.from({ length: kit.bodyVertexCount }, (_, vertex) => vertex)
      .filter((vertex) => Math.abs(places[vertex * 3]) < 0.15 && Math.abs(places[vertex * 3 + 1] - 6.6) < 0.05 && places[vertex * 3 + 2] > 1.45);
    expect(lip.length).toBeGreaterThan(10);
    for (const { id, caucasian } of kit.expressions.filter((expression) => expression.id.startsWith('mouth-'))) {
      const [made, evened] = [kit.shape(caucasian), evenFolds(kit, kit.shape(caucasian))].map((shape) => {
        const moves = new Float32Array(places.length);
        shape.vertices.forEach((vertex, at) => moves.set(shape.offsets.slice(at * 3, at * 3 + 3), vertex * 3));
        return moves;
      });
      const apart = (moves: Float32Array, a: number, b: number) => Math.hypot(...[0, 1, 2].map((axis) => moves[a * 3 + axis] - moves[b * 3 + axis]));
      const strain = Math.max(...sides.map(([a, b]) => apart(evened, a, b) / Math.max(0.01, apart(places, a, b))));
      expect(strain, id).toBeLessThan(1);
      for (const vertex of lip) for (let axis = 0; axis < 3; axis += 1) expect(evened[vertex * 3 + axis]).toBeCloseTo(made[vertex * 3 + axis], 5);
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

describe('lines of age', () => {
  it('reach the painter whole: every line ends, and each piece starts where the one before it stopped', () => {
    expect([AGE_ENDS.length, AGE_FORMS.length]).toEqual([AGE_PIECES * 4, AGE_PIECES * 4]);
    for (let piece = 0; piece < AGE_PIECES; piece += 1) {
      const [startDeep, endDeep, wide, from] = AGE_FORMS.subarray(piece * 4, piece * 4 + 4);
      expect(Math.min(startDeep, endDeep, from)).toBeGreaterThanOrEqual(0);
      expect(from).toBeLessThan(1);
      if (wide < 0) expect(endDeep).toBe(0);
      else expect([...AGE_ENDS.subarray(piece * 4 + 2, piece * 4 + 4)]).toEqual([...AGE_ENDS.subarray(piece * 4 + 4, piece * 4 + 6)]);
    }
    expect(AGE_FORMS[(AGE_PIECES - 1) * 4 + 2]).toBeLessThan(0);
  });
});

describe('patterns on clothes', () => {
  it('are read with their size, kept to what can be printed', () => {
    const sizeOf = (size: unknown) => readRecipe(kit, { version: 1, cloth: { top: { colour: '#ffffff', pattern: 'dots', second: '#000000', size } } }).cloth.top?.size;
    expect([sizeOf(0.5), sizeOf(undefined), sizeOf(40)]).toEqual([0.5, 1, 2.5]);
  });
});

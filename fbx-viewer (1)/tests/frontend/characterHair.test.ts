import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { growBeard, placeBeard } from '../../utils/character/beard';
import { BodyShaper } from '../../utils/character/body';
import { BEARDS, beardCover, earFront } from '../../utils/character/detail';
import { fitItem } from '../../utils/character/fit';
import { roomForLocks } from '../../utils/character/hairLocks';
import { CharacterKit } from '../../utils/character/kit';
import { readRecipe } from '../../utils/character/recipe';
import { vertexNormals } from '../../utils/character/surface';

let kit: CharacterKit;
beforeAll(() => {
  const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
});

describe('hair beside the ears', () => {
  it('leaves the ears bare in every beard', () => {
    const normals = vertexNormals(kit.body, kit.basePositions, kit.bodyVertexCount);
    for (const style of BEARDS) {
      // The notch before the ear canal, and the lobe.
      expect(beardCover(style.parts, 0.744, 7.054, 0.592), style.id).toBe(0);
      expect(beardCover(style.parts, 0.739, 6.908, 0.548), style.id).toBe(0);
      const beard = growBeard(kit, style, false);
      const placed = roomForLocks(beard);
      placeBeard(beard, kit.body, kit.basePositions, normals, placed);
      expect(beard.count, style.id).toBeGreaterThan(100);
      let farthest = 0;
      for (let point = 0; point < beard.count; point += 1) {
        const [x, y, z] = placed.positions.subarray(point * 3, point * 3 + 3);
        if (Math.abs(x) > 0.55 && y > 6.88) farthest = Math.max(farthest, earFront(y) - z);
      }
      // No more than two millimetres past that line, which is itself before the ear.
      expect(farthest, style.id).toBeLessThan(0.02);
    }
  }, 30000);

  it('is cut round the ears where its sheets went through them, on every ready-made person', () => {
    const people = JSON.parse(readFileSync(resolve(__dirname, '../../data/character/people/people.json')).toString()) as { name: string; recipe: unknown }[];
    const shaper = new BodyShaper(kit);
    const hair = kit.item('hair-short-spiky')!;
    const { corners, uvs, triangles } = hair.surface;
    expect(uvs).toHaveLength(corners.length * 2);
    expect(triangles.length).toBeGreaterThan(2000);
    expect(triangles.every((corner) => corner < corners.length)).toBe(true);
    expect(corners.every((vertex) => vertex < hair.vertexCount)).toBe(true);
    const inEar = (positions: ArrayLike<number>): number => {
      let found = 0;
      for (let at = 0; at < triangles.length; at += 3) {
        const [x, y, z] = [0, 1, 2].map((axis) => [0, 1, 2].reduce((sum, next) => sum + positions[corners[triangles[at + next]] * 3 + axis] / 3, 0));
        if (Math.abs(x) > 0.5 && y > 6.86 && y < 7.3 && z > 0.36 && z < 0.62) found += 1;
      }
      return found;
    };
    expect(inEar(fitItem(hair, kit.basePositions))).toBe(0);
    // The top of an ear, and the hair cut round it, on both sides.
    const { besideEars } = hair;
    expect(besideEars).toBeDefined();
    const { vertices, points, shares, gaps } = besideEars!;
    for (const { name, recipe } of people) {
      const { macros, details } = readRecipe(kit, recipe);
      shaper.shape(macros, details);
      const places = fitItem(hair, shaper.positions);
      expect(places.every(Number.isFinite), name).toBe(true);
      let astray = 0;
      shares.forEach((share, entry) => {
        if (share < 1) return;
        for (const axis of [1, 2]) astray = Math.max(astray, Math.abs(places[vertices[entry] * 3 + axis] - shaper.positions[points[entry] * 3 + axis] - gaps[entry * 2 + axis - 1]));
      });
      expect(astray, name).toBeLessThan(1e-4);
    }
  }, 30000);
});

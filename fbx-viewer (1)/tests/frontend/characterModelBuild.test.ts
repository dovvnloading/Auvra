import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { FACE_SHAPES } from '../../runtime/face/faceNames';
import { BodyShaper } from '../../utils/character/body';
import { buriedUnder, type Layer } from '../../utils/character/buried';
import { fitItem } from '../../utils/character/fit';
import { Chunk, buildMesh, writeForDistance, writeMesh, type BuiltMesh, type MeshSource } from '../../utils/character/glbMeshes';
import { laidOut, mergedMesh } from '../../utils/character/joined';
import { CharacterKit, type KitItem, type KitSurface } from '../../utils/character/kit';
import { fewerLocks, simplified, simplifierReady } from '../../utils/character/lighter';
import { BUILD_PRESETS, MESH_DETAILS, USUAL_BUILD, pictureLimit, presetOf, readBuild, sameBuild, shapesOf, trianglesLeft } from '../../utils/character/modelBuild';
import { readRecipe, startingRecipe } from '../../utils/character/recipe';
import { KIT_METRES } from '../../utils/character/skeleton';
import { overHair, underHat } from '../../utils/character/underHat';
import { wornItems } from '../../utils/character/worn';

let kit: CharacterKit;
beforeAll(async () => {
  const unpacked = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
  kit = new CharacterKit(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer);
  await simplifierReady;
});

/** A flat square, `side` points to an edge, across x and z from -half to half at a height, facing up. */
const sheet = (side: number, half: number, height: number): { surface: KitSurface; vertexCount: number; positions: Float32Array; uvs: Float32Array } => {
  const positions: number[] = [];
  const uvs: number[] = [];
  const triangles: number[] = [];
  for (let z = 0; z < side; z += 1) for (let x = 0; x < side; x += 1) {
    positions.push((x / (side - 1)) * half * 2 - half, height, (z / (side - 1)) * half * 2 - half);
    uvs.push(x / (side - 1), z / (side - 1));
    if (x + 1 < side && z + 1 < side) {
      const at = z * side + x;
      triangles.push(at, at + side, at + 1, at + 1, at + side, at + side + 1);
    }
  }
  const vertexCount = side * side;
  return { surface: { corners: Uint16Array.from({ length: vertexCount }, (_, at) => at), uvs: Float32Array.from(uvs), triangles: Uint16Array.from(triangles) }, vertexCount, positions: Float32Array.from(positions), uvs: Float32Array.from(uvs) };
};
const upward = (count: number): Float32Array => Float32Array.from({ length: count * 3 }, (_, at) => Number(at % 3 === 1));

describe('how a character model is made', () => {
  it('reads what was chosen, and what it does not know as usual', () => {
    for (const build of Object.values(BUILD_PRESETS)) expect(readBuild(JSON.parse(JSON.stringify(build)))).toEqual(build);
    expect(readBuild(undefined)).toEqual(USUAL_BUILD);
    expect(readBuild({ detail: 'best', pictures: 3000, face: 'talk', joined: 'yes' })).toEqual({ ...USUAL_BUILD, face: 'talk' });
  });

  it('knows its presets from a build of the designer\'s own', () => {
    expect(presetOf({ ...BUILD_PRESETS.crowd })).toBe('crowd');
    expect(presetOf({ ...BUILD_PRESETS.crowd, face: 'none' })).toBeNull();
    expect(sameBuild(BUILD_PRESETS.game, { ...BUILD_PRESETS.game, movements: false })).toBe(false);
  });

  it('leaves fewer triangles with each detail, and of small meshes all', () => {
    for (const use of ['face', 'body', 'eyes', 'mouth', 'sheets', 'coils', 'locks', 'fur', 'cloth', 'shoes', 'hard'] as const) {
      const left = MESH_DETAILS.map((detail) => trianglesLeft(detail, use, 20000));
      expect(left[0]).toBe(20000);
      for (let at = 1; at < left.length; at += 1) expect(left[at]).toBeLessThan(left[at - 1]);
      expect(trianglesLeft('low', use, 50)).toBe(50);
    }
  });

  it('has the shapes and the pictures a build asks for', () => {
    expect(FACE_SHAPES.every(({ name }) => shapesOf({ face: 'all' }).includes(name))).toBe(true);
    expect(shapesOf({ face: 'talk' }).length).toBeGreaterThan(shapesOf({ face: 'blink' }).length);
    expect(shapesOf({ face: 'none' })).toEqual([]);
    expect(pictureLimit({ pictures: 4096 }, 'skin')).toBe(Infinity);
    expect(pictureLimit({ pictures: 1024 }, 'hair')).toBe(512);
    expect(pictureLimit({ pictures: 1024 }, 'cloth', true)).toBe(512);
  });
});

describe('lighter meshes', () => {
  it('keeps the points another mesh goes on from, and those a pose bends it at', () => {
    const { surface, positions, uvs, vertexCount } = sheet(21, 1, 0);
    const triangles = Uint32Array.from(surface.triangles);
    const plain = { positions, normals: upward(vertexCount), uvs };
    const fixed = Uint8Array.from({ length: vertexCount }, (_, at) => Number(at < 21));
    const kept = new Set(simplified(triangles, { ...plain, fixed }, 60));
    for (let at = 0; at < 21; at += 1) expect(kept.has(at)).toBe(true);
    // Bent up along the middle, it needs points there, which it has no reason to keep while it is flat.
    const bends = [Float32Array.from({ length: vertexCount * 3 }, (_, at) => (at % 3 === 1 ? Math.max(0, positions[at - 1]) : 0))];
    const inMiddle = (all: Uint32Array): number => [...new Set(all)].filter((at) => Math.abs(positions[at * 3]) < 0.06).length;
    expect(inMiddle(simplified(triangles, { ...plain, bends }, 8))).toBeGreaterThan(inMiddle(simplified(triangles, plain, 8)));
  });

  it('takes whole locks from the outer ones, and draws them wider', () => {
    // Twenty locks of three rows.
    const rows = Array.from({ length: 20 }, (_, lock) => [0, 1].flatMap((row) => [0, 2, 1, 1, 2, 3].map((corner) => lock * 6 + row * 2 + corner))).flat();
    const { triangles, wider } = fewerLocks(Uint16Array.from(rows), 0.25);
    const locks = [...new Set(Array.from(triangles, (corner) => Math.floor(corner / 6)))];
    expect(triangles).toHaveLength(5 * 12);
    expect(locks).toHaveLength(5);
    expect(Math.min(...locks)).toBeGreaterThanOrEqual(10);
    const [left, , , right] = wider(Float32Array.from([-1, 0, 0, 1, 0, 0]));
    expect(right).toBeGreaterThan(1.5);
    expect(left).toBeCloseTo(-right, 6);
  });

  it('is made for distance with every shape of the face there is', () => {
    const { surface, positions, vertexCount } = sheet(25, 0.8, 7);
    const source: MeshSource = {
      name: 'Face', use: 'cloth', surface, vertexCount, positions, hidden: null, material: 0,
      joints: new Uint16Array(vertexCount * 4), weights: Float32Array.from({ length: vertexCount * 4 }, (_, at) => Number(at % 4 === 0)),
    };
    // Where each vertex lies on what is simulated of it is kept, whichever vertices are left.
    const cloth = Uint16Array.from({ length: vertexCount * 4 }, (_, at) => Math.floor(at / 4) + (at % 4));
    const hanging = buildMesh({ ...source, cloth }, 0, []);
    const places = new Map(Array.from({ length: vertexCount }, (_, vertex) => [cloth[vertex * 4], positions[vertex * 3]]));
    expect(hanging.cloth).toHaveLength(hanging.count * 4);
    for (let vertex = 0; vertex < hanging.count; vertex += 1) expect(hanging.positions[vertex * 3]).toBeCloseTo(places.get(hanging.cloth![vertex * 4])! * KIT_METRES, 5);
    const built = buildMesh(source, 0, []);
    expect(built.cloth).toBeNull();
    const all = Array.from({ length: built.count }, (_, at) => at);
    built.moves = FACE_SHAPES.map(({ name }) => ({ name, placeAt: all, placeBy: all.flatMap(() => [0, 0.01, 0]), turnAt: [], turnBy: [] }));
    const chunk = new Chunk();
    const versions = writeForDistance(chunk, built, writeMesh(chunk, built), 0, []);
    expect(versions.map(({ name }) => name)).toEqual(['Face_LOD1', 'Face_LOD2', 'Face_LOD3'].slice(0, versions.length));
    expect(versions.length).toBeGreaterThan(0);
  });
});

describe('what is under clothes', () => {
  it('is left out where it is covered whichever way it is looked at, but not near an edge or in the open', () => {
    const skin: Layer = { ...sheet(41, 2, 0), covers: false };
    const cloth: Layer = { ...sheet(21, 1, 0.1), covers: true };
    // Its lining: the same facing down.
    const lining: Layer = { ...cloth, surface: { ...cloth.surface, triangles: cloth.surface.triangles.slice().reverse() } };
    for (const covers of [[cloth], [cloth, lining]]) {
      const [{ hidden, inward }] = buriedUnder([skin, ...covers]);
      const at = (x: number, z: number): number => Math.round((z + 2) * 10) * 41 + Math.round((x + 2) * 10);
      expect(hidden[at(0, 0)]).toBe(1);
      expect(hidden[at(0.5, -0.4)]).toBe(1);
      expect(hidden[at(0.9, 0)]).toBe(0);
      expect(hidden[at(1.5, 0)]).toBe(0);
      const by = inward(0.05);
      expect(by[at(0, 0) * 3 + 1]).toBeCloseTo(-0.05, 5);
      expect(by[at(1.5, 0) * 3 + 1]).toBeCloseTo(0, 6);
    }
  });
});

describe('a character in one piece', () => {
  it('gives each part of it a place of its own on the shared picture', () => {
    const wanted = [4, 1, 1, 0.3, 0.2, 0.05, 0.01, 0.01].map((weight, at) => ({ weight, aspect: at % 2 ? 0.5 : 1.5 }));
    const cells = laidOut(wanted, 1024);
    cells.forEach((a, index) => {
      expect(a.x + a.width).toBeLessThanOrEqual(1024);
      expect(a.y + a.height).toBeLessThanOrEqual(1024);
      for (const b of cells.slice(index + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    });
    expect(cells[0].width * cells[0].height).toBeGreaterThan(cells[1].width * cells[1].height);
  });

  it('keeps every part\'s triangles, tints and shapes its own', () => {
    const part = (name: string, tints: Uint8Array | null, cloth: Uint16Array | null = null): BuiltMesh => ({
      name, use: 'cloth', count: 3, positions: new Float32Array(9), normals: new Float32Array(9), uvs: Float32Array.from([0, 0, 1, 0, 0, 1]),
      joints: new Uint16Array(12), weights: new Float32Array(12), cloth, tangents: null, tints, triangles: Uint32Array.from([0, 1, 2]),
      moves: [{ name: 'jawOpen', placeAt: [1], placeBy: [0, 1, 0], turnAt: [], turnBy: [] }], material: 0, shaded: false, clear: false,
    });
    const cell = (x: number) => ({ cell: { x, y: 0, width: 50, height: 50 }, from: [0, 0] as const, over: [1, 1] as const });
    const { triangles, tints, moves, uvs, count, cloth } = mergedMesh('All', [{ mesh: part('A', null), ...cell(0) }, { mesh: part('B', new Uint8Array(12).fill(128), new Uint16Array(12).fill(7)), ...cell(50) }], 100, 0);
    expect([...cloth!]).toEqual([...new Array<number>(12).fill(0), ...new Array<number>(12).fill(7)]);
    expect(count).toBe(6);
    expect([...triangles]).toEqual([0, 1, 2, 3, 4, 5]);
    expect([tints![0], tints![12]]).toEqual([65535, 128 * 257]);
    expect(moves).toEqual([{ name: 'jawOpen', placeAt: [1, 4], placeBy: [0, 1, 0, 0, 1, 0], turnAt: [], turnBy: [] }]);
    expect([uvs[2], uvs[6], uvs[8]]).toEqual([0.5, 0.5, 1]);
  });
});

describe('hair under a hat', () => {
  /** How high what is drawn of an item is. */
  const heights = (item: KitItem, positions: Float32Array): number[] => {
    const places = fitItem(item, positions);
    return Array.from(item.surface.triangles, (corner) => places[item.surface.corners[corner] * 3 + 1]).sort((a, b) => a - b);
  };
  const highest = (item: KitItem, positions: Float32Array): number => heights(item, positions).at(-1)!;
  const lowest = (item: KitItem, positions: Float32Array): number => heights(item, positions)[0];

  it('has none in the crown, and all of it that hangs', () => {
    const hat = overHair(kit, kit.item('clothes-fedora')!);
    expect(overHair(kit, kit.item('clothes-fedora')!)).toBe(hat);
    for (const id of ['hair-long-straight', 'hair-short-tousled', 'hair-ponytail']) {
      const hair = kit.item(id)!;
      const under = underHat(kit, hair, hat);
      expect(underHat(kit, hair, hat)).toBe(under);
      expect(highest(under, kit.basePositions)).toBeLessThan(highest(hair, kit.basePositions) - 0.4);
      expect(lowest(under, kit.basePositions)).toBeCloseTo(lowest(hair, kit.basePositions), 3);
      // Locks are grown on it as it was before it was pressed, on the same triangles.
      expect(under.laidFrom!.surface.triangles).toHaveLength(under.surface.triangles.length);
      expect(under.laidFrom!.lidded).toHaveLength(under.laidFrom!.vertexCount);
    }
  });

  it('stays on its side of the brim on other heads too', () => {
    for (const frame of ['male', 'female'] as const) {
      const shaper = new BodyShaper(kit);
      shaper.shape(startingRecipe(frame).macros, {});
      const recipe = readRecipe(kit, { ...startingRecipe(frame), hair: 'hair-long-straight', hat: 'clothes-fedora' });
      const hair = wornItems(kit, recipe, shaper.positions).find(({ kind }) => kind === 'hair')!;
      const { hat, pairs: { vertices, corners } } = hair.underHat!;
      const [places, brim] = [fitItem(hair, shaper.positions), fitItem(hat, shaper.positions)];
      let through = 0;
      vertices.forEach((vertex, entry) => {
        const [a, b, c] = [0, 1, 2].map((corner) => [0, 1, 2].map((axis) => brim[corners[entry * 3 + corner] * 3 + axis]));
        const [u, v, w] = [b, c, [0, 1, 2].map((axis) => places[vertex * 3 + axis])].map((to) => to.map((value, axis) => value - a[axis]));
        const facing = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const gap = facing.reduce((sum, value, axis) => sum + value * w[axis], 0) / Math.hypot(...facing);
        if (hair.underHat!.pairs.gaps[entry] > 0 && gap < -0.01) through += 1;
      });
      expect(vertices.length).toBeGreaterThan(100);
      expect(through).toBeLessThan(vertices.length * 0.01);
    }
  });
});

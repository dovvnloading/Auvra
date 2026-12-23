import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { FabricSimulation, type Air, type Fabrics } from '../../runtime/fabric';
import { CLOTH_PARTS, FABRIC_KEY, readFabrics, writeFabrics } from '../../runtime/fabricData';
import { ModelFabric } from '../../runtime/modelFabric';
import { BodyShaper } from '../../utils/character/body';
import { fitItem } from '../../utils/character/fit';
import { CharacterKit } from '../../utils/character/kit';
import { MOVEMENTS, buildOf } from '../../utils/character/movements';
import { bendBones } from '../../utils/character/pose';
import { startingRecipe } from '../../utils/character/recipe';
import { KIT_METRES, characterSkeleton } from '../../utils/character/skeleton';
import { heldOf } from '../../utils/character/softParts';
import { StageFabric } from '../../utils/character/stageFabric';
import { openShop } from '../../utils/character/tailor/shop';
import { freshPiece } from '../../utils/character/tailor/wardrobe';
import { stoodOn, wornFabrics } from '../../utils/character/wornFabric';
import { cloneCharacterModel } from '../../utils/mountedParts';
import { boneInfluences } from '../../utils/skeletonView';
import { readModelSkin } from '../../utils/skinPaint/modelSkin';

/** A square of cloth is so many points a side, so far apart, in metres. */
const SIDE = 9;
const SPACED = 0.05;
const POINTS = SIDE * SIDE;
const BALL = [0, 0.85, 0] as const;
const ROUND = 0.12;
const PLACES = 400;

const wholly = (count: number): Float32Array => Float32Array.from({ length: count * 4 }, (_, slot) => Number(slot % 4 === 0));

/** A square of cloth held along one side, made lying flat at a height from `from` on, and a ball it can lie on. */
const square = (from: number, height: number): Fabrics => {
  const out = Array.from({ length: PLACES }, (_, one) => {
    const up = 1 - (2 * (one + 0.5)) / PLACES;
    const [wide, turned] = [Math.sqrt(1 - up * up), one * 2.399963];
    return [Math.cos(turned) * wide, up, Math.sin(turned) * wide];
  });
  return {
    bones: ['Hips'],
    body: {
      places: Float32Array.from(out.flatMap((way) => way.map((value, axis) => BALL[axis] + value * ROUND))),
      normals: Float32Array.from(out.flat()), bones: new Uint8Array(PLACES * 4), shares: wholly(PLACES), side: new Uint8Array(PLACES),
    },
    sheets: [{
      columns: SIDE, rows: SIDE, round: false, fitted: 0, fits: new Float32Array(0),
      places: Float32Array.from({ length: POINTS * 3 }, (_, at) => {
        const [column, row] = [Math.floor(at / 3) % SIDE, Math.floor(at / 3 / SIDE)];
        return [(column - (SIDE - 1) / 2) * SPACED, height, from + row * SPACED][at % 3];
      }),
      bones: new Uint8Array(POINTS * 4), shares: wholly(POINTS), under: new Float32Array(PLACES),
      feel: { weight: 0.25, stiff: 0.05, shears: 12000, grips: 0.4, thick: 0.001, shaped: 0, keeps: 0 },
    }],
  };
};

/** What moves the only bone so far. */
const movedBy = (x = 0, y = 0, z = 0): Float32Array => Float32Array.of(1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z);
const STILL: Air = [0, 0, 0];
const goOn = (cloth: FabricSimulation, seconds: number, moves = movedBy(), air = STILL, rate = 60): void => {
  for (let picture = 0; picture < seconds * rate; picture += 1) cloth.go(1 / rate, moves, air, 0);
};
const placeAt = ({ nets: [{ places }] }: FabricSimulation, column: number, row: number): THREE.Vector3 => new THREE.Vector3().fromArray(places, (row * SIDE + column) * 3);
/** The middle of its free side. */
const hemOf = (cloth: FabricSimulation): THREE.Vector3 => placeAt(cloth, (SIDE - 1) / 2, SIDE - 1);
/** How much longer than made its longest thread is. */
const stretched = (cloth: FabricSimulation): number => {
  let longest = 0;
  for (let row = 0; row < SIDE; row += 1) for (let column = 0; column < SIDE; column += 1) {
    const place = placeAt(cloth, column, row);
    if (column + 1 < SIDE) longest = Math.max(longest, place.distanceTo(placeAt(cloth, column + 1, row)));
    if (row + 1 < SIDE) longest = Math.max(longest, place.distanceTo(placeAt(cloth, column, row + 1)));
  }
  return longest / SPACED;
};

describe('a square of cloth', () => {
  it('hangs straight down from the side that is held, no longer than it was made, and comes to rest', () => {
    const cloth = new FabricSimulation(square(1, 2));
    goOn(cloth, 4);
    expect(hemOf(cloth).distanceTo(new THREE.Vector3(0, 1.6, 1))).toBeLessThan(0.02);
    expect(stretched(cloth)).toBeLessThan(1.03);
    expect(cloth.speed).toBeLessThan(0.03);
  });

  it('trails what carries it, flies in the wind, and goes along at once with what is put elsewhere', () => {
    const cloth = new FabricSimulation(square(1, 2));
    goOn(cloth, 3);
    for (let picture = 1; picture <= 12; picture += 1) cloth.go(1 / 60, movedBy(0, 0, picture * 0.03), STILL, 0);
    expect(hemOf(cloth).z).toBeLessThan(1.36 - 0.05);
    expect(stretched(cloth)).toBeLessThan(1.05);
    goOn(cloth, 4, movedBy(0, 0, 0.36));
    expect(hemOf(cloth).z).toBeCloseTo(1.36, 1);
    goOn(cloth, 2, movedBy(0, 0, 0.36), [0, 0, 5]);
    expect(hemOf(cloth).z).toBeGreaterThan(1.36 + 0.03);
    const before = hemOf(cloth);
    cloth.go(1 / 60, movedBy(40, 0, 0.36), STILL, 0);
    expect(hemOf(cloth).distanceTo(before.setX(before.x + 40))).toBeLessThan(0.05);
  });

  it('lies on what is in its way and on the floor, and goes through neither', () => {
    const over = new FabricSimulation(square(-0.2, 1));
    goOn(over, 3);
    for (let point = 0; point < POINTS; point += 1) expect(placeAt(over, point % SIDE, Math.floor(point / SIDE)).distanceTo(new THREE.Vector3(...BALL))).toBeGreaterThan(ROUND - 0.002);
    expect(hemOf(over).y).toBeLessThan(0.95);
    expect(stretched(over)).toBeLessThan(1.08);
    const low = new FabricSimulation(square(1, 0.25));
    goOn(low, 3);
    for (let point = 0; point < POINTS; point += 1) expect(placeAt(low, point % SIDE, Math.floor(point / SIDE)).y).toBeGreaterThan(-0.001);
    expect(hemOf(low).z).toBeGreaterThan(1.02);
  });

  it('hangs much the same however often it is drawn', () => {
    const hems = [30, 60, 144].map((rate) => {
      const cloth = new FabricSimulation(square(1, 2));
      for (let picture = 1; picture <= rate; picture += 1) cloth.go(1 / rate, movedBy(Math.sin((picture / rate) * 6) * 0.1), STILL, 0);
      return hemOf(cloth);
    });
    for (const hem of hems) expect(hem.distanceTo(hems[1])).toBeLessThan(0.04);
  });
});

describe('a model with cloth', () => {
  const stored = (): Record<string, unknown> => JSON.parse(JSON.stringify(writeFabrics(square(1, 2)))) as Record<string, unknown>;

  it('carries it as it is, and what cannot be read as none', () => {
    const [made, read] = [square(1, 2), readFabrics(stored())!];
    expect(read.bones).toEqual(made.bones);
    expect(read.sheets[0].feel).toEqual(made.sheets[0].feel);
    for (const [one, other] of [[made.body.places, read.body.places], [made.body.normals, read.body.normals], [made.sheets[0].places, read.sheets[0].places]]) {
      expect(other).toHaveLength(one.length);
      expect(one.every((value, at) => Math.abs(value - other[at]) < 1e-3)).toBe(true);
    }
    const sheet = (stored().sheets as Record<string, unknown>[])[0];
    for (const change of [{ version: 2 }, { bones: [] }, { body: null }, { sheets: [] }, { sheets: [{ ...sheet, columns: 4000 }] }, { sheets: [{ ...sheet, places: 'AAAA' }] }, { sheets: [{ ...sheet, feel: {} }] }]) {
      expect(readFabrics({ ...stored(), ...change }), JSON.stringify(change).slice(0, 60)).toBeNull();
    }
    expect(readFabrics(undefined)).toBeNull();
  });

  /** A model as a loader gives it: the cloth, drawn point for point, and all of it held by one bone. */
  const model = (): { root: THREE.Group; mesh: THREE.SkinnedMesh; bone: THREE.Bone } => {
    const { places } = square(1, 2).sheets[0];
    const geometry = new THREE.PlaneGeometry(1, 1, SIDE - 1, SIDE - 1);
    geometry.setAttribute('position', new THREE.BufferAttribute(places.slice(), 3));
    geometry.computeVertexNormals();
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(POINTS * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(wholly(POINTS), 4));
    geometry.setAttribute('_cloth', new THREE.BufferAttribute(Uint16Array.from(Array.from({ length: POINTS }, (_, point) => [1, (point % SIDE) * CLOTH_PARTS, Math.floor(point / SIDE) * CLOTH_PARTS, 0]).flat()), 4));
    const bone = Object.assign(new THREE.Bone(), { name: 'Hips' });
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    const root = new THREE.Group();
    root.userData[FABRIC_KEY] = stored();
    root.add(bone, mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
    return { root, mesh, bone };
  };
  const seenAt = (root: THREE.Object3D, mesh: THREE.SkinnedMesh, point: number): THREE.Vector3 => {
    root.updateMatrixWorld(true);
    mesh.skeleton.update();
    return mesh.getVertexPosition(point, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  };
  const HEM = POINTS - (SIDE + 1) / 2;

  it('has it hang wherever the model is, and goes with its bones again when it is far off', () => {
    const { root, mesh } = model();
    const { geometry } = mesh;
    root.position.set(5, 0, -3);
    root.rotation.y = Math.PI / 2;
    const fabric = ModelFabric.of(root)!;
    for (let picture = 0; picture < 240; picture += 1) fabric.seen(3, 1 / 60, null);
    expect(mesh.geometry).not.toBe(geometry);
    expect(seenAt(root, mesh, HEM).distanceTo(new THREE.Vector3(6, 1.6, -3))).toBeLessThan(0.03);
    fabric.seen(200, 1 / 60, null);
    expect(mesh.geometry).toBe(geometry);
    expect(seenAt(root, mesh, HEM).y).toBeCloseTo(2, 5);
    fabric.restore();
    expect(mesh.geometry).toBe(geometry);
    expect(ModelFabric.of(new THREE.Group())).toBeNull();
  });

  it('hangs on each copy by itself, one made while it hangs too', () => {
    const { root, mesh } = model();
    const fabric = ModelFabric.of(root)!;
    for (let picture = 0; picture < 120; picture += 1) fabric.update(1 / 60, null);
    const other = model();
    other.mesh.geometry = mesh.geometry;
    const copied = ModelFabric.of(other.root)!;
    copied.update(1 / 60, null);
    expect(seenAt(root, mesh, HEM).y).toBeLessThan(1.7);
    expect(seenAt(other.root, other.mesh, HEM).y).toBeGreaterThan(1.9);
    copied.restore();
    expect(other.mesh.geometry.attributes._cloth).toBeDefined();
    expect(seenAt(root, mesh, HEM).y).toBeLessThan(1.7);
  });

  it('shows whoever copies it, or reads or paints its weights, the vertices it came with', () => {
    const { root, mesh } = model();
    const { geometry } = mesh;
    const fabric = ModelFabric.of(root)!;
    for (let picture = 0; picture < 60; picture += 1) fabric.update(1 / 60, null);
    expect((cloneCharacterModel(root).children[1] as THREE.SkinnedMesh).geometry).toBe(geometry);
    expect(boneInfluences(root).get('Hips')).toBe(POINTS);
    expect(mesh.geometry).not.toBe(geometry);
    expect(readModelSkin(root).parts[0].geometry).toBe(geometry);
    fabric.update(1 / 60, null);
    expect(mesh.geometry).not.toBe(geometry);
    expect(seenAt(root, mesh, HEM).y).toBeLessThan(1.7);
    // Weights changed meanwhile are in what hangs from then on.
    const before = mesh.geometry;
    geometry.attributes.skinWeight.needsUpdate = true;
    fabric.update(1 / 60, null);
    expect(mesh.geometry).not.toBe(before);
    fabric.restore();
    expect(mesh.geometry).toBe(geometry);
  });

  it('is left alone when it names a bone that is not there', () => {
    const { root, mesh, bone } = model();
    const { geometry } = mesh;
    bone.name = 'Other';
    ModelFabric.of(root)!.seen(3, 1 / 60, null);
    expect(mesh.geometry).toBe(geometry);
  });
});

describe('clothes that hang free', () => {
  const recipe = startingRecipe('male');
  let kit: CharacterKit;
  let body: Float32Array;
  beforeAll(() => {
    const bytes = gunzipSync(readFileSync(resolve(__dirname, '../../data/character/body.kit')));
    kit = new CharacterKit(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const shaper = new BodyShaper(kit);
    shaper.shape(recipe.macros, recipe.details);
    body = shaper.positions.slice();
  });

  it('keep the pleats pressed into them, and no other folds', () => {
    const keeps = ['skirt', 'pleated-skirt'].map((garment) => {
      const { shape, look } = freshPiece(garment);
      return openShop(kit)({ positions: body, pieces: [{ slot: 'bottom', garment, shape, fabric: look.fabric }], under: [] }).made[0].loosely!.net!.feel.keeps;
    });
    expect(keeps).toEqual([0, 1]);
  }, 60_000);

  it('go with a runner, over the legs and what is worn on them, and into the saved model', () => {
    const pieces = ([['bottom', 'jeans'], ['over', 'coat']] as const).map(([slot, garment]) => {
      const { shape, look } = freshPiece(garment, garment === 'coat' ? { length: 0.8, open: 0.3 } : {});
      return { slot, garment, shape, fabric: look.fabric };
    });
    const { made } = openShop(kit)({ positions: body, pieces, under: [] });
    const clothes = made.map((item) => ({ item, positions: fitItem(item, body), held: heldOf(kit, item) }));
    expect(wornFabrics(kit, clothes.slice(0, 1), body)).toBeNull();

    const worn = wornFabrics(kit, clothes, body)!;
    expect(worn.laid.map(({ item }) => item.tailored?.garment)).toEqual(['coat']);
    expect(worn.fabrics.bones[0]).toBe('Hips');
    // Found again at once, just the same.
    expect(wornFabrics(kit, clothes, body)!.fabrics).toEqual(worn.fabrics);

    const skeleton = characterSkeleton(kit, body);
    const lowest = body.reduce((least, value, at) => (at % 3 === 1 ? Math.min(least, value) : least), Infinity);
    const lift = -lowest * KIT_METRES;
    const named = readFabrics(JSON.parse(JSON.stringify(writeFabrics(stoodOn(worn, lift, (bone) => skeleton.joints[skeleton.jointOfBone[bone]].name)))))!;
    expect(named.sheets[0].places).toHaveLength(worn.fabrics.sheets[0].places.length);
    expect(named.bones.every((name) => skeleton.joints.some((joint) => joint.name === name))).toBe(true);

    const run = MOVEMENTS.find(({ id }) => id === 'running')!;
    const build = buildOf(recipe.macros, skeleton, lowest);
    const fabric = StageFabric.of(kit, clothes, body)!;
    const { item, positions } = clothes[1];
    const { vertices, places, facings } = fabric.laid.get(item.id)!;
    let swung = 0;
    for (let picture = 0; picture < 40; picture += 1) {
      const { moves } = bendBones(kit, body, [[run.at(build, (picture / 60 / run.seconds(build)) % 1).pose, 1]], skeleton)!;
      fabric.go(moves, lift, { seconds: 1 / 60, pace: 3 });
      for (const vertex of vertices) {
        const far = Math.hypot(...[0, 1, 2].map((axis) => places[vertex * 3 + axis] - positions[vertex * 3 + axis]));
        // Nothing of it flies off: a leg's length is the most any of it goes from where it hangs when its wearer stands.
        if (!(far < 9)) throw new Error(`A vertex of the coat is ${far} decimetres off.`);
        swung = Math.max(swung, far);
      }
    }
    expect(fabric.swings).toBe(true);
    expect(swung).toBeGreaterThan(0.5);
    expect([...vertices].every((vertex) => Math.abs(Math.hypot(...facings.subarray(vertex * 3, vertex * 3 + 3)) - 1) < 0.01)).toBe(true);
  }, 120_000);
});

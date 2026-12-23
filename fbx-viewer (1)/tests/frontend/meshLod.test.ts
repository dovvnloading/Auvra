import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { chooseLodLevel, keepFullDetail, lodPixelsPerUnit, meshLodChain, meshLodReady, MIN_LOD_TRIANGLES, seedMeshLodChain, shareMeshLodChain, type MeshLodLevel } from '../../utils/meshLod';

beforeAll(async () => { await meshLodReady; });

describe('mesh level of detail chain', () => {
  it('frees its levels with the mesh, which nothing else would', () => {
    const sphere = new THREE.SphereGeometry(1, 64, 48);
    const levels = meshLodChain(sphere);
    expect(levels.length).toBeGreaterThan(2);
    let freed = 0;
    for (const level of levels.slice(1)) level.geometry.addEventListener('dispose', () => { freed += 1; });
    sphere.dispose();
    expect(freed).toBe(levels.length - 1);
  });

  it('makes coarser levels over the same vertices, each with fewer triangles and more error', () => {
    const sphere = new THREE.SphereGeometry(1, 64, 48);
    const levels = meshLodChain(sphere);
    expect(levels.length).toBeGreaterThan(2);
    expect(levels[0].geometry).toBe(sphere);
    for (let level = 1; level < levels.length; level++) {
      expect(levels[level].triangles).toBeLessThan(levels[level - 1].triangles);
      expect(levels[level].error).toBeGreaterThanOrEqual(levels[level - 1].error);
      // A level is only an index buffer: the vertices (and so skinning) are the full mesh's.
      expect(levels[level].geometry.attributes.position).toBe(sphere.attributes.position);
      expect(levels[level].geometry.attributes.normal).toBe(sphere.attributes.normal);
      expect(levels[level].geometry.boundingSphere?.radius).toBeCloseTo(1, 3);
    }
    // Built once per geometry.
    expect(meshLodChain(sphere)).toBe(levels);
  });

  it('welds a mesh of separate triangles before simplifying it', () => {
    const separate = new THREE.SphereGeometry(1, 48, 32).toNonIndexed();
    const levels = meshLodChain(separate);
    expect(levels.length).toBeGreaterThan(1);
    expect(levels[0].geometry.index).not.toBeNull();
    expect(levels[0].geometry.attributes.position.count).toBeLessThan(separate.attributes.position.count);
  });

  it('keeps each material group whole in every level', () => {
    const sphere = new THREE.SphereGeometry(1, 64, 48);
    const half = Math.floor(sphere.index!.count / 6) * 3;
    sphere.clearGroups();
    sphere.addGroup(0, half, 0);
    sphere.addGroup(half, sphere.index!.count - half, 1);
    const levels = meshLodChain(sphere);
    expect(levels.length).toBeGreaterThan(1);
    for (const { geometry } of levels.slice(1)) {
      expect(geometry.groups.map(group => group.materialIndex)).toEqual([0, 1]);
      expect(geometry.groups[0].start).toBe(0);
      expect(geometry.groups[1].start).toBe(geometry.groups[0].count);
      expect(geometry.groups[0].count + geometry.groups[1].count).toBe(geometry.index!.count);
    }
  });

  it('makes no levels for a geometry kept at full detail', () => {
    const sphere = new THREE.SphereGeometry(1, 64, 48);
    keepFullDetail(sphere);
    expect(meshLodChain(sphere)).toEqual([{ geometry: sphere, error: 0, triangles: sphere.index!.count / 3 }]);
  });

  it('makes levels again for a geometry filled anew after it was disposed', () => {
    const sphere = new THREE.SphereGeometry(1, 64, 48);
    const first = meshLodChain(sphere);
    sphere.dispose();
    const filled = new THREE.SphereGeometry(2, 32, 24);
    sphere.setAttribute('position', filled.attributes.position);
    sphere.setAttribute('normal', filled.attributes.normal);
    sphere.setAttribute('uv', filled.attributes.uv);
    sphere.setIndex(filled.index);
    const again = meshLodChain(sphere);
    expect(again).not.toBe(first);
    expect(again[1].geometry.attributes.position).toBe(filled.attributes.position);
  });

  it('leaves small meshes with their one level', () => {
    const box = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2);
    expect(box.index!.count / 3).toBeLessThan(MIN_LOD_TRIANGLES);
    expect(meshLodChain(box)).toHaveLength(1);
  });

  it('takes levels made ahead of time, over the same vertices, and frees them with the mesh', () => {
    const sphere = new THREE.SphereGeometry(1, 16, 12);
    seedMeshLodChain(sphere, [{ indices: new Uint16Array([0, 1, 2, 2, 1, 3]), error: 0.5 }, { indices: new Uint32Array([0, 1, 2]), error: 2 }]);
    const levels = meshLodChain(sphere);
    expect(levels.map(level => [level.error, level.triangles])).toEqual([[0, sphere.index!.count / 3], [0.5, 2], [2, 1]]);
    expect(levels[0].geometry).toBe(sphere);
    expect(levels[1].geometry.attributes.position).toBe(sphere.attributes.position);
    // Over few vertices, whatever the width it was made at.
    expect(levels[2].geometry.index!.array).toBeInstanceOf(Uint16Array);
    let freed = 0;
    for (const level of levels.slice(1)) level.geometry.addEventListener('dispose', () => { freed += 1; });
    sphere.dispose();
    expect(freed).toBe(2);
  });

  it('takes the answer that a mesh could not be reduced, so nothing tries again', () => {
    const sphere = new THREE.SphereGeometry(1, 32, 24);
    seedMeshLodChain(sphere, []);
    expect(meshLodChain(sphere)).toHaveLength(1);
  });

  it('has a copy with vertices of its own use the levels of what it was copied from', () => {
    const sphere = new THREE.SphereGeometry(1, 32, 24);
    const copy = sphere.clone();
    shareMeshLodChain(copy, sphere);
    const [levels, its] = [meshLodChain(sphere), meshLodChain(copy)];
    expect(its.length).toBeGreaterThan(1);
    expect(its.map(({ triangles, error }) => [triangles, error])).toEqual(levels.map(({ triangles, error }) => [triangles, error]));
    for (const { geometry } of its) expect(geometry.attributes.position).toBe(copy.attributes.position);
    expect(its[1].geometry.index!.array).toBe(levels[1].geometry.index!.array);
  });
});

describe('choosing a level', () => {
  const levels = [0, 0.01, 0.05].map((error, index) => ({ geometry: new THREE.BufferGeometry(), error, triangles: 1000 >> index })) as MeshLodLevel[];

  it('takes the coarsest level whose error stays under a pixel at that distance', () => {
    const pixelsPerUnit = 1000;
    expect(chooseLodLevel(levels, 1, 5, pixelsPerUnit)).toBe(0);
    expect(chooseLodLevel(levels, 1, 20, pixelsPerUnit)).toBe(1);
    expect(chooseLodLevel(levels, 1, 100, pixelsPerUnit)).toBe(2);
    // A mesh scaled up shows its error larger, so it keeps detail further out.
    expect(chooseLodLevel(levels, 10, 100, pixelsPerUnit)).toBe(1);
    // Without a perspective camera everything stays at full detail.
    expect(chooseLodLevel(levels, 1, 100, 0)).toBe(0);
  });

  it('measures how many pixels a unit covers from the camera\'s field of view', () => {
    const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
    expect(lodPixelsPerUnit(camera, 1000)).toBeCloseTo(500, 6);
    camera.zoom = 2;
    expect(lodPixelsPerUnit(camera, 1000)).toBeCloseTo(1000, 6);
    expect(lodPixelsPerUnit(new THREE.OrthographicCamera(), 1000)).toBe(0);
  });
});

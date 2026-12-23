import type * as THREE from 'three';

/**
 * Clothes that hang as cloth (runtime/modelFabric.ts) are drawn from vertices of their own, one set for each copy of the
 * model, that move all the time and go with one bone. Whoever reads, copies or changes a model's vertices wants those it
 * came with instead.
 */

/** The geometry a model came with, by the one its cloth hangs in and by the places of that, which its lighter versions have too. */
const cameWith = new WeakMap<object, THREE.BufferGeometry>();

/** Notes what `own` hangs in place of. */
export const hangsInPlaceOf = (own: THREE.BufferGeometry, geometry: THREE.BufferGeometry): void => {
  cameWith.set(own, geometry);
  cameWith.set(own.attributes.position, geometry);
};

/** The geometry a mesh came with, whether or not it hangs. */
export const geometryAsMade = ({ geometry }: THREE.Mesh): THREE.BufferGeometry => cameWith.get(geometry) ?? cameWith.get(geometry.attributes.position) ?? geometry;

/** Has a model wear the geometry it came with. What hangs it goes on with its own the next time it does. */
export const wearAsMade = (root: THREE.Object3D): void => {
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) mesh.geometry = geometryAsMade(mesh);
  });
};

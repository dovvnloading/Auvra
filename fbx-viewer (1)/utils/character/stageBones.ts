import * as THREE from 'three';

/**
 * Bends what the stage shows on the graphics card, as a game bends the saved model: every mesh keeps its vertices where
 * they are on the character standing as made, and each bone's move is handed over whole.
 */
export class StageBones extends THREE.Skeleton {
  constructor(count: number) {
    super(Array.from({ length: count }, () => new THREE.Bone()));
    this.hold(null);
  }

  /** Nothing to work out: `hold` has the moves, and the bones themselves stand for nothing. */
  override update(): void { /* see above */ }

  /** Takes each bone's move, twelve numbers a bone (see BentBones), or none for standing as made. */
  hold(moves: Float32Array | null): void {
    const into = this.boneMatrices!;
    for (let bone = 0; bone < this.bones.length; bone += 1) {
      const at = bone * 16;
      for (let column = 0; column < 4; column += 1) {
        for (let row = 0; row < 3; row += 1) into[at + column * 4 + row] = moves ? moves[bone * 12 + row * 4 + column] : Number(row === column);
        into[at + column * 4 + 3] = Number(column === 3);
      }
    }
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** The bones things hang on, four a vertex, and how strongly each pulls. */
export interface Held { bones: Uint8Array; weights: Float32Array }

/** Has a geometry's vertices hang on bones; `corners` says which held vertex each of its own is, where they are not the same ones. */
export const hang = (geometry: THREE.BufferGeometry, { bones, weights }: Held, corners?: ArrayLike<number>): void => {
  let [index, weight] = [bones, weights];
  if (corners) {
    [index, weight] = [new Uint8Array(corners.length * 4), new Float32Array(corners.length * 4)];
    for (let corner = 0; corner < corners.length; corner += 1) {
      for (let slot = 0; slot < 4; slot += 1) {
        index[corner * 4 + slot] = bones[corners[corner] * 4 + slot];
        weight[corner * 4 + slot] = weights[corners[corner] * 4 + slot];
      }
    }
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
};

/** A mesh of something that hangs on the stage's bones. Rays pass it by: they meet its solid (figure.ts), which is where it is seen. */
export const bentMesh = (geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], bones: StageBones): THREE.SkinnedMesh => {
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(bones, new THREE.Matrix4());
  // Where it is seen is not where its vertices are kept.
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  return mesh;
};

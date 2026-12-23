import * as THREE from 'three';
import { geometryAsMade, hangsInPlaceOf } from '../utils/hungGeometry';
import { shareMeshLodChain } from '../utils/meshLod';
import { FabricSimulation, FabricSurface, type Fabrics, type LaidOn } from './fabric';
import { CLOTH_ATTRIBUTE, CLOTH_PARTS, FABRIC_KEY, readFabrics } from './fabricData';
import type { SwingWind } from './swing';

/**
 * Hangs the cloth of a model that carries how its clothes hang (fabricData.ts) as cloth hangs, wherever the model is
 * shown and whatever poses it. Near enough to be seen, each copy of the model has vertices of its own for its cloth;
 * farther off, or anywhere but here, its clothes go with its bones as they are held by them.
 */

/** As a loader names it. */
const CLOTH = CLOTH_ATTRIBUTE.toLowerCase();
/** Cloth is simulated this near, in metres, the nearest models first, for as many as take no longer than this together for a picture, in milliseconds. What hangs already is let go this many times as far off, and at as much more, so that none goes to and fro. */
const SEEN_FROM = 25;
const MOST_TIME = 8;
const LET_GO = 1.2;
/** So long one takes till it is known, and so much of what it takes for a picture counts. */
const TAKES = 3;
const LEARNS = 0.04;

/** How far off each model is that is near. */
const near = new Map<ModelFabric, number>();

/** What a model's data and vertices say of its cloth, alike for all its copies. */
const known = new WeakMap<THREE.BufferGeometry, Fabrics | null>();
const lain = new WeakMap<object, readonly { on: LaidOn; like: FabricSurface | null }[]>();

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

const isWhole = (attribute: Attribute | undefined): attribute is THREE.BufferAttribute => Boolean(attribute && (attribute as THREE.BufferAttribute).isBufferAttribute);

/** Another attribute of the same numbers: were it the same one, freeing one geometry would take it from under the others. */
const alike = (attribute: Attribute): Attribute => (isWhole(attribute) ? new THREE.BufferAttribute(attribute.array, attribute.itemSize, attribute.normalized) : attribute.clone());

const laidOn = (cloth: Attribute, sheets: number): { on: LaidOn; like: FabricSurface | null }[] => {
  const lists = Array.from({ length: sheets }, () => ({ vertices: [] as number[], at: [] as number[], layered: [] as number[] }));
  for (let vertex = 0; vertex < cloth.count; vertex += 1) {
    const list = lists[cloth.getX(vertex) - 1];
    if (!list) continue;
    list.vertices.push(vertex);
    list.at.push(cloth.getY(vertex) / CLOTH_PARTS, cloth.getZ(vertex) / CLOTH_PARTS);
    list.layered.push(cloth.getW(vertex) ? 1 : 0);
  }
  return lists.map(({ vertices, at, layered }, net) => ({ on: { net, vertices: Uint32Array.from(vertices), at: Float32Array.from(at), layered: Uint8Array.from(layered) }, like: null }));
};

/** The vertices of a mesh that hang, and where they are written. */
interface Hanging { surfaces: readonly FabricSurface[]; position: THREE.BufferAttribute; normal: THREE.BufferAttribute; first: number; count: number }

/** The cloth of one copy of a model, while it is simulated. */
interface Hung {
  simulation: FabricSimulation;
  bones: readonly THREE.Object3D[];
  inverses: readonly THREE.Matrix4[];
  moves: Float32Array;
  hanging: readonly Hanging[];
  /** By mesh. */
  own: readonly THREE.BufferGeometry[];
  /** By mesh, what the vertices it came with were held by when these were copied. */
  held: readonly Holding[];
}

/** A geometry's bones and their shares, as last changed. */
interface Holding { skinIndex: unknown; skinWeight: unknown; version: number }
const holdingOf = ({ attributes: { skinIndex, skinWeight } }: THREE.BufferGeometry): Holding => (
  { skinIndex, skinWeight, version: (skinIndex as THREE.BufferAttribute).version + (skinWeight as THREE.BufferAttribute).version }
);

const _move = new THREE.Matrix4();
const _into = new THREE.Matrix4();
const _wind = { x: 0, y: 0, z: 0 };

/** The top three rows of a matrix. */
const rowsOf = ({ elements }: THREE.Matrix4, into: Float32Array | number[], at: number): void => {
  for (let row = 0; row < 3; row += 1) for (let column = 0; column < 4; column += 1) into[at + row * 4 + column] = elements[column * 4 + row];
};

export class ModelFabric {
  private hung: Hung | null = null;
  private hangs = false;
  /** How long it takes for a picture, in milliseconds. */
  private takes = TAKES;
  /** It carries nothing that can be read, or not the bones that names. */
  private hasNone = false;
  private readonly into: number[] = new Array(12).fill(0);

  private constructor(private readonly root: THREE.Object3D, private readonly worn: readonly { mesh: THREE.SkinnedMesh; geometry: THREE.BufferGeometry }[]) {}

  /** What hangs the clothes of a model by what it carries, or null if it carries nothing. */
  static of(root: THREE.Object3D): ModelFabric | null {
    if (!root.userData?.[FABRIC_KEY]) return null;
    const worn: { mesh: THREE.SkinnedMesh; geometry: THREE.BufferGeometry }[] = [];
    root.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const geometry = geometryAsMade(mesh);
      const { position, normal, skinIndex, skinWeight } = geometry.attributes;
      if (geometry.attributes[CLOTH] && geometry.index && [position, normal, skinIndex, skinWeight].every(isWhole)) worn.push({ mesh, geometry });
    });
    return worn.length ? new ModelFabric(root, worn) : null;
  }

  /** Goes on by some seconds with the model posed as it is to be seen from so far off, in metres, if that is near enough. */
  seen(distance: number, seconds: number, wind: SwingWind | null): void {
    const far = this.hangs ? distance / LET_GO : distance;
    if (this.hasNone || !(far <= SEEN_FROM)) {
      near.delete(this);
      this.rest();
      return;
    }
    near.set(this, far);
    let before = 0;
    for (const [other, its] of near) if (its < far) before += other.takes;
    if (before && before + this.takes > MOST_TIME * (this.hangs ? LET_GO : 1)) {
      this.rest();
      return;
    }
    const isNew = !this.hung;
    const from = performance.now();
    this.update(seconds, wind);
    if (!isNew) this.takes += (Math.min(MOST_TIME, performance.now() - from) - this.takes) * LEARNS;
  }

  /** Goes on by some seconds, the model being posed as it is to be seen. */
  update(seconds: number, wind: SwingWind | null): void {
    if (this.hasNone) return;
    // Weights painted since are not in the copies.
    if (this.hung?.held.some((was, index) => {
      const { skinIndex, skinWeight, version } = holdingOf(this.worn[index].geometry);
      return was.skinIndex !== skinIndex || was.skinWeight !== skinWeight || was.version !== version;
    })) this.takeDown();
    this.hung ??= this.hangUp();
    const { hung } = this;
    if (!hung) {
      this.hasNone = true;
      return;
    }
    const { simulation, bones, inverses, moves, hanging, own } = hung;
    bones.forEach((bone, index) => {
      bone.updateWorldMatrix(true, false);
      rowsOf(_move.multiplyMatrices(bone.matrixWorld, inverses[index]), moves, index * 12);
    });
    if (!this.hangs) {
      this.hangs = true;
      simulation.put(moves);
      this.worn.forEach(({ mesh }, index) => { mesh.geometry = own[index]; });
    }
    // Someone had it wear what it came with.
    this.worn.forEach(({ mesh, geometry }, index) => { if (mesh.geometry === geometry) mesh.geometry = own[index]; });
    const { elements } = bones[0].matrixWorld;
    if (wind) wind(elements[12], elements[13], elements[14], _wind);
    else _wind.x = _wind.y = _wind.z = 0;
    simulation.go(seconds, moves, [_wind.x, _wind.y, _wind.z], this.root.matrixWorld.elements[13]);
    // All of it goes with the first bone, and is written by that one's.
    rowsOf(_into.multiplyMatrices(bones[0].matrixWorld, inverses[0]).multiply(this.worn[0].mesh.bindMatrix).invert(), this.into, 0);
    for (const { surfaces, position, normal, first, count } of hanging) {
      for (const surface of surfaces) surface.write(position.array as Float32Array, normal.array as Float32Array, moves, this.into);
      for (const attribute of [position, normal]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(first * 3, count * 3);
        attribute.needsUpdate = true;
      }
    }
  }

  /** Lets its clothes go with its bones again, until it is next seen from near. */
  rest(): void {
    if (!this.hangs) return;
    this.hangs = false;
    for (const { mesh, geometry } of this.worn) mesh.geometry = geometry;
  }

  /** Leaves the model as it was. */
  restore(): void {
    near.delete(this);
    this.takeDown();
  }

  private takeDown(): void {
    this.rest();
    this.hung?.own.forEach((geometry) => geometry.dispose());
    this.hung = null;
  }

  private hangUp(): Hung | null {
    const { worn, root } = this;
    const [{ mesh: { skeleton }, geometry: first }] = worn;
    let fabrics = known.get(first);
    if (fabrics === undefined) {
      fabrics = readFabrics(root.userData[FABRIC_KEY]);
      known.set(first, fabrics);
    }
    if (!fabrics) return null;
    const { bones: names, sheets } = fabrics;
    const joints = names.map((name) => skeleton.bones.findIndex((bone) => bone.name === name));
    if (joints.some((joint) => joint < 0)) return null;
    const simulation = new FabricSimulation(fabrics);
    const hanging: Hanging[] = [];
    // Versions of a mesh for seeing it from farther off have the same vertices.
    const made = new Map<object, Record<string, Attribute>>();
    const own = worn.map(({ geometry }) => {
      const { [CLOTH]: cloth, ...rest } = geometry.attributes as Record<string, Attribute>;
      let attributes = made.get(rest.position);
      if (!attributes) {
        attributes = Object.fromEntries(Object.entries(rest).map(([name, attribute]) => [name, alike(attribute)]));
        const laid = lain.get(rest.position) ?? laidOn(cloth, sheets.length);
        lain.set(rest.position, laid);
        const [position, normal, skinIndex, skinWeight] = ['position', 'normal', 'skinIndex', 'skinWeight'].map((name) => (rest[name] as THREE.BufferAttribute).clone());
        const surfaces: FabricSurface[] = [];
        let [from, to] = [Infinity, -1];
        for (const one of laid) {
          const { on } = one;
          if (!on.vertices.length) continue;
          const surface = new FabricSurface(simulation, on, position.array, normal.array, one.like);
          one.like ??= surface;
          surfaces.push(surface);
          from = Math.min(from, on.vertices[0]);
          to = Math.max(to, on.vertices[on.vertices.length - 1]);
          for (const vertex of on.vertices) {
            skinIndex.setXYZW(vertex, joints[0], 0, 0, 0);
            skinWeight.setXYZW(vertex, 1, 0, 0, 0);
          }
        }
        position.setUsage(THREE.DynamicDrawUsage);
        normal.setUsage(THREE.DynamicDrawUsage);
        Object.assign(attributes, { position, normal, skinIndex, skinWeight });
        made.set(rest.position, attributes);
        if (surfaces.length) hanging.push({ surfaces, position, normal, first: from, count: to - from + 1 });
      }
      const copy = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(attributes)) copy.setAttribute(name, attribute);
      hangsInPlaceOf(copy, geometry);
      copy.setIndex(alike(geometry.index!) as THREE.BufferAttribute);
      copy.morphAttributes = Object.fromEntries(Object.entries(geometry.morphAttributes).map(([name, targets]) => [name, targets!.map((target) => alike(target))])) as typeof geometry.morphAttributes;
      copy.morphTargetsRelative = geometry.morphTargetsRelative;
      for (const { start, count, materialIndex } of geometry.groups) copy.addGroup(start, count, materialIndex);
      copy.name = geometry.name;
      // Where it hangs is hardly out of what it is made in.
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      copy.boundingSphere = geometry.boundingSphere!.clone();
      copy.boundingBox = geometry.boundingBox!.clone();
      shareMeshLodChain(copy, geometry);
      return copy;
    });
    return { simulation, bones: joints.map((joint) => skeleton.bones[joint]), inverses: joints.map((joint) => skeleton.boneInverses[joint]), moves: new Float32Array(joints.length * 12), hanging, own, held: worn.map(({ geometry }) => holdingOf(geometry)) };
  }
}

import * as THREE from 'three';
import { FACE_SHAPES, SPEECH_SHAPES, faceShapeNamed, type FaceMix } from './faceNames';

/** One morph target of one mesh, moved by a shape of the face. */
interface Moved {
  influences: number[];
  index: number;
  /** What it is at but for this rig, and what this rig set it to last. */
  own: number;
  set: number;
}

/**
 * The shapes a model's face can be moved by, found by their names on its meshes. What a rig sets comes on top of what
 * clips and other things do to the same shapes, and goes again when it lets go of them.
 */
export class FaceRig {
  /** The shapes the model has. */
  readonly names: ReadonlySet<string>;
  private readonly moved = new Map<string, Moved[]>();
  /** A speech shape the model has none of is made of these. */
  private static readonly mixes: ReadonlyMap<string, FaceMix> = new Map(SPEECH_SHAPES.map(({ name, moves }) => [name, moves]));
  private readonly amounts = new Map<string, number>();

  constructor(model: THREE.Object3D) {
    // Hair is drawn by two meshes that share their amounts: those are moved once.
    const known = new Set<number[]>();
    model.traverse((node) => {
      const { morphTargetDictionary: dictionary, morphTargetInfluences: influences } = node as THREE.Mesh;
      if (!dictionary || !influences || known.has(influences)) return;
      known.add(influences);
      for (const [name, index] of Object.entries(dictionary)) {
        const shape = faceShapeNamed(name);
        if (!shape) continue;
        const all = this.moved.get(shape) ?? [];
        all.push({ influences, index, own: influences[index] ?? 0, set: Number.NaN });
        this.moved.set(shape, all);
      }
    });
    this.names = new Set(this.moved.keys());
  }

  /** Whether the model has a face these can move: a jaw or eyelids at the least. */
  get found(): boolean {
    return this.names.has('jawOpen') || this.names.has('eyeBlinkLeft') || this.names.has('viseme_aa');
  }

  /** Whether the model's own shapes are speech's, or can make them. */
  get speaks(): boolean {
    return this.names.has('viseme_aa') || this.names.has('jawOpen');
  }

  /** Moves the face by the mixes, each added to the others and to what else moves it. Whatever was moved before and is not now goes back. */
  move(...mixes: readonly FaceMix[]): void {
    this.amounts.clear();
    for (const mix of mixes) for (const [name, amount] of Object.entries(mix)) if (amount) this.add(name, amount);
    for (const [name, all] of this.moved) {
      const amount = this.amounts.get(name) ?? 0;
      for (const one of all) {
        const now = one.influences[one.index];
        // Something else has set it since: that is its own.
        if (now !== one.set) one.own = now;
        else if (!amount && one.own === now) continue;
        one.set = THREE.MathUtils.clamp(one.own + amount, 0, 1);
        one.influences[one.index] = one.set;
      }
    }
  }

  /** Lets go of the face. */
  release(): void {
    for (const all of this.moved.values()) for (const one of all) {
      if (one.influences[one.index] === one.set) one.influences[one.index] = one.own;
      one.set = Number.NaN;
    }
  }

  private add(name: string, amount: number): void {
    if (this.moved.has(name)) this.amounts.set(name, (this.amounts.get(name) ?? 0) + amount);
    else for (const [part, share] of Object.entries(FaceRig.mixes.get(name) ?? {})) if (this.moved.has(part)) this.amounts.set(part, (this.amounts.get(part) ?? 0) + share * amount);
  }
}

/** How many of the 52 a model has, for telling a person what it can do. */
export const faceShapeCount = (rig: FaceRig): number => FACE_SHAPES.filter(({ name }) => rig.names.has(name)).length;

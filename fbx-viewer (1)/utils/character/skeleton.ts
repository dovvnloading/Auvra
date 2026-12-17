import type { Point } from '../autoRig/bodyMarkers';
import { turnBones, type RigJoint } from '../autoRig/bodySkeleton';
import type { CharacterKit } from './kit';

/** Kit lengths are decimetres; a character's are metres. */
export const KIT_METRES = 0.1;

const FINGERS = ['Middle', 'Thumb', 'Index', 'Ring', 'Pinky'] as const;

/** A joint of the character's skeleton: the start of a kit bone, or the end of one where a chain stops. */
interface JointPlan {
  name: string;
  parent: string | null;
  bone: string;
  end: 'head' | 'tail';
}

/**
 * The joints in the order the auto-rig gives them, so a character skeleton reads as one of its: the
 * back and head, the arms, then the legs. A chain ends in a joint that only marks where it stops, and
 * a hand's first child is its middle finger, which its turn points along.
 */
const PLAN: readonly JointPlan[] = (() => {
  const plan: JointPlan[] = [];
  const add = (name: string, parent: string | null, bone = name, end: 'head' | 'tail' = 'head') => plan.push({ name, parent, bone, end });
  add('Hips', null);
  add('Spine', 'Hips');
  add('Spine1', 'Spine');
  add('Spine2', 'Spine1');
  add('Neck', 'Spine2');
  add('Head', 'Neck');
  add('HeadTop_End', 'Head', 'Head', 'tail');
  for (const side of ['Left', 'Right']) {
    add(`${side}Shoulder`, 'Spine2');
    add(`${side}Arm`, `${side}Shoulder`);
    add(`${side}ForeArm`, `${side}Arm`);
    add(`${side}Hand`, `${side}ForeArm`);
    for (const finger of FINGERS) {
      const name = `${side}Hand${finger}`;
      add(`${name}1`, `${side}Hand`);
      add(`${name}2`, `${name}1`);
      add(`${name}3`, `${name}2`);
      add(`${name}4`, `${name}3`, `${name}3`, 'tail');
    }
  }
  for (const side of ['Left', 'Right']) {
    add(`${side}UpLeg`, 'Hips');
    add(`${side}Leg`, `${side}UpLeg`);
    add(`${side}Foot`, `${side}Leg`);
    add(`${side}ToeBase`, `${side}Foot`);
    add(`${side}Toe_End`, `${side}ToeBase`, `${side}ToeBase`, 'tail');
  }
  return plan;
})();

/** The middle of some kit vertices, in metres. */
const middleOf = (vertices: Uint16Array, positions: Float32Array): Point => {
  const point: Point = [0, 0, 0];
  for (const vertex of vertices) {
    point[0] += positions[vertex * 3];
    point[1] += positions[vertex * 3 + 1];
    point[2] += positions[vertex * 3 + 2];
  }
  const scale = KIT_METRES / Math.max(1, vertices.length);
  return [point[0] * scale, point[1] * scale, point[2] * scale];
};

export interface CharacterSkeleton {
  joints: RigJoint[];
  /** For each kit bone, the joint it is. */
  jointOfBone: Int32Array;
}

/** The skeleton of a body shaped to `positions` (kit vertex places), in metres, standing where the kit stands. */
export const characterSkeleton = (kit: CharacterKit, positions: Float32Array): CharacterSkeleton => {
  const boneIndex = new Map(kit.bones.map((bone, index) => [bone.name, index]));
  const jointIndex = new Map(PLAN.map((joint, index) => [joint.name, index]));
  const joints: RigJoint[] = PLAN.map((plan) => {
    const bone = boneIndex.get(plan.bone);
    if (bone === undefined) throw new Error(`The character kit has no ${plan.bone} bone.`);
    const end = plan.end === 'head' ? kit.bones[bone].head : kit.bones[bone].tail;
    return {
      name: plan.name,
      parent: plan.parent === null ? -1 : jointIndex.get(plan.parent)!,
      position: middleOf(end, positions),
      rotation: [0, 0, 0, 1],
      skins: plan.end === 'head',
    };
  });
  turnBones(joints);
  const jointOfBone = new Int32Array(kit.bones.length).fill(-1);
  kit.bones.forEach((bone, index) => {
    const joint = jointIndex.get(bone.name);
    if (joint === undefined) throw new Error(`The character skeleton has no joint for the kit's ${bone.name} bone.`);
    jointOfBone[index] = joint;
  });
  return { joints, jointOfBone };
};

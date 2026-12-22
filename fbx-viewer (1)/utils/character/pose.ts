import { Matrix4, Quaternion, Vector3 } from 'three';
import type { RigJoint } from '../autoRig/bodySkeleton';
import type { CharacterKit } from './kit';
import { KIT_METRES, characterSkeleton, type CharacterSkeleton } from './skeleton';
import type { Vector } from './vectors';

/**
 * Poses the creator shows a character in. A pose says which way limbs point, in the character's own
 * directions (x its left, y up, z the way it faces), so one pose fits every body. Its skin and what it
 * wears bend by the bones and weights its saved model has, so a pose shows how the model will bend. The
 * model itself is always saved standing as it was made, which is what animations need.
 */

type Direction = readonly [number, number, number];

/** Degrees: nodding forward (x), turning to its left (y) and leaning to its right (z), in that order. */
type Turn = readonly [number, number, number];

/** How a limb is held: which way each of its bones points. Written for the left side; the right is its mirror. */
interface ArmPose { upper: Direction; fore: Direction; hand?: Direction; /** The forearm and hand turned about their length, thumb towards the front. */ twist?: number; /** How far the fingers are closed, 0 to 1. */ curl?: number; /** The shoulder raised, in degrees. */ lift?: number }
interface LegPose {
  thigh: Direction;
  shin: Direction;
  foot?: Direction;
  /** The foot turned from how it stands, in place of a way to point it: outward, its front lifted, and the toes lifted, in degrees. */
  step?: { out: number; lift: number; toes: number };
}

export interface Pose {
  id: string;
  label: string;
  hips?: Turn;
  /** Shared out over the back's three joints. */
  back?: Turn;
  /** Shared out over the neck and the head. */
  head?: Turn;
  arms?: ArmPose | { left: ArmPose; right: ArmPose };
  legs?: LegPose | { left: LegPose; right: LegPose };
  /** How far the hips are moved to its left, up and forward, in decimetres. */
  shift?: Direction;
  /** How high the floor is, against the body standing as made, in decimetres; for a pose without one the floor is under its lowest point. */
  floor?: number;
}

export const POSES: readonly Pose[] = [
  {
    id: 'relaxed', label: 'Relaxed',
    arms: { upper: [0.24, -1, -0.06], fore: [0.12, -1, 0.2], hand: [0.03, -1, 0.16], curl: 0.3 },
  },
  { id: 'made', label: 'Arms out' },
  {
    id: 'hips', label: 'Hands on hips',
    arms: { upper: [0.8, -1, -0.32], fore: [-0.75, -0.62, 0.5], hand: [-0.5, -0.8, 0.5], curl: 0.35 },
  },
  {
    id: 'easy', label: 'At ease', hips: [0, -8, 3], back: [2, 4, -6], head: [3, 10, 3],
    arms: {
      left: { upper: [0.3, -1, -0.1], fore: [0.1, -1, 0.3], hand: [0.02, -1, 0.2], curl: 0.35 },
      right: { upper: [0.85, -1, -0.35], fore: [-0.75, -0.55, 0.5], hand: [-0.45, -0.8, 0.5], curl: 0.35 },
    },
    legs: { left: { thigh: [0.2, -1, 0.16], shin: [0.1, -1, -0.1], foot: [0.35, -0.45, 1] }, right: { thigh: [0.06, -1, 0], shin: [0.04, -1, -0.04] } },
  },
  {
    id: 'wave', label: 'Waving', back: [0, 0, 3], head: [0, 0, 4],
    arms: {
      left: { upper: [0.24, -1, -0.06], fore: [0.12, -1, 0.2], hand: [0.03, -1, 0.16], curl: 0.3 },
      right: { upper: [1, -0.1, 0.25], fore: [0.35, 1, 0.3], hand: [0.15, 1, 0.12], twist: 60, curl: 0.05, lift: 6 },
    },
  },
  {
    id: 'walk', label: 'Mid-step', hips: [2, -6, 0], back: [3, 12, 0], head: [-3, -5, 0],
    arms: {
      left: { upper: [0.2, -1, -0.42], fore: [0.1, -1, -0.05], curl: 0.35 },
      right: { upper: [0.2, -1, 0.36], fore: [0.02, -0.8, 0.62], curl: 0.35 },
    },
    legs: { left: { thigh: [0.04, -1, 0.42], shin: [0.02, -1, 0.2], foot: [0.12, 0.12, 1] }, right: { thigh: [0.04, -1, -0.24], shin: [0.02, -1, -0.62], foot: [0.12, -0.72, 0.8] } },
  },
  {
    id: 'run', label: 'Mid-run', hips: [8, -10, 0], back: [10, 18, 0], head: [-14, -8, 0],
    arms: {
      left: { upper: [0.3, -0.72, -0.9], fore: [0.05, -0.75, 0.7], curl: 0.75 },
      right: { upper: [0.22, -1, 0.42], fore: [-0.2, 0.5, 0.95], curl: 0.75 },
    },
    legs: { left: { thigh: [0.03, -0.62, 0.85], shin: [0.02, -1, -0.45], foot: [0.1, -0.1, 1] }, right: { thigh: [0.04, -1, -0.5], shin: [0.02, -0.42, -1], foot: [0.1, -1, 0.05] } },
  },
  {
    id: 'guard', label: 'On guard', hips: [4, -22, 0], back: [10, -8, 0], head: [2, 26, 0],
    arms: {
      left: { upper: [0.25, -0.8, 0.62], fore: [-0.12, 0.85, 0.62], twist: -60, curl: 1 },
      right: { upper: [0.45, -1, 0.1], fore: [-0.3, 0.9, 0.55], twist: -60, curl: 1 },
    },
    legs: { left: { thigh: [0.18, -1, 0.42], shin: [0.08, -1, -0.12], foot: [0.1, -0.35, 1] }, right: { thigh: [0.26, -1, -0.12], shin: [0.14, -1, -0.42], foot: [0.5, -0.5, 0.8] } },
  },
  {
    id: 'cheer', label: 'Cheering', back: [-6, 0, 0], head: [-10, 0, 0],
    arms: { upper: [1, 0.55, 0.2], fore: [0.12, 1, 0.15], twist: 40, curl: 1, lift: 16 },
  },
  {
    id: 'crouch', label: 'Crouching', hips: [22, 0, 0], back: [24, 0, 0], head: [-34, 0, 0],
    arms: { upper: [0.42, -0.72, 0.62], fore: [-0.3, -0.25, 0.9], curl: 0.4 },
    legs: { left: { thigh: [0.42, -0.34, 1], shin: [0, -1, -0.42], foot: [0.25, -0.35, 1] }, right: { thigh: [0.5, -0.62, 0.8], shin: [0, -0.75, -0.8], foot: [0.25, -0.9, 0.7] } },
  },
];

export const poseNamed = (id: string): Pose => POSES.find((pose) => pose.id === id) ?? POSES[0];

const RADIANS = Math.PI / 180;
const turned = ([nod, turn, lean]: Turn, share = 1): Quaternion => {
  const about = (axis: Direction, degrees: number) => new Quaternion().setFromAxisAngle(new Vector3(...axis), degrees * share * RADIANS);
  return about([0, 1, 0], turn).multiply(about([1, 0, 0], nod)).multiply(about([0, 0, 1], -lean));
};

/** How far each joint of a closed finger bends, from the hand out, in degrees. */
const FINGER_BENDS = [76, 92, 44] as const;
/** Which way a thumb's bones point in a fist, over the closed fingers: along the hand, towards the first finger's side, out of the palm. */
const THUMB_FOLDED: readonly Direction[] = [[1.7, 0.8, 1.9], [2.4, -2.2, 1.3], [0.2, -2.2, -0.3]];
/** How much of their spread fingers lose as soon as they close at all; the rest goes as they close further. */
const FINGERS_GATHER = 0.45;

/** Each joint's turn from how the body stands to how the pose has it, against its parent's, for joints standing as `joints`. */
const poseTurns = (joints: readonly RigJoint[], pose: Pose): Quaternion[] => {
  const at = new Map(joints.map((joint, index) => [joint.name, index]));
  const local = joints.map(() => new Quaternion());
  const place = (name: string) => new Vector3(...joints[at.get(name)!].position);
  const share = (names: readonly string[], turn: Turn | undefined) => {
    if (turn) for (const name of names) local[at.get(name)!].copy(turned(turn, 1 / names.length));
  };
  share(['Hips'], pose.hips);
  share(['Spine', 'Spine1', 'Spine2'], pose.back);
  share(['Neck', 'Head'], pose.head);

  /** The turn a joint's parent has in the whole pose, once those above it are set. */
  const above = (name: string): Quaternion => {
    const turn = new Quaternion();
    for (let joint = joints[at.get(name)!].parent; joint >= 0; joint = joints[joint].parent) turn.premultiply(local[joint]);
    return turn;
  };
  /** Points a bone, which runs from its joint to `end`, the way asked, after turning it about its own length. */
  const point = (name: string, end: string, way: Vector3, twist = 0) => {
    const rest = place(end).sub(place(name)).normalize();
    const wanted = way.clone().normalize().applyQuaternion(above(name).invert());
    local[at.get(name)!].setFromUnitVectors(rest, wanted).multiply(new Quaternion().setFromAxisAngle(rest, twist));
  };

  for (const side of ['Left', 'Right'] as const) {
    const out = side === 'Left' ? 1 : -1;
    const way = ([x, y, z]: Direction) => new Vector3(x * out, y, z);
    const sided = <T extends object>(limb: T | { left: T; right: T }): T => ('left' in limb ? limb[side === 'Left' ? 'left' : 'right'] : limb);
    const arm = pose.arms && sided<ArmPose>(pose.arms);
    if (arm) {
      if (arm.lift) local[at.get(`${side}Shoulder`)!].setFromAxisAngle(new Vector3(0, 0, 1), arm.lift * out * RADIANS);
      const twist = (arm.twist ?? 0) * out * RADIANS;
      point(`${side}Arm`, `${side}ForeArm`, way(arm.upper));
      // A turned hand is turned by the whole forearm, not at the wrist alone.
      point(`${side}ForeArm`, `${side}Hand`, way(arm.fore), twist / 2);
      point(`${side}Hand`, `${side}HandMiddle1`, way(arm.hand ?? arm.fore), twist / 2);
      if (arm.curl) {
        const hand = place(`${side}Hand`);
        const index = place(`${side}HandIndex1`).sub(hand);
        const little = place(`${side}HandPinky1`).sub(hand);
        const palm = little.clone().cross(index).multiplyScalar(out).normalize();
        const straight = place(`${side}HandMiddle2`).sub(place(`${side}HandMiddle1`)).normalize();
        const gather = Math.min(1, FINGERS_GATHER + arm.curl);
        for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
          FINGER_BENDS.forEach((bend, joint) => {
            const name = `${side}Hand${finger}${joint + 1}`;
            const along = place(`${side}Hand${finger}${joint + 2}`).sub(place(name)).normalize();
            const turn = local[at.get(name)!];
            turn.identity();
            if (joint === 0) {
              const gathered = along.clone().lerp(straight, gather).normalize();
              turn.setFromUnitVectors(along, gathered);
              along.copy(gathered);
            }
            turn.premultiply(new Quaternion().setFromAxisAngle(along.cross(palm).normalize(), bend * arm.curl! * RADIANS));
          });
        }
        const length = place(`${side}HandMiddle1`).sub(hand).normalize();
        const across = index.clone().sub(little).projectOnPlane(length).normalize();
        const outward = palm.projectOnPlane(length).projectOnPlane(across).normalize();
        const held = above(`${side}HandThumb1`);
        THUMB_FOLDED.forEach(([along, over, out], joint) => {
          const name = `${side}HandThumb${joint + 1}`;
          const end = `${side}HandThumb${joint + 2}`;
          const folded = length.clone().multiplyScalar(along).addScaledVector(across, over).addScaledVector(outward, out).normalize();
          point(name, end, place(end).sub(place(name)).normalize().lerp(folded, arm.curl!).applyQuaternion(held));
        });
      }
    }
    const leg = pose.legs && sided<LegPose>(pose.legs);
    if (leg) {
      point(`${side}UpLeg`, `${side}Leg`, way(leg.thigh));
      point(`${side}Leg`, `${side}Foot`, way(leg.shin));
      if (leg.step) {
        const { out: outward, lift, toes } = leg.step;
        local[at.get(`${side}Foot`)!].copy(turned([-lift, outward * out, 0])).premultiply(above(`${side}Foot`).invert());
        local[at.get(`${side}ToeBase`)!].copy(turned([lift - toes, 0, 0]));
      } else if (leg.foot) point(`${side}Foot`, `${side}ToeBase`, way(leg.foot));
      else local[at.get(`${side}Foot`)!].copy(above(`${side}Foot`).invert());
    }
  }
  return local;
};

/** Poses and how much of each: the shares need not sum to one. */
export type PoseMix = readonly (readonly [Pose, number])[];

/** How each kit bone has moved from how the body stands, for bending what hangs on it. Lengths are the kit's. */
export interface BentBones {
  /** Twelve numbers a bone: the top three rows of its matrix, row by row. */
  moves: Float32Array;
  /** How each kit bone is turned from how it stands, and each joint of the skeleton. */
  turns: readonly Quaternion[];
  jointTurns: readonly Quaternion[];
  /** The number of the kit bone with a name. */
  boneNamed: (name: string) => number;
  /**
   * How far a change to the body's shape moves a point of it as posed. The change moves the point by `own` on the body as
   * it stands, and `moved` says how far it moves the middle of some of that body's vertices: a longer upper arm takes a
   * raised hand up, not down. `held` are the bones that hold the point, and by how much.
   */
  carry: (held: readonly (readonly [bone: number, weight: number])[], own: Readonly<Vector>, moved: (vertices: ArrayLike<number>) => Readonly<Vector>) => Vector;
}

/** How high the floor is under a mix of poses whose lowest point is at `lowest`. */
export const floorUnder = (mix: PoseMix, lowest: number): number => {
  const total = mix.reduce((sum, [, share]) => sum + Math.max(0, share), 0);
  return total ? mix.reduce((sum, [pose, share]) => sum + (pose.floor ?? lowest) * Math.max(0, share), 0) / total : lowest;
};

/** The bones of a body shaped to `positions` (kit vertex places, standing) held in a mix of poses; null for standing as made. */
export const bendBones = (kit: CharacterKit, positions: Float32Array, mix: PoseMix, skeleton: CharacterSkeleton = characterSkeleton(kit, positions)): BentBones | null => {
  const poses = mix.filter(([pose, share]) => share > 0 && (pose.arms || pose.legs || pose.back || pose.head || pose.hips || pose.shift));
  const total = mix.reduce((sum, [, share]) => sum + Math.max(0, share), 0);
  if (!poses.length || !total) return null;
  const { joints, jointOfBone } = skeleton;
  const sums = joints.map(() => ({ x: 0, y: 0, z: 0, w: total - poses.reduce((sum, [, share]) => sum + share, 0) }));
  for (const [pose, share] of poses) {
    poseTurns(joints, pose).forEach((turn, joint) => {
      const weight = turn.w < 0 ? -share : share;
      const sum = sums[joint];
      sum.x += turn.x * weight;
      sum.y += turn.y * weight;
      sum.z += turn.z * weight;
      sum.w += turn.w * weight;
    });
  }
  const shifted = new Vector3();
  for (const [{ shift }, share] of poses) if (shift) shifted.addScaledVector(new Vector3(...shift), share / total);
  const turns: Quaternion[] = [];
  const places: Vector3[] = [];
  const boneNamed = (name: string) => kit.bones.findIndex((bone) => bone.name === name);
  const matrices = joints.map((joint, index) => {
    const { x, y, z, w } = sums[index];
    const rest = new Vector3(...joint.position).divideScalar(KIT_METRES);
    const turn = new Quaternion(x, y, z, w).normalize();
    const place = rest.clone();
    if (joint.parent >= 0) {
      turn.premultiply(turns[joint.parent]);
      const parentRest = new Vector3(...joints[joint.parent].position).divideScalar(KIT_METRES);
      place.sub(parentRest).applyQuaternion(turns[joint.parent]).add(places[joint.parent]);
    } else place.add(shifted);
    turns.push(turn);
    places.push(place);
    return new Matrix4().makeRotationFromQuaternion(turn).setPosition(place.clone().sub(rest.applyQuaternion(turn)));
  });
  const moves = new Float32Array(kit.bones.length * 12);
  jointOfBone.forEach((joint, bone) => {
    const { elements } = matrices[joint];
    for (let row = 0; row < 3; row += 1) for (let column = 0; column < 4; column += 1) moves[bone * 12 + row * 4 + column] = elements[column * 4 + row];
  });
  const carry: BentBones['carry'] = (held, own, moved) => {
    // How far each joint on the way to the point goes, standing and as posed: with its parent, and further from it or nearer.
    const known = new Map<number, { standing: Vector3; posed: Vector3 }>();
    const goes = (joint: number): { standing: Vector3; posed: Vector3 } => {
      const before = known.get(joint);
      if (before) return before;
      const { name, parent } = joints[joint];
      const standing = new Vector3(...moved(kit.bones[boneNamed(name)].head));
      const posed = standing.clone();
      if (parent < 0) posed.add(shifted);
      else {
        const from = goes(parent);
        posed.sub(from.standing).applyQuaternion(turns[parent]).add(from.posed);
      }
      const both = { standing, posed };
      known.set(joint, both);
      return both;
    };
    const sum = new Vector3();
    for (const [bone, weight] of held) {
      const joint = jointOfBone[bone];
      const { standing, posed } = goes(joint);
      sum.addScaledVector(new Vector3(...own).sub(standing).applyQuaternion(turns[joint]).add(posed), weight);
    }
    return sum.toArray();
  };
  return { moves, turns: [...jointOfBone].map((joint) => turns[joint]), jointTurns: turns, boneNamed, carry };
};

/** Moves points hung on bones, four bones and weights a point, to where the bones have taken them. `points` and `out` may be the same. */
export const bendPoints = (moves: Float32Array, points: Float32Array, bones: ArrayLike<number>, weights: Float32Array, out: Float32Array): void => {
  for (let point = 0; point * 3 < points.length; point += 1) {
    const x = points[point * 3];
    const y = points[point * 3 + 1];
    const z = points[point * 3 + 2];
    let outX = 0;
    let outY = 0;
    let outZ = 0;
    for (let slot = point * 4; slot < point * 4 + 4; slot += 1) {
      const weight = weights[slot];
      if (!weight) continue;
      const at = bones[slot] * 12;
      outX += weight * (moves[at] * x + moves[at + 1] * y + moves[at + 2] * z + moves[at + 3]);
      outY += weight * (moves[at + 4] * x + moves[at + 5] * y + moves[at + 6] * z + moves[at + 7]);
      outZ += weight * (moves[at + 8] * x + moves[at + 9] * y + moves[at + 10] * z + moves[at + 11]);
    }
    out[point * 3] = outX;
    out[point * 3 + 1] = outY;
    out[point * 3 + 2] = outZ;
  }
};

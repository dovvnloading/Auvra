import { Quaternion, Vector3 } from 'three';
import type { CharacterKit } from './kit';
import { MOVEMENTS, type Build } from './movements';
import { bendBones } from './pose';
import { KIT_METRES, type CharacterSkeleton } from './skeleton';

/** A character's movements as clips its saved model carries: its joints as they are at even moments of each, the last the same as the first. */
export interface MovementClip {
  name: string;
  /** When each key is, in seconds. */
  times: Float32Array;
  /** Each joint's turn against its parent's at each key, four numbers a key; one key for a joint that stays as it is. */
  turns: Float32Array[];
  /** The hips' place at each key, in metres, from where they are standing as made. */
  hips: Float32Array;
  /** The amount of each face movement at each key, by the kit's name for it; only those the clip uses. */
  face: Map<string, Float32Array>;
}

/** What a movement is called in a model, as other clips of its kind are, and how many keys it has a second. */
const CLIPS: Readonly<Record<string, { name: string; rate: number }>> = {
  waiting: { name: 'Idle', rate: 10 },
  looking: { name: 'Look Around', rate: 15 },
  talking: { name: 'Talk', rate: 24 },
  walking: { name: 'Walk', rate: 60 },
  running: { name: 'Run', rate: 60 },
};

/** Turns nearer each other than this, by their quaternions' numbers, are the same. */
const SAME = 1e-5;

/** The clips of a character shaped to `positions` (kit vertex places, standing), whose joints stand as `skeleton` has them. */
export const movementClips = (kit: CharacterKit, positions: Float32Array, skeleton: CharacterSkeleton, build: Build): MovementClip[] => MOVEMENTS.map((movement) => {
  const { name, rate } = CLIPS[movement.id];
  const seconds = movement.seconds(build);
  const count = Math.max(2, Math.round(seconds * rate));
  const { joints } = skeleton;
  const standing = joints.map(({ rotation }) => new Quaternion(...rotation));
  const times = Float32Array.from({ length: count + 1 }, (_, key) => (key / count) * seconds);
  const turns = joints.map(() => new Float32Array((count + 1) * 4));
  const hips = new Float32Array((count + 1) * 3);
  const face = new Map<string, Float32Array>();
  for (let key = 0; key <= count; key += 1) {
    const moment = movement.at(build, (key % count) / count);
    const bent = bendBones(kit, positions, [[moment.pose, 1]], skeleton)!;
    const held = bent.jointTurns.map((turn, joint) => turn.clone().multiply(standing[joint]));
    joints.forEach(({ parent }, joint) => {
      const local = parent < 0 ? held[joint] : held[parent].clone().invert().multiply(held[joint]);
      const into = turns[joint];
      // The same turn can be written two ways; next to each other they are to be written alike.
      const before = key && into.subarray(key * 4 - 4, key * 4);
      const sign = before && before[0] * local.x + before[1] * local.y + before[2] * local.z + before[3] * local.w < 0 ? -1 : 1;
      into.set([local.x * sign, local.y * sign, local.z * sign, local.w * sign], key * 4);
    });
    new Vector3(...moment.pose.shift ?? [0, 0, 0]).multiplyScalar(KIT_METRES).toArray(hips, key * 3);
    for (const [id, amount] of Object.entries(moment.face ?? {})) {
      let amounts = face.get(id);
      if (!amounts) {
        amounts = new Float32Array(count + 1);
        face.set(id, amounts);
      }
      amounts[key] = amount;
    }
  }
  return { name, times, hips, face, turns: turns.map((keys) => (keys.every((value, at) => Math.abs(value - keys[at % 4]) < SAME) ? keys.slice(0, 4) : keys)) };
});

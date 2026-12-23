import { Quaternion, Vector3 } from 'three';
import type { CharacterKit } from './kit';
import { MOVEMENTS, type Build, type Movement } from './movements';
import { bendBones } from './pose';
import { KIT_METRES, type CharacterSkeleton } from './skeleton';
import { MOST_SOFT_BONES, SoftSwing, type SoftParts } from './softParts';
import { TAKE_RATE, movementOfTake, type Take } from './takes';

/** A character's movements as clips its saved model carries: its joints as they are at even moments of each, the last the same as the first. */
export interface MovementClip {
  name: string;
  /** When each key is, in seconds. */
  times: Float32Array;
  /**
   * Each joint's turn against its parent's at each key, four numbers a key; one key for a joint that stays as it is.
   * After the joints, the bones of what is loose in the order of its chains: how it swings, for programs that do not have
   * it swing by itself.
   */
  turns: Float32Array[];
  /** The hips' place at each key, in metres, from where they are standing as made. */
  hips: Float32Array;
  /** The amount of each shape of the face at each key, by its name in the model; only those the clip uses. */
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

/** How long what is loose has swung before a clip begins, in seconds, and in how long a stretch at its end it comes round to how it began. */
const SWUNG = 4;
const COMES_ROUND = 0.35;

/** Turns nearer each other than this, by their quaternions' numbers, are the same. */
const SAME = 1e-5;

/** Every movement a character has, by what its clip is called, how many keys that has a second, and whether it goes round or is done once; no two are called the same. */
const clipsWith = (takes: readonly Take[]): { movement: Movement; name: string; rate: number; once: boolean }[] => {
  const clips = MOVEMENTS.map((movement) => ({ movement, ...CLIPS[movement.id], once: false }));
  for (const take of takes) {
    let name = take.name;
    for (let count = 2; clips.some((clip) => clip.name === name); count += 1) name = `${take.name} ${count}`;
    clips.push({ movement: movementOfTake(take), name, rate: TAKE_RATE, once: true });
  }
  return clips;
};

/** The clips of a character shaped to `positions` (kit vertex places, standing), whose joints stand as `skeleton` has them, with what is loose on it, and what its face was recorded doing. */
export const movementClips = (kit: CharacterKit, positions: Float32Array, skeleton: CharacterSkeleton, build: Build, soft: SoftParts | null = null, takes: readonly Take[] = []): MovementClip[] => clipsWith(takes).map(({ movement, name, rate, once }) => {
  const seconds = movement.seconds(build);
  const count = Math.max(2, Math.round(seconds * rate));
  const { joints } = skeleton;
  const standing = joints.map(({ rotation }) => new Quaternion(...rotation));
  const times = Float32Array.from({ length: count + 1 }, (_, key) => (key / count) * seconds);
  const loose = soft?.loose.flatMap(({ bones }, chain) => bones.map((_, bone) => ({ chain, bone }))) ?? [];
  const turns = [...joints, ...loose].map(() => new Float32Array((count + 1) * 4));
  /** Sets a turn at a key. The same turn can be written two ways; next to each other they are to be written alike. */
  const setTurn = (into: Float32Array, key: number, { x, y, z, w }: Quaternion) => {
    const before = key && into.subarray(key * 4 - 4, key * 4);
    const sign = before && before[0] * x + before[1] * y + before[2] * z + before[3] * w < 0 ? -1 : 1;
    into.set([x * sign, y * sign, z * sign, w * sign], key * 4);
  };
  const hips = new Float32Array((count + 1) * 3);
  const face = new Map<string, Float32Array>();
  for (let key = 0; key <= count; key += 1) {
    const moment = movement.at(build, (once ? key : key % count) / count);
    const bent = bendBones(kit, positions, [[moment.pose, 1]], skeleton)!;
    const held = bent.jointTurns.map((turn, joint) => turn.clone().multiply(standing[joint]));
    joints.forEach(({ parent }, joint) => {
      setTurn(turns[joint], key, parent < 0 ? held[joint] : held[parent].clone().invert().multiply(held[joint]));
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
  if (soft) {
    const swinging = new SoftSwing(kit, skeleton, soft);
    const moves = new Float32Array((kit.bones.length + MOST_SOFT_BONES) * 12);
    const pace = movement.pace?.(build) ?? 0;
    const step = seconds / count;
    // Goes round until it swings as it does each time, and then once more to be written.
    const before = Math.ceil(SWUNG / seconds) * count;
    for (let at = before > count ? 0 : before - Math.min(count, Math.ceil(SWUNG / step)); at <= before + count; at += 1) {
      const bent = bendBones(kit, positions, [[movement.at(build, (at % count) / count).pose, 1]], skeleton)!;
      moves.set(bent.moves);
      swinging.go(moves, bent.jointTurns, 0, { seconds: step, pace });
      if (at >= before) loose.forEach(({ chain, bone }, index) => setTurn(turns[joints.length + index], at - before, swinging.swing.turnOf(chain, bone)));
    }
    // Waiting never swings quite the same twice: the end is led to where the beginning is.
    const last = Math.max(1, Math.round((COMES_ROUND / seconds) * count));
    const [now, first] = [new Quaternion(), new Quaternion()];
    for (const keys of turns.slice(joints.length)) {
      first.fromArray(keys, 0);
      for (let key = Math.max(1, count - last); key <= count; key += 1) setTurn(keys, key, now.fromArray(keys, key * 4).slerp(first, 1 - (count - key) / last));
    }
  }
  return { name, times, hips, face, turns: turns.map((keys) => (keys.every((value, at) => Math.abs(value - keys[at % 4]) < SAME) ? keys.slice(0, 4) : keys)) };
});

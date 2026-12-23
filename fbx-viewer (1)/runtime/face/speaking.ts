import type * as THREE from 'three';
import { mouthOfSound } from './mouthFromSound';
import { mouthOfLine, spokenLine } from './spokenText';

/**
 * Who is saying what in the running session. Whatever makes an object speak (a sound that is its voice, a line of a
 * conversation, a Say node) puts how its mouth moves here, by the object's id; the object's Face component asks for it.
 */

/** Adds how a mouth is held now, by speech shapes, to `out`. Returns how loud it is, 0 to 1, or null once all is said. */
export type Mouth = (out: Record<string, number>, delta: number) => number | null;

const speaking = new Map<string, Set<Mouth>>();

/** An object says something from now on; the function that comes back stops it. */
export const speak = (objectId: string, mouth: Mouth): (() => void) => {
  const mouths = speaking.get(objectId) ?? new Set<Mouth>();
  speaking.set(objectId, mouths.add(mouth));
  return () => {
    mouths.delete(mouth);
    if (!mouths.size && speaking.get(objectId) === mouths) speaking.delete(objectId);
  };
};

/** Adds how an object's mouth is held now to `out`, and returns how loud it speaks. */
export const mouthOf = (objectId: string, out: Record<string, number>, delta: number): number => {
  let loudest = 0;
  for (const mouth of [...speaking.get(objectId) ?? []]) {
    const loud = mouth(out, delta);
    if (loud === null) speaking.get(objectId)?.delete(mouth);
    else loudest = Math.max(loudest, loud);
  }
  return loudest;
};

/** The moment of its sound that is heard now, in seconds, or null while it is not playing. */
export const heardAt = (sound: THREE.Audio<AudioNode>): number | null => {
  if (!sound.buffer || !sound.isPlaying) return null;
  const { _startedAt: started = 0, _progress: progress = 0 } = sound as unknown as { _startedAt?: number; _progress?: number };
  const at = progress + sound.offset + Math.max(0, sound.context.currentTime - started) * sound.playbackRate;
  const end = sound.loopEnd > 0 ? sound.loopEnd : sound.buffer.duration;
  return sound.loop && at > end ? sound.loopStart + ((at - end) % Math.max(0.01, end - sound.loopStart)) : at;
};

/** Lips move a little before what they say is heard. */
const SOONER = 0.04;

/** The mouth of a sound, for as long as it plays and whenever it plays again. */
export const mouthOfPlaying = (sound: THREE.Audio<AudioNode>): Mouth => (out) => {
  const at = heardAt(sound);
  return at === null || !sound.buffer ? 0 : mouthOfSound(sound.buffer).at(at + SOONER, out);
};

/** The mouth of a written line that nobody recorded, once through. */
export const mouthOfText = (text: string): Mouth => {
  const line = spokenLine(text);
  let now = 0;
  return (out, delta) => {
    now += delta;
    return now > line.seconds + 0.2 ? null : mouthOfLine(line, now, out);
  };
};

/** Something an object says: a recorded voice (an audio asset's id or name), or a line nobody recorded, that only its lips say. */
export interface Said {
  objectId: string;
  voice?: string;
  text?: string;
  /** Whether the object's own mouth says it. */
  lips?: boolean;
}

type Sayer = (said: Said) => () => void;

const nothing = (): void => undefined;
let sayer: Sayer | null = null;

/** What plays voices in the running session (VoiceDriver.tsx); the function that comes back takes it away. */
export const setSayer = (next: Sayer): (() => void) => {
  sayer = next;
  return () => { if (sayer === next) sayer = null; };
};

/** Has an object of the running session say something, instead of what it was saying; the function that comes back stops it. */
export const say = (said: Said): (() => void) => sayer?.(said) ?? nothing;

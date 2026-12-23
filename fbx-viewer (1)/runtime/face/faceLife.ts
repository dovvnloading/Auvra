import type { FaceMix } from './faceNames';
import type { FaceRig } from './faceRig';

/** What makes a face look alive in play: it blinks, its eyes move, it feels something, and it says what is said. */

export type EyesOf = 'player' | 'about' | 'still';

export interface FaceSettings {
  blinks: boolean;
  /** Whether its eyes follow the player when near and in front, wander, or stay where a clip puts them. */
  eyes: EyesOf;
  /** How far the mouth moves for what it says, 1 as a person's does. */
  speech: number;
  mood: string;
  /** How strongly the mood shows, 0 to 1. */
  moodAmount: number;
}

const both = (name: string, amount: number): FaceMix => ({ [`${name}Left`]: amount, [`${name}Right`]: amount });

export const MOODS: Readonly<Record<string, { label: string; moves: FaceMix }>> = {
  none: { label: 'None', moves: {} },
  happy: { label: 'Happy', moves: { ...both('mouthSmile', 0.7), ...both('cheekSquint', 0.45), ...both('eyeSquint', 0.2), ...both('browOuterUp', 0.1) } },
  sad: { label: 'Sad', moves: { ...both('mouthFrown', 0.6), browInnerUp: 0.75, mouthShrugLower: 0.2, ...both('eyeBlink', 0.12) } },
  angry: { label: 'Angry', moves: { ...both('browDown', 0.85), ...both('eyeSquint', 0.35), ...both('noseSneer', 0.35), ...both('mouthPress', 0.4), ...both('mouthFrown', 0.25) } },
  afraid: { label: 'Afraid', moves: { browInnerUp: 0.8, ...both('browOuterUp', 0.35), ...both('eyeWide', 0.7), ...both('mouthStretch', 0.45), jawOpen: 0.07 } },
  surprised: { label: 'Surprised', moves: { browInnerUp: 0.7, ...both('browOuterUp', 0.8), ...both('eyeWide', 0.6), jawOpen: 0.2 } },
  disgusted: { label: 'Disgusted', moves: { ...both('noseSneer', 0.8), ...both('mouthUpperUp', 0.35), ...both('browDown', 0.4), ...both('mouthFrown', 0.3), ...both('eyeSquint', 0.3) } },
};

/** Where something is as the eyes see it, in degrees: to the character's left, and up. */
export interface Look { left: number; up: number }

/** How far the shapes turn the eyes, in degrees, and how far eyes go by themselves before the head has to. */
const WHOLE = { in: 32, out: 34, up: 25, down: 28 } as const;
const FARTHEST = { left: 45, up: 30 } as const;
/** Lids fall fast and rise slower, in seconds. */
const LIDS = { fall: 0.07, stay: 0.03, rise: 0.14 } as const;

const towards = (from: number, to: number, delta: number, seconds: number): number => to + (from - to) * Math.exp(-delta / seconds);
/** About as often one way as the other, and mostly little. */
const some = (random: () => number): number => (random() + random() + random()) / 1.5 - 1;

export class FaceLife {
  private toBlink: number;
  private blinking = Number.POSITIVE_INFINITY;
  private toLook = 0;
  private glance: Look = { left: 0, up: 0 };
  private readonly eyes = { left: 0, up: 0 };
  private readonly mouth: Record<string, number> = {};
  private readonly mixed: Record<string, number> = {};
  private brows = 0;
  private talking = 0;

  constructor(private readonly rig: FaceRig, private readonly random: () => number = Math.random) {
    this.toBlink = 0.5 + 3 * this.random();
  }

  /** Moves the face on by a frame. `said` is how the mouth is held for what is said, `loud` how loud; `player` where the player is seen, when that is known. */
  update(delta: number, settings: FaceSettings, said: Readonly<Record<string, number>>, loud: number, player: Look | null): void {
    const mix = this.mixed;
    for (const name of Object.keys(mix)) mix[name] = 0;
    const add = (name: string, amount: number) => { mix[name] = (mix[name] ?? 0) + amount; };

    this.talking = towards(this.talking, loud > 0.05 ? 1 : 0, delta, loud > 0.05 ? 0.08 : 0.25);
    const mood = MOODS[settings.mood]?.moves ?? {};
    for (const [name, amount] of Object.entries(mood)) {
      // Lips that speak are not also held in a mood, not all of the way.
      const share = /^(mouth|jaw)/.test(name) ? 1 - 0.55 * this.talking : 1;
      add(name, amount * settings.moodAmount * share);
    }

    for (const name of Object.keys(said)) this.mouth[name] ??= 0;
    for (const name of Object.keys(this.mouth)) {
      const to = Math.min(1, said[name] ?? 0) * settings.speech;
      // Lips that shut do so at once: a p that never closes is what gives a talking puppet away.
      this.mouth[name] = towards(this.mouth[name], to, delta, name === 'viseme_PP' && to > this.mouth[name] ? 0.018 : 0.042);
      if (this.mouth[name] < 0.002 && !to) delete this.mouth[name];
      else add(name, this.mouth[name]);
    }
    this.brows = towards(this.brows, loud, delta, 0.2);
    add('browInnerUp', this.brows * 0.12 * settings.speech);
    add('browOuterUpLeft', this.brows * 0.08 * settings.speech);
    add('browOuterUpRight', this.brows * 0.08 * settings.speech);

    this.look(delta, settings.eyes, player);
    const { left, up } = this.eyes;
    add('eyeLookOutLeft', Math.max(0, left) / WHOLE.out);
    add('eyeLookInRight', Math.max(0, left) / WHOLE.in);
    add('eyeLookInLeft', Math.max(0, -left) / WHOLE.in);
    add('eyeLookOutRight', Math.max(0, -left) / WHOLE.out);
    for (const side of ['Left', 'Right']) {
      add(`eyeLookUp${side}`, Math.max(0, up) / WHOLE.up);
      add(`eyeLookDown${side}`, Math.max(0, -up) / WHOLE.down);
    }

    const lids = settings.blinks ? this.lids(delta) : 0;
    if (lids > 0) for (const side of ['Left', 'Right']) {
      // Lids that something else has brought down partly have less far to fall.
      const fallen = (mix[`eyeBlink${side}`] ?? 0) + 0.36 * (mix[`eyeLookDown${side}`] ?? 0) + 0.3 * (mix[`eyeSquint${side}`] ?? 0);
      add(`eyeBlink${side}`, lids * Math.max(0, 1 - fallen));
      mix[`eyeWide${side}`] = (mix[`eyeWide${side}`] ?? 0) * (1 - lids);
    }
    this.rig.move(mix);
  }

  private look(delta: number, how: EyesOf, player: Look | null): void {
    const seen = how === 'player' && player && Math.abs(player.left) < FARTHEST.left * 1.4 && Math.abs(player.up) < FARTHEST.up * 1.6 ? player : null;
    this.toLook -= delta;
    if (this.toLook <= 0) {
      // Eyes that hold on something still jump a little about it; ones that wander mostly come back to straight ahead.
      this.toLook = seen ? 0.5 + 1.6 * this.random() : 0.9 + 3 * this.random();
      const before = this.glance;
      const ahead = this.random() < 0.4;
      this.glance = seen ? { left: 1.6 * some(this.random), up: 1.1 * some(this.random) } : { left: ahead ? 0 : 24 * some(this.random), up: ahead ? 0 : 9 * some(this.random) - 1.5 };
      if (Math.abs(this.glance.left - before.left) > 13 && this.random() < 0.6) this.toBlink = 0;
    }
    const to = how === 'still' ? { left: 0, up: 0 } : { left: (seen?.left ?? 0) + this.glance.left, up: (seen?.up ?? 0) + this.glance.up };
    const limited = (value: number, most: number) => Math.min(most, Math.max(-most, value));
    this.eyes.left = towards(this.eyes.left, limited(to.left, FARTHEST.left * 0.72), delta, 0.028);
    this.eyes.up = towards(this.eyes.up, limited(to.up, FARTHEST.up * 0.72), delta, 0.028);
  }

  /** How far the lids are down by a blink, 0 to 1. */
  private lids(delta: number): number {
    this.toBlink -= delta;
    this.blinking += delta;
    if (this.toBlink <= 0) {
      this.blinking = 0;
      // Now and then one comes straight after another.
      this.toBlink = this.random() < 0.12 ? 0.32 : 1.8 + 4.4 * this.random();
    }
    const { fall, stay, rise } = LIDS;
    if (this.blinking < fall) return this.blinking / fall;
    if (this.blinking < fall + stay) return 1;
    const risen = (this.blinking - fall - stay) / rise;
    return risen < 1 ? (1 - risen) ** 2 : 0;
  }
}

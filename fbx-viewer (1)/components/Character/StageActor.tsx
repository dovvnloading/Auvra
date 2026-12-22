import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { FaceMix } from '../../utils/character/expressions';
import type { CharacterFigure } from '../../utils/character/figure';
import { breathAt, breathing, type Movement } from '../../utils/character/movements';
import { POSES, type Pose, type PoseMix } from '../../utils/character/pose';

/** What the character is asked to do on the stage. */
export interface Role {
  /** Held still, or kept moving. */
  doing: Pose | Movement;
  face: FaceMix;
  /** Whether it blinks and looks at whoever looks at it. */
  lively: boolean;
  /** Whether it breathes while it holds a pose. */
  breathes: boolean;
}

/** How fast a pose, a face and the eyes come to where they are wanted, a second. */
const POSE_PACE = 9;
const FACE_PACE = 14;
const GAZE_PACE = 16;
/** Near enough to where it is wanted to be there, as a share or an amount, and for the eyes in degrees. */
const THERE = 0.004;
const GAZE_THERE = 0.15;

/** A blink, in milliseconds: the lids fall fast and rise slower. */
const LIDS_FALL = 75;
const LIDS_STAY = 35;
const LIDS_RISE = 140;
const BLINK = LIDS_FALL + LIDS_STAY + LIDS_RISE;
/** The least and the most time from one blink to the next, and how often one comes straight after another. */
const BLINK_EVERY = [2200, 6800] as const;
const BLINK_TWICE = 0.14;

/** How often a second it is drawn while nothing but its breath moves it, and how fast it starts and stops breathing. */
const BREATH_FRAMES = 30;
const BREATH_PACE = 2.5;
/** The longest a movement goes on by from one picture to the next, in seconds, however long the stage took. */
const LONGEST_STEP = 0.1;

/** Eyes that rest on something still move by a degree or two every so often, in milliseconds. */
const GLANCE_EVERY = [500, 2600] as const;
const GLANCE = [3.2, 1.8] as const;

/** How far, in degrees, eyes turn to the side and up or down before the head would have to. */
const EYES_REACH = [27, 17] as const;
/** Someone this far to the side is looked at less and less, and not at all by the second. */
const LETS_GO = [55, 95] as const;

const lidsAt = (since: number): number => {
  if (since < 0 || since >= BLINK) return 0;
  if (since < LIDS_FALL) return since / LIDS_FALL;
  if (since < LIDS_FALL + LIDS_STAY) return 1;
  return 1 - THREE.MathUtils.smoothstep(since - LIDS_FALL - LIDS_STAY, 0, LIDS_RISE);
};

/** A face with its lids brought down by a blink, over whatever else they are doing. */
const blinking = (face: FaceMix, lids: number): FaceMix => {
  if (!lids) return face;
  const out: Record<string, number> = { ...face };
  for (const side of ['left', 'right']) {
    for (const held of [`eye-${side}-slit`, `eye-${side}-opened-up`]) if (out[held]) out[held] *= 1 - lids;
    const closed = `eye-${side}-closure`;
    out[closed] = Math.max(out[closed] ?? 0, lids);
  }
  return out;
};

const isMovement = (doing: Pose | Movement): doing is Movement => 'at' in doing;

/** One face over another. */
const together = (face: FaceMix, over: FaceMix, share: number): FaceMix => {
  const out: Record<string, number> = { ...face };
  for (const [id, amount] of Object.entries(over)) out[id] = Math.min(1, (out[id] ?? 0) + amount * share);
  return out;
};

interface Acting {
  /** What it does, and what it still does of what it did before, each with its share. */
  doing: Map<Pose | Movement, number>;
  /** How far each movement is into its round. */
  phases: Map<Movement, number>;
  /** Seconds it has breathed, and how deeply it does. */
  breath: number;
  depth: number;
  face: Record<string, number>;
  gaze: [number, number];
  blinkAt: number;
  glance: { at: number; by: [number, number] };
  /** How far the floor has gone by, in metres. */
  gone: number;
}

const eased = (now: number, wanted: number, step: number, there: number): number => {
  const next = now + (wanted - now) * step;
  return Math.abs(wanted - next) < there ? wanted : next;
};

interface StageActorProps extends Role {
  figure: CharacterFigure;
  /** Whether a part of the character is being held, by which it is shaped: it keeps still. */
  holding: React.MutableRefObject<boolean>;
  /** The floor, which goes by under a character that walks, and how far apart its lines are. */
  floor: React.RefObject<THREE.Object3D | null>;
  lines: number;
}

/**
 * Has the character act: it goes from each pose, movement and expression into the next, breathes, and while it is lively
 * it blinks now and then and its eyes follow the view. The stage draws only while something of this moves.
 */
export const StageActor: React.FC<StageActorProps> = ({ figure, doing, face, lively, breathes, holding, floor, lines }) => {
  const invalidate = useThree((state) => state.invalidate);
  const camera = useThree((state) => state.camera);
  const now = useRef<Acting | null>(null);

  useEffect(() => {
    // The first pose is how it is found, not something it moves into.
    if (now.current) return;
    now.current = { doing: new Map([[doing, 1]]), phases: new Map(), breath: 0, depth: 0, face: { ...face }, gaze: [0, 0], blinkAt: -Infinity, glance: { at: 0, by: [0, 0] }, gone: 0 };
    const pose = isMovement(doing) ? POSES[0] : doing;
    figure.act({ pose: [[pose, 1]], face, gaze: [0, 0] });
  }, [doing, face, figure]);
  useEffect(() => { invalidate(); }, [breathes, doing, face, invalidate, lively]);

  useEffect(() => {
    if (!breathes) return undefined;
    // Its breath alone is not worth drawing for while the person is working in another window.
    const timer = window.setInterval(() => { if (!document.hidden && document.hasFocus()) invalidate(); }, 1000 / BREATH_FRAMES);
    return () => window.clearInterval(timer);
  }, [breathes, invalidate]);

  useEffect(() => {
    if (!lively) return undefined;
    let timer = 0;
    const wait = (time: number) => {
      timer = window.setTimeout(() => {
        // Nobody sees a blink in a window that is hidden.
        if (!document.hidden && now.current) {
          now.current.blinkAt = performance.now();
          invalidate();
        }
        wait(Math.random() < BLINK_TWICE ? BLINK + 90 : THREE.MathUtils.lerp(...BLINK_EVERY, Math.random()));
      }, time);
    };
    wait(BLINK_EVERY[0]);
    return () => window.clearTimeout(timer);
  }, [invalidate, lively]);

  useFrame((_, delta) => {
    const acting = now.current;
    if (!acting) return;
    // The first frame after a still stage can come long after the one before.
    const step = (pace: number) => 1 - Math.exp(-Math.min(delta, 1 / 30) * pace);

    const { build } = figure;
    const passed = holding.current ? 0 : Math.min(delta, LONGEST_STEP);

    if (!acting.doing.has(doing)) {
      // Someone who breaks into a run does so with the foot that was next.
      const before = [...acting.phases].find(([movement]) => movement.pace);
      if (isMovement(doing)) acting.phases.set(doing, doing.pace && before ? before[1] : 0);
      acting.doing.set(doing, 0);
    }
    let moving = false;
    for (const [done, share] of acting.doing) {
      const next = eased(share, done === doing ? 1 : 0, step(POSE_PACE), THERE);
      if (next === 0) {
        acting.doing.delete(done);
        if (isMovement(done)) acting.phases.delete(done);
      } else acting.doing.set(done, next);
      moving ||= next !== share;
    }
    acting.depth = eased(acting.depth, breathes ? 1 : 0, step(BREATH_PACE), THERE);
    moving ||= !breathes && acting.depth > 0;
    if (acting.depth) acting.breath += passed;

    const pose: [Pose, number][] = [];
    const still: [Pose, number][] = [];
    let moved: FaceMix = {};
    let looks: { at: [number, number]; share: number } = { at: [0, 0], share: 0 };
    const pace = [...acting.doing].reduce((sum, [done, share]) => (isMovement(done) && done.pace && build ? sum + done.pace(build) * share : sum), 0);
    for (const [done, share] of acting.doing) {
      if (!isMovement(done)) {
        pose.push([acting.depth ? breathing(done, breathAt(acting.breath) * acting.depth) : done, share]);
        still.push([done, share]);
        continue;
      }
      still.push([POSES[0], share]);
      if (!build) continue;
      const phase = ((acting.phases.get(done) ?? 0) + passed / done.seconds(build)) % 1;
      acting.phases.set(done, phase);
      const moment = done.at(build, phase);
      pose.push([moment.pose, share]);
      if (moment.face) moved = together(moved, moment.face, share);
      if (moment.gaze) looks = { at: [looks.at[0] + moment.gaze[0] * share, looks.at[1] + moment.gaze[1] * share], share: looks.share + share };
      moving = true;
    }
    if (pace && floor.current) {
      acting.gone = (acting.gone + pace * passed) % lines;
      floor.current.position.z = -acting.gone;
    }
    for (const id of new Set([...Object.keys(acting.face), ...Object.keys(face)])) {
      const before = acting.face[id] ?? 0;
      const next = eased(before, face[id] ?? 0, step(FACE_PACE), THERE);
      if (next === 0) delete acting.face[id];
      else acting.face[id] = next;
      moving ||= next !== before;
    }
    const sinceBlink = performance.now() - acting.blinkAt;
    const lids = lively ? lidsAt(sinceBlink) : 0;
    moving ||= lively && sinceBlink < BLINK;

    const way = lively ? figure.wayTo(camera.position) : null;
    const wanted: [number, number] = [0, 0];
    if (way) {
      const interest = 1 - THREE.MathUtils.smoothstep(Math.abs(way[0]), ...LETS_GO);
      way.forEach((degrees, axis) => { wanted[axis] = THREE.MathUtils.clamp(degrees, -EYES_REACH[axis], EYES_REACH[axis]) * interest; });
    }
    if (lively && acting.depth) {
      const time = performance.now();
      if (time > acting.glance.at) {
        acting.glance = { at: time + THREE.MathUtils.lerp(...GLANCE_EVERY, Math.random()), by: [THREE.MathUtils.randFloatSpread(GLANCE[0]), THREE.MathUtils.randFloatSpread(GLANCE[1])] };
      }
      acting.glance.by.forEach((degrees, axis) => { wanted[axis] += degrees * acting.depth; });
    }
    if (looks.share) wanted.forEach((degrees, axis) => { wanted[axis] = degrees * (1 - Math.min(1, looks.share)) + looks.at[axis]; });
    const gaze = acting.gaze.map((degrees, axis) => eased(degrees, wanted[axis], step(GAZE_PACE), GAZE_THERE)) as [number, number];
    // Once there, they are kept there as it breathes.
    moving ||= gaze[0] !== wanted[0] || gaze[1] !== wanted[1];
    acting.gaze = gaze;

    figure.act({ pose: pose as PoseMix, still, face: blinking(together(acting.face, moved, 1), lids), gaze, passed: { seconds: passed, pace } });
    // What is loose on it goes on swinging after it has stopped.
    if (moving || figure.swings) invalidate();
  });
  return null;
};

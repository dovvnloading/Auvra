import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { FaceMix } from '../../utils/character/expressions';
import type { CharacterFigure } from '../../utils/character/figure';
import type { Pose } from '../../utils/character/pose';

/** What the character is asked to do on the stage. */
export interface Role {
  pose: Pose;
  face: FaceMix;
  /** Whether it blinks and looks at whoever looks at it. */
  lively: boolean;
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

const eased = (now: number, wanted: number, step: number, there: number): number => {
  const next = now + (wanted - now) * step;
  return Math.abs(wanted - next) < there ? wanted : next;
};

/**
 * Has the character act: it moves into each new pose and expression, and while it is lively it blinks now and then and
 * its eyes follow the view. The stage draws only while something of this moves.
 */
export const StageActor: React.FC<Role & { figure: CharacterFigure }> = ({ figure, pose, face, lively }) => {
  const invalidate = useThree((state) => state.invalidate);
  const camera = useThree((state) => state.camera);
  const now = useRef<{ poses: Map<Pose, number>; face: Record<string, number>; gaze: [number, number]; blinkAt: number } | null>(null);

  useEffect(() => {
    // The first pose is how it is found, not something it moves into.
    if (now.current) return;
    now.current = { poses: new Map([[pose, 1]]), face: { ...face }, gaze: [0, 0], blinkAt: -Infinity };
    figure.act({ pose: [[pose, 1]], face, gaze: [0, 0] });
  }, [face, figure, pose]);
  useEffect(() => { invalidate(); }, [face, invalidate, lively, pose]);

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

    if (!acting.poses.has(pose)) acting.poses.set(pose, 0);
    let moving = false;
    for (const [held, share] of acting.poses) {
      const next = eased(share, held === pose ? 1 : 0, step(POSE_PACE), THERE);
      if (next === 0) acting.poses.delete(held);
      else acting.poses.set(held, next);
      moving ||= next !== share;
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
    const gaze = acting.gaze.map((degrees, axis) => eased(degrees, wanted[axis], step(GAZE_PACE), GAZE_THERE)) as [number, number];
    moving ||= gaze[0] !== acting.gaze[0] || gaze[1] !== acting.gaze[1];
    acting.gaze = gaze;

    figure.act({ pose: [...acting.poses], face: blinking({ ...acting.face }, lids), gaze });
    if (moving) invalidate();
  });
  return null;
};

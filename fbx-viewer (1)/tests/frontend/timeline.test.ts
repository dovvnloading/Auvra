import React from 'react';
import * as THREE from 'three';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frontendDiagnostics } from '../../diagnostics/runtime';
import { gameState } from '../../runtime/gameState';
import { levelVariables } from '../../runtime/levelVariables';
import { readTimelineSettings, TIMELINE_COMPONENT } from '../../runtime/components/timelineComponent';
import {
  collectTimelineTargets,
  crossedTimelineEvents,
  evaluateTimeline,
  findKeyIndex,
  INITIAL_TIMELINE_PLAYBACK,
  interpolationWeight,
  isTimelinePlayValue,
  MIN_TIMELINE_DURATION,
  MAX_TIMELINE_CATCH_UP_WRAPS,
  normalizeTimeline,
  sampleNumberKeys,
  sampleStepKeys,
  sampleVec3Keys,
  stepTimelinePlayback,
  TIMELINE_COMPONENT_TYPE,
  timelineTargetIds,
} from '../../runtime/timeline/evaluate';
import { createTimelineEvents, timelineEvents, type TimelineEvent } from '../../runtime/timeline/events';
import { timelinePreview } from '../../runtime/timeline/preview';
import { particleEmitters } from '../../runtime/particleEmitters';
import { cinematics } from '../../runtime/cinematics';
import { cameraDirector } from '../../runtime/cameraDirector';
import { GameContentProvider } from '../../runtime/GameContentContext';
import type { GameContent } from '../../runtime/types';
import type { TimelineData, TimelineKey, TimelineTrack, TimelineVec3 } from '../../runtime/timeline/types';
import type { LevelComponent, LevelObject } from '../../types';

type FrameCallback = (state: unknown, delta: number) => void;

const fiber = vi.hoisted(() => ({ frame: null as FrameCallback | null, scene: null as unknown }));

vi.mock('@react-three/fiber', () => ({
  useFrame: (callback: FrameCallback) => { fiber.frame = callback; },
  useThree: (selector: (state: { scene: unknown; invalidate: () => void }) => unknown) => selector({ scene: fiber.scene, invalidate: () => undefined }),
}));

// The inspector is editor UI, not under test here.
vi.mock('../../components/Timeline/TimelineInspector', () => ({ TimelineInspector: () => null }));

afterEach(() => {
  cleanup();
  fiber.frame = null;
  levelVariables.reset();
  gameState.reset();
  cinematics.clear();
  cameraDirector.setActive(null, 0);
});

const timeline = (tracks: TimelineTrack[], duration = 4): TimelineData => ({ duration, tracks });

const vecKeys = (...keys: [number, TimelineVec3, TimelineKey<TimelineVec3>['interpolation']?][]): TimelineKey<TimelineVec3>[] =>
  keys.map(([time, value, interpolation]) => (interpolation ? { time, value, interpolation } : { time, value }));

const eventTrack = (id: string, keys: [number, string][], muted = false): TimelineTrack =>
  ({ id, kind: 'event', muted, keys: keys.map(([time, value]) => ({ time, value })) });

const expectVec = (actual: TimelineVec3 | undefined, expected: TimelineVec3) => {
  expect(actual).toBeDefined();
  actual!.forEach((value, axis) => expect(value).toBeCloseTo(expected[axis], 6));
};

describe('timeline sampling', () => {
  it('interpolates linearly, holds with step and eases with smooth', () => {
    expect(interpolationWeight(undefined, 0.25)).toBe(0.25);
    expect(interpolationWeight('linear', 0.25)).toBe(0.25);
    expect(interpolationWeight('step', 0.99)).toBe(0);
    expect(interpolationWeight('smooth', 0.5)).toBe(0.5);
    expect(interpolationWeight('smooth', 0.25)).toBeCloseTo(0.15625, 6);
    expect(interpolationWeight('linear', 2)).toBe(1);

    const linear = vecKeys([0, [0, 0, 0]], [2, [4, -2, 10]]);
    expectVec(sampleVec3Keys(linear, 0.5), [1, -0.5, 2.5]);
    const stepped = vecKeys([0, [0, 0, 0], 'step'], [2, [4, -2, 10]]);
    expectVec(sampleVec3Keys(stepped, 1.99), [0, 0, 0]);
    expectVec(sampleVec3Keys(stepped, 2), [4, -2, 10]);
    const smooth = vecKeys([0, [0, 0, 0], 'smooth'], [2, [4, 0, 0]]);
    expectVec(sampleVec3Keys(smooth, 0.5), [4 * 0.15625, 0, 0]);
    expectVec(sampleVec3Keys(smooth, 1), [2, 0, 0]);

    // The key a span starts at decides how it moves toward the next one.
    const numbers: TimelineKey<number>[] = [
      { time: 0, value: 0 },
      { time: 1, value: 10, interpolation: 'step' },
      { time: 2, value: 20 },
    ];
    expect(sampleNumberKeys(numbers, 0.5)).toBe(5);
    expect(sampleNumberKeys(numbers, 1.5)).toBe(10);
    expect(sampleNumberKeys(numbers, 2)).toBe(20);
  });

  it('holds the first key before it and the last key after it', () => {
    const keys = vecKeys([1, [1, 1, 1]], [3, [3, 3, 3]]);
    expectVec(sampleVec3Keys(keys, -5), [1, 1, 1]);
    expectVec(sampleVec3Keys(keys, 0), [1, 1, 1]);
    expectVec(sampleVec3Keys(keys, 3), [3, 3, 3]);
    expectVec(sampleVec3Keys(keys, 99), [3, 3, 3]);
    expect(sampleNumberKeys([{ time: 2, value: 7 }], 0)).toBe(7);
    expect(sampleStepKeys([{ time: 1, value: false }, { time: 2, value: true }], 0)).toBe(false);
    expect(sampleStepKeys([{ time: 1, value: false }, { time: 2, value: true }], 5)).toBe(true);
    expect(sampleNumberKeys([], 1)).toBeUndefined();
    expect(sampleVec3Keys([], 1)).toBeUndefined();
    expect(sampleStepKeys([], 1)).toBeUndefined();
  });

  it('finds the last key at or before a time, including the last of equal times', () => {
    const keys = [{ time: 0, value: 'a' }, { time: 1, value: 'b' }, { time: 1, value: 'c' }, { time: 3, value: 'd' }];
    expect(findKeyIndex(keys, -1)).toBe(-1);
    expect(findKeyIndex(keys, 0)).toBe(0);
    expect(findKeyIndex(keys, 1)).toBe(2);
    expect(findKeyIndex(keys, 2.5)).toBe(2);
    expect(findKeyIndex(keys, 10)).toBe(3);
    expect(sampleStepKeys(keys, 1)).toBe('c');
  });

  it('returns new vectors, never the stored key arrays', () => {
    const keys = vecKeys([0, [1, 2, 3]]);
    const sample = sampleVec3Keys(keys, 0)!;
    sample[0] = 99;
    expect(keys[0].value).toEqual([1, 2, 3]);
  });
});

describe('evaluateTimeline', () => {
  it('converts rotation keys from degrees to radians and leaves missing channels out', () => {
    const data = timeline([
      { id: 't1', kind: 'transform', objectId: 'door', rotation: vecKeys([0, [0, 0, 0]], [2, [90, 180, -360]]) },
    ]);
    const { transforms } = evaluateTimeline(data, 2);
    expect(transforms).toHaveLength(1);
    expect(transforms[0].objectId).toBe('door');
    expectVec(transforms[0].rotation, [Math.PI / 2, Math.PI, -2 * Math.PI]);
    expect(transforms[0].position).toBeUndefined();
    expect(transforms[0].scale).toBeUndefined();
    expectVec(evaluateTimeline(data, 1).transforms[0].rotation, [Math.PI / 4, Math.PI / 2, -Math.PI]);
  });

  it('samples every track kind and merges tracks on the same target, later tracks winning', () => {
    const data = timeline([
      { id: 'a', kind: 'transform', objectId: 'box', position: vecKeys([0, [0, 0, 0]], [4, [8, 0, 0]]), scale: vecKeys([0, [1, 1, 1]]) },
      { id: 'b', kind: 'transform', objectId: 'box', position: vecKeys([0, [0, 5, 0]]) },
      { id: 'c', kind: 'visibility', objectId: 'box', keys: [{ time: 0, value: true }, { time: 1, value: false }] },
      { id: 'd', kind: 'variable', name: ' Score ', keys: [{ time: 0, value: 0 }, { time: 4, value: 100 }] },
      eventTrack('e', [[1, 'Ding']]),
    ]);
    expect(evaluateTimeline(data, 2)).toEqual({
      transforms: [{ objectId: 'box', position: [0, 5, 0], scale: [1, 1, 1] }],
      visibility: [{ objectId: 'box', visible: false }],
      variables: [{ name: 'Score', value: 50 }],
      animations: [],
    });
  });

  it('skips muted tracks, blank targets and tracks without keys', () => {
    const data = timeline([
      { id: 'a', kind: 'transform', objectId: 'box', muted: true, position: vecKeys([0, [9, 9, 9]]) },
      { id: 'b', kind: 'visibility', objectId: 'box', muted: true, keys: [{ time: 0, value: false }] },
      { id: 'c', kind: 'variable', name: 'Score', muted: true, keys: [{ time: 0, value: 3 }] },
      { id: 'd', kind: 'transform', objectId: '', position: vecKeys([0, [1, 1, 1]]) },
      { id: 'e', kind: 'transform', objectId: 'empty', position: [] },
      { id: 'f', kind: 'variable', name: '   ', keys: [{ time: 0, value: 1 }] },
      { id: 'g', kind: 'visibility', objectId: 'lamp', keys: [] },
    ]);
    expect(evaluateTimeline(data, 1)).toEqual({ transforms: [], visibility: [], variables: [], animations: [] });
  });

  it('treats a non-finite time as the start', () => {
    const data = timeline([{ id: 'v', kind: 'variable', name: 'X', keys: [{ time: 0, value: 1 }, { time: 1, value: 2 }] }]);
    expect(evaluateTimeline(data, Number.NaN).variables).toEqual([{ name: 'X', value: 1 }]);
  });
});

describe('crossedTimelineEvents', () => {
  const data = timeline([
    eventTrack('e1', [[0, 'Start'], [1, 'One'], [4, 'End']]),
    eventTrack('e2', [[1, 'Also One'], [2.5, '  Trimmed  '], [3, '   ']]),
    eventTrack('muted', [[1, 'Never']], true),
  ]);

  it('reports keys in (previous, time] in time order, skipping muted tracks and blank names', () => {
    expect(crossedTimelineEvents(data, 0, 1, 0)).toEqual(['One', 'Also One']);
    expect(crossedTimelineEvents(data, 1, 2, 0)).toEqual([]);
    expect(crossedTimelineEvents(data, 2, 3.5, 0)).toEqual(['Trimmed']);
    expect(crossedTimelineEvents(data, 3.5, 4, 0)).toEqual(['End']);
  });

  it('includes keys at 0 when the previous time is negative (the first step)', () => {
    expect(crossedTimelineEvents(data, -1, 0.5, 0)).toEqual(['Start']);
    expect(crossedTimelineEvents(data, 0, 0.5, 0)).toEqual([]);
  });

  it('runs to the end and on from the start across a loop wrap', () => {
    expect(crossedTimelineEvents(data, 3, 1, 1)).toEqual(['End', 'Start', 'One', 'Also One']);
    expect(crossedTimelineEvents(data, 3.9, 0, 1)).toEqual(['End', 'Start']);
    expect(crossedTimelineEvents(data, 4, 0.5, 1)).toEqual(['Start']);
  });
});

describe('stepTimelinePlayback', () => {
  const data = timeline([eventTrack('e', [[0, 'Start'], [1, 'One'], [2, 'End']])], 2);

  it('starts at 0 with its keys, advances, and stops finished at the end without a loop', () => {
    let step = stepTimelinePlayback(data, INITIAL_TIMELINE_PLAYBACK, 0.5, false);
    expect(step).toEqual({ playback: { time: 0.5, started: true, finished: false }, events: ['Start'], wraps: 0, moved: true });
    step = stepTimelinePlayback(data, step.playback, 1, false);
    expect(step.events).toEqual(['One']);
    step = stepTimelinePlayback(data, step.playback, 5, false);
    expect(step).toEqual({ playback: { time: 2, started: true, finished: true }, events: ['End'], wraps: 0, moved: true });
    const after = stepTimelinePlayback(data, step.playback, 1, false);
    expect(after).toEqual({ playback: step.playback, events: [], wraps: 0, moved: false });
  });

  it('wraps a looping timeline as many times as crossed and preserves lap order', () => {
    let step = stepTimelinePlayback(data, INITIAL_TIMELINE_PLAYBACK, 1.5, true);
    expect(step.events).toEqual(['Start', 'One']);
    step = stepTimelinePlayback(data, step.playback, 1, true);
    expect(step.playback.time).toBeCloseTo(0.5, 6);
    expect(step.playback.finished).toBe(false);
    expect(step.events).toEqual(['End', 'Start']);
    step = stepTimelinePlayback(data, step.playback, 9, true);
    expect(step.playback.time).toBeCloseTo(1.5, 6);
    expect(step.wraps).toBe(4);
    expect(step.events).toEqual(['One', 'End', ...Array(3).fill(['Start', 'One', 'End']).flat(), 'Start', 'One']);
  });

  it('includes both endpoint keys at exact boundaries, including on the first frame', () => {
    const exact = stepTimelinePlayback(data, INITIAL_TIMELINE_PLAYBACK, 4, true);
    expect(exact.wraps).toBe(2);
    expect(exact.playback.time).toBe(0);
    expect(exact.events).toEqual(['Start', 'One', 'End', 'Start', 'One', 'End', 'Start']);
    expect(stepTimelinePlayback(data, exact.playback, 0, true).events).toEqual([]);
    const next = stepTimelinePlayback(data, exact.playback, 1, true);
    expect(next.events).toEqual(['One']);
    expect(next.wraps).toBe(0);
  });

  it('uses a zero playhead at a floating-point boundary and excludes out-of-range keys', () => {
    const short = timeline([eventTrack('e', [[0, 'Start'], [0.05, 'End'], [0.06, 'Outside']])], 0.05);
    const exact = stepTimelinePlayback(short, INITIAL_TIMELINE_PLAYBACK, 1, true);
    expect(exact.wraps).toBe(20);
    expect(exact.playback.time).toBe(0);
    expect(exact.events).toEqual([...Array(20).fill(['Start', 'End']).flat(), 'Start']);
    const partial = stepTimelinePlayback(short, exact.playback, 0.049, true);
    expect(partial.wraps).toBe(0);
    expect(partial.events).toEqual([]);
  });

  it('bounds catch-up to recent complete laps plus the final partial lap without changing the clock', () => {
    const result = stepTimelinePlayback(data, INITIAL_TIMELINE_PLAYBACK, 2001, true);
    expect(result.playback.time).toBe(1);
    expect(result.wraps).toBe(1000);
    expect(result.events).toEqual([
      ...Array(MAX_TIMELINE_CATCH_UP_WRAPS).fill(['Start', 'One', 'End']).flat(), 'Start', 'One',
    ]);
  });

  it('applies the start once at speed 0 and then stays put', () => {
    const first = stepTimelinePlayback(data, INITIAL_TIMELINE_PLAYBACK, 0, false);
    expect(first).toEqual({ playback: { time: 0, started: true, finished: false }, events: ['Start'], wraps: 0, moved: true });
    expect(stepTimelinePlayback(data, first.playback, 0, false).moved).toBe(false);
    expect(stepTimelinePlayback(data, first.playback, -3, false).moved).toBe(false);
    expect(stepTimelinePlayback(data, first.playback, Number.NaN, false).moved).toBe(false);
  });
});

describe('isTimelinePlayValue', () => {
  it('plays for true and non-zero values, pauses for everything else', () => {
    for (const value of [true, 1, -0.5, 'true', '2', ' 1 ']) expect(isTimelinePlayValue(value)).toBe(true);
    for (const value of [false, 0, Number.NaN, 'false', '0', '', 'yes', undefined, null, {}]) expect(isTimelinePlayValue(value)).toBe(false);
  });
});

describe('timeline targets', () => {
  it('lists the objects unmuted transform and visibility tracks drive, once each', () => {
    const data = timeline([
      { id: 'a', kind: 'transform', objectId: 'box' },
      { id: 'b', kind: 'visibility', objectId: 'box', keys: [] },
      { id: 'c', kind: 'visibility', objectId: 'lamp', keys: [] },
      { id: 'd', kind: 'transform', objectId: 'ghost', muted: true },
      { id: 'e', kind: 'transform', objectId: '' },
      { id: 'f', kind: 'variable', name: 'box', keys: [] },
    ]);
    expect(timelineTargetIds(data)).toEqual(['box', 'lamp']);
  });

  it('collects targets from enabled timeline components only', () => {
    const stored = { duration: 2, tracks: [{ id: 'a', kind: 'transform', objectId: 'door' }] };
    const other = { duration: 2, tracks: [{ id: 'a', kind: 'visibility', objectId: 'lamp', keys: [] }] };
    const targets = collectTimelineTargets([
      { components: [{ id: 'c1', type: TIMELINE_COMPONENT_TYPE, enabled: true, props: { timeline: stored } }] },
      { components: [{ id: 'c2', type: TIMELINE_COMPONENT_TYPE, enabled: false, props: { timeline: other } }] },
      { components: [{ id: 'c3', type: 'mover', enabled: true, props: { timeline: other } }] },
      { components: [{ id: 'c4', type: TIMELINE_COMPONENT_TYPE, enabled: true, props: {} }] },
      {},
    ]);
    expect([...targets]).toEqual(['door']);
  });
});

describe('normalizeTimeline', () => {
  it('falls back to an empty default timeline for values that are not timelines', () => {
    for (const value of [undefined, null, 5, 'timeline', [], [{ duration: 3 }]]) {
      expect(normalizeTimeline(value)).toEqual({ duration: 5, tracks: [] });
    }
    expect(normalizeTimeline({ duration: 'long', tracks: 'none' })).toEqual({ duration: 5, tracks: [] });
    expect(normalizeTimeline({ duration: Number.POSITIVE_INFINITY })).toEqual({ duration: 5, tracks: [] });
  });

  it('keeps the duration above zero', () => {
    expect(normalizeTimeline({ duration: 0 }).duration).toBe(MIN_TIMELINE_DURATION);
    expect(normalizeTimeline({ duration: -3 }).duration).toBe(MIN_TIMELINE_DURATION);
    expect(normalizeTimeline({ duration: 12.5 }).duration).toBe(12.5);
  });

  it('drops malformed tracks and repeated ids', () => {
    const { tracks } = normalizeTimeline({
      duration: 3,
      tracks: [
        null,
        'track',
        { kind: 'transform', objectId: 'a' },
        { id: '', kind: 'transform', objectId: 'a' },
        { id: 'unknown', kind: 'camera', objectId: 'a' },
        { id: 'noTarget', kind: 'transform' },
        { id: 'badTarget', kind: 'visibility', objectId: 7, keys: [] },
        { id: 'noKeys', kind: 'visibility', objectId: 'a' },
        { id: 'noName', kind: 'variable', keys: [] },
        { id: 'eventKeys', kind: 'event', keys: {} },
        { id: 'ok', kind: 'event', keys: [], label: 'Cues', muted: true },
        { id: 'ok', kind: 'variable', name: 'Dup', keys: [] },
        { id: 'blank', kind: 'transform', objectId: '', label: 3, muted: 'yes' },
      ],
    });
    expect(tracks).toEqual([
      { id: 'ok', kind: 'event', keys: [], label: 'Cues', muted: true },
      { id: 'blank', kind: 'transform', objectId: '' },
    ]);
  });

  it('drops malformed keys, sorts the rest by time and keeps only valid interpolations', () => {
    const { tracks } = normalizeTimeline({
      duration: 3,
      tracks: [
        {
          id: 't',
          kind: 'transform',
          objectId: 'box',
          position: [
            { time: 2, value: [2, 2, 2], interpolation: 'smooth' },
            { time: Number.NaN, value: [0, 0, 0] },
            { time: -1, value: [0, 0, 0] },
            { time: 1, value: [1, 1] },
            { time: 1, value: [1, 1, 'x'] },
            { time: 0, value: [0, 0, 0], interpolation: 'bounce' },
            'key',
          ],
          rotation: 'spin',
          scale: [],
        },
        {
          id: 'v',
          kind: 'visibility',
          objectId: 'box',
          keys: [{ time: 1, value: 'no' }, { time: 0.5, value: false, interpolation: 'smooth' }, { time: 0, value: true }],
        },
        { id: 'n', kind: 'variable', name: 'Score', keys: [{ time: 1, value: '3' }, { time: 0, value: 2, interpolation: 'step' }] },
        { id: 'e', kind: 'event', keys: [{ time: 2, value: 'B' }, { time: 1, value: 4 }, { time: 1, value: 'A' }] },
      ],
    });
    expect(tracks).toEqual([
      {
        id: 't',
        kind: 'transform',
        objectId: 'box',
        position: [{ time: 0, value: [0, 0, 0] }, { time: 2, value: [2, 2, 2], interpolation: 'smooth' }],
        scale: [],
      },
      { id: 'v', kind: 'visibility', objectId: 'box', keys: [{ time: 0, value: true }, { time: 0.5, value: false }] },
      { id: 'n', kind: 'variable', name: 'Score', keys: [{ time: 0, value: 2, interpolation: 'step' }] },
      { id: 'e', kind: 'event', keys: [{ time: 1, value: 'A' }, { time: 2, value: 'B' }] },
    ]);
  });

  it('returns a copy that shares nothing with the stored value', () => {
    const stored = { duration: 2, tracks: [{ id: 't', kind: 'transform', objectId: 'box', position: [{ time: 0, value: [1, 2, 3] }] }] };
    const normalized = normalizeTimeline(stored);
    const track = normalized.tracks[0];
    if (track.kind !== 'transform') throw new Error('expected a transform track');
    track.position![0].value[0] = 99;
    expect(stored.tracks[0].position[0].value).toEqual([1, 2, 3]);
  });
});

describe('timeline events bus', () => {
  it('delivers to current listeners in order and stops after unsubscribe', () => {
    const events = createTimelineEvents();
    const seen: string[] = [];
    const first = events.subscribe(event => seen.push(`first:${event.timelineObjectId}:${event.name}`));
    events.subscribe(event => seen.push(`second:${event.name}`));
    events.emit({ timelineObjectId: 'gate', name: 'Open' });
    first();
    events.emit({ timelineObjectId: 'gate', name: 'Close' });
    expect(seen).toEqual(['first:gate:Open', 'second:Open', 'second:Close']);
  });

  it('reports a throwing listener and still delivers to the rest', () => {
    const failure = vi.spyOn(frontendDiagnostics, 'failure').mockImplementation(() => undefined);
    const events = createTimelineEvents();
    const seen: string[] = [];
    events.subscribe(() => { throw new Error('listener broke'); });
    events.subscribe(event => seen.push(event.name));
    events.emit({ timelineObjectId: 'gate', name: 'Open' });
    expect(seen).toEqual(['Open']);
    expect(failure).toHaveBeenCalledWith('runtime_timeline_event_listener_failed', expect.any(Error));
  });
});

describe('timeline component', () => {
  const owner = { id: 'switch' } as LevelObject;

  /** A session scene with the transform groups a play session draws targets in. */
  const sessionScene = (...ids: string[]) => {
    const scene = new THREE.Scene();
    const groups: Record<string, THREE.Group> = {};
    for (const id of ids) {
      const group = new THREE.Group();
      group.userData = { levelObjectId: id };
      // A nested node with the same id (a model clone, say) must not be picked over its group.
      const inner = new THREE.Object3D();
      inner.userData = { levelObjectId: id };
      group.add(inner);
      scene.add(group);
      groups[id] = group;
    }
    fiber.scene = scene;
    return { scene, groups };
  };

  const doorTimeline = {
    duration: 1,
    tracks: [
      {
        id: 'move',
        kind: 'transform',
        objectId: 'door',
        position: [{ time: 0, value: [0, 0, 0] }, { time: 1, value: [0, 4, 0] }],
        rotation: [{ time: 0, value: [0, 90, 0] }],
      },
      { id: 'hide', kind: 'visibility', objectId: 'lamp', keys: [{ time: 0, value: true }, { time: 0.5, value: false }] },
      { id: 'progress', kind: 'variable', name: 'Progress', keys: [{ time: 0, value: 0 }, { time: 1, value: 1 }] },
      { id: 'cues', kind: 'event', keys: [{ time: 1, value: 'Opened' }] },
    ],
  };

  const timelineComponent = (props: Record<string, unknown>): LevelComponent => ({
    id: 'tl',
    type: 'timeline',
    enabled: true,
    props: { autoplay: true, loop: false, speed: 1, playVariable: '', timeline: doorTimeline, ...props },
  });

  const mount = (component: LevelComponent, mode: 'editor' | 'runtime' = 'runtime') =>
    render(React.createElement(TIMELINE_COMPONENT.Render!, { object: owner, component, mode }));

  const runFrames = (count: number, delta = 0.1) => {
    for (let i = 0; i < count; i++) fiber.frame?.({}, delta);
  };

  const collectEvents = () => {
    const seen: TimelineEvent[] = [];
    const unsubscribe = timelineEvents.subscribe(event => seen.push(event));
    return { seen, unsubscribe };
  };

  it('dispatches emitter-specific cues on actual playing frames including zero, loops, and the final key', () => {
    sessionScene('torch');
    const calls: string[] = [];
    const remove = particleEmitters.register('runtime', {
      objectId: 'torch', componentId: 'stream', alive: () => 0, isPlaying: () => true, emitAt() {},
      play: () => calls.push('play'), stop: () => calls.push('stop'), emit: n => calls.push('burst ' + n),
    });
    const timeline: TimelineData = { duration: 0.125, tracks: [{
      id: 'cue', kind: 'particle', objectId: 'torch', componentId: 'stream', keys: [
        { time: 0, value: { action: 'play' } }, { time: 0.0625, value: { action: 'burst', count: 3 } },
        { time: 0.125, value: { action: 'stop' } },
      ],
    }] };
    try {
      const runtime = mount(timelineComponent({ timeline, loop: true, speed: 5 }));
      runFrames(1, 0);
      runFrames(1, 0);
      expect(calls).toEqual(['play']);
      runFrames(1, 0.1); // Four complete wraps in a single real runtime frame.
      expect(calls).toEqual(['play', ...Array(4).fill(['burst 3', 'stop', 'play']).flat()]);
      runtime.unmount();
      calls.length = 0;
      const once = mount(timelineComponent({ timeline }));
      runFrames(4, 0.1);
      expect(calls).toEqual(['play', 'burst 3', 'stop']);
      once.unmount();
      calls.length = 0;
      mount(timelineComponent({ timeline }), 'editor');
      act(() => timelinePreview.set({ ownerId: 'switch', data: timeline, time: 0.1 }));
      runFrames(2, 0.1);
      expect(calls).toEqual([]);
    } finally { remove(); }
  });

  it('dispatches every event, audio occurrence and particle cue on an exact multi-wrap runtime frame', () => {
    sessionScene('torch');
    const { seen, unsubscribe } = collectEvents();
    const warning = vi.spyOn(frontendDiagnostics, 'warning').mockImplementation(() => undefined);
    warning.mockClear();
    const bursts: number[] = [];
    const remove = particleEmitters.register('runtime', {
      objectId: 'torch', componentId: 'stream', alive: () => 0, isPlaying: () => true, emitAt() {},
      play() {}, stop() {}, emit: count => bursts.push(count),
    });
    const data: TimelineData = {
      duration: 0.125,
      tracks: [
        eventTrack('e', [[0, 'Start'], [0.0625, 'Half'], [0.125, 'End']]),
        { id: 'a', kind: 'audio', objectId: '', bus: 'sfx', keys: [
          { time: 0.0625, value: { sound: 'missing-sound', length: 1, volume: 1 } },
        ] },
        { id: 'p', kind: 'particle', objectId: 'torch', componentId: 'stream', keys: [
          { time: 0.0625, value: { action: 'burst', count: 3 } },
        ] },
      ],
    };
    try {
      mount(timelineComponent({ timeline: data, loop: true, speed: 5 }));
      runFrames(1, 0.1); // Initial frame, exactly four wraps ending at zero.
      expect(seen.map(event => event.name)).toEqual([...Array(4).fill(['Start', 'Half', 'End']).flat(), 'Start']);
      expect(bursts).toEqual([3, 3, 3, 3]);
      // Missing assets report once per attempted start without requiring Web Audio in this test.
      expect(warning.mock.calls.filter(([name]) => name === 'runtime_timeline_sound_missing')).toHaveLength(4);
      runFrames(1, 0.1); // Same playhead again: no duplicated zero at the outgoing start.
      expect(seen.map(event => event.name)).toEqual(['Start', ...Array(8).fill(['Half', 'End', 'Start']).flat()]);
      expect(bursts).toHaveLength(8);
      expect(warning.mock.calls.filter(([name]) => name === 'runtime_timeline_sound_missing')).toHaveLength(8);
    } finally {
      remove();
      unsubscribe();
      warning.mockRestore();
    }
  });

  it('defines the timeline component with its schema props; the editor attaches its inspector', () => {
    expect(TIMELINE_COMPONENT.type).toBe(TIMELINE_COMPONENT_TYPE);
    expect(TIMELINE_COMPONENT.label).toBe('Timeline');
    expect(Object.fromEntries(TIMELINE_COMPONENT.props.map(prop => [prop.key, prop.default])))
      .toEqual({ autoplay: true, loop: false, speed: 1, playVariable: '', cinematic: false, skippable: true, holdEnd: false });
    expect(TIMELINE_COMPONENT.props.some(prop => prop.key === 'timeline')).toBe(false);
    expect(TIMELINE_COMPONENT.Inspector).toBeUndefined();
    expect(readTimelineSettings({ id: 'x', type: 'timeline', enabled: true, props: { speed: 99, loop: 'yes', playVariable: '  Door ' } }))
      .toEqual({ autoplay: true, loop: false, speed: 10, playVariable: 'Door', cinematic: false, skippable: true, holdEnd: false });
  });

  it('in the editor, changes nothing until the Timeline editor previews it, then shows the playhead and puts everything back', () => {
    const { groups } = sessionScene('door', 'lamp');
    levelVariables.reset([{ name: 'Progress', type: 'Float', value: 0 }]);
    const { container } = mount(timelineComponent({}), 'editor');
    expect(container.innerHTML).toBe('');
    runFrames(3);
    expect(groups.door.position.y).toBe(0);

    act(() => timelinePreview.set({ ownerId: 'switch', data: normalizeTimeline(doorTimeline), time: 0.75 }));
    runFrames(1);
    expect(groups.door.position.y).toBeCloseTo(3, 6);
    expect(groups.lamp.visible).toBe(false);
    // Scrubbing back shows the earlier state; play's level variables are left alone.
    act(() => timelinePreview.set({ ownerId: 'switch', data: normalizeTimeline(doorTimeline), time: 0.25 }));
    runFrames(1);
    expect(groups.door.position.y).toBeCloseTo(1, 6);
    expect(groups.lamp.visible).toBe(true);
    expect(levelVariables.get('Progress')).toBe(0);

    // Another timeline's preview, or none, puts the level back.
    act(() => timelinePreview.set({ ownerId: 'other', data: normalizeTimeline(doorTimeline), time: 1 }));
    expect(groups.door.position.y).toBe(0);
    expect(groups.door.rotation.y).toBe(0);
    act(() => timelinePreview.set(null));
    runFrames(1);
    expect(groups.door.position.y).toBe(0);
  });

  it('moves, hides, writes variables and raises events on the session groups while it plays', () => {
    const { groups } = sessionScene('door', 'lamp');
    const { seen, unsubscribe } = collectEvents();
    mount(timelineComponent({}));

    runFrames(5);
    expect(groups.door.position.y).toBeCloseTo(2, 6);
    expect(groups.door.rotation.y).toBeCloseTo(Math.PI / 2, 6);
    expect(groups.door.children[0].position.y).toBe(0);
    expect(groups.lamp.visible).toBe(false);
    expect(levelVariables.get('Progress')).toBeCloseTo(0.5, 6);
    expect(seen).toEqual([]);

    // A long frame is capped, and the end holds without raising the event again.
    runFrames(1, 5);
    expect(groups.door.position.y).toBeCloseTo(2.4, 6);
    runFrames(10);
    expect(groups.door.position.y).toBe(4);
    expect(levelVariables.get('Progress')).toBe(1);
    expect(seen).toEqual([{ timelineObjectId: 'switch', name: 'Opened' }]);

    // Finished: other writers are left alone.
    groups.door.position.y = -1;
    runFrames(3);
    expect(groups.door.position.y).toBe(-1);
    unsubscribe();
  });

  it('plays only while its play variable is true or non-zero', () => {
    const { groups } = sessionScene('door', 'lamp');
    levelVariables.reset([{ name: 'DoorOpen', type: 'Boolean', value: false }]);
    mount(timelineComponent({ autoplay: false, playVariable: 'DoorOpen' }));

    runFrames(3);
    expect(groups.door.position.y).toBe(0);
    levelVariables.set('DoorOpen', true);
    runFrames(2);
    expect(groups.door.position.y).toBeCloseTo(0.8, 6);
    levelVariables.set('DoorOpen', false);
    runFrames(4);
    expect(groups.door.position.y).toBeCloseTo(0.8, 6);
    levelVariables.set('DoorOpen', true);
    runFrames(1);
    expect(groups.door.position.y).toBeCloseTo(1.2, 6);
  });

  it('loops, raising the end event on every pass', () => {
    sessionScene('door', 'lamp');
    const { seen, unsubscribe } = collectEvents();
    mount(timelineComponent({ loop: true, speed: 2 }));
    runFrames(10);
    expect(seen.map(event => event.name)).toEqual(['Opened', 'Opened']);
    unsubscribe();
  });

  it('finds a target again after its group is remounted, and reports a missing one once', () => {
    const warning = vi.spyOn(frontendDiagnostics, 'warning').mockImplementation(() => undefined);
    const { scene, groups } = sessionScene('door');
    mount(timelineComponent({}));
    runFrames(2);
    expect(groups.door.position.y).toBeCloseTo(0.8, 6);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith('runtime_timeline_target_missing');

    scene.remove(groups.door);
    const remounted = new THREE.Group();
    remounted.userData = { levelObjectId: 'door' };
    scene.add(remounted);
    runFrames(1);
    expect(remounted.position.y).toBeCloseTo(1.2, 6);
    runFrames(10);
    expect(warning).toHaveBeenCalledTimes(1);
  });

  describe('as a cinematic', () => {
    /** A character drawn in a session group: its model (a spine bone) under the group, which names the model. */
    const character = () => {
      const { scene, groups } = sessionScene('hero');
      groups.hero.userData = { levelObjectId: 'hero', modelId: 'remy' };
      groups.hero.remove(groups.hero.children[0]);
      const model = new THREE.Group();
      const spine = new THREE.Bone();
      spine.name = 'Spine';
      model.add(spine);
      groups.hero.add(model);
      const turn = new THREE.AnimationClip('Turn', 1, [new THREE.QuaternionKeyframeTrack('Spine.quaternion', [0, 1], [
        ...new THREE.Quaternion().toArray(),
        ...new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).toArray(),
      ])]);
      const content = { models: [{ id: 'remy', animations: [turn] }], audioAssets: [] } as unknown as GameContent;
      return { scene, spine, content };
    };
    const cutscene = {
      duration: 1,
      tracks: [
        { id: 'pose', kind: 'animation', objectId: 'hero', keys: [{ time: 0, value: { clip: 'Turn', length: 1, offset: 0, speed: 1, loop: false, blendIn: 0, blendOut: 0 } }] },
        { id: 'lines', kind: 'subtitle', keys: [{ time: 0, value: { speaker: 'Hero', text: 'Ready.', length: 0.6 } }] },
        { id: 'cuts', kind: 'camera', keys: [{ time: 0, value: 'shot' }] },
        { id: 'cues', kind: 'event', keys: [{ time: 0.5, value: 'Half' }, { time: 1, value: 'Done' }] },
      ],
    };
    const play = (content: GameContent, props: Record<string, unknown>) => render(React.createElement(GameContentProvider, {
      value: content,
      children: React.createElement(TIMELINE_COMPONENT.Render!, { object: owner, component: timelineComponent({ timeline: cutscene, cinematic: true, ...props }), mode: 'runtime' }),
    }));
    const yaw = (bone: THREE.Object3D) => new THREE.Euler().setFromQuaternion(bone.quaternion, 'YXZ').y;

    it("poses a character from its model's clips, letterboxes and lines up the overlay, then gives everything back", () => {
      const { spine, content } = character();
      const unregister = cameraDirector.register('shot', new THREE.PerspectiveCamera());
      const { seen, unsubscribe } = collectEvents();
      play(content, {});
      runFrames(3);
      expect(yaw(spine)).toBeCloseTo((Math.PI / 2) * 0.3, 4);
      expect(cinematics.state()).toMatchObject({ active: true, skippable: true, subtitle: { speaker: 'Hero', text: 'Ready.', key: 'timeline.switch.lines.0' } });
      expect(cameraDirector.activeId()).toBe('shot');
      runFrames(10);
      // Finished: the character's own pose, the view and the controls are given back.
      expect(yaw(spine)).toBeCloseTo(0, 6);
      expect(cinematics.state()).toMatchObject({ active: false, subtitle: null });
      expect(cameraDirector.activeId()).toBeNull();
      expect(seen.map(event => event.name)).toEqual(['Half', 'Done']);
      unsubscribe();
      unregister();
    });

    it('skips to its end, raising the events it had left, and holds the end pose when asked', () => {
      const { spine, content } = character();
      const unregister = cameraDirector.register('shot', new THREE.PerspectiveCamera());
      const { seen, unsubscribe } = collectEvents();
      play(content, { holdEnd: true });
      runFrames(2);
      expect(seen).toEqual([]);
      act(() => cinematics.skip());
      runFrames(1);
      expect(seen.map(event => event.name)).toEqual(['Half', 'Done']);
      expect(cinematics.state().active).toBe(false);
      expect(cameraDirector.activeId()).toBeNull();
      // Held: still at the clip's end frame after more frames.
      expect(yaw(spine)).toBeCloseTo(Math.PI / 2, 3);
      runFrames(5);
      expect(yaw(spine)).toBeCloseTo(Math.PI / 2, 3);
      unsubscribe();
      unregister();
    });

    it('is not skipped by a skip asked for before it started, nor when it cannot be skipped', () => {
      const { content } = character();
      cinematics.skip();
      const { seen, unsubscribe } = collectEvents();
      play(content, { skippable: false });
      runFrames(2);
      cinematics.skip();
      runFrames(2);
      expect(seen.map(event => event.name)).toEqual([]);
      expect(cinematics.state()).toMatchObject({ active: true, skippable: false });
      unsubscribe();
    });
  });
});

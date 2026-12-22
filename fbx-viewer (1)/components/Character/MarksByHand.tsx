import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { CharacterFigure } from '../../utils/character/figure';
import { BRUSH_SIZES, DESIGN_SIZES, MOST_LAYERS, MOST_POINTS, thinnedPoints, tidyPlace, withLayer, withStrokes, type MarkLayer, type Placed, type Stroke, type StrokePoint, type SubstanceId } from '../../utils/character/skinMarks';
import type { SkinPoint, SkinUnder } from '../../utils/character/skinUnder';
import type { Vector } from '../../utils/character/vectors';
import { isEditableTarget } from '../../utils/history';

/** What a brush paints with. */
export interface Brush { kind: SubstanceId; size: number; soft: number; flow: number; colour: string; rub: boolean; both: boolean }

/** A design about to be put on the skin, wherever that will be. */
export interface HeldDesign { kind: SubstanceId; strength: number; placed: Placed }

export interface MarksByHandProps {
  figure: CharacterFigure;
  /** Whether the pointer paints, or puts designs on and moves them. */
  tool: 'paint' | 'designs';
  brush: Brush;
  held: HeldDesign | null;
  marks: readonly MarkLayer[];
  picked: number | null;
  /** The marks were changed; `picked` is the layer that was worked on. Changes with the same `what` close together are one step to undo. */
  onMarks: (marks: readonly MarkLayer[], picked: number | null, what?: string) => void;
  onPick: (at: number | null) => void;
  onBrush: (change: Partial<Brush>) => void;
  onHeld: (held: HeldDesign | null) => void;
  /** A few words beside the pointer. */
  onAt: (at: { name: string; x: number; y: number } | null) => void;
  overlay: React.RefObject<SVGSVGElement>;
}

interface Controls { enabled: boolean; target: THREE.Vector3; mouseButtons: { LEFT?: number; MIDDLE?: number; RIGHT?: number } }
interface At { x: number; y: number }

/** A press that moves the pointer no further than this, in pixels, is a click. */
const CLICK_WITHIN = 4;
/** Two places of a stroke farther apart than this, in decimetres, are on different parts of the body. */
const APART = 0.28;

/** A stroke being painted. What it has crossed bare of skin splits it into pieces. */
interface Painting {
  pointerId: number;
  brush: Brush;
  marks: readonly MarkLayer[];
  on: number | null;
  done: readonly Stroke[];
  points: readonly StrokePoint[];
  /** Where on the shown body the last place is. */
  last: Vector | null;
  /** Where the brush is, which follows the pointer a little behind it, and where the pointer is. */
  from: At;
  to: At;
  /** What was painted before a straight line was begun, and where it begins. */
  line: { done: readonly Stroke[]; points: readonly StrokePoint[]; last: Vector | null; from: At } | null;
}

/** A design being moved, turned or sized. */
interface Moving {
  pointerId: number;
  at: number;
  marks: readonly MarkLayer[];
  placed: Placed;
  now: Placed;
  pressed: At;
  /** How far its middle is from where it was taken hold of, to the right and up along the skin; for turning, its middle on the stage. */
  hold: { right: number; up: number } | null;
  about: At | null;
}

const strokeOf = ({ size, soft, flow, colour, rub, both }: Brush, points: readonly StrokePoint[]): Stroke => ({ points, size, soft, flow, colour, rub, both });

/** A stroke as it is kept: with no more places than it needs. */
const kept = (stroke: Stroke): Stroke => {
  const slack = Math.min(0.01, Math.max(0.0008, stroke.size * 0.0004));
  const points = thinnedPoints(stroke.points, slack).map(([x, y, z, wide]): StrokePoint => [...tidyPlace([x, y, z]), Math.round(wide * 100) / 100]);
  return { ...stroke, points };
};

/** Lets the pointer paint on the character's skin, and put tattoos and other designs there, move, turn and size them. */
export const MarksByHand: React.FC<MarksByHandProps> = (props) => {
  const { figure, overlay, tool } = props;
  const latest = useRef(props);
  latest.current = props;
  const gl = useThree((state) => state.gl);
  const events = useThree((state) => state.events);
  const controls = useThree((state) => state.controls) as unknown as Controls | null;
  const camera = useThree((state) => state.camera);
  const redraw = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!controls) return undefined;
    // The left button is the brush: the right one turns the view, the middle one moves it, and the wheel zooms.
    const { MIDDLE, RIGHT } = controls.mouseButtons;
    controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    return () => {
      controls.mouseButtons.RIGHT = RIGHT;
      controls.mouseButtons.MIDDLE = MIDDLE;
    };
  }, [controls]);

  useEffect(() => {
    figure.setFine(true);
    return () => {
      figure.setFine(false);
      figure.sketchMarks(null);
    };
  }, [figure]);

  useEffect(() => {
    const svg = overlay.current;
    if (!controls || !svg) return undefined;
    const element = (events.connected ?? gl.domElement) as HTMLElement;
    const part = (name: string) => svg.querySelector<SVGElement>(`[data-part="${name}"]`)!;
    const [ring, ringUnder, frame, frameUnder, arm, handle] = ['ring', 'ring-under', 'frame', 'frame-under', 'arm', 'handle'].map(part);
    let painting: Painting | null = null;
    let moving: Moving | null = null;
    let pressed: At | null = null;
    /** Where the pointer is, and the skin there. */
    let pointer: At | null = null;
    let over: SkinPoint | 'covered' | null = null;
    let waiting: PointerEvent[] = [];
    let asked = 0;

    let seen: { key: string; skin: SkinUnder } | null = null;
    /** The frame round the design picked, found once for each place it is at. */
    let framed: (ReturnType<CharacterFigure['designFrame']> & { placed: Placed; revision: number }) | null = null;
    /** The skin as the stage shows it now. */
    const skin = (): SkinUnder => {
      const { width, height } = element.getBoundingClientRect();
      const key = [figure.revision, width, height, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements].join();
      if (seen?.key !== key) seen = { key, skin: figure.skinUnder(camera, width, height) };
      return seen.skin;
    };
    const placeOf = (event: { clientX: number; clientY: number }): At => {
      const { left, top } = element.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const onStage = (place: THREE.Vector3): At => {
      const { width, height } = element.getBoundingClientRect();
      const at = place.clone().project(camera);
      return { x: (at.x * 0.5 + 0.5) * width, y: (0.5 - at.y * 0.5) * height };
    };
    const outline = (places: readonly At[]): string => (places.length ? `M${places.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z` : '');

    const drawRing = () => {
      const { tool: now, brush, held } = latest.current;
      let path = '';
      if (over && over !== 'covered' && !moving && now === 'paint') {
        const { middle, right, up } = figure.skinFrame(over.place);
        const reach = (painting?.brush.size ?? brush.size) / 100;
        const centre = onStage(middle);
        let places = Array.from({ length: 32 }, (_, step) => {
          const turn = (step / 16) * Math.PI;
          return onStage(middle.clone().addScaledVector(right, Math.cos(turn) * reach).addScaledVector(up, Math.sin(turn) * reach));
        });
        // A fine tip is still shown.
        if (Math.max(...places.map(({ x, y }) => Math.hypot(x - centre.x, y - centre.y))) < 3) places = places.map((_, step) => ({ x: centre.x + 3 * Math.cos((step / 16) * Math.PI), y: centre.y + 3 * Math.sin((step / 16) * Math.PI) }));
        path = outline(places);
      }
      ring.setAttribute('d', path);
      ringUnder.setAttribute('d', path);
      ring.setAttribute('stroke-dasharray', brush.rub ? '4 3' : 'none');
      const free = over && over !== 'covered';
      element.style.cursor = !pointer ? '' : over === 'covered' ? 'not-allowed' : now === 'paint' ? (free ? 'none' : '') : held ? (free ? 'none' : '') : moving ? 'grabbing' : free && figure.designAt(latest.current.marks, over && over !== 'covered' ? over.place : [0, 0, 0]) !== null ? 'grab' : '';
      if (!painting && !moving) latest.current.onAt(over === 'covered' && pointer ? { name: 'Covered by what is worn', ...pointer } : null);
    };
    const drawFrame = () => {
      const { tool: now, picked, marks, held } = latest.current;
      const placed = moving ? moving.now : now === 'designs' && !held && picked !== null && !marks[picked]?.hidden ? marks[picked]?.placed ?? null : null;
      const shown = placed ? 'visible' : 'hidden';
      for (const one of [frame, frameUnder, arm, handle]) one.setAttribute('visibility', shown);
      if (!placed) return;
      if (framed?.placed !== placed || framed.revision !== figure.revision) framed = { placed, revision: figure.revision, ...figure.designFrame(placed) };
      const { middle, lines } = framed;
      // Only what is on this side of the character is seen.
      const seenLines = lines.filter(({ to, out }) => out.dot(camera.position.clone().sub(to)) > 0);
      const path = seenLines.map(({ from, to }) => [from, to].map(onStage).map(({ x, y }, end) => `${end ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')).join('');
      frame.setAttribute('d', path);
      frameUnder.setAttribute('d', path);
      if (!seenLines.length) {
        for (const one of [arm, handle]) one.setAttribute('visibility', 'hidden');
        return;
      }
      // The handle is at the lower right corner, or as near it as is seen, and stands off by the same way on the stage however near the view is.
      const corner = seenLines.reduce((best, line) => (line.on[0] - line.on[1] > best.on[0] - best.on[1] ? line : best));
      const [from, to] = [onStage(middle), onStage(corner.to)];
      const long = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const end = { x: to.x + ((to.x - from.x) / long) * 14, y: to.y + ((to.y - from.y) / long) * 14 };
      arm.setAttribute('d', `M${to.x} ${to.y}L${end.x} ${end.y}`);
      handle.setAttribute('transform', `translate(${end.x} ${end.y})`);
    };
    redraw.current = () => {
      drawRing();
      drawFrame();
    };

    const look = () => { over = pointer ? skin().at(pointer.x, pointer.y) : null; };

    // Painting.
    const goTo = (to: At, wide: number) => {
      if (!painting) return;
      const { from, brush } = painting;
      const long = Math.hypot(to.x - from.x, to.y - from.y);
      const under = skin();
      const steps = Math.max(1, Math.ceil(long / 2.5));
      let { points, last } = painting;
      const done = [...painting.done];
      const finish = () => {
        if (points.length) done.push(strokeOf(brush, points));
        points = [];
        last = null;
      };
      for (let step = 1; step <= steps; step += 1) {
        const found = under.at(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
        if (!found || found === 'covered') {
          finish();
          continue;
        }
        const gone = last ? Math.hypot(...found.at.map((value, axis) => value - last![axis])) : Infinity;
        if (last && gone > APART + brush.size / 100) finish();
        // Places nearer than the brush can tell apart are left out.
        else if (last && gone < Math.max(0.003, brush.size * 0.0014)) continue;
        if (points.length >= MOST_POINTS - 1) {
          const thinner = kept(strokeOf(brush, points)).points;
          if (thinner.length > MOST_POINTS * 0.8) {
            const end = points[points.length - 1];
            finish();
            points = [end];
          } else points = thinner;
        }
        points = [...points, [...found.place, wide]];
        last = found.at;
      }
      painting = { ...painting, points, last, done, from: to };
    };
    const strokes = ({ done, points, brush }: Painting): Stroke[] => [...done, ...(points.length ? [strokeOf(brush, points)] : [])];
    const paintOn = (event: PointerEvent) => {
      if (!painting) return;
      const wide = event.pointerType === 'pen' && event.pressure > 0 ? Math.max(0.12, Math.min(1, event.pressure ** 0.7 * 1.15)) : 1;
      const at = placeOf(event);
      if (event.shiftKey) {
        // A straight line from where Shift was pressed, drawn again for each place the pointer goes.
        const line = painting.line ?? { done: painting.done, points: painting.points, last: painting.last, from: painting.from };
        painting = { ...painting, ...line, line };
        goTo(at, wide);
        painting = { ...painting!, to: at };
        return;
      }
      // An unsteady hand is steadied a little.
      const { from } = painting;
      painting = { ...painting, line: null, to: at };
      goTo({ x: from.x + (at.x - from.x) * 0.62, y: from.y + (at.y - from.y) * 0.62 }, wide);
    };
    const showPainted = () => {
      if (!painting) return;
      const all = strokes(painting);
      const next = all.length ? withStrokes(painting.marks, painting.on, painting.brush.kind, all) : null;
      if (next) figure.sketchMarks(next.marks);
    };

    // Designs.
    const withHeld = (held: HeldDesign, place: Vector): readonly MarkLayer[] => [
      ...latest.current.marks, { kind: held.kind, name: null, strength: held.strength, hidden: false, strokes: [], placed: { ...held.placed, at: tidyPlace(place) } },
    ];
    const showHeld = () => {
      const { held, tool: now, marks } = latest.current;
      if (now !== 'designs' || painting || moving) return;
      figure.sketchMarks(held && over && over !== 'covered' && marks.length < MOST_LAYERS ? withHeld(held, over.place) : null);
    };
    const moveOn = (event: PointerEvent) => {
      if (!moving) return;
      const at = placeOf(event);
      const { placed, hold, about } = moving;
      let now = moving.now;
      if (hold) {
        const found = skin().at(at.x, at.y);
        if (!found || found === 'covered') return;
        const { at: near, right, up } = figure.spotNear(found.place);
        const place = near.map((value, axis) => value + right[axis] * hold.right + up[axis] * hold.up) as Vector;
        now = { ...placed, at: tidyPlace(figure.spotNear(place).at) };
      } else if (about) {
        const [before, after] = [moving.pressed, at].map(({ x, y }) => ({ long: Math.hypot(x - about.x, y - about.y), turn: Math.atan2(y - about.y, x - about.x) }));
        const size = Math.min(DESIGN_SIZES.max, Math.max(DESIGN_SIZES.min, (placed.size * after.long) / Math.max(1, before.long)));
        let turn = placed.turn + ((after.turn - before.turn) * 180) / Math.PI;
        turn = ((((turn + 180) % 360) + 360) % 360) - 180;
        // It stops at upright, on its side and between.
        const nearest = Math.round(turn / 45) * 45;
        if (Math.abs(turn - nearest) < 2.5) turn = nearest === -180 ? 180 : nearest;
        now = { ...placed, size: Math.round(size * 10) / 10, turn: Math.round(turn * 10) / 10 };
        latest.current.onAt({ name: `${Math.round(now.size)} mm, ${Math.round(now.turn)}°`, ...at });
      }
      moving = { ...moving, now };
      figure.sketchMarks(withLayer(moving.marks, moving.at, { placed: now }));
    };

    // The pointer can report far more often than the skin can be painted: all its places are gone over once a frame.
    const onFrame = () => {
      asked = 0;
      const all = waiting;
      waiting = [];
      const event = all[all.length - 1];
      if (event) {
        pointer = placeOf(event);
        if (painting) {
          for (const one of all) for (const between of one.getCoalescedEvents?.() ?? []) paintOn(between);
          if (!all.some((one) => one.getCoalescedEvents?.().length)) paintOn(event);
          showPainted();
        } else if (moving) moveOn(event);
      }
      look();
      showHeld();
      redraw.current();
    };
    const ask = () => { if (!asked) asked = requestAnimationFrame(onFrame); };
    const onMove = (event: PointerEvent) => {
      if (painting || moving) {
        if (event.pointerId !== (painting ?? moving)!.pointerId) return;
      } else if (event.buttons !== 0 || event.pointerType === 'touch' || !(event.target instanceof Node && element.contains(event.target))) return;
      waiting.push(event);
      ask();
    };
    const take = () => { controls.enabled = false; };
    const onDown = (event: PointerEvent) => {
      if (painting || moving || event.button !== 0 || event.ctrlKey || event.metaKey || event.pointerType === 'touch') return;
      pointer = placeOf(event);
      look();
      const { tool: now, brush, held, marks, picked } = latest.current;
      if (!over || over === 'covered') {
        pressed = pointer;
        return;
      }
      if (now === 'paint') {
        take();
        painting = { pointerId: event.pointerId, brush, marks, on: picked, done: [], points: [], last: null, from: pointer, to: pointer, line: null };
        paintOn(event);
        showPainted();
        redraw.current();
        return;
      }
      if (held) {
        take();
        pressed = null;
        if (marks.length < MOST_LAYERS) latest.current.onMarks(withHeld(held, over.place), marks.length);
        controls.enabled = true;
        // Another is put on with Shift held down.
        if (!event.shiftKey) latest.current.onHeld(null);
        event.stopImmediatePropagation();
        return;
      }
      const at = picked !== null && figure.designAt([marks[picked]].filter(Boolean), over.place) === 0 ? picked : figure.designAt(marks, over.place);
      pressed = pointer;
      if (at === null) return;
      take();
      const placed = marks[at].placed!;
      if (at !== picked) latest.current.onPick(at);
      // One that is on both sides is moved from either.
      const other = placed.both && Math.abs(over.place[0] + placed.at[0]) < Math.abs(over.place[0] - placed.at[0]);
      const { right, up } = figure.spotNear(over.place);
      const middle = [placed.at[0] * (other ? -1 : 1), placed.at[1], placed.at[2]].map((value, axis) => value - (over as SkinPoint).place[axis]);
      const along = (way: Vector) => middle.reduce((sum, value, axis) => sum + value * way[axis], 0);
      const own = other ? { ...placed, at: [-placed.at[0], placed.at[1], placed.at[2]] as const, flip: placed.flip, turn: -placed.turn } : placed;
      moving = { pointerId: event.pointerId, at, marks, placed: own, now: own, pressed: pointer, hold: { right: along(right), up: along(up) }, about: null };
      redraw.current();
    };
    const onHandle = (event: PointerEvent) => {
      const { picked, marks } = latest.current;
      const placed = picked === null ? null : marks[picked]?.placed;
      if (event.button !== 0 || painting || moving || picked === null || !placed) return;
      event.preventDefault();
      event.stopPropagation();
      take();
      moving = { pointerId: event.pointerId, at: picked, marks, placed, now: placed, pressed: placeOf(event), hold: null, about: onStage(figure.designFrame(placed).middle) };
    };
    const letGo = (event: PointerEvent, cancelled: boolean) => {
      const at = placeOf(event);
      if (painting && event.pointerId === painting.pointerId) {
        if (!cancelled) {
          for (const one of waiting) paintOn(one);
          // The brush comes to where the pointer was let go.
          if (!painting.line) goTo(painting.to, painting.points[painting.points.length - 1]?.[3] ?? 1);
        }
        waiting = [];
        const { marks, on, brush } = painting;
        const all = cancelled ? [] : strokes(painting).map(kept);
        painting = null;
        controls.enabled = true;
        const next = all.length ? withStrokes(marks, on, brush.kind, all) : null;
        if (next) latest.current.onMarks(next.marks, next.at);
        else figure.sketchMarks(null);
      } else if (moving && event.pointerId === moving.pointerId) {
        const { now, placed, marks, at: which, pressed: from } = moving;
        waiting = [];
        moving = null;
        controls.enabled = true;
        latest.current.onAt(null);
        if (cancelled || now === placed || Math.hypot(at.x - from.x, at.y - from.y) <= CLICK_WITHIN) figure.sketchMarks(null);
        else latest.current.onMarks(withLayer(marks, which, { placed: now }), which);
      } else if (pressed && !cancelled && latest.current.tool === 'designs' && Math.hypot(at.x - pressed.x, at.y - pressed.y) <= CLICK_WITHIN) latest.current.onPick(null);
      pressed = null;
      ask();
    };
    /** Zooming goes to the skin under the pointer, not through it, and the view then turns about there. */
    const onWheel = (event: WheelEvent) => {
      const at = placeOf(event);
      const found = skin().at(at.x, at.y);
      if (!found || found === 'covered') return;
      const ahead = camera.getWorldDirection(new THREE.Vector3());
      const far = figure.whereShown(found.place).sub(camera.position).dot(ahead);
      if (far > 0) controls.target.copy(camera.position).addScaledVector(ahead, far);
    };
    const onUp = (event: PointerEvent) => letGo(event, false);
    const onCancel = (event: PointerEvent) => letGo(event, true);
    const onLeave = () => {
      if (painting || moving) return;
      pointer = null;
      waiting = [];
      ask();
    };
    const onKey = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      const { tool: now, brush, held, marks, picked, onBrush, onHeld, onMarks, onPick } = latest.current;
      const larger = event.key === ']' ? 1.15 : event.key === '[' ? 1 / 1.15 : 0;
      if (larger) {
        const sized = (size: number, { min, max }: { min: number; max: number }) => Math.round(Math.min(max, Math.max(min, size * larger)) * 10) / 10;
        if (now === 'paint') onBrush({ size: sized(brush.size, BRUSH_SIZES) });
        else if (held) onHeld({ ...held, placed: { ...held.placed, size: sized(held.placed.size, DESIGN_SIZES) } });
        else if (picked !== null && marks[picked]?.placed) onMarks(withLayer(marks, picked, { placed: { ...marks[picked].placed!, size: sized(marks[picked].placed!.size, DESIGN_SIZES) } }), picked, `${picked} size`);
      } else if (event.key.toLowerCase() === 'x' && now === 'paint') onBrush({ rub: !brush.rub });
      else if (event.key === 'Escape') {
        if (held) onHeld(null);
        else onPick(null);
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && now === 'designs' && picked !== null && marks[picked]?.placed) onMarks(withLayer(marks, picked, null), null);
      else return;
      event.preventDefault();
      ask();
    };

    element.addEventListener('pointerdown', onDown, true);
    element.addEventListener('pointerleave', onLeave);
    element.addEventListener('wheel', onWheel, { capture: true, passive: true });
    handle.addEventListener('pointerdown', onHandle as EventListener);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    redraw.current();
    return () => {
      cancelAnimationFrame(asked);
      element.removeEventListener('pointerdown', onDown, true);
      element.removeEventListener('pointerleave', onLeave);
      element.removeEventListener('wheel', onWheel, true);
      handle.removeEventListener('pointerdown', onHandle as EventListener);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      redraw.current = () => undefined;
      if (painting || moving) controls.enabled = true;
      for (const one of [ring, ringUnder]) one.setAttribute('d', '');
      for (const one of [frame, frameUnder, arm, handle]) one.setAttribute('visibility', 'hidden');
      element.style.cursor = '';
      latest.current.onAt(null);
    };
  }, [camera, controls, events, figure, gl, overlay, tool]);

  // What is over the stage follows the view, and what is worked on.
  useFrame(() => redraw.current());
  useEffect(() => { redraw.current(); });
  return null;
};

/** What MarksByHand draws over the stage: the brush's tip, and the edge and handle of the design picked. */
export const MarksOverlay = React.forwardRef<SVGSVGElement>((_, ref) => (
  <svg ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden">
    <path data-part="ring-under" fill="none" stroke="#000" strokeOpacity={0.55} strokeWidth={3} />
    <path data-part="ring" fill="none" stroke="#fff" strokeWidth={1.25} />
    <path data-part="frame-under" visibility="hidden" fill="none" stroke="#000" strokeOpacity={0.45} strokeWidth={2.75} strokeLinecap="round" />
    <path data-part="frame" visibility="hidden" fill="none" stroke="#f08a3c" strokeWidth={1.25} strokeLinecap="round" />
    <path data-part="arm" visibility="hidden" fill="none" stroke="#f08a3c" strokeWidth={1.25} />
    <g data-part="handle" visibility="hidden" className="pointer-events-auto cursor-nwse-resize">
      <circle r={13} fill="transparent" />
      <circle r={5.5} fill="#f08a3c" stroke="#1b1c1f" strokeWidth={1.5} />
    </g>
  </svg>
));
MarksOverlay.displayName = 'MarksOverlay';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { CharacterFigure } from '../../utils/character/figure';
import { DAB_EVERY, SCULPT_SIZES, moveSculpt, packSculpt, sculptSkin, unpackSculpt, type SculptBrush } from '../../utils/character/sculpt';
import { otherSide } from '../../utils/character/skinMarks';
import type { SkinPoint, SkinUnder } from '../../utils/character/skinUnder';
import { KIT_METRES } from '../../utils/character/skeleton';
import { vertexNormals } from '../../utils/character/surface';
import type { Vector } from '../../utils/character/vectors';
import { isEditableTarget } from '../../utils/history';
import { outline, stageOf, useBrushButtons, type At, type StageControls } from './brushStage';

export interface SculptByHandProps {
  figure: CharacterFigure;
  brush: SculptBrush;
  sculpt: string | null;
  /** A stroke was made. */
  onSculpt: (sculpt: string | null) => void;
  onBrush: (change: Partial<SculptBrush>) => void;
  /** True while the skin is worked on, for the view to stay as it is. */
  holding: React.MutableRefObject<boolean>;
  overlay: React.RefObject<SVGSVGElement | null>;
}

/** A stroke being made. The skin is found where it was as the stroke began, or what is pulled out would come to meet the brush ever sooner. */
interface Making {
  pointerId: number;
  brush: SculptBrush;
  under: SkinUnder;
  offsets: Float32Array;
  /** The body at rest as the stroke has it. */
  places: Float32Array;
  from: At;
  /** Where on the body as it was the brush last touched. */
  last: Vector | null;
  /** For a pull: what is held, where the pointer took it, and how a move on the stage is one of the body at rest. */
  pull: { by: (by: Vector) => Map<number, Vector>; plane: THREE.Plane; place: THREE.Vector3; back: THREE.Matrix3; start: Float32Array } | null;
}

/** Ctrl turns the brush round, and Shift smooths, whatever brush is in hand. */
const inHand = (brush: SculptBrush, event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): SculptBrush => {
  if (event.shiftKey) return { ...brush, kind: 'smooth', turned: false };
  return event.ctrlKey || event.metaKey ? { ...brush, turned: !brush.turned } : brush;
};

/** Lets the pointer sculpt the character's skin, through its clothes and hair. */
export const SculptByHand: React.FC<SculptByHandProps> = (props) => {
  const { figure, overlay } = props;
  const latest = useRef(props);
  latest.current = props;
  const gl = useThree((state) => state.gl);
  const events = useThree((state) => state.events);
  const controls = useThree((state) => state.controls) as unknown as StageControls | null;
  const camera = useThree((state) => state.camera);
  const redraw = useRef<() => void>(() => undefined);
  useBrushButtons(controls);

  useEffect(() => {
    const svg = overlay.current;
    if (!controls || !svg) return undefined;
    const element = (events.connected ?? gl.domElement) as HTMLElement;
    const { kit } = figure;
    const skin = sculptSkin(kit);
    const { placeOf, onStage, turnAbout } = stageOf(element, camera, controls);
    const [ring, ringUnder] = ['ring', 'ring-under'].map((name) => svg.querySelector<SVGElement>(`[data-part="${name}"]`)!);
    let making: Making | null = null;
    let pointer: At | null = null;
    let over: SkinPoint | null = null;
    let waiting: PointerEvent[] = [];
    let asked = 0;
    let keys = { ctrlKey: false, metaKey: false, shiftKey: false };

    let seen: { key: string; skin: SkinUnder } | null = null;
    const under = (): SkinUnder => {
      if (making) return making.under;
      const { width, height } = element.getBoundingClientRect();
      const key = [figure.revision, width, height, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements].join();
      if (seen?.key !== key) seen = { key, skin: figure.skinUnder(camera, width, height, true) };
      return seen.skin;
    };
    const skinAt = ({ x, y }: At): SkinPoint | null => {
      const found = under().at(x, y);
      return found === 'covered' ? null : found;
    };
    const mixed = (places: Float32Array, { face, shares }: SkinPoint): Vector => [0, 1, 2].map((axis) => face.reduce((sum, vertex, at) => sum + places[vertex * 3 + axis] * shares[at], 0)) as Vector;
    const seedOf = ({ face, shares }: SkinPoint): number => face[shares.indexOf(Math.max(...shares))];

    redraw.current = () => {
      const brush = making?.brush ?? inHand(latest.current.brush, keys);
      let path = '';
      if (over && !(making?.pull)) {
        const reach = skin.reachAt(figure.rest, seedOf(over), brush.size) * KIT_METRES;
        const about = (place: Vector): string => {
          const { middle, right, up } = figure.skinFrame(place);
          const out = right.clone().cross(up);
          if (out.dot(camera.position.clone().sub(middle)) <= 0) return '';
          // Square to each other and of one length, however the skin there is stretched.
          const across = right.normalize();
          const along = out.cross(across).normalize();
          return outline(Array.from({ length: 40 }, (_, step) => {
            const turn = (step / 20) * Math.PI;
            return onStage(middle.clone().addScaledVector(across, Math.cos(turn) * reach).addScaledVector(along, Math.sin(turn) * reach));
          }));
        };
        path = about(over.place);
        if (brush.both) path += about(otherSide(over.place));
      }
      ring.setAttribute('d', path);
      ringUnder.setAttribute('d', path);
      ring.setAttribute('stroke-dasharray', brush.turned ? '4 3' : 'none');
      element.style.cursor = !pointer ? '' : making?.pull ? 'grabbing' : over ? 'none' : '';
    };

    const normals = new Float32Array(skin.count * 3);
    const dabs = (event: PointerEvent, normalsReady: { done: boolean }) => {
      if (!making) return;
      const { brush, from, offsets, places } = making;
      const to = placeOf(event);
      const pressed = event.pointerType === 'pen' && event.pressure > 0 ? Math.min(1, event.pressure * 1.6) : 1;
      const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2));
      for (let step = making.last ? 1 : steps; step <= steps; step += 1) {
        const found = skinAt({ x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps });
        if (!found) continue;
        over = found;
        if (making.last && Math.hypot(...found.at.map((value, axis) => value - making!.last![axis])) < DAB_EVERY * (brush.size / 100)) continue;
        // Which way the skin faces is found once for all the touches between two pictures.
        if (!normalsReady.done) vertexNormals(kit.body, places, skin.count, normals);
        normalsReady.done = true;
        moveSculpt(skin, offsets, skin.dab(places, normals, offsets, seedOf(found), mixed(places, found), { ...brush, strength: brush.strength * pressed }), places);
        making.last = found.at;
      }
      making.from = to;
    };
    const ray = new THREE.Raycaster();
    const pullOn = (event: PointerEvent) => {
      const pull = making?.pull;
      if (!making || !pull) return;
      const { width, height } = element.getBoundingClientRect();
      const { x, y } = placeOf(event);
      ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
      const now = ray.ray.intersectPlane(pull.plane, new THREE.Vector3());
      if (!now) return;
      const by = now.sub(pull.place).divideScalar(KIT_METRES).applyMatrix3(pull.back);
      making.offsets.set(pull.start);
      moveSculpt(skin, making.offsets, pull.by(by.toArray()));
    };

    // The pointer can report far more often than the character can be reshaped: all its places are gone over once a frame.
    const onFrame = () => {
      asked = 0;
      const all = waiting;
      waiting = [];
      const event = all[all.length - 1];
      if (event) {
        pointer = placeOf(event);
        if (making?.pull) pullOn(event);
        else if (making) {
          const ready = { done: false };
          for (const one of all) {
            const between = one.getCoalescedEvents?.() ?? [];
            for (const each of between.length ? between : [one]) dabs(each, ready);
          }
        }
        if (making) figure.sketchSculpt(making.offsets);
      }
      if (!making) over = pointer ? skinAt(pointer) : null;
      redraw.current();
    };
    const ask = () => { if (!asked) asked = requestAnimationFrame(onFrame); };
    const onMove = (event: PointerEvent) => {
      if (making) {
        if (event.pointerId !== making.pointerId) return;
      } else if (event.buttons !== 0 || event.pointerType === 'touch' || !(event.target instanceof Node && element.contains(event.target))) return;
      waiting.push(event);
      ask();
    };
    const onDown = (event: PointerEvent) => {
      if (making || event.button !== 0 || event.pointerType === 'touch') return;
      pointer = placeOf(event);
      over = skinAt(pointer);
      if (!over) return;
      controls.enabled = false;
      latest.current.holding.current = true;
      const brush = inHand(latest.current.brush, event);
      const offsets = unpackSculpt(latest.current.sculpt, skin.count);
      const places = figure.rest.slice(0, skin.count * 3);
      let pull: Making['pull'] = null;
      if (brush.kind === 'pull') {
        const place = figure.whereShown(over.place);
        pull = {
          by: skin.hold(places, seedOf(over), mixed(places, over), brush),
          plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), place),
          place,
          back: figure.turnedAt(over.face, over.shares).invert(),
          start: offsets.slice(),
        };
      }
      making = { pointerId: event.pointerId, brush, under: under(), offsets, places, from: pointer, last: null, pull };
      waiting = [event];
      ask();
    };
    const letGo = (event: PointerEvent, cancelled: boolean) => {
      if (!making || event.pointerId !== making.pointerId) return;
      if (!cancelled) {
        waiting.push(event);
        const ready = { done: false };
        if (making.pull) pullOn(event);
        else for (const one of waiting) dabs(one, ready);
      }
      waiting = [];
      const { offsets } = making;
      making = null;
      controls.enabled = true;
      latest.current.holding.current = false;
      const packed = cancelled ? latest.current.sculpt : packSculpt(offsets);
      if (packed === latest.current.sculpt) figure.sketchSculpt(null);
      else latest.current.onSculpt(packed);
      pointer = placeOf(event);
      ask();
    };
    /** Zooming goes to the skin under the pointer, not through it, and the view then turns about there. */
    const onWheel = (event: WheelEvent) => {
      const found = skinAt(placeOf(event));
      if (found) turnAbout(figure.whereShown(found.place));
    };
    const onUp = (event: PointerEvent) => letGo(event, false);
    const onCancel = (event: PointerEvent) => letGo(event, true);
    const onLeave = () => {
      if (making) return;
      pointer = null;
      waiting = [];
      ask();
    };
    const onKey = (event: KeyboardEvent) => {
      const { ctrlKey, metaKey, shiftKey } = event;
      if (ctrlKey !== keys.ctrlKey || metaKey !== keys.metaKey || shiftKey !== keys.shiftKey) {
        keys = { ctrlKey, metaKey, shiftKey };
        ask();
      }
      if (event.type !== 'keydown' || isEditableTarget(event.target) || ctrlKey || metaKey || event.altKey) return;
      const { brush, onBrush } = latest.current;
      const larger = event.key === ']' ? 1.15 : event.key === '[' ? 1 / 1.15 : 0;
      if (larger) onBrush({ size: Math.round(Math.min(SCULPT_SIZES.max, Math.max(SCULPT_SIZES.min, brush.size * larger)) * 10) / 10 });
      else if (event.key.toLowerCase() === 'x') onBrush({ turned: !brush.turned });
      else return;
      event.preventDefault();
      ask();
    };
    // Ctrl and a click is a right click to some browsers.
    const onMenu = (event: Event) => event.preventDefault();

    element.addEventListener('pointerdown', onDown, true);
    element.addEventListener('pointerleave', onLeave);
    element.addEventListener('contextmenu', onMenu);
    element.addEventListener('wheel', onWheel, { capture: true, passive: true });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    redraw.current();
    return () => {
      cancelAnimationFrame(asked);
      element.removeEventListener('pointerdown', onDown, true);
      element.removeEventListener('pointerleave', onLeave);
      element.removeEventListener('contextmenu', onMenu);
      element.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      redraw.current = () => undefined;
      if (making) {
        controls.enabled = true;
        latest.current.holding.current = false;
      }
      figure.sketchSculpt(null);
      for (const one of [ring, ringUnder]) one.setAttribute('d', '');
      element.style.cursor = '';
    };
  }, [camera, controls, events, figure, gl, overlay]);

  // The ring follows the view, and the brush.
  useFrame(() => redraw.current());
  useEffect(() => { redraw.current(); });
  return null;
};

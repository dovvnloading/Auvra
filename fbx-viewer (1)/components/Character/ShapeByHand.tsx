import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { BodyDetails } from '../../utils/character/body';
import type { CharacterFigure } from '../../utils/character/figure';
import type { GrownSetting } from '../../utils/character/grownParts';
import type { KitSlider } from '../../utils/character/kit';
import { pullTo, type BodyPulls, type Hold, type Vector, type ViewAxes } from '../../utils/character/shaping';
import { KIT_METRES } from '../../utils/character/skeleton';

/** What the pointer is on, by the slider most about it, and where on the stage, for a label beside it. */
export interface HandAt { slider: KitSlider; x: number; y: number }

export interface ShapeByHandProps {
  figure: CharacterFigure;
  pulls: BodyPulls;
  /** The details as they are now on the side taken hold of (1 for the character's left, -1 for the right, 0 in the middle), read as a pull begins. */
  details: (side: Side) => BodyDetails;
  /** True while a part of the body is held. */
  holding: React.MutableRefObject<boolean>;
  onStart: () => void;
  onShape: (details: BodyDetails, side: Side) => void;
  onEnd: () => void;
  /** A part was clicked and not pulled: the slider most about it. */
  onPick: (slider: KitSlider) => void;
  /** Horns, a tail or anything else no person has was clicked. */
  onGrown: (of: GrownSetting) => void;
  onHand: (at: HandAt | null) => void;
}

export type Side = -1 | 0 | 1;

/** How far the pointer goes, in pixels, before a press is a pull and not a click. */
const PULL_STARTS = 4;

interface Controls { enabled: boolean; mouseButtons: { LEFT?: number; MIDDLE?: number; RIGHT?: number } }

/** A pull under way. */
interface Pulling { hold: Hold; pointerId: number; x: number; y: number; plane: THREE.Plane; place: THREE.Vector3; axes: ViewAxes; side: Side; start: BodyDetails; begun: boolean }

/**
 * Lets the pointer take hold of the character and pull it into shape. The part under the pointer lights up, dragging
 * it moves the body's shape sliders so it follows, and a drag that begins beside the character, or with the right
 * button, turns the view.
 */
export const ShapeByHand: React.FC<ShapeByHandProps> = (props) => {
  const { figure } = props;
  const latest = useRef(props);
  latest.current = props;
  const gl = useThree((state) => state.gl);
  const events = useThree((state) => state.events);
  const controls = useThree((state) => state.controls) as unknown as Controls | null;
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    if (!controls) return undefined;
    const before = controls.mouseButtons.RIGHT;
    controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    return () => { controls.mouseButtons.RIGHT = before; };
  }, [controls]);

  useEffect(() => {
    if (!controls) return undefined;
    // Where the orbit controls listen too: a press on the character is taken before it reaches them.
    const element = (events.connected ?? gl.domElement) as HTMLElement;
    const ray = new THREE.Raycaster();
    const reach = { current: undefined as Float32Array | undefined };
    let pulling: Pulling | null = null;
    let over: { hold: Hold; vertex: number } | null = null;
    /** Pressed on something that is not pulled: a click opens its settings, a drag turns the view. */
    let pressed: { of: GrownSetting; pointerId: number; x: number; y: number } | null = null;
    let waiting: PointerEvent | null = null;
    let frame = 0;

    const aim = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), camera);
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const show = (next: typeof over) => {
      if (next?.vertex === over?.vertex) return;
      over = next;
      reach.current = next ? latest.current.pulls.reach(next.hold, reach.current) : undefined;
      figure.glow(reach.current ?? null);
      element.style.cursor = next ? 'grab' : '';
      if (!next) latest.current.onHand(null);
    };
    const touch = (event: PointerEvent) => {
      const at = aim(event);
      if (figure.grownAt(ray)) {
        show(null);
        element.style.cursor = 'pointer';
        return null;
      }
      const touched = figure.touch(ray);
      if (!touched) {
        element.style.cursor = '';
        show(null);
        return null;
      }
      // The same nearest vertex answers the same way, near enough.
      const { vertices, weights } = touched.point;
      const vertex = vertices[weights.indexOf(Math.max(...weights))];
      if (over?.vertex !== vertex) {
        const hold = latest.current.pulls.hold(touched.point, touched.carry);
        show(hold && { hold, vertex });
      }
      if (!over) return null;
      latest.current.onHand({ slider: over.hold.lead, ...at });
      return { ...touched, hold: over.hold };
    };

    const pull = (event: PointerEvent) => {
      if (!pulling) return;
      if (!pulling.begun) {
        if (Math.hypot(event.clientX - pulling.x, event.clientY - pulling.y) < PULL_STARTS) return;
        pulling.begun = true;
        // The light is for finding a part; while it is pulled its own look is what matters.
        figure.glow(null);
        latest.current.onStart();
      }
      const at = aim(event);
      latest.current.onHand({ slider: pulling.hold.lead, ...at });
      const now = ray.ray.intersectPlane(pulling.plane, new THREE.Vector3());
      if (!now) return;
      const by = now.sub(pulling.place).divideScalar(KIT_METRES).toArray() as unknown as Vector;
      latest.current.onShape(pullTo(pulling.hold, pulling.start, by, pulling.axes), pulling.side);
    };
    // The pointer can report far more often than the character can be reshaped: the newest place each frame is enough.
    const onFrame = () => {
      frame = 0;
      const event = waiting;
      waiting = null;
      if (!event) return;
      if (pulling) pull(event);
      else touch(event);
    };
    const onMove = (event: PointerEvent) => {
      if (pulling ? event.pointerId !== pulling.pointerId : event.buttons !== 0 || event.pointerType === 'touch') return;
      waiting = event;
      if (!frame) frame = requestAnimationFrame(onFrame);
    };
    const onDown = (event: PointerEvent) => {
      if (pulling || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.pointerType === 'touch') return;
      const touched = touch(event);
      if (!touched) {
        const of = figure.grownAt(ray);
        pressed = of && { of, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        return;
      }
      controls.enabled = false;
      latest.current.holding.current = true;
      element.style.cursor = 'grabbing';
      const [right, up, back] = [0, 1, 2].map((column) => new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, column).normalize());
      const into = back.clone().negate();
      const { vertices, weights } = touched.point;
      const across = vertices.reduce((sum, vertex, at) => sum + figure.kit.basePositions[vertex * 3] * weights[at], 0);
      const side = Math.abs(across) < 0.04 ? 0 : across > 0 ? 1 : -1;
      pulling = {
        hold: touched.hold,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        plane: new THREE.Plane().setFromNormalAndCoplanarPoint(back, touched.place),
        place: touched.place.clone(),
        axes: { right: right.toArray(), up: up.toArray(), into: into.toArray() },
        side,
        start: latest.current.details(side),
        begun: false,
      };
    };
    const letGo = (event: PointerEvent, cancelled: boolean) => {
      if (pressed?.pointerId === event.pointerId) {
        const { of, x, y } = pressed;
        pressed = null;
        if (!cancelled && Math.hypot(event.clientX - x, event.clientY - y) < PULL_STARTS) latest.current.onGrown(of);
        return;
      }
      if (!pulling || event.pointerId !== pulling.pointerId) return;
      // The last place reported may still be waiting for its frame.
      if (!cancelled && pulling.begun) pull(event);
      const { begun, hold } = pulling;
      pulling = null;
      waiting = null;
      controls.enabled = true;
      latest.current.holding.current = false;
      element.style.cursor = over ? 'grab' : '';
      if (begun) {
        over = null;
        latest.current.onHand(null);
        latest.current.onEnd();
      } else if (!cancelled) latest.current.onPick(hold.lead);
    };
    const onUp = (event: PointerEvent) => letGo(event, false);
    const onCancel = (event: PointerEvent) => letGo(event, true);
    const onLeave = () => {
      if (pulling) return;
      waiting = null;
      show(null);
    };

    element.addEventListener('pointerdown', onDown, true);
    element.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointerdown', onDown, true);
      element.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (pulling) {
        controls.enabled = true;
        latest.current.holding.current = false;
        if (pulling.begun) latest.current.onEnd();
      }
      show(null);
      element.style.cursor = '';
    };
  }, [camera, controls, events, figure, gl]);
  return null;
};

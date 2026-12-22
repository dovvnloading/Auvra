import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';

export interface PointerPick<T extends string> {
  /** What is under the pointer, if anything that can be picked is; `x` and `y` are where that is on the stage, `width` and `height` the stage's size, in pixels. */
  find: (ray: THREE.Raycaster, on: { x: number; y: number; width: number; height: number }) => T | null;
  onOver: (id: T | null) => void;
  /** It was clicked; `add` with a key held to pick more than one. */
  onPick: (id: T, add: boolean) => void;
  /** Where the pointer is on the stage while it is on something. */
  onAt: (at: { x: number; y: number; id: T } | null) => void;
}

/** A press that moves the pointer further than this, in pixels, turned the view and picked nothing. */
const CLICK_WITHIN = 4;

/** Lets the pointer pick things on the stage. Dragging turns the view as anywhere else. */
export const usePointerPick = <T extends string>(pick: PointerPick<T>): void => {
  const latest = useRef(pick);
  latest.current = pick;
  const gl = useThree((state) => state.gl);
  const events = useThree((state) => state.events);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    const element = (events.connected ?? gl.domElement) as HTMLElement;
    const ray = new THREE.Raycaster();
    let on: T | null = null;
    let pressed: { x: number; y: number } | null = null;
    let waiting: PointerEvent | null = null;
    let frame = 0;

    const show = (id: T | null) => {
      if (id === on) return;
      on = id;
      element.style.cursor = id ? 'pointer' : '';
      latest.current.onOver(id);
      if (!id) latest.current.onAt(null);
    };
    const find = (event: PointerEvent): T | null => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const [x, y] = [event.clientX - left, event.clientY - top];
      ray.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
      const id = latest.current.find(ray, { x, y, width, height });
      show(id);
      if (id) latest.current.onAt({ x, y, id });
      return id;
    };
    // The newest place each frame is enough.
    const onFrame = () => {
      frame = 0;
      if (waiting) find(waiting);
      waiting = null;
    };
    const onMove = (event: PointerEvent) => {
      if (event.buttons !== 0 || event.pointerType === 'touch') return;
      waiting = event;
      if (!frame) frame = requestAnimationFrame(onFrame);
    };
    const onDown = (event: PointerEvent) => { pressed = event.button === 0 ? { x: event.clientX, y: event.clientY } : null; };
    const onUp = (event: PointerEvent) => {
      const from = pressed;
      pressed = null;
      if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > CLICK_WITHIN) return;
      const id = find(event);
      if (id) latest.current.onPick(id, event.shiftKey || event.ctrlKey || event.metaKey);
    };
    const onLeave = () => {
      waiting = null;
      show(null);
    };

    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerdown', onDown, true);
    element.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerup', onUp);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerdown', onDown, true);
      element.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerup', onUp);
      show(null);
      element.style.cursor = '';
    };
  }, [camera, events, gl]);
};

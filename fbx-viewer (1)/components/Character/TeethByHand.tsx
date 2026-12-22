import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { CharacterFigure } from '../../utils/character/figure';
import type { ToothId } from '../../utils/character/teeth';

export interface TeethByHandProps {
  figure: CharacterFigure;
  /** The tooth to light up, pointed at here or anywhere else. */
  over: ToothId | null;
  onOver: (id: ToothId | null) => void;
  /** A tooth was clicked; `add` with a key held to pick more than one. */
  onPick: (id: ToothId, add: boolean) => void;
  /** Where the pointer is on the stage while it is on a tooth. */
  onAt: (at: { x: number; y: number; id: ToothId } | null) => void;
}

/** A press that moves the pointer further than this, in pixels, turned the view and picked nothing. */
const CLICK_WITHIN = 4;

/** Lets the pointer pick the character's teeth. Dragging turns the view as anywhere else. */
export const TeethByHand: React.FC<TeethByHandProps> = (props) => {
  const { figure, over } = props;
  const latest = useRef(props);
  latest.current = props;
  const gl = useThree((state) => state.gl);
  const events = useThree((state) => state.events);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    figure.glowTooth(over);
    return () => figure.glowTooth(null);
  }, [figure, over]);

  useEffect(() => {
    const element = (events.connected ?? gl.domElement) as HTMLElement;
    const ray = new THREE.Raycaster();
    let on: ToothId | null = null;
    let pressed: { x: number; y: number } | null = null;
    let waiting: PointerEvent | null = null;
    let frame = 0;

    const show = (id: ToothId | null) => {
      if (id === on) return;
      on = id;
      element.style.cursor = id ? 'pointer' : '';
      latest.current.onOver(id);
      if (!id) latest.current.onAt(null);
    };
    const find = (event: PointerEvent): ToothId | null => {
      const box = element.getBoundingClientRect();
      const [x, y] = [event.clientX - box.left, event.clientY - box.top];
      ray.setFromCamera(new THREE.Vector2((x / box.width) * 2 - 1, 1 - (y / box.height) * 2), camera);
      const id = figure.toothAt(ray);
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
  }, [camera, events, figure, gl]);
  return null;
};

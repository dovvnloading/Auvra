import { useEffect } from 'react';
import * as THREE from 'three';

/** What brushes that work on the character by hand share: the buttons they leave to the view, and where things are on the stage. */

export interface StageControls { enabled: boolean; target: THREE.Vector3; mouseButtons: { LEFT?: number; MIDDLE?: number; RIGHT?: number } }

/** A place on the stage, in pixels from its top left. */
export interface At { x: number; y: number }

/** The left button is the brush: the right one turns the view, the middle one moves it, and the wheel zooms. */
export const useBrushButtons = (controls: StageControls | null): void => {
  useEffect(() => {
    if (!controls) return undefined;
    const { MIDDLE, RIGHT } = controls.mouseButtons;
    controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    return () => {
      controls.mouseButtons.RIGHT = RIGHT;
      controls.mouseButtons.MIDDLE = MIDDLE;
    };
  }, [controls]);
};

export const stageOf = (element: HTMLElement, camera: THREE.Camera, controls: StageControls) => ({
  placeOf: (event: { clientX: number; clientY: number }): At => {
    const { left, top } = element.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  },
  onStage: (place: THREE.Vector3): At => {
    const { width, height } = element.getBoundingClientRect();
    const at = place.clone().project(camera);
    return { x: (at.x * 0.5 + 0.5) * width, y: (0.5 - at.y * 0.5) * height };
  },
  /** Has the view turn about, and zoom to, what is as far off as a place is. */
  turnAbout: (place: THREE.Vector3): void => {
    const ahead = camera.getWorldDirection(new THREE.Vector3());
    const far = place.clone().sub(camera.position).dot(ahead);
    if (far > 0) controls.target.copy(camera.position).addScaledVector(ahead, far);
  },
});

/** A closed line through places on the stage, as an SVG path. */
export const outline = (places: readonly At[]): string => (places.length ? `M${places.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z` : '');

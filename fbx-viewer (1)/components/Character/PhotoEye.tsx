import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { CharacterFigure } from '../../utils/character/figure';
import type { PhotoCamera } from '../../utils/character/photoMatch';
import { KIT_METRES } from '../../utils/character/skeleton';
import type { PhotoPlace } from './PhotoBoard';

/** The stage's own angle of view, and the farthest a photo is looked at from: from very far off nothing is near enough to be exact. */
const [USUAL_ANGLE, FARTHEST] = [30, 0.004];

export interface PhotoEyeProps {
  figure: CharacterFigure;
  camera: PhotoCamera;
  place: PhotoPlace;
  /** Whether it is seen as on the photo, or from wherever the view was turned to. */
  linked: boolean;
  onFree: () => void;
}

/** Sees the character as the camera saw the person on the photo: from there, as near, and as much of it as the photo shows on its board. */
export const PhotoEye: React.FC<PhotoEyeProps> = ({ figure, camera, place, linked, onFree }) => {
  const eye = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const controls = useThree((state) => state.controls) as unknown as (THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3 }) | null;
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const free = useRef(onFree);
  free.current = onFree;

  useEffect(() => { invalidate(); }, [camera, invalidate, linked, place, size]);
  useEffect(() => {
    if (!controls) return undefined;
    const turned = () => {
      eye.clearViewOffset();
      free.current();
    };
    controls.addEventListener('start', turned);
    return () => controls.removeEventListener('start', turned);
  }, [controls, eye]);
  useEffect(() => () => {
    eye.clearViewOffset();
    eye.fov = USUAL_ANGLE;
    eye.up.set(0, 1, 0);
    eye.updateProjectionMatrix();
  }, [eye]);

  // After the controls, whose own idea of where to look from is what a drag goes on from.
  useFrame(() => {
    if (!linked || !controls || !size.width || !size.height) return;
    const { turn, near, middle, about } = camera;
    const away = 1 / Math.max(FARTHEST, near);
    const target = figure.restAt(about);
    const back = new THREE.Vector3(turn[6], turn[7], turn[8]);
    controls.target.copy(target);
    eye.position.copy(target).addScaledVector(back, away * KIT_METRES);
    eye.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(turn[0], turn[1], turn[2]), new THREE.Vector3(turn[3], turn[4], turn[5]), back));
    // As many of the stage's pixels to the head as the photo on its board has.
    eye.fov = THREE.MathUtils.radToDeg(2 * Math.atan(size.height / 2 / (camera.size * place.scale * away)));
    eye.setViewOffset(size.width, size.height, size.width / 2 - (place.x + middle[0] * place.scale), size.height / 2 - (place.y + middle[1] * place.scale), size.width, size.height);
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
  });
  return null;
};

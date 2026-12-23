import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CHARACTER_IK_FRAME_PRIORITY } from '../components/AnimationGraph/hooks/useGraphAnimator';
import { ModelFabric } from './modelFabric';
import { ModelSwing } from './swing';
import { windAt, windTime, type WindVec } from './wind';

/** After everything that poses a character, so its hair hangs from its head as it is seen. */
export const SWING_FRAME_PRIORITY = CHARACTER_IK_FRAME_PRIORITY + 0.05;

/** Farther from the camera than this, in metres, nobody sees hair swing. */
const SEEN_FROM = 45;

const _at = new THREE.Vector3();
const levelWind = (x: number, y: number, z: number, out: WindVec): WindVec => windAt(x, y, z, windTime(), out);

const isShown = (object: THREE.Object3D): boolean => {
  for (let at: THREE.Object3D | null = object; at; at = at.parent) if (!at.visible) return false;
  return true;
};

/** Swings the loose parts of a shown model that carries how they do (swing.ts), and hangs its clothes (modelFabric.ts), in the level's wind; does nothing for others. Clothes that are not to hang go with its bones. */
export const useModelSwing = (model: THREE.Object3D | null | undefined, priority = SWING_FRAME_PRIORITY, clothesHang = true): void => {
  const swing = useMemo(() => (model ? ModelSwing.of(model) : null), [model]);
  const fabric = useMemo(() => (model ? ModelFabric.of(model) : null), [model]);
  useEffect(() => () => swing?.restore(), [swing]);
  useEffect(() => () => fabric?.restore(), [fabric]);
  useFrame(({ camera }, delta) => {
    if (!model || (!swing && !fabric)) return;
    const far = isShown(model) ? camera.position.distanceTo(model.getWorldPosition(_at)) : Infinity;
    if (far > SEEN_FROM) swing?.restore();
    else swing?.update(delta, levelWind);
    fabric?.seen(clothesHang ? far : Infinity, delta, levelWind);
  }, priority);
};

/** The same for a model shown by something that cannot use a hook where its time runs. */
export const ModelSwinging = ({ model }: { model: THREE.Object3D }): null => {
  useModelSwing(model);
  return null;
};

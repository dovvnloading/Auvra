import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { ModelSwing } from '../../runtime/swing';
import type { MadeModel } from './useMadeModel';

/** Lines drawn over a model along its triangles, moving as it does. */
const linesOver = (root: THREE.Object3D): { show: () => void; free: () => void } => {
  const material = new THREE.MeshBasicMaterial({ wireframe: true, color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false });
  const lines: { on: THREE.SkinnedMesh; line: THREE.SkinnedMesh }[] = [];
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    // What hair is drawn with a second time shares its triangles.
    if (!mesh.isSkinnedMesh || lines.some(({ on }) => on.geometry === mesh.geometry)) return;
    const line = new THREE.SkinnedMesh(mesh.geometry, material);
    line.bind(mesh.skeleton, mesh.bindMatrix);
    line.morphTargetInfluences = mesh.morphTargetInfluences;
    line.morphTargetDictionary = mesh.morphTargetDictionary;
    line.frustumCulled = false;
    line.renderOrder = 10;
    lines.push({ on: mesh, line });
  });
  return {
    show: () => { for (const { on, line } of lines) on.add(line); },
    free: () => {
      for (const { line } of lines) line.removeFromParent();
      material.dispose();
    },
  };
};

/** A character's made model on the stage in place of the character, standing as it does while it waits. */
export const MadeOnStage: React.FC<{ made: MadeModel; lines: boolean }> = ({ made: { model: { object, animations } }, lines }) => {
  const waits = animations[0] ?? null;
  const invalidate = useThree((state) => state.invalidate);
  const mixer = useMemo(() => new THREE.AnimationMixer(object), [object]);
  const swing = useMemo(() => ModelSwing.of(object), [object]);
  useEffect(() => {
    object.traverse((node) => { node.frustumCulled = false; });
    if (waits) mixer.clipAction(waits).play();
    invalidate();
    return () => { mixer.stopAllAction(); };
  }, [invalidate, mixer, object, waits]);
  useEffect(() => {
    if (!lines) return undefined;
    const drawn = linesOver(object);
    drawn.show();
    invalidate();
    return () => {
      drawn.free();
      invalidate();
    };
  }, [invalidate, lines, object]);
  useFrame((_, delta) => {
    const step = Math.min(delta, 1 / 20);
    if (waits) mixer.update(step);
    swing?.update(step, null);
    if (waits || swing) invalidate();
  });
  return <primitive object={object} />;
};

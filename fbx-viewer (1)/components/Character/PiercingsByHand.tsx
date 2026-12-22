import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { CharacterFigure } from '../../utils/character/figure';
import { PIERCING_SPOTS, sizesOf, type PiercingId, type Piercings } from '../../utils/character/piercings';
import { usePointerPick, type PointerPick } from './usePointerPick';

export interface PiercingsByHandProps extends Omit<PointerPick<PiercingId>, 'find'> {
  figure: CharacterFigure;
  worn: Piercings;
  picked: ReadonlySet<PiercingId>;
  /** The place pointed at, here or on the chart. */
  over: PiercingId | null;
  /** Whether places with nothing in them are marked. */
  marks: boolean;
}

/** How large a mark is, and how near one the pointer has to be, in pixels. */
const MARK = 5;
const REACH = 13;
/** Marks are left out where a pixel is more of the character than this, in metres: seen whole, it would be hidden under them. */
const FARTHEST = 0.0009;
/** What is on the skin at the pointer may be this much nearer or farther than a mark there, in metres, for the mark to be seen. */
const SAME_DEPTH = 0.012;
/** Marks float this far off the skin (metres), and this share of their size besides. */
const OFF_SKIN = 0.0003;

const COLOURS = { plain: '#ffffff', over: '#ffffff', picked: '#f08a3c' } as const;

/** Marks the places where the character can be pierced, for the pointer to pick. */
export const PiercingsByHand: React.FC<PiercingsByHandProps> = ({ figure, worn, picked, over, marks, ...pick }) => {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const places = useRef<{ revision: number; list: ReturnType<CharacterFigure['piercingPlaces']> }>({ revision: -1, list: [] });
  const placesNow = () => {
    if (places.current.revision !== figure.revision) places.current = { revision: figure.revision, list: figure.piercingPlaces() };
    return places.current.list;
  };

  const drawn = useMemo(() => {
    const made = (geometry: THREE.BufferGeometry, opacity: number, order: number) => {
      const material = new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, toneMapped: false });
      const mesh = new THREE.InstancedMesh(geometry, material, PIERCING_SPOTS.length);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      return mesh;
    };
    // A dark ring under a light one, to be seen on any skin.
    return {
      under: made(new THREE.RingGeometry(0.42, 1.18, 28), 0.42, 2),
      ring: made(new THREE.RingGeometry(0.62, 1, 28), 0.92, 3),
      // And a fine one for round what is worn.
      round: made(new THREE.RingGeometry(0.945, 1, 64), 0.95, 3),
    };
  }, []);
  useEffect(() => () => {
    for (const mesh of Object.values(drawn)) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }, [drawn]);
  useEffect(() => { invalidate(); }, [drawn, invalidate, marks, over, picked, worn]);

  /** The size of a pixel at a place, in metres. */
  const pixelAt = (at: THREE.Vector3): number => (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.position.distanceTo(at)) / size.height;

  useFrame(() => {
    const [matrix, turn, scale, place, ahead] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 0, 1)];
    const [colour, dark] = [new THREE.Color(), new THREE.Color('#000000')];
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    const list = placesNow();
    PIERCING_SPOTS.forEach((spot, index) => {
      const found = list.find((one) => one.spot === spot);
      const chosen = picked.has(spot.id);
      const piercing = worn[spot.id];
      let radius = 0;
      let worked = false;
      const pixel = found ? pixelAt(found.at) : 0;
      if (found && pixel < FARTHEST && (chosen || over === spot.id || (marks && !piercing))) {
        radius = pixel * (chosen || over === spot.id ? MARK * 1.35 : MARK);
        // Round what is worn there, not under it.
        const reach = piercing ? (sizesOf(spot.site, piercing).foot + 1) / 1000 : 0;
        worked = reach > radius;
        radius = Math.max(radius, reach);
        turn.setFromUnitVectors(ahead, found.out);
        place.copy(found.at).addScaledVector(found.out, OFF_SKIN + radius * 0.3);
      }
      matrix.compose(place, turn, scale.setScalar(radius));
      colour.set(chosen ? COLOURS.picked : over === spot.id ? COLOURS.over : COLOURS.plain);
      drawn.under.setMatrixAt(index, worked ? none : matrix);
      drawn.under.setColorAt(index, dark);
      drawn.ring.setMatrixAt(index, worked ? none : matrix);
      drawn.ring.setColorAt(index, colour);
      drawn.round.setMatrixAt(index, worked ? matrix : none);
      drawn.round.setColorAt(index, colour);
    });
    for (const mesh of Object.values(drawn)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  });

  usePointerPick({
    ...pick,
    find: (ray, { x, y, width, height }) => {
      const hit = figure.jewelAt(ray);
      if (hit?.piercing) return hit.piercing;
      let best: { id: PiercingId; off: number } | null = null;
      const seen = new THREE.Vector3();
      for (const { spot, at, out } of placesNow()) {
        if (out.dot(seen.copy(camera.position).sub(at)) <= 0) continue;
        const depth = seen.length();
        if (hit && Math.abs(depth - hit.distance) > SAME_DEPTH) continue;
        seen.copy(at).project(camera);
        const off = Math.hypot(((seen.x + 1) / 2) * width - x, ((1 - seen.y) / 2) * height - y);
        if (off < REACH && off < (best?.off ?? Infinity)) best = { id: spot.id, off };
      }
      return best?.id ?? null;
    },
  });

  return (
    <>
      <primitive object={drawn.under} />
      <primitive object={drawn.ring} />
      <primitive object={drawn.round} />
    </>
  );
};

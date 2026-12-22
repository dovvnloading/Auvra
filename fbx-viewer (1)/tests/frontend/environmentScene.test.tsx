import { ComponentProps } from 'react';
import { render } from '@testing-library/react';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drawnAloneIds, EnvironmentScene } from '../../components/Environment/EnvironmentScene';
import { LevelObjectRenderer } from '../../components/Environment/LevelObjectRenderer';
import type { InteractionMode } from '../../components/Environment/types';
import type { LevelObject, LoadedModelData } from '../../types';

const terrain = vi.hoisted(() => ({ onClick: null as ((event: { stopPropagation: () => void }) => void) | null }));

vi.mock('@react-three/fiber', () => ({
  useFrame: () => undefined,
  useThree: () => ({ camera: {}, controls: null, raycaster: {}, pointer: {} }),
}));
vi.mock('@react-three/drei', () => ({
  Billboard: () => null,
  Grid: () => null,
  Html: () => null,
  TransformControls: () => null,
}));
vi.mock('../../context/AssetContext', () => ({ useAssets: () => ({ audioAssets: [] }) }));
vi.mock('../../context/LevelContext', () => ({ useLevel: () => ({ levels: [], currentLevelId: null }) }));
vi.mock('../../components/Environment/Terrain/TerrainObject', () => ({
  TerrainObject: (props: { onClick: (event: { stopPropagation: () => void }) => void }) => {
    terrain.onClick = props.onClick;
    return null;
  },
}));
vi.mock('../../components/Environment/Terrain/TerrainBrushTool', () => ({ TerrainBrushTool: () => null }));
vi.mock('../../components/Environment/InstancedLevelLayer', () => ({ InstancedLevelLayer: () => null }));
vi.mock('../../components/Environment/AudioSystem', () => ({ AudioSystem: () => null }));
vi.mock('../../components/Environment/SkySystem', () => ({ SkySystem: () => null }));
vi.mock('../../runtime/lighting/LevelLightVolume', () => ({ LevelLightVolume: () => null, LightBakeRunner: () => null }));
vi.mock('../../components/Environment/Foliage/FoliageTool', () => ({ FoliageTool: () => null }));
vi.mock('../../runtime/foliageLayer', () => ({ FoliageLayer: () => null }));

const levelObject = (id: string, type: LevelObject['type']): LevelObject => ({
  id, levelId: 'level-1', modelId: 'model-1', name: id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], type,
});

const noop = () => undefined;

const sceneProps = (interactionMode: InteractionMode, viewId: string, onSelectObject: (id: string | null) => void): ComponentProps<typeof EnvironmentScene> => ({
  activeModel: null,
  interactionMode,
  onPlace: noop,
  onSelectObject,
  models: [],
  levelObjects: [levelObject('terrain-1', 'terrain')],
  updateLevelObject: noop,
  transformSettings: { tool: 'translate', space: 'world', snapEnabled: false, snapGrid: 1, snapAngle: 15 },
  onSnapshot: noop,
  selectedId: null,
  viewId,
  activeViewId: 'main',
  isMuted: true,
  enableAudio: false,
});

const clickTerrain = (interactionMode: InteractionMode, viewId: string) => {
  const onSelectObject = vi.fn();
  const stopPropagation = vi.fn();
  render(<EnvironmentScene {...sceneProps(interactionMode, viewId, onSelectObject)} />);
  terrain.onClick?.({ stopPropagation });
  return { onSelectObject, stopPropagation };
};

beforeEach(() => {
  // react-dom does not know three.js intrinsic elements such as <group>; that noise is not under test.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('environment terrain selection', () => {
  it('selects terrain from the active view in select mode; in the Terrain tool a press belongs to the brush', () => {
    expect(clickTerrain('select', 'main').onSelectObject).toHaveBeenCalledWith('terrain-1');
    expect(clickTerrain('sculpt', 'main').onSelectObject).not.toHaveBeenCalled();
  });

  it('leaves terrain clicks in inactive views alone, including in sculpt mode', () => {
    for (const mode of ['select', 'sculpt'] as const) {
      const { onSelectObject, stopPropagation } = clickTerrain(mode, 'left');
      expect(onSelectObject).not.toHaveBeenCalled();
      expect(stopPropagation).not.toHaveBeenCalled();
    }
  });
});

describe('garment rig preview selection', () => {
  it('keeps unselected rig owners individually drawable while an enabled garment needs their pose', () => {
    const actor = (id: string, props: Record<string, unknown>, enabled = true): LevelObject => ({
      ...levelObject(id, 'prop'),
      components: [{ id: 'g', type: 'garment', enabled, props }],
    });
    const objects = [
      actor('body', { collisionMesh: 'Body' }),
      actor('pins', { followBone: 'Chest' }),
      actor('form', { showTorso: true }),
      actor('disabled', { collisionMesh: 'Body' }, false),
    ];
    expect(drawnAloneIds('', objects)).toEqual(['body', 'pins']);
    expect(drawnAloneIds('body|form', objects)).toEqual(['body', 'form', 'pins']);
    const edited = [actor('body', { collisionMesh: '' }), ...objects.slice(1)];
    expect(drawnAloneIds('', edited)).toEqual(['pins']);
  });
});

describe('level object renderer', () => {
  it('renders a prop whose model arrives after the first render', () => {
    const prop = levelObject('prop-1', 'prop');
    const { container, rerender } = render(<LevelObjectRenderer data={prop} />);
    expect(container).toBeEmptyDOMElement();

    const object = new THREE.Group();
    object.add(new THREE.Mesh());
    rerender(<LevelObjectRenderer data={prop} model={{ object } as unknown as LoadedModelData} />);

    expect(container.querySelector('primitive')).not.toBeNull();
  });

  it('drops the mesh when the model goes away again', () => {
    const prop = levelObject('prop-1', 'prop');
    const model = { object: new THREE.Group() } as unknown as LoadedModelData;
    const { container, rerender } = render(<LevelObjectRenderer data={prop} model={model} />);
    expect(container.querySelector('primitive')).not.toBeNull();

    rerender(<LevelObjectRenderer data={prop} />);

    expect(container).toBeEmptyDOMElement();
  });
});

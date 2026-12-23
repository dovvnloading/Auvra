import { describe, expect, it, vi } from 'vitest';
import { COMPONENT_DEFINITIONS, COMPONENT_GROUPS, createComponent, getComponentDefinition } from '../../runtime/components/registry';

vi.mock('../../components/Scripting/ScriptInspector', () => ({ ScriptInspector: () => null }));
vi.mock('../../components/Timeline/TimelineInspector', () => ({ TimelineInspector: () => null }));
vi.mock('../../components/Environment/LevelStreamingInspector', () => ({ LevelStreamingInspector: () => null }));
vi.mock('../../components/Dialogue/DialogueInspector', () => ({ DialogueInspector: () => null }));
vi.mock('../../components/Environment/ReachIKInspector', () => ({ ReachIKInspector: () => null }));
vi.mock('../../components/Environment/SplineInspectors', () => ({ SplineInspector: () => null, SplineModelInspector: () => null, FollowSplineInspector: () => null }));
vi.mock('../../components/Environment/VehicleInspector', () => ({ VehicleInspector: () => null }));
vi.mock('../../components/Environment/ParticlesInspector', () => ({ ParticlesInspector: () => null }));
vi.mock('../../components/Environment/AbilitiesInspector', () => ({ AbilitiesInspector: () => null }));
vi.mock('../../components/Environment/ScatterInspector', () => ({ ScatterInspector: () => null }));
vi.mock('../../components/Environment/ProceduralRigInspector', () => ({ ProceduralRigInspector: () => null }));

describe('component registry', () => {
  it('leaves editor inspectors out until the editor registers them', async () => {
    expect(getComponentDefinition('script')?.Inspector).toBeUndefined();
    await import('../../components/Environment/componentInspectors');
    expect(getComponentDefinition('script')?.Inspector).toBeTypeOf('function');
    expect(getComponentDefinition('timeline')?.Inspector).toBeTypeOf('function');
  });

  it('registers the built-in components once each, with a renderer and editable props', () => {
    const types = COMPONENT_DEFINITIONS.map(definition => definition.type);
    // Grouped as the Add Component picker shows them.
    expect(types).toEqual([
      'rotator', 'mover', 'pointLight', 'spotLight', 'camera',
      'collider', 'rigidBody', 'joint', 'vehicle', 'destructible', 'cloth', 'windZone', 'windSway', 'springBones', 'garment',
      'navLink', 'navObstacle', 'spline', 'splineMesh', 'splineScatter', 'followSpline', 'proceduralScatter', 'water', 'lodGroup', 'distanceCull', 'levelStreaming', 'worldGrid',
      'particles', 'decal', 'postProcess', 'reflectionProbe', 'lightBakeVolume', 'dynamicGi',
      'audioSource', 'reverbZone', 'musicPlayer',
      'animation', 'face', 'lookAtIK', 'footIK', 'twoBoneIK', 'proceduralRig', 'timeline',
      'script', 'netSync', 'dialogue', 'pickup', 'abilities',
    ]);
    expect(COMPONENT_GROUPS.flatMap(group => group.definitions)).toEqual(COMPONENT_DEFINITIONS);
    for (const definition of COMPONENT_DEFINITIONS) {
      expect(getComponentDefinition(definition.type)).toBe(definition);
      expect(definition.label).not.toBe('');
      expect(typeof definition.Render).toBe('function');
      const keys = definition.props.map(prop => prop.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
    expect(getComponentDefinition('missing')).toBeUndefined();
  });

  it('creates a light bake volume with its default box', () => {
    expect(createComponent('lightBakeVolume').props).toEqual({ size: [20, 8, 20] });
  });

  it('creates navigation components with their defaults', () => {
    expect(createComponent('navLink').props).toEqual({ end: [0, 0, 3], bidirectional: true, radius: 0.6 });
    expect(createComponent('navObstacle').props).toEqual({ radius: 1, height: 2 });
  });

  it('creates enabled components with every prop at its default', () => {
    expect(createComponent('rotator')).toMatchObject({ type: 'rotator', enabled: true, props: { axis: 'y', speed: 45 } });
    expect(createComponent('mover').props).toEqual({ offset: [0, 2, 0], period: 4, pingPong: true });
    expect(createComponent('pointLight').props).toEqual({ color: '#ffffff', intensity: 20, distance: 15, castShadow: false });
    expect(createComponent('spotLight').props).toEqual({
      color: '#ffffff', intensity: 60, distance: 20, angle: 35, penumbra: 0.3, castShadow: true,
    });
    for (const definition of COMPONENT_DEFINITIONS) {
      const component = createComponent(definition.type);
      expect(Object.keys(component.props).sort()).toEqual([...definition.props.map(prop => prop.key), ...Object.keys(definition.createProps?.() ?? {})].sort());
    }
  });

  it('gives each component its own id and its own copy of array defaults', () => {
    const first = createComponent('mover');
    const second = createComponent('mover');
    expect(first.id).not.toBe(second.id);

    (first.props.offset as number[])[1] = 9;
    expect(second.props.offset).toEqual([0, 2, 0]);
    expect(getComponentDefinition('mover')!.props.find(prop => prop.key === 'offset')!.default).toEqual([0, 2, 0]);
  });

  it('keeps select defaults within their options and numeric defaults within their range', () => {
    for (const definition of COMPONENT_DEFINITIONS) {
      for (const prop of definition.props) {
        if (prop.type === 'select') expect(prop.options?.map(option => option.value)).toContain(prop.default);
        if (prop.type === 'number') {
          expect(typeof prop.default).toBe('number');
          if (prop.min !== undefined) expect(prop.default as number).toBeGreaterThanOrEqual(prop.min);
          if (prop.max !== undefined) expect(prop.default as number).toBeLessThanOrEqual(prop.max);
        }
      }
    }
  });

  it('rejects unknown component types', () => {
    expect(() => createComponent('teleporter')).toThrow(/Unknown component type "teleporter"/);
  });
});

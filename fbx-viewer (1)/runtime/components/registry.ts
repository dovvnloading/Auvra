import type React from 'react';
import type { LevelComponent } from '../../types';
import { BUILTIN_COMPONENTS } from './builtins';
import { ABILITIES_COMPONENT } from './abilitiesComponent';
import { ANIMATION_COMPONENT } from './animationComponent';
import { AUDIO_COMPONENTS } from './audioComponents';
import { AUDIO_ZONE_COMPONENTS } from './audioZones';
import { CAMERA_COMPONENT } from './cameraComponent';
import { DECAL_COMPONENT } from './decalComponent';
import { DESTRUCTIBLE_COMPONENT } from './destructibleComponent';
import { GARMENT_COMPONENT } from './garmentComponent';
import { WIND_COMPONENTS } from './windComponents';
import { DIALOGUE_COMPONENT } from './dialogueComponent';
import { PICKUP_COMPONENT } from './pickupComponent';
import { PARTICLES_COMPONENT } from './particles';
import { IK_COMPONENTS } from './ikComponents';
import { JOINT_COMPONENTS } from './jointComponents';
import { NAVIGATION_COMPONENTS } from './navigationComponents';
import { LIGHTING_COMPONENTS } from './lightingComponents';
import { NET_SYNC_COMPONENT } from './netSyncComponent';
import { FACE_COMPONENT } from './faceComponent';
import { LOD_COMPONENTS } from './lodComponents';
import { LEVEL_STREAMING_COMPONENT } from './levelStreamingComponent';
import { WORLD_GRID_COMPONENT } from './worldGridComponent';
import { PHYSICS_COMPONENTS } from './physicsComponents';
import { POST_PROCESS_COMPONENT } from './postProcess';
import { PROCEDURAL_RIG_COMPONENT } from './proceduralRigComponent';
import { REFLECTION_PROBE_COMPONENT } from './reflectionProbe';
import { SCATTER_COMPONENT } from './scatterComponent';
import { SCRIPT_COMPONENT } from './scriptComponent';
import { SPLINE_COMPONENTS } from './splineComponents';
import { TIMELINE_COMPONENT } from './timelineComponent';
import { VEHICLE_COMPONENT } from './vehicleComponent';
import { WATER_COMPONENT } from './waterComponent';
import type { ComponentDefinition, ComponentInspectorProps } from './types';

/** Component types by what they are for: the groups the inspector's picker shows, in its order. */
export const COMPONENT_GROUPS: readonly { label: string; definitions: readonly ComponentDefinition[] }[] = [
    { label: 'Basics', definitions: [...BUILTIN_COMPONENTS, CAMERA_COMPONENT] },
    { label: 'Physics', definitions: [...PHYSICS_COMPONENTS, ...JOINT_COMPONENTS, VEHICLE_COMPONENT, DESTRUCTIBLE_COMPONENT, ...WIND_COMPONENTS, GARMENT_COMPONENT] },
    { label: 'World', definitions: [...NAVIGATION_COMPONENTS, ...SPLINE_COMPONENTS, SCATTER_COMPONENT, WATER_COMPONENT, ...LOD_COMPONENTS, LEVEL_STREAMING_COMPONENT, WORLD_GRID_COMPONENT] },
    { label: 'Rendering and effects', definitions: [PARTICLES_COMPONENT, DECAL_COMPONENT, POST_PROCESS_COMPONENT, REFLECTION_PROBE_COMPONENT, ...LIGHTING_COMPONENTS] },
    { label: 'Audio', definitions: [...AUDIO_COMPONENTS, ...AUDIO_ZONE_COMPONENTS] },
    { label: 'Animation', definitions: [ANIMATION_COMPONENT, FACE_COMPONENT, ...IK_COMPONENTS, PROCEDURAL_RIG_COMPONENT, TIMELINE_COMPONENT] },
    { label: 'Gameplay', definitions: [SCRIPT_COMPONENT, NET_SYNC_COMPONENT, DIALOGUE_COMPONENT, PICKUP_COMPONENT, ABILITIES_COMPONENT] },
];

/** Every component type an object can carry, in the order the inspector offers them. */
export const COMPONENT_DEFINITIONS: ComponentDefinition[] = COMPONENT_GROUPS.flatMap(group => group.definitions);

/** The definition for a stored component type, or undefined for a type this build does not know. */
export const getComponentDefinition = (type: string): ComponentDefinition | undefined =>
    COMPONENT_DEFINITIONS.find(definition => definition.type === type);

/**
 * Attaches an editor Inspector to a component type. Inspectors are editor UI, so they are registered
 * from the editor (components/Environment/componentInspectors.ts) and never reach the game player's bundle.
 */
export const registerComponentInspector = (type: string, Inspector: React.FC<ComponentInspectorProps>): void => {
    const definition = getComponentDefinition(type);
    if (definition) definition.Inspector = Inspector;
};

/** A new, enabled component of `type` with every property at its default. */
export const createComponent = (type: string): LevelComponent => {
    const definition = getComponentDefinition(type);
    if (!definition) throw new Error(`Unknown component type "${type}".`);
    return {
        id: crypto.randomUUID(),
        type,
        enabled: true,
        // Copied so components never share a default array (e.g. a vector3) with the schema or each other.
        props: {
            ...Object.fromEntries(definition.props.map(prop => [prop.key, structuredClone(prop.default)])),
            ...definition.createProps?.(),
        }
    };
};

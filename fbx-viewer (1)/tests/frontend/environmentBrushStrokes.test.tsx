import { act, renderHook } from '@testing-library/react';
import type { ComponentProps } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LevelObject } from '../../types';

const harness = vi.hoisted(() => ({
    frame: null as ((state: unknown, delta: number) => void) | null,
    three: null as unknown as {
        camera: THREE.PerspectiveCamera;
        raycaster: THREE.Raycaster;
        pointer: THREE.Vector2;
        scene: THREE.Scene;
        gl: { domElement: HTMLElement };
        events: { connected: HTMLElement };
    },
    terrainHit: null as { mesh: THREE.Mesh; point: THREE.Vector3 } | null,
    foliageHit: null as { object: THREE.Mesh; point: THREE.Vector3; normal: THREE.Vector3 } | null,
}));

// Exercise the real tool hooks and frame mutations, without a WebGL context or an R3F reconciler.
vi.mock('@react-three/fiber', () => ({
    useThree: () => harness.three,
    useFrame: (frame: typeof harness.frame) => { harness.frame = frame; },
}));
vi.mock('@react-three/drei', () => ({ TransformControls: () => null }));
vi.mock('../../runtime/GameContentContext', () => ({ useGameContent: () => ({ textures: [] }) }));
vi.mock('../../utils/surfacePlacement', () => ({
    castTerrainMeshes: () => harness.terrainHit,
    createPlacementQuery: () => () => harness.foliageHit,
}));

import { TerrainBrushTool, type TerrainPaintTarget } from '../../components/Environment/Terrain/TerrainBrushTool';
import { TerrainLiveEdit } from '../../components/Environment/Terrain/terrainLiveEdit';
import { DEFAULT_TERRAIN_TOOL_SETTINGS, terrainToolStore } from '../../components/Environment/Terrain/terrainTool';
import { TERRAIN_BRUSH_UNIFORMS } from '../../components/Environment/Terrain/terrainBrushOverlay';
import { FoliageTool } from '../../components/Environment/Foliage/FoliageTool';
import { DEFAULT_FOLIAGE_TOOL_SETTINGS, foliageToolStore } from '../../components/Environment/Foliage/foliageSettings';
import { DEFAULT_FOLIAGE_TYPE, type FoliageType } from '../../runtime/foliage';
import { editorSession } from '../../utils/editorSession';

let surface: HTMLDivElement;
let mesh: THREE.Mesh;
let live: TerrainLiveEdit;
let paint: TerrainPaintTarget;

const pointer = (type: string, id = 7, target: EventTarget = surface) => {
    act(() => {
        target.dispatchEvent(new PointerEvent(type, {
            pointerId: id, pointerType: 'pen', button: 0, pressure: 1, bubbles: true,
        }));
    });
};
const frame = () => act(() => { harness.frame?.({}, 0.05); });

beforeEach(() => {
    surface = document.createElement('div');
    document.body.append(surface);
    harness.frame = null;
    harness.three = {
        camera: new THREE.PerspectiveCamera(),
        raycaster: new THREE.Raycaster(),
        pointer: new THREE.Vector2(),
        scene: new THREE.Scene(),
        gl: { domElement: surface },
        events: { connected: surface },
    };
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(10, 10, 4, 4), new THREE.MeshBasicMaterial());
    mesh.rotation.x = -Math.PI / 2;
    live = new TerrainLiveEdit(mesh.geometry, 4, 10, 10);
    paint = {
        columns: 5, rows: 5, width: 10, depth: 10, weights: new Uint8Array(25 * 4),
        weights2: null, layerCount: 2, pending: false, layerNames: ['Base', 'Paint'], markDirty: vi.fn(),
    };
    for (let i = 0; i < paint.weights.length; i += 4) paint.weights[i] = 255;
    mesh.userData = { terrainEdit: live, terrainPaint: paint, levelObjectId: 'ground' };
    harness.three.scene.add(mesh);
    mesh.updateMatrixWorld(true);
    harness.terrainHit = { mesh, point: new THREE.Vector3() };
    harness.foliageHit = { object: mesh, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0) };
    terrainToolStore.set({ region: null, hasRegion: false, pasting: false, clip: null });
    foliageToolStore.clearSelection();
});

afterEach(() => {
    surface.remove();
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
});

const terrainProps = () => ({
    settings: { ...DEFAULT_TERRAIN_TOOL_SETTINGS, strength: 1, regionLimit: false },
    onSettingsChange: vi.fn(),
    enabled: true,
    onHeightsCommit: vi.fn(),
    onPaintCommit: vi.fn(),
    onHolesCommit: vi.fn(),
    onStrokeStart: vi.fn(),
    onTerrainTouched: vi.fn(),
});

describe('terrain brush termination', () => {
    it.each(['sculpt', 'paint'] as const)('commits the partial %s stroke once and ignores other pointers', tab => {
        const props = terrainProps();
        props.settings = { ...props.settings, tab, paintLayer: 1 };
        const mounted = renderHook(() => TerrainBrushTool(props));
        frame();
        pointer('pointerdown');
        frame();
        const before = tab === 'sculpt' ? [...live.heights] : [...paint.weights];
        expect(props.onStrokeStart).toHaveBeenCalledTimes(1);
        expect(tab === 'sculpt' ? live.heights.some(height => height > 0) : paint.weights[49] > 0).toBe(true);

        // A second pointer must neither finish nor replace the active stroke's frame position.
        const cast = vi.spyOn(harness.three.raycaster, 'setFromCamera');
        harness.three.pointer.set(0.8, 0.8);
        pointer('pointerdown', 8);
        pointer('pointermove', 8);
        pointer('pointercancel', 8, window);
        frame();
        expect(cast.mock.lastCall?.[0].toArray()).toEqual([0, 0]);
        const changed = tab === 'sculpt' ? [...live.heights] : [...paint.weights];
        expect(changed).not.toEqual(before);

        pointer('pointercancel', 7, window);
        const commit = tab === 'sculpt' ? props.onHeightsCommit : props.onPaintCommit;
        expect(commit).toHaveBeenCalledTimes(1);
        expect(commit.mock.calls[0][1]).toEqual(changed);
        expect(tab === 'sculpt' ? props.onPaintCommit : props.onHeightsCommit).not.toHaveBeenCalled();
        pointer('pointerup', 7, window);
        pointer('lostpointercapture', 7, window);
        act(() => window.dispatchEvent(new Event('blur')));
        pointer('pointermove');
        frame();
        expect(tab === 'sculpt' ? [...live.heights] : [...paint.weights]).toEqual(changed);
        mounted.unmount();
        expect(commit).toHaveBeenCalledTimes(1);
        expect(props.onStrokeStart).toHaveBeenCalledTimes(1);
    });

    it('commits heights under the original mode before switching to terrain paint; a new release works normally', () => {
        const props = terrainProps();
        const mounted = renderHook((p: ComponentProps<typeof TerrainBrushTool>) => TerrainBrushTool(p), { initialProps: props });
        frame();
        pointer('pointerdown');
        frame();
        mounted.rerender({ ...props, settings: { ...props.settings, tab: 'paint', paintLayer: 1 } });
        expect(props.onHeightsCommit).toHaveBeenCalledTimes(1);
        expect(props.onPaintCommit).not.toHaveBeenCalled();
        frame();
        expect(paint.weights[49]).toBe(0);

        pointer('pointerdown', 9);
        frame();
        pointer('pointerup', 9, window);
        expect(props.onPaintCommit).toHaveBeenCalledTimes(1);
        expect(props.onStrokeStart).toHaveBeenCalledTimes(2);
    });

    it('settles a canceled region brush and discards a canceled copy rectangle', () => {
        const props = terrainProps();
        props.settings = { ...props.settings, tool: 'region' };
        const settle = vi.spyOn(live, 'settleRegion');
        const mounted = renderHook((p: ComponentProps<typeof TerrainBrushTool>) => TerrainBrushTool(p), { initialProps: props });
        frame();
        pointer('pointerdown');
        frame();
        pointer('lostpointercapture', 7, surface);
        expect(settle).toHaveBeenCalledTimes(1);
        const region = live.regionData?.slice();
        expect(region?.some(value => value > 0)).toBe(true);
        frame();
        expect(live.regionData).toEqual(region);

        mounted.rerender({ ...props, settings: { ...props.settings, tool: 'copy' } });
        pointer('pointerdown');
        harness.terrainHit!.point.set(3, 0, 3);
        frame();
        expect(TERRAIN_BRUSH_UNIFORMS.terrainBrushRect.value.z).toBe(3);
        pointer('pointercancel', 7, window);
        expect(terrainToolStore.get().region).toBeNull();
        expect(terrainToolStore.get().clip).toBeNull();
        expect(TERRAIN_BRUSH_UNIFORMS.terrainBrushRect.value.z).toBe(-1);
        expect(props.onHeightsCommit).not.toHaveBeenCalled();
    });
});

const instance = (x: number) => [x, 0, 0, 0, 0, 0, 1, 1, 1, 1];
const foliageProps = (tool: 'paint' | 'erase' | 'lasso') => {
    const type: FoliageType = {
        ...DEFAULT_FOLIAGE_TYPE, id: 'trees', modelId: 'tree', density: 100,
        instances: new Float32Array(tool === 'paint' ? [] : [...instance(0), ...instance(10)]),
    };
    const set: LevelObject = {
        id: 'foliage', levelId: 'level', modelId: '', name: 'Foliage', type: 'foliage_set',
        position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], foliageData: { types: [type] },
    };
    const view = { addPending: vi.fn(), hide: vi.fn(), showSelection: vi.fn() };
    mesh.userData.foliageViews = new Map([['trees', view]]);
    const props: ComponentProps<typeof FoliageTool> = {
        settings: { ...DEFAULT_FOLIAGE_TOOL_SETTINGS, tool, radius: 2 },
        onSettingsChange: vi.fn(), enabled: true, set, levelObjects: [set],
        transformSettings: { tool: 'translate', space: 'world', snapEnabled: false, snapGrid: 1, snapAngle: 15 },
        onSnapshot: vi.fn(), onTypesChange: vi.fn(),
    };
    return { props, view };
};

describe('foliage brush termination', () => {
    it.each(['paint', 'erase'] as const)('commits partial %s once and stops frame edits', tool => {
        const { props, view } = foliageProps(tool);
        const mounted = renderHook(() => FoliageTool(props));
        const edit = tool === 'paint' ? view.addPending : view.hide;
        pointer('pointerdown');
        frame();
        expect(edit).toHaveBeenCalled();
        const count = edit.mock.calls.length;
        pointer('pointercancel', 8, window);
        expect(props.onTypesChange).not.toHaveBeenCalled();
        pointer('pointercancel', 7, window);
        expect(props.onSnapshot).toHaveBeenCalledTimes(1);
        expect(props.onTypesChange).toHaveBeenCalledTimes(1);
        pointer('pointerup', 7, window);
        harness.foliageHit!.point.set(10, 0, 0);
        pointer('pointermove');
        frame();
        expect(edit).toHaveBeenCalledTimes(count);
        mounted.unmount();
        expect(props.onTypesChange).toHaveBeenCalledTimes(1);
    });

    it('does not delete selected instances while a partial erase stroke owns the pointer', () => {
        editorSession.complete(editorSession.beginTransition(), 'project', 'level', 0);
        try {
            const { props, view } = foliageProps('erase');
            const mounted = renderHook(() => FoliageTool(props));
            act(() => foliageToolStore.set({ selection: new Map([['trees', new Set([1])]]) }));
            pointer('pointerdown');
            frame();
            expect(view.hide).toHaveBeenCalled();
            act(() => foliageToolStore.command({ kind: 'remove-selected' }));
            expect(props.onSnapshot).not.toHaveBeenCalled();
            expect(props.onTypesChange).not.toHaveBeenCalled();
            pointer('pointercancel', 7, window);
            expect(props.onSnapshot).toHaveBeenCalledTimes(1);
            expect(props.onTypesChange).toHaveBeenCalledTimes(1);
            expect(props.onTypesChange).toHaveBeenCalledWith([
                expect.objectContaining({ instances: new Float32Array(instance(10)) }),
            ]);
            mounted.unmount();
        } finally {
            editorSession.close(editorSession.beginTransition());
        }
    });

    it('stops a canceled lasso without changing the authored instances', () => {
        const { props } = foliageProps('lasso');
        renderHook(() => FoliageTool(props));
        pointer('pointerdown');
        frame();
        expect([...foliageToolStore.get().selection.get('trees') ?? []]).toEqual([0]);
        pointer('pointercancel', 7, window);
        harness.foliageHit!.point.set(10, 0, 0);
        pointer('pointermove');
        frame();
        expect([...foliageToolStore.get().selection.get('trees') ?? []]).toEqual([0]);
        expect(props.onSnapshot).not.toHaveBeenCalled();
        expect(props.onTypesChange).not.toHaveBeenCalled();
    });

    it('commits a paint stroke when changing to lasso and allows a subsequent ordinary stroke', () => {
        const { props, view } = foliageProps('paint');
        const mounted = renderHook((p: ComponentProps<typeof FoliageTool>) => FoliageTool(p), { initialProps: props });
        pointer('pointerdown');
        frame();
        expect(view.addPending).toHaveBeenCalled();
        mounted.rerender({ ...props, settings: { ...props.settings, tool: 'lasso' } });
        expect(props.onTypesChange).toHaveBeenCalledTimes(1);
        expect(props.onSnapshot).toHaveBeenCalledTimes(1);
        pointer('pointerup', 7, window);
        frame();
        expect(props.onTypesChange).toHaveBeenCalledTimes(1);

        mounted.rerender(props);
        pointer('pointerdown', 9);
        frame();
        pointer('pointerup', 9, window);
        expect(props.onTypesChange).toHaveBeenCalledTimes(2);
        expect(props.onSnapshot).toHaveBeenCalledTimes(2);
    });
});

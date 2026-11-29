import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { RefineWithAi } from '../../components/Texturing/Paint/RefineWithAi';
import type { TextureGraphSession } from '../../components/Texturing/textureGraphSession';
import { materialLibrary, type MaterialAsset } from '../../runtime/materials/materialLibrary';
import { createMaterialGraph } from '../../runtime/materials/materialGraph';
import { createNode } from '../../texturing/graph/document';
import { TextureGraphEvaluator } from '../../texturing/graph/evaluator';
import { readStoredGraph, type StoredTextureGraph } from '../../texturing/graph/stored';
import type { TextureGraph } from '../../texturing/graph/types';
import type { AiMapRole } from '../../texturing/paint/photoMaterial';
import { projectService, type ProjectStatus } from '../../utils/projectService';

const mocks = vi.hoisted(() => ({ make: vi.fn(), store: vi.fn() }));
vi.mock('../../components/Texturing/Paint/aiMaps', () => ({
    AI_MAPS_LARGEST: 1024,
    aiMapsModel: async () => ({ id: 'test-model', name: 'Test model' }),
    aiMapsCost: () => null,
    makeAiMaps: mocks.make,
}));
vi.mock('../../components/Texturing/useTextureStore', () => ({ useTextureStore: () => ({ store: mocks.store }) }));
vi.mock('../../texturing/png', () => ({ encodePng: async () => new Blob(['png'], { type: 'image/png' }) }));

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
};
const maps: { role: AiMapRole; texture: string }[] = [{ role: 'roughness', texture: 'ai-roughness' }];

const fixture = () => {
    const photo = { ...createNode('bitmap', 0, 0, { texture: 'photo-a' }), name: 'Photo' };
    const levels = createNode('levels', 100, 0, { outHigh: { $bind: 'lighting' } });
    const colour = createNode('output', 200, 0, { channel: 'baseColor' });
    const roughness = createNode('output', 200, 100, { channel: 'roughness' });
    const graph: TextureGraph = {
        version: 1, size: { w: 4, h: 4 }, seed: 1,
        nodes: [photo, levels, colour, roughness],
        links: [
            { from: photo.id, fromOutput: 'out', to: levels.id, toInput: 'in' },
            { from: levels.id, fromOutput: 'out', to: colour.id, toInput: 'in' },
            { from: photo.id, fromOutput: 'out', to: roughness.id, toInput: 'in' },
        ],
        parameters: [
            { name: 'lighting', label: 'Lighting', kind: 'float', default: 0.8 },
            { name: 'roughLow', label: 'Roughness', kind: 'float', default: 0.3 },
        ],
    };
    let stored: StoredTextureGraph = { graph, values: {}, bakeSize: 10, layout: 'engine' };
    const asset: MaterialAsset = { id: 'photo-material', name: 'Photo', graph: createMaterialGraph() };
    const document = () => ({ ...asset, textureGraph: stored as unknown as Record<string, unknown> });
    const gpu = {
        maxSize: 4096, memory: { live: 0, idle: 0 },
        onRestored: () => () => undefined,
        image: (width: number, height: number, kind: string, precision: number) => ({ target: {}, width, height, kind, precision }),
        release: () => undefined, retain: (image: unknown) => image, constant: () => ({}),
        clear: () => undefined, pass: async () => undefined, readPixelLater: async () => null,
        readRgba8Later: vi.fn(async (image: { width: number; height: number }) => new Uint8Array(image.width * image.height * 4)),
    };
    const textures = new Map(['photo-a', 'photo-b'].map((id) => {
        const texture = new THREE.Texture();
        texture.image = { width: 16, height: 16 };
        return [id, texture] as const;
    }));
    const evaluator = new TextureGraphEvaluator(gpu as never, () => undefined, (id) => textures.get(id) ?? null);
    const session = { gpu, evaluator, state: (id: string) => evaluator.state(id), external: {}, externalVersion: '', time: 0, playing: false } as unknown as TextureGraphSession;
    const cook = async () => {
        const doc = readStoredGraph(document().textureGraph);
        const states = await evaluator.evaluate({ graph: doc.graph, parameters: doc.values, targets: [colour.id], external: {}, externalVersion: '', time: 0 });
        expect(states.get(colour.id)?.error).toBeUndefined();
        expect(states.get(colour.id)?.outputs.out).toBeDefined();
    };
    const edit = (update: (draft: StoredTextureGraph) => void) => {
        stored = structuredClone(stored);
        update(stored);
        materialLibrary.upsert(document());
    };
    const onGraph = vi.fn();
    const mount = () => render(<RefineWithAi session={session} graph={stored.graph} materialId={asset.id} name={asset.name} onGraph={onGraph} />);
    materialLibrary.replaceAll([document()]);
    return { asset, photo, colour, gpu, evaluator, cook, edit, onGraph, mount };
};

let status: ProjectStatus;
const listeners = new Set<(value: ProjectStatus) => void>();
beforeEach(() => {
    status = { ...projectService.getStatus(), projectId: 'project-a', busy: false, readOnly: false };
    vi.spyOn(projectService, 'getStatus').mockImplementation(() => status);
    vi.spyOn(projectService, 'subscribe').mockImplementation((listener) => {
        listeners.add(listener);
        listener(status);
        return () => { listeners.delete(listener); };
    });
    mocks.make.mockReset();
    mocks.store.mockReset();
});
afterEach(() => {
    cleanup();
    materialLibrary.replaceAll([]);
    listeners.clear();
    vi.restoreAllMocks();
});
const begin = async () => {
    const response = deferred<typeof maps>();
    mocks.make.mockReturnValueOnce(response.promise);
    fireEvent.click(await screen.findByRole('button', { name: 'Refine with AI' }));
    await waitFor(() => expect(mocks.make).toHaveBeenCalledTimes(1));
    return response;
};
const complete = async (response: ReturnType<typeof deferred<typeof maps>>) => {
    await act(async () => { response.resolve(maps); await response.promise; });
};

describe('photo AI map input provenance', () => {
    it('keeps an unrelated layout or parameter edit and attaches the result once', async () => {
        const f = fixture();
        await f.cook();
        f.mount();
        const response = await begin();
        f.edit((draft) => { draft.graph.nodes[0].x = 987; draft.values.roughLow = 0.9; });
        // Deliberately do not recook: the colour is still the same cached result.
        await complete(response);
        expect(f.onGraph).toHaveBeenCalledTimes(1);
        const applied = f.onGraph.mock.calls[0][0] as TextureGraph;
        expect(applied.nodes[0].x).toBe(987);
        expect(applied.nodes.find((node) => node.name === 'AI roughness')?.params.texture).toBe('ai-roughness');
        expect(mocks.make).toHaveBeenCalledTimes(1);
        f.evaluator.dispose();
    });

    it.each(['source', 'parameter'] as const)('does not apply maps after a relevant %s change, even before a queued redraw', async (kind) => {
        const f = fixture();
        await f.cook();
        f.mount();
        const response = await begin();
        f.edit((draft) => {
            if (kind === 'source') draft.graph.nodes[0].params.texture = 'photo-b';
            else draft.values.lighting = 0.2;
        });
        await complete(response);
        expect(f.onGraph).not.toHaveBeenCalled();
        expect(screen.getByRole('status').textContent).toContain('saved in Photos');
        await f.cook();
        fireEvent.click(screen.getByRole('button', { name: 'Apply matching maps' }));
        expect(f.onGraph).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toContain('does not match');
        f.edit((draft) => {
            draft.graph.nodes[0].params.texture = 'photo-a';
            delete draft.values.lighting;
            draft.graph.nodes[0].x = 42;
        });
        await f.cook();
        fireEvent.click(screen.getByRole('button', { name: 'Apply matching maps' }));
        expect(f.onGraph).toHaveBeenCalledTimes(1);
        expect((f.onGraph.mock.calls[0][0] as TextureGraph).nodes[0].x).toBe(42);
        expect(mocks.make).toHaveBeenCalledTimes(1);
        f.evaluator.dispose();
    });

    it('never submits a stale cached image while a colour edit awaits its redraw', async () => {
        const f = fixture();
        await f.cook();
        f.mount();
        f.edit((draft) => { draft.values.lighting = 0.1; });
        fireEvent.click(await screen.findByRole('button', { name: 'Refine with AI' }));
        await screen.findByRole('button', { name: 'Try again' });
        expect(mocks.make).not.toHaveBeenCalled();
        expect(f.gpu.readRgba8Later).not.toHaveBeenCalled();
        f.evaluator.dispose();
    });

    it.each(['delete', 'switch', 'unmount'] as const)('revokes ownership on %s before the deferred provider resolves', async (kind) => {
        const f = fixture();
        await f.cook();
        const mounted = f.mount();
        const response = await begin();
        const owner = mocks.make.mock.calls[0][4] as { scope: { isCurrent: () => boolean }; signal: AbortSignal };
        expect(owner.scope.isCurrent()).toBe(true);
        act(() => {
            if (kind === 'delete') materialLibrary.remove(f.asset.id);
            else if (kind === 'switch') {
                status = { ...status, projectId: 'project-b' };
                for (const listener of listeners) listener(status);
                // Reusing a material id must not transfer ownership.
                materialLibrary.replaceAll([{ ...f.asset, textureGraph: {} }]);
            } else mounted.unmount();
        });
        expect(owner.signal.aborted).toBe(true);
        expect(owner.scope.isCurrent()).toBe(false);
        await complete(response);
        expect(f.onGraph).not.toHaveBeenCalled();
        f.evaluator.dispose();
    });

    it('keeps the paid textures without attaching or rerunning them when review is dismissed', async () => {
        const f = fixture();
        await f.cook();
        f.mount();
        const response = await begin();
        f.edit((draft) => { draft.values.lighting = 0.1; });
        await complete(response);
        fireEvent.click(screen.getByRole('button', { name: 'Keep in library' }));
        expect(f.onGraph).not.toHaveBeenCalled();
        expect(mocks.make).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Refine with AI' })).toBeDefined();
        f.evaluator.dispose();
    });
});

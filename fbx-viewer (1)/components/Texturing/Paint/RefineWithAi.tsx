import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { frontendDiagnostics } from '../../../diagnostics/runtime';
import { describeProviderFailure, type InferenceScope, type ProviderModel } from '../../../services/HostProviderService';
import { materialLibrary } from '../../../runtime/materials/materialLibrary';
import { projectService } from '../../../utils/projectService';
import { readStoredGraph, type StoredTextureGraph } from '../../../texturing/graph/stored';
import type { GpuImage } from '../../../texturing/gpu/textureGpu';
import { formatCost } from '../../../services/providerPricing';
import type { TextureGraph } from '../../../texturing/graph/types';
import { encodePng } from '../../../texturing/png';
import { isPhotoGraph, withAiMaps, type AiMapRole } from '../../../texturing/paint/photoMaterial';
import { SparklesIcon } from '../../UI/Icons';
import { Button, Spinner } from '../../UI/kit';
import type { TextureGraphSession } from '../textureGraphSession';
import { useTextureStore } from '../useTextureStore';
import { AI_MAPS_LARGEST, aiMapsCost, aiMapsModel, makeAiMaps } from './aiMaps';

/**
 * The evaluator already fingerprints resolved settings, upstream wires, texture versions,
 * dimensions, external inputs and time. Check the current document against its cached render
 * (not just session.busy: a redraw may be queued but not started). Read the actual base-colour
 * output, including the selected output pin of a multi-output/material node.
 * This is used only for a material opened on its own, not an in-context subgraph preview.
 */
export const renderedPhotoColour = (session: TextureGraphSession, stored: StoredTextureGraph): { signature: string; image: GpuImage } | null => {
    const { graph, values } = stored;
    if (!isPhotoGraph(graph) || session.playing) return null;
    const output = graph.nodes.find((node) => node.type === 'output' && node.params.channel === 'baseColor');
    const link = output && graph.links.find((each) => each.to === output.id && each.toInput === 'in');
    if (!output || !link) return null;
    if (!session.evaluator.upToDate({
        graph, parameters: values, external: session.external, externalVersion: session.externalVersion,
        time: session.time, targets: [output.id],
    })) return null;
    const state = session.state(output.id);
    const image = state?.outputs.out;
    if (!state || state.error || !image) return null;
    return { signature: JSON.stringify([output.id, link.from, link.fromOutput, state.signature]), image };
};

/** The picture actually selected for submission, top row first, as PNG. */
const pictureOf = async (session: TextureGraphSession, image: GpuImage): Promise<Blob | null> => {
    const { width, height } = image;
    const bytes = await session.gpu.readRgba8Later(image);
    if (!bytes) return null;
    // The GPU reads the bottom row first.
    const rows = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) rows.set(bytes.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
    for (let i = 3; i < rows.length; i += 4) rows[i] = 255;
    const scale = Math.min(1, AI_MAPS_LARGEST / Math.max(width, height));
    if (scale === 1) return encodePng(rows, width, height);
    const full = document.createElement('canvas');
    full.width = width;
    full.height = height;
    full.getContext('2d')?.putImageData(new ImageData(rows, width, height), 0, 0);
    const small = document.createElement('canvas');
    small.width = Math.round(width * scale);
    small.height = Math.round(height * scale);
    const context = small.getContext('2d');
    if (!context) return null;
    context.imageSmoothingQuality = 'high';
    context.drawImage(full, 0, 0, small.width, small.height);
    return new Promise((resolve) => small.toBlob(resolve, 'image/png'));
};

/**
 * Refine with AI, for a graph made from photos, shown only while a provider for surface maps is set up:
 * the graph's tiled colour with its lighting taken out goes to the AI, and the maps it gives back come
 * into the graph beside its own, mixed by an AI maps parameter (photoMaterial.withAiMaps). Says what
 * it comes to before it runs.
 */
export const RefineWithAi: React.FC<{
    session: TextureGraphSession;
    graph: TextureGraph;
    materialId: string;
    /** The material's name, for the maps' names in the library. */
    name: string;
    onGraph: (next: TextureGraph) => void;
}> = ({ session, graph, materialId, name, onGraph }) => {
    const { store } = useTextureStore();
    const [model, setModel] = useState<ProviderModel | null>(null);
    const [state, setState] = useState<'idle' | 'making' | 'failed' | 'review'>('idle');
    const [failure, setFailure] = useState<string | null>(null);
    type Maps = { role: AiMapRole; texture: string }[];
    type Request = { scope: InferenceScope; controller: AbortController; stop: () => void };
    const active = useRef<Request | null>(null);
    const review = useRef<{ request: Request; signature: string; maps: Maps } | null>(null);
    const latestOnGraph = useRef(onGraph);
    useLayoutEffect(() => { latestOnGraph.current = onGraph; }, [onGraph]);
    useLayoutEffect(() => () => {
        active.current?.stop();
        review.current = null;
    }, [session, materialId]);
    const photo = isPhotoGraph(graph);
    useEffect(() => {
        if (!photo) return;
        let live = true;
        void aiMapsModel().then((found) => { if (live) setModel(found); });
        return () => { live = false; };
    }, [photo]);
    if ((!photo && state !== 'making' && state !== 'review') || !model) return null;
    // The graph's size is in powers of two.
    const cost = aiMapsCost(model, 2 ** Math.max(graph.size.w, graph.size.h));
    const refined = graph.nodes.some((node) => node.type === 'bitmap' && node.name?.startsWith('AI '));

    // Read from the live library, never the last rendered props or a fallback asset that
    // could resurrect a deleted material. Only the colour dependency signature must match:
    // layout, other channels, and unrelated parameter edits are intentionally preserved.
    const current = (request: Request) => {
        if (!request.scope.isCurrent()) return null;
        const asset = materialLibrary.get(materialId);
        if (!asset?.textureGraph) return null;
        const stored = readStoredGraph(asset.textureGraph);
        const source = renderedPhotoColour(session, stored);
        return source && { stored, source };
    };

    const publish = (request: Request, signature: string, maps: Maps): boolean => {
        const target = current(request);
        if (!target || target.source.signature !== signature) return false;
        latestOnGraph.current(withAiMaps(target.stored.graph, maps));
        review.current = null;
        request.stop();
        setFailure(null);
        setState('idle');
        return true;
    };

    const refine = async () => {
        // The ref is synchronous: even two clicks before React repaints cannot buy two runs.
        if (active.current) return;
        const { projectId, busy, readOnly } = projectService.getStatus();
        if (!projectId || busy || readOnly || !materialLibrary.get(materialId)?.textureGraph) {
            setFailure('Open a writable project and a photo material before refining.');
            setState('failed');
            return;
        }
        const generation = materialLibrary.generation;
        const controller = new AbortController();
        let unsubscribeProject: (() => void) | undefined;
        let unsubscribeLibrary: (() => void) | undefined;
        const request: Request = {
            controller,
            scope: {
                projectId,
                isCurrent: () => {
                    const status = projectService.getStatus();
                    return active.current === request && !controller.signal.aborted
                        && status.projectId === projectId && !status.busy && !status.readOnly
                        && materialLibrary.generation === generation
                        && !!materialLibrary.get(materialId)?.textureGraph;
                },
            },
            stop: () => {
                if (active.current === request) active.current = null;
                controller.abort();
                unsubscribeProject?.();
                unsubscribeLibrary?.();
            },
        };
        active.current = request;
        const invalidate = () => {
            if (request.scope.isCurrent()) return;
            request.stop();
            review.current = null;
            setState('idle');
            setFailure(null);
        };
        unsubscribeProject = projectService.subscribe(invalidate);
        unsubscribeLibrary = materialLibrary.subscribe(invalidate);
        if (!request.scope.isCurrent()) {
            request.stop();
            return;
        }
        setState('making');
        setFailure(null);
        try {
            const submitted = current(request)?.source;
            if (!submitted) throw new Error('The colour is not drawn yet: pause playback or wait for the graph to finish drawing, then try again.');
            const colour = await pictureOf(session, submitted.image);
            const sourceIsCurrent = () => current(request)?.source.signature === submitted.signature;
            if (!request.scope.isCurrent()) return;
            if (!colour || !sourceIsCurrent()) throw new Error('The colour changed before submission. No AI request was sent; try again when it is drawn.');
            const maps = await makeAiMaps(colour, model, name, (blob, mapName, size, folder) => store(blob, mapName, size, folder, controller.signal), {
                scope: request.scope, signal: controller.signal, sourceIsCurrent,
            });
            if (!request.scope.isCurrent()) return;
            if (publish(request, submitted.signature, maps)) return;
            // The paid pictures are ordinary project textures in Photos. Never attach mismatched
            // maps. The user may restore the matching colour and apply without paying again.
            review.current = { request, signature: submitted.signature, maps };
            setState('review');
        } catch (error) {
            if (!request.scope.isCurrent()) return;
            request.stop();
            frontendDiagnostics.failure('photo_ai_maps_failed', error);
            setState('failed');
            setFailure(describeProviderFailure(error instanceof Error ? error.message : undefined) || 'The AI could not make maps for this colour.');
        }
    };

    const applyReviewed = () => {
        const result = review.current;
        if (!result || !result.request.scope.isCurrent()) return;
        if (!publish(result.request, result.signature, result.maps)) {
            setFailure('The rendered colour does not match the submitted colour yet. Restore its source and settings, and wait for it to finish drawing.');
        }
    };

    const keepInLibrary = () => {
        review.current?.request.stop();
        review.current = null;
        setFailure(null);
        setState('idle');
    };

    return (
        <div className="space-y-1.5 border-t border-line pt-2">
            <div className="flex items-center gap-1.5">
                <span className="flex-1 text-2xs font-semibold text-ink-2">AI matching maps</span>
                {cost !== null && state !== 'making' && <span className="text-2xs tabular-nums text-ink-3">About {formatCost(cost)}</span>}
            </div>
            <p className="text-2xs leading-snug text-ink-3">
                Sends the tiled colour, with its lighting taken out, to an AI, and mixes the normal, roughness, metal and height it gives back with the ones worked out here. AI maps mixed in, under Parameters, sets how much.
            </p>
            {failure && <p role="alert" className="text-2xs leading-snug text-bad">{failure}</p>}
            {state === 'review' ? (
                <>
                    <p role="status" className="text-2xs leading-snug text-ink-2">
                        The maps were saved in Photos, but the current rendered colour could not be matched to the submitted image. Nothing was changed in the graph. Restore the submitted colour to apply these maps without another AI request, or keep them in the library for manual use.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" onClick={applyReviewed}>Apply matching maps</Button>
                        <Button size="sm" onClick={keepInLibrary}>Keep in library</Button>
                    </div>
                </>
            ) : (
                <Button size="sm" icon={state === 'making' ? <Spinner /> : <SparklesIcon size={12} />} disabled={state === 'making'} onClick={() => void refine()}>
                    {state === 'making' ? 'The AI is making maps…' : state === 'failed' ? 'Try again' : refined ? 'Refine with AI again' : 'Refine with AI'}
                </Button>
            )}
        </div>
    );
};

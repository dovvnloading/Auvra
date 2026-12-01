import { hostProviderService, type InferenceScope, type ProviderModel } from '../../../services/HostProviderService';
import { projectService } from '../../../utils/projectService';
import { estimateJobCost } from '../../../services/providerPricing';
import { textureService } from '../../../services/TextureGenerationService';
import type { AiMapRole } from '../../../texturing/paint/photoMaterial';
import type { StorePicture } from './photoImport';

/**
 * THE AI MATCHING-MAPS STEP FOR PHOTO MATERIALS
 *
 * A photo material's tiled colour, with its lighting taken out (never the raw photo, whose light and
 * edges would be read into the maps), sent to the provider set up for surface maps; the normal,
 * roughness, metal and height it gives back line up with that colour, and are kept in the texture
 * library for the graph to mix with its own (photoMaterial.withAiMaps).
 */

const MAPS_PROVIDER = 'fal';
const ROLES: readonly AiMapRole[] = ['normal', 'roughness', 'metalness', 'height'];
/** The largest side sent. */
export const AI_MAPS_LARGEST = 1024;

/** The model that makes surface maps, when a provider for them is set up; null otherwise. */
export const aiMapsModel = async (): Promise<ProviderModel | null> => {
    try {
        return (await hostProviderService.listModels(MAPS_PROVIDER, 'media.maps'))[0] ?? null;
    } catch {
        return null;
    }
};

/** About what refining a colour `side` pixels across comes to, in micro-USD (null when not known). */
export const aiMapsCost = (model: ProviderModel, side: number): number | null => estimateJobCost(model, (Math.min(side, AI_MAPS_LARGEST) ** 2) / 1_000_000);

/**
 * Maps made by `model` for `colour` (a PNG), kept in the texture library under Photos named after
 * `baseName`. The host's own copies are let go once kept here.
 */
export const makeAiMaps = async (
    colour: Blob, model: ProviderModel, baseName: string, store: StorePicture,
    owner: { scope: InferenceScope; signal: AbortSignal; sourceIsCurrent: () => boolean },
): Promise<{ role: AiMapRole; texture: string }[]> => {
    const { scope, signal, sourceIsCurrent } = owner;
    const assertOwner = () => {
        signal.throwIfAborted();
        if (!scope.isCurrent()) throw new Error('The photo refinement no longer belongs to the active editor.');
    };
    const assertSource = () => {
        assertOwner();
        if (!sourceIsCurrent()) throw new Error('The colour changed before submission. No AI request was sent.');
    };
    assertSource();
    const assetId = await textureService.ingestPicture(colour, signal);
    assertSource();
    const route = await hostProviderService.loadConfiguredRoute('media.maps');
    assertSource();
    if (route?.modelId !== model.id || route?.providerId !== MAPS_PROVIDER) {
        await hostProviderService.routeCapability(MAPS_PROVIDER, 'media.maps', model.id);
    }
    assertSource();
    // Revalidate even inside the host's asynchronous route/dispatch queue. After dispatch,
    // source edits may continue; only ownership is required to retain the paid pictures.
    const job = await textureService.submit(assetId, 'Surface maps for this texture', 'media.maps', {
        ...scope, isCurrent: () => scope.isCurrent() && sourceIsCurrent(),
    });
    try {
        assertOwner();
        const preview = await textureService.follow(job, undefined, undefined, scope);
        const maps = preview.maps ?? [];
        const kept: { role: AiMapRole; texture: string }[] = [];
        try {
            assertOwner();
            for (const map of maps) {
                assertOwner();
                if (!(ROLES as readonly string[]).includes(map.role)) continue;
                const response = await fetch(map.previewUrl, { signal });
                if (!response.ok) throw new Error('The AI map could not be read.');
                const blob = await response.blob();
                assertOwner();
                const bitmap = await createImageBitmap(blob);
                const size = { width: bitmap.width, height: bitmap.height };
                bitmap.close();
                assertOwner();
                kept.push({ role: map.role as AiMapRole, texture: await store(blob, `${baseName} AI ${map.role}`, size, 'Photos') });
            }
            assertOwner();
        } finally {
            const urls = new Set([preview.previewUrl, ...maps.map((map) => map.previewUrl)]);
            for (const url of urls) if (url) URL.revokeObjectURL(url);
            // Only discard host previews in their original project. If it has closed, leave
            // the native job/preview records with that project rather than address the new one.
            if (projectService.getStatus().projectId === scope.projectId) {
                const ids = new Set([preview.previewAssetId, ...maps.map((map) => map.previewAssetId)]);
                for (const id of ids) void textureService.discard(job.jobId, id).catch(() => undefined);
            }
        }
        if (!kept.length) throw new Error('The AI gave back no maps for this colour.');
        return kept;
    } catch (error) {
        // Best-effort cancellation on editor close or project change; always address the
        // original owner, even if the job acknowledgement arrived after the switch.
        if (!scope.isCurrent()) void hostProviderService.cancelInference(job.jobId, scope.projectId).catch(() => undefined);
        throw error;
    }
};

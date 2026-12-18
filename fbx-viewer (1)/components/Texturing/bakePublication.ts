import { frontendDiagnostics } from '../../diagnostics/runtime';
import type { MaterialAsset } from '../../runtime/materials/materialLibrary';
import { readStoredGraph, type StoredTextureGraph } from '../../texturing/graph/stored';
import type { ChannelTextureIds } from '../../texturing/materialOutput';

/** What a set of baked pictures was made from, fixed when Update material was pressed. */
export interface BakedFrom {
    signature: string;
    size: StoredTextureGraph['bakeSize'];
}

export interface PublishBakedPictures {
    assetId: string;
    /** The new pictures, already stored. */
    ids: ChannelTextureIds;
    bakedFrom: BakedFrom;
    /** The project the bake started in. */
    projectAtStart: string | null;
    currentProjectId: () => string | null;
    library: { get(id: string): MaterialAsset | undefined; upsert(asset: MaterialAsset): void };
    /** The material with its pictures replaced (graph and picture references). */
    rewrite: (current: MaterialAsset) => Pick<MaterialAsset, 'graph' | 'pictures'>;
    /** The signature a stored graph has now, to tell whether the pictures are already behind it. */
    signatureOf: (stored: StoredTextureGraph) => string;
    onSave: (next: MaterialAsset, immediately?: boolean) => void | Promise<boolean>;
    /** Removes stored pictures nothing uses any more. */
    discard: (ids: string[]) => unknown;
}

/**
 * Puts newly baked pictures on the material, labelled with what they were made from, and keeps
 * edits made to the graph while they were drawn. Nothing is reported as done unless the project
 * saved it: a refused save puts the material back as it was and throws, and the caller removes
 * the new pictures, which nothing uses. The old pictures are removed only after the save.
 * Returns whether the graph has changed since, so the pictures are already behind it.
 */
export const publishBakedPictures = async (options: PublishBakedPictures): Promise<{ behind: boolean }> => {
    const current = options.library.get(options.assetId);
    if (!current || options.currentProjectId() !== options.projectAtStart) {
        throw new Error(current
            ? 'The project changed while the pictures were being made, so they were not used.'
            : 'The material was removed while its pictures were being made, so they were not used.');
    }
    const latestStored = readStoredGraph(current.textureGraph);
    const previous = Object.values(latestStored.baked?.textures ?? {}).filter((id): id is string => Boolean(id));
    const next: MaterialAsset = {
        ...current,
        // Only the material's pictures change; a surface graph edited by hand keeps its edits.
        ...options.rewrite(current),
        textureGraph: {
            ...latestStored,
            baked: { textures: options.ids, signature: options.bakedFrom.signature, size: options.bakedFrom.size, at: Date.now() },
        } as unknown as Record<string, unknown>,
    };
    options.library.upsert(next);
    // The old pictures go once the project has the material without them, or their removal
    // reads the material as it was and clashes with its save.
    let saved: boolean | void;
    try {
        saved = await options.onSave(next, true);
    } catch (error) {
        if (options.library.get(options.assetId) === next) options.library.upsert(current);
        frontendDiagnostics.failure('texture_graph_publish_failed', error);
        throw error;
    }
    if (saved === false) {
        if (options.library.get(options.assetId) === next) options.library.upsert(current);
        frontendDiagnostics.failure('texture_graph_publish_refused', new Error('The project refused the material with its new pictures.'));
        throw new Error('The project did not take the new pictures, so the material still uses its previous ones. Try Update material again.');
    }
    const kept = new Set(Object.values(options.ids));
    const unused = previous.filter((id) => !kept.has(id));
    if (unused.length) void options.discard(unused);
    return { behind: options.signatureOf(latestStored) !== options.bakedFrom.signature };
};

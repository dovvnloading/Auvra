import { describe, expect, it, vi } from 'vitest';
import { publishBakedPictures, type PublishBakedPictures } from '../../components/Texturing/bakePublication';
import type { MaterialAsset } from '../../runtime/materials/materialLibrary';
import type { MaterialGraph } from '../../runtime/materials/materialGraph';
import { readStoredGraph } from '../../texturing/graph/stored';
import type { ChannelTextureIds } from '../../texturing/materialOutput';

const ids = (map: Record<string, string>) => map as unknown as ChannelTextureIds;

/** A material whose texture graph last made `old-1`, at size 10. */
const material = (): MaterialAsset => ({
    id: 'mat',
    name: 'Bricks',
    graph: { nodes: [], links: [] } as unknown as MaterialGraph,
    pictures: { base: 'old-1' },
    textureGraph: { bakeSize: 10, baked: { textures: { base: 'old-1' }, signature: 'size-10', size: 10, at: 1 } },
});

const setup = (overrides: Partial<PublishBakedPictures> = {}) => {
    const assets = new Map<string, MaterialAsset>([['mat', material()]]);
    const library = { get: (id: string) => assets.get(id), upsert: vi.fn((asset: MaterialAsset) => { assets.set(asset.id, asset); }) };
    const discard = vi.fn();
    const onSave = vi.fn(async () => true);
    const options: PublishBakedPictures = {
        assetId: 'mat',
        ids: ids({ base: 'new-1' }),
        // Pressed at size 10.
        bakedFrom: { signature: 'size-10', size: 10 },
        projectAtStart: 'project-1',
        currentProjectId: () => 'project-1',
        library,
        rewrite: (current) => ({ graph: current.graph, pictures: { base: 'new-1' } }),
        // The test's signature stands for everything the pictures depend on, here just their size.
        signatureOf: (stored) => `size-${stored.bakeSize}`,
        onSave,
        discard,
        ...overrides,
    };
    return { assets, library, discard, onSave, options };
};

describe('publishing baked pictures', () => {
    it('labels the pictures with what was drawn and removes the old ones after the save', async () => {
        const { assets, discard, onSave, options } = setup();
        await expect(publishBakedPictures(options)).resolves.toEqual({ behind: false });
        expect(onSave).toHaveBeenCalledWith(assets.get('mat'), true);
        const stored = readStoredGraph(assets.get('mat')!.textureGraph);
        expect(stored.baked).toMatchObject({ textures: { base: 'new-1' }, signature: 'size-10', size: 10 });
        expect(assets.get('mat')!.pictures).toEqual({ base: 'new-1' });
        expect(discard).toHaveBeenCalledWith(['old-1']);
    });

    it('keeps a picture size changed while drawing, but labels the pictures with the size drawn and reports them behind', async () => {
        const { assets, options } = setup();
        // Changed to size 12 while the pictures were drawn at 10.
        assets.set('mat', { ...material(), textureGraph: { ...material().textureGraph, bakeSize: 12 } });
        await expect(publishBakedPictures(options)).resolves.toEqual({ behind: true });
        const stored = readStoredGraph(assets.get('mat')!.textureGraph);
        expect(stored.bakeSize).toBe(12);
        expect(stored.baked).toMatchObject({ signature: 'size-10', size: 10 });
    });

    it('puts the material back and keeps its old pictures when the project refuses the save', async () => {
        const { assets, discard, options } = setup({ onSave: vi.fn(async () => false) });
        const before = assets.get('mat');
        await expect(publishBakedPictures(options)).rejects.toThrow(/did not take the new pictures/);
        expect(assets.get('mat')).toBe(before);
        expect(discard).not.toHaveBeenCalled();
    });

    it('puts the material back when the save fails outright', async () => {
        const { assets, discard, options } = setup({ onSave: vi.fn(async () => { throw new Error('Host gone'); }) });
        const before = assets.get('mat');
        await expect(publishBakedPictures(options)).rejects.toThrow('Host gone');
        expect(assets.get('mat')).toBe(before);
        expect(discard).not.toHaveBeenCalled();
    });

    it('does not bring back a material removed while its pictures were drawn', async () => {
        const { assets, library, onSave, options } = setup();
        assets.delete('mat');
        await expect(publishBakedPictures(options)).rejects.toThrow(/was removed/);
        expect(library.upsert).not.toHaveBeenCalled();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('does not write into a project opened while the pictures were drawn', async () => {
        const { library, onSave, options } = setup({ currentProjectId: () => 'project-2' });
        await expect(publishBakedPictures(options)).rejects.toThrow(/project changed/);
        expect(library.upsert).not.toHaveBeenCalled();
        expect(onSave).not.toHaveBeenCalled();
    });
});

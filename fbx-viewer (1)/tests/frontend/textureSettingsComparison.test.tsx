import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureSettingsDialog } from '../../components/UI/Browser/TextureSettingsDialog';
import { clearTextureSettings } from '../../texturing/textureSettings';
import type { DecodedPicture } from '../../texturing/textureDecode';
import { encodeLevel, type EncodedLevel, type MaterialTextureFormat } from '../../utils/textureCompression/materialTextureEncoder';
import type { TextureData } from '../../types';

const pipeline = vi.hoisted(() => ({ decode: vi.fn(), encode: vi.fn() }));
vi.mock('../../texturing/texturePipeline', () => ({ decodePictureOffPage: pipeline.decode, encodeTextureOffPage: pipeline.encode }));
vi.mock('../../runtime/materials/materialLibrary', () => ({ materialLibrary: { reloadTexture: vi.fn() } }));
vi.mock('../../texturing/materialTextureLoader', () => ({ compressionSupport: () => ({ bptc: true, rgtc: true }) }));

const texture: TextureData = {
    id: 'comparison', name: 'Colour.png', url: 'blob:original', dimensions: { width: 8, height: 8 }, settings: { compression: 'bc7' },
};

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

function picture(width = 8, height = 8, colour = 0.25): DecodedPicture {
    const rgba = new Float32Array(width * height * 4);
    for (let i = 0; i < rgba.length; i += 4) rgba.set([colour, 0.5, 0.75, 1], i);
    return { width, height, depth: 8, channels: 4, hdr: false, rgba };
}

function level(format: MaterialTextureFormat, colour: number, width = 8, height = 8): EncodedLevel[] {
    const bytes = new Uint8Array(width * height * 4);
    for (let i = 0; i < bytes.length; i += 4) bytes.set([colour, colour, colour, 255], i);
    return [{ width, height, data: encodeLevel(bytes, width, height, format) }];
}

// Capture the actual pixel writes instead of needing a browser canvas implementation in jsdom.
const painted = new Map<HTMLCanvasElement, Uint8ClampedArray>();
const beforeCanvas = () => screen.getByLabelText('As imported') as HTMLCanvasElement;
const afterCanvas = () => screen.getByLabelText('As kept') as HTMLCanvasElement;
const choose = (label: string, option: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: label }));
    fireEvent.click(screen.getByRole('option', { name: option }));
};
const pending = () => screen.getByText('Compressing…');
const ready = () => expect(afterCanvas()).toBeVisible();
const pendingEncode = () => deferred<EncodedLevel[]>();

beforeEach(() => {
    clearTextureSettings();
    pipeline.decode.mockReset();
    pipeline.encode.mockReset();
    pipeline.decode.mockResolvedValue(picture());
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) })));
    vi.stubGlobal('ImageData', class {
        constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
    });
    painted.clear();
    // Narrow the overloaded API to the 2D context this dialog actually requests.
    const canvas2d: { getContext(contextId: '2d'): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
    vi.spyOn(canvas2d, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        return { putImageData: (image: ImageData) => { painted.set(this, image.data.slice()); } } as unknown as CanvasRenderingContext2D;
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
    clearTextureSettings();
});

describe('Texture settings comparison provenance', () => {
    it('switches immediately to the uncompressed preview and ignores the late compressed result', async () => {
        const old = pendingEncode();
        pipeline.encode.mockReturnValueOnce(old.promise);
        render(<TextureSettingsDialog texture={texture} onClose={vi.fn()} />);
        await waitFor(() => expect(pipeline.encode).toHaveBeenCalledTimes(1));
        expect(pending()).toBeInTheDocument();
        expect(afterCanvas()).not.toBeVisible();

        choose('Compression', 'None (largest)');
        ready();
        expect(screen.queryByText('Compressing…')).not.toBeInTheDocument();
        expect(painted.get(afterCanvas())).toEqual(painted.get(beforeCanvas()));
        const current = painted.get(afterCanvas());
        await act(async () => { old.resolve(level('bc7', 240)); });
        expect(painted.get(afterCanvas())).toBe(current);
        expect(screen.getByText('As kept (preview) · Uncompressed, 8 bits a channel')).toBeInTheDocument();
    });

    it('keeps the newest compressed result when the older compression rejects', async () => {
        const old = pendingEncode();
        const latest = pendingEncode();
        pipeline.encode.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
        render(<TextureSettingsDialog texture={texture} onClose={vi.fn()} />);
        await waitFor(() => expect(pipeline.encode).toHaveBeenCalledTimes(1));
        choose('Compression', 'One channel (BC4)');
        expect(pipeline.encode).toHaveBeenCalledTimes(2);
        expect(afterCanvas()).not.toBeVisible();
        await act(async () => { latest.resolve(level('bc4', 96)); });
        ready();
        const current = painted.get(afterCanvas());
        expect(current).toBeDefined();
        await act(async () => { old.reject(new Error('Old comparison failed')); });
        ready();
        expect(painted.get(afterCanvas())).toBe(current);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByText('As kept (preview) · Compressed, one channel (BC4)')).toBeInTheDocument();
    });

    it('hides the previous result on a current failure, and retries the same request', async () => {
        const rejected = pendingEncode();
        const retry = pendingEncode();
        pipeline.encode.mockResolvedValueOnce(level('bc7', 32)).mockReturnValueOnce(rejected.promise).mockReturnValueOnce(retry.promise);
        render(<TextureSettingsDialog texture={texture} onClose={vi.fn()} />);
        await waitFor(ready);
        const oldPixels = painted.get(afterCanvas());

        choose('Compression', 'One channel (BC4)');
        expect(afterCanvas()).not.toBeVisible();
        await act(async () => { rejected.reject(new Error('Encoder failed')); });
        expect(screen.getByRole('alert')).toHaveTextContent('Encoder failed');
        expect(afterCanvas()).not.toBeVisible();
        expect(screen.queryByText('As kept (preview) · Compressed, one channel (BC4)')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Retry comparison' }));
        expect(pending()).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(pipeline.encode).toHaveBeenCalledTimes(3);
        expect(pipeline.encode.mock.calls[2].slice(1)).toEqual(pipeline.encode.mock.calls[1].slice(1));
        await act(async () => { retry.resolve(level('bc4', 192)); });
        ready();
        expect(painted.get(afterCanvas())).not.toEqual(oldPixels);
    });

    it('treats an invalid worker result as unavailable and recovers on a settings change', async () => {
        pipeline.encode.mockResolvedValueOnce([{ width: 8, height: 8, data: new Uint8Array(0) }]);
        render(<TextureSettingsDialog texture={texture} onClose={vi.fn()} />);
        expect(await screen.findByRole('alert')).toHaveTextContent('invalid preview');
        expect(afterCanvas()).not.toBeVisible();
        choose('Compression', 'None (largest)');
        ready();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('does not relabel or publish an old source while a replacement picture is being read', async () => {
        const old = pendingEncode();
        const replacement = deferred<DecodedPicture>();
        pipeline.decode.mockResolvedValueOnce(picture()).mockReturnValueOnce(replacement.promise);
        pipeline.encode.mockReturnValueOnce(old.promise).mockResolvedValueOnce(level('bc7', 128, 4, 4));
        const close = vi.fn();
        const view = render(<TextureSettingsDialog texture={texture} onClose={close} />);
        await waitFor(() => expect(pipeline.encode).toHaveBeenCalledTimes(1));
        view.rerender(<TextureSettingsDialog texture={{ ...texture, url: 'blob:replacement' }} onClose={close} />);
        expect(screen.getByText('Reading the picture…')).toBeInTheDocument();
        expect(screen.queryByLabelText('As kept')).not.toBeInTheDocument();
        await act(async () => { old.resolve(level('bc7', 240)); });
        expect(screen.queryByLabelText('As kept')).not.toBeInTheDocument();

        await act(async () => { replacement.resolve(picture(4, 4, 0.875)); });
        await waitFor(ready);
        expect(afterCanvas().width).toBe(4);
        expect(painted.get(beforeCanvas())?.[0]).toBe(223);
        expect(pipeline.encode).toHaveBeenCalledTimes(2);
    });

    it('separates the capped comparison from full-size estimates and handles non-block-aligned reduced previews', async () => {
        const old = pendingEncode();
        pipeline.decode.mockResolvedValueOnce(picture(1024, 12));
        pipeline.encode.mockReturnValueOnce(old.promise);
        render(<TextureSettingsDialog texture={{ ...texture, dimensions: { width: 1024, height: 12 } }} onClose={vi.fn()} />);
        await waitFor(() => expect(pipeline.encode).toHaveBeenCalledTimes(1));
        expect(pipeline.encode.mock.calls[0].slice(1)).toEqual([512, 6, 'bc7', 'colour', false]);
        expect(screen.getByText(/Approximate 512 × 6 pixel preview/)).toBeInTheDocument();
        expect(screen.getByText(/Full-size memory estimate: 1024 × 12 imported/)).toHaveTextContent('Kept at 1024 × 12');
        // Changing the kept size makes the real image non-block-aligned, so it is kept whole.
        choose('Size limit', '256 pixels');
        ready();
        expect(afterCanvas().width).toBe(256);
        expect(afterCanvas().height).toBe(3);
        expect(screen.getByText(/Approximate 256 × 3 pixel preview/)).toBeInTheDocument();
        expect(screen.getByText(/Full-size memory estimate:/)).toHaveTextContent('Kept at 256 × 3');
        expect(screen.queryByText('Compressing…')).not.toBeInTheDocument();
        await act(async () => { old.reject(new Error('Superseded')); });
        ready();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows an actual compressed preview even when its reduced size has partial edge blocks', async () => {
        pipeline.decode.mockResolvedValueOnce(picture(1024, 12));
        const encoded = level('bc7', 192, 512, 6);
        pipeline.encode.mockResolvedValueOnce(encoded);
        render(<TextureSettingsDialog texture={{ ...texture, dimensions: { width: 1024, height: 12 } }} onClose={vi.fn()} />);
        await waitFor(ready);
        expect(pipeline.encode.mock.calls[0].slice(1)).toEqual([512, 6, 'bc7', 'colour', false]);
        expect(afterCanvas().width).toBe(512);
        expect(afterCanvas().height).toBe(6);
        expect(painted.get(afterCanvas())).not.toEqual(painted.get(beforeCanvas()));
        expect(screen.getByText('As kept (preview) · Compressed (BC7)')).toBeInTheDocument();
    });

    it('uses the synchronous half-float display path and updates the green-channel preview without compression', async () => {
        const hdr = { ...picture(8, 8, 0.25), depth: 32 as const, hdr: true };
        for (let i = 1; i < hdr.rgba.length; i += 4) hdr.rgba[i] = 0.25;
        pipeline.decode.mockResolvedValueOnce(hdr);
        render(<TextureSettingsDialog texture={{ ...texture, settings: { normalMap: true } }} onClose={vi.fn()} />);
        await waitFor(ready);
        expect(pipeline.encode).not.toHaveBeenCalled();
        expect(painted.get(afterCanvas())).toEqual(painted.get(beforeCanvas()));
        fireEvent.click(screen.getByRole('radio', { name: 'Down (DirectX)' }));
        ready();
        // The channel is reversed before tone mapping, matching half-float preparation.
        expect(painted.get(afterCanvas())?.[1]).toBe(Math.round(Math.pow(0.75 / 1.75, 1 / 2.2) * 255));
        expect(screen.getByText('As kept (preview) · Uncompressed, 16-bit floating point')).toBeInTheDocument();
        expect(screen.queryByText('Compressing…')).not.toBeInTheDocument();
    });

    it('ignores a source decode that finishes after a newer source is already visible', async () => {
        const old = deferred<DecodedPicture>();
        pipeline.decode.mockReturnValueOnce(old.promise).mockResolvedValueOnce(picture(4, 4, 0.875));
        pipeline.encode.mockResolvedValueOnce(level('bc7', 128, 4, 4));
        const close = vi.fn();
        const view = render(<TextureSettingsDialog texture={texture} onClose={close} />);
        await waitFor(() => expect(pipeline.decode).toHaveBeenCalledTimes(1));
        view.rerender(<TextureSettingsDialog texture={{ ...texture, url: 'blob:replacement' }} onClose={close} />);
        await waitFor(ready);
        const current = painted.get(afterCanvas());
        await act(async () => { old.resolve(picture(8, 8, 0.125)); });
        expect(afterCanvas().width).toBe(4);
        expect(painted.get(afterCanvas())).toBe(current);
        expect(pipeline.encode).toHaveBeenCalledTimes(1);
    });

    it('reports a source decode failure and allows the picture to be read again', async () => {
        pipeline.decode.mockRejectedValueOnce(new Error('Invalid picture')).mockResolvedValueOnce(picture());
        pipeline.encode.mockResolvedValueOnce(level('bc7', 128));
        render(<TextureSettingsDialog texture={texture} onClose={vi.fn()} />);
        expect(await screen.findByRole('alert')).toHaveTextContent('Invalid picture');
        fireEvent.click(screen.getByRole('button', { name: 'Retry reading picture' }));
        await waitFor(ready);
        expect(pipeline.decode).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});

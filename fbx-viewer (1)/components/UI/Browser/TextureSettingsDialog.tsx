import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CrossIcon } from '../Icons';
import type { TextureData } from '../../../types';
import { Button, IconButton, Section, Segmented, Spinner } from '../kit';
import { Select } from '../Select';
import { materialLibrary } from '../../../runtime/materials/materialLibrary';
import { limitPictureSize, pictureToRgba8, type DecodedPicture } from '../../../texturing/textureDecode';
import { decodePictureOffPage, encodeTextureOffPage } from '../../../texturing/texturePipeline';
import {
    FORMAT_WORDS,
    MAX_SIZE_CHOICES,
    PHONE_SUPPORTS,
    keptFormat,
    limitedSize,
    wholeFormat,
    setTextureSettings,
    textureRole,
    textureSettingsOf,
    type KeptFormat,
    type TextureCompressionChoice,
    type TextureSettings,
    type TextureRole,
} from '../../../texturing/textureSettings';
import { compressionSupport } from '../../../texturing/materialTextureLoader';
import { decodeLevel, textureMemoryBytes } from '../../../utils/textureCompression/materialTextureEncoder';
import { memoryWords } from '../../../texturing/textureBudget';

/**
 * TEXTURE SETTINGS
 *
 * How one texture is kept and drawn (read as colour or data, a normal map, compression, size limit,
 * wrap, filter, mips), with a preview of what compression does to it: the picture before and after,
 * side by side, and the memory each takes. Saved with the texture; material assets drawing it load it
 * again with the new settings.
 */

/** The largest side the preview compresses, so it stays quick whatever the texture's size. */
const PREVIEW_SIDE = 512;

const SOURCE_WORDS: Record<string, string> = { png: 'PNG', jpeg: 'JPEG', webp: 'WebP', tiff: 'TIFF', exr: 'OpenEXR', hdr: 'Radiance HDR', tga: 'TGA', psd: 'Photoshop (flattened)' };

interface PictureRequest { id: string; url: string; name: string; attempt: number }
interface PictureRead {
    request: PictureRequest;
    picture: DecodedPicture | null;
    error: string | null;
}

interface ComparisonRequest {
    picture: DecodedPicture;
    format: KeptFormat;
    role: TextureRole;
    limit: number;
    flipGreen: boolean;
    attempt: number;
}
interface ComparisonResult {
    request: ComparisonRequest;
    beforeReady: boolean;
    phase: 'pending' | 'ready' | 'error';
    error?: string;
}

/** Draws RGBA bytes onto a canvas. */
const paint = (canvas: HTMLCanvasElement | null, rgba: Uint8Array, width: number, height: number) => {
    if (!canvas) throw new Error('The preview canvas is unavailable.');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The preview canvas could not be drawn.');
    context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="flex min-h-[28px] items-center justify-between gap-3">
        <span className="text-2xs text-ink-3">{label}</span>
        {children}
    </div>
);

export const TextureSettingsDialog: React.FC<{ texture: TextureData; onClose: () => void }> = ({ texture, onClose }) => {
    const stored = textureSettingsOf(texture.id) ?? texture.settings ?? {};
    const [settings, setSettings] = useState<TextureSettings>(stored);
    const [readAttempt, setReadAttempt] = useState(0);
    const [read, setRead] = useState<PictureRead | null>(null);
    const pictureRequest = useMemo<PictureRequest>(() => ({
        id: texture.id, url: texture.sourceUrl ?? texture.url, name: texture.name, attempt: readAttempt,
    }), [texture.id, texture.sourceUrl, texture.url, texture.name, readAttempt]);
    // Ignore previous-source pixels immediately, including before the next read effect runs.
    const picture = read?.request === pictureRequest ? read.picture : null;
    const readError = read?.request === pictureRequest ? read.error : null;
    const [comparisonAttempt, setComparisonAttempt] = useState(0);
    const [comparison, setComparison] = useState<ComparisonResult | null>(null);
    const [saving, setSaving] = useState(false);
    // Acquire the lock synchronously, before React renders disabled controls.
    const savingRef = useRef(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const before = useRef<HTMLCanvasElement>(null);
    const after = useRef<HTMLCanvasElement>(null);
    const change = (patch: Partial<TextureSettings>) => {
        if (savingRef.current) return;
        setSettings((current) => {
            const next: TextureSettings = { ...current, ...patch };
            for (const key of Object.keys(patch) as Array<keyof TextureSettings>) if (patch[key] === undefined) delete next[key];
            return next;
        });
    };
    const requestClose = () => {
        if (!savingRef.current) onClose();
    };

    // Decode each source once (or retry), and never publish a superseded read.
    useEffect(() => {
        let current = true;
        const controller = new AbortController();
        fetch(pictureRequest.url, { signal: controller.signal })
            .then(response => {
                if (!response.ok) throw new Error(`The picture could not be read (${response.status}).`);
                return response.arrayBuffer();
            })
            .then(buffer => decodePictureOffPage(new Uint8Array(buffer), pictureRequest.name))
            .then(decoded => {
                if (current) setRead({ request: pictureRequest, picture: decoded, error: null });
            }, (error: unknown) => {
                if (current) setRead({ request: pictureRequest, picture: null, error: error instanceof Error ? error.message : 'The picture could not be read.' });
            });
        return () => { current = false; controller.abort(); };
    }, [pictureRequest]);

    const role = textureRole(settings.normalMap ? 'normal' : 'map', settings);
    const support = useMemo(() => compressionSupport(), []);
    const sourceWidth = picture?.width || texture.dimensions.width || 1;
    const sourceHeight = picture?.height || texture.dimensions.height || 1;
    const drawn = limitedSize(sourceWidth, sourceHeight, settings.maxSize);
    const source = settings.source;
    // Once read, the picture says whether it holds light beyond white (older imports marked every EXR so).
    const hdr = picture ? picture.hdr : source?.hdr === true;
    const depth = picture?.depth ?? source?.depth ?? 8;
    const format: KeptFormat = keptFormat(role, settings, { bptc: true, rgtc: true }, {
        channels: picture?.channels ?? source?.channels ?? 4, depth, hdr, ...drawn,
    });
    const onThisDevice = keptFormat(role, settings, support, { channels: picture?.channels ?? source?.channels ?? 4, depth, hdr, ...drawn });
    // What most phones and tablets take it as (kept with the project, so built games carry it).
    const onPhones = keptFormat(role, settings, PHONE_SUPPORTS[0], { channels: picture?.channels ?? source?.channels ?? 4, depth, hdr, ...drawn });
    const mips = settings.mips !== false;
    const wholeBytes = textureMemoryBytes(sourceWidth, sourceHeight, wholeFormat({ depth, hdr }), mips);
    const keptBytes = textureMemoryBytes(drawn.width, drawn.height, format, mips);

    // The displayed comparison is tied to its exact source and pixel-affecting settings.
    // Even before the effect runs, an old result cannot be displayed under the new caption.
    const comparisonRequest = useMemo<ComparisonRequest | null>(() => picture ? ({
        picture, format, role, limit: Math.min(settings.maxSize || PREVIEW_SIDE, PREVIEW_SIDE),
        flipGreen: settings.flipGreen === true, attempt: comparisonAttempt,
    }) : null, [picture, format, role, settings.maxSize, settings.flipGreen, comparisonAttempt]);
    const activeComparison = comparison?.request === comparisonRequest ? comparison : null;
    const previewSize = comparisonRequest ? limitedSize(sourceWidth, sourceHeight, comparisonRequest.limit) : null;

    useEffect(() => {
        if (!comparisonRequest) return;
        let current = true;
        let beforeReady = false;
        const request = comparisonRequest;
        const compare = async () => {
            try {
                const shown = limitPictureSize(request.picture, request.limit);
                const linearColour = shown.depth === 32 && request.role === 'colour';
                const rgba = pictureToRgba8(shown, linearColour);
                paint(before.current, rgba, shown.width, shown.height);
                beforeReady = true;
                const previewFormat = request.format;
                let prepared = rgba.slice();
                if (request.flipGreen) {
                    if (previewFormat === 'half') {
                        // Half-float storage reverses the source channel before display conversion.
                        const flipped = shown.rgba.slice();
                        for (let i = 1; i < flipped.length; i += 4) flipped[i] = 1 - flipped[i];
                        prepared = pictureToRgba8({ ...shown, rgba: flipped }, linearColour);
                    } else {
                        for (let i = 1; i < prepared.length; i += 4) prepared[i] = 255 - prepared[i];
                    }
                }
                if (previewFormat === 'rgba8' || previewFormat === 'half') {
                    paint(after.current, prepared, shown.width, shown.height);
                } else {
                    setComparison({ request, beforeReady, phase: 'pending' });
                    // The CPU block codec pads partial edge blocks and crops them on decode.
                    // A reduced preview need not be block-aligned even if the kept image is.
                    const [level] = await encodeTextureOffPage(prepared, shown.width, shown.height, previewFormat, request.role, false);
                    if (!current) return;
                    if (!level || level.width !== shown.width || level.height !== shown.height
                        || level.data.byteLength !== textureMemoryBytes(shown.width, shown.height, previewFormat, false)) {
                        throw new Error('The compression worker returned an invalid preview.');
                    }
                    const decoded = decodeLevel(level.data, shown.width, shown.height, previewFormat);
                    paint(after.current, decoded, shown.width, shown.height);
                }
                if (current) setComparison({ request, beforeReady, phase: 'ready' });
            } catch (error) {
                if (current) setComparison({ request, beforeReady, phase: 'error', error: error instanceof Error ? error.message : 'The comparison could not be drawn.' });
            }
        };
        void compare();
        return () => { current = false; };
    }, [comparisonRequest]);

    const save = async () => {
        if (savingRef.current) return;
        savingRef.current = true;
        setSaving(true);
        setSaveError(null);
        try {
            // Freeze the draft and decoded metadata before beginning the non-cancellable write.
            const saved: TextureSettings = picture && settings.source
                ? { ...settings, source: { format: settings.source.format, depth: settings.source.depth, channels: settings.source.channels, ...(picture.hdr ? { hdr: true } : {}) } }
                : { ...settings };
            // The project store is reached only on saving, so showing the browser opens no database.
            const { dbOperations } = await import('../../../utils/db');
            await dbOperations.updateTextureSettings(texture.id, saved);
            setTextureSettings(texture.id, saved);
            materialLibrary.reloadTexture(texture.id);
            onClose();
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : 'The settings could not be saved: is a project open?');
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };

    const compressionOptions: Array<{ value: TextureCompressionChoice; label: string }> = [
        { value: 'auto', label: 'By what it is (recommended)' },
        { value: 'bc7', label: 'Colour (BC7)' },
        { value: 'bc5', label: 'Normal map (BC5)' },
        { value: 'bc4', label: 'One channel (BC4)' },
        { value: 'none', label: 'None (largest)' },
    ];

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Texture settings"
            onKeyDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
            <div className="flex max-h-full w-[520px] max-w-full flex-col overflow-hidden rounded-lg border border-line bg-ground shadow-[0_8px_32px_rgb(0_0_0/0.6)]">
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-3 py-2">
                    <div className="min-w-0">
                        <h2 className="text-xs font-semibold text-ink">Texture settings</h2>
                        <p className="truncate text-2xs text-ink-3" title={texture.name}>
                            {texture.name} · {texture.dimensions.width}×{texture.dimensions.height}
                            {source ? ` · ${SOURCE_WORDS[source.format] ?? source.format}, ${source.depth} bits a channel` : ''}
                        </p>
                    </div>
                    <IconButton label="Close" onClick={requestClose} disabled={saving}><CrossIcon size={14} /></IconButton>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <Section title="What it is">
                        <Row label="Read as">
                            <Segmented disabled={saving} label="Read as" value={settings.colorSpace ?? 'auto'}
                                options={[{ value: 'auto', label: 'By use', hint: 'Colour where a material reads colour, data where it reads data' }, { value: 'colour', label: 'Colour' }, { value: 'data', label: 'Data', hint: 'Masks, roughness, metalness, height: values kept as stored' }]}
                                onChange={(value) => change({ colorSpace: value === 'auto' ? undefined : value })} />
                        </Row>
                        <Row label="Normal map">
                            <Segmented disabled={saving} label="Normal map" value={settings.normalMap ? 'yes' : 'no'}
                                options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]}
                                onChange={(value) => change({ normalMap: value === 'yes' ? true : undefined, ...(value === 'no' ? { flipGreen: undefined } : {}) })} />
                        </Row>
                        {settings.normalMap && (
                            <Row label="Green points">
                                <Segmented disabled={saving} label="Green points" value={settings.flipGreen ? 'down' : 'up'}
                                    options={[{ value: 'up', label: 'Up (OpenGL)' }, { value: 'down', label: 'Down (DirectX)', hint: 'Turned over as it loads, so it reads like the others' }]}
                                    onChange={(value) => change({ flipGreen: value === 'down' ? true : undefined })} />
                            </Row>
                        )}
                    </Section>
                    <Section title="How it is kept">
                        <Row label="Compression">
                            <div className="w-52"><Select disabled={saving} value={settings.compression ?? 'auto'} placeholder="Compression" options={compressionOptions}
                                onChange={(value: TextureCompressionChoice) => change({ compression: value === 'auto' ? undefined : value })} className="w-full" /></div>
                        </Row>
                        <Row label="Size limit">
                            <div className="w-52"><Select disabled={saving} value={settings.maxSize ?? 0} placeholder="Size limit"
                                options={[{ value: 0, label: 'Its own size' }, ...MAX_SIZE_CHOICES.map(size => ({ value: size, label: `${size} pixels` }))]}
                                onChange={(value: number) => change({ maxSize: value || undefined })} className="w-full" /></div>
                        </Row>
                        <Row label="Mip levels">
                            <Segmented disabled={saving} label="Mip levels" value={mips ? 'on' : 'off'}
                                options={[{ value: 'on', label: 'On', hint: 'Smaller copies for far away: smooth at a distance' }, { value: 'off', label: 'Off' }]}
                                onChange={(value) => change({ mips: value === 'off' ? false : undefined })} />
                        </Row>
                    </Section>
                    <Section title="How it is drawn">
                        <Row label="Edges">
                            <Segmented disabled={saving} label="Edges" value={settings.wrap ?? 'repeat'}
                                options={[{ value: 'repeat', label: 'Repeat' }, { value: 'clamp', label: 'Stretch edge' }, { value: 'mirror', label: 'Mirror' }]}
                                onChange={(value) => change({ wrap: value === 'repeat' ? undefined : value })} />
                        </Row>
                        <Row label="Filter">
                            <Segmented disabled={saving} label="Filter" value={settings.filter ?? 'linear'}
                                options={[{ value: 'linear', label: 'Smooth' }, { value: 'nearest', label: 'Pixelated' }]}
                                onChange={(value) => change({ filter: value === 'linear' ? undefined : value })} />
                        </Row>
                    </Section>
                    <Section title="Before and after">
                        <p className="text-2xs text-ink-3">
                            Full-size memory estimate: {sourceWidth} × {sourceHeight} imported, {memoryWords(wholeBytes)} uncompressed.
                            {' '}Kept at {drawn.width} × {drawn.height}: {memoryWords(keptBytes)} · {FORMAT_WORDS[format]}.
                        </p>
                        {readError ? (
                            <div className="space-y-1">
                                <p role="alert" className="text-2xs text-amber-400">Picture unavailable: {readError}</p>
                                <Button size="sm" disabled={saving} onClick={() => setReadAttempt(attempt => attempt + 1)}>Retry reading picture</Button>
                            </div>
                        ) : !previewSize ? (
                            <div className="flex h-6 items-center gap-2 text-2xs text-ink-3"><Spinner /> Reading the picture…</div>
                        ) : (
                            <>
                                <p className="text-2xs text-ink-3">
                                    Approximate {previewSize.width} × {previewSize.height} pixel preview (maximum {PREVIEW_SIDE}px per side, 8-bit display).
                                    {' '}Memory estimates above use the full selected size, not the preview.
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                    <figure className="space-y-1">
                                        <canvas ref={before} aria-label="As imported" hidden={!activeComparison?.beforeReady} className="aspect-square w-full rounded border border-line bg-black object-contain [image-rendering:pixelated]" />
                                        {!activeComparison?.beforeReady && <div className="aspect-square w-full rounded border border-line bg-well" />}
                                        <figcaption className="text-2xs text-ink-3">As imported (preview)</figcaption>
                                    </figure>
                                    <figure className="space-y-1">
                                        <canvas ref={after} aria-label="As kept" hidden={activeComparison?.phase !== 'ready'} className="aspect-square w-full rounded border border-line bg-black object-contain [image-rendering:pixelated]" />
                                        {activeComparison?.phase !== 'ready' && (
                                            <div className="flex aspect-square w-full items-center justify-center rounded border border-line bg-well px-2 text-center text-2xs text-ink-3">
                                                {activeComparison?.phase === 'error' ? 'Comparison unavailable' : (
                                                    <span role="status" className="flex items-center gap-2"><Spinner /> {activeComparison?.phase === 'pending' ? 'Compressing…' : 'Preparing preview…'}</span>
                                                )}
                                            </div>
                                        )}
                                        <figcaption className="text-2xs text-ink-3">
                                            {activeComparison?.phase === 'ready' ? `As kept (preview) · ${FORMAT_WORDS[format]}` : 'As kept (preview not available yet)'}
                                        </figcaption>
                                    </figure>
                                </div>
                                {activeComparison?.phase === 'error' && (
                                    <div className="space-y-1">
                                        <p role="alert" className="text-2xs text-amber-400">Comparison unavailable: {activeComparison.error}</p>
                                        <Button size="sm" disabled={saving} onClick={() => setComparisonAttempt(attempt => attempt + 1)}>Retry comparison</Button>
                                    </div>
                                )}
                            </>
                        )}
                        {onThisDevice !== format && (
                            <p className="mt-1 text-2xs leading-snug text-ink-3">
                                {onThisDevice === 'rgba8' || onThisDevice === 'half'
                                    ? 'This computer\'s graphics card cannot take that compression, so here it is kept whole; a computer that can takes it compressed.'
                                    : `This graphics card takes it as: ${FORMAT_WORDS[onThisDevice]}.`}
                            </p>
                        )}
                        {onPhones !== format && onPhones !== 'rgba8' && onPhones !== 'half' && (
                            <p className="mt-1 text-2xs leading-snug text-ink-3">On phones and tablets: {FORMAT_WORDS[onPhones]}, kept with the project so built games carry it.</p>
                        )}
                        {hdr && <p className="mt-1 text-2xs leading-snug text-ink-3">Light beyond white is kept as 16-bit floating point: no compression keeps it yet.</p>}
                        {!hdr && depth === 32 && role === 'colour' && format === 'half' && (
                            <p className="mt-1 text-2xs leading-snug text-ink-3">Floating-point colour is kept as 16-bit floating point, as it holds light rather than screen colours. Pick a compression above to compress it.</p>
                        )}
                    </Section>
                </div>
                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-3 py-2">
                    {saving && <span role="status" className="mr-auto flex items-center gap-2 text-2xs text-ink-2"><Spinner /> Saving settings. Editing and closing are unavailable until the save finishes.</span>}
                    {saveError && <span role="alert" className="mr-auto text-2xs text-amber-400">{saveError} Your changes are still here. Try Save again or Cancel.</span>}
                    <Button onClick={requestClose} disabled={saving}>Cancel</Button>
                    <Button variant="primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                </div>
            </div>
        </div>
    );
};

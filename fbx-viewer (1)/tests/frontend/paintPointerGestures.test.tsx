import { act, cleanup, render } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { materialLibrary } from '../../runtime/materials/materialLibrary';
import { projectService } from '../../utils/projectService';
import { editorSession } from '../../utils/editorSession';
import { DEFAULT_BRUSH, type BrushSettings, type HistoryEntry, type StrokeTarget } from '../../texturing/paint/strokes';
import { DEFAULT_PARTICLES } from '../../texturing/paint/particles';
import type { PaintStack } from '../../texturing/paint/paintStack';
import { PaintSession } from '../../components/Texturing/Paint/paintSession';
import { PaintViewport } from '../../components/Texturing/Paint/PaintViewport';
import { PaintView2D } from '../../components/Texturing/Paint/PaintView2D';

const paint = vi.hoisted(() => ({
    pixels: 0, started: vi.fn(), moved: vi.fn(), advanced: vi.fn(), finished: vi.fn(), canceled: vi.fn(),
    depth: { target: { dispose: vi.fn() } },
}));

// Mount the real viewports and session around a GPU-free stroke that models retained before pixels.
vi.mock('../../texturing/paint/strokes', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../texturing/paint/strokes')>();
    return {
        ...actual,
        renderDepth: () => paint.depth,
        Stroke: class {
            private readonly before = paint.pixels;
            constructor() { paint.started(); }
            moveTo() { paint.moved(); paint.pixels++; }
            advanceParticles() { paint.advanced(); paint.pixels++; }
            finish(label: string): HistoryEntry { paint.finished(label); return { label, pixels: [] }; }
            cancel() { paint.canceled(); paint.pixels = this.before; }
        },
    };
});

type View = '2D' | '3D';
const target: StrokeTarget = { kind: 'layer', layerId: 'paint-layer', channels: ['baseColor'] };
const sessions: PaintSession[] = [];
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;

const makeSession = () => {
    // No resize notification: the real viewports stay zero-sized and do not draw to a GPU.
    const gpu = {
        generation: 0, canvas: document.createElement('canvas'), onRestored: () => () => undefined,
        release: vi.fn(),
    };
    const part = {
        bounds: new THREE.Box3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(1, 1, 0)),
        tiles: [1001], indices: new Uint32Array(), positions: new Float32Array(),
        normals: new Float32Array(), uvs: new Float32Array(), triangleTile: new Int32Array(), triangleShift: new Int32Array(),
    };
    const stack = {
        host: { gpu }, picker: { cast: () => null }, usable: true, tiles: [], outputs: new Map(),
        subscribe: () => () => undefined, dispose: vi.fn(), keepPictures: vi.fn<() => Promise<void>>(async () => undefined),
    };
    // PaintSession.open builds the real GPU stack; construct the same session around a fake stack.
    const session = Reflect.construct(PaintSession, [
        { object: new THREE.Group(), materials: [] }, { texture: () => null }, part, stack, {}, {}, {},
        { projectId: projectService.getStatus().projectId, libraryGeneration: materialLibrary.generation,
            editorGeneration: editorSession.getSnapshot().generation },
    ]) as PaintSession;
    sessions.push(session);
    const record = vi.spyOn(session, 'record').mockImplementation(() => undefined);
    vi.spyOn(session as unknown as { keepDocument: () => Promise<void> }, 'keepDocument').mockResolvedValue(undefined);
    return { session, gpu, stack, record };
};

const brushFor = (particles: boolean): BrushSettings => ({
    ...DEFAULT_BRUSH, particles: { ...DEFAULT_PARTICLES, enabled: particles },
});

const viewport = (view: View, session: PaintSession, brush: BrushSettings, tool: 'paint' | 'erase' = 'paint') =>
    view === '3D'
        ? <PaintViewport session={session} tool={tool} brush={brush} target={target} view="baseColor"
            maskImage={() => null} onBrushSize={() => undefined} onPick={() => undefined} onMessage={() => undefined}
            frameSignal={0} uv={null} pickMode="triangle" />
        : <PaintView2D session={session} tool={tool} brush={brush} target={target} show="baseColor"
            maskImage={() => null} onMessage={() => undefined} />;

const pointer = (element: Element, type: string, pointerId = 7, button = 0, x = 20) => {
    act(() => { element.dispatchEvent(new PointerEvent(type, {
        pointerId, pointerType: 'pen', pressure: 1, button, clientX: x, clientY: x, bubbles: true,
    })); });
};

const frame = () => {
    const queued = [...frames.values()];
    frames.clear();
    act(() => queued.forEach(callback => callback(0)));
};

beforeEach(() => {
    paint.pixels = 0;
    frames = new Map();
    nextFrame = 0;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        const id = ++nextFrame;
        frames.set(id, callback);
        return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const captures = new WeakMap<Element, number>();
    vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(function (this: Element, id: number) { captures.set(this, id); });
    vi.spyOn(Element.prototype, 'hasPointerCapture').mockImplementation(function (this: Element, id: number) { return captures.get(this) === id; });
    vi.spyOn(Element.prototype, 'releasePointerCapture').mockImplementation(function (this: Element, id: number) {
        if (captures.get(this) !== id) return;
        captures.delete(this);
        this.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: id, bubbles: true }));
    });
});

afterEach(() => {
    cleanup();
    sessions.splice(0).forEach(session => session.dispose());
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe.each(['2D', '3D'] as const)('%s paint gesture interruption', view => {
    it.each([
        ['pointercancel', false], ['pointercancel', true], ['lostpointercapture', false], ['lostpointercapture', true],
    ] as const)('rolls back on %s (particles: %s), ignores other pointers and permits a new stroke', (event, particles) => {
        const { session, record, gpu } = makeSession();
        const mounted = render(viewport(view, session, brushFor(particles)));
        const host = mounted.container.firstElementChild!;
        pointer(host, 'pointerdown');
        expect(paint.started).toHaveBeenCalledTimes(1);
        expect(paint.pixels).toBe(1);
        pointer(host, 'pointerdown', 8);
        pointer(host, 'pointermove', 8, 0, 35);
        pointer(host, 'pointerup', 8);
        pointer(host, 'pointercancel', 8);
        expect(paint.started).toHaveBeenCalledTimes(1);
        expect(paint.pixels).toBe(1);
        pointer(host, 'pointermove', 7, 0, 60);
        expect(paint.pixels).toBe(2);
        if (particles) {
            frame();
            expect(paint.pixels).toBe(3);
        }
        const stale = [...frames.values()];
        pointer(host, event);
        expect(paint.pixels).toBe(0);
        expect(paint.canceled).toHaveBeenCalledTimes(1);
        expect(paint.finished).not.toHaveBeenCalled();
        expect(record).not.toHaveBeenCalled();
        expect(frames.size).toBe(0);
        act(() => stale.forEach(callback => callback(0)));
        pointer(host, 'pointermove', 7, 0, 100);
        pointer(host, 'pointerup');
        pointer(host, 'lostpointercapture');
        expect(paint.pixels).toBe(0);
        expect(paint.canceled).toHaveBeenCalledTimes(1);
        expect(gpu.release).toHaveBeenCalledTimes(view === '3D' ? 1 : 0);

        pointer(host, 'pointerdown', 9);
        pointer(host, 'pointerup', 9);
        pointer(host, 'lostpointercapture', 9);
        expect(paint.pixels).toBe(1);
        expect(paint.finished).toHaveBeenCalledTimes(1);
        expect(record).toHaveBeenCalledTimes(1);
        expect(frames.size).toBe(0);
        expect(gpu.release).toHaveBeenCalledTimes(view === '3D' ? 2 : 0);
    });

    it('cleans up on view unmount without finishing a partial stroke', () => {
        const { session, record, gpu } = makeSession();
        const mounted = render(viewport(view, session, brushFor(true)));
        pointer(mounted.container.firstElementChild!, 'pointerdown');
        frame();
        mounted.unmount();
        expect(paint.pixels).toBe(0);
        expect(paint.canceled).toHaveBeenCalledTimes(1);
        expect(record).not.toHaveBeenCalled();
        expect(frames.size).toBe(0);
        expect(gpu.release).toHaveBeenCalledTimes(view === '3D' ? 1 : 0);
    });

    it('rolls back the old session before disposing its stack, even if the view is still mounted', () => {
        const { session, record, stack, gpu } = makeSession();
        const mounted = render(viewport(view, session, brushFor(true)));
        const host = mounted.container.firstElementChild!;
        pointer(host, 'pointerdown');
        stack.dispose.mockImplementation(() => { expect(paint.pixels).toBe(0); expect(frames.size).toBe(0); });
        act(() => session.dispose());
        pointer(host, 'pointermove', 7, 0, 60);
        pointer(host, 'pointerup');
        mounted.unmount();
        expect(stack.dispose).toHaveBeenCalledTimes(1);
        expect(paint.canceled).toHaveBeenCalledTimes(1);
        expect(record).not.toHaveBeenCalled();
        expect(gpu.release).toHaveBeenCalledTimes(view === '3D' ? 1 : 0);
    });

    it('cancels before an explicit save reads pixels and refuses new strokes while that save is running', async () => {
        const { session, record, stack } = makeSession();
        const mounted = render(viewport(view, session, brushFor(true)));
        const host = mounted.container.firstElementChild!;
        pointer(host, 'pointerdown');
        let finish!: () => void;
        stack.keepPictures.mockImplementation(() => {
            expect(paint.pixels).toBe(0);
            return new Promise<void>(resolve => { finish = resolve; });
        });
        let saving!: Promise<void>;
        act(() => { saving = session.save(); });
        expect(paint.canceled).toHaveBeenCalledTimes(1);
        expect(record).not.toHaveBeenCalled();
        pointer(host, 'pointerdown', 8);
        pointer(host, 'pointerup', 8);
        expect(paint.started).toHaveBeenCalledTimes(1);
        await act(async () => { finish(); await saving; });
        pointer(host, 'pointerdown', 9);
        pointer(host, 'pointerup', 9);
        expect(record).toHaveBeenCalledTimes(1);
    });

    it('releases a canceled pan and allows the next stroke', () => {
        const { session } = makeSession();
        const mounted = render(viewport(view, session, brushFor(false)));
        const host = mounted.container.firstElementChild as HTMLElement;
        pointer(host, 'pointerdown', 7, 1);
        expect(session.pointerGesture.owns(host, 7)).toBe(true);
        pointer(host, 'pointercancel');
        expect(session.pointerGesture.owns(host, 7)).toBe(false);
        pointer(host, 'pointermove', 7, 0, 60);
        expect(paint.started).not.toHaveBeenCalled();
        pointer(host, 'pointerdown', 8);
        pointer(host, 'pointerup', 8);
        expect(paint.finished).toHaveBeenCalledTimes(1);
    });
});

it('shares one stroke owner across side-by-side views, and a replacement session cannot inherit a gesture', () => {
    const first = makeSession();
    const second = makeSession();
    const brush = brushFor(true);
    const mounted = render(<>{viewport('3D', first.session, brush)}{viewport('2D', first.session, brush)}</>);
    const [three, two] = [...mounted.container.children];
    pointer(three, 'pointerdown');
    pointer(two, 'pointerdown', 8);
    pointer(two, 'pointermove', 8, 0, 60);
    pointer(two, 'pointerup', 8);
    expect(paint.started).toHaveBeenCalledTimes(1);
    expect(paint.pixels).toBe(1);
    mounted.rerender(<>{viewport('3D', second.session, brush)}{viewport('2D', second.session, brush)}</>);
    expect(paint.canceled).toHaveBeenCalledTimes(1);
    expect(paint.pixels).toBe(0);
    pointer(three, 'pointermove', 7, 0, 60);
    pointer(three, 'pointerup');
    expect(first.record).not.toHaveBeenCalled();
    pointer(two, 'pointerdown', 9);
    pointer(two, 'pointerup', 9);
    expect(second.record).toHaveBeenCalledTimes(1);
});

it('defers an earlier autosave until the active stroke has rolled back', async () => {
    vi.useFakeTimers();
    const { session, stack } = makeSession();
    const mounted = render(viewport('2D', session, brushFor(false)));
    const host = mounted.container.firstElementChild!;
    // Simulate the delayed save of an earlier completed edit.
    (session as unknown as { dirty: () => void }).dirty();
    pointer(host, 'pointerdown');
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(paint.pixels).toBe(1);
    expect(stack.keepPictures).not.toHaveBeenCalled();
    pointer(host, 'pointercancel');
    stack.keepPictures.mockImplementation(async () => { expect(paint.pixels).toBe(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(stack.keepPictures).toHaveBeenCalledTimes(1);
});

it('drops the gesture on GPU loss before any more particle frames or history writes', () => {
    const { session, gpu, stack, record } = makeSession();
    const mounted = render(viewport('3D', session, brushFor(true)));
    pointer(mounted.container.firstElementChild!, 'pointerdown');
    stack.usable = false;
    act(() => { gpu.canvas.dispatchEvent(new Event('webglcontextlost')); });
    frame();
    expect(paint.canceled).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
    expect(record).not.toHaveBeenCalled();
    expect(gpu.release).toHaveBeenCalledTimes(1);
});

it('the real stroke drops its scratch images without reading invalid pixels after a context reset', async () => {
    const { Stroke } = await vi.importActual<typeof import('../../texturing/paint/strokes')>('../../texturing/paint/strokes');
    const scratch: { target: { dispose: ReturnType<typeof vi.fn> } }[] = [];
    const gpu = {
        generation: 1,
        image: () => { const image = { target: { dispose: vi.fn() } }; scratch.push(image); return image; },
        clear: vi.fn(), release: vi.fn(), copy: vi.fn(),
    };
    const stack = { host: { gpu }, usable: true, size: 4, tiles: [1001] };
    const stroke = new Stroke(stack as unknown as PaintStack, target, 'paint', brushFor(false), {
        viewProjection: new THREE.Matrix4(), cameraPosition: new THREE.Vector3(), width: 4, height: 4,
        depth: null, perspective: 1,
    }, null, null);
    expect(scratch).toHaveLength(2);
    stack.usable = false;
    gpu.generation++;
    stroke.cancel();
    expect(gpu.copy).not.toHaveBeenCalled();
    expect(gpu.release).not.toHaveBeenCalled();
    scratch.forEach(image => expect(image.target.dispose).toHaveBeenCalledTimes(1));
});

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WaveformEditor } from '../../components/Environment/assets/WaveformEditor';

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
const buffer = (duration = 10): AudioBuffer => ({
    duration, getChannelData: () => new Float32Array(600),
} as unknown as AudioBuffer);

class FakeSource {
    buffer: AudioBuffer | null = null;
    loop = false;
    loopStart = 0;
    loopEnd = 0;
    onended: (() => void) | null = null;
    connect = vi.fn();
    disconnect = vi.fn();
    start = vi.fn((_when: number, _offset: number) => {});
    stop = vi.fn();
}
class FakeContext {
    static instances: FakeContext[] = [];
    state: AudioContextState = 'running';
    destination = {};
    decoded = deferred<AudioBuffer>();
    nodes: FakeSource[] = [];
    decodeAudioData = vi.fn(() => this.decoded.promise);
    resume = vi.fn(async () => { this.state = 'running'; });
    close = vi.fn(async () => { this.state = 'closed'; });
    createBufferSource = vi.fn(() => {
        const node = new FakeSource();
        this.nodes.push(node);
        return node;
    });
    constructor() { FakeContext.instances.push(this); }
}

const testLoop = () => screen.getByRole('button', { name: 'TEST LOOP' });
const stop = () => screen.getByRole('button', { name: 'STOP' });
const defaults = { audioUrl: 'blob:first', loopStart: 1, loopEnd: 4, onChangeLoopStart: vi.fn(), onChangeLoopEnd: vi.fn() };

beforeEach(() => {
    FakeContext.instances = [];
    defaults.onChangeLoopStart.mockClear();
    defaults.onChangeLoopEnd.mockClear();
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    const canvas2d: { getContext(contextId: '2d'): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
    vi.spyOn(canvas2d, 'getContext').mockReturnValue({
        fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
        stroke: vi.fn(), fillText: vi.fn(), measureText: () => ({ width: 20 }),
    } as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

async function decode(context: FakeContext, audio = buffer()) {
    await waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(1));
    await act(async () => { context.decoded.resolve(audio); });
    expect(testLoop()).toBeEnabled();
}
function expectStopped(node: FakeSource) {
    expect(node.stop).toHaveBeenCalledTimes(1);
    expect(node.disconnect).toHaveBeenCalledTimes(1);
    expect(node.onended).toBeNull();
}

describe('Waveform loop audition', () => {
    it('stops when the controlled region changes and retests exactly the current bounds', async () => {
        const view = render(<WaveformEditor {...defaults} />);
        const context = FakeContext.instances[0];
        expect(testLoop()).toBeDisabled();
        expect(screen.queryByLabelText('Audio loop waveform')).not.toBeInTheDocument();
        await decode(context);
        fireEvent.click(testLoop());
        const first = context.nodes[0];
        expect(first.loop).toBe(true);
        expect(first.loopStart).toBe(1);
        expect(first.loopEnd).toBe(4);
        expect(first.start).toHaveBeenCalledExactlyOnceWith(0, 1);
        const oldEnded = first.onended!;
        view.rerender(<WaveformEditor {...defaults} loopStart={2} loopEnd={5} />);
        expectStopped(first);
        expect(screen.getByRole('status')).toHaveTextContent('Loop region changed. Test loop again.');
        fireEvent.click(testLoop());
        const next = context.nodes[1];
        expect(next.loopStart).toBe(2);
        expect(next.loopEnd).toBe(5);
        expect(next.start).toHaveBeenCalledExactlyOnceWith(0, 2);
        act(() => oldEnded());
        expect(stop()).toBeEnabled();
        expect(next.stop).not.toHaveBeenCalled();
        fireEvent.click(stop());
        expectStopped(next);
        expect(testLoop()).toBeEnabled();
        view.unmount();
        expect(context.close).toHaveBeenCalledTimes(1);
    });

    it('stops on a marker gesture before the parent accepts the updated region', async () => {
        render(<WaveformEditor {...defaults} />);
        const context = FakeContext.instances[0];
        await decode(context);
        fireEvent.click(testLoop());
        const source = context.nodes[0];
        const canvas = screen.getByLabelText('Audio loop waveform');
        vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 80));
        fireEvent.pointerDown(canvas, { button: 0, buttons: 1, pointerId: 1, clientX: 45 });
        expect(defaults.onChangeLoopStart).toHaveBeenCalledWith(1.5);
        expectStopped(source);
        expect(screen.getByRole('status')).toHaveTextContent('Test loop again');
        fireEvent.pointerUp(canvas, { pointerId: 1 });
    });

    it('invalidates a playing source on replacement, including when the new decode fails', async () => {
        const view = render(<WaveformEditor {...defaults} />);
        const first = FakeContext.instances[0];
        await decode(first);
        fireEvent.click(testLoop());
        const node = first.nodes[0];
        const oldEnded = node.onended!;

        view.rerender(<WaveformEditor {...defaults} audioUrl="blob:broken" />);
        expectStopped(node);
        expect(first.close).toHaveBeenCalledTimes(1);
        expect(testLoop()).toBeDisabled();
        expect(screen.queryByLabelText('Audio loop waveform')).not.toBeInTheDocument();
        const broken = FakeContext.instances[1];
        await waitFor(() => expect(broken.decodeAudioData).toHaveBeenCalledTimes(1));
        await act(async () => { broken.decoded.reject(new Error('Bad audio')); });
        expect(screen.getByRole('alert')).toHaveTextContent('Failed to decode audio');
        expect(screen.queryByRole('button', { name: 'STOP' })).not.toBeInTheDocument();

        view.rerender(<WaveformEditor {...defaults} audioUrl="blob:recovered" />);
        const recovered = FakeContext.instances[2];
        await decode(recovered, buffer(3));
        fireEvent.click(testLoop());
        expect(recovered.nodes[0].loopStart).toBe(1);
        expect(recovered.nodes[0].loopEnd).toBe(3);
        act(() => oldEnded());
        expect(stop()).toBeEnabled();
        view.rerender(<WaveformEditor {...defaults} audioUrl="" />);
        expectStopped(recovered.nodes[0]);
        expect(recovered.close).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('status')).toHaveTextContent('Select an available audio source');
        expect(screen.queryByLabelText('Audio loop waveform')).not.toBeInTheDocument();
        expect(FakeContext.instances).toHaveLength(3);
    });

    it('ignores a superseded decode and closes its context even if it resolves later', async () => {
        const view = render(<WaveformEditor {...defaults} />);
        const old = FakeContext.instances[0];
        await waitFor(() => expect(old.decodeAudioData).toHaveBeenCalledTimes(1));
        view.rerender(<WaveformEditor {...defaults} audioUrl="blob:second" />);
        expect(old.close).toHaveBeenCalledTimes(1);
        const current = FakeContext.instances[1];
        const currentBuffer = buffer(6);
        await decode(current, currentBuffer);
        fireEvent.click(testLoop());
        const node = current.nodes[0];
        await act(async () => { old.decoded.resolve(buffer(20)); });
        expect(stop()).toBeEnabled();
        expect(node.buffer).toBe(currentBuffer);
        expect(old.createBufferSource).not.toHaveBeenCalled();
        view.unmount();
        expectStopped(node);
        expect(current.close).toHaveBeenCalledTimes(1);
    });

    it('can stop a pending AudioContext resume and cannot start an outdated region when it settles', async () => {
        const view = render(<WaveformEditor {...defaults} />);
        const context = FakeContext.instances[0];
        await decode(context);
        const pending = deferred<void>();
        context.state = 'suspended';
        context.resume.mockImplementationOnce(async () => {
            await pending.promise;
            context.state = 'running';
        });
        fireEvent.click(testLoop());
        expect(stop()).toBeEnabled();
        expect(screen.getByRole('status')).toHaveTextContent('Starting loop test');
        view.rerender(<WaveformEditor {...defaults} loopStart={2} />);
        expect(testLoop()).toBeEnabled();
        await act(async () => { pending.resolve(); });
        expect(context.createBufferSource).not.toHaveBeenCalled();
        fireEvent.click(testLoop());
        expect(context.nodes[0].start).toHaveBeenCalledExactlyOnceWith(0, 2);
        fireEvent.click(stop());
        expectStopped(context.nodes[0]);
    });

    it('allows Stop during startup and reports a resume failure without a false playing state', async () => {
        render(<WaveformEditor {...defaults} />);
        const context = FakeContext.instances[0];
        await decode(context);
        context.state = 'suspended';
        const pending = deferred<void>();
        context.resume.mockReturnValueOnce(pending.promise);
        fireEvent.click(testLoop());
        fireEvent.click(stop());
        await act(async () => { pending.reject(new Error('Cancelled startup')); });
        expect(context.createBufferSource).not.toHaveBeenCalled();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();

        context.resume.mockRejectedValueOnce(new Error('Output unavailable'));
        await act(async () => { fireEvent.click(testLoop()); });
        expect(screen.getByRole('alert')).toHaveTextContent('Try again');
        expect(testLoop()).toBeEnabled();
        expect(context.createBufferSource).not.toHaveBeenCalled();

        await act(async () => { fireEvent.click(testLoop()); });
        expect(stop()).toBeEnabled();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(context.nodes[0].start).toHaveBeenCalledExactlyOnceWith(0, 1);
    });

    it('cannot revive a replaced source after its pending resume settles', async () => {
        const view = render(<WaveformEditor {...defaults} />);
        const old = FakeContext.instances[0];
        await decode(old);
        const pending = deferred<void>();
        old.state = 'suspended';
        old.resume.mockReturnValueOnce(pending.promise);
        fireEvent.click(testLoop());
        expect(stop()).toBeEnabled();

        view.rerender(<WaveformEditor {...defaults} audioUrl="blob:second" />);
        expect(old.close).toHaveBeenCalledTimes(1);
        const current = FakeContext.instances[1];
        await decode(current);
        fireEvent.click(testLoop());
        await act(async () => { pending.resolve(); });
        expect(old.createBufferSource).not.toHaveBeenCalled();
        expect(current.nodes[0].start).toHaveBeenCalledExactlyOnceWith(0, 1);
        expect(stop()).toBeEnabled();
    });

    it('returns to idle and releases the current node when its playback ends', async () => {
        render(<WaveformEditor {...defaults} />);
        const context = FakeContext.instances[0];
        await decode(context);
        fireEvent.click(testLoop());
        const node = context.nodes[0];
        act(() => { node.onended?.(); });
        expectStopped(node);
        expect(testLoop()).toBeEnabled();
        expect(screen.queryByText('Testing loop region')).not.toBeInTheDocument();
    });
});

import { useState } from 'react';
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
const defaults = { audioUrl: 'blob:first', loopStart: 1, loopEnd: 4, onChangeLoopRegion: vi.fn() };

beforeEach(() => {
    FakeContext.instances = [];
    defaults.onChangeLoopRegion.mockClear();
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
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledWith({ loopStart: 1.5, loopEnd: 4 }, 'scrub');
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

const startField = () => screen.getByRole('spinbutton', { name: 'Loop start (seconds)' });
const endField = () => screen.getByRole('spinbutton', { name: 'Loop end (seconds)' });
const edit = (field: HTMLElement, value: string) => {
    act(() => field.focus());
    fireEvent.change(field, { target: { value } });
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
};
function ControlledWaveform({ start = 1, end = 4 }: { start?: number; end?: number }) {
    const [region, setRegion] = useState({ loopStart: start, loopEnd: end });
    return <WaveformEditor {...defaults} {...region} onChangeLoopRegion={(next, mode) => {
        defaults.onChangeLoopRegion(next, mode);
        setRegion(next);
    }} />;
}

describe('Precise loop-region controls', () => {
    it('exposes named numeric controls after decode and commits exact times without dragging', async () => {
        render(<ControlledWaveform start={0} end={0} />);
        const context = FakeContext.instances[0];
        expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
        await decode(context, buffer(60));
        expect(startField()).toHaveValue(0);
        expect(endField()).toHaveValue(60);
        expect(screen.getByText('End follows the full audio duration.', { exact: false })).toBeInTheDocument();
        edit(startField(), '12.345');
        expect(defaults.onChangeLoopRegion).toHaveBeenLastCalledWith({ loopStart: 12.345, loopEnd: 0 }, 'commit');
        fireEvent.blur(startField());
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledTimes(1);
        edit(endField(), '23.456');
        expect(defaults.onChangeLoopRegion).toHaveBeenLastCalledWith({ loopStart: 12.345, loopEnd: 23.456 }, 'commit');
        expect(startField()).toHaveValue(12.345);
        expect(endField()).toHaveValue(23.456);
        fireEvent.click(testLoop());
        expect(context.nodes[0].loopStart).toBe(12.345);
        expect(context.nodes[0].loopEnd).toBe(23.456);
    });

    it('rejects empty, non-finite and out-of-range drafts without writing or stopping valid playback', async () => {
        render(<ControlledWaveform />);
        const context = FakeContext.instances[0];
        await decode(context);
        fireEvent.click(testLoop());
        for (const value of ['', '1e999', '-1', '4', '5']) {
            edit(startField(), value);
            expect(startField()).toHaveAttribute('aria-invalid', 'true');
            expect(startField()).toHaveAccessibleDescription(/loop is unchanged/);
            expect(screen.getByRole('alert')).toHaveTextContent('The loop is unchanged');
            fireEvent.keyDown(startField(), { key: 'Escape' });
            expect(startField()).toHaveValue(1);
        }
        for (const value of ['0', '1', '11']) {
            edit(endField(), value);
            expect(endField()).toHaveAttribute('aria-invalid', 'true');
            fireEvent.keyDown(endField(), { key: 'Escape' });
            expect(endField()).toHaveValue(4);
        }
        expect(defaults.onChangeLoopRegion).not.toHaveBeenCalled();
        expect(context.nodes[0].stop).not.toHaveBeenCalled();
        expect(stop()).toBeEnabled();

        edit(startField(), '2.125');
        expectStopped(context.nodes[0]);
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledExactlyOnceWith({ loopStart: 2.125, loopEnd: 4 }, 'commit');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(testLoop()).toBeEnabled();
    });

    it('commits on blur, supports millisecond nudges, and keeps input events out of workspace shortcuts', async () => {
        const behind = vi.fn();
        window.addEventListener('keydown', behind);
        window.addEventListener('keyup', behind);
        try {
            render(<ControlledWaveform />);
            await decode(FakeContext.instances[0]);
            act(() => startField().focus());
            expect(startField()).toHaveFocus();
            expect(fireEvent.keyDown(startField(), { key: 'ArrowUp' })).toBe(false);
            expect(startField()).toHaveValue(1.001);
            expect(defaults.onChangeLoopRegion).not.toHaveBeenCalled();
            fireEvent.keyUp(startField(), { key: 'ArrowUp' });
            expect(fireEvent.keyDown(startField(), { key: 'Delete' })).toBe(true);
            fireEvent.keyUp(startField(), { key: 'Delete' });
            expect(fireEvent.keyDown(startField(), { key: 'z', ctrlKey: true })).toBe(true);
            expect(behind).not.toHaveBeenCalled();
            fireEvent.blur(startField());
            expect(defaults.onChangeLoopRegion).toHaveBeenCalledExactlyOnceWith({ loopStart: 1.001, loopEnd: 4 }, 'commit');
            edit(startField(), '1.23456');
            expect(fireEvent.keyDown(startField(), { key: 'ArrowUp' })).toBe(false);
            expect(startField()).toHaveValue(1.23556);
            fireEvent.keyDown(startField(), { key: 'Enter' });
            expect(defaults.onChangeLoopRegion).toHaveBeenLastCalledWith({ loopStart: 1.23556, loopEnd: 4 }, 'commit');
        } finally {
            window.removeEventListener('keydown', behind);
            window.removeEventListener('keyup', behind);
        }
    });

    it('synchronizes both fields with waveform drags and externally updated markers', async () => {
        const view = render(<WaveformEditor {...defaults} />);
        await decode(FakeContext.instances[0]);
        edit(startField(), '4');
        expect(screen.getByRole('alert')).toBeInTheDocument();
        view.rerender(<WaveformEditor {...defaults} loopStart={2} loopEnd={5} />);
        expect(startField()).toHaveValue(2);
        expect(endField()).toHaveValue(5);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();

        const canvas = screen.getByLabelText('Audio loop waveform');
        vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 80));
        fireEvent.pointerDown(canvas, { button: 0, buttons: 1, pointerId: 1, clientX: 75 });
        fireEvent.pointerUp(canvas, { pointerId: 1 });
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledWith({ loopStart: 2.5, loopEnd: 5 }, 'scrub');
        view.rerender(<WaveformEditor {...defaults} loopStart={2.5} loopEnd={5} />);
        expect(startField()).toHaveValue(2.5);
        expect(endField()).toHaveValue(5);
    });

    it('supports regions shorter than a millisecond and clamps inherited markers to the new duration', async () => {
        render(<ControlledWaveform start={1} end={4} />);
        const context = FakeContext.instances[0];
        await decode(context, buffer(0.0005));
        expect(startField()).toHaveValue(0);
        expect(endField()).toHaveValue(0.0005);
        edit(startField(), '0.0001');
        edit(endField(), '0.0003');
        expect(startField()).toHaveValue(0.0001);
        expect(endField()).toHaveValue(0.0003);
        fireEvent.click(testLoop());
        expect(context.nodes[0].loopStart).toBe(0.0001);
        expect(context.nodes[0].loopEnd).toBe(0.0003);
        expect(fireEvent.keyDown(startField(), { key: 'ArrowUp' })).toBe(false);
        expect(startField()).toHaveValue(0.00015);
        fireEvent.keyDown(startField(), { key: 'Enter' });
        expectStopped(context.nodes[0]);
        expect(defaults.onChangeLoopRegion).toHaveBeenLastCalledWith({ loopStart: 0.00015, loopEnd: 0.0003 }, 'commit');
    });

    it('normalizes inherited markers when a displayed bound is explicitly entered', async () => {
        render(<ControlledWaveform start={20} end={30} />);
        await decode(FakeContext.instances[0], buffer(10));
        expect(startField()).toHaveValue(9.999);
        expect(endField()).toHaveValue(10);
        expect(screen.getByText(/Stored markers do not fit this sound/)).toBeInTheDocument();
        edit(endField(), '10.0');
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledExactlyOnceWith({ loopStart: 9.999, loopEnd: 10 }, 'commit');
        expect(screen.queryByText(/Stored markers do not fit this sound/)).not.toBeInTheDocument();
    });

    it('clears drafts without writing or stopping playback when full duration is already active', async () => {
        render(<ControlledWaveform start={0} end={0} />);
        const context = FakeContext.instances[0];
        await decode(context);
        fireEvent.click(testLoop());
        edit(startField(), '10');
        expect(startField()).toHaveAttribute('aria-invalid', 'true');
        fireEvent.click(screen.getByRole('button', { name: 'Use full duration' }));
        expect(defaults.onChangeLoopRegion).not.toHaveBeenCalled();
        expect(context.nodes[0].stop).not.toHaveBeenCalled();
        expect(stop()).toBeEnabled();
        expect(startField()).toHaveValue(0);
        expect(endField()).toHaveValue(10);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('restores a dynamic end from an equivalent fixed region without interrupting playback', async () => {
        render(<ControlledWaveform start={0} end={10} />);
        const context = FakeContext.instances[0];
        await decode(context);
        fireEvent.click(testLoop());
        const reset = screen.getByRole('button', { name: 'Use full duration' });
        fireEvent.click(reset);
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledExactlyOnceWith({ loopStart: 0, loopEnd: 0 }, 'commit');
        expect(context.nodes[0].stop).not.toHaveBeenCalled();
        expect(stop()).toBeEnabled();
        expect(screen.getByText('End follows the full audio duration.', { exact: false })).toBeInTheDocument();
        fireEvent.click(reset);
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledTimes(1);
        expect(context.nodes[0].stop).not.toHaveBeenCalled();
    });

    it('keeps pointer drags valid when the entire sound is shorter than a millisecond', async () => {
        render(<ControlledWaveform start={0} end={0} />);
        await decode(FakeContext.instances[0], buffer(0.0005));
        const canvas = screen.getByLabelText('Audio loop waveform');
        vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 80));
        fireEvent.pointerDown(canvas, { button: 0, buttons: 1, pointerId: 1, clientX: 0 });
        fireEvent.pointerMove(canvas, { buttons: 1, pointerId: 1, clientX: 300 });
        fireEvent.pointerUp(canvas, { pointerId: 1 });
        expect(defaults.onChangeLoopRegion).toHaveBeenLastCalledWith({ loopStart: 0.00025, loopEnd: 0 }, 'scrub');
        expect(startField()).toHaveValue(0.00025);
        fireEvent.pointerDown(canvas, { button: 0, buttons: 1, pointerId: 2, clientX: 300 });
        fireEvent.pointerMove(canvas, { buttons: 1, pointerId: 2, clientX: 0 });
        fireEvent.pointerUp(canvas, { pointerId: 2 });
        expect(defaults.onChangeLoopRegion).toHaveBeenLastCalledWith({ loopStart: 0.00025, loopEnd: 0.000375 }, 'scrub');
        expect(endField()).toHaveValue(0.000375);
    });

    it('resets both markers atomically and restores the default duration behavior', async () => {
        render(<ControlledWaveform />);
        const context = FakeContext.instances[0];
        await decode(context);
        fireEvent.click(testLoop());
        edit(startField(), '9');
        expect(startField()).toHaveAttribute('aria-invalid', 'true');
        fireEvent.click(screen.getByRole('button', { name: 'Use full duration' }));
        expectStopped(context.nodes[0]);
        expect(defaults.onChangeLoopRegion).toHaveBeenCalledExactlyOnceWith({ loopStart: 0, loopEnd: 0 }, 'commit');
        expect(startField()).toHaveValue(0);
        expect(endField()).toHaveValue(10);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByText('End follows the full audio duration.', { exact: false })).toBeInTheDocument();
    });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioCard } from '../../components/UI/Browser/AudioCard';
import type { AudioData } from '../../types';
import { editorSession } from '../../utils/editorSession';
import { PreviewAudio, installPreviewAudio, expectReleased } from './fixtures/previewAudio';

const audio: AudioData = { id: 'sound', name: 'Sound.wav', url: 'blob:sound', type: 'audio/wav', duration: 10 };
const second: AudioData = { ...audio, id: 'other', name: 'Other.wav', url: 'blob:other' };
const play = (name = audio.name) => screen.getByRole('button', { name: `Play preview of ${name}` });
const stop = (name = audio.name) => screen.getByRole('button', { name: `Stop preview of ${name}` });

beforeEach(() => {
    installPreviewAudio();
    editorSession.close(editorSession.beginTransition());
});
afterEach(() => {
    editorSession.close(editorSession.beginTransition());
    vi.unstubAllGlobals();
});

describe('AudioCard preview lifetime', () => {
    it('reports pending and fulfilled playback and releases the element on Stop or natural end', async () => {
        render(<AudioCard audio={audio} onDelete={vi.fn()} />);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        expect(first.play).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('status')).toHaveTextContent('Starting preview');
        expect(screen.queryByText('Playing preview')).not.toBeInTheDocument();
        expect(stop().parentElement).toHaveClass('opacity-100');
        await act(async () => { first.fulfill(); });
        expect(screen.getByRole('status')).toHaveTextContent('Playing preview');
        fireEvent.click(stop());
        expectReleased(first);
        expect(play()).toBeEnabled();
        fireEvent.click(play());
        const next = PreviewAudio.instances[1];
        act(() => next.dispatchEvent(new Event('playing')));
        expect(screen.getByRole('status')).toHaveTextContent('Playing preview');
        act(() => next.end());
        expectReleased(next);
        expect(play()).toBeEnabled();
        await act(async () => { next.fulfill(); });
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('reports a rejected play and a media error without false playing state, and allows retry', async () => {
        render(<AudioCard audio={audio} onDelete={vi.fn()} />);
        fireEvent.click(play());
        const denied = PreviewAudio.instances[0];
        await act(async () => { denied.reject(); });
        expect(screen.getByRole('alert')).toHaveTextContent('Try again');
        expect(play()).toBeEnabled();
        expectReleased(denied);
        expect(screen.queryByRole('status')).not.toBeInTheDocument();

        fireEvent.click(play());
        const retry = PreviewAudio.instances[1];
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        await act(async () => { retry.fulfill(); });
        expect(screen.getByRole('status')).toHaveTextContent('Playing preview');
        act(() => retry.fail());
        expectReleased(retry);
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(play()).toBeEnabled();
    });

    it('stops a pending preview before starting another card and ignores stale media events/rejection', async () => {
        render(<><AudioCard audio={audio} onDelete={vi.fn()} /><AudioCard audio={second} onDelete={vi.fn()} /></>);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        fireEvent.click(play(second.name));
        const next = PreviewAudio.instances[1];
        expectReleased(first);
        expect(play()).toBeEnabled();
        await act(async () => { next.fulfill(); });
        await act(async () => {
            first.dispatchEvent(new Event('playing'));
            first.dispatchEvent(new Event('ended'));
            first.reject();
        });
        expect(stop(second.name)).toBeEnabled();
        expect(screen.getByRole('status')).toHaveTextContent('Playing preview');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(next.paused).toBe(false);
    });

    it('releases audio on a reused source, library scope change, and unmount', async () => {
        const onDelete = vi.fn();
        const view = render(<AudioCard audio={audio} previewScope="one" onDelete={onDelete} />);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        const changed = { ...audio, url: 'blob:replacement' };
        view.rerender(<AudioCard audio={changed} previewScope="one" onDelete={onDelete} />);
        expectReleased(first);
        fireEvent.click(play());
        const next = PreviewAudio.instances[1];
        expect(next.src).toBe(changed.url);
        await act(async () => { next.fulfill(); first.fulfill(); });
        expect(stop()).toBeEnabled();

        view.rerender(<AudioCard audio={changed} previewScope="two" onDelete={onDelete} />);
        expectReleased(next);
        expect(play()).toBeEnabled();
        fireEvent.click(play());
        const third = PreviewAudio.instances[2];
        view.unmount();
        expectReleased(third);
        await act(async () => { third.reject(); });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('stops immediately when deleting a card and does not revoke the library-owned URL', async () => {
        const onDelete = vi.fn();
        render(<AudioCard audio={audio} onDelete={onDelete} />);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        await act(async () => { first.fulfill(); });
        fireEvent.click(screen.getByRole('button', { name: 'Delete audio Sound.wav' }));
        expect(onDelete).toHaveBeenCalledTimes(1);
        expectReleased(first);
        expect(audio.url).toBe('blob:sound');
        expect(play()).toBeEnabled();
    });

    it('stops on project session changes but not ordinary revision updates', async () => {
        const transition = editorSession.beginTransition();
        editorSession.complete(transition, 'project-one', null, 1);
        render(<AudioCard audio={audio} onDelete={vi.fn()} />);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        await act(async () => { first.fulfill(); });
        act(() => { editorSession.advanceRevision('project-one', 2); });
        expect(first.paused).toBe(false);
        act(() => { editorSession.beginTransition(); });
        expectReleased(first);
        expect(play()).toBeEnabled();
        fireEvent.click(play());
        expect(PreviewAudio.instances).toHaveLength(1);
        expect(screen.getByRole('alert')).toBeInTheDocument();
    });
});

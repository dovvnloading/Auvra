import { vi } from 'vitest';

/** Minimal detached media element with a controllable play promise and real event dispatch. */
export class PreviewAudio extends EventTarget {
    static instances: PreviewAudio[] = [];
    src: string;
    paused = true;
    ended = false;
    private resolvePlay!: () => void;
    private rejectPlay!: (error: Error) => void;
    private readonly request = new Promise<void>((resolve, reject) => {
        this.resolvePlay = resolve;
        this.rejectPlay = reject;
    });

    constructor(src = '') {
        super();
        this.src = src;
        PreviewAudio.instances.push(this);
    }

    play = vi.fn(() => {
        this.paused = false;
        return this.request;
    });
    pause = vi.fn(() => {
        this.paused = true;
        this.dispatchEvent(new Event('pause'));
    });
    removeAttribute = vi.fn((name: string) => {
        if (name === 'src') this.src = '';
    });
    load = vi.fn();

    fulfill() { this.resolvePlay(); }
    reject(error = new Error('Playback was blocked')) { this.rejectPlay(error); }
    end() {
        this.ended = true;
        this.paused = true;
        this.dispatchEvent(new Event('ended'));
    }
    fail() { this.dispatchEvent(new Event('error')); }
}

export function installPreviewAudio() {
    PreviewAudio.instances = [];
    vi.stubGlobal('Audio', PreviewAudio);
}

export function expectReleased(element: PreviewAudio) {
    // Verify that pause alone was not mistaken for releasing the source.
    if (!element.paused || element.src !== '' || element.pause.mock.calls.length !== 1
        || element.load.mock.calls.length !== 1) {
        throw new Error('Preview element was not paused and released exactly once');
    }
}

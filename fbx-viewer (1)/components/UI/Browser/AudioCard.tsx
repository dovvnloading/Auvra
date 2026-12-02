
import React, { useLayoutEffect, useRef, useState } from 'react';
import { MusicIcon, PlayIcon, StopIcon, TrashIcon } from '../Icons';
import type { AudioData } from '../../../types';
import { editorSession } from '../../../utils/editorSession';

interface AudioCardProps {
    audio: AudioData;
    onDelete: () => void;
    /** Changes when the owning library/project navigation context changes. */
    previewScope?: string;
    /** Replaces the name label while the asset is being renamed. */
    nameEditor?: React.ReactNode;
    onRenameRequest?: () => void;
}

type PreviewState = 'idle' | 'starting' | 'playing' | 'error';
interface Preview {
    stop: (next?: PreviewState) => void;
}

// Auditions are exclusive across library cards, including separate mounted browsers.
// Each play gets its own element so late events/promises cannot be mistaken for a new play.
let activePreview: Preview | null = null;

export const AudioCard: React.FC<AudioCardProps> = ({ audio, onDelete, previewScope, nameEditor, onRenameRequest }) => {
    const previewRef = useRef<Preview | null>(null);
    const [state, setState] = useState<PreviewState>('idle');
    const active = state === 'starting' || state === 'playing';

    // Dispose before the next screen paints when a card is removed or reused for another source.
    useLayoutEffect(() => {
        setState('idle');
        return () => previewRef.current?.stop();
    }, [audio.id, audio.url, previewScope]);

    const togglePlay = (event: React.MouseEvent) => {
        event.stopPropagation();
        if (previewRef.current) {
            previewRef.current.stop('idle');
            return;
        }

        activePreview?.stop('idle');
        const lease = editorSession.getSnapshot();
        if (!audio.url || lease.phase === 'transitioning') {
            setState('error');
            return;
        }

        let media: HTMLAudioElement;
        try {
            media = new Audio(audio.url);
        } catch {
            setState('error');
            return;
        }
        let unsubscribe = () => {};
        const isCurrent = () => previewRef.current === preview;
        const playing = () => {
            if (isCurrent() && !media.paused && !media.ended) setState('playing');
        };
        const ended = () => preview.stop('idle');
        const failed = () => preview.stop('error');
        const preview: Preview = {
            stop(next) {
                if (!isCurrent()) return;
                previewRef.current = null;
                if (activePreview === preview) activePreview = null;
                unsubscribe();
                media.removeEventListener('playing', playing);
                media.removeEventListener('pause', ended);
                media.removeEventListener('ended', ended);
                media.removeEventListener('error', failed);
                // Reset the media resource as well as pausing; load aborts pending play requests.
                media.pause();
                media.removeAttribute('src');
                media.load();
                if (next) setState(next);
            },
        };

        previewRef.current = preview;
        activePreview = preview;
        media.addEventListener('playing', playing);
        media.addEventListener('pause', ended);
        media.addEventListener('ended', ended);
        media.addEventListener('error', failed);
        unsubscribe = editorSession.subscribe(() => {
            const current = editorSession.getSnapshot();
            // Ordinary project revisions do not interrupt auditioning.
            if (current.generation !== lease.generation || current.projectId !== lease.projectId || current.phase !== lease.phase) {
                preview.stop('idle');
            }
        });
        setState('starting');
        try {
            void media.play().then(() => {
                if (!isCurrent()) return;
                if (media.paused || media.ended) ended();
                else playing();
            }, failed);
        } catch {
            failed();
        }
    };

    return (
        <div className="group relative flex flex-col gap-1 cursor-pointer">
            <div className="aspect-square bg-gray-800 rounded-md border border-gray-700 overflow-hidden group-hover:border-white transition-all shadow-sm relative flex items-center justify-center">
                
                {/* Audio Waveform Viz (Placeholder) */}
                <div className="w-full h-full flex items-center justify-center opacity-30">
                    <MusicIcon size={32} />
                </div>

                {/* Type Badge */}
                <div className="absolute top-1 right-1 p-1 bg-gray-900/80 rounded text-gray-400">
                    <MusicIcon size={10} />
                </div>

                {/* Duration Badge */}
                <div className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/60 rounded text-2xs text-gray-300 font-mono">
                    {audio.duration ? `${audio.duration.toFixed(1)}s` : '...'}
                </div>

                {/* Actions Overlay */}
                <div className={`absolute inset-0 bg-black/60 backdrop-blur-[1px] ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'} transition-opacity flex flex-col items-center justify-center gap-2`}>
                    <button 
                        type="button"
                        onClick={togglePlay}
                        className="p-2 bg-blue-600 hover:bg-blue-500 text-accent-ink rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-white"
                        title={active ? "Stop Preview" : "Play Preview"}
                        aria-label={`${active ? 'Stop' : 'Play'} preview of ${audio.name}`}
                    >
                        {active ? <StopIcon size={14} aria-hidden="true" /> : <PlayIcon size={14} aria-hidden="true" />}
                    </button>
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); previewRef.current?.stop('idle'); onDelete(); }}
                        className="p-2 bg-red-600 hover:bg-red-500 text-white rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-white"
                        title="Delete Audio"
                        aria-label={`Delete audio ${audio.name}`}
                    >
                        <TrashIcon size={14} />
                    </button>
                </div>
            </div>
            {active && <span role="status" className="text-2xs text-center text-gray-300">{state === 'starting' ? 'Starting preview…' : 'Playing preview'}</span>}
            {state === 'error' && <span role="alert" className="text-2xs text-center text-amber-400">Preview could not play. Try again.</span>}
            {nameEditor ?? (
                <span onDoubleClick={onRenameRequest} title={audio.name} className="text-2xs truncate px-0.5 text-center text-gray-400 group-hover:text-white">
                    {audio.name}
                </span>
            )}
        </div>
    );
};

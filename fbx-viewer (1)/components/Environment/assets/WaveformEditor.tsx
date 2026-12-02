
import React, { useCallback, useRef, useEffect, useId, useLayoutEffect, useState } from 'react';
import { PlayIcon, SpinnerIcon, StopIcon } from '../../UI/Icons';
import { frontendDiagnostics } from '../../../diagnostics/runtime';

interface WaveformEditorProps {
    audioUrl: string;
    loopStart: number | undefined;
    loopEnd: number | undefined; 
    /** Both markers are saved together; zero end means the full decoded duration. */
    onChangeLoopRegion: (region: { loopStart: number; loopEnd: number }, mode: 'scrub' | 'commit') => void;
}

const MARKER_STEP = 0.001;

interface LoopTimeFieldProps {
    marker: 'start' | 'end';
    value: number;
    other: number;
    duration: number;
    resetVersion: number;
    onCommit: (value: number) => void;
}

/** Keep typed drafts separate from the authored region. Invalid text never writes a marker. */
const LoopTimeField: React.FC<LoopTimeFieldProps> = ({ marker, value, other, duration, resetVersion, onCommit }) => {
    const id = useId();
    const [draft, setDraft] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    useLayoutEffect(() => {
        setDraft(null);
        setError(null);
    }, [value, other, duration, resetVersion]);

    const commit = () => {
        if (draft === null) return;
        const typed = Number(draft);
        if (!draft.trim() || !Number.isFinite(typed)) {
            setError('Enter a finite time in seconds. The loop is unchanged.');
            return;
        }
        if (marker === 'start' ? typed < 0 || typed >= other : typed <= other || typed > duration) {
            setError(marker === 'start'
                ? 'Start must be at least 0 and before End. The loop is unchanged.'
                : 'End must be after Start and no later than the duration. The loop is unchanged.');
            return;
        }
        setDraft(null);
        setError(null);
        onCommit(typed);
    };

    return (
        <div className="min-w-0 space-y-1">
            <label htmlFor={id} className="block text-2xs font-medium text-gray-300">
                Loop {marker} (seconds)
            </label>
            <input
                id={id}
                type="number"
                inputMode="decimal"
                min={0}
                max={duration}
                step="any"
                value={draft ?? String(value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={event => { setDraft(event.target.value); setError(null); }}
                onBlur={commit}
                onKeyDown={event => {
                    // Keep text editing, including native copy/paste/undo, out of scene hotkeys.
                    event.stopPropagation();
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        commit();
                    } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setDraft(null);
                        setError(null);
                    } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.ctrlKey && !event.altKey && !event.metaKey) {
                        // Millisecond nudges, with finer steps for sounds shorter than ten milliseconds.
                        event.preventDefault();
                        const typed = draft === null ? value : Number(draft);
                        if (draft !== null && (!draft.trim() || !Number.isFinite(typed))) return;
                        const step = Math.min(MARKER_STEP, duration / 10);
                        // Remove binary floating-point noise without snapping finer typed values to a millisecond grid.
                        const next = Number((typed + (event.key === 'ArrowUp' ? step : -step)).toPrecision(15));
                        if (marker === 'start' ? next >= 0 && next < other : next > other && next <= duration) {
                            setDraft(String(next));
                            setError(null);
                        }
                    }
                }}
                onKeyUp={event => event.stopPropagation()}
                className="h-7 w-full min-w-0 rounded border border-gray-700 bg-gray-900 px-2 text-xs tabular-nums text-white focus:border-accent focus:outline-none aria-invalid:border-bad"
            />
            {error && <p id={`${id}-error`} role="alert" className="break-words text-2xs text-red-400">{error}</p>}
        </div>
    );
};

interface Audition {
    node: AudioBufferSourceNode | null;
    started: boolean;
}

/** A new source owns a fresh buffer, drawing, context and playback state. */
export const WaveformEditor: React.FC<WaveformEditorProps> = (props) => (
    <WaveformSource key={props.audioUrl} {...props} />
);

const WaveformSource: React.FC<WaveformEditorProps> = ({ 
    audioUrl, 
    loopStart,
    loopEnd, 
    onChangeLoopRegion
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
    const [markerResetVersion, setMarkerResetVersion] = useState(0);
    const [isLoading, setIsLoading] = useState(Boolean(audioUrl));
    const [error, setError] = useState<string | null>(null);
    const [auditionState, setAuditionState] = useState<'idle' | 'starting' | 'playing'>('idle');
    const [auditionMessage, setAuditionMessage] = useState<string | null>(null);
    const [auditionError, setAuditionError] = useState(false);
    const auditionRef = useRef<Audition | null>(null);
    const ctxRef = useRef<AudioContext | null>(null);
    const draggingRef = useRef<'start' | 'end' | null>(null);

    const releaseAudition = useCallback(() => {
        const audition = auditionRef.current;
        if (!audition) return false;
        // Invalidate first: even a queued onended or pending resume belongs to the old audition.
        auditionRef.current = null;
        const node = audition.node;
        if (node) {
            node.onended = null;
            if (audition.started) {
                try { node.stop(); } catch { /* It may already have ended. */ }
            }
            node.disconnect();
        }
        return true;
    }, []);

    const stopAudition = useCallback((message: string | null = null) => {
        if (!releaseAudition()) return;
        setAuditionState('idle');
        setAuditionError(false);
        setAuditionMessage(message);
    }, [releaseAudition]);

    // Source changes remount this component. Stop the old sound and release its context
    // in layout cleanup, before the new source can display a waveform or start playing.
    useLayoutEffect(() => {
        if (!audioUrl) return;
        let active = true;
        const controller = new AbortController();
        let context: AudioContext;
        try {
            const AudioContextClass = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!AudioContextClass) throw new Error('Web Audio is unavailable.');
            context = new AudioContextClass();
        } catch (err) {
            frontendDiagnostics.failure('waveform_decode_failed', err);
            setError('Failed to initialize audio');
            setIsLoading(false);
            return;
        }
        ctxRef.current = context;
        setAudioBuffer(null);
        setError(null);
        setIsLoading(true);

        fetch(audioUrl, { signal: controller.signal })
            .then(res => {
                if (!res.ok) throw new Error('Audio source could not be read.');
                return res.arrayBuffer();
            })
            .then(bytes => {
                if (!active) return null;
                return context.decodeAudioData(bytes);
            })
            .then(decodedBuffer => {
                if (!active || !decodedBuffer) return;
                if (!Number.isFinite(decodedBuffer.duration) || decodedBuffer.duration <= 0) {
                    throw new Error('The audio source has no playable duration.');
                }
                setAudioBuffer(decodedBuffer);
                setIsLoading(false);
            })
            .catch(err => {
                if (!active) return;
                frontendDiagnostics.failure('waveform_decode_failed', err);
                setError('Failed to decode audio');
                setIsLoading(false);
            });

        return () => {
            active = false;
            controller.abort();
            draggingRef.current = null;
            releaseAudition();
            if (ctxRef.current === context) ctxRef.current = null;
            void context.close().catch(() => undefined);
        };
    }, [audioUrl, releaseAudition]);

    // Clamp inherited markers to this decoded source, preserving every valid region.
    // The canvas and audition always use exactly the same effective bounds.
    const duration = audioBuffer?.duration ?? 0;
    const usesFullEnd = loopEnd === undefined || !Number.isFinite(loopEnd) || loopEnd <= 0;
    const effectiveLoopEnd = usesFullEnd ? duration : Math.min(loopEnd!, duration);
    const boundedStart = loopStart !== undefined && Number.isFinite(loopStart)
        ? Math.max(0, Math.min(loopStart, duration)) : 0;
    const effectiveLoopStart = boundedStart < effectiveLoopEnd ? boundedStart : Math.max(0, effectiveLoopEnd - MARKER_STEP);
    const inheritedMarkersAdjusted = (loopStart ?? 0) !== effectiveLoopStart
        || (loopEnd !== undefined && loopEnd !== 0 && loopEnd !== effectiveLoopEnd);

    const changeMarker = (marker: 'start' | 'end', value: number, mode: 'scrub' | 'commit') => {
        const start = marker === 'start' ? value : effectiveLoopStart;
        const end = marker === 'end' ? value : effectiveLoopEnd;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end || end > duration) return;
        const boundsChanged = start !== effectiveLoopStart || end !== effectiveLoopEnd;
        if (mode === 'scrub' && !boundsChanged) return;
        // Preserve the dynamic full-end default when only the start is edited.
        const savedEnd = marker === 'start' && usesFullEnd ? 0 : end;
        if ((loopStart ?? 0) === start && (loopEnd ?? 0) === savedEnd) return;
        if (boundsChanged) stopAudition('Loop region changed. Test loop again.');
        onChangeLoopRegion({ loopStart: start, loopEnd: savedEnd }, mode);
    };

    const useFullDuration = () => {
        setMarkerResetVersion(version => version + 1);
        // Reset drafts even when the authored default is already selected. A no-op must
        // not stop a valid audition or add an empty inspector undo step.
        if ((loopStart ?? 0) === 0 && (loopEnd ?? 0) === 0) return;
        // Restoring the dynamic end can change the stored region without changing playback.
        if (effectiveLoopStart !== 0 || effectiveLoopEnd !== duration) {
            stopAudition('Loop region changed. Test loop again.');
        }
        onChangeLoopRegion({ loopStart: 0, loopEnd: 0 }, 'commit');
    };

    // A controlled region change (including one made elsewhere) invalidates even a
    // not-yet-started audition. Retesting is explicit, rather than secretly looping old bounds.
    useLayoutEffect(() => {
        stopAudition('Loop region changed. Test loop again.');
    }, [audioBuffer, effectiveLoopStart, effectiveLoopEnd, stopAudition]);

    // Draw Waveform
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !audioBuffer) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const width = canvas.width;
        const height = canvas.height;
        const data = audioBuffer.getChannelData(0);
        const step = Math.ceil(data.length / width);
        const amp = height / 2;

        // 1. Background (Inactive container)
        ctx.fillStyle = '#111827'; // Dark gray
        ctx.fillRect(0, 0, width, height);

        // 2. Calculate Pixel Positions
        const startX = (effectiveLoopStart / duration) * width;
        const endX = (effectiveLoopEnd / duration) * width;

        // 3. Draw Active Region Background (Lighter Gray)
        ctx.fillStyle = '#1f2937'; 
        if (endX > startX) {
            ctx.fillRect(startX, 0, endX - startX, height);
        }

        // 4. Draw Inactive Dimming (Pre-Start and Post-End)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        // Pre-Start
        ctx.fillRect(0, 0, startX, height);
        // Post-End
        ctx.fillRect(endX, 0, width - endX, height);

        // 5. Draw Waveform
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#6b7280'; // Medium gray
        ctx.beginPath();

        for (let i = 0; i < width; i++) {
            let min = 1.0;
            let max = -1.0;
            
            for (let j = 0; j < step; j++) {
                const datum = data[(i * step) + j];
                if (datum < min) min = datum;
                if (datum > max) max = datum;
            }
            
            ctx.moveTo(i, (1 + min) * amp);
            ctx.lineTo(i, (1 + max) * amp);
        }
        ctx.stroke();

        // 6. Draw Overlay (Second pass of dimming on top of waveform for inactive areas)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(0, 0, startX, height);
        ctx.fillRect(endX, 0, width - endX, height);

        // 7. START Line (Cyan)
        ctx.strokeStyle = '#06b6d4'; 
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(startX, 0);
        ctx.lineTo(startX, height);
        ctx.stroke();

        // 8. END Line (Amber)
        ctx.strokeStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(endX, 0);
        ctx.lineTo(endX, height);
        ctx.stroke();

        // 9. Labels
        ctx.font = '10px monospace';
        
        // Start Label
        ctx.fillStyle = '#06b6d4';
        const labelPrecision = effectiveLoopEnd - effectiveLoopStart < MARKER_STEP ? 6 : 3;
        const startLabel = `${effectiveLoopStart.toFixed(labelPrecision)}s`;
        const startTextX = Math.max(2, Math.min(startX + 4, width - ctx.measureText(startLabel).width - 2));
        ctx.fillText(startLabel, startTextX, height - 6);

        // End Label
        ctx.fillStyle = '#f59e0b';
        const endLabel = `${effectiveLoopEnd.toFixed(labelPrecision)}s`;
        const endWidth = ctx.measureText(endLabel).width;
        const endTextX = Math.max(2, Math.min(endX - endWidth - 4, width - endWidth));
        ctx.fillText(endLabel, endTextX, 12);

    }, [audioBuffer, effectiveLoopStart, effectiveLoopEnd, duration]);

    const handlePointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0 || !audioBuffer || !canvasRef.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        
        const rect = canvasRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const width = rect.width;
        
        const startX = (effectiveLoopStart / duration) * width;
        const endX = (effectiveLoopEnd / duration) * width;

        // Determine closest handle
        const distStart = Math.abs(x - startX);
        const distEnd = Math.abs(x - endX);

        if (distStart < distEnd && distStart < 30) {
            draggingRef.current = 'start';
        } else if (distEnd < 30) {
            draggingRef.current = 'end';
        } else {
            // Default to whatever is closer if click is vague, but prioritize closest valid region edge
            draggingRef.current = distStart < distEnd ? 'start' : 'end';
        }
        
        processDrag(e);
    };

    const handlePointerMove = (e: React.PointerEvent) => {
        if (e.buttons !== 1 || !draggingRef.current) return;
        processDrag(e);
    };

    const handlePointerUp = (e: React.PointerEvent) => {
        draggingRef.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    };

    const processDrag = (e: React.PointerEvent) => {
        if (!audioBuffer || !canvasRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        if (rect.width <= 0) return;
        const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
        const ratio = x / rect.width;
        const time = ratio * duration;

        if (draggingRef.current === 'start') {
            const gap = Math.min(MARKER_STEP, effectiveLoopEnd / 2);
            changeMarker('start', Math.max(0, Math.min(time, effectiveLoopEnd - gap)), 'scrub');
        } else if (draggingRef.current === 'end') {
            const gap = Math.min(MARKER_STEP, (duration - effectiveLoopStart) / 2);
            changeMarker('end', Math.min(duration, Math.max(time, effectiveLoopStart + gap)), 'scrub');
        }
    };

    const togglePlay = async () => {
        if (auditionRef.current) {
            stopAudition();
            return;
        }
        const context = ctxRef.current;
        if (!audioBuffer || !context || context.state === 'closed' || effectiveLoopEnd <= effectiveLoopStart) return;

        const audition: Audition = { node: null, started: false };
        auditionRef.current = audition;
        setAuditionState('starting');
        setAuditionError(false);
        setAuditionMessage(null);
        try {
            if (context.state !== 'running') await context.resume();
            if (auditionRef.current !== audition) return;
            if (context.state !== 'running') throw new Error('Audio output is not running.');
            const source = context.createBufferSource();
            audition.node = source;
            source.buffer = audioBuffer;
            source.loop = true;
            source.loopStart = effectiveLoopStart;
            source.loopEnd = effectiveLoopEnd;
            source.onended = () => {
                if (auditionRef.current === audition) stopAudition();
            };
            source.connect(context.destination);
            source.start(0, effectiveLoopStart);
            audition.started = true;
            setAuditionState('playing');
        } catch (err) {
            if (auditionRef.current !== audition) return;
            releaseAudition();
            frontendDiagnostics.failure('waveform_audition_failed', err);
            setAuditionState('idle');
            setAuditionError(true);
            setAuditionMessage('Could not test the loop. Try again.');
        }
    };

    if (!audioUrl) return <p role="status" className="text-2xs text-gray-400">Select an available audio source to test its loop.</p>;
    if (error) return <div role="alert" className="text-2xs text-red-400 p-2 border border-red-900/50 bg-red-900/20 rounded">{error}. Choose an available audio source.</div>;

    const auditionActive = auditionState !== 'idle';

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                <span className="text-2xs font-medium text-gray-400">Waveform (Loop Region)</span>
                <button 
                    type="button"
                    onClick={() => void togglePlay()}
                    disabled={!auditionActive && (isLoading || !audioBuffer)}
                    className={`flex items-center gap-1 px-2 py-1 rounded border text-2xs font-bold transition-colors ${auditionActive ? 'bg-amber-600 border-amber-500 text-white' : 'bg-gray-800 border-gray-700 text-gray-300 hover:text-white'}`}
                >
                    {auditionActive ? <StopIcon size={10} fill="currentColor" /> : isLoading ? <SpinnerIcon size={10} className="animate-spin" /> : <PlayIcon size={10} fill="currentColor" />}
                    {auditionActive ? 'STOP' : 'TEST LOOP'}
                </button>
            </div>
            
            {isLoading && <p role="status" className="text-2xs text-gray-400">Reading audio…</p>}
            {auditionActive && <p role="status" className="text-2xs text-gray-400">{auditionState === 'starting' ? 'Starting loop test…' : 'Testing loop region'}</p>}
            {auditionMessage && <p role={auditionError ? 'alert' : 'status'} className="text-2xs text-amber-400">{auditionMessage}</p>}
            {audioBuffer && <div className="relative h-20 w-full bg-black rounded border border-gray-700 overflow-hidden cursor-crosshair">
                <canvas 
                    ref={canvasRef}
                    aria-label="Audio loop waveform"
                    width={300} 
                    height={80} 
                    className="w-full h-full touch-none"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onLostPointerCapture={() => { draggingRef.current = null; }}
                    onPointerLeave={handlePointerUp}
                />
            </div>}
            {audioBuffer && (
                <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                        <div className="min-w-0 flex-[1_1_100px]">
                            <LoopTimeField marker="start" value={effectiveLoopStart} other={effectiveLoopEnd} duration={duration}
                                resetVersion={markerResetVersion} onCommit={value => changeMarker('start', value, 'commit')} />
                        </div>
                        <div className="min-w-0 flex-[1_1_100px]">
                            <LoopTimeField marker="end" value={effectiveLoopEnd} other={effectiveLoopStart} duration={duration}
                                resetVersion={markerResetVersion} onCommit={value => changeMarker('end', value, 'commit')} />
                        </div>
                    </div>
                    <p className="break-words text-2xs text-gray-300">
                        Duration: {duration} s. Type seconds to millisecond precision or finer; ↑/↓ nudge by 1 ms (finer for very short sounds).
                        Enter or leave the field to apply; Escape discards the edit. You can also drag the waveform markers.
                    </p>
                    <button type="button" onClick={useFullDuration}
                        onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') event.stopPropagation(); }}
                        onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') event.stopPropagation(); }}
                        className="w-full rounded border border-gray-700 bg-gray-800 px-2 py-1 text-2xs text-gray-300 hover:text-white focus-visible:ring-1 focus-visible:ring-accent">
                        Use full duration
                    </button>
                    <p className="text-2xs text-gray-400">{usesFullEnd ? 'End follows the full audio duration.' : 'End is a fixed time.'} Use full duration resets Start to 0 and restores the default End.</p>
                    {inheritedMarkersAdjusted && <p className="text-2xs text-amber-400">Stored markers do not fit this sound. Showing valid bounds; enter a marker or use full duration to save them.</p>}
                </div>
            )}
        </div>
    );
};


import React, { useCallback, useRef, useEffect, useLayoutEffect, useState } from 'react';
import { PlayIcon, SpinnerIcon, StopIcon } from '../../UI/Icons';
import { frontendDiagnostics } from '../../../diagnostics/runtime';

interface WaveformEditorProps {
    audioUrl: string;
    loopStart: number | undefined;
    loopEnd: number | undefined; 
    onChangeLoopStart: (seconds: number) => void;
    onChangeLoopEnd: (seconds: number) => void;
}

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
    onChangeLoopStart,
    onChangeLoopEnd 
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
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
    const effectiveLoopEnd = loopEnd !== undefined && Number.isFinite(loopEnd) && loopEnd > 0
        ? Math.min(loopEnd, duration) : duration;
    const boundedStart = loopStart !== undefined && Number.isFinite(loopStart)
        ? Math.max(0, Math.min(loopStart, duration)) : 0;
    const effectiveLoopStart = boundedStart < effectiveLoopEnd ? boundedStart : Math.max(0, effectiveLoopEnd - 0.05);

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
        const startLabel = `${effectiveLoopStart.toFixed(2)}s`;
        const startTextX = Math.max(2, Math.min(startX + 4, width - 40));
        ctx.fillText(startLabel, startTextX, height - 6);

        // End Label
        ctx.fillStyle = '#f59e0b';
        const endLabel = `${effectiveLoopEnd.toFixed(2)}s`;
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
            // Clamp start: 0 <= Start < End
            const newStart = Math.max(0, Math.min(time, effectiveLoopEnd - 0.05));
            if (newStart !== effectiveLoopStart) {
                stopAudition('Loop region changed. Test loop again.');
                onChangeLoopStart(newStart);
            }
        } else if (draggingRef.current === 'end') {
            // Clamp end: Start < End <= Duration
            const newEnd = Math.min(duration, Math.max(time, effectiveLoopStart + 0.05));
            if (newEnd !== effectiveLoopEnd) {
                stopAudition('Loop region changed. Test loop again.');
                onChangeLoopEnd(newEnd);
            }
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
            <div className="flex justify-between text-2xs text-gray-500 italic">
                <span className="text-cyan-500">Drag Start</span>
                <span className="text-amber-500">Drag End</span>
            </div>
        </div>
    );
};

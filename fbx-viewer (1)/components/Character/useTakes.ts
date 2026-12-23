import { useCallback, useEffect, useRef, useState } from 'react';
import type { Take } from '../../utils/character/takes';

export interface TakeWork {
  /** The take the character on the stage performs now. */
  playing: Take | null;
  /** Has it perform a take from its beginning, with the voice that goes with it when that was opened in this sitting. */
  play: (take: Take) => void;
  stop: () => void;
  /** The recording a take was made from, to be heard with it. */
  voicedBy: (take: Take, sound: Blob) => void;
}

/** Plays takes on the stage: once through each, with its voice. */
export const useTakes = (): TakeWork => {
  const [playing, setPlaying] = useState<Take | null>(null);
  const voices = useRef(new Map<string, string>());
  const running = useRef<{ timer: number; voice: HTMLAudioElement | null } | null>(null);

  const silence = useCallback(() => {
    if (!running.current) return;
    window.clearTimeout(running.current.timer);
    running.current.voice?.pause();
    running.current = null;
  }, []);
  const stop = useCallback(() => {
    silence();
    setPlaying(null);
  }, [silence]);
  const play = useCallback((take: Take) => {
    silence();
    const url = voices.current.get(take.id);
    const voice = url ? new Audio(url) : null;
    void voice?.play().catch(() => undefined);
    running.current = { voice, timer: window.setTimeout(stop, take.seconds * 1000) };
    setPlaying(take);
  }, [silence, stop]);
  const voicedBy = useCallback((take: Take, sound: Blob) => { voices.current.set(take.id, URL.createObjectURL(sound)); }, []);

  useEffect(() => {
    const urls = voices.current;
    return () => {
      silence();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, [silence]);
  return { playing, play, stop, voicedBy };
};

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { LevelObject } from '../../types';
import { frontendDiagnostics } from '../../diagnostics/runtime';
import { acquireAudioListener, findAudioAsset, releaseSound, routeSoundToBus, useRuntimeMixer, type Sound } from '../components/audioComponents';
import { dialogueStore, useDialogueState, type ActiveDialogue } from '../dialogue';
import { dialogueTextKey } from '../DialogueOverlay';
import { useGameContent } from '../GameContentContext';
import { useTranslation } from '../localization';
import { SpatialPositionalAudio } from '../spatialAudio';
import { mouthOfPlaying, mouthOfText, say, setSayer, speak, type Said } from './speaking';

/** A voice is heard in full from as far as people talk to each other, in metres. */
const TALKING_DISTANCE = 3;

/**
 * Whose mouth says a conversation's line: the object the conversation is on says the lines of whoever speaks first in it,
 * and lines without a name; a line of someone else is said by the object of that name, or by nobody seen (the player).
 */
export const lineSpeaker = ({ objectId, data, line }: Pick<ActiveDialogue, 'objectId' | 'data' | 'line'>, objects: readonly Pick<LevelObject, 'id' | 'name'>[]): string | null => {
    const name = line.speaker.trim().toLowerCase();
    const named = (id: string) => objects.find((object) => object.id === id)?.name?.trim().toLowerCase();
    if (!name || named(objectId) === name) return objectId;
    const other = objects.find((object) => object.name?.trim().toLowerCase() === name);
    if (other) return other.id;
    const first = data.lines.find(({ id }) => id === data.startId) ?? data.lines[0];
    return first?.speaker.trim().toLowerCase() === name ? objectId : null;
};

const drawnObject = (scene: THREE.Object3D, id: string): THREE.Object3D | null => {
    let found: THREE.Object3D | null = null;
    scene.traverse((node) => { if (!found && node.userData?.levelObjectId === id) found = node; });
    return found;
};

/** Plays what is said in the session, from whoever says it, and has their mouths say it: conversations' lines, and `say`. Mount once per play session. */
export const VoiceDriver: React.FC<{ objects: readonly LevelObject[] }> = ({ objects }) => {
    const { camera, scene } = useThree();
    const { audioAssets } = useGameContent();
    const mixer = useRuntimeMixer();
    const translate = useTranslation();
    const { active } = useDialogueState(dialogueStore);
    const session = useRef({ audioAssets, mixer, objects, translate });
    session.current = { audioAssets, mixer, objects, translate };

    useEffect(() => {
        const { listener, release } = acquireAudioListener(camera);
        const buffers = new Map<string, Promise<AudioBuffer>>();
        const saying = new Map<string, () => void>();
        const mine = ({ objectId, voice, text, lips = true }: Said): (() => void) => {
            saying.get(objectId)?.();
            const stops: (() => void)[] = [];
            let over = false;
            const stop = () => {
                if (over) return;
                over = true;
                if (saying.get(objectId) === stop) saying.delete(objectId);
                stops.forEach((each) => each());
            };
            const read = () => { if (text && lips) stops.push(speak(objectId, mouthOfText(text))); };
            const asset = voice ? findAudioAsset(session.current.audioAssets, voice) : undefined;
            if (voice && !asset) frontendDiagnostics.warning('runtime_voice_missing');
            if (asset) {
                const from = drawnObject(scene, objectId);
                const sound: Sound = from ? new SpatialPositionalAudio(listener) : new THREE.Audio(listener);
                if (sound instanceof THREE.PositionalAudio) sound.setRefDistance(TALKING_DISTANCE);
                from?.add(sound);
                routeSoundToBus(sound, session.current.mixer, 'sfx');
                stops.push(() => { releaseSound(sound); sound.removeFromParent(); });
                const loading = buffers.get(asset.url) ?? new THREE.AudioLoader().loadAsync(asset.url);
                buffers.set(asset.url, loading);
                loading.then((buffer) => {
                    if (over) return;
                    sound.setBuffer(buffer);
                    const ended = sound.onEnded;
                    sound.onEnded = () => { ended.call(sound); stop(); };
                    if (lips) stops.push(speak(objectId, mouthOfPlaying(sound)));
                    sound.play();
                }).catch((error: unknown) => {
                    buffers.delete(asset.url);
                    frontendDiagnostics.failure('runtime_voice_failed', error);
                    if (!over) read();
                });
            } else read();
            saying.set(objectId, stop);
            return stop;
        };
        const unset = setSayer(mine);
        return () => {
            unset();
            [...saying.values()].forEach((stop) => stop());
            release();
        };
    }, [camera, scene]);

    useEffect(() => {
        if (!active) return undefined;
        const { objectId, line } = active;
        const by = lineSpeaker(active, session.current.objects);
        const text = session.current.translate(dialogueTextKey(objectId, line.id, 'text'), undefined, line.text);
        return say({ objectId: by ?? objectId, voice: line.voice, text, lips: by !== null });
    }, [active?.objectId, active?.line]);

    return null;
};

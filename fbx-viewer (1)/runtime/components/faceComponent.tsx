import React, { useContext, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { LevelComponent } from '../../types';
import { dialogueStore } from '../dialogue';
import { FaceLife, MOODS, type EyesOf, type FaceSettings, type Look } from '../face/faceLife';
import { FaceRig } from '../face/faceRig';
import { mouthOf } from '../face/speaking';
import { SWING_FRAME_PRIORITY } from '../useModelSwing';
import { ComponentHostContext } from './builtins';
import { IKPlayerTargetContext } from './ikComponents';
import type { ComponentDefinition, ComponentRenderProps } from './types';

export const FACE_COMPONENT_TYPE = 'face';

export const FACE_DEFAULTS: FaceSettings & { reach: number } = { blinks: true, eyes: 'player', speech: 1, mood: 'none', moodAmount: 0.6, reach: 6 };

const EYES: readonly { label: string; value: EyesOf }[] = [
    { label: 'Follow the player when near', value: 'player' }, { label: 'Look about', value: 'about' }, { label: 'As the animation has them', value: 'still' },
];

const within = (value: unknown, fallback: number, min: number, max: number): number =>
    (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);

/** A stored Face component's settings, with missing or invalid values at their defaults. */
export const readFaceSettings = ({ props }: Pick<LevelComponent, 'props'>): FaceSettings & { reach: number } => ({
    blinks: typeof props.blinks === 'boolean' ? props.blinks : FACE_DEFAULTS.blinks,
    eyes: EYES.find(({ value }) => value === props.eyes)?.value ?? FACE_DEFAULTS.eyes,
    speech: within(props.speech, FACE_DEFAULTS.speech, 0, 1.5),
    mood: typeof props.mood === 'string' && Object.hasOwn(MOODS, props.mood) ? props.mood : FACE_DEFAULTS.mood,
    moodAmount: within(props.moodAmount, FACE_DEFAULTS.moodAmount, 0, 1),
    reach: within(props.reach, FACE_DEFAULTS.reach, 0, 100),
});

/** Beyond this from the camera, in metres, nobody sees a face move. */
const SEEN_FROM = 40;
/** How high above what the player stands on its eyes are, and above where a head turns a character's are, in metres. */
const PLAYER_EYES = 1.6;
const EYES_ABOVE = 0.08;

const _toPlayer = new THREE.Vector3();
const _eyes = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _camera = new THREE.Vector3();

/** Which way a model's head faces: its bone, and the model's left, up and ahead as that bone has them. */
class Head {
    private readonly axes: readonly [left: THREE.Vector3, up: THREE.Vector3, ahead: THREE.Vector3];

    private constructor(private readonly bone: THREE.Object3D, inverse: THREE.Matrix4) {
        const axis = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(inverse);
        this.axes = [axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1)];
    }

    static of(model: THREE.Object3D): Head {
        let found: Head | null = null;
        model.traverse((node) => {
            const skeleton = found ? undefined : (node as THREE.SkinnedMesh).skeleton;
            const at = skeleton?.bones.findIndex(({ name }) => /head$/i.test(name)) ?? -1;
            if (skeleton && at >= 0) found = new Head(skeleton.bones[at], skeleton.boneInverses[at]);
        });
        return found ?? new Head(model, new THREE.Matrix4());
    }

    /** Where a place in the world is seen by the head. */
    look(at: THREE.Vector3): Look {
        this.bone.getWorldPosition(_eyes);
        _eyes.y += EYES_ABOVE;
        _toPlayer.copy(at).sub(_eyes);
        const [left, up, ahead] = this.axes.map((axis) => _axis.copy(axis).transformDirection(this.bone.matrixWorld).dot(_toPlayer));
        return { left: THREE.MathUtils.radToDeg(Math.atan2(left, ahead)), up: THREE.MathUtils.radToDeg(Math.atan2(up, Math.hypot(left, ahead))) };
    }
}

interface Alive { model: THREE.Object3D; rig: FaceRig; life: FaceLife; head: Head }

const FaceRuntime: React.FC<ComponentRenderProps> = ({ object, component }) => {
    const host = useContext(ComponentHostContext);
    const playerRef = useContext(IKPlayerTargetContext);
    const settings = useMemo(() => readFaceSettings(component), [component]);
    const alive = useRef<Alive | null>(null);
    const said = useRef<Record<string, number>>({});

    useEffect(() => () => {
        alive.current?.rig.release();
        alive.current = null;
    }, []);

    useFrame(({ camera }, delta) => {
        // The object's model is the host's child that is not a nested level object; it may come after its components, or be swapped.
        const model = host?.current?.children.find(child => child.userData.levelObjectId === undefined && !(child instanceof THREE.Audio));
        if (alive.current && alive.current.model !== model) {
            alive.current.rig.release();
            alive.current = null;
        }
        if (!model) return;
        if (!alive.current) {
            const rig = new FaceRig(model);
            alive.current = { model, rig, life: new FaceLife(rig), head: Head.of(model) };
        }
        const { rig, life, head } = alive.current;
        if (!rig.found) return;

        for (const name of Object.keys(said.current)) delete said.current[name];
        const loud = mouthOf(object.id, said.current, delta);
        if (camera.getWorldPosition(_camera).distanceTo(model.getWorldPosition(_eyes)) > SEEN_FROM) {
            rig.release();
            return;
        }
        // Whoever the player talks with looks at the player.
        const met = dialogueStore.state().active?.objectId === object.id;
        const player = playerRef?.current;
        let look: Look | null = null;
        if (player && (met || settings.eyes === 'player')) {
            player.getWorldPosition(_camera);
            const near = _camera.distanceTo(model.getWorldPosition(_eyes)) <= settings.reach;
            _camera.y += PLAYER_EYES;
            if (met || near) look = head.look(_camera);
        }
        life.update(Math.min(delta, 0.1), met ? { ...settings, eyes: 'player' } : settings, said.current, loud, look);
    }, SWING_FRAME_PRIORITY);

    return null;
};

const FaceRender: React.FC<ComponentRenderProps> = (props) => (props.mode === 'runtime' ? <FaceRuntime {...props} /> : null);

export const FACE_COMPONENT: ComponentDefinition = {
    type: FACE_COMPONENT_TYPE,
    label: 'Face',
    description: "Brings the face of the object's model to life during play: it blinks, its eyes move, it shows a mood, and its mouth follows what it says (its lines in a conversation, an Audio Source marked as its voice, a Say node). For models with the standard face shapes, as every character made in the Characters tab has.",
    props: [
        { key: 'blinks', label: 'Blinks', type: 'boolean', default: FACE_DEFAULTS.blinks },
        { key: 'eyes', label: 'Eyes', type: 'select', default: FACE_DEFAULTS.eyes, options: [...EYES] },
        { key: 'reach', label: 'Follows Within (m)', type: 'number', default: FACE_DEFAULTS.reach, min: 0, max: 100, step: 0.5 },
        { key: 'speech', label: 'Mouth Movement', type: 'number', default: FACE_DEFAULTS.speech, min: 0, max: 1.5, step: 0.05 },
        { key: 'mood', label: 'Mood', type: 'select', default: FACE_DEFAULTS.mood, options: Object.entries(MOODS).map(([value, { label }]) => ({ label, value })) },
        { key: 'moodAmount', label: 'Mood Strength', type: 'number', default: FACE_DEFAULTS.moodAmount, min: 0, max: 1, step: 0.05 },
    ],
    Render: FaceRender,
};

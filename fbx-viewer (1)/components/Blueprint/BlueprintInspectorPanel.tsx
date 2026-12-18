
import React, { useState, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { BoltIcon, BrainIcon, CameraIcon, CheckIcon, CrosshairIcon, CubeIcon, DatabaseIcon, DocumentIcon, FootprintsIcon, MusicIcon, PaletteIcon, PlayIcon, PlusIcon, ScaleIcon, TagIcon, TrashIcon } from '../UI/Icons';
import { BehaviorTreeEditor } from './BehaviorTreeEditor';
import { WeaponsPanel, type WeaponFocus } from './WeaponsPanel';
import { MovementSection } from './MovementSection';
import { fitWeaponToHands, seatCarryOnBody } from '../../runtime/weaponFit';
import { DEFAULT_HIT_REACT_AIMED } from '../Sandbox/hooks/useEntityHealth';
import { findClipForRole } from '../AnimationGraph/utils/clipMatching';
import { aimCameraOffset, AimView, Blueprint, BlueprintStat, CharacterIKSettings, DEFAULT_UPPER_BODY_BONE, UpperBodySettings, type WeaponSettings } from '../../types';
import { ownClipsFirst } from '../../utils/animationBinding';
import { ScrubbableInput } from '../UI/Properties/ScrubbableInput';
import { TransformInputGroup } from '../UI/Properties/TransformInputGroup';
import { useScene } from '../../context/SceneContext';
import { appPrompt } from '../../utils/appDialogs';

type InspectorTab = 'details' | 'stats' | 'tags' | 'materials' | 'audio' | 'behavior';

interface BlueprintInspectorPanelProps {
    blueprint: Blueprint;
    /** `coalesce` groups a continuous edit (typing, scrubbing) of the same field into one undo step. */
    onUpdate: (id: string, updates: Partial<Blueprint>, options?: { coalesce?: string }) => void;
    /** The weapon being fitted to the hands in the preview, and the point being picked on it. */
    weaponFocus?: WeaponFocus | null;
    onWeaponFocus?: (focus: WeaponFocus | null) => void;
    /** The panel's width in pixels, set by the edge beside it. */
    width?: number;
}

export const BlueprintInspectorPanel: React.FC<BlueprintInspectorPanelProps> = ({
    blueprint,
    onUpdate,
    weaponFocus = null,
    onWeaponFocus,
    width = 320
}) => {
    const { textures, audioAssets, models, attachments, sockets, updateAttachment } = useScene();

    // Places a weapon in the hands from its points, as its own idle (or aim) clip poses them.
    const fitWeapon = (weapon: WeaponSettings): string => {
        const model = models.find(item => item.id === blueprint.linkedModelId);
        const attachment = attachments.find(item => item.id === weapon.attachmentId);
        if (!model || !attachment) return 'Choose the weapon\'s model first.';
        const clipName = weapon.idleClip || weapon.aimClip;
        if (!clipName) return 'Give the weapon an Idle while held or Aim clip to fit it to.';
        const clip = ownClipsFirst(model.animations, models.flatMap(item => item.animations)).find(item => item.name === clipName);
        if (!clip) return `The model has no clip named ${clipName}.`;
        if (!weapon.gripPoint) return 'Pick the grip point on the weapon first.';
        if (!weapon.supportGrip && !weapon.muzzlePoint) return 'Pick the other hand point or the muzzle too: they give the barrel\'s direction.';
        const fit = fitWeaponToHands(model.object, clip, attachment.boneName, attachment.scale, {
            grip: weapon.gripPoint, support: weapon.supportGrip ?? null, muzzle: weapon.muzzlePoint ?? null,
        });
        if (!fit) return `The model has no ${attachment.boneName} to fit the weapon to.`;
        updateAttachment(attachment.id, { position: fit.position, rotation: fit.rotation });
        onUpdate(blueprint.id, {
            weapons: (blueprint.weapons ?? []).map(item => (item.id === weapon.id ? { ...item, supportRotation: fit.supportRotation } : item)),
        });
        return `Fitted to ${clipName}.`;
    };

    // Seats a weapon's carry placement on the body as the character stands at rest (its idle clip).
    const seatWeapon = (weapon: WeaponSettings): string => {
        const model = models.find(item => item.id === blueprint.linkedModelId);
        const attachment = attachments.find(item => item.id === weapon.attachmentId);
        if (!model || !attachment) return 'Choose the weapon\'s model first.';
        if (!weapon.carry) return 'Choose where it is carried first.';
        const idle = findClipForRole('idle', model.animations.map(clip => clip.name), false);
        const clip = idle ? model.animations.find(item => item.name === idle) ?? null : null;
        const position = seatCarryOnBody(model.object, clip, attachment.object, attachment.scale, weapon.carry);
        if (!position) return `No body under the weapon on ${weapon.carry.boneName}.`;
        onUpdate(blueprint.id, {
            weapons: (blueprint.weapons ?? []).map(item => (item.id === weapon.id && item.carry ? { ...item, carry: { ...item.carry, position } } : item)),
        });
        return 'Seated.';
    };
    const [selectedTab, setActiveTab] = useState<InspectorTab>('details');
    const canEditAudio = blueprint.type === 'Player Character';
    const canEditBehavior = blueprint.type === 'Enemy Controller';
    const activeTab = (selectedTab === 'audio' && !canEditAudio) || (selectedTab === 'behavior' && !canEditBehavior)
        ? 'details' : selectedTab;
    // Normalize invalid selections before children render; returning to the previous
    // character type must not resurrect a tab the user has already left.
    if (selectedTab !== activeTab) setActiveTab(activeTab);
    const ik: CharacterIKSettings = blueprint.ik ?? {};
    const updateIK = (changes: Partial<CharacterIKSettings>, coalesce?: string) =>
        onUpdate(blueprint.id, { ik: { ...ik, ...changes } }, coalesce ? { coalesce } : undefined);
    const upperBody: UpperBodySettings = blueprint.upperBody ?? {};
    const updateUpperBody = (changes: Partial<UpperBodySettings>, coalesce?: string) =>
        onUpdate(blueprint.id, { upperBody: { ...upperBody, ...changes } }, coalesce ? { coalesce } : undefined);
    // Every clip name once, the linked model's first.
    const clipNames = useMemo(() => {
        const linked = models.find(model => model.id === blueprint.linkedModelId);
        const ordered = ownClipsFirst(linked ? [linked] : undefined, models);
        return [...new Set(ordered.flatMap(model => (model.animations ?? []).map(clip => clip.name)))];
    }, [models, blueprint.linkedModelId]);
    // The linked model's bones, for weapons carried on the body.
    const boneNames = useMemo(() => {
        const names: string[] = [];
        models.find(model => model.id === blueprint.linkedModelId)?.object.traverse(node => {
            if ((node as THREE.Bone).isBone && node.name && !names.includes(node.name)) names.push(node.name);
        });
        return names;
    }, [models, blueprint.linkedModelId]);
    const previewAudioRef = useRef<HTMLAudioElement | null>(null);

    // Helpers
    const addStat = () => {
        const newStat = { id: crypto.randomUUID(), name: 'New Stat', value: 0 };
        onUpdate(blueprint.id, { stats: [...blueprint.stats, newStat] });
    };

    const removeStat = (statId: string) => {
        onUpdate(blueprint.id, { stats: blueprint.stats.filter(s => s.id !== statId) });
    };

    const updateStat = <K extends 'name' | 'value'>(statId: string, field: K, value: BlueprintStat[K]) => {
        onUpdate(blueprint.id, {
            stats: blueprint.stats.map(s => s.id === statId ? { ...s, [field]: value } : s)
        }, { coalesce: `stat:${statId}:${field}` });
    };

    const addWeaponSound = (audioId: string) => {
        if (!canEditAudio) return;
        const current = blueprint.weaponSounds || [];
        // Allow duplicates for probability weighting
        onUpdate(blueprint.id, { weaponSounds: [...current, audioId] });
    };

    const removeWeaponSound = (index: number) => {
        if (!canEditAudio) return;
        const current = blueprint.weaponSounds || [];
        const newSounds = [...current];
        newSounds.splice(index, 1);
        onUpdate(blueprint.id, { weaponSounds: newSounds });
    };

    const previewSound = (audioId: string) => {
        if (!canEditAudio) return;
        const asset = audioAssets.find(a => a.id === audioId);
        if (asset) {
            if (previewAudioRef.current) previewAudioRef.current.pause();
            previewAudioRef.current = new Audio(asset.url);
            previewAudioRef.current.volume = (blueprint.weaponVolume ?? 1.0) * 0.7; // Preview at configured volume (dampened)
            previewAudioRef.current.play();
        }
    };

    const aimOffset = aimCameraOffset(blueprint);

    const activeTexture = useMemo(() => 
        textures.find(t => t.id === blueprint.textureId), 
    [textures, blueprint.textureId]);

    const weaponSounds = useMemo(() => {
        return (blueprint.weaponSounds || []).map(id => audioAssets.find(a => a.id === id)).filter(Boolean);
    }, [blueprint.weaponSounds, audioAssets]);

    return (
        <div style={{ width }} className="bg-gray-900 flex flex-col shrink-0">
            {/* Tabs */}
            <div role="group" aria-label="Blueprint inspector sections" className="flex border-b border-gray-800 bg-gray-950 overflow-x-auto custom-scrollbar">
                <button 
                    type="button"
                    aria-pressed={activeTab === 'details'}
                    onClick={() => setActiveTab('details')} 
                    className={`flex-1 py-3 text-2xs font-bold transition-colors border-b-2 flex items-center justify-center gap-1.5 min-w-[70px] ${activeTab === 'details' ? 'border-blue-500 text-white bg-gray-900' : 'border-transparent text-gray-500 hover:text-gray-300 hover:bg-gray-900'}`}
                >
                    <DocumentIcon size={12} /> Details
                </button>
                <button 
                    type="button"
                    aria-pressed={activeTab === 'materials'}
                    onClick={() => setActiveTab('materials')} 
                    className={`flex-1 py-3 text-2xs font-bold transition-colors border-b-2 flex items-center justify-center gap-1.5 min-w-[70px] ${activeTab === 'materials' ? 'border-blue-500 text-white bg-gray-900' : 'border-transparent text-gray-500 hover:text-gray-300 hover:bg-gray-900'}`}
                >
                    <PaletteIcon size={12} /> Skins
                </button>
                <button 
                    type="button"
                    aria-pressed={activeTab === 'stats'}
                    onClick={() => setActiveTab('stats')} 
                    className={`flex-1 py-3 text-2xs font-bold transition-colors border-b-2 flex items-center justify-center gap-1.5 min-w-[70px] ${activeTab === 'stats' ? 'border-blue-500 text-white bg-gray-900' : 'border-transparent text-gray-500 hover:text-gray-300 hover:bg-gray-900'}`}
                >
                    <DatabaseIcon size={12} /> Stats
                </button>
                {canEditAudio && (
                    <button 
                        type="button"
                        aria-pressed={activeTab === 'audio'}
                        onClick={() => setActiveTab('audio')} 
                        className={`flex-1 py-3 text-2xs font-bold transition-colors border-b-2 flex items-center justify-center gap-1.5 min-w-[70px] ${activeTab === 'audio' ? 'border-blue-500 text-white bg-gray-900' : 'border-transparent text-gray-500 hover:text-gray-300 hover:bg-gray-900'}`}
                    >
                        <MusicIcon size={12} /> Audio
                    </button>
                )}
                {canEditBehavior && (
                    <button
                        type="button"
                        aria-pressed={activeTab === 'behavior'}
                        onClick={() => setActiveTab('behavior')}
                        className={`flex-1 py-3 text-2xs font-bold transition-colors border-b-2 flex items-center justify-center gap-1.5 min-w-[70px] ${activeTab === 'behavior' ? 'border-blue-500 text-white bg-gray-900' : 'border-transparent text-gray-500 hover:text-gray-300 hover:bg-gray-900'}`}
                    >
                        <BrainIcon size={12} /> Behavior
                    </button>
                )}
                <button 
                    type="button"
                    aria-pressed={activeTab === 'tags'}
                    onClick={() => setActiveTab('tags')} 
                    className={`flex-1 py-3 text-2xs font-bold transition-colors border-b-2 flex items-center justify-center gap-1.5 min-w-[70px] ${activeTab === 'tags' ? 'border-blue-500 text-white bg-gray-900' : 'border-transparent text-gray-500 hover:text-gray-300 hover:bg-gray-900'}`}
                >
                    <TagIcon size={12} /> Tags
                </button>
            </div>
            
            {/* Content */}
            <div key={blueprint.id} className="flex-1 overflow-y-auto custom-scrollbar p-6">
                <div className="space-y-6 animate-in fade-in duration-200">
                    {activeTab === 'details' && (
                        <>
                            <div className="space-y-2">
                                <label className="text-2xs font-bold text-gray-500">Description</label>
                                <textarea 
                                    value={blueprint.description}
                                    onChange={(e) => onUpdate(blueprint.id, { description: e.target.value }, { coalesce: 'description' })}
                                    className="w-full bg-gray-950 border border-gray-700 rounded p-3 text-xs text-gray-300 resize-none h-24 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20"
                                    placeholder="Enter blueprint description..."
                                />
                            </div>

                            <div className="space-y-2">
                                <label className="text-2xs font-bold text-gray-500 flex items-center gap-2">
                                    <ScaleIcon size={12} /> Mesh Configuration
                                </label>
                                <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-3">
                                    <div className="flex items-center justify-between gap-4">
                                        <span className="text-xs text-gray-400 shrink-0">Mesh Scale</span>
                                        <div className="w-28">
                                            <ScrubbableInput 
                                                label="Scale"
                                                value={blueprint.meshScale || 1.0}
                                                onChange={(val) => onUpdate(blueprint.id, { meshScale: Math.max(0.1, val) }, { coalesce: 'meshScale' })}
                                                step={0.1}
                                                labelColor="text-blue-400"
                                                labelWidth="w-10"
                                            />
                                        </div>
                                    </div>
                                    <p className="text-2xs text-gray-500 leading-tight">
                                        Multiplies the base import scale of the linked model. Adjust this if hitbox collision fails or the model looks too small/large.
                                    </p>
                                </div>
                            </div>

                            {blueprint.type === 'Player Character' && (
                                <div className="space-y-2">
                                    <label className="text-2xs font-bold text-gray-500 flex items-center gap-2">
                                        <CameraIcon size={12} /> Camera Settings
                                    </label>
                                    <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-3">
                                        <div className="flex items-center justify-between gap-4">
                                            <span className="text-xs text-gray-400 shrink-0">Aim view</span>
                                            <select
                                                aria-label="Aim view"
                                                value={blueprint.aimView ?? 'scope'}
                                                onChange={(e) => onUpdate(blueprint.id, { aimView: e.target.value as AimView, aimOffset: undefined })}
                                                className="w-40 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                                            >
                                                <option value="scope">Scope (first person)</option>
                                                <option value="shoulder">Over the shoulder</option>
                                            </select>
                                        </div>
                                        <div className="flex flex-col gap-2">
                                            <span className="text-2xs text-gray-400 flex items-center gap-1.5 font-bold">
                                                <CrosshairIcon size={10} /> Aim Camera Offset
                                            </span>
                                            <TransformInputGroup 
                                                label="Offset (X/Y/Z)"
                                                values={aimOffset}
                                                onChange={(val) => onUpdate(blueprint.id, { aimOffset: val }, { coalesce: 'aimOffset' })}
                                                step={0.1}
                                            />
                                        </div>
                                        <p className="text-2xs text-gray-500 leading-tight mt-1">
                                            Where the camera sits while aiming: right, height, and back toward the camera (negative is behind the character). Changing the aim view resets it to that view's default.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {blueprint.type === 'Player Character' && (
                                <MovementSection
                                    movement={blueprint.movement ?? {}}
                                    onChange={(changes, coalesce) => onUpdate(blueprint.id, { movement: { ...(blueprint.movement ?? {}), ...changes } }, { coalesce })}
                                />
                            )}

                            <div className="space-y-2">
                                <label className="text-2xs font-bold text-gray-500 flex items-center gap-2">
                                    <FootprintsIcon size={12} /> Pose Adjustment (IK)
                                </label>
                                <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-3">
                                    {blueprint.type === 'Player Character' && (
                                        <label className="flex items-center justify-between gap-4 text-xs text-gray-400">
                                            <span>Lean the spine with the aim</span>
                                            <input
                                                type="checkbox"
                                                checked={!!ik.aimPitch}
                                                onChange={(e) => updateIK({ aimPitch: e.target.checked })}
                                                className="rounded bg-gray-800 border-gray-600 text-blue-500 focus:ring-0"
                                            />
                                        </label>
                                    )}
                                    <label className="flex items-center justify-between gap-4 text-xs text-gray-400">
                                        <span>Plant feet on the ground</span>
                                        <input
                                            type="checkbox"
                                            checked={!!ik.footIK}
                                            onChange={(e) => updateIK({ footIK: e.target.checked })}
                                            className="rounded bg-gray-800 border-gray-600 text-blue-500 focus:ring-0"
                                        />
                                    </label>
                                    {ik.footIK && (
                                        <label className="flex items-center justify-between gap-4 text-xs text-gray-400">
                                            <span>Keep planted feet still</span>
                                            <input
                                                type="checkbox"
                                                checked={ik.footLock !== false}
                                                onChange={(e) => updateIK({ footLock: e.target.checked ? undefined : false })}
                                                className="rounded bg-gray-800 border-gray-600 text-blue-500 focus:ring-0"
                                            />
                                        </label>
                                    )}
                                    {ik.footIK && (
                                        <div className="flex items-center justify-between gap-4">
                                            <span className="text-xs text-gray-400 shrink-0">Max step (m)</span>
                                            <div className="w-28">
                                                <ScrubbableInput
                                                    label="Step"
                                                    value={ik.footMaxStep ?? 0.5}
                                                    onChange={(val) => updateIK({ footMaxStep: Math.max(0, Math.min(10, val)) }, 'ikFootMaxStep')}
                                                    step={0.05}
                                                    labelColor="text-blue-400"
                                                    labelWidth="w-10"
                                                />
                                            </div>
                                        </div>
                                    )}
                                    <div className="flex items-center justify-between gap-4">
                                        <span className="text-xs text-gray-400 shrink-0">Look at</span>
                                        <select
                                            value={ik.lookAt ?? 'none'}
                                            onChange={(e) => updateIK({ lookAt: e.target.value as CharacterIKSettings['lookAt'] })}
                                            className="w-28 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                                        >
                                            <option value="none">Nothing</option>
                                            <option value="camera">Camera</option>
                                            <option value="player">Player</option>
                                        </select>
                                    </div>
                                    {ik.lookAt && ik.lookAt !== 'none' && (
                                        <>
                                            <div className="flex items-center justify-between gap-4">
                                                <span className="text-xs text-gray-400 shrink-0">Bone</span>
                                                <input
                                                    value={ik.lookAtBone ?? 'Head'}
                                                    onChange={(e) => updateIK({ lookAtBone: e.target.value }, 'ikLookAtBone')}
                                                    className="w-28 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                                                />
                                            </div>
                                            <div className="flex items-center justify-between gap-4">
                                                <span className="text-xs text-gray-400 shrink-0">Max angle</span>
                                                <div className="w-28">
                                                    <ScrubbableInput
                                                        label="Deg"
                                                        value={ik.lookAtMaxAngle ?? 70}
                                                        onChange={(val) => updateIK({ lookAtMaxAngle: Math.max(0, Math.min(180, val)) }, 'ikLookAtMaxAngle')}
                                                        step={1}
                                                        labelColor="text-blue-400"
                                                        labelWidth="w-10"
                                                    />
                                                </div>
                                            </div>
                                        </>
                                    )}
                                    <p className="text-2xs text-gray-500 leading-tight">
                                        Applied after the animation graph during play. Bone names match with or without a mixamorig prefix.
                                    </p>
                                </div>
                            </div>

                            {blueprint.type === 'Player Character' && (
                                <div className="space-y-2">
                                    <label className="text-2xs font-bold text-gray-500 flex items-center gap-2">
                                        <CrosshairIcon size={12} /> Upper Body (Fire & Aim)
                                    </label>
                                    <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-3">
                                        {([['fireClip', 'While firing'], ['aimClip', 'While aiming']] as const).map(([key, label]) => {
                                            const current = upperBody[key] ?? '';
                                            return (
                                                <div key={key} className="flex items-center justify-between gap-4">
                                                    <span className="text-xs text-gray-400 shrink-0">{label}</span>
                                                    <select
                                                        value={current}
                                                        onChange={(e) => updateUpperBody({ [key]: e.target.value || null })}
                                                        className="w-36 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                                                    >
                                                        <option value="">Graph only</option>
                                                        {clipNames.map(name => <option key={name} value={name}>{name}</option>)}
                                                        {current && !clipNames.includes(current) && <option value={current}>{current} (missing)</option>}
                                                    </select>
                                                </div>
                                            );
                                        })}
                                        <div className="flex items-center justify-between gap-4">
                                            <span className="text-xs text-gray-400 shrink-0">From bone</span>
                                            <input
                                                value={upperBody.maskBone ?? DEFAULT_UPPER_BODY_BONE}
                                                onChange={(e) => updateUpperBody({ maskBone: e.target.value }, 'upperBodyMaskBone')}
                                                className="w-36 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                                            />
                                        </div>
                                        <p className="text-2xs text-gray-500 leading-tight">
                                            Looped during play on this bone and everything below it in the skeleton (Spine: chest, arms and head) while the legs keep walking or running. Firing wins over aiming.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {(blueprint.type === 'Player Character' || blueprint.type === 'Enemy Controller') && (
                                <WeaponsPanel
                                    weapons={blueprint.weapons ?? []}
                                    attachments={attachments.filter(attachment => attachment.parentModelId === blueprint.linkedModelId)}
                                    sockets={sockets.filter(socket => socket.parentModelId === blueprint.linkedModelId)}
                                    boneNames={boneNames}
                                    clipNames={clipNames}
                                    onChange={(weapons, coalesce) => onUpdate(blueprint.id, { weapons }, coalesce ? { coalesce } : undefined)}
                                    focus={weaponFocus}
                                    onFocus={onWeaponFocus}
                                    onFit={fitWeapon}
                                    onSeat={seatWeapon}
                                />
                            )}

                            <div className="space-y-2">
                                <label className="text-2xs font-bold text-gray-500 flex items-center gap-2">
                                    <BoltIcon size={12} /> Hit Reaction
                                </label>
                                <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-3">
                                    <div className="flex items-center justify-between gap-4">
                                        <span className="text-xs text-gray-400 shrink-0">When hurt</span>
                                        <select
                                            aria-label="Hit reaction clip"
                                            value={blueprint.hitReactClip ?? ''}
                                            onChange={(e) => onUpdate(blueprint.id, { hitReactClip: e.target.value || null })}
                                            className="w-36 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                                        >
                                            <option value="">None</option>
                                            {clipNames.map(name => <option key={name} value={name}>{name}</option>)}
                                            {blueprint.hitReactClip && !clipNames.includes(blueprint.hitReactClip) && <option value={blueprint.hitReactClip}>{blueprint.hitReactClip} (missing)</option>}
                                        </select>
                                    </div>
                                    <p className="text-2xs text-gray-500 leading-tight">
                                        Added on top of the current animation each time the character is hurt, so it flinches without stopping. The clip&apos;s first frame is its neutral pose.
                                    </p>
                                    {blueprint.hitReactClip && (
                                        <>
                                            <div className="flex items-center justify-between gap-4">
                                                <span className="text-xs text-gray-400 shrink-0">Upper body while aiming</span>
                                                <div className="w-28">
                                                    <ScrubbableInput
                                                        label="Share"
                                                        value={blueprint.hitReactAimed ?? DEFAULT_HIT_REACT_AIMED}
                                                        onChange={(val) => onUpdate(blueprint.id, { hitReactAimed: Math.max(0, Math.min(1, val)) }, { coalesce: 'hitReactAimed' })}
                                                        step={0.05}
                                                        labelColor="text-blue-400"
                                                        labelWidth="w-10"
                                                    />
                                                </div>
                                            </div>
                                            <p className="text-2xs text-gray-500 leading-tight">
                                                How much of the flinch the upper body takes while a weapon is held ready, from 0 (none) to 1 (all of it), so an aimed weapon stays on target.
                                            </p>
                                        </>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-2">
                                <label className="text-2xs font-bold text-gray-500">System Info</label>
                                <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-2">
                                    <div className="flex justify-between text-2xs">
                                        <span className="text-gray-500">ID</span>
                                        <span className="font-mono text-gray-300">{blueprint.id.split('-')[0]}...</span>
                                    </div>
                                    <div className="flex justify-between text-2xs">
                                        <span className="text-gray-500">Type</span>
                                        <span className="text-blue-400">{blueprint.type}</span>
                                    </div>
                                    <div className="flex justify-between text-2xs">
                                        <span className="text-gray-500">Nodes</span>
                                        <span className="text-gray-300">{blueprint.animationGraph.states.length} states</span>
                                    </div>
                                </div>
                            </div>
                        </>
                    )}

                    {activeTab === 'materials' && (
                        <div className="space-y-4">
                            <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-2">
                                <div className="text-xs font-bold text-gray-300 flex items-center gap-2">
                                    <PaletteIcon size={14} className="text-purple-400" /> Active Skin
                                </div>
                                <div className="flex gap-3">
                                    <div className="w-12 h-12 rounded border border-gray-700 bg-black overflow-hidden shrink-0">
                                        {activeTexture ? (
                                            <img src={activeTexture.url} className="w-full h-full object-cover" />
                                        ) : (
                                            <div className="w-full h-full bg-gray-800 flex items-center justify-center text-gray-600 text-2xs text-center p-1">
                                                <CubeIcon size={24} />
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex-1 min-w-0 flex flex-col justify-center">
                                        <div className="text-xs font-mono text-white truncate">
                                            {activeTexture ? activeTexture.name : 'Original Mesh'}
                                        </div>
                                        {activeTexture && (
                                            <div className="text-2xs text-gray-500">
                                                {activeTexture.dimensions.width}x{activeTexture.dimensions.height}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <label className="text-2xs font-bold text-gray-500">Texture Library</label>
                                <div className="grid grid-cols-3 gap-2">
                                    {/* Default Card */}
                                    <div 
                                        onClick={() => onUpdate(blueprint.id, { textureId: null })}
                                        className={`
                                            group relative aspect-square rounded border cursor-pointer overflow-hidden
                                            ${!blueprint.textureId 
                                                ? 'border-purple-500 ring-1 ring-purple-500/50' 
                                                : 'border-gray-700 hover:border-gray-500'
                                            }
                                        `}
                                    >
                                        <div className="w-full h-full bg-gray-800 flex items-center justify-center text-gray-500">
                                            <CubeIcon size={24} />
                                        </div>
                                        <div className="absolute bottom-0 left-0 right-0 bg-black/60 p-1 truncate text-2xs text-gray-300 text-center">
                                            Original
                                        </div>
                                        {!blueprint.textureId && (
                                            <div className="absolute inset-0 bg-purple-500/20 flex items-center justify-center">
                                                <CheckIcon size={16} className="text-white drop-shadow-md" />
                                            </div>
                                        )}
                                    </div>

                                    {/* Library Cards */}
                                    {textures.map(tex => (
                                        <div 
                                            key={tex.id}
                                            onClick={() => onUpdate(blueprint.id, { textureId: tex.id })}
                                            className={`
                                                group relative aspect-square rounded border cursor-pointer overflow-hidden
                                                ${blueprint.textureId === tex.id 
                                                    ? 'border-purple-500 ring-1 ring-purple-500/50' 
                                                    : 'border-gray-700 hover:border-gray-500'
                                                }
                                            `}
                                        >
                                            <img src={tex.url} className="w-full h-full object-cover" />
                                            
                                            {blueprint.textureId === tex.id && (
                                                <div className="absolute inset-0 bg-purple-500/20 flex items-center justify-center">
                                                    <CheckIcon size={16} className="text-white drop-shadow-md" />
                                                </div>
                                            )}
                                            
                                            <div className="absolute bottom-0 left-0 right-0 bg-black/60 p-1 truncate text-2xs text-gray-300 opacity-0 group-hover:opacity-100 transition-opacity">
                                                {tex.name}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                {textures.length === 0 && (
                                    <div className="text-center py-4">
                                        <p className="text-2xs text-gray-600 italic">No saved skins. Use Retexture tool to create some.</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {canEditAudio && activeTab === 'audio' && (
                        <div className="space-y-4">
                            <div className="space-y-2">
                                <label className="text-2xs font-bold text-gray-500 flex items-center gap-2">
                                    <BoltIcon size={12} /> Weapon Fire Sounds
                                </label>
                                <div className="bg-gray-800/50 rounded p-3 border border-gray-800 space-y-3">
                                    
                                    <div className="flex items-center justify-between">
                                        <span className="text-2xs font-medium text-gray-400">Master Volume</span>
                                        <div className="w-20">
                                            <ScrubbableInput 
                                                label=""
                                                value={blueprint.weaponVolume ?? 1.0}
                                                onChange={(v) => {
                                                    if (canEditAudio) onUpdate(blueprint.id, { weaponVolume: Math.max(0, Math.min(2, v)) }, { coalesce: 'weaponVolume' });
                                                }}
                                                step={0.1}
                                                labelWidth="w-0"
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-2 pt-2 border-t border-gray-800/50">
                                        <label className="text-2xs font-bold text-gray-500 ">Assigned Sounds</label>
                                        {weaponSounds.length === 0 && (
                                            <div className="text-center py-2 text-gray-600 text-2xs italic">No sounds assigned.</div>
                                        )}
                                        <div className="space-y-1">
                                            {weaponSounds.map((sound, idx) => (
                                                <div key={`${sound!.id}-${idx}`} className="flex items-center justify-between bg-gray-900 p-2 rounded border border-gray-700 group hover:border-gray-600">
                                                    <div className="flex items-center gap-2 overflow-hidden">
                                                        <button 
                                                            onClick={() => previewSound(sound!.id)} 
                                                            className="text-gray-400 hover:text-white transition-colors"
                                                            title="Preview Sound"
                                                        >
                                                            <PlayIcon size={10} fill="currentColor" />
                                                        </button>
                                                        <span className="text-xs text-gray-300 truncate cursor-default" title={sound!.name}>{sound!.name}</span>
                                                    </div>
                                                    <button 
                                                        onClick={() => removeWeaponSound(idx)} 
                                                        className="text-gray-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                                                        title="Remove Sound"
                                                    >
                                                        <TrashIcon size={10} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Add Sound Control */}
                                    <div className="pt-2">
                                        <select
                                            aria-label="Add weapon audio"
                                            className="w-full bg-gray-900 border border-gray-700 rounded text-xs text-white p-2 focus:outline-none focus:border-blue-500 cursor-pointer hover:bg-gray-800 transition-colors"
                                            onChange={(e) => {
                                                if(e.target.value) {
                                                    addWeaponSound(e.target.value);
                                                    e.target.value = "";
                                                }
                                            }}
                                            value=""
                                        >
                                            <option value="" disabled>+ Add Audio Asset...</option>
                                            {audioAssets.map(a => (
                                                <option key={a.id} value={a.id}>{a.name} ({a.duration.toFixed(1)}s)</option>
                                            ))}
                                        </select>
                                        {audioAssets.length === 0 && (
                                            <p className="text-2xs text-gray-500 mt-1 italic">Import audio files in the Library to use them here.</p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {canEditBehavior && activeTab === 'behavior' && (
                        <BehaviorTreeEditor
                            tree={blueprint.behaviorTree}
                            onChange={(behaviorTree, coalesce) => {
                                if (canEditBehavior) onUpdate(blueprint.id, { behaviorTree }, coalesce ? { coalesce } : undefined);
                            }}
                        />
                    )}

                    {activeTab === 'tags' && (
                        <div className="space-y-2">
                            <label className="text-2xs font-bold text-gray-500">Gameplay Tags</label>
                            <div className="flex flex-wrap gap-2">
                                {blueprint.traits.map(tag => (
                                    <div key={tag} className="px-2 py-1 bg-gray-800 rounded border border-gray-700 text-xs text-gray-300 flex items-center gap-2">
                                        {tag}
                                        <button 
                                            onClick={() => onUpdate(blueprint.id, { traits: blueprint.traits.filter(t => t !== tag) })}
                                            className="text-gray-500 hover:text-white"
                                        >
                                            <TrashIcon size={10} />
                                        </button>
                                    </div>
                                ))}
                                <button 
                                    onClick={async () => {
                                        const t = (await appPrompt('New tag', { acceptLabel: 'Add' }))?.trim();
                                        if (t) onUpdate(blueprint.id, { traits: [...blueprint.traits, t] });
                                    }}
                                    className="px-2 py-1 bg-gray-800 rounded border border-dashed border-gray-600 text-xs text-gray-500 hover:text-white hover:border-gray-400 flex items-center gap-1"
                                >
                                    <PlusIcon size={10} /> Add Tag
                                </button>
                            </div>
                        </div>
                    )}

                    {activeTab === 'stats' && (
                        <div className="space-y-4">
                            <div className="flex justify-between items-center">
                                <label className="text-2xs font-bold text-gray-500">Attributes</label>
                                <button onClick={addStat} className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
                                    <PlusIcon size={12} /> Add
                                </button>
                            </div>
                            <div className="space-y-2">
                                {blueprint.stats.map(stat => (
                                    <div key={stat.id} className="bg-gray-800 rounded p-2 border border-gray-700">
                                        <div className="flex items-center justify-between mb-2">
                                            <input 
                                                value={stat.name}
                                                onChange={(e) => updateStat(stat.id, 'name', e.target.value)}
                                                className="bg-transparent text-xs font-bold text-gray-300 focus:outline-none border-b border-transparent focus:border-gray-500 w-24"
                                            />
                                            <button onClick={() => removeStat(stat.id)} className="text-gray-500 hover:text-red-400">
                                                <TrashIcon size={12} />
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-2xs text-gray-500 font-mono">VAL</span>
                                            <div className="flex-1">
                                                <ScrubbableInput 
                                                    label=""
                                                    value={stat.value}
                                                    onChange={(v) => updateStat(stat.id, 'value', v)}
                                                    step={1}
                                                    labelWidth="w-0"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};



import React, { useEffect } from 'react';
import { ArrowRightIcon, ArrowsLeftRightIcon, AxesIcon, BoltIcon, BombIcon, BranchIcon, CarIcon, ChatIcon, CheckboxIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, CrossIcon, CrosshairIcon, CrownIcon, DamageIcon, DatabaseIcon, DiceIcon, DivideIcon, DoorIcon, EqualIcon, FaceIcon, FilmIcon, GamepadIcon, HashIcon, HealthIcon, LoopIcon, LoopOnceIcon, MegaphoneIcon, MergeIcon, MinusIcon, PackageIcon, PackagePlusIcon, PaletteIcon, PlayIcon, PlusIcon, PulseIcon, RainIcon, RefreshIcon, RouteIcon, SendIcon, SequenceIcon, ShieldIcon, SkullIcon, SparklesIcon, SunIcon, TextIcon, ToggleIcon, TrashIcon, VariableIcon, VideoIcon, VolumeIcon, WarningIcon } from '../UI/Icons';
import { LogicNode, LogicPin, PinDataType, LevelObject } from '../../types';
import { logicPinLabel } from './authoring';
import { describeActor, isOverlapEvent, overlapEventName, overlapTargetWarning, resolveOverlapTarget, selectedOverlapActorId } from './overlapTargets';
import { FLOW_NODE_DEFINITIONS, FlowNodeDefinition } from '../../hooks/levelBlueprintNodes/flow';
import { WORLD_NODE_DEFINITIONS, WorldNodeDefinition } from '../../hooks/levelBlueprintNodes/world';

/** A palette node declared by the flow or world node registries (both shapes fit this one). */
export type LogicNodeDefinition = Omit<FlowNodeDefinition, 'type'> & {
    type: FlowNodeDefinition['type'] | WorldNodeDefinition['type'];
    pure?: boolean;
    description?: string;
};

/** Registry definition for a node type, or undefined for the hand-built node kinds. */
export const findLogicNodeDefinition = (type: string): LogicNodeDefinition | undefined =>
    FLOW_NODE_DEFINITIONS.find(definition => definition.type === type)
    ?? WORLD_NODE_DEFINITIONS.find(definition => definition.type === type);

/** Pure registry nodes have no exec pins; the runtime evaluates them when an output is read. */
export const isPureNodeDefinition = (definition: LogicNodeDefinition | undefined): boolean =>
    definition?.pure === true;

interface LogicNodeProps {
    node: LogicNode;
    isSelected: boolean;
    onPointerDown: (e: React.PointerEvent) => void;
    onPinMouseDown: (e: React.PointerEvent, pin: LogicPin) => void;
    onPinMouseUp: (e: React.PointerEvent, pin: LogicPin) => void;
    onNodeUpdate?: (id: string, data: any) => void;
    onRegisterLayout: (nodeId: string, width: number, height: number, pinOffsets: Record<string, { x: number, y: number }>) => void;
    levelObjects?: LevelObject[];
    wireSource?: { nodeId: string; pin: LogicPin } | null;
    pinRejection?: (pin: LogicPin) => string | null;
}

// --- CONSTANTS FOR DETERMINISTIC LAYOUT ---
const NODE_WIDTH = 200;
const NODE_WIDTH_WIDE = 240;
const NODE_WIDTH_COMPACT = 140;
// Registry nodes whose longest input and output labels add up to more than this get the wide body.
const WIDE_LABEL_CHARS = 20;
const HEADER_HEIGHT = 32;
const PIN_ROW_HEIGHT = 28;
const BOTTOM_PADDING = 8;
const BORDER_WIDTH = 2; // Tailwind border-2 is 2px

export const PIN_COLORS: Record<PinDataType, string> = {
    'Exec': '#ffffff',
    'Boolean': '#ef4444',
    'Float': '#10b981',
    'Integer': '#06b6d4',
    'String': '#d946ef',
    'Object': '#3b82f6',
};

const NODE_STYLES: Record<string, { border: string, bg: string, icon: React.ReactNode }> = {
    'Event': { border: 'border-red-800', bg: 'bg-red-900/90', icon: <PulseIcon size={14} className="text-red-400" /> },
    'Branch': { border: 'border-gray-600', bg: 'bg-gray-800', icon: <BranchIcon size={14} className="text-gray-300" /> },
    'Check': { border: 'border-blue-800', bg: 'bg-blue-900/40', icon: <CheckboxIcon size={14} className="text-blue-400" /> },
    'VariableGet': { border: 'border-emerald-800', bg: 'bg-emerald-900/40', icon: <DatabaseIcon size={14} className="text-emerald-400" /> },
    'VariableSet': { border: 'border-emerald-800', bg: 'bg-emerald-900/40', icon: <DatabaseIcon size={14} className="text-emerald-400" /> },
    'PrintString': { border: 'border-pink-800', bg: 'bg-gray-800', icon: <ChatIcon size={14} className="text-pink-400" /> },
    'DestroyActor': { border: 'border-red-800', bg: 'bg-gray-800', icon: <TrashIcon size={14} className="text-red-400" /> },
    'Add': { border: 'border-green-800', bg: 'bg-green-900/40', icon: <PlusIcon size={14} className="text-green-400" /> },
    'Subtract': { border: 'border-green-800', bg: 'bg-green-900/40', icon: <MinusIcon size={14} className="text-green-400" /> },
    'Multiply': { border: 'border-green-800', bg: 'bg-green-900/40', icon: <CrossIcon size={14} className="text-green-400" /> },
    'Divide': { border: 'border-green-800', bg: 'bg-green-900/40', icon: <DivideIcon size={14} className="text-green-400" /> },
    'Greater': { border: 'border-blue-800', bg: 'bg-blue-900/40', icon: <ChevronRightIcon size={14} className="text-blue-400" /> },
    'Less': { border: 'border-blue-800', bg: 'bg-blue-900/40', icon: <ChevronLeftIcon size={14} className="text-blue-400" /> },
    'Equal': { border: 'border-blue-800', bg: 'bg-blue-900/40', icon: <EqualIcon size={14} className="text-blue-400" /> },
    'And': { border: 'border-blue-800', bg: 'bg-blue-900/40', icon: <MergeIcon size={14} className="text-blue-400" /> },
    'Or': { border: 'border-blue-800', bg: 'bg-blue-900/40', icon: <MergeIcon size={14} className="text-blue-400" /> },
    'LiteralFloat': { border: 'border-green-700', bg: 'bg-green-950/80', icon: <HashIcon size={14} className="text-green-400" /> },
    'LiteralInteger': { border: 'border-cyan-700', bg: 'bg-cyan-950/80', icon: <HashIcon size={14} className="text-cyan-400" /> },
    'LiteralString': { border: 'border-pink-700', bg: 'bg-pink-950/80', icon: <TextIcon size={14} className="text-pink-400" /> },
    'LiteralBoolean': { border: 'border-red-700', bg: 'bg-red-950/80', icon: <ToggleIcon size={14} className="text-red-400" /> },
    'ToString': { border: 'border-pink-800', bg: 'bg-pink-900/40', icon: <ArrowRightIcon size={14} className="text-pink-400" /> },
    'LevelAction': { border: 'border-indigo-800', bg: 'bg-indigo-900/80', icon: <RefreshIcon size={14} className="text-indigo-400" /> },
    // Flow control
    'Sequence': { border: 'border-slate-500', bg: 'bg-slate-800', icon: <SequenceIcon size={14} className="text-slate-200" /> },
    'ForLoop': { border: 'border-slate-500', bg: 'bg-slate-800', icon: <LoopIcon size={14} className="text-slate-200" /> },
    'Delay': { border: 'border-slate-500', bg: 'bg-slate-800', icon: <ClockIcon size={14} className="text-slate-200" /> },
    'DoOnce': { border: 'border-slate-500', bg: 'bg-slate-800', icon: <LoopOnceIcon size={14} className="text-slate-200" /> },
    'FlipFlop': { border: 'border-slate-500', bg: 'bg-slate-800', icon: <ArrowsLeftRightIcon size={14} className="text-slate-200" /> },
    'Gate': { border: 'border-slate-500', bg: 'bg-slate-800', icon: <DoorIcon size={14} className="text-slate-200" /> },
    // World
    'SpawnPrefab': { border: 'border-sky-800', bg: 'bg-sky-950/80', icon: <PackagePlusIcon size={14} className="text-sky-400" /> },
    'GetActorTransform': { border: 'border-sky-800', bg: 'bg-sky-950/60', icon: <AxesIcon size={14} className="text-sky-400" /> },
    'SetActorTransform': { border: 'border-sky-800', bg: 'bg-sky-950/80', icon: <AxesIcon size={14} className="text-sky-400" /> },
    'ApplyImpulse': { border: 'border-sky-800', bg: 'bg-sky-950/80', icon: <BoltIcon size={14} className="text-sky-400" /> },
    'MakeNoise': { border: 'border-amber-800', bg: 'bg-amber-950/70', icon: <MegaphoneIcon size={14} className="text-amber-400" /> },
    'Raycast': { border: 'border-sky-800', bg: 'bg-sky-950/80', icon: <CrosshairIcon size={14} className="text-sky-400" /> },
    'PlaySound': { border: 'border-amber-800', bg: 'bg-amber-950/70', icon: <VolumeIcon size={14} className="text-amber-400" /> },
    'Say': { border: 'border-amber-800', bg: 'bg-amber-950/70', icon: <ChatIcon size={14} className="text-amber-400" /> },
    'PlayPlayerAnimation': { border: 'border-fuchsia-800', bg: 'bg-fuchsia-950/70', icon: <FilmIcon size={14} className="text-fuchsia-400" /> },
    'SetMorphTarget': { border: 'border-fuchsia-800', bg: 'bg-fuchsia-950/70', icon: <FaceIcon size={14} className="text-fuchsia-400" /> },
    'SetMaterialNumber': { border: 'border-teal-800', bg: 'bg-teal-950/70', icon: <PaletteIcon size={14} className="text-teal-400" /> },
    'SetMaterialColour': { border: 'border-teal-800', bg: 'bg-teal-950/70', icon: <PaletteIcon size={14} className="text-teal-400" /> },
    // Player
    'DamagePlayer': { border: 'border-red-800', bg: 'bg-red-950/70', icon: <DamageIcon size={14} className="text-red-400" /> },
    'HealPlayer': { border: 'border-green-800', bg: 'bg-green-950/70', icon: <HealthIcon size={14} className="text-green-400" /> },
    'GetPlayerHealth': { border: 'border-green-800', bg: 'bg-green-950/50', icon: <HealthIcon size={14} className="text-green-400" /> },
    'AddAmmo': { border: 'border-amber-800', bg: 'bg-amber-950/70', icon: <PackageIcon size={14} className="text-amber-400" /> },
    'GiveWeapon': { border: 'border-amber-800', bg: 'bg-amber-950/70', icon: <CrosshairIcon size={14} className="text-amber-400" /> },
    // Splines
    'GetSplineLength': { border: 'border-fuchsia-800', bg: 'bg-fuchsia-950/50', icon: <RouteIcon size={14} className="text-fuchsia-400" /> },
    'GetSplinePoint': { border: 'border-fuchsia-800', bg: 'bg-fuchsia-950/50', icon: <RouteIcon size={14} className="text-fuchsia-400" /> },
    'FindClosestOnSpline': { border: 'border-fuchsia-800', bg: 'bg-fuchsia-950/50', icon: <RouteIcon size={14} className="text-fuchsia-400" /> },
    'EnterVehicle': { border: 'border-orange-800', bg: 'bg-orange-950/50', icon: <CarIcon size={14} className="text-orange-400" /> },
    'ExitVehicle': { border: 'border-orange-800', bg: 'bg-orange-950/50', icon: <CarIcon size={14} className="text-orange-400" /> },
    'GetVehicleState': { border: 'border-orange-800', bg: 'bg-orange-950/50', icon: <CarIcon size={14} className="text-orange-400" /> },
    'GetPlayerVehicle': { border: 'border-orange-800', bg: 'bg-orange-950/50', icon: <CarIcon size={14} className="text-orange-400" /> },
    'SetVehicleInput': { border: 'border-orange-800', bg: 'bg-orange-950/50', icon: <CarIcon size={14} className="text-orange-400" /> },
    'ReleaseVehicleInput': { border: 'border-orange-800', bg: 'bg-orange-950/50', icon: <CarIcon size={14} className="text-orange-400" /> },
    'PlayParticles': { border: 'border-amber-800', bg: 'bg-amber-950/50', icon: <SparklesIcon size={14} className="text-amber-400" /> },
    'StopParticles': { border: 'border-amber-800', bg: 'bg-amber-950/50', icon: <SparklesIcon size={14} className="text-amber-400" /> },
    'EmitParticles': { border: 'border-amber-800', bg: 'bg-amber-950/50', icon: <SparklesIcon size={14} className="text-amber-400" /> },
    'GetParticles': { border: 'border-amber-800', bg: 'bg-amber-950/50', icon: <SparklesIcon size={14} className="text-amber-400" /> },
    'SetTimeOfDay': { border: 'border-sky-800', bg: 'bg-sky-950/50', icon: <SunIcon size={14} className="text-sky-400" /> },
    'GetTimeOfDay': { border: 'border-sky-800', bg: 'bg-sky-950/50', icon: <SunIcon size={14} className="text-sky-400" /> },
    'SetDayLength': { border: 'border-sky-800', bg: 'bg-sky-950/50', icon: <SunIcon size={14} className="text-sky-400" /> },
    'SetWeather': { border: 'border-sky-800', bg: 'bg-sky-950/50', icon: <RainIcon size={14} className="text-sky-400" /> },
    'SetSkyPreset': { border: 'border-sky-800', bg: 'bg-sky-950/50', icon: <RainIcon size={14} className="text-sky-400" /> },
    'Explode': { border: 'border-rose-800', bg: 'bg-rose-950/50', icon: <BombIcon size={14} className="text-rose-400" /> },
    'BreakObject': { border: 'border-rose-800', bg: 'bg-rose-950/50', icon: <BombIcon size={14} className="text-rose-400" /> },
    'DamageObject': { border: 'border-rose-800', bg: 'bg-rose-950/50', icon: <BombIcon size={14} className="text-rose-400" /> },
    'GetObjectHealth': { border: 'border-rose-800', bg: 'bg-rose-950/50', icon: <BombIcon size={14} className="text-rose-400" /> },
    'UseAbility': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'ApplyEffect': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'RemoveEffect': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'GetAttribute': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'ChangeAttribute': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'HasTag': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'AddTag': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'RemoveTag': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'GetAbilityCooldown': { border: 'border-violet-800', bg: 'bg-violet-950/50', icon: <BoltIcon size={14} className="text-violet-400" /> },
    'GetWeather': { border: 'border-sky-800', bg: 'bg-sky-950/50', icon: <RainIcon size={14} className="text-sky-400" /> },
    'SendNetworkEvent': { border: 'border-teal-800', bg: 'bg-teal-950/70', icon: <SendIcon size={14} className="text-teal-400" /> },
    'IsNetworkHost': { border: 'border-teal-800', bg: 'bg-teal-950/70', icon: <CrownIcon size={14} className="text-teal-400" /> },
    'SetActiveCamera': { border: 'border-pink-800', bg: 'bg-pink-950/70', icon: <VideoIcon size={14} className="text-pink-400" /> },
    'StartDialogue': { border: 'border-sky-800', bg: 'bg-sky-950/70', icon: <ChatIcon size={14} className="text-sky-400" /> },
    'InputActionPressed': { border: 'border-orange-800', bg: 'bg-orange-950/70', icon: <GamepadIcon size={14} className="text-orange-400" /> },
    'GetLevelVariable': { border: 'border-teal-800', bg: 'bg-teal-950/60', icon: <VariableIcon size={14} className="text-teal-400" /> },
    'SetLevelVariable': { border: 'border-teal-800', bg: 'bg-teal-950/80', icon: <VariableIcon size={14} className="text-teal-400" /> },
    'RandomFloat': { border: 'border-green-800', bg: 'bg-green-950/60', icon: <DiceIcon size={14} className="text-green-400" /> },
    'RandomInt': { border: 'border-cyan-800', bg: 'bg-cyan-950/60', icon: <DiceIcon size={14} className="text-cyan-400" /> },
    'Print': { border: 'border-pink-800', bg: 'bg-gray-800', icon: <ChatIcon size={14} className="text-pink-400" /> },
};

/** The node header icon for a node type (the palette reuses it); undefined for unstyled types. */
export const logicNodeIcon = (type: string): React.ReactNode => NODE_STYLES[type]?.icon;

const longestLabel = (pins: { name: string }[]) => pins.reduce((longest, pin) => Math.max(longest, pin.name.length), 0);

/** The same dimensions drive placement, rendering and wire layout. */
export function getLogicNodeLayout(node: LogicNode, levelObjects: LevelObject[] = []) {
    const definition = findLogicNodeDefinition(node.type);
    const isPure = isPureNodeDefinition(definition);
    const isCompact = node.type.startsWith('Literal');
    const isWide = !!definition && longestLabel(node.inputs) + longestLabel(node.outputs) > WIDE_LABEL_CHARS;
    const width = isCompact ? NODE_WIDTH_COMPACT : isWide ? NODE_WIDTH_WIDE : NODE_WIDTH;
    const maxPins = Math.max(node.inputs.length, node.outputs.length);
    const contentHeight = maxPins * PIN_ROW_HEIGHT;
    
    // Overlap events pick their actor by id; unresolvable references carry a warning.
    const overlapTarget = isOverlapEvent(node) ? resolveOverlapTarget(node, levelObjects) : null;
    const overlapWarning = overlapTarget ? overlapTargetWarning(overlapTarget) : null;

    // Extra space for custom controls (dropdowns, inputs) inside the node body
    let customContentHeight = 0;
    if (isCompact) customContentHeight = 28; // Input field
    if (overlapTarget) customContentHeight = overlapWarning ? 54 : 32; // Dropdown (+ warning)
    if (node.data?.printMessage) customContentHeight = 20; // Message text

    const totalHeight = HEADER_HEIGHT + contentHeight + customContentHeight + BOTTOM_PADDING;

    return { definition, isPure, isCompact, width, contentHeight, overlapTarget, overlapWarning, totalHeight };
}

export const LogicNodeComponent: React.FC<LogicNodeProps> = ({
    node,
    isSelected,
    onPointerDown,
    onPinMouseDown,
    onPinMouseUp,
    onNodeUpdate,
    onRegisterLayout,
    levelObjects = [],
    wireSource,
    pinRejection
}) => {
    
    const { definition, isPure, isCompact, width, contentHeight, overlapTarget, overlapWarning, totalHeight } = getLogicNodeLayout(node, levelObjects);

    // --- 2. CALCULATE PIN OFFSETS (MATH, NOT DOM) ---
    // This runs immediately during render phase, ensuring zero-latency sync with lines
    useEffect(() => {
        /**
         * ---------------------------------------------------------------------------
         * CRITICAL: NODE CONNECTION LAYOUT LOGIC
         * ---------------------------------------------------------------------------
         * This section calculates the exact pixel coordinates of input and output pins
         * relative to the node's position. This data is vital for drawing connection lines.
         * 
         * HOW IT WORKS:
         * 1. Iterate through inputs/outputs arrays.
         * 2. Calculate Y position based on fixed row heights (HEADER_HEIGHT, PIN_ROW_HEIGHT).
         * 3. Set X position to 0 (Left) for Inputs and 'width' (Right) for Outputs.
         * 4. Register these offsets with the parent Canvas via onRegisterLayout.
         * 
         * ---------------------------------------------------------------------------
         * WARNING: DO NOT CHANGE THIS LOGIC. EVER.
         * ---------------------------------------------------------------------------
         * modifying how offsets are calculated here will break the visual alignment 
         * of every wire in the graph. The connection system relies on strict determinism
         * between the Node's visual rendering and the Canvas's line drawing.
         * 
         * ZERO CHANGES ARE PERMITTED TO THE MATH BELOW.
         * THIS IS EXTREMELY VITAL FOR GRAPH INTEGRITY.
         * ---------------------------------------------------------------------------
         */
        const offsets: Record<string, { x: number, y: number }> = {};

        // Inputs are always on the left (x=0)
        node.inputs.forEach((pin, index) => {
            offsets[pin.id] = {
                x: 0,
                y: BORDER_WIDTH + HEADER_HEIGHT + (index * PIN_ROW_HEIGHT) + (PIN_ROW_HEIGHT / 2)
            };
        });

        // Outputs are always on the right (x=width)
        node.outputs.forEach((pin, index) => {
            offsets[pin.id] = {
                x: width,
                y: BORDER_WIDTH + HEADER_HEIGHT + (index * PIN_ROW_HEIGHT) + (PIN_ROW_HEIGHT / 2)
            };
        });

        onRegisterLayout(node.id, width, totalHeight, offsets);
    }, [node.inputs, node.outputs, width, totalHeight, node.id, onRegisterLayout]);

    const pinFeedback = (pin: LogicPin) => {
        const source = wireSource?.nodeId === node.id && wireSource.pin.id === pin.id;
        const reason = wireSource && !source ? pinRejection?.(pin) : null;
        return { state: !wireSource ? undefined : source ? 'source' : reason ? 'incompatible' : 'compatible',
            label: logicPinLabel(pin) + (reason ? ': ' + reason : wireSource && !source ? ': compatible destination' : '') };
    };

    // --- RENDER ---
    const style = NODE_STYLES[node.type] || { border: 'border-gray-700', bg: 'bg-gray-900', icon: <PulseIcon size={14} /> };
    const borderClass = isSelected ? 'ring-2 ring-blue-500 shadow-[0_0_20px_rgba(59,130,246,0.4)]' : '';
    
    return (
        <div 
            className={`
                absolute rounded-lg shadow-xl cursor-default group
                border-2 select-none overflow-hidden
                ${style.bg} ${style.border} ${borderClass}
            `}
            style={{ 
                left: node.position.x, 
                top: node.position.y,
                width: width,
                height: totalHeight
            }}
            data-logic-node-id={node.id}
            data-selected={isSelected ? 'true' : undefined}
            onPointerDown={onPointerDown}
        >
            {/* --- HEADER --- */}
            <div
                className="flex items-center justify-between px-2 bg-black/20"
                style={{ height: HEADER_HEIGHT }}
                title={definition?.description}
            >
                <div className="flex items-center gap-2 overflow-hidden">
                    {style.icon}
                    <span className="text-xs font-bold text-gray-100 truncate">{node.name}</span>
                </div>
                {isPure && (
                    <span className="shrink-0 ml-1 px-1 rounded bg-black/30 text-2xs font-bold tracking-wider text-gray-400" title="Pure node: evaluated when an output is read">Pure</span>
                )}
                {/* Optional Status Icon */}
                {node.data?.targetBlueprintType && (
                    node.data.targetBlueprintType === 'Enemy' 
                        ? <SkullIcon size={12} className="text-red-400" /> 
                        : <ShieldIcon size={12} className="text-blue-400" />
                )}
            </div>

            {/* --- BODY (PINS) --- */}
            <div className="relative w-full">
                
                {/* INPUT PINS (Left Side) */}
                <div className="absolute top-0 left-0 w-1/2 flex flex-col">
                    {node.inputs.map(pin => {
                        const feedback = pinFeedback(pin);
                        return (
                        <div 
                            key={pin.id} 
                            className={`flex items-center justify-start pl-3 relative ${feedback.state === 'incompatible' ? 'opacity-50 line-through' : feedback.state === 'compatible' ? 'bg-sky-500/20 ring-1 ring-inset ring-sky-300' : ''}`}
                            data-wire-target={feedback.state}
                            title={feedback.label}
                            style={{ height: PIN_ROW_HEIGHT }}
                        >
                            {/* Pin Graphic - Absolute Positioned to match Math. Centered vertically using top-1/2 -translate-y-1/2 */}
                            <div 
                                className={`absolute left-[-10px] top-1/2 -translate-y-1/2 flex items-center justify-center w-4 h-4 hover:scale-125 transition-transform z-20 ${feedback.state === 'incompatible' ? 'cursor-not-allowed' : 'cursor-crosshair'}`}
                                role="img"
                                aria-label={feedback.label}
                                onPointerDown={(e) => { e.stopPropagation(); onPinMouseDown(e, pin); }}
                                onPointerUp={(e) => { e.stopPropagation(); onPinMouseUp(e, pin); }}
                            >
                                {pin.dataType === 'Exec' ? (
                                    <PlayIcon size={14} fill="white" className="text-white drop-shadow-md" />
                                ) : (
                                    <div 
                                        className="w-3 h-3 rounded-full border border-black/50 shadow-sm"
                                        style={{ backgroundColor: PIN_COLORS[pin.dataType] }}
                                    />
                                )}
                            </div>
                            {/* Label */}
                            <span className="text-2xs text-gray-300 font-mono ml-2 truncate">{pin.name}</span>
                        </div>
                        );
                    })}
                </div>

                {/* OUTPUT PINS (Right Side) */}
                <div className="absolute top-0 right-0 w-1/2 flex flex-col">
                    {node.outputs.map(pin => {
                        const feedback = pinFeedback(pin);
                        return (
                        <div 
                            key={pin.id} 
                            className={`flex items-center justify-end pr-3 relative ${feedback.state === 'incompatible' ? 'opacity-50 line-through' : feedback.state === 'compatible' ? 'bg-sky-500/20 ring-1 ring-inset ring-sky-300' : ''}`}
                            data-wire-target={feedback.state}
                            title={feedback.label}
                            style={{ height: PIN_ROW_HEIGHT }}
                        >
                            {/* Label */}
                            {!isCompact && <span className="text-2xs text-gray-300 font-mono mr-2 truncate">{pin.name}</span>}
                            {isCompact && (feedback.state === 'incompatible' || feedback.state === 'compatible') && (
                                <span aria-hidden="true" className="text-xs text-white mr-2 no-underline">{feedback.state === 'compatible' ? '✓' : '×'}</span>
                            )}
                            
                            {/* Pin Graphic */}
                            <div 
                                className={`absolute right-[-10px] top-1/2 -translate-y-1/2 flex items-center justify-center w-4 h-4 hover:scale-125 transition-transform z-20 ${feedback.state === 'incompatible' ? 'cursor-not-allowed' : 'cursor-crosshair'}`}
                                role="img"
                                aria-label={feedback.label}
                                onPointerDown={(e) => { e.stopPropagation(); onPinMouseDown(e, pin); }}
                                onPointerUp={(e) => { e.stopPropagation(); onPinMouseUp(e, pin); }}
                            >
                                {pin.dataType === 'Exec' ? (
                                    <PlayIcon size={14} fill="white" className="text-white drop-shadow-md" />
                                ) : (
                                    <div 
                                        className="w-3 h-3 rounded-full border border-black/50 shadow-sm"
                                        style={{ backgroundColor: PIN_COLORS[pin.dataType] }}
                                    />
                                )}
                            </div>
                        </div>
                        );
                    })}
                </div>

                {/* --- CUSTOM CONTROLS (Pushed down by max pins) --- */}
                <div 
                    className="absolute w-full px-2"
                    style={{ top: contentHeight }}
                >
                    {isCompact && onNodeUpdate && (
                        <div className="flex justify-center pt-1">
                            {node.type === 'LiteralBoolean' ? (
                                <div 
                                    className="flex items-center gap-2 bg-black/40 border border-gray-600 rounded px-2 py-1 cursor-pointer"
                                    onPointerDown={(e) => e.stopPropagation()}
                                >
                                    <span className={`text-2xs font-bold ${node.data?.value ? 'text-green-400' : 'text-red-400'}`}>
                                        {node.data?.value ? 'TRUE' : 'FALSE'}
                                    </span>
                                    <input 
                                        type="checkbox" 
                                        checked={!!node.data?.value} 
                                        onChange={(e) => onNodeUpdate(node.id, { value: e.target.checked })} 
                                    />
                                </div>
                            ) : (
                                <input 
                                    type={node.type === 'LiteralString' ? 'text' : 'number'}
                                    value={node.data?.value ?? ''}
                                    onChange={(e) => onNodeUpdate(node.id, { value: node.type === 'LiteralString' ? e.target.value : parseFloat(e.target.value) })}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    className="w-full bg-black/40 border border-gray-600 rounded px-1 py-0.5 text-2xs text-center text-white focus:outline-none focus:border-white font-mono"
                                />
                            )}
                        </div>
                    )}

                    {overlapTarget && onNodeUpdate && (
                        <select
                            className="w-full bg-black/40 border border-gray-700 text-2xs text-gray-300 rounded px-1 py-1 mt-1 focus:outline-none focus:border-red-500"
                            value={selectedOverlapActorId(overlapTarget)}
                            onChange={(e) => {
                                const actor = levelObjects.find(obj => obj.id === e.target.value);
                                if (actor) onNodeUpdate(node.id, { targetActorId: actor.id, targetActorName: undefined, name: overlapEventName(actor) });
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                        >
                            <option value="" disabled>Select Actor</option>
                            {overlapTarget.kind === 'missing' && <option value={overlapTarget.actorId} disabled>Missing actor</option>}
                            {levelObjects.filter(obj => obj.type !== 'foliage_set').map(obj => <option key={obj.id} value={obj.id}>{describeActor(obj)}</option>)}
                        </select>
                    )}

                    {overlapWarning && (
                        <div role="alert" title={overlapWarning} className="mt-1 flex items-start gap-1 text-2xs leading-tight text-amber-300">
                            <WarningIcon size={10} className="shrink-0 mt-px" />
                            <span className="line-clamp-2">{overlapWarning}</span>
                        </div>
                    )}

                    {node.data?.printMessage && (
                        <div className="pt-1 text-2xs text-pink-300 font-mono text-center italic truncate opacity-80">
                            "{node.data.printMessage}"
                        </div>
                    )}
                </div>

            </div>
        </div>
    );
};

import React, { useRef, useState, useMemo, useCallback, useEffect, useImperativeHandle, useLayoutEffect } from 'react';
import { SearchIcon } from '../UI/Icons';
import { LogicConnection, LogicPin, LevelBlueprintData, LevelObject, LogicNode } from '../../types';
import { findLogicNodePosition, revealLogicNode, logicWireRejection } from './authoring';
import { LogicNodeComponent, PIN_COLORS, getLogicNodeLayout } from './LogicNode';
import { LogicConnection as LogicConnectionComponent } from './LogicConnection';
import { useGraphViewport } from '../AnimationGraph/hooks/useGraphViewport';

/** The part of a level blueprint that undo/redo snapshots: the graph and its declared variables. */
export type LogicGraphSnapshot = Pick<LevelBlueprintData, 'nodes' | 'connections' | 'variables'>;

export interface LogicCanvasHandle {
    placeNode: (node: LogicNode) => { x: number; y: number };
}

interface LogicCanvasProps {
    placementRef?: React.Ref<LogicCanvasHandle>;
    revealNodeId?: string | null;
    blueprint: LevelBlueprintData;
    updateBlueprint: (data: Partial<LevelBlueprintData>) => void;
    onSelectNode: (id: string | null) => void;
    selectedNodeId: string | null;
    levelObjects: LevelObject[];
    /**
     * Called before an edit is applied so it can be undone. `before` defaults to the current graph;
     * edits sharing a `coalesceKey` in quick succession (typing in a field) may merge into one step.
     */
    recordHistory?: (before?: LogicGraphSnapshot, coalesceKey?: string) => void;
}

export const LogicCanvas: React.FC<LogicCanvasProps> = ({
    blueprint,
    updateBlueprint,
    onSelectNode,
    selectedNodeId,
    levelObjects,
    recordHistory,
    placementRef,
    revealNodeId
}) => {
    const canvasRef = useRef<HTMLDivElement>(null);
    const { viewport, setViewport, isPanning, handleWheel, beginPan, endPan, updatePan, resetViewport } = useGraphViewport();
    const revealedNode = useRef<string | null>(null);
    const boundsOf = useCallback((node: LogicNode) => {
        const { width, totalHeight } = getLogicNodeLayout(node, levelObjects);
        return { ...node.position, width, height: totalHeight };
    }, [levelObjects]);
    useImperativeHandle(placementRef, () => ({
        placeNode: node => {
            const rect = canvasRef.current?.getBoundingClientRect();
            const area = { width: rect?.width || 960, height: rect?.height || 640 };
            const { width, height } = boundsOf(node);
            return findLogicNodePosition(viewport, area, { width, height }, blueprint.nodes.map(boundsOf));
        },
    }), [viewport, blueprint.nodes, boundsOf]);
    // Selection may open the inspector and narrow the canvas. Measure after that layout change;
    // pan only the new node into view, never reset the graph's zoom or pan on ordinary selection.
    useLayoutEffect(() => {
        if (!revealNodeId || revealedNode.current === revealNodeId) return;
        const node = blueprint.nodes.find(candidate => candidate.id === revealNodeId);
        const area = canvasRef.current?.getBoundingClientRect();
        if (!node || !area?.width || !area.height) return;
        revealedNode.current = revealNodeId;
        const next = revealLogicNode(viewport, area, boundsOf(node));
        if (next !== viewport) setViewport(next);
    }, [revealNodeId, blueprint.nodes, viewport, boundsOf, setViewport]);
    
    const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
    const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
    // Graph as it was when the current node drag began; recorded once on release if the node moved.
    const dragStartGraph = useRef<{ snapshot: LogicGraphSnapshot; moved: boolean } | null>(null);

    const [connectingPin, setConnectingPin] = useState<{ nodeId: string, pin: LogicPin, x: number, y: number } | null>(null);
    const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
    const [wireFeedback, setWireFeedback] = useState('');

    // Store calculated pin offsets. Note: These are now sent immediately by the node on mount via effect.
    // Because they are deterministic math, they are stable.
    const pinLayouts = useRef<Record<string, { x: number, y: number }>>({});
    const [tick, setTick] = useState(0); 

    const handleRegisterLayout = useCallback((_nodeId: string, _width: number, _height: number, pinOffsets: Record<string, { x: number, y: number }>) => {
        let hasChanges = false;
        
        Object.entries(pinOffsets).forEach(([pinId, offset]) => {
            const current = pinLayouts.current[pinId];
            if (!current || current.x !== offset.x || current.y !== offset.y) {
                pinLayouts.current[pinId] = offset;
                hasChanges = true;
            }
        });

        if (hasChanges) {
            setTick(t => t + 1);
        }
    }, []);

    const getCanvasCoords = (clientX: number, clientY: number) => {
        if (!canvasRef.current) return { x: 0, y: 0 };
        const rect = canvasRef.current.getBoundingClientRect();
        return {
            x: (clientX - rect.left - viewport.x) / viewport.scale,
            y: (clientY - rect.top - viewport.y) / viewport.scale
        };
    };

    // One pointer owns a pan or node drag at a time; every way it can end goes through finishGesture.
    const gesturePointer = useRef<{ id: number; target: Element } | null>(null);
    const claimPointer = (e: React.PointerEvent) => {
        const target = e.target as Element;
        gesturePointer.current = { id: e.pointerId, target };
        target.setPointerCapture?.(e.pointerId);
    };

    const handleCanvasDown = (e: React.PointerEvent) => {
        if (gesturePointer.current) return;
        if (e.button === 0 || e.button === 1) { 
            beginPan();
            claimPointer(e);
            onSelectNode(null); 
        }
    };

    const handleNodeDragStart = (e: React.PointerEvent, nodeId: string, nodeX: number, nodeY: number) => {
        e.stopPropagation();
        e.preventDefault();
        if (gesturePointer.current) return;
        onSelectNode(nodeId);
        
        const coords = getCanvasCoords(e.clientX, e.clientY);
        setDraggingNodeId(nodeId);
        setDragOffset({ x: coords.x - nodeX, y: coords.y - nodeY });
        dragStartGraph.current = { snapshot: { nodes: blueprint.nodes, connections: blueprint.connections, variables: blueprint.variables }, moved: false };
        claimPointer(e);
    };

    const handlePinDown = (e: React.PointerEvent, nodeId: string, pin: LogicPin) => {
        e.stopPropagation();
        e.preventDefault();
        
        setWireFeedback('');
        // Calculate Absolute Pin Position immediately
        const node = blueprint.nodes.find(n => n.id === nodeId);
        const pinOffset = pinLayouts.current[pin.id];
        
        if (node && pinOffset) {
            const absX = node.position.x + pinOffset.x;
            const absY = node.position.y + pinOffset.y;
            
            setConnectingPin({ nodeId, pin, x: absX, y: absY });
            setMousePos({ x: absX, y: absY });
        }
    };

    const handlePinUp = (e: React.PointerEvent, targetNodeId: string, targetPin: LogicPin) => {
        e.stopPropagation();
        if (connectingPin) {
            /**
             * ---------------------------------------------------------------------------
             * CRITICAL: CONNECTION CREATION LOGIC
             * ---------------------------------------------------------------------------
             * Validates and creates a new LogicConnection object when a user releases
             * a drag on a target pin.
             * 
             * RULES:
             * 1. Cannot connect to self (Node A -> Node A).
             * 2. Cannot connect Input to Input or Output to Output.
             * 3. Types must be compatible (areTypesCompatible).
             * 
             * ---------------------------------------------------------------------------
             * WARNING: DO NOT CHANGE THIS LOGIC. EVER.
             * ---------------------------------------------------------------------------
             * Relaxing these constraints will corrupt the execution graph and crash the runtime.
             * 
             * ZERO CHANGES ARE PERMITTED TO THIS VALIDATION FLOW.
             * ---------------------------------------------------------------------------
             */
            // The same validation powers both the destination affordance and the commit guard.
            const rejection = logicWireRejection(connectingPin.nodeId, connectingPin.pin, targetNodeId, targetPin);
            if (!rejection) {
                // Disconnect existing input connection (inputs only accept 1 wire)
                let newConnections = [...blueprint.connections];
                const inputPinId = connectingPin.pin.direction === 'Input' ? connectingPin.pin.id : targetPin.id;
                newConnections = newConnections.filter(c => c.toPinId !== inputPinId);

                // Create LogicConnection
                const sourceIsFrom = connectingPin.pin.direction === 'Output';
                const newConn: LogicConnection = {
                    id: crypto.randomUUID(),
                    fromNodeId: sourceIsFrom ? connectingPin.nodeId : targetNodeId,
                    fromPinId: sourceIsFrom ? connectingPin.pin.id : targetPin.id,
                    toNodeId: sourceIsFrom ? targetNodeId : connectingPin.nodeId,
                    toPinId: sourceIsFrom ? targetPin.id : connectingPin.pin.id
                };
                
                recordHistory?.();
                updateBlueprint({ connections: [...newConnections, newConn] });
                setWireFeedback('');
            } else {
                setWireFeedback(rejection);
            }
            setConnectingPin(null);
        }
    };

    const handleNodeUpdate = (id: string, data: any) => {
        recordHistory?.(undefined, `canvas:${id}:${Object.keys(data).sort().join(',')}`);
        const updatedNodes = blueprint.nodes.map(n => {
            if (n.id === id) {
                const { name, ...restData } = data;
                return { 
                    ...n, 
                    name: name || n.name,
                    data: { ...(n.data || {}), ...restData } 
                };
            }
            return n;
        });
        updateBlueprint({ nodes: updatedNodes });
    };

    const handlePointerMove = (e: React.PointerEvent) => {
        // Another pointer never steers a gesture it did not start.
        if (gesturePointer.current && e.pointerId !== gesturePointer.current.id) return;
        const coords = getCanvasCoords(e.clientX, e.clientY);
        setMousePos(coords);

        if (isPanning) {
            updatePan(e.movementX, e.movementY);
        } else if (draggingNodeId) {
            const rawX = coords.x - dragOffset.x;
            const rawY = coords.y - dragOffset.y;
            // Snap to 20px grid
            const newX = Math.round(rawX / 20) * 20;
            const newY = Math.round(rawY / 20) * 20;
            
            const dragged = blueprint.nodes.find(n => n.id === draggingNodeId);
            if (!dragged || (dragged.position.x === newX && dragged.position.y === newY)) return;
            if (dragStartGraph.current) dragStartGraph.current.moved = true;
            const updatedNodes = blueprint.nodes.map(n => 
                n.id === draggingNodeId ? { ...n, position: { x: newX, y: newY } } : n
            );
            updateBlueprint({ nodes: updatedNodes });
        }
    };

    /**
     * Ends the pan, node drag or wire preview under way, once, however it ends: released, cancelled
     * by the system, capture lost or the canvas going away keep a moved node where it is, as one undo
     * step; Escape puts it back, leaving nothing to record. A wire never connects unless released on a pin.
     */
    const finishGesture = (revert = false) => {
        const drag = dragStartGraph.current;
        dragStartGraph.current = null;
        if (drag?.moved) {
            if (revert) updateBlueprint({ nodes: drag.snapshot.nodes });
            else recordHistory?.(drag.snapshot);
        }
        endPan();
        setDraggingNodeId(null);
        setConnectingPin(null);
        const owner = gesturePointer.current;
        gesturePointer.current = null;
        try {
            if (owner?.target.hasPointerCapture?.(owner.id)) owner.target.releasePointerCapture(owner.id);
        } catch { /* The element may already be gone. */ }
    };
    const latestFinish = useRef(finishGesture);
    latestFinish.current = finishGesture;
    useEffect(() => () => latestFinish.current(), []);
    useEffect(() => {
        if (!draggingNodeId && !isPanning && !connectingPin) return undefined;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            latestFinish.current(true);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [draggingNodeId, isPanning, connectingPin]);

    const handlePointerUp = (e: React.PointerEvent) => {
        if (gesturePointer.current && e.pointerId !== gesturePointer.current.id) return;
        finishGesture();
    };

    // --- CONNECTION RENDERING ---
    const connectionData = useMemo(() => {
        /**
         * ---------------------------------------------------------------------------
         * CRITICAL: CONNECTION RENDERING LOGIC
         * ---------------------------------------------------------------------------
         * This memoized calculation determines the start (x1, y1) and end (x2, y2) 
         * points for every wire in the blueprint.
         * 
         * HOW IT WORKS:
         * 1. Iterates over `blueprint.connections`.
         * 2. Lookups source (From) and target (To) Nodes.
         * 3. Retrieves the precise pin offsets calculated in LogicNode.tsx (`pinLayouts.current`).
         * 4. Combines Node Position + Pin Offset to get absolute canvas coordinates.
         * 
         * ---------------------------------------------------------------------------
         * WARNING: DO NOT CHANGE THIS LOGIC. EVER.
         * ---------------------------------------------------------------------------
         * Any modification to how these coordinates are derived will cause wires to 
         * detach visually from nodes, rendering the graph unusable. The stability of 
         * this system depends on the exact correlation with LogicNode.tsx.
         * 
         * ZERO CHANGES ARE PERMITTED TO THE MATH BELOW.
         * THIS IS EXTREMELY VITAL FOR VISUAL CONSISTENCY.
         * ---------------------------------------------------------------------------
         */
        return blueprint.connections.map(conn => {
            const fromNode = blueprint.nodes.find(n => n.id === conn.fromNodeId);
            const toNode = blueprint.nodes.find(n => n.id === conn.toNodeId);
            const fromOffset = pinLayouts.current[conn.fromPinId];
            const toOffset = pinLayouts.current[conn.toPinId];

            if (!fromNode || !toNode || !fromOffset || !toOffset) return null;

            // Determine color from pin type
            const pin = fromNode.outputs.find(p => p.id === conn.fromPinId);
            const isExec = pin?.dataType === 'Exec';
            const color = pin ? PIN_COLORS[pin.dataType] : '#fff';

            return {
                id: conn.id,
                x1: fromNode.position.x + fromOffset.x,
                y1: fromNode.position.y + fromOffset.y,
                x2: toNode.position.x + toOffset.x,
                y2: toNode.position.y + toOffset.y,
                color,
                isExec
            };
        }).filter(Boolean);
    }, [blueprint.connections, blueprint.nodes, tick]);

    return (
        <div 
            className="flex-1 relative overflow-hidden bg-well cursor-grab active:cursor-grabbing"
            ref={canvasRef}
            onWheel={(e) => handleWheel(e, canvasRef.current)}
            onPointerDown={handleCanvasDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onLostPointerCapture={handlePointerUp}
        >
            <div role="status" aria-live="polite" className="absolute left-4 top-4 right-16 z-30 pointer-events-none">
                {(connectingPin || wireFeedback) && <div className="inline-block rounded border border-gray-600 bg-gray-950 px-3 py-2 text-xs text-gray-100 shadow-md">
                    {connectingPin ? 'Connecting ' + connectingPin.pin.name + ' (' + connectingPin.pin.dataType + '): highlighted pins accept the wire; crossed-out pins do not.' : wireFeedback}
                </div>}
            </div>
            <div className="absolute top-4 right-4 z-30">
                <button onClick={resetViewport} className="p-2 bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-700 shadow-md">
                    <SearchIcon size={14} />
                </button>
            </div>

            <div 
                className="absolute inset-0 w-full h-full origin-top-left"
                style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})` }}
            >
                {/* Grid Background */}
                <div 
                    className="absolute inset-[-200%] w-[500%] h-[500%] opacity-20 pointer-events-none" 
                    style={{ 
                        backgroundImage: 'linear-gradient(#333 1px, transparent 1px), linear-gradient(90deg, #333 1px, transparent 1px)', 
                        backgroundSize: '20px 20px',
                        left: -1000, top: -1000 
                    }}
                />
                <div 
                    className="absolute inset-[-200%] w-[500%] h-[500%] opacity-20 pointer-events-none" 
                    style={{ 
                        backgroundImage: 'linear-gradient(#444 1px, transparent 1px), linear-gradient(90deg, #444 1px, transparent 1px)', 
                        backgroundSize: '100px 100px',
                        left: -1000, top: -1000 
                    }}
                />

                {/* Nodes Layer */}
                {blueprint.nodes.map(node => (
                    <LogicNodeComponent 
                        key={node.id}
                        node={node}
                        isSelected={selectedNodeId === node.id}
                        onPointerDown={(e) => handleNodeDragStart(e, node.id, node.position.x, node.position.y)}
                        onPinMouseDown={(e, pin) => handlePinDown(e, node.id, pin)}
                        onPinMouseUp={(e, pin) => handlePinUp(e, node.id, pin)}
                        levelObjects={levelObjects}
                        onNodeUpdate={handleNodeUpdate}
                        onRegisterLayout={handleRegisterLayout}
                        wireSource={connectingPin}
                        pinRejection={pin => connectingPin ? logicWireRejection(connectingPin.nodeId, connectingPin.pin, node.id, pin) : null}
                    />
                ))}

                {/* Connections Layer (Direct SVG) */}
                <svg className="absolute top-0 left-0 w-[50000px] h-[50000px] pointer-events-none z-0 overflow-visible">
                    {connectionData.map(conn => conn && (
                        <LogicConnectionComponent 
                            key={conn.id} 
                            x1={conn.x1}
                            y1={conn.y1}
                            x2={conn.x2}
                            y2={conn.y2}
                            color={conn.color}
                            thickness={conn.isExec ? 3 : 2}
                        />
                    ))}
                    
                    {connectingPin && (
                        <LogicConnectionComponent
                            x1={connectingPin.x}
                            y1={connectingPin.y}
                            x2={mousePos.x}
                            y2={mousePos.y}
                            color={connectingPin.pin.dataType === 'Exec' ? '#ffffff' : '#ef4444'} // Default red or white while dragging
                            isTemporary={true}
                        />
                    )}
                </svg>
            </div>
        </div>
    );
};

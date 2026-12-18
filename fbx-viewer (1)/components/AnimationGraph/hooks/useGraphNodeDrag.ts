import React, { useState, useCallback, useRef } from 'react';
import { AnimationGraphData } from '../../../types';
import { getGraphCoordinates } from '../utils/graphMath';

interface DragState {
    nodeId: string | null;
    offset: { x: number; y: number };
}

export const useGraphNodeDrag = (
    graph: AnimationGraphData,
    modelId: string,
    updateGraph: (modelId: string, data: Partial<AnimationGraphData>) => void,
    viewport: { x: number; y: number; scale: number },
    onSelectNode: (id: string | null) => void,
    onMoveEnd?: (before: AnimationGraphData) => void
) => {
    const [dragState, setDragState] = useState<DragState>({ nodeId: null, offset: { x: 0, y: 0 } });
    // Graph as it was when the drag began; committed to history once, when the move ends.
    const dragOrigin = useRef<{ before: AnimationGraphData; moved: boolean } | null>(null);

    const startDrag = useCallback((e: React.PointerEvent, nodeId: string, nodeX: number, nodeY: number, container: HTMLDivElement | null) => {
        e.stopPropagation();
        e.preventDefault();

        onSelectNode(nodeId);

        const mousePos = getGraphCoordinates(e.clientX, e.clientY, viewport, container);
        dragOrigin.current = { before: graph, moved: false };
        setDragState({
            nodeId,
            offset: { x: mousePos.x - nodeX, y: mousePos.y - nodeY }
        });
    }, [graph, onSelectNode, viewport]);

    const updateDrag = useCallback((e: React.PointerEvent, container: HTMLDivElement | null) => {
        if (!dragState.nodeId || !container) return;

        const mousePos = getGraphCoordinates(e.clientX, e.clientY, viewport, container);
        const newX = mousePos.x - dragState.offset.x;
        const newY = mousePos.y - dragState.offset.y;

        const updatedStates = graph.states.map(s =>
            s.id === dragState.nodeId ? { ...s, position: { x: newX, y: newY } } : s
        );

        if (dragOrigin.current) dragOrigin.current.moved = true;
        updateGraph(modelId, { states: updatedStates });
    }, [dragState, graph.states, modelId, updateGraph, viewport]);

    /**
     * Ends the drag once, however it ends. A moved node stays where it is as one undo step, unless
     * ``revert`` (Escape) puts it back, which leaves nothing to record. The canvas owns the pointer.
     */
    const endDrag = useCallback((revert = false) => {
        setDragState(current => (current.nodeId ? { nodeId: null, offset: { x: 0, y: 0 } } : current));
        const origin = dragOrigin.current;
        dragOrigin.current = null;
        if (!origin?.moved) return;
        if (revert) updateGraph(modelId, { states: origin.before.states });
        else onMoveEnd?.(origin.before);
    }, [modelId, onMoveEnd, updateGraph]);

    return {
        draggingNodeId: dragState.nodeId,
        startDrag,
        updateDrag,
        endDrag
    };
};

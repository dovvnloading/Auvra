import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clampHUDPosition, HUD_REFERENCE_SIZE, HUDLayout, HUDElement, normalizeHUDLayout } from './types';
import { HUDRenderer } from './HUDRenderer';
import type { HUDDocumentData } from '../../runtime/types';

interface HUDCanvasProps {
    elements: HUDElement[];
    selectedId: string | null;
    onSelect: (id: string | null) => void;
    onUpdate: (id: string, updates: Partial<HUDElement>) => void;
    layout?: HUDLayout;
    onScaleChange?: (scale: number) => void;
    /** Fired once when an element drag begins, before any `onUpdate` from that drag. */
    onDragStart?: (id: string) => void;
    /** Fired once when an element drag or resize ends: released, cancelled, capture lost or the canvas gone. */
    onDragEnd?: (id: string) => void;
    /** Elements a proposal under review would change or remove: shown as such, and not to be dragged. */
    proposed?: { changed: ReadonlySet<string>; removed: ReadonlySet<string> } | null;
}

/** A corner of an element's box, dragged to resize it. */
export type HUDCorner = 'nw' | 'ne' | 'sw' | 'se';
const CORNERS: readonly HUDCorner[] = ['nw', 'ne', 'sw', 'se'];
const CORNER_LABEL: Record<HUDCorner, string> = { nw: 'top-left', ne: 'top-right', sw: 'bottom-left', se: 'bottom-right' };
/** The smallest an element can be resized to, in logical pixels. */
export const HUD_MIN_SIZE = 10;
const SNAP = 10;
const snap = (value: number) => Math.round(value / SNAP) * SNAP;

type Rect = { position: HUDElement['position']; size: HUDElement['size'] };

/**
 * The box an element gets when ``corner`` is dragged to ``point`` (logical coordinates): the opposite
 * corner stays put, edges snap to the 10px grid, and the box keeps a minimum size inside the layout.
 */
export const resizeHUDRect = (start: Rect, corner: HUDCorner, point: { x: number; y: number }, layout: HUDLayout): Rect => {
    const left = start.position.x;
    const top = start.position.y;
    const right = left + start.size.width;
    const bottom = top + start.size.height;
    const clampX = (x: number) => Math.min(layout.width, Math.max(0, x));
    const clampY = (y: number) => Math.min(layout.height, Math.max(0, y));
    let x0 = left;
    let x1 = right;
    let y0 = top;
    let y1 = bottom;
    if (corner === 'nw' || corner === 'sw') x0 = Math.min(clampX(snap(point.x)), right - HUD_MIN_SIZE);
    else x1 = Math.max(clampX(snap(point.x)), left + HUD_MIN_SIZE);
    if (corner === 'nw' || corner === 'ne') y0 = Math.min(clampY(snap(point.y)), bottom - HUD_MIN_SIZE);
    else y1 = Math.max(clampY(snap(point.y)), top + HUD_MIN_SIZE);
    return { position: { x: x0, y: y0 }, size: { width: x1 - x0, height: y1 - y0 } };
};

const CURSOR: Record<HUDCorner, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

/** One drag at a time, owned by the pointer that started it. */
interface Gesture {
    pointerId: number;
    id: string;
    corner: HUDCorner | null;
    offset: { x: number; y: number };
    start: Rect;
    target: Element;
}

export const HUDCanvas: React.FC<HUDCanvasProps> = ({ elements, selectedId, onSelect, onUpdate, layout, onScaleChange, onDragStart, onDragEnd, proposed }) => {
    const canvasRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const normalizedLayout = useMemo(() => normalizeHUDLayout(layout || HUD_REFERENCE_SIZE), [layout]);
    const hudDocument = useMemo<HUDDocumentData>(() => ({ id: 'hud-editor', elements, layout: normalizedLayout }), [elements, normalizedLayout]);
    const [scale, setScale] = useState(1);
    // The live gesture is a ref so every way of ending it sees the same one, once.
    const gesture = useRef<Gesture | null>(null);
    const [dragging, setDragging] = useState<{ id: string; corner: HUDCorner | null } | null>(null);
    const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
    const latest = useRef({ onUpdate, onDragEnd });
    latest.current = { onUpdate, onDragEnd };

    // HUDRenderer owns the letterboxed stage layout; the editor only needs its scale.
    const handleScaleChange = useCallback((next: number) => {
        setScale(next);
        onScaleChange?.(next);
    }, [onScaleChange]);

    /**
     * Ends the gesture exactly once, however it ends. Released, cancelled by the system, capture lost
     * or the canvas going away all keep the element where the gesture left it, recorded as one undo
     * step; Escape puts it back as it was, which leaves nothing to record.
     */
    const endGesture = useCallback((revert = false) => {
        const ending = gesture.current;
        if (!ending) return;
        gesture.current = null;
        setDragging(null);
        if (revert) latest.current.onUpdate(ending.id, { position: ending.start.position, size: ending.start.size });
        try {
            if (ending.target.hasPointerCapture?.(ending.pointerId)) ending.target.releasePointerCapture(ending.pointerId);
        } catch { /* The element may already be gone. */ }
        latest.current.onDragEnd?.(ending.id);
    }, []);

    useEffect(() => {
        if (!dragging) return undefined;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            endGesture(true);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [dragging, endGesture]);
    // A canvas going away (another document, another tab) ends its gesture rather than leaving it live.
    useEffect(() => () => endGesture(), [endGesture]);

    const toLogicalPoint = useCallback((e: { clientX: number; clientY: number }) => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect || scale <= 0) return { x: 0, y: 0 };
        return {
            x: (e.clientX - rect.left) / scale,
            y: (e.clientY - rect.top) / scale,
        };
    }, [scale]);

    const canManipulate = (element: HUDElement) =>
        !element.isLocked && !proposed?.changed.has(element.id) && !proposed?.removed.has(element.id);

    const beginGesture = (e: React.PointerEvent, element: HUDElement, position: HUDElement['position'], corner: HUDCorner | null) => {
        if (!canManipulate(element) || e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        // A second pointer never takes over a gesture already under way.
        if (gesture.current) return;

        onSelect(element.id);
        const point = toLogicalPoint(e);
        const target = e.currentTarget as Element;
        gesture.current = {
            pointerId: e.pointerId,
            id: element.id,
            corner,
            // The offset is in logical document coordinates, not screen pixels.
            offset: { x: point.x - position.x, y: point.y - position.y },
            start: { position: { ...position }, size: { ...element.size } },
            target,
        };
        setDragging({ id: element.id, corner });
        target.setPointerCapture?.(e.pointerId);
        onDragStart?.(element.id);
    };

    const handlePointerMove = (e: React.PointerEvent) => {
        if (!canvasRef.current) return;
        const point = toLogicalPoint(e);
        // The overlay reports the same logical coordinates persisted in the HUD document.
        setMousePos({ x: Math.round(point.x), y: Math.round(point.y) });

        const active = gesture.current;
        if (!active || e.pointerId !== active.pointerId) return;
        const element = elements.find((candidate) => candidate.id === active.id);
        if (!element) return;

        if (active.corner) {
            onUpdate(active.id, resizeHUDRect(active.start, active.corner, point, normalizedLayout));
            return;
        }
        // Snap and clamp in logical document coordinates.
        const position = clampHUDPosition({ x: snap(point.x - active.offset.x), y: snap(point.y - active.offset.y) }, element.size, normalizedLayout);
        onUpdate(active.id, { position });
    };

    const handlePointerEnd = (e: React.PointerEvent) => {
        if (gesture.current && e.pointerId === gesture.current.pointerId) endGesture();
    };

    const handleCanvasClick = (e: React.MouseEvent) => {
        // Deselect if clicked on empty canvas or stage, never on an element.
        if (!(e.target as Element).closest?.('[data-hud-element]')) {
            onSelect(null);
        }
    };

    const markScale = Math.max(scale, 0.05);

    const renderElement = (el: HUDElement, position: HUDElement['position'], content: React.ReactNode) => {
        const isSelected = selectedId === el.id;
        const proposedChange = proposed?.changed.has(el.id);
        const proposedRemoval = proposed?.removed.has(el.id);
        return (
            <div
                data-hud-element={el.id}
                onPointerDown={(e) => beginGesture(e, el, position, null)}
                style={{
                    position: 'absolute',
                    left: position.x,
                    top: position.y,
                    width: el.size.width,
                    height: el.size.height,
                    cursor: dragging?.id === el.id ? (dragging.corner ? CURSOR[dragging.corner] : 'grabbing') : (canManipulate(el) ? 'grab' : 'default'),
                    zIndex: el.zIndex,
                    transform: 'translate(0, 0)', // GPU handling
                }}
                className={`
                    group transition-shadow duration-75
                    ${isSelected ? 'ring-2 ring-blue-500 z-50' : 'hover:ring-1 hover:ring-white/30'}
                `}
            >
                {/* Corner handles resize; the rest of the box moves. Kept a steady size on screen at any zoom. */}
                {isSelected && canManipulate(el) && CORNERS.map((corner) => {
                    const handle = 10 / markScale;
                    const visible = 8 / markScale;
                    return (
                        <div
                            key={corner}
                            data-hud-resize={corner}
                            aria-hidden
                            title={`Drag to resize from the ${CORNER_LABEL[corner]} corner`}
                            onPointerDown={(e) => beginGesture(e, el, position, corner)}
                            className="absolute z-10 flex items-center justify-center"
                            style={{
                                width: handle * 1.6,
                                height: handle * 1.6,
                                top: corner[0] === 'n' ? -handle * 0.8 : undefined,
                                bottom: corner[0] === 's' ? -handle * 0.8 : undefined,
                                left: corner[1] === 'w' ? -handle * 0.8 : undefined,
                                right: corner[1] === 'e' ? -handle * 0.8 : undefined,
                                cursor: CURSOR[corner],
                            }}
                        >
                            <span className="block rounded-sm bg-blue-500 ring-1 ring-white/70" style={{ width: visible, height: visible }} />
                        </div>
                    );
                })}

                {/* Component Render */}
                <div className={`w-full h-full overflow-hidden ${proposedRemoval ? 'opacity-40' : ''}`}>
                    {content}
                </div>

                {(proposedChange || proposedRemoval) && (
                    <>
                        <div
                            className={`pointer-events-none absolute border-dashed ${proposedRemoval ? 'border-bad' : 'border-accent'}`}
                            style={{ inset: -3 / markScale, borderWidth: 1.5 / markScale }}
                        />
                        <div
                            className={`pointer-events-none absolute left-0 whitespace-nowrap rounded-sm ${proposedRemoval ? 'bg-bad text-ground' : 'bg-accent text-accent-ink'}`}
                            style={{ top: -22 / markScale, fontSize: 11 / markScale, lineHeight: `${16 / markScale}px`, paddingInline: 4 / markScale }}
                        >
                            {proposedRemoval ? 'To remove' : 'Proposed'}: {el.name}
                        </div>
                    </>
                )}

                {/* Label on Hover */}
                <div className="absolute -top-5 left-0 bg-blue-600 text-accent-ink text-2xs px-1 rounded opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity">
                    {el.name}
                </div>
            </div>
        );
    };

    return (
        <div 
            ref={canvasRef}
            className="flex-1 bg-well relative overflow-hidden select-none"
            onClick={handleCanvasClick}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            style={{ 
                backgroundImage: 'radial-gradient(#333 1px, transparent 1px), radial-gradient(#222 1px, transparent 1px)',
                backgroundSize: '20px 20px, 100px 100px',
                backgroundPosition: '0 0, 0 0'
            }}
        >
            {/* Coordinates Overlay */}
            <div className="absolute top-4 right-4 bg-black/60 px-2 py-1 rounded text-2xs font-mono text-gray-400 border border-white/10 pointer-events-none z-[100]">
                X: {mousePos.x} Y: {mousePos.y}
            </div>

            <HUDRenderer
                document={hudDocument}
                stageRef={stageRef}
                stageClassName="bg-well"
                onScaleChange={handleScaleChange}
                renderElement={renderElement}
                stageChildren={<>
                    {/* Viewport safe zone in logical document coordinates. */}
                    <div className="absolute inset-8 pointer-events-none border-2 border-blue-500/20" />
                    <div className="absolute top-9 left-9 text-2xs text-blue-500/50 font-mono pointer-events-none">Viewport safe zone</div>
                </>}
            />
        </div>
    );
};

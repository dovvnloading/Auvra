import type { LogicPin, PinDataType } from '../../types';

export interface LogicViewport { x: number; y: number; scale: number }
export interface LogicSize { width: number; height: number }
export interface LogicRect extends LogicSize { x: number; y: number }

const GRID = 20;
const GAP = 20;
const MARGIN = 16;
const snapUp = (value: number) => Math.ceil(value / GRID) * GRID;

const overlaps = (a: LogicRect, b: LogicRect) =>
    a.x < b.x + b.width + GAP && a.x + a.width + GAP > b.x &&
    a.y < b.y + b.height + GAP && a.y + a.height + GAP > b.y;

/** Search grid slots inside the visible graph first, then cascade just below occupied slots. */
export function findLogicNodePosition(view: LogicViewport, area: LogicSize, size: LogicSize, occupied: readonly LogicRect[]) {
    const left = snapUp((MARGIN - view.x) / view.scale);
    const top = snapUp((MARGIN - view.y) / view.scale);
    const right = (area.width - MARGIN - view.x) / view.scale;
    const bottom = (area.height - MARGIN - view.y) / view.scale;
    const maxX = Math.max(left, right - size.width);
    const maxY = Math.max(top, bottom - size.height);
    const stepX = snapUp(size.width + GAP);
    const stepY = snapUp(size.height + GAP);

    for (let y = top; y <= maxY; y += stepY) {
        for (let x = left; x <= maxX; x += stepX) {
            if (!occupied.some(rect => overlaps({ x, y, width: size.width, height: size.height }, rect))) return { x, y };
        }
    }

    // A crowded or very small viewport cannot fit every node. Keep the same column and
    // skip only the blockers we encounter; the canvas will pan just enough to reveal it.
    let y = top;
    for (;;) {
        const blockers = occupied.filter(rect => overlaps({ x: left, y, width: size.width, height: size.height }, rect));
        if (blockers.length === 0) return { x: left, y };
        y = snapUp(blockers.reduce((bottom, rect) => Math.max(bottom, rect.y + rect.height + GAP), y));
    }
}

/** Keep zoom and existing framing unless the new node would be clipped. */
export function revealLogicNode(view: LogicViewport, area: LogicSize, node: LogicRect): LogicViewport {
    const axis = (offset: number, start: number, size: number, extent: number) => {
        const leading = start * view.scale + offset;
        const trailing = leading + size * view.scale;
        if (size * view.scale > extent - 2 * MARGIN || leading < MARGIN) return MARGIN - start * view.scale;
        if (trailing > extent - MARGIN) return extent - MARGIN - (start + size) * view.scale;
        return offset;
    };
    const x = axis(view.x, node.x, node.width, area.width);
    const y = axis(view.y, node.y, node.height, area.height);
    return x === view.x && y === view.y ? view : { ...view, x, y };
}

/** Keep the existing Level Blueprint compatibility semantics, including coercible String/Object pins. */
export function areLogicPinTypesCompatible(a: PinDataType, b: PinDataType): boolean {
    return a === b ||
        (a === 'Float' && b === 'Integer') || (a === 'Integer' && b === 'Float') ||
        a === 'String' || b === 'String' || a === 'Object' || b === 'Object';
}

export function logicWireRejection(sourceNodeId: string, source: LogicPin, targetNodeId: string, target: LogicPin): string | null {
    if (sourceNodeId === targetNodeId) return 'Cannot connect pins on the same node.';
    if (source.direction === target.direction) return 'Connect an output to an input, not two ' + source.direction.toLowerCase() + 's.';
    if (!areLogicPinTypesCompatible(source.dataType, target.dataType)) return 'Incompatible pin types: ' + source.dataType + ' and ' + target.dataType + '.';
    return null;
}

export const logicPinLabel = (pin: LogicPin) => pin.name + ' (' + pin.direction + ', ' + pin.dataType + ')';

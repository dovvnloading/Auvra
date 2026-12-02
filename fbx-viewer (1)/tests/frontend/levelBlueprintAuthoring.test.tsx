import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { findLogicNodePosition, revealLogicNode, areLogicPinTypesCompatible, logicWireRejection } from '../../components/LevelBlueprint/authoring';
import { LogicCanvas } from '../../components/LevelBlueprint/LogicCanvas';
import { LogicPalette, type LogicPaletteEntry } from '../../components/LevelBlueprint/LogicPalette';
import type { LevelBlueprintData, LogicNode, LogicPin, PinDataType } from '../../types';

const size = { width: 200, height: 100 };
const area = { width: 800, height: 500 };

describe('Level Blueprint node placement', () => {
    it.each([0.5, 1, 2])('uses the panned viewport at zoom %s and avoids repeated overlap', scale => {
        const view = { x: -900, y: 180, scale };
        const occupied: Array<{ x: number; y: number; width: number; height: number }> = [];
        for (let i = 0; i < 3; i++) {
            const position = findLogicNodePosition(view, area, size, occupied);
            const rect = { ...position, ...size };
            expect(rect.x * scale + view.x).toBeGreaterThanOrEqual(16);
            expect(rect.y * scale + view.y).toBeGreaterThanOrEqual(16);
            expect(occupied.every(other => rect.x >= other.x + other.width + 20 || rect.x + rect.width + 20 <= other.x ||
                rect.y >= other.y + other.height + 20 || rect.y + rect.height + 20 <= other.y)).toBe(true);
            occupied.push(rect);
        }
    });

    it('finds a free cascade when the visible area is full and pans only as needed', () => {
        const view = { x: 0, y: 0, scale: 1 };
        const small = { width: 250, height: 150 };
        const first = { ...findLogicNodePosition(view, small, size, []), ...size };
        const second = { ...findLogicNodePosition(view, small, size, [first]), ...size };
        expect(second.y).toBeGreaterThanOrEqual(first.y + first.height + 20);
        expect(revealLogicNode(view, small, first)).toBe(view);
        const revealed = revealLogicNode(view, small, second);
        expect(revealed.x).toBe(view.x);
        expect(revealed.scale).toBe(1);
        expect(second.y + second.height + revealed.y).toBeLessThanOrEqual(small.height - 16);
    });
});

describe('Level Blueprint palette', () => {
    const makeEntries = (): LogicPaletteEntry[] => [
        { id: 'BeginPlay', label: 'Event BeginPlay', category: 'Events', keywords: ['start'], add: vi.fn() },
        { id: 'Raycast', label: 'Raycast', category: 'Actors', description: 'Cast a ray to find a hit', add: vi.fn() },
        { id: 'v-get', label: 'Get Health', category: 'Entity Variables', context: 'Player · Hero · Float', keywords: ['getter', 'Player', 'Hero', 'Float'], add: vi.fn() },
        { id: 'v-set', label: 'Set Health', category: 'Entity Variables', context: 'Player · Hero · Float', keywords: ['setter', 'Player', 'Hero', 'Float'], add: vi.fn() },
    ];

    it('uses registry metadata, shows context and invokes the exact filtered action', () => {
        const entries = makeEntries();
        render(<LogicPalette entries={entries} />);
        const search = screen.getByRole('searchbox', { name: 'Find logic nodes' });
        expect(screen.getByText('Events')).toBeInTheDocument();
        fireEvent.change(search, { target: { value: 'raycast' } });
        expect(screen.getByRole('button', { name: /Raycast/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /BeginPlay/ })).not.toBeInTheDocument();
        fireEvent.keyDown(search, { key: 'Enter' });
        expect(entries[1].add).toHaveBeenCalledTimes(1);
        fireEvent.change(search, { target: { value: 'hero setter' } });
        const set = screen.getByRole('button', { name: /Set Health.*Player.*Hero/ });
        expect(screen.queryByRole('button', { name: /Get Health/ })).not.toBeInTheDocument();
        fireEvent.keyDown(search, { key: 'ArrowDown' });
        expect(set).toHaveFocus();
        fireEvent.click(set);
        expect(entries[3].add).toHaveBeenCalledTimes(1);
        expect(entries[2].add).not.toHaveBeenCalled();
    });

    it('offers a no-results state and restores the grouped palette on clear', () => {
        render(<LogicPalette entries={makeEntries()} />);
        const search = screen.getByRole('searchbox');
        fireEvent.change(search, { target: { value: 'xyzzyq' } });
        expect(screen.getByRole('status')).toHaveTextContent('No nodes match');
        fireEvent.click(screen.getByRole('button', { name: 'Clear node search' }));
        expect(search).toHaveFocus();
        expect(within(screen.getByRole('group', { name: 'Logic nodes' })).getAllByRole('button')).toHaveLength(4);
    });
});

const pin = (id: string, name: string, dataType: PinDataType, direction: LogicPin['direction']): LogicPin => ({ id, name, dataType, direction });
const makeNode = (id: string, inputs: LogicPin[], outputs: LogicPin[]): LogicNode => ({
    id, type: 'Event', name: id, position: { x: 0, y: 0 }, inputs, outputs,
});
const floatOut = pin('out', 'Number out', 'Float', 'Output');
const boolIn = pin('bool', 'Bool in', 'Boolean', 'Input');
const intIn = pin('int', 'Integer in', 'Integer', 'Input');
const otherOut = pin('other', 'Other out', 'Float', 'Output');
const selfIn = pin('self', 'Self in', 'Float', 'Input');

describe('Level Blueprint wire feedback', () => {
    it('preserves every existing type-pair rule and prioritizes same-node and direction errors', () => {
        const types: PinDataType[] = ['Exec', 'Boolean', 'Float', 'Integer', 'String', 'Object'];
        for (const a of types) for (const b of types) {
            const expected = a === b || ['String', 'Object'].includes(a) || ['String', 'Object'].includes(b) ||
                (a === 'Float' && b === 'Integer') || (a === 'Integer' && b === 'Float');
            expect(areLogicPinTypesCompatible(a, b)).toBe(expected);
        }
        expect(logicWireRejection('one', floatOut, 'one', selfIn)).toMatch(/same node/);
        expect(logicWireRejection('one', floatOut, 'two', otherOut)).toMatch(/output to an input/);
        expect(logicWireRejection('one', floatOut, 'two', boolIn)).toMatch(/Float and Boolean/);
        expect(logicWireRejection('one', floatOut, 'two', intIn)).toBeNull();
    });

    it('shows compatible destinations, rejects without history, and replaces only the occupied input on success', () => {
        const updateBlueprint = vi.fn();
        const recordHistory = vi.fn();
        const old = { id: 'old', fromNodeId: 'third', fromPinId: otherOut.id, toNodeId: 'target', toPinId: intIn.id };
        const unrelated = { id: 'keep', fromNodeId: 'third', fromPinId: otherOut.id, toNodeId: 'source', toPinId: selfIn.id };
        const blueprint: LevelBlueprintData = {
            nodes: [makeNode('source', [selfIn], [floatOut]), makeNode('target', [boolIn, intIn], []), makeNode('third', [], [otherOut])],
            connections: [old, unrelated], variables: [],
        };
        render(<LogicCanvas blueprint={blueprint} updateBlueprint={updateBlueprint} onSelectNode={vi.fn()}
            selectedNodeId={null} levelObjects={[]} recordHistory={recordHistory} />);
        const start = () => fireEvent.pointerDown(screen.getByRole('img', { name: /^Number out/ }));
        start();
        expect(screen.getByRole('img', { name: /Integer in.*compatible destination/ }).closest('[data-wire-target]')).toHaveAttribute('data-wire-target', 'compatible');
        expect(screen.getByRole('img', { name: /Bool in.*Incompatible pin types/ }).closest('[data-wire-target]')).toHaveAttribute('data-wire-target', 'incompatible');
        fireEvent.pointerUp(screen.getByRole('img', { name: /^Bool in/ }));
        expect(screen.getByRole('status')).toHaveTextContent('Incompatible pin types: Float and Boolean');
        expect(updateBlueprint).not.toHaveBeenCalled();
        expect(recordHistory).not.toHaveBeenCalled();
        start();
        fireEvent.pointerUp(screen.getByRole('img', { name: /^Self in/ }));
        expect(screen.getByRole('status')).toHaveTextContent('same node');
        start();
        fireEvent.pointerUp(screen.getByRole('img', { name: /^Other out/ }));
        expect(screen.getByRole('status')).toHaveTextContent('output to an input');
        expect(updateBlueprint).not.toHaveBeenCalled();
        start();
        fireEvent.pointerUp(screen.getByRole('img', { name: /^Integer in/ }));
        expect(recordHistory).toHaveBeenCalledTimes(1);
        expect(updateBlueprint).toHaveBeenCalledWith({ connections: [unrelated, expect.objectContaining({
            fromNodeId: 'source', fromPinId: floatOut.id, toNodeId: 'target', toPinId: intIn.id,
        })] });
        expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });
});

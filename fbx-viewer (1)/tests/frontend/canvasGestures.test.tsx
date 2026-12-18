import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HUDCanvas, HUD_MIN_SIZE, resizeHUDRect } from '../../components/HUDEditor/HUDCanvas';
import type { HUDElement } from '../../components/HUDEditor/types';
import { LogicCanvas } from '../../components/LevelBlueprint/LogicCanvas';
import { GraphCanvas } from '../../components/AnimationGraph/GraphCanvas';
import type { AnimationGraphData, GraphState, LevelBlueprintData, LogicNode } from '../../types';

// Pointer capture as a browser keeps it, so release and lost capture can be followed.
const captured = new Map<Element, Set<number>>();
beforeEach(() => {
  captured.clear();
  Element.prototype.setPointerCapture = function (this: Element, id: number) {
    if (!captured.has(this)) captured.set(this, new Set());
    captured.get(this)!.add(id);
  };
  Element.prototype.hasPointerCapture = function (this: Element, id: number) { return captured.get(this)?.has(id) ?? false; };
  Element.prototype.releasePointerCapture = function (this: Element, id: number) { captured.get(this)?.delete(id); };
});
afterEach(() => vi.restoreAllMocks());

const layout = { width: 1920, height: 1080 };

describe('resizing a HUD element from a corner', () => {
  const start = { position: { x: 100, y: 100 }, size: { width: 200, height: 100 } };

  it('keeps the opposite corner where it is, snapping the dragged one to the grid', () => {
    expect(resizeHUDRect(start, 'se', { x: 412, y: 247 }, layout)).toEqual({ position: { x: 100, y: 100 }, size: { width: 310, height: 150 } });
    expect(resizeHUDRect(start, 'nw', { x: 52, y: 61 }, layout)).toEqual({ position: { x: 50, y: 60 }, size: { width: 250, height: 140 } });
    expect(resizeHUDRect(start, 'ne', { x: 330, y: 80 }, layout)).toEqual({ position: { x: 100, y: 80 }, size: { width: 230, height: 120 } });
    expect(resizeHUDRect(start, 'sw', { x: 90, y: 260 }, layout)).toEqual({ position: { x: 90, y: 100 }, size: { width: 210, height: 160 } });
  });

  it('never goes below the smallest size or past the layout, and never flips over', () => {
    const tiny = resizeHUDRect(start, 'se', { x: -500, y: -500 }, layout);
    expect(tiny.size).toEqual({ width: HUD_MIN_SIZE, height: HUD_MIN_SIZE });
    expect(tiny.position).toEqual(start.position);
    expect(resizeHUDRect(start, 'nw', { x: -50, y: -50 }, layout).position).toEqual({ x: 0, y: 0 });
    expect(resizeHUDRect(start, 'se', { x: 5000, y: 5000 }, layout).size).toEqual({ width: 1820, height: 980 });
  });
});

const hudElement = (overrides: Partial<HUDElement> = {}): HUDElement => ({
  id: 'e1', name: 'Score', type: 'text', position: { x: 100, y: 100 }, size: { width: 200, height: 100 },
  zIndex: 1, isVisible: true, isLocked: false, props: { text: 'Score' },
  ...overrides,
} as HUDElement);

const renderHUD = (element = hudElement()) => {
  const onUpdate = vi.fn();
  const onDragStart = vi.fn();
  const onDragEnd = vi.fn();
  const view = render(
    <HUDCanvas elements={[element]} selectedId={element.id} onSelect={vi.fn()} onUpdate={onUpdate} layout={layout}
      onDragStart={onDragStart} onDragEnd={onDragEnd} />,
  );
  const box = view.container.querySelector('[data-hud-element="e1"]') as HTMLElement;
  return { ...view, box, onUpdate, onDragStart, onDragEnd };
};

describe('HUD canvas gestures', () => {
  it('ends a drag once when the system cancels it, and later moves do nothing', () => {
    const { box, onUpdate, onDragEnd } = renderHUD();
    fireEvent.pointerDown(box, { pointerId: 1, clientX: 150, clientY: 150 });
    fireEvent.pointerMove(box, { pointerId: 1, clientX: 250, clientY: 250 });
    const moves = onUpdate.mock.calls.length;
    expect(moves).toBe(1);
    fireEvent.pointerCancel(box, { pointerId: 1 });
    expect(onDragEnd).toHaveBeenCalledTimes(1);
    expect(captured.get(box)?.has(1)).toBe(false);
    fireEvent.pointerMove(box, { pointerId: 1, clientX: 400, clientY: 400 });
    fireEvent.pointerUp(box, { pointerId: 1 });
    expect(onUpdate).toHaveBeenCalledTimes(moves);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('ends when capture is lost, and ignores a second pointer', () => {
    const { box, onUpdate, onDragStart, onDragEnd } = renderHUD();
    fireEvent.pointerDown(box, { pointerId: 1, clientX: 150, clientY: 150 });
    fireEvent.pointerDown(box, { pointerId: 2, clientX: 300, clientY: 300 });
    expect(onDragStart).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(box, { pointerId: 2, clientX: 600, clientY: 600 });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.lostPointerCapture(box, { pointerId: 1 });
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('puts the element back on Escape', () => {
    const { box, onUpdate, onDragEnd } = renderHUD();
    fireEvent.pointerDown(box, { pointerId: 1, clientX: 150, clientY: 150 });
    fireEvent.pointerMove(box, { pointerId: 1, clientX: 300, clientY: 300 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onUpdate).toHaveBeenLastCalledWith('e1', { position: { x: 100, y: 100 }, size: { width: 200, height: 100 } });
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('ends a drag when the canvas goes away', () => {
    const { box, unmount, onDragEnd } = renderHUD();
    fireEvent.pointerDown(box, { pointerId: 1, clientX: 150, clientY: 150 });
    unmount();
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('resizes from a corner handle with a resize cursor, without moving the box', () => {
    const { container, onUpdate, onDragEnd } = renderHUD();
    const corner = container.querySelector('[data-hud-resize="se"]') as HTMLElement;
    expect(corner.style.cursor).toBe('nwse-resize');
    expect((container.querySelector('[data-hud-resize="ne"]') as HTMLElement).style.cursor).toBe('nesw-resize');
    fireEvent.pointerDown(corner, { pointerId: 1, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(corner, { pointerId: 1, clientX: 400, clientY: 260 });
    const [id, update] = onUpdate.mock.calls[onUpdate.mock.calls.length - 1];
    expect(id).toBe('e1');
    expect(update.position).toEqual({ x: 100, y: 100 });
    expect(update.size).toBeDefined();
    fireEvent.pointerUp(corner, { pointerId: 1 });
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('offers no handles, and no drag, on a locked element', () => {
    const { container, box, onDragStart } = renderHUD(hudElement({ isLocked: true }));
    expect(container.querySelector('[data-hud-resize]')).toBeNull();
    fireEvent.pointerDown(box, { pointerId: 1 });
    expect(onDragStart).not.toHaveBeenCalled();
  });
});

const logicNode = (id: string, x: number): LogicNode => ({ id, type: 'Event', name: id, position: { x, y: 0 }, inputs: [], outputs: [] });

describe('Level Blueprint canvas gestures', () => {
  const renderLogic = () => {
    const recordHistory = vi.fn();
    const updates = vi.fn();
    const start: LevelBlueprintData = { nodes: [logicNode('a', 0), logicNode('b', 400)], connections: [], variables: [] };
    const Harness = () => {
      const [blueprint, setBlueprint] = useState(start);
      return (
        <LogicCanvas blueprint={blueprint} selectedNodeId={null} onSelectNode={vi.fn()} levelObjects={[]} recordHistory={recordHistory}
          updateBlueprint={(patch) => { updates(patch); setBlueprint((last) => ({ ...last, ...patch })); }} />
      );
    };
    const view = render(<Harness />);
    const node = view.container.querySelector('[data-logic-node-id="a"]') as HTMLElement;
    return { ...view, node, recordHistory, updates, start };
  };

  it('records one undo step when a node drag is cancelled, and stops following the pointer', () => {
    const { node, recordHistory, updates, start } = renderLogic();
    fireEvent.pointerDown(node, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 110, clientY: 50 });
    expect(updates).toHaveBeenCalledTimes(1);
    fireEvent.pointerCancel(node, { pointerId: 1 });
    expect(recordHistory).toHaveBeenCalledTimes(1);
    expect(recordHistory).toHaveBeenCalledWith(expect.objectContaining({ nodes: start.nodes }));
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 300, clientY: 300 });
    fireEvent.lostPointerCapture(node, { pointerId: 1 });
    expect(updates).toHaveBeenCalledTimes(1);
    expect(recordHistory).toHaveBeenCalledTimes(1);
  });

  it('puts a dragged node back on Escape, with nothing to undo', () => {
    const { node, recordHistory, updates, start } = renderLogic();
    fireEvent.pointerDown(node, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 110, clientY: 50 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(updates).toHaveBeenLastCalledWith({ nodes: start.nodes });
    expect(recordHistory).not.toHaveBeenCalled();
  });

  it('ignores a second pointer while one drags, and records a drag ended by teardown', () => {
    const { node, recordHistory, updates, unmount } = renderLogic();
    fireEvent.pointerDown(node, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { pointerId: 2, clientX: 300, clientY: 300 });
    expect(updates).not.toHaveBeenCalled();
    fireEvent.pointerUp(node, { pointerId: 2 });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 110, clientY: 50 });
    expect(updates).toHaveBeenCalledTimes(1);
    unmount();
    expect(recordHistory).toHaveBeenCalledTimes(1);
  });
});

const state = (id: string, x: number): GraphState => ({
  id, name: id, position: { x, y: 0 }, loop: true, isRoot: id === 'Idle', stateType: 'Single', clipName: 'Breathe',
  blendSamples: [], blendParamX: '', blendParamY: '',
} as GraphState);

describe('Animation Graph canvas gestures', () => {
  const renderGraph = () => {
    const graph: AnimationGraphData = { variables: [], inputs: [], states: [state('Idle', 0), state('Run', 300)], transitions: [] } as AnimationGraphData;
    const updateGraph = vi.fn();
    const onMoveEnd = vi.fn();
    const view = render(<GraphCanvas graph={graph} modelId="m1" updateGraph={updateGraph} selectedNodeId={null} onSelectNode={vi.fn()} availableClips={[]} onMoveEnd={onMoveEnd} />);
    const node = screen.getByText('Idle').closest('[data-state-id]') as HTMLElement;
    return { ...view, graph, node, updateGraph, onMoveEnd };
  };

  it('records one move when a node drag is cancelled, and stops following the pointer', () => {
    const { node, updateGraph, onMoveEnd, graph } = renderGraph();
    fireEvent.pointerDown(node, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 60, clientY: 40 });
    const moves = updateGraph.mock.calls.length;
    expect(moves).toBeGreaterThan(0);
    fireEvent.pointerCancel(node, { pointerId: 1 });
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
    expect(onMoveEnd).toHaveBeenCalledWith(graph);
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 200, clientY: 200 });
    fireEvent.lostPointerCapture(node, { pointerId: 1 });
    expect(updateGraph).toHaveBeenCalledTimes(moves);
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
  });

  it('puts a dragged node back on Escape, with nothing to undo', () => {
    const { node, updateGraph, onMoveEnd, graph } = renderGraph();
    fireEvent.pointerDown(node, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { pointerId: 1, clientX: 60, clientY: 40 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(updateGraph).toHaveBeenLastCalledWith('m1', { states: graph.states });
    expect(onMoveEnd).not.toHaveBeenCalled();
  });

  it('ends a pan on cancel so later moves do not pan', () => {
    const { container } = renderGraph();
    const canvas = container.querySelector('.cursor-grab') as HTMLElement;
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0 });
    fireEvent.pointerCancel(canvas, { pointerId: 1 });
    expect(captured.get(canvas)?.has(1)).toBe(false);
  });
});

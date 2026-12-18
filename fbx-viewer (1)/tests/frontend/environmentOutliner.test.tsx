import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LevelObject } from '../../types';

const scene = vi.hoisted(() => ({
  levelObjects: [] as LevelObject[],
  updateLevelObject: vi.fn(),
  removeLevelObject: vi.fn(),
  snapshotHistory: vi.fn(),
}));

vi.mock('../../context/SceneContext', () => ({
  useScene: () => ({
    models: [],
    levels: [{ id: 'level-1', name: 'Level' }],
    currentLevelId: 'level-1',
    createLevel: vi.fn(), loadLevel: vi.fn(), deleteLevel: vi.fn(), addLevelObject: vi.fn(), addLevelObjects: vi.fn(),
    ...scene,
  }),
}));
vi.mock('../../components/Environment/PrefabPanel', () => ({ PrefabPanel: () => null }));
vi.mock('../../components/Environment/LightingPanel', () => ({ LightingPanel: () => null }));
vi.mock('../../utils/editorSession', () => ({ editorSession: { captureReady: () => ({}) } }));

import { EnvironmentSidebar } from '../../components/Environment/EnvironmentSidebar';

const object = (id: string, name: string, parentId?: string): LevelObject => ({ id, name, parentId, type: 'model' } as unknown as LevelObject);

const Outliner = () => {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <EnvironmentSidebar
      selectedModelId={null}
      onSelectModel={() => undefined}
      selectedObjectId={selected[selected.length - 1] ?? null}
      selectedObjectIds={selected}
      onSelectObject={(id) => setSelected(id ? [id] : [])}
      onSetSelection={(ids, primary) => setSelected(primary ? [...ids.filter((id) => id !== primary), primary] : ids)}
      onToggleSelection={(id) => setSelected((last) => (last.includes(id) ? last.filter((other) => other !== id) : [...last, id]))}
    />
  );
};

const open = () => {
  const view = render(<Outliner />);
  fireEvent.click(screen.getByRole('button', { name: 'Outliner' }));
  return view;
};
const tree = () => screen.getByRole('tree', { name: 'Objects' });
const row = (name: string) => within(tree()).getByRole('treeitem', { name });
const visible = () => within(tree()).getAllByRole('treeitem').map((item) => item.getAttribute('aria-label'));
const press = (key: string, modifiers: Record<string, boolean> = {}) => fireEvent.keyDown(document.activeElement!, { key, ...modifiers });

describe('the Environment outliner', () => {
  afterEach(() => {
    scene.levelObjects = [];
    vi.clearAllMocks();
  });

  it('is one Tab stop that the arrows walk, selecting as they go', () => {
    scene.levelObjects = [object('a', 'House'), object('b', 'Door', 'a'), object('c', 'Tree')];
    open();
    const stops = within(tree()).getAllByRole('treeitem').filter((item) => item.tabIndex === 0);
    expect(stops).toHaveLength(1);
    // The buttons inside rows are pointer shortcuts, not extra Tab stops.
    for (const button of within(tree()).getAllByRole('button')) expect(button.tabIndex).toBe(-1);

    row('House').focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(row('Door'));
    expect(row('Door').getAttribute('aria-selected')).toBe('true');
    expect(row('Door').tabIndex).toBe(0);
    press('End');
    expect(document.activeElement).toBe(row('Tree'));
    press('Home');
    expect(document.activeElement).toBe(row('House'));
    expect(row('House').getAttribute('aria-selected')).toBe('true');
  });

  it('closes and opens a branch with Left and Right, and climbs to the parent', () => {
    scene.levelObjects = [object('a', 'House'), object('b', 'Door', 'a'), object('c', 'Tree')];
    open();
    row('Door').focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(row('House'));
    press('ArrowLeft');
    expect(row('House').getAttribute('aria-expanded')).toBe('false');
    expect(visible()).toEqual(['House', 'Tree']);
    press('ArrowRight');
    expect(row('House').getAttribute('aria-expanded')).toBe('true');
    press('ArrowRight');
    expect(document.activeElement).toBe(row('Door'));
  });

  it('extends the selection with Shift and toggles with Ctrl+Space', () => {
    scene.levelObjects = [object('a', 'House'), object('b', 'Door', 'a'), object('c', 'Tree')];
    open();
    row('House').focus();
    press('Enter');
    press('ArrowDown', { shiftKey: true });
    press('ArrowDown', { shiftKey: true });
    expect(visible().filter((name) => row(name!).getAttribute('aria-selected') === 'true')).toEqual(['House', 'Door', 'Tree']);
    press('ArrowUp', { ctrlKey: true });
    press(' ', { ctrlKey: true });
    expect(row('Door').getAttribute('aria-selected')).toBe('false');
    expect(row('Tree').getAttribute('aria-selected')).toBe('true');
  });

  it('renames with F2 and returns to the row', () => {
    scene.levelObjects = [object('a', 'House')];
    open();
    row('House').focus();
    press('F2');
    const field = screen.getByRole('textbox', { name: 'Object name' });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'Barn' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(scene.updateLevelObject).toHaveBeenCalledWith('a', { name: 'Barn' });
    expect(document.activeElement).toBe(row('House'));
  });

  it('keeps focus in the tree when the focused row is deleted', () => {
    scene.levelObjects = [object('a', 'House'), object('c', 'Tree')];
    const view = open();
    row('Tree').focus();
    press('Enter');
    act(() => { scene.levelObjects = [object('a', 'House')]; });
    view.rerender(<Outliner />);
    expect(document.activeElement).toBe(row('House'));
  });

  it('leaves Delete and F to the editor, and lists a search flat with nothing to open', () => {
    scene.levelObjects = [object('a', 'House'), object('b', 'Door', 'a')];
    open();
    row('House').focus();
    const del = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(del);
    expect(del.defaultPrevented).toBe(false);
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'door' } });
    expect(row('House').hasAttribute('aria-expanded')).toBe(false);
    expect(row('Door').hasAttribute('aria-expanded')).toBe(false);
  });
});

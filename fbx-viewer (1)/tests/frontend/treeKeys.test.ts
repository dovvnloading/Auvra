import { describe, expect, it } from 'vitest';
import { treeKeyAction, type TreeKeyRow } from '../../components/UI/treeKeys';

// root
//   arm (open)
//     hand
//   leg (closed)
// other
const rows: TreeKeyRow[] = [
  { id: 'root', depth: 0, expandable: true, expanded: true },
  { id: 'arm', depth: 1, expandable: true, expanded: true },
  { id: 'hand', depth: 2, expandable: false, expanded: false },
  { id: 'leg', depth: 1, expandable: true, expanded: false },
  { id: 'other', depth: 0, expandable: false, expanded: false },
];
const key = (name: string, modifiers: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
  key: name, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...modifiers,
});

describe('tree keys', () => {
  it('walk the visible rows in order, ending at either end', () => {
    expect(treeKeyAction(rows, 'arm', key('ArrowDown'))).toEqual({ kind: 'move', id: 'hand', extend: false, quiet: false });
    expect(treeKeyAction(rows, 'arm', key('ArrowUp'))).toEqual({ kind: 'move', id: 'root', extend: false, quiet: false });
    expect(treeKeyAction(rows, 'hand', key('Home'))).toMatchObject({ kind: 'move', id: 'root' });
    expect(treeKeyAction(rows, 'hand', key('End'))).toMatchObject({ kind: 'move', id: 'other' });
    // At an end the key is still the tree's, and nothing moves.
    expect(treeKeyAction(rows, 'other', key('ArrowDown'))).toEqual({ kind: 'move', id: 'other', extend: false, quiet: true });
  });

  it('open a closed branch, go into an open one, and close or climb with Left', () => {
    expect(treeKeyAction(rows, 'leg', key('ArrowRight'))).toEqual({ kind: 'expand', id: 'leg' });
    expect(treeKeyAction(rows, 'arm', key('ArrowRight'))).toMatchObject({ kind: 'move', id: 'hand' });
    expect(treeKeyAction(rows, 'arm', key('ArrowLeft'))).toEqual({ kind: 'collapse', id: 'arm' });
    expect(treeKeyAction(rows, 'hand', key('ArrowLeft'))).toMatchObject({ kind: 'move', id: 'arm' });
    expect(treeKeyAction(rows, 'leg', key('ArrowLeft'))).toMatchObject({ kind: 'move', id: 'root' });
    expect(treeKeyAction(rows, 'hand', key('ArrowRight'))).toMatchObject({ kind: 'move', id: 'hand', quiet: true });
  });

  it('choose with Enter or Space, Ctrl toggling and Shift taking the range', () => {
    expect(treeKeyAction(rows, 'arm', key('Enter'))).toEqual({ kind: 'choose', id: 'arm', toggle: false, extend: false });
    expect(treeKeyAction(rows, 'arm', key(' ', { ctrlKey: true }))).toEqual({ kind: 'choose', id: 'arm', toggle: true, extend: false });
    expect(treeKeyAction(rows, 'arm', key(' ', { shiftKey: true }))).toEqual({ kind: 'choose', id: 'arm', toggle: false, extend: true });
    expect(treeKeyAction(rows, 'arm', key('ArrowDown', { shiftKey: true }))).toMatchObject({ id: 'hand', extend: true });
    expect(treeKeyAction(rows, 'arm', key('ArrowDown', { ctrlKey: true }))).toMatchObject({ id: 'hand', quiet: true });
  });

  it('leave other keys to the editor', () => {
    for (const name of ['Delete', 'f', 'F2', 'a', 'Escape']) expect(treeKeyAction(rows, 'arm', key(name))).toBeNull();
    expect(treeKeyAction(rows, 'arm', key('ArrowDown', { altKey: true }))).toBeNull();
    expect(treeKeyAction(rows, 'gone', key('ArrowDown'))).toBeNull();
  });
});

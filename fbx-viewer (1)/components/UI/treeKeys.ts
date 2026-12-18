/**
 * Keyboard use of the editor's trees (the Environment outliner, the Skeleton panel): one row at a
 * time takes Tab, the arrows move between rows and open and close branches, Home and End go to the
 * ends, and Enter or Space chooses a row.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';

/** One visible row, in the order the tree shows them. */
export interface TreeKeyRow {
  id: string;
  depth: number;
  /** Has rows under it that can be shown or hidden here (never while a search flattens the tree). */
  expandable: boolean;
  expanded: boolean;
}

export type TreeKeyAction =
  /** Move to a row; ``extend`` widens the selection to it (Shift), ``quiet`` only moves focus (Ctrl). */
  | { kind: 'move'; id: string; extend: boolean; quiet: boolean }
  | { kind: 'expand'; id: string }
  | { kind: 'collapse'; id: string }
  /** Choose the row; ``toggle`` adds or removes it from the selection (Ctrl), ``extend`` takes the range to it (Shift). */
  | { kind: 'choose'; id: string; toggle: boolean; extend: boolean };

interface KeyLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** What a key on row ``id`` does, or null when it is not a tree key (left for other shortcuts). */
export const treeKeyAction = (rows: readonly TreeKeyRow[], id: string, event: KeyLike): TreeKeyAction | null => {
  if (event.altKey) return null;
  const at = rows.findIndex((row) => row.id === id);
  if (at < 0) return null;
  const row = rows[at];
  const quiet = event.ctrlKey || event.metaKey;
  const move = (index: number): TreeKeyAction | null =>
    index >= 0 && index < rows.length && index !== at ? { kind: 'move', id: rows[index].id, extend: event.shiftKey, quiet } : null;
  switch (event.key) {
    case 'ArrowDown': return move(at + 1) ?? { kind: 'move', id, extend: false, quiet: true };
    case 'ArrowUp': return move(at - 1) ?? { kind: 'move', id, extend: false, quiet: true };
    case 'Home': return move(0) ?? { kind: 'move', id, extend: false, quiet: true };
    case 'End': return move(rows.length - 1) ?? { kind: 'move', id, extend: false, quiet: true };
    case 'ArrowRight':
      if (row.expandable && !row.expanded) return { kind: 'expand', id };
      // Open already: into its first row.
      if (row.expandable && rows[at + 1]?.depth > row.depth) return { kind: 'move', id: rows[at + 1].id, extend: false, quiet };
      return { kind: 'move', id, extend: false, quiet: true };
    case 'ArrowLeft': {
      if (row.expandable && row.expanded) return { kind: 'collapse', id };
      // Closed or a leaf: up to the row it hangs from.
      for (let up = at - 1; up >= 0; up -= 1) {
        if (rows[up].depth < row.depth) return { kind: 'move', id: rows[up].id, extend: false, quiet };
      }
      return { kind: 'move', id, extend: false, quiet: true };
    }
    case 'Enter':
    case ' ':
      return { kind: 'choose', id, toggle: quiet, extend: event.shiftKey };
    default:
      return null;
  }
};

/**
 * Roving focus over a tree's rows: the row that takes Tab is the one last moved to, else the
 * selected row, else the first. It follows a selection made elsewhere (the viewport), and when the
 * focused row goes (deleted, filtered out, hidden under a closed branch) while it had focus, focus
 * moves to the row now taking Tab instead of falling out of the tree.
 */
export const useTreeFocus = (ids: readonly string[], selectedId: string | null) => {
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const elements = useRef(new Map<string, HTMLElement>());
  const hadFocus = useRef(false);
  const pending = useRef<string | null>(null);
  const has = (id: string | null): id is string => !!id && ids.includes(id);
  const current = has(focusedId) ? focusedId : has(selectedId) ? selectedId : ids[0] ?? null;

  // A row chosen elsewhere is where Tab comes back to.
  useEffect(() => {
    if (selectedId) setFocusedId(selectedId);
  }, [selectedId]);

  useLayoutEffect(() => {
    if (pending.current) {
      const target = elements.current.get(pending.current);
      pending.current = null;
      target?.focus();
      return;
    }
    // The focused row itself went away while it had focus: keep focus in the tree.
    const lost = !document.activeElement || document.activeElement === document.body;
    if (hadFocus.current && focusedId && !ids.includes(focusedId) && lost && current) {
      setFocusedId(current);
      elements.current.get(current)?.focus();
    }
  });

  const moveFocus = useCallback((id: string) => {
    setFocusedId(id);
    const target = elements.current.get(id);
    if (target) target.focus();
    else pending.current = id; // Shown by the next render (a branch just opened).
  }, []);

  const rowProps = (id: string) => ({
    tabIndex: id === current ? 0 : -1,
    ref: (element: HTMLElement | null) => {
      if (element) elements.current.set(id, element);
      else elements.current.delete(id);
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      hadFocus.current = true;
      if (focusedId !== id) setFocusedId(id);
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      // Off to another control: the tree no longer has focus to keep.
      if (event.relatedTarget) hadFocus.current = false;
    },
  });

  return { current, moveFocus, rowProps };
};

/**
 * Paint's keyboard rules, shared by the workspace's key handler and its toolbar so a tool chosen
 * by its key behaves exactly like the same tool chosen by a click.
 */

import type { PaintTool } from './PaintViewport';

/** The tool each key chooses, as the toolbar's tooltips say. */
export const TOOL_KEYS: Readonly<Record<string, PaintTool>> = {
  b: 'paint', d: 'decal', e: 'erase', g: 'island', q: 'polygon', l: 'path', p: 'pick', s: 'seam',
};

export type PaintPanel = 'layers' | 'brush' | 'set' | 'uvs' | 'history';

/** The panel a tool shows when chosen, by key or by click; null keeps the current one. */
export const panelForTool = (tool: PaintTool): PaintPanel | null =>
  tool === 'path' || tool === 'decal' ? 'brush' : null;

/** Controls that answer Enter themselves, so Enter on one is never taken to keep a decal. */
const FOCUSED_CONTROLS = 'button, a[href], select, summary, [role="button"], [role="combobox"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="radio"], [role="checkbox"], [role="switch"], [role="tab"], [role="slider"]';

const isTextEntry = (element: Element): boolean =>
  element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || (element as HTMLElement).isContentEditable === true;

/** True when a key aimed at ``target`` is for that element, not for Paint's shortcuts. */
export const keyBelongsToFocus = (target: EventTarget | null): boolean =>
  target instanceof Element && isTextEntry(target);

/** True when Enter or Escape on ``target`` is for the decal being placed rather than a control. */
export const decalKeyApplies = (target: EventTarget | null, key: string): boolean => {
  if (key === 'escape') return true;
  return !(target instanceof Element && target.closest(FOCUSED_CONTROLS));
};

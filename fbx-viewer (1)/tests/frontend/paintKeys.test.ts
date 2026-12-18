import { describe, expect, it } from 'vitest';
import { TOOL_KEYS, decalKeyApplies, keyBelongsToFocus, panelForTool } from '../../components/Texturing/Paint/paintKeys';

describe('Paint keys', () => {
  it('choose the same panel as clicking the tool, from whatever panel is open', () => {
    expect(panelForTool(TOOL_KEYS.l)).toBe('brush');
    expect(panelForTool(TOOL_KEYS.d)).toBe('brush');
    // The other tools leave the open panel as it is, as their toolbar buttons do.
    for (const key of ['b', 'e', 'g', 'q', 'p', 's']) expect(panelForTool(TOOL_KEYS[key])).toBeNull();
  });

  it('match the shortcuts the toolbar advertises', () => {
    expect(TOOL_KEYS).toEqual({ b: 'paint', d: 'decal', e: 'erase', g: 'island', q: 'polygon', l: 'path', p: 'pick', s: 'seam' });
  });

  it('leave typing to text fields', () => {
    const input = document.createElement('input');
    const area = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    for (const element of [input, area, editable]) expect(keyBelongsToFocus(element)).toBe(true);
    expect(keyBelongsToFocus(document.createElement('button'))).toBe(false);
    expect(keyBelongsToFocus(window)).toBe(false);
  });

  it('let Enter press a focused button or menu instead of keeping the decal', () => {
    const button = document.createElement('button');
    const icon = document.createElement('span');
    button.append(icon);
    const option = document.createElement('div');
    option.setAttribute('role', 'option');
    for (const target of [button, icon, option]) expect(decalKeyApplies(target, 'enter')).toBe(false);
    // On the canvas or the page itself, Enter keeps the decal.
    expect(decalKeyApplies(document.createElement('canvas'), 'enter')).toBe(true);
    expect(decalKeyApplies(document.body, 'enter')).toBe(true);
    expect(decalKeyApplies(window, 'enter')).toBe(true);
    // Escape always gives the decal up.
    expect(decalKeyApplies(button, 'escape')).toBe(true);
  });
});

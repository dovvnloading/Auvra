import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canvasOwnsKeys, keyIsForControl } from '../../components/NodeGraph/NodeGraphCanvas';
import { FindBar, type FindTarget } from '../../components/NodeGraph/FindBar';

describe('graph shortcuts', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  const layout = () => {
    const host = document.createElement('div');
    host.tabIndex = 0;
    const toolbar = document.createElement('button');
    toolbar.textContent = 'Frame';
    host.append(toolbar);
    const elsewhere = document.createElement('button');
    elsewhere.textContent = 'Another workspace control';
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    item.setAttribute('role', 'menuitem');
    menu.append(item);
    document.body.append(host, elsewhere, menu);
    return { host, toolbar, elsewhere, item };
  };

  it('belong to the canvas only while focus is in it', () => {
    const { host, toolbar, elsewhere, item } = layout();
    host.focus();
    expect(canvasOwnsKeys(host, document.activeElement)).toBe(true);
    toolbar.focus();
    expect(canvasOwnsKeys(host, document.activeElement)).toBe(true);
    // Focus on another control keeps them out even with the pointer over the canvas.
    vi.spyOn(host, 'matches').mockImplementation((selector: string) => selector === ':hover');
    elsewhere.focus();
    expect(canvasOwnsKeys(host, document.activeElement)).toBe(false);
    item.focus();
    expect(canvasOwnsKeys(host, document.activeElement)).toBe(false);
    // With nothing focused, the canvas under the pointer takes them.
    (document.activeElement as HTMLElement).blur();
    expect(canvasOwnsKeys(host, document.activeElement)).toBe(true);
  });

  it('leave Space, Enter and arrows to a focused button or menu, and take the rest', () => {
    const { host, toolbar, item } = layout();
    for (const key of [' ', 'enter', 'arrowdown', 'arrowleft', 'home']) {
      expect(keyIsForControl(toolbar, key)).toBe(true);
      expect(keyIsForControl(item, key)).toBe(true);
    }
    for (const key of ['delete', 'f', 'c', 'escape']) expect(keyIsForControl(toolbar, key)).toBe(false);
    // On the canvas itself every key is the graph's.
    for (const key of [' ', 'arrowdown', 'delete']) expect(keyIsForControl(host, key)).toBe(false);
  });
});

const targets = (count: number): FindTarget[] => Array.from({ length: count }, (_, index) => ({
  id: `n${index}`, kind: 'node', title: `Noise ${String(index + 1).padStart(2, '0')}`, detail: 'Noise', words: [],
}));

const openFind = (count = 20) => {
  const onGo = vi.fn();
  const onClose = vi.fn();
  const view = render(<FindBar targets={targets(count)} onGo={onGo} onClose={onClose} />);
  const input = screen.getByRole('combobox', { name: 'Find in graph' });
  return { ...view, input, onGo, onClose };
};
const options = () => within(screen.getByRole('listbox', { name: 'Matches' })).getAllByRole('option');
const press = (input: HTMLElement, key: string, shiftKey = false) => fireEvent.keyDown(input, { key, shiftKey });

describe('Find in graph', () => {
  it('lists every match it counts, and Enter reaches all of them, wrapping round', () => {
    const { input, onGo } = openFind(20);
    fireEvent.change(input, { target: { value: 'noise' } });
    expect(options()).toHaveLength(20);
    expect(screen.getByText('1 of 20')).toBeTruthy();
    for (let step = 0; step < 21; step += 1) press(input, 'Enter');
    const visited = onGo.mock.calls.map(([target]) => target.id);
    expect(new Set(visited).size).toBe(20);
    expect(visited[20]).toBe(visited[0]);
    // Shift+Enter goes back.
    press(input, 'Enter', true);
    expect(onGo.mock.calls[onGo.mock.calls.length - 1][0].id).toBe(visited[19]);
  });

  it('wraps the arrows, keeps the active match in sight and tells assistive tech which it is', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const { input } = openFind(20);
    fireEvent.change(input, { target: { value: 'noise' } });
    press(input, 'ArrowUp');
    const last = options()[19];
    expect(last.getAttribute('aria-selected')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(last.id);
    expect(scrolled).toHaveBeenCalled();
    press(input, 'ArrowDown');
    expect(options()[0].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(input);
  });

  it('handles no matches without a bad position, and keys do nothing', () => {
    const { input, onGo } = openFind(5);
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();
    press(input, 'ArrowDown');
    press(input, 'Enter');
    expect(onGo).not.toHaveBeenCalled();
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('keeps its choice in range when matches go away under it', () => {
    const { input, rerender, onGo, onClose } = openFind(20);
    fireEvent.change(input, { target: { value: 'noise' } });
    press(input, 'ArrowUp');
    rerender(<FindBar targets={targets(3)} onGo={onGo} onClose={onClose} />);
    expect(options()).toHaveLength(3);
    expect(screen.getByText('3 of 3')).toBeTruthy();
    press(input, 'Enter');
    expect(onGo).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n2' }));
  });

  it('closes on Escape', () => {
    const { input, onClose } = openFind();
    press(input, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

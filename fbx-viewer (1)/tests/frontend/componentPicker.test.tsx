import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ComponentPicker, searchComponents } from '../../components/Environment/layout/ComponentPicker';
import { COMPONENT_DEFINITIONS, COMPONENT_GROUPS } from '../../runtime/components/registry';

const openPicker = (onAdd = vi.fn()) => {
  render(<ComponentPicker onAdd={onAdd} />);
  const trigger = screen.getByRole('button', { name: 'Add Component' });
  fireEvent.click(trigger);
  return { onAdd, trigger, search: screen.getByRole('combobox', { name: 'Search components' }) };
};
const options = () => within(screen.getByRole('listbox', { name: 'Components' })).queryAllByRole('option');
const active = () => options().find((option) => option.getAttribute('aria-selected') === 'true');

describe('the Add Component picker', () => {
  it('opens with its search focused and every component under its group, in a list of bounded height', () => {
    const { search } = openPicker();
    expect(document.activeElement).toBe(search);
    expect(options()).toHaveLength(COMPONENT_DEFINITIONS.length);
    for (const group of COMPONENT_GROUPS) expect(screen.getByText(group.label, { selector: '[role="presentation"]' })).toBeTruthy();
    expect(screen.getByRole('listbox').className).toContain('max-h-72');
  });

  it('finds components by name, by what they do, and by group', () => {
    expect(searchComponents('rigid').map((result) => result.definition.type)).toContain('rigidBody');
    expect(searchComponents('audio').every((result) => result.group === 'Audio' || /audio/i.test(`${result.definition.label} ${result.definition.description} ${result.definition.type}`))).toBe(true);
    // Names starting with the first word come before names that only mention it.
    const starts = searchComponents('light').map((result) => result.definition.label.toLowerCase().startsWith('light'));
    expect(starts).toEqual([...starts].sort((a, b) => Number(b) - Number(a)));
    // The whole Gameplay group, plus anything whose description mentions gameplay.
    expect(searchComponents('gameplay').map((result) => result.definition.type)).toEqual(expect.arrayContaining(['script', 'netSync', 'dialogue', 'pickup', 'abilities']));
  });

  it('adds the highlighted component once with the keyboard, closing and giving focus back', () => {
    const { onAdd, trigger, search } = openPicker();
    fireEvent.change(search, { target: { value: 'spot' } });
    expect(active()?.textContent).toContain('Spot');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith('spotLight');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('moves through results with the arrows, wrapping at the ends', () => {
    const { search } = openPicker();
    expect(active()).toBe(options()[0]);
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    expect(active()).toBe(options()[options().length - 1]);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(active()).toBe(options()[1]);
    expect(search.getAttribute('aria-activedescendant')).toBe(options()[1].id);
  });

  it('says when nothing matches and offers to show everything again', () => {
    const { onAdd, search } = openPicker();
    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(options()).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toContain('No component matches "zzzz"');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(options()).toHaveLength(COMPONENT_DEFINITIONS.length);
  });

  it('closes on Escape without adding, focus back on the button, and keeps Escape from the editor', () => {
    const editorEscape = vi.fn();
    window.addEventListener('keydown', editorEscape);
    try {
      const { onAdd, trigger, search } = openPicker();
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(onAdd).not.toHaveBeenCalled();
      expect(editorEscape).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', editorEscape);
    }
  });

  it('adds with a click too', () => {
    const { onAdd } = openPicker();
    fireEvent.click(options()[0]);
    expect(onAdd).toHaveBeenCalledWith(COMPONENT_DEFINITIONS[0].type);
  });
});

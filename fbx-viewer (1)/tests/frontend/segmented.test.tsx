import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Segmented, type SegmentedOption } from '../../components/UI/kit';

const options: readonly SegmentedOption<string>[] = [
  { value: 'one', label: 'One', hint: 'First choice' },
  { value: 'two', label: 'Two', disabled: true, hint: 'Unavailable choice' },
  { value: 'three', label: 'Three' },
  { value: 'four', label: 'Four' },
];
const group = () => screen.getByRole('radiogroup', { name: 'Mode' });
const radio = (name: string) => within(group()).getByRole('radio', { name });
const tabStops = () => within(group()).getAllByRole('radio').filter(element => element.tabIndex === 0);

function Fixture({ initial = 'one', choices = options, disabled = false, onChange = () => {} }: {
  initial?: string;
  choices?: readonly SegmentedOption<string>[];
  disabled?: boolean;
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return <Segmented value={value} options={choices} disabled={disabled} label="Mode" onChange={next => { setValue(next); onChange(next); }} />;
}

const focus = (name: string) => act(() => { radio(name).focus(); });
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

function expectSelection(name: string) {
  expect(radio(name)).toBeChecked();
  expect(radio(name)).toHaveFocus();
  expect(tabStops()).toEqual([radio(name)]);
  expect(within(group()).getAllByRole('radio').filter(button => button.getAttribute('aria-checked') === 'true')).toEqual([radio(name)]);
}

describe('Segmented keyboard radio group', () => {
  it('makes the enabled checked option the single Tab entry and preserves labels, hints and click activation', () => {
    const change = vi.fn();
    render(<Fixture initial="three" onChange={change} />);
    expect(tabStops()).toEqual([radio('Three')]);
    expect(radio('Three')).toBeChecked();
    expect(radio('One')).toHaveAttribute('title', 'First choice');
    expect(radio('Two')).toHaveAttribute('title', 'Unavailable choice');
    expect(radio('Two')).toBeDisabled();
    for (const button of within(group()).getAllByRole('radio')) {
      expect(button).toHaveClass('focus-visible:ring-1');
    }
    fireEvent.click(radio('Two'));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(radio('Four'));
    expect(change).toHaveBeenCalledExactlyOnceWith('four');
    expect(radio('Four')).toBeChecked();
    expect(tabStops()).toEqual([radio('Four')]);
  });

  it('moves focus and selection together for all four arrows, wrapping and skipping disabled choices', () => {
    const change = vi.fn();
    render(<Fixture onChange={change} />);
    focus('One');
    expect(press('ArrowRight')).toBe(false);
    expectSelection('Three');
    expect(press('ArrowDown')).toBe(false);
    expectSelection('Four');
    expect(press('ArrowRight')).toBe(false);
    expectSelection('One');
    expect(press('ArrowLeft')).toBe(false);
    expectSelection('Four');
    expect(press('ArrowUp')).toBe(false);
    expectSelection('Three');
    expect(press('ArrowLeft')).toBe(false);
    expectSelection('One');
    expect(change.mock.calls.map(call => call[0])).toEqual(['three', 'four', 'one', 'four', 'three', 'one']);
  });

  it('supports Home and End without sending unchanged values again', () => {
    const change = vi.fn();
    render(<Fixture initial="three" onChange={change} />);
    focus('Three');
    expect(press('Home')).toBe(false);
    expectSelection('One');
    expect(press('Home')).toBe(false);
    expectSelection('One');
    expect(press('End')).toBe(false);
    expectSelection('Four');
    expect(press('End')).toBe(false);
    expectSelection('Four');
    expect(change.mock.calls).toEqual([['one'], ['four']]);
  });

  it('keeps handled keys local while preserving the native button activation and normal Tab behavior', () => {
    const change = vi.fn();
    const workspaceDown = vi.fn();
    const workspaceUp = vi.fn();
    window.addEventListener('keydown', workspaceDown);
    window.addEventListener('keyup', workspaceUp);
    try {
      render(<Fixture onChange={change} />);
      focus('One');
      expect(press('ArrowRight')).toBe(false);
      fireEvent.keyUp(radio('Three'), { key: 'ArrowRight' });
      expectSelection('Three');
      // jsdom does not synthesize the native click for keyboard activation.
      // Leave its default enabled, then dispatch that single button click.
      expect(press(' ')).toBe(true);
      expect(fireEvent.keyUp(radio('Three'), { key: ' ' })).toBe(true);
      fireEvent.click(radio('Three'));
      expect(press('Enter')).toBe(true);
      fireEvent.keyUp(radio('Three'), { key: 'Enter' });
      fireEvent.click(radio('Three'));
      expect(change.mock.calls).toEqual([['three'], ['three'], ['three']]);
      expect(workspaceDown).not.toHaveBeenCalled();
      expect(workspaceUp).not.toHaveBeenCalled();

      expect(press('Tab')).toBe(true);
      expect(fireEvent.keyDown(radio('Three'), { key: 'ArrowRight', ctrlKey: true })).toBe(true);
      expect(workspaceDown).toHaveBeenCalledTimes(2);
      expectSelection('Three');
      expect(change).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener('keydown', workspaceDown);
      window.removeEventListener('keyup', workspaceUp);
    }
  });

  it('derives the Tab entry from external values and changing availability without silently writing a value', () => {
    const change = vi.fn();
    const view = render(<Segmented label="Mode" value="three" options={options} onChange={change} />);
    expect(tabStops()).toEqual([radio('Three')]);
    view.rerender(<Segmented label="Mode" value="four" options={options} onChange={change} />);
    expect(tabStops()).toEqual([radio('Four')]);
    expect(radio('Four')).toBeChecked();

    view.rerender(<Segmented label="Mode" value="two" options={options} onChange={change} />);
    expect(radio('Two')).toBeChecked();
    expect(radio('Two')).toBeDisabled();
    expect(tabStops()).toEqual([radio('One')]);

    view.rerender(<Segmented label="Mode" value="four" options={options.filter(option => option.value !== 'four')} onChange={change} />);
    expect(tabStops()).toEqual([radio('One')]);
    expect(within(group()).queryByRole('radio', { name: 'Four' })).not.toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();

    view.rerender(<Segmented label="Mode" value="missing" options={options} onChange={change} />);
    expect(tabStops()).toEqual([radio('One')]);
    expect(within(group()).queryByRole('radio', { checked: true })).not.toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();

    focus('One');
    expect(press('ArrowRight')).toBe(false);
    expect(radio('Three')).toHaveFocus();
    expect(change).toHaveBeenCalledExactlyOnceWith('three');
  });

  it('has no tab stops for disabled or empty groups and never selects disabled choices', () => {
    const change = vi.fn();
    const view = render(<Segmented label="Mode" value="one" options={options} disabled onChange={change} />);
    expect(group()).toHaveAttribute('aria-disabled', 'true');
    expect(tabStops()).toEqual([]);
    for (const button of within(group()).getAllByRole('radio')) {
      expect(button).toBeDisabled();
      fireEvent.click(button);
      fireEvent.keyDown(button, { key: 'ArrowRight' });
    }
    expect(change).not.toHaveBeenCalled();

    view.rerender(<Segmented label="Mode" value="one" options={options.map(option => ({ ...option, disabled: true }))} onChange={change} />);
    expect(group()).toHaveAttribute('aria-disabled', 'true');
    expect(tabStops()).toEqual([]);
    fireEvent.keyDown(radio('One'), { key: 'ArrowDown' });
    expect(change).not.toHaveBeenCalled();

    view.rerender(<Segmented label="Mode" value="one" options={[]} onChange={change} />);
    expect(within(group()).queryAllByRole('radio')).toEqual([]);
    expect(change).not.toHaveBeenCalled();

    view.rerender(<Segmented label="Mode" value="one" options={options} onChange={change} />);
    expect(group()).not.toHaveAttribute('aria-disabled');
    expect(tabStops()).toEqual([radio('One')]);
  });

  it('does not reselect the only available checked option on wraparound', () => {
    const change = vi.fn();
    render(<Fixture choices={options.map(option => ({ ...option, disabled: option.value !== 'one' }))} onChange={change} />);
    focus('One');
    expect(press('ArrowRight')).toBe(false);
    expect(press('ArrowUp')).toBe(false);
    expectSelection('One');
    expect(change).not.toHaveBeenCalled();
  });
});

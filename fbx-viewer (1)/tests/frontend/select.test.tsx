import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Select } from '../../components/UI/Select';

describe('Select', () => {
  it('exposes listbox semantics and selects with keyboard navigation', () => {
    const onChange = vi.fn();
    render(<Select value="one" onChange={onChange} options={[{ label: 'One', value: 'one' }, { label: 'Two', value: 'two' }]} placeholder="Choose" />);

    const trigger = screen.getByRole('combobox', { name: 'Choose' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option');
    expect(trigger).toHaveAttribute('aria-activedescendant', options[1].id);

    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('two');
  });
});

describe('Select names and placement', () => {
  const options = Array.from({ length: 30 }, (_, index) => ({ label: `Option ${index + 1}`, value: index + 1 }));
  const rect = (element: Element, box: { top: number; left: number; width: number; height: number }) => {
    Object.defineProperty(element, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top, toJSON: () => box }),
    });
  };
  const listHeight = (height: number) => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get() { return (this as HTMLElement).getAttribute('role') === 'listbox' ? height : 0; },
    });
    return () => { if (original) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', original); else delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight; };
  };

  it('is named for what it is for, keeping the placeholder only as a fallback', () => {
    const { rerender } = render(<Select value={1} onChange={vi.fn()} options={options} label="Blend mode" placeholder="Pick one" />);
    expect(screen.getByRole('combobox', { name: 'Blend mode' })).toBeInTheDocument();
    rerender(<Select value={1} onChange={vi.fn()} options={options} placeholder="Pick one" />);
    expect(screen.getByRole('combobox', { name: 'Pick one' })).toBeInTheDocument();
    rerender(<><span id="blend-heading">Blend</span><Select value={1} onChange={vi.fn()} options={options} labelledBy="blend-heading" placeholder="Pick one" /></>);
    expect(screen.getByRole('combobox', { name: 'Blend' })).toBeInTheDocument();
    rerender(<><label htmlFor="blend-field">Layer blend</label><Select id="blend-field" value={1} onChange={vi.fn()} options={options} /></>);
    expect(screen.getByRole('combobox', { name: 'Layer blend' })).toBeInTheDocument();
  });

  it('keeps the highlighted row in sight as the keys move it', () => {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push((this as Element).id); };
    const row = (index: number) => screen.getAllByRole('option')[index].id;
    try {
      render(<Select value={15} onChange={vi.fn()} options={options} label="Pick" />);
      const trigger = screen.getByRole('combobox', { name: 'Pick' });
      fireEvent.keyDown(trigger, { key: 'Enter' });
      expect(scrolled.at(-1)).toBe(row(14));
      fireEvent.keyDown(trigger, { key: 'End' });
      expect(scrolled.at(-1)).toBe(row(29));
      fireEvent.keyDown(trigger, { key: 'Home' });
      expect(scrolled.at(-1)).toBe(row(0));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('closes on Tab and on Escape without choosing anything', () => {
    const onChange = vi.fn();
    render(<Select value={1} onChange={onChange} options={options} label="Pick" />);
    const trigger = screen.getByRole('combobox', { name: 'Pick' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Tab' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    // Focus leaving for somewhere else closes it too.
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.blur(trigger, { relatedTarget: document.body });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('opens above a control near the bottom, inside the window, and follows it as panels scroll', () => {
    const restore = listHeight(200);
    try {
      render(<Select value={1} onChange={vi.fn()} options={options} label="Pick" />);
      const trigger = screen.getByRole('combobox', { name: 'Pick' });
      const box = trigger.parentElement!;
      rect(box, { top: window.innerHeight - 40, left: window.innerWidth - 60, width: 120, height: 24 });
      fireEvent.click(trigger);
      const list = screen.getByRole('listbox');
      expect(list.style.position).toBe('fixed');
      expect(list.style.top).toBe('');
      expect(list.style.bottom).toBe(`${40 + 4}px`);
      expect(list.style.maxHeight).toBe('240px');
      // Its right edge stays inside the window.
      expect(Number.parseFloat(list.style.left) + Number.parseFloat(list.style.width)).toBeLessThanOrEqual(window.innerWidth - 8);

      // A panel around it scrolls the control up the window: the list goes below it again.
      rect(box, { top: 100, left: 20, width: 120, height: 24 });
      fireEvent.scroll(document.body);
      expect(list.style.top).toBe(`${124 + 4}px`);
      expect(list.style.bottom).toBe('');
      expect(list.style.left).toBe('20px');
    } finally {
      restore();
    }
  });
});

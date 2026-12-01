import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScrubbableInput } from '../../components/UI/Properties/ScrubbableInput';

const scrub = () => screen.getByRole('button', { name: 'Scrub X' });
const readout = () => screen.getByRole('button', { name: 'Edit X' });

const Controlled = ({ initial = 0, step, accept = (value: number) => value, onRequest }: {
  initial?: number;
  step: number;
  accept?: (value: number) => number;
  onRequest?: (value: number) => void;
}) => {
  const [value, setValue] = useState(initial);
  return <ScrubbableInput label="X" step={step} value={value} onChange={(next) => {
    onRequest?.(next);
    setValue(accept(next));
  }} />;
};

describe('ScrubbableInput', () => {
  it('supports keyboard adjustment on the focused scrub surface', () => {
    const onChange = vi.fn();
    render(<ScrubbableInput label="X" value={10} step={1} onChange={onChange} />);

    fireEvent.keyDown(screen.getByRole('button', { name: 'Scrub X' }), { key: 'ArrowUp' });
    expect(onChange).toHaveBeenCalledWith(11);
  });

  it('cleans up the resize cursor when pointer capture is cancelled', () => {
    render(<ScrubbableInput label="X" value={10} step={1} onChange={() => undefined} />);
    const scrub = screen.getByRole('button', { name: 'Scrub X' });
    fireEvent.pointerDown(scrub, { pointerId: 1, clientX: 20 });
    expect(document.body.style.cursor).toBe('ew-resize');
    fireEvent.pointerCancel(scrub, { pointerId: 1 });
    expect(document.body.style.cursor).toBe('');
  });

  it.each([[1, 0.1], [0.1, 0.01], [0.01, 0.001]])('shows every fine keyboard adjustment at step %s', (step, fine) => {
    const onRequest = vi.fn();
    render(<Controlled step={step} onRequest={onRequest} />);
    expect(readout()).toHaveTextContent(/^0$/);

    fireEvent.keyDown(scrub(), { key: 'ArrowRight', shiftKey: true });
    expect(onRequest).toHaveBeenLastCalledWith(fine);
    expect(readout().textContent).toBe(String(fine));
    fireEvent.keyDown(scrub(), { key: 'ArrowLeft', shiftKey: true });
    expect(readout().textContent).toBe('0');
    fireEvent.keyDown(scrub(), { key: 'ArrowDown', shiftKey: true });
    expect(onRequest).toHaveBeenLastCalledWith(-fine);
    expect(readout().textContent).toBe(String(-fine));
    fireEvent.keyDown(scrub(), { key: 'ArrowUp' });
    expect(readout().textContent).toBe(String(Number((step - fine).toFixed(6))));
  });

  it.each([[1, 0.1], [0.1, 0.01], [0.01, 0.001]])('shows accepted fine drag values at step %s, including after cancellation', (step, fine) => {
    const onRequest = vi.fn();
    render(<Controlled step={step} onRequest={onRequest} />);
    fireEvent.pointerDown(scrub(), { pointerId: 1, clientX: 20 });
    fireEvent.pointerMove(scrub(), { pointerId: 1, clientX: 22, shiftKey: true });
    expect(onRequest).toHaveBeenLastCalledWith(fine);
    expect(readout().textContent).toBe(String(fine));
    fireEvent.pointerCancel(scrub(), { pointerId: 1 });
    expect(readout().textContent).toBe(String(fine));
    expect(document.body.style.cursor).toBe('');
  });

  it('uses the accepted controlled value when keyboard, pointer and typed requests are clamped or rejected', () => {
    const onRequest = vi.fn();
    render(<Controlled initial={0.9} step={1} accept={(value) => Math.min(1, Math.max(0, value))} onRequest={onRequest} />);
    fireEvent.keyDown(scrub(), { key: 'ArrowRight' });
    expect(onRequest).toHaveBeenLastCalledWith(1.9);
    expect(readout().textContent).toBe('1');
    // At the limit, the parent may not render again. The readout must still show 1.
    fireEvent.keyDown(scrub(), { key: 'ArrowRight', shiftKey: true });
    expect(onRequest).toHaveBeenLastCalledWith(1.1);
    expect(readout().textContent).toBe('1');

    fireEvent.pointerDown(scrub(), { pointerId: 1, clientX: 20 });
    fireEvent.pointerMove(scrub(), { pointerId: 1, clientX: 24 });
    expect(onRequest).toHaveBeenLastCalledWith(3);
    expect(readout().textContent).toBe('1');
    fireEvent.pointerUp(scrub(), { pointerId: 1 });
    expect(readout().textContent).toBe('1');

    fireEvent.click(readout());
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '-0.125' } });
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Enter' });
    expect(onRequest).toHaveBeenLastCalledWith(-0.125);
    expect(readout().textContent).toBe('0');
  });

  it('preserves typed precision on blur, re-entry and Escape without adding padded zeros', () => {
    const onRequest = vi.fn();
    render(<Controlled initial={0.000123456789} step={1} onRequest={onRequest} />);
    expect(readout().textContent).toBe('0.000123456789');
    fireEvent.click(readout());
    expect(screen.getByRole('spinbutton')).toHaveValue(0.000123456789);
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1.23456789' } });
    fireEvent.blur(screen.getByRole('spinbutton'));
    expect(onRequest).toHaveBeenLastCalledWith(1.23456789);
    expect(readout().textContent).toBe('1.23456789');
    expect(readout()).toHaveAttribute('title', 'Click to edit: 1.23456789');

    fireEvent.click(readout());
    expect(screen.getByRole('spinbutton')).toHaveValue(1.23456789);
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '42' } });
    onRequest.mockClear();
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Escape' });
    expect(onRequest).not.toHaveBeenCalled();
    expect(readout().textContent).toBe('1.23456789');
  });

  it('rounds adjustment arithmetic consistently and shows external value changes without stale text', () => {
    const onRequest = vi.fn();
    const { rerender } = render(<ScrubbableInput label="X" value={0.28} step={0.1} onChange={onRequest} />);
    fireEvent.keyDown(scrub(), { key: 'ArrowRight', shiftKey: true });
    expect(onRequest).toHaveBeenLastCalledWith(0.29);
    // A controlled consumer that rejects the request keeps the original display.
    expect(readout().textContent).toBe('0.28');
    rerender(<ScrubbableInput label="X" value={0.29} step={0.1} onChange={onRequest} />);
    fireEvent.keyDown(scrub(), { key: 'ArrowRight', shiftKey: true });
    expect(onRequest).toHaveBeenLastCalledWith(0.3);
    rerender(<ScrubbableInput label="X" value={0.3} step={0.1} onChange={onRequest} />);
    expect(readout().textContent).toBe('0.3');
    rerender(<ScrubbableInput label="X" value={-0.00001} step={1} onChange={onRequest} />);
    expect(readout().textContent).toBe('-0.00001');
  });
});

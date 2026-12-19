import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PanelEdge, usePanelWidth } from '../../components/UI/kit';

const Harness = ({ side, initial = 300 }: { side: 'left' | 'right'; initial?: number }) => {
  const panel = usePanelWidth('test.panel', initial, 200, 400);
  return (
    <div>
      <output aria-label="Width">{panel.width}</output>
      <PanelEdge side={side} width={panel.width} onResize={panel.setWidth} onDone={panel.save} min={panel.min} max={panel.max} label="Resize the test panel" />
    </div>
  );
};

const edge = () => screen.getByRole('separator', { name: 'Resize the test panel' });
const stored = () => window.localStorage.getItem('auvra.panel.test.panel');

describe('a panel edge', () => {
  afterEach(() => window.localStorage.clear());

  it('can be reached with Tab and says its width and range', () => {
    render(<Harness side="left" />);
    expect(edge().tabIndex).toBe(0);
    expect(edge().getAttribute('aria-valuenow')).toBe('300');
    expect(edge().getAttribute('aria-valuemin')).toBe('200');
    expect(edge().getAttribute('aria-valuemax')).toBe('400');
    expect(edge().getAttribute('aria-orientation')).toBe('vertical');
  });

  it('moves with the arrow keys the same way for a panel on either side, and saves each change', () => {
    const { unmount } = render(<Harness side="left" />);
    edge().focus();
    fireEvent.keyDown(edge(), { key: 'ArrowRight' });
    expect(edge().getAttribute('aria-valuenow')).toBe('308');
    expect(stored()).toBe('308');
    fireEvent.keyDown(edge(), { key: 'ArrowLeft', shiftKey: true });
    expect(edge().getAttribute('aria-valuenow')).toBe('260');
    expect(stored()).toBe('260');
    expect(document.activeElement).toBe(edge());
    unmount();
    window.localStorage.clear();

    // A panel on the right grows as its edge moves left.
    render(<Harness side="right" />);
    fireEvent.keyDown(edge(), { key: 'ArrowLeft' });
    expect(edge().getAttribute('aria-valuenow')).toBe('308');
    fireEvent.keyDown(edge(), { key: 'ArrowRight' });
    expect(edge().getAttribute('aria-valuenow')).toBe('300');
  });

  it('stops at the narrowest and widest, with Home and End going straight there', () => {
    render(<Harness side="left" initial={396} />);
    fireEvent.keyDown(edge(), { key: 'ArrowRight', shiftKey: true });
    expect(edge().getAttribute('aria-valuenow')).toBe('400');
    fireEvent.keyDown(edge(), { key: 'Home' });
    expect(edge().getAttribute('aria-valuenow')).toBe('200');
    fireEvent.keyDown(edge(), { key: 'ArrowLeft' });
    expect(edge().getAttribute('aria-valuenow')).toBe('200');
    fireEvent.keyDown(edge(), { key: 'End' });
    expect(edge().getAttribute('aria-valuenow')).toBe('400');
    expect(stored()).toBe('400');
  });

  it('keeps a saved width across a restart, and ignores one out of range', () => {
    window.localStorage.setItem('auvra.panel.test.panel', '250');
    const { unmount } = render(<Harness side="left" />);
    expect(edge().getAttribute('aria-valuenow')).toBe('250');
    unmount();
    window.localStorage.setItem('auvra.panel.test.panel', '9000');
    render(<Harness side="left" />);
    expect(edge().getAttribute('aria-valuenow')).toBe('300');
  });

  it('leaves other keys alone', () => {
    render(<Harness side="left" />);
    const event = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    edge().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(edge().getAttribute('aria-valuenow')).toBe('300');
  });

  it('saves a dragged width when the drag ends', () => {
    render(<Harness side="left" />);
    const target = edge() as HTMLElement & { setPointerCapture: (id: number) => void };
    target.setPointerCapture = () => undefined;
    fireEvent.pointerDown(target, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(target, { clientX: 150, pointerId: 1 });
    fireEvent.pointerUp(target, { clientX: 150, pointerId: 1 });
    expect(edge().getAttribute('aria-valuenow')).toBe('350');
    expect(stored()).toBe('350');
  });
});

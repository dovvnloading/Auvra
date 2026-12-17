import React, { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Popover } from '../../components/UI/kit';

beforeAll(() => {
    if (!('ResizeObserver' in globalThis)) {
        (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    }
});

let anchorBox = { top: 100, left: 40, width: 80, height: 24 };
const placeAnchor = (element: Element) => Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ ...anchorBox, right: anchorBox.left + anchorBox.width, bottom: anchorBox.top + anchorBox.height, x: anchorBox.left, y: anchorBox.top, toJSON: () => anchorBox }),
});

const Harness: React.FC<{ onClose: () => void; width?: number }> = ({ onClose, width = 320 }) => {
    const anchor = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    return (
        <>
            <button type="button" ref={(element) => { anchor.current = element; if (element) placeAnchor(element); }} onClick={() => setOpen(true)}>Colour</button>
            <Popover anchor={anchor} open={open} onClose={() => { onClose(); setOpen(false); }} width={width} label="Colour picker">
                <button type="button">Inside</button>
            </Popover>
        </>
    );
};

afterEach(() => { anchorBox = { top: 100, left: 40, width: 80, height: 24 }; });

describe('the shared popover', () => {
    it('follows its control as the panel around it scrolls', () => {
        render(<Harness onClose={vi.fn()} />);
        fireEvent.click(screen.getByRole('button', { name: 'Colour' }));
        const panel = screen.getByRole('dialog', { name: 'Colour picker' });
        expect(panel.style.top).toBe(`${124 + 4}px`);
        anchorBox = { ...anchorBox, top: 60 };
        fireEvent.scroll(document.body);
        expect(panel.style.top).toBe(`${84 + 4}px`);
    });

    it('closes rather than float detached once its control scrolls out of sight', () => {
        const onClose = vi.fn();
        render(<Harness onClose={onClose} />);
        fireEvent.click(screen.getByRole('button', { name: 'Colour' }));
        anchorBox = { ...anchorBox, top: -200 };
        fireEvent.scroll(document.body);
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog', { name: 'Colour picker' })).toBeNull();
    });

    it('fits a narrow window and scrolls what does not fit', () => {
        render(<Harness onClose={vi.fn()} width={window.innerWidth + 400} />);
        fireEvent.click(screen.getByRole('button', { name: 'Colour' }));
        const panel = screen.getByRole('dialog', { name: 'Colour picker' });
        expect(panel.style.width).toBe(`${window.innerWidth - 16}px`);
        expect(panel.style.left).toBe('8px');
        expect(panel.className).toContain('overflow-y-auto');
        expect(Number.parseFloat(panel.style.maxHeight)).toBe(window.innerHeight - 124 - 8 - 4);
    });
});

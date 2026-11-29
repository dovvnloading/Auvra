import { describe, expect, it, vi } from 'vitest';
import { trackBrushPointer } from '../../components/Environment/brushPointer';

const dispatch = (type: string, pointerId: number, target: EventTarget = window) => {
    target.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true }));
};

describe('continuous environment brush pointer ownership', () => {
    it.each(['pointerup', 'pointercancel', 'lostpointercapture'] as const)('ends only the owning pointer on %s', event => {
        const end = vi.fn();
        const gesture = trackBrushPointer(end);
        try {
            expect(gesture.begin(1)).toBe(true);
            expect(gesture.begin(2)).toBe(false);
            dispatch(event, 2);
            expect(gesture.active).toBe(true);
            expect(gesture.owns(1)).toBe(true);
            expect(end).not.toHaveBeenCalled();

            dispatch(event, 1);
            expect(gesture.active).toBe(false);
            expect(end).toHaveBeenCalledExactlyOnceWith(event === 'pointerup' ? 'released' : 'interrupted');
            dispatch('pointerup', 1);
            dispatch('lostpointercapture', 1);
            window.dispatchEvent(new Event('blur'));
            expect(end).toHaveBeenCalledTimes(1);

            expect(gesture.begin(2)).toBe(true);
            dispatch('pointerup', 1);
            expect(gesture.active).toBe(true);
            dispatch('pointerup', 2);
            expect(end).toHaveBeenCalledTimes(2);
        } finally {
            gesture.dispose();
        }
    });

    it('receives a cancellation even when the target stops bubbling', () => {
        const end = vi.fn();
        const gesture = trackBrushPointer(end);
        const element = document.createElement('div');
        document.body.append(element);
        element.addEventListener('pointercancel', event => event.stopPropagation());
        try {
            gesture.begin(4);
            dispatch('pointercancel', 4, element);
            expect(end).toHaveBeenCalledExactlyOnceWith('interrupted');
        } finally {
            gesture.dispose();
            element.remove();
        }
    });

    it('finalizes blur and disposal once and removes the listeners', () => {
        const end = vi.fn();
        const gesture = trackBrushPointer(end);
        gesture.begin(5);
        window.dispatchEvent(new Event('blur'));
        dispatch('pointercancel', 5);
        expect(end).toHaveBeenCalledExactlyOnceWith('interrupted');
        gesture.begin(6);
        gesture.dispose();
        gesture.dispose();
        dispatch('pointerup', 6);
        expect(end).toHaveBeenCalledTimes(2);
        expect(gesture.begin(7)).toBe(false);
    });
});

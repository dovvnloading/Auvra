import { describe, expect, it } from 'vitest';
import { layPathAgain } from '../../components/Texturing/Paint/pathLaying';
import type { HistoryEntry } from '../../texturing/paint/strokes';

/** A paint history whose "pixels" are the list of steps applied. */
const history = (...applied: string[]) => {
    const past = applied.map((label) => ({ label }) as unknown as HistoryEntry);
    const future: HistoryEntry[] = [];
    const session = {
        get latest() { return past[past.length - 1] ?? null; },
        undo() { const entry = past.pop(); if (entry) future.push(entry); },
        redoStep(entry: HistoryEntry) {
            if (future[future.length - 1] !== entry) return false;
            past.push(future.pop()!);
            return true;
        },
    };
    return { session, past, future, labels: () => past.map((entry) => (entry as unknown as { label: string }).label) };
};
const step = (label: string) => ({ label }) as unknown as HistoryEntry;

describe('laying a path on again', () => {
    it('replaces the last copy with the new one', async () => {
        const { session, past, labels } = history('brush', 'path');
        const last = past[1];
        const made = step('path again');
        expect(await layPathAgain(session, last, () => made)).toBe(made);
        // The caller records the new copy; the old one was taken back.
        expect(labels()).toEqual(['brush']);
    });

    it('brings the last copy back when the new one fails', async () => {
        const { session, past, future, labels } = history('brush', 'path');
        const last = past[1];
        await expect(layPathAgain(session, last, async () => { throw new Error('GPU lost'); })).rejects.toThrow('GPU lost');
        expect(labels()).toEqual(['brush', 'path']);
        expect(future).toEqual([]);
    });

    it('brings the last copy back when the new one lays nothing', async () => {
        const { session, past, labels } = history('brush', 'path');
        expect(await layPathAgain(session, past[1], () => null)).toBeNull();
        expect(labels()).toEqual(['brush', 'path']);
    });

    it('leaves an older copy alone when other changes came after it', async () => {
        const { session, past, labels } = history('path', 'brush');
        const made = step('path again');
        expect(await layPathAgain(session, past[0], () => made)).toBe(made);
        expect(labels()).toEqual(['path', 'brush']);
    });

    it('does not redo over a change made while the new copy was drawn', async () => {
        const { session, past, future, labels } = history('brush', 'path');
        const last = past[1];
        await layPathAgain(session, last, async () => {
            // Something else is recorded meanwhile, which clears what redo would bring back.
            past.push(step('fill'));
            future.length = 0;
            return null;
        });
        expect(labels()).toEqual(['brush', 'fill']);
    });
});

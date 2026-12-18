import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { useEditorHistory } from '../../utils/history';
import { useHUDAIConversation } from '../../components/HUDEditor/AIChatPanel';

/** A value whose restore is saved somewhere that can refuse it. */
const mountSaved = () => {
    const outcomes: Array<{ resolve: () => void; reject: (cause: Error) => void }> = [];
    const view = renderHook(() => {
        const [value, setValue] = useState('a');
        const history = useEditorHistory<string>({
            value,
            active: false,
            apply: (restored) => new Promise<void>((resolve, reject) => {
                outcomes.push({
                    resolve: () => { setValue(restored); resolve(); },
                    reject,
                });
            }),
        });
        return { value, setValue, history };
    });
    return { ...view, outcomes };
};

describe('useEditorHistory with a restore that is saved', () => {
    it('keeps the step undoable when the save is refused, and undoes it on retry', async () => {
        const { result, outcomes } = mountSaved();
        act(() => { result.current.history.record('a'); result.current.setValue('b'); });
        act(() => { result.current.history.record('b'); result.current.setValue('c'); });

        act(() => result.current.history.undo());
        expect(result.current.history.pending).toBe(true);
        expect(result.current.history.canUndo).toBe(false);
        // A second press while the first is still saving does nothing.
        act(() => result.current.history.undo());
        expect(outcomes).toHaveLength(1);

        await act(async () => { outcomes[0].reject(new Error('Host refused')); });
        expect(result.current.history.pending).toBe(false);
        expect(result.current.value).toBe('c');
        expect(result.current.history.canUndo).toBe(true);
        expect(result.current.history.canRedo).toBe(false);

        act(() => result.current.history.undo());
        await act(async () => { outcomes[1].resolve(); });
        expect(result.current.value).toBe('b');
        expect(result.current.history.canUndo).toBe(true);
        expect(result.current.history.canRedo).toBe(true);
    });

    it('keeps the step redoable when a redo is refused', async () => {
        const { result, outcomes } = mountSaved();
        act(() => { result.current.history.record('a'); result.current.setValue('b'); });
        act(() => result.current.history.undo());
        await act(async () => { outcomes[0].resolve(); });
        expect(result.current.value).toBe('a');

        act(() => result.current.history.redo());
        await act(async () => { outcomes[1].reject(new Error('Host refused')); });
        expect(result.current.value).toBe('a');
        expect(result.current.history.canRedo).toBe(true);
        expect(result.current.history.canUndo).toBe(false);
    });

    it('does not put a refused step back over a newer edit', async () => {
        const { result, outcomes } = mountSaved();
        act(() => { result.current.history.record('a'); result.current.setValue('b'); });
        act(() => result.current.history.undo());
        act(() => { result.current.history.record('b'); result.current.setValue('x'); });
        await act(async () => { outcomes[0].reject(new Error('Host refused')); });
        expect(result.current.value).toBe('x');
        act(() => result.current.history.undo());
        expect(outcomes).toHaveLength(2);
    });

    it('still applies plain synchronous restores at once', () => {
        const { result } = renderHook(() => {
            const [value, setValue] = useState(1);
            const history = useEditorHistory<number>({ value, active: false, apply: setValue });
            return { value, setValue, history };
        });
        act(() => { result.current.history.record(1); result.current.setValue(2); });
        act(() => result.current.history.undo());
        expect(result.current.value).toBe(1);
        expect(result.current.history.canRedo).toBe(true);
        expect(result.current.history.pending).toBe(false);
    });
});

describe('useHUDAIConversation', () => {
    it('keeps a conversation per project and drops late updates from another one', () => {
        const { result, rerender } = renderHook(({ key }) => useHUDAIConversation(key), { initialProps: { key: 'p1:hud' } });
        act(() => result.current[1](current => ({ ...current, approvedTransactionId: 'tx-1' })));
        expect(result.current[0].approvedTransactionId).toBe('tx-1');
        const lateUpdate = result.current[1];

        rerender({ key: 'p2:hud' });
        expect(result.current[0].approvedTransactionId).toBeNull();
        act(() => lateUpdate(current => ({ ...current, approvedTransactionId: 'tx-late' })));
        expect(result.current[0].approvedTransactionId).toBeNull();

        act(() => result.current[1](current => ({ ...current, input: 'draft' })));
        expect(result.current[0].input).toBe('draft');
        expect(result.current[0].approvedTransactionId).toBeNull();
    });
});

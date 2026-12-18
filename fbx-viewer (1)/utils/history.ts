import { useCallback, useEffect, useRef, useState } from 'react';

/** Bounded undo/redo stack of immutable snapshots. */
export interface History<T> {
    push(snapshot: T): void;
    undo(current: T): T | null;
    redo(current: T): T | null;
    clear(): void;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
}

export const createHistory = <T,>(limit = 100): History<T> => {
    const past: T[] = [];
    const future: T[] = [];
    return {
        push(snapshot) {
            past.push(snapshot);
            if (past.length > limit) past.shift();
            future.length = 0;
        },
        undo(current) {
            const previous = past.pop();
            if (previous === undefined) return null;
            future.push(current);
            return previous;
        },
        redo(current) {
            const next = future.pop();
            if (next === undefined) return null;
            past.push(current);
            return next;
        },
        clear() {
            past.length = 0;
            future.length = 0;
        },
        get canUndo() { return past.length > 0; },
        get canRedo() { return future.length > 0; },
    };
};

/** True for text fields and other inputs, where editor shortcuts must leave keys alone. */
export const isEditableTarget = (target: EventTarget | null) => {
    const element = target as HTMLElement | null;
    return !!element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName));
};

/**
 * Undo/redo for an editor whose state is a single value.
 *
 * Call `record()` with the value BEFORE applying a change; `undo()`/`redo()` call `apply` with the
 * restored value. While `active` is true, Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z are handled (outside text fields).
 * `resetKey` clears the history, e.g. when a different document is opened.
 *
 * `apply` may return a promise when restoring has to be saved somewhere. The step then only counts
 * once that promise resolves (to anything but `false`): if it rejects or resolves `false`, the undo
 * and redo stacks go back exactly as they were, so the step can be tried again. Undo and Redo do
 * nothing while a step is still being applied.
 */
export const useEditorHistory = <T,>({ value, apply, active, resetKey, limit }: {
    value: T;
    apply: (restored: T) => void | boolean | Promise<unknown>;
    active: boolean;
    resetKey?: unknown;
    limit?: number;
}) => {
    const historyRef = useRef<History<T>>(createHistory<T>(limit));
    const valueRef = useRef(value);
    valueRef.current = value;
    const applyRef = useRef(apply);
    applyRef.current = apply;
    // Changes whenever the stacks are redefined (a new step or a reset), so a
    // late failure cannot put back a step that no longer belongs there.
    const epochRef = useRef(0);
    const [pending, setPending] = useState(false);
    const pendingRef = useRef(false);
    const [, setVersion] = useState(0);
    const bump = useCallback(() => setVersion(version => version + 1), []);

    useEffect(() => {
        historyRef.current.clear();
        epochRef.current += 1;
        bump();
    }, [resetKey, bump]);

    const record = useCallback((before: T = valueRef.current) => {
        historyRef.current.push(before);
        epochRef.current += 1;
        bump();
    }, [bump]);

    const travel = useCallback((direction: 'undo' | 'redo') => {
        if (pendingRef.current) return;
        const history = historyRef.current;
        const restored = direction === 'undo' ? history.undo(valueRef.current) : history.redo(valueRef.current);
        if (restored === null) return;
        const epoch = epochRef.current;
        // Moving back the other way returns both stacks to exactly where they were.
        const putBack = () => {
            if (epochRef.current !== epoch) return;
            if (direction === 'undo') history.redo(restored);
            else history.undo(restored);
        };
        let result: ReturnType<typeof apply>;
        try {
            result = applyRef.current(restored);
        } catch (cause) {
            putBack();
            bump();
            throw cause;
        }
        if (result === false) { putBack(); bump(); return; }
        if (!result || typeof (result as Promise<unknown>).then !== 'function') { bump(); return; }
        pendingRef.current = true;
        setPending(true);
        bump();
        void (result as Promise<unknown>).then(
            (outcome) => { if (outcome === false) putBack(); },
            () => putBack(),
        ).finally(() => {
            pendingRef.current = false;
            setPending(false);
            bump();
        });
    }, [bump]);

    const undo = useCallback(() => travel('undo'), [travel]);
    const redo = useCallback(() => travel('redo'), [travel]);

    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || isEditableTarget(event.target)) return;
            const key = event.key.toLowerCase();
            if (key === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
            else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); redo(); }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [active, undo, redo]);

    return {
        record, undo, redo,
        /** True while an undo or redo is still being applied. */
        pending,
        canUndo: !pending && historyRef.current.canUndo,
        canRedo: !pending && historyRef.current.canRedo,
    };
};

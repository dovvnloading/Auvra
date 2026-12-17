import React, { useCallback, useEffect, useRef, useState } from 'react';

interface DraftClose {
    /** The draft differs from what the project has. */
    dirty: boolean;
    /** A save is on its way to the project. */
    saving: boolean;
    /** Saves the draft; resolves true once the project has it. */
    save: () => Promise<boolean>;
    /** Whether the draft can be saved at all (a writable project is open). */
    canSave: boolean;
    onClose: () => void;
}

/**
 * Closing a settings panel that holds an unsaved draft. A clean panel closes at once; with unsaved
 * changes, closing asks inside the panel whether to keep editing, discard them or save and close, so
 * a stray click on X or Close never throws a draft away. Nothing closes while a save is under way,
 * and a failed save keeps the draft and the question.
 */
export const useDraftClose = ({ dirty, saving, save, canSave, onClose }: DraftClose) => {
    const [asking, setAsking] = useState(false);
    const keepEditing = useRef<HTMLButtonElement>(null);

    useEffect(() => { if (asking) keepEditing.current?.focus(); }, [asking]);
    // Saved or reverted meanwhile: nothing left to ask about. While a save is under way the draft
    // already shows as stored, and a failed save brings the question back with it.
    useEffect(() => { if (!dirty && !saving) setAsking(false); }, [dirty, saving]);

    const requestClose = useCallback(() => {
        if (saving) return;
        if (dirty) setAsking(true);
        else onClose();
    }, [dirty, onClose, saving]);

    const saveAndClose = async () => {
        if (await save()) onClose();
    };

    const bar = asking ? (
        <div role="alertdialog" aria-label="Unsaved changes" aria-describedby="draft-close-message" className="flex flex-wrap items-center gap-2 border-t border-amber-900/60 bg-amber-950/40 px-5 py-2.5">
            <p id="draft-close-message" className="min-w-0 flex-1 text-xs text-amber-100">
                {canSave ? 'These changes are not saved yet.' : 'These changes are not saved, and cannot be until a writable project is open.'}
            </p>
            <button ref={keepEditing} type="button" disabled={saving} onClick={() => setAsking(false)} className="rounded px-3 py-1.5 text-xs text-gray-200 hover:bg-gray-800 disabled:opacity-50">Keep editing</button>
            <button type="button" disabled={saving} onClick={onClose} className="rounded border border-red-900 px-3 py-1.5 text-xs text-red-200 hover:bg-red-950 disabled:opacity-50">Discard changes</button>
            {canSave && (
                <button type="button" disabled={saving} onClick={() => void saveAndClose()} className="rounded bg-blue-600 px-3 py-1.5 text-xs font-bold text-accent-ink hover:bg-blue-500 disabled:opacity-50">{saving ? 'Saving…' : 'Save and close'}</button>
            )}
        </div>
    ) : null;

    return { requestClose, bar, closeTitle: saving ? 'Wait for the save to finish' : undefined };
};

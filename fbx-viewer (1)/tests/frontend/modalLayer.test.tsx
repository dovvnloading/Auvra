import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetModalLayers, useModalLayer } from '../../components/UI/modalLayer';
import { DialogueEditorModal } from '../../components/Dialogue/DialogueEditorModal';
import { normalizeDialogue } from '../../runtime/dialogue';

const Layer: React.FC<{ name: string; onClose: () => void; children?: React.ReactNode; popup?: boolean }> = ({ name, onClose, children, popup }) => {
    const ref = useRef<HTMLDivElement>(null);
    const keys = useModalLayer(ref, { onEscape: onClose });
    return (
        <div ref={ref} {...keys} role="dialog" aria-label={name}>
            <button type="button">{name} first</button>
            {children}
            <button type="button">{name} last</button>
            {popup && createPortal(<div data-modal-portal=""><button type="button">{name} menu item</button></div>, document.body)}
        </div>
    );
};

/** The editor behind: a button that opens settings, a field, and a window shortcut. */
const Editor: React.FC<{ nested?: boolean; popup?: boolean }> = ({ nested, popup }) => {
    const [open, setOpen] = useState(false);
    const [child, setChild] = useState(false);
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>Open settings</button>
            <input aria-label="Behind" />
            {open && (
                <Layer name="Settings" onClose={() => setOpen(false)} popup={popup}>
                    {nested && <button type="button" onClick={() => setChild(true)}>Pick a model</button>}
                    {child && <Layer name="Picker" onClose={() => setChild(false)} />}
                </Layer>
            )}
        </>
    );
};

const press = (element: Element, key: string, extra: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(element, { key, ...extra });
const focused = () => document.activeElement;
const button = (name: string) => screen.getByRole('button', { name });

const openSettings = () => {
    const opener = button('Open settings');
    opener.focus();
    fireEvent.click(opener);
    return opener;
};

afterEach(() => resetModalLayers());

describe('a modal layer', () => {
    it('takes focus, keeps Tab inside, and gives focus back to what opened it', () => {
        render(<Editor />);
        const opener = openSettings();
        expect(focused()).toBe(button('Settings first'));
        press(button('Settings first'), 'Tab', { shiftKey: true });
        expect(focused()).toBe(button('Settings last'));
        press(button('Settings last'), 'Tab');
        expect(focused()).toBe(button('Settings first'));

        press(button('Settings first'), 'Escape');
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(focused()).toBe(opener);
    });

    it('keeps keys typed inside away from the editor\'s window shortcuts', () => {
        const shortcut = vi.fn();
        window.addEventListener('keydown', shortcut);
        try {
            render(<Editor />);
            openSettings();
            press(button('Settings first'), 'Delete');
            press(button('Settings first'), 'z', { ctrlKey: true });
            expect(shortcut).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener('keydown', shortcut);
        }
    });

    it('swallows keys aimed at the editor behind it and brings focus back', () => {
        const shortcut = vi.fn();
        window.addEventListener('keydown', shortcut);
        try {
            render(<Editor />);
            openSettings();
            const behind = screen.getByLabelText('Behind');
            expect(press(behind, 'Delete')).toBe(false);
            expect(shortcut).not.toHaveBeenCalled();
            expect(focused()).toBe(button('Settings first'));
            // Focus that lands behind some other way is brought back too.
            act(() => behind.focus());
            expect(focused()).toBe(button('Settings first'));
            // Escape aimed at the page closes the layer, as it would with focus inside.
            press(document.body, 'Escape');
            expect(screen.queryByRole('dialog')).toBeNull();
        } finally {
            window.removeEventListener('keydown', shortcut);
        }
    });

    it('lets Tab reach the menus it opened in the page, and keys there stay theirs', () => {
        render(<Editor popup />);
        openSettings();
        const item = button('Settings menu item');
        button('Settings last').focus();
        press(button('Settings last'), 'Tab');
        expect(focused()).toBe(item);
        press(item, 'Tab');
        expect(focused()).toBe(button('Settings first'));
        // A key in the menu is not swallowed as if it were behind the layer.
        act(() => item.focus());
        expect(focused()).toBe(item);
        expect(press(item, 'ArrowDown')).toBe(true);
        expect(focused()).toBe(item);
    });

    it('answers Escape with the top layer alone, and the one under it gets focus back', () => {
        render(<Editor nested />);
        openSettings();
        const pick = button('Pick a model');
        pick.focus();
        fireEvent.click(pick);
        expect(focused()).toBe(button('Picker first'));
        // The layer underneath is out of reach while the picker is open.
        expect(press(button('Settings first'), 'Enter')).toBe(false);
        expect(focused()).toBe(button('Picker first'));
        button('Picker last').focus();
        press(button('Picker last'), 'Tab');
        expect(focused()).toBe(button('Picker first'));

        press(button('Picker first'), 'Escape');
        expect(screen.queryByRole('dialog', { name: 'Picker' })).toBeNull();
        expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
        expect(focused()).toBe(pick);
    });

    it('leaves the keyboard to an app dialog shown above it', () => {
        const onClose = vi.fn();
        const Shown = () => {
            const ref = useRef<HTMLDivElement>(null);
            useModalLayer(ref, { onEscape: onClose });
            return (
                <>
                    <div ref={ref}><button type="button">Inside</button></div>
                    {createPortal(<div data-app-dialog=""><button type="button">Confirm</button></div>, document.body)}
                </>
            );
        };
        render(<Shown />);
        const confirm = button('Confirm');
        act(() => confirm.focus());
        expect(focused()).toBe(confirm);
        expect(press(confirm, 'Escape')).toBe(true);
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe('the Dialogue editor\'s discard question', () => {
    it('keeps the keyboard on its own two buttons, and Escape keeps the draft', () => {
        const onClose = vi.fn();
        const onSave = vi.fn();
        render(<DialogueEditorModal dialogue={normalizeDialogue({})} onSave={onSave} onClose={onClose} />);
        fireEvent.click(button('Add Line'));
        const cancel = button('Cancel');
        cancel.focus();
        fireEvent.click(cancel);

        const question = screen.getByRole('alertdialog', { name: 'Discard changes' });
        const keep = button('Keep Editing');
        const discard = button('Discard');
        expect(focused()).toBe(keep);
        press(keep, 'Tab');
        expect(focused()).toBe(discard);
        press(discard, 'Tab');
        expect(focused()).toBe(keep);
        press(keep, 'Tab', { shiftKey: true });
        expect(focused()).toBe(discard);
        // Save behind the question cannot be reached by the keyboard.
        expect(press(button('Save'), 'Enter')).toBe(false);
        expect(question.contains(focused())).toBe(true);

        press(discard, 'Escape');
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByText('Unsaved changes')).toBeTruthy();
    });
});

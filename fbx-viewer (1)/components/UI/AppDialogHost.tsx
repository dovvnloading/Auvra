import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { settleAppDialog, useAppDialogs, type AppDialogRequest } from '../../utils/appDialogs';

const cancelDialog = (request: AppDialogRequest) =>
    settleAppDialog(request.id, request.kind === 'confirm' ? false : null);

// Only the controls in this form participate in its tab order.
const dialogControls = (overlay: HTMLElement) =>
    Array.from(overlay.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)'));

const focusInitial = (overlay: HTMLElement, selectText = false) => {
    const target = overlay.querySelector<HTMLElement>('[data-dialog-initial-focus]') ?? dialogControls(overlay)[0];
    target?.focus({ preventScroll: true });
    if (selectText && target instanceof HTMLInputElement) target.select();
};

const restoreFocus = (previous: HTMLElement | null) => {
    if (previous?.isConnected && !previous.closest('[inert], [hidden]')) {
        previous.focus({ preventScroll: true });
        if (document.activeElement === previous) return;
    }
    // The confirmed action may have removed its initiating control.
    const fallback = document.getElementById('root') ?? document.body;
    if (fallback.closest('[inert], [hidden]')) return;
    if (fallback.hasAttribute('tabindex')) {
        fallback.focus({ preventScroll: true });
        return;
    }
    // Chromium blurs a focused non-interactive element if its tabindex is removed.
    // Keep the temporary programmatic focus target until the user moves away.
    fallback.setAttribute('tabindex', '-1');
    const release = () => {
        if (fallback.getAttribute('tabindex') === '-1') fallback.removeAttribute('tabindex');
    };
    fallback.focus({ preventScroll: true });
    if (document.activeElement === fallback) fallback.addEventListener('blur', release, { once: true });
    else release();
};

const AppDialogForm: React.FC<{ request: AppDialogRequest }> = ({ request }) => {
    const [value, setValue] = useState(request.defaultValue ?? '');
    const titleId = useId();
    const messageId = useId();

    const cancel = () => cancelDialog(request);
    const accept = () => settleAppDialog(request.id, request.kind === 'prompt' ? value : request.kind === 'confirm' ? true : null);

    const destructive = request.kind === 'confirm' && request.danger;

    return (
        <form
            role={request.kind === 'alert' ? 'alertdialog' : 'dialog'}
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={request.message ? messageId : undefined}
            onSubmit={(event) => {
                event.preventDefault();
                accept();
            }}
            className="w-96 max-w-full space-y-3 rounded-lg border border-gray-700 bg-gray-900 p-4 shadow-2xl"
        >
            <h2 id={titleId} className="text-sm font-bold text-white">{request.title}</h2>
            {request.message && <p id={messageId} className="whitespace-pre-wrap text-xs text-gray-400">{request.message}</p>}
            {request.kind === 'prompt' && (
                <input
                    data-dialog-initial-focus
                    aria-label={request.title}
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    className="w-full rounded border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-gray-100 focus:border-blue-500 focus:outline-none"
                />
            )}
            <div className="flex justify-end gap-2">
                {request.kind !== 'alert' && (
                    <button
                        type="button"
                        data-dialog-cancel
                        data-dialog-initial-focus={destructive || undefined}
                        onClick={cancel}
                        className="rounded px-3 py-1.5 text-xs text-gray-400 hover:bg-gray-800 hover:text-white"
                    >Cancel</button>
                )}
                <button
                    data-dialog-initial-focus={(request.kind !== 'prompt' && !destructive) || undefined}
                    type="submit"
                    className={`rounded px-3 py-1.5 text-xs font-bold text-accent-ink ${request.danger ? 'bg-red-600 hover:bg-red-500' : 'bg-blue-600 hover:bg-blue-500'}`}
                >
                    {request.acceptLabel}
                </button>
            </div>
        </form>
    );
};

// The shell (and its background lock) survives a change to the next queued request.
const AppDialogSession: React.FC<{ request: AppDialogRequest }> = ({ request }) => {
    const overlayRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const overlay = overlayRef.current;
        if (!overlay) return;
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const blocked = new Set<Element>();
        const blockBackground = () => {
            for (const child of Array.from(document.body.children)) {
                if (child === overlay || child.hasAttribute('inert')) continue;
                child.setAttribute('inert', '');
                blocked.add(child);
            }
        };
        blockBackground();
        // Other editor portals can be mounted while the dialog is open.
        const observer = new MutationObserver(blockBackground);
        observer.observe(document.body, { childList: true });

        // Inert prevents browser focus/pointer interaction; this also guards against
        // attempts to move focus out of the active form programmatically.
        const keepFocus = (event: FocusEvent) => {
            if (event.target instanceof Node && !overlay.contains(event.target)) {
                event.stopPropagation();
                focusInitial(overlay);
            }
        };
        document.addEventListener('focusin', keepFocus, true);

        return () => {
            observer.disconnect();
            document.removeEventListener('focusin', keepFocus, true);
            // Leave background elements that were already inert exactly as they were.
            blocked.forEach(element => element.removeAttribute('inert'));
            restoreFocus(previous);
        };
    }, []);

    useLayoutEffect(() => {
        const overlay = overlayRef.current;
        if (!overlay) return;
        focusInitial(overlay, true);
        // Clicking non-interactive text or losing focus can leave document.body as
        // the key target without a focusin event. Do not let those keys reach the editor.
        const guardKey = (event: KeyboardEvent) => {
            if (event.target instanceof Node && overlay.contains(event.target)) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.type === 'keydown') {
                if (event.key === 'Escape') cancelDialog(request);
                else focusInitial(overlay);
            }
        };
        document.addEventListener('keydown', guardKey, true);
        document.addEventListener('keyup', guardKey, true);
        return () => {
            document.removeEventListener('keydown', guardKey, true);
            document.removeEventListener('keyup', guardKey, true);
        };
    }, [request]);

    return (
        <div
            ref={overlayRef}
            data-app-dialog=""
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4"
            onKeyDown={(event) => {
                // Keys stop here so editor hotkeys behind the dialog do not act on them.
                event.stopPropagation();
                if (event.key === 'Escape' ||
                    (event.key === 'Enter' && event.target instanceof HTMLElement && event.target.hasAttribute('data-dialog-cancel'))) {
                    event.preventDefault();
                    cancelDialog(request);
                } else if (event.key === 'Tab') {
                    event.preventDefault();
                    const controls = dialogControls(event.currentTarget);
                    const index = controls.indexOf(document.activeElement as HTMLElement);
                    const next = index === -1
                        ? (event.shiftKey ? controls.length - 1 : 0)
                        : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
                    controls[next]?.focus({ preventScroll: true });
                }
            }}
            onKeyUp={(event) => event.stopPropagation()}
            onPointerDown={(event) => {
                event.stopPropagation();
                // A click on the scrim is not an action and must not drop focus.
                if (event.target === event.currentTarget) event.preventDefault();
            }}
            onPointerUp={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
        >
            {/* A new request starts with its own field value; the shell retains the opener. */}
            <AppDialogForm key={request.id} request={request} />
        </div>
    );
};

/** Draws the oldest unanswered app dialog. Mount once, at the root of the editor. */
export const AppDialogHost: React.FC = () => {
    const [current] = useAppDialogs();
    if (!current) return null;
    return createPortal(<AppDialogSession request={current} />, document.body);
};

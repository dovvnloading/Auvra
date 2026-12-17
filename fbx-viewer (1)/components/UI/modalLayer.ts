import { useCallback, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';

/**
 * One rule for every modal surface: the newest open one owns the keyboard.
 *
 * While a layer is open, focus starts inside it, Tab and Shift+Tab go round its own controls and those
 * of the pop-ups it opened (menus and popovers drawn in document.body), keys aimed anywhere else are
 * swallowed and send focus back into it, and keys typed inside it never reach the editor's window
 * shortcuts. Escape goes to the newest layer only, after any control inside it has had its say: the
 * layer's own key handlers (spread on its element) run after its controls' handlers, pop-ups included,
 * since React passes their keys up through whatever opened them.
 * Closing a layer gives focus back to what opened it, or else to the layer underneath.
 *
 * App dialogs (confirm, prompt) sit above everything and keep their own keyboard handling.
 */

interface Layer {
  element: () => HTMLElement | null;
  escape: () => void;
}

const layers: Layer[] = [];

const FOCUSABLE = [
  'a[href]', 'button:not(:disabled)', 'input:not(:disabled):not([type="hidden"])', 'select:not(:disabled)',
  'textarea:not(:disabled)', '[tabindex]:not([tabindex="-1"])', '[contenteditable]:not([contenteditable="false"])',
].join(',');

/** Pop-ups drawn in document.body on behalf of whatever control opened them. */
export const MODAL_PORTAL_ATTRIBUTE = 'data-modal-portal';
const PORTAL = `[${MODAL_PORTAL_ATTRIBUTE}]`;
const APP_DIALOG = '[data-app-dialog]';

const top = () => layers[layers.length - 1];

// Tab skips what is hidden, file pickers opened by their own buttons, and the unchosen members of a
// group that moves its own focus with the arrows (tabindex -1).
const reachable = (element: HTMLElement) =>
  !element.closest('[inert], [hidden], [aria-hidden="true"]')
  && element.getAttribute('type') !== 'file'
  && element.getAttribute('tabindex') !== '-1';

/** The controls Tab may reach in a layer and the pop-ups it opened, in order. */
export const layerControls = (container: HTMLElement): HTMLElement[] => {
  const own = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
  const lower = layers.slice(0, -1).map((layer) => layer.element()).filter(Boolean) as HTMLElement[];
  const popups = Array.from(document.querySelectorAll<HTMLElement>(PORTAL))
    .filter((popup) => !container.contains(popup) && !lower.some((element) => element.contains(popup)))
    .flatMap((popup) => Array.from(popup.querySelectorAll<HTMLElement>(FOCUSABLE)));
  return [...own, ...popups].filter(reachable);
};

/** Whether a key or focus aimed at this node belongs to the newest layer. */
const ownedByTop = (node: EventTarget | null) => {
  const layer = top();
  const element = layer?.element();
  if (!element || !(node instanceof Node)) return false;
  if (element.contains(node)) return true;
  const popup = node instanceof Element ? node.closest(PORTAL) : node.parentElement?.closest(PORTAL);
  if (!popup) return false;
  // A pop-up opened from a layer underneath is as much in the background as that layer.
  return !layers.slice(0, -1).some((lower) => lower.element()?.contains(popup));
};

const focusInside = (element: HTMLElement) => {
  const initial = element.querySelector<HTMLElement>('[data-modal-initial-focus]')
    ?? element.querySelector<HTMLElement>('[autofocus]')
    ?? layerControls(element)[0];
  if (initial) initial.focus({ preventScroll: true });
  if (document.activeElement !== initial) {
    if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.focus({ preventScroll: true });
  }
};

const appDialogOpen = () => document.querySelector(APP_DIALOG) !== null;

// Before anything else sees a key: one aimed outside the newest layer is not for the background.
const guard = (event: KeyboardEvent) => {
  const layer = top();
  if (!layer || appDialogOpen() || ownedByTop(event.target)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.type !== 'keydown') return;
  if (event.key === 'Escape' && !event.isComposing) layer.escape();
  else {
    const element = layer.element();
    if (element) focusInside(element);
  }
};

// Focus moved to the background some other way (a click on a toast, a removed control): bring it back.
const recapture = (event: FocusEvent) => {
  const layer = top();
  if (!layer || appDialogOpen() || ownedByTop(event.target)) return;
  const element = layer.element();
  if (element) focusInside(element);
};

// A key sent to the window itself has no element at all: it is not for the background either.
const guardWindow = (event: KeyboardEvent) => {
  if (!(event.target instanceof Node)) guard(event);
};

const listen = (on: boolean) => {
  if (on) {
    document.addEventListener('keydown', guard, true);
    document.addEventListener('keyup', guard, true);
    window.addEventListener('keydown', guardWindow, true);
    window.addEventListener('keyup', guardWindow, true);
    document.addEventListener('focusin', recapture, true);
  } else {
    document.removeEventListener('keydown', guard, true);
    document.removeEventListener('keyup', guard, true);
    window.removeEventListener('keydown', guardWindow, true);
    window.removeEventListener('keyup', guardWindow, true);
    document.removeEventListener('focusin', recapture, true);
  }
};

const restore = (opener: HTMLElement | null) => {
  if (opener?.isConnected && !opener.closest('[inert], [hidden]') && (!top() || ownedByTop(opener))) {
    opener.focus({ preventScroll: true });
    if (document.activeElement === opener) return;
  }
  const element = top()?.element();
  if (element) focusInside(element);
};

/**
 * Makes the element a modal layer while `active`, and returns the key handlers to put on that element.
 * `onEscape` runs for an Escape no control inside the layer handled; leave it out where the surface
 * answers Escape itself.
 */
export const useModalLayer = (
  ref: RefObject<HTMLElement | null>,
  options: { active?: boolean; onEscape?: () => void } = {},
) => {
  const { active = true } = options;
  const escape = useRef(options.onEscape);
  escape.current = options.onEscape;
  const own = useRef<Layer | null>(null);

  useLayoutEffect(() => {
    if (!active) return undefined;
    let opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
    const element = ref.current;
    // A control inside that took focus as it appeared (autoFocus) did not open the layer.
    if (opener && element?.contains(opener)) opener = null;
    const layer: Layer = { element: () => ref.current ?? element, escape: () => escape.current?.() };
    own.current = layer;
    if (layers.length === 0) listen(true);
    layers.push(layer);
    if (element && !element.contains(document.activeElement)) focusInside(element);
    return () => {
      if (own.current === layer) own.current = null;
      const index = layers.indexOf(layer);
      if (index >= 0) layers.splice(index, 1);
      if (layers.length === 0) listen(false);
      const focused = document.activeElement;
      // Only take focus back when it was still in this layer or has fallen to the page.
      if (index === layers.length
        && (!focused || focused === document.body || !focused.isConnected || Boolean(element?.contains(focused)))) {
        restore(opener);
      }
    };
  }, [active, ref]);

  const onKeyDown = useCallback((event: ReactKeyboardEvent) => {
    const layer = own.current;
    // Nothing typed in a layer travels on to the editor's shortcuts behind it.
    event.stopPropagation();
    if (!layer || layer !== top() || appDialogOpen() || event.defaultPrevented || event.nativeEvent.isComposing) return;
    const element = layer.element();
    if (!element) return;
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const controls = layerControls(element);
      event.preventDefault();
      if (controls.length === 0) {
        focusInside(element);
        return;
      }
      const index = controls.indexOf(document.activeElement as HTMLElement);
      const next = index === -1
        ? (event.shiftKey ? controls.length - 1 : 0)
        : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      controls[next].focus({ preventScroll: true });
    } else if (event.key === 'Escape') {
      event.preventDefault();
      layer.escape();
    }
  }, []);
  const onKeyUp = useCallback((event: ReactKeyboardEvent) => event.stopPropagation(), []);

  return { onKeyDown, onKeyUp };
};

/** For tests: forget every open layer. */
export const resetModalLayers = () => {
  if (layers.length) listen(false);
  layers.length = 0;
};

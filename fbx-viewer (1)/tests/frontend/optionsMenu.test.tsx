import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { OptionsMenu } from '../../player/OptionsMenu';
import { localization } from '../../runtime/localization';
import { createPlayerOptionsStore, defaultPlayerOptions } from '../../runtime/playerOptions';
import { DEFAULT_GAME_SETTINGS } from '../../runtime/types';

const defaults = defaultPlayerOptions(DEFAULT_GAME_SETTINGS);

// Real observable store, isolated from a player's saved settings by default.
const setup = (store = createPlayerOptionsStore('options-menu-test', defaults, null)) => {
  const update = vi.spyOn(store, 'update');
  const onClose = vi.fn();
  const view = render(<OptionsMenu store={store} onClose={onClose} />);
  return { store, update, onClose, ...view };
};

const trigger = (action = 'Move forward') => screen.getByRole('button', { name: `Rebind ${action}` });
const capture = (action = 'Move forward') => screen.getByRole('group', { name: `Rebinding ${action}` });
const mouseClick = (target: HTMLElement, button = 0) => {
  fireEvent.mouseDown(target, { button });
  fireEvent.mouseUp(target, { button });
  if (button === 0) fireEvent.click(target, { button });
  else fireEvent(target, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button }));
};

const start = (action = 'Move forward') => {
  mouseClick(trigger(action));
  const area = capture(action);
  expect(area).toHaveFocus();
  return area;
};

afterEach(() => {
  localization.reset();
  localization.setLocale(null);
});

describe('OptionsMenu rebind capture', () => {
  it('leaves the saved binding untouched when Back is clicked or the menu is unmounted', () => {
    const { store, update, onClose, unmount } = setup();
    start();
    mouseClick(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
    expect(store.get().bindings).toEqual({});
    expect(screen.queryByRole('group', { name: 'Rebinding Move forward' })).not.toBeInTheDocument();

    start();
    unmount();
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    fireEvent.mouseDown(document.body, { button: 0 });
    expect(update).not.toHaveBeenCalled();
  });

  it('cancels by pointer or Escape without writing, and restores focus', () => {
    const { store, update } = setup();
    start();
    mouseClick(screen.getByRole('button', { name: 'Cancel rebinding' }));
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');

    start();
    const slider = screen.getByRole('slider', { name: 'Mouse sensitivity' });
    slider.focus();
    fireEvent.keyDown(slider, { key: 'Escape', code: 'Escape' });
    expect(trigger()).toHaveFocus();
    expect(screen.queryByRole('group', { name: 'Rebinding Move forward' })).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    expect(store.get().bindings).toEqual({});
  });

  it('switches the pending action without assigning a mouse binding to either action', () => {
    const { store, update } = setup();
    start();
    const jump = start('Jump');
    expect(screen.queryByRole('group', { name: 'Rebinding Move forward' })).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    fireEvent.keyDown(jump, { key: 'j', code: 'KeyJ' });
    expect(store.get().bindings).toEqual({
      Jump: [{ device: 'keyboard', code: 'KeyJ' }, { device: 'gamepad', button: 0 }],
    });
    expect(update).toHaveBeenCalledOnce();
  });

  it('lets ordinary settings receive mouse and keyboard events without changing bindings', () => {
    const { store, update } = setup();
    start();
    const slider = screen.getByRole('slider', { name: 'Mouse sensitivity' });
    mouseClick(slider);
    fireEvent.change(slider, { target: { value: '0.006' } });
    slider.focus();
    expect(fireEvent.keyDown(slider, { key: 'ArrowRight', code: 'ArrowRight' })).toBe(true);
    mouseClick(screen.getByRole('checkbox', { name: 'Invert vertical look' }));
    expect(update).toHaveBeenCalledTimes(2);
    expect(store.get().mouseSensitivity).toBe(0.006);
    expect(store.get().invertY).toBe(!defaults.invertY);
    expect(store.get().bindings).toEqual({});
    expect(capture()).toBeInTheDocument();
  });

  it('resets controls once and disarms capture rather than persisting the Reset click', () => {
    const { store, update } = setup();
    const area = start();
    fireEvent.keyDown(area, { key: 'i', code: 'KeyI' });
    expect(store.get().bindings.MoveForward).toBeDefined();
    update.mockClear();
    start();
    mouseClick(screen.getByRole('button', { name: 'Reset controls' }));
    expect(update).toHaveBeenCalledExactlyOnceWith({ bindings: {} });
    expect(store.get().bindings).toEqual({});
    expect(screen.queryByRole('group', { name: 'Rebinding Move forward' })).not.toBeInTheDocument();
  });

  it('captures a focused key exactly once, keeps existing overrides and gamepad bindings, and consumes the key', () => {
    const { store, update } = setup();
    const jump = start('Jump');
    fireEvent.keyDown(jump, { key: 'j', code: 'KeyJ' });
    update.mockClear();
    const area = start();
    const leak = vi.fn();
    window.addEventListener('keydown', leak);
    try {
      expect(fireEvent.keyDown(area, { key: 'Tab', code: 'Tab' })).toBe(true);
      expect(fireEvent.keyDown(area, { key: 'i', code: 'KeyI', repeat: true })).toBe(false);
      expect(update).not.toHaveBeenCalled();
      leak.mockClear();
      expect(fireEvent.keyDown(area, { key: 'i', code: 'KeyI' })).toBe(false);
      expect(leak).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', leak);
    }
    expect(store.get().bindings).toEqual({
      Jump: [{ device: 'keyboard', code: 'KeyJ' }, { device: 'gamepad', button: 0 }],
      MoveForward: [{ device: 'keyboard', code: 'KeyI' }, { device: 'gamepadAxis', axis: 1, direction: -1 }],
    });
    expect(update).toHaveBeenCalledOnce();
    expect(trigger()).toHaveFocus();
  });

  it.each([0, 1, 2, 3, 4])('captures mouse button %i only on the dedicated surface and consumes the gesture', button => {
    const { store, update } = setup();
    const area = start();
    const leak = vi.fn();
    const events = ['mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu'];
    events.forEach(type => window.addEventListener(type, leak));
    try {
      expect(fireEvent.mouseDown(area, { button })).toBe(false);
      expect(update).not.toHaveBeenCalled();
      expect(fireEvent.mouseUp(area, { button })).toBe(false);
      if (button === 2) expect(fireEvent.contextMenu(area, { button })).toBe(false);
      if (button === 0) expect(fireEvent.click(area, { button })).toBe(false);
      else expect(fireEvent(area, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button }))).toBe(false);
      expect(leak).not.toHaveBeenCalled();
    } finally {
      events.forEach(type => window.removeEventListener(type, leak));
    }
    expect(update).toHaveBeenCalledOnce();
    expect(store.get().bindings.MoveForward).toEqual([
      { device: 'mouse', button }, { device: 'gamepadAxis', axis: 1, direction: -1 },
    ]);
    expect(trigger()).toHaveFocus();
  });

  it('only persists an accepted binding in a disposable profile, preserving custom pad overrides', () => {
    const gameId = 'options-menu-persistence-test';
    const key = 'auvra.options.' + gameId;
    window.localStorage.removeItem(key);
    try {
      const store = createPlayerOptionsStore(gameId, defaults, window.localStorage);
      store.update({ bindings: { MoveForward: [
        { device: 'keyboard', code: 'KeyY' },
        { device: 'gamepad', button: 5 },
        { device: 'gamepadAxis', axis: 2, direction: 1 },
      ] } });
      const before = window.localStorage.getItem(key);
      const { update } = setup(store);
      start();
      mouseClick(screen.getByRole('button', { name: 'Cancel rebinding' }));
      expect(window.localStorage.getItem(key)).toBe(before);
      expect(update).not.toHaveBeenCalled();
      const area = start();
      mouseClick(area, 2);
      expect(update).toHaveBeenCalledOnce();
      expect(createPlayerOptionsStore(gameId, defaults, window.localStorage).get().bindings.MoveForward).toEqual([
        { device: 'mouse', button: 2 },
        { device: 'gamepad', button: 5 },
        { device: 'gamepadAxis', axis: 2, direction: 1 },
      ]);
    } finally {
      window.localStorage.removeItem(key);
    }
  });

  it('uses the project localization table for the capture action, instructions and cancel control', () => {
    localization.load({ defaultLocale: 'en', locales: { en: {
      'ui.options.action.MoveForward': 'Avancer',
      'ui.options.rebindAction': 'Modifier {action}',
      'ui.options.captureAction': 'Modifier la commande {action}',
      'ui.options.captureInstructions': 'Appuyez sur une touche.',
      'ui.options.cancelRebind': 'Annuler',
    } } });
    setup();
    mouseClick(screen.getByRole('button', { name: 'Modifier Avancer' }));
    expect(screen.getByRole('group', { name: 'Modifier la commande Avancer' })).toHaveAccessibleDescription('Appuyez sur une touche.');
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
  });
});

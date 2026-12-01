import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it } from 'vitest';
import { AppDialogHost } from '../../components/UI/AppDialogHost';
import { appAlert, appConfirm, appPrompt } from '../../utils/appDialogs';

describe('app dialogs', () => {
  it('resolves a prompt with the typed text when submitted', async () => {
    render(<AppDialogHost />);
    let answer: Promise<string | null> = Promise.resolve(null);
    act(() => { answer = appPrompt('New prefab', { defaultValue: 'Rock' }); });
    const field = screen.getByRole('textbox', { name: 'New prefab' });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'Boulder' } });
    fireEvent.submit(screen.getByRole('dialog'));
    await expect(answer).resolves.toBe('Boulder');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('answers a confirm with false on Escape and keeps the key from the editor', async () => {
    const editorKeys: string[] = [];
    const onKey = (event: KeyboardEvent) => editorKeys.push(event.key);
    window.addEventListener('keydown', onKey);
    render(<AppDialogHost />);
    let answer: Promise<boolean> = Promise.resolve(true);
    act(() => { answer = appConfirm('Delete "Rock"?', { acceptLabel: 'Delete', danger: true }); });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Delete' }), { key: 'Escape' });
    await expect(answer).resolves.toBe(false);
    expect(editorKeys).toEqual([]);
    window.removeEventListener('keydown', onKey);
  });

  it('defaults destructive confirmations to Cancel, and Enter cancels', async () => {
    const { container } = render(<><button>Open editor action</button><AppDialogHost /></>);
    const opener = screen.getByRole('button', { name: 'Open editor action' });
    opener.focus();
    let answer: Promise<boolean> = Promise.resolve(true);
    act(() => { answer = appConfirm('Delete prefab?', { acceptLabel: 'Delete', danger: true }); });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    expect(container).toHaveAttribute('inert');
    fireEvent.keyDown(cancel, { key: 'Enter' });
    await expect(answer).resolves.toBe(false);
    expect(container).not.toHaveAttribute('inert');
    expect(opener).toHaveFocus();
  });

  it('requires deliberate focus movement to accept a destructive confirmation', async () => {
    render(<AppDialogHost />);
    let answer: Promise<boolean> = Promise.resolve(false);
    act(() => { answer = appConfirm('Delete prefab?', { acceptLabel: 'Delete', danger: true }); });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const remove = screen.getByRole('button', { name: 'Delete' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: 'Tab' });
    expect(remove).toHaveFocus();
    fireEvent.keyDown(remove, { key: 'Tab' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true });
    expect(remove).toHaveFocus();
    fireEvent.click(remove);
    await expect(answer).resolves.toBe(true);
  });

  it('cycles all prompt controls in both directions and preserves input selection', async () => {
    render(<AppDialogHost />);
    let answer: Promise<string | null> = Promise.resolve('');
    act(() => { answer = appPrompt('Rename', { defaultValue: 'Rock' }); });
    const field = screen.getByRole('textbox') as HTMLInputElement;
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const accept = screen.getByRole('button', { name: 'OK' });
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(4);
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: 'Tab' });
    expect(accept).toHaveFocus();
    fireEvent.keyDown(accept, { key: 'Tab' });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: 'Tab', shiftKey: true });
    expect(accept).toHaveFocus();
    fireEvent.keyDown(accept, { key: 'Tab', shiftKey: true });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: 'Escape' });
    await expect(answer).resolves.toBeNull();
  });

  it('holds background inertness and restores the original opener after a queue', async () => {
    const { container } = render(<StrictMode><button>Open</button><AppDialogHost /></StrictMode>);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    const focusHistory: string[] = [];
    opener.addEventListener('focus', () => focusHistory.push('opener'));
    let first: Promise<null> = Promise.resolve(null);
    let second: Promise<boolean> = Promise.resolve(true);
    act(() => {
      first = appAlert('Saved');
      second = appConfirm('Delete?', { acceptLabel: 'Delete', danger: true });
    });
    // StrictMode rehearses effect cleanup/setup on first mount.
    focusHistory.length = 0;
    const ok = screen.getByRole('button', { name: 'OK' });
    expect(ok).toHaveFocus();
    fireEvent.keyDown(ok, { key: 'Tab', shiftKey: true });
    expect(ok).toHaveFocus();
    fireEvent.click(ok);
    await expect(first).resolves.toBeNull();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    expect(container).toHaveAttribute('inert');
    expect(focusHistory).toEqual([]);
    fireEvent.keyDown(cancel, { key: 'Escape' });
    await expect(second).resolves.toBe(false);
    expect(container).not.toHaveAttribute('inert');
    expect(opener).toHaveFocus();
    expect(focusHistory).toEqual(['opener']);
  });

  it('blocks existing and late background portals without removing pre-existing inertness', async () => {
    const alreadyInert = document.createElement('div');
    alreadyInert.setAttribute('inert', '');
    const latePortal = document.createElement('div');
    const backgroundButton = document.createElement('button');
    latePortal.append(backgroundButton);
    document.body.append(alreadyInert);
    try {
      const { container } = render(<><button>Background</button><AppDialogHost /></>);
      const background = screen.getByRole('button', { name: 'Background' });
      background.focus();
      let answer: Promise<boolean> = Promise.resolve(false);
      act(() => { answer = appConfirm('Continue?'); });
      const ok = screen.getByRole('button', { name: 'OK' });
      expect(ok).toHaveFocus();
      expect(container).toHaveAttribute('inert');
      document.body.append(latePortal);
      await waitFor(() => expect(latePortal).toHaveAttribute('inert'));
      // jsdom may not implement native inert focus suppression. The focus guard
      // must also put any escaped focus back into the dialog.
      backgroundButton.focus();
      expect(ok).toHaveFocus();
      fireEvent.click(ok);
      await expect(answer).resolves.toBe(true);
      expect(alreadyInert).toHaveAttribute('inert');
      expect(latePortal).not.toHaveAttribute('inert');
      expect(container).not.toHaveAttribute('inert');
      expect(background).toHaveFocus();
    } finally {
      alreadyInert.remove();
      latePortal.remove();
    }
  });

  it('contains body-targeted keys after focus is lost', async () => {
    const editorKeys: string[] = [];
    const onKey = (event: KeyboardEvent) => editorKeys.push(event.key);
    window.addEventListener('keydown', onKey);
    try {
      render(<AppDialogHost />);
      let answer: Promise<boolean> = Promise.resolve(true);
      act(() => { answer = appConfirm('Delete?', { danger: true }); });
      const cancel = screen.getByRole('button', { name: 'Cancel' });
      expect(cancel).toHaveFocus();
      cancel.blur();
      fireEvent.keyDown(document.body, { key: 'Delete' });
      expect(cancel).toHaveFocus();
      cancel.blur();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await expect(answer).resolves.toBe(false);
      expect(editorKeys).toEqual([]);
    } finally {
      window.removeEventListener('keydown', onKey);
    }
  });

  it('restores focus to a surviving editor root when the opener disappears', async () => {
    const { rerender } = render(<div id="root"><button key="opener">Delete me</button><AppDialogHost key="dialogs" /></div>);
    const root = document.getElementById('root');
    screen.getByRole('button', { name: 'Delete me' }).focus();
    let answer: Promise<boolean> = Promise.resolve(false);
    act(() => { answer = appConfirm('Delete?', { danger: true }); });
    rerender(<div id="root"><AppDialogHost key="dialogs" /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await expect(answer).resolves.toBe(true);
    expect(root).toHaveFocus();
    expect(root).toHaveAttribute('tabindex', '-1');
    const next = document.createElement('button');
    root?.append(next);
    try {
      next.focus();
      expect(root).not.toHaveAttribute('tabindex');
    } finally {
      next.remove();
    }
  });

  it('shows queued dialogs one at a time, oldest first', async () => {
    render(<AppDialogHost />);
    let first: Promise<null> = Promise.resolve(null);
    let second: Promise<boolean> = Promise.resolve(false);
    act(() => {
      first = appAlert('Saved');
      second = appConfirm('Continue?');
    });
    expect(screen.getByRole('alertdialog', { name: 'Saved' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Continue?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await expect(first).resolves.toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'OK' }));
    await expect(second).resolves.toBe(true);
  });
});

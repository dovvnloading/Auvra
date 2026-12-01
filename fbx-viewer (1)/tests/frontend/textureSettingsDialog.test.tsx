import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureSettingsDialog } from '../../components/UI/Browser/TextureSettingsDialog';
import { clearTextureSettings, setTextureSettings, textureSettingsOf, type TextureSettings } from '../../texturing/textureSettings';
import type { TextureData } from '../../types';

const host = vi.hoisted(() => ({
  update: vi.fn(),
  reload: vi.fn(),
}));

vi.mock('../../utils/db', () => ({ dbOperations: { updateTextureSettings: host.update } }));
vi.mock('../../runtime/materials/materialLibrary', () => ({ materialLibrary: { reloadTexture: host.reload } }));
vi.mock('../../texturing/materialTextureLoader', () => ({ compressionSupport: () => ({ bptc: true, rgtc: true }) }));
vi.mock('../../texturing/texturePipeline', () => ({ decodePictureOffPage: vi.fn(), encodeTextureOffPage: vi.fn() }));

const original: TextureSettings = { compression: 'bc7', normalMap: true };
const texture: TextureData = { id: 'normal-map', name: 'Normal.png', url: 'blob:normal-map', dimensions: { width: 512, height: 512 }, settings: original };

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const choose = (label: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const radio = (group: string, name: string) => within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name });
const save = () => screen.getByRole('button', { name: 'Save', exact: true });

beforeEach(() => {
  clearTextureSettings();
  setTextureSettings(texture.id, original);
  host.update.mockReset();
  host.reload.mockReset();
  // Picture loading is independent of the write; no GPU or real network is needed.
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearTextureSettings();
});

describe('Texture settings save transaction', () => {
  it('locks all inputs, closes an open portal and prevents duplicate saves or dismissal until the chosen draft commits', async () => {
    const pending = deferred();
    let persisted: TextureSettings = original;
    host.update.mockImplementation(async (_id: string, settings: TextureSettings) => {
      await pending.promise;
      persisted = structuredClone(settings);
    });
    const close = vi.fn();
    const view = render(<TextureSettingsDialog texture={texture} onClose={close} />);
    choose('Compression', 'None (largest)');
    fireEvent.click(radio('Green points', 'Down (DirectX)'));
    // A keyboard-opened portalled menu must not remain operable during a save.
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Size limit' }), { key: 'ArrowDown' });
    expect(screen.getByRole('listbox', { name: 'Size limit' })).toBeInTheDocument();
    const saveButton = save();
    act(() => {
      fireEvent.click(saveButton);
      fireEvent.click(saveButton);
    });
    await waitFor(() => expect(host.update).toHaveBeenCalledTimes(1));
    const intended = { compression: 'none', normalMap: true, flipGreen: true };
    expect(host.update).toHaveBeenCalledWith(texture.id, intended);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Editing and closing are unavailable');
    const dialog = screen.getByRole('dialog', { name: 'Texture settings' });
    for (const control of [...within(dialog).getAllByRole('radio'), ...within(dialog).getAllByRole('combobox'), ...within(dialog).getAllByRole('button')]) {
      expect(control).toBeDisabled();
      fireEvent.click(control);
    }
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Size limit' }), { key: 'Enter' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    expect(host.update).toHaveBeenCalledTimes(1);
    expect(host.reload).not.toHaveBeenCalled();
    expect(textureSettingsOf(texture.id)).toEqual(original);
    expect(persisted).toEqual(original);

    await act(async () => { pending.resolve(); });
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(persisted).toEqual(intended);
    expect(textureSettingsOf(texture.id)).toEqual(intended);
    expect(host.reload).toHaveBeenCalledExactlyOnceWith(texture.id);

    // Simulate reopening the project from the persisted record, not the local registry.
    view.unmount();
    clearTextureSettings();
    render(<TextureSettingsDialog texture={{ ...texture, settings: persisted }} onClose={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Compression' })).toHaveTextContent('None (largest)');
    expect(radio('Normal map', 'Yes')).toBeChecked();
    expect(radio('Green points', 'Down (DirectX)')).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Size limit' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('preserves the unsaved draft on failure, re-enables controls, and allows a successful retry', async () => {
    const first = deferred();
    const retry = deferred();
    host.update.mockReturnValueOnce(first.promise).mockReturnValueOnce(retry.promise);
    const close = vi.fn();
    render(<TextureSettingsDialog texture={texture} onClose={close} />);
    choose('Compression', 'None (largest)');
    fireEvent.click(save());
    await waitFor(() => expect(host.update).toHaveBeenCalledTimes(1));
    await act(async () => { first.reject(new Error('Project write failed')); });
    expect(screen.getByRole('alert')).toHaveTextContent('Project write failed');
    expect(screen.getByRole('alert')).toHaveTextContent('Try Save again or Cancel');
    expect(screen.getByRole('dialog', { name: 'Texture settings' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Compression' })).toHaveTextContent('None (largest)');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();
    expect(save()).toBeEnabled();
    expect(close).not.toHaveBeenCalled();
    expect(host.reload).not.toHaveBeenCalled();
    expect(textureSettingsOf(texture.id)).toEqual(original);

    choose('Size limit', '256 pixels');
    fireEvent.click(save());
    await waitFor(() => expect(host.update).toHaveBeenCalledTimes(2));
    expect(host.update).toHaveBeenLastCalledWith(texture.id, { ...original, compression: 'none', maxSize: 256 });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    await act(async () => { retry.resolve(); });
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(textureSettingsOf(texture.id)).toEqual({ ...original, compression: 'none', maxSize: 256 });
    expect(host.reload).toHaveBeenCalledExactlyOnceWith(texture.id);
  });

  it.each(['Cancel', 'Close'])('allows %s to discard edits before any write starts', (label) => {
    const close = vi.fn();
    render(<TextureSettingsDialog texture={texture} onClose={close} />);
    choose('Compression', 'None (largest)');
    fireEvent.click(screen.getByRole('button', { name: label, exact: true }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(host.update).not.toHaveBeenCalled();
    expect(host.reload).not.toHaveBeenCalled();
    expect(textureSettingsOf(texture.id)).toEqual(original);
  });
});

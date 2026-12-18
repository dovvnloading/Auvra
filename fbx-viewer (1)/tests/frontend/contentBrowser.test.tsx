import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { AudioData, LoadedModelData, TextureData } from '../../types';
import { PreviewAudio, installPreviewAudio, expectReleased } from './fixtures/previewAudio';

const scene: Record<string, unknown> = {};
vi.mock('../../context/SceneContext', () => ({ useScene: () => scene }));
vi.mock('../../context/NotificationContext', () => ({ useNotification: () => ({ addNotification: vi.fn() }) }));
vi.mock('../../components/UI/ThumbnailTooltip', () => ({ ThumbnailTooltip: () => null }));

import { ContentBrowser } from '../../components/UI/Browser/ContentBrowser';

const model = (id: string, name: string, folder?: string): LoadedModelData => ({
    id, name, url: '', object: new THREE.Group(), animations: [], category: 'Prop', isPlacedInScene: false, folder,
});

const resetScene = (overrides: Record<string, unknown> = {}) => {
    for (const key of Object.keys(scene)) delete scene[key];
    const texture: TextureData & { folder: string } = { id: 't1', name: 'Skin.png', url: '', dimensions: { width: 4, height: 4 }, folder: 'Characters/Enemies' };
    Object.assign(scene, {
        models: [model('m1', 'Knight.fbx', 'Characters'), model('m2', 'Crate.glb')],
        textures: [texture],
        audioAssets: [],
        blueprints: [],
        selectedModelId: null,
        isLoading: false,
        isCreatingPlayerBlueprint: false,
        projectStatus: { projectId: null },
        addModel: vi.fn(), addAnimations: vi.fn(), selectModel: vi.fn(), placeInScene: vi.fn(),
        selectBlueprint: vi.fn(), addBlueprint: vi.fn(), addTexture: vi.fn(), removeTexture: vi.fn(),
        addAudio: vi.fn(), removeAudio: vi.fn(),
        ...overrides,
    });
};

const dragCard = (name: string) => {
    const setData = vi.fn();
    const card = screen.getByText(name).closest('[draggable]') as HTMLElement;
    fireEvent.dragStart(card, { dataTransfer: { setData, effectAllowed: '' } });
    return setData;
};

describe('ContentBrowser folders', () => {
    beforeEach(() => resetScene());

    it('groups assets by folder and navigates into subfolders', () => {
        render(<ContentBrowser />);
        const grid = () => within(document.querySelector('.grid') as HTMLElement);
        expect(grid().getByText('Crate.glb')).toBeInTheDocument();
        expect(grid().queryByText('Knight.fbx')).toBeNull();
        fireEvent.click(grid().getByRole('button', { name: 'Open folder Characters' }));
        expect(grid().getByText('Knight.fbx')).toBeInTheDocument();
        expect(grid().getByRole('button', { name: 'Open folder Enemies' })).toBeInTheDocument();
        expect(grid().queryByText('Skin.png')).toBeNull();
    });

    it('searches the open folder recursively', () => {
        render(<ContentBrowser />);
        fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: 'skin' } });
        expect(screen.getByText('Skin.png')).toBeInTheDocument();
    });

    it('publishes the model id for viewport drops', () => {
        render(<ContentBrowser />);
        const setData = dragCard('Crate.glb');
        expect(setData).toHaveBeenCalledWith('application/x-auvra-model', 'm2');
        expect(setData).toHaveBeenCalledWith('application/x-auvra-asset', JSON.stringify({ kind: 'model', id: 'm2' }));
    });

    it('moves an asset dropped on a folder through the asset update path', () => {
        const updateModel = vi.fn();
        resetScene({ updateModel });
        render(<ContentBrowser />);
        const folderCard = screen.getByRole('button', { name: 'Open folder Characters' });
        fireEvent.drop(folderCard, {
            dataTransfer: { types: ['application/x-auvra-asset'], getData: () => JSON.stringify({ kind: 'model', id: 'm2' }) },
        });
        expect(updateModel).toHaveBeenCalledWith('m2', { folder: 'Characters' });
    });

    it('renames from the context menu and keeps the source extension', async () => {
        const updateModel = vi.fn();
        resetScene({ updateModel });
        render(<ContentBrowser />);
        fireEvent.contextMenu(screen.getByText('Crate.glb'));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
        const input = screen.getByRole('textbox', { name: 'Rename Crate.glb' });
        fireEvent.change(input, { target: { value: 'Barrel' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        await vi.waitFor(() => expect(updateModel).toHaveBeenCalledWith('m2', { name: 'Barrel.glb' }));
    });

    it('disables organization actions the context does not expose', () => {
        render(<ContentBrowser />);
        fireEvent.contextMenu(screen.getByText('Crate.glb'));
        expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeDisabled();
        expect(screen.getByRole('menuitem', { name: 'Reimport...' })).toBeDisabled();
    });

    it('creates a folder from the toolbar', () => {
        render(<ContentBrowser />);
        fireEvent.click(screen.getByRole('button', { name: /Folder/ }));
        const input = screen.getByRole('textbox', { name: 'New folder name' });
        fireEvent.change(input, { target: { value: 'Props' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(screen.getByRole('button', { name: 'Open folder Props' })).toBeInTheDocument();
    });
});

describe('ContentBrowser audio previews', () => {
    const audio: AudioData = { id: 'a1', name: 'Sound.wav', url: 'blob:sound', type: 'audio/wav', duration: 10 };
    const play = () => screen.getByRole('button', { name: 'Play preview of Sound.wav' });

    beforeEach(() => {
        installPreviewAudio();
        resetScene({ audioAssets: [audio], projectStatus: { projectId: 'first-project' } });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('stops an audition when search or folder navigation removes its control', async () => {
        render(<ContentBrowser />);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        await act(async () => { first.fulfill(); });
        fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: 'no-match' } });
        expectReleased(first);
        expect(screen.queryByRole('button', { name: 'Stop preview of Sound.wav' })).not.toBeInTheDocument();

        fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: '' } });
        fireEvent.click(play());
        const next = PreviewAudio.instances[1];
        fireEvent.click(screen.getByRole('button', { name: 'Open folder Characters' }));
        expectReleased(next);
        await act(async () => { next.fulfill(); });
        expect(screen.queryByText('Playing preview')).not.toBeInTheDocument();
    });

    it('stops when the project identity changes even if the same card stays visible, and on tab change', async () => {
        const view = render(<ContentBrowser />);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        await act(async () => { first.fulfill(); });
        scene.projectStatus = { projectId: 'replacement-project' };
        view.rerender(<ContentBrowser />);
        expectReleased(first);
        expect(play()).toBeEnabled();
        fireEvent.click(play());
        const next = PreviewAudio.instances[1];
        fireEvent.click(screen.getByRole('button', { name: 'Blueprints' }));
        expectReleased(next);
        await act(async () => { next.reject(); });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('stops after an asset disappears from the library', async () => {
        const view = render(<ContentBrowser />);
        fireEvent.click(play());
        const first = PreviewAudio.instances[0];
        await act(async () => { first.fulfill(); });
        scene.audioAssets = [];
        view.rerender(<ContentBrowser />);
        expectReleased(first);
        expect(screen.queryByText('Playing preview')).not.toBeInTheDocument();
    });
});

describe('ContentBrowser recovery and keyboard navigation', () => {
    beforeEach(() => resetScene());
    afterEach(() => vi.restoreAllMocks());

    const nav = () => within(screen.getByRole('navigation', { name: 'Content folders' }));
    const search = () => screen.getByPlaceholderText('Search...');

    it('distinguishes first-use library and an empty nested folder with direct creation', () => {
        resetScene({ models: [], textures: [] });
        render(<ContentBrowser />);
        expect(screen.getByText('Your library is empty')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Create folder' }));
        const input = screen.getByRole('textbox', { name: 'New folder name' });
        fireEvent.change(input, { target: { value: 'Props' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        fireEvent.click(nav().getByRole('button', { name: 'Props' }));
        expect(screen.getByText('This folder is empty')).toBeInTheDocument();
        expect(nav().getByRole('button', { name: 'Props' })).toHaveAttribute('aria-current', 'location');
        fireEvent.click(screen.getByRole('button', { name: 'Create folder' }));
        expect(screen.getByRole('textbox', { name: 'New folder name' })).toHaveFocus();
    });

    it('clears search and category without navigating away from the current folder', () => {
        render(<ContentBrowser />);
        fireEvent.click(nav().getByRole('button', { name: 'Characters' }));
        fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
        expect(screen.getByText('No matching assets')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Open folder Enemies' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Audio' })).toHaveAttribute('aria-pressed', 'true');
        fireEvent.change(search(), { target: { value: 'absent' } });
        fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
        expect(search()).toHaveValue('');
        expect(search()).toHaveFocus();
        expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
        expect(nav().getByRole('button', { name: 'Characters' })).toHaveAttribute('aria-current', 'location');
        expect(screen.getByText('Knight.fbx')).toBeInTheDocument();
        expect(screen.queryByText('Crate.glb')).not.toBeInTheDocument();
    });

    it('offers independent reset actions for search and category', () => {
        render(<ContentBrowser />);
        fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
        fireEvent.click(screen.getByRole('button', { name: 'Reset category filter' }));
        expect(screen.getByText('Crate.glb')).toBeInTheDocument();
        fireEvent.change(search(), { target: { value: 'absent' } });
        fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
        expect(screen.getByText('Crate.glb')).toBeInTheDocument();
        fireEvent.change(search(), { target: { value: 'crate' } });
        fireEvent.click(screen.getByRole('button', { name: 'Clear search field' }));
        expect(search()).toHaveValue('');
        expect(search()).toHaveFocus();
    });

    it('offers eligible blueprint creation and distinguishes filtered existing blueprints', () => {
        const view = render(<ContentBrowser />);
        fireEvent.click(screen.getByRole('button', { name: 'Blueprints' }));
        expect(screen.getByText('No blueprints created yet')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Create character blueprint' }));
        fireEvent.click(screen.getByRole('button', { name: 'Create enemy blueprint' }));
        expect(scene.addBlueprint).toHaveBeenCalledWith('Player Character');
        expect(scene.addBlueprint).toHaveBeenCalledWith('Enemy Controller');
        scene.isCreatingPlayerBlueprint = true;
        view.rerender(<ContentBrowser />);
        expect(screen.getByRole('button', { name: 'Create character blueprint' })).toBeDisabled();
        scene.blueprints = [{ id: 'bp1', name: 'Hero', type: 'Player Character' }];
        view.rerender(<ContentBrowser />);
        fireEvent.change(search(), { target: { value: 'absent' } });
        expect(screen.getByText('No matching blueprints')).toBeInTheDocument();
        expect(screen.queryByText('No blueprints created yet')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
        expect(screen.getByText('Hero')).toBeInTheDocument();
    });

    it('opens native folder buttons and restores focus when collapsing a focused branch', () => {
        render(<ContentBrowser />);
        const branch = nav().getByRole('button', { name: 'Collapse Characters' });
        const nested = nav().getByRole('button', { name: 'Characters/Enemies' });
        expect(nested.tagName).toBe('BUTTON');
        nested.focus();
        fireEvent.click(nested);
        expect(nested).toHaveAttribute('aria-current', 'location');
        expect(screen.getByText('Skin.png')).toBeInTheDocument();
        fireEvent.click(branch);
        expect(branch).toHaveAttribute('aria-expanded', 'false');
        expect(branch).toHaveFocus();
        expect(nav().queryByRole('button', { name: 'Characters/Enemies' })).not.toBeInTheDocument();
        fireEvent.click(branch);
        expect(nav().getByRole('button', { name: 'Characters/Enemies' })).toHaveAttribute('aria-current', 'location');
    });

    it('shows empty-folder deletion on focus and moves focus to the parent before removal', () => {
        render(<ContentBrowser />);
        fireEvent.click(nav().getByRole('button', { name: 'Characters' }));
        fireEvent.click(screen.getByRole('button', { name: 'Folder' }));
        const input = screen.getByRole('textbox', { name: 'New folder name' });
        fireEvent.change(input, { target: { value: 'Empty' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        fireEvent.click(nav().getByRole('button', { name: 'Characters/Empty' }));
        const remove = nav().getByRole('button', { name: 'Delete empty folder Empty' });
        remove.focus();
        expect(remove).toHaveClass('group-focus-within:opacity-100');
        fireEvent.click(remove);
        expect(nav().queryByRole('button', { name: 'Characters/Empty' })).not.toBeInTheDocument();
        expect(nav().getByRole('button', { name: 'Characters' })).toHaveFocus();
        expect(nav().getByRole('button', { name: 'Characters' })).toHaveAttribute('aria-current', 'location');
        expect(nav().queryByRole('button', { name: 'Delete empty folder Characters' })).not.toBeInTheDocument();
    });

    it('focuses an available import action and restores focus on Escape; no skeletal target is explained', () => {
        render(<ContentBrowser />);
        const trigger = screen.getByRole('button', { name: 'Import' });
        trigger.focus();
        fireEvent.click(trigger);
        const group = within(screen.getByRole('group', { name: 'Import asset type' }));
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(group.getByRole('button', { name: 'Character' })).toHaveFocus();
        expect(group.getByRole('button', { name: /Animation.*Select skeletal model/ })).toBeDisabled();
        fireEvent.keyDown(group.getByRole('button', { name: 'Character' }), { key: 'Escape' });
        expect(trigger).toHaveFocus();
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('group', { name: 'Import asset type' })).not.toBeInTheDocument();
        fireEvent.click(trigger);
        fireEvent.pointerDown(search());
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps native input mounted, handles cancellation, and routes selected files by category', async () => {
        const clicks: HTMLInputElement[] = [];
        vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) { clicks.push(this); });
        render(<ContentBrowser />);
        const trigger = screen.getByRole('button', { name: 'Import' });
        const choose = (name: string) => {
            fireEvent.click(trigger);
            const action = within(screen.getByRole('group', { name: 'Import asset type' })).getByRole('button', { name });
            expect(action.tagName).toBe('BUTTON');
            fireEvent.click(action);
            expect(trigger).toHaveFocus();
            expect(trigger).toHaveAttribute('aria-expanded', 'false');
            const input = clicks.at(-1)!;
            expect(input).toBeInTheDocument();
            expect(input.multiple).toBe(true);
            return input;
        };
        const cancelled = choose('Texture');
        expect(cancelled.accept).toContain('.png');
        fireEvent.change(cancelled, { target: { files: [] } });
        expect(scene.addTexture).not.toHaveBeenCalled();
        const textures = [new File(['a'], 'a.png'), new File(['b'], 'b.png')];
        const textureInput = choose('Texture');
        await act(async () => { fireEvent.change(textureInput, { target: { files: textures } }); });
        expect(scene.addTexture).toHaveBeenCalledTimes(2);
        expect(scene.addTexture).toHaveBeenCalledWith(textures[0]);
        expect(scene.addTexture).toHaveBeenCalledWith(textures[1]);
        const audio = new File(['a'], 'clip.wav');
        const audioInput = choose('Audio');
        expect(audioInput.accept).toBe('audio/*');
        await act(async () => { fireEvent.change(audioInput, { target: { files: [audio] } }); });
        expect(scene.addAudio).toHaveBeenCalledWith(audio);
        const characterInput = choose('Character');
        expect(characterInput.accept).toContain('.fbx');
        const character = new File(['model'], 'hero.fbx');
        await act(async () => { fireEvent.change(characterInput, { target: { files: [character] } }); });
        expect(scene.addModel).toHaveBeenCalledWith(character, 'Character');
    });

    it('enables animation import for the selected skeletal model and routes clips to that target', async () => {
        const hero = model('hero', 'Hero.fbx');
        hero.object.add(new THREE.Bone());
        resetScene({ models: [hero], selectedModelId: 'hero' });
        const clicks: HTMLInputElement[] = [];
        vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) { clicks.push(this); });
        render(<ContentBrowser />);
        fireEvent.click(screen.getByRole('button', { name: 'Import' }));
        const animation = within(screen.getByRole('group', { name: 'Import asset type' })).getByRole('button', { name: /Animation.*Hero.fbx/ });
        expect(animation).toBeEnabled();
        fireEvent.click(animation);
        expect(clicks).toHaveLength(1);
        expect(clicks[0].accept).toBe('.fbx');
        const clip = new File(['clip'], 'walk.fbx');
        await act(async () => { fireEvent.change(clicks[0], { target: { files: [clip] } }); });
        expect(scene.addAnimations).toHaveBeenCalledWith([clip], 'hero');
        expect(scene.selectModel).toHaveBeenCalledWith('hero');
    });
});

describe('ContentBrowser asset actions from the keyboard', () => {
    beforeEach(() => resetScene({ updateModel: vi.fn() }));

    it('shows a card\'s main action named for its asset when it has focus', () => {
        render(<ContentBrowser />);
        const add = screen.getByRole('button', { name: 'Add Crate.glb to the scene' });
        expect(add.parentElement?.className).toContain('group-focus-within:opacity-100');
        expect(screen.getByRole('button', { name: 'Crate.glb actions' }).className).toContain('focus-visible:opacity-100');
    });

    it('opens the menu from the actions button with focus on its first action, and walks it with the arrows', () => {
        render(<ContentBrowser />);
        const actions = screen.getByRole('button', { name: 'Crate.glb actions' });
        actions.focus();
        fireEvent.click(actions);
        const menu = screen.getByRole('menu', { name: 'Crate.glb actions' });
        expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Rename' }));
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Move to Folder' }));
        fireEvent.keyDown(document.activeElement!, { key: 'End' });
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Rename' }));
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(actions);
    });

    it('opens with Shift+F10 or the menu key from a control in the card', () => {
        render(<ContentBrowser />);
        const add = screen.getByRole('button', { name: 'Add Crate.glb to the scene' });
        add.focus();
        fireEvent.keyDown(add, { key: 'F10', shiftKey: true });
        expect(screen.getByRole('menu', { name: 'Crate.glb actions' })).toBeInTheDocument();
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(document.activeElement).toBe(add);
        fireEvent.keyDown(add, { key: 'ContextMenu' });
        expect(screen.getByRole('menu', { name: 'Crate.glb actions' })).toBeInTheDocument();
    });

    it('goes into Move to Folder and back with the arrows and Escape, and moves the asset', () => {
        const updateModel = vi.fn();
        resetScene({ updateModel });
        render(<ContentBrowser />);
        const actions = screen.getByRole('button', { name: 'Crate.glb actions' });
        actions.focus();
        fireEvent.click(actions);
        const move = screen.getByRole('menuitem', { name: 'Move to Folder' });
        move.focus();
        fireEvent.keyDown(move, { key: 'ArrowRight' });
        const folders = screen.getByRole('menu', { name: 'Move Crate.glb to' });
        expect(document.activeElement).toBe(within(folders).getByRole('menuitem', { name: 'Back to actions' }));
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Move to Folder' }));
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
        fireEvent.click(screen.getByRole('menuitem', { name: 'Characters' }));
        expect(updateModel).toHaveBeenCalledWith('m2', { folder: 'Characters' });
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('says why an action is unavailable, in the menu itself', () => {
        resetScene();
        render(<ContentBrowser />);
        fireEvent.contextMenu(screen.getByText('Crate.glb'));
        const rename = screen.getByRole('menuitem', { name: 'Rename' });
        expect(rename).toBeDisabled();
        const reason = document.getElementById(rename.getAttribute('aria-describedby')!);
        expect(reason?.textContent).toMatch(/not available/);
    });

    it('renames from the menu reached by keyboard, focus going to the name field', () => {
        render(<ContentBrowser />);
        const actions = screen.getByRole('button', { name: 'Crate.glb actions' });
        actions.focus();
        fireEvent.click(actions);
        // Enter on a focused menu button presses it, as a click does.
        fireEvent.click(document.activeElement!);
        expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Rename Crate.glb' }));
    });
});

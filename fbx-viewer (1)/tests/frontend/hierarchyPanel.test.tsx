import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { HierarchyPanel } from '../../components/UI/Sidebar/HierarchyPanel';
import type { AttachmentData, LoadedModelData } from '../../types';

const model = (id: string, name: string, placed = true): LoadedModelData => ({
    id, name, isPlacedInScene: placed, category: 'Character', url: '', object: new THREE.Group(), animations: [],
});
const attachment = (id: string, name: string, parentModelId: string, boneName = 'RightHand'): AttachmentData => ({
    id, name, parentModelId, boneName, url: '', object: new THREE.Group(),
    position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
});

const scene = {
    models: [] as LoadedModelData[],
    attachments: [] as AttachmentData[],
    selectedModelId: null as string | null,
    selectModel: vi.fn((id: string) => { scene.selectedModelId = id; }),
    removeFromScene: vi.fn((id: string) => {
        scene.models = scene.models.map(item => item.id === id ? { ...item, isPlacedInScene: false } : item);
        if (scene.selectedModelId === id) scene.selectedModelId = null;
    }),
    removeAttachment: vi.fn((id: string) => {
        scene.attachments = scene.attachments.filter(item => item.id !== id);
    }),
    removeModel: vi.fn(),
};
vi.mock('../../context/SceneContext', () => ({ useScene: () => scene }));

beforeEach(() => {
    scene.models = [model('hero', 'Hero'), model('rival', 'Rival'), model('library', 'Library only', false)];
    scene.attachments = [
        attachment('hat', 'Hat', 'hero', 'Head'),
        attachment('pack', 'Long backpack attachment name', 'hero', 'A very long named hand socket'),
        attachment('other', 'Other attachment', 'rival'),
    ];
    scene.selectedModelId = 'hero';
});

const selectHero = () => screen.getByRole('button', { name: 'Select Hero' });
const removeHero = () => screen.getByRole('button', { name: 'Remove Hero from Scene (Keep in Library)' });
const detachHat = () => screen.getByRole('button', { name: 'Detach Hat from Hero' });

describe('Scene hierarchy controls', () => {
    it('uses focusable native model selection with an accurate selected state and no fake disclosure', () => {
        scene.selectedModelId = 'library';
        const view = render(<HierarchyPanel />);
        expect(selectHero()).toHaveAttribute('aria-pressed', 'false');
        expect(selectHero().tagName).toBe('BUTTON');
        expect(selectHero()).toHaveAttribute('type', 'button');
        act(() => selectHero().focus());
        expect(selectHero()).toHaveFocus();
        expect(selectHero()).toHaveClass('focus-visible:ring-1');
        fireEvent.click(selectHero());
        expect(scene.selectModel).toHaveBeenCalledExactlyOnceWith('hero');
        view.rerender(<HierarchyPanel />);
        expect(selectHero()).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('list', { name: 'Attachments of Hero' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /expand|collapse/i })).not.toBeInTheDocument();
        expect(screen.queryByText('Other attachment')).not.toBeInTheDocument();
        expect(screen.queryByText('Library only')).not.toBeInTheDocument();
    });

    it('reveals distinct remove and detach actions on keyboard focus and preserves their scope', () => {
        const view = render(<HierarchyPanel />);
        const list = screen.getByRole('list', { name: 'Attachments of Hero' });
        expect(within(list).getAllByRole('listitem')).toHaveLength(2);

        for (const action of [removeHero(), detachHat()]) {
            act(() => action.focus());
            expect(action).toHaveFocus();
            expect(action).toHaveClass('group-focus-within:opacity-100', 'focus-visible:opacity-100', 'focus-visible:ring-1', 'shrink-0');
            expect(action).toHaveAttribute('title', action.getAttribute('aria-label'));
        }
        fireEvent.click(detachHat());
        expect(scene.removeAttachment).toHaveBeenCalledExactlyOnceWith('hat');
        expect(scene.removeFromScene).not.toHaveBeenCalled();
        expect(scene.selectModel).not.toHaveBeenCalled();
        view.rerender(<HierarchyPanel />);
        expect(screen.queryByRole('button', { name: 'Detach Hat from Hero' })).not.toBeInTheDocument();
        expect(screen.getByText('Long backpack attachment name')).toBeInTheDocument();
        expect(scene.models).toHaveLength(3);

        act(() => removeHero().focus());
        fireEvent.click(removeHero());
        expect(scene.removeFromScene).toHaveBeenCalledExactlyOnceWith('hero');
        expect(scene.removeModel).not.toHaveBeenCalled();
        expect(scene.removeAttachment).toHaveBeenCalledTimes(1);
        expect(scene.selectModel).not.toHaveBeenCalled();
        expect(scene.models.find(item => item.id === 'hero')?.isPlacedInScene).toBe(false);
        view.rerender(<HierarchyPanel />);
        expect(screen.getByRole('button', { name: 'Select Rival' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Select Hero' })).not.toBeInTheDocument();
    });

    it('keeps long attachment and socket names discoverable and reserves space for the detach action', () => {
        render(<HierarchyPanel />);
        const name = screen.getByText('Long backpack attachment name');
        const bone = screen.getByText('A very long named hand socket');
        expect(name).toHaveClass('min-w-0', 'truncate');
        expect(name).toHaveAttribute('title', 'Long backpack attachment name');
        expect(bone).toHaveClass('min-w-0', 'max-w-[40%]', 'truncate');
        expect(bone).toHaveAttribute('title', 'A very long named hand socket');
        expect(screen.getByRole('button', { name: 'Detach Long backpack attachment name from Hero' })).toHaveClass('shrink-0');
    });

    it('shows only the empty state when nothing is placed in the viewer', () => {
        scene.models = scene.models.map(item => ({ ...item, isPlacedInScene: false }));
        render(<HierarchyPanel />);
        expect(screen.getByText('Scene is empty.')).toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });
});

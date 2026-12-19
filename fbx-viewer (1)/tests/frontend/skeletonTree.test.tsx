import { act, fireEvent, render, screen, within } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSkeletonView } from '../../utils/skeletonView';

const bone = (name: string, ...children: THREE.Bone[]) => {
  const made = new THREE.Bone();
  made.name = name;
  for (const child of children) made.add(child);
  return made;
};
const root = new THREE.Group();
root.add(bone('Hips', bone('Spine', bone('Head')), bone('LeftLeg')));
const model = { id: 'm', name: 'Rig', object: root, animations: [], sourceClipNames: [], boneRoles: [], isPlacedInScene: true };

vi.mock('../../context/SceneContext', () => ({
  useScene: () => ({
    models: [model], selectedModelId: 'm', projectStatus: { readOnly: false },
    updateModelBoneRoles: vi.fn(), reimportModel: vi.fn(), addSocket: vi.fn(), placeInScene: vi.fn(),
  }),
}));
vi.mock('../../components/UI/Properties/AutoRigPanel', () => ({ AutoRigPanel: () => null }));
vi.mock('../../components/UI/Properties/SkinPaintSection', () => ({ SkinPaintSection: () => null }));

import { SkeletonPanel } from '../../components/UI/Properties/SkeletonPanel';
import type { ClipPlayback } from '../../components/UI/Properties/SkinPaintSection';

const PLAYBACK = {} as ClipPlayback;

const tree = () => screen.getByRole('tree');
const items = () => within(tree()).getAllByRole('treeitem');
const item = (name: string) => items().find((element) => element.getAttribute('aria-label')?.split(',')[0] === name)!;
const press = (key: string, modifiers: Record<string, boolean> = {}) => fireEvent.keyDown(document.activeElement!, { key, ...modifiers });
const picked = () => items().filter((element) => element.getAttribute('aria-selected') === 'true').map((element) => element.getAttribute('aria-label')?.split(',')[0]);

describe('the Skeleton bone tree', () => {
  afterEach(() => act(() => setSkeletonView({ selectedBone: null })));

  it('is one Tab stop the arrows walk, picking each bone they reach', () => {
    render(<SkeletonPanel {...PLAYBACK} />);
    expect(items().filter((element) => element.tabIndex === 0)).toHaveLength(1);
    item('Hips').focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(item('Spine'));
    expect(picked()).toEqual(['Spine']);
    press('End');
    expect(document.activeElement).toBe(item('LeftLeg'));
    expect(item('Hips').getAttribute('aria-level')).toBe('1');
    expect(item('Head').getAttribute('aria-level')).toBe('3');
  });

  it('closes, opens and climbs with Left and Right', () => {
    render(<SkeletonPanel {...PLAYBACK} />);
    item('Head').focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(item('Spine'));
    press('ArrowLeft');
    expect(item('Spine').getAttribute('aria-expanded')).toBe('false');
    expect(item('Head')).toBeUndefined();
    press('ArrowRight');
    press('ArrowRight');
    expect(document.activeElement).toBe(item('Head'));
  });

  it('lists a search flat, reached with Down from the search, and says when nothing matches', () => {
    render(<SkeletonPanel {...PLAYBACK} />);
    const search = screen.getByRole('textbox', { name: 'Search bones' });
    fireEvent.change(search, { target: { value: 'e' } });
    expect(tree().getAttribute('aria-label')).toBe('Bones matching e');
    for (const element of items()) {
      expect(element.hasAttribute('aria-expanded')).toBe(false);
      expect(element.getAttribute('aria-level')).toBe('1');
    }
    search.focus();
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items()[0]);
    press('Enter');
    expect(picked()).toEqual([items()[0].getAttribute('aria-label')?.split(',')[0]]);

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByRole('status').textContent).toBe('No bone has that name.');
    expect(within(tree()).queryAllByRole('treeitem')).toHaveLength(0);
  });

  it('moves focus without picking when Ctrl is held', () => {
    render(<SkeletonPanel {...PLAYBACK} />);
    item('Hips').focus();
    press('Enter');
    press('ArrowDown', { ctrlKey: true });
    expect(document.activeElement).toBe(item('Spine'));
    expect(picked()).toEqual(['Hips']);
  });
});

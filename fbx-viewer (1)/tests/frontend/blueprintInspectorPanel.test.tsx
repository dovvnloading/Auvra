import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BlueprintInspectorPanel } from '../../components/Blueprint/BlueprintInspectorPanel';
import type { AudioData, Blueprint, BlueprintType } from '../../types';

const audioAssets: AudioData[] = [
    { id: 'shot', name: 'Shot', url: 'blob:shot', type: 'audio/ogg', duration: 1 },
];

vi.mock('../../context/SceneContext', () => ({
    useScene: () => ({ textures: [], audioAssets, models: [], attachments: [], sockets: [], updateAttachment: vi.fn() }),
}));

const blueprint = (id: string, type: BlueprintType): Blueprint => ({
    id, name: id, type, description: id + ' description', linkedModelId: null,
    stats: [{ id: 'health', name: id + ' health', value: 100 }], traits: [], variables: [],
    animationGraph: { variables: [], inputs: [], states: [], transitions: [], activeStateId: null },
    meshScale: 1,
});

const tabs = () => within(screen.getByRole('group', { name: 'Blueprint inspector sections' }));
const choose = (name: string) => fireEvent.click(tabs().getByRole('button', { name }));
const selected = (name: string) => {
    expect(tabs().getByRole('button', { name, pressed: true })).toBeInTheDocument();
    expect(tabs().getAllByRole('button', { pressed: true })).toHaveLength(1);
};

describe('Blueprint inspector tab selection', () => {
    it('falls back before showing an enemy inspector when Audio was selected', () => {
        const player = blueprint('player', 'Player Character');
        const enemy = blueprint('enemy', 'Enemy Controller');
        const update = vi.fn();
        const view = render(<BlueprintInspectorPanel blueprint={player} onUpdate={update} />);
        choose('Audio');
        selected('Audio');
        fireEvent.change(screen.getByRole('combobox', { name: 'Add weapon audio' }), { target: { value: 'shot' } });
        expect(update).toHaveBeenLastCalledWith(player.id, { weaponSounds: ['shot'] });
        update.mockClear();

        view.rerender(<BlueprintInspectorPanel blueprint={enemy} onUpdate={update} />);
        selected('Details');
        expect(tabs().queryByRole('button', { name: 'Audio' })).not.toBeInTheDocument();
        expect(screen.queryByText('Weapon Fire Sounds')).not.toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'Add weapon audio' })).not.toBeInTheDocument();
        expect(screen.getByPlaceholderText('Enter blueprint description...')).toHaveValue(enemy.description);
        expect(update).not.toHaveBeenCalled();

        choose('Behavior');
        selected('Behavior');
        fireEvent.click(screen.getByRole('button', { name: 'Start empty' }));
        expect(update).toHaveBeenLastCalledWith(enemy.id, {
            behaviorTree: { rootId: 'root', behaviorNodes: [{ id: 'root', type: 'selector', children: [] }] },
        }, undefined);
    });

    it('falls back from Behavior to Details on a player and does not resurrect Behavior on return', () => {
        const enemy = blueprint('enemy', 'Enemy Controller');
        const player = blueprint('player', 'Player Character');
        const update = vi.fn();
        const view = render(<BlueprintInspectorPanel blueprint={enemy} onUpdate={update} />);
        choose('Behavior');
        selected('Behavior');

        view.rerender(<BlueprintInspectorPanel blueprint={player} onUpdate={update} />);
        selected('Details');
        expect(tabs().queryByRole('button', { name: 'Behavior' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start empty' })).not.toBeInTheDocument();
        fireEvent.change(screen.getByPlaceholderText('Enter blueprint description...'), { target: { value: 'New description' } });
        expect(update).toHaveBeenLastCalledWith(player.id, { description: 'New description' }, { coalesce: 'description' });

        view.rerender(<BlueprintInspectorPanel blueprint={enemy} onUpdate={update} />);
        selected('Details');
        expect(screen.queryByRole('button', { name: 'Start empty' })).not.toBeInTheDocument();
    });

    it('keeps common tabs and writes to the newly selected blueprint', () => {
        const player = blueprint('player', 'Player Character');
        const enemy = blueprint('enemy', 'Enemy Controller');
        const update = vi.fn();
        const view = render(<BlueprintInspectorPanel blueprint={player} onUpdate={update} />);
        choose('Stats');
        view.rerender(<BlueprintInspectorPanel blueprint={enemy} onUpdate={update} />);
        selected('Stats');
        expect(screen.queryByDisplayValue('player health')).not.toBeInTheDocument();
        fireEvent.change(screen.getByDisplayValue('enemy health'), { target: { value: 'Enemy stamina' } });
        expect(update).toHaveBeenLastCalledWith(enemy.id, {
            stats: [{ id: 'health', name: 'Enemy stamina', value: 100 }],
        }, { coalesce: 'stat:health:name' });

        choose('Skins');
        view.rerender(<BlueprintInspectorPanel blueprint={player} onUpdate={update} />);
        selected('Skins');
        choose('Tags');
        view.rerender(<BlueprintInspectorPanel blueprint={enemy} onUpdate={update} />);
        selected('Tags');
    });

    it('retains Behavior across enemies, but resets it if the selected blueprint changes type in place', () => {
        const first = blueprint('enemy-1', 'Enemy Controller');
        const second = blueprint('enemy-2', 'Enemy Controller');
        const update = vi.fn();
        const view = render(<BlueprintInspectorPanel blueprint={first} onUpdate={update} />);
        choose('Behavior');
        view.rerender(<BlueprintInspectorPanel blueprint={second} onUpdate={update} />);
        selected('Behavior');
        fireEvent.click(screen.getByRole('button', { name: 'Start empty' }));
        expect(update).toHaveBeenLastCalledWith(second.id, expect.objectContaining({ behaviorTree: expect.any(Object) }), undefined);

        view.rerender(<BlueprintInspectorPanel blueprint={{ ...second, type: 'Player Character' }} onUpdate={update} />);
        selected('Details');
        expect(screen.queryByRole('button', { name: 'Start empty' })).not.toBeInTheDocument();
    });
});

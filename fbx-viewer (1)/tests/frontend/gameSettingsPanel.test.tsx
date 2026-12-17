import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSettingsPanel, readBuildTargets } from '../../components/Settings/GameSettingsPanel';
import {
    DEFAULT_GAME_SETTINGS,
    GAME_SETTINGS_DOCUMENT_ID,
    normalizeGameSettings,
    type GameSettings,
} from '../../runtime/types';

interface GameSettingsDocument { id: string; settings: GameSettings; }

const { project, scene, refreshStatus } = vi.hoisted(() => {
    const project = {
        document: null as unknown,
        hydrated: true,
        readError: null as Error | null,
        retry: vi.fn(),
        writes: [] as unknown[],
        /** Settles the write in flight, like the host answering after the UI has rendered. */
        settle: null as null | { resolve: () => void; reject: (cause: Error) => void },
        listeners: new Set<() => void>(),
        set(document: unknown, hydrated = true) {
            project.document = document;
            project.hydrated = hydrated;
            project.listeners.forEach(listener => listener());
        },
    };
    return {
        project,
        scene: {
            levels: [] as unknown[],
            blueprints: [] as unknown[],
            projectStatus: { projectId: 'project-1', readOnly: false } as { projectId: string | null; readOnly: boolean; buildTargets?: unknown },
            isLoading: false,
            buildGame: vi.fn(async (_target?: string): Promise<{ report?: Record<string, unknown> } | null> => null),
        },
        refreshStatus: vi.fn(async () => undefined),
    };
});

vi.mock('../../context/SceneContext', () => ({ useScene: () => scene }));
vi.mock('../../utils/projectService', () => ({ projectService: { refreshStatus } }));

// Like the native hook: replace() updates the document optimistically and rolls it back when the write fails.
vi.mock('../../utils/useNativeProjectDocument', async () => {
    const { useEffect, useReducer } = await import('react');
    return {
        useNativeProjectDocument: <T extends { id: string }>(_domain: string, _documentId: string, createDefault: () => T) => {
            const [, rerender] = useReducer((count: number) => count + 1, 0);
            useEffect(() => {
                project.listeners.add(rerender);
                return () => { project.listeners.delete(rerender); };
            }, []);
            if (!project.document) project.document = createDefault();
            return {
                document: project.document as T,
                hydrated: project.hydrated,
                error: project.readError,
                replace: async (next: T) => {
                    const previous = project.document;
                    project.set(next);
                    try {
                        await new Promise<void>((resolve, reject) => { project.settle = { resolve, reject }; });
                    } catch (cause) {
                        project.set(previous);
                        throw cause;
                    } finally {
                        project.settle = null;
                    }
                    project.writes.push(next);
                },
                refresh: project.retry,
            };
        },
    };
});

const documentWith = (patch: Partial<GameSettings>): GameSettingsDocument => ({
    id: GAME_SETTINGS_DOCUMENT_ID,
    settings: normalizeGameSettings({ ...DEFAULT_GAME_SETTINGS, ...patch }),
});
const defaultDocument = () => documentWith({});

const nameField = () => screen.getByLabelText('Name');
const typeName = (name: string) => fireEvent.change(nameField(), { target: { value: name } });
const revertButton = () => screen.getByRole('button', { name: /Revert/ });

/** Clicks Save and lets the optimistic write render before the host answers. */
const save = async (outcome: 'ok' | Error = 'ok') => {
    act(() => { fireEvent.click(screen.getByRole('button', { name: /^Save/ })); });
    expect(project.settle).not.toBeNull();
    await act(async () => {
        if (outcome === 'ok') project.settle?.resolve();
        else project.settle?.reject(outcome);
    });
};

beforeEach(() => {
    project.document = null;
    project.hydrated = true;
    project.readError = null;
    project.retry.mockReset();
    project.settle = null;
    project.writes = [];
    scene.projectStatus = { projectId: 'project-1', readOnly: false };
    scene.isLoading = false;
    scene.buildGame.mockReset();
    scene.buildGame.mockResolvedValue(null);
    refreshStatus.mockClear();
});

describe('Game settings panel draft', () => {
    it('shows the project settings once they load, under StrictMode as in the editor', () => {
        project.document = defaultDocument();
        project.hydrated = false;
        render(<React.StrictMode><GameSettingsPanel onClose={() => undefined} /></React.StrictMode>);
        expect(nameField()).toHaveValue('Untitled Game');

        act(() => project.set(documentWith({ name: 'Arena Sample' })));
        expect(nameField()).toHaveValue('Arena Sample');
        expect(revertButton()).toBeDisabled();
    });

    it('keeps an edited draft while a revision change re-hydrates the document', () => {
        project.document = documentWith({ name: 'Arena' });
        render(<GameSettingsPanel onClose={() => undefined} />);
        typeName('Arena Deluxe');

        // A placeholder while loading, then the stored copy again.
        act(() => project.set(defaultDocument(), false));
        act(() => project.set(documentWith({ name: 'Arena' })));
        expect(nameField()).toHaveValue('Arena Deluxe');
        expect(revertButton()).toBeEnabled();
    });

    it('keeps an edited draft when another writer changes the stored settings, until the user reverts', () => {
        project.document = documentWith({ name: 'Arena' });
        render(<GameSettingsPanel onClose={() => undefined} />);
        typeName('Arena Deluxe');

        act(() => project.set(documentWith({ name: 'Arena', quality: { ...DEFAULT_GAME_SETTINGS.quality, fov: 90 } })));
        expect(nameField()).toHaveValue('Arena Deluxe');

        fireEvent.click(revertButton());
        expect(nameField()).toHaveValue('Arena');
        expect(screen.getByLabelText('Field of view')).toHaveValue(90);

        // Unedited again, so the draft follows the store.
        act(() => project.set(documentWith({ name: 'Arena II' })));
        expect(nameField()).toHaveValue('Arena II');
    });

    it('keeps occlusion culling as saved', async () => {
        project.document = defaultDocument();
        render(<GameSettingsPanel onClose={() => undefined} />);
        expect(screen.getByLabelText('Occlusion culling')).toBeChecked();
        fireEvent.click(screen.getByLabelText('Occlusion culling'));
        await save();
        expect((project.writes[0] as GameSettingsDocument).settings.quality.occlusionCulling).toBe(false);
    });

    it('keeps typed settings when a save fails, then shows the saved values', async () => {
        project.document = documentWith({ name: 'Arena' });
        render(<GameSettingsPanel onClose={() => undefined} />);
        typeName('  Arena Deluxe  ');

        await save(new Error('Revision conflict'));
        expect(screen.getByText('Revision conflict')).toBeInTheDocument();
        expect(nameField()).toHaveValue('  Arena Deluxe  ');

        await save();
        expect(project.writes).toHaveLength(1);
        expect((project.writes[0] as GameSettingsDocument).settings.name).toBe('Arena Deluxe');
        expect(nameField()).toHaveValue('Arena Deluxe');
        expect(revertButton()).toBeDisabled();

        // The re-hydrate that follows the write leaves the saved draft alone.
        const saved = project.document;
        act(() => project.set(defaultDocument(), false));
        act(() => project.set(saved));
        expect(nameField()).toHaveValue('Arena Deluxe');
        expect(screen.getByText('Game settings saved to the project.')).toBeInTheDocument();
    });

    it('follows the first load and discards edits on a project switch', () => {
        project.document = defaultDocument();
        project.hydrated = false;
        const view = render(<GameSettingsPanel onClose={() => undefined} />);
        act(() => project.set(documentWith({ name: 'Arena' })));
        expect(nameField()).toHaveValue('Arena');

        typeName('Arena Deluxe');
        scene.projectStatus = { projectId: 'project-2', readOnly: false };
        view.rerender(<GameSettingsPanel onClose={() => undefined} />);
        expect(nameField()).toHaveValue('Arena');

        act(() => project.set(defaultDocument(), false));
        act(() => project.set(documentWith({ name: 'Second Project' })));
        expect(nameField()).toHaveValue('Second Project');
    });
});

const LINUX_MISSING = 'This Auvra install does not include the Linux game player.';
const reportedTargets = (overrides: Record<string, { available?: boolean; reason?: string }> = {}) => (
    ['web', 'windows', 'linux', 'macos'].map(target => ({ target, available: true, ...overrides[target] }))
);
const radio = (name: string) => screen.getByRole('radio', { name });
const buildButton = () => screen.getByRole('button', { name: /^(Build|Building)/ });

describe('Game settings panel build', () => {
    it('offers every target and disables the ones the host cannot build, saying why', async () => {
        scene.projectStatus = {
            projectId: 'project-1', readOnly: false,
            buildTargets: reportedTargets({ linux: { available: false, reason: LINUX_MISSING }, macos: { available: false } }),
        };
        render(<GameSettingsPanel onClose={() => undefined} />);

        expect(radio('Web')).toBeEnabled();
        expect(radio('Web')).toBeChecked();
        expect(radio('Windows')).toBeEnabled();
        expect(radio('Linux')).toBeDisabled();
        expect(radio('Linux')).toHaveAccessibleDescription(LINUX_MISSING);
        expect(radio('macOS')).toBeDisabled();
        expect(radio('macOS')).toHaveAccessibleDescription('Not available in this editor.');
        expect(refreshStatus).toHaveBeenCalledTimes(1);

        fireEvent.click(radio('Windows'));
        expect(buildButton()).toHaveTextContent('Build Windows');
        await act(async () => { fireEvent.click(buildButton()); });
        expect(scene.buildGame).toHaveBeenCalledWith('windows');
        expect(screen.getByText('Windows build finished.')).toBeInTheDocument();
    });

    it('keeps degraded build warnings visible and provides a copyable report', async () => {
        const report = {
            target: 'web', files: 4, sizeBytes: 1234, assets: 1, levels: 1,
            warnings: [
                { code: 'multiplayer_offline', message: 'The multiplayer server URL is invalid; the game will play offline.' },
                { code: 'player_blueprint_missing', message: 'The selected player blueprint is missing; the default player was used.' },
            ],
        };
        scene.buildGame.mockResolvedValueOnce({ report });
        const writeText = vi.fn(async (_value: string) => undefined);
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        render(<GameSettingsPanel onClose={() => undefined} />);

        await act(async () => { fireEvent.click(buildButton()); });
        expect(screen.getByRole('alert')).toHaveTextContent('Build warnings (2)');
        expect(screen.getByText(report.warnings[0].message)).toBeInTheDocument();
        expect(screen.getByText(report.warnings[1].message)).toBeInTheDocument();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy build report' })); });
        expect(writeText).toHaveBeenCalledWith(JSON.stringify(report, null, 2));
        expect(screen.getByText('Build report copied.')).toBeInTheDocument();

        scene.buildGame.mockRejectedValueOnce(new Error('Build failed'));
        await act(async () => { fireEvent.click(buildButton()); });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Copy build report' })).not.toBeInTheDocument();
    });

    it('builds the new desktop targets when the host has their players', async () => {
        scene.projectStatus = { projectId: 'project-1', readOnly: false, buildTargets: reportedTargets() };
        render(<GameSettingsPanel onClose={() => undefined} />);

        fireEvent.click(radio('macOS'));
        await act(async () => { fireEvent.click(buildButton()); });
        fireEvent.click(radio('Linux'));
        await act(async () => { fireEvent.click(buildButton()); });
        expect(scene.buildGame.mock.calls).toEqual([['macos'], ['linux']]);
    });

    it('blocks a build of unsaved settings or an unavailable target and shows a failed build', async () => {
        project.document = documentWith({ name: 'Arena' });
        scene.projectStatus = {
            projectId: 'project-1', readOnly: false,
            buildTargets: reportedTargets({ web: { available: false, reason: 'The game player template is not installed.' } }),
        };
        render(<GameSettingsPanel onClose={() => undefined} />);
        expect(buildButton()).toBeDisabled();
        expect(screen.getAllByText('The game player template is not installed.')).toHaveLength(2);

        fireEvent.click(radio('Windows'));
        expect(buildButton()).toBeEnabled();
        typeName('Arena Deluxe');
        expect(buildButton()).toBeDisabled();
        expect(screen.getByText('Save or revert your changes first; builds use the saved settings.')).toBeInTheDocument();
        fireEvent.click(revertButton());

        scene.buildGame.mockRejectedValueOnce(new Error('Build destination dialog is unavailable'));
        await act(async () => { fireEvent.click(buildButton()); });
        expect(screen.getByText('Build destination dialog is unavailable')).toBeInTheDocument();
        expect(buildButton()).toBeEnabled();
    });

    it('needs an open project and an idle editor', () => {
        scene.projectStatus = { projectId: null, readOnly: false, buildTargets: reportedTargets() };
        const view = render(<GameSettingsPanel onClose={() => undefined} />);
        expect(buildButton()).toBeDisabled();
        expect(screen.getByText('Open a project to build it.')).toBeInTheDocument();

        scene.projectStatus = { projectId: 'project-1', readOnly: true, buildTargets: reportedTargets() };
        view.rerender(<GameSettingsPanel onClose={() => undefined} />);
        expect(buildButton()).toBeEnabled();
        scene.isLoading = true;
        view.rerender(<GameSettingsPanel onClose={() => undefined} />);
        expect(buildButton()).toBeDisabled();
    });
});

describe('readBuildTargets', () => {
    it('keeps every target enabled when the host does not report availability', () => {
        expect(readBuildTargets({ projectId: 'project-1' })).toEqual([
            { target: 'web', available: true },
            { target: 'windows', available: true },
            { target: 'linux', available: true },
            { target: 'macos', available: true },
        ]);
        expect(readBuildTargets(null).every(item => item.available)).toBe(true);
    });

    it('treats a target missing from the report, or not reported as available, as unavailable', () => {
        const targets = readBuildTargets({ buildTargets: [
            { target: 'web', available: true, reason: '' },
            { target: 'windows', available: 'yes' },
            { target: 'linux', available: false, reason: LINUX_MISSING },
            null,
        ] });
        expect(targets).toEqual([
            { target: 'web', available: true },
            { target: 'windows', available: false },
            { target: 'linux', available: false, reason: LINUX_MISSING },
            { target: 'macos', available: false, reason: 'This editor cannot build for this platform.' },
        ]);
    });
});

describe('Game settings read failure', () => {
    it('keeps a draft visible but prevents saving or building until retry succeeds', () => {
        project.document = documentWith({ name: 'Arena' });
        render(<GameSettingsPanel onClose={() => undefined} />);
        typeName('Arena draft');
        act(() => {
            project.readError = new Error('Host read failed');
            project.set(project.document, false);
        });
        expect(screen.getByRole('alert')).toHaveTextContent('Host read failed');
        expect(nameField()).toHaveValue('Arena draft');
        expect(nameField()).toBeDisabled();
        expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled();
        expect(screen.getByRole('button', { name: /^Build / })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: /Retry loading/ }));
        expect(project.retry).toHaveBeenCalledTimes(1);
        expect(project.writes).toEqual([]);
        act(() => {
            project.readError = null;
            project.set(documentWith({ name: 'Arena' }));
        });
        expect(nameField()).toHaveValue('Arena draft');
        expect(screen.getByRole('button', { name: /^Save/ })).toBeEnabled();
    });
});

describe('closing Game settings with unsaved changes', () => {
    const closeButton = () => screen.getByRole('button', { name: 'Close' });

    it('closes at once when nothing was changed', () => {
        project.document = documentWith({ name: 'Arena' });
        const onClose = vi.fn();
        render(<GameSettingsPanel onClose={onClose} />);
        fireEvent.click(screen.getByRole('button', { name: 'Close game settings' }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('asks before closing a changed draft, from X and from Close, and keeps editing on request', () => {
        project.document = documentWith({ name: 'Arena' });
        const onClose = vi.fn();
        render(<GameSettingsPanel onClose={onClose} />);
        typeName('Arena Deluxe');
        fireEvent.click(screen.getByRole('button', { name: 'Close game settings' }));
        expect(onClose).not.toHaveBeenCalled();
        const keep = screen.getByRole('button', { name: 'Keep editing' });
        expect(keep).toHaveFocus();
        fireEvent.click(keep);
        expect(screen.queryByRole('alertdialog', { name: 'Unsaved changes' })).not.toBeInTheDocument();
        expect(nameField()).toHaveValue('Arena Deluxe');

        fireEvent.click(closeButton());
        expect(screen.getByRole('alertdialog', { name: 'Unsaved changes' })).toBeInTheDocument();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('discards the draft only when asked to', () => {
        project.document = documentWith({ name: 'Arena' });
        const onClose = vi.fn();
        render(<GameSettingsPanel onClose={onClose} />);
        typeName('Arena Deluxe');
        fireEvent.click(closeButton());
        fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(project.writes).toEqual([]);
    });

    it('saves and closes, and stays open with the draft when that save fails', async () => {
        project.document = documentWith({ name: 'Arena' });
        const onClose = vi.fn();
        render(<GameSettingsPanel onClose={onClose} />);
        typeName('Arena Deluxe');
        fireEvent.click(closeButton());
        act(() => { fireEvent.click(screen.getByRole('button', { name: 'Save and close' })); });
        // Nothing closes while the save is under way.
        expect(closeButton()).toBeDisabled();
        await act(async () => { project.settle?.reject(new Error('Revision conflict')); });
        expect(onClose).not.toHaveBeenCalled();
        expect(nameField()).toHaveValue('Arena Deluxe');
        expect(screen.getByText('Revision conflict')).toBeInTheDocument();

        act(() => { fireEvent.click(screen.getByRole('button', { name: 'Save and close' })); });
        await act(async () => { project.settle?.resolve(); });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect((project.writes[0] as GameSettingsDocument).settings.name).toBe('Arena Deluxe');
    });
});

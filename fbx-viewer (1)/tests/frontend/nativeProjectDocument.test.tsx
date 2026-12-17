import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { editorSession } from '../../utils/editorSession';
import { useNativeProjectDocument } from '../../utils/useNativeProjectDocument';

interface TestDocument { id: string; value: string; }

const { host } = vi.hoisted(() => {
    type Status = { projectId: string | null; revision: number; readOnly: boolean };
    const host = {
        status: { projectId: 'project-1', revision: 1, readOnly: false } as Status,
        documents: {} as Record<string, unknown[]>,
        /** While true, snapshot reads wait for release(), like a slow host. */
        hold: false,
        readError: null as Error | null,
        snapshotOverride: undefined as unknown,
        writes: [] as Array<{ domain: string; id: string; value: unknown }>,
        held: [] as Array<() => void>,
        /** While true, each write advances the project revision, like the native host. */
        advanceOnWrite: false,
        /** Called after a write advances the revision (the project manager's status hook). */
        onAdvance: null as null | (() => void),
        /** While true, writes wait for releaseWrites(). */
        holdWrites: false,
        heldWrites: [] as Array<() => void>,
        /** The next write fails with this error. */
        failNextWrite: null as Error | null,
        releaseWrites() {
            const pending = host.heldWrites.splice(0);
            pending.forEach(resolve => resolve());
        },
        listeners: new Set<(status: Status) => void>(),
        /** Every read decodes fresh objects, like documents arriving from the native host. */
        snapshot(domain: string) {
            const documents = JSON.parse(JSON.stringify(host.documents[domain] ?? [])) as unknown[];
            return { projectId: host.status.projectId ?? undefined, revision: host.status.revision, domains: { [domain]: documents } };
        },
        release() {
            const pending = host.held.splice(0);
            pending.forEach(resolve => resolve());
        },
        publish() {
            host.listeners.forEach(listener => listener(host.getStatus()));
        },
        getStatus() {
            return { name: 'Test', dirty: false, busy: false, progress: null, recoveryAvailable: false, recoveryPoints: [], recentProjects: [], ...host.status };
        },
    };
    return { host };
});

vi.mock('../../utils/projectService', () => ({
    projectService: {
        getStatus: () => host.getStatus(),
        subscribe: (listener: (status: unknown) => void) => {
            host.listeners.add(listener);
            listener(host.getStatus());
            return () => { host.listeners.delete(listener); };
        },
        getSnapshotAll: async (domain: string) => {
            if (host.hold) await new Promise<void>(resolve => { host.held.push(resolve); });
            if (host.readError) throw host.readError;
            return host.snapshotOverride === undefined ? host.snapshot(domain) : host.snapshotOverride;
        },
        assertWritable: () => undefined,
        applyChanges: async (changes: Array<{ domain: string; id: string; value: unknown }>) => {
            if (host.holdWrites) await new Promise<void>(resolve => { host.heldWrites.push(resolve); });
            if (host.failNextWrite) {
                const failure = host.failNextWrite;
                host.failNextWrite = null;
                throw failure;
            }
            for (const change of changes) {
                host.writes.push(change);
                host.documents[change.domain] = [
                    ...(host.documents[change.domain] ?? []).filter(doc => (doc as TestDocument).id !== change.id),
                    change.value,
                ];
            }
            if (!host.advanceOnWrite) return null;
            host.status = { ...host.status, revision: host.status.revision + 1 };
            host.onAdvance?.();
            host.publish();
            return { projectId: host.status.projectId ?? undefined, revision: host.status.revision };
        },
    },
}));

const createDefault = (): TestDocument => ({ id: 'doc', value: 'default' });
const createOtherDefault = (): TestDocument => ({ id: 'other', value: 'default' });

/** Opens a ready editor session for the host's current project and revision. */
const openSession = () => {
    const transition = editorSession.beginTransition();
    editorSession.complete(transition, host.status.projectId as string, null, host.status.revision);
};

/** A host write elsewhere: the stored documents and the project revision change together. */
const bumpRevision = (documents?: unknown[]) => {
    act(() => {
        if (documents) host.documents.hud = documents;
        host.status = { ...host.status, revision: host.status.revision + 1 };
        editorSession.advanceRevision(host.status.projectId, host.status.revision);
        host.publish();
    });
};

const mount = (documentId = 'doc', factory = createDefault) => {
    const seen: string[] = [];
    const view = renderHook(({ id, create }) => {
        const state = useNativeProjectDocument<TestDocument>('hud', id, create);
        seen.push(state.document.value);
        return state;
    }, { initialProps: { id: documentId, create: factory } });
    return { ...view, seen };
};

beforeEach(() => {
    host.status = { projectId: 'project-1', revision: 1, readOnly: false };
    host.documents = { hud: [{ id: 'doc', value: 'saved' }, { id: 'other', value: 'other saved' }] };
    host.hold = false;
    host.readError = null;
    host.snapshotOverride = undefined;
    host.writes = [];
    host.held = [];
    host.advanceOnWrite = false;
    host.onAdvance = () => editorSession.advanceRevision(host.status.projectId, host.status.revision);
    host.holdWrites = false;
    host.heldWrites = [];
    host.failNextWrite = null;
    host.listeners.clear();
    openSession();
});

describe('useNativeProjectDocument re-hydration', () => {
    it('keeps returning the current document while a revision change re-hydrates it', async () => {
        const { result, seen } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('saved');

        host.hold = true;
        const before = seen.length;
        bumpRevision([{ id: 'doc', value: 'saved twice' }]);
        expect(result.current.hydrated).toBe(false);
        expect(result.current.document.value).toBe('saved');

        await act(async () => { host.release(); });
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('saved twice');
        // No render during the re-hydrate handed out the default placeholder.
        expect(seen.slice(before)).not.toContain('default');
    });

    it('keeps the same document object when a re-hydrate loads equal content', async () => {
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        const loaded = result.current.document;

        bumpRevision();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document).toBe(loaded);

        act(() => result.current.refresh());
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document).toBe(loaded);
    });

    it('keeps the document through a same-project session re-lease (level switch)', async () => {
        const { result, seen } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));

        host.hold = true;
        const before = seen.length;
        act(() => { openSession(); });
        expect(result.current.document.value).toBe('saved');
        await act(async () => { host.release(); });
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(seen.slice(before)).not.toContain('default');
    });

    it('still starts from the default for a different document or project', async () => {
        const { result, rerender } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));

        host.hold = true;
        rerender({ id: 'other', create: createOtherDefault });
        expect(result.current.document).toEqual({ id: 'other', value: 'default' });
        await act(async () => { host.release(); });
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('other saved');

        act(() => {
            host.status = { projectId: 'project-2', revision: 1, readOnly: false };
            host.documents = { hud: [{ id: 'other', value: 'project two' }] };
            openSession();
            host.publish();
        });
        expect(result.current.document).toEqual({ id: 'other', value: 'default' });
        await act(async () => { host.release(); });
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('project two');
    });

    it('falls back to the default when a re-hydrate finds the document removed', async () => {
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));

        bumpRevision([]);
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('default');
    });
});

describe('native project document read authorization', () => {
    it('blocks writes after an initial failed read and allows retry without destroying saved content', async () => {
        host.readError = new Error('Read unavailable');
        const { result, unmount } = mount();
        const beforeRead = result.current.replace;
        await waitFor(() => expect(result.current.error?.message).toBe('Read unavailable'));
        expect(result.current.hydrated).toBe(false);
        const failedReplace = result.current.replace;
        await act(async () => {
            await expect(failedReplace({ id: 'doc', value: 'lost' })).rejects.toThrow(/loaded successfully/);
        });
        expect(host.writes).toEqual([]);
        expect(host.documents.hud[0]).toEqual({ id: 'doc', value: 'saved' });

        host.readError = null;
        act(() => result.current.refresh());
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.error).toBeNull();
        expect(result.current.document.value).toBe('saved');
        await act(async () => {
            await expect(beforeRead({ id: 'doc', value: 'stale' })).rejects.toThrow();
            await expect(failedReplace({ id: 'doc', value: 'stale' })).rejects.toThrow();
            await result.current.replace({ id: 'doc', value: 'edited safely' });
        });
        expect(host.writes).toHaveLength(1);
        unmount();
        const reopened = mount();
        await waitFor(() => expect(reopened.result.current.hydrated).toBe(true));
        expect(reopened.result.current.document.value).toBe('edited safely');
    });

    it('preserves the last available document on refresh failure and revokes a captured writer immediately', async () => {
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        const oldReplace = result.current.replace;
        const saved = result.current.document;
        host.readError = new Error('Refresh failed');
        await act(async () => {
            result.current.refresh();
            await expect(oldReplace({ id: 'doc', value: 'stale' })).rejects.toThrow();
        });
        await waitFor(() => expect(result.current.error?.message).toBe('Refresh failed'));
        expect(result.current.hydrated).toBe(false);
        expect(result.current.document).toBe(saved);
        expect(host.writes).toEqual([]);
    });

    it('rejects a queued write invalidated before it reaches the host', async () => {
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        await act(async () => {
            const write = result.current.replace({ id: 'doc', value: 'queued' });
            result.current.refresh();
            await expect(write).rejects.toThrow();
        });
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(host.writes).toEqual([]);
        expect(result.current.document.value).toBe('saved');
    });

    it('cannot reuse a receipt after switching documents and returning at the same revision', async () => {
        const { result, rerender } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        const oldReplace = result.current.replace;
        host.readError = new Error('Read unavailable');
        rerender({ id: 'other', create: createOtherDefault });
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.hydrated).toBe(false);
        await act(async () => {
            await expect(result.current.replace({ id: 'other', value: 'lost' })).rejects.toThrow();
            await expect(oldReplace({ id: 'doc', value: 'lost' })).rejects.toThrow();
        });
        host.readError = null;
        rerender({ id: 'doc', create: createDefault });
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        await act(async () => {
            await expect(oldReplace({ id: 'doc', value: 'stale' })).rejects.toThrow();
        });
        expect(host.writes).toEqual([]);
    });

    it('isolates a failed read in a replacement project even when the document id and revision match', async () => {
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        const oldReplace = result.current.replace;
        host.readError = new Error('Second project read unavailable');
        act(() => {
            host.status = { projectId: 'project-2', revision: 1, readOnly: false };
            host.documents = { hud: [{ id: 'doc', value: 'second project authored' }] };
            openSession();
            host.publish();
        });
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.hydrated).toBe(false);
        await act(async () => {
            await expect(oldReplace({ id: 'doc', value: 'first project' })).rejects.toThrow();
            await expect(result.current.replace({ id: 'doc', value: 'default edit' })).rejects.toThrow();
        });
        expect(host.writes).toEqual([]);
        host.readError = null;
        act(() => result.current.refresh());
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('second project authored');
        expect(host.documents.hud).toEqual([{ id: 'doc', value: 'second project authored' }]);
    });

    it.each([
        ['null snapshot', null],
        ['wrong project', { projectId: 'other', revision: 1, domains: { hud: [] } }],
        ['wrong revision', { projectId: 'project-1', revision: 0, domains: { hud: [] } }],
        ['incomplete snapshot', { projectId: 'project-1', revision: 1, hasMore: true, domains: { hud: [] } }],
        ['missing domain', { projectId: 'project-1', revision: 1, domains: { metadata: [] }, documents: [] }],
        ['malformed domain', { projectId: 'project-1', revision: 1, domains: { hud: {} } }],
        ['unidentified entry', { projectId: 'project-1', revision: 1, domains: { hud: [{ value: 'unknown' }] } }],
    ])('does not infer absence from a %s', async (_label, snapshot) => {
        host.snapshotOverride = snapshot;
        const { result } = mount();
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.hydrated).toBe(false);
        await act(async () => {
            await expect(result.current.replace({ id: 'doc', value: 'lost' })).rejects.toThrow();
        });
        expect(host.writes).toEqual([]);
    });

    it.each([
        { projectId: 'project-1', revision: 1, domains: { hud: [] } },
        { projectId: 'project-1', revision: 1, domains: { hud: { documents: [] } } },
        { projectId: 'project-1', revision: 1, domains: {}, documents: [] },
    ])('allows creation only after a valid empty document list', async (snapshot) => {
        host.documents.hud = [];
        host.snapshotOverride = snapshot;
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('default');
        await act(async () => {
            await result.current.replace({ id: 'doc', value: 'new document' });
        });
        expect(host.writes).toHaveLength(1);
        expect(host.documents.hud).toEqual([{ id: 'doc', value: 'new document' }]);
    });

    it('loads an existing document from a valid flat host snapshot rather than treating it as absent', async () => {
        host.snapshotOverride = { projectId: 'project-1', revision: 1, domains: {}, documents: host.documents.hud };
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(result.current.document.value).toBe('saved');
    });
});

describe('rapid edits through one document queue', () => {
    const stored = () => (host.documents.hud.find(doc => (doc as TestDocument).id === 'doc') as TestDocument).value;

    it('saves the last of several quick edits instead of refusing the queue\'s own successors', async () => {
        host.advanceOnWrite = true;
        host.holdWrites = true;
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        let first!: Promise<void>;
        let second!: Promise<void>;
        let third!: Promise<void>;
        act(() => {
            first = result.current.replace({ id: 'doc', value: 'a' });
            second = result.current.replace({ id: 'doc', value: 'ab' });
        });
        // The first write is at the host; the second waits behind it.
        await waitFor(() => expect(host.heldWrites).toHaveLength(1));
        await act(async () => { host.releaseWrites(); await first; });
        // The queue's own write moved the revision: the document stays editable.
        expect(result.current.hydrated).toBe(true);
        act(() => { third = result.current.replace({ id: 'doc', value: 'abc' }); });
        await waitFor(() => expect(host.heldWrites).toHaveLength(1));
        await act(async () => { host.releaseWrites(); await second; });
        await waitFor(() => expect(host.heldWrites).toHaveLength(1));
        await act(async () => { host.releaseWrites(); await third; });
        expect(host.writes.map(write => (write.value as TestDocument).value)).toEqual(['a', 'ab', 'abc']);
        expect(stored()).toBe('abc');
        expect(result.current.document.value).toBe('abc');
        expect(result.current.error).toBeNull();
        expect(host.status.revision).toBe(4);
    });

    it('refuses a queued edit made before someone else changed the document, and shows the host copy', async () => {
        host.advanceOnWrite = true;
        host.holdWrites = true;
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        let first!: Promise<void>;
        let second!: Promise<void>;
        act(() => {
            first = result.current.replace({ id: 'doc', value: 'mine' });
            second = result.current.replace({ id: 'doc', value: 'mine too' });
        });
        await waitFor(() => expect(host.heldWrites).toHaveLength(1));
        // Another editor writes the document while the first edit is at the host,
        // so the host refuses that edit as a conflict.
        bumpRevision([{ id: 'doc', value: 'theirs' }]);
        host.failNextWrite = new Error('The project changed. Reload and try again.');
        await act(async () => {
            host.releaseWrites();
            await expect(first).rejects.toThrow(/project changed/);
            await expect(second).rejects.toThrow(/superseded/);
        });
        await waitFor(() => expect(result.current.document.value).toBe('theirs'));
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        expect(host.writes).toEqual([]);
        expect(stored()).toBe('theirs');
    });

    it('still saves a later edit after an earlier one fails, and shows the host copy when the last one fails', async () => {
        host.advanceOnWrite = true;
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        host.failNextWrite = new Error('Disk busy');
        let first!: Promise<void>;
        let second!: Promise<void>;
        act(() => {
            first = result.current.replace({ id: 'doc', value: 'lost' });
            second = result.current.replace({ id: 'doc', value: 'kept' });
        });
        await act(async () => {
            await expect(first).rejects.toThrow('Disk busy');
            await second;
        });
        expect(stored()).toBe('kept');
        expect(result.current.document.value).toBe('kept');

        host.failNextWrite = new Error('Disk full');
        await act(async () => {
            await expect(result.current.replace({ id: 'doc', value: 'refused' })).rejects.toThrow('Disk full');
        });
        expect(result.current.document.value).toBe('kept');
        expect(result.current.error?.message).toBe('Disk full');
        expect(stored()).toBe('kept');
    });

    it('does not let a queued edit write into a project opened meanwhile', async () => {
        host.advanceOnWrite = true;
        const { result } = mount();
        await waitFor(() => expect(result.current.hydrated).toBe(true));
        // Right after the first save lands, another project opens.
        host.onAdvance = () => {
            host.onAdvance = null;
            host.status = { projectId: 'project-2', revision: 1, readOnly: false };
            host.documents = { hud: [{ id: 'doc', value: 'project two' }] };
            openSession();
        };
        let first!: Promise<void>;
        let second!: Promise<void>;
        act(() => {
            first = result.current.replace({ id: 'doc', value: 'one' });
            second = result.current.replace({ id: 'doc', value: 'two' });
        });
        await act(async () => {
            await expect(first).rejects.toThrow(/superseded/);
            await expect(second).rejects.toThrow(/superseded/);
        });
        expect(host.writes.map(write => (write.value as TestDocument).value)).toEqual(['one']);
        expect(host.documents.hud).toEqual([{ id: 'doc', value: 'project two' }]);
    });
});

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { projectService } from './projectService';
import { frontendDiagnostics } from '../diagnostics/runtime';
import { editorSession, type EditorSessionLease } from './editorSession';

// A plain Error named AbortError: a DOMException is not an Error in every runtime, and the
// caller must see why its edit was dropped rather than a generic save failure.
const superseded = () => Object.assign(new Error('Project document write was superseded.'), { name: 'AbortError' });

/**
 * A small React adapter for one authored project document.
 *
 * The host is the only authority. This hook deliberately has no browser
 * persistence fallback: an unopened project has an in-memory editing value,
 * while every mutation requires the native project to be writable.
 */

export interface NativeProjectDocumentState<T extends { id: string }> {
  document: T;
  /** True only after a confirmed read, or for the non-persistable no-project preview. */
  hydrated: boolean;
  error: Error | null;
  replace: (next: T) => Promise<void>;
  refresh: () => void;
}

/** Which stored document a value belongs to. Revisions are not part of it. */
const documentIdentity = (domain: string, documentId: string, projectId: string | null): string => (
  JSON.stringify([domain, documentId, projectId])
);

interface DocumentReadAttempt {
  identity: string;
  session: EditorSessionLease;
  refreshToken: number;
}

/**
 * Everything this hook knows about one document between project, session and
 * refresh changes. The host's stored copy is always the last confirmed read
 * plus this queue's own successful writes: `advances` records the revision
 * steps those writes made, so a queued edit is not mistaken for a conflict
 * with its own predecessor. Any other revision change means someone else
 * wrote, and queued edits made against the old content are refused.
 */
interface WriteScope<T> {
  /** Revision of the last confirmed read, or null before one succeeds. */
  confirmedRevision: number | null;
  /** Counts confirmed reads; a write is only valid against the read it was made after. */
  reads: number;
  /** Revision steps made by this queue's own writes: from -> to. */
  advances: Map<number, number>;
  /** Revision a write was sent at, while the host has it. */
  inFlight: number | null;
  /** A revision change arrived while a write was in flight and still needs checking. */
  deferred: boolean;
  /** Writes queued or in flight. */
  pending: number;
  /** The content the host is known to hold. */
  persisted: T | null;
}

interface ConfirmedDocumentRead<T> {
  attempt: DocumentReadAttempt;
  kind: 'loaded' | 'absent' | 'unopened';
  scope: WriteScope<T>;
}

const createScope = <T,>(): WriteScope<T> => ({
  confirmedRevision: null, reads: 0, advances: new Map(), inFlight: null, deferred: false, pending: 0, persisted: null,
});

/** True when the host reached `revision` from the last confirmed read through this queue's own writes only. */
const ownedThrough = <T,>(scope: WriteScope<T>, revision: number): boolean => {
  let at = scope.confirmedRevision;
  if (at === null) return false;
  for (let steps = 0; at !== revision && steps <= scope.advances.size; steps += 1) {
    const next = scope.advances.get(at);
    if (next === undefined) return false;
    at = next;
  }
  return at === revision;
};

const sameContent = (left: unknown, right: unknown): boolean => {
  if (left === right) return true;
  try { return JSON.stringify(left) === JSON.stringify(right); } catch { return false; }
};

export function useNativeProjectDocument<T extends { id: string }>(
  domain: string,
  documentId: string,
  createDefault: () => T,
): NativeProjectDocumentState<T> {
  const [document, setDocument] = useState<T>(() => createDefault());
  const [projectId, setProjectId] = useState<string | null>(() => projectService.getStatus().projectId);
  const [confirmedRead, setConfirmedReadState] = useState<ConfirmedDocumentRead<T> | null>(null);
  // Mirrors confirmedRead synchronously, for writes that run before React renders.
  const confirmedRef = useRef<ConfirmedDocumentRead<T> | null>(null);
  const setConfirmedRead = useCallback((value: ConfirmedDocumentRead<T> | null) => {
    confirmedRef.current = value;
    setConfirmedReadState(value);
  }, []);
  const activeRead = useRef<DocumentReadAttempt | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  // Bumped when an in-flight write settles after a revision change it delayed checking.
  const [settleToken, setSettleToken] = useState(0);
  const sessionSnapshot = useSyncExternalStore(
    editorSession.subscribe,
    editorSession.getSnapshot,
    editorSession.getSnapshot,
  );
  const identity = documentIdentity(domain, documentId, projectId);
  // A new scope for each document, session generation and explicit refresh;
  // revision changes keep it, so the queue can recognise its own writes.
  const scope = useMemo(() => createScope<T>(), [identity, sessionSnapshot.generation, refreshToken]);
  // The scope writes may use. Set at commit; refresh() revokes it at once.
  const scopeRef = useRef<WriteScope<T> | null>(null);
  const hydrated = confirmedRead !== null
    && confirmedRead.scope === scope
    && confirmedRead.attempt.identity === identity
    && confirmedRead.attempt.refreshToken === refreshToken
    && (confirmedRead.kind === 'unopened'
      || (sessionSnapshot.phase === 'ready'
        && (ownedThrough(scope, sessionSnapshot.revision) || scope.inFlight !== null)));
  const writeQueue = useRef<Promise<void>>(Promise.resolve());
  const writeSequence = useRef(0);
  // The identity `document` currently describes. A revision bump, session
  // re-lease or refresh re-hydrates the same document, and the hook keeps
  // returning it meanwhile: editors copy `document` into drafts, so a
  // placeholder default here would wipe the user's data. Only the first load
  // or a project/document switch starts from the default.
  const shownIdentity = useRef(documentIdentity(domain, documentId, projectId));

  useEffect(() => projectService.subscribe((status) => {
    setProjectId(status.projectId);
  }), []);

  // Invalidate old callbacks at commit, before the newly selected editor can accept input.
  useLayoutEffect(() => {
    if (scopeRef.current !== scope) scopeRef.current = scope;
    const attempt: DocumentReadAttempt = { identity, session: sessionSnapshot, refreshToken };
    activeRead.current = attempt;
    // This queue's own writes moved the revision: the confirmed read still
    // describes the host's copy, so keep it and keep accepting edits. A
    // change seen while a write is in flight is checked once it settles.
    if (projectId && confirmedRef.current?.scope === scope && sessionSnapshot.phase === 'ready'
      && sessionSnapshot.projectId === projectId) {
      if (ownedThrough(scope, sessionSnapshot.revision)) return undefined;
      if (scope.inFlight !== null) {
        scope.deferred = true;
        return undefined;
      }
    }
    const controller = new AbortController();
    const invalidate = () => {
      if (activeRead.current === attempt) activeRead.current = null;
      controller.abort();
    };
    let finished = false;
    const lease = projectId
      ? (sessionSnapshot.phase === 'ready' ? sessionSnapshot : null)
      : null;
    const generation = sessionSnapshot.generation;
    const isCurrent = () => {
      const status = projectService.getStatus();
      const session = editorSession.getSnapshot();
      return activeRead.current === attempt
        && status.projectId === projectId
        && status.revision === (lease?.revision ?? status.revision)
        && session.generation === generation
        && (!projectId || (Boolean(lease) && editorSession.isCurrent(lease)));
    };
    const span = frontendDiagnostics.startSpan('project_document', 'hydrate', {
      category: 'project_read', detailedOnly: true,
    });
    const unsubscribeSession = editorSession.subscribe(() => {
      if (!isCurrent()) invalidate();
    });
    const unsubscribeProject = projectService.subscribe((status) => {
      if (status.projectId !== projectId || (lease && status.revision !== lease.revision)) invalidate();
    });
    const finish = (outcome: 'success' | 'failure' | 'cancelled') => {
      if (finished) return;
      finished = true;
      span.finish(outcome);
    };
    setConfirmedRead(null);
    setError(null);
    if (shownIdentity.current !== identity) {
      shownIdentity.current = identity;
      setDocument(createDefault());
    }

    if (!projectId) {
      setConfirmedRead({ attempt, kind: 'unopened', scope });
      finish('success');
      return () => { invalidate(); unsubscribeSession(); unsubscribeProject(); };
    }

    if (!lease || lease.projectId !== projectId || !isCurrent()) {
      finish('cancelled');
      return () => { invalidate(); unsubscribeSession(); unsubscribeProject(); };
    }

    void projectService.getSnapshotAll(domain, span.context).then((snapshot) => {
      if (controller.signal.aborted || !isCurrent()) return;
      if (!snapshot || snapshot.projectId !== lease.projectId || snapshot.revision !== lease.revision || snapshot.hasMore === true) {
        throw new Error('The project document snapshot was unavailable, incomplete or out of date. Reload before editing.');
      }
      const values = snapshot.domains?.[domain];
      // getSnapshotAll normalizes native domain pages and the in-memory host's
      // domain-filtered flat pages. A missing or malformed list is not absence.
      const documents = Array.isArray(values)
        ? values
        : values && typeof values === 'object' && Array.isArray((values as { documents?: unknown[] }).documents)
          ? (values as { documents: unknown[] }).documents
          : (!snapshot.domains || Object.keys(snapshot.domains).length === 0) && Array.isArray(snapshot.documents)
            ? snapshot.documents
            : null;
      if (!documents || documents.some(candidate => !candidate || typeof candidate !== 'object'
        || typeof (candidate as { id?: unknown }).id !== 'string')) {
        throw new Error('The project document list could not be read. Reload before editing.');
      }
      const loaded = documents.find((candidate): candidate is T => (
        Boolean(candidate) && typeof candidate === 'object' &&
        (candidate as { id?: unknown }).id === documentId
      ));
      if (controller.signal.aborted || !isCurrent()) return;
      const value = loaded ? loaded : createDefault();
      scope.confirmedRevision = lease.revision;
      scope.reads += 1;
      scope.advances.clear();
      scope.persisted = value;
      // Equal content keeps the current object, so a re-hydrate does not hand
      // consumers a new document they would re-sync to. While edits are still
      // queued the shown document is ahead of the host; they settle it.
      if (scope.pending === 0) setDocument((current) => (sameContent(current, value) ? current : value));
      setConfirmedRead({ attempt, kind: loaded ? 'loaded' : 'absent', scope });
      finish('success');
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || !isCurrent()) return;
      setError(cause instanceof Error ? cause : new Error('Project document could not be hydrated'));
      // Retain the last available value, but never authorize a write after a failed read.
      setConfirmedRead(null);
      span.fail(cause);
      finish('failure');
    });

    return () => {
      invalidate();
      unsubscribeSession();
      unsubscribeProject();
      finish('cancelled');
    };
  }, [domain, documentId, projectId, identity, createDefault, refreshToken, sessionSnapshot, scope, settleToken, setConfirmedRead]);

  const replace = useCallback(async (next: T): Promise<void> => {
    const span = frontendDiagnostics.startSpan('project_document', 'replace', { category: 'project_write' });
    try {
      projectService.assertWritable();
      if (next.id !== documentId) throw new Error(`The ${domain} document id is immutable`);
      const lease = editorSession.captureReady();
      const statusAtStart = projectService.getStatus();
      if (!statusAtStart.projectId || !lease || !editorSession.isCurrent(lease)) {
        throw new Error('A native project document requires a current ready editor session.');
      }
      editorSession.requireWritable(lease, statusAtStart);
      // A stale callback must not borrow permission from a newer document or
      // retry, and nothing may be written before a confirmed read. Revision
      // changes made by this queue's own writes keep that read valid.
      const confirmed = confirmedRef.current;
      if (scopeRef.current !== scope || !confirmed || confirmed.scope !== scope || confirmed.kind === 'unopened'
        || statusAtStart.projectId !== projectId || statusAtStart.revision !== lease.revision
        || !(ownedThrough(scope, statusAtStart.revision) || scope.inFlight !== null)) {
        throw new Error('The project document must be loaded successfully before it can be saved. Reload and try again.');
      }
      setError(null);
      // Update in place so the editor remains responsive while the host commits.
      const fallback = document;
      const sequence = ++writeSequence.current;
      const reads = scope.reads;
      const isCurrent = () => {
        const status = projectService.getStatus();
        const session = editorSession.getSnapshot();
        return scopeRef.current === scope
          && scope.reads === reads
          && status.projectId === projectId
          && status.projectId === lease.projectId
          && editorSession.isSameSession(lease)
          && session.phase === 'ready'
          && session.revision === status.revision
          && ownedThrough(scope, status.revision);
      };
      setDocument(next);
      scope.pending += 1;
      const write = writeQueue.current.then(async () => {
        // Only content made against the host's current copy may be written:
        // an edit queued before someone else's change is refused, never rebased.
        if (!isCurrent()) throw superseded();
        const before = projectService.getStatus().revision;
        scope.inFlight = before;
        try {
          const result = await projectService.applyChanges(
            [{ domain, operation: 'upsert', id: documentId, value: next }],
            span.context,
          );
          const afterWrite = projectService.getStatus();
          if (afterWrite.projectId !== lease.projectId || !editorSession.isSameSession(lease)) {
            throw superseded();
          }
          const after = result && typeof result.revision === 'number' ? result.revision : afterWrite.revision;
          if (after !== before) scope.advances.set(before, after);
          scope.persisted = next;
        } finally {
          scope.inFlight = null;
        }
      });
      // Keep the queue alive after a failed write so a later user edit can
      // recover instead of inheriting a rejected promise forever.
      writeQueue.current = write.catch(() => undefined);
      const settle = () => {
        scope.pending -= 1;
        if (scope.deferred && scope.inFlight === null) {
          scope.deferred = false;
          if (scopeRef.current === scope) setSettleToken((value) => value + 1);
        }
      };
      try { await write; }
      catch (cause: unknown) {
        settle();
        const failure = cause instanceof Error ? cause : new Error('Project document could not be saved');
        // The latest edit failed: show what the host really holds, not an
        // older screen value, and say why.
        if (scopeRef.current === scope && sequence === writeSequence.current
          && projectService.getStatus().projectId === projectId) {
          setDocument(scope.persisted ?? fallback);
          setError(failure);
        }
        throw failure;
      }
      settle();
      span.finish('success');
    } catch (cause) {
      span.fail(cause);
      span.finish('failure');
      throw cause;
    }
  }, [document, domain, documentId, projectId, scope]);

  const refresh = useCallback(() => {
    // Revocation is synchronous, including calls made before React renders.
    activeRead.current = null;
    scopeRef.current = null;
    setConfirmedRead(null);
    setRefreshToken((value) => value + 1);
  }, [setConfirmedRead]);
  return { document, hydrated, error, replace, refresh };
}

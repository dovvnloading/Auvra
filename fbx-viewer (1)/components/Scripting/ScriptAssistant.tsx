import React, { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CrossIcon, WarningIcon } from '../UI/Icons';
import { hostProviderService, type InferenceJob, type InferenceScope } from '../../services/HostProviderService';
import { editorSession, type EditorSessionReadyLease } from '../../utils/editorSession';
import { AiRouteBar } from '../Settings/AiRouteBar';
import { Button, Spinner, TextArea } from '../UI/kit';
import { composeScriptRequest, extractScriptCode } from './scriptAssistantPrompt';

interface ScriptAssistantProps {
  /** The script as it stands in the editor. */
  draft: string;
  reference: Parameters<typeof composeScriptRequest>[2];
  /** Hands over the script the model proposes, for review. Nothing reaches the script from here. */
  onProposal: (code: string) => void;
}

interface AssistantRun {
  lease: EditorSessionReadyLease;
  projectId: string;
  job: InferenceJob | null;
  stopped: boolean;
  cancellationStarted: boolean;
}

const terminal = (job: InferenceJob) => ['succeeded', 'failed', 'cancelled'].includes(job.status);
const cancellationMessage = (job: InferenceJob): string => {
  if (job.status === 'cancelled') return 'Request cancelled. Provider charges may still apply.';
  if (job.status === 'succeeded') return 'The request already completed; its answer was discarded. Provider charges may still apply.';
  if (job.status === 'failed') return 'The stopped request ended with a failure. Its answer was discarded.';
  return 'Cancellation requested; the provider may still be running. Provider charges may still apply.';
};

/** Asks the chosen coding model to write or change the script, along the foot of the code. */
export const ScriptAssistant: React.FC<ScriptAssistantProps> = ({ draft, reference, onProposal }) => {
  const [request, setRequest] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancellation, setCancellation] = useState<string | null>(null);
  const [owner] = useState(() => editorSession.captureReady());
  const session = useSyncExternalStore(editorSession.subscribe, editorSession.getSnapshot, editorSession.getSnapshot);
  const canAsk = Boolean(owner?.projectId && session.phase === 'ready' && session.projectId === owner.projectId
    && session.generation === owner.generation && session.levelId === owner.levelId);
  const active = useRef<AssistantRun | null>(null);
  const lastStopped = useRef<AssistantRun | null>(null);
  const mounted = useRef(false);

  const showCancellation = useCallback((run: AssistantRun, message: string) => {
    if (mounted.current && lastStopped.current === run) setCancellation(message);
  }, []);

  const cancelRun = useCallback(async (run: AssistantRun) => {
    const job = run.job;
    if (!job || run.cancellationStarted) return;
    run.cancellationStarted = true;
    try {
      if (!job.jobId && !terminal(job)) throw new Error('No job id was returned.');
      const result = terminal(job) ? job : await hostProviderService.cancelInference(job.jobId, run.projectId);
      showCancellation(run, cancellationMessage(result));
      // A cancellation acknowledgement is not a terminal state. Only follow
      // it while its notice is still reachable and its owning session is open.
      const scope: InferenceScope = {
        projectId: run.projectId,
        isCurrent: () => mounted.current && lastStopped.current === run && editorSession.isSameSession(run.lease),
      };
      if (!terminal(result) && scope.isCurrent()) {
        const done = await hostProviderService.waitForJob(result, undefined, undefined, scope);
        if (scope.isCurrent()) showCancellation(run, cancellationMessage(done));
      }
    } catch {
      showCancellation(run, 'Cancellation could not be confirmed. The provider may still be running or charge for work.');
    }
  }, [showCancellation]);

  const stopRun = useCallback((run: AssistantRun, notify: boolean) => {
    if (active.current !== run) return;
    // Revoke publication immediately, before any asynchronous cancellation.
    run.stopped = true;
    active.current = null;
    if (notify) {
      lastStopped.current = run;
      setWorking(false);
      setCancellation(run.job
        ? 'Cancellation requested; provider charges may still apply.'
        : 'Stopped locally; waiting for the job acknowledgement before requesting provider cancellation.');
    }
    void cancelRun(run);
  }, [cancelRun]);

  useLayoutEffect(() => {
    mounted.current = true;
    const unsubscribe = editorSession.subscribe(() => {
      const run = active.current;
      if (run && !editorSession.isSameSession(run.lease)) stopRun(run, true);
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      lastStopped.current = null;
      const run = active.current;
      if (run) stopRun(run, false);
    };
  }, [stopRun]);

  const ask = async () => {
    const wanted = request.trim();
    // The ref, not the rendered busy flag, owns admission to inference.
    if (!wanted || active.current || !mounted.current || !owner?.projectId || !editorSession.isSameSession(owner)) return;
    const run: AssistantRun = { lease: owner, projectId: owner.projectId, job: null, stopped: false, cancellationStarted: false };
    active.current = run;
    const scope: InferenceScope = {
      projectId: run.projectId,
      isCurrent: () => mounted.current && active.current === run && !run.stopped && editorSession.isSameSession(run.lease),
    };
    setWorking(true);
    setError(null);
    try {
      const job = await hostProviderService.submitInference({
        capability: 'code',
        input: composeScriptRequest(wanted, draft, reference),
        consent: 'explicit',
      }, scope);
      run.job = job;
      if (!scope.isCurrent()) {
        // Stop can arrive before submitInference returns a job id.
        void cancelRun(run);
        return;
      }
      const done = await hostProviderService.waitForJob(job, undefined, undefined, scope);
      if (!scope.isCurrent()) return;
      if (done.status !== 'succeeded') throw new Error(done.error?.message || 'The model did not answer.');
      const code = extractScriptCode(String(done.outputText ?? ''));
      if (!code) throw new Error('The model answered with nothing.');
      onProposal(code);
    } catch (cause) {
      if (scope.isCurrent()) setError(cause instanceof Error ? cause.message : 'The model did not answer.');
      else if (run.stopped && !run.job) showCancellation(run, 'No job was acknowledged; provider cancellation could not be confirmed.');
    } finally {
      // A stopped request must not clear a later request's busy state/job id.
      if (active.current === run) {
        active.current = null;
        if (mounted.current) setWorking(false);
      }
    }
  };

  const stop = () => {
    const run = active.current;
    if (run) stopRun(run, true);
  };

  return (
    <section aria-label="Script assistant" className="shrink-0 border-t border-line bg-panel">
      {error && (
        <div role="alert" className="flex items-start gap-2 border-b border-line bg-bad/10 px-3 py-1.5 text-2xs text-ink">
          <WarningIcon size={13} className="mt-px shrink-0 text-bad" />
          <span className="selectable min-w-0 flex-1">{error}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setError(null)} className="text-ink-3 hover:text-ink"><CrossIcon size={13} /></button>
        </div>
      )}
      {cancellation && (
        <div role="status" className="flex items-start gap-2 border-b border-line px-3 py-1.5 text-2xs text-ink">
          <span className="selectable min-w-0 flex-1">{cancellation}</span>
          <button type="button" aria-label="Dismiss cancellation status" onClick={() => { lastStopped.current = null; setCancellation(null); }} className="text-ink-3 hover:text-ink"><CrossIcon size={13} /></button>
        </div>
      )}
      {!canAsk && <p className="px-3 py-1.5 text-2xs text-ink">This editor session is no longer active. Reopen the script editor to use AI.</p>}
      <div className="flex gap-2 p-2">
        <TextArea
          value={request}
          onChange={(event) => setRequest(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void ask(); }
          }}
          disabled={working || !canAsk}
          placeholder="What should the script do? For example: spin this object, and open the door when the player comes close."
          aria-label="What the script should do"
          className="h-[62px] flex-1"
        />
        <div className="flex w-56 shrink-0 flex-col justify-end gap-1.5">
          <AiRouteBar capability="code" label="Coding model" placement="top-end" />
          {working ? (
            <Button size="lg" className="w-full" onClick={stop} icon={<Spinner className="text-accent" />}>Writing. Stop</Button>
          ) : (
            <Button variant="primary" size="lg" className="w-full" disabled={!request.trim() || !canAsk} onClick={() => void ask()}>
              Write it <span className="text-2xs font-normal opacity-60">Ctrl Enter</span>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
};

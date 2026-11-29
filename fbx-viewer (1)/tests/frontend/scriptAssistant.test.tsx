import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScriptAssistant } from '../../components/Scripting/ScriptAssistant';
import { hostProviderService, type InferenceJob, type InferenceScope } from '../../services/HostProviderService';
import { editorSession } from '../../utils/editorSession';

vi.mock('../../components/Settings/AiRouteBar', () => ({ AiRouteBar: () => null }));
vi.mock('../../services/HostProviderService', () => ({
  hostProviderService: { submitInference: vi.fn(), waitForJob: vi.fn(), cancelInference: vi.fn() },
}));

const submit = vi.mocked(hostProviderService.submitInference);
const wait = vi.mocked(hostProviderService.waitForJob);
const cancel = vi.mocked(hostProviderService.cancelInference);
const job = (jobId: string, status: InferenceJob['status'] = 'running', outputText?: string): InferenceJob =>
  ({ jobId, status, outputText });

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

const open = (projectId: string) => editorSession.complete(editorSession.beginTransition(), projectId, 'level', 1);
const mount = (onProposal = vi.fn()) => {
  const view = render(<ScriptAssistant draft="old script" reference={[]} onProposal={onProposal} />);
  return { ...view, onProposal };
};
const start = (prompt: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'What the script should do' }), { target: { value: prompt } });
  fireEvent.click(screen.getByRole('button', { name: /Write it/ }));
};
const stop = () => fireEvent.click(screen.getByRole('button', { name: /Writing. Stop/ }));

beforeEach(() => {
  submit.mockReset();
  wait.mockReset();
  cancel.mockReset();
  cancel.mockImplementation(async id => job(id, 'cancelled'));
  open('project-a');
});

describe('Script Assistant request ownership', () => {
  it('cancels a late submit acknowledgement without touching a newer request', async () => {
    const a = deferred<InferenceJob>();
    const b = deferred<InferenceJob>();
    const answer = deferred<InferenceJob>();
    submit.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    wait.mockReturnValueOnce(answer.promise);
    const { onProposal } = mount();
    start('first');
    expect(submit.mock.calls[0][0]).toMatchObject({ capability: 'code', consent: 'explicit' });
    const scope = submit.mock.calls[0][1] as InferenceScope;
    expect(scope.isCurrent()).toBe(true);
    stop();
    expect(scope.isCurrent()).toBe(false);
    expect(screen.getByText(/waiting for the job acknowledgement/)).toBeInTheDocument();
    start('second');
    await act(async () => { a.resolve(job('a')); });
    expect(cancel).toHaveBeenCalledExactlyOnceWith('a', 'project-a');
    expect(wait).not.toHaveBeenCalled();
    expect(onProposal).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Writing. Stop/ })).toBeEnabled();
    await act(async () => { b.resolve(job('b')); });
    await act(async () => { answer.resolve(job('b', 'succeeded', 'second script')); });
    expect(onProposal).toHaveBeenCalledExactlyOnceWith('second script');
    expect(screen.getByRole('button', { name: /Write it/ })).toBeEnabled();
  });

  it('ignores a stopped poll success and still sends Stop to the newer job', async () => {
    const a = deferred<InferenceJob>();
    const b = deferred<InferenceJob>();
    submit.mockResolvedValueOnce(job('a')).mockResolvedValueOnce(job('b'));
    wait.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const { onProposal } = mount();
    await act(async () => { start('first'); });
    await act(async () => { stop(); });
    await act(async () => { start('second'); });
    await act(async () => { a.resolve(job('a', 'succeeded', 'stale code')); });
    expect(onProposal).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Writing. Stop/ })).toBeEnabled();
    await act(async () => { stop(); });
    expect(cancel.mock.calls).toEqual([['a', 'project-a'], ['b', 'project-a']]);
    await act(async () => { b.reject(new Error('late poll failure')); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onProposal).not.toHaveBeenCalled();
  });

  it('keeps cancellation acknowledgement distinct from confirmed cancellation', async () => {
    const answer = deferred<InferenceJob>();
    const confirmation = deferred<InferenceJob>();
    submit.mockResolvedValue(job('a'));
    wait.mockReturnValueOnce(answer.promise).mockReturnValueOnce(confirmation.promise);
    cancel.mockResolvedValueOnce(job('a', 'cancel_requested'));
    const { onProposal } = mount();
    await act(async () => { start('first'); });
    await act(async () => { stop(); });
    expect(screen.getByText(/Cancellation requested; the provider may still be running/)).toBeInTheDocument();
    await act(async () => { confirmation.resolve(job('a', 'cancelled')); });
    expect(screen.getByText(/Request cancelled. Provider charges may still apply/)).toBeInTheDocument();
    await act(async () => { answer.resolve(job('a', 'succeeded', 'late answer')); });
    expect(onProposal).not.toHaveBeenCalled();
  });

  it('reports a cancellation failure without making a late answer actionable', async () => {
    const answer = deferred<InferenceJob>();
    submit.mockResolvedValue(job('a'));
    wait.mockReturnValueOnce(answer.promise);
    cancel.mockRejectedValueOnce(new Error('host unavailable'));
    const { onProposal } = mount();
    await act(async () => { start('first'); });
    await act(async () => { stop(); });
    expect(screen.getByText(/Cancellation could not be confirmed/)).toBeInTheDocument();
    await act(async () => { answer.resolve(job('a', 'succeeded', 'late answer')); });
    expect(onProposal).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Write it/ })).toBeEnabled();
  });

  it('reports an already completed stopped request without publishing it', async () => {
    const response = deferred<InferenceJob>();
    submit.mockReturnValueOnce(response.promise);
    const { onProposal } = mount();
    start('first');
    stop();
    await act(async () => { response.resolve(job('a', 'succeeded', 'late answer')); });
    expect(screen.getByText(/already completed; its answer was discarded/)).toBeInTheDocument();
    expect(onProposal).not.toHaveBeenCalled();
    expect(wait).not.toHaveBeenCalled();
  });

  it('cancels on hide/unmount even before acknowledgement and cannot publish into a reopened assistant', async () => {
    const response = deferred<InferenceJob>();
    submit.mockReturnValueOnce(response.promise);
    const old = mount();
    start('first');
    old.unmount();
    const current = mount();
    await act(async () => { response.resolve(job('a')); });
    expect(cancel).toHaveBeenCalledExactlyOnceWith('a', 'project-a');
    expect(old.onProposal).not.toHaveBeenCalled();
    expect(current.onProposal).not.toHaveBeenCalled();
  });

  it.each(['project-b', 'project-a'])('fences a replacement session (%s), even when reopening the same project', async (nextProject) => {
    const response = deferred<InferenceJob>();
    submit.mockReturnValueOnce(response.promise);
    const { onProposal } = mount();
    start('first');
    const scope = submit.mock.calls[0][1] as InferenceScope;
    act(() => { open(nextProject); });
    expect(scope.isCurrent()).toBe(false);
    expect(screen.getByRole('button', { name: /Write it/ })).toBeDisabled();
    await act(async () => { response.resolve(job('a')); });
    expect(cancel).toHaveBeenCalledExactlyOnceWith('a', 'project-a');
    expect(wait).not.toHaveBeenCalled();
    expect(onProposal).not.toHaveBeenCalled();
  });

  it('allows revision changes within the same session and publishes only a successful current proposal', async () => {
    const response = deferred<InferenceJob>();
    submit.mockResolvedValue(job('a'));
    wait.mockReturnValueOnce(response.promise);
    const { onProposal } = mount();
    await act(async () => { start('first'); });
    act(() => { editorSession.advanceRevision('project-a', 2); });
    await act(async () => { response.resolve(job('a', 'succeeded', 'new code')); });
    expect(onProposal).toHaveBeenCalledExactlyOnceWith('new code');
    expect(cancel).not.toHaveBeenCalled();
  });

  it('does not let a stopped submission rejection replace a newer active error', async () => {
    const a = deferred<InferenceJob>();
    submit.mockReturnValueOnce(a.promise).mockRejectedValueOnce(new Error('second request failed'));
    const { onProposal } = mount();
    start('first');
    stop();
    await act(async () => { start('second'); });
    expect(screen.getByRole('alert')).toHaveTextContent('second request failed');
    await act(async () => { a.reject(new Error('old failure')); });
    expect(screen.getByRole('alert')).toHaveTextContent('second request failed');
    expect(onProposal).not.toHaveBeenCalled();
  });
});

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OperationCenter } from '../../components/UI/OperationCenter';
import { OperationProvider, useOperationActions, type OperationHandle } from '../../context/OperationContext';

const longLabel = 'Import ' + 'VeryLongUnbrokenAssetName'.repeat(10);
const longDetail = 'Reading ' + 'VeryLongUnbrokenSourcePath'.repeat(10);
const labelFor = (index: number) => index === 15 ? longLabel : `Task ${index + 1}`;

function Fixture({ handles, onWorkspaceClick }: {
  handles: OperationHandle[];
  onWorkspaceClick: () => void;
}) {
  const { startOperation } = useOperationActions();
  return (
    <>
      <button type="button" onClick={() => {
        for (let index = 0; index < 16; index++) {
          handles.push(startOperation({
            kind: 'test.operation',
            phase: 'reading',
            label: labelFor(index),
            detail: index === 15 ? longDetail : `Reading item ${index + 1}`,
            progress: index === 1 ? null : index / 20,
            cancellable: index !== 2,
          }));
        }
      }}>Start tasks</button>
      <button type="button" onClick={onWorkspaceClick}>Workspace action</button>
      <OperationCenter />
    </>
  );
}

function startBatch() {
  const handles: OperationHandle[] = [];
  const onWorkspaceClick = vi.fn();
  render(<OperationProvider><Fixture handles={handles} onWorkspaceClick={onWorkspaceClick} /></OperationProvider>);
  expect(screen.queryByRole('region', { name: 'Background operations' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Start tasks' }));
  expect(handles).toHaveLength(16);
  return { handles, onWorkspaceClick };
}

const region = () => screen.getByRole('region', { name: 'Background operations' });
const list = () => screen.getByRole('list', { name: 'Active operations' });
const toggle = () => within(region()).getByRole('button', { name: /^16 background operations/ });
const cancelLast = () => within(list()).getByRole('button', { name: `Cancel ${longLabel}` });
const finishAll = (handles: OperationHandle[]) => act(() => {
  for (const handle of handles) handle.finish(handle.signal.aborted ? 'cancelled' : 'success');
});

describe('OperationCenter', () => {
  it('keeps a large mixed task batch in a viewport-bounded, keyboard-scrollable list', () => {
    const { handles } = startBatch();
    expect(region()).toHaveClass('w-[min(360px,calc(100vw-1rem))]', 'max-h-[calc(100vh-4rem)]', 'pointer-events-none');
    expect(list()).toHaveClass('min-h-0', 'w-full', 'overflow-y-auto', 'overscroll-contain', 'pointer-events-auto');
    expect(within(list()).getAllByRole('listitem')).toHaveLength(16);
    expect(within(list()).getAllByRole('progressbar')).toHaveLength(16);
    expect(within(list()).getAllByRole('button', { name: /^Cancel / })).toHaveLength(15);
    expect(within(region()).getByRole('status')).toHaveTextContent('16 background operations');
    expect(within(region()).getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(toggle()).toHaveAttribute('aria-controls', list().id);
    act(() => list().focus());
    expect(list()).toHaveFocus();
    expect(list()).toHaveClass('focus-visible:ring-2');
    act(() => cancelLast().focus());
    expect(cancelLast()).toHaveFocus();
    expect(cancelLast()).toHaveClass('focus-visible:ring-2', 'shrink-0');
    expect(within(list()).getByText(longLabel)).toHaveClass('[overflow-wrap:anywhere]');
    expect(within(list()).getByText(longDetail)).toHaveClass('[overflow-wrap:anywhere]');
    expect(within(list()).getByRole('progressbar', { name: 'Task 2' })).not.toHaveAttribute('aria-valuenow');
    expect(within(list()).getByRole('progressbar', { name: 'Task 2' })).toHaveAttribute('aria-valuetext', 'Working');
    expect(within(list()).getByRole('progressbar', { name: longLabel })).toHaveAttribute('aria-valuenow', '75');
    finishAll(handles);
    expect(screen.queryByRole('region', { name: 'Background operations' })).not.toBeInTheDocument();
  });

  it('cancels only the selected operation, preserves its cancelling status and respects cancellation locks', () => {
    const { handles } = startBatch();
    act(() => cancelLast().focus());
    fireEvent.click(cancelLast());
    expect(handles[15].signal.aborted).toBe(true);
    expect(handles.slice(0, 15).every(handle => !handle.signal.aborted)).toBe(true);
    expect(within(list()).getByText('Cancelling safely…')).toBeInTheDocument();
    const cancellingButton = within(list()).getByRole('button', { name: `Cancelling ${longLabel}` });
    expect(cancellingButton).toHaveAttribute('aria-disabled', 'true');
    expect(cancellingButton).toHaveFocus();
    expect(within(region()).getByRole('status')).toHaveTextContent('16 background operations, 1 cancelling');
    expect(within(list()).getByRole('progressbar', { name: longLabel })).toHaveAttribute('aria-valuetext', 'Cancelling safely');
    fireEvent.click(cancellingButton);
    expect(handles.slice(0, 15).every(handle => !handle.signal.aborted)).toBe(true);

    act(() => handles[0].lockCancellation());
    expect(within(list()).queryByRole('button', { name: 'Cancel Task 1' })).not.toBeInTheDocument();
    expect(within(list()).queryByRole('button', { name: 'Cancel Task 3' })).not.toBeInTheDocument();
    act(() => handles[1].update({ progress: 0.4, detail: 'Writing item 2' }));
    expect(within(list()).getByRole('progressbar', { name: 'Task 2' })).toHaveAttribute('aria-valuenow', '40');
    expect(within(list()).getByText('Writing item 2')).toBeInTheDocument();
    act(() => handles[15].finish('cancelled'));
    expect(within(list()).queryByRole('progressbar', { name: longLabel })).not.toBeInTheDocument();
    expect(within(region()).getByRole('status')).toHaveTextContent('15 background operations');
    finishAll(handles);
  });

  it('collapses without hiding task counts or blocking workspace controls and reopens the current task list', () => {
    const { handles, onWorkspaceClick } = startBatch();
    const button = toggle();
    const taskList = list();
    act(() => button.focus());
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    expect(taskList).toHaveAttribute('hidden');
    expect(screen.queryByRole('list', { name: 'Active operations' })).not.toBeInTheDocument();
    expect(within(region()).getByRole('status')).toHaveTextContent('16 background operations');
    fireEvent.click(screen.getByRole('button', { name: 'Workspace action' }));
    expect(onWorkspaceClick).toHaveBeenCalledTimes(1);

    act(() => handles[0].finish('success'));
    const collapsed = within(region()).getByRole('button', { name: '15 background operations' });
    expect(collapsed).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(collapsed);
    expect(collapsed).toHaveAttribute('aria-expanded', 'true');
    expect(within(list()).getAllByRole('listitem')).toHaveLength(15);
    expect(within(list()).queryByRole('progressbar', { name: 'Task 1' })).not.toBeInTheDocument();

    fireEvent.click(collapsed);
    finishAll(handles);
    expect(screen.queryByRole('region', { name: 'Background operations' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start tasks' }));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(within(list()).getAllByRole('listitem')).toHaveLength(16);
    finishAll(handles);
  });
});

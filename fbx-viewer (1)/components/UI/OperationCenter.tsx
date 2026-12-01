import React, { useId, useState } from 'react';
import { ChevronDownIcon, ChevronUpIcon, CrossIcon, SpinnerIcon } from './Icons';
import { useOperationActions, useOperationViews, type OperationView } from '../../context/OperationContext';

const OperationStack: React.FC<{
  operations: OperationView[];
  cancelOperation: (id: string) => void;
}> = ({ operations, cancelOperation }) => {
  const [expanded, setExpanded] = useState(true);
  const listId = useId();
  const cancelling = operations.filter(operation => operation.cancelling).length;
  const summary = `${operations.length} background operation${operations.length === 1 ? '' : 's'}`;
  const status = cancelling ? `${summary}, ${cancelling} cancelling` : summary;

  return (
    <section
      aria-label="Background operations"
      className="fixed right-2 top-14 z-[120] flex w-[min(360px,calc(100vw-1rem))] max-h-[calc(100vh-4rem)] flex-col items-end gap-2 pointer-events-none sm:right-5"
    >
      {/* Announce count/cancellation transitions, not every progress tick from every task. */}
      <span role="status" aria-live="polite" className="sr-only">{status}</span>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(current => !current)}
        className="pointer-events-auto flex max-w-full shrink-0 items-center gap-2 rounded-md border border-blue-500/35 bg-well px-3 py-2 text-left text-xs font-semibold text-gray-100 shadow-lg hover:bg-gray-800 focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        <SpinnerIcon size={14} className="shrink-0 animate-spin text-blue-400" aria-hidden="true" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{status}</span>
        {expanded
          ? <ChevronUpIcon size={14} className="shrink-0" aria-hidden="true" />
          : <ChevronDownIcon size={14} className="shrink-0" aria-hidden="true" />}
      </button>

      {/* Keep the summary visible while the list scrolls. The list itself can be
          focused for keyboard scrolling, including when no task is cancellable. */}
      <ul
        id={listId}
        aria-label="Active operations"
        hidden={!expanded}
        tabIndex={0}
        className="pointer-events-auto min-h-0 w-full space-y-2 overflow-y-auto overscroll-contain rounded-md focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400"
      >
        {operations.map((operation) => {
          const percent = operation.progress === null ? null : Math.round(operation.progress * 100);
          return (
            <li key={operation.id} className="overflow-hidden rounded-md border border-blue-500/35 bg-well/95 shadow-2xl">
              <div className="flex min-w-0 items-start gap-2 px-3 py-2">
                <SpinnerIcon size={17} className="mt-0.5 shrink-0 animate-spin text-blue-400" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0 text-xs font-semibold text-gray-100 [overflow-wrap:anywhere]">{operation.label}</div>
                    {percent !== null && <div className="shrink-0 font-mono text-2xs text-blue-300">{percent}%</div>}
                  </div>
                  <div className="mt-1 text-2xs text-gray-400 [overflow-wrap:anywhere]">
                    {operation.cancelling ? 'Cancelling safely…' : operation.detail || 'Working…'}
                  </div>
                </div>
                {(operation.cancellable || operation.cancelling) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (operation.cancellable && !operation.cancelling) cancelOperation(operation.id);
                    }}
                    aria-disabled={operation.cancelling || undefined}
                    className="shrink-0 rounded p-1 text-gray-400 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 aria-disabled:cursor-default aria-disabled:opacity-50"
                    title={operation.cancelling ? 'Cancellation in progress' : 'Cancel operation'}
                    aria-label={`${operation.cancelling ? 'Cancelling' : 'Cancel'} ${operation.label}`}
                  >
                    <CrossIcon size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div
                className="h-1 bg-gray-800"
                role="progressbar"
                aria-label={operation.label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent === null ? undefined : percent}
                aria-valuetext={operation.cancelling ? 'Cancelling safely' : percent === null ? 'Working' : undefined}
              >
                {operation.progress === null ? (
                  <div className="h-full bg-blue-500 animate-progress-indeterminate" />
                ) : (
                  <div className="h-full bg-blue-500 transition-[width] duration-200" style={{ width: `${operation.progress * 100}%` }} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export const OperationCenter: React.FC = () => {
  const operations = useOperationViews();
  const { cancelOperation } = useOperationActions();
  // Unmount the stack when idle so the next batch opens with visible progress.
  if (!operations.length) return null;
  return <OperationStack operations={operations} cancelOperation={cancelOperation} />;
};

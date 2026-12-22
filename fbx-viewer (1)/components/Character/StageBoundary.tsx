import React from 'react';
import { diagnosticErrorType, frontendDiagnostics } from '../../diagnostics/runtime';
import { WarningIcon } from '../UI/Icons';
import { Button } from '../UI/kit';

/** Keeps a fault in drawing the character to the stage: the settings and the rest of the editor go on, and the stage can be started again. */
export class StageBoundary extends React.Component<React.PropsWithChildren, { problem: string | null }> {
  state: { problem: string | null } = { problem: null };

  static getDerivedStateFromError(error: unknown): { problem: string } {
    return { problem: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown): void {
    frontendDiagnostics.record('frontend', 'frontend.global_error', {
      code: 'react_render_failure',
      errorType: diagnosticErrorType(error),
    }, frontendDiagnostics.currentContext(), true);
  }

  render(): React.ReactNode {
    if (this.state.problem === null) return this.props.children;
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 bg-panel text-ink-3">
        <WarningIcon size={24} className="text-bad" />
        <p className="max-w-sm text-center text-xs text-ink-2">The character could not be drawn. Your settings are kept.</p>
        <p className="max-w-sm break-words text-center text-2xs">{this.state.problem}</p>
        <Button size="sm" onClick={() => this.setState({ problem: null })}>Try again</Button>
      </div>
    );
  }
}

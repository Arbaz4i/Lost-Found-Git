import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  summary: string;
  technicalDetails: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, summary: '', technicalDetails: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error.message || 'An unexpected error occurred.';
    let summary = 'We could not finish loading this page. Please reload to continue.';
    let technicalDetails = raw;

    try {
      const parsed = JSON.parse(raw) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && parsed.error) {
        summary =
          'Unable to reach school records right now. Check your internet connection or sign in again.';
        technicalDetails = `${parsed.operationType || 'operation'} on ${parsed.path || 'record'}: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, summary, technicalDetails };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen liquid-canvas flex items-center justify-center p-4 sm:p-6">
          <div
            role="alert"
            aria-live="assertive"
            className="max-w-md w-full liquid-glass-elevated rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-3 text-red-700 dark:text-red-300">
              <AlertTriangle className="w-6 h-6 shrink-0" aria-hidden="true" />
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Something interrupted your session
              </h1>
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              {this.state.summary}
            </p>
            {this.state.technicalDetails && (
              <details className="text-xs text-slate-600 dark:text-slate-300 bg-white/70 dark:bg-white/5 border border-slate-300/70 dark:border-white/15 rounded-xl p-3">
                <summary className="cursor-pointer font-medium text-slate-800 dark:text-slate-200">
                  Technical details
                </summary>
                <p className="mt-2 wrap-anywhere font-mono">{this.state.technicalDetails}</p>
              </details>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[2.75rem] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 dark:bg-blue-700 rounded-xl hover:bg-slate-800 dark:hover:bg-blue-600 transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Reload Portal
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let message = 'An unexpected error occurred in the workspace.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error) {
        message = parsed.error.includes('permission')
          ? 'You do not have permission to access that record. Ensure your email is verified and you are signed in.'
          : parsed.error;
      }
    } catch {
      if (error?.message) message = error.message;
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#ECEEF2] p-6 dark:bg-[#0E1015]">
          <div className="w-full max-w-md rounded-2xl border border-[#E2E5EB] bg-white p-8 text-center shadow-sm dark:border-[#262B36] dark:bg-[#171A21]">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold text-[#14171F] dark:text-[#F1F3F7]">
              Workspace Interrupted
            </h1>
            <p className="mt-2 text-sm text-[#5C6370] dark:text-[#9CA3AF]">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReset}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#4F5CEB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#404CD6]"
            >
              <RotateCcw className="h-4 w-4" />
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

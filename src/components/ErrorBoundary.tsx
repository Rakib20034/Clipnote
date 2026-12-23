import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'Something went wrong.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed.error) {
        readable = `${parsed.operationType ? `${parsed.operationType}: ` : ''}${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F2F2F7] dark:bg-[#000000] p-6">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1C1C1E] p-7 border border-black/8 dark:border-white/10">
            <h1 className="font-display text-xl font-semibold text-[#111827] dark:text-[#F5F5F7]">
              Unable to load Clipnote
            </h1>
            <p className="mt-2 text-sm text-[#4B5563] dark:text-[#9CA3AF] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 w-full min-h-[44px] rounded-xl bg-[#0A66FF] text-white text-sm font-semibold hover:bg-[#0052D6] transition-colors cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

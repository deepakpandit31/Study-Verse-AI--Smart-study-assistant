/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught UI error:", error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#DFF6F0] dark:bg-black p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#061210] border border-[#BEEAE0] dark:border-[#12332D] rounded-3xl p-8 shadow-xl text-center space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#DFF6F0]">Something went wrong</h2>
              <p className="text-xs text-slate-600 dark:text-[#8FB3AA]">
                {this.state.error?.message || "An unexpected application error occurred."}
              </p>
            </div>

            <button
              onClick={this.handleRetry}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#6DD5C4] to-[#2B8A7A] text-black font-bold text-xs hover:brightness-105 transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reload Application & Retry</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, XCircle, RotateCcw, X } from 'lucide-react';

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
  onRetry?: () => void;
}

interface Props {
  toasts: Toast[];
  onDismiss: (id: string) => void;
  onClearAll?: () => void;
}

export function ToastContainer({ toasts, onDismiss, onClearAll }: Props) {
  if (!toasts || toasts.length === 0) return null;

  // Show at most the 3 latest toasts so they never overwhelm the screen
  const visibleToasts = toasts.slice(-3);

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.length > 1 && onClearAll && (
        <div className="flex justify-end pointer-events-auto">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClearAll();
            }}
            className="text-[11px] font-semibold text-[#8FB3AA] hover:text-[#DFF6F0] bg-[#061210]/95 hover:bg-[#0D2420] border border-[#12332D] px-2.5 py-1 rounded-lg backdrop-blur-md transition-colors shadow-sm"
          >
            Clear all ({toasts.length})
          </button>
        </div>
      )}
      {visibleToasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    // Auto-dismiss after 4 seconds
    const timer = setTimeout(() => {
      onDismissRef.current(toast.id);
    }, 4000);
    return () => clearTimeout(timer);
  }, [toast.id]);

  const bgStyles = {
    success: 'bg-emerald-950/95 border-emerald-600/80 text-emerald-100 shadow-emerald-950/40',
    error: 'bg-rose-950/95 border-rose-600/80 text-rose-100 shadow-rose-950/40',
    warning: 'bg-amber-950/95 border-amber-600/80 text-amber-100 shadow-amber-950/40',
    info: 'bg-[#061210]/95 border-[#12332D] text-[#DFF6F0] shadow-black/60'
  }[toast.type];

  const iconMap = {
    success: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />,
    error: <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />,
    warning: <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />,
    info: <AlertCircle className="w-4 h-4 text-[#6DD5C4] shrink-0 mt-0.5" />
  };

  const handleDismiss = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onDismiss(toast.id);
  };

  return (
    <div
      role="alert"
      className={`pointer-events-auto flex items-start justify-between gap-3 p-3.5 rounded-xl border shadow-xl backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-200 ${bgStyles}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        {iconMap[toast.type]}
        <div className="text-xs leading-relaxed break-words font-medium text-slate-100 pr-1">
          <p>{toast.message}</p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 ml-1">
        {toast.onRetry && (
          <button
            type="button"
            onClick={() => {
              toast.onRetry?.();
              onDismiss(toast.id);
            }}
            className="px-2 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-[10px] font-semibold flex items-center gap-1 transition-colors text-white"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss notification"
          title="Dismiss"
          className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-white/20 active:scale-90 text-white/80 hover:text-white transition-all cursor-pointer bg-white/10"
        >
          <X className="w-4 h-4 stroke-[2.5]" />
        </button>
      </div>
    </div>
  );
}

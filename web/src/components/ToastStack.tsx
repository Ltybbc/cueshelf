import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem } from '../hooks/useToasts.js';
import { useI18n } from '../i18n/index.js';

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const { t } = useI18n();
  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] sm:w-auto pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const isError = toast.variant === 'error';
        const isSuccess = toast.variant === 'success';
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium shadow-lg backdrop-blur-md transition-all ${
              isError
                ? 'border-rose-300/80 bg-rose-50/95 text-rose-900 dark:border-rose-800/80 dark:bg-rose-950/90 dark:text-rose-100'
                : isSuccess
                  ? 'border-emerald-300/80 bg-white/95 text-zinc-900 dark:border-emerald-800/70 dark:bg-[#151921]/95 dark:text-zinc-100'
                  : 'border-zinc-200 bg-white/95 text-zinc-900 dark:border-zinc-700/80 dark:bg-[#151921]/95 dark:text-zinc-100'
            }`}
          >
            {isError ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
            ) : isSuccess ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-indigo-500" />
            )}
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={t('toast.dismissAria')}
              className="rounded p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

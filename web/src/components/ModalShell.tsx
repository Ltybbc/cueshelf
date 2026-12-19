import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../i18n/index.js';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) {
    return [];
  }
  const nodes = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  const result: HTMLElement[] = [];
  for (const el of nodes) {
    if (el.offsetParent !== null || el === document.activeElement) {
      result.push(el);
    }
  }
  return result;
}

interface ModalShellProps {
  title: string;
  subtitle?: string;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  hideHeader?: boolean;
  ariaLabel?: string;
  onClose: () => void;
  children: ReactNode;
}

export function ModalShell({
  title,
  subtitle,
  headerExtra,
  footer,
  maxWidthClass = 'max-w-xl',
  initialFocusRef,
  hideHeader = false,
  ariaLabel,
  onClose,
  children,
}: ModalShellProps) {
  const { t } = useI18n();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTarget =
      initialFocusRef?.current ??
      getFocusableElements(dialogRef.current)[0] ??
      dialogRef.current;

    if (focusTarget) {
      focusTarget.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const container = dialogRef.current;
        if (!container) {
          return;
        }
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) {
          return;
        }

        const active = document.activeElement;
        const inside = active instanceof HTMLElement && container.contains(active);

        if (e.shiftKey) {
          if (!inside || active === first || active === container) {
            e.preventDefault();
            last.focus();
          }
        } else if (!inside || active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (previousFocused && previousFocused.isConnected) {
        previousFocused.focus();
      }
    };
  }, [initialFocusRef]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={hideHeader ? undefined : titleId}
        aria-label={hideHeader ? (ariaLabel ?? title) : undefined}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl focus:outline-none dark:border-zinc-800 dark:bg-[#14171d] ${maxWidthClass}`}
      >
        {!hideHeader && (
          <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-3 gap-y-2.5 border-b border-zinc-200/80 px-4 py-3 sm:flex-nowrap sm:px-5 sm:py-3.5 dark:border-zinc-800/80">
            <div className="order-1 min-w-0 flex-1">
              <h2
                id={titleId}
                className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100 sm:text-base"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {subtitle}
                </p>
              )}
            </div>
            {headerExtra && (
              <div className="order-3 flex w-full shrink-0 overflow-x-auto sm:order-2 sm:w-auto">
                {headerExtra}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('modal.closeAria')}
              className="order-2 shrink-0 rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 sm:order-3 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {children}
        </div>

        {footer && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-zinc-200/80 bg-zinc-50/70 px-5 py-3 dark:border-zinc-800/80 dark:bg-[#101319]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

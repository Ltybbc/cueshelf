import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Pencil, RotateCcw } from 'lucide-react';
import {
  extractPromptVars,
  renderPromptTemplate,
  type PromptVariable,
} from '../../../shared/prompt-vars.js';
import type { Item } from '../../../shared/schemas.js';
import { trackItemUse } from '../api/client.js';
import type { ToastVariant } from '../hooks/useToasts.js';
import { getErrorMessage } from '../i18n/errors.js';
import { useI18n } from '../i18n/index.js';
import { ModalShell } from './ModalShell.js';

interface PromptRunnerModalProps {
  item: Item;
  onClose: () => void;
  onEdit: (item: Item) => void;
  onItemUsed: (updated: Item) => void;
  onCopyText: (text: string) => Promise<void>;
  pushToast: (message: string, variant?: ToastVariant) => void;
}

function buildInitialValues(vars: PromptVariable[]): Record<string, string> {
  const initial: Record<string, string> = {};
  for (const v of vars) {
    initial[v.name] = v.defaultValue;
  }
  return initial;
}

export function PromptRunnerModal({
  item,
  onClose,
  onEdit,
  onItemUsed,
  onCopyText,
  pushToast,
}: PromptRunnerModalProps) {
  const { t, plural } = useI18n();
  const variables = useMemo(
    () => extractPromptVars(item.content),
    [item.content]
  );
  const [values, setValues] = useState<Record<string, string>>(() =>
    buildInitialValues(variables)
  );
  const [copied, setCopied] = useState(false);

  const firstControlRef = useRef<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null
  >(null);
  const copyButtonRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const rendered = useMemo(
    () => renderPromptTemplate(item.content, values),
    [item.content, values]
  );

  const handleCopyRendered = useCallback(async () => {
    try {
      await onCopyText(rendered);
      if (!mountedRef.current) return;
      setCopied(true);
      pushToast(t('toast.copiedItem', { title: item.title }), 'success');
      window.setTimeout(() => {
        if (mountedRef.current) {
          setCopied(false);
        }
      }, 1500);

      const updated = await trackItemUse(item.id);
      if (mountedRef.current) {
        onItemUsed(updated);
      }
    } catch (err) {
      if (mountedRef.current) {
        pushToast(getErrorMessage(err, 'error.copyRendered', t), 'error');
      }
    }
  }, [rendered, onCopyText, pushToast, item.title, item.id, onItemUsed, t]);

  // Ctrl+Enter / Cmd+Enter works even when focus is inside <input> or <textarea>
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        void handleCopyRendered();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleCopyRendered]);

  const handleReset = () => {
    setValues(buildInitialValues(variables));
  };

  const footer = (
    <>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onEdit(item)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
        >
          <Pencil className="h-3.5 w-3.5" />
          {t('common.edit')}
        </button>
        {variables.length > 0 && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('common.reset')}
          </button>
        )}
      </div>

      <button
        ref={copyButtonRef}
        type="button"
        onClick={() => void handleCopyRendered()}
        className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-indigo-500 active:bg-indigo-700"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        <span>{copied ? t('common.copied') : t('runner.copyRendered')}</span>
        <kbd className="hidden rounded bg-indigo-500/70 px-1.5 py-0.5 font-mono text-[10px] text-indigo-100 sm:inline">
          Ctrl+Enter
        </kbd>
      </button>
    </>
  );

  return (
    <ModalShell
      title={item.title}
      subtitle={t('runner.subtitle')}
      maxWidthClass="max-w-2xl"
      initialFocusRef={
        variables.length > 0 ? firstControlRef : copyButtonRef
      }
      footer={footer}
      onClose={onClose}
    >
      <div className="space-y-4">
        {variables.length > 0 ? (
          <div className="space-y-3">
            {variables.map((variable, idx) => {
              const currentValue = values[variable.name] ?? '';
              const setControlRef = (
                el:
                  | HTMLInputElement
                  | HTMLSelectElement
                  | HTMLTextAreaElement
                  | null
              ) => {
                if (idx === 0) {
                  firstControlRef.current = el;
                }
              };

              return (
                <div key={variable.name}>
                  <label className="mb-1 flex items-center justify-between text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <span className="font-mono">{variable.name}</span>
                    {variable.kind === 'select' && (
                      <span className="text-[11px] font-normal text-zinc-400">
                        {t('runner.kindSelect')}
                      </span>
                    )}
                    {variable.kind === 'textarea' && (
                      <span className="text-[11px] font-normal text-zinc-400">
                        {t('runner.kindTextarea')}
                      </span>
                    )}
                  </label>

                  {variable.kind === 'select' ? (
                    <select
                      ref={setControlRef}
                      value={currentValue}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [variable.name]: e.target.value,
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-base text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100"
                    >
                      {(variable.options ?? []).map((opt) => (
                        <option key={opt} value={opt} className="dark:bg-zinc-900">
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : variable.kind === 'textarea' ? (
                    <textarea
                      ref={setControlRef}
                      rows={3}
                      value={currentValue}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [variable.name]: e.target.value,
                        }))
                      }
                      placeholder={t('runner.varPlaceholder', {
                        name: variable.name,
                      })}
                      className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-base leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100 dark:placeholder:text-zinc-500"
                    />
                  ) : (
                    <input
                      ref={setControlRef}
                      type="text"
                      value={currentValue}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [variable.name]: e.target.value,
                        }))
                      }
                      placeholder={t('runner.varPlaceholder', {
                        name: variable.name,
                      })}
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-base text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100 dark:placeholder:text-zinc-500"
                    />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-400">
            {t('runner.noVarsBefore')}{' '}
            <code className="font-mono">{'{{variables}}'}</code>.{' '}
            {t('runner.noVarsMiddle')}{' '}
            <kbd className="font-mono">Ctrl+Enter</kbd>{' '}
            {t('runner.noVarsAfter')}
          </p>
        )}

        {/* Live Rendered Preview */}
        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              {t('runner.previewLabel')}
            </span>
            <span className="font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
              {plural('plural.char', rendered.length)}
            </span>
          </div>
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 font-mono text-xs leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-200">
            {rendered}
          </pre>
        </div>
      </div>
    </ModalShell>
  );
}

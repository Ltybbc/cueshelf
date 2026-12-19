import { Download, Layers, Plus, RotateCcw, SearchX } from 'lucide-react';
import { useI18n } from '../i18n/index.js';

interface EmptyStateProps {
  mode: 'empty' | 'no-match';
  onCreateFirst: () => void;
  onOpenIo: () => void;
  onResetFilters: () => void;
}

export function EmptyState({
  mode,
  onCreateFirst,
  onOpenIo,
  onResetFilters,
}: EmptyStateProps) {
  const { t } = useI18n();

  if (mode === 'no-match') {
    return (
      <div className="mx-auto my-12 flex max-w-md flex-col items-center rounded-2xl border border-dashed border-zinc-300/90 bg-white/70 px-6 py-10 text-center dark:border-zinc-800 dark:bg-[#14171d]/70">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800/80 dark:text-zinc-400">
          <SearchX className="h-5 w-5" />
        </div>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {t('empty.noMatchTitle')}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          {t('empty.noMatchDesc')}
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 shadow-xs transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t('empty.resetFilters')}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto my-12 flex max-w-lg flex-col items-center rounded-2xl border border-dashed border-zinc-300/90 bg-white/80 px-6 py-12 text-center dark:border-zinc-800 dark:bg-[#14171d]/80">
      <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
        <Layers className="h-6 w-6" />
      </div>
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
        {t('empty.title')}
      </h2>
      <p className="mt-2 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
        {t('empty.descBefore')}{' '}
        <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          {'{{variables}}'}
        </code>
        {t('empty.descAfter')}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={onCreateFirst}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white shadow-xs transition-colors hover:bg-indigo-500"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('empty.createFirst')}
        </button>
        <button
          type="button"
          onClick={onOpenIo}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 shadow-xs transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <Download className="h-3.5 w-3.5" />
          {t('empty.importAction')}
        </button>
      </div>
    </div>
  );
}

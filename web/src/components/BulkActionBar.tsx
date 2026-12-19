import { useEffect, useRef, useState } from 'react';
import { FolderInput, Tag, Trash2, X } from 'lucide-react';
import type { ColumnWithCount, TagWithCount } from '../../../shared/schemas.js';
import { useI18n } from '../i18n/index.js';

interface BulkActionBarProps {
  selectedCount: number;
  columns: ColumnWithCount[];
  tags: TagWithCount[];
  busy: boolean;
  onMoveTo: (targetColumnId: string) => void;
  onAddTag: (tagId: string) => void;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
}

export function BulkActionBar({
  selectedCount,
  columns,
  tags,
  busy,
  onMoveTo,
  onAddTag,
  onDeleteSelected,
  onClearSelection,
}: BulkActionBarProps) {
  const { t, plural, columnTitle } = useI18n();
  const [openMenu, setOpenMenu] = useState<'move' | 'tag' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConfirmDelete(false);
  }, [selectedCount]);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  if (selectedCount === 0) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      className="fixed bottom-4 left-1/2 z-40 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-zinc-200 bg-white/95 px-2.5 py-2 shadow-2xl backdrop-blur-md sm:flex-nowrap sm:px-3 dark:border-zinc-700 dark:bg-[#171b23]/95"
    >
      <span className="pr-1 text-xs font-semibold tabular-nums text-zinc-900 sm:pr-1.5 dark:text-zinc-100">
        <span className="sm:hidden">{selectedCount}</span>
        <span className="hidden sm:inline">
          {plural('plural.selected', selectedCount)}
        </span>
      </span>

      <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-700" />

      {/* Move to... */}
      <div className="relative">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setConfirmDelete(false);
            setOpenMenu((prev) => (prev === 'move' ? null : 'move'));
          }}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:px-2.5 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <FolderInput className="h-3.5 w-3.5 shrink-0" />
          <span>
            {t('bulk.moveShort')}
            <span className="hidden sm:inline">{t('bulk.moveToSuffix')}</span>
          </span>
        </button>

        {openMenu === 'move' && (
          <div className="absolute bottom-full left-0 mb-2 w-48 rounded-lg border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-[#181c24]">
            {columns.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onMoveTo(col.id);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: col.color ?? '#71717a' }}
                />
                <span className="truncate">{columnTitle(col.title)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Add Tag... */}
      <div className="relative">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setConfirmDelete(false);
            setOpenMenu((prev) => (prev === 'tag' ? null : 'tag'));
          }}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:px-2.5 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <Tag className="h-3.5 w-3.5 shrink-0" />
          <span>
            <span className="hidden sm:inline">{t('bulk.addTagPrefix')}</span>
            {t('bulk.tagShort')}
            <span className="hidden sm:inline">...</span>
          </span>
        </button>

        {openMenu === 'tag' && (
          <div className="absolute bottom-full right-0 mb-2 max-h-56 w-48 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1 shadow-xl sm:left-0 sm:right-auto dark:border-zinc-700 dark:bg-[#181c24]">
            {tags.length === 0 ? (
              <div className="px-2 py-2 text-xs text-zinc-400">
                {t('bulk.noTags')}
              </div>
            ) : (
              tags.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onAddTag(tag.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color ?? '#71717a' }}
                  />
                  <span className="truncate">{tag.name}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Delete */}
      {confirmDelete ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setConfirmDelete(false);
            onDeleteSelected();
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-rose-500 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t('common.confirm')}</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpenMenu(null);
            setConfirmDelete(true);
          }}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/10 disabled:opacity-50 sm:px-2.5 dark:text-rose-400"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{t('common.delete')}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onClearSelection}
        aria-label={t('bulk.clearAria')}
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
      >
        <X className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{t('common.clear')}</span>
      </button>
    </div>
  );
}

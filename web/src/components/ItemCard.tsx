import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Globe,
  Pin,
  Play,
} from 'lucide-react';
import { extractPromptVars } from '../../../shared/prompt-vars.js';
import type { ColumnWithCount, Item } from '../../../shared/schemas.js';
import { useI18n } from '../i18n/index.js';

interface ItemCardProps {
  item: Item;
  columns: ColumnWithCount[];
  columnBadge?: { title: string; color: string | null };
  isSelected: boolean;
  selectionActive: boolean;
  onToggleSelect: (itemId: string) => void;
  onTogglePin: (item: Item) => void;
  onOpenEdit: (item: Item) => void;
  onOpenRunner: (item: Item) => void;
  onCopyItem: (item: Item) => void;
  onOpenBookmark: (item: Item) => void;
  onMoveToColumn: (itemId: string, targetColumnId: string) => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLElement>, item: Item) => void;
  onDragEnd?: () => void;
  onDragOverCard?: (
    e: React.DragEvent<HTMLElement>,
    item: Item
  ) => void;
  onDropOnCard?: (
    e: React.DragEvent<HTMLElement>,
    item: Item
  ) => void;
  dropIndicator?: 'before' | 'after' | null;
}

function extractDomain(rawUrl: string | null): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

const TYPE_STYLES = {
  prompt: {
    labelKey: 'type.prompt',
    className:
      'bg-violet-500/10 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  },
  bookmark: {
    labelKey: 'type.bookmark',
    className:
      'bg-sky-500/10 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  },
  note: {
    labelKey: 'type.note',
    className:
      'bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  },
} as const;

export function ItemCard({
  item,
  columns,
  columnBadge,
  isSelected,
  selectionActive,
  onToggleSelect,
  onTogglePin,
  onOpenEdit,
  onOpenRunner,
  onCopyItem,
  onOpenBookmark,
  onMoveToColumn,
  draggable = false,
  onDragStart,
  onDragEnd,
  onDragOverCard,
  onDropOnCard,
  dropIndicator = null,
}: ItemCardProps) {
  const { t, plural, columnTitle } = useI18n();
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const moveMenuRef = useRef<HTMLDivElement>(null);

  const promptVars = useMemo(() => {
    if (item.type !== 'prompt') {
      return [];
    }
    return extractPromptVars(item.content);
  }, [item.type, item.content]);

  const domain = useMemo(() => {
    if (item.type !== 'bookmark') {
      return null;
    }
    return extractDomain(item.url);
  }, [item.type, item.url]);

  useEffect(() => {
    if (!moveMenuOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (
        moveMenuRef.current &&
        !moveMenuRef.current.contains(event.target as Node)
      ) {
        setMoveMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoveMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moveMenuOpen]);

  const typeMeta = TYPE_STYLES[item.type];
  const visibleVars = promptVars.slice(0, 4);
  const extraVarsCount = Math.max(0, promptVars.length - visibleVars.length);
  const previewText = item.summary?.trim() || item.content.trim();

  return (
    <article
      draggable={draggable}
      onDragStart={onDragStart ? (e) => onDragStart(e, item) : undefined}
      onDragEnd={onDragEnd}
      onDragOver={onDragOverCard ? (e) => onDragOverCard(e, item) : undefined}
      onDrop={onDropOnCard ? (e) => onDropOnCard(e, item) : undefined}
      className={`group relative flex flex-col gap-2 rounded-xl border bg-white p-3 transition-colors dark:bg-[#14171d] ${
        isSelected
          ? 'border-indigo-500/70 ring-2 ring-indigo-500/30'
          : 'border-zinc-200/90 hover:border-zinc-300 dark:border-zinc-800/90 dark:hover:border-zinc-700'
      }`}
    >
      {dropIndicator === 'before' && (
        <div className="pointer-events-none absolute -top-1.5 left-1 right-1 h-0.5 rounded-full bg-indigo-500" />
      )}
      {dropIndicator === 'after' && (
        <div className="pointer-events-none absolute -bottom-1.5 left-1 right-1 h-0.5 rounded-full bg-indigo-500" />
      )}

      {/* Top row: checkbox, type badge, optional column badge, pin */}
      <div className="flex items-center gap-1.5">
        <label
          onClick={(e) => e.stopPropagation()}
          className={`flex h-4 w-4 cursor-pointer items-center justify-center rounded transition-opacity ${
            selectionActive || isSelected
              ? 'opacity-100'
              : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100'
          }`}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(item.id)}
            aria-label={t('card.selectAria', { title: item.title })}
            className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500 dark:border-zinc-600 dark:bg-zinc-900"
          />
        </label>

        <span
          className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${typeMeta.className}`}
        >
          {t(typeMeta.labelKey)}
        </span>

        {columnBadge && (
          <span className="inline-flex max-w-[120px] items-center gap-1 truncate rounded-md border border-zinc-200/80 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: columnBadge.color ?? '#71717a' }}
            />
            <span className="truncate">{columnBadge.title}</span>
          </span>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin(item);
          }}
          aria-label={item.pinned ? t('card.unpinAria') : t('card.pinAria')}
          title={item.pinned ? t('card.unpinTitle') : t('card.pinTitle')}
          className={`ml-auto rounded-md p-1 transition-all ${
            item.pinned
              ? 'text-amber-500 opacity-100 hover:bg-amber-500/10'
              : 'text-zinc-400 opacity-100 hover:bg-zinc-100 hover:text-zinc-700 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
          }`}
        >
          <Pin className={`h-3.5 w-3.5 ${item.pinned ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Main clickable body */}
      <button
        type="button"
        onClick={() => onOpenEdit(item)}
        className="flex flex-col gap-1.5 text-left focus:outline-none"
      >
        <h3 className="line-clamp-2 text-[13px] font-semibold leading-snug text-zinc-900 dark:text-zinc-100">
          {item.title}
        </h3>

        {item.type === 'bookmark' && domain && (
          <div className="inline-flex max-w-full items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400">
            <Globe className="h-3 w-3 shrink-0" />
            <span className="truncate">{domain}</span>
          </div>
        )}

        {previewText.length > 0 && (
          <p className="line-clamp-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            {previewText}
          </p>
        )}

        {visibleVars.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {visibleVars.map((v) => (
              <span
                key={v.name}
                className="rounded border border-violet-200/80 bg-violet-50/70 px-1.5 py-0.5 font-mono text-[10px] text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/40 dark:text-violet-300"
              >
                {`{{${v.name}}}`}
              </span>
            ))}
            {extraVarsCount > 0 && (
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                +{extraVarsCount}
              </span>
            )}
          </div>
        )}
      </button>

      {/* Tags */}
      {item.tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {item.tags.map((tag) => (
            <span
              key={tag.id}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-zinc-50/80 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: tag.color ?? '#71717a' }}
              />
              {tag.name}
            </span>
          ))}
        </div>
      )}

      {/* Footer actions */}
      <div
        className="mt-auto flex items-center justify-between gap-2 border-t border-zinc-100 pt-2 dark:border-zinc-800/70"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1">
          {item.type === 'prompt' && promptVars.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenRunner(item)}
              className="inline-flex items-center gap-1 rounded-md bg-indigo-600/10 px-2 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
            >
              <Play className="h-3 w-3 fill-current" />
              {t('common.run')}
            </button>
          )}

          {item.type === 'bookmark' && item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpenBookmark(item)}
              className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-700 transition-colors hover:bg-sky-500/20 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
            >
              <ExternalLink className="h-3 w-3" />
              {t('common.open')}
            </a>
          ) : (
            <button
              type="button"
              onClick={() => onCopyItem(item)}
              className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-200/80 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Copy className="h-3 w-3" />
              {t('common.copy')}
            </button>
          )}

          {item.use_count > 0 && (
            <span
              title={plural('plural.use', item.use_count)}
              className="px-1 text-[10px] tabular-nums text-zinc-400 dark:text-zinc-500"
            >
              ×{item.use_count}
            </span>
          )}
        </div>

        {/* Accessible Move menu */}
        <div className="relative" ref={moveMenuRef}>
          <button
            type="button"
            onClick={() => setMoveMenuOpen((prev) => !prev)}
            aria-expanded={moveMenuOpen}
            aria-haspopup="menu"
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            {t('common.move')}
            <ChevronDown className="h-3 w-3" />
          </button>

          {moveMenuOpen && (
            <div
              role="menu"
              className="absolute bottom-full right-0 z-20 mb-1 w-44 rounded-lg border border-zinc-200 bg-white p-1 shadow-xl dark:border-zinc-700 dark:bg-[#181c24]"
            >
              {columns.map((col) => {
                const isCurrent = col.id === item.column_id;
                return (
                  <button
                    key={col.id}
                    type="button"
                    role="menuitem"
                    disabled={isCurrent}
                    onClick={() => {
                      setMoveMenuOpen(false);
                      if (!isCurrent) {
                        onMoveToColumn(item.id, col.id);
                      }
                    }}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                      isCurrent
                        ? 'cursor-default bg-zinc-100 font-medium text-zinc-500 dark:bg-zinc-800/70 dark:text-zinc-400'
                        : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: col.color ?? '#71717a' }}
                    />
                    <span className="flex-1 truncate">{columnTitle(col.title)}</span>
                    {isCurrent && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

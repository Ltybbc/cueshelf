import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronsLeftRight,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ColumnWithCount,
  Item,
  SortOption,
} from '../../../shared/schemas.js';
import { useI18n, type TranslationKey } from '../i18n/index.js';
import { ItemCard } from './ItemCard.js';

const COLUMN_COLORS: Array<{ labelKey: TranslationKey; value: string | null }> = [
  { labelKey: 'color.default', value: null },
  { labelKey: 'color.indigo', value: '#6366f1' },
  { labelKey: 'color.sky', value: '#0ea5e9' },
  { labelKey: 'color.emerald', value: '#10b981' },
  { labelKey: 'color.amber', value: '#f59e0b' },
  { labelKey: 'color.rose', value: '#f43f5e' },
  { labelKey: 'color.violet', value: '#8b5cf6' },
  { labelKey: 'color.teal', value: '#14b8a6' },
];

interface DragState {
  itemId: string;
  sourceColumnId: string;
}

interface DropTargetState {
  columnId: string;
  cardId?: string;
  edge?: 'before' | 'after';
}

interface BoardKanbanProps {
  columns: ColumnWithCount[];
  items: Item[];
  sort: SortOption;
  hasActiveFilters: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (itemId: string) => void;
  onTogglePin: (item: Item) => void;
  onOpenEdit: (item: Item) => void;
  onOpenRunner: (item: Item) => void;
  onCopyItem: (item: Item) => void;
  onOpenBookmark: (item: Item) => void;
  onMoveItem: (
    itemId: string,
    targetColumnId: string,
    targetPosition?: number
  ) => void;
  onCreateItemInColumn: (columnId: string) => void;
  onCreateColumn: (title: string, color: string | null) => Promise<void>;
  onUpdateColumn: (
    columnId: string,
    patch: {
      title?: string;
      color?: string | null;
      collapsed?: boolean;
      position?: number;
    }
  ) => Promise<void>;
  onDeleteColumn: (columnId: string, targetColumnId: string) => Promise<void>;
}

export function BoardKanban({
  columns,
  items,
  sort,
  hasActiveFilters,
  selectedIds,
  onToggleSelect,
  onTogglePin,
  onOpenEdit,
  onOpenRunner,
  onCopyItem,
  onOpenBookmark,
  onMoveItem,
  onCreateItemInColumn,
  onCreateColumn,
  onUpdateColumn,
  onDeleteColumn,
}: BoardKanbanProps) {
  const { t, columnTitle } = useI18n();
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);

  // Column menu & inline edit states
  const [openMenuColId, setOpenMenuColId] = useState<string | null>(null);
  const [renamingColId, setRenamingColId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deletingColId, setDeletingColId] = useState<string | null>(null);
  const [deleteTargetColId, setDeleteTargetColId] = useState('');

  // Add column inline form
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColTitle, setNewColTitle] = useState('');
  const [newColColor, setNewColColor] = useState<string | null>('#6366f1');
  const [creatingCol, setCreatingCol] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement>(null);

  const itemsByColumn = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const col of columns) {
      map.set(col.id, []);
    }
    for (const item of items) {
      const list = map.get(item.column_id);
      if (list) {
        list.push(item);
      }
    }
    return map;
  }, [columns, items]);

  useEffect(() => {
    if (!openMenuColId) {
      return;
    }
    const handlePointerDown = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuColId(null);
        setDeletingColId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuColId(null);
        setDeletingColId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuColId]);

  const selectionActive = selectedIds.size > 0;
  const allowManualReorder = sort === 'position' && !hasActiveFilters;

  const handleDragStart = (e: React.DragEvent<HTMLElement>, item: Item) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.id);
    setDragState({ itemId: item.id, sourceColumnId: item.column_id });
  };

  const handleDragEnd = () => {
    setDragState(null);
    setDropTarget(null);
  };

  const handleDragOverCard = (e: React.DragEvent<HTMLElement>, card: Item) => {
    if (!dragState || dragState.itemId === card.id) {
      return;
    }
    if (!allowManualReorder && dragState.sourceColumnId === card.column_id) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';

    if (!allowManualReorder) {
      setDropTarget({ columnId: card.column_id });
      return;
    }

    const draggedItem = items.find((i) => i.id === dragState.itemId);
    if (draggedItem && draggedItem.pinned !== card.pinned) {
      setDropTarget((prev) =>
        prev?.columnId === card.column_id && !prev.cardId
          ? prev
          : { columnId: card.column_id }
      );
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const edge: 'before' | 'after' =
      e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

    setDropTarget((prev) => {
      if (
        prev?.columnId === card.column_id &&
        prev.cardId === card.id &&
        prev.edge === edge
      ) {
        return prev;
      }
      return { columnId: card.column_id, cardId: card.id, edge };
    });
  };

  const handleDropOnCard = (e: React.DragEvent<HTMLElement>, card: Item) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = dragState?.itemId || e.dataTransfer.getData('text/plain');
    if (!draggedId || draggedId === card.id) {
      handleDragEnd();
      return;
    }

    const draggedItem = items.find((i) => i.id === draggedId);

    if (!allowManualReorder) {
      const sourceCol = draggedItem?.column_id ?? dragState?.sourceColumnId;
      if (sourceCol !== card.column_id) {
        onMoveItem(draggedId, card.column_id);
      }
      handleDragEnd();
      return;
    }

    const colItems = itemsByColumn.get(card.column_id) ?? [];
    const others = colItems.filter((i) => i.id !== draggedId);
    const pinnedCount = others.filter((i) => i.pinned).length;
    const isPinned = draggedItem?.pinned ?? false;
    const minPos = isPinned ? 0 : pinnedCount;
    const maxPos = isPinned ? pinnedCount : others.length;

    if (draggedItem && draggedItem.pinned !== card.pinned) {
      const boundaryPos = isPinned ? maxPos : minPos;
      onMoveItem(draggedId, card.column_id, boundaryPos);
      handleDragEnd();
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const edge: 'before' | 'after' =
      e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

    const targetIdx = others.findIndex((i) => i.id === card.id);
    const rawPos =
      targetIdx === -1
        ? maxPos
        : edge === 'before'
          ? targetIdx
          : targetIdx + 1;
    const nextPos = Math.max(minPos, Math.min(rawPos, maxPos));

    onMoveItem(draggedId, card.column_id, nextPos);
    handleDragEnd();
  };

  const handleDragOverColumn = (
    e: React.DragEvent<HTMLElement>,
    columnId: string
  ) => {
    if (!dragState) {
      return;
    }
    if (!allowManualReorder && dragState.sourceColumnId === columnId) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTarget((prev) => {
      if (prev?.columnId === columnId && !prev.cardId) {
        return prev;
      }
      return { columnId };
    });
  };

  const handleDropOnColumn = (
    e: React.DragEvent<HTMLElement>,
    columnId: string
  ) => {
    e.preventDefault();
    const draggedId = dragState?.itemId || e.dataTransfer.getData('text/plain');
    if (!draggedId) {
      handleDragEnd();
      return;
    }

    const draggedItem = items.find((i) => i.id === draggedId);
    const sourceCol = draggedItem?.column_id ?? dragState?.sourceColumnId;
    if (!allowManualReorder) {
      if (sourceCol !== columnId) {
        onMoveItem(draggedId, columnId);
      }
      handleDragEnd();
      return;
    }

    const colItems = itemsByColumn.get(columnId) ?? [];
    const others = colItems.filter((i) => i.id !== draggedId);
    const isPinned = draggedItem?.pinned ?? false;
    const targetPos = isPinned
      ? others.filter((i) => i.pinned).length
      : others.length;
    onMoveItem(draggedId, columnId, targetPos);
    handleDragEnd();
  };

  const startRename = (col: ColumnWithCount) => {
    setOpenMenuColId(null);
    setDeletingColId(null);
    setRenamingColId(col.id);
    setRenameValue(col.title);
  };

  const commitRename = async (col: ColumnWithCount) => {
    const trimmed = renameValue.trim();
    setRenamingColId(null);
    if (!trimmed || trimmed === col.title) {
      return;
    }
    await onUpdateColumn(col.id, { title: trimmed });
  };

  const handleAddColumnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newColTitle.trim();
    if (!trimmed || creatingCol) {
      return;
    }
    setCreatingCol(true);
    try {
      await onCreateColumn(trimmed, newColColor);
      setNewColTitle('');
      setAddingColumn(false);
    } finally {
      setCreatingCol(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 pb-16 md:flex-row md:items-start md:overflow-x-auto">
      {columns.map((col, colIndex) => {
        const colItems = itemsByColumn.get(col.id) ?? [];
        const displayTitle = columnTitle(col.title);
        const isDropColumn = dropTarget?.columnId === col.id;
        const isMenuOpen = openMenuColId === col.id;
        const isRenaming = renamingColId === col.id;
        const isDeleting = deletingColId === col.id;
        const otherColumns = columns.filter((c) => c.id !== col.id);

        if (col.collapsed) {
          return (
            <section
              key={col.id}
              onDragOver={(e) => handleDragOverColumn(e, col.id)}
              onDrop={(e) => handleDropOnColumn(e, col.id)}
              className={`flex shrink-0 items-center justify-between gap-2 rounded-xl border bg-zinc-100/80 p-2.5 transition-colors dark:bg-[#12151b] md:min-h-[340px] md:w-12 md:flex-col md:py-3 ${
                isDropColumn
                  ? 'border-indigo-500 ring-2 ring-indigo-500/25'
                  : 'border-zinc-200/80 dark:border-zinc-800/80'
              }`}
            >
              <button
                type="button"
                onClick={() => onUpdateColumn(col.id, { collapsed: false })}
                title={t('kanban.expandAria', { title: displayTitle })}
                aria-label={t('kanban.expandAria', { title: displayTitle })}
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <ChevronsLeftRight className="h-3.5 w-3.5" />
              </button>

              <div className="flex items-center gap-2 md:flex-col">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: col.color ?? '#71717a' }}
                />
                <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 md:[writing-mode:vertical-rl] md:rotate-180">
                  {displayTitle}
                </span>
              </div>

              <span className="rounded-full bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                {colItems.length}
              </span>
            </section>
          );
        }

        return (
          <section
            key={col.id}
            onDragOver={(e) => handleDragOverColumn(e, col.id)}
            onDrop={(e) => handleDropOnColumn(e, col.id)}
            className={`flex w-full shrink-0 flex-col rounded-xl border bg-zinc-100/75 p-2.5 transition-colors dark:bg-[#11141a] md:w-[304px] ${
              isDropColumn
                ? 'border-indigo-500/80 ring-2 ring-indigo-500/20'
                : 'border-zinc-200/80 dark:border-zinc-800/80'
            }`}
          >
            {/* Column header */}
            <div className="mb-2.5 flex items-center gap-2 px-1">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: col.color ?? '#71717a' }}
              />

              {isRenaming ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commitRename(col);
                  }}
                  className="flex flex-1 items-center gap-1"
                >
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={() => void commitRename(col)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setRenamingColId(null);
                      }
                    }}
                    autoFocus
                    maxLength={120}
                    className="h-6 w-full rounded border border-indigo-500 bg-white px-1.5 text-base font-semibold text-zinc-900 focus:outline-none sm:text-xs dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </form>
              ) : (
                <h2
                  onDoubleClick={() => startRename(col)}
                  title={t('kanban.renameTitle')}
                  className="flex-1 truncate text-xs font-semibold tracking-tight text-zinc-800 dark:text-zinc-200"
                >
                  {displayTitle}
                </h2>
              )}

              <span className="rounded-full bg-zinc-200/70 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                {colItems.length}
              </span>

              <button
                type="button"
                onClick={() => onCreateItemInColumn(col.id)}
                title={t('kanban.addCardAria', { title: displayTitle })}
                aria-label={t('kanban.addCardAria', { title: displayTitle })}
                className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              {/* Column actions menu */}
              <div
                className="relative"
                ref={isMenuOpen ? menuContainerRef : undefined}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isMenuOpen) {
                      setOpenMenuColId(null);
                      setDeletingColId(null);
                    } else {
                      setOpenMenuColId(col.id);
                      setDeletingColId(null);
                      setDeleteTargetColId(otherColumns[0]?.id ?? '');
                    }
                  }}
                  aria-label={t('kanban.columnOptionsAria', { title: displayTitle })}
                  aria-expanded={isMenuOpen}
                  className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>

                {isMenuOpen && (
                  <div className="absolute right-0 top-full z-30 mt-1 w-56 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-700 dark:bg-[#181c24]">
                    <button
                      type="button"
                      onClick={() => startRename(col)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Pencil className="h-3.5 w-3.5 text-zinc-400" />
                      {t('kanban.renameColumn')}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuColId(null);
                        void onUpdateColumn(col.id, { collapsed: true });
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <ChevronsLeftRight className="h-3.5 w-3.5 text-zinc-400" />
                      {t('kanban.collapseColumn')}
                    </button>

                    <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

                    {/* Palette */}
                    <div className="px-2 py-1">
                      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        {t('kanban.color')}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {COLUMN_COLORS.map((swatch) => {
                          const active = col.color === swatch.value;
                          const label = t(swatch.labelKey);
                          return (
                            <button
                              key={swatch.labelKey}
                              type="button"
                              title={label}
                              aria-label={label}
                              onClick={() => {
                                void onUpdateColumn(col.id, {
                                  color: swatch.value,
                                });
                              }}
                              className={`flex h-5 w-5 items-center justify-center rounded-full border transition-transform hover:scale-110 ${
                                active
                                  ? 'border-zinc-900 dark:border-white'
                                  : 'border-zinc-300 dark:border-zinc-600'
                              }`}
                              style={{
                                backgroundColor: swatch.value ?? '#71717a',
                              }}
                            >
                              {active && (
                                <Check className="h-3 w-3 text-white" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={colIndex === 0}
                        onClick={() => {
                          setOpenMenuColId(null);
                          void onUpdateColumn(col.id, {
                            position: col.position - 1,
                          });
                        }}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        {t('kanban.left')}
                      </button>
                      <button
                        type="button"
                        disabled={colIndex === columns.length - 1}
                        onClick={() => {
                          setOpenMenuColId(null);
                          void onUpdateColumn(col.id, {
                            position: col.position + 1,
                          });
                        }}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        {t('kanban.right')}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

                    {columns.length <= 1 ? (
                      <div className="px-2 py-1.5 text-[11px] text-zinc-400">
                        {t('kanban.cannotDeleteLast')}
                      </div>
                    ) : isDeleting ? (
                      <div className="space-y-2 rounded-lg bg-rose-500/5 p-2">
                        <label className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                          {t('kanban.moveCardsTo')}
                          <select
                            value={deleteTargetColId}
                            onChange={(e) =>
                              setDeleteTargetColId(e.target.value)
                            }
                            className="mt-1 w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                          >
                            {otherColumns.map((target) => (
                              <option key={target.id} value={target.id}>
                                {columnTitle(target.title)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDeletingColId(null)}
                            className="rounded-md px-2 py-1 text-[11px] text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            {t('common.cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={!deleteTargetColId}
                            onClick={() => {
                              const target = deleteTargetColId;
                              setOpenMenuColId(null);
                              setDeletingColId(null);
                              if (target) {
                                void onDeleteColumn(col.id, target);
                              }
                            }}
                            className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                          >
                            {t('common.delete')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setDeletingColId(col.id);
                          setDeleteTargetColId(otherColumns[0]?.id ?? '');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t('kanban.deleteColumnMenu')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Cards list */}
            <div className="flex min-h-[72px] flex-col gap-2">
              {colItems.map((item) => {
                const indicator =
                  dropTarget?.columnId === col.id &&
                  dropTarget.cardId === item.id
                    ? (dropTarget.edge ?? null)
                    : null;

                return (
                  <ItemCard
                    key={item.id}
                    item={item}
                    columns={columns}
                    isSelected={selectedIds.has(item.id)}
                    selectionActive={selectionActive}
                    onToggleSelect={onToggleSelect}
                    onTogglePin={onTogglePin}
                    onOpenEdit={onOpenEdit}
                    onOpenRunner={onOpenRunner}
                    onCopyItem={onCopyItem}
                    onOpenBookmark={onOpenBookmark}
                    onMoveToColumn={(id, targetCol) =>
                      onMoveItem(id, targetCol)
                    }
                    draggable
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onDragOverCard={handleDragOverCard}
                    onDropOnCard={handleDropOnCard}
                    dropIndicator={indicator}
                  />
                );
              })}

              {colItems.length === 0 && (
                <div className="flex h-16 items-center justify-center rounded-lg border border-dashed border-zinc-200/90 text-[11px] text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
                  {t('kanban.dropHere')}
                </div>
              )}
            </div>
          </section>
        );
      })}

      {/* + Add column */}
      <div className="w-full shrink-0 md:w-[272px]">
        {addingColumn ? (
          <form
            onSubmit={(e) => void handleAddColumnSubmit(e)}
            className="flex flex-col gap-2.5 rounded-xl border border-zinc-200 bg-white p-3 shadow-xs dark:border-zinc-800 dark:bg-[#14171d]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                {t('kanban.newColumn')}
              </span>
              <button
                type="button"
                onClick={() => setAddingColumn(false)}
                aria-label={t('kanban.cancelNewColumnAria')}
                className="rounded p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={newColTitle}
              onChange={(e) => setNewColTitle(e.target.value)}
              placeholder={t('kanban.columnTitlePlaceholder')}
              maxLength={120}
              autoFocus
              className="h-8 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 text-base text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none sm:text-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {COLUMN_COLORS.map((swatch) => {
                const active = newColColor === swatch.value;
                const label = t(swatch.labelKey);
                return (
                  <button
                    key={swatch.labelKey}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => setNewColColor(swatch.value)}
                    className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                      active
                        ? 'border-zinc-900 dark:border-white'
                        : 'border-zinc-300 dark:border-zinc-600'
                    }`}
                    style={{ backgroundColor: swatch.value ?? '#71717a' }}
                  >
                    {active && <Check className="h-3 w-3 text-white" />}
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setAddingColumn(false)}
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={!newColTitle.trim() || creatingCol}
                className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {t('common.add')}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAddingColumn(true)}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-300/90 bg-transparent text-xs font-medium text-zinc-500 transition-colors hover:border-zinc-400 hover:bg-white/60 hover:text-zinc-800 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-[#14171d]/60 dark:hover:text-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('kanban.addColumn')}
          </button>
        )}
      </div>
    </div>
  );
}

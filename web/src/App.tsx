import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  ColumnWithCount,
  Item,
  SortOption,
  TagWithCount,
} from '../../shared/schemas.js';
import { trySanitizeUrl } from '../../shared/url-sanitizer.js';
import {
  createColumn,
  deleteColumn,
  executeBulkAction,
  fetchColumns,
  fetchItems,
  fetchSettings,
  fetchTags,
  trackItemUse,
  updateColumn,
  updateItem,
} from './api/client.js';
import { BoardGrid } from './components/BoardGrid.js';
import { BoardKanban } from './components/BoardKanban.js';
import { BulkActionBar } from './components/BulkActionBar.js';
import { EmptyState } from './components/EmptyState.js';
import { Header, type TypeFilter, type ViewMode } from './components/Header.js';
import { ModalSlots, type ActiveModal } from './components/ModalSlots.js';
import { ToastStack } from './components/ToastStack.js';
import { useDebouncedValue } from './hooks/useDebouncedValue.js';
import { useTheme } from './hooks/useTheme.js';
import { useToasts } from './hooks/useToasts.js';
import { getErrorMessage } from './i18n/errors.js';
import { useI18n } from './i18n/index.js';

const VIEW_STORAGE_KEY = 'cueshelf:view';

function readStoredViewMode(): ViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_STORAGE_KEY);
    if (raw === 'kanban' || raw === 'grid') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'kanban';
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function applyOptimisticMove(
  prevItems: Item[],
  itemId: string,
  targetColumnId: string,
  targetPosition?: number
): Item[] {
  const moving = prevItems.find((i) => i.id === itemId);
  if (!moving) {
    return prevItems;
  }

  const sortColOrder = (a: Item, b: Item): number => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    return a.position - b.position;
  };

  const sourceColId = moving.column_id;
  const targetColItems = prevItems
    .filter((i) => i.column_id === targetColumnId && i.id !== itemId)
    .sort(sortColOrder);

  const pinnedCount = targetColItems.filter((i) => i.pinned).length;
  const minIdx = moving.pinned ? 0 : pinnedCount;
  const maxIdx = moving.pinned ? pinnedCount : targetColItems.length;

  const insertIdx =
    targetPosition !== undefined
      ? Math.max(minIdx, Math.min(targetPosition, maxIdx))
      : maxIdx;

  const updatedMoving: Item = {
    ...moving,
    column_id: targetColumnId,
    position: insertIdx,
  };
  targetColItems.splice(insertIdx, 0, updatedMoving);

  const reindexedTarget = new Map<string, Item>();
  targetColItems.forEach((it, idx) => {
    reindexedTarget.set(it.id, { ...it, position: idx });
  });

  const reindexedSource = new Map<string, Item>();
  if (sourceColId !== targetColumnId) {
    const sourceColItems = prevItems
      .filter((i) => i.column_id === sourceColId && i.id !== itemId)
      .sort(sortColOrder);
    sourceColItems.forEach((it, idx) => {
      reindexedSource.set(it.id, { ...it, position: idx });
    });
  }

  return prevItems
    .map((it) => reindexedTarget.get(it.id) ?? reindexedSource.get(it.id) ?? it)
    .sort(sortColOrder);
}

export function App() {
  const { t, plural, columnTitle } = useI18n();
  const { theme, cycleTheme } = useTheme();
  const { toasts, pushToast, dismissToast } = useToasts();

  const [columns, setColumns] = useState<ColumnWithCount[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [tags, setTags] = useState<TagWithCount[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 200);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [sort, setSort] = useState<SortOption>('position');
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const itemsReqIdRef = useRef(0);

  const handleViewModeChange = useCallback((next: ViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const refreshMetadata = useCallback(async () => {
    const [cols, tagList, appSettings] = await Promise.all([
      fetchColumns(),
      fetchTags(),
      fetchSettings(),
    ]);
    setColumns(cols);
    setTags(tagList);
    setSettings(appSettings);
  }, []);

  const loadItems = useCallback(async () => {
    const reqId = itemsReqIdRef.current + 1;
    itemsReqIdRef.current = reqId;
    setItemsLoading(true);
    try {
      const nextItems = await fetchItems({
        q: debouncedSearch,
        type: typeFilter === 'all' ? undefined : typeFilter,
        tagIds: selectedTagIds,
        sort,
      });
      if (itemsReqIdRef.current !== reqId) {
        return;
      }
      setItems(nextItems);
      setLoadError(null);
      setSelectedIds((prev) => {
        if (prev.size === 0) {
          return prev;
        }
        const visibleIds = new Set(nextItems.map((i) => i.id));
        const pruned = new Set<string>();
        for (const id of prev) {
          if (visibleIds.has(id)) {
            pruned.add(id);
          }
        }
        return pruned.size === prev.size ? prev : pruned;
      });
    } catch (err) {
      if (itemsReqIdRef.current !== reqId) {
        return;
      }
      const message = getErrorMessage(err, 'error.loadCards', t);
      setLoadError(message);
    } finally {
      if (itemsReqIdRef.current === reqId) {
        setItemsLoading(false);
      }
    }
  }, [debouncedSearch, typeFilter, selectedTagIds, sort, t]);

  useEffect(() => {
    let cancelled = false;
    setInitialLoading(true);
    refreshMetadata()
      .catch((err) => {
        if (!cancelled) {
          const message = getErrorMessage(err, 'error.loadBoard', t);
          setLoadError(message);
          pushToast(message, 'error');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInitialLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refreshMetadata, pushToast, t]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  // Bookmarklet ?quickAdd=1 support
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('quickAdd') !== '1') {
      return;
    }

    const rawUrl = params.get('url') ?? '';
    const rawTitle = (params.get('title') ?? '').trim().slice(0, 300);

    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${window.location.hash}`
    );

    let sanitizedUrl = '';
    if (rawUrl.trim().length > 0) {
      const result = trySanitizeUrl(rawUrl);
      if (result.ok) {
        sanitizedUrl = result.url;
      } else {
        pushToast(t('error.bookmarkletUrl'), 'error');
      }
    }

    setActiveModal({
      type: 'create',
      defaultColumnId: columns[0]?.id,
      initialType: 'bookmark',
      initialUrl: sanitizedUrl,
      initialTitle: rawTitle,
    });
    // Run once on mount to capture ?quickAdd=1 before columns load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushToast]);

  // Global keyboard shortcuts: Ctrl+K, /, N, Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveModal((prev) =>
          prev?.type === 'command' ? null : { type: 'command' }
        );
        return;
      }

      if (e.key === 'Escape') {
        if (!activeModal && selectedIds.size > 0) {
          setSelectedIds(new Set());
        }
        return;
      }

      if (activeModal || isEditableElement(e.target)) {
        return;
      }

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (
        (e.key === 'n' || e.key === 'N') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        setActiveModal({
          type: 'create',
          defaultColumnId: columns[0]?.id,
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal, selectedIds.size, columns]);

  const handleToggleTag = useCallback((tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchInput('');
    setTypeFilter('all');
    setSelectedTagIds([]);
  }, []);

  const handleToggleSelect = useCallback((itemId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }, []);

  const handleTogglePin = useCallback(
    async (item: Item) => {
      const nextPinned = !item.pinned;
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, pinned: nextPinned } : it
        )
      );
      try {
        await updateItem(item.id, { pinned: nextPinned });
        await loadItems();
      } catch (err) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id ? { ...it, pinned: item.pinned } : it
          )
        );
        pushToast(getErrorMessage(err, 'error.updatePin', t), 'error');
      }
    },
    [loadItems, pushToast, t]
  );

  const handleCopyItem = useCallback(
    async (item: Item) => {
      const textToCopy =
        item.content.length > 0 ? item.content : item.title;
      try {
        await copyTextToClipboard(textToCopy);
        pushToast(t('toast.copiedItem', { title: item.title }), 'success');
        const updated = await trackItemUse(item.id);
        setItems((prev) =>
          prev.map((it) => (it.id === updated.id ? updated : it))
        );
      } catch (err) {
        pushToast(getErrorMessage(err, 'error.copyClipboard', t), 'error');
      }
    },
    [pushToast, t]
  );

  const handleOpenBookmark = useCallback(
    (item: Item) => {
      void trackItemUse(item.id)
        .then((updated) => {
          setItems((prev) =>
            prev.map((it) => (it.id === updated.id ? updated : it))
          );
        })
        .catch(() => {
          // Non-blocking usage tracking for external links
        });
    },
    []
  );

  const handleMoveItem = useCallback(
    async (
      itemId: string,
      targetColumnId: string,
      targetPosition?: number
    ) => {
      const moving = items.find((i) => i.id === itemId);
      if (!moving) {
        return;
      }

      const prevItems = items;
      const prevColumns = columns;
      const crossColumn = moving.column_id !== targetColumnId;

      setItems((curr) =>
        applyOptimisticMove(curr, itemId, targetColumnId, targetPosition)
      );
      if (crossColumn) {
        setColumns((curr) =>
          curr.map((col) => {
            if (col.id === moving.column_id) {
              return { ...col, item_count: Math.max(0, col.item_count - 1) };
            }
            if (col.id === targetColumnId) {
              return { ...col, item_count: col.item_count + 1 };
            }
            return col;
          })
        );
      }

      try {
        await updateItem(itemId, {
          column_id: targetColumnId,
          position: targetPosition,
        });
        if (crossColumn) {
          const targetCol = prevColumns.find((c) => c.id === targetColumnId);
          pushToast(
            t('toast.movedToColumn', {
              column: targetCol
                ? columnTitle(targetCol.title)
                : t('common.columnFallback'),
            }),
            'info'
          );
        }
        await Promise.all([loadItems(), refreshMetadata()]);
      } catch (err) {
        setItems(prevItems);
        setColumns(prevColumns);
        pushToast(getErrorMessage(err, 'error.moveCard', t), 'error');
      }
    },
    [items, columns, loadItems, refreshMetadata, pushToast, t, columnTitle]
  );

  const handleCreateColumn = useCallback(
    async (title: string, color: string | null) => {
      try {
        await createColumn({ title, color });
        await refreshMetadata();
        pushToast(t('toast.columnCreated', { title }), 'success');
      } catch (err) {
        pushToast(getErrorMessage(err, 'error.createColumn', t), 'error');
      }
    },
    [refreshMetadata, pushToast, t]
  );

  const handleUpdateColumn = useCallback(
    async (
      columnId: string,
      patch: {
        title?: string;
        color?: string | null;
        collapsed?: boolean;
        position?: number;
      }
    ) => {
      try {
        await updateColumn(columnId, patch);
        await refreshMetadata();
      } catch (err) {
        pushToast(getErrorMessage(err, 'error.updateColumn', t), 'error');
      }
    },
    [refreshMetadata, pushToast, t]
  );

  const handleDeleteColumn = useCallback(
    async (columnId: string, targetColumnId: string) => {
      try {
        const res = await deleteColumn(columnId, targetColumnId);
        await Promise.all([refreshMetadata(), loadItems()]);
        pushToast(
          res.movedItems > 0
            ? t('toast.columnDeletedMoved', {
                cards: plural('plural.card', res.movedItems),
              })
            : t('toast.columnDeleted'),
          'info'
        );
      } catch (err) {
        pushToast(getErrorMessage(err, 'error.deleteColumn', t), 'error');
      }
    },
    [refreshMetadata, loadItems, pushToast, t, plural]
  );

  const handleBulkMove = useCallback(
    async (targetColumnId: string) => {
      const ids = [...selectedIds];
      if (ids.length === 0) return;
      setBulkBusy(true);
      try {
        await executeBulkAction({
          action: 'move',
          itemIds: ids,
          targetColumnId,
        });
        setSelectedIds(new Set());
        await Promise.all([loadItems(), refreshMetadata()]);
        const targetCol = columns.find((c) => c.id === targetColumnId);
        const colTitle = targetCol
          ? columnTitle(targetCol.title)
          : t('common.columnFallback');
        pushToast(
          t('toast.bulkMoved', {
            cards: plural('plural.card', ids.length),
            column: colTitle,
          }),
          'success'
        );
      } catch (err) {
        pushToast(getErrorMessage(err, 'error.bulkMove', t), 'error');
      } finally {
        setBulkBusy(false);
      }
    },
    [
      selectedIds,
      columns,
      loadItems,
      refreshMetadata,
      pushToast,
      t,
      plural,
      columnTitle,
    ]
  );

  const handleBulkAddTag = useCallback(
    async (tagId: string) => {
      const ids = [...selectedIds];
      if (ids.length === 0) return;
      setBulkBusy(true);
      try {
        await executeBulkAction({
          action: 'add_tag',
          itemIds: ids,
          tagId,
        });
        await Promise.all([loadItems(), refreshMetadata()]);
        const tagName =
          tags.find((tg) => tg.id === tagId)?.name ?? t('common.tagFallback');
        pushToast(
          t('toast.bulkTagged', {
            cards: plural('plural.card', ids.length),
            tag: tagName,
          }),
          'success'
        );
      } catch (err) {
        pushToast(getErrorMessage(err, 'error.bulkTag', t), 'error');
      } finally {
        setBulkBusy(false);
      }
    },
    [selectedIds, tags, loadItems, refreshMetadata, pushToast, t, plural]
  );

  const handleBulkDelete = useCallback(async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await executeBulkAction({
        action: 'delete',
        itemIds: ids,
      });
      setSelectedIds(new Set());
      await Promise.all([loadItems(), refreshMetadata()]);
      pushToast(
        t('toast.bulkDeleted', {
          cards: plural('plural.card', ids.length),
        }),
        'info'
      );
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.bulkDelete', t), 'error');
    } finally {
      setBulkBusy(false);
    }
  }, [selectedIds, loadItems, refreshMetadata, pushToast, t, plural]);

  const handleRefreshBoard = useCallback(async () => {
    await Promise.all([loadItems(), refreshMetadata()]);
  }, [loadItems, refreshMetadata]);

  const handleRefreshTags = useCallback(async () => {
    await refreshMetadata();
  }, [refreshMetadata]);

  const handleItemUpdated = useCallback((updated: Item) => {
    setItems((prev) =>
      prev.map((it) => (it.id === updated.id ? updated : it))
    );
  }, []);

  const totalItemsInDb = useMemo(
    () => columns.reduce((sum, col) => sum + col.item_count, 0),
    [columns]
  );

  const hasActiveFilters =
    searchInput.trim().length > 0 ||
    debouncedSearch.trim().length > 0 ||
    typeFilter !== 'all' ||
    selectedTagIds.length > 0;

  const isLoading = initialLoading || itemsLoading;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-[#0b0d11] dark:text-zinc-100">
      <Header
        searchInput={searchInput}
        onSearchChange={setSearchInput}
        searchInputRef={searchInputRef}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
        tags={tags}
        selectedTagIds={selectedTagIds}
        onToggleTag={handleToggleTag}
        onClearTags={() => setSelectedTagIds([])}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        sort={sort}
        onSortChange={setSort}
        theme={theme}
        onCycleTheme={cycleTheme}
        aiEnabled={settings?.ai_enabled ?? false}
        onOpenCreate={() =>
          setActiveModal({ type: 'create', defaultColumnId: columns[0]?.id })
        }
        onOpenIo={() => setActiveModal({ type: 'io' })}
        onOpenSettings={() => setActiveModal({ type: 'settings' })}
      />

      <main className="mx-auto max-w-[1600px] px-3 py-4 sm:px-5">
        {loadError && (
          <div className="mb-4 rounded-xl border border-rose-300/80 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-200">
            {loadError}
          </div>
        )}

        {isLoading && items.length === 0 && columns.length === 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-44 animate-pulse rounded-xl border border-zinc-200/80 bg-zinc-100/70 dark:border-zinc-800/80 dark:bg-[#12151b]"
              />
            ))}
          </div>
        ) : !isLoading && items.length === 0 ? (
          <EmptyState
            mode={
              totalItemsInDb === 0 && !hasActiveFilters ? 'empty' : 'no-match'
            }
            onCreateFirst={() =>
              setActiveModal({
                type: 'create',
                defaultColumnId: columns[0]?.id,
              })
            }
            onOpenIo={() => setActiveModal({ type: 'io' })}
            onResetFilters={handleResetFilters}
          />
        ) : viewMode === 'kanban' ? (
          <BoardKanban
            columns={columns}
            items={items}
            sort={sort}
            hasActiveFilters={hasActiveFilters}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onTogglePin={handleTogglePin}
            onOpenEdit={(item) => setActiveModal({ type: 'edit', item })}
            onOpenRunner={(item) => setActiveModal({ type: 'runner', item })}
            onCopyItem={handleCopyItem}
            onOpenBookmark={handleOpenBookmark}
            onMoveItem={handleMoveItem}
            onCreateItemInColumn={(colId) =>
              setActiveModal({ type: 'create', defaultColumnId: colId })
            }
            onCreateColumn={handleCreateColumn}
            onUpdateColumn={handleUpdateColumn}
            onDeleteColumn={handleDeleteColumn}
          />
        ) : (
          <BoardGrid
            items={items}
            columns={columns}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onTogglePin={handleTogglePin}
            onOpenEdit={(item) => setActiveModal({ type: 'edit', item })}
            onOpenRunner={(item) => setActiveModal({ type: 'runner', item })}
            onCopyItem={handleCopyItem}
            onOpenBookmark={handleOpenBookmark}
            onMoveToColumn={(id, targetCol) => void handleMoveItem(id, targetCol)}
          />
        )}
      </main>

      <BulkActionBar
        selectedCount={selectedIds.size}
        columns={columns}
        tags={tags}
        busy={bulkBusy}
        onMoveTo={(targetCol) => void handleBulkMove(targetCol)}
        onAddTag={(tagId) => void handleBulkAddTag(tagId)}
        onDeleteSelected={() => void handleBulkDelete()}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <ModalSlots
        modal={activeModal}
        columns={columns}
        tags={tags}
        settings={settings}
        viewMode={viewMode}
        onClose={() => setActiveModal(null)}
        onOpenModal={setActiveModal}
        onRefreshBoard={handleRefreshBoard}
        onRefreshTags={handleRefreshTags}
        onSettingsUpdated={setSettings}
        onItemUpdated={handleItemUpdated}
        onCopyItem={handleCopyItem}
        onCopyText={copyTextToClipboard}
        onOpenBookmark={handleOpenBookmark}
        onToggleViewMode={() =>
          handleViewModeChange(viewMode === 'kanban' ? 'grid' : 'kanban')
        }
        onCycleTheme={cycleTheme}
        pushToast={pushToast}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

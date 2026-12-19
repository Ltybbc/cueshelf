import { useMemo } from 'react';
import type { ColumnWithCount, Item } from '../../../shared/schemas.js';
import { useI18n } from '../i18n/index.js';
import { ItemCard } from './ItemCard.js';

interface BoardGridProps {
  items: Item[];
  columns: ColumnWithCount[];
  selectedIds: Set<string>;
  onToggleSelect: (itemId: string) => void;
  onTogglePin: (item: Item) => void;
  onOpenEdit: (item: Item) => void;
  onOpenRunner: (item: Item) => void;
  onCopyItem: (item: Item) => void;
  onOpenBookmark: (item: Item) => void;
  onMoveToColumn: (itemId: string, targetColumnId: string) => void;
}

export function BoardGrid({
  items,
  columns,
  selectedIds,
  onToggleSelect,
  onTogglePin,
  onOpenEdit,
  onOpenRunner,
  onCopyItem,
  onOpenBookmark,
  onMoveToColumn,
}: BoardGridProps) {
  const { columnTitle } = useI18n();
  const columnMap = useMemo(() => {
    const map = new Map<string, ColumnWithCount>();
    for (const col of columns) {
      map.set(col.id, col);
    }
    return map;
  }, [columns]);

  const selectionActive = selectedIds.size > 0;

  return (
    <div className="grid grid-cols-1 gap-3 pb-16 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {items.map((item) => {
        const col = columnMap.get(item.column_id);
        return (
          <ItemCard
            key={item.id}
            item={item}
            columns={columns}
            columnBadge={
              col ? { title: columnTitle(col.title), color: col.color } : undefined
            }
            isSelected={selectedIds.has(item.id)}
            selectionActive={selectionActive}
            onToggleSelect={onToggleSelect}
            onTogglePin={onTogglePin}
            onOpenEdit={onOpenEdit}
            onOpenRunner={onOpenRunner}
            onCopyItem={onCopyItem}
            onOpenBookmark={onOpenBookmark}
            onMoveToColumn={onMoveToColumn}
          />
        );
      })}
    </div>
  );
}

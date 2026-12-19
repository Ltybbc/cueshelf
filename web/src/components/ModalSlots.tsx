import type {
  AppSettings,
  ColumnWithCount,
  Item,
  ItemType,
  TagWithCount,
} from '../../../shared/schemas.js';
import type { ToastVariant } from '../hooks/useToasts.js';
import { CommandPaletteModal } from './CommandPaletteModal.js';
import type { ViewMode } from './Header.js';
import { IoModal } from './IoModal.js';
import { ItemEditorModal } from './ItemEditorModal.js';
import { PromptRunnerModal } from './PromptRunnerModal.js';
import { SettingsModal } from './SettingsModal.js';

export type ActiveModal =
  | {
      type: 'create';
      defaultColumnId?: string;
      initialType?: ItemType;
      initialUrl?: string;
      initialTitle?: string;
    }
  | { type: 'edit'; item: Item }
  | { type: 'runner'; item: Item }
  | { type: 'command' }
  | { type: 'io' }
  | { type: 'settings' }
  | null;

interface ModalSlotsProps {
  modal: ActiveModal;
  columns: ColumnWithCount[];
  tags: TagWithCount[];
  settings: AppSettings | null;
  viewMode: ViewMode;
  onClose: () => void;
  onOpenModal: (next: ActiveModal) => void;
  onRefreshBoard: () => Promise<void>;
  onRefreshTags: () => Promise<void>;
  onSettingsUpdated: (next: AppSettings) => void;
  onItemUpdated: (item: Item) => void;
  onCopyItem: (item: Item) => Promise<void>;
  onCopyText: (text: string) => Promise<void>;
  onOpenBookmark: (item: Item) => void;
  onToggleViewMode: () => void;
  onCycleTheme: () => void;
  pushToast: (message: string, variant?: ToastVariant) => void;
}

export function ModalSlots({
  modal,
  columns,
  tags,
  settings,
  viewMode,
  onClose,
  onOpenModal,
  onRefreshBoard,
  onRefreshTags,
  onSettingsUpdated,
  onItemUpdated,
  onCopyItem,
  onCopyText,
  onOpenBookmark,
  onToggleViewMode,
  onCycleTheme,
  pushToast,
}: ModalSlotsProps) {
  if (!modal) {
    return null;
  }

  switch (modal.type) {
    case 'create':
      return (
        <ItemEditorModal
          mode="create"
          defaultColumnId={modal.defaultColumnId}
          initialType={modal.initialType}
          initialUrl={modal.initialUrl}
          initialTitle={modal.initialTitle}
          columns={columns}
          tags={tags}
          settings={settings}
          onClose={onClose}
          onSaved={() => onRefreshBoard()}
          onDeleted={() => onRefreshBoard()}
          onTagsChanged={onRefreshTags}
          pushToast={pushToast}
        />
      );

    case 'edit':
      return (
        <ItemEditorModal
          mode="edit"
          item={modal.item}
          columns={columns}
          tags={tags}
          settings={settings}
          onClose={onClose}
          onSaved={() => onRefreshBoard()}
          onDeleted={() => onRefreshBoard()}
          onTagsChanged={onRefreshTags}
          pushToast={pushToast}
        />
      );

    case 'runner':
      return (
        <PromptRunnerModal
          item={modal.item}
          onClose={onClose}
          onEdit={(item) => onOpenModal({ type: 'edit', item })}
          onItemUsed={onItemUpdated}
          onCopyText={onCopyText}
          pushToast={pushToast}
        />
      );

    case 'command':
      return (
        <CommandPaletteModal
          viewMode={viewMode}
          onClose={onClose}
          onOpenCreate={(initialType) =>
            onOpenModal({
              type: 'create',
              defaultColumnId: columns[0]?.id,
              initialType,
            })
          }
          onOpenEdit={(item) => onOpenModal({ type: 'edit', item })}
          onOpenRunner={(item) => onOpenModal({ type: 'runner', item })}
          onCopyItem={onCopyItem}
          onOpenBookmark={onOpenBookmark}
          onToggleViewMode={onToggleViewMode}
          onCycleTheme={onCycleTheme}
          onOpenIo={() => onOpenModal({ type: 'io' })}
          onOpenSettings={() => onOpenModal({ type: 'settings' })}
        />
      );

    case 'io':
      return (
        <IoModal
          columns={columns}
          onClose={onClose}
          onDataChanged={onRefreshBoard}
          pushToast={pushToast}
        />
      );

    case 'settings':
      return (
        <SettingsModal
          settings={settings}
          tags={tags}
          onClose={onClose}
          onSettingsUpdated={onSettingsUpdated}
          onTagsChanged={onRefreshTags}
          onCopyText={onCopyText}
          pushToast={pushToast}
        />
      );
  }
}

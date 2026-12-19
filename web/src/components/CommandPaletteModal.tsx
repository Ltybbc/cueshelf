import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Columns3,
  CornerDownLeft,
  Download,
  FileText,
  Globe,
  Loader2,
  Palette,
  Pencil,
  Plus,
  Search,
  Settings,
  Terminal,
} from 'lucide-react';
import { extractPromptVars } from '../../../shared/prompt-vars.js';
import type { Item, ItemType } from '../../../shared/schemas.js';
import { isSafeUrl } from '../../../shared/url-sanitizer.js';
import { fetchItems } from '../api/client.js';
import { useDebouncedValue } from '../hooks/useDebouncedValue.js';
import { useI18n } from '../i18n/index.js';
import type { ViewMode } from './Header.js';
import { ModalShell } from './ModalShell.js';

interface CommandAction {
  id: string;
  label: string;
  keywords: string;
  hint?: string;
  run: () => void;
}

type PaletteEntry =
  | { kind: 'item'; key: string; item: Item }
  | { kind: 'command'; key: string; command: CommandAction };

interface CommandPaletteModalProps {
  viewMode: ViewMode;
  onClose: () => void;
  onOpenCreate: (initialType: ItemType) => void;
  onOpenEdit: (item: Item) => void;
  onOpenRunner: (item: Item) => void;
  onCopyItem: (item: Item) => Promise<void> | void;
  onOpenBookmark: (item: Item) => void;
  onToggleViewMode: () => void;
  onCycleTheme: () => void;
  onOpenIo: () => void;
  onOpenSettings: () => void;
}

function itemTypeIcon(type: ItemType) {
  switch (type) {
    case 'prompt':
      return <Terminal className="h-3.5 w-3.5 text-indigo-500" />;
    case 'bookmark':
      return <Bookmark className="h-3.5 w-3.5 text-emerald-500" />;
    case 'note':
      return <FileText className="h-3.5 w-3.5 text-amber-500" />;
  }
}

function commandIcon(id: string) {
  switch (id) {
    case 'new-prompt':
    case 'new-bookmark':
    case 'new-note':
      return <Plus className="h-3.5 w-3.5 text-indigo-500" />;
    case 'toggle-view':
      return <Columns3 className="h-3.5 w-3.5 text-zinc-500" />;
    case 'cycle-theme':
      return <Palette className="h-3.5 w-3.5 text-zinc-500" />;
    case 'open-io':
      return <Download className="h-3.5 w-3.5 text-zinc-500" />;
    case 'open-settings':
      return <Settings className="h-3.5 w-3.5 text-zinc-500" />;
    case 'lang-en':
    case 'lang-ru':
    case 'lang-es':
      return <Globe className="h-3.5 w-3.5 text-zinc-500" />;
    default:
      return <Plus className="h-3.5 w-3.5 text-zinc-500" />;
  }
}

export function CommandPaletteModal({
  viewMode,
  onClose,
  onOpenCreate,
  onOpenEdit,
  onOpenRunner,
  onCopyItem,
  onOpenBookmark,
  onToggleViewMode,
  onCycleTheme,
  onOpenIo,
  onOpenSettings,
}: CommandPaletteModalProps) {
  const { locale, setLocale, t } = useI18n();
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 150);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);

    fetchItems({
      q: debouncedQuery.trim() || undefined,
      limit: 20,
    })
      .then((res) => {
        if (reqIdRef.current === reqId) {
          setItems(res);
        }
      })
      .catch(() => {
        if (reqIdRef.current === reqId) {
          setItems([]);
        }
      })
      .finally(() => {
        if (reqIdRef.current === reqId) {
          setLoading(false);
        }
      });
  }, [debouncedQuery]);

  const commands = useMemo<CommandAction[]>(() => {
    const all: CommandAction[] = [
      {
        id: 'new-prompt',
        label: t('palette.cmd.newPrompt'),
        keywords: 'create add prompt template новый промпт crear plantilla',
        run: () => onOpenCreate('prompt'),
      },
      {
        id: 'new-bookmark',
        label: t('palette.cmd.newBookmark'),
        keywords: 'create add bookmark link url новая закладка nuevo marcador',
        run: () => onOpenCreate('bookmark'),
      },
      {
        id: 'new-note',
        label: t('palette.cmd.newNote'),
        keywords: 'create add note markdown новая заметка nueva nota',
        run: () => onOpenCreate('note'),
      },
      {
        id: 'toggle-view',
        label:
          viewMode === 'kanban'
            ? t('palette.cmd.toGrid')
            : t('palette.cmd.toKanban'),
        keywords: 'view mode kanban grid layout вид канбан сетка vista cuadricula',
        run: () => {
          onToggleViewMode();
          onClose();
        },
      },
      {
        id: 'cycle-theme',
        label: t('palette.cmd.cycleTheme'),
        keywords: 'theme dark light mode appearance тема светлая тёмная oscura claro',
        run: () => {
          onCycleTheme();
          onClose();
        },
      },
      {
        id: 'open-io',
        label: t('palette.cmd.openIo'),
        keywords: 'io import export backup netscape json sqlite markdown импорт экспорт importar exportar',
        run: () => onOpenIo(),
      },
      {
        id: 'open-settings',
        label: t('palette.cmd.openSettings'),
        keywords: 'settings ollama ai tags bookmarklet настройки ии теги ajustes etiquetas',
        run: () => onOpenSettings(),
      },
      {
        id: 'lang-en',
        label: t('palette.cmd.langEn'),
        keywords: 'language locale english en язык idioma',
        hint: locale === 'en' ? t('locale.active') : undefined,
        run: () => {
          setLocale('en');
          onClose();
        },
      },
      {
        id: 'lang-ru',
        label: t('palette.cmd.langRu'),
        keywords: 'language locale russian русский ru язык idioma',
        hint: locale === 'ru' ? t('locale.active') : undefined,
        run: () => {
          setLocale('ru');
          onClose();
        },
      },
      {
        id: 'lang-es',
        label: t('palette.cmd.langEs'),
        keywords: 'language locale spanish español espanol es язык idioma',
        hint: locale === 'es' ? t('locale.active') : undefined,
        run: () => {
          setLocale('es');
          onClose();
        },
      },
    ];

    const q = query.trim().toLowerCase();
    if (!q) {
      return all;
    }
    return all.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.keywords.toLowerCase().includes(q)
    );
  }, [
    query,
    viewMode,
    locale,
    setLocale,
    t,
    onOpenCreate,
    onToggleViewMode,
    onCycleTheme,
    onOpenIo,
    onOpenSettings,
    onClose,
  ]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const itemEntries: PaletteEntry[] = items.map((item) => ({
      kind: 'item',
      key: `item-${item.id}`,
      item,
    }));
    const cmdEntries: PaletteEntry[] = commands.map((command) => ({
      kind: 'command',
      key: `cmd-${command.id}`,
      command,
    }));
    return [...itemEntries, ...cmdEntries];
  }, [items, commands]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (entries.length === 0) return 0;
      return Math.min(prev, entries.length - 1);
    });
  }, [entries.length]);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-palette-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const activateEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    if (entry.kind === 'command') {
      entry.command.run();
      return;
    }

    const { item } = entry;
    if (item.type === 'prompt') {
      const vars = extractPromptVars(item.content);
      if (vars.length > 0) {
        onOpenRunner(item);
        return;
      }
      void onCopyItem(item);
      onClose();
      return;
    }

    if (item.type === 'note') {
      void onCopyItem(item);
      onClose();
      return;
    }

    if (item.url && isSafeUrl(item.url)) {
      window.open(item.url, '_blank', 'noopener,noreferrer');
      onOpenBookmark(item);
      onClose();
      return;
    }

    void onCopyItem(item);
    onClose();
  };

  return (
    <ModalShell
      title={t('palette.title')}
      ariaLabel={t('palette.title')}
      hideHeader
      maxWidthClass="max-w-xl"
      initialFocusRef={inputRef}
      onClose={onClose}
    >
      <div
        className="-mx-5 -my-4 flex flex-col"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((prev) =>
              entries.length === 0 ? 0 : (prev + 1) % entries.length
            );
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((prev) =>
              entries.length === 0
                ? 0
                : (prev - 1 + entries.length) % entries.length
            );
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const entry = entries[activeIndex];
            if (e.shiftKey && entry?.kind === 'item') {
              onOpenEdit(entry.item);
              return;
            }
            activateEntry(entry);
          }
        }}
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <Search className="h-4 w-4 shrink-0 text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={t('palette.placeholder')}
            aria-label={t('palette.searchAria')}
            className="w-full bg-transparent text-base text-zinc-900 placeholder:text-zinc-400 focus:outline-none sm:text-sm dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          {loading && (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-400" />
          )}
          <kbd className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 dark:border-zinc-700 dark:text-zinc-500">
            Esc
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[60vh] overflow-y-auto p-2">
          {entries.length === 0 && !loading ? (
            <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {t('palette.empty')}
            </div>
          ) : (
            <div className="space-y-2">
              {items.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                    {t('palette.sectionCards')}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((item, idx) => {
                      const active = idx === activeIndex;
                      const isVarPrompt =
                        item.type === 'prompt' &&
                        extractPromptVars(item.content).length > 0;
                      const actionHint =
                        item.type === 'bookmark'
                          ? t('common.open')
                          : isVarPrompt
                            ? t('common.run')
                            : t('common.copy');

                      return (
                        <div
                          key={item.id}
                          data-palette-index={idx}
                          onMouseEnter={() => setActiveIndex(idx)}
                          className={`group flex w-full items-center gap-1.5 rounded-lg px-2.5 py-2 transition-colors ${
                            active
                              ? 'bg-indigo-600/10 text-zinc-900 dark:bg-indigo-500/20 dark:text-zinc-100'
                              : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800/70'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => activateEntry(entries[idx])}
                            className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left focus:outline-none"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {itemTypeIcon(item.type)}
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium">
                                  {item.title}
                                </div>
                                {(item.summary || item.url) && (
                                  <div className="truncate text-[11px] text-zinc-400 dark:text-zinc-500">
                                    {item.summary ?? item.url}
                                  </div>
                                )}
                              </div>
                            </div>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                              {actionHint}
                              {active && (
                                <CornerDownLeft className="h-2.5 w-2.5" />
                              )}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenEdit(item);
                            }}
                            title={t('palette.editTitle')}
                            aria-label={t('palette.editAria', {
                              title: item.title,
                            })}
                            className={`shrink-0 rounded-md p-1 text-zinc-400 transition-opacity hover:bg-zinc-200/80 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-700/80 dark:hover:text-zinc-200 ${
                              active
                                ? 'opacity-100'
                                : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
                            }`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {commands.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                    {t('palette.sectionCommands')}
                  </div>
                  <div className="space-y-0.5">
                    {commands.map((cmd, cmdIdx) => {
                      const entryIndex = items.length + cmdIdx;
                      const active = entryIndex === activeIndex;
                      return (
                        <button
                          key={cmd.id}
                          type="button"
                          data-palette-index={entryIndex}
                          onMouseEnter={() => setActiveIndex(entryIndex)}
                          onClick={() => activateEntry(entries[entryIndex])}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                            active
                              ? 'bg-indigo-600/10 text-zinc-900 dark:bg-indigo-500/20 dark:text-zinc-100'
                              : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800/70'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {commandIcon(cmd.id)}
                            <span className="text-xs font-medium">
                              {cmd.label}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {cmd.hint && (
                              <span className="rounded bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                                {cmd.hint}
                              </span>
                            )}
                            {active && (
                              <CornerDownLeft className="h-3 w-3 text-zinc-400" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-zinc-200/80 bg-zinc-50/70 px-4 py-2 text-[11px] text-zinc-400 dark:border-zinc-800/80 dark:bg-[#101319] dark:text-zinc-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="font-mono">↑↓</kbd> {t('palette.hintNavigate')}
            </span>
            <span>
              <kbd className="font-mono">Enter</kbd> {t('palette.hintSelect')}
            </span>
            <span>
              <kbd className="font-mono">Shift+Enter</kbd>{' '}
              {t('palette.hintEdit')}
            </span>
          </div>
          <span className="hidden sm:inline">{t('palette.hintFts')}</span>
        </div>
      </div>
    </ModalShell>
  );
}

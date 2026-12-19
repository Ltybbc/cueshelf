import type { RefObject } from 'react';
import {
  ArrowUpDown,
  Columns3,
  Download,
  LayoutGrid,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  ItemType,
  SortOption,
  TagWithCount,
} from '../../../shared/schemas.js';
import type { ThemeMode } from '../hooks/useTheme.js';
import { useI18n, type TranslationKey } from '../i18n/index.js';

export type ViewMode = 'kanban' | 'grid';
export type TypeFilter = ItemType | 'all';

interface HeaderProps {
  searchInput: string;
  onSearchChange: (value: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  typeFilter: TypeFilter;
  onTypeFilterChange: (next: TypeFilter) => void;
  tags: TagWithCount[];
  selectedTagIds: string[];
  onToggleTag: (tagId: string) => void;
  onClearTags: () => void;
  viewMode: ViewMode;
  onViewModeChange: (next: ViewMode) => void;
  sort: SortOption;
  onSortChange: (next: SortOption) => void;
  theme: ThemeMode;
  onCycleTheme: () => void;
  aiEnabled: boolean;
  onOpenCreate: () => void;
  onOpenIo: () => void;
  onOpenSettings: () => void;
}

const TYPE_OPTIONS: Array<{ value: TypeFilter; labelKey: TranslationKey }> = [
  { value: 'all', labelKey: 'type.all' },
  { value: 'prompt', labelKey: 'type.prompts' },
  { value: 'bookmark', labelKey: 'type.bookmarks' },
  { value: 'note', labelKey: 'type.notes' },
];

export function Header({
  searchInput,
  onSearchChange,
  searchInputRef,
  typeFilter,
  onTypeFilterChange,
  tags,
  selectedTagIds,
  onToggleTag,
  onClearTags,
  viewMode,
  onViewModeChange,
  sort,
  onSortChange,
  theme,
  onCycleTheme,
  aiEnabled,
  onOpenCreate,
  onOpenIo,
  onOpenSettings,
}: HeaderProps) {
  const { locale, cycleLocale, t } = useI18n();
  const themeLabel =
    theme === 'dark'
      ? t('theme.dark')
      : theme === 'light'
        ? t('theme.light')
        : t('theme.system');
  const localeName = t(`locale.${locale}`);
  const localeShort = t(`locale.short.${locale}`);

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#0f1115]/90">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-2.5 px-3 py-2.5 sm:px-5">
        {/* Top row: Brand, FTS5 Search, Actions */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Logo */}
          <div className="flex items-center gap-2 pr-1">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Columns3 className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              CueShelf
            </span>
          </div>

          {/* Search */}
          <div className="relative order-last w-full sm:order-none sm:max-w-md sm:flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchInput}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('header.searchPlaceholder')}
              aria-label={t('header.searchAria')}
              className="h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50/80 pl-8 pr-20 text-base text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-indigo-500 dark:focus:bg-[#181c24]"
            />
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
              {searchInput.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label={t('header.clearSearchAria')}
                  className="rounded p-0.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <div className="hidden items-center gap-1 sm:flex">
                  <kbd className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-500">
                    Ctrl+K
                  </kbd>
                  <kbd className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-500">
                    /
                  </kbd>
                </div>
              )}
            </div>
          </div>

          {/* Right action cluster */}
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenSettings}
              title={t('header.aiStatusTitle')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors ${
                aiEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400 dark:hover:bg-zinc-800'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span className="hidden whitespace-nowrap md:inline">
                {aiEnabled ? t('header.aiOn') : t('header.aiOff')}
              </span>
              <span className="whitespace-nowrap md:hidden">
                {aiEnabled ? t('header.on') : t('header.off')}
              </span>
            </button>

            <button
              type="button"
              onClick={cycleLocale}
              title={t('locale.switchTitle', { lang: localeName })}
              aria-label={t('locale.switchAria', { lang: localeName })}
              className="hidden h-8 items-center justify-center rounded-lg border border-zinc-200 bg-white px-2 text-[11px] font-semibold tracking-wide text-zinc-700 transition-colors hover:bg-zinc-100 sm:inline-flex dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {localeShort}
            </button>

            <button
              type="button"
              onClick={onCycleTheme}
              title={t('theme.switchTitle', { theme: themeLabel })}
              aria-label={t('theme.switchAria', { theme: themeLabel })}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : theme === 'light' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Monitor className="h-3.5 w-3.5" />
              )}
              <span className="hidden whitespace-nowrap lg:inline">
                {themeLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenIo}
              title={t('header.ioTitle')}
              aria-label={t('header.ioTitle')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden whitespace-nowrap sm:inline">
                {t('header.ioShort')}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title={t('header.settingsTitle')}
              aria-label={t('header.settingsTitle')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden whitespace-nowrap lg:inline">
                {t('header.settingsTitle')}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenCreate}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-2.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-indigo-500 active:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('header.newCard')}</span>
              <kbd className="hidden rounded bg-indigo-500/60 px-1 py-0.2 font-mono text-[10px] text-indigo-100 sm:inline">
                N
              </kbd>
            </button>
          </div>
        </div>

        {/* Second row: Type filters, Tag strip, Sort & View toggle */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Type segmented tabs */}
          <div
            role="tablist"
            aria-label={t('header.typeFilterAria')}
            className="inline-flex max-w-full items-center overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-100/70 p-0.5 dark:border-zinc-800 dark:bg-[#161920]"
          >
            {TYPE_OPTIONS.map((opt) => {
              const active = typeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTypeFilterChange(opt.value)}
                  className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors sm:px-2.5 ${
                    active
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {t(opt.labelKey)}
                </button>
              );
            })}
          </div>

          {/* Tag strip */}
          {tags.length > 0 && (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
              {tags.map((tag) => {
                const selected = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => onToggleTag(tag.id)}
                    aria-pressed={selected}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-indigo-500/60 bg-indigo-500/12 text-indigo-700 dark:border-indigo-400/50 dark:bg-indigo-500/20 dark:text-indigo-200'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: tag.color ?? '#71717a' }}
                    />
                    <span>{tag.name}</span>
                  </button>
                );
              })}
              {selectedTagIds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearTags}
                  className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  {t('header.clearTags')}
                </button>
              )}
            </div>
          )}

          {/* Sort + View toggle */}
          <div className="ml-auto flex items-center gap-1.5">
            <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-300">
              <ArrowUpDown className="h-3 w-3 text-zinc-400" />
              <select
                value={sort}
                onChange={(e) => onSortChange(e.target.value as SortOption)}
                aria-label={t('sort.label')}
                className="bg-transparent text-xs font-medium text-zinc-700 focus:outline-none dark:text-zinc-200"
              >
                <option value="position" className="dark:bg-zinc-900">
                  {t('sort.position')}
                </option>
                <option value="updated" className="dark:bg-zinc-900">
                  {t('sort.updated')}
                </option>
                <option value="most_used" className="dark:bg-zinc-900">
                  {t('sort.mostUsed')}
                </option>
              </select>
            </label>

            <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-100/70 p-0.5 dark:border-zinc-800 dark:bg-[#161920]">
              <button
                type="button"
                onClick={() => onViewModeChange('kanban')}
                aria-pressed={viewMode === 'kanban'}
                title={t('header.kanbanTitle')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                  viewMode === 'kanban'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {t('header.kanbanLabel')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('grid')}
                aria-pressed={viewMode === 'grid'}
                title={t('header.gridTitle')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {t('header.gridLabel')}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

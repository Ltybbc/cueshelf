import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Globe,
  Loader2,
  Plus,
  Sparkles,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react';
import type {
  AiTestResult,
  AppSettings,
  TagWithCount,
} from '../../../shared/schemas.js';
import { isSafeUrl } from '../../../shared/url-sanitizer.js';
import {
  createTag,
  deleteTag,
  testOllamaConnection,
  updateSettings,
  updateTag,
} from '../api/client.js';
import type { ToastVariant } from '../hooks/useToasts.js';
import { getErrorMessage } from '../i18n/errors.js';
import { SUPPORTED_LOCALES, useI18n } from '../i18n/index.js';
import { ModalShell } from './ModalShell.js';

const MODEL_CHIPS = ['qwen2.5:3b', 'llama3.2:3b', 'gemma3:4b'];
const TAG_COLOR_PRESETS = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#06b6d4',
  '#71717a',
];

interface SettingsModalProps {
  settings: AppSettings | null;
  tags: TagWithCount[];
  onClose: () => void;
  onSettingsUpdated: (next: AppSettings) => void;
  onTagsChanged: () => Promise<void> | void;
  onCopyText: (text: string) => Promise<void>;
  pushToast: (message: string, variant?: ToastVariant) => void;
}

export function SettingsModal({
  settings,
  tags,
  onClose,
  onSettingsUpdated,
  onTagsChanged,
  onCopyText,
  pushToast,
}: SettingsModalProps) {
  const { locale, setLocale, t, plural, formatAiError } = useI18n();
  const [activeTab, setActiveTab] = useState<'ai' | 'tags' | 'bookmarklet'>(
    'ai'
  );

  // Local AI settings
  const [aiEnabled, setAiEnabled] = useState(settings?.ai_enabled ?? false);
  const [ollamaUrl, setOllamaUrl] = useState(
    settings?.ollama_url ?? 'http://127.0.0.1:11434'
  );
  const [ollamaModel, setOllamaModel] = useState(
    settings?.ollama_model ?? 'qwen2.5:3b'
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingOllama, setTestingOllama] = useState(false);
  const [testResult, setTestResult] = useState<AiTestResult | null>(null);

  // Tag Manager
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(
    TAG_COLOR_PRESETS[0] ?? '#6366f1'
  );
  const [creatingTag, setCreatingTag] = useState(false);
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [busyTagId, setBusyTagId] = useState<string | null>(null);

  // Bookmarklet
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const bookmarkletRef = useRef<HTMLAnchorElement>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  const bookmarkletCode = useMemo(
    () =>
      `javascript:(()=>{window.open(${JSON.stringify(origin)}+'/?quickAdd=1&url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title),'_blank','noopener');})();`,
    [origin]
  );

  // React 19 warns on javascript: URLs in JSX href props; set via DOM ref instead
  useEffect(() => {
    if (activeTab === 'bookmarklet' && bookmarkletRef.current) {
      bookmarkletRef.current.setAttribute('href', bookmarkletCode);
    }
  }, [activeTab, bookmarkletCode]);

  const handleSaveSettings = async () => {
    const trimmedUrl = ollamaUrl.trim();
    const trimmedModel = ollamaModel.trim();
    if (!isSafeUrl(trimmedUrl)) {
      pushToast(t('error.ollamaUrlInvalid'), 'error');
      return;
    }
    if (!trimmedModel) {
      pushToast(t('error.modelEmpty'), 'error');
      return;
    }

    setSavingSettings(true);
    try {
      const updated = await updateSettings({
        ai_enabled: aiEnabled,
        ollama_url: trimmedUrl,
        ollama_model: trimmedModel,
      });
      onSettingsUpdated(updated);
      pushToast(t('toast.settingsSaved'), 'success');
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.saveSettings', t), 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestOllama = async () => {
    const trimmedUrl = ollamaUrl.trim();
    if (!isSafeUrl(trimmedUrl)) {
      pushToast(t('error.ollamaUrlInvalid'), 'error');
      return;
    }
    setTestingOllama(true);
    setTestResult(null);
    try {
      const res = await testOllamaConnection(trimmedUrl);
      setTestResult(res);
      if (res.ok) {
        pushToast(
          t('toast.ollamaConnected', {
            models: plural('plural.model', res.models.length),
          }),
          'success'
        );
      } else {
        pushToast(formatAiError(res.code, res.message), 'error');
      }
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.connectionTest', t), 'error');
    } finally {
      setTestingOllama(false);
    }
  };

  const handleCreateTag = async () => {
    const trimmed = newTagName.trim();
    if (!trimmed) return;
    setCreatingTag(true);
    try {
      await createTag({ name: trimmed, color: newTagColor });
      setNewTagName('');
      await onTagsChanged();
      pushToast(t('toast.tagCreated', { name: trimmed }), 'success');
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.createTag', t), 'error');
    } finally {
      setCreatingTag(false);
    }
  };

  const handleRenameTag = async (tag: TagWithCount) => {
    const nextName = (tagDrafts[tag.id] ?? tag.name).trim();
    if (!nextName || nextName === tag.name) return;
    setBusyTagId(tag.id);
    try {
      await updateTag(tag.id, { name: nextName });
      await onTagsChanged();
      pushToast(t('toast.tagRenamed', { name: nextName }), 'success');
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.renameTag', t), 'error');
    } finally {
      setBusyTagId(null);
    }
  };

  const handleChangeTagColor = async (tag: TagWithCount, color: string) => {
    setBusyTagId(tag.id);
    try {
      await updateTag(tag.id, { color });
      await onTagsChanged();
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.updateColor', t), 'error');
    } finally {
      setBusyTagId(null);
    }
  };

  const handleDeleteTag = async (tag: TagWithCount) => {
    setBusyTagId(tag.id);
    try {
      await deleteTag(tag.id);
      await onTagsChanged();
      pushToast(t('toast.tagDeleted', { name: tag.name }), 'info');
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.deleteTag', t), 'error');
    } finally {
      setBusyTagId(null);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await onCopyText(bookmarkletCode);
      setCopiedSnippet(true);
      pushToast(t('toast.bookmarkletCopied'), 'success');
      window.setTimeout(() => setCopiedSnippet(false), 1500);
    } catch {
      pushToast(t('error.copyBookmarklet'), 'error');
    }
  };

  const headerExtra = (
    <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-100/70 p-0.5 dark:border-zinc-800 dark:bg-[#161920]">
      <button
        type="button"
        onClick={() => setActiveTab('ai')}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
          activeTab === 'ai'
            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
        }`}
      >
        <Sparkles className="h-3 w-3" />
        {t('settings.tabAi')}
      </button>
      <button
        type="button"
        onClick={() => setActiveTab('tags')}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
          activeTab === 'tags'
            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
        }`}
      >
        <TagIcon className="h-3 w-3" />
        {t('settings.tabTags')}
      </button>
      <button
        type="button"
        onClick={() => setActiveTab('bookmarklet')}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
          activeTab === 'bookmarklet'
            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
        }`}
      >
        <BookmarkPlus className="h-3 w-3" />
        {t('settings.tabBookmarklet')}
      </button>
    </div>
  );

  return (
    <ModalShell
      title={t('settings.title')}
      subtitle={t('settings.subtitle')}
      headerExtra={headerExtra}
      maxWidthClass="max-w-2xl"
      onClose={onClose}
    >
      {/* Compact Language selector */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-[#101319]">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          <Globe className="h-3.5 w-3.5 text-zinc-500" />
          <span>{t('locale.sectionTitle')}</span>
        </div>
        <div
          role="group"
          aria-label={t('locale.sectionTitle')}
          className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-[#161920]"
        >
          {SUPPORTED_LOCALES.map((loc) => {
            const active = locale === loc;
            return (
              <button
                key={loc}
                type="button"
                aria-pressed={active}
                onClick={() => setLocale(loc)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {t(`locale.${loc}`)}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'ai' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-[#101319]">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {t('settings.aiEnableTitle')}
                </span>
                <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                  {t('settings.aiZeroVram')}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                {t('settings.aiDescBefore')}{' '}
                <code className="font-mono">keep_alive: 0</code>{' '}
                {t('settings.aiDescAfter')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={aiEnabled}
              aria-label={t('settings.aiToggleAria')}
              onClick={() => setAiEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                aiEnabled
                  ? 'bg-indigo-600'
                  : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  aiEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {t('settings.ollamaUrlLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434"
                  className="h-9 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-base text-zinc-900 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100"
                />
                <button
                  type="button"
                  disabled={testingOllama}
                  onClick={() => void handleTestOllama()}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                >
                  {testingOllama && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {t('settings.testConnection')}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {t('settings.modelLabel')}
              </label>
              <input
                type="text"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                placeholder="qwen2.5:3b"
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-base text-zinc-900 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-zinc-400">
                  {t('settings.quickPicks')}
                </span>
                {MODEL_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setOllamaModel(chip)}
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors ${
                      ollamaModel === chip
                        ? 'border-indigo-500/60 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-400 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {testResult && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  testResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-200'
                }`}
              >
                {testResult.ok ? (
                  <div className="space-y-2">
                    <div className="font-medium">
                      {t('settings.connectedTo', { url: testResult.baseUrl })}
                    </div>
                    {testResult.models.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {testResult.models.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setOllamaModel(m)}
                            className="rounded-md border border-emerald-500/30 bg-white/80 px-2 py-0.5 font-mono text-[11px] text-emerald-800 hover:bg-white dark:bg-zinc-900 dark:text-emerald-200"
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] opacity-80">
                        {t('settings.noModelsPulled')}
                      </p>
                    )}
                  </div>
                ) : (
                  <div>{formatAiError(testResult.code, testResult.message)}</div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {savingSettings && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              {t('settings.saveBtn')}
            </button>
          </div>
        </div>
      )}

      {activeTab === 'tags' && (
        <div className="space-y-4">
          {/* Create Tag */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-[#101319]">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCreateTag();
                }
              }}
              placeholder={t('settings.newTagPlaceholder')}
              maxLength={64}
              className="h-8 min-w-[140px] flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-base text-zinc-900 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-zinc-700 dark:bg-[#14171d] dark:text-zinc-100"
            />
            <div className="flex items-center gap-1">
              {TAG_COLOR_PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewTagColor(color)}
                  aria-label={t('settings.newTagColorAria', { color })}
                  className={`h-4 w-4 rounded-full ${
                    newTagColor === color
                      ? 'scale-110 ring-2 ring-zinc-900 ring-offset-1 dark:ring-white dark:ring-offset-[#101319]'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
            <button
              type="button"
              disabled={creatingTag || !newTagName.trim()}
              onClick={() => void handleCreateTag()}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {creatingTag ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {t('common.add')}
            </button>
          </div>

          {/* Existing Tags */}
          {tags.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {t('settings.noTagsCreated')}
            </p>
          ) : (
            <div className="space-y-2">
              {tags.map((tag) => {
                const draftName = tagDrafts[tag.id] ?? tag.name;
                const dirty =
                  draftName.trim().length > 0 && draftName.trim() !== tag.name;
                const busy = busyTagId === tag.id;

                return (
                  <div
                    key={tag.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 dark:border-zinc-800"
                  >
                    <input
                      type="color"
                      value={tag.color ?? '#6366f1'}
                      disabled={busy}
                      onChange={(e) =>
                        void handleChangeTagColor(tag, e.target.value)
                      }
                      aria-label={t('settings.tagColorAria', { name: tag.name })}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      value={draftName}
                      disabled={busy}
                      onChange={(e) =>
                        setTagDrafts((prev) => ({
                          ...prev,
                          [tag.id]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && dirty) {
                          e.preventDefault();
                          void handleRenameTag(tag);
                        }
                      }}
                      maxLength={64}
                      className="h-7 min-w-[120px] flex-1 rounded-md border border-zinc-200 bg-white px-2 text-base text-zinc-900 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100"
                    />
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                      {plural('plural.card', tag.item_count)}
                    </span>
                    {dirty && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRenameTag(tag)}
                        className="rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
                      >
                        {t('common.save')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteTag(tag)}
                      aria-label={t('settings.deleteTagAria', { name: tag.name })}
                      className="rounded-md p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'bookmarklet' && (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {t('settings.bookmarkletDesc')}
          </p>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#101319]">
            <a
              ref={bookmarkletRef}
              draggable
              onClick={(e) => e.preventDefault()}
              className="inline-flex cursor-grab items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500 active:cursor-grabbing"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              {t('settings.bookmarkletBtn')}
            </a>

            <button
              type="button"
              onClick={() => void handleCopySnippet()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {copiedSnippet ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedSnippet ? t('common.copied') : t('settings.copySnippet')}
            </button>
          </div>

          <div>
            <div className="mb-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              {t('settings.snippetPreview')}
            </div>
            <pre className="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] text-zinc-700 dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-300">
              {bookmarkletCode}
            </pre>
          </div>
        </div>
      )}

      {/* Local address & port hint */}
      <div className="mt-4 flex flex-col gap-1 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 dark:border-zinc-800 dark:bg-[#101319]">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-zinc-700 dark:text-zinc-300">
            {t('settings.localAddressTitle')}
          </span>
          <code className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-zinc-800 ring-1 ring-zinc-200 dark:bg-[#14171d] dark:text-zinc-200 dark:ring-zinc-800">
            {origin}
          </code>
        </div>
        <p className="text-[11px] text-zinc-500 sm:text-right dark:text-zinc-400">
          {t('settings.portHint')}
        </p>
      </div>
    </ModalShell>
  );
}

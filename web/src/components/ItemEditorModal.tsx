import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react';
import {
  Bookmark,
  Check,
  FileText,
  History,
  Loader2,
  Pin,
  Plus,
  RotateCcw,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  AiActionName,
  AppSettings,
  ColumnWithCount,
  Item,
  ItemRevision,
  ItemType,
  TagWithCount,
} from '../../../shared/schemas.js';
import { trySanitizeUrl } from '../../../shared/url-sanitizer.js';
import {
  aiSuggestTags,
  aiSummarize,
  aiTighten,
  aiVariablize,
  createItem,
  createTag,
  deleteItem,
  fetchItemRevisions,
  restoreItemRevision,
  updateItem,
} from '../api/client.js';
import type { ToastVariant } from '../hooks/useToasts.js';
import { getErrorMessage } from '../i18n/errors.js';
import { useI18n } from '../i18n/index.js';
import { ModalShell } from './ModalShell.js';
import { SafeMarkdown } from './SafeMarkdown.js';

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

type AiPreviewState =
  | {
      action: 'tags';
      model: string;
      tags: string[];
    }
  | {
      action: 'summarize';
      model: string;
      summary: string;
    }
  | {
      action: 'variablize';
      model: string;
      content: string;
      variables: string[];
    }
  | {
      action: 'tighten';
      model: string;
      content: string;
    };

interface ItemEditorModalProps {
  mode: 'create' | 'edit';
  item?: Item;
  defaultColumnId?: string;
  initialType?: ItemType;
  initialUrl?: string;
  initialTitle?: string;
  columns: ColumnWithCount[];
  tags: TagWithCount[];
  settings: AppSettings | null;
  onClose: () => void;
  onSaved: (item: Item) => Promise<void> | void;
  onDeleted: (itemId: string) => Promise<void> | void;
  onTagsChanged: () => Promise<void> | void;
  pushToast: (message: string, variant?: ToastVariant) => void;
}

export function ItemEditorModal({
  mode,
  item,
  defaultColumnId,
  initialType,
  initialUrl,
  initialTitle,
  columns,
  tags,
  settings,
  onClose,
  onSaved,
  onDeleted,
  onTagsChanged,
  pushToast,
}: ItemEditorModalProps) {
  const { t, plural, formatDate, formatAiError, columnTitle } = useI18n();
  const [activeTab, setActiveTab] = useState<'details' | 'history'>('details');
  const [type, setType] = useState<ItemType>(
    item?.type ?? initialType ?? 'prompt'
  );
  const [title, setTitle] = useState(item?.title ?? initialTitle ?? '');
  const [url, setUrl] = useState(item?.url ?? initialUrl ?? '');
  const [content, setContent] = useState(item?.content ?? '');
  const [summary, setSummary] = useState(item?.summary ?? '');
  const [columnId, setColumnId] = useState(
    item?.column_id ?? defaultColumnId ?? columns[0]?.id ?? ''
  );
  const [pinned, setPinned] = useState(item?.pinned ?? false);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(
    () => item?.tags.map((t) => t.id) ?? []
  );

  const [contentTab, setContentTab] = useState<'write' | 'preview'>('write');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Inline tag creation
  const [showNewTag, setShowNewTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(
    TAG_COLOR_PRESETS[0] ?? '#6366f1'
  );
  const [creatingTag, setCreatingTag] = useState(false);

  // Local AI
  const [aiBusyAction, setAiBusyAction] = useState<AiActionName | null>(null);
  const [aiPreview, setAiPreview] = useState<AiPreviewState | null>(null);
  const [applyingAi, setApplyingAi] = useState(false);

  // Revision history
  const [revisions, setRevisions] = useState<ItemRevision[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(
    null
  );
  const [restoringRevId, setRestoringRevId] = useState<string | null>(null);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const mountedRef = useRef(true);
  const aiReqIdRef = useRef(0);
  const revReqIdRef = useRef(0);

  const [savedBaseline, setSavedBaseline] = useState(() => ({
    type: item?.type ?? initialType ?? ('prompt' as ItemType),
    title: item?.title ?? initialTitle ?? '',
    url: item?.url ?? initialUrl ?? '',
    content: item?.content ?? '',
    summary: item?.summary ?? '',
    pinned: item?.pinned ?? false,
    tagIds: item?.tags.map((t) => t.id) ?? [],
  }));

  const baselineColumnId =
    item?.column_id ?? defaultColumnId ?? columns[0]?.id ?? '';

  const isDirty = useMemo(() => {
    if (type !== savedBaseline.type) return true;
    if (title !== savedBaseline.title) return true;
    if (url !== savedBaseline.url) return true;
    if (content !== savedBaseline.content) return true;
    if (summary !== savedBaseline.summary) return true;
    if (pinned !== savedBaseline.pinned) return true;
    if (
      columnId &&
      baselineColumnId &&
      columnId !== baselineColumnId
    ) {
      return true;
    }
    if (selectedTagIds.length !== savedBaseline.tagIds.length) {
      return true;
    }
    const baselineSet = new Set(savedBaseline.tagIds);
    return selectedTagIds.some((id) => !baselineSet.has(id));
  }, [
    type,
    title,
    url,
    content,
    summary,
    pinned,
    columnId,
    baselineColumnId,
    selectedTagIds,
    savedBaseline,
  ]);

  const handleRequestClose = useCallback(() => {
    if (saving || deleting) {
      return;
    }
    if (isDirty && !window.confirm(t('editor.dirtyConfirm'))) {
      return;
    }
    onClose();
  }, [isDirty, saving, deleting, onClose, t]);

  useEffect(() => {
    if (activeTab !== 'details') {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (!saving && !deleting) {
          formRef.current?.requestSubmit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeTab, saving, deleting]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync default column if columns arrive after mount (e.g. ?quickAdd=1)
  useEffect(() => {
    if (!columnId && columns[0]) {
      setColumnId(columns[0].id);
    }
  }, [columnId, columns]);

  const loadRevisions = useCallback(async () => {
    if (mode !== 'edit' || !item) {
      return;
    }
    const reqId = revReqIdRef.current + 1;
    revReqIdRef.current = reqId;
    setRevisionsLoading(true);
    try {
      const list = await fetchItemRevisions(item.id);
      if (!mountedRef.current || revReqIdRef.current !== reqId) {
        return;
      }
      setRevisions(list);
      setSelectedRevisionId((prev) =>
        prev && list.some((r) => r.id === prev) ? prev : (list[0]?.id ?? null)
      );
    } catch (err) {
      if (mountedRef.current && revReqIdRef.current === reqId) {
        pushToast(getErrorMessage(err, 'error.loadHistory', t), 'error');
      }
    } finally {
      if (mountedRef.current && revReqIdRef.current === reqId) {
        setRevisionsLoading(false);
      }
    }
  }, [mode, item, pushToast, t]);

  useEffect(() => {
    if (activeTab === 'history' && mode === 'edit' && item) {
      void loadRevisions();
    }
  }, [activeTab, mode, item, loadRevisions]);

  const toggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
  };

  const handleCreateInlineTag = async () => {
    const trimmed = newTagName.trim();
    if (!trimmed) {
      return;
    }
    setCreatingTag(true);
    try {
      const created = await createTag({ name: trimmed, color: newTagColor });
      await onTagsChanged();
      if (!mountedRef.current) {
        return;
      }
      setSelectedTagIds((prev) =>
        prev.includes(created.id) ? prev : [...prev, created.id]
      );
      setNewTagName('');
      setShowNewTag(false);
      pushToast(t('toast.tagCreated', { name: created.name }), 'success');
    } catch (err) {
      if (mountedRef.current) {
        pushToast(getErrorMessage(err, 'error.createTag', t), 'error');
      }
    } finally {
      if (mountedRef.current) {
        setCreatingTag(false);
      }
    }
  };

  const handleSmartPaste = (
    field: 'url' | 'content',
    e: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const raw = e.clipboardData.getData('text');
    const trimmed = raw.trim();
    if (!trimmed) {
      return;
    }

    const looksLikeHttpUrl = /^https?:\/\/\S+$/i.test(trimmed);
    if (looksLikeHttpUrl) {
      const sanitized = trySanitizeUrl(trimmed);
      if (sanitized.ok) {
        if (field === 'content' && mode === 'create' && type !== 'bookmark') {
          e.preventDefault();
          setType('bookmark');
          setUrl(sanitized.url);
          setFormError(null);
          pushToast(t('toast.urlCleanedBookmark'), 'info');
          return;
        }
        if (field === 'url') {
          e.preventDefault();
          setUrl(sanitized.url);
          setFormError(null);
          if (sanitized.url !== trimmed) {
            pushToast(t('toast.urlTrackingStripped'), 'info');
          }
          return;
        }
      }
    }

    if (field === 'content' && /\{\{[^{}]+\}\}/.test(raw) && type !== 'prompt') {
      setType('prompt');
      pushToast(t('toast.varsDetectedPrompt'), 'info');
    }
  };

  const runAiAction = async (action: AiActionName) => {
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();

    if ((action === 'tags' || action === 'summarize') && !trimmedTitle) {
      pushToast(t('toast.aiNeedTitle'), 'info');
      return;
    }
    if (
      (action === 'variablize' || action === 'tighten') &&
      !trimmedContent
    ) {
      pushToast(t('toast.aiNeedContent'), 'info');
      return;
    }

    const reqId = aiReqIdRef.current + 1;
    aiReqIdRef.current = reqId;
    setAiBusyAction(action);
    setAiPreview(null);

    try {
      if (action === 'tags') {
        const res = await aiSuggestTags({
          title: trimmedTitle,
          content: trimmedContent,
          url: type === 'bookmark' ? url.trim() || null : null,
        });
        if (!mountedRef.current || aiReqIdRef.current !== reqId) return;
        if (!res.ok) {
          pushToast(formatAiError(res.code, res.message), 'error');
          return;
        }
        setAiPreview({
          action: 'tags',
          model: res.model,
          tags: res.data.tags,
        });
      } else if (action === 'summarize') {
        const res = await aiSummarize({
          title: trimmedTitle,
          content: trimmedContent,
          url: type === 'bookmark' ? url.trim() || null : null,
        });
        if (!mountedRef.current || aiReqIdRef.current !== reqId) return;
        if (!res.ok) {
          pushToast(formatAiError(res.code, res.message), 'error');
          return;
        }
        setAiPreview({
          action: 'summarize',
          model: res.model,
          summary: res.data.summary,
        });
      } else if (action === 'variablize') {
        const res = await aiVariablize({
          title: trimmedTitle || undefined,
          content: trimmedContent,
        });
        if (!mountedRef.current || aiReqIdRef.current !== reqId) return;
        if (!res.ok) {
          pushToast(formatAiError(res.code, res.message), 'error');
          return;
        }
        setAiPreview({
          action: 'variablize',
          model: res.model,
          content: res.data.content,
          variables: res.data.variables,
        });
      } else {
        const res = await aiTighten({
          title: trimmedTitle || undefined,
          content: trimmedContent,
        });
        if (!mountedRef.current || aiReqIdRef.current !== reqId) return;
        if (!res.ok) {
          pushToast(formatAiError(res.code, res.message), 'error');
          return;
        }
        setAiPreview({
          action: 'tighten',
          model: res.model,
          content: res.data.content,
        });
      }
    } catch (err) {
      if (mountedRef.current && aiReqIdRef.current === reqId) {
        pushToast(getErrorMessage(err, 'error.aiRequest', t), 'error');
      }
    } finally {
      if (mountedRef.current && aiReqIdRef.current === reqId) {
        setAiBusyAction(null);
      }
    }
  };

  const handleApplyAiPreview = async () => {
    if (!aiPreview) {
      return;
    }

    if (aiPreview.action === 'summarize') {
      setSummary(aiPreview.summary);
      setAiPreview(null);
      pushToast(t('toast.aiSummaryApplied'), 'success');
      return;
    }

    if (aiPreview.action === 'variablize') {
      setContent(aiPreview.content);
      setType('prompt');
      setAiPreview(null);
      pushToast(t('toast.aiVarsApplied'), 'success');
      return;
    }

    if (aiPreview.action === 'tighten') {
      setContent(aiPreview.content);
      setAiPreview(null);
      pushToast(t('toast.aiTightenApplied'), 'success');
      return;
    }

    // Auto-Tag: match existing tags case-insensitively and create missing ones
    setApplyingAi(true);
    try {
      const nextIds = new Set(selectedTagIds);
      const existingByLower = new Map<string, TagWithCount>();
      for (const existing of tags) {
        existingByLower.set(existing.name.toLowerCase(), existing);
      }

      let createdAny = false;
      for (const rawName of aiPreview.tags) {
        const cleanName = rawName.trim();
        if (!cleanName) continue;
        const matched = existingByLower.get(cleanName.toLowerCase());
        if (matched) {
          nextIds.add(matched.id);
        } else {
          const colorIdx =
            (existingByLower.size + nextIds.size) % TAG_COLOR_PRESETS.length;
          const created = await createTag({
            name: cleanName,
            color: TAG_COLOR_PRESETS[colorIdx] ?? '#6366f1',
          });
          nextIds.add(created.id);
          createdAny = true;
        }
      }

      if (createdAny) {
        await onTagsChanged();
      }
      if (!mountedRef.current) return;
      setSelectedTagIds([...nextIds]);
      setAiPreview(null);
      pushToast(t('toast.aiTagsApplied'), 'success');
    } catch (err) {
      if (mountedRef.current) {
        pushToast(getErrorMessage(err, 'error.applyAiTags', t), 'error');
      }
    } finally {
      if (mountedRef.current) {
        setApplyingAi(false);
      }
    }
  };

  const handleRestoreRevision = async (rev: ItemRevision) => {
    if (mode !== 'edit' || !item) {
      return;
    }
    setRestoringRevId(rev.id);
    try {
      const restored = await restoreItemRevision(item.id, rev.id);
      if (!mountedRef.current) return;
      setTitle(restored.title);
      setContent(restored.content);
      setSavedBaseline((prev) => ({
        ...prev,
        title: restored.title,
        content: restored.content,
      }));
      setActiveTab('details');
      await onSaved(restored);
      await loadRevisions();
      pushToast(t('toast.revisionRestored'), 'success');
    } catch (err) {
      if (mountedRef.current) {
        pushToast(getErrorMessage(err, 'error.restoreRevision', t), 'error');
      }
    } finally {
      if (mountedRef.current) {
        setRestoringRevId(null);
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError(t('error.titleRequired'));
      titleInputRef.current?.focus();
      return;
    }

    if (!columnId) {
      setFormError(t('error.columnRequired'));
      return;
    }

    let finalUrl: string | null = null;
    if (type === 'bookmark') {
      const sanitized = trySanitizeUrl(url);
      if (!sanitized.ok) {
        setFormError(t('error.invalidUrl'));
        return;
      }
      finalUrl = sanitized.url;
    }

    const trimmedSummary = summary.trim();
    setSaving(true);
    try {
      const saved =
        mode === 'create'
          ? await createItem({
              type,
              title: trimmedTitle,
              content,
              url: finalUrl,
              summary: trimmedSummary.length > 0 ? trimmedSummary : null,
              column_id: columnId,
              pinned,
              tagIds: selectedTagIds,
            })
          : await updateItem(item!.id, {
              type,
              title: trimmedTitle,
              content,
              url: finalUrl,
              summary: trimmedSummary.length > 0 ? trimmedSummary : null,
              column_id: columnId,
              pinned,
              tagIds: selectedTagIds,
            });

      await onSaved(saved);
      pushToast(
        mode === 'create'
          ? t('toast.cardCreated', { title: saved.title })
          : t('toast.cardSaved', { title: saved.title }),
        'success'
      );
      onClose();
    } catch (err) {
      if (mountedRef.current) {
        const msg = getErrorMessage(err, 'error.saveCard', t);
        setFormError(msg);
        pushToast(msg, 'error');
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  const handleDelete = async () => {
    if (mode !== 'edit' || !item) {
      return;
    }
    setDeleting(true);
    try {
      await deleteItem(item.id);
      await onDeleted(item.id);
      pushToast(t('toast.cardDeleted', { title: item.title }), 'info');
      onClose();
    } catch (err) {
      if (mountedRef.current) {
        pushToast(getErrorMessage(err, 'error.deleteCard', t), 'error');
      }
    } finally {
      if (mountedRef.current) {
        setDeleting(false);
      }
    }
  };

  const selectedRevision =
    revisions.find((r) => r.id === selectedRevisionId) ?? revisions[0] ?? null;
  const aiEnabled = settings?.ai_enabled === true;

  const headerExtra =
    mode === 'edit' ? (
      <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-100/70 p-0.5 dark:border-zinc-800 dark:bg-[#161920]">
        <button
          type="button"
          onClick={() => setActiveTab('details')}
          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            activeTab === 'details'
              ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          {t('editor.tabDetails')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            activeTab === 'history'
              ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          <History className="h-3 w-3" />
          {t('editor.tabHistory')}
        </button>
      </div>
    ) : null;

  const footer =
    activeTab === 'details' ? (
      <>
        <div className="flex items-center gap-2">
          {mode === 'edit' && item && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t('common.delete')}
            </button>
          )}
          {mode === 'edit' && item && confirmDelete && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-3 w-3 animate-spin" />}
                {t('common.confirmDelete')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg px-2 py-1.5 text-xs text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                {t('common.cancel')}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            form="item-editor-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-indigo-500 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {mode === 'create'
                ? t('editor.createSubmit')
                : t('editor.saveSubmit')}
            </span>
            <kbd className="hidden rounded bg-indigo-500/70 px-1.5 py-0.5 font-mono text-[10px] text-indigo-100 sm:inline">
              Ctrl+Enter
            </kbd>
          </button>
        </div>
      </>
    ) : (
      <div className="ml-auto">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
        >
          {t('common.close')}
        </button>
      </div>
    );

  return (
    <ModalShell
      title={
        mode === 'create'
          ? t('editor.titleCreate')
          : t('editor.titleEdit', { title: item?.title ?? '' })
      }
      subtitle={
        mode === 'create'
          ? t('editor.subtitleCreate')
          : t('editor.subtitleEdit')
      }
      headerExtra={headerExtra}
      footer={footer}
      maxWidthClass="max-w-2xl"
      initialFocusRef={titleInputRef}
      onClose={handleRequestClose}
    >
      {activeTab === 'history' && mode === 'edit' ? (
        <div className="space-y-3">
          {revisionsLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('editor.historyLoading')}
            </div>
          ) : revisions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 p-8 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              {t('editor.historyEmpty')}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {plural('plural.revision', revisions.length)}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <div className="space-y-1.5 sm:col-span-2">
                  {revisions.map((rev) => {
                    const selected = selectedRevision?.id === rev.id;
                    return (
                      <button
                        key={rev.id}
                        type="button"
                        onClick={() => setSelectedRevisionId(rev.id)}
                        className={`w-full rounded-xl border p-2.5 text-left transition-colors ${
                          selected
                            ? 'border-indigo-500/60 bg-indigo-500/10 dark:border-indigo-400/50 dark:bg-indigo-500/15'
                            : 'border-zinc-200 bg-zinc-50/70 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-[#101319] dark:hover:bg-zinc-800/60'
                        }`}
                      >
                        <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          {formatDate(rev.created_at)}
                        </div>
                        <div className="mt-0.5 truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {rev.title}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                          {rev.content || t('common.empty')}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-[#101319] sm:col-span-3">
                  {selectedRevision && (
                    <>
                      <div className="flex items-start justify-between gap-2 border-b border-zinc-200/80 pb-2 dark:border-zinc-800">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {selectedRevision.title}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {formatDate(selectedRevision.created_at)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={restoringRevId === selectedRevision.id}
                          onClick={() =>
                            void handleRestoreRevision(selectedRevision)
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
                        >
                          {restoringRevId === selectedRevision.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          {t('common.restore')}
                        </button>
                      </div>
                      <pre className="mt-2.5 max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                        {selectedRevision.content || t('common.empty')}
                      </pre>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <form
          ref={formRef}
          id="item-editor-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
        >
          {formError && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-200">
              {formError}
            </div>
          )}

          {/* Type + Column + Pin */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label={t('editor.cardTypeAria')}
              className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-100/70 p-0.5 dark:border-zinc-800 dark:bg-[#161920]"
            >
              {(
                [
                  { id: 'prompt', labelKey: 'type.prompt', Icon: Terminal },
                  { id: 'bookmark', labelKey: 'type.bookmark', Icon: Bookmark },
                  { id: 'note', labelKey: 'type.note', Icon: FileText },
                ] as const
              ).map(({ id, labelKey, Icon }) => {
                const active = type === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setType(id);
                      setFormError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t(labelKey)}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={columnId}
                onChange={(e) => setColumnId(e.target.value)}
                aria-label={t('editor.columnAria')}
                className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-200"
              >
                {columns.map((col) => (
                  <option key={col.id} value={col.id} className="dark:bg-zinc-900">
                    {columnTitle(col.title)}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setPinned((p) => !p)}
                aria-pressed={pinned}
                className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  pinned
                    ? 'border-amber-500/50 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#161920] dark:text-zinc-400 dark:hover:bg-zinc-800'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
                {pinned ? t('editor.pinned') : t('editor.pin')}
              </button>
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {t('editor.fieldTitle')}
            </label>
            <input
              ref={titleInputRef}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                type === 'bookmark'
                  ? t('editor.titlePlaceholderBookmark')
                  : type === 'prompt'
                    ? t('editor.titlePlaceholderPrompt')
                    : t('editor.titlePlaceholderNote')
              }
              maxLength={300}
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-base text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>

          {/* URL for bookmark */}
          {type === 'bookmark' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {t('editor.fieldUrl')}
              </label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onPaste={(e) => handleSmartPaste('url', e)}
                placeholder={t('editor.urlPlaceholder')}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-base text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100 dark:placeholder:text-zinc-500"
              />
            </div>
          )}

          {/* Content with Write | Preview */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {type === 'bookmark'
                  ? t('editor.fieldNotesOptional')
                  : t('editor.fieldContent')}
              </label>
              <div className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-100/70 p-0.5 dark:border-zinc-800 dark:bg-[#161920]">
                <button
                  type="button"
                  onClick={() => setContentTab('write')}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    contentTab === 'write'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {t('editor.tabWrite')}
                </button>
                <button
                  type="button"
                  onClick={() => setContentTab('preview')}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    contentTab === 'preview'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {t('editor.tabPreview')}
                </button>
              </div>
            </div>

            {contentTab === 'write' ? (
              <textarea
                rows={type === 'bookmark' ? 3 : 6}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                onPaste={(e) => handleSmartPaste('content', e)}
                placeholder={
                  type === 'prompt'
                    ? t('editor.contentPlaceholderPrompt')
                    : t('editor.contentPlaceholderOther')
                }
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-base leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100 dark:placeholder:text-zinc-500"
              />
            ) : (
              <div className="min-h-[120px] rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-[#101319]">
                <SafeMarkdown content={content} />
              </div>
            )}

            {type === 'prompt' && contentTab === 'write' && (
              <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                {t('editor.varsHintLabel')}{' '}
                <code className="font-mono">{'{{name}}'}</code>,{' '}
                <code className="font-mono">{'{{name=default}}'}</code>,{' '}
                <code className="font-mono">{'{{name|a|b}}'}</code>,{' '}
                <code className="font-mono">{'{{name:textarea}}'}</code>
              </p>
            )}
          </div>

          {/* Local AI Toolbar (only when ai_enabled === true) */}
          {aiEnabled && (
            <div className="space-y-2.5 rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3 dark:border-indigo-500/20 dark:bg-indigo-500/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {t('editor.aiToolbarLabel', {
                      model: settings?.ollama_model ?? '',
                    })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { action: 'tags', labelKey: 'editor.aiAction.tags' },
                      {
                        action: 'summarize',
                        labelKey: 'editor.aiAction.summarize',
                      },
                      {
                        action: 'variablize',
                        labelKey: 'editor.aiAction.variablize',
                      },
                      {
                        action: 'tighten',
                        labelKey: 'editor.aiAction.tighten',
                      },
                    ] as const
                  ).map(({ action, labelKey }) => {
                    const busy = aiBusyAction === action;
                    return (
                      <button
                        key={action}
                        type="button"
                        disabled={aiBusyAction !== null}
                        onClick={() => void runAiAction(action)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-400/30 dark:bg-[#14171d] dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                      >
                        {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                        {t(labelKey)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {aiPreview && (
                <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-[#14171d]">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>
                      {t('editor.aiPreviewHeader', {
                        action: t(`editor.aiAction.${aiPreview.action}`),
                        model: aiPreview.model,
                      })}
                    </span>
                  </div>

                  {aiPreview.action === 'tags' ? (
                    <div className="flex flex-wrap gap-1.5">
                      {aiPreview.tags.map((tagName) => (
                        <span
                          key={tagName}
                          className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300"
                        >
                          {tagName}
                        </span>
                      ))}
                    </div>
                  ) : aiPreview.action === 'summarize' ? (
                    <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                      {aiPreview.summary}
                    </p>
                  ) : (
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-50 p-2 font-mono text-xs text-zinc-800 dark:bg-[#101319] dark:text-zinc-200">
                      {aiPreview.content}
                    </pre>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAiPreview(null)}
                      className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      {t('common.discard')}
                    </button>
                    <button
                      type="button"
                      disabled={applyingAi}
                      onClick={() => void handleApplyAiPreview()}
                      className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
                    >
                      {applyingAi ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Check className="h-3 w-3" />
                      )}
                      {t('common.apply')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Summary */}
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {t('editor.fieldSummary')}
            </label>
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t('editor.summaryPlaceholder')}
              maxLength={2000}
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-base text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-xs dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>

          {/* Tags */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {t('editor.fieldTags')}
              </label>
              <button
                type="button"
                onClick={() => setShowNewTag((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
              >
                <Plus className="h-3 w-3" />
                {t('editor.newTag')}
              </button>
            </div>

            {showNewTag && (
              <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-[#101319]">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleCreateInlineTag();
                    }
                  }}
                  placeholder={t('editor.tagNamePlaceholder')}
                  maxLength={64}
                  className="h-7 min-w-[120px] flex-1 rounded-md border border-zinc-200 bg-white px-2 text-base text-zinc-900 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-zinc-700 dark:bg-[#14171d] dark:text-zinc-100"
                />
                <div className="flex items-center gap-1">
                  {TAG_COLOR_PRESETS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewTagColor(color)}
                      aria-label={t('editor.selectColorAria', { color })}
                      className={`h-4 w-4 rounded-full transition-transform ${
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
                  onClick={() => void handleCreateInlineTag()}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {creatingTag && <Loader2 className="h-3 w-3 animate-spin" />}
                  {t('common.add')}
                </button>
              </div>
            )}

            {tags.length === 0 ? (
              <p className="text-xs text-zinc-400 dark:text-zinc-500">
                {t('editor.noTagsHint')}
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const selected = selectedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      aria-pressed={selected}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-indigo-500/60 bg-indigo-500/12 text-indigo-700 dark:border-indigo-400/50 dark:bg-indigo-500/20 dark:text-indigo-200'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#101319] dark:text-zinc-400 dark:hover:border-zinc-700'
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
              </div>
            )}
          </div>
        </form>
      )}
    </ModalShell>
  );
}

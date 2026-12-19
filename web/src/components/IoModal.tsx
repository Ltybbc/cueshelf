import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  FileCode,
  FileJson,
  FileText,
  Loader2,
  Upload,
} from 'lucide-react';
import {
  ExportPayloadSchema,
  type ColumnWithCount,
  type ExportPayload,
  type JsonImportMode,
  type NetscapePreviewResult,
} from '../../../shared/schemas.js';
import {
  downloadExport,
  importJsonBackup,
  importNetscapeBookmarks,
  previewNetscapeImport,
} from '../api/client.js';
import type { ToastVariant } from '../hooks/useToasts.js';
import { getErrorMessage } from '../i18n/errors.js';
import { useI18n } from '../i18n/index.js';
import { ModalShell } from './ModalShell.js';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

interface IoModalProps {
  columns: ColumnWithCount[];
  onClose: () => void;
  onDataChanged: () => Promise<void> | void;
  pushToast: (message: string, variant?: ToastVariant) => void;
}

export function IoModal({
  columns,
  onClose,
  onDataChanged,
  pushToast,
}: IoModalProps) {
  const { t, plural, columnTitle } = useI18n();
  const [activeTab, setActiveTab] = useState<'import' | 'export'>('import');

  // Netscape HTML import
  const [netscapeFileName, setNetscapeFileName] = useState<string | null>(null);
  const [netscapeHtml, setNetscapeHtml] = useState<string | null>(null);
  const [netscapePreview, setNetscapePreview] =
    useState<NetscapePreviewResult | null>(null);
  const [netscapeColumnId, setNetscapeColumnId] = useState(
    columns[0]?.id ?? ''
  );
  const [netscapeLoading, setNetscapeLoading] = useState(false);
  const [netscapeImporting, setNetscapeImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  // JSON backup import
  const [jsonFileName, setJsonFileName] = useState<string | null>(null);
  const [jsonPayload, setJsonPayload] = useState<ExportPayload | null>(null);
  const [jsonMode, setJsonMode] = useState<JsonImportMode>('merge');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [jsonImporting, setJsonImporting] = useState(false);

  // Export
  const [exportingFormat, setExportingFormat] = useState<
    'json' | 'markdown' | 'db' | null
  >(null);

  const netscapeInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const processNetscapeFile = async (file: File) => {
    if (file.size > MAX_IMPORT_BYTES) {
      pushToast(t('error.fileTooLarge'), 'error');
      return;
    }
    setNetscapeLoading(true);
    try {
      const text = await file.text();
      const preview = await previewNetscapeImport(text);
      setNetscapeFileName(file.name);
      setNetscapeHtml(text);
      setNetscapePreview(preview);
      if (!netscapeColumnId && columns[0]) {
        setNetscapeColumnId(columns[0].id);
      }
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.parseNetscape', t), 'error');
    } finally {
      setNetscapeLoading(false);
    }
  };

  const handleNetscapeDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files[0];
    if (file) {
      void processNetscapeFile(file);
    }
  };

  const handleNetscapeConfirm = async () => {
    if (!netscapeHtml || !netscapeColumnId) {
      return;
    }
    setNetscapeImporting(true);
    try {
      const res = await importNetscapeBookmarks(netscapeHtml, netscapeColumnId);
      await onDataChanged();
      pushToast(
        t('toast.netscapeImported', {
          bookmarks: plural('plural.bookmark', res.importedCount),
          duplicates: plural('plural.duplicate', res.duplicateCount),
        }),
        'success'
      );
      setNetscapeFileName(null);
      setNetscapeHtml(null);
      setNetscapePreview(null);
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.importBookmarks', t), 'error');
    } finally {
      setNetscapeImporting(false);
    }
  };

  const handleJsonFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      pushToast(t('error.fileTooLarge'), 'error');
      return;
    }

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      const validated = ExportPayloadSchema.safeParse(parsed);
      if (!validated.success) {
        pushToast(t('error.invalidJsonBackup'), 'error');
        return;
      }
      setJsonFileName(file.name);
      setJsonPayload(validated.data);
      setConfirmReplace(false);
    } catch {
      pushToast(t('error.readJson'), 'error');
    }
  };

  const handleJsonImport = async () => {
    if (!jsonPayload) return;
    if (jsonMode === 'replace' && !confirmReplace) return;

    setJsonImporting(true);
    try {
      const res = await importJsonBackup({
        mode: jsonMode,
        data: jsonPayload,
      });
      await onDataChanged();
      pushToast(
        t('toast.jsonImported', {
          cards: plural('plural.card', res.importedItems),
          columns: plural('plural.column', res.importedColumns),
          mode:
            res.mode === 'replace'
              ? t('io.modeLabel.replace')
              : t('io.modeLabel.merge'),
        }),
        'success'
      );
      setJsonFileName(null);
      setJsonPayload(null);
      setConfirmReplace(false);
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.importJson', t), 'error');
    } finally {
      setJsonImporting(false);
    }
  };

  const handleExport = async (format: 'json' | 'markdown' | 'db') => {
    setExportingFormat(format);
    try {
      const filename = await downloadExport(format);
      pushToast(t('toast.downloaded', { filename }), 'success');
    } catch (err) {
      pushToast(getErrorMessage(err, 'error.exportFailed', t), 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  const headerExtra = (
    <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-100/70 p-0.5 dark:border-zinc-800 dark:bg-[#161920]">
      <button
        type="button"
        onClick={() => setActiveTab('import')}
        className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
          activeTab === 'import'
            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
        }`}
      >
        {t('io.tabImport')}
      </button>
      <button
        type="button"
        onClick={() => setActiveTab('export')}
        className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
          activeTab === 'export'
            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
        }`}
      >
        {t('io.tabExport')}
      </button>
    </div>
  );

  return (
    <ModalShell
      title={t('io.title')}
      subtitle={t('io.subtitle')}
      headerExtra={headerExtra}
      maxWidthClass="max-w-2xl"
      onClose={onClose}
    >
      {activeTab === 'import' ? (
        <div className="space-y-5">
          {/* Netscape HTML Importer */}
          <section className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCode className="h-4 w-4 text-indigo-500" />
                <div>
                  <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {t('io.netscapeTitle')}
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {t('io.netscapeDescBefore')}{' '}
                    <code className="font-mono">bookmarks.html</code>{' '}
                    {t('io.netscapeDescAfter')}
                  </p>
                </div>
              </div>
              <input
                ref={netscapeInputRef}
                type="file"
                accept=".html,.htm,text/html"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void processNetscapeFile(file);
                }}
                className="hidden"
              />
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleNetscapeDrop}
              className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center transition-colors ${
                dragActive
                  ? 'border-indigo-500 bg-indigo-500/10'
                  : 'border-zinc-300 bg-zinc-50/70 dark:border-zinc-700 dark:bg-[#101319]'
              }`}
            >
              {netscapeLoading ? (
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('io.netscapeParsing')}
                </div>
              ) : (
                <>
                  <Upload className="h-5 w-5 text-zinc-400" />
                  <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                    {netscapeFileName
                      ? t('io.netscapeSelected', { name: netscapeFileName })
                      : t('io.netscapeDropPrompt')}
                  </p>
                  <button
                    type="button"
                    onClick={() => netscapeInputRef.current?.click()}
                    className="mt-2 rounded-lg border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    {t('io.chooseHtml')}
                  </button>
                </>
              )}
            </div>

            {netscapePreview && (
              <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-[#101319]">
                <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                  <div className="rounded-lg bg-white p-2 dark:bg-[#14171d]">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {netscapePreview.totalFound}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {t('io.statFound')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-[#14171d]">
                    <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                      {netscapePreview.validCount}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {t('io.statReady')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-[#14171d]">
                    <div className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                      {netscapePreview.duplicateCount}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {t('io.statDuplicates')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-[#14171d]">
                    <div className="text-sm font-semibold text-zinc-500">
                      {netscapePreview.skippedInvalid}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {t('io.statInvalid')}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                    <span>{t('io.targetColumn')}</span>
                    <select
                      value={netscapeColumnId}
                      onChange={(e) => setNetscapeColumnId(e.target.value)}
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-800 dark:border-zinc-700 dark:bg-[#14171d] dark:text-zinc-200"
                    >
                      {columns.map((col) => (
                        <option key={col.id} value={col.id} className="dark:bg-zinc-900">
                          {columnTitle(col.title)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    disabled={
                      netscapeImporting ||
                      netscapePreview.validCount === 0 ||
                      !netscapeColumnId
                    }
                    onClick={() => void handleNetscapeConfirm()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {netscapeImporting && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {t('io.importBookmarksBtn', {
                      bookmarks: plural(
                        'plural.bookmark',
                        netscapePreview.validCount
                      ),
                    })}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* JSON Backup Importer */}
          <section className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileJson className="h-4 w-4 text-emerald-500" />
                <div>
                  <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {t('io.jsonTitle')}
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {t('io.jsonDesc')}
                  </p>
                </div>
              </div>
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleJsonFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="shrink-0 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                {t('io.chooseJson')}
              </button>
            </div>

            {jsonPayload && (
              <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-[#101319]">
                <div className="text-xs text-zinc-700 dark:text-zinc-300">
                  <span className="font-semibold">{jsonFileName}</span>:{' '}
                  {plural('plural.card', jsonPayload.items.length)},{' '}
                  {plural('plural.column', jsonPayload.columns.length)},{' '}
                  {plural('plural.tag', jsonPayload.tags.length)}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="json-import-mode"
                      checked={jsonMode === 'merge'}
                      onChange={() => {
                        setJsonMode('merge');
                        setConfirmReplace(false);
                      }}
                    />
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      {t('io.modeMerge')}
                    </span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="json-import-mode"
                      checked={jsonMode === 'replace'}
                      onChange={() => setJsonMode('replace')}
                    />
                    <span className="font-medium text-rose-600 dark:text-rose-400">
                      {t('io.modeReplace')}
                    </span>
                  </label>
                </div>

                {jsonMode === 'replace' && (
                  <div className="space-y-2 rounded-lg border border-rose-300 bg-rose-50 p-2.5 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-200">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{t('io.replaceWarning')}</span>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={confirmReplace}
                        onChange={(e) => setConfirmReplace(e.target.checked)}
                      />
                      <span>{t('io.replaceConfirm')}</span>
                    </label>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={
                      jsonImporting ||
                      (jsonMode === 'replace' && !confirmReplace)
                    }
                    onClick={() => void handleJsonImport()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    {jsonImporting && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {t('io.importJsonBtn')}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(
            [
              {
                format: 'json',
                titleKey: 'io.export.jsonTitle',
                descKey: 'io.export.jsonDesc',
                Icon: FileJson,
                accent: 'text-emerald-500',
              },
              {
                format: 'markdown',
                titleKey: 'io.export.markdownTitle',
                descKey: 'io.export.markdownDesc',
                Icon: FileText,
                accent: 'text-indigo-500',
              },
              {
                format: 'db',
                titleKey: 'io.export.dbTitle',
                descKey: 'io.export.dbDesc',
                Icon: Database,
                accent: 'text-amber-500',
              },
            ] as const
          ).map(({ format, titleKey, descKey, Icon, accent }) => {
            const busy = exportingFormat === format;
            return (
              <button
                key={format}
                type="button"
                disabled={exportingFormat !== null}
                onClick={() => void handleExport(format)}
                className="flex flex-col items-start justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 text-left transition-colors hover:border-indigo-400/60 hover:bg-white disabled:opacity-60 dark:border-zinc-800 dark:bg-[#101319] dark:hover:border-indigo-500/50 dark:hover:bg-[#161a22]"
              >
                <div className="space-y-2">
                  <Icon className={`h-5 w-5 ${accent}`} />
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {t(titleKey)}
                  </div>
                  <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    {t(descKey)}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {busy ? t('io.downloading') : t('io.download')}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
}

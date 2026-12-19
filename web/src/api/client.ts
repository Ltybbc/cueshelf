import { hc } from 'hono/client';
import type { AppType } from '../../../server/app.js';
import type {
  AiActionResult,
  AiSummarizeData,
  AiSummarizeRequest,
  AiTagsData,
  AiTagsRequest,
  AiTestResult,
  AiTightenData,
  AiTightenRequest,
  AiVariablizeData,
  AiVariablizeRequest,
  AppSettings,
  BulkAction,
  Column,
  ColumnWithCount,
  CreateColumnInput,
  CreateItemInput,
  CreateTagInput,
  Item,
  ItemRevision,
  ItemType,
  JsonImportRequest,
  JsonImportResult,
  NetscapeImportResult,
  NetscapePreviewResult,
  SortOption,
  Tag,
  TagWithCount,
  UpdateColumnInput,
  UpdateItemInput,
  UpdateSettingsInput,
  UpdateTagInput,
} from '../../../shared/schemas.js';

const rpc = hc<AppType>('/');

export class ApiError extends Error {
  readonly status: number;
  readonly isFallbackStatus: boolean;

  constructor(status: number, message: string, isFallbackStatus = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isFallbackStatus = isFallbackStatus;
  }
}

async function extractErrorMessage(
  res: Response
): Promise<{ message: string; isFallbackStatus: boolean }> {
  try {
    const data = (await res.json()) as {
      error?: unknown;
      message?: unknown;
      issues?: unknown;
    };
    if (Array.isArray(data.issues) && data.issues.length > 0) {
      const first = data.issues[0] as
        | { message?: unknown; path?: unknown }
        | undefined;
      if (
        first &&
        typeof first.message === 'string' &&
        first.message.trim().length > 0
      ) {
        const field =
          Array.isArray(first.path) && first.path.length > 0
            ? `${first.path.join('.')}: `
            : '';
        return { message: `${field}${first.message}`, isFallbackStatus: false };
      }
    }
    if (typeof data.error === 'string' && data.error.trim().length > 0) {
      return { message: data.error, isFallbackStatus: false };
    }
    if (typeof data.message === 'string' && data.message.trim().length > 0) {
      return { message: data.message, isFallbackStatus: false };
    }
  } catch {
    // Fall back to HTTP status when body is not JSON
  }
  return { message: `Request failed (${res.status})`, isFallbackStatus: true };
}

async function assertOk(res: Response): Promise<void> {
  if (!res.ok) {
    const { message, isFallbackStatus } = await extractErrorMessage(res);
    throw new ApiError(res.status, message, isFallbackStatus);
  }
}

export async function fetchColumns(): Promise<ColumnWithCount[]> {
  const res = await rpc.api.columns.$get();
  await assertOk(res);
  const data = (await res.json()) as { columns: ColumnWithCount[] };
  return data.columns;
}

export async function createColumn(input: CreateColumnInput): Promise<Column> {
  const res = await rpc.api.columns.$post({ json: input });
  await assertOk(res);
  const data = (await res.json()) as { column: Column };
  return data.column;
}

export async function updateColumn(
  id: string,
  input: UpdateColumnInput
): Promise<Column> {
  const res = await rpc.api.columns[':id'].$patch({
    param: { id },
    json: input,
  });
  await assertOk(res);
  const data = (await res.json()) as { column: Column };
  return data.column;
}

export async function deleteColumn(
  id: string,
  targetColumnId: string
): Promise<{ movedItems: number }> {
  const res = await rpc.api.columns[':id'].$delete({
    param: { id },
    query: { targetColumnId },
  });
  await assertOk(res);
  return (await res.json()) as { movedItems: number };
}

export interface FetchItemsParams {
  q?: string;
  type?: ItemType;
  tagIds?: string[];
  columnId?: string;
  sort?: SortOption;
  limit?: number;
}

export async function fetchItems(
  params: FetchItemsParams = {}
): Promise<Item[]> {
  const query: {
    q?: string;
    type?: ItemType;
    tagIds?: string;
    columnId?: string;
    sort?: SortOption;
    limit?: number;
  } = {};

  const trimmedQ = params.q?.trim();
  if (trimmedQ) {
    query.q = trimmedQ;
  }
  if (params.type) {
    query.type = params.type;
  }
  if (params.tagIds && params.tagIds.length > 0) {
    query.tagIds = params.tagIds.join(',');
  }
  if (params.columnId) {
    query.columnId = params.columnId;
  }
  if (params.sort) {
    query.sort = params.sort;
  }
  if (params.limit !== undefined) {
    query.limit = params.limit;
  }

  const res = await rpc.api.items.$get({ query });
  await assertOk(res);
  const data = (await res.json()) as { items: Item[] };
  return data.items;
}

export async function createItem(input: CreateItemInput): Promise<Item> {
  const res = await rpc.api.items.$post({ json: input });
  await assertOk(res);
  const data = (await res.json()) as { item: Item };
  return data.item;
}

export async function updateItem(
  id: string,
  input: UpdateItemInput
): Promise<Item> {
  const res = await rpc.api.items[':id'].$patch({
    param: { id },
    json: input,
  });
  await assertOk(res);
  const data = (await res.json()) as { item: Item };
  return data.item;
}

export async function deleteItem(id: string): Promise<{ deleted: true }> {
  const res = await rpc.api.items[':id'].$delete({
    param: { id },
  });
  await assertOk(res);
  return (await res.json()) as { deleted: true };
}

export async function trackItemUse(id: string): Promise<Item> {
  const res = await rpc.api.items[':id'].use.$post({
    param: { id },
  });
  await assertOk(res);
  const data = (await res.json()) as { item: Item };
  return data.item;
}

export async function executeBulkAction(action: BulkAction): Promise<unknown> {
  const res = await rpc.api.items.bulk.$post({ json: action });
  await assertOk(res);
  const data = (await res.json()) as { result: unknown };
  return data.result;
}

export async function fetchTags(): Promise<TagWithCount[]> {
  const res = await rpc.api.tags.$get();
  await assertOk(res);
  const data = (await res.json()) as { tags: TagWithCount[] };
  return data.tags;
}

export async function fetchSettings(): Promise<AppSettings> {
  const res = await rpc.api.settings.$get();
  await assertOk(res);
  const data = (await res.json()) as { settings: AppSettings };
  return data.settings;
}

export async function fetchItemRevisions(
  itemId: string
): Promise<ItemRevision[]> {
  const res = await rpc.api.items[':id'].revisions.$get({
    param: { id: itemId },
  });
  await assertOk(res);
  const data = (await res.json()) as { revisions: ItemRevision[] };
  return data.revisions;
}

export async function restoreItemRevision(
  itemId: string,
  revId: string
): Promise<Item> {
  const res = await rpc.api.items[':id'].revisions[':revId'].restore.$post({
    param: { id: itemId, revId },
  });
  await assertOk(res);
  const data = (await res.json()) as { item: Item };
  return data.item;
}

export async function createTag(input: CreateTagInput): Promise<Tag> {
  const res = await rpc.api.tags.$post({ json: input });
  await assertOk(res);
  const data = (await res.json()) as { tag: Tag };
  return data.tag;
}

export async function updateTag(
  id: string,
  input: UpdateTagInput
): Promise<Tag> {
  const res = await rpc.api.tags[':id'].$patch({
    param: { id },
    json: input,
  });
  await assertOk(res);
  const data = (await res.json()) as { tag: Tag };
  return data.tag;
}

export async function deleteTag(id: string): Promise<{ deleted: true }> {
  const res = await rpc.api.tags[':id'].$delete({
    param: { id },
  });
  await assertOk(res);
  return (await res.json()) as { deleted: true };
}

export async function updateSettings(
  input: UpdateSettingsInput
): Promise<AppSettings> {
  const res = await rpc.api.settings.$patch({ json: input });
  await assertOk(res);
  const data = (await res.json()) as { settings: AppSettings };
  return data.settings;
}

export async function previewNetscapeImport(
  html: string
): Promise<NetscapePreviewResult> {
  const res = await rpc.api.io.import.netscape.preview.$post({
    json: { html },
  });
  await assertOk(res);
  return (await res.json()) as NetscapePreviewResult;
}

export async function importNetscapeBookmarks(
  html: string,
  columnId: string
): Promise<NetscapeImportResult> {
  const res = await rpc.api.io.import.netscape.$post({
    json: { html, columnId },
  });
  await assertOk(res);
  return (await res.json()) as NetscapeImportResult;
}

export async function importJsonBackup(
  request: JsonImportRequest
): Promise<JsonImportResult> {
  const res = await rpc.api.io.import.json.$post({
    json: request,
  });
  await assertOk(res);
  return (await res.json()) as JsonImportResult;
}

const EXPORT_FALLBACK_FILENAMES: Record<'json' | 'markdown' | 'db', string> = {
  json: 'cueshelf-export.json',
  markdown: 'cueshelf-export.md',
  db: 'cueshelf-backup.db',
};

function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) {
    return null;
  }
  const match = /filename="([^"]+)"/i.exec(header);
  return match?.[1] ?? null;
}

export async function downloadExport(
  format: 'json' | 'markdown' | 'db'
): Promise<string> {
  const res = await fetch(`/api/io/export/${format}`);
  await assertOk(res);
  const blob = await res.blob();
  const filename =
    parseContentDispositionFilename(res.headers.get('Content-Disposition')) ??
    EXPORT_FALLBACK_FILENAMES[format];
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
  return filename;
}

export async function testOllamaConnection(
  ollamaUrl?: string
): Promise<AiTestResult> {
  const res = await fetch('/api/ai/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ollamaUrl ? { ollama_url: ollamaUrl } : {}),
  });
  await assertOk(res);
  return (await res.json()) as AiTestResult;
}

export async function aiSuggestTags(
  input: AiTagsRequest
): Promise<AiActionResult<AiTagsData>> {
  const res = await rpc.api.ai.tags.$post({ json: input });
  await assertOk(res);
  return (await res.json()) as AiActionResult<AiTagsData>;
}

export async function aiSummarize(
  input: AiSummarizeRequest
): Promise<AiActionResult<AiSummarizeData>> {
  const res = await rpc.api.ai.summarize.$post({ json: input });
  await assertOk(res);
  return (await res.json()) as AiActionResult<AiSummarizeData>;
}

export async function aiVariablize(
  input: AiVariablizeRequest
): Promise<AiActionResult<AiVariablizeData>> {
  const res = await rpc.api.ai.variablize.$post({ json: input });
  await assertOk(res);
  return (await res.json()) as AiActionResult<AiVariablizeData>;
}

export async function aiTighten(
  input: AiTightenRequest
): Promise<AiActionResult<AiTightenData>> {
  const res = await rpc.api.ai.tighten.$post({ json: input });
  await assertOk(res);
  return (await res.json()) as AiActionResult<AiTightenData>;
}

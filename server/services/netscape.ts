import type { DatabaseSync } from 'node:sqlite';
import type {
  NetscapeImportResult,
  NetscapePreviewItem,
  NetscapePreviewResult,
} from '../../shared/schemas.js';
import { trySanitizeUrl } from '../../shared/url-sanitizer.js';
import { withTransaction } from '../db/client.js';
import type { CueShelfRepo } from '../db/repo.js';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const TAG_TOKEN_RE =
  /<(\/?)(H3|A)(?:\s+([^>]*))?>([\s\S]*?)<\/\2>|<(\/?)(DL)\b[^>]*>/gi;

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    const lower = entity.toLowerCase();
    const named = NAMED_ENTITIES[lower];
    if (named !== undefined) {
      return named;
    }

    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return full;
    }

    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return full;
    }

    return full;
  });
}

function stripInnerTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

function normalizeLabel(raw: string): string {
  return decodeHtmlEntities(stripInnerTags(raw)).replace(/\s+/g, ' ').trim();
}

function extractAttribute(attrs: string, attrName: string): string | null {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` +
      '`' +
      `]+))`,
    'i'
  );
  const match = attrs.match(re);
  if (!match) {
    return null;
  }
  const value = match[1] ?? match[2] ?? match[3] ?? '';
  return decodeHtmlEntities(value).trim();
}

function parseAddDate(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

function dedupeTags(stack: Array<string | null>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of stack) {
    if (!entry) {
      continue;
    }
    const key = entry.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(entry);
    }
  }
  return result;
}

interface ParsedBookmark {
  title: string;
  url: string;
  tags: string[];
  addDate: string | null;
}

interface ParsedNetscapeOutput {
  validBookmarks: ParsedBookmark[];
  skippedInvalid: number;
}

function parseNetscapeHtml(html: string): ParsedNetscapeOutput {
  const folderStack: Array<string | null> = [];
  let pendingFolder: string | null = null;
  const validBookmarks: ParsedBookmark[] = [];
  let skippedInvalid = 0;

  TAG_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TAG_TOKEN_RE.exec(html)) !== null) {
    const pairedClosing = match[1];
    const pairedTag = match[2]?.toUpperCase();
    const pairedAttrs = match[3] ?? '';
    const pairedBody = match[4] ?? '';

    const standaloneClosing = match[5];
    const standaloneTag = match[6]?.toUpperCase();

    if (standaloneTag === 'DL') {
      if (standaloneClosing === '/') {
        if (folderStack.length > 0) {
          folderStack.pop();
        }
        pendingFolder = null;
      } else {
        folderStack.push(pendingFolder);
        pendingFolder = null;
      }
      continue;
    }

    if (!pairedTag || pairedClosing === '/') {
      continue;
    }

    if (pairedTag === 'H3') {
      const folderName = normalizeLabel(pairedBody).slice(0, 64);
      pendingFolder = folderName.length > 0 ? folderName : null;
      continue;
    }

    if (pairedTag === 'A') {
      const rawHref = extractAttribute(pairedAttrs, 'HREF');
      if (!rawHref) {
        skippedInvalid += 1;
        continue;
      }

      const sanitized = trySanitizeUrl(rawHref);
      if (!sanitized.ok) {
        skippedInvalid += 1;
        continue;
      }

      const rawTitle = normalizeLabel(pairedBody);
      const title = (rawTitle.length > 0 ? rawTitle : sanitized.url).slice(0, 300);
      const addDate = parseAddDate(extractAttribute(pairedAttrs, 'ADD_DATE'));
      const tags = dedupeTags(folderStack);

      validBookmarks.push({
        title,
        url: sanitized.url,
        tags,
        addDate,
      });
    }
  }

  return {
    validBookmarks,
    skippedInvalid,
  };
}

export function previewNetscapeBookmarks(
  repo: CueShelfRepo,
  html: string
): NetscapePreviewResult {
  const existingUrls = repo.listAllBookmarkUrls();
  const seenInFile = new Set<string>();
  const { validBookmarks, skippedInvalid } = parseNetscapeHtml(html);

  const items: NetscapePreviewItem[] = [];
  let validCount = 0;
  let duplicateCount = 0;

  for (const bookmark of validBookmarks) {
    const isDuplicate =
      existingUrls.has(bookmark.url) || seenInFile.has(bookmark.url);
    if (isDuplicate) {
      duplicateCount += 1;
    } else {
      seenInFile.add(bookmark.url);
      validCount += 1;
    }
    items.push({
      title: bookmark.title,
      url: bookmark.url,
      tags: bookmark.tags,
      isDuplicate,
      addDate: bookmark.addDate,
    });
  }

  return {
    totalFound: validCount + duplicateCount + skippedInvalid,
    validCount,
    duplicateCount,
    skippedInvalid,
    items,
  };
}

export function importNetscapeBookmarks(
  db: DatabaseSync,
  repo: CueShelfRepo,
  html: string,
  columnId: string
): NetscapeImportResult {
  const column = repo.getColumn(columnId);
  if (!column) {
    throw new Error(`Column not found: ${columnId}`);
  }

  const preview = previewNetscapeBookmarks(repo, html);

  let importedCount = 0;
  let createdTags = 0;

  withTransaction(db, () => {
    for (const item of preview.items) {
      if (item.isDuplicate) {
        continue;
      }

      const tagIds: string[] = [];
      for (const tagName of item.tags) {
        const res = repo.getOrCreateTag(tagName);
        if (res.created) {
          createdTags += 1;
        }
        tagIds.push(res.tag.id);
      }

      repo.createItem({
        type: 'bookmark',
        title: item.title.slice(0, 300),
        content: '',
        url: item.url,
        column_id: columnId,
        tagIds,
      });
      importedCount += 1;
    }
  });

  return {
    totalFound: preview.totalFound,
    importedCount,
    duplicateCount: preview.duplicateCount,
    skippedInvalid: preview.skippedInvalid,
    createdTags,
  };
}

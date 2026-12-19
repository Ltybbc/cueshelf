import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  ExportPayloadSchema,
  type ExportPayload,
  type JsonImportMode,
  type JsonImportResult,
} from '../../shared/schemas.js';
import { isSafeUrl, sanitizeUrl } from '../../shared/url-sanitizer.js';
import { withTransaction } from '../db/client.js';
import type { CueShelfRepo } from '../db/repo.js';

export function exportJson(repo: CueShelfRepo): ExportPayload {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    columns: repo.listColumns(),
    tags: repo.listTags(),
    items: repo.listAllItems(),
    revisions: repo.listAllRevisions(),
    settings: repo.getAllRawSettings(),
  };
}

export function importJson(
  db: DatabaseSync,
  repo: CueShelfRepo,
  rawData: unknown,
  mode: JsonImportMode
): JsonImportResult {
  const payload = ExportPayloadSchema.parse(rawData);

  // Pre-validate and sanitize all item URLs before touching the database.
  const sanitizedUrls = new Map<string, string | null>();
  for (const item of payload.items) {
    const cleanUrl =
      item.url !== null && item.url !== undefined ? sanitizeUrl(item.url) : null;
    if (item.type === 'bookmark' && !cleanUrl) {
      throw new Error(
        `Bookmark item "${item.title}" (${item.id}) requires a valid http: or https: URL`
      );
    }
    sanitizedUrls.set(item.id, cleanUrl);
  }

  let importedColumns = 0;
  let importedTags = 0;
  let importedItems = 0;
  let skippedItems = 0;

  withTransaction(db, () => {
    if (mode === 'replace') {
      if (payload.columns.length === 0) {
        throw new Error('Cannot replace database with 0 columns');
      }

      db.prepare('DELETE FROM items_fts').run();
      db.prepare('DELETE FROM item_tags').run();
      db.prepare('DELETE FROM item_revisions').run();
      db.prepare('DELETE FROM items').run();
      db.prepare('DELETE FROM tags').run();
      db.prepare('DELETE FROM columns').run();

      const insertCol = db.prepare(
        `INSERT INTO columns (id, title, position, color, collapsed, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const sortedCols = [...payload.columns].sort(
        (a, b) => a.position - b.position
      );
      for (let i = 0; i < sortedCols.length; i += 1) {
        const col = sortedCols[i];
        if (!col) {
          continue;
        }
        insertCol.run(
          col.id,
          col.title,
          i,
          col.color,
          col.collapsed ? 1 : 0,
          col.created_at
        );
        importedColumns += 1;
      }

      const insertTag = db.prepare(
        `INSERT INTO tags (id, name, color, created_at)
         VALUES (?, ?, ?, ?)`
      );
      const validTagIds = new Set<string>();
      for (const tag of payload.tags) {
        insertTag.run(tag.id, tag.name, tag.color, tag.created_at);
        validTagIds.add(tag.id);
        importedTags += 1;
      }

      const validColIds = new Set(sortedCols.map((c) => c.id));
      const insertItem = db.prepare(
        `INSERT INTO items (
          id, type, title, content, url, summary, column_id, position,
          pinned, use_count, last_used_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertItemTag = db.prepare(
        'INSERT OR IGNORE INTO item_tags (item_id, tag_id) VALUES (?, ?)'
      );
      const insertedItemIds = new Set<string>();

      for (const item of payload.items) {
        if (!validColIds.has(item.column_id)) {
          throw new Error(
            `Item "${item.id}" references missing column "${item.column_id}"`
          );
        }
        const cleanUrl = sanitizedUrls.get(item.id) ?? null;
        insertItem.run(
          item.id,
          item.type,
          item.title,
          item.content,
          cleanUrl,
          item.summary,
          item.column_id,
          item.position,
          item.pinned ? 1 : 0,
          item.use_count,
          item.last_used_at,
          item.created_at,
          item.updated_at
        );
        insertedItemIds.add(item.id);
        importedItems += 1;

        for (const tag of item.tags) {
          if (!validTagIds.has(tag.id)) {
            const existingByName = repo.findTagByName(tag.name);
            if (existingByName) {
              insertItemTag.run(item.id, existingByName.id);
              continue;
            }
            insertTag.run(tag.id, tag.name, tag.color, tag.created_at);
            validTagIds.add(tag.id);
            importedTags += 1;
          }
          insertItemTag.run(item.id, tag.id);
        }
      }

      const insertRev = db.prepare(
        `INSERT INTO item_revisions (id, item_id, title, content, created_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const rev of payload.revisions) {
        if (insertedItemIds.has(rev.item_id)) {
          insertRev.run(
            rev.id,
            rev.item_id,
            rev.title,
            rev.content,
            rev.created_at
          );
        }
      }

      if (payload.settings) {
        for (const [key, value] of Object.entries(payload.settings)) {
          if (key === 'ollama_url' && !isSafeUrl(value)) {
            continue;
          }
          repo.setRawSetting(key, value);
        }
      }

      repo.rebuildAllFts();
      return;
    }

    // mode === 'merge'
    const existingCols = repo.listColumns();
    const existingColIds = new Set(existingCols.map((c) => c.id));
    let nextColPos = existingCols.length;

    const insertCol = db.prepare(
      `INSERT INTO columns (id, title, position, color, collapsed, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const col of [...payload.columns].sort(
      (a, b) => a.position - b.position
    )) {
      if (existingColIds.has(col.id)) {
        continue;
      }
      insertCol.run(
        col.id,
        col.title,
        nextColPos,
        col.color,
        col.collapsed ? 1 : 0,
        col.created_at
      );
      existingColIds.add(col.id);
      nextColPos += 1;
      importedColumns += 1;
    }

    const tagIdMap = new Map<string, string>();
    const insertTag = db.prepare(
      `INSERT INTO tags (id, name, color, created_at)
       VALUES (?, ?, ?, ?)`
    );
    for (const tag of payload.tags) {
      const byId = repo.getTag(tag.id);
      if (byId) {
        tagIdMap.set(tag.id, byId.id);
        continue;
      }
      const byName = repo.findTagByName(tag.name);
      if (byName) {
        tagIdMap.set(tag.id, byName.id);
        continue;
      }
      insertTag.run(tag.id, tag.name, tag.color, tag.created_at);
      tagIdMap.set(tag.id, tag.id);
      importedTags += 1;
    }

    const existsItemStmt = db.prepare('SELECT 1 FROM items WHERE id = ?');
    const maxPosStmt = db.prepare(
      'SELECT COALESCE(MAX(position), -1) AS max_pos FROM items WHERE column_id = ?'
    );
    const insertItem = db.prepare(
      `INSERT INTO items (
        id, type, title, content, url, summary, column_id, position,
        pinned, use_count, last_used_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertItemTag = db.prepare(
      'INSERT OR IGNORE INTO item_tags (item_id, tag_id) VALUES (?, ?)'
    );

    const colNextPos = new Map<string, number>();
    const newlyInsertedItemIds = new Set<string>();

    for (const item of payload.items) {
      if (existsItemStmt.get(item.id)) {
        skippedItems += 1;
        continue;
      }
      if (!existingColIds.has(item.column_id)) {
        throw new Error(
          `Item "${item.id}" references missing column "${item.column_id}"`
        );
      }

      let pos = colNextPos.get(item.column_id);
      if (pos === undefined) {
        const row = maxPosStmt.get(item.column_id) as unknown as {
          max_pos: number;
        };
        pos = row.max_pos + 1;
      }
      colNextPos.set(item.column_id, pos + 1);

      const cleanUrl = sanitizedUrls.get(item.id) ?? null;
      insertItem.run(
        item.id,
        item.type,
        item.title,
        item.content,
        cleanUrl,
        item.summary,
        item.column_id,
        pos,
        item.pinned ? 1 : 0,
        item.use_count,
        item.last_used_at,
        item.created_at,
        item.updated_at
      );
      newlyInsertedItemIds.add(item.id);
      importedItems += 1;

      for (const tag of item.tags) {
        let targetTagId = tagIdMap.get(tag.id);
        if (!targetTagId) {
          const existingByName = repo.findTagByName(tag.name);
          if (existingByName) {
            targetTagId = existingByName.id;
          } else {
            insertTag.run(tag.id, tag.name, tag.color, tag.created_at);
            targetTagId = tag.id;
            importedTags += 1;
          }
          tagIdMap.set(tag.id, targetTagId);
        }
        insertItemTag.run(item.id, targetTagId);
      }
    }

    const existsRevStmt = db.prepare('SELECT 1 FROM item_revisions WHERE id = ?');
    const insertRev = db.prepare(
      `INSERT INTO item_revisions (id, item_id, title, content, created_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const rev of payload.revisions) {
      if (newlyInsertedItemIds.has(rev.item_id) && !existsRevStmt.get(rev.id)) {
        insertRev.run(
          rev.id,
          rev.item_id,
          rev.title,
          rev.content,
          rev.created_at
        );
      }
    }

    repo.rebuildAllFts();
  });

  return {
    mode,
    importedColumns,
    importedTags,
    importedItems,
    skippedItems,
  };
}

function makeFence(text: string): string {
  let maxRun = 2;
  const matches = text.match(/`+/g);
  if (matches) {
    for (const run of matches) {
      if (run.length > maxRun) {
        maxRun = run.length;
      }
    }
  }
  return '`'.repeat(maxRun + 1);
}

export function exportMarkdown(repo: CueShelfRepo): string {
  const columns = repo.listColumns();
  const lines: string[] = [
    '# CueShelf Export',
    '',
    `Exported at: ${new Date().toISOString()}`,
    '',
  ];

  for (const col of columns) {
    lines.push(`## ${col.title}`, '');
    const items = repo.searchItems({ columnId: col.id, sort: 'position' });
    if (items.length === 0) {
      lines.push('_Empty_', '');
      continue;
    }

    for (const item of items) {
      const pinPrefix = item.pinned ? '[Pinned] ' : '';
      lines.push(`### ${pinPrefix}${item.title} (${item.type})`, '');

      if (item.tags.length > 0) {
        lines.push(`- **Tags:** ${item.tags.map((t) => `#${t.name}`).join(' ')}`);
      }
      if (item.url) {
        lines.push(`- **URL:** ${item.url}`);
      }
      if (item.summary) {
        lines.push(`- **Summary:** ${item.summary}`);
      }
      if (item.tags.length > 0 || item.url || item.summary) {
        lines.push('');
      }

      if (item.content.trim().length > 0) {
        if (item.type === 'prompt') {
          const fence = makeFence(item.content);
          lines.push(`${fence}text`, item.content, fence, '');
        } else {
          lines.push(item.content, '');
        }
      }
    }
  }

  return lines.join('\n');
}

export function createHotDbBackup(db: DatabaseSync): Buffer {
  const tmpPath = path.join(
    os.tmpdir(),
    `cueshelf-backup-${crypto.randomUUID()}.db`
  );
  fs.rmSync(tmpPath, { force: true });

  try {
    const escapedPath = tmpPath.replaceAll("'", "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);
    return fs.readFileSync(tmpPath);
  } finally {
    try {
      fs.unlinkSync(tmpPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

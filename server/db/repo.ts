import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  BulkActionSchema,
  CreateColumnInputSchema,
  CreateItemInputSchema,
  CreateTagInputSchema,
  SearchQuerySchema,
  UpdateColumnInputSchema,
  UpdateItemInputSchema,
  UpdateSettingsInputSchema,
  UpdateTagInputSchema,
  type AppSettings,
  type BulkAction,
  type Column,
  type ColumnWithCount,
  type CreateColumnInput,
  type CreateItemInput,
  type CreateTagInput,
  type Item,
  type ItemRevision,
  type ItemType,
  type SearchQuery,
  type Tag,
  type TagWithCount,
  type UpdateColumnInput,
  type UpdateItemInput,
  type UpdateSettingsInput,
  type UpdateTagInput,
} from '../../shared/schemas.js';
import { isSafeUrl, sanitizeUrl } from '../../shared/url-sanitizer.js';
import { withTransaction } from './client.js';

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
export const DEFAULT_OLLAMA_MODEL = 'qwen2.5:3b';

const MAX_REVISIONS_PER_ITEM = 10;
const FTS_TOKEN_RE = /[\p{L}\p{N}]+/gu;

interface ColumnRow {
  id: string;
  title: string;
  position: number;
  color: string | null;
  collapsed: number;
  created_at: string;
}

interface TagRow {
  id: string;
  name: string;
  color: string | null;
  created_at: string;
}

interface ItemRow {
  id: string;
  type: ItemType;
  title: string;
  content: string;
  url: string | null;
  summary: string | null;
  column_id: string;
  position: number;
  pinned: number;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RevisionRow {
  id: string;
  item_id: string;
  title: string;
  content: string;
  created_at: string;
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function mapColumn(row: ColumnRow): Column {
  return {
    id: row.id,
    title: row.title,
    position: row.position,
    color: row.color,
    collapsed: row.collapsed !== 0,
    created_at: row.created_at,
  };
}

function mapTag(row: TagRow): Tag {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    created_at: row.created_at,
  };
}

function mapItem(row: ItemRow, tags: Tag[]): Item {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    content: row.content,
    url: row.url,
    summary: row.summary,
    column_id: row.column_id,
    position: row.position,
    pinned: row.pinned !== 0,
    use_count: row.use_count,
    last_used_at: row.last_used_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    tags,
  };
}

/**
 * Escapes arbitrary user input into a safe FTS5 prefix-matching query.
 * Returns null if the query contains no searchable alphanumeric/Unicode tokens.
 */
export function buildFtsQuery(raw: string): string | null {
  const tokens = raw.match(FTS_TOKEN_RE);
  if (!tokens || tokens.length === 0) {
    return null;
  }
  return tokens.map((token) => `"${token.replaceAll('"', '""')}"*`).join(' ');
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export class CueShelfRepo {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  getDb(): DatabaseSync {
    return this.db;
  }

  // ---------------------------------------------------------------------------
  // Columns
  // ---------------------------------------------------------------------------

  listColumns(): Column[] {
    const rows = this.db
      .prepare('SELECT * FROM columns ORDER BY position ASC, created_at ASC')
      .all() as unknown as ColumnRow[];
    return rows.map(mapColumn);
  }

  listColumnsWithCounts(): ColumnWithCount[] {
    const rows = this.db
      .prepare(
        `SELECT c.*, COUNT(i.id) AS item_count
         FROM columns c
         LEFT JOIN items i ON i.column_id = c.id
         GROUP BY c.id
         ORDER BY c.position ASC, c.created_at ASC`
      )
      .all() as unknown as Array<ColumnRow & { item_count: number }>;
    return rows.map((row) => ({
      ...mapColumn(row),
      item_count: Number(row.item_count),
    }));
  }

  getColumn(id: string): Column | null {
    const row = this.db
      .prepare('SELECT * FROM columns WHERE id = ?')
      .get(id) as unknown as ColumnRow | undefined;
    return row ? mapColumn(row) : null;
  }

  createColumn(input: CreateColumnInput): Column {
    const parsed = CreateColumnInputSchema.parse(input);
    const id = parsed.id ?? makeId('col');
    const now = new Date().toISOString();

    return withTransaction(this.db, () => {
      const columns = this.listColumns();
      const targetPos = Math.min(
        parsed.position ?? columns.length,
        columns.length
      );

      if (targetPos < columns.length) {
        this.db
          .prepare(
            'UPDATE columns SET position = position + 1 WHERE position >= ?'
          )
          .run(targetPos);
      }

      this.db
        .prepare(
          `INSERT INTO columns (id, title, position, color, collapsed, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          parsed.title,
          targetPos,
          parsed.color ?? null,
          parsed.collapsed ? 1 : 0,
          now
        );

      const created = this.getColumn(id);
      if (!created) {
        throw new Error(`Failed to read created column ${id}`);
      }
      return created;
    });
  }

  updateColumn(id: string, input: UpdateColumnInput): Column {
    const parsed = UpdateColumnInputSchema.parse(input);

    return withTransaction(this.db, () => {
      const existing = this.getColumn(id);
      if (!existing) {
        throw new Error(`Column not found: ${id}`);
      }

      const nextTitle = parsed.title ?? existing.title;
      const nextColor =
        parsed.color !== undefined ? parsed.color : existing.color;
      const nextCollapsed =
        parsed.collapsed !== undefined ? parsed.collapsed : existing.collapsed;

      this.db
        .prepare(
          'UPDATE columns SET title = ?, color = ?, collapsed = ? WHERE id = ?'
        )
        .run(nextTitle, nextColor, nextCollapsed ? 1 : 0, id);

      if (parsed.position !== undefined && parsed.position !== existing.position) {
        this.reorderColumn(id, parsed.position);
      }

      const updated = this.getColumn(id);
      if (!updated) {
        throw new Error(`Column disappeared: ${id}`);
      }
      return updated;
    });
  }

  private reorderColumn(id: string, requestedPos: number): void {
    const all = this.listColumns();
    const idx = all.findIndex((c) => c.id === id);
    if (idx === -1) {
      return;
    }
    const [moving] = all.splice(idx, 1);
    if (!moving) {
      return;
    }
    const clampedPos = Math.max(0, Math.min(requestedPos, all.length));
    all.splice(clampedPos, 0, moving);

    const stmt = this.db.prepare('UPDATE columns SET position = ? WHERE id = ?');
    for (let i = 0; i < all.length; i += 1) {
      const col = all[i];
      if (col) {
        stmt.run(i, col.id);
      }
    }
  }

  deleteColumn(id: string, targetColumnId: string): { movedItems: number } {
    return withTransaction(this.db, () => {
      const columns = this.listColumns();
      if (columns.length <= 1) {
        throw new Error('Cannot delete the last remaining column');
      }

      const source = columns.find((c) => c.id === id);
      if (!source) {
        throw new Error(`Column not found: ${id}`);
      }

      if (id === targetColumnId) {
        throw new Error('Target column must be different from deleted column');
      }

      const target = columns.find((c) => c.id === targetColumnId);
      if (!target) {
        throw new Error(`Target column not found: ${targetColumnId}`);
      }

      const maxRow = this.db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS max_pos FROM items WHERE column_id = ?'
        )
        .get(targetColumnId) as unknown as { max_pos: number };
      let nextPos = maxRow.max_pos + 1;

      const itemsToMove = this.db
        .prepare(
          'SELECT id FROM items WHERE column_id = ? ORDER BY position ASC, created_at ASC'
        )
        .all(id) as unknown as Array<{ id: string }>;

      const now = new Date().toISOString();
      const moveStmt = this.db.prepare(
        'UPDATE items SET column_id = ?, position = ?, updated_at = ? WHERE id = ?'
      );
      for (const item of itemsToMove) {
        moveStmt.run(targetColumnId, nextPos, now, item.id);
        nextPos += 1;
      }

      this.db.prepare('DELETE FROM columns WHERE id = ?').run(id);

      const remaining = this.listColumns();
      const posStmt = this.db.prepare(
        'UPDATE columns SET position = ? WHERE id = ?'
      );
      for (let i = 0; i < remaining.length; i += 1) {
        const col = remaining[i];
        if (col) {
          posStmt.run(i, col.id);
        }
      }

      return { movedItems: itemsToMove.length };
    });
  }

  // ---------------------------------------------------------------------------
  // Tags
  // ---------------------------------------------------------------------------

  listTags(): Tag[] {
    const rows = this.db
      .prepare('SELECT * FROM tags ORDER BY name COLLATE NOCASE ASC')
      .all() as unknown as TagRow[];
    return rows.map(mapTag);
  }

  listTagsWithCounts(): TagWithCount[] {
    const rows = this.db
      .prepare(
        `SELECT t.*, COUNT(it.item_id) AS item_count
         FROM tags t
         LEFT JOIN item_tags it ON it.tag_id = t.id
         GROUP BY t.id
         ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all() as unknown as Array<TagRow & { item_count: number }>;
    return rows.map((row) => ({
      ...mapTag(row),
      item_count: Number(row.item_count),
    }));
  }

  findTagByName(name: string): Tag | null {
    const row = this.db
      .prepare('SELECT * FROM tags WHERE name = ? COLLATE NOCASE')
      .get(name.trim()) as unknown as TagRow | undefined;
    return row ? mapTag(row) : null;
  }

  getOrCreateTag(
    name: string,
    color?: string | null
  ): { tag: Tag; created: boolean } {
    const trimmed = name.trim().slice(0, 64);
    const existing = this.findTagByName(trimmed);
    if (existing) {
      return { tag: existing, created: false };
    }
    const tag = this.createTag({
      name: trimmed,
      color: color ?? null,
    });
    return { tag, created: true };
  }

  getTag(id: string): Tag | null {
    const row = this.db
      .prepare('SELECT * FROM tags WHERE id = ?')
      .get(id) as unknown as TagRow | undefined;
    return row ? mapTag(row) : null;
  }

  createTag(input: CreateTagInput): Tag {
    const parsed = CreateTagInputSchema.parse(input);
    const id = parsed.id ?? makeId('tag');
    const now = new Date().toISOString();

    return withTransaction(this.db, () => {
      this.db
        .prepare(
          'INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)'
        )
        .run(id, parsed.name, parsed.color ?? null, now);

      const created = this.getTag(id);
      if (!created) {
        throw new Error(`Failed to read created tag ${id}`);
      }
      return created;
    });
  }

  updateTag(id: string, input: UpdateTagInput): Tag {
    const parsed = UpdateTagInputSchema.parse(input);

    return withTransaction(this.db, () => {
      const existing = this.getTag(id);
      if (!existing) {
        throw new Error(`Tag not found: ${id}`);
      }

      const nextName = parsed.name ?? existing.name;
      const nextColor =
        parsed.color !== undefined ? parsed.color : existing.color;

      this.db
        .prepare('UPDATE tags SET name = ?, color = ? WHERE id = ?')
        .run(nextName, nextColor, id);

      if (nextName !== existing.name) {
        const affected = this.db
          .prepare('SELECT item_id FROM item_tags WHERE tag_id = ?')
          .all(id) as unknown as Array<{ item_id: string }>;
        for (const row of affected) {
          this.syncItemFts(row.item_id);
        }
      }

      const updated = this.getTag(id);
      if (!updated) {
        throw new Error(`Tag disappeared: ${id}`);
      }
      return updated;
    });
  }

  deleteTag(id: string): boolean {
    return withTransaction(this.db, () => {
      const existing = this.getTag(id);
      if (!existing) {
        return false;
      }

      const affected = this.db
        .prepare('SELECT item_id FROM item_tags WHERE tag_id = ?')
        .all(id) as unknown as Array<{ item_id: string }>;

      this.db.prepare('DELETE FROM tags WHERE id = ?').run(id);

      for (const row of affected) {
        this.syncItemFts(row.item_id);
      }

      return true;
    });
  }

  // ---------------------------------------------------------------------------
  // Items
  // ---------------------------------------------------------------------------

  getItem(id: string): Item | null {
    const row = this.db
      .prepare('SELECT * FROM items WHERE id = ?')
      .get(id) as unknown as ItemRow | undefined;
    if (!row) {
      return null;
    }
    const tags = this.getTagsForItem(id);
    return mapItem(row, tags);
  }

  createItem(input: CreateItemInput): Item {
    const parsed = CreateItemInputSchema.parse(input);
    const id = parsed.id ?? makeId('item');
    const now = new Date().toISOString();

    const cleanUrl =
      parsed.url !== undefined && parsed.url !== null
        ? sanitizeUrl(parsed.url)
        : null;

    if (parsed.type === 'bookmark' && !cleanUrl) {
      throw new Error('Bookmark items require a valid http: or https: URL');
    }

    return withTransaction(this.db, () => {
      const col = this.getColumn(parsed.column_id);
      if (!col) {
        throw new Error(`Column not found: ${parsed.column_id}`);
      }

      const existingCols = this.db
        .prepare(
          'SELECT id, pinned FROM items WHERE column_id = ? ORDER BY pinned DESC, position ASC, created_at ASC'
        )
        .all(parsed.column_id) as unknown as Array<{
        id: string;
        pinned: number;
      }>;
      const isPinned = Boolean(parsed.pinned);
      const pinnedCount = existingCols.filter((r) => r.pinned !== 0).length;
      const minPos = isPinned ? 0 : pinnedCount;
      const maxPos = isPinned ? pinnedCount : existingCols.length;
      const defaultPos = maxPos;
      const targetPos =
        parsed.position !== undefined
          ? Math.max(minPos, Math.min(parsed.position, maxPos))
          : defaultPos;

      if (targetPos < existingCols.length) {
        this.db
          .prepare(
            'UPDATE items SET position = position + 1 WHERE column_id = ? AND position >= ?'
          )
          .run(parsed.column_id, targetPos);
      }

      this.db
        .prepare(
          `INSERT INTO items (
            id, type, title, content, url, summary, column_id, position,
            pinned, use_count, last_used_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`
        )
        .run(
          id,
          parsed.type,
          parsed.title,
          parsed.content,
          cleanUrl,
          parsed.summary ?? null,
          parsed.column_id,
          targetPos,
          parsed.pinned ? 1 : 0,
          now,
          now
        );

      if (parsed.tagIds && parsed.tagIds.length > 0) {
        this.replaceItemTags(id, parsed.tagIds);
      }

      this.syncItemFts(id);

      const created = this.getItem(id);
      if (!created) {
        throw new Error(`Failed to read created item ${id}`);
      }
      return created;
    });
  }

  updateItem(id: string, input: UpdateItemInput): Item {
    const parsed = UpdateItemInputSchema.parse(input);

    return withTransaction(this.db, () => {
      const existing = this.getItem(id);
      if (!existing) {
        throw new Error(`Item not found: ${id}`);
      }

      const nextType = parsed.type ?? existing.type;
      const nextTitle = parsed.title ?? existing.title;
      const nextContent =
        parsed.content !== undefined ? parsed.content : existing.content;
      const nextSummary =
        parsed.summary !== undefined ? parsed.summary : existing.summary;
      const nextPinned =
        parsed.pinned !== undefined ? parsed.pinned : existing.pinned;
      const nextColumnId = parsed.column_id ?? existing.column_id;

      let nextUrl = existing.url;
      if (parsed.url !== undefined) {
        nextUrl = parsed.url === null ? null : sanitizeUrl(parsed.url);
      }

      if (nextType === 'bookmark' && !nextUrl) {
        throw new Error('Bookmark items require a valid http: or https: URL');
      }

      if (nextColumnId !== existing.column_id && !this.getColumn(nextColumnId)) {
        throw new Error(`Column not found: ${nextColumnId}`);
      }

      if (nextTitle !== existing.title || nextContent !== existing.content) {
        this.saveRevision(id, existing.title, existing.content);
      }

      const now = new Date().toISOString();
      const crossColumn = nextColumnId !== existing.column_id;
      const pinChanged = nextPinned !== existing.pinned;
      const posRequested = parsed.position !== undefined;

      if (crossColumn || pinChanged || posRequested) {
        const others = this.db
          .prepare(
            'SELECT id, pinned FROM items WHERE column_id = ? AND id != ? ORDER BY pinned DESC, position ASC, created_at ASC'
          )
          .all(nextColumnId, id) as unknown as Array<{
          id: string;
          pinned: number;
        }>;

        const pinnedCount = others.filter((r) => r.pinned !== 0).length;
        const minPos = nextPinned ? 0 : pinnedCount;
        const maxPos = nextPinned ? pinnedCount : others.length;

        let requestedPos: number;
        if (posRequested) {
          requestedPos = parsed.position!;
        } else if (crossColumn) {
          requestedPos = maxPos;
        } else if (pinChanged) {
          requestedPos = nextPinned ? maxPos : minPos;
        } else {
          requestedPos = existing.position;
        }

        const insertIdx = Math.max(minPos, Math.min(requestedPos, maxPos));

        this.db
          .prepare(
            `UPDATE items
             SET type = ?, title = ?, content = ?, url = ?, summary = ?,
                 column_id = ?, position = ?, pinned = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            nextType,
            nextTitle,
            nextContent,
            nextUrl,
            nextSummary,
            nextColumnId,
            insertIdx,
            nextPinned ? 1 : 0,
            now,
            id
          );

        const orderedIds = others.map((r) => r.id);
        orderedIds.splice(insertIdx, 0, id);
        const posStmt = this.db.prepare(
          'UPDATE items SET position = ? WHERE id = ?'
        );
        for (let i = 0; i < orderedIds.length; i += 1) {
          const orderedId = orderedIds[i];
          if (orderedId) {
            posStmt.run(i, orderedId);
          }
        }

        if (crossColumn) {
          this.reindexColumnItems(existing.column_id);
        }
      } else {
        this.db
          .prepare(
            `UPDATE items
             SET type = ?, title = ?, content = ?, url = ?, summary = ?,
                 column_id = ?, position = ?, pinned = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            nextType,
            nextTitle,
            nextContent,
            nextUrl,
            nextSummary,
            nextColumnId,
            existing.position,
            nextPinned ? 1 : 0,
            now,
            id
          );
      }

      if (parsed.tagIds !== undefined) {
        this.replaceItemTags(id, parsed.tagIds);
      }

      this.syncItemFts(id);

      const updated = this.getItem(id);
      if (!updated) {
        throw new Error(`Item disappeared: ${id}`);
      }
      return updated;
    });
  }

  deleteItem(id: string): boolean {
    return withTransaction(this.db, () => {
      const existing = this.db
        .prepare('SELECT rowid, id, column_id FROM items WHERE id = ?')
        .get(id) as unknown as
        | { rowid: number | bigint; id: string; column_id: string }
        | undefined;

      if (!existing) {
        return false;
      }

      this.db
        .prepare('DELETE FROM items_fts WHERE rowid = ?')
        .run(existing.rowid);
      this.db.prepare('DELETE FROM items WHERE id = ?').run(id);
      this.reindexColumnItems(existing.column_id);

      return true;
    });
  }

  setItemTags(itemId: string, tagIds: string[]): Item {
    return withTransaction(this.db, () => {
      const existing = this.getItem(itemId);
      if (!existing) {
        throw new Error(`Item not found: ${itemId}`);
      }

      this.replaceItemTags(itemId, tagIds);
      this.syncItemFts(itemId);

      const updated = this.getItem(itemId);
      if (!updated) {
        throw new Error(`Item disappeared: ${itemId}`);
      }
      return updated;
    });
  }

  // ---------------------------------------------------------------------------
  // Revisions
  // ---------------------------------------------------------------------------

  listRevisions(itemId: string): ItemRevision[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM item_revisions
         WHERE item_id = ?
         ORDER BY created_at DESC, rowid DESC`
      )
      .all(itemId) as unknown as RevisionRow[];
    return rows;
  }

  restoreRevision(itemId: string, revisionId: string): Item {
    return withTransaction(this.db, () => {
      const existing = this.getItem(itemId);
      if (!existing) {
        throw new Error(`Item not found: ${itemId}`);
      }

      const revision = this.db
        .prepare('SELECT * FROM item_revisions WHERE id = ? AND item_id = ?')
        .get(revisionId, itemId) as unknown as RevisionRow | undefined;
      if (!revision) {
        throw new Error(
          `Revision ${revisionId} not found for item ${itemId}`
        );
      }

      if (
        existing.title !== revision.title ||
        existing.content !== revision.content
      ) {
        this.saveRevision(itemId, existing.title, existing.content);
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          'UPDATE items SET title = ?, content = ?, updated_at = ? WHERE id = ?'
        )
        .run(revision.title, revision.content, now, itemId);

      this.syncItemFts(itemId);

      const restored = this.getItem(itemId);
      if (!restored) {
        throw new Error(`Item disappeared: ${itemId}`);
      }
      return restored;
    });
  }

  private saveRevision(itemId: string, title: string, content: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO item_revisions (id, item_id, title, content, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(makeId('rev'), itemId, title, content, now);

    this.db
      .prepare(
        `DELETE FROM item_revisions
         WHERE item_id = ?
           AND id NOT IN (
             SELECT id FROM item_revisions
             WHERE item_id = ?
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?
           )`
      )
      .run(itemId, itemId, MAX_REVISIONS_PER_ITEM);
  }

  // ---------------------------------------------------------------------------
  // Usage & Bulk operations
  // ---------------------------------------------------------------------------

  trackUsage(itemId: string): Item {
    return withTransaction(this.db, () => {
      const now = new Date().toISOString();
      const result = this.db
        .prepare(
          `UPDATE items
           SET use_count = use_count + 1,
               last_used_at = ?
           WHERE id = ?`
        )
        .run(now, itemId);

      if (Number(result.changes) === 0) {
        throw new Error(`Item not found: ${itemId}`);
      }

      const updated = this.getItem(itemId);
      if (!updated) {
        throw new Error(`Item disappeared: ${itemId}`);
      }
      return updated;
    });
  }

  bulkMove(itemIds: string[], targetColumnId: string): { movedCount: number } {
    const uniqueIds = [...new Set(itemIds)];
    if (uniqueIds.length === 0) {
      return { movedCount: 0 };
    }

    return withTransaction(this.db, () => {
      const target = this.getColumn(targetColumnId);
      if (!target) {
        throw new Error(`Target column not found: ${targetColumnId}`);
      }

      const maxRow = this.db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS max_pos FROM items WHERE column_id = ?'
        )
        .get(targetColumnId) as unknown as { max_pos: number };
      let nextPos = maxRow.max_pos + 1;

      const now = new Date().toISOString();
      const selectStmt = this.db.prepare('SELECT id, column_id FROM items WHERE id = ?');
      const moveStmt = this.db.prepare(
        'UPDATE items SET column_id = ?, position = ?, updated_at = ? WHERE id = ?'
      );

      let movedCount = 0;
      const affectedColumns = new Set<string>();

      for (const itemId of uniqueIds) {
        const row = selectStmt.get(itemId) as unknown as
          | { id: string; column_id: string }
          | undefined;
        if (!row) {
          throw new Error(`Item not found: ${itemId}`);
        }
        if (row.column_id !== targetColumnId) {
          affectedColumns.add(row.column_id);
          moveStmt.run(targetColumnId, nextPos, now, itemId);
          nextPos += 1;
          movedCount += 1;
        }
      }

      for (const colId of affectedColumns) {
        this.reindexColumnItems(colId);
      }

      return { movedCount };
    });
  }

  bulkAddTag(itemIds: string[], tagId: string): { updatedCount: number } {
    const uniqueIds = [...new Set(itemIds)];
    if (uniqueIds.length === 0) {
      return { updatedCount: 0 };
    }

    return withTransaction(this.db, () => {
      const tag = this.getTag(tagId);
      if (!tag) {
        throw new Error(`Tag not found: ${tagId}`);
      }

      const existsStmt = this.db.prepare('SELECT 1 FROM items WHERE id = ?');
      const insertStmt = this.db.prepare(
        'INSERT OR IGNORE INTO item_tags (item_id, tag_id) VALUES (?, ?)'
      );

      let updatedCount = 0;
      for (const itemId of uniqueIds) {
        if (!existsStmt.get(itemId)) {
          throw new Error(`Item not found: ${itemId}`);
        }
        const info = insertStmt.run(itemId, tagId);
        if (Number(info.changes) > 0) {
          this.syncItemFts(itemId);
          updatedCount += 1;
        }
      }

      return { updatedCount };
    });
  }

  bulkDelete(itemIds: string[]): { deletedCount: number } {
    const uniqueIds = [...new Set(itemIds)];
    if (uniqueIds.length === 0) {
      return { deletedCount: 0 };
    }

    return withTransaction(this.db, () => {
      const getStmt = this.db.prepare(
        'SELECT rowid, id, column_id FROM items WHERE id = ?'
      );
      const delFtsStmt = this.db.prepare(
        'DELETE FROM items_fts WHERE rowid = ?'
      );
      const delItemStmt = this.db.prepare('DELETE FROM items WHERE id = ?');

      let deletedCount = 0;
      const affectedColumns = new Set<string>();

      for (const itemId of uniqueIds) {
        const row = getStmt.get(itemId) as unknown as
          | { rowid: number | bigint; id: string; column_id: string }
          | undefined;
        if (!row) {
          continue;
        }
        affectedColumns.add(row.column_id);
        delFtsStmt.run(row.rowid);
        const info = delItemStmt.run(itemId);
        deletedCount += Number(info.changes);
      }

      for (const colId of affectedColumns) {
        this.reindexColumnItems(colId);
      }

      return { deletedCount };
    });
  }

  executeBulkAction(action: BulkAction): Record<string, number> {
    const parsed = BulkActionSchema.parse(action);
    switch (parsed.action) {
      case 'move':
        return this.bulkMove(parsed.itemIds, parsed.targetColumnId);
      case 'add_tag':
        return this.bulkAddTag(parsed.itemIds, parsed.tagId);
      case 'delete':
        return this.bulkDelete(parsed.itemIds);
    }
  }

  // ---------------------------------------------------------------------------
  // Search
  // ---------------------------------------------------------------------------

  searchItems(query: SearchQuery = {}): Item[] {
    const parsed = SearchQuerySchema.parse(query);
    const trimmedQ = parsed.q?.trim() ?? '';
    const ftsQuery = trimmedQ.length > 0 ? buildFtsQuery(trimmedQ) : null;

    const baseWhere: string[] = [];
    const baseParams: Array<string | number> = [];

    if (parsed.type !== undefined) {
      baseWhere.push('i.type = ?');
      baseParams.push(parsed.type);
    }

    if (parsed.columnId !== undefined) {
      baseWhere.push('i.column_id = ?');
      baseParams.push(parsed.columnId);
    }

    if (parsed.tagIds && parsed.tagIds.length > 0) {
      const uniqueTagIds = [...new Set(parsed.tagIds)];
      const placeholders = uniqueTagIds.map(() => '?').join(', ');
      baseWhere.push(
        `i.id IN (
          SELECT it.item_id
          FROM item_tags it
          WHERE it.tag_id IN (${placeholders})
          GROUP BY it.item_id
          HAVING COUNT(DISTINCT it.tag_id) = ?
        )`
      );
      baseParams.push(...uniqueTagIds, uniqueTagIds.length);
    }

    const buildLimitClause = (targetParams: Array<string | number>): string => {
      if (parsed.limit !== undefined) {
        let clause = 'LIMIT ?';
        targetParams.push(parsed.limit);
        if (parsed.offset !== undefined) {
          clause += ' OFFSET ?';
          targetParams.push(parsed.offset);
        }
        return clause;
      }
      if (parsed.offset !== undefined) {
        targetParams.push(parsed.offset);
        return 'LIMIT -1 OFFSET ?';
      }
      return '';
    };

    const buildOrderSql = (useFtsRank: boolean): string => {
      if (parsed.sort === 'updated') {
        return 'ORDER BY i.updated_at DESC, i.created_at DESC';
      }
      if (parsed.sort === 'most_used') {
        return 'ORDER BY i.use_count DESC, COALESCE(i.last_used_at, i.updated_at) DESC';
      }
      if (useFtsRank) {
        return 'ORDER BY bm25(items_fts, 0.0, 10.0, 4.0, 3.0, 1.0, 6.0) ASC, i.pinned DESC, i.position ASC';
      }
      return 'ORDER BY i.pinned DESC, i.position ASC, i.created_at ASC';
    };

    let rows: ItemRow[] = [];

    if (trimmedQ.length === 0) {
      const params = [...baseParams];
      const whereSql =
        baseWhere.length > 0 ? `WHERE ${baseWhere.join(' AND ')}` : '';
      const orderSql = buildOrderSql(false);
      const limitSql = buildLimitClause(params);
      const sql = `SELECT i.* FROM items i ${whereSql} ${orderSql} ${limitSql}`;
      rows = this.db.prepare(sql).all(...params) as unknown as ItemRow[];
    } else {
      if (ftsQuery !== null) {
        const ftsWhere = ['items_fts MATCH ?', ...baseWhere];
        const ftsParams: Array<string | number> = [ftsQuery, ...baseParams];
        const whereSql = `WHERE ${ftsWhere.join(' AND ')}`;
        const orderSql = buildOrderSql(true);
        const limitSql = buildLimitClause(ftsParams);
        const sql = `SELECT i.* FROM items_fts INNER JOIN items i ON i.rowid = items_fts.rowid ${whereSql} ${orderSql} ${limitSql}`;
        rows = this.db.prepare(sql).all(...ftsParams) as unknown as ItemRow[];
      }

      if (rows.length === 0) {
        const terms = trimmedQ.split(/\s+/).filter((t) => t.length > 0);
        const likeWhere = [...baseWhere];
        const likeParams: Array<string | number> = [...baseParams];

        for (const term of terms) {
          const pattern = `%${escapeLikePattern(term)}%`;
          likeWhere.push(
            `(
              i.title LIKE ? ESCAPE '\\'
              OR i.content LIKE ? ESCAPE '\\'
              OR COALESCE(i.summary, '') LIKE ? ESCAPE '\\'
              OR COALESCE(i.url, '') LIKE ? ESCAPE '\\'
            )`
          );
          likeParams.push(pattern, pattern, pattern, pattern);
        }

        const whereSql =
          likeWhere.length > 0 ? `WHERE ${likeWhere.join(' AND ')}` : '';
        const orderSql = buildOrderSql(false);
        const limitSql = buildLimitClause(likeParams);
        const sql = `SELECT i.* FROM items i ${whereSql} ${orderSql} ${limitSql}`;
        rows = this.db.prepare(sql).all(...likeParams) as unknown as ItemRow[];
      }
    }

    if (rows.length === 0) {
      return [];
    }

    const tagsByItem = this.getTagsForItems(rows.map((r) => r.id));
    return rows.map((row) => mapItem(row, tagsByItem.get(row.id) ?? []));
  }

  // ---------------------------------------------------------------------------
  // Export / Import & Settings helpers
  // ---------------------------------------------------------------------------

  listAllBookmarkUrls(): Set<string> {
    const rows = this.db
      .prepare('SELECT url FROM items WHERE url IS NOT NULL')
      .all() as unknown as Array<{ url: string }>;
    return new Set(rows.map((r) => r.url));
  }

  listAllItems(): Item[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM items ORDER BY column_id ASC, position ASC, created_at ASC'
      )
      .all() as unknown as ItemRow[];
    if (rows.length === 0) {
      return [];
    }
    const tagsByItem = this.getTagsForItems(rows.map((r) => r.id));
    return rows.map((row) => mapItem(row, tagsByItem.get(row.id) ?? []));
  }

  listAllRevisions(): ItemRevision[] {
    return this.db
      .prepare('SELECT * FROM item_revisions ORDER BY created_at ASC, rowid ASC')
      .all() as unknown as RevisionRow[];
  }

  rebuildAllFts(): void {
    withTransaction(this.db, () => {
      this.db.prepare('DELETE FROM items_fts').run();
      this.db
        .prepare(
          `INSERT INTO items_fts (rowid, item_id, title, content, summary, url, tags)
           SELECT
             i.rowid,
             i.id,
             i.title,
             i.content,
             COALESCE(i.summary, ''),
             COALESCE(i.url, ''),
             COALESCE(
               (
                 SELECT GROUP_CONCAT(t.name, ' ')
                 FROM item_tags it
                 INNER JOIN tags t ON t.id = it.tag_id
                 WHERE it.item_id = i.id
               ),
               ''
             )
           FROM items i`
        )
        .run();
    });
  }

  getRawSetting(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(key) as unknown as { value: string } | undefined;
    return row ? row.value : null;
  }

  getAllRawSettings(): Record<string, string> {
    const rows = this.db
      .prepare('SELECT key, value FROM settings ORDER BY key ASC')
      .all() as unknown as Array<{ key: string; value: string }>;
    const result: Record<string, string> = {};
    for (const row of rows) {
      result[row.key] = row.value;
    }
    return result;
  }

  setRawSetting(key: string, value: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`
      )
      .run(key, value, now);
  }

  getAppSettings(): AppSettings {
    const aiEnabledRaw = this.getRawSetting('ai_enabled');
    const savedUrl = this.getRawSetting('ollama_url');
    const envUrl = process.env['OLLAMA_BASE_URL'];
    const savedModel = this.getRawSetting('ollama_model');

    let ollamaUrl = DEFAULT_OLLAMA_URL;
    if (savedUrl && isSafeUrl(savedUrl)) {
      ollamaUrl = savedUrl;
    } else if (envUrl && isSafeUrl(envUrl)) {
      ollamaUrl = envUrl;
    }

    const ollamaModel =
      savedModel && savedModel.trim().length > 0
        ? savedModel.trim()
        : DEFAULT_OLLAMA_MODEL;

    return {
      ai_enabled: aiEnabledRaw === 'true',
      ollama_url: ollamaUrl,
      ollama_model: ollamaModel,
    };
  }

  updateAppSettings(input: UpdateSettingsInput): AppSettings {
    const parsed = UpdateSettingsInputSchema.parse(input);
    return withTransaction(this.db, () => {
      if (parsed.ai_enabled !== undefined) {
        this.setRawSetting('ai_enabled', parsed.ai_enabled ? 'true' : 'false');
      }
      if (parsed.ollama_url !== undefined) {
        this.setRawSetting('ollama_url', parsed.ollama_url.replace(/\/+$/, ''));
      }
      if (parsed.ollama_model !== undefined) {
        this.setRawSetting('ollama_model', parsed.ollama_model);
      }
      return this.getAppSettings();
    });
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  private reindexColumnItems(columnId: string): void {
    const rows = this.db
      .prepare(
        'SELECT id FROM items WHERE column_id = ? ORDER BY pinned DESC, position ASC, created_at ASC'
      )
      .all(columnId) as unknown as Array<{ id: string }>;

    const stmt = this.db.prepare('UPDATE items SET position = ? WHERE id = ?');
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (row) {
        stmt.run(i, row.id);
      }
    }
  }

  private replaceItemTags(itemId: string, tagIds: string[]): void {
    this.db.prepare('DELETE FROM item_tags WHERE item_id = ?').run(itemId);

    const uniqueTagIds = [...new Set(tagIds)];
    if (uniqueTagIds.length === 0) {
      return;
    }

    const checkStmt = this.db.prepare('SELECT 1 FROM tags WHERE id = ?');
    const insertStmt = this.db.prepare(
      'INSERT INTO item_tags (item_id, tag_id) VALUES (?, ?)'
    );

    for (const tagId of uniqueTagIds) {
      if (!checkStmt.get(tagId)) {
        throw new Error(`Tag not found: ${tagId}`);
      }
      insertStmt.run(itemId, tagId);
    }
  }

  private getTagsForItem(itemId: string): Tag[] {
    const rows = this.db
      .prepare(
        `SELECT t.* FROM tags t
         INNER JOIN item_tags it ON it.tag_id = t.id
         WHERE it.item_id = ?
         ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all(itemId) as unknown as TagRow[];
    return rows.map(mapTag);
  }

  private getTagsForItems(itemIds: string[]): Map<string, Tag[]> {
    const result = new Map<string, Tag[]>();
    if (itemIds.length === 0) {
      return result;
    }

    const placeholders = itemIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT it.item_id AS item_id, t.*
         FROM item_tags it
         INNER JOIN tags t ON t.id = it.tag_id
         WHERE it.item_id IN (${placeholders})
         ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all(...itemIds) as unknown as Array<TagRow & { item_id: string }>;

    for (const row of rows) {
      const list = result.get(row.item_id) ?? [];
      list.push(mapTag(row));
      result.set(row.item_id, list);
    }

    return result;
  }

  private syncItemFts(itemId: string): void {
    const row = this.db
      .prepare(
        'SELECT rowid, id, title, content, summary, url FROM items WHERE id = ?'
      )
      .get(itemId) as unknown as
      | {
          rowid: number | bigint;
          id: string;
          title: string;
          content: string;
          summary: string | null;
          url: string | null;
        }
      | undefined;

    if (!row) {
      return;
    }

    this.db.prepare('DELETE FROM items_fts WHERE rowid = ?').run(row.rowid);

    const tagRows = this.db
      .prepare(
        `SELECT t.name FROM tags t
         INNER JOIN item_tags it ON it.tag_id = t.id
         WHERE it.item_id = ?`
      )
      .all(itemId) as unknown as Array<{ name: string }>;
    const tagsText = tagRows.map((t) => t.name).join(' ');

    this.db
      .prepare(
        `INSERT INTO items_fts (rowid, item_id, title, content, summary, url, tags)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        row.rowid,
        row.id,
        row.title,
        row.content,
        row.summary ?? '',
        row.url ?? '',
        tagsText
      );
  }
}

export function createRepo(db: DatabaseSync): CueShelfRepo {
  return new CueShelfRepo(db);
}

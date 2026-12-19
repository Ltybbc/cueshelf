import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from './client.js';

export const STARTER_COLUMNS = [
  { id: 'col_inbox', title: 'Inbox', position: 0, color: null },
  { id: 'col_active', title: 'Active', position: 1, color: null },
  { id: 'col_reference', title: 'Reference', position: 2, color: null },
  { id: 'col_archive', title: 'Archive', position: 3, color: null },
] as const;

const SCHEMA_SQL_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'schema.sql'
);

function loadSchemaSql(): string {
  return fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
}

export function runMigrations(db: DatabaseSync): void {
  const schemaSql = loadSchemaSql();

  withTransaction(db, () => {
    db.exec(schemaSql);

    const applied = db
      .prepare('SELECT version FROM schema_migrations WHERE version = 1')
      .get() as unknown as { version: number } | undefined;

    if (!applied) {
      const now = new Date().toISOString();
      const countRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM columns')
        .get() as unknown as { cnt: number };

      if (countRow.cnt === 0) {
        const insertCol = db.prepare(
          `INSERT INTO columns (id, title, position, color, collapsed, created_at)
           VALUES (?, ?, ?, ?, 0, ?)`
        );
        for (const col of STARTER_COLUMNS) {
          insertCol.run(col.id, col.title, col.position, col.color, now);
        }
      }

      db.prepare(
        `INSERT INTO schema_migrations (version, name, applied_at)
         VALUES (?, ?, ?)`
      ).run(1, '001_initial_schema', now);
    }
  });
}

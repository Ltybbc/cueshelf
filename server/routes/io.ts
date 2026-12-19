import type { DatabaseSync } from 'node:sqlite';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  JsonImportRequestSchema,
  NetscapeImportRequestSchema,
  NetscapePreviewRequestSchema,
} from '../../shared/schemas.js';
import type { CueShelfRepo } from '../db/repo.js';
import {
  createHotDbBackup,
  exportJson,
  exportMarkdown,
  importJson,
} from '../services/exporter.js';
import {
  importNetscapeBookmarks,
  previewNetscapeBookmarks,
} from '../services/netscape.js';
import { zodValidationHook } from './errors.js';

const MAX_IMPORT_BODY_BYTES = 10 * 1024 * 1024;

export function createIoRoute(db: DatabaseSync, repo: CueShelfRepo) {
  return new Hono()
    .use(
      '/import/*',
      bodyLimit({
        maxSize: MAX_IMPORT_BODY_BYTES,
        onError: (c) => c.json({ error: 'Payload too large (max 10 MB)' }, 413),
      })
    )
    .post(
      '/import/netscape/preview',
      zValidator('json', NetscapePreviewRequestSchema, zodValidationHook),
      (c) => {
        const { html } = c.req.valid('json');
        return c.json(previewNetscapeBookmarks(repo, html), 200);
      }
    )
    .post(
      '/import/netscape',
      zValidator('json', NetscapeImportRequestSchema, zodValidationHook),
      (c) => {
        const { html, columnId } = c.req.valid('json');
        return c.json(
          importNetscapeBookmarks(db, repo, html, columnId),
          200
        );
      }
    )
    .post(
      '/import/json',
      zValidator('json', JsonImportRequestSchema, zodValidationHook),
      (c) => {
        const { mode, data } = c.req.valid('json');
        return c.json(importJson(db, repo, data, mode), 200);
      }
    )
    .get('/export/json', (c) => {
      const payload = exportJson(repo);
      c.header(
        'Content-Disposition',
        'attachment; filename="cueshelf-export.json"'
      );
      c.header('Content-Type', 'application/json; charset=utf-8');
      return c.body(JSON.stringify(payload, null, 2));
    })
    .get('/export/markdown', (c) => {
      const md = exportMarkdown(repo);
      c.header(
        'Content-Disposition',
        'attachment; filename="cueshelf-export.md"'
      );
      c.header('Content-Type', 'text/markdown; charset=utf-8');
      return c.body(md);
    })
    .get('/export/db', (c) => {
      const buf = createHotDbBackup(db);
      c.header(
        'Content-Disposition',
        'attachment; filename="cueshelf-backup.db"'
      );
      c.header('Content-Type', 'application/vnd.sqlite3');
      return c.body(new Uint8Array(buf));
    });
}

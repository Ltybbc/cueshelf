import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { hc } from 'hono/client';
import { createApp, type AppType } from '../server/app.js';
import { createDbClient, type DbClient } from '../server/db/client.js';
import type {
  ColumnWithCount,
  ExportPayload,
  Item,
  ItemRevision,
  TagWithCount,
} from '../shared/schemas.js';

describe('CueShelf Hono RPC API integration', () => {
  let client: DbClient;

  beforeEach(() => {
    client = createDbClient({ filename: ':memory:' });
  });

  afterEach(() => {
    client.closeWithCheckpoint();
  });

  it('serves health, security headers, and JSON 404 for unknown /api/* routes', async () => {
    const app = createApp({ db: client.db });

    // Compile-time verification of Hono RPC AppType
    const rpc = hc<AppType>('http://localhost', { fetch: app.request });
    const healthRpcRes = await rpc.api.health.$get();
    assert.equal(healthRpcRes.status, 200);
    const healthData = await healthRpcRes.json();
    assert.equal(healthData.ok, true);
    assert.equal(healthData.version, '0.1.0');

    assert.equal(
      healthRpcRes.headers.get('X-Content-Type-Options'),
      'nosniff'
    );
    assert.equal(healthRpcRes.headers.get('X-Frame-Options'), 'DENY');

    const unknownApiRes = await app.request('/api/unknown-endpoint');
    assert.equal(unknownApiRes.status, 404);
    const unknownBody = (await unknownApiRes.json()) as { error: string };
    assert.equal(unknownBody.error, 'Not found');
  });

  it('handles columns, tags, items, FTS5 search, revisions, and bulk actions', async () => {
    const app = createApp({ db: client.db });

    // Create column
    const colRes = await app.request('/api/columns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Prompts', color: '#3b82f6' }),
    });
    assert.equal(colRes.status, 201);
    const { column } = (await colRes.json()) as { column: ColumnWithCount };
    assert.equal(column.title, 'Prompts');

    // Create tag
    const tagRes = await app.request('/api/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'coding' }),
    });
    assert.equal(tagRes.status, 201);
    const { tag } = (await tagRes.json()) as { tag: TagWithCount };

    // Create prompt item
    const itemRes = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'prompt',
        title: 'Code Reviewer',
        content: 'Review {{file}} carefully',
        column_id: column.id,
        tagIds: [tag.id],
      }),
    });
    assert.equal(itemRes.status, 201);
    const { item } = (await itemRes.json()) as { item: Item };
    assert.equal(item.tags.length, 1);

    // Update item -> creates revision
    const patchRes = await app.request(`/api/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Review {{file}} for security bugs' }),
    });
    assert.equal(patchRes.status, 200);

    // Track usage
    const useRes = await app.request(`/api/items/${item.id}/use`, {
      method: 'POST',
      headers: { Origin: 'http://localhost' },
    });
    assert.equal(useRes.status, 200);
    const usedBody = (await useRes.json()) as { item: Item };
    assert.equal(usedBody.item.use_count, 1);

    // FTS5 search
    const searchRes = await app.request('/api/items?q=security&sort=most_used');
    assert.equal(searchRes.status, 200);
    const searchBody = (await searchRes.json()) as { items: Item[] };
    assert.equal(searchBody.items.length, 1);
    assert.equal(searchBody.items[0]?.id, item.id);

    // List & restore revision
    const revsRes = await app.request(`/api/items/${item.id}/revisions`);
    assert.equal(revsRes.status, 200);
    const { revisions } = (await revsRes.json()) as {
      revisions: ItemRevision[];
    };
    assert.equal(revisions.length, 1);
    const revId = revisions[0]?.id;
    assert.ok(revId);

    const restoreRes = await app.request(
      `/api/items/${item.id}/revisions/${revId}/restore`,
      {
        method: 'POST',
        headers: { Origin: 'http://localhost' },
      }
    );
    assert.equal(restoreRes.status, 200);
    const restoredBody = (await restoreRes.json()) as { item: Item };
    assert.equal(restoredBody.item.content, 'Review {{file}} carefully');

    // Columns & tags with counts
    const colsListRes = await app.request('/api/columns');
    const colsList = (await colsListRes.json()) as {
      columns: ColumnWithCount[];
    };
    const promptsCol = colsList.columns.find((c) => c.id === column.id);
    assert.equal(promptsCol?.item_count, 1);

    const tagsListRes = await app.request('/api/tags');
    const tagsList = (await tagsListRes.json()) as { tags: TagWithCount[] };
    assert.equal(tagsList.tags[0]?.item_count, 1);

    // Bulk move
    const bulkRes = await app.request('/api/items/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'move',
        itemIds: [item.id],
        targetColumnId: 'col_active',
      }),
    });
    assert.equal(bulkRes.status, 200);

    // Delete column with ?targetColumnId=
    const delColRes = await app.request(
      `/api/columns/${column.id}?targetColumnId=col_inbox`,
      {
        method: 'DELETE',
        headers: { Origin: 'http://localhost' },
      }
    );
    assert.equal(delColRes.status, 200);
  });

  it('supports Netscape import, JSON/Markdown/DB export, JSON replace import, and body limit', async () => {
    const app = createApp({ db: client.db });

    // Netscape preview + import
    const html = '<DL><DT><H3>Docs</H3><DL><DT><A HREF="https://hono.dev?utm_source=x">Hono</A></DL></DL>';
    const importRes = await app.request('/api/io/import/netscape', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html, columnId: 'col_inbox' }),
    });
    assert.equal(importRes.status, 200);
    const importStats = (await importRes.json()) as { importedCount: number };
    assert.equal(importStats.importedCount, 1);

    // Add a prompt with triple backticks to test Markdown fencing
    await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'prompt',
        title: 'Fence Test',
        content: 'Example:\n```ts\nconst x = 1;\n```',
        column_id: 'col_inbox',
      }),
    });

    // Export JSON
    const jsonExportRes = await app.request('/api/io/export/json');
    assert.equal(jsonExportRes.status, 200);
    assert.match(
      jsonExportRes.headers.get('Content-Disposition') ?? '',
      /attachment; filename="cueshelf-export\.json"/
    );
    const exportedPayload = (await jsonExportRes.json()) as ExportPayload;
    assert.equal(exportedPayload.schemaVersion, 1);
    assert.equal(exportedPayload.items.length, 2);

    // Export Markdown
    const mdRes = await app.request('/api/io/export/markdown');
    assert.equal(mdRes.status, 200);
    assert.match(
      mdRes.headers.get('Content-Disposition') ?? '',
      /attachment; filename="cueshelf-export\.md"/
    );
    const mdText = await mdRes.text();
    assert.match(mdText, /````text/);

    // Export SQLite hot backup via VACUUM INTO
    const dbRes = await app.request('/api/io/export/db');
    assert.equal(dbRes.status, 200);
    assert.match(
      dbRes.headers.get('Content-Disposition') ?? '',
      /attachment; filename="cueshelf-backup\.db"/
    );
    const dbBytes = new Uint8Array(await dbRes.arrayBuffer());
    const magic = new TextDecoder().decode(dbBytes.slice(0, 15));
    assert.equal(magic, 'SQLite format 3');

    // Clear and re-import via JSON replace
    const replaceRes = await app.request('/api/io/import/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'replace', data: exportedPayload }),
    });
    assert.equal(replaceRes.status, 200);
    const replaceStats = (await replaceRes.json()) as { importedItems: number };
    assert.equal(replaceStats.importedItems, 2);

    // Verify FTS5 works after replace import
    const ftsRes = await app.request('/api/items?q=Hono');
    const ftsBody = (await ftsRes.json()) as { items: Item[] };
    assert.equal(ftsBody.items.length, 1);

    // Verify > 10 MB body limit returns 413
    const hugeBody = 'a'.repeat(10 * 1024 * 1024 + 64);
    const tooLargeRes = await app.request('/api/io/import/netscape/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: hugeBody,
    });
    assert.equal(tooLargeRes.status, 413);
  });

  it('exposes /api/settings and /api/ai routes with mocked Ollama fetch', async () => {
    const app = createApp({
      db: client.db,
      aiDeps: {
        fetchImpl: async (url) => {
          if (String(url).endsWith('/api/tags')) {
            return new Response(
              JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({ response: '{"tags": ["ai", "local"]}' }),
            { status: 200 }
          );
        },
      },
    });

    // Disabled by default
    const disabledRes = await app.request('/api/ai/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Local AI', content: 'Ollama' }),
    });
    assert.equal(disabledRes.status, 200);
    const disabledBody = (await disabledRes.json()) as {
      ok: boolean;
      code?: string;
    };
    assert.equal(disabledBody.ok, false);
    assert.equal(disabledBody.code, 'AI_DISABLED');

    // Manual connection test works even before enabling
    const testRes = await app.request('/api/ai/test', {
      method: 'POST',
      headers: { Origin: 'http://localhost' },
    });
    assert.equal(testRes.status, 200);
    const testBody = (await testRes.json()) as {
      ok: boolean;
      models?: string[];
    };
    assert.equal(testBody.ok, true);
    assert.deepEqual(testBody.models, ['qwen2.5:3b']);

    // Enable AI via PATCH /api/settings
    const settingsRes = await app.request('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ai_enabled: true }),
    });
    assert.equal(settingsRes.status, 200);

    const enabledRes = await app.request('/api/ai/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Local AI', content: 'Ollama' }),
    });
    assert.equal(enabledRes.status, 200);
    const enabledBody = (await enabledRes.json()) as {
      ok: boolean;
      data?: { tags: string[] };
    };
    assert.equal(enabledBody.ok, true);
    assert.deepEqual(enabledBody.data?.tags, ['ai', 'local']);
  });

  it('merges JSON backups without duplicating existing items or case-insensitive tags', async () => {
    const app = createApp({ db: client.db });

    // Seed existing tag + item in target DB
    const tagRes = await app.request('/api/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'tag_local_ts', name: 'TypeScript', color: '#3178c6' }),
    });
    assert.equal(tagRes.status, 201);

    const existingItemRes = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'item_shared_1',
        type: 'note',
        title: 'Local Version Wins',
        content: 'Keep existing content on merge',
        column_id: 'col_inbox',
        tagIds: ['tag_local_ts'],
      }),
    });
    assert.equal(existingItemRes.status, 201);

    const now = new Date().toISOString();
    const mergePayload: ExportPayload = {
      schemaVersion: 1,
      exportedAt: now,
      columns: [
        {
          id: 'col_inbox',
          title: 'Inbox',
          position: 0,
          color: null,
          collapsed: false,
          created_at: now,
        },
        {
          id: 'col_imported',
          title: 'Imported Snippets',
          position: 1,
          color: '#10b981',
          collapsed: false,
          created_at: now,
        },
      ],
      tags: [
        {
          id: 'tag_foreign_ts',
          name: 'typescript',
          color: '#000000',
          created_at: now,
        },
        {
          id: 'tag_new_sqlite',
          name: 'sqlite',
          color: '#0ea5e9',
          created_at: now,
        },
      ],
      items: [
        {
          id: 'item_shared_1',
          type: 'note',
          title: 'Overwritten Title Should Be Skipped',
          content: 'Should not overwrite',
          url: null,
          summary: null,
          column_id: 'col_inbox',
          position: 0,
          pinned: false,
          use_count: 0,
          last_used_at: null,
          created_at: now,
          updated_at: now,
          tags: [],
        },
        {
          id: 'item_merged_2',
          type: 'prompt',
          title: 'SQLite Query Helper',
          content: 'Optimize {{query:textarea}}',
          url: null,
          summary: null,
          column_id: 'col_imported',
          position: 0,
          pinned: true,
          use_count: 3,
          last_used_at: now,
          created_at: now,
          updated_at: now,
          tags: [
            {
              id: 'tag_foreign_ts',
              name: 'typescript',
              color: '#000000',
              created_at: now,
            },
            {
              id: 'tag_new_sqlite',
              name: 'sqlite',
              color: '#0ea5e9',
              created_at: now,
            },
          ],
        },
      ],
      revisions: [
        {
          id: 'rev_merged_1',
          item_id: 'item_merged_2',
          title: 'Draft Query Helper',
          content: 'Select *',
          created_at: now,
        },
      ],
    };

    const mergeRes = await app.request('/api/io/import/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'merge', data: mergePayload }),
    });
    assert.equal(mergeRes.status, 200);
    const stats = (await mergeRes.json()) as {
      mode: string;
      importedColumns: number;
      importedTags: number;
      importedItems: number;
      skippedItems: number;
    };
    assert.equal(stats.mode, 'merge');
    assert.equal(stats.importedColumns, 1);
    assert.equal(stats.importedTags, 1);
    assert.equal(stats.importedItems, 1);
    assert.equal(stats.skippedItems, 1);

    // Existing item was preserved untouched, and FTS5 rowid rebuild finds merged item
    const searchExisting = await app.request('/api/items?q=Local');
    const existingBody = (await searchExisting.json()) as { items: Item[] };
    assert.equal(existingBody.items[0]?.title, 'Local Version Wins');

    const searchMerged = await app.request('/api/items?q={{');
    const mergedBody = (await searchMerged.json()) as { items: Item[] };
    assert.equal(mergedBody.items.length, 1);
    assert.equal(mergedBody.items[0]?.id, 'item_merged_2');
    assert.deepEqual(
      mergedBody.items[0]?.tags.map((t) => t.name),
      ['sqlite', 'TypeScript']
    );
  });

  it('enforces csrf() on cross-site requests and requires application/json on POST /api/ai/test', async () => {
    let ollamaFetchCount = 0;
    const app = createApp({
      db: client.db,
      aiDeps: {
        fetchImpl: async () => {
          ollamaFetchCount += 1;
          return new Response(JSON.stringify({ models: [] }), { status: 200 });
        },
      },
    });

    // Cross-origin text/plain POST to /api/ai/test is blocked by csrf() with 403
    const csrfBlockedRes = await app.request('/api/ai/test', {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'cross-site',
        'Content-Type': 'text/plain',
      },
      body: JSON.stringify({ ollama_url: 'http://127.0.0.1:11434' }),
    });
    assert.equal(csrfBlockedRes.status, 403);
    assert.equal(ollamaFetchCount, 0);

    // Cross-site bodiless POST to /api/items/:id/use is blocked by csrf() with 403
    const crossSiteUseRes = await app.request('/api/items/item_any/use', {
      method: 'POST',
      headers: {
        'Sec-Fetch-Site': 'cross-site',
      },
    });
    assert.equal(crossSiteUseRes.status, 403);

    // Same-origin POST /api/ai/test with non-JSON Content-Type and body is rejected with 415
    const wrongContentTypeRes = await app.request('/api/ai/test', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost',
        'Content-Type': 'text/plain',
      },
      body: JSON.stringify({ ollama_url: 'http://127.0.0.1:11434' }),
    });
    assert.equal(wrongContentTypeRes.status, 415);
    assert.equal(ollamaFetchCount, 0);

    // Same-origin POST /api/ai/test with application/json succeeds
    const validJsonTestRes = await app.request('/api/ai/test', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ollama_url: 'http://127.0.0.1:11434' }),
    });
    assert.equal(validJsonTestRes.status, 200);
    assert.equal(ollamaFetchCount, 1);
  });

  it('serves static SPA assets with immutable Cache-Control and blocks path traversal', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cueshelf-static-'));
    const distDir = path.join(tmpRoot, 'dist');
    const assetsDir = path.join(distDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>CueShelf</title>');
    fs.writeFileSync(path.join(assetsDir, 'app-abc123.js'), 'console.log("ok");');
    fs.writeFileSync(path.join(tmpRoot, 'secret.txt'), 'TOP_SECRET');

    try {
      const app = createApp({ db: client.db, webDistDir: distDir });

      // Hashed asset under /assets/* gets immutable Cache-Control
      const assetRes = await app.request('/assets/app-abc123.js');
      assert.equal(assetRes.status, 200);
      assert.equal(
        assetRes.headers.get('Cache-Control'),
        'public, max-age=31536000, immutable'
      );
      assert.equal(await assetRes.text(), 'console.log("ok");');

      // Client-side SPA route falls back to index.html without immutable cache
      const spaRes = await app.request('/board/active');
      assert.equal(spaRes.status, 200);
      assert.equal(spaRes.headers.get('Cache-Control'), null);
      assert.match(await spaRes.text(), /<title>CueShelf<\/title>/);

      // Path traversal attempts never leak sibling secret.txt
      for (const attempt of [
        '/..%2fsecret.txt',
        '/%2e%2e/secret.txt',
        '/assets/..%2f..%2fsecret.txt',
        '/..\\secret.txt',
      ]) {
        const res = await app.request(attempt);
        const body = await res.text();
        assert.ok(!body.includes('TOP_SECRET'), `Traversal leaked on ${attempt}`);
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

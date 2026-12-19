import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createDbClient, type DbClient } from '../server/db/client.js';
import { runMigrations } from '../server/db/migrations.js';
import { buildFtsQuery, createRepo, type CueShelfRepo } from '../server/db/repo.js';

describe('CueShelf SQLite layer (:memory:)', () => {
  let client: DbClient;
  let repo: CueShelfRepo;

  beforeEach(() => {
    client = createDbClient({ filename: ':memory:' });
    repo = createRepo(client.db);
  });

  afterEach(() => {
    client.closeWithCheckpoint();
  });

  it('initializes clean start with 4 starter columns and 0 items, idempotently', () => {
    runMigrations(client.db);

    const cols = repo.listColumns();
    assert.deepEqual(
      cols.map((c) => c.title),
      ['Inbox', 'Active', 'Reference', 'Archive']
    );
    assert.deepEqual(
      cols.map((c) => c.position),
      [0, 1, 2, 3]
    );

    const items = repo.searchItems({});
    assert.equal(items.length, 0);
  });

  it('sanitizes bookmark URLs and rejects dangerous URLs', () => {
    const bookmark = repo.createItem({
      type: 'bookmark',
      title: 'Docs',
      content: 'Official docs',
      url: 'https://example.com/guide?utm_source=news&si=abc&page=2',
      column_id: 'col_inbox',
    });

    assert.equal(bookmark.url, 'https://example.com/guide?page=2');

    assert.throws(
      () =>
        repo.createItem({
          type: 'bookmark',
          title: 'XSS',
          content: '',
          url: 'javascript:alert(1)',
          column_id: 'col_inbox',
        }),
      /http: or https:/i
    );

    assert.throws(
      () =>
        repo.createItem({
          type: 'bookmark',
          title: 'Data URL',
          content: '',
          url: 'data:text/html,<script>alert(1)</script>',
          column_id: 'col_inbox',
        }),
      /http: or https:/i
    );
  });

  it('supports FTS5 search with Cyrillic, prefix matching, special chars, and bm25 ranking', () => {
    const tag = repo.createTag({ name: 'Промпты' });

    const titleHit = repo.createItem({
      type: 'prompt',
      title: 'Архитектура микросервисов',
      content: 'Общие заметки',
      column_id: 'col_inbox',
      tagIds: [tag.id],
    });

    const contentHit = repo.createItem({
      type: 'note',
      title: 'Черновик',
      content: 'Статья про архитектурный подход',
      column_id: 'col_active',
    });

    const prefixResults = repo.searchItems({ q: 'архитектур' });
    assert.equal(prefixResults.length, 2);
    assert.equal(prefixResults[0]?.id, titleHit.id);
    assert.equal(prefixResults[1]?.id, contentHit.id);

    // Special FTS5 characters and operators should not throw
    assert.equal(buildFtsQuery('*** --- "" ()'), null);
    assert.deepEqual(repo.searchItems({ q: '*** --- "" ()' }), []);

    const noisyQueryResults = repo.searchItems({
      q: '"архитектур"* OR NOT (test)',
    });
    assert.equal(noisyQueryResults.length, 0);

    const quotedWordResults = repo.searchItems({ q: '"архитектур"*' });
    assert.equal(quotedWordResults.length, 2);

    // Tag search + tag rename/delete FTS sync in same transaction
    assert.equal(repo.searchItems({ q: 'Промпт' }).length, 1);

    repo.updateTag(tag.id, { name: 'Закладки' });
    assert.equal(repo.searchItems({ q: 'Промпт' }).length, 0);
    assert.equal(repo.searchItems({ q: 'Закладк' }).length, 1);

    repo.deleteTag(tag.id);
    assert.equal(repo.searchItems({ q: 'Закладк' }).length, 0);
  });

  it('tracks usage and supports type, column, tag filters and sort modes', () => {
    const t1 = repo.createTag({ name: 'ai' });
    const t2 = repo.createTag({ name: 'code' });

    const a = repo.createItem({
      type: 'prompt',
      title: 'Alpha',
      content: 'First',
      column_id: 'col_inbox',
      tagIds: [t1.id],
    });
    const b = repo.createItem({
      type: 'prompt',
      title: 'Beta',
      content: 'Second',
      column_id: 'col_active',
      tagIds: [t1.id, t2.id],
    });

    repo.trackUsage(b.id);
    repo.trackUsage(b.id);
    repo.trackUsage(a.id);

    const mostUsed = repo.searchItems({
      type: 'prompt',
      sort: 'most_used',
    });
    assert.deepEqual(
      mostUsed.map((i) => [i.id, i.use_count]),
      [
        [b.id, 2],
        [a.id, 1],
      ]
    );

    const filteredByBothTags = repo.searchItems({ tagIds: [t1.id, t2.id] });
    assert.deepEqual(
      filteredByBothTags.map((i) => i.id),
      [b.id]
    );

    const filteredByColumn = repo.searchItems({ columnId: 'col_inbox' });
    assert.deepEqual(
      filteredByColumn.map((i) => i.id),
      [a.id]
    );
  });

  it('keeps at most 10 revisions per item and restores a previous revision', () => {
    const item = repo.createItem({
      type: 'note',
      title: 'v0',
      content: 'body-0',
      column_id: 'col_inbox',
    });

    // Updating non-content fields must not create a revision
    repo.updateItem(item.id, { pinned: true });
    assert.equal(repo.listRevisions(item.id).length, 0);

    for (let i = 1; i <= 12; i += 1) {
      repo.updateItem(item.id, {
        title: `v${i}`,
        content: `body-${i}`,
      });
    }

    const revisions = repo.listRevisions(item.id);
    assert.equal(revisions.length, 10);
    assert.equal(revisions[0]?.title, 'v11');
    assert.equal(revisions[9]?.title, 'v2');

    const targetRev = revisions[5];
    assert.ok(targetRev);

    const restored = repo.restoreRevision(item.id, targetRev.id);
    assert.equal(restored.title, targetRev.title);
    assert.equal(restored.content, targetRev.content);

    // Restoring also preserved current version (v12) and updated FTS5
    const afterRestoreRevs = repo.listRevisions(item.id);
    assert.equal(afterRestoreRevs.length, 10);
    assert.equal(afterRestoreRevs[0]?.title, 'v12');
    assert.equal(repo.searchItems({ q: targetRev.title }).length, 1);
  });

  it('performs bulkMove, bulkAddTag, and bulkDelete atomically', () => {
    const tag = repo.createTag({ name: 'urgent' });
    const i1 = repo.createItem({
      type: 'note',
      title: 'One',
      content: 'First',
      column_id: 'col_inbox',
    });
    const i2 = repo.createItem({
      type: 'note',
      title: 'Two',
      content: 'Second',
      column_id: 'col_inbox',
    });

    const moveRes = repo.bulkMove([i1.id, i2.id], 'col_reference');
    assert.equal(moveRes.movedCount, 2);
    assert.equal(repo.searchItems({ columnId: 'col_reference' }).length, 2);

    const tagRes = repo.bulkAddTag([i1.id, i2.id], tag.id);
    assert.equal(tagRes.updatedCount, 2);
    assert.equal(repo.searchItems({ q: 'urgent' }).length, 2);

    const delRes = repo.bulkDelete([i1.id]);
    assert.equal(delRes.deletedCount, 1);
    assert.equal(repo.getItem(i1.id), null);
    assert.equal(repo.searchItems({ q: 'One' }).length, 0);
    assert.equal(repo.searchItems({ q: 'Two' }).length, 1);
  });

  it('safely deletes a column by moving items and forbids deleting the last column', () => {
    const i1 = repo.createItem({
      type: 'note',
      title: 'Keep me',
      content: 'Moved on column delete',
      column_id: 'col_inbox',
    });

    assert.throws(() => repo.deleteColumn('col_inbox', 'col_inbox'));
    assert.throws(() => repo.deleteColumn('col_inbox', 'col_missing'));

    const del = repo.deleteColumn('col_inbox', 'col_active');
    assert.equal(del.movedItems, 1);
    assert.equal(repo.getItem(i1.id)?.column_id, 'col_active');

    repo.deleteColumn('col_reference', 'col_active');
    repo.deleteColumn('col_archive', 'col_active');

    assert.equal(repo.listColumns().length, 1);
    assert.throws(
      () => repo.deleteColumn('col_active', 'col_active'),
      /last remaining column/i
    );
  });

  it('falls back to safe LIKE substring matching for {{, .env, camelCase, and escapes wildcards', () => {
    const promptItem = repo.createItem({
      type: 'prompt',
      title: 'SafeMarkdown Env Template',
      content: 'Load {{config_path}} from .env.local with 100% strict_mode',
      url: 'https://example.com/docs/quickAdd',
      column_id: 'col_inbox',
    });

    const plainNote = repo.createItem({
      type: 'note',
      title: 'Plain Note',
      content: 'Nothing special here',
      column_id: 'col_inbox',
    });

    // Punctuation-only query where buildFtsQuery() === null
    assert.deepEqual(
      repo.searchItems({ q: '{{' }).map((i) => i.id),
      [promptItem.id]
    );

    // Dot-prefixed token & camelCase / URL mid-token substrings
    assert.deepEqual(
      repo.searchItems({ q: '.env' }).map((i) => i.id),
      [promptItem.id]
    );
    assert.deepEqual(
      repo.searchItems({ q: 'Markdown' }).map((i) => i.id),
      [promptItem.id]
    );
    assert.deepEqual(
      repo.searchItems({ q: 'Add' }).map((i) => i.id),
      [promptItem.id]
    );

    // Escapes % and _ so "100%" does not match plainNote as a SQL wildcard
    const percentHits = repo.searchItems({ q: '100%' });
    assert.deepEqual(
      percentHits.map((i) => i.id),
      [promptItem.id]
    );
    assert.ok(!percentHits.some((i) => i.id === plainNote.id));
  });

  it('preserves updated_at on trackUsage and reindexes pinned/unpinned groups cleanly', () => {
    const a = repo.createItem({
      type: 'note',
      title: 'Unpinned A',
      content: 'A',
      column_id: 'col_inbox',
    });
    const b = repo.createItem({
      type: 'note',
      title: 'Unpinned B',
      content: 'B',
      column_id: 'col_inbox',
    });
    const c = repo.createItem({
      type: 'note',
      title: 'Pinned C',
      content: 'C',
      column_id: 'col_inbox',
    });

    // Pinning C moves it to position 0, shifting unpinned A -> 1, B -> 2
    repo.updateItem(c.id, { pinned: true });
    let ordered = repo.searchItems({ columnId: 'col_inbox', sort: 'position' });
    assert.deepEqual(
      ordered.map((i) => [i.title, i.pinned, i.position]),
      [
        ['Pinned C', true, 0],
        ['Unpinned A', false, 1],
        ['Unpinned B', false, 2],
      ]
    );

    // Moving unpinned B above unpinned A (position 1) keeps C at 0 and swaps B/A
    repo.updateItem(b.id, { column_id: 'col_inbox', position: 1 });
    ordered = repo.searchItems({ columnId: 'col_inbox', sort: 'position' });
    assert.deepEqual(
      ordered.map((i) => [i.title, i.pinned, i.position]),
      [
        ['Pinned C', true, 0],
        ['Unpinned B', false, 1],
        ['Unpinned A', false, 2],
      ]
    );

    // trackUsage increments use_count & sets last_used_at without touching updated_at
    const beforeUse = repo.getItem(a.id)!;
    const used = repo.trackUsage(a.id);
    assert.equal(used.use_count, 1);
    assert.ok(used.last_used_at);
    assert.equal(used.updated_at, beforeUse.updated_at);
  });
});

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createDbClient, type DbClient } from '../server/db/client.js';
import { createRepo, type CueShelfRepo } from '../server/db/repo.js';
import {
  importNetscapeBookmarks,
  previewNetscapeBookmarks,
} from '../server/services/netscape.js';

const SAMPLE_NETSCAPE_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
  <DT><H3 ADD_DATE="1700000000">Dev &amp; Tools</H3>
  <DL><p>
    <DT><H3>Frontend</H3>
    <DL><p>
      <DT><A HREF="https://react.dev/learn?utm_source=newsletter&fbclid=123&tab=hooks" ADD_DATE="1700000100">React &#39;Docs&#39;</A>
      <DT><A HREF="https://react.dev/learn?utm_medium=social&tab=hooks">React Duplicate In File</A>
      <DT><A HREF="javascript:alert(1)">Evil XSS</A>
      <DT><A HREF="data:text/html,<script>alert(1)</script>">Data URI</A>
      <DT><A HREF="not-a-valid-url">Broken Link</A>
    </DL><p>
    <DT><A HREF="https://sqlite.org/fts5.html">SQLite FTS5</A>
  </DL><p>
  <DT><A HREF="https://example.com/already-saved">Already Saved</A>
</DL><p>`;

describe('Netscape bookmarks parser & importer', () => {
  let client: DbClient;
  let repo: CueShelfRepo;

  beforeEach(() => {
    client = createDbClient({ filename: ':memory:' });
    repo = createRepo(client.db);
  });

  afterEach(() => {
    client.closeWithCheckpoint();
  });

  it('previews nested folders as tags, sanitizes URLs, skips invalid, and detects duplicates without writing', () => {
    repo.createItem({
      type: 'bookmark',
      title: 'Existing Bookmark',
      content: '',
      url: 'https://example.com/already-saved?utm_campaign=old',
      column_id: 'col_inbox',
    });

    const preview = previewNetscapeBookmarks(repo, SAMPLE_NETSCAPE_HTML);

    assert.equal(preview.skippedInvalid, 3);
    assert.equal(preview.duplicateCount, 2);
    assert.equal(preview.validCount, 2);
    assert.equal(preview.totalFound, 7);

    const reactItem = preview.items.find((i) => i.title === "React 'Docs'");
    assert.ok(reactItem);
    assert.equal(reactItem.url, 'https://react.dev/learn?tab=hooks');
    assert.deepEqual(reactItem.tags, ['Dev & Tools', 'Frontend']);
    assert.equal(reactItem.isDuplicate, false);
    assert.ok(reactItem.addDate);

    const sqliteItem = preview.items.find((i) => i.title === 'SQLite FTS5');
    assert.ok(sqliteItem);
    assert.deepEqual(sqliteItem.tags, ['Dev & Tools']);
    assert.equal(sqliteItem.isDuplicate, false);

    const dupInFile = preview.items.find(
      (i) => i.title === 'React Duplicate In File'
    );
    assert.ok(dupInFile);
    assert.equal(dupInFile.isDuplicate, true);

    const dupInDb = preview.items.find((i) => i.title === 'Already Saved');
    assert.ok(dupInDb);
    assert.equal(dupInDb.isDuplicate, true);

    // Preview must not mutate DB
    assert.equal(repo.searchItems({}).length, 1);
    assert.equal(repo.listTags().length, 0);
  });

  it('imports valid non-duplicate bookmarks transactionally with folder tags and FTS5 indexing', () => {
    const result = importNetscapeBookmarks(
      client.db,
      repo,
      SAMPLE_NETSCAPE_HTML,
      'col_reference'
    );

    assert.equal(result.totalFound, 7);
    assert.equal(result.importedCount, 3);
    assert.equal(result.duplicateCount, 1);
    assert.equal(result.skippedInvalid, 3);
    assert.equal(result.createdTags, 2);

    const refItems = repo.searchItems({ columnId: 'col_reference' });
    assert.equal(refItems.length, 3);

    const ftsMatch = repo.searchItems({ q: 'Frontend' });
    assert.equal(ftsMatch.length, 1);
    assert.equal(ftsMatch[0]?.title, "React 'Docs'");
  });

  it('throws when target column does not exist', () => {
    assert.throws(
      () =>
        importNetscapeBookmarks(
          client.db,
          repo,
          SAMPLE_NETSCAPE_HTML,
          'col_missing'
        ),
      /Column not found/i
    );
  });
});

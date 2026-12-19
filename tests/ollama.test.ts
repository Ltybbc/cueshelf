import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createDbClient, type DbClient } from '../server/db/client.js';
import { createRepo, type CueShelfRepo } from '../server/db/repo.js';
import {
  aiSuggestTags,
  aiSummarize,
  aiTighten,
  aiVariablize,
  testOllamaConnection,
} from '../server/services/ollama.js';

describe('Ollama local AI service', () => {
  let client: DbClient;
  let repo: CueShelfRepo;

  beforeEach(() => {
    client = createDbClient({ filename: ':memory:' });
    repo = createRepo(client.db);
  });

  afterEach(() => {
    client.closeWithCheckpoint();
  });

  it('returns AI_DISABLED immediately with 0 fetch calls when disabled by default', async () => {
    let fetchCalls = 0;
    const fetchImpl: typeof fetch = async () => {
      fetchCalls += 1;
      throw new Error('Should not be called');
    };

    const res = await aiSuggestTags(
      repo,
      { title: 'SQLite Guide', content: 'WAL and FTS5' },
      { fetchImpl }
    );

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, 'AI_DISABLED');
    }
    assert.equal(fetchCalls, 0);
  });

  it('sends stream: false, keep_alive: 0, format: "json" and strips markdown fences', async () => {
    repo.updateAppSettings({ ai_enabled: true, ollama_model: 'qwen2.5:3b' });

    const capturedBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      if (typeof init?.body === 'string') {
        capturedBodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      return new Response(
        JSON.stringify({
          response: '```json\n{"tags": ["sqlite", "fts5", "SQLite"]}\n```',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await aiSuggestTags(
      repo,
      { title: 'SQLite FTS5', content: 'Full-text search in SQLite' },
      { fetchImpl }
    );

    assert.equal(capturedBodies.length, 1);
    assert.equal(capturedBodies[0]?.['stream'], false);
    assert.equal(capturedBodies[0]?.['keep_alive'], 0);
    assert.equal(capturedBodies[0]?.['format'], 'json');
    assert.equal(capturedBodies[0]?.['model'], 'qwen2.5:3b');

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.deepEqual(res.data.tags, ['sqlite', 'fts5']);
    }
  });

  it('supports summarize, variablize, tighten, and manual /api/tags test', async () => {
    const testFetch: typeof fetch = async (url) => {
      assert.equal(String(url), 'http://127.0.0.1:11434/api/tags');
      return new Response(
        JSON.stringify({
          models: [{ name: 'qwen2.5:3b' }, { name: 'llama3.2:3b' }],
        }),
        { status: 200 }
      );
    };

    const testRes = await testOllamaConnection(repo, undefined, {
      fetchImpl: testFetch,
    });
    assert.equal(testRes.ok, true);
    if (testRes.ok) {
      assert.deepEqual(testRes.models, ['qwen2.5:3b', 'llama3.2:3b']);
    }

    repo.updateAppSettings({ ai_enabled: true });

    const sumRes = await aiSummarize(
      repo,
      { title: 'Doc', content: 'Long text' },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ response: '{"summary": "Short summary."}' }),
            { status: 200 }
          ),
      }
    );
    assert.equal(sumRes.ok, true);
    if (sumRes.ok) {
      assert.equal(sumRes.data.summary, 'Short summary.');
    }

    const varRes = await aiVariablize(
      repo,
      { content: 'Translate Hello to French' },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              response:
                '{"content": "Translate {{text}} to {{language}}", "variables": ["text", "language"]}',
            }),
            { status: 200 }
          ),
      }
    );
    assert.equal(varRes.ok, true);
    if (varRes.ok) {
      assert.deepEqual(varRes.data.variables, ['text', 'language']);
    }

    const tightRes = await aiTighten(
      repo,
      { content: 'Please kindly rewrite this text to be shorter.' },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              response: '{"content": "Rewrite this text concisely."}',
            }),
            { status: 200 }
          ),
      }
    );
    assert.equal(tightRes.ok, true);
    if (tightRes.ok) {
      assert.equal(tightRes.data.content, 'Rewrite this text concisely.');
    }
  });

  it('classifies offline, timeout, HTTP error, and invalid JSON output cleanly', async () => {
    repo.updateAppSettings({ ai_enabled: true });

    const offlineRes = await aiSummarize(
      repo,
      { title: 'Test', content: 'Body' },
      {
        fetchImpl: async () => {
          throw new TypeError('fetch failed: ECONNREFUSED');
        },
      }
    );
    assert.equal(offlineRes.ok, false);
    if (!offlineRes.ok) {
      assert.equal(offlineRes.code, 'OLLAMA_OFFLINE');
    }

    const timeoutRes = await aiSummarize(
      repo,
      { title: 'Test', content: 'Body' },
      {
        fetchImpl: async () => {
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        },
      }
    );
    assert.equal(timeoutRes.ok, false);
    if (!timeoutRes.ok) {
      assert.equal(timeoutRes.code, 'TIMEOUT');
    }

    const httpErrRes = await aiSummarize(
      repo,
      { title: 'Test', content: 'Body' },
      {
        fetchImpl: async () => new Response('Model not found', { status: 404 }),
      }
    );
    assert.equal(httpErrRes.ok, false);
    if (!httpErrRes.ok) {
      assert.equal(httpErrRes.code, 'HTTP_ERROR');
    }

    const badJsonRes = await aiSummarize(
      repo,
      { title: 'Test', content: 'Body' },
      {
        fetchImpl: async () =>
          new Response(JSON.stringify({ response: 'not valid json {' }), {
            status: 200,
          }),
      }
    );
    assert.equal(badJsonRes.ok, false);
    if (!badJsonRes.ok) {
      assert.equal(badJsonRes.code, 'BAD_OUTPUT');
    }
  });
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createApp } from '../server/app.js';
import {
  DEFAULT_DATA_DIR,
  DEFAULT_HOST,
  DEFAULT_PORT,
  listenWithPortFallback,
  resolveServerConfig,
} from '../server/config.js';
import { createDbClient, type DbClient } from '../server/db/client.js';

function withTempDir(fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cueshelf-config-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('server config resolution', () => {
  it('applies strict priority: CLI > env > cueshelf.config.json > defaults', () => {
    withTempDir((dir) => {
      // Defaults when no config/env/cli
      const defaults = resolveServerConfig({
        argv: [],
        env: {},
        cwd: dir,
        configSearchDirs: [dir],
      });
      assert.equal(defaults.host, DEFAULT_HOST);
      assert.equal(defaults.port, DEFAULT_PORT);
      assert.equal(defaults.dataDir, DEFAULT_DATA_DIR);
      assert.equal(defaults.strictPort, false);
      assert.equal(defaults.configPath, null);

      // File config overrides defaults
      const cfgPath = path.join(dir, 'cueshelf.config.json');
      fs.writeFileSync(
        cfgPath,
        JSON.stringify({ host: '127.0.0.2', port: 9100, dataDir: './cfg-data' }),
        'utf8'
      );
      const fromFile = resolveServerConfig({
        argv: [],
        env: {},
        cwd: dir,
        configSearchDirs: [dir],
      });
      assert.equal(fromFile.host, '127.0.0.2');
      assert.equal(fromFile.port, 9100);
      assert.equal(fromFile.dataDir, './cfg-data');
      assert.equal(fromFile.configPath, cfgPath);

      // Env overrides file config
      const fromEnv = resolveServerConfig({
        argv: [],
        env: { HOST: '0.0.0.0', PORT: '9200', DATA_DIR: './env-data' },
        cwd: dir,
        configSearchDirs: [dir],
      });
      assert.equal(fromEnv.host, '0.0.0.0');
      assert.equal(fromEnv.port, 9200);
      assert.equal(fromEnv.dataDir, './env-data');

      // CLI overrides env and file config (both --flag value and --flag=value)
      const fromCli = resolveServerConfig({
        argv: ['--host', '127.0.0.3', '--port=9300', '--data-dir', './cli-data', '--strict-port'],
        env: { HOST: '0.0.0.0', PORT: '9200', DATA_DIR: './env-data' },
        cwd: dir,
        configSearchDirs: [dir],
      });
      assert.equal(fromCli.host, '127.0.0.3');
      assert.equal(fromCli.port, 9300);
      assert.equal(fromCli.dataDir, './cli-data');
      assert.equal(fromCli.strictPort, true);
    });
  });

  it('supports CUESHELF_CONFIG and rejects invalid ports', () => {
    withTempDir((dir) => {
      const customPath = path.join(dir, 'custom.json');
      fs.writeFileSync(customPath, JSON.stringify({ port: 9444 }), 'utf8');
      const resolved = resolveServerConfig({
        argv: [],
        env: { CUESHELF_CONFIG: customPath },
        cwd: dir,
        configSearchDirs: [],
      });
      assert.equal(resolved.port, 9444);
      assert.equal(resolved.configPath, customPath);

      assert.throws(() => {
        resolveServerConfig({
          argv: ['--port', '70000'],
          env: {},
          cwd: dir,
          configSearchDirs: [],
        });
      }, /Invalid port/);

      assert.throws(() => {
        resolveServerConfig({
          argv: [],
          env: { PORT: '0' },
          cwd: dir,
          configSearchDirs: [],
        });
      }, /Invalid port/);
    });
  });
});

describe('listenWithPortFallback', () => {
  it('auto-shifts on EADDRINUSE and throws when strictPort is true', async () => {
    const blocker = net.createServer();
    await new Promise<void>((resolve) => {
      blocker.listen(0, '127.0.0.1', () => resolve());
    });

    try {
      const addr = blocker.address();
      assert.ok(addr && typeof addr === 'object');
      const busyPort = addr.port;

      const fetchHandler = () => new Response('ok');

      // strictPort: true must fail with EADDRINUSE
      await assert.rejects(
        () =>
          listenWithPortFallback({
            fetch: fetchHandler,
            host: '127.0.0.1',
            port: busyPort,
            strictPort: true,
          }),
        (err: unknown) => (err as NodeJS.ErrnoException | undefined)?.code === 'EADDRINUSE'
      );

      // strictPort: false must shift to next free port
      const bound = await listenWithPortFallback({
        fetch: fetchHandler,
        host: '127.0.0.1',
        port: busyPort,
        strictPort: false,
      });
      try {
        assert.equal(bound.requestedPort, busyPort);
        assert.equal(bound.shifted, true);
        assert.ok(bound.port > busyPort);
      } finally {
        await new Promise<void>((resolve) => bound.server.close(() => resolve()));
      }
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });
});

describe('POST /api/internal/shutdown', () => {
  let client: DbClient;

  beforeEach(() => {
    client = createDbClient({ filename: ':memory:' });
  });

  afterEach(() => {
    client.closeWithCheckpoint();
  });

  it('returns 404 when disabled or token is shorter than 16 chars', async () => {
    const appNoToken = createApp({ db: client.db, shutdownToken: '' });
    const res1 = await appNoToken.request('/api/internal/shutdown', {
      method: 'POST',
      headers: { Origin: 'http://localhost' },
    });
    assert.equal(res1.status, 404);

    const appShortToken = createApp({ db: client.db, shutdownToken: 'short-token' });
    const res2 = await appShortToken.request('/api/internal/shutdown', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost',
        'X-CueShelf-Shutdown-Token': 'short-token',
      },
    });
    assert.equal(res2.status, 404);
  });

  it('returns 403 for missing or invalid token and 200 when valid', async () => {
    const token = '0123456789abcdef0123456789abcdef';
    let shutdownCalls = 0;
    const app = createApp({
      db: client.db,
      shutdownToken: token,
      onShutdown: () => {
        shutdownCalls += 1;
      },
    });

    // Missing token -> 403
    const missingRes = await app.request('/api/internal/shutdown', {
      method: 'POST',
      headers: { Origin: 'http://localhost' },
    });
    assert.equal(missingRes.status, 403);
    assert.equal(shutdownCalls, 0);

    // Wrong token (same length) -> 403
    const wrongRes = await app.request('/api/internal/shutdown', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost',
        'X-CueShelf-Shutdown-Token': 'fedcba9876543210fedcba9876543210',
      },
    });
    assert.equal(wrongRes.status, 403);
    assert.equal(shutdownCalls, 0);

    // Cross-origin CSRF still enforced on other /api/* routes
    const csrfRes = await app.request('/api/columns', {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'title=hack',
    });
    assert.equal(csrfRes.status, 403);

    // Valid token -> 200 { ok: true } and triggers async callback
    const okRes = await app.request('/api/internal/shutdown', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost',
        'X-CueShelf-Shutdown-Token': token,
      },
    });
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as { ok: boolean };
    assert.equal(body.ok, true);

    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(shutdownCalls, 1);
  });
});

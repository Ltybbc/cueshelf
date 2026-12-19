import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { createRepo, type CueShelfRepo } from './db/repo.js';
import { createAiRoute } from './routes/ai.js';
import { createColumnsRoute } from './routes/columns.js';
import { handleAppError } from './routes/errors.js';
import { createIoRoute } from './routes/io.js';
import { createItemsRoute } from './routes/items.js';
import { createSettingsRoute } from './routes/settings.js';
import { createTagsRoute } from './routes/tags.js';
import type { OllamaDeps } from './services/ollama.js';

export interface CreateAppOptions {
  db: DatabaseSync;
  repo?: CueShelfRepo;
  aiDeps?: OllamaDeps;
  webDistDir?: string;
  shutdownToken?: string;
  onShutdown?: () => void;
}

const MIN_SHUTDOWN_TOKEN_LENGTH = 16;

function tokensEqual(expected: string, provided: string | undefined): boolean {
  if (!provided) {
    return false;
  }
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

function resolveStaticPath(rootDir: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) {
    return null;
  }
  const cleaned = decoded.replace(/\\/g, '/').replace(/^\/+/, '');
  const candidate = path.resolve(rootDir, cleaned);
  const rel = path.relative(rootDir, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return candidate;
}

export function createApp(options: CreateAppOptions) {
  const repo = options.repo ?? createRepo(options.db);
  const resolvedDist = options.webDistDir
    ? path.resolve(options.webDistDir)
    : null;
  const indexHtmlPath = resolvedDist
    ? path.join(resolvedDist, 'index.html')
    : null;
  const hasWebDist = Boolean(indexHtmlPath && fs.existsSync(indexHtmlPath));
  const rawShutdownToken =
    options.shutdownToken !== undefined
      ? options.shutdownToken
      : (process.env['CUESHELF_SHUTDOWN_TOKEN'] ?? '');
  const activeShutdownToken =
    rawShutdownToken.length >= MIN_SHUTDOWN_TOKEN_LENGTH ? rawShutdownToken : null;

  const app = new Hono()
    .use('*', async (c, next) => {
      await next();
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('X-Frame-Options', 'DENY');
    })
    .use('/api/*', csrf())
    .onError(handleAppError)
    .get('/api/health', (c) => {
      return c.json({ ok: true, status: 'ok', version: '0.1.0' }, 200);
    })
    .route('/api/columns', createColumnsRoute(repo))
    .route('/api/items', createItemsRoute(repo))
    .route('/api/tags', createTagsRoute(repo))
    .route('/api/io', createIoRoute(options.db, repo))
    .route('/api/ai', createAiRoute(repo, options.aiDeps))
    .route('/api/settings', createSettingsRoute(repo))
    .post('/api/internal/shutdown', (c) => {
      if (!activeShutdownToken) {
        return c.json({ error: 'Not found' }, 404);
      }
      const provided = c.req.header('X-CueShelf-Shutdown-Token');
      if (!tokensEqual(activeShutdownToken, provided)) {
        return c.json({ error: 'Forbidden' }, 403);
      }
      if (options.onShutdown) {
        setTimeout(() => {
          options.onShutdown?.();
        }, 25);
      }
      return c.json({ ok: true }, 200);
    })
    .all('/api/*', (c) => {
      return c.json({ error: 'Not found' }, 404);
    })
    .get('*', (c) => {
      if (!hasWebDist || !resolvedDist || !indexHtmlPath) {
        return c.json({ error: 'Not found' }, 404);
      }

      if (c.req.path === '/api' || c.req.path.startsWith('/api/')) {
        return c.json({ error: 'Not found' }, 404);
      }

      const target =
        c.req.path === '/'
          ? indexHtmlPath
          : resolveStaticPath(resolvedDist, c.req.path);

      if (target === null) {
        return c.json({ error: 'Not found' }, 404);
      }

      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        const content = fs.readFileSync(target);
        c.header('Content-Type', getMimeType(target));
        if (c.req.path.startsWith('/assets/')) {
          c.header('Cache-Control', 'public, max-age=31536000, immutable');
        }
        return c.body(new Uint8Array(content), 200);
      }

      const html = fs.readFileSync(indexHtmlPath);
      c.header('Content-Type', 'text/html; charset=utf-8');
      return c.body(new Uint8Array(html), 200);
    });

  return app;
}

export type AppType = ReturnType<typeof createApp>;

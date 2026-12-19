import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerType } from '@hono/node-server';
import { createApp } from './app.js';
import { listenWithPortFallback, resolveServerConfig } from './config.js';
import { createDbClient } from './db/client.js';

function resolveWebDistDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '../../web/dist'),
    path.resolve(currentDir, '../web/dist'),
    path.resolve('web/dist'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return path.resolve('web/dist');
}

function formatHostForUrl(host: string): string {
  if (host.includes(':') && !host.startsWith('[')) {
    return `[${host}]`;
  }
  return host;
}

const config = resolveServerConfig();
const dbClient = createDbClient({ dataDir: config.dataDir });

let activeServer: ServerType | null = null;
let shuttingDown = false;
let shutdownFinished = false;

function finalizeExit(): void {
  if (shutdownFinished) {
    return;
  }
  shutdownFinished = true;
  try {
    dbClient.closeWithCheckpoint();
  } finally {
    process.exit(0);
  }
}

function shutdown(signal: string): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down CueShelf...`);

  const server = activeServer;
  if (!server) {
    finalizeExit();
    return;
  }

  const fallbackTimer = setTimeout(() => {
    const closeable = server as { closeAllConnections?: () => void };
    closeable.closeAllConnections?.();
    finalizeExit();
  }, 1500);
  fallbackTimer.unref();

  server.close(() => {
    clearTimeout(fallbackTimer);
    finalizeExit();
  });

  const idleCloseable = server as { closeIdleConnections?: () => void };
  idleCloseable.closeIdleConnections?.();
}

const app = createApp({
  db: dbClient.db,
  webDistDir: resolveWebDistDir(),
  shutdownToken: process.env['CUESHELF_SHUTDOWN_TOKEN'],
  onShutdown: () => shutdown('INTERNAL_SHUTDOWN'),
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

async function main(): Promise<void> {
  const bound = await listenWithPortFallback({
    fetch: app.fetch,
    host: config.host,
    port: config.port,
    strictPort: config.strictPort,
  });
  activeServer = bound.server;

  const url = `http://${formatHostForUrl(config.host)}:${bound.port}`;
  if (bound.shifted) {
    console.log(`Port ${bound.requestedPort} is in use; using port ${bound.port} instead.`);
  }
  console.log(`CueShelf listening on ${url}`);
  console.log(`CUESHELF_READY ${url}`);
}

main().catch((err) => {
  console.error('Failed to start CueShelf:', err instanceof Error ? err.message : err);
  try {
    dbClient.closeWithCheckpoint();
  } catch {
    // Ignore DB cleanup errors on startup failure.
  }
  process.exit(1);
});

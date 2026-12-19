import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdaptorServer, type ServerType } from '@hono/node-server';
import { z } from 'zod';

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 8787;
export const DEFAULT_DATA_DIR = './data';
export const MAX_PORT_SCAN_OFFSET = 20;
export const CONFIG_FILENAME = 'cueshelf.config.json';

export const ConfigFileSchema = z
  .object({
    host: z.string().trim().min(1).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    dataDir: z.string().trim().min(1).optional(),
  })
  .strict();

export type ConfigFile = z.infer<typeof ConfigFileSchema>;

export interface ResolveConfigOptions {
  argv?: string[];
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  configSearchDirs?: string[];
}

export interface ServerConfig {
  host: string;
  port: number;
  dataDir: string;
  strictPort: boolean;
  configPath: string | null;
}

interface ParsedCliArgs {
  host?: string;
  port?: number;
  dataDir?: string;
  strictPort?: boolean;
}

function parsePortValue(raw: string, source: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid port "${raw}" from ${source} (expected integer 1..65535).`);
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new Error(`Invalid port "${raw}" from ${source} (expected integer 1..65535).`);
  }
  return num;
}

function parseCliArgs(argv: string[]): ParsedCliArgs {
  const result: ParsedCliArgs = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg || !arg.startsWith('--')) {
      continue;
    }

    const eqIndex = arg.indexOf('=');
    const flag = eqIndex === -1 ? arg : arg.slice(0, eqIndex);
    const inlineValue = eqIndex === -1 ? undefined : arg.slice(eqIndex + 1);

    const readValue = (flagName: string): string => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error(`Missing value for CLI flag ${flagName}.`);
      }
      i += 1;
      return next;
    };

    switch (flag) {
      case '--host': {
        const value = readValue('--host').trim();
        if (!value) {
          throw new Error('CLI flag --host cannot be empty.');
        }
        result.host = value;
        break;
      }
      case '--port': {
        result.port = parsePortValue(readValue('--port'), '--port');
        break;
      }
      case '--data-dir': {
        const value = readValue('--data-dir').trim();
        if (!value) {
          throw new Error('CLI flag --data-dir cannot be empty.');
        }
        result.dataDir = value;
        break;
      }
      case '--strict-port': {
        if (inlineValue === undefined) {
          result.strictPort = true;
        } else if (inlineValue === 'true' || inlineValue === '1') {
          result.strictPort = true;
        } else if (inlineValue === 'false' || inlineValue === '0') {
          result.strictPort = false;
        } else {
          throw new Error(`Invalid boolean "${inlineValue}" for --strict-port.`);
        }
        break;
      }
      default:
        break;
    }
  }

  return result;
}

function getDefaultAppRootDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const normalized = currentDir.replace(/\\/g, '/');
  if (normalized.endsWith('/dist/server')) {
    return path.resolve(currentDir, '../..');
  }
  return path.resolve(currentDir, '..');
}

function readConfigFile(filePath: string): ConfigFile {
  const raw = fs.readFileSync(filePath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse config file "${filePath}": ${msg}`, { cause: err });
  }

  const validated = ConfigFileSchema.safeParse(parsed);
  if (!validated.success) {
    const issues = validated.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid config file "${filePath}": ${issues}`);
  }

  return validated.data;
}

function discoverConfigFile(
  env: NodeJS.ProcessEnv,
  cwd: string,
  configSearchDirs?: string[]
): { path: string; data: ConfigFile } | null {
  const explicit = env['CUESHELF_CONFIG']?.trim();
  if (explicit) {
    const resolved = path.resolve(cwd, explicit);
    if (!fs.existsSync(resolved)) {
      return null;
    }
    return { path: resolved, data: readConfigFile(resolved) };
  }

  const searchDirs = configSearchDirs ?? [cwd, getDefaultAppRootDir()];
  const seen = new Set<string>();
  for (const dir of searchDirs) {
    const candidate = path.resolve(dir, CONFIG_FILENAME);
    if (seen.has(candidate)) {
      continue;
    }
    seen.add(candidate);
    if (fs.existsSync(candidate)) {
      return { path: candidate, data: readConfigFile(candidate) };
    }
  }

  return null;
}

/**
 * Resolves CueShelf server config with strict priority:
 * CLI flags > env (HOST, PORT, DATA_DIR) > cueshelf.config.json > defaults.
 */
export function resolveServerConfig(options: ResolveConfigOptions = {}): ServerConfig {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();

  const fileConfig = discoverConfigFile(env, cwd, options.configSearchDirs);
  const cli = parseCliArgs(argv);

  const envHost = env['HOST']?.trim() || undefined;
  const envPortRaw = env['PORT']?.trim() || undefined;
  const envPort = envPortRaw !== undefined ? parsePortValue(envPortRaw, 'PORT') : undefined;
  const envDataDir = env['DATA_DIR']?.trim() || undefined;

  return {
    host: cli.host ?? envHost ?? fileConfig?.data.host ?? DEFAULT_HOST,
    port: cli.port ?? envPort ?? fileConfig?.data.port ?? DEFAULT_PORT,
    dataDir: cli.dataDir ?? envDataDir ?? fileConfig?.data.dataDir ?? DEFAULT_DATA_DIR,
    strictPort: cli.strictPort ?? false,
    configPath: fileConfig?.path ?? null,
  };
}

export interface ListenWithPortFallbackOptions {
  fetch: Parameters<typeof createAdaptorServer>[0]['fetch'];
  host: string;
  port: number;
  strictPort?: boolean;
  maxPortOffset?: number;
}

export interface BoundServer {
  server: ServerType;
  host: string;
  port: number;
  requestedPort: number;
  shifted: boolean;
}

function tryListenOnce(
  fetch: ListenWithPortFallbackOptions['fetch'],
  host: string,
  port: number
): Promise<BoundServer> {
  return new Promise((resolve, reject) => {
    const server = createAdaptorServer({ fetch });

    const onError = (err: Error) => {
      server.removeListener('listening', onListening);
      try {
        server.close();
      } catch {
        // Ignore cleanup failure for failed bind attempt.
      }
      reject(err);
    };

    const onListening = () => {
      server.removeListener('error', onError);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr !== null ? addr.port : port;
      resolve({
        server,
        host,
        port: actualPort,
        requestedPort: port,
        shifted: false,
      });
    };

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

export async function listenWithPortFallback(
  options: ListenWithPortFallbackOptions
): Promise<BoundServer> {
  const {
    fetch,
    host,
    port: requestedPort,
    strictPort = false,
    maxPortOffset = MAX_PORT_SCAN_OFFSET,
  } = options;

  const maxPort = strictPort ? requestedPort : Math.min(requestedPort + maxPortOffset, 65535);
  let lastError: unknown;

  for (let candidate = requestedPort; candidate <= maxPort; candidate += 1) {
    try {
      const bound = await tryListenOnce(fetch, host, candidate);
      return {
        ...bound,
        requestedPort,
        shifted: bound.port !== requestedPort,
      };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code !== 'EADDRINUSE' || strictPort) {
        throw err;
      }
      lastError = err;
    }
  }

  throw new Error(
    `Could not find an available port on ${host} in range ${requestedPort}..${maxPort}.`,
    { cause: lastError }
  );
}

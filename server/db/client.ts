import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrations.js';

export const DEFAULT_DB_FILENAME = 'cueshelf.db';

const txDepthMap = new WeakMap<DatabaseSync, number>();

export interface DbClientOptions {
  filename?: string;
  dataDir?: string;
  autoMigrate?: boolean;
}

export interface DbClient {
  db: DatabaseSync;
  filename: string;
  isMemory: boolean;
  closeWithCheckpoint: () => void;
}

export function resolveDbPath(dataDir?: string): string {
  const dir = dataDir ?? process.env['DATA_DIR'] ?? './data';
  return path.join(dir, DEFAULT_DB_FILENAME);
}

/**
 * Runs fn inside an atomic SQLite transaction (BEGIN IMMEDIATE / COMMIT / ROLLBACK).
 * Supports nested calls transparently via SAVEPOINT.
 */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const depth = txDepthMap.get(db) ?? 0;

  if (depth === 0) {
    db.exec('BEGIN IMMEDIATE');
    txDepthMap.set(db, 1);
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if connection is already closed/aborted.
      }
      throw err;
    } finally {
      txDepthMap.delete(db);
    }
  }

  const spName = `sp_tx_${depth}`;
  db.exec(`SAVEPOINT ${spName}`);
  txDepthMap.set(db, depth + 1);
  try {
    const result = fn();
    db.exec(`RELEASE SAVEPOINT ${spName}`);
    return result;
  } catch (err) {
    try {
      db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
      db.exec(`RELEASE SAVEPOINT ${spName}`);
    } catch {
      // Ignore savepoint cleanup errors.
    }
    throw err;
  } finally {
    txDepthMap.set(db, depth);
  }
}

function isInMemoryDb(db: DatabaseSync): boolean {
  try {
    const rows = db.prepare('PRAGMA database_list').all() as unknown as Array<{
      name?: string;
      file?: string;
    }>;
    const main = rows.find((row) => row.name === 'main');
    return !main?.file || main.file.length === 0;
  } catch {
    return true;
  }
}

/**
 * Runs WAL checkpoint (TRUNCATE) for file-backed databases and closes the connection.
 * Safe to call on :memory: databases.
 */
export function closeWithCheckpoint(db: DatabaseSync, isMemory?: boolean): void {
  const memory = isMemory ?? isInMemoryDb(db);
  try {
    if (!memory) {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    }
  } finally {
    db.close();
  }
}

export function createDbClient(options: DbClientOptions = {}): DbClient {
  const filename = options.filename ?? resolveDbPath(options.dataDir);
  const isMemory = filename === ':memory:' || filename.startsWith('file::memory:');

  let db: DatabaseSync | undefined;
  try {
    if (!isMemory) {
      fs.mkdirSync(path.dirname(filename), { recursive: true });
    }

    db = new DatabaseSync(filename);

    if (!isMemory) {
      db.exec('PRAGMA journal_mode = WAL');
    }
  } catch (err) {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore cleanup failure when opening/configuring DB failed.
      }
    }

    const code = (err as NodeJS.ErrnoException | undefined)?.code ?? '';
    const msg = err instanceof Error ? err.message : String(err);
    if (
      code === 'EACCES' ||
      code === 'EPERM' ||
      code === 'ERR_SQLITE_ERROR' ||
      /EACCES|EPERM|SQLITE_CANTOPEN|SQLITE_READONLY|unable to open database file|readonly database|permission denied/i.test(
        msg
      )
    ) {
      const targetDir = path.dirname(filename);
      throw new Error(
        `Unable to open or initialize SQLite database at "${filename}" (${msg}). Check read/write permissions on DATA_DIR ("${targetDir}") — for Docker bind-mounts on Linux, ensure the directory is writable by UID 1000 (node) or use the cueshelf_data named volume.`,
        { cause: err }
      );
    }
    throw err;
  }

  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  if (options.autoMigrate !== false) {
    runMigrations(db);
  }

  const activeDb = db;
  return {
    db: activeDb,
    filename,
    isMemory,
    closeWithCheckpoint: () => closeWithCheckpoint(activeDb, isMemory),
  };
}

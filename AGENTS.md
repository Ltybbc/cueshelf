# AGENTS.md — CueShelf Engineering Guide

CueShelf is a local-first board for reusable AI prompts (`{{var}}`), sanitized bookmarks, and Markdown notes. It runs in a single Node.js >= 22.13 container backed by a single SQLite + FTS5 database file, with zero cloud services and strictly opt-in local Ollama AI.

## Module Map

- `shared/` — Isomorphic TypeScript shared between backend and frontend:
  - `schemas.ts` — Zod validation schemas and inferred DTO types.
  - `prompt-vars.ts` — Single-pass `{{name}}`, `{{name=default}}`, `{{name|a|b}}`, `{{name:textarea}}` parser & renderer.
  - `url-sanitizer.ts` — `http:`/`https:` protocol enforcement and tracking parameter stripper.
- `server/` — Hono REST/RPC backend & static SPA server:
  - `index.ts` — HTTP server entrypoint (`127.0.0.1:8787` default), port auto-shift, `CUESHELF_READY`, graceful `WAL` checkpoint shutdown.
  - `config.ts` — Zod-validated config loader (`CLI > env > cueshelf.config.json > defaults`) + `listenWithPortFallback`.
  - `app.ts` — Hono app factory (`AppType`), security headers, `csrf()` guard, token-gated `POST /api/internal/shutdown`, SPA fallback.
  - `db/` — `node:sqlite` (`DatabaseSync`) client, `withTransaction` (`BEGIN IMMEDIATE` + `SAVEPOINT`), `schema.sql`, `migrations.ts`, `repo.ts`.
  - `routes/` — Modular Hono routes (`items`, `columns`, `tags`, `io`, `ai`, `settings`, `errors`).
  - `services/` — Netscape `bookmarks.html` parser, JSON/Markdown/`VACUUM INTO` hot-DB exporter, Ollama client.
- `web/` — React 19 + Tailwind CSS v4 Vite SPA:
  - `src/api/client.ts` — Typed Hono RPC client (`hc<AppType>('/')`).
  - `src/i18n/` — Typed EN/RU/ES localization core (`core.ts`, `index.tsx`, `locales/{en,ru,es}.ts`) with `Intl.PluralRules` and `Intl.DateTimeFormat`.
  - `src/components/` — Kanban/Grid boards, `ItemCard`, `PromptRunnerModal`, `ItemEditorModal`, `CommandPaletteModal`, `IoModal`, `SettingsModal`, `SafeMarkdown`.
- `launcher/windows/CueShelfTray.cs` — Zero-dep C# 5 WinForms system tray launcher compiled via system `csc.exe`.
- `scripts/` — Windows launcher build (`build-win-launcher.mjs`) and release ZIP packager (`package-win.mjs`).
- `tests/` — Fast `node:test` unit & integration suites against `:memory:` SQLite.

## Commands

```bash
npm run dev            # Concurrent Hono API (127.0.0.1:8787) + Vite dev server (127.0.0.1:5173)
npm run typecheck      # Strict TypeScript check for server/shared/tests and web
npm test               # Run all node:test suites via tsx
npm run check          # Full verification: typecheck + test
npm run build          # Clean dist/, compile server TS + copy schema.sql, build web/dist
npm run build:win-tray # Compile launcher/windows/CueShelfTray.cs -> release/cueshelf-win/CueShelf.exe
npm run package:win    # Build app + tray launcher + omit-dev node_modules + CueShelf-v0.1.0-win.zip
npm start              # Run production server from dist/server/index.js
```

## Hard Invariants (Do Not Break)

1. **Built-in SQLite only**: Use Node's native `node:sqlite` (`DatabaseSync`) with `WAL` mode, `foreign_keys = ON`, and `busy_timeout = 5000`. Never add native C++ SQLite addons (`better-sqlite3`, `sqlite3`) or external DB containers.
2. **Atomic writes**: Wrap multi-statement DB mutations in `withTransaction(db, fn)` (`server/db/client.ts`). Never perform async network I/O inside a SQLite transaction.
3. **FTS5 `rowid` alignment**: `items_fts.rowid` must always equal `items.rowid`. Delete/update FTS rows via `WHERE rowid = ?` (never scan `WHERE item_id = ?` on the `UNINDEXED` column), and keep `rebuildAllFts()` as a single `INSERT INTO items_fts ... SELECT` statement.
4. **Type-only RPC boundary**: Frontend code in `web/src/` may import from `shared/*`, and may ONLY `import type { AppType } from '../../../server/app.js'`. Never import runtime server modules into `web/`.
5. **0 MB VRAM by default**: Ollama calls in `server/services/ollama.ts` must check `ai_enabled === true`, send `keep_alive: 0` and `stream: false`, enforce `AbortSignal.timeout(...)`, and degrade cleanly without breaking FTS5 search or core CRUD.
6. **Security & localhost posture**: Keep default bind on `127.0.0.1` (`server/index.ts`, `docker-compose.yml`). Keep `csrf()` active on `/api/*`, sanitize all stored/rendered URLs via `url-sanitizer.ts`, and never introduce `dangerouslySetInnerHTML`, `eval`, or external CDN assets.
7. **Minimal dependency footprint**: Keep UI dependencies (`react`, `react-dom`, `lucide-react`) in `devDependencies` so production Docker `npm ci --omit=dev` installs only backend runtime packages.
8. **Centralized i18n**: Route all frontend UI strings (labels, placeholders, `aria-label`, `title`, confirms, toasts, Ollama error codes) through `useI18n()` / `web/src/i18n/` covering `en`, `ru`, and `es`; never translate or mutate user-authored SQLite data (columns, cards, tags).

## Testing Rules

- Every DB or API test must use isolated `createDbClient({ filename: ':memory:' })` and close via `closeWithCheckpoint()` in `afterEach`.
- Mock external HTTP calls (such as Ollama `fetchImpl`) via dependency injection (`OllamaDeps`) — tests must run 100% offline with zero network access.
- Same-origin mutating requests without `Content-Type: application/json` in `app.request(...)` tests must include `Origin: 'http://localhost'` (or `Sec-Fetch-Site: 'same-origin'`) to satisfy `csrf()`.
- Always run `npm run check && npm run build` before finishing changes.

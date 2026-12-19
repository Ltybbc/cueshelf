# CueShelf

Local-first board for reusable AI prompts, clean bookmarks, and developer notes — backed by a single SQLite file.

![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-FTS5%20%2B%20WAL-003B57?logo=sqlite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-4.7-E36002?logo=hono&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-1%20Container-2496ED?logo=docker&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

---

![CueShelf Kanban Board — Dark Theme](docs/screenshots/board-dark.png)
![CueShelf Prompt Runner — Live Variable Rendering](docs/screenshots/prompt-runner.png)
![CueShelf Command Palette — Instant FTS5 Search](docs/screenshots/command-palette.png)

## Why CueShelf

Most prompt managers and bookmark tools either require cloud accounts, ship Electron wrappers, or run background vector databases that eat RAM/VRAM.

CueShelf is built to stay out of your way:

- **1 container** (`node:22-alpine`), **0 extra system packages**
- **1 SQLite file** (`data/cueshelf.db`) using Node's built-in `node:sqlite`, `WAL` mode, and `FTS5`
- **0 cloud accounts, 0 telemetry, 0 external CDNs**
- **0 MB VRAM by default** — local AI is strictly opt-in and off out of the box

---

## Key Features

- **Prompt Runner (`{{var}}`)**: Supports 4 variable syntaxes with live single-pass rendering, `Ctrl+Enter` copy, and usage tracking:
  - `{{name}}` — plain text input
  - `{{name=default}}` — text input pre-filled with a default value
  - `{{name|opt1|opt2}}` — dropdown selector
  - `{{name:textarea}}` — multiline code/context input
- **Kanban & Grid Views**: Drag-and-drop card ordering, custom color-coded columns, pinning, and bulk move/tag/delete actions.
- **Instant FTS5 Search & `Ctrl+K` Command Palette**: Full-text search via SQLite `FTS5` (`unicode61` tokenizer + safe substring fallback), type filters, and multi-tag filtering.
- **Automatic Content Revisions**: Ring buffer of up to 10 snapshots per card with 1-click restore.
- **Smart Paste & Browser Bookmarklet**: Automatically strips tracking parameters (`utm_*`, `fbclid`, `gclid`, `yclid`, `mc_cid`, `mc_eid`, `si`) and enforces `http:` / `https:` URLs.
- **Zero Lock-In I/O**:
  - Netscape `bookmarks.html` preview & deduplicated import
  - CueShelf JSON export & merge/replace import
  - Markdown export
  - Hot SQLite `.db` backup via `VACUUM INTO`
- **Optional Local AI (Ollama)**: On-demand tag suggestions, 1–2 sentence summaries, prompt variablization, and wording tightening.
- **Zero-Dep Localization (i18n)**: Instant UI switching between **English, Русский, and Español** with native `Intl.PluralRules` / `Intl.DateTimeFormat`, keeping user-authored SQLite data untouched.
- **Windows Tray Launcher (`CueShelf.exe`)**: Native ~30 KB zero-dependency system tray launcher with single-instance guard, automatic port shifting, and graceful shutdown.
- **Easy Address & Port Configuration**: Configure `host`, `port`, and `dataDir` via CLI flags (`--port`), env vars (`CUESHELF_PORT`, `PORT`), `cueshelf.config.json`, or the tray menu.

---

## Quick Start

### Docker Compose (Recommended)

```bash
docker compose up -d
```

Open **`http://127.0.0.1:8787`**. Your database is persisted in the `cueshelf_data` Docker named volume (`/app/data/cueshelf.db`). If you prefer a host bind-mount (`./data:/app/data`), see the commented snippet in `docker-compose.yml`.

### Local Node.js (`>= 22.13.0`)

```bash
npm install
npm run build
npm start
```

Development and verification scripts:

```bash
npm run dev    # Hono API (127.0.0.1:8787) + Vite dev server (127.0.0.1:5173)
npm run check  # TypeScript typecheck (server + web) + unit/integration tests
```

### Windows Tray Launcher (GitHub Release ZIP)

1. Ensure **Node.js `>= 22.13.0`** is installed.
2. Download and extract **`CueShelf-v0.1.0-win.zip`** from GitHub Releases.
3. Double-click **`CueShelf.exe`** — it starts the local server in the background, adds a tray icon, and opens CueShelf in your default browser.

### Changing Address / Port

- **Docker Compose**: `CUESHELF_PORT=9090 docker compose up -d` (optional `CUESHELF_HOST=127.0.0.1`)
- **CLI flag**: `node dist/server/index.js --port 9090` (or add `--strict-port` to disable auto-shifting on `EADDRINUSE`)
- **Config file**: edit `cueshelf.config.json` (`{ "host": "127.0.0.1", "port": 9090, "dataDir": "./data" }`) or use **Change Address / Port...** in the `CueShelf.exe` tray menu.

---

## Optional Local AI (Ollama)

CueShelf works 100% offline without AI. If you want local AI assistance:

1. Open **Settings -> Local AI** in the UI, toggle **Enable Local AI (Ollama)**, and test your connection (`http://127.0.0.1:11434` by default).
2. If running CueShelf inside Docker against Ollama on the host, uncomment the `OLLAMA_BASE_URL` and `extra_hosts` lines in `docker-compose.yml`:
   ```yaml
   environment:
     - OLLAMA_BASE_URL=http://host.docker.internal:11434
   extra_hosts:
     - "host.docker.internal:host-gateway"
   ```

**Why this is safe on 8 GB VRAM GPUs:**

- **Off by default**: CueShelf makes zero requests to Ollama unless `ai_enabled` is explicitly turned on.
- **Immediate VRAM unload**: Every `/api/generate` call sends `keep_alive: 0`, freeing VRAM right after the response.
- **Bounded timeouts**: 10 s timeout on generation requests and 1.5 s on connection checks.
- **Full FTS5 fallback**: Search, filtering, and Prompt Runner never depend on AI availability.

---

## Privacy & Architecture

| Module | Purpose |
| --- | --- |
| `shared/` | Zod schemas, 4-syntax `{{var}}` parser/renderer, URL protocol & tracking sanitizer |
| `server/db/` | `node:sqlite` client (`WAL` + `busy_timeout`), schema migrations, FTS5 repository |
| `server/routes/` | Hono REST endpoints (`/api/items`, `/columns`, `/tags`, `/io`, `/ai`, `/settings`, `/health`) |
| `server/services/` | Netscape `bookmarks.html` parser, JSON/Markdown/hot-DB exporter, Ollama client |
| `web/` | React 19 + Tailwind CSS v4 SPA (Kanban/Grid, Prompt Runner, `Ctrl+K` palette, I/O, Settings) |
| `tests/` | `node:test` suites covering DB, API routes, Netscape import, Ollama fallback, Prompt vars, URL sanitizer |

**Security & Privacy Guarantees:**

- **Localhost-only by default**: `server/index.ts` and `docker-compose.yml` bind strictly to `127.0.0.1`.
- **Hardened HTTP & CSRF protection**: `csrf()` origin/fetch-site guard on `/api/*`, plus `X-Content-Type-Options: nosniff` and `X-Frame-Options: DENY` on all responses.
- **XSS-safe rendering**: Custom Markdown renderer (`SafeMarkdown.tsx`) builds React elements directly with zero `dangerouslySetInnerHTML`, `eval`, or `new Function`, and validates all links via `trySanitizeUrl`.
- **Zero telemetry**: No analytics, no external fonts or CDN assets, and no background outbound HTTP requests.

---

## License

[MIT](LICENSE)

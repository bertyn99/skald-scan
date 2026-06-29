# skald-scan Architecture

Self-hosted manga reader monorepo. Two Nuxt apps deploy to Cloudflare (Workers/Pages via Alchemy IaC) and share a Drizzle/SQLite schema + MangaDex API client + multi-source provider library.

## Repository layout

```
skald-scan/
├── apps/
│   ├── dashboard/          Admin operations app (port 3000). Owns all API routes, auth, queue handlers.
│   └── reader/             End-user reader (port 3001). Stateless BFF proxy to dashboard.
├── packages/
│   ├── shared/             @skald-scan/shared: Drizzle schema, enums, MangaDex client, types.
│   ├── sources/            @skald-scan/sources: 13-provider manga source library with orchestrator.
│   └── tmp/                Gitignored reference clones (consumet.ts). Not tracked, not imported.
├── docs/                   This file.
├── alchemy.run.ts          Root IaC: provisions DB (D1), STORAGE (R2), SESSIONS (KV), SYNC_QUEUE (Queue).
├── turbo.json              Task pipeline (build, lint, test, typecheck, deploy, destroy).
└── package.json            pnpm workspaces + catalog versions.
```

## Apps

### Dashboard (`apps/dashboard`, port 3000)

The admin operations center. Owns every write path and the full MangaDex sync pipeline.

**Stack**: Nuxt 3 + Nitro (cloudflare_module preset) + Drizzle ORM + D1 + Better Auth + Nuxt UI v3 + Tailwind v4.

**Modules**: `@nuxt/eslint`, `@nuxt/ui`, `@nuxt/image`, `evlog/nuxt`.

**Scheduled tasks**: `sync-chapters` runs every 30 minutes via Nitro's `scheduledTasks`.

#### API tiers (42 endpoints)

| Tier | Auth gate | Routes |
|------|-----------|--------|
| **Public** | None | `GET /api/manga/**`, `GET /api/health`, covers, page images |
| **User** | `requireAuthenticatedSession` | reading-progress, collections, profile, sync-status |
| **Admin** | `requireAdminRole` | manga CRUD, MangaDex import/sync, storage uploads, user management, stats |

Auth endpoints (`/api/auth/**`) bypass middleware entirely — handled by Better Auth catch-all.

#### Server structure

```
server/
├── api/                    42 route handlers (auth, manga, chapters, pages, admin, mangadex, storage, webhooks)
├── middleware/
│   ├── auth.ts             Attaches event.context.auth + authSession (skips /api/auth/**)
│   ├── cors.ts             CORS for reader URL + localhost
│   └── request-logger.ts   Structured request logging
├── plugins/
│   └── queue-handler.ts    Nitro cloudflare:queue hook — dispatches 4 message types with retry
├── services/               Queue job handlers (import-manga, sync-chapters, download-pages, extract-zip, scheduled-sync)
├── tasks/                  Nitro scheduled tasks (sync-chapters cron, seed-admin)
├── utils/                  9 modules: storage accessors, auth factory, drizzle client, logger, language, etc.
├── types/auth.d.ts         H3EventContext augmentation
└── seed/                   Admin seeding logic
```

#### Binding access pattern

Handlers never read `event.context.cloudflare.env` directly. All access goes through typed helpers in `server/utils/storage.ts`:

- `getDatabaseFromEvent(event)` / `getStorageFromEvent(event)` / `getSyncQueueFromEvent(event)` — throw if binding absent
- `requireAuthenticatedSession(event)` → 401 gate
- `requireAdminRole(event)` → 403 gate
- `readEventBody` / `readEventQuery` / `readEventParam` — check `event.context` first (test injection), fall back to h3

#### MangaDex sync pipeline

```
POST /api/mangadex/import
  → queue("import-manga")
    → handleImportManga()       fetch metadata, insert manga + mangaDexSync + translations
    → queue("sync-chapters")
      → handleSyncChapters()    fetch chapter list, upsert chapters
      → queue("download-pages") per new chapter
        → handleDownloadPages() download page images to R2

POST /api/storage/upload-zip
  → queue("extract-zip")
    → handleExtractZip()        extract zip/cbz to R2 page images

Cron (every 30 min)
  → server/tasks/sync-chapters.ts
    → handleScheduledSync()     find due manga, enqueue sync-chapters
```

Every worker checks `processedJobs` table for idempotency before doing work.

#### Auth flow

1. **Middleware** (`server/middleware/auth.ts`) runs on every request except `/api/auth/**`. Creates Better Auth instance via `getAuthFromEvent`, resolves session from headers/cookies.
2. **Better Auth** (`server/utils/auth.ts`) uses Drizzle adapter against shared `users/sessions/accounts/verifications` tables when `env.DB` is present; falls back to in-memory adapter for tests. Supports email/password + Bearer token plugin. Custom fields: `role` (admin/reader), `preferredLanguage`.
3. **Client** (`lib/auth.ts`) builds Better Auth browser client with `basePath: '/api/auth'`.

#### UI structure

```
app/
├── app.vue                 Root: <UApp><NuxtLayout><NuxtPage /></NuxtLayout></UApp>
├── app.config.ts           Nuxt UI theme: primary green, neutral slate
├── pages/                  10 pages (auth/sign-in, auth/forbidden, admin/*)
├── components/admin/       5 components (MangaAdminCard, ChapterList, SyncStatusBadge, etc.)
├── composables/            4 composables (useAuthClient, useAdminNav, useChapterZipUpload, etc.)
├── middleware/             2 route guards (admin.ts, guest.ts)
└── layouts/admin.vue       Sidebar layout
```

---

### Reader (`apps/reader`, port 3001)

Stateless BFF (backend-for-frontend) proxy. No database of its own, no auth storage, no business logic. Delegates everything to the dashboard.

**Stack**: Nuxt 4 + Nitro (cloudflare_module preset) + Nuxt UI v3 + Tailwind v4.

#### Proxy architecture

```
Browser → Reader server
           ├─ /api/proxy/[...]       Generic catch-all proxy → dashboard
           ├─ /api/mangadex/search   Server-side MangaDex search (calls dashboard)
           └─ /api/mangadex/import   Server-side import trigger (calls dashboard)
```

The proxy (`server/api/proxy/[...].ts`) strips `/api/proxy` prefix, normalizes path (adds `/api` if missing), forwards safelisted headers only (`authorization`, `content-type`, `accept`, `accept-language`, `user-agent`), sets per-origin CORS.

CORS is wide open (`*`) on `/api/**` in reader's `nuxt.config.ts` — by design, since the reader is a separate origin. Auth is handled by the proxied dashboard endpoints, not the reader.

#### Auth flow

Reader uses **Bearer token** auth against the dashboard's Better Auth instance:
1. `lib/auth.ts` creates Better Auth client pointed at `dashboardUrl/api/auth` with Bearer token
2. Token stored in `localStorage('skald-auth-token')` via `useAuthSession()` composable
3. Token forwarded through proxy via `Authorization` header

#### Offline architecture

Two-tier offline system:
1. **Service Worker** (`public/sw.js`) — cache-first for static assets, stale-while-revalidate for page images (500 MB LRU)
2. **`useOfflineCache` composable** — chapter-level offline cache: page bodies in Cache API (`skald-scan-pages-v2`), metadata in IndexedDB

#### Pages (8 routes)

| Route | Purpose |
|-------|---------|
| `/` | Landing hero |
| `/auth/sign-in` | Login form → Bearer token |
| `/auth/sign-up` | Registration form |
| `/library` | Browse/search local manga catalog |
| `/search` | Dual-mode: local catalog + MangaDex search |
| `/manga/:id` | Manga detail + chapter list with language filter |
| `/read/:mangaId/:chapterId` | Fullscreen page-by-page reader |
| `/shelf` | Continue Reading (reading progress) |

#### Key composables

| Composable | Role |
|------------|------|
| `useAuthSession` | Bearer token auth (sign in/up/out) |
| `useReaderLanguage` | Language resolution (5-level priority chain) |
| `useProgressSync` | Debounced reading progress sync (500ms) |
| `useOfflineCache` | Offline chapter cache (Cache API + IndexedDB, 500 MB LRU) |
| `useReader` | Current page/total page state tracking |

---

## Packages

### `@skald-scan/shared` (`packages/shared`)

Source-of-truth for the database schema, domain types, enums, and the MangaDex API client.

**Consumed as** `workspace:*` with `main`/`exports` pointing directly at `src/` (no build step for local dev; `tsc` emits to `dist/` but apps import from `src`).

#### Schema (Drizzle, sqlite/d1 dialect)

Split into 4 modules in `src/schema/`:

| Module | Tables | Purpose |
|--------|--------|---------|
| `auth.ts` | `users`, `accounts`, `verifications`, `sessions` | Better Auth tables |
| `catalog.ts` | `manga`, `chapters`, `pages`, `mangaDexSync`, `mangaTranslations` | Core manga catalog |
| `library.ts` | `collections`, `collectionManga`, `readingProgress` | User library |
| `jobs.ts` | `processedJobs` | Queue idempotency store |

**FTS5**: `manga_fts` and `manga_translations_fts` are manual virtual tables with triggers (`mangaFtsSql` / `mangaFtsStatements` in schema). NOT managed by drizzle-kit — apply raw SQL separately for fresh DBs.

**Migrations**: `pnpm --filter @skald-scan/shared generate` (runs `drizzle-kit generate`). Output in `packages/shared/drizzle/`. Existing migrations committed (`0000`…`0005`).

#### Constants & enums

| Export | Values |
|--------|--------|
| `MangaStatus` | `Ongoing`, `Completed`, `Hiatus`, `Cancelled` |
| `SyncStatus` | `Idle`, `Syncing`, `Error` |
| `UserRole` | `Admin`, `Reader` |
| `ChapterStatus` | `Available`, `Unavailable`, `Processing` |
| `Language` | `En`, `Ja`, `Ko`, `Zh`, `Fr`, `Es`, `EsLa`, `Pt`, `PtBr` |
| `DEFAULT_LANGUAGES` | `['en', 'fr', 'es', 'pt']` |
| `parseLanguageList` | Filters valid languages, falls back to DEFAULT_LANGUAGES |
| `parseAcceptLanguage` | RFC 7231 parser with q-weighting, region-stripping |

#### MangaDex client (`src/mangadex/client.ts`)

`MangaDexClient` class with rate-limit-aware retry, injectable fetch/sleep/random for testing. Methods: `searchManga`, `getManga`, `getMangaChapters`, `getAllMangaChapters`, `getChapterPages`, `getCoverArt`, `getAuthor`.

**Note**: `packages/sources` has its own copy of the MangaDex client (standalone, no shared dependency).

---

### `@skald-scan/sources` (`packages/sources`)

Standalone multi-source manga provider library. 13 providers, circuit breaker, fallback orchestrator. Fully independent — does NOT depend on `@skald-scan/shared`.

See [`packages/sources/README.md`](../packages/sources/README.md) for full documentation.

---

## Alchemy / Cloudflare infrastructure

### Root `alchemy.run.ts` — resource provisioning

App: `skald-scan-infra`. Provisions all Cloudflare resources.

| Binding | Resource | Name pattern | Used by |
|---------|----------|--------------|---------|
| `db` | D1Database | `skald-scan-${stage}-db` | dashboard, reader |
| `storage` | R2Bucket | `skald-scan-${stage}-manga` | dashboard, reader |
| `sessions` | KVNamespace | `skald-scan-${stage}-sessions` | dashboard |
| `syncQueue` | Queue | `skald-scan-${stage}-sync-queue` | dashboard |
| `syncDlq` | Queue (DLQ) | `skald-scan-${stage}-sync-dlq` | dashboard (dead letter) |

### App-level binding

Each app's `alchemy.run.ts` imports from root and attaches bindings:

**Dashboard**: `DB`→db, `STORAGE`→storage, `SESSIONS`→sessions, `SYNC_QUEUE`→syncQueue. Queue consumer: batchSize 5, maxConcurrency 5, maxRetries 3. Secrets: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `READER_URL`, `SEED_ADMIN_*`.

**Reader**: `DB`→db, `STORAGE`→storage. No secrets, no queue consumer.

---

## Build system

### Turborepo task pipeline

| Task | dependsOn | Cached | Persistent | Outputs |
|------|-----------|--------|------------|---------|
| `build` | `^build` | ✅ | — | `.nuxt/**`, `.output/**`, `dist/**` |
| `dev` | — | ❌ | ✅ | — |
| `lint` | `^build` | ✅ | — | — |
| `test` | `^build` | ✅ | — | — |
| `typecheck` | `^build` | ✅ | — | — |
| `deploy` | `^deploy` | ❌ | — | — |
| `destroy` | `^destroy` | ❌ | — | — |

All `^build` means "build dependencies first". If you add a task, wire it in `turbo.json` AND each package's `package.json` scripts.

### Commands

```bash
pnpm install          # also runs nuxt prepare in each app (postinstall)
pnpm dev              # turbo dev → dashboard :3000, reader :3001
pnpm build            # turbo build
pnpm typecheck        # turbo typecheck — run before lint
pnpm lint             # turbo lint
pnpm test             # turbo test — vitest run, non-watch
pnpm deploy:infra     # root alchemy.run.ts → D1, R2, KV, Queue
pnpm deploy:apps      # turbo deploy → alchemy deploy --app <dashboard|reader>
pnpm deploy           # deploy:infra then deploy:apps
```

CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck`, and `test`. Node 22, pnpm cached.

---

## Data flow

```
                    MangaDex API
                         ↓
              MangaDexClient (shared package)
                         ↓
         Dashboard API routes (server/api/)
                         ↓
        Queue dispatch via SYNC_QUEUE binding
                         ↓
    Queue workers (server/plugins/queue-handler.ts
                 → server/services/)
                         ↓
         Idempotency via processedJobs table
                         ↓
      ┌──────────────────────────────────┐
      │  D1 Database (skald-scan-db)     │
      │  R2 Storage (skald-scan-manga)   │
      └──────────────────────────────────┘
                         ↑
    Reader App → /api/proxy/* → Dashboard API
```

---

## Testing

- Vitest per-package. Dashboard: `server/__tests__/**/*.test.ts`. Shared: `src/__tests__/**/*.test.ts`. Reader: smoke `setup.test.ts`.
- Dashboard tests do **not** boot Nuxt — they import handler functions directly and construct fake `event` objects with `context.cloudflare.env`, `context.body`, `context.params`, `context.authSession`.
- `h3` and `drizzle-orm/d1` are frequently `vi.mock`ed at the top of test files.
- Reader's vitest sets `globals: true`; dashboard and shared do not — import `describe/it/expect` from `vitest` explicitly.

---

## Style

- ESLint via `@nuxt/eslint` with stylistic overrides: **`commaDangle: "never"`, `braceStyle: "1tbs"`**.
- 2-space indent, LF, UTF-8, trim trailing whitespace (`.editorconfig`).
- Imports from shared package use `@skald-scan/shared` (bare specifier). No relative paths into `packages/shared/src`.
- Tailwind v4 + Nuxt UI v3. CSS entry: `~/assets/css/main.css`.

# skald-scan Architecture

Self-hosted manga reader monorepo. Two Nuxt 4 apps deploy to Cloudflare Workers via Alchemy IaC and share a Drizzle/SQLite schema, a multi-source provider library, and a queue-driven sync pipeline.

## Repository layout

```
skald-scan/
├── apps/
│   ├── dashboard/          Admin operations app (port 3000). Owns all API routes, auth, queue handlers.
│   └── reader/             End-user reader (port 3001). Stateless BFF proxy to dashboard.
├── packages/
│   ├── shared/             @skald-scan/shared: Drizzle schema, enums, types.
│   ├── sources/            @skald-scan/sources: 13-provider manga source library with orchestrator.
│   └── tmp/                Gitignored reference clones (consumet.ts). Not tracked, not imported.
├── docs/                   This file.
├── infra/                  Alchemy units + one-shot `infra/stacks/github.ts` (CI credentials).
├── alchemy.run.ts          Composition root for the single `skald-scan` stack.
├── turbo.json              Task pipeline (build, lint, test, typecheck).
└── package.json            pnpm workspaces + catalog versions.
```

## Apps

### Dashboard (`apps/dashboard`, port 3000)

The admin operations center and sole API backend. Owns every write path, the multi-source sync pipeline, and Better Auth.

**Stack**: Nuxt 4 + Nitro (`cloudflare_module` preset) + Drizzle ORM + D1 + Better Auth + Nuxt UI v4 + Tailwind v4.

**Modules**: `@nuxt/eslint`, `@nuxt/ui`, `@nuxt/image`, `evlog/nuxt`.

**Scheduled tasks**: Cloudflare Cron Triggers on the dashboard Worker (`infra/Dashboard.ts` `crons`) fire Nitro `scheduled()`. Expressions live in `infra/dashboard-scheduled.ts` and must match `nitro.scheduledTasks`. `admit-download-wave` every 5 minutes; `sync-chapters` every 30 minutes → `server/tasks/sync-chapters.ts`.

#### API tiers (~52 endpoints)

Auth is opt-in per handler via `requireUserSession` (`requireAuthenticatedSession` / `requireAdminRole` wrappers). Middleware stores an optional session for public catalog reads; it does not block unauthenticated requests.

| Tier | Auth gate | Routes |
|------|-----------|--------|
| **Public** | None | `GET /api/manga/**`, covers, `GET /api/cover/external`, page images, CBZ download, `GET /api/health`, `GET /api/mangadex/search`. Non-admin chapter lists / page GET / CBZ are Available-only (`assertChapterReadable`). |
| **User** | `requireUserSession` (`requireAuthenticatedSession`) | reading-progress, collections, profile, manga sources, sync-status |
| **Admin** | `requireUserSession(event, { user: { role: 'admin' } })` (`requireAdminRole`) | manga CRUD, MangaDex/sources import, storage uploads, user management, stats, jobs |
| **Auth infra** | Bypass middleware | `ALL /api/auth/**` (`@nuxtjs/better-auth` handler) |

#### Server structure

```
server/
├── api/                    ~52 route handlers (manga, chapters, pages, admin, mangadex, sources, storage)
├── auth.config.ts          @nuxtjs/better-auth defineServerAuth (owns /api/auth/**)
├── middleware/
│   ├── auth.ts             Stores getRequestSession on authSession (skips /api/auth/**)
│   ├── cors.ts             CORS for reader URL + localhost
│   └── request-logger.ts   Structured request logging
├── plugins/
│   └── queue-handler.ts    Nitro cloudflare:queue hook — dispatches 5 message types with retry
├── services/               Queue job handlers + scheduled-sync
├── tasks/                  Nitro tasks (sync-chapters cron, seed-admin)
├── utils/                  storage accessors, auth factory, drizzle client, sources registry, sync-queue
├── types/auth.d.ts         H3EventContext augmentation
└── seed/                   Admin seeding logic (ensureSeedAdmin)
```

#### Binding access pattern

Handlers never read `event.context.cloudflare.env` directly. All access goes through typed helpers in `server/utils/storage.ts`:

- `getDatabaseFromEvent(event)` / `getStorageFromEvent(event)` / `getSyncQueueFromEvent(event)` — throw if binding absent
- `requireAuthenticatedSession(event)` → `requireUserSession(event)` + disabled 403
- `requireAdminRole(event)` → `requireUserSession(event, { user: { role: 'admin' } })` + disabled 403
- `readEventBody` / `readEventQuery` / `readEventParam` — check `event.context` first (test injection), fall back to h3

Use `getPrimarySourceRow(db, mangaId)` for source selection — picks lowest `syncPriority`, falls back to most recently synced.

#### Multi-source sync pipeline

```
POST /api/sources/import
  → prepareMangaImport()        insert stub manga + manga_sources immediately
  → queue("import-manga")
    → handleImportManga()       enrich metadata via getSources().listing().manga(), update manga + translations
    → queue("sync-chapters")
      → handleSyncChapters()    diff remote chapters, insert new ones as Pending
      → admitDownloadWave()     at most 10 Processing per Manga / 6 per Source;
                                skip Sources in cooldown so other Sources fill the wave;
                                if the wave is only a cooled Source, send with delaySeconds
        → queue("download-pages")
        → handleDownloadPages() ingest Worker: page images to R2; 429 cools the Source
                                (not a Download attempt); three real failures → Slot failover

POST /api/storage/upload-zip
  → queue("extract-zip")
    → handleExtractZip()        extract zip/cbz to R2 page images

POST /api/manga/:id/fallback
  → queue("resolve-fallback")
    → handleResolveFallback()   entity-resolution scoring (exact match-key High auto-link;
                                Mid soft candidates persisted in processed_jobs.metadata)
  → GET /api/manga/:id/fallback-candidates?jobId=
  → POST /api/manga/:id/sources/link   admin Link → manga_sources + sync-chapters

POST /api/manga/:id/sync-range
  → redownload chapters [from,to] from a linked FULL source (max 50)
  → Processing chapters from another source: cancel stale/incomplete download jobs,
    replace source provenance, set Pending, admitDownloadWave (not a queue fast path)
  → `{ queued, admitted }` — Jobs UI is processed_jobs (claim time), not Pending

Scheduled (CF Cron Triggers on dashboard Worker → Nitro scheduledTasks)
  → every 5 min: server/tasks/admit-download-wave.ts
    → admitDownloadWave()       reclaim leaked Processing, then pick due Pending
  → every 30 min: server/tasks/sync-chapters.ts
    → handleScheduledSync()     reclaim stuck Processing → Pending, admit wave,
                                find up to 5 due manga_sources, enqueue sync-chapters
```

**Queue message types**: `import-manga`, `sync-chapters`, `download-pages`, `extract-zip`, `resolve-fallback`.

Every worker checks `processedJobs` table for idempotency via `claimQueueJob` / `completeQueueJob` / `failQueueJob` (stuck-job reclaim after 15 min). Admin can cancel processing jobs via `POST /api/admin/jobs/:jobId/cancel`.

**Chapter identity (multi-source):**
- Unique on (`source_id`, `source_chapter_id`) — same logical chapter from two providers can exist, but **routine `sync-chapters` skips** inserting when `chapterNumber+language` is already Available or Processing from any source (prevents “cloned” libraries).
- `normalizeChapterTitle()` stores canonical titles (`Chapter 1`, not `Ch.001`).
- `download-pages` bails out if another chapter row for the same number+lang is already Available.
- Page image fetches send provider-aware Referer headers (e.g. MangaPill CDN requires `https://mangapill.com/`).

**Dev inline processing**: `server/utils/sync-queue.ts` dispatches to the queue and also processes inline in dev so local dev works without a queue consumer.

**Source access**:
- Routine sync / Import / download: `getSources()` from `server/utils/sources.ts` (singleton `createSources()`)
- Fallback discovery: `getSources().fallback()`
- Admin MangaDex search: `getSources().search(q, { sourceIds: ['mangadex'] })`

**Admin Jobs UI** (`/admin/jobs`): queue summary cards + client-filtered recent jobs table (type icon + tooltip, details modal). Filters do not refetch the whole page.

#### Auth flow

1. **Middleware** (`server/middleware/auth.ts`) runs on every request except `/api/auth/**`. Stores `getRequestSession(event)` on `event.context.authSession` for optional reads. Protected APIs call `requireUserSession` (`requireAuthenticatedSession` / `requireAdminRole`). `@nuxtjs/better-auth` handles `/api/auth/**` from `server/auth.config.ts`.
2. **Better Auth** (`server/utils/auth.ts`) uses Drizzle adapter against shared `users/sessions/accounts/verifications` tables when `env.DB` is present; falls back to in-memory adapter for tests. Supports email/password + Bearer token + admin plugin (`defaultRole: reader`). Custom fields: `role` (admin/reader), `preferredLanguage`. Access control for those roles lives in `apps/dashboard/auth/permissions.ts`.
3. **Client** (`app/auth.config.ts` + `adminClient()` + `useUserSession` / `useSignIn`) talks to `/api/auth` via `@nuxtjs/better-auth`. Route rules and page meta (`auth: { user: { role: 'admin' } }`) are navigation UX; API gates are the security boundary. Role mismatch is 403 (`error.vue` / `/auth/forbidden`).
4. **Seed admin** (`server/seed/seed-admin.ts`): `POST /api/admin/seed-admin` runs Nitro task `seed-admin` (`SEED_ADMIN_*` or JSON body). Unauthenticated bootstrap only while no enabled admin exists.

#### UI structure

```
app/
├── app.vue                 Root: <UApp><BetterAuthState><NuxtLayout><NuxtPage /></NuxtLayout></BetterAuthState></UApp>
├── error.vue               403 Access denied; other errors via UError
├── app.config.ts           Nuxt UI theme: primary green, neutral slate
├── pages/                  admin/* (library, import, sources, users, jobs, upload, settings), auth/*
├── components/admin/       Admin UI components
├── composables/            useAdminNav, useChapterZipUpload
└── layouts/admin.vue       Sidebar layout
```

---

### Reader (`apps/reader`, port 3001)

Stateless BFF (backend-for-frontend) proxy. No database of its own, no auth storage, no business logic. Delegates everything to the dashboard.

**Stack**: Nuxt 4 + Nitro (`cloudflare_module` preset) + Nuxt UI v4 + Tailwind v4.

#### Proxy architecture

```
Browser → Reader server
           ├─ /api/proxy/[...]       Generic catch-all proxy → dashboard
           ├─ /api/pages/[...]       Page images → dashboard media CDN (`w`/`q`/`f`/`fit`)
           ├─ /api/mangadex/search   Server-side MangaDex search (calls dashboard)
           └─ /api/sources/import   Multi-source import trigger (admin; reader proxies with Bearer)
```

The proxy (`server/api/proxy/[...].ts`):
1. Strips `/api/proxy` prefix
2. Normalizes path (adds `/api` if missing)
3. Forwards safelisted headers only (`authorization`, `content-type`, `accept`, `accept-language`, `user-agent`)
4. Sets per-origin CORS (reflects allowed origins — not global `*`)

Client URL helper (`app/utils/dashboardApi.ts`): `dashboardApi('/manga')` → `/api/proxy/api/manga`.

**Cloudflare bindings**: `DB` and `STORAGE` are provisioned in `alchemy.run.ts` but unused for page delivery — chapter images go through the dashboard media CDN. See [IMAGE-CDN.md](./IMAGE-CDN.md).

#### Auth flow

Reader uses **Bearer token** auth against the dashboard's Better Auth instance:
1. `app/auth.config.ts` (`auth.clientOnly`) points the Better Auth client at `dashboardUrl/api/auth` with a Bearer token
2. Token stored in `localStorage('skald-auth-token')` via `useAuthSession()` composable
3. Token forwarded through proxy via `Authorization` header when attached by the client

Auth pages exist (`/auth/sign-in`, `/auth/sign-up`) but are not linked from the main navigation.

#### Offline architecture

Two-tier offline system:
1. **Service Worker** (`public/sw.js`) — cache-first for static assets, stale-while-revalidate for page images (500 MB LRU)
2. **`useOfflineCache` composable** — chapter-level offline cache: page bodies in Cache API (`skald-scan-pages-v2`), metadata in IndexedDB

#### Pages

| Route | Purpose |
|-------|---------|
| `/` | Landing hero |
| `/auth/sign-in` | Login form → Bearer token |
| `/auth/sign-up` | Registration form |
| `/library` | Browse/search local manga catalog |
| `/search` | Dual-mode: local catalog + MangaDex search |
| `/manga/:id` | Manga detail + chapter list with language filter |
| `/read/:mangaId/:chapterId` | Fullscreen page-by-page reader |
| `/shelf` | Continue Reading (reading progress) — not in main nav |

#### Key composables

| Composable | Role |
|------------|------|
| `useAuthSession` | Bearer token auth (sign in/up/out) |
| `useReaderLanguage` | Language resolution (profile → cookie → Accept-Language → `en`) |
| `useProgressSync` | Debounced reading progress sync (500ms) |
| `useOfflineCache` | Offline chapter cache (Cache API + IndexedDB, 500 MB LRU) |
| `canReadChapter` | Stub — always allows (P3 credit gate placeholder) |

---

## Packages

### `@skald-scan/shared` (`packages/shared`)

Source-of-truth for the database schema, domain types, and enums. Catalog identity folding lives here (`normalizeMatchKey`); MangaDex HTTP lives in `@skald-scan/sources`.

**Consumed as** `workspace:*` with `main`/`exports` pointing directly at `src/` (no build step for local dev).

#### Schema (Drizzle, sqlite/d1 dialect)

Split into 4 modules in `src/schema/`:

| Module | Tables | Purpose |
|--------|--------|---------|
| `auth.ts` | `users`, `accounts`, `verifications`, `sessions` | Better Auth tables |
| `catalog.ts` | `manga`, `chapters`, `pages`, `manga_dex_sync` (legacy), `manga_sources`, `manga_translations` | Core manga catalog + multi-source sync |
| `library.ts` | `collections`, `collection_manga`, `reading_progress` | User library |
| `jobs.ts` | `processed_jobs` | Queue idempotency store |

**Multi-source model**: `manga_sources` is the current source-of-truth (one row per `(mangaId, sourceId)`), with `syncPriority`, `matchKey`, and folded-in sync fields. `manga.canonicalMatchKey` supports cross-provider dedup.

**FTS5**: `manga_fts` and `manga_translations_fts` are manual virtual tables with triggers. NOT managed by drizzle-kit.

**Migrations**: `pnpm --filter @skald-scan/shared generate`. Output in `packages/shared/drizzle/`. Alchemy applies `packages/shared/drizzle-d1/` on `pnpm deploy` / `pnpm dev`.

#### Constants & enums

| Export | Values |
|--------|--------|
| `MangaStatus` | `Ongoing`, `Completed`, `Hiatus`, `Cancelled` |
| `SyncStatus` | `Idle`, `Syncing`, `Error` |
| `UserRole` | `Admin`, `Reader` |
| `ChapterStatus` | `Available`, `Pending`, `Processing`, `Unavailable` |
| `Language` | `En`, `Ja`, `Ko`, `Zh`, `Fr`, `Es`, `EsLa`, `Pt`, `PtBr` |
| `SourceId` | Provider IDs matching `@skald-scan/sources` (`describe()` for kind + default languages) |

---

### `@skald-scan/sources` (`packages/sources`)

Standalone multi-source manga provider library. 13 Origins behind `createSources()` (`search` / `listing` / `pages` / `fallback` / `directory`). Fully independent — does NOT depend on `@skald-scan/shared` at runtime.

MangaDex HTTP (`MangaDexClient`) stays inside the package. Dashboard talks to `createSources()`, not the client.

| Kind | Providers |
|----------|-----------|
| **content** (12) | mangadex, comick, mangahere, mangapill, mangareader, asurascans, weebcentral, mangakakalot, comix, olympusxyz, flamecomics, japscan |
| **metadata** (1) | anilist |

**Dashboard wiring** (`server/utils/sources.ts`):
- `getSources()` — isolate singleton around `createSources()`
- `listing().manga()` / `listing().chapters()` / `pages()` — Sync / Import / download
- `search()` — Import grouping + Enrichment; `fallback()` — High auto-link / Mid admin review
- `describe()` / `directory` / `isContentSource()` — health and Content-only gates

See [`packages/sources/README.md`](../packages/sources/README.md) for full provider documentation.

---

## Alchemy / Cloudflare infrastructure

### `infra/` + `alchemy.run.ts` — one stack

Stack: `skald-scan`. `alchemy.run.ts` is the composition root; `infra/` holds D1, R2, KV, queues, the dashboard Worker (bindings + queue consumers), and the reader Worker (URL only). `alchemy dev` emulates D1/R2/KV/queues locally — do not `.ref()` live resources.

| Binding | Resource | Name pattern | Used by |
|---------|----------|--------------|---------|
| `db` | D1 Database | `skald-scan-${stage}-db` | dashboard |
| `storage` | R2 Bucket | `skald-scan-${stage}-manga` | dashboard |
| `cache` | KV Namespace | `skald-scan-${stage}-cache` | dashboard |
| `syncControlQueue` | Queue | `skald-scan-${stage}-sync-control-queue` | dashboard |
| `syncControlDlq` | Queue (DLQ) | `skald-scan-${stage}-sync-control-dlq` | dashboard |
| `syncDownloadQueue` | Queue | `skald-scan-${stage}-sync-download-queue` | dashboard |
| `syncDownloadDlq` | Queue (DLQ) | `skald-scan-${stage}-sync-download-dlq` | dashboard |

D1 migrations applied automatically from `packages/shared/drizzle-d1` on deploy (flat filenames — see ADR 0002 / YGG-17).

### App-level bindings

**Dashboard**: `DB`, `STORAGE`, `CACHE`, `SYNC_QUEUE`, `SYNC_DOWNLOAD_QUEUE`. Queue consumers: control `batchSize: 1` / download `batchSize: 5`. Secrets: `BETTER_AUTH_SECRET` / `NUXT_BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` / `NUXT_PUBLIC_SITE_URL`, `READER_URL`, `SEED_ADMIN_*`.

**Reader**: no Cloudflare data bindings (proxy-only). Custom domain `skaldscan.com`.

---

## Build system

### Turborepo task pipeline

| Task | dependsOn | Cached | Persistent | Outputs |
|------|-----------|--------|------------|---------|
| `build` | `^build` | yes | — | `.nuxt/**`, `.output/**`, `dist/**` |
| `lint` | `^build` | yes | — | — |
| `test` | `^build` | yes | — | — |
| `typecheck` | `^build` | yes | — | — |

### Commands

```bash
pnpm install          # also runs nuxt prepare in each app (postinstall)
pnpm dev              # alchemy dev → local D1/R2/KV/queues + dashboard :3000 + reader :3001
pnpm build            # turbo build
pnpm typecheck        # turbo typecheck — run before lint
pnpm lint             # turbo lint (apps only; shared/sources have no lint script)
pnpm test             # turbo test — vitest run, non-watch
pnpm deploy           # one stack (--stage prod by default)
pnpm destroy          # deletes D1/R2/KV/queues and both Workers
```

CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck`, and `test`. Node 22, pnpm cached. Deploy is `.github/workflows/deploy.yml`: `main` → `--stage prod`, PRs into `main` → `--stage preview`.

### Environment variables

| Variable | Where | Default |
|----------|-------|---------|
| `--stage bertyn --profile bertyn` | All alchemy CLI commands | required for live names |
| `BETTER_AUTH_SECRET` | Dashboard auth | required in prod (≥32 chars) |
| `NUXT_BETTER_AUTH_SECRET` | Dashboard auth (module) | aliases `BETTER_AUTH_SECRET` |
| `BETTER_AUTH_URL` | Dashboard public URL | `http://localhost:3000` |
| `NUXT_PUBLIC_SITE_URL` | Better Auth `baseURL` | same as `BETTER_AUTH_URL` |
| `READER_URL` | Reader origin (CORS) | `http://localhost:3001` |
| `SEED_ADMIN_*` | Bootstrap admin | see `.env.example` |
| `NUXT_PUBLIC_DASHBOARD_URL` | Dashboard runtime config | falls back to `BETTER_AUTH_URL` |
| `NUXT_PUBLIC_READER_URL` | Reader runtime config | `''` |
| `READER_CORS_ALLOW_ORIGINS` | Reader proxy CORS allowlist | comma-separated |

---

## Data flow

```
                    External manga APIs (13 providers)
                         ↓
              @skald-scan/sources (getSource / orchestrator)
                         ↓
         Dashboard API routes (server/api/)
                         ↓
        Queue dispatch via SYNC_QUEUE binding
                         ↓
    Queue workers (server/plugins/queue-handler.ts
                 → server/services/)
                         ↓
         Idempotency via processed_jobs table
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

| Package | Tests | Approach |
|---------|-------|----------|
| dashboard | 43 files in `server/__tests__/` | Handler-level, fake events via `fixtures.ts`, no Nuxt boot |
| shared | 6 files in `src/__tests__/` | Schema, match-key, timestamps, popularity |
| sources | 24 files in `src/__tests__/` | Per-provider mocks + orchestrator/registry/Fallback discovery; opt-in e2e |
| reader | 1 smoke file | Proxy path normalization + header forwarding |

- `h3` and `drizzle-orm/d1` are frequently `vi.mock`ed in dashboard tests.
- Reader vitest sets `globals: true`; dashboard and shared import from `vitest` explicitly.

---

## Style

- ESLint via `@nuxt/eslint` with stylistic overrides: **`commaDangle: "never"`, `braceStyle: "1tbs"`**.
- 2-space indent, LF, UTF-8, trim trailing whitespace (`.editorconfig`).
- Imports from shared package use `@skald-scan/shared` (bare specifier).
- Tailwind v4 + Nuxt UI v4. CSS entry: `~/assets/css/main.css`.

---

## Related documentation

| Document | Contents |
|----------|----------|
| [IMAGE-CDN.md](./IMAGE-CDN.md) | Media CDN query contract, jSquash pipeline, security rules |
| [DATA-ARCHITECTURE.md](./DATA-ARCHITECTURE.md) | Schema, ER model, data flows, FTS5, R2 keys, scaling limits |
| [D1-DEEP-DIVE.md](./D1-DEEP-DIVE.md) | D1 limits, write/read audits, growth projections, hardening |
| [QUEUE-DEEP-DIVE.md](./QUEUE-DEEP-DIVE.md) | Queue pipeline, fan-out, DLQ gap, tuning roadmap |

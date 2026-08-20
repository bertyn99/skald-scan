# AGENTS.md

High-signal context for OpenCode sessions working in `skald-scan`. Read this before touching code.

## What this is

pnpm + Turborepo monorepo for a self-hosted manga reader. Two Nuxt 4 apps deploy to Cloudflare (Workers via Alchemy IaC) and share a Drizzle/SQLite schema + multi-source manga provider library (`@skald-scan/sources`).

## Layout

```
apps/dashboard     Admin ops app (port 3000). Nuxt 4 + Better Auth + Drizzle. Owns all API routes.
apps/reader        End-user reader (port 3001). Client auth via Bearer; proxies `/api/proxy/*` → dashboard `/api/*`.
packages/shared    @skald-scan/shared: Drizzle schema, enums, types. Source-of-truth for the DB.
packages/sources   @skald-scan/sources: Multi-source manga provider library (13 providers + fallback orchestrator). Standalone.
packages/tmp       Gitignored reference clones (consumet.ts). Not tracked, not imported by app code.
infra/             Alchemy v2 resource units + typed `Infra` stack handle. Composition root is alchemy.run.ts.
stacks/            One-shot Alchemy stacks (GitHub CI credentials). Not part of turbo deploy.
alchemy.run.ts     Infra Stack (`Infra.make`). Dashboard `yield* Infra` then `Resource.ref` for bindings; reader `yield* Dashboard` for the admin URL.
```

Both shared packages are consumed as `workspace:*` and their `main`/`exports` point **directly at `src/`** (no build step for local dev). `packages/sources` is fully standalone — it does NOT depend on `packages/shared` at runtime. MangaDex HTTP lives only in sources (`MangaDexClient` + adapter).

## Commands

All run from repo root via Turborepo:

```bash
pnpm install          # also runs `nuxt prepare` in each app (postinstall)
pnpm dev              # turbo dev → dashboard :3000, reader :3001 (persistent)
pnpm build            # turbo build (depends on ^build)
pnpm typecheck        # turbo typecheck (depends on ^build) — run before lint
pnpm lint             # turbo lint (depends on ^build)
pnpm test             # turbo test (depends on ^build) — vitest run, non-watch
pnpm deploy:infra     # alchemy.run.ts → D1, R2, KV, Queues (stack skald-scan-infra, --stage ${STAGE:-prod})
pnpm deploy:apps      # turbo deploy → `alchemy deploy alchemy.run.ts` in dashboard then reader
pnpm deploy           # deploy:infra then deploy:apps (--stage prod)
pnpm deploy:github    # one-shot: mint CF API token + push GitHub Actions secrets (laptop, --profile admin)
pnpm destroy          # turbo destroy --ui=stream → apps first, then infra
# First cutover from Alchemy v1: append `-- --adopt` (do not run v1 destroy afterwards)
```

Run a single package or test:

```bash
pnpm --filter dashboard test
pnpm --filter @skald-scan/shared test:watch
# scoped turbo:
pnpm exec turbo run test --filter=dashboard
pnpm exec turbo run build --filter=reader
```

CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck`, and `test`. Node 22, pnpm cached. Deploy is `.github/workflows/deploy.yml`: `main` → `--stage prod`, PRs into `main` → `--stage preview` (one shared worker, last PR wins; not destroyed on close). Cloudflare API credentials are provisioned by `stacks/github.ts`.

## Turborepo task graph

`build`, `lint`, `test`, `typecheck` all `dependsOn: ["^build"]` — i.e. they build dependencies first. `dev`/`deploy`/`destroy` are not cached. Deploy/destroy are `cache: false` and ordered `^deploy` / `^destroy`. `destroy` runs reader before dashboard.

If you add a task, wire it in `turbo.json` AND each package's `package.json` scripts — Turborepo only discovers tasks that exist in both.

## Alchemy / Cloudflare bindings — READ THIS

Bindings are defined in `infra/` (`Infra.make` in `alchemy.run.ts`). Dashboard `yield* Infra` (typed stack outputs) then `Resource.ref` for D1/R2/KV/Queue bindings. Reader `yield* Dashboard` for the admin URL (no data bindings):

| Binding name (alchemy) | Resource | Used by |
|---|---|---|
| `DB` | D1 (`skald-scan-<stage>-db`) | dashboard |
| `STORAGE` | R2 (`skald-scan-<stage>-manga`) | dashboard |
| `CACHE` | KV (`skald-scan-<stage>-cache`) | dashboard (rate limits + catalog list cache via Nitro unstorage) |
| Page variants at ingest | jSquash (WASM in Worker) | dashboard (`server/utils/image-sharp.ts` → R2 `_400w` / `_800w` WebP) |
| `SYNC_QUEUE` | Queue (`skald-scan-<stage>-sync-control-queue`) | dashboard |
| `SYNC_DOWNLOAD_QUEUE` | Queue (`skald-scan-<stage>-sync-download-queue`) | dashboard |
| DLQs | `skald-scan-<stage>-sync-control-dlq` / `sync-download-dlq` | dashboard consumers |

v2 CLI has no `--app`. Pass the stack file, and **always** set `--stage` explicitly (`prod` for production, `preview` for PR deploys). v2's default stage is `dev_$USER`, which would create new resources. Local deploys: `STAGE=prod pnpm deploy` (Alchemy profile via `ALCHEMY_PROFILE`, default login profile). First adopt of existing `skald-scan-bertyn-*` resources is a separate cutover — production CI now targets `skald-scan-prod-*`.

One-time CI credentials (from a laptop, not Actions):

```bash
alchemy login --profile admin
pnpm deploy:github    # stacks/github.ts → CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
```

Deploy secrets for dashboard: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `READER_URL`, `SEED_ADMIN_*` (see `.env.example`).

**Queue binding**: production code uses `SYNC_QUEUE` via `getSyncQueueFromEvent` / `dispatchSyncQueueMessage`.
`alchemy dev` must not `Queue.ref` live infra queues — Cloudflare preview sessions cannot produce to a live queue. Dashboard mints local simulators when `ALCHEMY_DEV` is set.

**Queue handler**: `server/plugins/queue-handler.ts` handles `import-manga`, `sync-chapters`, `download-pages`, `extract-zip`, and `resolve-fallback`. Dev inline processing is in `server/utils/sync-queue.ts` via `dispatchSyncQueueMessage`.

**Scheduled sync**: Nitro `scheduledTasks` in `apps/dashboard/nuxt.config.ts` runs `server/tasks/sync-chapters.ts` every 30 minutes (not an HTTP cron route).

## Runtime access pattern (dashboard server)

Handlers never read `env` directly — they go through helpers in `server/utils/storage.ts`:

- `getCloudflareStorageEnv(event)` — throws if `event.context.cloudflare?.env` is missing.
- `getDatabaseFromEvent` / `getStorageFromEvent` / `getSyncQueueFromEvent` — typed accessors, each throws if its binding is absent.
- `requireAuthenticatedSession(event)` / `requireAdminRole(event)` — auth gates.
- `readEventBody` / `readEventQuery` / `readEventParam` — read from `event.context` first (tests inject via context), fall back to h3.

When adding a handler, reuse these; do not reach into `event.context.cloudflare.env.X` ad hoc.

## Auth

`apps/dashboard/server/utils/auth.ts` builds a Better Auth instance per-event via `getAuthFromEvent(event)`. It uses the Drizzle adapter against the shared `users`/`sessions` tables when `env.DB` is present, otherwise falls back to an in-memory adapter (used in tests / non-CF runtimes). `server/middleware/auth.ts` runs for everything except `/api/auth/**` and attaches `event.context.auth` + `event.context.authSession`. The `H3EventContext` augmentation lives in `server/types/auth.d.ts` — if you add fields to `authSession`, update that declaration.

`apps/dashboard/lib/auth.ts` is the browser-side Better Auth client (`basePath: '/api/auth'`). Dashboard **UI** is admin-only (`middleware: 'admin'`). Reader/mobile use Bearer token against the same `/api/auth` endpoints. API tier is mixed: reader role can access progress, collections, sync-status.

## API tiers (dashboard server)

| Tier | Examples | Who |
|---|---|---|
| Public catalog | `GET /api/manga/**`, pages, cover, `GET /api/cover/external`, CBZ download, `GET /api/health`, `GET /api/mangadex/search` | Anyone (guests included) |
| User | `GET/PUT /api/reading-progress`, `GET/POST /api/collections`, `GET /api/users/me`, `GET /api/manga/:id/sync-status` | Authenticated `reader` or `admin` (Bearer or cookie) |
| Admin | `/api/manga` writes, `/api/sources/*`, `/api/storage/*`, `/api/admin/*` | `admin` role only |

### Reader access model

Guests (no account) can browse, search, read, and download freely. Only **server-side progress tracking** and the **bookshelf** require authentication:

| Reader feature | Guest | Authenticated |
|---|---|---|
| Browse `/browse`, `/manga/:id` | ✅ Public | ✅ Public |
| Library `/library`, Shelf `/shelf`, `/downloads`, `/profile` | Sign-in CTA | ✅ Member data |
| Read `/read/:mangaId/:chapterId` | ✅ Starts page 1 | ✅ Resumes saved position |
| Download/offline (`useOfflineCache`) | Sign-in CTA | ✅ Device-local cache + `/downloads` |
| Progress sync (`useProgressSync`) | ❌ Skips (no token) | ✅ Debounced PUT |

`useProgressSync` and Member pages (`/library`, `/shelf`, `/downloads`, `/profile`) go through `useMemberAccess()` (`requireMember | guestOk`). Middleware hydrates policy only — no redirect-away. Guests see a sign-in CTA.

Reader proxy: `/api/proxy/<path>` → `dashboardUrl/api/<path>`. Catch-all is allowlisted to Catalog/Member/Auth (`apps/reader/server/utils/bff-allowlist.ts`); unknown paths 404. Pages stay on `/api/pages`. Proxy normalizes missing `/api` prefix and forwards HTTP status codes.

Admin UI Catalog mutations (Sync, Fallback, range, languages, Import) go through `useMangaOps()` — see `apps/dashboard/AGENTS.md`.

## Drizzle / migrations

- Schema lives in `packages/shared/src/schema/` — single source of truth.
- Dialect: `sqlite` (D1). Enums are string literals from `packages/shared/src/constants.ts`.
- Generate migrations: `pnpm --filter @skald-scan/shared generate` (runs `drizzle-kit generate`). Kit output lives in `packages/shared/drizzle/`. **Alchemy applies** from `packages/shared/drizzle-d1/` (flat filenames for `d1_migrations` continuity — see ADR 0002 / YGG-17). Kit RC5 may require `drizzle-kit up` before generate; do not point D1 `migrationsDir` at kit-v3 folders or at `Drizzle.Schema` `out`.
- Infra stack registers `Drizzle.providers()` and `Drizzle.Schema` (`infra/Db.ts`, `out` → `infra/drizzle`). That generate tree is **not** applied to D1. Copy new SQL into `drizzle-d1/` as the next unused `NNNN_*.sql` name.
- Alchemy applies migrations on `pnpm deploy:infra` via `migrationsDir` → `packages/shared/drizzle-d1` in `infra/Db.ts`. Keep the default `d1_migrations` table (do not switch to `drizzle_migrations`).
- `manga_fts` / `manga_translations_fts` are **manual FTS5 virtual tables** with triggers — NOT managed by drizzle-kit. Apply those raw statements separately if you set up a fresh DB.
- `processedJobs` table is the idempotency store for queue workers — every worker must check it before doing work (see `handleImportManga`).

## Multi-source sync flow

```
POST /api/sources/import
  → queue(import-manga)
    → handleImportManga()       fetch listing via getSources().listing().manga(), insert manga + manga_sources + translations
    → queue(sync-chapters)
      → handleSyncChapters()    diff remote chapters; skip chapterNumber+lang already Available/Processing
      → queue(download-pages)   only for unfinished chapters from this source
        → handleDownloadPages() download page images to R2 (skips if sibling Available)

POST /api/storage/upload-zip
  → queue(extract-zip)          unzip CBZ from temp R2 key into chapter pages

POST /api/manga/:id/fallback
  → queue(resolve-fallback)     entity-resolution: search → score → High auto-link / Mid admin review
  → GET /api/manga/:id/fallback-candidates?jobId=  poll Mid candidates from job metadata
  → POST /api/manga/:id/sources/link  admin confirms Mid → insert manga_sources + sync-chapters

POST /api/manga/:id/sync-range
  → redownload chapter range from a linked Content Source
  → if target chapter is Processing from another source: cancel stale/incomplete download jobs,
    replace provenance with the new source, then enqueue download-pages

Chapter-slot rules (`decideChapterSlot` in `server/utils/chapter-slot.ts`): fill / cover / replace
→ proceed | skipConcurrent | supersedeSibling | defer. download-pages, extract-zip, sync-chapters,
and sync-range call this — do not copy sibling-Available or takeover checks.
Available-sibling SQL is `findAvailableSibling` in `server/queries/chapters.ts`.

Catalog queries (`server/queries/catalog.ts`): list/search/detail take audience + status/genre/search.
Handlers must not assemble `catalogLayerFilters` / genre SQL. Layers: `guestCatalog` · `memberEngage` · `admin`
(`catalog-visibility.ts`). Discover uses `catalogConfidenceFilter()` — do not inline `likeCount + libraryCount >= 3`.
Like/Library writes use `assertEngageableManga` (memberEngage). `listDiscoverManga` applies Guest Catalog inside.
Import-resolution lookups live in `queries/sources` and `queries/manga`.

Source sync status (`sourceSyncPhasePatch` / `markSourceSyncing` / `markSourceIdle` / `markSourceError`
in `server/utils/source-sync-phase.ts`): Idle = no Sync Job in flight; Syncing = Sync Job in flight
(Page downloads may continue after Idle); Error = last Sync Job failed. Do not set
`mangaSources.syncStatus` in handlers.

Media CDN (`pageUrl` / `coverUrl` / `externalPreviewUrl` in `@skald-scan/shared`; SSRF in
`server/utils/media-ssrf.ts`; ingest+serve in `media-image.ts`; public GETs via `serveMediaOrThrow`;
cache headers via `mediaCachePolicy(kind)`). Do not 302 page GETs to upstream `imageUrl`.
Do not assemble `?w=` query strings in Vue. Covers must call `serveMediaOrThrow` (mirror/proxy
fallback stays in the cover route after a 404).

Scheduled (every 30 min via Nitro scheduledTasks)
  → server/tasks/sync-chapters.ts → handleScheduledSync()
    finds up to 5 due manga_sources rows, enqueues sync-chapters
```

Routine sync uses `getSources()` (dashboard isolate singleton around `createSources()`). Call `listing().manga()` / `listing().chapters()` / `pages()`. Fallback is `getSources().fallback()`. Import search is `getSources().search()` (groups Content Source listings; identity-trusted hits enrich in-process). Admin MangaDex search (`GET /api/mangadex/search`) is `getSources().search(q, { sourceIds: ['mangadex'] })`. Worker handlers must call `getSources()` — do not `createSources()` in a route.

**Chapter titles** are normalized via `normalizeChapterTitle()` (`Chapter N` / `Chapter N: subtitle`). Soft-delete clones with **Clean duplicates** (`POST .../prune-duplicate-chapters`).

**Source languages**: `getSources().describe(sourceId).defaultLanguages` — EN-only scrapers (FlameComics, MangaHere, …) do not inherit `[en,fr,es,pt]`. AniList is the only Metadata Source (`kind: 'metadata'`). JapScan is a Content Source even when Cloudflare blocks pages.

**Local FTS repair** (keeps data): stop `pnpm dev`, then `pnpm db:repair:fts`.

## Reader → Dashboard proxy

Reader has no DB/auth of its own. `apps/reader/server/api/proxy/[...].ts` forwards `/api/proxy/*` to `runtimeConfig.public.dashboardUrl` (default `http://localhost:3000`) **only for allowlisted Catalog, Member, and Auth paths** (`isAllowedBffRequest` in `server/utils/bff-allowlist.ts`). Unknown paths 404 — do not proxy `/api/admin`, `/api/sources`, `/api/storage`. Pages stay on `/api/pages` (separate allowlisted media route). CORS is applied **per-request** in the proxy (reflects allowed origins — not global `*`). Auth is handled by the proxied dashboard endpoints, not the reader. Client URLs go through `dashboardApi()`; do not hardcode `/api/proxy/...`.

## Testing

- vitest per-package. Dashboard: `server/__tests__/**/*.test.ts` (43 files). Shared: `src/__tests__/**/*.test.ts` (6 files). Sources: `src/__tests__/**/*.test.ts` (24 files). Reader has only a smoke `setup.test.ts`.
- Dashboard tests do **not** boot Nuxt — they import handler functions directly and construct fake `event` objects with `context.cloudflare.env`, `context.body`, `context.params`, `context.authSession`. Follow the `createEvent` pattern in `server/__tests__/fixtures.ts`.
- `h3` and `drizzle-orm/d1` are frequently `vi.mock`ed at the top of test files. Reader's vitest sets `globals: true`; dashboard and shared do not — import `describe/it/expect` from `vitest` explicitly.

## Style

- ESLint via `@nuxt/eslint` with stylistic overrides: **`commaDangle: "never"`, `braceStyle: "1tbs"`** (set per-app in each `nuxt.config.ts`). Match this — default ESLint/Prettier will reformat you.
- 2-space indent, LF, UTF-8, trim trailing whitespace (`.editorconfig`). Markdown keeps trailing whitespace.
- Imports from the shared package use the bare specifier `@skald-scan/shared` (configured via pnpm workspace + `exports`). Do not use relative paths into `packages/shared/src`.
- Tailwind v4 + Nuxt UI v4. CSS entry: `~/assets/css/main.css` in each app.

## Things that will trip you up

- **`postinstall` runs `nuxt prepare`** in both apps. Lint uses **Oxlint** (`.oxlintrc.json` per app, migrated from `@nuxt/eslint`). Nuxt apps keep the `@nuxt/eslint` module for stylistic defaults in `nuxt.config.ts`; `@nuxt/eslint-plugin` and `@stylistic/eslint-plugin` load via Oxlint `jsPlugins`.
- **App `tsconfig.json` files extend `./.nuxt/tsconfig.json`**, which only exists after `nuxt prepare`. Type-checking a clean clone without install will fail with missing references.
- **`dist/` in `packages/shared` is gitignored** but `tsc` emits there. Apps still import from `src`, so `dist` is effectively dead unless someone changes the `exports` field — don't rely on it.
- `.omo/` and `.sisyphus/` are agent runtime state (boulder plans, session lineage, evidence). Do not hand-edit; do not commit changes to them as part of a feature.
- `apps/reader/.nuxtrc` pins `@nuxt/test-utils` setup — leave it unless you know why.
- Crypto: handlers use global `crypto.randomUUID()` (available in Workers + Node 22). Don't import `node:crypto`.
- Deploy scripts take `--stage ${STAGE:-prod}`. CI: `main` → `prod`, PRs into `main` → `preview`. Do not omit `--stage` (v2 default is `dev_$USER`). Local profile: `ALCHEMY_PROFILE`. CI credentials: `pnpm deploy:github` once.

## Documentation

- **[README.md](README.md)** — quick start and repo overview
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — full architecture reference
- **[packages/sources/README.md](packages/sources/README.md)** — provider library docs

## Agent skills

### Issue tracker

Linear workspace `yggdraz` (team `YGG`) via the **Linear CLI only** — not Linear MCP. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`CONTEXT.md` + `docs/adr/` when present; always read `AGENTS.md`). See `docs/agents/domain.md`.

---

## NOTION TRACKING

> Suivi du projet dans Notion, DB "Client project".

### Page projet

- **Page Notion**: https://app.notion.com/p/Skaldscan-3b3827538c8a812e9db3c0fce3039a88
- **Page ID**: `3b382753-8c8a-812e-9db3-c0fce3039a88`

### Mettre a jour la page

```bash
# Lire la page (statut, notes)
ntn api v1/pages/3b382753-8c8a-812e-9db3-c0fce3039a88

# Mettre a jour le statut et les notes
ntn api v1/pages/3b382753-8c8a-812e-9db3-c0fce3039a88 -X PATCH properties:='{"Status":{"status":{"name":"Dev"}},"Notes":{"rich_text":[{"text":{"content":"..."}}]}}'

# Ajouter un block au body (heading_2, paragraph, bulleted_list_item...)
ntn api v1/blocks/3b382753-8c8a-812e-9db3-c0fce3039a88/children -X PATCH 'children[0][type]=heading_2' 'children[0][heading_2][rich_text][0][text][content]=Stat'
```

### Ajouter une tache a la todo globale (DB Taches)

Toute tache a faire se cree dans la DB Taches (`35782753-8c8a-8165-9068-eb0a4899acc6`) avec la relation `Projet` vers cette page. Elle apparait alors sur le kanban du projet.

```bash
ntn api v1/pages -X POST \
  parent[data_source_id]=35782753-8c8a-8108-99cd-000b85e41234 \
  properties:='{"Name":{"title":[{"text":{"content":"Titre de la tache"}}]},"Statut":{"status":{"name":"À faire"}},"Projet":{"relation":[{"id":"3b382753-8c8a-812e-9db3-c0fce3039a88"}]},"Priorité":{"select":{"name":"Moyenne"}},"Type":{"select":{"name":"Projet"}}}'
```

Statuts: À faire, En cours, En attente, Fait, Annulé. Priorites: Urgent, Haute, Moyenne, Basse. Types: Projet, Opérationnel, Contenu, Administratif.

Prochaine tache connue: voir backlog Linear workspace `yggdraz`.

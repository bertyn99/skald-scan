# AGENTS.md

High-signal context for OpenCode sessions working in `skald-scan`. Read this before touching code.

## What this is

pnpm + Turborepo monorepo for a self-hosted manga reader. Two Nuxt 4 apps deploy to Cloudflare (Workers via Alchemy IaC) and share a Drizzle/SQLite schema + multi-source manga provider library (`@skald-scan/sources`).

## Layout

```
apps/dashboard     Admin ops app (port 3000). Nuxt 4 + Better Auth + Drizzle. Control-queue consumer + download producers.
apps/ingest        Download ingest. Local/preview: Cloudflare Worker queue consumer. Prod Coolify: Hono + pnpm (`pnpm --filter ingest start`), HTTP pull, jSquash q74 method 6.
apps/reader        End-user reader (port 3001). Client auth via Bearer; proxies `/api/proxy/*` → dashboard `/api/*`.
                   Three Workers (ADR 0003): dashboard, ingest, reader. Do not merge dashboard + ingest.
packages/shared    @skald-scan/shared: Drizzle schema, enums, types. Source-of-truth for the DB.
packages/sources   @skald-scan/sources: Multi-source manga provider library (13 providers + fallback orchestrator). Standalone.
packages/ingest    @skald-scan/ingest: ingest domain (handlers, wave, encode). Worker + Coolify runtime share this package.
packages/tmp       Gitignored reference clones (consumet.ts). Not tracked, not imported by app code.
infra/             Alchemy units (D1, R2, KV, queues, dashboard, ingest, reader) + one-shot `infra/stacks/github.ts` CI credentials.
alchemy.run.ts     Composition root for the single `skald-scan` stack.
```

Both shared packages are consumed as `workspace:*` and their `main`/`exports` point **directly at `src/`** (no build step for local dev). `packages/sources` is fully standalone — it does NOT depend on `packages/shared` at runtime. MangaDex HTTP lives only in sources (`MangaDexClient` + adapter).

## Commands

All run from repo root. `dev` / `deploy` / `destroy` are Alchemy (one stack). `build` / `lint` / `test` / `typecheck` are Turborepo:

```bash
pnpm install          # also runs `nuxt prepare` in each app (postinstall)
pnpm dev              # alchemy dev → local D1/R2/KV/queues + dashboard :3000 + ingest worker + reader :3001
pnpm build            # turbo build (depends on ^build)
pnpm typecheck        # turbo typecheck (depends on ^build) — run before lint
pnpm lint             # turbo lint (depends on ^build)
pnpm test             # turbo test (depends on ^build) — vitest run, non-watch
pnpm deploy           # alchemy deploy alchemy.run.ts (--stage ${STAGE:-prod})
pnpm deploy:github    # one-shot: mint CF API token + push GitHub Actions secrets (laptop, --profile admin)
pnpm destroy          # alchemy destroy — deletes D1/R2/KV/queues AND both Workers
# First cutover from the old 3-stack layout: append `-- --adopt`.
# After that succeeds, drop leftover state (does not delete Cloudflare resources):
#   alchemy state clear --stack dashboard --stage prod --yes
#   alchemy state clear --stack reader --stage prod --yes
#   alchemy state clear --stack skald-scan-infra --stage prod --yes
# Repeat for `--stage preview` / `--stage bertyn` if those stages exist.
# Never `alchemy destroy` those old stack names.
```

Run a single package or test:

```bash
pnpm --filter dashboard test
pnpm --filter @skald-scan/shared test:watch
# scoped turbo:
pnpm exec turbo run test --filter=dashboard
pnpm exec turbo run build --filter=reader
```

CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck`, and `test`. Node 22, pnpm cached. Deploy is `.github/workflows/deploy.yml`: `main` → `--stage prod`, PRs into `main` → `--stage preview` (one shared worker, last PR wins; not destroyed on close). Cloudflare API credentials are provisioned by `infra/stacks/github.ts`.

## Turborepo task graph

`build`, `lint`, `test`, `typecheck` all `dependsOn: ["^build"]` — i.e. they build dependencies first. `dev` is Alchemy at the repo root (not a turbo task). If you add a turbo task, wire it in `turbo.json` AND each package's `package.json` scripts — Turborepo only discovers tasks that exist in both.

## Alchemy / Cloudflare bindings — READ THIS

One stack. `alchemy.run.ts` is the composition root; resource units live in `infra/` (`Db`, `Storage`, `Cache`, `Queues`, `Dashboard`, `Ingest`, `Reader`). Bind D1/R2/KV on dashboard and ingest. Reader has no data bindings — it only needs the dashboard URL. Do not `.ref()` live resources and do not `Alchemy.remote()` D1/R2/KV/queues; `alchemy dev` emulates them locally.

| Binding name (alchemy) | Resource | Used by |
|---|---|---|
| `DB` | D1 (`skald-scan-<stage>-db`) | dashboard + ingest |
| `STORAGE` | R2 (`skald-scan-<stage>-manga`) | dashboard + ingest |
| `CACHE` | KV (`skald-scan-<stage>-cache`) | dashboard (auth + catalog cache); ingest (Source courtesy window + cooldown) |
| Page ingest | jSquash WASM q74 method 6 (Worker `?module`; Coolify Node compile-from-file). Sharp is not used. | `storeIngestedPage` → one full-res WebP; reader `?w=` on demand |
| `SYNC_QUEUE` | Queue (`skald-scan-<stage>-sync-control-queue`) | dashboard |
| `SYNC_DOWNLOAD_QUEUE` | Queue (`skald-scan-<stage>-sync-download-queue`) | dashboard produces. Local/preview: ingest Worker consumer. Prod Coolify: HTTP pull. One consumer type per queue — do not enable HTTP pull until Coolify is live, and do not run Worker + HTTP pull together. |
| DLQs | `skald-scan-<stage>-sync-control-dlq` / `sync-download-dlq` | dashboard (control); ingest (download) |

v2 CLI has no `--app`. Pass the stack file, and **always** set `--stage` explicitly (`prod` for production, `preview` for PR deploys). v2's default stage is `dev_$USER`, which would create new resources. Local: `pnpm dev` (simulators under `.alchemy/local`). Production-shaped deploy: `STAGE=prod pnpm deploy` (Alchemy profile via `ALCHEMY_PROFILE`). Production CI targets `skald-scan-prod-*`.

One-time CI credentials (from a laptop, not Actions):

```bash
alchemy login --profile admin
pnpm deploy:github    # infra/stacks/github.ts → CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
```

Deploy secrets for dashboard: `BETTER_AUTH_SECRET` (also `NUXT_BETTER_AUTH_SECRET`), `BETTER_AUTH_URL` (also `NUXT_PUBLIC_SITE_URL`), `READER_URL`, `SEED_ADMIN_*` (see `.env.example`).

**Queue binding**: production code uses `SYNC_QUEUE` via `getSyncQueueFromEvent` / `dispatchSyncQueueMessage`. Local queues are the Alchemy simulators from the same stack.

**Queue handler**: dashboard `server/plugins/queue-handler.ts` handles control types (`import-manga`, `sync-chapters`, `resolve-fallback`, …). `download-pages` / `extract-zip` are consumed by `apps/ingest`. Dev inline processing is in `server/utils/sync-queue.ts` via `dispatchSyncQueueMessage` (download messages are never inlined).

**Scheduled sync**: Cloudflare Cron Triggers on the dashboard Worker (`crons` in `infra/Dashboard.ts`, expressions in `infra/dashboard-scheduled.ts`) fire Nitro `scheduled()`. Keys must match `nitro.scheduledTasks` in `apps/dashboard/nuxt.config.ts`. `admit-download-wave` every 5 minutes, `sync-chapters` every 30 minutes, `maintain-popularity` at :15/:45, `prune-processed-jobs` at 03:00 UTC. `scheduledTasks` alone does not register CF triggers. Not HTTP cron routes.

## Runtime access pattern (dashboard server)

Handlers never read `env` directly — they go through helpers in `server/utils/storage.ts`:

- `getCloudflareStorageEnv(event)` — throws if `event.context.cloudflare?.env` is missing.
- `getDatabaseFromEvent` / `getStorageFromEvent` / `getSyncQueueFromEvent` — typed accessors, each throws if its binding is absent.
- `requireAuthenticatedSession(event)` / `requireAdminRole(event)` — `requireUserSession` gates (disabled check on top).
- `readEventBody` / `readEventQuery` / `readEventParam` — read from `event.context` first (tests inject via context), fall back to h3.

When adding a handler, reuse these; do not reach into `event.context.cloudflare.env.X` ad hoc.

## Auth

`apps/dashboard/server/utils/auth.ts` owns Better Auth **options** (`createAuthOptions` / `createAuth` for seed). `@nuxtjs/better-auth` owns `/api/auth/**` from `server/auth.config.ts` (`defineServerAuth` → `createAuthOptions`). Adapter is `@better-auth/drizzle-adapter/relations-v2` against the shared `users`/`sessions` tables when `env.DB` is present, otherwise an in-memory adapter (tests / non-CF runtimes). `server/middleware/auth.ts` skips `/api/auth/**` and stores `getRequestSession(event)` on `event.context.authSession`. Protected APIs call `requireUserSession` via `requireAuthenticatedSession` / `requireAdminRole`. The `H3EventContext` augmentation lives in `server/types/auth.d.ts`.

Dashboard UI uses `useUserSession()` / `useSignIn()` from the module (`app/auth.config.ts` + `adminClient()`). Session lifetime is `session.expiresIn` + `session.cookieCache` in `createAuthOptions` (returned from `server/auth.config.ts`). Server plugins are `bearer()` + `admin()` (`defaultRole: reader`, `adminRoles: [admin]`). Dashboard **pages** are admin-only via module field matching (`auth: { user: { role: 'admin' } }` on page meta + page `routeRules`). Role mismatch is a 403 (`app/error.vue` shows `AuthAccessDenied`); unauthenticated users go to `/auth/sign-in`. Do not set `'/**': { auth: 'user' }` — Nitro would apply that to app-owned `/api/**` and 403 public catalog JSON. Reader is `auth.clientOnly` against this dashboard; pages/components read `useUserSession()`, and Bearer tokens go in `localStorage('skald-auth-token')`. Do not register `adminClient()` on the reader. API tier is mixed: reader role can access progress, collections, sync-status.

## API tiers (dashboard server)

| Tier | Examples | Who |
|---|---|---|
| Public catalog | `GET /api/manga/**`, pages, cover, `GET /api/cover/external`, CBZ download, `GET /api/health`, `GET /api/mangadex/search` | Anyone (guests included) |
| User | `GET/PUT /api/reading-progress`, `GET/POST /api/collections`, `GET /api/users/me`, `GET /api/manga/:id/sync-status`, `GET/POST /api/proposals`, `GET/POST /api/reports`, `GET/POST /api/app-reports` | Authenticated `reader` or `admin` (Bearer or cookie) |
| Admin | `/api/manga` writes, `/api/sources/*`, `/api/storage/*`, `/api/admin/*` (inbox, proposals, reports, app-reports) | `admin` role only |

### Reader access model

Guests (no account) can browse, search, read, and download freely. Only **server-side progress tracking** and the **bookshelf** require authentication:

| Reader feature | Guest | Authenticated |
|---|---|---|
| Browse `/browse`, `/manga/:id` | ✅ Public | ✅ Public |
| Propose `/propose`, Report a problem, Report a bug `/reports` | Sign-in CTA | ✅ Catalog Proposal / Catalog Report / App Report tickets |
| Library `/library`, Shelf `/shelf`, `/downloads`, `/profile` | Sign-in CTA | ✅ Member data |
| Read `/read/:mangaId/:chapterId` | ✅ Starts page 1 | ✅ Resumes saved position |
| Download/offline (`useOfflineCache`) | Sign-in CTA | ✅ Device-local cache + `/downloads` |
| Progress sync (`useProgressSync`) | ❌ Skips (no token) | ✅ Debounced PUT |

`useProgressSync` and Member pages (`/library`, `/shelf`, `/downloads`, `/profile`) go through `useMemberAccess()` (`requireMember | guestOk`). Middleware hydrates policy only — no redirect-away. Guests see a sign-in CTA.

Reader proxy: `/api/proxy/<path>` → `dashboardUrl/api/<path>`. Catch-all is allowlisted to Catalog, Member, and Auth (`apps/reader/server/utils/bff-allowlist.ts`); unknown paths 404. Do not proxy `/api/auth/admin` (Better Auth admin plugin). Pages stay on `/api/pages`. Proxy normalizes missing `/api` prefix and forwards HTTP status codes.

Admin UI Catalog mutations (Sync, Fallback, range, languages, Import) go through `useMangaOps()` — see `apps/dashboard/AGENTS.md`.

## Drizzle / migrations

- Schema lives in `packages/shared/src/schema/` — single source of truth.
- Dialect: `sqlite` (D1). Enums are string literals from `packages/shared/src/constants.ts`.
- Generate migrations: `pnpm --filter @skald-scan/shared generate` (runs `drizzle-kit generate`). Kit output lives in `packages/shared/drizzle/`. **Alchemy applies** from `packages/shared/drizzle-d1/` (flat filenames for `d1_migrations` continuity — see ADR 0002 / YGG-17). Copy new SQL into `drizzle-d1/` as the next unused `NNNN_*.sql` name. Do not point D1 `migrationsDir` at the kit folder.
- Alchemy applies migrations on `pnpm deploy` / `pnpm dev` via `migrationsDir` → `packages/shared/drizzle-d1` in `infra/Db.ts`. Keep the default `d1_migrations` table (do not switch to `drizzle_migrations`).
- `manga_fts` / `manga_translations_fts` are **manual FTS5 virtual tables** with triggers — NOT managed by drizzle-kit. Apply those raw statements separately if you set up a fresh DB.
- `processedJobs` table is the idempotency store for queue workers — every worker must check it before doing work (see `handleImportManga`).

## Multi-source sync flow

```
POST /api/sources/import
  → queue(import-manga)
    → handleImportManga()       fetch listing via getSources().listing().manga(), insert manga + manga_sources + translations
    → queue(sync-chapters)
      → handleSyncChapters()    diff remote chapters; skip chapterNumber+lang already Available/Processing/Pending
      → admit Download wave     Fill order, at most 10 Processing per Manga, at most 6 in-flight per Source with stagger.
                                Skip a Source in CACHE cooldown when other Sources can fill; if the
                                wave is only that Source, send download-pages with delaySeconds =
                                remaining cooldown (plus stagger). Already-queued Jobs retry-after.
        → handleDownloadPages() download page images to R2 (skips if sibling Available).
                                Source window is one acquire per Chapter (`pages()`), not per page image.
                                HTTP 429 or a full window cools that Source; CF retries the same Job.
                                429 is not a Download attempt and does not Slot-failover.
        → three failures on the assigned Source: Slot failover live-lists the next ranked
          Content Source for that Chapter slot, replaces provenance (oneshot), resets attempts;
          no candidate → Unavailable. Same-Source retries stay Pending with backoff until then.

POST /api/storage/upload-zip
  → queue(extract-zip)          unzip CBZ from temp R2 key into chapter pages

POST /api/manga/:id/fallback
  → queue(resolve-fallback)     entity-resolution: search → score → High auto-link / Mid admin review
  → GET /api/manga/:id/fallback-candidates?jobId=  poll Mid candidates from job metadata
  → POST /api/manga/:id/sources/link  admin confirms Mid → insert manga_sources + sync-chapters

POST /api/manga/:id/sync-range
  → redownload chapter range from a linked Content Source
  → if target chapter is Processing from another source: cancel stale/incomplete download jobs,
    replace provenance with the new source, set Pending, admitDownloadWave
  → HTTP never dispatches download-pages; courtesy (10/manga, 3/source) applies.
    `queued` is the selection set Pending; `admitted` is whatever the wave dispatched
    (may include leftover Pending on this Manga; cooled-down Sources are skipped when
    other Sources can fill, otherwise delayed on send).
  → Jobs UI lists processed_jobs (created when download-pages claims), not Pending.
    In-flight for the wave is live Processing only (updatedAt within QUEUE_PENDING_GRACE_MS);
    stale Processing must not fill the cap. Do not reclaim a Chapter waiting on 429 retry-after.

Chapter-slot rules (`decideChapterSlot` in `server/utils/chapter-slot.ts`): fill / cover / replace
→ proceed | skipConcurrent | supersedeSibling | defer. download-pages, extract-zip, sync-chapters,
and sync-range call this — do not copy sibling-Available or takeover checks.
Available-sibling SQL is `findAvailableSibling` in `server/queries/chapters.ts`.

Catalog queries (`server/queries/catalog.ts`): list/search/detail take audience + status/genre/search.
Handlers must not assemble `catalogLayerFilters` / `chapterLayerFilters` / genre SQL. Layers: `guestCatalog` · `memberEngage` · `admin`
(`catalog-visibility.ts`). Guest/Member chapter lists, page GET, and CBZ use `chapterVisibilityFilters` /
`assertChapterReadable` — Available only. Admin / sync-status stay unfiltered. Do not filter on `chapters.published`.
Discover uses `catalogConfidenceFilter()` — do not inline `likeCount + libraryCount >= 3`.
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

Scheduled (CF Cron Triggers on dashboard Worker → Nitro scheduledTasks)
  → every 5 min: server/tasks/admit-download-wave.ts → reclaim leaked Processing, then admitDownloadWave()
  → every 30 min: server/tasks/sync-chapters.ts → handleScheduledSync()
    reclaim stuck Processing → Pending, admit Download wave,
    find up to 5 due manga_sources rows, enqueue sync-chapters
```

Routine sync uses `getSources()` (dashboard isolate singleton around `createSources()`). Call `listing().manga()` / `listing().chapters()` / `pages()`. Fallback is `getSources().fallback()`. Import search is `getSources().search()` (groups Content Source listings; identity-trusted hits enrich in-process). Admin MangaDex search (`GET /api/mangadex/search`) is `getSources().search(q, { sourceIds: ['mangadex'] })`. Worker handlers must call `getSources()` — do not `createSources()` in a route.

**Chapter titles** are normalized via `normalizeChapterTitle()` (`Chapter N` / `Chapter N: subtitle`). Soft-delete clones with **Clean duplicates** (`POST .../prune-duplicate-chapters`).

**Source languages**: `getSources().describe(sourceId).defaultLanguages` — EN-only scrapers (FlameComics, MangaHere, …) do not inherit `[en,fr,es,pt]`. AniList is the only Metadata Source (`kind: 'metadata'`). JapScan is a Content Source even when Cloudflare blocks pages.

**Local FTS repair** (keeps data): stop `pnpm dev`, then `pnpm db:repair:fts`.

## Reader → Dashboard proxy

Reader has no DB/auth of its own. `apps/reader/server/api/proxy/[...].ts` forwards `/api/proxy/*` to `runtimeConfig.public.dashboardUrl` (default `http://localhost:3000`) **only for allowlisted Catalog, Member, and Auth paths** (`isAllowedBffRequest` in `server/utils/bff-allowlist.ts`). Unknown paths 404 — do not proxy `/api/admin`, `/api/auth/admin`, `/api/sources`, `/api/storage`. Pages stay on `/api/pages` (separate allowlisted media route). CORS is applied **per-request** in the proxy (reflects allowed origins — not global `*`). Auth is handled by the proxied dashboard endpoints, not the reader. Client URLs go through `dashboardApi()`; do not hardcode `/api/proxy/...`.

## Testing

- vitest per-package. Dashboard: `server/__tests__/**/*.test.ts` (handlers; do not boot Nuxt). Shared: `src/__tests__/**/*.test.ts`. Sources: `src/__tests__/**/*.test.ts`. Reader: unit tests in `app/__tests__` + `server/__tests__`; Nuxt-runtime session tests in `tests/nuxt/**/*.nuxt.spec.ts`.
- Dashboard tests import handler functions directly and construct fake `event` objects with `context.cloudflare.env`, `context.body`, `context.params`, `context.authSession`. Follow the `createEvent` pattern in `server/__tests__/fixtures.ts`. That is the protected-API layer (`requireUserSession` / `requireAdminRole`) — do not add a catch-all Nuxt e2e server against Alchemy D1.
- Session composable tests use `mockNuxtImport('useUserSession', …)` from `@nuxt/test-utils/runtime` (`@nuxtjs/better-auth@0.3.1`). Do not import `@nuxtjs/better-auth/test-utils/*` (`createUserSessionMock` / `createAuthTestContext`) until the module ships those exports. `createAuthTestContext` also does not support `auth.clientOnly` (reader).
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
- Local D1 lives under `.alchemy/local/d1/` (repo root). `pnpm --filter dashboard dev` is Nuxt-only — no Cloudflare bindings. Use root `pnpm dev`.
- Nitro `scheduledTasks` does not create Cloudflare Cron Triggers. Dashboard schedules live in `infra/dashboard-scheduled.ts` and must be passed as `crons` on `Cloudflare.Website.Nuxt`. Without that, Observability shows `scheduled: 0`.
- `pnpm destroy` deletes the catalog D1. There is no separate infra stack to keep data alive.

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

# apps/dashboard

Admin + auth app. Owns every write path and the entire multi-source sync pipeline. See root `AGENTS.md` for monorepo-wide context (bindings table, deploy flow) — this file covers dashboard-local contracts only.

## Server layout

```
server/api/
  admin/                        requireAdminRole gated. stats/, users/, jobs/, inbox/,
                                proposals/, reports/, app-reports/, sources/health.
                                seed-admin.post.ts runs Nitro task `seed-admin` (unauthenticated in
                                local dev; production allows bootstrap only while no enabled admin exists).
  manga/                        CRUD + chapters + pages + cover + sources + fallback. Writes gated.
  mangadex/                     search.get.ts (public MangaDex search only).
  sources/                      search.get.ts, import.post.ts (multi-source import).
  cover/external.get.ts         Proxied external cover thumbnails for admin import search (public).
  reading-progress/             Per-user progress. Authenticated.
  collections/                  User collections. Authenticated.
  proposals/                    Member Catalog Proposal writes. Authenticated.
  reports/                      Member Catalog Report writes. Authenticated.
  app-reports/                  Member App Report writes. Authenticated.
  storage/                      upload-url.post.ts (presigned R2), upload-zip.post.ts (extract-zip enqueue).
server/auth.config.ts           @nuxtjs/better-auth `defineServerAuth` — owns `/api/auth/**`. Reuses createAuthOptions.
                                Reads D1/KV via `resolveAuthCloudflareEnv()` (captured from the request
                                event). Do not call `useEvent()` here — it never sees Alchemy bindings.
server/middleware/auth.ts       Skips `/api/auth/**`. Other routes store `getRequestSession(event)`
                                on `context.authSession` (optional reads: catalog admin, language).
                                Protected APIs call `requireUserSession` via `requireAuthenticatedSession`
                                / `requireAdminRole` (disabled-account check on top of the module helper).
server/plugins/queue-handler.ts Nitro hook `cloudflare:queue`. Handles import-manga | sync-chapters |
                                download-pages | extract-zip | resolve-fallback.
server/queries/                 All Drizzle access. Handlers/services call these; do not add new db.select/insert/update in API routes.
  auth.ts                       Auth-only `db.query` (RQB v1 object `where`). Counts/updates stay SQL-builder.
  manga.ts / catalog.ts / chapters.ts / pages.ts
  sources.ts / jobs.ts / stats.ts
  library.ts / progress.ts / preferences.ts
  popularity.ts / taxonomy.ts / engagement.ts / inbox.ts
server/services/                Queue worker implementations. Each checks processed_jobs for idempotency.
server/tasks/                   Nitro tasks: admit-download-wave, sync-chapters,
                                maintain-popularity, prune-processed-jobs (CF Cron Triggers).
                                seed-admin is POST /api/admin/seed-admin only — not scheduled.
server/utils/storage.ts         Binding accessors + auth gates + readEventBody/Query/Param + Zod readValidatedBody/getValidatedQuery.
server/schemas/                 Zod request schemas for API bodies and query strings.
server/utils/sources.ts         getSources() singleton (`createSources()`). sourceDescriptor / isContentSource / requireRegisteredSource.
                                Worker routes must use these — never createSources() in a handler.
server/utils/sync-queue.ts      dispatchSyncQueueMessage + dev inline processing.
server/utils/auth.ts            createAuth / createAuthOptions (D1 Drizzle + KV rate limit). Memory adapter when env.DB absent.
                                Session lifetime: `expiresIn`, `updateAge`, `cookieCache`.
server/types/auth.d.ts          H3EventContext `authSession`. Optional session for catalog/language; gates use requireUserSession.
app/auth.config.ts              Module client config (`defineClientAuth` + `adminClient()`).
auth/permissions.ts             Shared Better Auth access control (`admin` / `reader` roles).
app/error.vue                   Module 403 (role mismatch) renders `AuthAccessDenied`. `/auth/forbidden` is the same UI for post-login.
```

## Contracts an agent dropped here must follow

**Query layer**: Drizzle lives in `server/queries/`. Catalog/library stay SQL-builder (ADR 0002). Catalog visibility layers (`guestCatalog` / `memberEngage` / `admin`) live in `server/utils/catalog-visibility.ts` — Like/Library must not use a weaker gate than Guest Catalog. Guest/Member chapter reads are Available-only (`chapterLayerFilters` / `assertChapterReadable`); Admin lists stay unfiltered. Auth **reads** use v1 RQB: `db.query.users.findFirst({ where: { email } })` — not `where: eq(users.email, …)` on `db.query`. SQLite selects still terminate with `.get()` / `.all()`; inserts that need a row use `.returning()`.

**Never reach into `event.context.cloudflare.env.X` directly.** Go through `server/utils/storage.ts`:

- `getDatabaseFromEvent` / `getStorageFromEvent` / `getSyncQueueFromEvent` — throw with a clear message if the binding is missing.
- `requireAuthenticatedSession(event)` → `requireUserSession(event)` plus disabled-account 403. `requireAdminRole(event)` → `requireUserSession(event, { user: { role: 'admin' } })` plus the same disabled check. Server `admin()` and dashboard `adminClient()` must stay paired (`auth/permissions.ts`). Do not add `adminClient()` on the reader.
- `readEventBody` / `readEventQuery` / `readEventParam` read from `event.context` first (tests inject there), then fall back to h3.
- `readValidatedBody(event, schema)` / `getValidatedQuery(event, schema)` run those readers through Zod and throw 400. `requireEventParam(event, name)` rejects empty route params. Schemas live in `server/schemas/`. Always use these in handlers so tests can inject without h3. Do not import h3's v1 `readValidatedBody` — it takes a function, not a Zod schema.

**Auth middleware contract**: `server/middleware/auth.ts` stores `getRequestSession(event)` on `event.context.authSession` (null when signed out) so public catalog handlers can see an optional admin session. It short-circuits `/api/auth/**`. Protected APIs must still call `requireAuthenticatedSession` / `requireAdminRole` (`requireUserSession` underneath). Do not add a catch-all under `server/api/auth/` — the Nuxt Better Auth module owns that path.

**Page auth**: console pages use `definePageMeta({ auth: { user: { role: 'admin' } } })` (and matching page `routeRules`). `/auth/sign-in` is `auth: 'guest'`; `/auth/forbidden` is `auth: false` so signed-in readers can see it. Module role mismatch throws 403 — `redirectTo` is not used for that case. Do not set `'/**'` or `'/'` as auth route rules (Nitro/radix3 would hit `/api/**`). API gates stay on `requireAdminRole`.

**Queue handler extension**: to support a new message type, add a `case` in both `server/plugins/queue-handler.ts` AND `server/utils/sync-queue.ts`, plus a handler in `server/services/`. Every handler must use `claimQueueJob` / `completeQueueJob` / `failQueueJob`. See `handleImportManga` for the canonical pattern.

**Scheduled sync**: Cloudflare Cron Triggers on this Worker (`crons` via `infra/dashboard-scheduled.ts`) fire Nitro `scheduled()`. Keys must match `nitro.scheduledTasks`. `*/5` → `admit-download-wave`; `*/30` → `sync-chapters` → `handleScheduledSync()`. `scheduledTasks` alone does not register CF triggers. There is no HTTP cron route.

**Source row selection**: use `getPrimarySourceRow(db, mangaId)` — picks lowest `syncPriority`, falls back to most recently synced.

## Cover images

Two routes serve covers; do not conflate them.

| Route | Purpose | Storage |
|-------|---------|---------|
| `GET /api/manga/:id/cover` | Library manga (canonical) | R2-first via `mirrorCoverToR2`; proxy fallback while mirroring |
| `GET /api/cover/external?url=` | Admin import search previews | Ephemeral proxy only — **never** mirror to R2 |

**Import search UI** (`app/pages/import/`, `ImportCoverImage.vue`) must use `externalCoverProxyUrl()` from `app/utils/mangaCover.ts` — never hotlink provider CDNs in the browser (referer blocks).

**Upstream fetch** — all external cover fetches go through `server/utils/cover.ts`:

- `coverFetchHeaders(url)` — provider-specific `Referer` / cookies (MangaHere, MangaKakalot, etc.)
- `fetchExternalCover(url, purpose)` — `purpose` is `'preview'` (import search) or `'library'` (mirror/proxy fallback)
- `buildExternalCoverFetchInit()` — Cloudflare subrequest cache via `cf.cacheEverything` + `cacheTtlByStatus`

**Caching layers** (preview path):

1. **Edge subrequest** — `cf.cacheTtl`: 24h on 2xx, 5 min on 403/404, 0 on 5xx
2. **Response headers** — preview: `max-age=3600, s-maxage=86400, stale-while-revalidate=604800` + weak `ETag` from URL
3. **Negative cache** — upstream 403/404 returns cached 404 for 5 min (avoids hammering dead URLs during scroll)

Library proxy fallback uses shorter TTLs (1h edge / 1h browser + SWR). Durable storage remains R2 via `mirrorCoverToR2` on import — do **not** store preview URLs in KV or R2.

**Validation** — `normalizeExternalMediaUrl` / `isAllowedExternalMediaUrl` in `server/utils/media-ssrf.ts` block localhost/private hosts before any fetch.

## Testing pattern (do not boot Nuxt)

Tests import handler functions directly and build a fake `event`. Use fixtures from `server/__tests__/fixtures.ts`:

```ts
const event = createAdminEvent({
  env: { SYNC_QUEUE: { send: vi.fn() } },
  body: { sourceId: 'mangadex', sourceMangaId: 'md-1' },
  params: { jobId: 'job-1' },
})
```

- Mock at top of file: `vi.mock('h3', ...)` to stub `readBody`, `vi.mock('drizzle-orm/d1', ...)` to stub the query builder.
- Import `describe/it/expect/beforeEach` from `vitest` explicitly — `globals: true` is NOT set here (unlike reader).
- Server tests: `server/__tests__/**/*.test.ts`. Client MangaOps: `app/__tests__/manga-ops.test.ts`. `nitro-test-utils` is installed but not wired yet.
- Protected APIs are asserted here (`createAnonymousEvent` → 401, `createReaderEvent` → 403, `createAdminEvent` passes the gate). Do not stand up `@nuxt/test-utils/e2e` against this Worker: mixed public/member/admin `/api/**`, Alchemy D1, and `@nuxtjs/better-auth@0.3.1` has no `createAuthTestContext`.

## App-side

`app/pages/` (library, import, sources, jobs, inbox, settings, users) and `app/components/admin/` are the admin UI. Browser auth uses `@nuxtjs/better-auth` (`useUserSession` / `useSignIn`, `app/auth.config.ts`) against `/api/auth/*`. Pages gate with `auth: { user: { role: 'admin' } }` — not a custom admin middleware. Wrap UI in `<BetterAuthState>` (or wait for `ready`) to avoid session flashes. Tailwind v4 + Nuxt UI v4, entry `~/assets/css/main.css`. Custom domain: `admin.skaldscan.com` (no `/admin` UI path prefix).

**MangaOps** (`app/utils/manga-ops.ts` + `useMangaOps()`): Admin Catalog mutations for a Manga — sync, Fallback (start + poll), link Source, prune duplicates, range sync, languages, metadata, delete, Import search/import + Job poll, Job cancel. Library detail / import / sources / jobs cancel call this module, not raw `$fetch` paths. Tests: `app/__tests__/manga-ops.test.ts`.

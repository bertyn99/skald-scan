# apps/dashboard

Admin + auth app. Owns every write path and the entire multi-source sync pipeline. See root `AGENTS.md` for monorepo-wide context (bindings table, deploy flow) — this file covers dashboard-local contracts only.

## Server layout

```
server/api/
  auth/[...].ts                 Better Auth catch-all handler. Bypassed by middleware.
  admin/                        requireAdminRole gated. stats/, users/, jobs/, sources/health.
  manga/                        CRUD + chapters + pages + cover + sources + fallback. Writes gated.
  mangadex/                     import.post.ts (enqueues), search.get.ts (public), import/status/.
  sources/                      search.get.ts, import.post.ts (multi-source import).
  reading-progress/             Per-user progress. Authenticated.
  collections/                  User collections. Authenticated.
  storage/                      upload-url.post.ts (presigned R2), upload-zip.post.ts (extract-zip enqueue).
server/middleware/auth.ts       Runs on everything except /api/auth/**. Sets context.auth + context.authSession.
server/plugins/queue-handler.ts Nitro hook `cloudflare:queue`. Handles import-manga | sync-chapters |
                                download-pages | extract-zip | resolve-fallback.
server/services/                Queue worker implementations. Each checks processed_jobs for idempotency.
server/tasks/                   Nitro tasks: sync-chapters (scheduled cron), seed-admin.
server/utils/storage.ts         Binding accessors + auth gates + readEventBody/Query/Param. USE THESE.
server/utils/sources.ts         getSourceRegistry / getSource / getSourceOrchestrator singletons.
server/utils/sync-queue.ts      dispatchSyncQueueMessage + dev inline processing.
server/utils/auth.ts            Per-event Better Auth factory. Falls back to memory adapter when env.DB absent.
server/types/auth.d.ts          H3EventContext augmentation. Update if you add authSession fields.
lib/auth.ts                     Browser Better Auth client (basePath: '/api/auth').
```

## Contracts an agent dropped here must follow

**Never reach into `event.context.cloudflare.env.X` directly.** Go through `server/utils/storage.ts`:

- `getDatabaseFromEvent` / `getStorageFromEvent` / `getSyncQueueFromEvent` — throw with a clear message if the binding is missing.
- `requireAuthenticatedSession(event)` → 401 if no session. `requireAdminRole(event)` → 403 if role ≠ `admin`. Compose them — don't re-implement role checks.
- `readEventBody` / `readEventQuery` / `readEventParam` read from `event.context` first (tests inject there), then fall back to h3. Always use these in handlers so tests can inject without h3.

**Auth middleware contract**: `server/middleware/auth.ts` populates `event.context.auth` (the Better Auth instance) and `event.context.authSession` (the resolved session or `null`). It short-circuits `/api/auth/**`. If you add a route that should bypass auth, match the prefix in the middleware — don't add per-route guards.

**Queue handler extension**: to support a new message type, add a `case` in both `server/plugins/queue-handler.ts` AND `server/utils/sync-queue.ts`, plus a handler in `server/services/`. Every handler must use `claimQueueJob` / `completeQueueJob` / `failQueueJob`. See `handleImportManga` for the canonical pattern.

**Scheduled sync**: Nitro `scheduledTasks` in `nuxt.config.ts` (`*/30 * * * *`) calls `server/tasks/sync-chapters.ts` → `handleScheduledSync()`. There is no HTTP cron route.

**Source row selection**: use `getPrimarySourceRow(db, mangaId)` — picks lowest `syncPriority`, falls back to most recently synced.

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
- 14 test files in `server/__tests__/`. `nitro-test-utils` is installed but not wired yet.

## App-side

`app/pages/admin/` and `app/components/admin/` are the admin UI. Browser auth goes through `lib/auth.ts` (`authClient`) which hits `/api/auth/*`. Tailwind v4 + Nuxt UI v4, entry `~/assets/css/main.css`.

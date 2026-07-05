# apps/reader

Public reader for end users. Server-side: stateless BFF proxy only. Client-side: Bearer auth for user APIs (progress, preferences, MangaDex import).

## Architecture

- `server/api/proxy/[...].ts` — strips `/api/proxy`, normalizes to dashboard `/api/*`, forwards safelisted headers (including `Authorization`), sets per-origin CORS.
- `server/api/mangadex/search.get.ts` — server-side MangaDex search via dashboard (public).
- `server/api/sources/import.post.ts` — multi-source import trigger, requires `Authorization` header.
- `lib/auth.ts` + `useAuthSession` — Better Auth client against dashboard `/api/auth` with Bearer token in `localStorage('skald-auth-token')`.
- Catalog/pages are public via proxy; user routes require sign-in + Bearer on the client.

## Pages

| Route | Notes |
|-------|-------|
| `/library` | Local catalog browse |
| `/search` | Local + MangaDex search; import requires token |
| `/manga/:id` | Detail + chapters + offline badges |
| `/read/:mangaId/:chapterId` | Fullscreen reader + progress sync |
| `/shelf` | Continue reading — not in main nav |
| `/auth/sign-in`, `/auth/sign-up` | Auth forms — not linked from header |

## Composables

- `useAuthSession` — token in `useState('auth-token')` + `localStorage`; sign-in/up/out via dashboard auth
- `useReaderLanguage` — 5-level language resolution; persists to cookie + `PUT /api/users/me/preferences`
- `useProgressSync` — debounced progress PUT (500ms); marks read at 90%
- `useOfflineCache` / service worker — offline page cache (Cache API + IndexedDB, 500 MB LRU)
- `canReadChapter` — P3 credit hook stub (always allows today)
- `useReader` — simple page state helpers; not used by main read page

## Proxy helpers

- `dashboardApi('/manga')` → `/api/proxy/api/manga` (see `app/utils/dashboardApi.ts`)
- Proxy prepends `/api` when the path after `/api/proxy` doesn't start with `/api`

## CORS

CORS is **not** global `*` — `nuxt.config.ts` sets `cors: false` on `/api/**` and the proxy reflects allowed origins (`readerUrl`, `dashboardUrl`, `READER_CORS_ALLOW_ORIGINS`).

## Gotchas

- `.nuxtrc` pins `@nuxt/test-utils` setup.
- Reader `vitest` uses `globals: true`. Only smoke test in `server/__tests__/setup.test.ts`.
- `DB` + `STORAGE` bindings exist in `alchemy.run.ts` for optional future edge page serving — unused today.
- Service worker pre-caches `/offline` but no `/offline` page exists yet.
- Footer links to `/about` which has no page.
- Collections API exists on dashboard but reader has no collections UI.
- Auth pages exist but are not linked from `layouts/default.vue`.

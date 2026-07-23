# apps/reader

Public reader for end users. Server-side: stateless BFF proxy only. Client-side: Bearer auth for user APIs (progress, preferences). Readers only browse and read the local library — no source selection, no MangaDex search, no import. Source aggregation is a dashboard-only concern.

## Access model

| Feature | Guest (no account) | Authenticated user |
|---|---|---|
| Browse catalog (`/browse`, `/search`) | ✅ Public | ✅ Public |
| My library (`/library`) | Sign-in CTA | ✅ Starred titles |
| Read chapters (`/read/:mangaId/:chapterId`) | ✅ Public | ✅ Public |
| Download for offline (`useOfflineCache`, CBZ) | ✅ Client-side only | ✅ Client-side only |
| Reading progress sync (server PUT) | ❌ Skipped silently | ✅ Debounced 500ms |
| Resume from saved position | ❌ Starts page 1 | ✅ Fetches `GET /reading-progress/:id` |
| Bookshelf (`/shelf`) | Sign-in CTA | ✅ Server progress list |
| Language preference persistence | Cookie only | ✅ Server + cookie |

Guests can read everything freely. The only auth-gated features are **server-side progress tracking** and the **bookshelf**. `useProgressSync` and the shelf page both check `useState('auth-token')` and skip API calls when no token exists.

## Architecture

- `server/api/proxy/[...].ts` — strips `/api/proxy`, normalizes to dashboard `/api/*`, forwards safelisted headers (including `Authorization`), sets per-origin CORS. Forwards HTTP status codes via `new Response(body, { status })`.
- `server/api/pages/[mangaId]/[chapterId]/[pageNum].get.ts` — **always** proxies to dashboard `GET /api/manga/.../pages/:n` with allowlisted transform query params only. No image transforms on the reader Worker. See repo `docs/IMAGE-CDN.md`.
- `lib/auth.ts` + `useAuthSession` — Better Auth client against dashboard `/api/auth` with Bearer token in `localStorage('skald-auth-token')`. Hydrates `user` via `GET /api/proxy/users/me` after sign-in.
- Catalog/pages are public via proxy; progress/bookshelf routes require sign-in + Bearer.

## Pages

| Route | Notes |
|-------|-------|
| `/browse` | Full catalog browse with genre filter + sort (public) |
| `/library` | Personal starred manga (**auth** for list; guests see sign-in CTA) |
| `/search` | Library search (public, no auth) |
| `/manga/:id` | Detail + chapters + offline badges (public) |
| `/read/:mangaId/:chapterId` | Fullscreen reader. Guests read freely; authenticated users get progress sync + resume. |
| `/shelf` | Continue reading. **Auth-only** — guests see sign-in CTA, users see progress list. Not in main nav. |
| `/auth/sign-in`, `/auth/sign-up` | Auth forms — not linked from header nav |

## Composables

- `useAuthSession` — token in `useState('auth-token')` + `localStorage`; sign-in/up/out via dashboard auth. Hydrates `user` ref after sign-in via `GET /api/proxy/users/me`.
- `useAuthedFetch` — reactive `authHeaders` computed + `authedFetch()` wrapper that auto-attach Bearer token. Use `{ headers: authHeaders }` with `useFetch`, or `authedFetch()` for imperative `$fetch`.
- `useReaderLanguage` — 5-level language resolution; persists to cookie + `PUT /api/users/me/preferences` (authenticated users only).
- `useProgressSync` — debounced progress PUT (500ms); marks read at 90%. **Skips entirely for guests** — checks `token.value` before any API call.
- `useOfflineCache` / service worker — offline page cache (Cache API + IndexedDB, 500 MB LRU). Works for guests and users.
- `canReadChapter` — P3 credit hook stub (always allows today)
- `useReader` — simple page state helpers; not used by main read page (dead code)

## Proxy helpers

- `dashboardApi('/manga')` → `/api/proxy/api/manga` (see `app/utils/dashboardApi.ts`)
- Proxy prepends `/api` when the path after `/api/proxy` doesn't start with `/api`

## CORS

CORS is **not** global `*` — `nuxt.config.ts` sets `cors: false` on `/api/**` and the proxy reflects allowed origins (`readerUrl`, `dashboardUrl`, `READER_CORS_ALLOW_ORIGINS`).

## Gotchas

- `.nuxtrc` pins `@nuxt/test-utils` setup.
- Reader `vitest` uses `globals: true`. Only smoke test in `server/__tests__/setup.test.ts`.
- `DB` + `STORAGE` bindings exist in `alchemy.run.ts` but are not used for page delivery — use `/api/pages` → dashboard media CDN.
- Service worker pre-caches `/offline` but no `/offline` page exists yet.
- Footer links to `/about` which has no page.
- Collections API exists on dashboard but reader has no collections UI.
- Auth pages exist but are not linked from `layouts/default.vue`.
- `useFetch` for reading-progress is NOT used on the read page — progress is fetched client-side in `onMounted` because the Bearer token only exists in `localStorage` (not available during SSR).
- Shelf page (`/shelf`) shows a guest sign-in CTA instead of fetching data when no token is present.

# apps/reader

Public reader for end users. Server-side: stateless BFF proxy only. Client-side: Bearer auth for user APIs (progress, preferences). Readers only browse and read the local library — no source selection, no MangaDex search, no import. Source aggregation is a dashboard-only concern.

## Access model

| Feature | Guest (no account) | Authenticated user |
|---|---|---|
| Browse catalog (`/browse`) | ✅ Public | ✅ Public |
| My library (`/library`) | Sign-in CTA | ✅ Starred titles |
| Read chapters (`/read/:mangaId/:chapterId`) | ✅ Public | ✅ Public |
| Download for offline (`useOfflineCache` picker) | Sign-in CTA | ✅ Device-local cache |
| Downloads library (`/downloads`) | Sign-in CTA | ✅ Manage cached chapters |
| Reading progress sync (server PUT) | ❌ Skipped silently | ✅ Debounced 500ms |
| Resume from saved position | ❌ Starts page 1 | ✅ Fetches `GET /reading-progress/:id` |
| Bookshelf (`/shelf`) | Sign-in CTA | ✅ Server progress list |
| Profile (`/profile`) | Sign-in CTA | ✅ Stats + Library / History / Downloads tabs |
| Propose a title (`/propose`) | Sign-in CTA | ✅ Catalog Proposal ticket |
| Report a problem (manga / read) | Sign-in CTA | ✅ Catalog Report ticket |
| Report a bug (`/reports`, any page) | Sign-in CTA | ✅ App Report ticket |
| Language preference persistence | Cookie only | ✅ Server + cookie |

Guests can read everything freely online. Auth-gated features are **offline downloads**, the **downloads library**, **server-side progress tracking**, the **bookshelf**, and **Catalog Proposal / Catalog Report / App Report** tickets. Do not expose Source search or Import from the reader.

## Architecture

- `server/api/proxy/[...].ts` — strips `/api/proxy`, allowlists Catalog/Member/Auth paths (`bff-allowlist.ts`), forwards safelisted headers (including `Authorization`), sets per-origin CORS. Unknown paths 404. Do not proxy `/api/auth/admin`. Forwards HTTP status codes via `new Response(body, { status })`.
- `server/api/pages/[mangaId]/[chapterId]/[pageNum].get.ts` — **always** proxies to dashboard `GET /api/manga/.../pages/:n` with allowlisted transform query params only. No image transforms on the reader Worker. See repo `docs/IMAGE-CDN.md`.
- `app/auth.config.ts` (`auth.clientOnly`) + `useMemberAccess` / `useUserSession` — Better Auth client against dashboard `/api/auth` with Bearer token behind MemberAccess (`localStorage('skald-auth-token')`). Session state comes from `useUserSession()` (`user`, `loggedIn`, `ready`). Do not register `adminClient()`.
- Catalog/pages are public via proxy; progress/bookshelf/downloads routes require sign-in + Bearer for server APIs. Offline cache is device-local (Cache API + IndexedDB).
- PWA via `@vite-pwa/nuxt` (`injectManifest`, custom `app/sw.ts`). `registerType: 'autoUpdate'` with `self.skipWaiting()` + `clientsClaim()` (vite-pwa injectManifest auto-update). On `activate`, the worker `navigate()`s open windows so an Android home-screen app reloads onto the new shell — a frozen PWA does not pick up `registerSW({ immediate: true })` by itself. `pwa.client.periodicSyncForUpdates` is seconds (60). `plugins/pwa-updates.client.ts` calls `registration.update()` on focus/visible and reloads on `controllerchange`. Do not CacheFirst `/sw.js`; Nitro `routeRules` send `Cache-Control: no-cache` for `/sw.js` and the web manifest.

## Pages

| Route | Notes |
|-------|-------|
| `/browse` | Catalog search + category filters + sort (public). `/search` redirects here. |
| `/library` | Personal starred manga (**auth** for list; guests see sign-in CTA) |
| `/manga/:id` | Detail + chapters + a **Download** picker for explicit offline saves (public online; offline shows downloaded chapters only) |
| `/read/:mangaId/:chapterId` | Fullscreen reader. Guests read freely online; authenticated users get progress sync + resume. Offline reads only downloaded chapters. Download icon opens the chapter picker. |
| `/shelf` | Continue reading. **Auth-only** — guests see sign-in CTA, users see progress list. |
| `/downloads` | **Auth-only** offline library — list/remove cached chapters on this device. |
| `/profile` | Account hub — stats + Library / History / Downloads tabs. **Auth-only** CTA for guests. |
| `/propose` | Catalog Proposal form + the Member's tickets. **Auth-only** CTA for guests. |
| `/reports` | Catalog Report + App Report history, plus Report a bug. **Auth-only** CTA for guests. |
| `/auth/sign-in`, `/auth/sign-up` | Auth forms — not linked from header nav |

## Composables

- `useMemberAccess` — Guest vs Member policy (`requireMember | guestOk`); Bearer/localStorage stay behind this interface. `definePageMeta({ memberAccess: 'requireMember' })` on Library/Shelf/downloads/profile/propose/reports.
- `useMemberCatalog` — Library, Like, and progress/Shelf client with Guest adapters (no network when Guest).
- `useUserSession` — auto-imported session state (`user`, `loggedIn`, `ready`, `signOut`, `fetchSession`). Use in pages/components; wait for `ready` to avoid guest/member flashes.
- `useAuthSession` — Bearer sign-in/up/out via `useAuthClient()`; stores the dashboard token through MemberAccess, then `fetchSession({ force: true })`.
- `useAuthedFetch` — reactive `authHeaders` computed + `authedFetch()` wrapper from MemberAccess. Use `{ headers: authHeaders }` with `useFetch`, or `authedFetch()` for imperative `$fetch`.
- `useReaderLanguage` — 5-level language resolution; persists to cookie + `PUT /api/users/me/preferences`, then `fetchSession({ force: true })`.
- `useProgressSync` — debounced progress PUT (500ms); marks read at 90%. **Guests skip server calls** via `requireMember()`.
- `useOfflineCache` — offline chapter cache (Cache API + IndexedDB, 500 MB LRU). **Auth-gated writes**; guests cannot save chapters. Writes only happen from the download picker (or an explicit save). `useSmartPreload` never persists a download. Uses VueUse `useOnline()` for connectivity.
- `canReadChapter` — P3 credit hook stub (always allows today)
- `useSmartPreload` — optional background fetch of the first pages of the next chapter. Off by default. Never writes IndexedDB / Cache API downloads.
- `useReader` — simple page state helpers; not used by main read page (dead code)

## Proxy helpers

- `dashboardApi('/manga')` → `/api/proxy/api/manga` (see `app/utils/dashboardApi.ts`)
- Proxy prepends `/api` when the path after `/api/proxy` doesn't start with `/api`

## CORS

CORS is **not** global `*` — `nuxt.config.ts` sets `cors: false` on `/api/**` and the proxy reflects allowed origins (`readerUrl`, `dashboardUrl`, `READER_CORS_ALLOW_ORIGINS`).

## Gotchas

- `.nuxtrc` pins `@nuxt/test-utils` setup.
- Reader `vitest` uses `globals: true` with two projects: `unit` (`app/__tests__/**/*.test.ts`, `server/__tests__/**/*.test.ts`) and `nuxt` (`tests/nuxt/**/*.nuxt.spec.ts`). Session mocks use `mockNuxtImport('useUserSession', …)` — not `vi.stubGlobal`.
- Reader has no D1/R2 bindings — page images go through `/api/pages` → dashboard media CDN.
- Footer links to `/about` which has no page.
- Collections API exists on dashboard but reader has no collections UI.
- Auth pages use the default layout (header + footer) and are not linked from `layouts/default.vue`.
- Local test user credentials: see [`.agent-test-users.md`](.agent-test-users.md).
- `useFetch` for reading-progress is NOT used on the read page — progress is fetched client-side in `onMounted` because the Bearer token only exists in `localStorage` (not available during SSR).
- Shelf and downloads pages show a guest sign-in CTA instead of fetching data when no token is present.
- Offline cache always stores page images at `w=800` regardless of reader quality preference.
- Reading a chapter online (including PWA) does not save it offline. Members pick chapters in the Download sheet.
- Installed PWAs auto-reload when a new service worker activates. If a phone is still on an older shell, force-close Skald from Recents once after this deploy, then reopen the icon.

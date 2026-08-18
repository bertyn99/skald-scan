# @skald-scan/sources

Multi-source manga provider library with automatic fallback, circuit breaker, and anti-ban resilience. Built for Cloudflare Workers + Node.js.

## What this is

A standalone workspace package. Dashboard uses `createSources()` (`search`, `listing`, `pages`, `fallback`, `directory`). HTTP Origins implement `MangaSource` internally; JapScan is a Content Source even when Cloudflare blocks pages. AniList is the only Metadata Source.

Originally based on [consumet.ts](https://github.com/jasanpreetn9/consumet.ts) patterns (clean-room, zero code copied).

## Package structure

```
packages/sources/
├── src/
│   ├── sources.ts         createSources(): product Interface (search/listing/pages/fallback)
│   ├── index.ts           Barrel exports: createSources + types + Origins (internal)
│   ├── types.ts           SourceError + entity types (SourceManga, SourceChapter, etc.)
│   ├── interface.ts       MangaSource Origin contract (4 methods)
│   ├── constants.ts       MangaStatus enum (ongoing, completed, hiatus, cancelled)
│   ├── registry.ts        MangaSourceRegistry with kind: content | metadata
│   ├── orchestrator.ts    Internal first-hit (not on the product Interface)
│   ├── match-score.ts     Product Fallback identity scoring (High/Mid/Low)
│   ├── fallback-discovery.ts Fallback search → enrich → score → High/Mid/near-miss
│   ├── builtins.ts        BUILTIN_SOURCES: 12 content + AniList metadata
│   ├── import-search.ts   Import grouping + Enrichment
│   ├── identity.ts        Title/author keys (lock-step with @skald-scan/shared)
│   ├── asset-headers.ts   Referer/UA for cover and page fetches
│   ├── http.ts            HttpClient(ofetch) with retry, RateLimiter, UA rotation, browser headers
│   ├── html.ts            Query class: cheerio-like wrapper over node-html-parser
│   └── providers/
│       ├── mangadex/      MangaDex (REST API + at-home server) — primary source
│       ├── anilist/       AniList (GraphQL metadata-only)
│       ├── comick/        ComicK (JSON API + HTML scraping)
│       ├── mangahere/     MangaHere (HTML scraping)
│       ├── mangapill/     MangaPill (HTML scraping)
│       ├── mangareader/   MangaReader (HTML + AJAX pages)
│       ├── asurascans/    AsuraScans (HTML + CDN probe for page images)
│       ├── weebcentral/   WeebCentral (HTMX fragment scraping)
│       ├── mangakakalot/  MangaKakalot (HTML + JSON chapters)
│       ├── comix/         Comix (Next.js RSC parsing)
│       ├── olympusxyz/    OlympusXYZ (Nuxt 3 SSR + __NUXT_DATA__ parsing)
│       ├── flamecomics/   FlameComics (Next.js SSG + JSON API)
│       └── japscan/       JapScan (HTML scraping — Content Source, CF often blocks pages)
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

## Quick start

```typescript
import { createSources } from '@skald-scan/sources'

const sources = createSources()

const { groups, batches } = await sources.search('Pandora Hearts', { limit: 5 })
for (const group of groups) {
  console.log(group.originalTitle, group.entries.map(e => e.sourceId))
}

const listing = sources.listing({ sourceId: 'flamecomics', listingId: 'some-id' })
const manga = await listing.manga()
const chapters = await listing.chapters({ language: ['en'] })
const pages = await sources.pages('flamecomics', chapters.data[0]!.id)
```

## Provider status (tested June 2026)

| Provider | Priority | Search | Manga Info | Chapters | Pages | Notes |
|----------|----------|--------|------------|----------|-------|-------|
| **MangaDex** | FULL | ✅ | ✅ | ✅ | ✅ | Primary source. 30s timeout, retry/backoff, proper error mapping. |
| **ComicK** | FULL | ✅ | ✅ | ❌ 404 | ❌ | Search works great. Chapter API endpoint changed. |
| **MangaHere** | FULL | ✅ | ✅ | ✅ | ❌ | Chapters available but images DMCA'd for some titles. |
| **MangaPill** | FULL | ✅ | ✅ | ✅ | ❌ | URL encoding fixed (mangaId contains `/`). |
| **MangaReader** | FULL | ❌ 522 | ❌ | ❌ | ❌ | Site unreachable. Circuit breaker skips after 3 failures. |
| **AsuraScans** | FULL | ✅ | ✅ | ✅ | ✅ | HTML scraping + CDN probe. Manhwa-focused catalog. |
| **WeebCentral** | FULL | ✅ | ✅ | ✅ | ❌ | HTMX fragment scraping with browser headers. |
| **MangaKakalot** | FULL | ❌ 403 | ❌ | ❌ | ❌ | Cloudflare blocks server requests. Circuit breaker skips. |
| **Comix** | FULL | ❌ 404 | ❌ | ❌ | ❌ | API migrated to Next.js RSC. Needs rewrite. |
| **OlympusXYZ** | FULL | ✅ | ✅ | ✅ | ❌ | Nuxt 3 SSR. `__NUXT_DATA__` deep-walk parser. |
| **FlameComics** | FULL | ✅ | ✅ | ✅ | ✅ | Next.js SSG. JSON API at `/api/series`. Decoy image filtering. |
| **AniList** | metadata | ✅ | ✅ | N/A | N/A | GraphQL metadata-only (no chapters/pages by design). Never stored as a Source listing. |
| **JapScan** | content | ✅ | ❌ | ❌ | ❌ | CF-blocked on content pages. Still a Content Source. |

## Architecture

### MangaSource interface

Every provider implements this 4-method contract:

```typescript
interface MangaSource {
  readonly id: string
  readonly name: string
  searchManga(query: string, options?: SourceSearchOptions): Promise<{ data: SourceSearchResult[]; total: number }>
  getManga(mangaId: string): Promise<SourceManga>
  getMangaChapters(mangaId: string, options?: SourceChapterOptions): Promise<{ data: SourceChapter[]; total: number }>
  getChapterPages(chapterId: string): Promise<SourceChapterPage[]>
}
```

### Registry and priority bands

Sources are registered with a priority band:
- **`FULL`** — can search, fetch manga info, list chapters, AND download pages (11 providers)
- **`METADATA`** — search + manga info only (2 providers: AniList, JapScan)

The registry's `listByPriority()` returns FULL sources first, so the orchestrator tries providers that can actually serve content before metadata-only fallbacks.

### Orchestrator fallback + circuit breaker

First-hit lookup — not catalog identity matching. Product Fallback uses `discoverFallbackCandidates()` (search → enrich → `scoreFallbackCandidate` → High / Mid / near-miss). The Job handler only loads Catalog rows and persists links.

When `getMangaChapters('Pandora Hearts')` is called:

1. Search "Pandora Hearts" across all FULL sources
2. For each source that has a match, call `getMangaChapters(mangaId)`
3. If a source returns chapters with available (non-DMCA) content, return immediately
4. If all sources return only DMCA'd chapters, return the one with the most metadata
5. If a source throws (timeout, 403, etc.), log warning, record failure, skip to next source

**Circuit breaker**: After 3 consecutive failures from a source (configurable), the orchestrator skips that source for 60 seconds (configurable). This prevents re-probing dead providers (MangaReader 522, MangaKakalot 403) on every call.

```typescript
new SourceOrchestrator(registry, {
  circuitBreakerThreshold: 3,        // default: 3
  circuitBreakerCooldownMs: 60_000,  // default: 60s
})
```

### HttpClient

All HTTP goes through `HttpClient` (wrapping `ofetch`). It provides:

- **Retry with exponential backoff** — retries on 429 (respects `Retry-After` header), 500/502/503/504, and network errors. Formula: `baseDelay * 2^attempt + random(0, 250ms)`, capped at 30s. Default: 2 retries, 1000ms base delay.
- **Per-domain rate limiting** — sliding-window `RateLimiter` class. Register via `client.setRateLimit('mangadex.org', new RateLimiter(5, 60_000))`.
- **UA rotation pool** — 8 realistic browser User-Agent strings (Chrome, Firefox, Safari, Edge). Use `pickRandomUserAgent()` or let HttpClient rotate automatically.
- **Browser-like headers** — `buildBrowserHeaders()` generates full Chrome request headers including `Sec-Fetch-*`, `sec-ch-ua`, `Accept-Encoding`, `Upgrade-Insecure-Requests`.

```typescript
import { HttpClient, RateLimiter, buildBrowserHeaders, pickRandomUserAgent } from '@skald-scan/sources'

const client = new HttpClient({
  timeoutMs: 15_000,
  retry: 3,
  retryDelayMs: 1_000,
})

// Register rate limits per domain
client.setRateLimit('mangadex.org', new RateLimiter(5, 60_000, 1_000))
client.setRateLimit('asurascans.com', new RateLimiter(3, 60_000))
```

### HTML parsing

Providers that scrape HTML use the `Query` class — a cheerio-like wrapper over `node-html-parser`:

```typescript
import { load } from '@skald-scan/sources'

const $ = load(htmlString)
const title = $.find('h1.title').first().text()
const links = $.find('a.chapter-link').map(el => el.attr('href')).toArray()
```

Why not cheerio? `node-html-parser` is ~3x faster, ships fewer deps, and works on Cloudflare Workers. The `Query` class bridges the API gap so provider code reads like cheerio.

### Error handling

All errors use `SourceError` with typed codes:

```typescript
class SourceError extends Error {
  code: 'NOT_FOUND' | 'UPSTREAM_ERROR' | 'RATE_LIMITED' | 'PARSE_ERROR'
  cause?: unknown
}
```

Providers map HTTP errors to these codes (404 -> NOT_FOUND, 429 -> RATE_LIMITED, 500 -> UPSTREAM_ERROR). The orchestrator catches all errors and records them for the circuit breaker.

## Technology stack

| Concern | Choice | Why |
|---------|--------|-----|
| HTTP client | `ofetch` | Universal fetch wrapper, auto-parsing, works on CF Workers + Node.js |
| HTML parsing | `node-html-parser` | ~3x faster than cheerio, fewer deps, CF Workers compatible |
| Validation | `valibot` | Lightweight schema validation for MangaDex API responses |
| GraphQL | `graphql-request` | AniList provider queries |
| Crypto | `globalThis.crypto` | Web Crypto API (not `node:crypto`) |
| Module system | Pure ESM | `"type": "module"` |

## CF Workers compatibility

All code uses only Web APIs available on Cloudflare Workers:
- `fetch` (global) via `ofetch`
- `AbortSignal.timeout()` for request timeouts
- `Headers`, `URLSearchParams`, `Response`
- `crypto.randomUUID()` for ID generation
- `setTimeout` for retry delays and rate limiter
- `node-html-parser` (pure JS HTML parser, no native deps)

Zero `node:` imports. Zero `require()` calls. Verified with `npx tsc --noEmit`.

## Testing

```bash
# Unit tests (mocked HTTP, 259 tests)
pnpm --filter @skald-scan/sources test

# Watch mode
pnpm --filter @skald-scan/sources test:watch

# Type check
pnpm --filter @skald-scan/sources typecheck
```

Tests mock HTTP via custom `fetch` injection. Providers are tested with fixture HTML/JSON. The orchestrator test verifies first-hit fallback with fake sources that throw on cue. Fallback discovery tests fake `searchManga` / `getManga`.

## Adding a new provider

1. Create `packages/sources/src/providers/{name}/index.ts`
2. Implement `MangaSource` interface (4 methods)
3. Use `HttpClient` for HTTP requests, `load()` from `html.ts` for HTML parsing
4. Throw `SourceError` on failures with proper `code`
5. Register in `packages/sources/src/builtins.ts` with appropriate priority
6. Export from `packages/sources/src/index.ts`
7. Write tests in `packages/sources/src/__tests__/providers/{name}.test.ts`
8. Verify: `pnpm --filter @skald-scan/sources typecheck && pnpm --filter @skald-scan/sources test`

### Provider template

```typescript
import { HttpClient, fetchText } from '../../http'
import { load } from '../../html'
import { SourceError } from '../../types'
import type { MangaSource } from '../../interface'
import type { SourceManga, SourceChapter, SourceChapterPage, SourceSearchResult } from '../../types'

export class MyProviderSource implements MangaSource {
  readonly id = 'myprovider'
  readonly name = 'My Provider'
  private http: HttpClient

  constructor() {
    this.http = new HttpClient({ timeoutMs: 15_000, retry: 2 })
  }

  async searchManga(query: string) {
    const html = await fetchText(this.http, `https://example.com/search?q=${encodeURIComponent(query)}`)
    const $ = load(html)
    // ... parse results
    return { data: results, total: results.length }
  }

  async getManga(mangaId: string) { /* ... */ }
  async getMangaChapters(mangaId: string) { /* ... */ }
  async getChapterPages(chapterId: string) { /* ... */ }
}
```

## Known limitations

1. **MangaKakalot / JapScan**: Cloudflare blocks all server-to-server requests with 403. The circuit breaker skips them after 3 failures. A proxy or browser rendering service would be needed to unblock.

2. **ComicK chapters**: Search works (50 results), but the chapter listing API endpoint changed. Needs RSC parsing rewrite.

3. **Comix**: API migrated to Next.js RSC. Needs HTML scraping rewrite.

4. **MangaReader**: Site intermittently returns HTTP 522 (origin unreachable). Circuit breaker handles this automatically.

5. **DMCA'd content**: Some chapters on MangaDex and MangaHere are DMCA'd (`isUnavailable: true`). The fallback mechanism correctly reports these but cannot serve images.

# @skald-scan/sources

Multi-source manga provider library with automatic fallback. Clean-room reimplementation of consumet.ts patterns, built for Cloudflare Workers + Node.js.

## What this is

A standalone workspace package providing a unified `MangaSource` interface across 10 manga providers. When one source fails (DMCA, timeout, rate limit), the `SourceOrchestrator` automatically falls back to the next source.

Based on [jasanpreetn9/consumet.ts](https://github.com/jasanpreetn9/consumet.ts) (the active successor fork — upstream was DMCA'd March 2026). All code is clean-room: consumet.ts was studied as reference, but zero code was copied (GPL-3.0 incompatible with this project).

## Package structure

```
packages/sources/
├── src/
│   ├── index.ts           Barrel exports: all types + 10 providers + registry + orchestrator
│   ├── types.ts           SourceError + entity types (SourceManga, SourceChapter, etc.)
│   ├── interface.ts       MangaSource contract (4 methods)
│   ├── constants.ts       MangaStatus enum
│   ├── registry.ts        MangaSourceRegistry with priority bands (FULL vs METADATA)
│   ├── orchestrator.ts    SourceOrchestrator with multi-source fallback
│   ├── builtins.ts        BUILTIN_SOURCES: all 10 providers registered with priorities
│   └── providers/
│       ├── mangadex/      MangaDex (API + at-home server) — 823 lines
│       ├── anilist/       AniList (GraphQL metadata-only) — 421 lines
│       ├── comick/        ComicK (JSON API + HTML) — 534 lines
│       ├── mangahere/     MangaHere (HTML scraping) — 669 lines
│       ├── mangapill/     MangaPill (HTML scraping) — 458 lines
│       ├── mangareader/   MangaReader (HTML + AJAX pages) — 492 lines
│       ├── asurascans/    AsuraScans (HTML + embedded JSON) — 415 lines
│       ├── weebcentral/   WeebCentral (HTMX fragments) — 407 lines
│       ├── mangakakalot/  MangaKakalot (HTML + JSON chapters) — 434 lines
│       └── comix/         Comix (Next.js RSC) — 587 lines
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

**Total: ~5,800 lines of provider code across 10 sources.**

## Quick start

```typescript
import {
  createDefaultRegistry,
  BUILTIN_SOURCES,
  SourceOrchestrator,
} from '@skald-scan/sources'

// Create registry with all 10 built-in sources
const registry = createDefaultRegistry(BUILTIN_SOURCES)
const orch = new SourceOrchestrator(registry)

// Search across ALL sources (aggregate mode)
const results = await orch.searchManga('Pandora Hearts', { limit: 5 }, { aggregate: true })
for (const r of results) {
  console.log(`[${r.sourceName}] ${r.data.length} results (${r.durationMs}ms)`)
}

// Get manga info from first source that has it
const manga = await orch.getManga('Pandora Hearts')
console.log(manga?.data.title, manga?.sourceName)

// Get chapters with fallback — prefers sources with available (non-DMCA) chapters
const chapters = await orch.getMangaChapters('Pandora Hearts', {
  language: ['fr', 'en', 'es'],
  includeUnavailable: true,
})

// Download pages from a specific source
const pages = await orch.getChapterPages('mangadex', '', chapterId)
```

## Provider status (tested June 2026)

| Provider | Priority | Search | Manga Info | Chapters | Pages | Notes |
|----------|----------|--------|------------|----------|-------|-------|
| **MangaDex** | FULL | ✅ | ✅ | ✅ | ✅ | Primary source. Rate-limited with retry/backoff. Some chapters DMCA'd. |
| **ComicK** | FULL | ✅ (50 results) | ✅ | ⚠️ 404 | ❌ | Search works great. Chapter API changed — needs RSC parsing rewrite. |
| **MangaHere** | FULL | ✅ (12 results) | ✅ | ✅ (270 ch) | ❌ | Chapters available but images DMCA'd for Pandora Hearts. |
| **MangaPill** | FULL | ✅ (3 results) | ✅ | ✅ | ❌ | URL encoding fixed (mangaId contains `/`). |
| **MangaReader** | FULL | ❌ 522 | ❌ | ❌ | ❌ | Site unreachable (origin server down). 45s timeout + retry. |
| **AsuraScans** | FULL | ✅ (0 results) | ❓ | ❓ | ❓ | Search works but no Pandora Hearts in catalog (manhwa-focused). |
| **WeebCentral** | FULL | ✅ (1 result) | ❓ | ❓ | ❓ | HTMX fragment scraping with proper headers. |
| **MangaKakalot** | FULL | ❌ 403 | ❌ | ❌ | ❌ | Cloudflare blocks server-to-server requests. Needs anti-bot (forbidden). |
| **Comix** | FULL | ❌ 404 | ❌ | ❌ | ❌ | API migrated to Next.js RSC. Needs HTML scraping rewrite. |
| **AniList** | METADATA | ✅ (3 results) | ✅ | N/A | N/A | GraphQL metadata-only (no chapters/pages by design). |

**Summary: 6/10 providers return search results. 3/10 provide chapter listings. 1/10 (MangaDex) provides downloadable pages.**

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

### Registry

Sources are registered with a priority band:
- `FULL` — can search, fetch manga info, list chapters, AND download pages (9 providers)
- `METADATA` — search + manga info only (1 provider: AniList)

The registry's `listByPriority()` returns FULL sources first, so the orchestrator tries providers that can actually serve content before metadata-only fallbacks.

### Orchestrator fallback logic

When `getMangaChapters('Pandora Hearts')` is called:

1. Search "Pandora Hearts" across all FULL sources
2. For each source that has a match, call `getMangaChapters(mangaId)`
3. If a source returns chapters with available (non-DMCA) content → return immediately
4. If all sources return only DMCA'd chapters → return the one with the most metadata
5. If a source throws (timeout, 403, etc.) → log warning and skip to next source

### Error handling

All errors use `SourceError` with typed codes:

```typescript
class SourceError extends Error {
  code: 'NOT_FOUND' | 'UPSTREAM_ERROR' | 'RATE_LIMITED' | 'PARSE_ERROR'
  cause?: unknown
}
```

Providers map HTTP errors to these codes (404 → NOT_FOUND, 429 → RATE_LIMITED, 500 → UPSTREAM_ERROR).

## Technology choices

| Concern | Choice | Why |
|---------|--------|-----|
| HTTP client | Global `fetch` | Works on CF Workers + Node.js 18+ |
| HTML parsing | `cheerio/slim` | htmlparser2 backend, CF Workers compatible (NOT default `cheerio` which uses parse5) |
| Crypto | `globalThis.crypto` | Web Crypto API (NOT `node:crypto`) |
| Module system | Pure ESM | `"type": "module"` |
| No axios | — | axios adapter needed; `fetch` is universal |
| No puppeteer | — | CF Workers incompatible; scraping providers use `fetch` + `cheerio/slim` only |

## CF Workers compatibility

All code uses only Web APIs available on Cloudflare Workers:
- `fetch` (global)
- `AbortSignal.timeout()` (for request timeouts)
- `Headers`, `URLSearchParams`, `Response`
- `crypto.randomUUID()` (for ID generation)
- `cheerio/slim` (pure JS HTML parser)

Zero `node:` imports. Zero `require()` calls. Verified with `npx tsc --noEmit`.

## Reference: consumet.ts clone

The consumet.ts reference is cloned at `packages/tmp/consumet.ts/` (gitignored). It contains 16,017 lines of TypeScript across 75 files covering manga, anime, movies, meta, and extractor providers.

Key patterns borrowed (clean-room, no code copied):
- Class-per-file structure: one provider = one file implementing `MangaSource`
- `compareTwoStrings` (Sørensen–Dice) for fuzzy title matching in meta providers
- `cleanTitle` for title normalization (roman numerals → arabic, season removal)
- `safeUnpack` for Dean Edwards packer-encoded JS (rewritten without eval)

## Known limitations

1. **MangaKakalot**: Cloudflare blocks all server-to-server requests with 403. The adapter has warmup + retry logic, but without an anti-bot library, this provider won't work from a server context.

2. **Comix**: The site migrated to a fully Next.js-rendered architecture. The old JSON API (`/api/v2/manga`) returns 404. Needs RSC (React Server Components) response parsing.

3. **ComicK chapters**: Search works perfectly (50 results for Pandora Hearts), but the chapter listing API endpoint has changed. The old `/api/comics/<slug>/chapters` returns 404. Likely needs the same RSC approach as Comix.

4. **MangaReader**: The site (`mangareader.to`) intermittently returns HTTP 522 (origin unreachable). This is a transient infrastructure issue, not a code problem. The adapter has a 45s timeout + single retry.

5. **Pandora Hearts DMCA**: All 147 chapters on MangaDex and all 270 chapters on MangaHere are DMCA'd (`isUnavailable: true`). The images return 404 from the at-home server. This is expected — the fallback mechanism correctly reports "no source has downloadable content."

## Adding a new provider

1. Create `packages/sources/src/providers/{name}/index.ts`
2. Implement `MangaSource` interface (4 methods)
3. Add JSDoc on every public method
4. Use `fetch` for HTTP, `cheerio/slim` for HTML
5. Throw `SourceError` on failures with proper `code`
6. Register in `packages/sources/src/builtins.ts`
7. Export from `packages/sources/src/index.ts`
8. Write tests in `packages/sources/src/__tests__/`
9. Verify: `cd packages/sources && npx tsc --noEmit`

## Testing

```bash
# Unit tests (mocked HTTP)
pnpm --filter @skald-scan/sources test

# Real API test (requires network)
cd packages/sources && npx tsx pandora-real-test.ts
```

The real API test searches "Pandora Hearts" across all 10 sources, reports which ones respond, and attempts to download chapter pages from the first source with available content.

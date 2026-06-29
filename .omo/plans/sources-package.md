# @skald-scan/sources — Multi-Source Media Library (Clean-Room)

## TL;DR

> **Quick Summary**: Build a new standalone `@skald-scan/sources` package — a clean-room reimplementation of consumet.ts patterns providing manga and anime source providers. CF Workers + Node.js compatible via ofetch + cheerio/slim + Web Crypto.
>
> **Deliverables**:
> - New `packages/sources/` workspace package with base infrastructure
> - 9 manga providers (MangaDex, ComicK, MangaHere, MangaPill, MangaReader, AsuraScans, WeebCentral, MangaKakalot, Comix)
> - 6 anime providers (Hianime, AnimePahe, AnimeKai, KickAssAnime, AnimeSaturn, AnimeUnity)
> - 3 meta providers (AniList, MAL, TMDB)
> - 10 video extractors (MegaCloud, VidCloud, StreamSB, StreamTape, StreamWish, MixDrop, Kwik, VideoStr, Voe, MegaUp)
> - Full type system, test suite with mocked HTTP, CF Workers bundling verification
> - Migration: delete old MangaSource from shared, new package is canonical
>
> **Estimated Effort**: XL
> **Parallel Execution**: YES - 6 waves
> **Critical Path**: Task 1 (scaffold) → Task 3 (HttpClient) → Task 4 (base classes) → Wave 2 (providers) → Wave 6 (integration) → F1-F4

---

## Context

### Original Request
Build an equivalent of consumet.ts for manga and anime that works on Cloudflare Workers and Node.js.

### Interview Summary
**Key Discussions**:
- Package location: New standalone `@skald-scan/sources` in `packages/sources/`
- HTTP client: ofetch (replaces axios, CF Workers native)
- HTML parsing: cheerio/slim (htmlparser2 backend, not parse5)
- Types: Fresh type system inspired by consumet's I* interfaces
- License: **Clean-room rewrite** (consumet.ts is GPL-3.0, skald-scan is not GPL)
- Scope: Manga + anime + meta + video extractors (no movies/TV/books)
- Existing MangaSource: Delete from shared, new package replaces it

**Research Findings**:
- jasanpreetn9/consumet.ts is the active successor fork (upstream DMCA'd March 2026)
- consumet architecture: Proxy → BaseProvider → BaseParser → specialized parsers
- All HTTP flows through `this.client` (axios) — must rewrite to ofetch
- cheerio used in 24 files — must switch to cheerio/slim import path
- Node-only blockers: got-scraping (AnimeSama, dropped), fs/path (NetMirror, dropped), node:crypto (KickAssAnime, rewrite needed)
- ofetch + cheerio/slim validated as CF Workers compatible
- Existing MangaDexClient in shared is project-owned (no license issue, can adapt)

### Metis Review
**Identified Gaps** (addressed):
- GPL-3.0 license → Resolved: clean-room rewrite confirmed
- Test workflow → Resolved: tests-after (not TDD)
- Lplayer dangling reference → Resolved: dropped (was AnimeSama-internal)
- Cookie management → Added: built into HttpClient base
- Sources→shared circular dep → Resolved: sources is standalone
- CF Workers subrequest limit → Documented: providers must be subrequest-efficient
- External service extractors → Documented: best-effort, may break if services disappear

---

## Work Objectives

### Core Objective
Build a CF Workers + Node.js compatible multi-source media library providing manga and anime providers, implemented as a clean-room rewrite with zero GPL-3.0 code contamination.

### Concrete Deliverables
- `packages/sources/` — new workspace package (`@skald-scan/sources`)
- Base infrastructure: types, HttpClient, base classes, test utilities
- 28 provider/extractor implementations with tests
- Migration: remove `packages/shared/src/sources/`, update `packages/shared/src/index.ts`

### Definition of Done
- [ ] `pnpm --filter @skald-scan/sources typecheck` exits 0
- [ ] `pnpm --filter @skald-scan/sources test` exits 0
- [ ] `pnpm --filter @skald-scan/sources build` exits 0
- [ ] Zero `from 'cheerio'` imports (must use `cheerio/slim`)
- [ ] Zero `from 'axios'` imports
- [ ] Zero `from 'node:'` imports
- [ ] Zero `require(` calls
- [ ] CF Workers dry-run bundle succeeds for at least one provider

### Must Have
- All 28 providers/extractors implemented and tested
- Every provider has at least 1 test with mocked HTTP
- Types exported from package root
- cheerio/slim used everywhere (never default cheerio)
- ofetch used for all HTTP (never axios, never node:http)
- globalThis.crypto used (never node:crypto)
- Pure ESM (`"type": "module"`)

### Must NOT Have (Guardrails)
- NO code copied from consumet.ts (clean-room — reference only)
- NO `import ... from 'cheerio'` (must be `cheerio/slim`)
- NO `import ... from 'axios'`
- NO `import ... from 'node:...'`
- NO `require()` calls
- NO `got`, `got-scraping`, `node-fetch` dependencies
- NO AnimeSama, NetMirror, Lplayer, or dedicated movie/TV *scraping* providers (TMDB meta provider IS in scope as metadata layer)
- NO proxy rotation system
- NO provider factory/registry beyond simple barrel exports
- NO dependency on `@skald-scan/shared` (standalone package)
- NO GPL-3.0 licensed code or derivatives

---

## Verification Strategy (MANDATORY)

> **ZERO HUMAN INTERVENTION** — ALL verification is agent-executed. No exceptions.

### Test Decision
- **Infrastructure exists**: NO (new package, will be set up in Task 1)
- **Automated tests**: YES (tests-after) — write tests after each provider implementation
- **Framework**: vitest with TypeScript strict mode
- **Pattern**: Mock HTTP via `vi.stubGlobal` or ofetch interceptors, test parsing/mapping logic
- **Parity testing**: YES — every provider gets a parity test comparing output against consumet.ts fixtures

### Parity Testing Strategy (MANDATORY)

> Every provider/extractor MUST have a parity test validating that our clean-room rewrite
> produces structurally equivalent output to consumet.ts for the same inputs.

**Two-tier test approach:**

**Tier 1 — Unit Tests (mocked HTTP):**
- Mock ofetch responses with saved HTML/JSON fixtures
- Test parsing/mapping logic in isolation
- Fast, deterministic, no network
- Verify: correct field extraction, type conformance, edge case handling

**Tier 2 — Parity Tests (fixture comparison):**
- Capture reference outputs from consumet.ts running on Node.js
- Store as JSON fixtures in `src/__tests__/fixtures/parity/<provider>-<method>-<query>.json`
- Run our implementation against same mocked inputs
- Compare: same field names, same types, values within structural tolerance
- Tolerance: exact match for IDs/numbers, `contains` for titles (sites may format differently)

**Fixture capture script:** `scripts/capture-parity-fixtures.ts`
- Uses `tsx` to import consumet.ts providers directly from `packages/tmp/consumet.ts/src/`
- Runs each provider's search/fetchInfo/fetchPages with sample queries
- Saves JSON output to fixtures directory
- Run manually: `pnpm --filter @skald-scan/sources run capture:parity`
- Fixtures are committed (not regenerated in CI — sites change over time)

**Parity comparison helper:** `src/__tests__/helpers/parity.ts`
- `compareProviderOutput(ours: unknown, fixture: unknown): ParityResult`
- Checks: same top-level keys, same array lengths (±10%), same ID formats
- Returns: `{ match: boolean, differences: string[] }`
- Does NOT require exact string equality (site formatting may differ slightly)

### TypeScript & vitest Best Practices (MANDATORY for all tasks)

**TypeScript:**
- `strict: true` in tsconfig — no `any` types (use `unknown` + type guards)
- Use discriminated unions for provider results: `type ProviderResult = { success: ... } | { error: ... }`
- Generic constraints on base classes: `abstract class BaseParser<T extends IResult>`
- `satisfies` operator for object literals: `{ name: 'mangadex' } satisfies ProviderMeta`
- `const` assertions for enum-like objects: `const MediaStatus = { ... } as const`
- Brand types for IDs: `type MangaId = string & { readonly _brand: unique symbol }`

**vitest:**
- Use `describe.each` / `test.each` for parameterized parity tests across providers
- `vi.spyOn(httpClient, 'get')` instead of `vi.mock` when possible (cleaner teardown)
- Snapshot testing for complex provider output shapes (but NOT for values — values change)
- Coverage thresholds in vitest.config.ts: `lines: 80, functions: 80, branches: 70`
- Use `expect.objectContaining()` for partial matches in parity tests
- `beforeAll`/`afterAll` for fixture loading, NOT `beforeEach` (fixtures don't change)

**Performance-aware patterns (Node.js best practices):**
- Prefer `for...of` over `.map().filter()` chains for large arrays (fewer allocations)
- Use `AbortSignal.timeout(ms)` (Node 18+) instead of manual setTimeout+abort
- Batch HTTP requests with `Promise.all` but cap concurrency (e.g., p-limit pattern)
- Stream large responses (chapter page lists) instead of buffering
- Cache repeated computations: `const memoized = memoize(fn)` for pure parsers
- Use `structuredClone()` for deep copies (Node 18+, faster than JSON.parse(JSON.stringify))
- Avoid `Date.now()` in hot paths — cache the timestamp per request cycle

### QA Policy
Every task MUST include agent-executed QA scenarios.
Evidence saved to `.omo/evidence/task-{N}-{scenario-slug}.{ext}`.

- **Provider/Extractor**: Use Bash (vitest) — Run test suite, assert pass count
- **Package-level**: Use Bash (tsc/turbo) — Type check, build, lint
- **CF Workers**: Use Bash (wrangler dry-run) — Verify bundle compiles for Workers

---

## Execution Strategy

### Parallel Execution Waves

```
Wave 1 (Foundation — 5 parallel tasks):
├── Task 1: Package scaffolding [quick]
├── Task 2: Type definitions [quick]
├── Task 3: HttpClient (ofetch wrapper) [deep]
├── Task 4: Base classes (BaseProvider, BaseParser, MangaParser, AnimeParser, VideoExtractor) [deep]
└── Task 5: Test utilities + mock HTTP helpers [quick]

Wave 2 (Manga batch 1 + Extractors batch 1 — 8 parallel):
├── Task 6: MangaDex provider [deep] (depends: 2, 3, 4)
├── Task 7: ComicK provider [deep] (depends: 2, 3, 4)
├── Task 8: MangaHere provider [deep] (depends: 2, 3, 4)
├── Task 9: MangaPill provider [deep] (depends: 2, 3, 4)
├── Task 10: MangaReader provider [deep] (depends: 2, 3, 4)
├── Task 11: MegaCloud extractor [unspecified-high] (depends: 2, 3, 4)
├── Task 12: VidCloud extractor [unspecified-high] (depends: 2, 3, 4)
└── Task 13: StreamSB extractor [unspecified-high] (depends: 2, 3, 4)

Wave 3 (Manga batch 2 + Extractors batch 2 — 8 parallel):
├── Task 14: AsuraScans provider [deep] (depends: 2, 3, 4)
├── Task 15: WeebCentral provider [deep] (depends: 2, 3, 4)
├── Task 16: MangaKakalot provider [deep] (depends: 2, 3, 4)
├── Task 17: Comix provider [deep] (depends: 2, 3, 4)
├── Task 18: StreamTape extractor [unspecified-high] (depends: 2, 3, 4)
├── Task 19: StreamWish extractor [unspecified-high] (depends: 2, 3, 4)
├── Task 20: MixDrop extractor [unspecified-high] (depends: 2, 3, 4)
└── Task 21: Kwik extractor [unspecified-high] (depends: 2, 3, 4)

Wave 4 (Extractors batch 3 + Anime batch 1 — 6 parallel):
├── Task 22: VideoStr extractor [unspecified-high] (depends: 2, 3, 4)
├── Task 23: Voe extractor [unspecified-high] (depends: 2, 3, 4)
├── Task 24: MegaUp extractor [unspecified-high] (depends: 2, 3, 4)
├── Task 25: Hianime provider [deep] (depends: 2, 3, 4, + extractors for episode sources)
├── Task 26: AnimePahe provider [deep] (depends: 2, 3, 4, + extractors)
└── Task 27: AnimeKai provider [deep] (depends: 2, 3, 4, + extractors)

Wave 5 (Anime batch 2 + Meta providers — 6 parallel):
├── Task 28: KickAssAnime provider [deep] (depends: 2, 3, 4, + Web Crypto rewrite)
├── Task 29: AnimeSaturn provider [deep] (depends: 2, 3, 4, + extractors)
├── Task 30: AnimeUnity provider [deep] (depends: 2, 3, 4, + extractors)
├── Task 31: AniList meta provider [deep] (depends: 2, 3, 4)
├── Task 32: MAL meta provider [deep] (depends: 2, 3, 4)
└── Task 33: TMDB meta provider [deep] (depends: 2, 3, 4)

Wave 6 (Integration + cleanup — 3 parallel):
├── Task 34: Barrel exports + provider index files [quick]
├── Task 35: Remove MangaSource from shared + update shared index [quick]
└── Task 36: CF Workers bundling verification [quick]

Wave FINAL (4 parallel reviews):
├── Task F1: Plan compliance audit [oracle]
├── Task F2: Code quality review [unspecified-high]
├── Task F3: Real manual QA [unspecified-high]
└── Task F4: Scope fidelity check [deep]

Critical Path: Task 1 → Task 3 → Task 4 → Task 6 → Task 34 → Task 36 → F1-F4
Parallel Speedup: ~80% faster than sequential
Max Concurrent: 8 (Waves 2 & 3)
```

### Dependency Matrix

| Task | Depends On | Blocks |
|------|-----------|--------|
| 1-5 | None (Wave 1) | All Wave 2+ |
| 6-13 | 2, 3, 4 | Wave 4+ (anime needs extractors) |
| 14-21 | 2, 3, 4 | Wave 4+ |
| 22-27 | 2, 3, 4 | Wave 5 |
| 28-33 | 2, 3, 4 | Wave 6 |
| 34-36 | All providers | F1-F4 |

### Agent Dispatch Summary

- **Wave 1**: 5 tasks — T1 → `quick`, T2 → `quick`, T3 → `deep`, T4 → `deep`, T5 → `quick`
- **Wave 2**: 8 tasks — T6-T10 → `deep`, T11-T13 → `unspecified-high`
- **Wave 3**: 8 tasks — T14-T17 → `deep`, T18-T21 → `unspecified-high`
- **Wave 4**: 6 tasks — T22-T24 → `unspecified-high`, T25-T27 → `deep`
- **Wave 5**: 6 tasks — T28-T33 → `deep`
- **Wave 6**: 3 tasks — T34-T36 → `quick`
- **FINAL**: 4 tasks — F1 → `oracle`, F2 → `unspecified-high`, F3 → `unspecified-high`, F4 → `deep`

---

## TODOs

> **Standard Provider References** (applies to ALL provider/extractor tasks below):
> - **consumet.ts local clone**: `packages/tmp/consumet.ts/` (gitignored, REFERENCE ONLY). Read the corresponding provider file (e.g., `packages/tmp/consumet.ts/src/providers/manga/mangadex.ts`) to understand EXPECTED DATA SHAPES, site structure, and data flow. Do NOT copy code — implement fresh.
> - **Target site URL**: Study the live site's HTML structure and/or API endpoints independently. Use `curl` or browser devtools to inspect requests.
> - **Our base classes**: `src/models/` in this package (HttpClient, BaseProvider, MangaParser, AnimeParser, VideoExtractor).
> - **Our type definitions**: `src/models/types.ts` in this package (IMangaResult, IAnimeResult, ISource, etc.).
> - **Our utilities**: `src/utils/` in this package (compareTwoStrings, cleanTitle, safeUnpack, splitAuthor, substringBefore/After — see Task 5b).
> - **cheerio/slim docs**: https://cheerio.js.org/docs/intro — use `import { load } from 'cheerio/slim'` (NOT `cheerio`).

### Wave 1 — Foundation

- [ ] 1. **Package scaffolding**

  **What to do**:
  - Create `packages/sources/` directory
  - Create `packages/sources/package.json`: name `@skald-scan/sources`, `"private": true`, `"type": "module"`, `"main": "./src/index.ts"`, `"exports": {".": "./src/index.ts"}`, scripts: `typecheck`, `test`, `test:watch`, `build` (tsc)
  - Add dependencies: `ofetch`, `cheerio`
  - Add devDependencies: `typescript`, `vitest`
  - Create `packages/sources/tsconfig.json`: `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`, `strict: true`, `declaration: true` — copy from `packages/shared/tsconfig.json`
  - Create `packages/sources/vitest.config.ts`: `environment: 'node'`, `include: ['src/__tests__/**/*.test.ts']`, NO `globals: true`
  - Create `packages/sources/src/index.ts` (empty placeholder)
  - Run `pnpm install` to register the workspace package

  **Must NOT do**:
  - Do NOT add `drizzle.config.ts` (no database)
  - Do NOT add ESLint config
  - Do NOT add `@skald-scan/shared` as a dependency (standalone)

  **Recommended Agent Profile**:
  - **Category**: `quick`
  - **Skills**: [`turborepo`, `pnpm`]

  **Parallelization**:
  - **Can Run In Parallel**: NO (must complete first — Tasks 2-5 depend on package existing)
  - **Blocks**: Tasks 2-5 (Wave 1), all Wave 2+ tasks
  - **Blocked By**: None

  **References**:
  - `packages/shared/package.json` — exact pattern for workspace package shape
  - `packages/shared/tsconfig.json` — compiler options pattern
  - `packages/shared/vitest.config.ts` — test config pattern (no globals)
  - `pnpm-workspace.yaml` — confirms `packages/*` glob picks up new package
  - `turbo.json` — task pipeline

  **Acceptance Criteria**:
  - [ ] `pnpm --filter @skald-scan/sources typecheck` exits 0
  - [ ] `ofetch` and `cheerio` resolve when imported

  **QA Scenarios**:
  ```
  Scenario: Package recognized by workspace
    Tool: Bash
    Steps:
      1. Run: pnpm --filter @skald-scan/sources typecheck
      2. Assert: exits 0
    Expected Result: Exit code 0
    Evidence: .omo/evidence/task-1-workspace-recognized.txt
  ```

  **Commit**: YES — `feat(sources): scaffold @skald-scan/sources package`

- [ ] 2. **Type definitions**

  **What to do**:
  - Create `packages/sources/src/models/types.ts`
  - Define fresh type system (NOT copied from consumet):
    - `ISearch<T>`: `{ currentPage?, hasNextPage?, totalPages?, results: T[] }`
    - `IMangaResult`: `{ id, title: string | ITitle, image?, description?, status?, altTitles? }`
    - `IMangaInfo extends IMangaResult`: adds `authors?, genres?, chapters?: IMangaChapter[]`
    - `IMangaChapter`: `{ id, title, volume?, pages?, releaseDate? }`
    - `IMangaChapterPage`: `{ img, page }`
    - `IAnimeResult`: `{ id, title: string | ITitle, image?, status?, type?, releaseDate? }`
    - `IAnimeInfo extends IAnimeResult`: adds `genres?, description?, totalEpisodes?, episodes?: IAnimeEpisode[]`
    - `IAnimeEpisode`: `{ id, number, title?, isFiller?, image? }`
    - `ISource`: `{ headers?, sources: IVideo[], subtitles? }`
    - `IVideo`: `{ url, quality?, isM3U8?, isDASH? }`
    - `IEpisodeServer`: `{ name, url }`
    - Enums: `MediaStatus`, `MediaFormat`, `SubOrSub`, `StreamingServers`, `TvType`
  - Create `packages/sources/src/models/index.ts` barrel re-exporting types

  **Must NOT do**:
  - Do NOT copy consumet's type definitions — write fresh
  - Do NOT import from `@skald-scan/shared`

  **Recommended Agent Profile**:
  - **Category**: `quick`
  - **Skills**: [`typescript-magician`]

  **Parallelization**:
  - **Can Run In Parallel**: YES (with Tasks 3, 4, 5 after Task 1)
  - **Blocks**: All Wave 2+ tasks
  - **Blocked By**: Task 1

  **References**:
  - `packages/shared/src/constants.ts` — enum pattern
  - consumet's types (REFERENCE ONLY — field names providers return)

  **Acceptance Criteria**:
  - [ ] `pnpm --filter @skald-scan/sources typecheck` exits 0

  **QA Scenarios**:
  ```
  Scenario: Types compile
    Tool: Bash
    Steps: 1. Run: pnpm --filter @skald-scan/sources typecheck
    Expected Result: Exit 0
    Evidence: .omo/evidence/task-2-types-compile.txt
  ```

  **Commit**: YES (groups with Wave 1)

- [ ] 3. **HttpClient (ofetch wrapper)**

  **What to do**:
  - Create `packages/sources/src/models/http-client.ts`
  - Implement `HttpClient` class wrapping `ofetch`:
    - Constructor: `{ baseURL?, defaultHeaders?, timeout=15000, retries=2 }`
    - `get<T>(url, opts?)`, `post<T>(url, body?, opts?)`, `getText(url, opts?)`
    - Retry on 429 + 5xx with exponential backoff (1s, 2s, 4s)
    - Timeout via AbortController
    - Cookie store: `Map<string, string>`, auto-sent as `Cookie` header
    - `setHeader(key, value)`, `setCookies(map)`, `getCookies()`
  - Use `import { ofetch } from 'ofetch'` (NEVER `ofetch/node`)

  **Must NOT do**:
  - Do NOT import `axios`, `node:http`, `got`, `node-fetch`
  - Do NOT use `ofetch/node`

  **Recommended Agent Profile**:
  - **Category**: `deep`
  - **Skills**: [`workers-best-practices`, `node`]

  **Parallelization**:
  - **Can Run In Parallel**: YES (with Tasks 2, 4, 5 after Task 1)
  - **Blocks**: All provider/extractor tasks
  - **Blocked By**: Task 1

  **References**:
  - `packages/shared/src/mangadex/client.ts` — retry/backoff/429 pattern (project-owned)
  - consumet's `proxy.ts` (REFERENCE ONLY — interface providers expect)
  - https://github.com/unjs/ofetch — API docs

  **Acceptance Criteria**:
  - [ ] HttpClient get/post/getText methods work with mocked ofetch
  - [ ] Retry triggers on 429
  - [ ] Cookie persistence across requests

  **QA Scenarios**:
  ```
  Scenario: Retry on 429
    Tool: Bash (vitest)
    Steps:
      1. Mock ofetch: throw 429 on first call, succeed on second
      2. Call httpClient.get('/test')
      3. Assert: ofetch called twice, result returned
    Expected Result: Retry happened, result returned
    Evidence: .omo/evidence/task-3-http-retry.txt

  Scenario: Cookie persistence
    Tool: Bash (vitest)
    Steps:
      1. Mock response with Set-Cookie header
      2. Make second request
      3. Assert: Cookie header contains persisted cookie
    Expected Result: Cookie sent on second request
    Evidence: .omo/evidence/task-3-http-cookies.txt
  ```

  **Commit**: YES (groups with Wave 1)

- [ ] 4. **Base classes (BaseProvider, parsers, VideoExtractor)**

  **What to do**:
  - Create base class hierarchy (fresh design, NOT copied from consumet):
  - `src/models/base-provider.ts`: abstract `name`, `baseUrl`, `languages=['en']`, `isNSFW=false`, `isWorking=true`, constructor takes `HttpClient`
  - `src/models/base-parser.ts`: extends BaseProvider, abstract `search(query, ...args): Promise<ISearch<any>>`
  - `src/models/manga-parser.ts`: extends BaseParser, abstract `fetchMangaInfo(id): Promise<IMangaInfo>`, `fetchChapterPages(id): Promise<IMangaChapterPage[]>`
  - `src/models/anime-parser.ts`: extends BaseParser, abstract `fetchAnimeInfo(id)`, `fetchEpisodeSources(id, ...args)`, `fetchEpisodeServers(id, ...args)`
  - `src/models/movie-parser.ts`: extends BaseParser, abstract `fetchMediaInfo(id, type?)`, `fetchEpisodeSources(id, ...args)`, `fetchEpisodeServers(id, ...args)`, `supportedTypes: Set<TvType>`
  - `src/models/video-extractor.ts`: extends BaseProvider, abstract `serverName`, `extract(url, ...args): Promise<IVideo[] | ISource>`

  **Must NOT do**:
  - Do NOT copy consumet's class code
  - Do NOT add proxy rotation

  **Recommended Agent Profile**:
  - **Category**: `deep`
  - **Skills**: [`typescript-magician`]

  **Parallelization**:
  - **Can Run In Parallel**: YES (with Tasks 2, 3, 5 after Task 1)
  - **Blocks**: ALL Wave 2+ provider/extractor tasks
  - **Blocked By**: Tasks 1, 2 (package + types)

  **References**:
  - consumet's base classes (REFERENCE ONLY — method signatures)
  - `packages/shared/src/mangadex/client.ts` — class-based client pattern

  **Acceptance Criteria**:
  - [ ] Abstract classes prevent direct instantiation
  - [ ] Concrete subclass compiles and calls work

  **QA Scenarios**:
  ```
  Scenario: Concrete subclass works
    Tool: Bash (vitest)
    Steps:
      1. Create minimal test subclass of MangaParser
      2. Implement abstract methods with stub returns
      3. Call search(), fetchMangaInfo(), fetchChapterPages()
    Expected Result: All methods callable, return stub values
    Evidence: .omo/evidence/task-4-base-classes.txt
  ```

  **Commit**: YES (groups with Wave 1)

- [ ] 5. **Test utilities + mock HTTP helpers**

  **What to do**:
  - Create `src/__tests__/helpers/mock-http.ts`: `createMockHttpClient(responses)`, `mockFetch(url, response)`, `loadFixture(name)`
  - Create `src/__tests__/fixtures/` directory for HTML/JSON test fixtures
  - Create `src/__tests__/helpers.test.ts` to verify utilities work
  - Test helpers use `vi.mock` to stub ofetch — NO real network calls

  **Must NOT do**:
  - Do NOT make real network calls in any test

  **Recommended Agent Profile**:
  - **Category**: `quick`
  - **Skills**: [`vitest`]

  **Parallelization**:
  - **Can Run In Parallel**: YES (with Tasks 2, 3, 4 after Task 1)
  - **Blocks**: All Wave 2+ test files
  - **Blocked By**: Tasks 1, 3 (package + HttpClient)

  **References**:
  - `apps/dashboard/server/__tests__/sync-engine.test.ts` — vi.mock + createEvent pattern
  - `packages/shared/src/__tests__/` — existing test patterns
  - Root AGENTS.md: import from 'vitest' explicitly (no globals)

  **Acceptance Criteria**:
  - [ ] Helper tests pass
  - [ ] Mock HTTP returns canned responses without network

  **QA Scenarios**:
  ```
  Scenario: Mock utilities work
    Tool: Bash (vitest)
    Steps: 1. Run: pnpm --filter @skald-scan/sources test -- --run helpers
    Expected Result: All helper tests pass
    Evidence: .omo/evidence/task-5-test-helpers.txt
  ```

  **Commit**: YES (groups with Wave 1)

* **5b. **Utility functions** (clean-room reimplemented from consumet utils)

  **What to do**:
  - Create `src/utils/index.ts` with the following utility functions (write FRESH, do NOT copy):
  - `USER_AGENT`: Standard browser User-Agent string for scraping requests
  - `compareTwoStrings(a, b)`: Sørensen–Dice coefficient for string similarity (0-1). Used by meta providers for fuzzy title matching.
  - `cleanTitle(title)`: Normalize anime/manga titles — removes season markers (`2nd Season`), roman numerals→arabic, special chars, parenthetical suffixes. Used by AniList/MAL.
  - `findSimilarTitles(input, titles[])`: Filter+sort titles by similarity score using compareTwoStrings. Used by meta providers.
  - `splitAuthor(authors)`: Split comma/semicolon-separated author strings into array.
  - `substringBefore(str, find)`, `substringAfter(str, find)`, `substringBeforeLast(str, find)`, `substringAfterLast(str, find)`: String position helpers used by many providers.
  - `safeUnpack(packedSource)`: Unpack Dean Edwards packer-encoded JavaScript. IMPORTANT: consumet's version uses eval-like patterns — rewrite without eval. This is needed by some providers that encounter packed JS.
  - `isJson(str)`: Check if string is valid JSON.
  - `convertDuration(ms)`: Convert milliseconds to ISO 8601 duration string (PT#H#M#S).
  - Create `src/__tests__/utils.test.ts` with tests for each utility function

  **Must NOT do**:
  - Do NOT copy consumet's utils.ts code — reimplement fresh
  - Do NOT use eval() in safeUnpack — use regex substitution only

  **Recommended Agent Profile**:
  - **Category**: `deep`
  - **Skills**: [`typescript-magician`]

  **Parallelization**:
  - **Can Run In Parallel**: YES (with other Wave 1 tasks)
  - **Blocks**: Meta providers (AniList, MAL) need compareTwoStrings/cleanTitle/findSimilarTitles
  - **Blocked By**: Task 1 (package must exist)

  **References**:
  - `packages/tmp/consumet.ts/src/utils/utils.ts` — REFERENCE ONLY. Study the ALGORITHMS (especially Sørensen–Dice, romanToArabic, packer unpacking) but reimplement fresh.
  - Sørensen–Dice coefficient: https://en.wikipedia.org/wiki/Sørensen–Dice_coefficient
  - Dean Edwards packer format: https://github.com/dean Edwards/packer

  **Acceptance Criteria**:
  - [ ] All utility functions exported from `src/utils/index.ts`
  - [ ] `pnpm --filter @skald-scan/sources test -- --run utils` passes
  - [ ] compareTwoStrings returns 1.0 for identical strings, 0.0 for no overlap
  - [ ] cleanTitle normalizes 'Season 2' → '2', 'III' → '3'
  - [ ] safeUnpack does NOT use eval

  **QA Scenarios**:
  ```
  Scenario: String similarity works correctly
    Tool: Bash (vitest)
    Steps:
      1. Call compareTwoStrings('hello world', 'hello world')
      2. Assert: returns 1.0
      3. Call compareTwoStrings('abc', 'xyz')
      4. Assert: returns 0.0
      5. Call compareTwoStrings('naruto', 'naruto shippuden')
      6. Assert: returns > 0.5
    Expected Result: Similarity scores are correct
    Evidence: .omo/evidence/task-5b-compare-strings.txt

  Scenario: Title cleaning normalizes correctly
    Tool: Bash (vitest)
    Steps:
      1. Call cleanTitle('Naruto Season 2')
      2. Assert: does not contain 'Season'
      3. Call cleanTitle('Part III')
      4. Assert: contains '3' not 'III'
    Expected Result: Titles are normalized
    Evidence: .omo/evidence/task-5b-clean-title.txt
  ```

  **Commit**: YES (groups with Wave 1)

* **5c. Parity Test Framework + Fixture Capture Script**

  **What to do**:
  - Create `src/__tests__/helpers/parity.ts`:
    - `compareProviderOutput(ours: unknown, fixture: unknown): ParityResult`
    - Checks: same top-level keys, same array lengths (±10%), same ID formats
    - Returns: `{ match: boolean, differences: string[] }`
    - Uses `expect.objectContaining()` for partial matches — does NOT require exact string equality
  - Create `src/__tests__/fixtures/parity/` directory
  - Create `scripts/capture-parity-fixtures.ts`:
    - Uses `tsx` to import from `packages/tmp/consumet.ts/src/providers/...`
    - Runs each provider's search/fetchInfo with sample queries (e.g., 'naruto', 'one piece')
    - Saves JSON output to `src/__tests__/fixtures/parity/<provider>-<method>-<query>.json`
    - Handle errors gracefully (some providers may be down during capture)
  - Add `capture:parity` script to package.json: `tsx scripts/capture-parity-fixtures.ts`
  - Add `vitest.config.ts` coverage thresholds: `lines: 80, functions: 80, branches: 70`
  - Create example parity test: `src/__tests__/parity-example.test.ts` showing the pattern

  **Must NOT do**:
  - Do NOT require network access in CI tests — fixtures are pre-captured and committed
  - Do NOT expect exact string equality — sites format text differently over time

  **Recommended Agent Profile**:
  - **Category**: `deep`
  - **Skills**: [`vitest`, `typescript-magician`, `node`]

  **Parallelization**:
  - **Can Run In Parallel**: YES (with other Wave 1 tasks)
  - **Blocks**: All provider parity tests depend on this framework
  - **Blocked By**: Task 1 (package must exist)

  **References**:
  - `packages/tmp/consumet.ts/src/providers/` — import path for fixture capture
  - vitest docs: https://vitest.dev/guide/ — describe.each, test.each, coverage config
  - TypeScript strict patterns: https://www.typescriptlang.org/tsconfig#strict

  **Acceptance Criteria**:
  - [ ] `compareProviderOutput` function exported and tested
  - [ ] Fixture capture script runs: `pnpm --filter @skald-scan/sources run capture:parity`
  - [ ] Coverage thresholds configured in vitest.config.ts
  - [ ] Example parity test passes

  **QA Scenarios**:
  ```
  Scenario: Parity comparison detects structural match
    Tool: Bash (vitest)
    Steps:
      1. Create two objects with same keys but slightly different values
      2. Call compareProviderOutput(ours, fixture)
      3. Assert: match=true, differences=[]
    Expected Result: Structural match passes despite minor value differences
    Evidence: .omo/evidence/task-5c-parity-comparison.txt

  Scenario: Parity comparison detects missing fields
    Tool: Bash (vitest)
    Steps:
      1. Create ours={id:'1',title:'test'} and fixture={id:'1',title:'test',image:'url'}
      2. Call compareProviderOutput(ours, fixture)
      3. Assert: match=false, differences contains 'image'
    Expected Result: Missing field detected
    Evidence: .omo/evidence/task-5c-parity-missing.txt

  Scenario: Fixture capture script runs
    Tool: Bash
    Steps:
      1. Run: pnpm --filter @skald-scan/sources run capture:parity
      2. Check: src/__tests__/fixtures/parity/ has JSON files
    Expected Result: At least 3 fixture files created
    Evidence: .omo/evidence/task-5c-fixture-capture.txt
  ```

  **Commit**: YES (groups with Wave 1)


### Clean-Room Analysis: Good vs Bad Patterns in consumet.ts

> The following analysis is for executing agents. Study the GOOD patterns to replicate (fresh). Avoid the BAD patterns.

**GOOD patterns to reimplement:**
- Class-per-file structure: one provider = one file, extends appropriate parser
- `compareTwoStrings` + `findSimilarTitles`: Sørensen–Dice for fuzzy title matching in meta providers
- `cleanTitle`: Title normalization (roman numerals → arabic, season removal)
- `safeUnpack`: Dean Edwards packer decoder (needed for some scraping sites with obfuscated JS)
- Pre-built GraphQL queries for AniList (search, trending, popular, genre filter, airing schedule)
- `substringBefore/After/BeforeLast/AfterLast`: Clean string position helpers
- Provider methods consistently return consumet's interface types (`ISearch<IMangaResult>`, etc.)
- Cookie-based session handling (Hianime watchlist, AnimePahe)

**BAD patterns to fix in our rewrite:**
- `import { load } from 'cheerio'` → MUST use `cheerio/slim` (parse5 doesn't work on CF Workers)
- `import * as crypto from 'crypto'` → MUST use `globalThis.crypto` (Web Crypto API)
- `import axios` → MUST use `ofetch`
- `safeUnpack` uses eval-like regex replacement patterns → rewrite WITHOUT eval (CSP-safe)
- `import('got-scraping')` dynamic import (AnimeSama) → dropped entirely
- No retry logic on network failures → add retry+backoff to HttpClient
- Inconsistent error handling (some throw, others return empty) → standardize on throwing
- Missing TypeScript strict null checks (`any` types, missing `?.` chains)
- `getHashFromImage` is a stub that returns 'hash' → implement properly or remove
- `form-data`, `node-fetch`, `yarn` are dead deps → not needed
- `cloudscraper` in devDeps (CF anti-bot bypass) → not needed for our use case


### Standard Provider Acceptance Criteria (applies to ALL provider/extractor tasks)

> Every provider MUST meet ALL of these in addition to its task-specific criteria:

1. **Unit tests pass**: `pnpm --filter @skald-scan/sources test -- --run <provider-name>` exits 0
2. **Parity test passes**: Output compared against consumet.ts fixture via `compareProviderOutput()` — ≥90% structural match (same keys, same types, same array shapes)
3. **TypeScript strict**: Zero `any` types, zero `@ts-ignore`, proper generic constraints
4. **Zero forbidden imports**: No `cheerio` (only `cheerio/slim`), no `axios`, no `node:*`, no `require()`
5. **Coverage**: Provider file ≥80% line coverage from tests
6. **Error handling**: Network errors throw with descriptive message (not swallowed silently)
7. **Parity fixture committed**: `src/__tests__/fixtures/parity/<provider>-*.json` exists

### Wave 2 — Manga Providers (Batch 1) + Extractors (Batch 1)

- [ ] 6. **MangaDex provider** (API-based)

  **What to do**:
  - Create `src/providers/manga/mangadex.ts`
  - Implement `MangaDex extends MangaParser` with: `search(query, page?)`, `fetchMangaInfo(id)`, `fetchChapterPages(id)`
  - ADAPT existing `packages/shared/src/mangadex/client.ts` logic (project-owned, not GPL) — the rate limiting, pagination, cover URL building, relationship parsing
  - Base URL: `https://api.mangadex.org`
  - Uses HttpClient for all requests
  - Create `src/__tests__/mangadex.test.ts` with mocked MangaDex API responses

  **Must NOT do**: Do NOT copy from consumet's mangadex.ts — adapt from our own MangaDexClient

  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 2 parallel, depends on Tasks 2,3,4
  **References**:
  - `packages/shared/src/mangadex/client.ts` — ADAPT THIS (project-owned)
  - `packages/shared/src/mangadex/types.ts` — MangaDex API shapes
  - `packages/shared/src/sources/mangadex-adapter.ts` — extraction logic to adapt
  - https://api.mangadex.org/docs.html — API reference
  **Acceptance Criteria**:
  - [ ] `pnpm --filter @skald-scan/sources test -- --run mangadex` passes
  - [ ] search() returns `ISearch<IMangaResult>`
  - [ ] fetchMangaInfo() returns `IMangaInfo` with chapters
  - [ ] fetchChapterPages() returns `IMangaChapterPage[]`
  **QA Scenarios**:
  ```
  Scenario: Search returns results
    Tool: Bash (vitest)
    Steps: 1. Mock MangaDex API search response 2. Call search('one piece') 3. Assert results array non-empty
    Expected Result: IMangaResult[] with id, title, image
    Evidence: .omo/evidence/task-6-mangadex-search.txt
  Scenario: Fetch manga info with chapters
    Tool: Bash (vitest)
    Steps: 1. Mock manga + chapters API 2. Call fetchMangaInfo(id) 3. Assert chapters array
    Expected Result: IMangaInfo with chapters[].id, title
    Evidence: .omo/evidence/task-6-mangadex-info.txt
  ```
  **Commit**: YES

- [ ] 7. **ComicK provider** (JSON API)
  **What to do**: Create `src/providers/manga/comick.ts`, implement `ComicK extends MangaParser`. API at `comick.art/api`. Study the API endpoints for search, manga detail, chapters, pages.
  **Must NOT do**: Do NOT copy consumet's comick.ts
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 2 parallel, depends on Tasks 2,3,4
  **References**: consumet's comick.ts (REFERENCE ONLY), https://github.com/comick-app/comick-client (if exists)
  **Acceptance Criteria**: Tests pass with mocked ComicK API
  **QA Scenarios**: vitest: search returns results, fetchMangaInfo returns chapters, fetchChapterPages returns page URLs
  **Commit**: YES

- [ ] 8. **MangaHere provider** (HTML scraping)
  **What to do**: Create `src/providers/manga/mangahere.ts`, implement `MangaHere extends MangaParser`. Scrape `mangahere.cc`. Use `cheerio/slim` for HTML parsing. Study site HTML structure.
  **Must NOT do**: Do NOT copy consumet's mangahere.ts, use `cheerio/slim` not `cheerio`
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 2 parallel
  **References**: consumet's mangahere.ts (REFERENCE ONLY for selector patterns to study independently)
  **Acceptance Criteria**: Tests pass with mocked HTML fixtures
  **QA Scenarios**: vitest: search parses HTML results, fetchMangaInfo parses detail page, fetchChapterPages returns image URLs
  **Commit**: YES

- [ ] 9. **MangaPill provider** (HTML scraping)
  **What to do**: Create `src/providers/manga/mangapill.ts`, implement `MangaPill extends MangaParser`. Scrape `mangapill.com`.
  **References**: See Standard Provider References. Target: https://mangapill.com. consumet ref: src/providers/manga/mangapill.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 2 parallel
  **Acceptance Criteria**: Tests pass with mocked HTML
  **Commit**: YES

- [ ] 10. **MangaReader provider** (HTML scraping)
  **What to do**: Create `src/providers/manga/mangareader.ts`, implement `MangaReader extends MangaParser`. Scrape `mangareader.to`.
  **References**: See Standard Provider References. Target: https://mangareader.to. consumet ref: src/providers/manga/mangareader.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 2 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 11. **MegaCloud video extractor**
  **What to do**: Create `src/extractors/megacloud.ts`, implement `MegaCloud extends VideoExtractor`. Extract video sources from MegaCloud embed URLs. NOTE: consumet delegates to external `crawlr.cc` API — design your own extraction or use the API as documented.
  **Must NOT do**: Do NOT copy consumet's extractor code
  **References**: See Standard Provider References. consumet ref: src/extractors/megacloud.ts. External API: crawlr.cc (may be unreliable — design for graceful degradation).
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 2 parallel
  **Acceptance Criteria**: Tests pass with mocked response
  **Commit**: YES

- [ ] 12. **VidCloud video extractor**
  **What to do**: Create `src/extractors/vidcloud.ts`, implement `VidCloud extends VideoExtractor`.
  **References**: See Standard Provider References. consumet ref: src/extractors/vidcloud.ts. Study how anime providers use VidCloud for episode source extraction.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 2 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 13. **StreamSB video extractor**
  **What to do**: Create `src/extractors/streamsb.ts`, implement `StreamSB extends VideoExtractor`.
  **References**: See Standard Provider References. consumet ref: src/extractors/streamsb.ts.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 2 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

### Wave 3 — Manga Providers (Batch 2) + Extractors (Batch 2)

- [ ] 14. **AsuraScans provider** (HTML scraping)
  **What to do**: Create `src/providers/manga/asurascans.ts`, implement `AsuraScans extends MangaParser`. Scrape `asuracomic.net`.
  **References**: See Standard Provider References. Target: https://asuracomic.net. consumet ref: src/providers/manga/asurascans.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass with mocked HTML
  **Commit**: YES

- [ ] 15. **WeebCentral provider** (HTML/HTMX scraping)
  **What to do**: Create `src/providers/manga/weebcentral.ts`, implement `WeebCentral extends MangaParser`. Scrape `weebcentral.com`. Note: uses HTMX patterns.
  **References**: See Standard Provider References. Target: https://weebcentral.com (HTMX returns HTML fragments). consumet ref: src/providers/manga/weebcentral.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 16. **MangaKakalot provider** (API-based)
  **What to do**: Create `src/providers/manga/mangakakalot.ts`, implement `MangaKakalot extends MangaParser`. Uses JSON API.
  **References**: See Standard Provider References. Target: https://www.mangakakalot.gg (JSON API). consumet ref: packages/tmp/consumet.ts/src/providers/manga/mangakakalot.ts.
  **Recommended Agent Profile**: `deep`
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 17. **Comix provider** (Next.js RSC scraping)
  **What to do**: Create `src/providers/manga/comix.ts`, implement `Comix extends MangaParser`. Scrape `comix.to` (Next.js RSC responses).
  **References**: See Standard Provider References. Target: https://comix.to (Next.js RSC streaming). consumet ref: src/providers/manga/comix.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 18. **StreamTape video extractor**
  **What to do**: Create `src/extractors/streamtape.ts`
  **References**: See Standard Provider References. consumet ref: src/extractors/streamtape.ts.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 19. **StreamWish video extractor**
  **What to do**: Create `src/extractors/streamwish.ts`
  **References**: See Standard Provider References. consumet ref: src/extractors/streamwish.ts.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 20. **MixDrop video extractor**
  **What to do**: Create `src/extractors/mixdrop.ts`
  **References**: See Standard Provider References. consumet ref: src/extractors/mixdrop.ts.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 21. **Kwik video extractor**
  **What to do**: Create `src/extractors/kwik.ts`
  **References**: See Standard Provider References. consumet ref: src/extractors/kwik.ts.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 3 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

### Wave 4 — Extractors (Batch 3) + Anime Providers (Batch 1)

- [ ] 22. **VideoStr video extractor**
  **What to do**: Create `src/extractors/videostr.ts`, implement `VideoStr extends VideoExtractor`
  **References**: See Standard Provider References. consumet ref: src/extractors/videostr.ts.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 4 parallel
  **Acceptance Criteria**: Tests pass with mocked response
  **Commit**: YES

- [ ] 23. **Voe video extractor**
  **What to do**: Create `src/extractors/voe.ts`, implement `Voe extends VideoExtractor`
  **References**: See Standard Provider References. consumet ref: src/extractors/voe.ts.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 4 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 24. **MegaUp video extractor**
  **What to do**: Create `src/extractors/megaup.ts`, implement `MegaUp extends VideoExtractor`. Note: involves token generation + iframe decoding.
  **References**: See Standard Provider References. consumet ref: src/extractors/megaup.ts. Study token generation + iframe decoding approach independently.
  **Recommended Agent Profile**: `unspecified-high`
  **Parallelization**: Wave 4 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 25. **Hianime provider** (HTML scraping — complex)
  **What to do**: Create `src/providers/anime/hianime.ts`, implement `Hianime extends AnimeParser`. Scrape `hianime.to` (or current domain). Methods: search, fetchAnimeInfo, fetchEpisodeSources, fetchEpisodeServers. Uses video extractors (MegaCloud/VidCloud) for episode sources. This is the most complex anime provider — study the site's HTML structure independently.
  **Must NOT do**: Do NOT copy consumet's hianime.ts. Use `cheerio/slim`.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 4 parallel, depends on Tasks 2,3,4 + extractors 11-12
  **References**: consumet's hianime.ts (REFERENCE ONLY for understanding data flow), site itself
  **Acceptance Criteria**: Tests pass with mocked HTML
  **QA Scenarios**:
  ```
  Scenario: Search returns anime results
    Tool: Bash (vitest)
    Steps: 1. Mock Hianime search HTML 2. Call search('naruto') 3. Assert IAnimeResult[]
    Expected Result: Results with id, title, image
    Evidence: .omo/evidence/task-25-hianime-search.txt
  Scenario: Fetch episode sources via extractor
    Tool: Bash (vitest)
    Steps: 1. Mock episode page 2. Call fetchEpisodeSources(episodeId) 3. Assert ISource with video URLs
    Expected Result: ISource.sources[] non-empty
    Evidence: .omo/evidence/task-25-hianime-episode-sources.txt
  ```
  **Commit**: YES

- [ ] 26. **AnimePahe provider** (HTML/API hybrid)
  **What to do**: Create `src/providers/anime/animepahe.ts`, implement `AnimePahe extends AnimeParser`. Site: `animepahe.si`. Uses a mix of HTML and API endpoints.
  **References**: See Standard Provider References. Target: https://animepahe.si (API at /api/...). consumet ref: packages/tmp/consumet.ts/src/providers/anime/animepahe.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 4 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 27. **AnimeKai provider** (HTML scraping)
  **What to do**: Create `src/providers/anime/animekai.ts`, implement `AnimeKai extends AnimeParser`.
  **References**: See Standard Provider References. Target: https://anikai.to. consumet ref: packages/tmp/consumet.ts/src/providers/anime/animekai.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 4 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

### Wave 5 — Anime Providers (Batch 2) + Meta Providers

- [ ] 28. **KickAssAnime provider** (Web Crypto rewrite)
  **What to do**: Create `src/providers/anime/kickassanime.ts`, implement `KickAssAnime extends AnimeParser`. Site: `kickass-anime.ro`. IMPORTANT: Uses crypto for decryption — rewrite using `globalThis.crypto.subtle` (Web Crypto API) NOT `node:crypto`. AES operations must use `crypto.subtle.importKey()` + `crypto.subtle.decrypt()`.
  **Must NOT do**: Do NOT import `node:crypto`. Use `globalThis.crypto`.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 5 parallel
  **Acceptance Criteria**: Tests pass, zero node:crypto imports
  **Commit**: YES

- [ ] 29. **AnimeSaturn provider** (HTML scraping, Italian)
  **What to do**: Create `src/providers/anime/animesaturn.ts`, implement `AnimeSaturn extends AnimeParser`. Site: `animesaturn.cx`.
  **References**: See Standard Provider References. Target: https://www.animesaturn.cx. consumet ref: packages/tmp/consumet.ts/src/providers/anime/animesaturn.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 5 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 30. **AnimeUnity provider** (HTML scraping, Italian)
  **What to do**: Create `src/providers/anime/animeunity.ts`, implement `AnimeUnity extends AnimeParser`. Site: `animeunity.to`.
  **References**: See Standard Provider References. Target: https://www.animeunity.to. consumet ref: packages/tmp/consumet.ts/src/providers/anime/animeunity.ts.
  **Recommended Agent Profile**: `deep` + [`workers-best-practices`]
  **Parallelization**: Wave 5 parallel
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 31. **AniList meta provider** (GraphQL API)
  **What to do**: Create `src/providers/meta/anilist.ts`, implement `Anilist` meta provider. GraphQL endpoint: `anilist.co/graphql`. Methods: search, fetchAnimeInfo, fetchMangaInfo (maps AniList data to provider results). This is a metadata/aggregation layer, not scraping. Requires optional MAL provider mapping for episode sources.
  **Must NOT do**: Do NOT copy consumet's anilist.ts. Write GraphQL queries fresh.
  **Recommended Agent Profile**: `deep`
  **Parallelization**: Wave 5 parallel
  **References**: https://docs.anilist.co/ — GraphQL API reference
  **Acceptance Criteria**: Tests pass with mocked GraphQL responses
  **Commit**: YES

- [ ] 32. **MAL (MyAnimeList) meta provider** (REST API via Jikan)
  **What to do**: Create `src/providers/meta/mal.ts`, implement `MyAnimeList` meta provider. Uses Jikan API (unofficial MAL REST API) at `api.jikan.moe/v4`. Methods: search, fetchAnimeInfo, fetchMangaInfo.
  **Recommended Agent Profile**: `deep`
  **Parallelization**: Wave 5 parallel
  **References**: https://docs.api.jikan.moe/ — Jikan v4 API docs
  **Acceptance Criteria**: Tests pass
  **Commit**: YES

- [ ] 33. **TMDB meta provider** (REST API)
  **What to do**: Create `src/providers/meta/tmdb.ts`, implement `TMDB extends MovieParser`. API: `api.themoviedb.org/3`. Requires API key (passed via constructor options). Methods: search, fetchMediaInfo, fetchEpisodeSources.
  **Recommended Agent Profile**: `deep`
  **Parallelization**: Wave 5 parallel
  **References**: https://developer.themoviedb.org/docs — TMDB API docs
  **Acceptance Criteria**: Tests pass with mocked TMDB responses
  **Commit**: YES

### Wave 6 — Integration + Cleanup

- [ ] 34. **Barrel exports + provider index files**
  **What to do**:
  - Create `src/providers/manga/index.ts` — barrel exporting all manga providers
  - Create `src/providers/anime/index.ts` — barrel exporting all anime providers
  - Create `src/providers/meta/index.ts` — barrel exporting meta providers
  - Create `src/extractors/index.ts` — barrel exporting all extractors
  - Update `src/index.ts` — re-export everything: types, base classes, providers, extractors
  - Follow pattern: `export { default as MangaDex } from './providers/manga/mangadex'` etc.
  **Must NOT do**: Do NOT build a factory/registry system — just barrel exports
  **Recommended Agent Profile**: `quick`
  **Parallelization**: Wave 6, depends on ALL provider tasks
  **Acceptance Criteria**: All exports resolve, `pnpm --filter @skald-scan/sources typecheck` passes
  **QA Scenarios**:
  ```
  Scenario: All providers importable from root
    Tool: Bash
    Steps: 1. node -e "import { MangaDex, Hianime, Anilist } from './src/index.ts'" (via tsx)
    Expected Result: All three resolve without error
    Evidence: .omo/evidence/task-34-barrel-exports.txt
  ```
  **Commit**: YES

- [ ] 35. **Remove MangaSource from shared**
  **What to do**:
  - Delete `packages/shared/src/sources/` directory (types.ts, interface.ts, mangadex-adapter.ts, index.ts)
  - Remove `export * from './sources'` from `packages/shared/src/index.ts`
  - Verify `pnpm --filter @skald-scan/shared typecheck` still passes
  - Verify `pnpm --filter @skald-scan/shared test` still passes
  **Must NOT do**: Do NOT delete `packages/shared/src/mangadex/` (MangaDexClient stays — it's used by existing dashboard code)
  **Recommended Agent Profile**: `quick`
  **Parallelization**: Wave 6
  **Acceptance Criteria**: shared typecheck + test pass without sources/
  **Commit**: YES — `refactor(shared): remove sources/ (migrated to @skald-scan/sources)`

- [ ] 36. **CF Workers bundling verification**
  **What to do**:
  - Create a minimal test Worker that imports one manga provider and one anime provider
  - Run `npx wrangler deploy --dry-run` to verify the package bundles for CF Workers
  - Grep checks for forbidden imports:
    - `grep -rn "from 'cheerio'" packages/sources/src/ | grep -v 'cheerio/slim'` → zero matches
    - `grep -rn "from 'axios'" packages/sources/src/` → zero matches
    - `grep -rn "from 'node:" packages/sources/src/` → zero matches
    - `grep -rn 'require(' packages/sources/src/` → zero matches
  - Run full test suite: `pnpm --filter @skald-scan/sources test`
  - Run full typecheck: `pnpm --filter @skald-scan/sources typecheck`
  - Run build: `pnpm --filter @skald-scan/sources build`
  **Must NOT do**: Do NOT deploy to production
  **Recommended Agent Profile**: `quick` + [`wrangler`, `workers-best-practices`]
  **Parallelization**: Wave 6, depends on Tasks 34, 35
  **Acceptance Criteria**:
  - [ ] All grep checks return zero matches
  - [ ] Tests all pass
  - [ ] Typecheck passes
  - [ ] Build emits to dist/
  - [ ] Wrangler dry-run succeeds
  **QA Scenarios**:
  ```
  Scenario: CF Workers dry-run bundle
    Tool: Bash
    Steps: 1. Create temp worker importing MangaDex 2. npx wrangler deploy --dry-run 3. Assert exit 0
    Expected Result: Bundle compiles without Workers-incompatible deps
    Evidence: .omo/evidence/task-36-cf-workers-bundle.txt
  Scenario: Zero forbidden imports
    Tool: Bash
    Steps:
      1. grep -rn "from 'cheerio'" packages/sources/src/ | grep -v 'cheerio/slim' | wc -l
      2. grep -rn "from 'axios'" packages/sources/src/ | wc -l
      3. grep -rn "from 'node:" packages/sources/src/ | wc -l
      4. grep -rn 'require(' packages/sources/src/ | wc -l
    Expected Result: All counts are 0
    Evidence: .omo/evidence/task-36-forbidden-imports.txt
  ```
  **Commit**: YES
---

## Final Verification Wave (MANDATORY — after ALL implementation tasks)

> 4 review agents run in PARALLEL. ALL must APPROVE. Present consolidated results to user and get explicit "okay" before completing.

- [ ] F1. **Plan Compliance Audit** — `oracle`
  Read the plan end-to-end. For each "Must Have": verify implementation exists (read file, run command). For each "Must NOT Have": search codebase for forbidden patterns — reject with file:line if found. Check evidence files exist in .omo/evidence/. Compare deliverables against plan.
  Output: `Must Have [N/N] | Must NOT Have [N/N] | Tasks [N/N] | VERDICT: APPROVE/REJECT`

- [ ] F2. **Code Quality Review** — `unspecified-high`
  Run `pnpm --filter @skald-scan/sources typecheck` + `pnpm --filter @skald-scan/sources test` + `pnpm --filter @skald-scan/sources build`. Review all files for: `as any`/`@ts-ignore`, empty catches, console.log in prod, commented-out code, unused imports. Run grep checks: zero `from 'cheerio'` (non-slim), zero `from 'axios'`, zero `from 'node:'`, zero `require(`.
  Output: `Build [PASS/FAIL] | Tests [N pass/N fail] | Forbidden Patterns [CLEAN/N issues] | VERDICT`

- [ ] F3. **Real Manual QA** — `unspecified-high`
  Start from clean state. Execute EVERY QA scenario from EVERY task — follow exact steps, capture evidence. Test cross-provider consistency (same search query returns sensible results across providers). Test edge cases: empty results, invalid IDs, network errors. Verify CF Workers dry-run bundle. Save to `.omo/evidence/final-qa/`.
  Output: `Scenarios [N/N pass] | CF Bundle [PASS/FAIL] | VERDICT`

- [ ] F4. **Scope Fidelity Check** — `deep`
  For each task: read "What to do", read actual diff. Verify 1:1 — everything in spec was built, nothing beyond spec was built. Check "Must NOT Have" compliance: grep for consumet.ts code patterns, verify no copied code. Verify all 28 providers exist and are exported. Flag unaccounted changes.
  Output: `Tasks [N/N compliant] | Clean-Room [VERIFIED/VIOLATION] | VERDICT`

---

## Performance Optimization Roadmap (FUTURE — after parity validation)

> This section documents the NEXT phase after this plan completes. Do NOT implement during this plan.
> Execute as a separate plan after F1-F4 verify parity.

### Goal
Once behavioral parity with consumet.ts is validated, optimize for:
- Response latency (target: 30% faster than consumet.ts baseline)
- Memory efficiency (target: 50% less allocation per request)
- CF Workers subrequest efficiency (batch where possible)
- Bundle size (target: < 200KB per provider entry point)

### Optimization Areas

1. **HTTP Layer**:
   - Replace ofetch with undici (Node.js) / native fetch (Workers) for lower overhead
   - Connection pooling / keep-alive on Node.js
   - Request coalescing: batch independent calls to same host
   - Response caching with stale-while-revalidate pattern

2. **HTML Parsing**:
   - Benchmark cheerio/slim vs htmlparser2 direct vs linkedom
   - Consider HTMLRewriter (CF Workers native) for streaming extraction
   - Lazy-parse: only parse sections needed (don't load full DOM if only need 1 selector)

3. **Memory**:
   - Stream large responses instead of buffering (chapter page lists, search results)
   - Object pooling for frequent allocations
   - Avoid intermediate arrays: use generators/iterators where possible

4. **TypeScript**:
   - Profile with `--generateTrace` to find slow type instantiations
   - Use `isolatedModules` for faster builds
   - Consider tsdown/rolldown for bundling instead of tsc

5. **Library Replacements**:
   - cheerio/slim → benchmark against `node-html-parser` (faster but different API)
   - ofetch → benchmark against raw fetch + custom wrapper
   - crypto-js → Web Crypto API (`crypto.subtle`) where applicable
   - Consider `@node-rs/serde` for JSON parsing (Rust-backed, faster on Node)

### Benchmark Strategy
- Establish baseline: benchmark each provider against consumet.ts (same inputs, measure p50/p95 latency)
- Use `vitest bench` for micro-benchmarks
- Use `clinic.js` / `0x` for flame graphs on Node.js
- Use CF Workers Analytics for production metrics
- Regression test: parity tests must still pass after optimization

---


## Commit Strategy

- **After Wave 1**: `feat(sources): scaffold @skald-scan/sources package with base infrastructure`
- **After Wave 2-3**: `feat(sources): implement manga providers and video extractors`
- **After Wave 4-5**: `feat(sources): implement anime providers and meta providers`
- **After Wave 6**: `feat(sources): barrel exports, migrate from shared, CF Workers verification`

---

## Success Criteria

### Verification Commands
```bash
pnpm --filter @skald-scan/sources typecheck  # Expected: exit 0
pnpm --filter @skald-scan/sources test       # Expected: all tests pass
pnpm --filter @skald-scan/sources build      # Expected: dist/ emitted
grep -rn "from 'cheerio'" packages/sources/src/ | grep -v "cheerio/slim"  # Expected: zero matches
grep -rn "from 'axios'" packages/sources/src/  # Expected: zero matches
grep -rn "from 'node:" packages/sources/src/  # Expected: zero matches
grep -rn "require(" packages/sources/src/  # Expected: zero matches
```

### Final Checklist
- [ ] All 28 providers/extractors implemented and tested
- [ ] All "Must Have" present
- [ ] All "Must NOT Have" absent
- [ ] All tests pass
- [ ] CF Workers dry-run bundle succeeds
- [ ] Old MangaSource removed from shared
- [ ] Zero GPL-3.0 code (clean-room verified)

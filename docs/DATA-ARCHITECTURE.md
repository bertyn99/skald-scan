# skald-scan Data Architecture

Database and storage design reference for the skald-scan manga reader platform.

**Purpose.** Document how catalog, library, auth, and job data are modeled in D1 (SQLite), how binary assets live in R2, and how asynchronous sync work flows through Cloudflare Queues. Use this when designing migrations, debugging sync pipelines, or extending the multi-source identity model.

**Audience.** DB architects, backend contributors, and operators deploying or scaling skald-scan on Cloudflare.

---

## Executive summary

skald-scan stores **relational catalog and user state in D1** and **page images and covers in R2**. The dashboard Worker is the sole writer; the reader app proxies API calls and does not touch the database directly.

The catalog centers on a **canonical `manga` row** linked to one or more **`manga_sources` rows** (one per external provider). Chapters and pages record **provenance** via `source_id` / `source_chapter_id`. Cross-provider deduplication uses **`canonical_match_key`** on `manga` and **`match_key`** on `manga_sources`, derived from original-language titles at import time.

All heavy ingestion work is **queue-driven** (`import-manga` → `sync-chapters` → `download-pages`, plus `extract-zip` and `resolve-fallback`). Workers claim jobs through **`processed_jobs`** via `claimQueueJob` for idempotency and stuck-job recovery.

Search uses **FTS5** virtual tables (`manga_fts`, `manga_translations_fts`) maintained by triggers — not Drizzle-managed. Kit generate lives in `packages/shared/drizzle/`; Alchemy applies `packages/shared/drizzle-d1/` on `pnpm deploy` / `pnpm dev`.

---

## Data stores

| Store | Cloudflare resource | Binding name | Provisioned in | Holds | Used by |
|-------|---------------------|--------------|----------------|-------|---------|
| **D1** | `skald-scan-<stage>-db` | `DB` | `infra/Db.ts` | All SQLite tables: auth, catalog, library, `processed_jobs`, FTS5 virtual tables | Dashboard + ingest |
| **R2** | `skald-scan-<stage>-manga` | `STORAGE` | `infra/Storage.ts` | Page images (`.webp`), cover images, temp upload ZIPs/CBZs, optional resize variants | Dashboard + ingest |
| **KV** | `skald-scan-<stage>-cache` | `CACHE` | `infra/Cache.ts` | Auth rate limits, catalog list cache, Source courtesy window + cooldown | Dashboard + ingest |
| **Control queue** | `skald-scan-<stage>-sync-control-queue` | `SYNC_QUEUE` | `infra/Queues.ts` | `import-manga`, `sync-chapters`, `resolve-fallback`, taxonomy jobs | Dashboard consumer (`batchSize: 1`, `maxConcurrency: 3`) |
| **Download queue** | `skald-scan-<stage>-sync-download-queue` | `SYNC_DOWNLOAD_QUEUE` | `infra/Queues.ts` | `download-pages`, `extract-zip` | Ingest consumer (`batchSize: 1`, `maxConcurrency: 20`); dashboard produces |
| **Queue DLQs** | `skald-scan-<stage>-sync-*-dlq` | *(control DLQ on dashboard; download DLQ on ingest)* | `infra/Queues.ts` | Exhausted retries | Matching Worker (`maxRetries: 0`) |

**Access pattern.** Server code never reads `event.context.cloudflare.env` directly. Use typed helpers in `apps/dashboard/server/utils/storage.ts`: `getDatabaseFromEvent`, `getStorageFromEvent`, `getSyncQueueFromEvent`.

**Dev behavior.** `dispatchSyncQueueMessage` sends to the queue and, in local dev (`import.meta.dev`), processes **control** messages inline. Download messages (`download-pages`, `extract-zip`) are never inlined — the ingest Worker consumes them.

---

## Entity-relationship model

### Design principles

1. **Canonical manga** — One `manga` row per series in the local library, regardless of how many providers supply it.
2. **Source linkage** — `manga_sources` is the sync source-of-truth (replacing legacy `manga_dex_sync`).
3. **Provenance** — `chapters.source_id` + `chapters.source_chapter_id` and `pages.source_id` trace content back to a provider.
4. **Soft lifecycle** — `manga.deleted_at` hides catalog rows; `chapters.status = 'unavailable'` soft-deletes chapters while reclaiming R2 storage.
5. **User isolation** — `reading_progress` and `collections` are scoped by `user_id`.

### ER diagram

```mermaid
erDiagram
    users ||--o{ sessions : has
    users ||--o{ accounts : has
    users ||--o{ verifications : uses
    users ||--o{ collections : owns
    users ||--o{ reading_progress : tracks

    manga ||--o{ manga_sources : "synced from"
    manga ||--o{ manga_translations : "localized as"
    manga ||--o{ chapters : contains
    manga ||--o{ manga_dex_sync : "legacy 1:1"
    manga ||--o{ collection_manga : "in"
    manga ||--o{ reading_progress : "progress on"
    manga }o--o| manga : "merged_into"

    manga_sources }o--|| manga : manga_id
    chapters ||--o{ pages : has
    chapters ||--o{ reading_progress : "read in"

    collections ||--o{ collection_manga : contains
    collection_manga }o--|| manga : manga_id

    manga {
        text id PK
        text title
        text canonical_match_key
        text manga_dex_id UK
        integer published
        integer deleted_at
    }

    manga_sources {
        text id PK
        text manga_id FK
        text source_id
        text source_manga_id
        text match_key
        integer sync_priority
        text sync_status
    }

    chapters {
        text id PK
        text manga_id FK
        text source_id
        text source_chapter_id
        real chapter_number
        text status
    }

    pages {
        text id PK
        text chapter_id FK
        integer page_number
        text r2_key
        text source_id
    }

    reading_progress {
        text id PK
        text user_id FK
        text manga_id FK
        text chapter_id FK
    }

    processed_jobs {
        text job_id PK
        text status
        integer claimed_at
    }
```

### Relationship notes

| From | To | Cardinality | On delete |
|------|-----|-------------|-----------|
| `manga_sources.manga_id` | `manga.id` | N:1 | CASCADE |
| `chapters.manga_id` | `manga.id` | N:1 | CASCADE |
| `pages.chapter_id` | `chapters.id` | N:1 | CASCADE |
| `manga_translations` | `manga.id` | N:1 (PK: `manga_id`, `language`) | CASCADE |
| `manga_dex_sync.manga_id` | `manga.id` | 1:1 | CASCADE |
| `reading_progress.chapter_id` | `chapters.id` | N:1 | CASCADE |
| `accounts.user_id` | `users.id` | N:1 | CASCADE |
| `sessions.user_id` | `users.id` | N:1 | *(no cascade)* |
| `collections.user_id` | `users.id` | N:1 | *(no cascade)* |

FTS5 tables (`manga_fts`, `manga_translations_fts`) are **external-content** indexes over `manga` and `manga_translations` rowids — not FK-linked in SQLite.

---

## Table reference

Schema source: `packages/shared/src/schema/`. Migrations: `packages/shared/drizzle/`.

### Auth (`auth.ts`)

#### `users`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | UUID from Better Auth |
| `email` | TEXT | NOT NULL, UNIQUE | Login identifier |
| `name` | TEXT | | Display name |
| `email_verified` | INTEGER (boolean) | NOT NULL, default `false` | |
| `role` | TEXT | NOT NULL, default `'reader'` | `'admin'` \| `'reader'` |
| `image_url` | TEXT | | Avatar URL |
| `preferred_language` | TEXT | | BCP-47-ish; NULL = resolve from Accept-Language |
| `created_at` | INTEGER (timestamp_ms) | NOT NULL | |
| `updated_at` | INTEGER (timestamp_ms) | NOT NULL | |
| `disabled` | INTEGER (boolean) | NOT NULL, default `false` | Admin can disable accounts |

**Indexes:** `users_email_unique` on `email`.

#### `sessions`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | |
| `user_id` | TEXT | NOT NULL, FK → `users.id` | |
| `token` | TEXT | NOT NULL, UNIQUE | Session token (cookie / Bearer) |
| `expires_at` | INTEGER (timestamp_ms) | NOT NULL | |
| `ip_address` | TEXT | | |
| `user_agent` | TEXT | | |
| `created_at` | INTEGER (timestamp_ms) | NOT NULL | |
| `updated_at` | INTEGER (timestamp_ms) | NOT NULL | |

**Indexes:** `sessions_token_unique` on `token`.

#### `accounts`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | |
| `account_id` | TEXT | NOT NULL | Provider account id |
| `provider_id` | TEXT | NOT NULL | e.g. `credential` for email/password |
| `user_id` | TEXT | NOT NULL, FK → `users.id` ON DELETE CASCADE | |
| `access_token` | TEXT | | OAuth fields (unused for email/password) |
| `refresh_token` | TEXT | | |
| `id_token` | TEXT | | |
| `access_token_expires_at` | INTEGER (timestamp_ms) | | |
| `refresh_token_expires_at` | INTEGER (timestamp_ms) | | |
| `scope` | TEXT | | |
| `password` | TEXT | | Hashed password for credential provider |
| `created_at` | INTEGER (timestamp_ms) | NOT NULL | |
| `updated_at` | INTEGER (timestamp_ms) | NOT NULL | |

#### `verifications`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | |
| `identifier` | TEXT | NOT NULL | e.g. email for verification |
| `value` | TEXT | NOT NULL | Token / code |
| `expires_at` | INTEGER (timestamp_ms) | NOT NULL | |
| `created_at` | INTEGER (timestamp_ms) | NOT NULL | |
| `updated_at` | INTEGER (timestamp_ms) | NOT NULL | |

---

### Catalog (`catalog.ts`)

#### `manga`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | UUID |
| `title` | TEXT | NOT NULL | Canonical fallback title (typically EN) |
| `description` | TEXT | | Canonical fallback description |
| `cover_url` | TEXT | | API path or external URL; mirrored to R2 on import |
| `status` | TEXT | NOT NULL, default `'ongoing'` | `ongoing` \| `completed` \| `hiatus` \| `cancelled` |
| `manga_dex_id` | TEXT | UNIQUE | Set when primary source is MangaDex |
| `author` | TEXT | | |
| `artist` | TEXT | | |
| `tags` | TEXT | | JSON string array |
| `created_at` | INTEGER (timestamp_ms) | | |
| `updated_at` | INTEGER (timestamp_ms) | | |
| `uploaded_by` | TEXT | | Admin uploader reference |
| `deleted_at` | INTEGER (timestamp_ms) | | Soft delete; excluded from catalog list |
| `canonical_original_title` | TEXT | | Original-language title for dedup |
| `canonical_original_lang` | TEXT | | `ja` \| `ko` \| `zh` \| romanized variants |
| `canonical_match_key` | TEXT | Partial UNIQUE (`WHERE NOT NULL`) | Normalized cross-source identity |
| `published` | INTEGER (boolean) | NOT NULL, default `true` | Reader visibility |
| `merged_into_id` | TEXT | | Non-null when merged into another manga |

**Indexes:** `manga_status_idx`, `manga_updated_at_idx`, `manga_title_idx`, `manga_match_key_idx`, `manga_published_idx`, `manga_merged_into_idx`, `manga_manga_dex_id_unique`, `manga_match_key_uniq` (partial).

#### `manga_sources`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | UUID |
| `manga_id` | TEXT | NOT NULL, FK → `manga.id` CASCADE | |
| `source_id` | TEXT | NOT NULL | Provider id (`mangadex`, `comick`, …) |
| `source_manga_id` | TEXT | NOT NULL | Provider-native manga id |
| `source_url` | TEXT | | Deep link for admin UI |
| `original_title` | TEXT | | From `pickOriginalTitle` at import |
| `original_lang` | TEXT | | |
| `match_key` | TEXT | | Per-source normalized key |
| `per_locale_titles` | TEXT | | JSON `Record<locale, title>` |
| `sync_priority` | INTEGER | | `0` = highest; `NULL` = disabled for scheduled sync |
| `auto_sync_enabled` | INTEGER (boolean) | NOT NULL, default `true` | |
| `sync_status` | TEXT | NOT NULL, default `'idle'` | `idle` \| `syncing` \| `error` |
| `last_synced_at` | INTEGER (timestamp_ms) | | |
| `last_error` | TEXT | | Last failure message |
| `remote_chapter_count` | INTEGER | | From last successful sync |
| `languages` | TEXT | | JSON string[]; NULL → `DEFAULT_LANGUAGES` |
| `last_metadata_refresh_at` | INTEGER (timestamp_ms) | | Bounds metadata refresh (≤1/day) |
| `created_at` | INTEGER (timestamp_ms) | | |
| `updated_at` | INTEGER (timestamp_ms) | | |

**Indexes:** `manga_sources_manga_source_uniq` (`manga_id`, `source_id`), `manga_sources_source_manga_uniq` (`source_id`, `source_manga_id`), `manga_sources_match_key_idx` (`match_key`, `original_lang`), `manga_sources_sync_due_idx` (`auto_sync_enabled`, `sync_status`, `last_synced_at`), `manga_sources_sync_priority_idx` (`manga_id`, `sync_priority`) WHERE `sync_priority IS NOT NULL`.

#### `manga_translations`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `manga_id` | TEXT | PK (composite), FK → `manga.id` CASCADE | |
| `language` | TEXT | PK (composite) | e.g. `en`, `fr`, `es-la` |
| `title` | TEXT | NOT NULL | Localized title |
| `description` | TEXT | | |
| `alt_titles` | TEXT | | **Flat JSON string array** for FTS |
| `tags` | TEXT | | |
| `updated_at` | INTEGER (timestamp_ms) | | |

**Indexes:** `manga_translations_lang_idx` on `language`.

**Constraint:** Must remain a **rowid table** (no `WITHOUT ROWID`) — FTS triggers reference `new.rowid`.

#### `chapters`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | UUID |
| `manga_id` | TEXT | NOT NULL, FK → `manga.id` CASCADE | |
| `title` | TEXT | | |
| `chapter_number` | REAL | NOT NULL | Supports decimals (e.g. 10.5) |
| `language` | TEXT | default `'en'` | |
| `pages_count` | INTEGER | default `0` | |
| `status` | TEXT | default `'available'` | `available` \| `unavailable` \| `processing` |
| `scanlator` | TEXT | | |
| `manga_dex_chapter_id` | TEXT | UNIQUE | Legacy MangaDex id |
| `created_at` | INTEGER (timestamp_ms) | | |
| `updated_at` | INTEGER (timestamp_ms) | | |
| `source_id` | TEXT | NOT NULL, default `'mangadex'` | Provider provenance |
| `source_chapter_id` | TEXT | | Provider-native chapter id |
| `sort_order` | INTEGER | NOT NULL, default `0` | Admin reordering |
| `published` | INTEGER (boolean) | NOT NULL, default `true` | |

**Indexes:** `chapters_manga_id_idx`, `chapters_chapter_number_idx`, `chapters_source_chapter_uniq` (`source_id`, `source_chapter_id`), `chapters_source_idx` (`manga_id`, `source_id`), `chapters_published_idx` (`manga_id`, `published`, `sort_order`), `chapters_manga_dex_chapter_id_unique`.

#### `pages`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | UUID |
| `chapter_id` | TEXT | NOT NULL, FK → `chapters.id` CASCADE | |
| `page_number` | INTEGER | NOT NULL | 1-based within chapter |
| `image_url` | TEXT | NOT NULL | Original remote URL or API path |
| `width` | INTEGER | | |
| `height` | INTEGER | | |
| `file_size` | INTEGER | | Bytes in R2 |
| `r2_key` | TEXT | | NULL for legacy external-URL-only pages |
| `created_at` | INTEGER (timestamp_ms) | | |
| `source_id` | TEXT | NOT NULL, default `'mangadex'` | |

**Indexes:** `pages_chapter_id_idx`, `pages_page_number_idx`.

**Note:** No unique constraint on (`chapter_id`, `page_number`) — workers use `onConflictDoNothing` on insert.

#### `manga_dex_sync` *(legacy)*

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | |
| `manga_id` | TEXT | NOT NULL, UNIQUE, FK → `manga.id` CASCADE | |
| `last_synced_at` | INTEGER (timestamp_ms) | | |
| `sync_status` | TEXT | default `'idle'` | |
| `auto_sync_enabled` | INTEGER (boolean) | default `true` | |
| `last_error` | TEXT | | |
| `remote_chapter_count` | INTEGER | | |
| `languages` | TEXT | | JSON string[] |
| `last_metadata_refresh_at` | INTEGER (timestamp_ms) | | |
| `created_at` | INTEGER (timestamp_ms) | | |
| `updated_at` | INTEGER (timestamp_ms) | | |

**Indexes:** `manga_dex_sync_manga_id_idx`, `manga_dex_sync_last_synced_at_idx`, `manga_dex_sync_auto_sync_enabled_idx`.

Superseded by `manga_sources` for new work. Backfilled in migration `0006b_backfill_sources.sql`.

---

### Library (`library.ts`)

#### `collections`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | |
| `user_id` | TEXT | NOT NULL, FK → `users.id` | |
| `name` | TEXT | NOT NULL | |
| `description` | TEXT | | |
| `cover_url` | TEXT | | |
| `created_at` | INTEGER (timestamp_ms) | | |
| `updated_at` | INTEGER (timestamp_ms) | | |

#### `collection_manga`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `collection_id` | TEXT | PK (composite), FK → `collections.id` CASCADE | |
| `manga_id` | TEXT | PK (composite), FK → `manga.id` CASCADE | |
| `added_at` | INTEGER (timestamp_ms) | | |

#### `reading_progress`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `id` | TEXT | PK | UUID |
| `user_id` | TEXT | NOT NULL, FK → `users.id` | |
| `manga_id` | TEXT | NOT NULL, FK → `manga.id` CASCADE | |
| `chapter_id` | TEXT | NOT NULL, FK → `chapters.id` CASCADE | |
| `last_page_read` | INTEGER | default `0` | 1-based page index |
| `read` | INTEGER (boolean) | NOT NULL, default `false` | Chapter completed |
| `progress_percent` | REAL | default `0` | Reserved / lightly used |
| `last_read_at` | INTEGER (timestamp_ms) | | Client timestamp for stale guard |
| `created_at` | INTEGER (timestamp_ms) | | |
| `updated_at` | INTEGER (timestamp_ms) | | Auto-updated on write |

**Indexes:** `reading_progress_user_manga_idx` (`user_id`, `manga_id`), `reading_progress_user_chapter_idx` UNIQUE (`user_id`, `chapter_id`).

---

### Jobs (`jobs.ts`)

#### `processed_jobs`

| Column | Type | Constraints / default | Notes |
|--------|------|----------------------|-------|
| `job_id` | TEXT | PK | UUID per queue message |
| `processed_at` | INTEGER (timestamp_ms) | NOT NULL | Last state transition time |
| `status` | TEXT | NOT NULL | `processing` \| `completed` \| `failed` |
| `metadata` | TEXT | | JSON result or error |
| `claimed_at` | INTEGER (timestamp_ms) | | Set on claim; enables stuck-job reclaim |

---

## Identity model

### Canonical manga

A **`manga` row** is the library's canonical representation of a series. It holds:

- **Display fallbacks** — `title`, `description`, `cover_url`, `author`, `artist`, `tags` (typically English or import-time primary locale).
- **Cross-source identity** — `canonical_original_title`, `canonical_original_lang`, `canonical_match_key`.
- **Lifecycle** — `published`, `deleted_at`, `merged_into_id`.

When importing, the handler updates canonical fields from the **primary** source row (`existingSource` present) or sets them on **new** manga creation.

### `manga_sources` linkage

Each external provider attachment is one row in **`manga_sources`**, keyed by:

- **`(manga_id, source_id)`** — at most one link per provider per manga.
- **`(source_id, source_manga_id)`** — a provider-native id cannot map to two manga rows.

**Sync priority** (`sync_priority`):

- `0` = highest priority (assigned to the first source on new manga import).
- Lower integers = higher priority when multiple sources have non-null priority.
- `NULL` = excluded from **scheduled sync** (`handleScheduledSync` requires `sync_priority IS NOT NULL`).

**Primary source selection** at runtime uses `getPrimarySourceRow(db, mangaId)`:

1. Lowest non-null `sync_priority`.
2. Else most recently synced row (`last_synced_at` DESC).

### Match keys

Match keys enable **cross-provider deduplication** without trusting English titles.

```text
pickOriginalTitle(per_locale_titles) → original_title + original_lang
normalizeMatchKey(original_title)    → match_key / canonical_match_key
```

`normalizeMatchKey` (in `packages/shared/src/utils/match-key.ts`):

1. NFKC normalization
2. Lowercase
3. Strip whitespace, punctuation, symbols (Unicode-aware)
4. Strip volume/edition markers (`vol`, `edition`, etc.)

**Import dedup order** (`handleImportManga`):

1. Existing `manga_sources` row for `(source_id, source_manga_id)`.
2. For MangaDex: existing `manga.manga_dex_id`.
3. Existing `manga.canonical_match_key` match.

**Fallback discovery** (`handleResolveFallback`) is an **entity-resolution** pipeline (not vector search):

1. Load local titles + descriptions from `manga` / `manga_translations`.
2. Orchestrator `searchManga` (≤3 query expansions) — **FULL sources only** (`anilist` / `japscan` excluded from link lists).
3. Soft title-score all hits; `getManga` enrich top N when search description is null (required for most scrapers).
4. Classify:
   - **High** — exact `normalizeMatchKey` on any title/alt → auto-link (max 3) + `sync-chapters`
   - **Mid** — soft `combined ≥ 0.55` or `titleScore ≥ 0.45` → persist in `processed_jobs.metadata` for admin Link UI
   - **Low** — drop (logged for tuning)
5. Soft scores never auto-link. UI polls `GET /api/manga/:id/fallback-candidates?jobId=` and confirms via `POST /api/manga/:id/sources/link`.

`getSources().describe(sourceId).defaultLanguages` sets mirror languages when linking (EN-only for FlameComics / MangaHere / etc.).

**Partial unique index** `manga_match_key_uniq` prevents duplicate manga with the same non-null `canonical_match_key`.

### Chapter provenance

Chapters are unique per provider chapter id:

- **`chapters_source_chapter_uniq`** on (`source_id`, `source_chapter_id`).
- Same logical chapter from two providers *can* be two rows, but **`handleSyncChapters` dedupes by `chapterNumber + language`**: skips insert when an Available or Processing row already covers that key. Duplicate Processing clones can be pruned via `POST /api/manga/:id/prune-duplicate-chapters` (also normalizes titles).
- Titles are stored via `normalizeChapterTitle()` (`Chapter N` / `Chapter N: subtitle`).
- `manga_dex_chapter_id` remains for legacy MangaDex-only rows.

Pages inherit `source_id` from their chapter (or default `mangadex`). `pages.r2_key` points to the mirrored image in R2.

### Sync-range source takeover

`POST /api/manga/:id/sync-range` `{ sourceId, fromChapter, toChapter }` redownloads a range from a linked FULL source (max 50 chapters).

When a chapter in range is **Processing** from a **different** source:

1. Look up linked `download-pages` jobs in `processed_jobs` (metadata `chapterId`).
2. Count existing page rows.
3. **Take over** (cancel old jobs → purge pages → retarget `source_id` / `source_chapter_id` → enqueue new download) when pages are incomplete **or** the linked job is missing/stale (≥15 min since `claimed_at`).
4. **Skip** only when another source still has a fresh active job *and* pages are already in progress (rare); otherwise admin intent wins.

Response actions: `created` | `updated` | `replaced` (plus optional `cancelledJobs[]`).

### Localized metadata

**`manga_translations`** stores per-language title, description, alt titles, and tags. `manga.title` / `manga.description` remain the canonical fallback. Catalog list/detail endpoints resolve titles via `COALESCE(manga_translations.title, manga.title)` for the request language. Detail also best-effort resolves empty synopsis from translations or the primary linked source (`resolveMangaDescription`).

---

## Data movement flows

### import-manga

Triggered by `POST /api/sources/import`. The handler calls `prepareMangaImport` synchronously (library row + `manga_sources`), then enqueues `import-manga`.

```mermaid
sequenceDiagram
    participant API as Dashboard API
    participant Q as SYNC_QUEUE
    participant W as handleImportManga
    participant PJ as processed_jobs
    participant SRC as @skald-scan/sources
    participant D1 as D1
    participant R2 as R2

    API->>Q: send(import-manga)
    Q->>W: deliver message
    W->>PJ: claimQueueJob(jobId)
    alt claim denied
        W-->>Q: no-op (duplicate or in-flight)
    end
    W->>SRC: getManga(sourceMangaId)
    W->>D1: dedup manga / upsert manga_sources
    W->>D1: refreshTranslationsFromSource
  opt external cover URL
        W->>R2: mirrorCoverToR2
        W->>D1: coverUrl = /api/manga/:id/cover
    end
    W->>Q: send(sync-chapters)
    W->>PJ: completeQueueJob(metadata)
```

### sync-chapters

Follows import or scheduled sync. Fetches remote chapter list and diffs against local rows.

```mermaid
sequenceDiagram
    participant W as handleSyncChapters
    participant PJ as processed_jobs
    participant SRC as getSource
    participant D1 as D1
    participant Q as SYNC_QUEUE
    participant R2 as R2

    W->>PJ: claimQueueJob(jobId)
    W->>D1: read manga_sources.languages
    W->>SRC: getMangaChapters(sourceMangaId)
    W->>D1: select existing chapters by source
    W->>D1: insert new chapters (onConflictDoNothing)
    loop chapters with pagesCount=0 and status processing/unavailable
        W->>Q: send(download-pages) per chapter
    end
    opt remote chapters removed
        W->>D1: update status = unavailable
        W->>R2: purgeChapterStorage (delete R2 + hard-delete pages)
    end
    W->>D1: update manga_sources sync state
    W->>PJ: completeQueueJob
```

### download-pages

One message per chapter needing page mirrors.

```mermaid
sequenceDiagram
    participant W as handleDownloadPages
    participant PJ as processed_jobs
    participant SRC as getSource
    participant D1 as D1
    participant R2 as R2

    W->>PJ: claimQueueJob(jobId)
    W->>D1: chapters.status = processing
    W->>SRC: getChapterPages(sourceChapterId)
    loop each page
        W->>R2: put(manga/.../pages/N.webp)
        W->>D1: insert pages row with r2_key
    end
    W->>D1: chapters.pages_count, status = available
    W->>PJ: completeQueueJob
```

On failure: chapter `status = unavailable`, job `failed`.

### scheduled-sync

Cloudflare Cron Trigger `*/30 * * * *` on the dashboard Worker → Nitro `scheduledTasks` → `server/tasks/sync-chapters.ts` → `handleScheduledSync`.

```mermaid
flowchart TD
    A[Cron: every 30 min] --> B[handleScheduledSync]
    B --> C{Select up to 5 manga_sources}
    C --> D[auto_sync_enabled = true]
    C --> E[sync_priority IS NOT NULL]
    C --> F[sync_status = idle]
    C --> G[last_synced_at null or older than 30 min]
    B --> H[ORDER BY sync_priority ASC, last_synced_at ASC]
    H --> I[For each: set sync_status = syncing]
    I --> J[SYNC_QUEUE.send sync-chapters]
```

### reading-progress

Reader debounces updates (500 ms) via `useProgressSync` → `PUT /api/reading-progress` (proxied from reader).

```mermaid
sequenceDiagram
    participant R as Reader client
    participant P as /api/proxy → dashboard
    participant API as PUT /api/reading-progress
    participant D1 as D1

    R->>P: PUT reading-progress + Bearer
    P->>API: forward Authorization
    API->>API: requireAuthenticatedSession
    API->>D1: SELECT existing by user_id + chapter_id
    alt server updatedAt newer than client
        API-->>R: success skip
    end
    API->>D1: INSERT ON CONFLICT UPDATE user_id chapter_id
    API-->>R: success
```

`GET /api/reading-progress/:mangaId` returns all chapter progress rows for the user+manga pair.

### auth

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as auth middleware
    participant BA as Better Auth
    participant D1 as D1

    C->>MW: request (cookie or Authorization Bearer)
    alt path starts with /api/auth
        MW-->>C: pass through to Better Auth handler
    end
    MW->>BA: getRequestSession(event)
    BA->>D1: Drizzle adapter users/sessions/accounts
    MW->>MW: context.authSession = session
    C->>C: handler calls requireUserSession (requireAuthenticatedSession / requireAdminRole)
```

- **Dashboard UI:** cookie session via `@nuxtjs/better-auth` (`app/auth.config.ts` + `adminClient()`, `useUserSession`).
- **Reader / mobile:** Bearer token plugin; token in `localStorage('skald-auth-token')` (`app/auth.config.ts` `clientOnly`). Do not register `adminClient()` on the reader.
- **Tests / no DB:** in-memory adapter when `env.DB` absent.

### resolve-fallback

`POST /api/manga/:id/fallback` enqueues multi-source entity resolution (max 3 High auto-links per job; Mid list for admin).

```mermaid
sequenceDiagram
    participant W as handleResolveFallback
    participant S as createSources
    participant D1 as D1
    participant Q as SYNC_QUEUE

    W->>D1: load titles + descriptions
    W->>S: fallback(titles, descriptions, alreadyLinked)
    alt High Content Source listings
        W->>D1: insert manga_sources
        W->>Q: send sync-chapters
    else Mid soft score
        W->>D1: completeQueueJob metadata.candidates
    end
```

Admin UI polls `GET /api/manga/:id/fallback-candidates?jobId=` and confirms Mid via `POST /api/manga/:id/sources/link`.

### extract-zip

`POST /api/storage/upload-zip` uploads CBZ/ZIP to a temp R2 key, then enqueues `extract-zip`.

```mermaid
sequenceDiagram
    participant API as upload-zip
    participant R2 as R2
    participant W as handleExtractZip
    participant D1 as D1

    API->>R2: presigned PUT temp/jobId.zip
    API->>Q: send extract-zip
    W->>R2: get temp key
    W->>W: unzipSync image entries
    loop ordered images
        W->>R2: put page r2_key
        W->>D1: insert pages
    end
    W->>D1: chapter available + pages_count
    W->>R2: delete temp zip
```

### Catalog read path

Public `GET /api/manga` (and reader proxy `GET /api/proxy/api/manga`).

```mermaid
flowchart TD
    A[GET /api/manga] --> B[resolveResponseLanguage]
    B --> C{query.q present?}
    C -->|yes| D[FTS CTE: manga_fts UNION manga_translations_fts]
    D --> E[JOIN manga ON rowid]
    E --> F[LEFT JOIN manga_translations for resolved lang]
    F --> G[LEFT JOIN chapters count]
    G --> H[Filter deleted_at IS NULL]
    H --> I[ORDER BY bm25 rank LIMIT/OFFSET]
    C -->|no| J[FROM manga]
    J --> F
    I --> K[Response + Cache-Control + Vary Accept-Language]
```

Page images: `GET /api/manga/:mangaId/chapters/:chapterId/pages/:pageNumber`

1. Load `pages.r2_key` from D1 (or derive via `buildPageR2Key`).
2. Optional IPX-style `?w=` / `?q=` / `f` / `fit` — allowlisted values only; see [IMAGE-CDN.md](./IMAGE-CDN.md).
3. Try R2 variant (`…_{width}w.webp`, or `…_{width}w_q{quality}.webp` when `q ≠ 80`).
4. On miss: rate-limit → jSquash resize/WebP → optional write-back to R2 → stream response.
5. Fallback: 302 redirect to `pages.image_url` if R2 miss.

Reader: `GET /api/pages/...` proxies to the dashboard endpoint above (no transform on reader).

---

## FTS5 architecture

FTS tables are defined in `packages/shared/src/schema/catalog.ts` and applied via manual migrations `0001_manga_fts.sql` and `0003_translations_fts.sql`. **drizzle-kit does not manage them.**

### `manga_fts`

```sql
CREATE VIRTUAL TABLE manga_fts USING fts5(
  title, description,
  content='manga',
  content_rowid='rowid'
);
```

**Triggers:** `manga_ai`, `manga_au`, `manga_ad` — keep FTS row in sync on INSERT/UPDATE/DELETE of `manga`.

**Indexed fields:** canonical `manga.title`, `manga.description`.

### `manga_translations_fts`

```sql
CREATE VIRTUAL TABLE manga_translations_fts USING fts5(
  title, description, alt_titles,
  content='manga_translations',
  content_rowid='rowid'
);
```

**Triggers:** `manga_translations_ai`, `manga_translations_au`, `manga_translations_ad`.

**`alt_titles` handling:** stored as flat JSON string array; trigger expands via `json_each` + `group_concat` for tokenization.

### Search path

`GET /api/manga?q=...` (`apps/dashboard/server/api/manga/index.get.ts`):

1. **`buildFtsQuery`** — each whitespace token becomes a quoted prefix term (`"token"*`), ANDed together.
2. **CTE `canonical`** — `bm25(manga_fts)` for matches on canonical title/description.
3. **CTE `localized`** — join `manga_translations_fts` → `manga_translations` → `manga` for per-language matches (title, description, alt_titles).
4. **Union** rowids, `MIN(rank)` per manga rowid.
5. Join to `manga`, apply `deleted_at IS NULL`, optional `status` filter.
6. Order by `MIN(matches.rank)` (lower bm25 = better).

Non-search listings order by `manga.updated_at DESC`, `manga.created_at DESC`.

---

## Idempotency pattern

Every queue worker starts with **`claimQueueJob(database, jobId)`** (`apps/dashboard/server/utils/storage.ts`).

### Claim semantics

| Case | Behavior |
|------|----------|
| Job never seen | `INSERT` with `status = 'processing'`, claim **granted** |
| Job `failed` | `UPDATE` back to `processing`, claim **granted** (enables queue retry) |
| Job `processing` and `claimed_at` older than 15 min | Reclaim **granted** (Worker eviction / OOM / deploy) |
| Job `processing` (recent) or `completed` | Claim **denied** |

Implementation: single `INSERT … ON CONFLICT DO UPDATE … WHERE … RETURNING job_id` statement.

### Completion

- **`completeQueueJob(jobId, metadata?)`** — `status = 'completed'`, optional JSON metadata.
- **`failQueueJob(jobId, error)`** — `status = 'failed'`, metadata `{ error: "..." }`.

### Queue retries

`queue-handler.ts` calls `message.retry({ delaySeconds })` with exponential backoff (30s, 60s, 120s) up to 3 attempts, then acks to DLQ. Failed jobs remain in `processed_jobs` for operator inspection.

### Workers using this pattern

| Message type | Handler | Claims via |
|--------------|---------|------------|
| `import-manga` | `handleImportManga` | `claimQueueJob` |
| `sync-chapters` | `handleSyncChapters` | `claimQueueJob` |
| `download-pages` | `handleDownloadPages` | `claimQueueJob` |
| `extract-zip` | `handleExtractZip` | `claimQueueJob` |
| `resolve-fallback` | `handleResolveFallback` | `claimQueueJob` |

---

## R2 key conventions

Defined in `apps/dashboard/server/utils/storage.ts`. Path segments sanitize `/` → `-`.

| Purpose | Function | Pattern | Example |
|---------|----------|---------|---------|
| Page image | `buildPageR2Key` | `manga/{mangaId}/chapters/{chapterId}/pages/{pageNumber}.webp` | `manga/abc/chapters/def/pages/1.webp` |
| Cover | `buildCoverR2Key` | `manga/{mangaId}/cover.webp` | `manga/abc/cover.webp` |
| Temp upload | `buildTempZipR2Key` | `temp/{jobId}.zip` | `temp/job-uuid.zip` |
| Resize variant | `buildVariantR2Key` / `buildMediaVariantR2Key` | `{baseWithoutExt}_{width}w{ext}`; optional `_q{quality}` before ext when `q ≠ 80` | `.../pages/1_800w.webp`, `.../pages/1_800w_q90.webp` |

**Page serving:** handlers prefer `pages.r2_key` from D1; fall back to computed `buildPageR2Key` for legacy rows.

**Purge:** `purgeChapterStorage` deletes all non-null `r2_key` values for given chapter ids (concurrency 5), then hard-deletes `pages` rows. Invoked when chapters are soft-deleted during sync.

**Cache headers:** downloaded pages use `Cache-Control: public, max-age=31536000, immutable`.

**Covers:** after mirror, `manga.cover_url` becomes `/api/manga/{id}/cover` (API serves from R2).

### Cover proxy and caching

External provider CDNs often block browser hotlinking (referer checks). skald-scan uses a **two-route model**:

| Route | When | Durable storage |
|-------|------|-----------------|
| `GET /api/manga/{id}/cover` | Library manga | R2 (`manga/{id}/cover.webp`) via `mirrorCoverToR2` on import |
| `GET /api/cover/external?url=` | Admin import search previews | None — ephemeral edge cache only |

Implementation lives in `apps/dashboard/server/utils/cover.ts`:

- **`coverFetchHeaders`** — upstream fetch with provider-specific `Referer` / cookies
- **`fetchExternalCover(url, purpose)`** — `purpose`: `'preview'` (24h edge TTL on 2xx) or `'library'` (1h edge TTL on 2xx)
- **`buildExternalCoverFetchInit`** — Cloudflare `cf.cacheEverything` + `cacheTtlByStatus` (403/404 cached 5 min at edge; 5xx not cached)

**Response caching** (Worker → client):

| Path | `Cache-Control` | Notes |
|------|-----------------|-------|
| Preview proxy | `max-age=3600, s-maxage=86400, stale-while-revalidate=604800` | Weak `ETag` from normalized URL |
| Library proxy fallback | `max-age=3600, stale-while-revalidate=86400` | Until R2 mirror succeeds |
| Upstream 403/404 (preview) | `max-age=300` | Negative cache — avoids repeat fetches while scrolling import results |
| R2-backed cover | `max-age=31536000, immutable` | Canonical library path |

Admin import UI (`ImportCoverImage.vue`) calls `externalCoverProxyUrl()` — never embeds raw provider URLs. Search results lazy-load in batches of 12 via `IntersectionObserver` on the import page.

**Do not** mirror preview URLs to R2 or store image bytes in KV (`nitro-cache.ts` is JSON catalog lists only).

---

## Architecture strengths

1. **Clear separation of concerns** — D1 for queryable state, R2 for blobs, Queues for async ingestion; reader stays stateless.
2. **Multi-source model** — `manga_sources` + provenance columns support 13 providers without duplicating canonical manga.
3. **Deterministic dedup** — `canonical_match_key` with partial unique index prevents duplicate series rows.
4. **Atomic job claims** — `claimQueueJob` handles concurrency, retries, and stuck-worker recovery in one SQL statement.
5. **FTS5 dual-index search** — canonical + per-language metadata with bm25 ranking and prefix token queries.
6. **Typed binding accessors** — `storage.ts` centralizes env access, auth gates, and R2 helpers; tests inject via `event.context`.
7. **Chunked D1 writes** — chapter/page inserts respect D1's ~100 bound-parameter limit.
8. **Explicit storage purge** — soft-deleted chapters trigger R2 cleanup instead of orphaning objects.
9. **Migration discipline** — schema in TypeScript (`packages/shared/src/schema/`), versioned SQL, manual FTS migrations documented alongside Drizzle.

---

## Known gaps and tech debt

| Area | Issue |
|------|-------|
| **Legacy `manga_dex_sync`** | Table still exists; `manga_sources` is source-of-truth. Drop after full migration confidence. |
| **`manga_dex_id` / `manga_dex_chapter_id`** | MangaDex-specific columns on canonical tables; newer code uses `manga_sources` / `source_chapter_id`. |
| **Reader data bindings** | Reader stack is proxy-only (no D1/R2). Page images go through `/api/pages` → dashboard media CDN. |
| **`pages` uniqueness** | No UNIQUE (`chapter_id`, `page_number`); relies on worker discipline and `onConflictDoNothing`. |
| **`progress_percent`** | Column exists but PUT handler does not update it. |
| **Metadata refresh bound** | `last_metadata_refresh_at` on `manga_sources` is populated but `handleSyncChapters` does not yet implement the ≤1/day metadata refresh path described in shared AGENTS.md. |
| **Test fixtures** | Some tests still mock `MANGADEX_SYNC_QUEUE` instead of `SYNC_QUEUE`. |
| **`manga_translations` rowid** | Must never add `WITHOUT ROWID` — would break FTS triggers. |
| **DLQ operations** | DLQ provisioned but terminal failures are `ack()`'d after max retries — messages likely never reach DLQ. Recovery via `processed_jobs` + manual re-enqueue. See [QUEUE-DEEP-DIVE.md](./QUEUE-DEEP-DIVE.md). |
| **Merge support** | `merged_into_id` column exists; merge workflow may be incomplete in API/UI. |

---

## Scaling limits

Approximate Cloudflare platform limits and skald-scan-specific bottlenecks. Tune via Alchemy consumer settings and `MAX_MANGA_PER_RUN`.

| Dimension | Platform / config limit | skald-scan behavior | Practical impact |
|-----------|-------------------------|---------------------|------------------|
| D1 database size | 10 GB (paid) | All catalog + auth + jobs in one DB | Large libraries + `processed_jobs` growth need retention policy |
| D1 reads/writes per Worker invocation | Time + subrequest caps | Sync/download loop many rows + R2 puts | Long series may hit Worker CPU; queue splits work per chapter |
| D1 bound parameters | ~100 per statement | Chapter insert chunks of 6; page chunks of 10; purge chunks of 90 ids | Safe for bulk sync; very large batches need more chunking |
| Queue throughput | Control `maxConcurrency: 3` / download `20` | Parallel chapter downloads on the download queue | Increase download concurrency cautiously — provider rate limits |
| Queue retries | `maxRetries: 3` + DLQ | Exponential backoff 30s–120s | Transient provider failures recover; permanent failures need ops |
| Scheduled sync fan-out | `MAX_MANGA_PER_RUN = 5`, interval 30 min | At most 5 `sync-chapters` jobs per cron tick | Full library refresh time scales with manga count ÷ 5 × 30 min |
| R2 object count | Very large per bucket | One object per page + cover + optional variants | Storage cost dominates at scale |
| R2 egress | Billed per Class B op | Page reads stream from R2 via dashboard | Reader traffic hits dashboard Worker + R2 |
| FTS5 index size | In-D1 auxiliary tables | Grows with manga + translation rows | Rebuild/triggers on bulk import can be slow |
| `processed_jobs` retention | Unbounded append | Every queue message inserts/updates a row | Periodic cleanup job not implemented |
| Fallback discovery | `MAX_DISCOVERIES_PER_INVOCATION = 3` | Caps orchestrator fan-out per job | Large libraries need multiple fallback runs |
| Auth sessions | D1 row per session | No TTL purge job documented | Session table grows with active users |
| Single-writer design | Dashboard only | No read replicas | All API + sync load on one Worker app |

---

## Platform recommendations (from CF stack analysis)

Distilled from Cloudflare docs and current binding usage — not a separate runbook.

### Binding waste and misalignment

| Issue | Recommendation |
|-------|----------------|
| **KV `CACHE`** | Auth rate limits, catalog list cache, and Source courtesy (`rl:window:*` / `rl:cooldown:*`). Sessions stay in D1 via Better Auth (do not move them to KV). |
| **DLQ provisioned but bypassed** | `queue-handler.ts` acks terminal failures instead of dead-lettering. Add DLQ consumer or stop acking after max retries. |
| **Media CDN** | Dashboard-only jSquash transforms; allowlisted query params + per-IP rate limit. See [IMAGE-CDN.md](./IMAGE-CDN.md). |

### Per-service priorities

**D1** — Stay on D1 until `pages` metadata approaches ~8 GB. Near-term: `processed_jobs` retention, fix `count(*) OVER()` on catalog list, Sessions API plumbing before enabling read replication. See [D1-DEEP-DIVE.md](./D1-DEEP-DIVE.md).

**R2** — Add lifecycle rule on `temp/` prefix (7-day expiry). Consider R2 custom domain + Cache Rules for immutable page keys. Storage cost dominates at scale.

**Queues** — Raise `maxConcurrency` from 5 toward 15–25; throttle `sync-chapters` fan-out; split `download-pages` per-page for retry granularity. Keep Queues over Workflows for chapter fan-out — Workflows only worth it for per-manga import orchestration with admin-visible status. See [QUEUE-DEEP-DIVE.md](./QUEUE-DEEP-DIVE.md).

**Workers** — Ingest sets `limits.cpuMs: 300_000` for `download-pages` / `extract-zip`. Dashboard control-queue consumer stays on the Nuxt Worker.

### Worth adopting (when needed)

| Service | When | Skip when |
|---------|------|-----------|
| **HMAC-signed image URLs** | Open-ended sizes or abuse of high-res scraping | Allowlisted `w` + rate limit is enough for v1 |
| **Browser Rendering** | CF-blocked sources (mangakakalot, japscan content) | Most providers work with `fetch()` + headers |
| **Durable Objects** | Per-`mangaId` sync lock if a second limiter is needed | Per-`sourceId` rate limit is already CACHE KV; global DO rate limiter is an anti-pattern |
| **Hyperdrive + Postgres** | Metadata > 10 GB or sustained write backlog | Current self-hosted scale |
| **Workflows** | Admin import with pause/resume UI | Routine scheduled sync + download fan-out |

### Quick wins (P0)

1. `processed_jobs` retention cron (scheduled `prune-processed-jobs`)
2. R2 lifecycle on `temp/` (7-day expiry in infra stack)
3. Fix DLQ behavior (stop acking terminal failures)
4. Worker `cpuMs` increase for queue consumer (done: `300_000`)
5. Unused `SESSIONS` KV already removed; `CACHE` is the remaining KV namespace

---

## Cross-references

| Document | Contents |
|----------|----------|
| [IMAGE-CDN.md](./IMAGE-CDN.md) | Media CDN contract, jSquash pipeline, security rules |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Full system architecture: apps, API tiers, queue pipeline, auth, testing |
| [D1-DEEP-DIVE.md](./D1-DEEP-DIVE.md) | D1 limits, write/read audits, growth projections, hardening checklist |
| [QUEUE-DEEP-DIVE.md](./QUEUE-DEEP-DIVE.md) | Queue consumer, fan-out math, DLQ gap, tuning roadmap |
| [../AGENTS.md](../AGENTS.md) | Monorepo commands, bindings table, sync flow summary, pitfalls |
| [../apps/dashboard/AGENTS.md](../apps/dashboard/AGENTS.md) | Dashboard server layout, handler contracts, test patterns |
| [../packages/shared/AGENTS.md](../packages/shared/AGENTS.md) | Schema modules, migration rules, FTS constraints, i18n contracts |
| [../packages/sources/README.md](../packages/sources/README.md) | Provider library, orchestrator, circuit breaker |
| [../README.md](../README.md) | Quick start, deploy commands |
| `packages/shared/src/schema/` | Drizzle table definitions (source of truth) |
| `packages/shared/drizzle/` | Committed SQL migrations (`0000`…`0008`) |
| `infra/Db.ts`, `Storage.ts`, `Cache.ts`, `Queues.ts` | D1, R2, KV, Queue provisioning |
| `alchemy.run.ts` | Stack composition root |
| `apps/dashboard/server/utils/storage.ts` | Binding accessors, R2 keys, `claimQueueJob` |
| `apps/dashboard/server/utils/sync-queue.ts` | Queue dispatch + dev inline processing |

---

*Schema version: migrations `0000`–`0008` as of repository HEAD. When adding tables or columns, update `packages/shared/src/schema/`, run `pnpm --filter @skald-scan/shared generate`, and extend this document.*

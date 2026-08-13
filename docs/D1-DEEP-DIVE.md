# D1 Deep Dive for skald-scan

Operational and architectural reference for Cloudflare D1 usage in skald-scan. Complements [DATA-ARCHITECTURE.md](./DATA-ARCHITECTURE.md) with limits, write/read audits, growth projections, and hardening checklists.

**Audience:** DB architects, backend contributors, operators.

---

## How D1 is used in this project

### Infrastructure and bindings

Root IaC (`infra/Db.ts`, composed from `alchemy.run.ts`) provisions one D1 database per stage. `Drizzle.Schema` is registered on the same unit (`dialect: "sqlite"`); its `out` (`infra/drizzle`) is **not** the D1 apply dir.

```ts
yield* Drizzle.Schema("skald-schema", {
  schema: resolve(repoRoot, "packages/shared/src/schema/index.ts"),
  out: resolve(repoRoot, "infra/drizzle"),
  dialect: "sqlite",
})

const db = yield* Cloudflare.D1.Database("skald-db", {
  name: `skald-scan-${stage}-db`,
  migrationsDir: resolve(repoRoot, "packages/shared/drizzle-d1"),
})
```

The dashboard Worker binds it as `DB` (alongside `STORAGE`, `CACHE`, `SYNC_QUEUE`, `SYNC_DOWNLOAD_QUEUE`).

| Binding | Resource | Used by | Purpose |
|---|---|---|---|
| `DB` | D1 `skald-scan-<stage>-db` | dashboard | All SQL reads/writes |
| `STORAGE` | R2 | dashboard | Page/cover binaries (not D1) |
| `CACHE` | KV | dashboard | Rate limits + catalog cache |
| `SYNC_QUEUE` | Queue | dashboard | Control-plane sync jobs |
| `SYNC_DOWNLOAD_QUEUE` | Queue | dashboard | Page download / zip extract |

The reader Worker has **no D1/R2 bindings** — all data access goes through `/api/proxy/*` → dashboard.

### Runtime access pattern

Handlers never touch `event.context.cloudflare.env.DB` directly:

- `getDatabaseFromEvent(event)` / `useDrizzle(event)` — `apps/dashboard/server/utils/drizzle.ts`
- `useDrizzle(binding)` — cached per binding via `WeakMap` for queue workers

Queue workers receive `env.DB` from `server/plugins/queue-handler.ts` and call `useDrizzle(env.DB)` the same way.

### Schema source of truth

| File | Tables |
|---|---|
| `auth.ts` | `users`, `sessions`, `accounts`, `verifications` |
| `catalog.ts` | `manga`, `chapters`, `pages`, `manga_dex_sync`, `manga_sources`, `manga_translations` + FTS SQL |
| `library.ts` | `collections`, `collection_manga`, `reading_progress` |
| `jobs.ts` | `processed_jobs` |

### Migrations path (Alchemy)

Per [Alchemy D1 Database](https://alchemy.run/providers/cloudflare/d1/database), migrations are applied during `alchemy deploy` when `migrationsDir` is set:

| Step | Command / location |
|---|---|
| Generate | `pnpm --filter @skald-scan/shared generate` |
| Output | `packages/shared/drizzle/NNNN_*.sql` |
| Apply | `pnpm deploy:infra` (`--stage bertyn --profile bertyn`) → Alchemy `applyMigrations()` |
| Drizzle journal | `packages/shared/drizzle/meta/_journal.json` |
| Remote journal | D1 table `d1_migrations` (`id`, `name`, `applied_at`) |

Alchemy discovers `*.sql` files under `migrationsDir`, sorts them by numeric prefix, and records each applied file in `d1_migrations.name` using the **full filename** (e.g. `0000_initial.sql`). On later deploys it skips any `name` already present and runs only pending files.

Do **not** use `importFiles` for schema migrations — that runs the D1 import API and is re-executed on every deploy. Use `migrationsDir` only.

### Migration journal out of sync

Symptom: `pnpm deploy:infra` fails with `table sessions already exists` on `0000_initial.sql`.

Cause: the remote schema was created outside Alchemy’s journal (or `d1_migrations.name` holds legacy values like `00001` instead of `0000_initial.sql`), so Alchemy thinks `0000_initial.sql` is pending.

**Repair (Alchemy-aligned):** sync `d1_migrations` with reality, then re-run Alchemy deploy. Alchemy has no separate “baseline” command — it only reads `d1_migrations.name`.

1. Inspect what Alchemy will see:
   ```bash
   wrangler d1 execute skald-scan-bertyn-db --remote \
     --command "SELECT id, name, applied_at FROM d1_migrations ORDER BY id;"
   ```
2. Confirm schema level (example — `0008` adds `sync_priority` on `manga_sources`):
   ```bash
   wrangler d1 execute skald-scan-bertyn-db --remote \
     --command "PRAGMA table_info(manga_sources);"
   ```
3. For each migration whose DDL is **already** in the database but missing/wrong in `d1_migrations`, insert a row with the exact filename Alchemy expects (`name` must match the file under `packages/shared/drizzle-d1/`):
   ```bash
   wrangler d1 execute skald-scan-bertyn-db --remote --command "
   INSERT INTO d1_migrations (id, name, applied_at) VALUES
     ('00001', '0000_initial.sql', datetime('now')),
     ('00002', '0001_manga_fts.sql', datetime('now'));
   "
   ```
   Include rows through `0007_dedup_and_recovery.sql` if that schema is present; add `0008_sync_priority.sql` only if `sync_priority` already exists. Prefer targeted `INSERT`s over wiping the table.
4. Apply any remaining migrations via Alchemy (not wrangler):
   ```bash
   pnpm deploy:infra
   ```
   If the journal stops at `0007`, this step applies `0008_sync_priority.sql` only.

---

## Write patterns audit

### Platform constraints (2025–2026)

Per [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/):

| Limit | Value | skald-scan impact |
|---|---|---|
| Bound parameters per query | **100** | All `inArray()` and multi-row `INSERT` must chunk |
| Max row size | **2 MB** | Not an issue — images are in R2 |
| Max database size | **10 GB** (Paid) | `pages` metadata is the growth driver |
| Query duration | **30 s** | Large migrations must batch |
| Queries per Worker invocation | **1000** (Paid) | Queue batch + fan-out |

**Chunk sizing formula:**

```
max_rows_per_insert = floor(100 / columns_with_bound_params)
max_in_array_ids    = 90  // headroom under 100
```

### Queue pipeline writes (highest volume)

| Service | File | Tables written | Chunking |
|---|---|---|---|
| **import-manga** | `server/services/import-manga.ts` | `manga`, `manga_sources`, `manga_translations` | Translations: **9 rows/chunk** |
| **sync-chapters** | `server/services/sync-chapters.ts` | `chapters`, `manga_sources`, `pages` (purge) | Chapters: **6 rows/chunk**; purge: **90 IDs/chunk** |
| **download-pages** | `server/services/download-pages.ts` | `chapters`, `pages` | Pages: **10 rows/chunk** |
| **extract-zip** | `server/services/extract-zip.ts` | `chapters`, `pages` | Pages: **10 rows/chunk** |
| **resolve-fallback** | `server/services/resolve-fallback.ts` | `manga_sources` | Max 3 inserts/run |
| **scheduled-sync** | `server/services/scheduled-sync.ts` | `manga_sources` | **5 manga/run** |

Every handler starts with `claimQueueJob` (atomic UPSERT on `processed_jobs`).

### Chunk size reference

| Operation | Location | Chunk | Param budget |
|---|---|---|---|
| Insert chapters | `sync-chapters.ts` | 6 rows | ~84 / 100 |
| Insert pages | `download-pages.ts`, `extract-zip.ts` | 10 rows | ~80 / 100 |
| Upsert translations | `translations.ts` | 9 rows | ~54 / 100 |
| `inArray` chapter purge | `storage.ts` | 90 IDs | 90 / 100 |
| Bulk manga update | `admin/manga/bulk.post.ts` | 50 IDs | 50 / 100 |

When adding columns to bulk inserts, recalculate: `chunk_size = floor(100 / bound_params_per_row) - 1`.

---

## Read patterns audit

| Endpoint | File | Pattern | Notes |
|---|---|---|---|
| `GET /api/manga` (list) | `manga/index.get.ts` | JOIN + `LIMIT 100`; `count(*) OVER()` | FTS path uses `bm25` union |
| `GET /api/manga/:id` | `manga/[mangaId].get.ts` | 6 parallel queries | Indexed on `manga.id` |
| `GET .../pages/:pageId` | `pages/[pageId].get.ts` | Single row lookup | Then R2 `get` |
| `PUT /api/reading-progress` | `reading-progress/index.put.ts` | Stale guard + upsert | 1–2 queries per page turn |
| Auth middleware | `middleware/auth.ts` | Better Auth session lookup | Every `/api/*` except `/api/auth/**` |
| `GET /api/admin/stats` | `admin/stats/index.get.ts` | `SUM(pages.file_size)` | Full table scan on `pages` |
| `GET /api/admin/jobs` | `admin/jobs/index.get.ts` | Last 100 jobs + N+1 source lookup | Scales with manga count |

**Billing note:** D1 counts `rows_read` for every row touched. FTS search and `count(*) OVER()` can be expensive at scale.

---

## Row growth projections

### `pages` (dominant table)

```
pages_rows ≈ M × C × P

M = manga titles, C = chapters/manga, P = pages/chapter (~15–25)
```

| Scenario | M | C | P | pages rows | Est. D1 storage |
|---|---|---|---|---|---|
| Small | 200 | 100 | 20 | 400 K | ~240 MB |
| Medium | 1,000 | 200 | 20 | 4 M | ~2.4 GB |
| Large | 5,000 | 300 | 25 | 37.5 M | ~22 GB ⚠️ exceeds 10 GB cap |

### `processed_jobs` (unbounded without retention)

```
daily_growth ≈ cron_syncs × 5 + new_chapter_downloads + imports + retries
```

| Daily jobs | +1 year (no prune) |
|---|---|
| 1,000/day | ~365 K rows (~110 MB) |
| 10,000/day | ~3.65 M rows (~1.1 GB) |

### `reading_progress`

```
reading_progress_rows ≤ U × R  (users × chapters with progress)
```

Upper bound if every user marks every chapter: `U × chapters_rows` — unlikely in practice.

### Total D1 size (planning formula)

```
total_bytes ≈
  pages_rows       × 600
+ chapters_rows    × 400
+ processed_jobs   × 250
+ reading_progress × 200
+ manga_rows       × 1500
+ fts_overhead     × ~1.3
```

---

## D1-specific schema decisions

| Decision | Rationale |
|---|---|
| SQLite / D1 | Native Cloudflare binding; metadata-only workload |
| JSON in `text` columns | `languages`, `alt_titles`, `tags`, `metadata` — parsed at app layer |
| Timestamps as integer ms | D1-friendly; Better Auth compatible |
| FTS5 external content | `content='manga'` — triggers maintain index; canonical data in base tables |
| `manga_translations` keeps `rowid` | Required by FTS triggers — never add `WITHOUT ROWID` |
| Hybrid D1 + R2 for pages | `pages.r2_key` pointer; images never in D1 rows |
| `claimed_at` on `processed_jobs` | Reclaim stuck `processing` rows after 15 min |

---

## Migration safety guide

1. **Never reorder** `_journal.json` entries.
2. After `drizzle-kit generate`, verify manual FTS entries (`0001`, `0003`, etc.) remain in order.
3. FTS migrations are **manual forever** — copy SQL from `catalog.ts` `mangaFtsSql` / `mangaTranslationsFtsSql`.
4. Use uppercase `BEGIN` / `END` in triggers — lowercase fails on remote D1.
5. **No `BEGIN TRANSACTION`** at top of migration files — D1 wraps each migration.
6. Review every generated migration for `DROP TABLE` + cascade risk (`PRAGMA foreign_keys = OFF` is ignored by D1).
7. `wrangler d1 export` **fails** on databases with FTS5 virtual tables — drop FTS first, export, recreate.

```bash
pnpm --filter @skald-scan/shared generate
# Review packages/shared/drizzle/NNNN_*.sql
pnpm deploy:infra --profile <name>
```

---

## Monitoring and ops

| Metric | Where | Relevance |
|---|---|---|
| `rows_read` / `rows_written` | CF dashboard billing | FTS search, admin stats, auth |
| Storage (GB) | `wrangler d1 info` | Dominated by `pages` + FTS |
| Query latency | Workers logs `meta.duration` | Sync jobs |

### Time Travel (PITR)

| Plan | Retention |
|---|---|
| Workers Paid | 30 days |
| Free | 7 days |

```bash
npx wrangler d1 time-travel restore skald-scan-<stage>-db --timestamp "2026-06-01T12:00:00Z"
```

### FTS export procedure

1. Drop FTS virtual tables and triggers
2. `npx wrangler d1 export skald-scan-<stage>-db --remote --output=backup.sql`
3. Re-apply migrations `0001` and `0003` (or run `mangaFtsStatements`)

### Recommended alerts

- `rows_written` daily > 10× 7-day median
- `processed_jobs` row count > 500 K
- D1 storage > 7 GB (70% of cap)
- `manga_sources.last_error` spike

---

## Read replication and Sessions API

**Current:** All reads hit primary. `useDrizzle()` does not use `withSession()`.

| Traffic | Read-heavy? | Consistency needs |
|---|---|---|
| Catalog list/detail | Yes | Moderate |
| FTS search | Yes | Moderate |
| Page metadata | Very high | Low (immutable once written) |
| Reading progress | Write-heavy | **Strong** |
| Auth session | Every request | **Strong** |
| Queue workers | Write-heavy | Strong |

### Recommendation

| Action | Priority |
|---|---|
| Do not enable read replication yet | — |
| Plumb Sessions API in `useDrizzle()` | P1 |
| Enable replication only if global catalog latency > 200 ms after CDN miss | P2 |
| Use `first-primary` for auth/progress; `first-unconstrained` for public catalog (after plumbing) | P2 |

---

## When to shard or migrate

```
Is D1 meeting SLOs?
├─ rows_written bill exploding? → Fix queue loop; add processed_jobs retention
├─ database size approaching 10 GB? → Prune unavailable chapters; shard or migrate
├─ need Postgres features? → Hyperdrive + Postgres; keep R2
└─ YES → Stay on D1; optimize queries
```

| Strategy | When |
|---|---|
| Catalog + jobs split | `processed_jobs` in separate D1 |
| Archive DB | Cold completed series |
| Hyperdrive + Postgres | > 10 GB, complex analytics, multi-writer |

---

## Hardening checklist

### P0 — before scaling

| # | Action | File(s) |
|---|---|---|
| 1 | Add `processed_jobs` retention (delete `completed` > 30–90 days) | New scheduled task |
| 2 | Verify all queue handlers call `claimQueueJob` | `server/services/*.ts` |
| 3 | Stay on Workers Paid for non-hobby deploy | CF account |
| 4 | Monitor `rows_written` anomalies | Billing alerts |
| 5 | Never store images in D1 | `download-pages.ts` |

### P1 — query efficiency

| # | Action | File(s) |
|---|---|---|
| 6 | Remove or approximate `count(*) OVER()` on catalog list | `manga/index.get.ts` |
| 7 | Fix admin jobs N+1 — batch `getPrimarySourceRow` | `admin/jobs/index.get.ts` |
| 8 | Add D1 retry wrapper for transient errors | New `d1-retry.ts` |
| 9 | Wrap `useDrizzle` with Sessions API | `drizzle.ts` |
| 10 | Session cleanup — delete expired `sessions` | New scheduled task |
| 11 | Document FTS export procedure | ops docs |
| 12 | Chunk audit on new bulk writes | PR review rule |

### P2 — scale headroom

| # | Action |
|---|---|
| 13 | Enable read replication (staging first) for catalog handlers |
| 14 | Cursor-based catalog pagination |
| 15 | Archive soft-deleted manga metadata |
| 16 | Split `processed_jobs` to separate D1 when > 1M rows |
| 17 | Replace `SUM(pages.file_size)` with R2 metrics in admin stats |
| 18 | Evaluate Hyperdrive + Postgres when approaching 10 GB |
| 19 | `PRAGMA optimize` after index migrations |
| 20 | Remove or implement reader D1 binding |

---

## D1 vs alternatives

| | D1 (current) | Turso/libSQL | Postgres + Hyperdrive | Self-hosted SQLite |
|---|---|---|---|---|
| Dialect | SQLite | SQLite | Postgres | SQLite |
| Drizzle fit | Native `drizzle-orm/d1` | Native libsql | node-postgres | better-sqlite3 |
| FTS5 | Supported (manual) | Supported | tsvector (rewrite) | Supported |
| Max size | 10 GB/DB | Higher tiers | TB+ | Disk size |
| Write throughput | Single-threaded | Single-writer + replicas | High | Single-writer |
| Migration effort | None | Low | High | Low schema, high ops |

**Verdict:** D1 is correct for skald-scan today. Migration decision point is primarily **catalog scale** (`pages` → 10 GB) and secondarily **write throughput** during bulk imports.

---

## Cross-references

| Document | Contents |
|----------|----------|
| [DATA-ARCHITECTURE.md](./DATA-ARCHITECTURE.md) | Full schema, flows, ER model |
| [QUEUE-DEEP-DIVE.md](./QUEUE-DEEP-DIVE.md) | Queue pipeline and `processed_jobs` integration |
| [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/) | Official limits |
| [D1 read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/) | Sessions API |

# Queue Architecture Deep Dive

How skald-scan uses Cloudflare Queues for the manga sync pipeline. Complements [DATA-ARCHITECTURE.md](./DATA-ARCHITECTURE.md) with consumer behavior, fan-out math, failure modes, and tuning.

**Audience:** Backend contributors, operators.

---

## Queue infrastructure

### Provisioning (root IaC)

`infra/Queues.ts` provisions four queues per stage (control + download, each with a DLQ):

| Logical ID | Cloudflare name | Role |
|---|---|---|
| `skald-sync-control-queue` | `skald-scan-<stage>-sync-control-queue` | Import / sync-chapters / fallback |
| `skald-sync-control-dlq` | `skald-scan-<stage>-sync-control-dlq` | Control dead-letter |
| `skald-sync-download-queue` | `skald-scan-<stage>-sync-download-queue` | download-pages / extract-zip |
| `skald-sync-download-dlq` | `skald-scan-<stage>-sync-download-dlq` | Download dead-letter |

```ts
const syncControlDlq = yield* Cloudflare.Queues.Queue("skald-sync-control-dlq", {
  name: `skald-scan-${stage}-sync-control-dlq`,
})
const syncControlQueue = yield* Cloudflare.Queues.Queue("skald-sync-control-queue", {
  name: `skald-scan-${stage}-sync-control-queue`,
})
```

### Consumer config

`infra/Dashboard.ts` consumes the **control** queue. `infra/Ingest.ts` consumes the **download** queue (`apps/ingest` Worker).

```ts
yield* Cloudflare.Queues.Consumer("sync-control-consumer", {
  queueId: syncQueue.queueId,
  scriptName: site.workerName,
  deadLetterQueue: syncDlq.queueName,
  settings: {
    batchSize: 1,
    maxConcurrency: 3,
    maxRetries: 3
  }
})

yield* Cloudflare.Queues.Consumer("sync-download-consumer", {
  queueId: syncDownloadQueue.queueId,
  scriptName: ingest.workerName,
  deadLetterQueue: syncDownloadDlq.queueName,
  settings: {
    batchSize: 1,
    maxConcurrency: 20,
    maxRetries: 3
  }
})
```

- **Producer binding:** dashboard `SYNC_QUEUE` / `SYNC_DOWNLOAD_QUEUE` via `dispatchSyncQueueMessage()`
- **Control consumer:** dashboard Nuxt Worker (`server/plugins/queue-handler.ts`)
- **Download consumer:** ingest Worker (`apps/ingest/src/worker.ts`)
- **Reader app** has no queue binding

---

## Message type catalog

All shapes defined in `apps/dashboard/server/utils/storage.ts` (`SyncQueueMessage`). Every message carries a unique `jobId` (UUID) used as `processed_jobs` primary key.

### 1. `import-manga`

```ts
{ type: 'import-manga', jobId, sourceId, sourceMangaId, libraryMangaId?, languages? }
```

| | |
|---|---|
| **Handler** | `server/services/import-manga.ts` |
| **Producers** | `POST /api/sources/import`, `POST /api/admin/manga/bulk` |
| **D1** | Upsert `manga`, `manga_sources`, `manga_translations` |
| **R2** | Optional cover mirror → `manga/<id>/cover.webp` |
| **Chains to** | `sync-chapters` (new jobId) |

### 2. `sync-chapters`

```ts
{ type: 'sync-chapters', jobId, mangaId, sourceId, sourceMangaId }
```

| | |
|---|---|
| **Handler** | `server/services/sync-chapters.ts` |
| **Producers** | Chained from import/fallback/link; manual sync endpoints; scheduled cron |
| **D1** | Insert new `chapters` only when `chapterNumber+language` is not already Available/Processing; soft-delete removed; prune Processing clones when another source is Available; update `manga_sources` |
| **R2** | `purgeChapterStorage` for removed / pruned chapters |
| **Chains to** | `admitDownloadWave` (Pending → limited `download-pages`) |

### 3. `download-pages`

```ts
{ type: 'download-pages', jobId, mangaId, chapterId, sourceId, sourceChapterId }
```

| | |
|---|---|
| **Handler** | `packages/ingest` `handleDownloadPages` (`apps/ingest` Worker) |
| **Producers** | `admitDownloadWave` only (sync-chapters, redownload, sync-range, scheduled admit, download-pages `finally` except on 429) |
| **D1** | Insert `pages`; update chapter `status`, `pagesCount`; transient fail → Pending + `next_attempt_at`; Unavailable only when retries exhaust, source-gone, or slot superseded |
| **R2** | One `put` per page: `manga/<id>/chapters/<chId>/pages/<n>.webp` |
| **HTTP** | `assertSourceRequestAllowed` once per Chapter before `pages()` (listing window). Page CDN fetches are not counted. Real HTTP 429 sets Source cooldown and `QueueRetryAfterError`. Provider Referer via `assetHeaders` (MangaPill CDN requires `https://mangapill.com/`) |
| **Chains to** | Terminal. On 429: retry the same Job; do **not** admit a new wave (Reclaim would clone it). |

### 4. `extract-zip`

```ts
{ type: 'extract-zip', jobId, mangaId, chapterId, tempR2Key }
```

| | |
|---|---|
| **Handler** | `packages/ingest` `handleExtractZip` (`apps/ingest` Worker) |
| **Producer** | `POST /api/storage/upload-zip` |
| **D1** | Insert `pages`; chapter → `available` |
| **R2** | Read temp zip, write pages, delete temp |
| **Chains to** | Terminal |

### 5. `resolve-fallback`

```ts
{ type: 'resolve-fallback', jobId, mangaId, chapterIds? }
```

| | |
|---|---|
| **Handler** | `server/services/resolve-fallback.ts` |
| **Producer** | `POST /api/manga/:id/fallback` |
| **D1** | High: insert ≤3 `manga_sources`; Mid: `completeQueueJob` with `metadata.candidates` for admin review |
| **Chains to** | Up to 3 × `sync-chapters` (High auto-links only); Mid links via `POST .../sources/link` |

### 6. HTTP: `sync-range` (not a queue type — producer only)

`POST /api/manga/:id/sync-range` `{ sourceId, fromChapter, toChapter }` (max 50).

When a chapter in range is **Processing from another source**:

1. Find linked `download-pages` jobs (`processed_jobs.metadata.chapterId`)
2. If pages incomplete **or** job missing/stale (≥15 min) → `cancelQueueJob`, purge pages, retarget chapter to the new source, set **Pending**, `admitDownloadWave`
3. Response `action: 'replaced'` includes `cancelledJobs[]`. HTTP does not enqueue `download-pages`.
4. Response is `{ queued, admitted, chapters, skipped }`. `queued` is chapters set Pending; `admitted` is how many the Download wave dispatched this request (leftover Pending on the Manga may be included; cooled-down Sources are skipped when other Sources can fill, otherwise delayed on send). Jobs appear in the Admin Jobs UI when `download-pages` claims (`processed_jobs`), not at click.

### Source courtesy and cooldown

`admitDownloadWave` (`apps/dashboard/server/utils/download-wave.ts` and `packages/ingest`) is the only producer of `download-pages`.

| Rule | Behavior |
|---|---|
| Per Manga | At most 10 live Processing Chapters |
| Per Source | At most 3 in-flight across the Catalog, staggered 10s apart on **send** (`delaySeconds`) |
| Listing window | `CACHE` KV `rl:window:<sourceId>:<minute>` — one acquire per Chapter, not per page image |
| Cooldown | `CACHE` KV `rl:cooldown:<sourceId>` — set on a full window or HTTP 429 |
| Admit skip | A cooled-down Source is not picked when other Sources can fill the wave |
| Delay on send | If the remaining work is only that Source (e.g. a MangaPill-only batch with a 10-minute 429), still admit up to courtesy, but `send({ delaySeconds })` = remaining cooldown + stagger. Caps under reclaim grace so the delayed message is claimed before Reclaim clones the Chapter |
| Delay on retry | Already-queued Jobs for that Source `retry({ delaySeconds })` (FIFO). Not Slot failover |
| Reclaim | Skip Chapters whose failed Job still has `retryReason: rate-limited` inside retry-after |

429 / window exhaustion is **not** a Download attempt. Slot failover stays at three finished failures on the assigned Source.

---

### Pipeline diagram

```mermaid
flowchart TD
  A[HTTP: import] --> B[import-manga]
  B --> C[sync-chapters]
  C --> W[admitDownloadWave]
  W --> D1[download-pages]
  W --> D2[download-pages]
  W --> DN[download-pages × wave]

  E[HTTP: fallback] --> F[resolve-fallback]
  F --> C
  E2[HTTP: sources/link] --> C

  G[HTTP: upload-zip] --> H[extract-zip]

  I[Cron: */30 sync-chapters] --> C
  I --> W
  I2[Cron: */5 admit-download-wave] --> W
  J[HTTP: manual sync] --> C
  K[HTTP: sync-range] --> W
  K -->|cancel stale jobs| PJ[processed_jobs failed]
```

---

## Consumer behavior

`server/plugins/queue-handler.ts` — Nitro `cloudflare:queue` hook on **dashboard** (control queue). Download messages are handled in `apps/ingest`.

| Setting | Control | Download (ingest) |
|---|---|---|
| Batch size | 1 | 1 |
| Concurrency | 3 | 20 |
| Max retries | 3 | 3 |

Messages in a batch are processed **sequentially** (not `Promise.all`).

### Retry and ack logic

| Event | Behavior |
|---|---|
| Handler succeeds | `message.ack()` |
| Handler throws, `attempts ≤ 3` | `message.retry({ delaySeconds })` — 30s → 60s → 120s |
| Handler throws, `attempts > 3` | `message.ack()` — **terminal; DLQ bypassed** |
| `claimQueueJob` returns false | Handler returns (no throw) → **acked** |

### Handler error pattern

1. `claimQueueJob` — return early if denied
2. Work in `try/catch`
3. On failure: `failQueueJob` then `throw` for queue retry

---

## Dev vs prod

`server/utils/sync-queue.ts`:

```ts
export async function dispatchSyncQueueMessage(env, message) {
  await env.SYNC_QUEUE.send(message)
  if (import.meta.dev && process.env.NODE_ENV !== 'test') {
    await processSyncQueueMessage(env, message)  // inline
  }
}
```

| Environment | API-triggered work | Scheduled sync |
|---|---|---|
| **Production** | Send only | Send only |
| **Dev** | Send + inline process | Send only (no inline) |
| **Tests** | Send only (mocked) | N/A |

**Implications:**

- Dev import/sync processes synchronously after enqueue — no separate consumer needed
- Cron-triggered sync does **not** inline-process in dev
- Inline dev bypasses retry/backoff — failures propagate to HTTP caller

---

## Idempotency integration

### `claimQueueJob` (`storage.ts`)

| Case | Result |
|---|---|
| Job never seen | INSERT `processing` → claim granted |
| Job `failed` | Reclaim granted (retry re-run) |
| Job `processing` + `claimed_at` > 15 min ago | Reclaim granted |
| Job `processing` (recent) or `completed` | Claim denied → message acked |

`STUCK_CUTOFF_MS = 15 * 60 * 1000`.

### Critical interaction

When claim is denied, handler returns without throwing → queue-handler **acks**. Duplicate redeliveries of completed jobs are harmless. Stuck recent `processing` jobs rely on 15-min reclaim, not queue redelivery.

---

## Fan-out analysis

### Formula

```
N = COUNT(chapters WHERE manga_id = ? AND source_id = ?
           AND status IN ('processing', 'unavailable')
           AND pages_count = 0 AND source_chapter_id IS NOT NULL)
```

First import of C chapters: `N ≈ C`. Routine re-sync: only chapters still missing pages.

`sync-chapters` dispatches all N via `Promise.all` — burst enqueue.

### Throughput example (200-chapter import)

1. `import-manga` → 1 `sync-chapters`
2. `sync-chapters` → 200 `download-pages` enqueued at once
3. At download concurrency 20 × batch 5 → up to ~100 concurrent downloads
4. ~20 pages/chapter × ~0.5s = ~10s/chapter → **~20s minimum** per wave (provider 429s usually dominate)

### Bottlenecks

1. Download `maxConcurrency: 20` (control stays at 3) — still below CF limit of 250
2. Sequential page fetch inside `download-pages`
3. Source courtesy (3 in-flight + stagger) and Source cooldown (429 / listing window)
4. Worker CPU time (default 30s)
5. D1 write pressure per page insert
6. `extract-zip` — full ZIP in memory (`fflate`)

---

## DLQ gap and failure modes

### What exists

- `sync-dlq` provisioned and attached to primary queue
- `maxRetries: 3` on consumer

### What does not exist

| Gap | Detail |
|---|---|
| No DLQ consumer | `syncDlq` not bound to any Worker |
| Terminal failures acked | After 3 retries, `message.ack()` instead of dead-letter |
| No DLQ monitoring | No admin endpoint or alert |
| Dual source of truth | Ops use `processed_jobs`, not actual DLQ |

**Messages likely never reach `sync-dlq`** because terminal failures are explicitly acked.

### Failure mode catalog

| Failure | Recovery |
|---|---|
| Transient source error | Auto-retry up to 3; `processed_jobs: failed` |
| Exhausted retries | `processed_jobs: failed`; message acked; manual re-sync |
| Worker evicted mid-handler | Reclaim after 15 min via `claimed_at` |
| Duplicate completed job | `claimQueueJob` denies; acked — harmless |
| Import dispatch fails | Import completed; `manga_sources: Error`; manual sync |
| Partial download | Chapter `unavailable`; possible orphan R2 keys |
| Scheduled sync permanent fail | `syncStatus: Error`; excluded from cron until manual fix |

---

## Scheduled sync interaction

`nuxt.config.ts`: `"*/30 * * * *": ["sync-chapters"]` → `server/tasks/sync-chapters.ts` → `handleScheduledSync`.

| Setting | Value |
|---|---|
| `MAX_MANGA_PER_RUN` | 5 |
| `SYNC_INTERVAL_MS` | 30 minutes |
| Selection | `auto_sync_enabled`, `sync_priority IS NOT NULL`, `sync_status = idle`, `last_synced_at` stale |
| Order | `sync_priority ASC`, `last_synced_at ASC` |
| Enqueue | Direct `SYNC_QUEUE.send` (not `dispatchSyncQueueMessage`) |

**Max auto-sync rate:** 5 manga × 48 runs/day = **240 sync-chapters/day** from cron alone.

Fallback sources (`sync_priority = null`) are **excluded** from cron.

---

## Cloudflare Queues limits

| Limit | Value | skald-scan impact |
|---|---|---|
| Message size | 128 KB | Payloads are small JSON — no risk |
| Batch size | 1–100 (control: 1, download: 5) | Control stays serial; download batches pages/zips |
| `max_concurrency` | 1–250 (control: 3, download: 20) | Download throughput cap |
| Throughput | 5,000 msg/s per queue | Not a practical limit |
| Message retention | 4–14 days | Backlog must drain in time |
| Consumer wall clock | 15 minutes | Large ZIP/chapter risk |
| Consumer CPU | 30s default (up to 5 min) | `download-pages`, `extract-zip` heavy |
| Ordering | Not guaranteed | `sync-chapters` before children is best-effort |

---

## Tuning recommendations

1. **Raise `maxConcurrency`** to 15–25 unless source 429s prove problematic
2. **Throttle fan-out** — batched `send` instead of unbounded `Promise.all` in `sync-chapters`
3. **Parallel page fetch** within `download-pages` (cap 3–5 per source)
4. **Increase Worker `cpuMs`** to 300,000 for dashboard consumer (already set in `infra/Dashboard.ts`)
5. **Split `download-pages`** — per-page or 5-page batch messages for better retry granularity
6. **Per-source rate limits** — done: CACHE KV window + cooldown; wave skips cooled Sources
7. **Fix DLQ behavior** before raising retries — stop acking terminal failures
8. **Increase scheduled sync cap** if library grows beyond ~100 priority manga

---

## Alternative patterns

| Pattern | Fit | Trade-off |
|---|---|---|
| **Cloudflare Workflows** | Per-manga import orchestration with admin-visible status | New abstraction; migration from `processed_jobs` |
| **Durable Objects per chapter** | Resumable page download + per-source rate limit | DO cost; complexity |
| **Separate queues** | `sync-control` vs `sync-download` vs `sync-upload` | Independent scaling; more IaC |
| **R2 event notifications** | Trigger extract on `temp/` upload | Remove `extract-zip` from shared queue |

### Split queue proposal

Control vs download is already provisioned (`sync-control-queue` + `sync-download-queue`). A further `sync-upload` split for `extract-zip` is optional:

| Queue | Settings | Message types |
|---|---|---|
| `sync-control` (live) | batch 1, concurrency 3 | import, sync-chapters, resolve-fallback |
| `sync-download` (live) | batch 5, concurrency 20 | download-pages, extract-zip |
| `sync-upload` (optional) | batch 1, concurrency 2 | extract-zip |

---

## Improvement roadmap

### P0 — correctness and operability

| # | Item |
|---|---|
| P0-1 | Stop acking terminal failures — let CF move to `sync-dlq` |
| P0-2 | Add DLQ consumer — log to admin or alert |
| P0-3 | Admin view of `processed_jobs` failed rows |
| P0-4 | Document scheduled-sync dev gap (no inline processing) |
| P0-5 | Reconcile stuck `manga_sources.syncStatus = syncing` |

### P1 — throughput and resilience

| # | Item |
|---|---|
| P1-1 | Raise `maxConcurrency` to 15–25 |
| P1-2 | Throttle `sync-chapters` fan-out |
| P1-3 | Parallel page fetch in `download-pages` |
| P1-4 | Increase Worker `cpuMs` (done: `300_000` on dashboard Nuxt) |
| P1-5 | Use `sendBatch` in fan-out |
| P1-6 | Partial download recovery in `processed_jobs.metadata` |
| P1-7 | Unify `scheduled-sync` through `dispatchSyncQueueMessage` |

### P2 — architecture evolution

| # | Item |
|---|---|
| P2-1 | Further split `extract-zip` onto its own upload queue |
| P2-2 | ~~Per-source rate limiter (KV or DO)~~ **done** — CACHE window + cooldown; wave skips cooled Sources |
| P2-3 | Workflow for import pipeline |
| P2-4 | Durable Object per chapter |
| P2-5 | Queue depth / retry metrics in `admin/health` |
| P2-6 | R2 event subscription for ZIP upload |

---

## File reference

| Concern | Path |
|---|---|
| Queue provisioning | `infra/Queues.ts` |
| Consumer binding | `infra/Dashboard.ts` (control), `infra/Ingest.ts` (download) |
| Ingest Worker | `apps/ingest/src/worker.ts` |
| Download handlers | `packages/ingest/src/handlers/{download-pages,extract-zip}.ts` |
| Source courtesy / cooldown | `packages/ingest/src/utils/{download-wave,source-rate-limit}.ts` (dashboard copies under `apps/dashboard/server/utils/`) |
| Consumer hook (control) | `apps/dashboard/server/plugins/queue-handler.ts` |
| Message types + idempotency | `apps/dashboard/server/utils/storage.ts`, `packages/ingest/src/utils/storage.ts` |
| Dev inline dispatch | `apps/dashboard/server/utils/sync-queue.ts` (download messages are not inlined) |
| Control handlers | `apps/dashboard/server/services/{import-manga,sync-chapters,resolve-fallback,scheduled-sync}.ts` |
| Cron task | `apps/dashboard/server/tasks/sync-chapters.ts`, `admit-download-wave.ts` |
| Idempotency schema | `packages/shared/src/schema/jobs.ts` |

---

## Cross-references

| Document | Contents |
|----------|----------|
| [DATA-ARCHITECTURE.md](./DATA-ARCHITECTURE.md) | Schema, flows, `processed_jobs` |
| [D1-DEEP-DIVE.md](./D1-DEEP-DIVE.md) | D1 write patterns, chunk sizes |
| [Cloudflare Queues docs](https://developers.cloudflare.com/queues/) | Official limits and DLQ |

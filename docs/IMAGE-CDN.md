# Image CDN (dashboard)

The **dashboard** is the only image transform backend for the reader web app and future mobile clients. Clients request variants with an IPX-style query string; the dashboard applies jSquash and caches results in R2 and at the edge (Workers Cache API).

## Caching layers (what is *not* zone CDN)

skald-scan does **not** expose R2 via a public bucket URL or rely on **zone Cache Rules** (dashboard hostname Page Rules / Cache Rules) for page bytes. Images are served by a **Worker** that reads private R2.

Cloudflare has three related ideas:

| Mechanism | What it is | Used for media? |
|-----------|------------|-----------------|
| **Zone CDN** | Cache in front of a **zone origin** (nginx, R2 custom domain, etc.). Configured in the dashboard under **Caching → Cache Rules** for that hostname. | **No** for Worker-generated responses. Zone rules do not drive [Workers Caching](https://developers.cloudflare.com/workers/cache/) the way they drive a normal origin. |
| **Workers Caching** (optional `cache.enabled` in Wrangler) | Automatic edge cache of **GET** responses from your Worker based on `Cache-Control`. Separate from zone rules. | **Not configured in IaC today** — behavior follows platform defaults. |
| **Cache API** (`caches.default`) | **Explicit** `match` / `put` in Worker code. Per data center (no tiered cache). Every request still enters the Worker, but a hit skips R2 + jSquash. | **Yes** — `media-cdn-edge-cache.ts` for public page/cover GETs. |
| **R2 page objects** | Durable ingest (`pages/N.webp` at q82). Width files are not stored. | **Yes** — origin for full-res. |
| **KV `CACHE`** | JSON / counters. | Rate limits + catalog list only — **not** image bytes. |

**Simple mental model:** Zone CDN = “cache in front of my origin server.” Your origin for pages is **Worker + R2**, so you cache **inside the Worker** (Cache API + R2 keys), not via a zone rule on `*.workers.dev` alone.

## Client contract (IPX-style)

```
GET /api/manga/:mangaId/chapters/:chapterId/pages/:n?w=800&q=80&f=webp&fit=scale-down
GET /api/manga/:mangaId/cover?w=400
```

| Param | Allowed values | Default |
|-------|----------------|---------|
| `w` | `400`, `800`, `1200` | (omit = original) |
| `q` | `60`, `70`, `80`, `90`, `100` | `80` |
| `f` | `webp` | `webp` |
| `fit` | `scale-down` | `scale-down` |

Invalid / non-allowlisted values → **400**.

Reader routes (`/api/pages/...`) **always proxy** to the dashboard and forward only these params.

## Pipeline

1. **Cache API** (`caches.default`) — `match` on full URL (path + `w`/`q`/`f`/`fit`). Response header `X-Skald-Edge-Cache: HIT|MISS`.
2. Try R2 variant (`…_800w.webp`, or `…_800w_q90.webp` when `q ≠ 80`).
3. On miss: rate-limit check → decode stored page → Sharp-style `resize` + `webp` via jSquash → `put` edge cache → respond. Transformed widths are **not** written back to R2.
4. Ingest stores one full-res WebP (`q=82`, libwebp `method=6`). Widths `400` / `800` / `1200` are generated on demand and served from the Worker + edge cache only.

**Admin** `GET /api/storage/preview` skips the Cache API (`edgeCache: false`) because it is authenticated and arbitrary keys.

**Stale edge entries:** If a page is re-synced at the same R2 key, `purgeChapterPageMediaEdgeCache` runs on ingest (best-effort per PoP). R2 variants update immediately; any missed purge entries expire via `Cache-Control` TTL.

## Security rules

| Rule | Why |
|------|-----|
| **Allowlist `w` / `q` / `f` / `fit`** | Prevents cache pollution and unbounded CPU (arbitrary `?w=99999`). |
| **Rate-limit on-demand transforms** (per IP, CACHE KV) | Cache hits are cheap; WASM encodes are not. Default: 120 transforms/min/IP. |
| **No transform on the reader** | One security / WASM surface; mobile and web share the same API. |
| **`X-Content-Type-Options: nosniff`** + **`Content-Disposition: inline`** | Reduce MIME sniffing / download-as-attachment tricks. |
| **Immutable long cache** on variants | Safe because keys encode width (+ quality when non-default). |
| **Cache API only for public GET** | Admin preview disabled; cache key is canonical URL (allowlisted query only). |
| **Rate limit uses `CF-Connecting-IP`** | Ignores spoofable `X-Forwarded-For` for transform budget. |
| **Decode limits** (`image-sharp.ts`) | Rejects inputs &gt; 20 MB and &gt; 28 MP (or width &gt; 8000px / height &gt; 16384px) before/after WASM decode → **413**. Codec traps store the original instead of failing ingest. |
| **Edge purge on re-ingest** | `download-pages` / `extract-zip` call `purgeChapterPageMediaEdgeCache` after `storeIngestedPage`. |
| **Do not `put` non-immutable responses** | Only `public` + `immutable` responses are stored in `caches.default`. |
| **Storage preview: admin + path sanitization** | Blocks `..` / absolute paths on arbitrary R2 keys. |
| **Public catalog images stay public** | Same as today (guests can read). Auth is not a substitute for allowlists. |
| **No client redirect to upstream `imageUrl`** | A poisoned page row would bypass CDN/transform and send the browser to the attacker URL. R2 miss is 404. |

### Optional next hardening (not required for v1)

- **HMAC-signed URLs** (`?s=…&e=…`) if you later expose open-ended sizes or fear URL scraping of high-res pages.
- **CORS allowlist** already applied on the reader proxy; keep originals private to the Worker (no public R2 URLs).
- **Workers Caching** (`[cache] enabled = true` in Wrangler) for automatic edge cache without explicit `put` — complements Cache API; see [Workers Cache](https://developers.cloudflare.com/workers/cache/).

## Quality presets (reader UI)

| Preference | Request |
|------------|---------|
| low | `?w=400` |
| standard | `?w=800` |
| high | `?w=1200` |

With the **Standard** image-quality preset, the reader adds `q=70` when Save-Data is on (any viewport) or a mobile viewport reports `effectiveType` 2G/3G. Quality is snapshotted once per chapter so network flaps do not refetch pages. **4G** without Save-Data keeps the CDN default (`q=80` when `w` is set). **Low** / **High** presets are never auto-tuned. Next-chapter preload uses the same slow/Save-Data check.

## Reader and mobile clients

- **Reader web** — `GET /api/pages/:mangaId/:chapterId/:pageNum` forwards only `w`, `q`, `f`, `fit` to the dashboard page API. No jSquash on the reader Worker.
- **Future mobile** — call the same dashboard URLs (or your reader BFF that proxies them). Do not embed transform logic in the app.

## Implementation map (dashboard)

| Module | Role |
|--------|------|
| `server/utils/image-optimization.ts` | Allowlisted query parsing (`parseMediaCdnQuery`), variant R2 keys |
| `server/utils/image-sharp.ts` | Sharp-style API over jSquash (ingest + on-demand) |
| `packages/shared/src/utils/media-urls.ts` | `pageUrl` / `coverUrl` / `externalPreviewUrl` + allowlisted `?w=` builders |
| `server/utils/media-ssrf.ts` | Outbound cover/page URL allowlist (SSRF). Referer stays on sources `assetHeaders`. |
| `server/utils/media-image.ts` | Ingest `storeIngestedPage` + serve `serveMediaImageFromR2` |
| `server/utils/media-cdn.ts` | `serveMediaOrThrow` — edge cache, rate limit, error mapping. Covers use this. |
| `server/utils/media-cache-policy.ts` | `mediaCachePolicy(kind)` — Cache-Control + `cf.cacheTtlByStatus` |
| `server/utils/media-cdn-edge-cache.ts` | Workers Cache API `match` / `put` for public media GETs |
| `server/utils/media-cdn-rate-limit.ts` | Per-IP transform budget (CACHE KV) |

Ingest (`download-pages`, `extract-zip`) uses `storeIngestedPage` to write a single full-res WebP (`q=82`, libwebp `method=6`). Width variants are not stored. Reader `?w=` is encoded on demand and is not written back to R2.

Upstream page downloads use `fetchSourcePageImage` / `coverFetchHeaders` in `server/utils/cover.ts` — CDNs like MangaPill’s (`cdn.readdetectiveconan.com`) require a site Referer (`https://mangapill.com/`) or they return HTTP 403.

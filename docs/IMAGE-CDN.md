# Image CDN (dashboard)

The **dashboard** is the only image transform backend for the reader web app and future mobile clients. Clients request variants with an IPX-style query string; the dashboard applies jSquash and caches results in R2.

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

1. Try R2 variant (`…_800w.webp`, or `…_800w_q90.webp` when `q ≠ 80`).
2. On miss: rate-limit check → decode original → Sharp-style `resize` + `webp` via jSquash → write variant → respond.
3. Ingest still pre-generates `400` / `800` at default quality for hot paths.

## Security rules

| Rule | Why |
|------|-----|
| **Allowlist `w` / `q` / `f` / `fit`** | Prevents cache pollution and unbounded CPU (arbitrary `?w=99999`). |
| **Rate-limit on-demand transforms** (per IP, CACHE KV) | Cache hits are cheap; WASM encodes are not. Default: 120 transforms/min/IP. |
| **No transform on the reader** | One security / WASM surface; mobile and web share the same API. |
| **`X-Content-Type-Options: nosniff`** + **`Content-Disposition: inline`** | Reduce MIME sniffing / download-as-attachment tricks. |
| **Immutable long cache** on variants | Safe because keys encode width (+ quality when non-default). |
| **Storage preview: admin + path sanitization** | Blocks `..` / absolute paths on arbitrary R2 keys. |
| **Public catalog images stay public** | Same as today (guests can read). Auth is not a substitute for allowlists. |

### Optional next hardening (not required for v1)

- **HMAC-signed URLs** (`?s=…&e=…`) if you later expose open-ended sizes or fear URL scraping of high-res pages.
- **CORS allowlist** already applied on the reader proxy; keep originals private to the Worker (no public R2 URLs).
- **Separate edge cache** (`Cache-Control` + CF cache) in front of transform misses.

## Quality presets (reader UI)

| Preference | Request |
|------------|---------|
| low | `?w=400` |
| standard | `?w=800` |
| high | `?w=1200` |

## Reader and mobile clients

- **Reader web** — `GET /api/pages/:mangaId/:chapterId/:pageNum` forwards only `w`, `q`, `f`, `fit` to the dashboard page API. No jSquash on the reader Worker.
- **Future mobile** — call the same dashboard URLs (or your reader BFF that proxies them). Do not embed transform logic in the app.

## Implementation map (dashboard)

| Module | Role |
|--------|------|
| `server/utils/image-optimization.ts` | Allowlisted query parsing (`parseMediaCdnQuery`), variant R2 keys |
| `server/utils/image-sharp.ts` | Sharp-style API over jSquash (ingest + on-demand) |
| `server/utils/media-image.ts` | `serveMediaImageFromR2` — cache lookup, transform, R2 write-back |
| `server/utils/media-cdn.ts` | H3 helpers: client IP, KV rate limit, error mapping |
| `server/utils/media-cdn-rate-limit.ts` | Per-IP transform budget (CACHE KV) |
| `server/utils/image-transform.ts` | Ingest: originals + pre-baked `400` / `800` WebP variants |

Ingest (`download-pages`, `extract-zip`) uses `storePageVariants` so hot widths are usually cache hits before any on-demand encode runs.

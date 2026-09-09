# skald-scan

Self-hosted manga reader. Two Nuxt 4 apps deploy to Cloudflare Workers via Alchemy IaC and share a Drizzle/SQLite schema, a multi-source provider library, and a queue-driven sync pipeline.

## What this is

A monorepo for a self-hosted manga reader with:
- **Dashboard** (admin ops app, port 3000) — manga catalog, multi-source sync pipeline, user management, storage
- **Reader** (end-user app, port 3001) — stateless BFF proxy with offline support, fullscreen reader
- **Shared** — Drizzle/D1 schema, domain types, MangaDex API client (admin search)
- **Sources** — 13-provider manga source library with circuit breaker and automatic fallback

## Quick start

```bash
pnpm install          # installs deps + runs nuxt prepare in each app
cp .env.example .env  # optional: local auth/seed defaults
pnpm dev              # alchemy dev: local D1/R2/KV/queues + dashboard :3000 + reader :3001
pnpm test             # vitest across all packages
pnpm typecheck        # vue-tsc / tsc
pnpm lint             # eslint via @nuxt/eslint
```

### Deploy

```bash
pnpm deploy           # one stack: D1/R2/KV/queues + dashboard + reader
pnpm db:repair:fts    # repair corrupt local FTS indexes without wiping data
```

Deploy secrets for dashboard: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `READER_URL` (see `.env.example`). `@nuxtjs/better-auth` also reads `NUXT_BETTER_AUTH_SECRET` and `NUXT_PUBLIC_SITE_URL` (Alchemy aliases the same values). Production is `--stage prod` from `main`; pull requests into `main` share `--stage preview` (one worker, last PR wins). One-time CI Cloudflare token: `alchemy login --profile admin` then `pnpm deploy:github`.

## Repository layout

```
apps/dashboard     Admin ops app. Nuxt 4 + Better Auth + Drizzle. Owns all API routes.
apps/reader        End-user reader. Nuxt 4. Proxies /api/proxy/* → dashboard /api/*.
packages/shared    @skald-scan/shared: Drizzle schema, enums, types.
packages/sources   @skald-scan/sources: 13 manga providers + orchestrator. Standalone.
infra/             Alchemy units + one-shot `infra/stacks/github.ts` (CI Cloudflare token).
alchemy.run.ts     Composition root for the single `skald-scan` stack.
```

## Documentation

- **[Image CDN](docs/IMAGE-CDN.md)** — dashboard media transforms (IPX-style `?w=` / `?q=`), jSquash, security
- **[Architecture](docs/ARCHITECTURE.md)** — full monorepo architecture, data flow, API tiers, auth, sync pipeline
- **[Data architecture](docs/DATA-ARCHITECTURE.md)** — schema, ER model, data flows, FTS5, idempotency, scaling limits
- **[D1 deep dive](docs/D1-DEEP-DIVE.md)** — D1 write/read patterns, growth projections, migration safety, hardening
- **[Queue deep dive](docs/QUEUE-DEEP-DIVE.md)** — sync pipeline, fan-out, DLQ, consumer tuning
- **[Sources package](packages/sources/README.md)** — provider library, orchestrator, HttpClient, adding new providers
- **[AGENTS.md](AGENTS.md)** — high-signal context for AI agents working in this repo
- **[Design system](docs/DESIGN.md)** — Ember Raven design system: color tokens, typography, components, motion spec

## Tech stack

| Layer | Tech |
|-------|------|
| Framework | Nuxt 4 + Nitro |
| Database | Cloudflare D1 (SQLite) + Drizzle ORM |
| Storage | Cloudflare R2 (+ dashboard jSquash variants at ingest / on demand) |
| Sessions | D1 via Better Auth |
| Queue | Cloudflare Queues |
| Auth | Better Auth 1.7 via `@nuxtjs/better-auth` (email/password + Bearer) |
| UI | Nuxt UI v4 + Tailwind v4 |
| IaC | Alchemy |
| Monorepo | pnpm workspaces + Turborepo |
| Deployment | Cloudflare Workers (`cloudflare_module` preset) |

## Multi-source sync flow

```
POST /api/sources/import
  → prepareMangaImport()    stub manga + manga_sources in library
  → queue(import-manga)
    → handleImportManga()     enrich metadata + translations
    → queue(sync-chapters)
      → handleSyncChapters()  insert only chapters not already Available/Processing (by number+lang)
      → queue(download-pages) per unfinished chapter
        → handleDownloadPages()  download page images to R2

POST /api/manga/:id/fallback
  → queue(resolve-fallback)   High auto-link / Mid admin review (job metadata)
  → POST .../sources/link     confirm Mid candidate

POST /api/manga/:id/sync-range
  → redownload range via Pending + Download wave (not a queue fast path)

Scheduled (CF Cron Triggers on dashboard Worker)
  → every 5 min: admitDownloadWave()
  → every 30 min: handleScheduledSync()   find due manga_sources rows, re-enqueue sync-chapters
```

Every queue worker checks the `processed_jobs` table for idempotency.

### Local D1 maintenance

```bash
pnpm db:repair:fts    # rebuild FTS indexes in place (keep data). Stop pnpm dev first.
pnpm db:reset:local   # wipe local Miniflare D1/R2/KV and re-apply migrations
```

## Testing

```bash
pnpm test                                # all packages
pnpm --filter dashboard test             # dashboard only (14 test files)
pnpm --filter @skald-scan/shared test    # shared only
pnpm --filter @skald-scan/sources test   # sources only (20 test files)
```

CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck`, and `test`. Node 22, pnpm cached.

## License

Private project.

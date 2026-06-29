# skald-scan

Self-hosted manga reader. Two Nuxt apps deploy to Cloudflare (Workers via Alchemy IaC) and share a Drizzle/SQLite schema + MangaDex sync pipeline + multi-source provider library.

## What this is

A monorepo for a self-hosted manga reader with:
- **Dashboard** (admin ops app, port 3000) — manga catalog, MangaDex sync pipeline, user management, storage
- **Reader** (end-user app, port 3001) — stateless BFF proxy with offline support, fullscreen reader
- **Shared** — Drizzle/D1 schema, domain types, MangaDex API client
- **Sources** — 13-provider manga source library with circuit breaker and automatic fallback

## Quick start

```bash
pnpm install          # installs deps + runs nuxt prepare in each app
pnpm dev              # dashboard :3000, reader :3001
pnpm test             # vitest across all packages
pnpm typecheck        # vue-tsc / tsc
pnpm lint             # eslint via @nuxt/eslint
```

### Deploy

```bash
pnpm deploy:infra     # provisions D1, R2, KV, Queue on Cloudflare
pnpm deploy:apps      # deploys dashboard + reader via Alchemy
pnpm deploy           # both, in sequence
```

Deploy secrets for dashboard: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `READER_URL` (see `.env.example`).

## Repository layout

```
apps/dashboard     Admin ops app. Nuxt 3 + Better Auth + Drizzle. Owns all API routes.
apps/reader        End-user reader. Nuxt 4. Proxies /api/proxy/* → dashboard /api/*.
packages/shared    @skald-scan/shared: Drizzle schema, enums, MangaDex client, types.
packages/sources   @skald-scan/sources: 13 manga providers + orchestrator. Standalone.
alchemy.run.ts     Root IaC: D1, R2, KV, Queue.
```

## Documentation

- **[Architecture](docs/ARCHITECTURE.md)** — full monorepo architecture, data flow, API tiers, auth, sync pipeline
- **[Sources package](packages/sources/README.md)** — provider library, orchestrator, HttpClient, adding new providers
- **[AGENTS.md](AGENTS.md)** — high-signal context for AI agents working in this repo

## Tech stack

| Layer | Tech |
|-------|------|
| Framework | Nuxt 3 (dashboard) / Nuxt 4 (reader) + Nitro |
| Database | Cloudflare D1 (SQLite) + Drizzle ORM |
| Storage | Cloudflare R2 |
| Sessions | Cloudflare KV |
| Queue | Cloudflare Queues |
| Auth | Better Auth (email/password + Bearer) |
| UI | Nuxt UI v3 + Tailwind v4 |
| IaC | Alchemy |
| Monorepo | pnpm workspaces + Turborepo |
| Deployment | Cloudflare Workers (cloudflare_module preset) |

## MangaDex sync flow

```
POST /api/mangadex/import → queue(import-manga)
  → handleImportManga()     insert manga + mangaDexSync + translations
  → queue(sync-chapters)
    → handleSyncChapters()  upsert chapter list from MangaDex
    → queue(download-pages) per new chapter
      → handleDownloadPages()  download page images to R2

Cron (every 30 min)
  → handleScheduledSync()   find due manga, re-enqueue sync-chapters
```

Every queue worker checks the `processedJobs` table for idempotency.

## Testing

```bash
pnpm test                                # all packages
pnpm --filter dashboard test             # dashboard only
pnpm --filter @skald-scan/shared test     # shared only
pnpm --filter @skald-scan/sources test    # sources only (227 tests)
```

CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck`, and `test`. Node 22, pnpm cached.

## License

Private project.

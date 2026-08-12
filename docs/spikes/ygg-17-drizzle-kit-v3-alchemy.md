# Spike: Drizzle kit v3 migrations under Alchemy (YGG-17)

**Verdict:** Alchemy **can discover** nested `**/*.sql` after a kit v3 layout, but a **naive `drizzle-kit up` is a NO-GO** on existing D1 databases. Keep the **flat** `NNNN_tag.sql` tree for Alchemy apply during YGG-16.

## Evidence

Alchemy `D1Database({ migrationsDir })` loads SQL via `listSqlFiles` (`alchemy` → `d1-sql-file`):

- Recursively globs `**/*.sql` under `migrationsDir`
- Sorts by numeric filename prefix
- Records **`name` = relative path** in `d1_migrations` (e.g. `0000_initial.sql`)
- Skips only when that exact `name` is already applied

Dry-run against `packages/shared/drizzle` (2026-08-12):

| Layout | Example Alchemy `name` |
|--------|-------------------------|
| Current (flat) | `0000_initial.sql` … `0016_job_status_cancelled.sql` (17 files) |
| Simulated kit v3 (`<tag>/migration.sql`) | `0000_initial/migration.sql` … |

**Name continuity:** all **17** current names disappear after a folder convert. Alchemy would treat every migration as pending and **re-execute** them on stage/prod D1.

Secondary risk: `0006b_*` shares numeric prefix `6` with `0006_*`; nested paths can change locale sort relative to flat names — another reason not to reshuffle casually.

## Decision for YGG-16 / YGG-19

1. **Do not run `drizzle-kit up`** as part of landing RC5 until there is an explicit name-bridge (or a fresh DB only).
2. **Keep flat SQL + `_journal.json`** as the Alchemy apply source of truth for existing stages.
3. If kit RC5 refuses to `generate` without v3 folders, stop and add a follow-up (flat mirror dir, or rename map in `d1_migrations`) — do not convert blindly.
4. Amend ADR 0002 accordingly (spike overturns “convert after spike if proven”).

## Deploy order (dual day with YGG-12)

**Apps first (YGG-16), then Alchemy v2 adopt (YGG-12).**

- YGG-16 needs no migration-folder rewrite, so it does not depend on infra cutover.
- Rolling back app Workers stays independent of Alchemy adopt (ADR 0002).
- Infra-first only helps if YGG-16 required Alchemy apply-path changes — it does not, given this verdict.

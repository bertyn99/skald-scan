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

1. **Do not point Alchemy at kit-v3 folders** — name continuity breaks existing D1.
2. **Split dirs:** Alchemy applies `packages/shared/drizzle-d1/` (flat, stable names). Kit generate stays on `packages/shared/drizzle/`.
3. A naive `drizzle-kit up` on our journal hit “No snapshot was found” / partial convert — **do not** convert the kit folder until snapshots are repaired in a follow-up. Kit RC5 blocks `generate` until then.
4. New D1 SQL must be copied into `drizzle-d1/` under a new sequential filename Alchemy has not applied.
5. ADR 0002 amended for the dual-dir bridge.

## Deploy order (dual day with YGG-12)

**Apps first (YGG-16), then Alchemy v2 adopt (YGG-12).**

- YGG-16 only retargets `migrationsDir` to `drizzle-d1` with identical filenames — no re-apply.
- Rolling back app Workers stays independent of Alchemy adopt (ADR 0002).

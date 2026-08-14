# Drizzle v1 RC + Better Auth 1.7 upgrade policy

We upgrade **together** to `drizzle-orm` / `drizzle-kit` **`1.0.0-rc.5-ab785fc`** and `better-auth` / `@better-auth/drizzle-adapter` **`1.7.0-rc.5`** (YGG-16), shipping those exact pins through prod after acceptance. Motive is upgrade debt, not a blocked product feature. Catalog/library stay SQL-builder-only; we add **`defineRelations` for auth tables only** so the adapter’s `relations-v2` path works.

**Migrations:** Alchemy applies the **flat** tree at `packages/shared/drizzle-d1/` (stable filenames matching existing `d1_migrations.name`). The kit folder `packages/shared/drizzle/` stays the generate source; a naive `drizzle-kit up` there must not become Alchemy’s apply dir (YGG-17). Kit RC5 currently refuses `generate` until `drizzle-kit up` succeeds; our journal/snapshots need a dedicated follow-up before converting the kit folder.

**Cutover with Alchemy v2 (YGG-12):** same git branch as the Drizzle pin (YGG-16/YGG-20). Deploy order remains **infra adopt then apps**, with `--stage bertyn --profile bertyn --adopt` on the first v2 deploy. App Workers can still roll back independently of infra adopt. **Acceptance** = CI green plus a mandatory **stage smoke** (sign-in, Bearer reader token, admin session on stage D1) before prod.

**Considered:** wait for stables — rejected to avoid a larger jump; one mega-PR with Alchemy — rejected for bisect/rollback; full-schema relations — rejected as out of scope; pointing Alchemy at kit-v3 folders — rejected after YGG-17 (name continuity); CI-only gate to prod — rejected because unit tests do not prove Workers+D1 auth.

# Drizzle v1 RC + Better Auth 1.7 upgrade policy

We upgrade **together** to `drizzle-orm` / `drizzle-kit` **`1.0.0-rc.5-ab785fc`** and `better-auth` / `@better-auth/drizzle-adapter` **`1.7.0-rc.5`** (YGG-16), shipping those exact pins through prod after acceptance. Motive is upgrade debt, not a blocked product feature. Catalog/library stay SQL-builder-only; we add **`defineRelations` for auth tables only** so the adapter’s `relations-v2` path works.

**Migrations:** keep the **flat** `packages/shared/drizzle/*.sql` + `_journal.json` layout for Alchemy apply. YGG-17 spike showed a naive `drizzle-kit up` (kit v3 folders) renames every migration id Alchemy stores in `d1_migrations`, which would re-apply all SQL on existing D1. Do **not** convert the folder until a name-bridge exists.

**Cutover with Alchemy v2 (YGG-12):** two PRs, **one deploy day**, order **apps (YGG-16) then infra adopt (YGG-12)**. App Workers can roll back without undoing infra adopt. **Acceptance** = CI green plus a mandatory **stage smoke** (sign-in, Bearer reader token, admin session on stage D1) before prod.

**Considered:** wait for stables — rejected to avoid a larger jump; one mega-PR with Alchemy — rejected for bisect/rollback; full-schema relations — rejected as out of scope; kit v3 convert in this upgrade — rejected after YGG-17 (name continuity); CI-only gate to prod — rejected because unit tests do not prove Workers+D1 auth.

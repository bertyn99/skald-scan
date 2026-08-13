# D1 apply migrations (Alchemy)

Flat `NNNN_*.sql` files with **stable filenames** matching existing `d1_migrations.name` rows.

`infra/Db.ts` points D1 `migrationsDir` here — not at `../drizzle` (kit folder) and not at `infra/drizzle` (`Drizzle.Schema` out).

When adding a migration:

1. Generate/author SQL (kit folder may require `drizzle-kit up` first — see YGG-17 spike).
2. Copy the new SQL here as the next sequential `NNNN_description.sql` filename Alchemy has not applied yet.
3. Never rename historical files in this directory on an existing D1.

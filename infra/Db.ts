import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Drizzle from "alchemy/Drizzle"
import * as Effect from "effect/Effect"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { InfraId } from "./ids.ts"

const repoRoot = fileURLToPath(new URL("..", import.meta.url))

/**
 * Drizzle schema resource + D1 database.
 *
 * `Drizzle.Schema` runs `drizzle-kit generate` on deploy (dialect sqlite).
 * Generated files land under `infra/drizzle` (kit-v3 dirs, not applied).
 *
 * D1 apply stays on the flat `packages/shared/drizzle-d1` tree so existing
 * `d1_migrations.name` rows keep matching (YGG-17). Do not pass `schema.out`
 * as `migrationsDir` and do not switch `migrationsTable` to
 * `drizzle_migrations` — both would re-execute every CREATE TABLE on live D1.
 */
export const Database = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack

  yield* Drizzle.Schema("skald-schema", {
    schema: resolve(repoRoot, "packages/shared/src/schema/index.ts"),
    out: resolve(repoRoot, "infra/drizzle"),
    dialect: "sqlite"
  })

  return yield* Cloudflare.D1.Database(InfraId.db, {
    name: `skald-scan-${stage}-db`,
    migrationsDir: resolve(repoRoot, "packages/shared/drizzle-d1")
  })
})

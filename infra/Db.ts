import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { InfraId } from "./ids.ts"

const repoRoot = fileURLToPath(new URL("..", import.meta.url))

/**
 * D1 for the dashboard Worker.
 *
 * Apply dir is the flat `packages/shared/drizzle-d1` tree so existing
 * `d1_migrations.name` rows keep matching (YGG-17). Do not point this at
 * `packages/shared/drizzle` (kit folder) — nested kit-v3 names would
 * re-execute every CREATE TABLE on live D1.
 */
export const Database = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack

  return yield* Cloudflare.D1.Database(InfraId.db, {
    name: `skald-scan-${stage}-db`,
    migrations: resolve(repoRoot, "packages/shared/drizzle-d1")
  })
})

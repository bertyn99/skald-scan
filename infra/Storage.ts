import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Effect from "effect/Effect"

import { InfraId } from "./ids.ts"

/**
 * R2 manga blob store. Cloudflare Polish is not configurable via Alchemy —
 * set it in the dashboard under R2 → skald-scan-${stage}-manga → Settings.
 */
export const Storage = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack

  return yield* Cloudflare.R2.Bucket(InfraId.storage, {
    name: `skald-scan-${stage}-manga`,
    lifecycleRules: [{
      id: "expire-temp-uploads",
      enabled: true,
      prefix: "temp/",
      deleteObjectsTransition: {
        condition: { type: "Age", maxAge: 7 * 24 * 60 * 60 }
      }
    }]
  })
})

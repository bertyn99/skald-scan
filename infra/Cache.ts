import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"

import { InfraId } from "./ids.ts"

export const Cache = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack

  return yield* Cloudflare.KV.Namespace(InfraId.cache, {
    title: `skald-scan-${stage}-cache`
  })
})

import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"

import { InfraId } from "./ids.ts"

export const Storage = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack

  return yield* Cloudflare.R2.Bucket(InfraId.storage, {
    name: `skald-scan-${stage}-manga`
  })
})

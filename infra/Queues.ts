import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"

import { InfraId } from "./ids.ts"

export const Queues = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack

  const syncControlDlq = yield* Cloudflare.Queues.Queue(InfraId.syncControlDlq, {
    name: `skald-scan-${stage}-sync-control-dlq`
  })

  const syncControlQueue = yield* Cloudflare.Queues.Queue(InfraId.syncControlQueue, {
    name: `skald-scan-${stage}-sync-control-queue`
  })

  const syncDownloadDlq = yield* Cloudflare.Queues.Queue(InfraId.syncDownloadDlq, {
    name: `skald-scan-${stage}-sync-download-dlq`
  })

  const syncDownloadQueue = yield* Cloudflare.Queues.Queue(InfraId.syncDownloadQueue, {
    name: `skald-scan-${stage}-sync-download-queue`
  })

  return {
    syncControlQueue,
    syncControlDlq,
    syncDownloadQueue,
    syncDownloadDlq
  }
})

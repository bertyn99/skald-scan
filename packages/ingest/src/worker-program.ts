import * as Cloudflare from 'alchemy/Cloudflare'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'

import type { Queue } from 'alchemy/Cloudflare/Queues/Queue'

type IngestQueueBody = {
  type: string
  jobId: string
  [key: string]: unknown
}

/**
 * Alchemy stack-init program. Must not statically import ingest handlers —
 * `alchemy dev` loads this file as Node ESM (explicit `.ts` specifiers only).
 */
export function ingestWorkerProgram(
  downloadQueue: Queue,
  downloadDlq: Queue,
  dlqName: string
): Effect.Effect<{ fetch: Effect.Effect<Response> }, never, never> {
  return Effect.gen(function* () {
    yield* Cloudflare.Queues.consumeQueueMessages<IngestQueueBody>(
      downloadQueue,
      {
        batchSize: 1,
        maxConcurrency: 20,
        maxRetries: 3,
        retryDelay: Duration.seconds(30),
        deadLetterQueue: dlqName
      },
      (stream) =>
        Effect.gen(function* () {
          const env = yield* Cloudflare.Workers.WorkerEnvironment
          const { processIngestStream } = yield* Effect.promise(
            () => import('./dispatch.ts')
          )
          return yield* processIngestStream(
            Stream.map(stream, (msg) => ({
              id: msg.id,
              attempts: msg.attempts,
              body: msg.body as never,
              ack: () => msg.ack(),
              retry: (options?: { delaySeconds?: number }) => msg.retry(options)
            })),
            env as never
          )
        })
    )

    yield* Cloudflare.Queues.consumeQueueMessages<IngestQueueBody>(
      downloadDlq,
      {
        batchSize: 10,
        maxConcurrency: 2,
        maxRetries: 0
      },
      (stream) =>
        Effect.gen(function* () {
          const env = yield* Cloudflare.Workers.WorkerEnvironment
          const { failQueueJob } = yield* Effect.promise(
            () => import('./utils/storage.ts')
          )
          const db = (env as { DB: Parameters<typeof failQueueJob>[0] }).DB
          return yield* Stream.runForEach(stream, (msg) =>
            Effect.gen(function* () {
              yield* Effect.tryPromise(() =>
                failQueueJob(db, msg.body.jobId, 'Message moved to dead-letter queue', {
                  sourceQueue: 'download',
                  severity: 'low'
                })
              )
              yield* Effect.sync(() => msg.ack())
            })
          )
        })
    )

    return {
      fetch: Effect.succeed(new Response('ok', { status: 200 }))
    }
  }).pipe(
    Effect.provide(Layer.mergeAll(
      Cloudflare.Queues.WriteQueueBinding,
      Cloudflare.Queues.EventSourceLive
    ))
  ) as Effect.Effect<{ fetch: Effect.Effect<Response> }, never, never>
}

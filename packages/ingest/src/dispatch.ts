import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'

import { handleDownloadPages } from './handlers/download-pages.ts'
import { handleExtractZip } from './handlers/extract-zip.ts'
import { QueueRetryAfterError } from './utils/queue-errors.ts'
import {
  captureIngestError,
  createIngestJobLogger,
  emitIngestJob
} from './utils/logger.ts'
import type { IngestEnv, IngestQueueMessage } from './utils/storage.ts'

export type IngestMessage = {
  id: string
  attempts: number
  body: IngestQueueMessage
  ack: () => void
  retry: (options?: { delaySeconds?: number }) => void
}

async function runHandler(
  message: IngestQueueMessage,
  env: IngestEnv,
  log: ReturnType<typeof createIngestJobLogger>
): Promise<void> {
  switch (message.type) {
    case 'download-pages':
      await handleDownloadPages(message, env, log)
      return
    case 'extract-zip':
      await handleExtractZip(message, env, log)
      return
    default: {
      const _exhaustive: never = message
      throw new Error(`Unhandled ingest message: ${String(_exhaustive)}`)
    }
  }
}

/**
 * Process one queue message. Does not ack — `consumeQueueMessages` acks the
 * batch when this Effect succeeds. On failure it retries the batch; call
 * `msg.retry()` first when a custom delay is required, then fail the Effect.
 */
export function processIngestMessage(
  msg: IngestMessage,
  env: IngestEnv
): Effect.Effect<void, unknown> {
  const log = createIngestJobLogger({
    type: msg.body.type,
    jobId: msg.body.jobId
  })
  log.set({
    job: {
      id: msg.body.jobId,
      mangaId: msg.body.mangaId,
      chapterId: msg.body.chapterId,
      attempts: msg.attempts
    }
  })

  return Effect.tryPromise({
    try: async () => {
      try {
        await runHandler(msg.body, env, log)
      } catch (error) {
        if (log.getContext().status == null) {
          captureIngestError(log, error)
        }
        if (error instanceof QueueRetryAfterError) {
          msg.retry({ delaySeconds: error.delaySeconds })
        } else {
          msg.retry()
        }
        throw error
      } finally {
        emitIngestJob(log)
      }
    },
    catch: error => error
  })
}

export function processIngestStream(
  stream: Stream.Stream<IngestMessage>,
  env: IngestEnv
): Effect.Effect<void, unknown> {
  return Stream.runForEach(stream, (msg) => processIngestMessage(msg, env))
}

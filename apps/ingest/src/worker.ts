import { createError } from 'evlog'

import {
  captureIngestError,
  createIngestJobLogger,
  createRequestLogger,
  emitIngestJob,
  failQueueJob,
  handleDownloadPages,
  handleExtractZip,
  QueueRetryAfterError,
  type IngestEnv,
  type IngestQueueMessage,
  type RequestLogger
} from '@skald-scan/ingest'

const MAX_RETRIES_BEFORE_DEAD_LETTER = 3
const RETRY_BASE_DELAY_SECONDS = 30

function isDlqQueue(queueName: string): boolean {
  return queueName.endsWith('-dlq')
}

function bindJobContext(
  message: Message<IngestQueueMessage>,
  log: RequestLogger
): void {
  const body = message.body
  log.set({
    job: {
      id: body.jobId,
      mangaId: body.mangaId,
      chapterId: body.chapterId,
      attempts: message.attempts ?? 1
    }
  })
  switch (body.type) {
    case 'download-pages':
      log.set({
        source: { id: body.sourceId, chapterId: body.sourceChapterId }
      })
      return
    case 'extract-zip':
      log.set({ zip: { tempR2Key: body.tempR2Key } })
      return
    default: {
      const _exhaustive: never = body
      void _exhaustive
    }
  }
}

async function handleMessage(
  message: Message<IngestQueueMessage>,
  env: IngestEnv,
  log: RequestLogger
): Promise<void> {
  const body = message.body
  switch (body.type) {
    case 'download-pages':
      await handleDownloadPages(body, env, log)
      return
    case 'extract-zip':
      await handleExtractZip(body, env, log)
      return
    default: {
      const _exhaustive: never = body
      throw new Error(`Unhandled ingest message: ${String(_exhaustive)}`)
    }
  }
}

/**
 * Runtime Worker. Must not import `alchemy` — Rolldown would pull Node-only
 * AWS credential providers into the isolate bundle.
 */
export default {
  fetch(
    request: Request,
    _env: IngestEnv,
    ctx: ExecutionContext
  ): Response {
    const log = createRequestLogger({
      method: request.method,
      path: new URL(request.url).pathname,
      waitUntil: ctx.waitUntil.bind(ctx)
    })
    log.emit({ status: 200 })
    return new Response('ok', { status: 200 })
  },

  async queue(
    batch: MessageBatch<IngestQueueMessage>,
    env: IngestEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    const waitUntil = ctx.waitUntil.bind(ctx)

    if (isDlqQueue(batch.queue)) {
      for (const message of batch.messages) {
        const log = createIngestJobLogger({
          type: message.body.type,
          jobId: message.body.jobId,
          waitUntil
        })
        bindJobContext(message, log)
        log.error(createError({
          message: 'Message moved to dead-letter queue',
          status: 500,
          code: 'DEAD_LETTER',
          why: 'Cloudflare retried this ingest message until the DLQ'
        }))
        log.set({ status: 500, queue: { name: batch.queue, deadLetter: true } })
        emitIngestJob(log, 500)
        await failQueueJob(env.DB, message.body.jobId, 'Message moved to dead-letter queue', {
          sourceQueue: 'download',
          severity: 'low'
        })
        message.ack()
      }
      return
    }

    for (const message of batch.messages) {
      const log = createIngestJobLogger({
        type: message.body.type,
        jobId: message.body.jobId,
        waitUntil
      })
      bindJobContext(message, log)
      try {
        await handleMessage(message, env, log)
        emitIngestJob(log)
        message.ack()
      } catch (error) {
        if (log.getContext().status == null) {
          captureIngestError(log, error)
        }

        if (error instanceof QueueRetryAfterError) {
          log.set({ queue: { retryAfterSeconds: error.delaySeconds } })
          emitIngestJob(log, 429)
          message.retry({ delaySeconds: error.delaySeconds })
          continue
        }

        const attempts = message.attempts ?? 1
        if (attempts <= MAX_RETRIES_BEFORE_DEAD_LETTER) {
          const delaySeconds = RETRY_BASE_DELAY_SECONDS * (2 ** (attempts - 1))
          log.set({ queue: { retryAfterSeconds: delaySeconds, attempts } })
          emitIngestJob(log, 500)
          message.retry({ delaySeconds })
          continue
        }

        log.set({ queue: { deadLetter: true, attempts } })
        emitIngestJob(log, 500)
        try {
          await failQueueJob(env.DB, message.body.jobId, error, {
            exhaustedRetries: true,
            maxRetries: MAX_RETRIES_BEFORE_DEAD_LETTER,
            totalAttempts: attempts
          })
        } catch {
          // still retry so Cloudflare can DLQ
        }
        message.retry()
      }
    }
  }
} satisfies ExportedHandler<IngestEnv, IngestQueueMessage>

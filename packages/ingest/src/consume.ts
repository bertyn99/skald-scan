import { handleDownloadPages } from './handlers/download-pages.ts'
import { handleExtractZip } from './handlers/extract-zip.ts'
import { createChapterGate } from './utils/chapter-gate.ts'
import { QueueRetryAfterError } from './utils/queue-errors.ts'
import {
  captureIngestError,
  createDeadLetterQueueError,
  createIngestJobLogger,
  emitIngestJob,
  type RequestLogger
} from './utils/logger.ts'
import { failQueueJob, type IngestEnv, type IngestQueueMessage } from './utils/storage.ts'

export const MAX_RETRIES_BEFORE_DEAD_LETTER = 3
export const RETRY_BASE_DELAY_SECONDS = 30
export const DLQ_QUEUE_SUFFIX = '-dlq'

const runExclusiveChapter = createChapterGate()

export type IngestAckMessage = {
  attempts: number
  body: IngestQueueMessage
  ack: () => void | Promise<void>
  retry: (options?: { delaySeconds?: number }) => void | Promise<void>
}

export function isDlqQueue(queueName: string): boolean {
  return queueName.endsWith(DLQ_QUEUE_SUFFIX)
}

export function ingestRetryDelaySeconds(attempts: number): number {
  return RETRY_BASE_DELAY_SECONDS * (2 ** (attempts - 1))
}

function bindJobContext(message: IngestAckMessage, log: RequestLogger): void {
  const body = message.body
  log.set({
    job: {
      id: body.jobId,
      mangaId: body.mangaId,
      chapterId: body.chapterId,
      attempts: message.attempts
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
  message: IngestAckMessage,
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

export async function consumeIngestMessage(input: {
  env: IngestEnv
  message: IngestAckMessage
  deadLetter: boolean
  waitUntil?: (promise: Promise<unknown>) => void
}): Promise<void> {
  const { env, message, deadLetter, waitUntil } = input
  const log = createIngestJobLogger({
    type: message.body.type,
    jobId: message.body.jobId,
    waitUntil
  })
  bindJobContext(message, log)

  if (deadLetter) {
    log.error(createDeadLetterQueueError())
    log.set({ status: 500, queue: { deadLetter: true } })
    emitIngestJob(log, 500)
    await failQueueJob(env.DB, message.body.jobId, 'Message moved to dead-letter queue', {
      sourceQueue: 'download',
      severity: 'low',
      retryReason: null,
      retryAfterSeconds: null
    })
    await message.ack()
    return
  }

  try {
    await runExclusiveChapter(message.body.chapterId, async () => {
      await handleMessage(message, env, log)
    })
    emitIngestJob(log)
    await message.ack()
  } catch (error) {
    if (log.getContext().status == null) {
      captureIngestError(log, error)
    }

    if (error instanceof QueueRetryAfterError) {
      const clampedDelay = Math.min(Math.max(error.delaySeconds, 1), 43_200)
      log.set({ queue: { retryAfterSeconds: clampedDelay } })
      emitIngestJob(log, 429)
      await message.retry({ delaySeconds: clampedDelay })
      return
    }

    const attempts = message.attempts || 1
    if (attempts <= MAX_RETRIES_BEFORE_DEAD_LETTER) {
      const delaySeconds = ingestRetryDelaySeconds(attempts)
      log.set({ queue: { retryAfterSeconds: delaySeconds, attempts } })
      emitIngestJob(log, 500)
      await message.retry({ delaySeconds })
      return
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
      // still retry so the queue can DLQ
    }
    await message.retry()
  }
}

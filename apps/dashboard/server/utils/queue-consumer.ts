import { handleImportManga } from '../services/import-manga'
import { handleSyncChapters } from '../services/sync-chapters'
import { handleDownloadPages } from '../services/download-pages'
import { handleExtractZip } from '../services/extract-zip'
import { handleResolveFallback } from '../services/resolve-fallback'
import { logger } from './logger'
import { isDownloadQueueMessage } from './queue-routing'
import { failQueueJob, type CacheKvBinding, type D1Binding, type QueueBinding, type StorageBucketBinding, type SyncQueueMessage } from './storage'
import { QueueRetryAfterError } from './queue-errors'

export type QueueHandlerEnv = {
  DB: D1Binding
  STORAGE: StorageBucketBinding
  SYNC_QUEUE: QueueBinding
  SYNC_DOWNLOAD_QUEUE: QueueBinding
  CACHE?: CacheKvBinding
}

export interface QueueMessage {
  body: SyncQueueMessage
  ack: () => void
  retry: (options?: { delaySeconds?: number }) => void
  attempts: number
  id: string
}

export interface QueueBatch {
  queue: string
  messages: QueueMessage[]
}

export const MAX_RETRIES_BEFORE_DEAD_LETTER = 3
export const RETRY_BASE_DELAY_SECONDS = 30
export const DLQ_QUEUE_SUFFIX = '-dlq'

export function isDlqQueue(queueName: string): boolean {
  return queueName.endsWith(DLQ_QUEUE_SUFFIX)
}

async function dispatchMessage(
  message: SyncQueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  // Defense-in-depth: validate message shape before dispatching. Queue bindings
  // accept any serializable value; a misconfigured producer or a malicious
  // binding holder could craft malformed messages that crash handlers mid-work.
  if (!isQueueMessageShape(message)) {
    throw new Error(`Invalid queue message shape for type=${String((message as { type?: unknown }).type ?? '<missing>')}`)
  }

  switch (message.type) {
    case 'import-manga':
      await handleImportManga(message, env)
      break
    case 'sync-chapters':
      await handleSyncChapters(message, env)
      break
    case 'download-pages':
      await handleDownloadPages(message, env)
      break
    case 'resolve-fallback':
      await handleResolveFallback(message, env)
      break
    case 'extract-zip':
      await handleExtractZip(message, env)
      break
    default: {
      const unknownType: never = message
      throw new Error(`Unknown queue message type: ${(unknownType as SyncQueueMessage).type}`)
    }
  }
}

// Runtime type guard for queue messages. Verifies the common shape (type + jobId)
// plus per-type required fields. Returns false on any malformed payload.
function isQueueMessageShape(message: unknown): message is SyncQueueMessage {
  if (typeof message !== 'object' || message === null) return false
  const m = message as Record<string, unknown>
  if (typeof m.type !== 'string' || typeof m.jobId !== 'string') return false
  switch (m.type) {
    case 'import-manga':
      return typeof m.sourceId === 'string' && typeof m.sourceMangaId === 'string'
    case 'sync-chapters':
      return typeof m.mangaId === 'string' && typeof m.sourceId === 'string' && typeof m.sourceMangaId === 'string'
    case 'download-pages':
      return typeof m.mangaId === 'string' && typeof m.chapterId === 'string'
        && typeof m.sourceId === 'string' && typeof m.sourceChapterId === 'string'
    case 'extract-zip':
      return typeof m.mangaId === 'string' && typeof m.chapterId === 'string' && typeof m.tempR2Key === 'string'
    case 'resolve-fallback':
      return typeof m.mangaId === 'string'
    default:
      return false
  }
}

async function handleDlqMessage(
  message: QueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  console.error(JSON.stringify({
    level: 'error',
    message: 'Dead-letter queue message received',
    queueMessageId: message.id,
    jobId: message.body.jobId,
    type: message.body.type,
    attempts: message.attempts
  }))

  const severity = isDownloadQueueMessage(message.body) ? 'low' : 'high'
  await failQueueJob(env.DB, message.body.jobId, 'Message moved to dead-letter queue', {
    sourceQueue: severity === 'low' ? 'download' : 'control',
    severity
  })
  message.ack()
}

async function handlePrimaryMessage(
  message: QueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  try {
    await dispatchMessage(message.body, env)
    message.ack()
  } catch (error) {
    if (error instanceof QueueRetryAfterError) {
      console.warn(JSON.stringify({
        level: 'warn',
        message: 'Queue message delayed by source rate limit',
        jobId: message.body.jobId,
        type: message.body.type,
        delaySeconds: error.delaySeconds,
        error: error.message
      }))
      message.retry({ delaySeconds: error.delaySeconds })
      return
    }

    const attempts = message.attempts ?? 1
    const willRetry = attempts <= MAX_RETRIES_BEFORE_DEAD_LETTER

    console.error(JSON.stringify({
      level: willRetry ? 'warn' : 'error',
      message: willRetry
        ? 'Queue message failed; retrying'
        : 'Queue message exhausted retries; dead-lettering',
      jobId: message.body.jobId,
      type: message.body.type,
      attempts,
      willRetry,
      error: String(error)
    }))

    if (willRetry) {
      const delaySeconds = RETRY_BASE_DELAY_SECONDS * (2 ** (attempts - 1))
      message.retry({ delaySeconds })
      return
    }
    // After retry exhaustion: permanently fail and stop delivery.
    // The handler already called failQueueJob for the specific error;
    // we call it again with exhausted-retries metadata as a safeguard.
    // Ack removes the message from the primary queue to break the
    // infinite retry loop that would otherwise occur from re-throwing.
    try {
      await failQueueJob(env.DB, message.body.jobId, error, {
        exhaustedRetries: true,
        maxRetries: MAX_RETRIES_BEFORE_DEAD_LETTER,
        totalAttempts: attempts
      })
    } catch (markFailedError) {
      // failQueueJob error is non-fatal — message must be acked regardless,
      // but we log it so silent metadata-write failures are visible to operators.
      logger.warn('failQueueJob threw while marking exhausted message', {
        jobId: message.body.jobId,
        error: String(markFailedError)
      })
    }
    message.ack()
  }
}

export async function processQueueBatch(
  batch: QueueBatch,
  env: QueueHandlerEnv
): Promise<void> {
  if (isDlqQueue(batch.queue)) {
    for (const message of batch.messages) {
      await handleDlqMessage(message, env)
    }
    return
  }

  for (const message of batch.messages) {
    await handlePrimaryMessage(message, env)
  }
}

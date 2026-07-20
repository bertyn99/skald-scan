import { logger } from './logger'
import { dispatchMessage, type QueueHandlerEnv } from './handler-registry'
import { isDownloadQueueMessage } from './queue-routing'
import { failQueueJob, type SyncQueueMessage } from './storage'
import { QueueRetryAfterError } from './queue-errors'

// Re-exported for backward compatibility — existing imports throughout the
// codebase pull QueueHandlerEnv from './queue-consumer'.
export type { QueueHandlerEnv }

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

async function handleDlqMessage(
  message: QueueMessage,
  env: QueueHandlerEnv
): Promise<void> {
  logger.error('Dead-letter queue message received', {
    queueMessageId: message.id,
    jobId: message.body.jobId,
    type: message.body.type,
    attempts: message.attempts
  })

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
      logger.warn('Queue message delayed by source rate limit', {
        jobId: message.body.jobId,
        type: message.body.type,
        delaySeconds: error.delaySeconds,
        error: error.message
      })
      message.retry({ delaySeconds: error.delaySeconds })
      return
    }

    const attempts = message.attempts ?? 1
    const willRetry = attempts <= MAX_RETRIES_BEFORE_DEAD_LETTER

    if (willRetry) {
      logger.warn('Queue message failed; retrying', {
        jobId: message.body.jobId,
        type: message.body.type,
        attempts,
        error: String(error)
      })
      const delaySeconds = RETRY_BASE_DELAY_SECONDS * (2 ** (attempts - 1))
      message.retry({ delaySeconds })
      return
    }

    logger.error('Queue message exhausted retries; dead-lettering', {
      jobId: message.body.jobId,
      type: message.body.type,
      attempts,
      error: String(error)
    })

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

import {
  createError,
  createRequestLogger,
  initLogger,
  log,
  type RequestLogger
} from 'evlog'

import { toIngestError } from './inspect-error.ts'

initLogger({
  env: { service: 'skald-scan-ingest' },
  pretty: true
})

export { createRequestLogger, log }
export type { RequestLogger }

export function createIngestJobLogger(input: {
  type: string
  jobId: string
  waitUntil?: (promise: Promise<unknown>) => void
}): RequestLogger {
  return createRequestLogger({
    method: 'QUEUE',
    path: `/${input.type}`,
    requestId: input.jobId,
    waitUntil: input.waitUntil
  })
}

export function captureIngestError(
  jobLog: RequestLogger,
  error: unknown,
  context?: Record<string, unknown>
): void {
  const wrapped = toIngestError(error)
  jobLog.error(wrapped, context)
  jobLog.set({ status: wrapped.status })
}

export function emitIngestJob(jobLog: RequestLogger, fallbackStatus = 200): void {
  const current = jobLog.getContext().status
  jobLog.emit({
    status: typeof current === 'number' ? current : fallbackStatus
  })
}

export function createDeadLetterQueueError() {
  return createError({
    message: 'Message moved to dead-letter queue',
    status: 500,
    code: 'DEAD_LETTER',
    why: 'Cloudflare retried this ingest message until the DLQ'
  })
}
